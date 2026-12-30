// Usage: node lang-build.mjs <lang dir> <status.tsv> <out dir> <build> [data names.json]
// Turns the lang stage's dumps (<lang dir>/<locale>/dump.json, noise.json, info.json) into lang.<locale>.json.gz,
// keeping only what differs from en_US; the books (<locale>/books/) into lang.<locale>.books.tar.gz: the guide pages
// that differ from en_US's in the books/guide layout, thaum.json, lexica.json and tinker.json (BookLang: texts and names by path,
// texts only where the en_US book shows one). status.tsv: locale, ok or failed, seconds, reason (en_US first).
// Writes <out dir>/lang-report.json and lang-summary.md; names.json (key -> name from the data export) checks en_US.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const FORMAT = 'nhqe-lang-1';
const SECTIONS = { 'i:': 'items', 't:': 'tooltips', 'f:': 'fluids', 'h:': 'handlers', 'ht:': 'tabs', 'g:': 'words' };
const QUESTS = { 'qn:': ['quests', 'name'], 'qd:': ['quests', 'desc'], 'ln:': ['questLines', 'name'], 'ld:': ['questLines', 'desc'] };

/** Keys whose text changed between two reads in any boot (lists of keys or key -> both texts): random names, timers and the like. */
export function noiseOf(lists) {
  const all = new Set();
  for (const l of lists) for (const k of Array.isArray(l) ? l : Object.keys(l ?? {})) all.add(k);
  return all;
}

