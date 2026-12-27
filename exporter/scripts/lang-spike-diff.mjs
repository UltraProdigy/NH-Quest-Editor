// Usage: node lang-spike-diff.mjs <lang dir> <site-names.json> <timings.txt> <out.md>
// Compares the lang stage's dumps: runtime switch vs cold boot, en_US vs the site's names and vs DefaultQuests.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [dir, siteFile, timingsFile, outFile] = process.argv.slice(2);
const read = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);
const dump = (name) => read(path.join(dir, `${name}.json`));
const lines = [];
const say = (s = '') => lines.push(s);
const cut = (s) => {
  const t = JSON.stringify(s ?? null);
  return t.length > 140 ? `${t.slice(0, 137)}...` : t;
};
const cell = (s) => cut(s).replace(/\|/g, '\\|');

function group(key) {
  if (key.startsWith('betterquesting.questline.')) return 'questlines';
  if (key.startsWith('betterquesting.quest.')) return 'quests';
  const kind = key.slice(0, 2);
  const rest = key.slice(2);
  if (kind === 'f:') return 'fluids';
  if (kind === 'h:') return `NEI ${rest.split('.').slice(0, 2).join('.')}`;
  return `${kind === 't:' ? 'tooltip' : 'name'} ${rest.split(':')[0]}`;
}

function compare(title, a, b, aName, bName, filter = () => true) {
  say(`### ${title}`);
  if (!a || !b) {
    say(`Missing: ${!a ? aName : ''} ${!b ? bName : ''}`);
    say();
    return null;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter(filter));
  let same = 0;
  const differ = [];
  const onlyA = [];
  const onlyB = [];
  for (const k of keys) {
    if (!(k in b)) onlyA.push(k);
    else if (!(k in a)) onlyB.push(k);
    else if (a[k] === b[k]) same++;
    else differ.push(k);
  }
  say(`${keys.size} keys: ${same} same, ${differ.length} differ, ${onlyA.length} only in ${aName}, ${onlyB.length} only in ${bName}.`);
  const groups = {};
  for (const k of differ) groups[group(k)] = (groups[group(k)] || 0) + 1;
  const top = Object.entries(groups).sort((x, y) => y[1] - x[1]).slice(0, 15);
  if (top.length) {
    say();
    say('| Differ in | Keys |');
    say('|---|---|');
    for (const [g, n] of top) say(`| ${g} | ${n} |`);
  }
  if (differ.length) {
    say();
    say(`| Key | ${aName} | ${bName} |`);
    say('|---|---|---|');
    const picked = [];
    const seen = new Set();
    for (const k of differ) {
      if (seen.has(group(k))) continue;
      seen.add(group(k));
      picked.push(k);
      if (picked.length >= 12) break;
    }
    for (const k of picked) say(`| ${cell(k)} | ${cell(a[k])} | ${cell(b[k])} |`);
  }
  for (const [list, name] of [[onlyA, aName], [onlyB, bName]]) {
    if (list.length) say(`\nOnly in ${name}, first: ${list.slice(0, 5).map(cell).join(', ')}`);
  }
  say();
  return { keys: keys.size, same, differ: differ.length, onlyA: onlyA.length, onlyB: onlyB.length, groups };
}

const enBoot = dump('en_US-boot');
const zhBoot = dump('zh_CN-boot');
const zhSwitch = dump('zh_CN-switch-from-en_US');
const zhRefresh = dump('zh_CN-refresh-from-en_US');
const enBack = dump('en_US-switch-from-en_US');
const enFromZh = dump('en_US-switch-from-zh_CN');
const raw = read(path.join(dir, 'quests-raw.json'));
const site = siteFile ? read(siteFile) : null;
const result = {};

say('## Lang spike');
say();
result.switchVsBoot = compare('zh_CN: runtime switch (language reload) vs cold boot', zhSwitch, zhBoot, 'switch', 'boot');
result.refreshVsBoot = compare('zh_CN: runtime switch (full resource reload) vs cold boot', zhRefresh, zhBoot, 'refresh', 'boot');
result.enFromZhVsBoot = compare('en_US: switch from a zh_CN boot vs en_US boot', enFromZh, enBoot, 'switch', 'boot');
result.roundTrip = compare('en_US: boot vs back from zh_CN in the same game (noise baseline)', enBoot, enBack, 'boot', 'back');
result.siteNames = compare('en_US boot vs the site today (item and fluid names)', enBoot, site, 'dump', 'site', (k) => k.startsWith('i:') || k.startsWith('f:'));
result.questsVsDefault = compare('en_US quest texts vs DefaultQuests', enBoot, raw, 'en_US lang', 'DefaultQuests', (k) => k.startsWith('betterquesting.'));
if (enBoot && zhBoot) {
  let untranslated = 0;
  let total = 0;
  for (const k of Object.keys(zhBoot)) {
    if (!(k in enBoot)) continue;
    total++;
    if (zhBoot[k] === enBoot[k]) untranslated++;
  }
  say(`zh_CN boot keys equal to en_US: ${untranslated} of ${total}.`);
  say();
}

say('### Sizes');
say();
say('| File | Keys | Raw | gzip -9 |');
say('|---|---|---|---|');
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const buf = fs.readFileSync(path.join(dir, f));
  const keys = f.startsWith('info-') ? '' : Object.keys(JSON.parse(buf)).length;
  say(`| ${f} | ${keys} | ${(buf.length / 1e6).toFixed(2)} MB | ${(zlib.gzipSync(buf, { level: 9 }).length / 1e6).toFixed(2)} MB |`);
}
say();

const timings = {};
if (timingsFile && fs.existsSync(timingsFile)) {
  for (const l of fs.readFileSync(timingsFile, 'utf8').split('\n')) {
    const [k, v] = l.trim().split(/\s+/);
    if (k && v) timings[k] = Number(v);
  }
}
say('### Times');
say();
say('| Boot | Ready after launch | NEI wait | Collect | Dump | Switch |');
say('|---|---|---|---|---|---|');
for (const [boot, launch] of [['en_US', 'game_launch'], ['zh_CN', 'coldboot_launch']]) {
  const info = read(path.join(dir, `info-${boot}.json`));
  if (!info) continue;
  const ready = timings[launch] ? `${Math.round(info.readyAt / 1000 - timings[launch])} s` : '';
  for (const d of info.dumps) {
    say(`| ${boot} | ${ready} | ${info.neiWaitMs} ms | ${info.collectMs} ms | ${d.name}: ${d.dumpMs} ms | ${d.switchMs ?? ''}${d.switchMs != null ? ' ms' : ''} |`);
  }
}
say();

fs.writeFileSync(outFile, `${lines.join('\n')}\n`);
fs.writeFileSync(outFile.replace(/\.md$/, '.json'), `${JSON.stringify(result, null, 2)}\n`);
