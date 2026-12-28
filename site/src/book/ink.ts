// Colours for reading on a book's ground, dark or paper. No browser.

import type { Gfx } from '../gui/core.ts';

/** How a book draws what stands around its stacks and words, where it has a way of its own. */
export interface Hand {
  /** A stack's place. */
  box: (gfx: Gfx, x: number, y: number, size: number, kind: 'slot' | 'middle' | 'result') => void;
  /** The arrow to the result, `length` long, from the middle of its start. */
  arrow: (gfx: Gfx, x: number, y: number, length: number, down: boolean) => void;
  /** What lies under an item, 16 wide, that would hardly be seen on the paper. */
  under?: (gfx: Gfx, item: string, x: number, y: number) => void;
  /** What is under a heading, in a strip 5 high. */
  stroke: (gfx: Gfx, y: number, width: number) => void;
}

/** What a page is written with. */
export interface Ink {
  text: number;
  dim: number;
  link: number;
  /** Something to press, under the mouse. */
  lit: number;
  /** Lines between things. */
  line: number;
  arrow: number;
  /** Set for a light ground, as in the game: stacks stand on it without tiles, with this over the one under the mouse. */
  over?: number;
  /** Makes the codes in an item's name readable on this ground. */
  words?: (s: string) => string;
  hand?: Hand;
}

/** For a dark ground. */
export const DARK: Ink = { text: 0xffe6e6ea, dim: 0xffa7acb8, link: 0xff8fc7ff, lit: 0xffffffff, line: 0x40a7acb8, arrow: 0xffa7acb8 };

const part = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** WCAG's luminance of 0xRRGGBB. */
export const lightness = (c: number) => 0.2126 * part(((c >>> 16) & 255) / 255) + 0.7152 * part(((c >>> 8) & 255) / 255) + 0.0722 * part((c & 255) / 255);
export function contrast(a: number, b: number): number {
  const [x, y] = [lightness(a), lightness(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Enough contrast to read. */
export const READABLE = 4.5;
/** A colour as it is, or only as much darker as it takes to read it on a light ground. */
export function inked(color: number, ground: number): number {
  for (let k = 1; k > 0; k -= 0.01) {
    const c = [16, 8, 0].reduce((n, s) => n | (Math.round(((color >>> s) & 255) * k) << s), 0);
    if (contrast(c, ground) >= READABLE) return (0xff000000 | c) >>> 0;
  }
  return 0xff000000;
}

/** The game's sixteen text colours. */
export const CODES = [0x000000, 0x0000aa, 0x00aa00, 0x00aaaa, 0xaa0000, 0xaa00aa, 0xffaa00, 0xaaaaaa, 0x555555, 0x5555ff, 0x55ff55, 0x55ffff, 0xff5555, 0xff55ff, 0xffff55, 0xffffff];

/** Makes the colour codes in a text readable on a light ground; one that is already stays as it is. */
export function wordsOn(ground: number): (s: string) => string {
  const codes = CODES.map((c, i) => {
    const ink = inked(c, ground) & 0xffffff;
    return ink === c ? `§${i.toString(16)}` : `§x${[...ink.toString(16).padStart(6, '0')].map((d) => `§${d}`).join('')}`;
  });
  return (s) => s.replace(/§x(§[0-9a-f]){6}|§([0-9a-f])/gi, (m, _, c?: string) => (c ? codes[parseInt(c, 16)] : m));
}