/** Noisy keys per kind and mod ("t:gregtech"), most first. */
export function noiseByMod(noise) {
  const by = {};
  for (const k of noise) {
    const colon = k.indexOf(':');
    const group = k.slice(0, colon + 1) + k.slice(colon + 1).split(/[:@#]/)[0];
    by[group] = (by[group] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(by).sort((a, b) => b[1] - a[1]));
}

/** A locale's dump against en_US's: only keys en_US has, that aren't noise and whose text differs. */
export function translate(en, dump, noise, meta = {}) {
  const out = { format: FORMAT, ...meta, items: {}, tooltips: {}, fluids: {}, handlers: {}, tabs: {}, words: {}, quests: {}, questLines: {} };
  const counts = { kept: 0, same: 0, noise: 0, notInEnglish: 0 };
  for (const [key, text] of Object.entries(dump)) {
    if (noise.has(key)) counts.noise++;
    else if (!(key in en)) counts.notInEnglish++;
    else if (en[key] === text) counts.same++;
    else {
      const colon = key.indexOf(':') + 1;
      const prefix = key.slice(0, colon);
      const id = key.slice(colon);
      if (SECTIONS[prefix]) out[SECTIONS[prefix]][id] = text;
      else if (QUESTS[prefix]) {
        const [section, field] = QUESTS[prefix];
        (out[section][id] ??= {})[field] = text;
      } else continue;
      counts.kept++;
    }
  }
  return { out, counts };
}

/** Per kind: English keys and how many of them this locale changes. */
export function coverage(en, out, noise) {
  const totals = {};
  for (const key of Object.keys(en)) {
    if (noise.has(key)) continue;
    const prefix = key.slice(0, key.indexOf(':') + 1);
    const section = SECTIONS[prefix] ?? QUESTS[prefix]?.[0];
    if (section) totals[section] = (totals[section] ?? 0) + 1;
  }
  const res = {};
  for (const [section, total] of Object.entries(totals)) {
    const v = out[section];
    let n = 0;
    for (const x of Object.values(v)) n += typeof x === 'object' ? Object.keys(x).length : 1;
    res[section] = { translated: n, of: total };
  }
  return res;
}

/** en_US names against the data export's: keys both have, noise left out. */
export function checkNames(en, names, noise) {
  let shared = 0;
  const differ = [];
  for (const [key, name] of Object.entries(names)) {
    const k = key.startsWith('f:') ? key : `i:${key}`;
    if (!(k in en) || noise.has(k)) continue;
    shared++;
    if (en[k] !== name) differ.push([k, en[k], name]);
  }
  return { shared, differ };
}

/** A guide page as compared with en_US's: without its language and the item and fluid names (the lang file has those). Key order doesn't count (front matter comes from a hash map). */
export function pageKey(page) {
  const strip = (v) => {
    if (Array.isArray(v)) return v.map(strip);
    if (!v || typeof v !== 'object') return v;
    const ref = typeof v.item === 'string' || typeof v.fluid === 'string' || typeof v.unresolved === 'string';
    const o = {};
    for (const [k, x] of Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) if (!(ref && k === 'name')) o[k] = strip(x);
    return o;
  };
  const { language, ...rest } = page;
  return JSON.stringify(strip(rest));
}

/** Files a page names (pictures, scenes, LaTeX, Mermaid), as paths under the guide folder. */
export function pageFiles(page, exists) {
  const out = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    else if (typeof v === 'string' && v.includes('/') && v.length < 300 && !v.includes('..') && !v.startsWith('/') && !v.startsWith('pages/') && exists(v)) out.add(v);
  };
  walk(page);
  return out;
}

/** The guide pages of a locale that differ from en_US's, with the files only they name, into <stage>/guide. */
export function guideDiff(enDir, locDir, stage) {
  const index = readJson(path.join(locDir, 'guide.json'));
  const isFile = (dir) => (f) => fs.existsSync(path.join(dir, f)) && fs.statSync(path.join(dir, f)).isFile();
  const inLoc = isFile(locDir);
  const kept = [];
  const files = new Set();
  let translated = 0;
  for (const entry of index.pages) {
    const page = readJson(path.join(locDir, entry.file));
    if (!page) continue;
    const en = readJson(path.join(enDir, entry.file));
    if (en && pageKey(en) === pageKey(page)) continue;
    kept.push(entry);
    if (page.language && page.language !== 'en_us') translated++;
    for (const f of pageFiles(page, inLoc)) files.add(f);
    files.add(entry.file);
  }
  let assets = 0, assetBytes = 0;
  const out = path.join(stage, 'guide');
  for (const f of files) {
    const data = fs.readFileSync(path.join(locDir, f));
    const enFile = path.join(enDir, f);
    const isPage = kept.some((e) => e.file === f);
    if (!isPage && fs.existsSync(enFile) && fs.readFileSync(enFile).equals(data)) continue;
    fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
    fs.writeFileSync(path.join(out, f), data);
    if (!isPage) {
      assets++;
      assetBytes += data.length;
    }
  }
  const { warnings, ...rest } = index;
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'guide.json'), JSON.stringify({ ...rest, pages: kept }));
  return { pages: kept.length, of: index.pages.length, translated, assets, assetBytes };
}

/** The node a BookLang path names in the English book: field names, and in lists the entry's key or else its index. */
export function atPath(book, p) {
  let v = book;
  for (const seg of p.split('/')) {
    if (Array.isArray(v)) v = v.find((x) => x && x.key === seg) ?? (/^\d+$/.test(seg) && !v.some((x) => x && typeof x.key === 'string') ? v[Number(seg)] : undefined);
    else v = v && typeof v === 'object' ? v[seg] : undefined;
    if (v === undefined) return undefined;
  }
  return v;
}

/** Texts of a BookLang file whose English node shows no text (withheld or not there): must be none. */
export function notShown(en, lang) {
  return Object.keys(lang.texts ?? {}).filter((p) => {
    const n = atPath(en, p);
    return !n || typeof n.text !== 'string' || n.withheld !== undefined;
  });
}

