// Where everything on a manual's page goes: the game's own places (Mantle's client/pages and Tinkers' Construct's),
// from the page's corner. Longer texts than English has make room for themselves. No browser.

import type { Page, Stack } from './model.ts';

/** The page's text is this wide; a side of the open book, and the page's corner on the left and the right one. */
export const TEXT = 178, SIDE = { w: 206, h: 200 }, CORNER = [{ x: 16, y: 12 }, { x: 14, y: 12 }] as const;
export const LINE = 9;

export type Piece =
  | { t: 'text'; s: string; x: number; y: number; w: number }
  /** A stack, `k` times 16 wide. */
  | { t: 'stack'; of: Stack; x: number; y: number; k: number }
  /** Part of one of the game's pictures of 256 pixels, as large as it is. */
  | { t: 'art'; name: string; from: [number, number, number, number]; x: number; y: number }
  | { t: 'picture'; file: string; x: number; y: number };

export interface Env {
  words: Record<string, string>;
  /** How many lines a text takes in a width, and how wide it is on one. */
  lines: (s: string, w: number) => number;
  width: (s: string) => number;
  /** What a stack is called. */
  name: (s: Stack) => string;
}

/** The paper is this tall under the page's corner. */
const ROOM = 176;
/** How much smaller a page is drawn whose text would leave the paper, as the game lets it. */
export function fitOf(pieces: Piece[], lines: Env['lines']): number {
  const end = Math.max(0, ...pieces.map((p) => (p.t === 'text' ? p.y + lines(p.s, p.w) * LINE : 0)));
  return Math.min(1, ROOM / Math.max(1, end));
}

/** As Java writes a float. */
const float = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(Math.round(n * 1e4) / 1e4));

