// Which texts of the Thaumonomicon can be edited, from edit.json, and how an edited value shows. No browser.
// Slots: "name", "about" (the subtitle) and pages by number. A copy shows its original's subtitle and pages.

import type { BookEdit } from '../edit/bookStore.ts';
import type { LangFile, ThaumEdit } from '../edit/editData.ts';

/** Never shown, whatever an export says (scripts/build-thaum.ts). */
export const KEPT_OUT = ['Thaumcraft', 'Automagy', 'TaintedMagic', 'Railcraft', 'ExtraUtilities', 'unknown'];

export interface Where { file: LangFile; key: string }
export interface Spot { key: string; from?: string }

/** Where a text is written; null for one made in code, without edit data or of a mod kept out. */
export function whereOf(data: ThaumEdit | null, e: Spot, slot: string): Where | null {
  const key = slot === 'name' ? e.key : e.from ?? e.key;
  const texts = data && Object.hasOwn(data.research, key) ? data.research[key] : null;
  const t = !texts ? undefined : slot === 'name' ? texts.name : slot === 'about' ? texts.about : Object.hasOwn(texts.pages ?? {}, slot) ? texts.pages![slot] : undefined;
  const file = t?.[1] === undefined ? undefined : data!.files[t[1]];
  return t && file && !KEPT_OUT.includes(file.mod) ? { file, key: t[0] } : null;
}

export const editAt = ({ file, key }: Where, base: string | null, text: string): BookEdit => ({ repo: file.repo, ref: file.ref, path: file.path, key, base, text });

export const slotName = (slot: string) => (slot === 'name' ? 'name' : slot === 'about' ? 'subtitle' : `page ${slot}`);
const order = (slot: string) => (slot === 'name' ? -2 : slot === 'about' ? -1 : Number(slot));

export const placeId = (e: Pick<BookEdit, 'repo' | 'path' | 'key'>) => `${e.repo}\0${e.path}\0${e.key}`;

/** Every place a lang key is shown: research and slot, in page order. */
export function placesOf(data: ThaumEdit): Map<string, { research: string; slot: string }[]> {
  const out = new Map<string, { research: string; slot: string }[]>();
  for (const [research, t] of Object.entries(data.research)) {
    for (const [slot, x] of [['name', t.name], ['about', t.about], ...Object.entries(t.pages ?? {})] as const) {
      const file = x?.[1] === undefined ? undefined : data.files[x[1]];
      if (!x || !file || KEPT_OUT.includes(file.mod)) continue;
      const id = placeId({ repo: file.repo, path: file.path, key: x[0] });
      out.set(id, [...(out.get(id) ?? []), { research, slot }]);
    }
  }
  for (const v of out.values()) v.sort((a, b) => order(a.slot) - order(b.slot));
  return out;
}

/** The edits that may go into a patch: each of a text the edit data shows, at its file's ref. */
export function exportable(data: ThaumEdit | null, edits: BookEdit[]): BookEdit[] {
  if (!data) return [];
  const places = placesOf(data), refs = new Map(data.files.map((f) => [`${f.repo}\0${f.path}`, f.ref]));
  return edits.filter((e) => e.key !== undefined && places.has(placeId(e)) && refs.get(`${e.repo}\0${e.path}`) === e.ref);
}

// ---------------------------------------------------------------- the shown text from the value as written

const BLANK = /%(?:\d+\$)?[sdf]|%%/g;
const PICTURE = /<IMG>.*?<\/IMG>/gis;
const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** How the game made a shown text from its value: pictures taken out, an addon's tag before it, and its blanks filled. */
export interface Steps { pictures: boolean; before: string; fills: string[] }

/** Null when the shown text isn't the value made that way. */
export function stepsOf(raw: string, shown: string): Steps | null {
  for (const pictures of [false, true]) {
    const r = pictures ? raw.replace(PICTURE, '') : raw;
    if (pictures && r === raw) break;
    if (r === shown) return { pictures, before: '', fills: [] };
    const parts = r.split(BLANK), blanks = r.match(BLANK) ?? [];
    const re = `^(.{0,40}?)${parts.map((p, i) => quote(p) + (i < blanks.length ? (blanks[i] === '%%' ? '(%%?)' : '(.{0,40}?)') : '')).join('')}$`;
    const m = new RegExp(re, 's').exec(shown);
    if (m) return { pictures, before: m[1], fills: m.slice(2) };
  }
  return null;
}

/** An edited value as the game would show it, by the steps of its old value; as written without them. */
export function shownOf(raw: string, steps: Steps | null): string {
  if (!steps) return raw;
  let i = 0;
  return steps.before + (steps.pictures ? raw.replace(PICTURE, '') : raw).replace(BLANK, (b) => (i < steps.fills.length ? steps.fills[i++] : b));
}
