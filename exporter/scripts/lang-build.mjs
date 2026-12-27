// Usage: node lang-build.mjs <lang dir> <status.tsv> <out dir> <build> [data names.json]
// Turns the lang stage's dumps (<lang dir>/<locale>/dump.json, noise.json, info.json) into lang.<locale>.json.gz,
// keeping only what differs from en_US. status.tsv: locale, ok or failed, seconds, reason (en_US first).
// Writes <out dir>/lang-report.json and lang-summary.md; names.json (key -> name from the data export) checks en_US.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const FORMAT = 'nhqe-lang-1';
const SECTIONS = { 'i:': 'items', 't:': 'tooltips', 'f:': 'fluids', 'h:': 'handlers', 'ht:': 'tabs' };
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
  const out = { format: FORMAT, ...meta, items: {}, tooltips: {}, fluids: {}, handlers: {}, tabs: {}, quests: {}, questLines: {} };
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
  md.push('| Locale | Result | Boot (s) | Items | Tooltips | Fluids | NEI tabs | Quests | Questlines | gz size |', '|---|---|---|---|---|---|---|---|---|---|');
  const pct = (c) => (c ? `${c.translated} (${Math.round((100 * c.translated) / Math.max(1, c.of))}%)` : '-');
  for (const s of status) {
    if (s.locale === 'en_US') {
      if (!s.ok) report.failed.en_US = s.reason;
      md.push(`| en_US | ${s.ok ? 'reference' : `**failed**: ${s.reason}`} | ${s.seconds} | | | | | | | |`);
      continue;
    }
    if (s.ok && !en) {
      s.ok = false;
      s.reason = 'no en_US dump to compare with';
    }
    if (!s.ok) {
      report.failed[s.locale] = s.reason;
      md.push(`| ${s.locale} | **failed**, not published: ${s.reason.replace(/\|/g, '\\|')} | ${s.seconds} | | | | | | | |`);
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
    const tabs = (cov.handlers?.translated ?? 0) + (cov.tabs?.translated ?? 0);
    md.push(`| ${s.locale} | done | ${s.seconds} | ${pct(cov.items)} | ${pct(cov.tooltips)} | ${pct(cov.fluids)} | ${tabs} | ${pct(cov.quests)} | ${pct(cov.questLines)} | ${(gz.length / 1048576).toFixed(2)} MB |`);
  }
  md.push('', 'Quests and questlines count names and descriptions separately.');
  fs.writeFileSync(path.join(outDir, 'lang-report.json'), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(outDir, 'lang-summary.md'), md.join('\n') + '\n');
  for (const w of warnings) console.log(`::warning title=Lang stage::${w.replace(/%/g, '%25').replace(/\n/g, ' ')}`);
  console.log(`ok=${Object.keys(report.locales).join(',')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