/** `side`: 0 on the left, 1 on the right; `step`: which of a modifier's tools shows. */
export function piecesOf(p: Page, side: 0 | 1, env: Env, step = 0): Piece[] {
  const out: Piece[] = [];
  const text = (s: string | undefined, x: number, y: number, w = TEXT) => {
    if (!s) return 0;
    out.push({ t: 'text', s, x, y, w });
    return env.lines(s, w) * LINE;
  };
  /** An underlined title, further left than in the game where it would leave the page. */
  const title = (s: string | undefined, x: number, y: number) => s && text(`§n${s}`, Math.max(0, Math.min(x, TEXT - env.width(s))), y);
  const stack = (of: Stack | undefined, x: number, y: number, k = 1) => of && out.push({ t: 'stack', of, x, y, k });
  const art = (name: string, from: [number, number, number, number], x: number, y: number) => out.push({ t: 'art', name, from, x, y });
  const word = (key: string) => env.words[key] ?? '';

  switch (p.type) {
    case 'text':
    case 'intro':
      text(p.text, 0, 0);
      break;
    case 'sectionpage':
      title(p.title, 70, 4);
      text(p.text, 0, 16, 190);
      break;
    case 'contents':
      title(p.text, 25 + env.width(p.text ?? '') / 2, 4);
      (p.rows ?? []).forEach((r, i) => {
        stack(r.icon, 16, 18 * i + 18);
        text(r.text, 38, 18 * i + (env.lines(r.text, 146) > 1 ? 18 : 22), 146);
      });
      break;
    case 'sidebar': {
      const said = text(p.text, 0, 0);
      let y = Math.max(Math.floor((p.text ?? '').length / 4) + 10, said + 4);
      for (const r of p.rows ?? []) {
        stack(r.icon, 8, y);
        const h = text(r.text, 30, y, 140);
        y += Math.max(18, h + 1);
      }
      break;
    }
    case 'picture': {
      const said = text(p.text, 8, 0, TEXT - 8);
      if (p.picture) out.push({ t: 'picture', file: p.picture, x: 0, y: Math.max(12, said + 3) });
      break;
    }
    case 'crafting': {
      const x = p.size === 3 && side === 0 ? 6 : 0, y = 12, [made, ...of] = p.recipe ?? [];
      if (p.size === 3) art('bookcrafting', [0, 0, 183, 114], x - 8, y + 28);
      else art('bookcrafting', [0, 116, 154, 78], x + 8, y + 46);
      title(p.text, x + 50, y + 4);
      if (p.size === 3) {
        stack(made, x + 138, y + 70, 2);
        of.forEach((s, i) => stack(s, x - 2 + 36 * (i % 3), y + 34 + 36 * Math.floor(i / 3), 2));
      } else {
        stack(made, x + 126, y + 68, 2);
        of.forEach((s, i) => stack(s, x + 14 + 36 * (i % 2), y + 52 + 36 * Math.floor(i / 2), 2));
      }
      break;
    }
    case 'furnace':
      art('bookfurnace', [0, 0, 111, 114], 32, 32);
      title(p.text, 50, 4);
      stack(p.fuel, 38, 110, 2);
      stack(p.recipe?.[0], 106, 74, 2);
      stack(p.recipe?.[1], 38, 38, 2);
      break;
    case 'blockcast': {
      const [made, metal, cast] = p.recipe ?? [];
      art('booksmeltery', [0, 0, 174, 115], 0, 32);
      art('booksmeltery', [2, 118, 45, 45], 62, 105);
      title(p.text, 70, 4);
      stack(made, 138, 110, 2);
      stack(metal, 70, 74, 2);
      stack(cast, 70, 110, 2);
      let y = 32 + text(`${word('casting1')}:`, 120, 32, 66) + 1;
      for (const s of [metal, cast]) if (s) y += text(`- ${env.name(s)}`, 120, y, 66);
      break;
    }
    case 'modifier': {
      const steps = p.steps ?? [], at = steps[step % Math.max(1, steps.length)];
      if (!at) break;
      const { tool, recipe: [made, ...of] } = at, n = of.length + 1, wide = n > 3;
      art('bookmodify', wide ? [0, 80, 182, 78] : [0, 0, 154, 78], wide ? -7 : 12, 32);
      title(word(n > 4 ? 'modifier3' : wide ? 'modifier2' : 'modifier1'), 60, 4);
      stack(tool, wide ? 74 : 54, 54, 2);
      stack(made, wide ? 140 : 130, 54, 2);
      const places = wide ? [[-2, 36], [-2, 74], [36, 36], [36, 74]] : [[18, 36], [18, 74]];
      of.slice(0, places.length).forEach((s, i) => stack(s, places[i][0], places[i][1], 2));
      break;
    }
    case 'toolpage': {
      title(p.title, 70, 4);
      stack(p.icon, 50, 0);
      const said = text(p.text, 0, 16);
      const y = Math.max(28 + 10 * Math.floor((p.text ?? '').length / 48), 16 + said + 3);
      text(p.use, 0, y, 118);
      const head = text(`${word('tool1')}: `, 124, y, 66);
      (p.rows ?? []).forEach((r, i) => {
        const at = y - 8 + 18 * (i + 1) + Math.max(0, head - LINE);
        stack(r.icon, 120, at);
        text(r.text, 140, at + (env.lines(r.text, 48) > 1 ? 0 : 4), 48);
      });
      break;
    }
    case 'materialstats':
      material(p);
      break;
  }
  return out;

  function material({ title: named, text: about, stats: s, main, shard, rod }: Page) {
    title(named, 70, 4);
    // The rest stands lower where the words over it take more lines than the game leaves for them.
    const d = Math.max(0, 16 + text(about, 0, 16) - 38);
    const part = (key: string, of: Stack | undefined, y: number) => {
      text(`${word(`material.${key}`)}: `, 108, y + d, 78);
      if (!of) return;
      stack(of, 108, y + 10 + d);
      const name = env.name(of);
      text(name, 128, y + 10 + d + (env.lines(name, 56) > 1 ? 0 : 4), 56);
    };
    part('material', main, 40);
    part('shard', shard, 72);
    part('rod', rod, 104);
    if (!s) return;
    const line = (key: string, value: string | number, y: number) => text(`${word(key)}: ${value}`, 0, y + d, 106);
    // A line that doesn't fit beside the parts takes two, and those under it move down.
    let y = 40;
    const next = (key: string, value: string | number, least: number) => {
      y = Math.max(y, least);
      y += Math.max(10, line(key, value, y) + 1);
    };
    next('material.durability', s.durability, 40);
    next('material.handle', `${float(s.handleDurability)}x`, 50);
    next('material1', Math.trunc(Math.fround(s.durability * s.handleDurability)), 60);
    next('material.speed', float(s.toolSpeed / 100), 80);
    next('material.level', `${s.harvestLevel} (${s.level})`, 90);
    next('material.attack', `${s.attack % 2 ? float(s.attack / 2) : s.attack / 2} ${word(s.attack === 2 ? 'material2' : 'material3')}`, 100);
    y = Math.max(y, 120);
    const trait = (said: string) => (y += Math.max(10, text(said, 0, y + d, y + d > 128 ? TEXT : 106) + 1));
    if (s.ability) trait(`${word('material4')}: ${s.ability}`);
    if (s.ability && s.extra) trait(word('material5'));
    if (s.reinforced > 0) {
      trait(word('material6'));
      trait(`${word('material7')}: ${s.reinforced}`);
    }
    if (s.shoddy) trait(`${word(s.shoddy > 0 ? 'material8' : 'material9')}: ${float(Math.abs(s.shoddy))}`);
  }
}