/** lang.<locale>.books.tar.gz from what the locale's boot wrote under books/; null when there is nothing. */
export function buildBooks(dir, locale, outDir) {
  const enGuide = path.join(dir, 'en_US', 'books', 'guide');
  const locGuide = path.join(dir, locale, 'books', 'guide');
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), `lang-books-${locale}-`));
  const res = { warnings: [] };
  try {
    const info = readJson(path.join(dir, locale, 'books', 'info.json')) ?? {};
    if (info.guideError) res.warnings.push(`${locale}: guide not exported (${info.guideError})`);
    if (fs.existsSync(path.join(locGuide, 'guide.json')) && fs.existsSync(path.join(enGuide, 'guide.json'))) {
      res.guide = guideDiff(enGuide, locGuide, stage);
    } else if (!info.guideError) {
      res.warnings.push(`${locale}: no guide to compare (${fs.existsSync(path.join(enGuide, 'guide.json')) ? 'this locale' : 'en_US'} wrote none)`);
    }
    for (const book of ['thaum', 'lexica', 'tinker']) {
      if (info[`${book}Error`]) res.warnings.push(`${locale}: ${book} not exported (${info[`${book}Error`]})`);
      const lang = readJson(path.join(dir, locale, 'books', book, `${book}.lang.json`));
      const en = readJson(path.join(dir, 'en_US', 'books', book, `${book}.json`));
      if (!lang || !en) continue;
      const bad = notShown(en, lang);
      if (bad.length) {
        res.warnings.push(`${locale}: ${book} left out, ${bad.length} text(s) where the English book shows none, e.g. ${bad[0]}`);
        continue;
      }
      fs.writeFileSync(path.join(stage, `${book}.json`), JSON.stringify(lang));
      res[book] = { texts: Object.keys(lang.texts).length, names: Object.keys(lang.names).length };
    }
    const parts = fs.readdirSync(stage);
    if (!parts.length) return res;
    const tar = execFileSync('tar', ['-cf', '-', '-C', stage, ...parts.sort()], { maxBuffer: 1 << 30 });
    const gz = zlib.gzipSync(tar, { level: 9 });
    res.file = `lang.${locale}.books.tar.gz`;
    res.bytes = gz.length;
    fs.writeFileSync(path.join(outDir, res.file), gz);
    return res;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

function bookRow(locale, b) {
  const g = b.guide;
  const tn = (x) => (x ? `${x.texts} / ${x.names}` : '-');
  return `| ${locale} | ${g ? `${g.pages} of ${g.of} (${g.translated})` : '-'} | ${g ? `${g.assets} (${(g.assetBytes / 1024).toFixed(0)} KB)` : '-'} | ${tn(b.thaum)} | ${tn(b.lexica)} | ${tn(b.tinker)} | ${b.bytes ? `${(b.bytes / 1048576).toFixed(2)} MB` : '-'} |`;
}

function readJson(f) {
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}

function main([dir, statusFile, outDir, build, namesFile]) {
  if (!dir || !statusFile || !outDir) {
    console.error('Usage: node lang-build.mjs <lang dir> <status.tsv> <out dir> <build> [data names.json]');
    process.exit(2);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const status = fs.readFileSync(statusFile, 'utf8').split('\n').filter(Boolean).map((l) => {
    const [locale, state, seconds, reason] = l.split('\t');
    return { locale, ok: state === 'ok', seconds: Number(seconds) || 0, reason: reason ?? '' };
  });
  const dumps = {};
  const infos = {};
  for (const s of status) {
    if (!s.ok) continue;
    const d = readJson(path.join(dir, s.locale, 'dump.json'));
    if (!d) {
      s.ok = false;
      s.reason = 'the game wrote no dump';
      continue;
    }
    dumps[s.locale] = d;
    infos[s.locale] = readJson(path.join(dir, s.locale, 'info.json')) ?? {};
  }
  const en = dumps.en_US;
  const noises = Object.fromEntries(status.filter((s) => s.ok).map((s) => [s.locale, readJson(path.join(dir, s.locale, 'noise.json'))]));
  const noise = noiseOf(Object.values(noises));
  const report = { build, noise: noise.size, locales: {}, failed: {} };
  // Not published: what was left out and why, for a look at the run's artifact.
  fs.writeFileSync(path.join(outDir, 'lang-noise.json'), JSON.stringify(noises) + '\n');
  const md = ['## Lang stage', ''];
  const bookRows = [];
  const warnings = [];

  if (en && namesFile && fs.existsSync(namesFile)) {
    const { shared, differ } = checkNames(en, readJson(namesFile), noise);
    report.englishCheck = { shared, differ: differ.length };
    md.push(`en_US names vs the data export: ${shared} shared, ${differ.length} differ.`);
    if (differ.length) {
      warnings.push(`${differ.length} of ${shared} en_US names differ from the data export, e.g. ${differ.slice(0, 3).map(([k, a, b]) => `${k}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`).join('; ')}`);
      md.push('', '| Key | Lang stage | Data export |', '|---|---|---|');
      for (const [k, a, b] of differ.slice(0, 10)) md.push(`| ${k} | ${JSON.stringify(a)} | ${JSON.stringify(b)} |`.replace(/\n/g, ' '));
    }
    md.push('');
  } else if (en) {
    warnings.push('no data export names to check the en_US names against');
  }

  const top = Object.entries(noiseByMod(noise)).slice(0, 8).map(([g, n]) => `${g} ${n}`).join(', ');
  md.push(`Noise (text that changed between two reads, left out everywhere): ${noise.size} keys${top ? `; most in ${top}` : ''}.`, '');
  md.push('| Locale | Result | Boot (s) | Items | Tooltips | Fluids | NEI tabs | Screen words | Quests | Questlines | gz size |', '|---|---|---|---|---|---|---|---|---|---|---|');
  const pct = (c) => (c ? `${c.translated} (${Math.round((100 * c.translated) / Math.max(1, c.of))}%)` : '-');
  for (const s of status) {
    if (s.locale === 'en_US') {
      if (!s.ok) report.failed.en_US = s.reason;
      md.push(`| en_US | ${s.ok ? 'reference' : `**failed**: ${s.reason}`} | ${s.seconds} | | | | | | | | |`);
      continue;
    }
    if (s.ok && !en) {
      s.ok = false;
      s.reason = 'no en_US dump to compare with';
    }
    if (!s.ok) {
      report.failed[s.locale] = s.reason;
      md.push(`| ${s.locale} | **failed**, not published: ${s.reason.replace(/\|/g, '\\|')} | ${s.seconds} | | | | | | | | |`);
      continue;
    }
    const { out, counts } = translate(en, dumps[s.locale], noise, { locale: s.locale, build });
    const cov = coverage(en, out, noise);
    const gz = zlib.gzipSync(JSON.stringify(out), { level: 9 });
    const file = `lang.${s.locale}.json.gz`;
    fs.writeFileSync(path.join(outDir, file), gz);
    const info = infos[s.locale];
    report.locales[s.locale] = { file, bytes: gz.length, seconds: s.seconds, ...counts, coverage: cov, stacksMissing: info.stacksMissing ?? 0 };
    if (info.questsError) warnings.push(`${s.locale}: quests not read (${info.questsError})`);
    const books = buildBooks(dir, s.locale, outDir);
    warnings.push(...books.warnings);
    delete books.warnings;
    report.locales[s.locale].books = books;
    bookRows.push(bookRow(s.locale, books));
    const tabs = (cov.handlers?.translated ?? 0) + (cov.tabs?.translated ?? 0);
    md.push(`| ${s.locale} | done | ${s.seconds} | ${pct(cov.items)} | ${pct(cov.tooltips)} | ${pct(cov.fluids)} | ${tabs} | ${pct(cov.words)} | ${pct(cov.quests)} | ${pct(cov.questLines)} | ${(gz.length / 1048576).toFixed(2)} MB |`);
  }
  md.push('', 'Quests and questlines count names and descriptions separately.');
  if (bookRows.length) md.push('', '| Locale | Guide pages unlike en_US (translated) | Own files | Thaumonomicon texts / names | Lexica texts / names | Tinkers\' texts / names | gz size |', '|---|---|---|---|---|---|---|', ...bookRows);
  fs.writeFileSync(path.join(outDir, 'lang-report.json'), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(outDir, 'lang-summary.md'), md.join('\n') + '\n');
  for (const w of warnings) console.log(`::warning title=Lang stage::${w.replace(/%/g, '%25').replace(/\n/g, ' ')}`);
  console.log(`ok=${Object.keys(report.locales).join(',')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
