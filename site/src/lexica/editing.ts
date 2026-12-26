// Which texts of the Lexica can be edited, from edit.json: by entry and slot ("name", "tagline", "3", "3.top"). No browser.

import type { BookEdit } from '../edit/bookStore.ts';
import type { LangFile, LexicaEdit } from '../edit/editData.ts';

export interface Where { file: LangFile; key: string }

/** Where a text is written; null for one made in code or without edit data. */
export function whereOf(data: LexicaEdit | null, entry: string, slot: string): Where | null {
  const texts = data && Object.hasOwn(data.entries, entry) ? data.entries[entry] : null;
  const t = !texts ? undefined : slot === 'name' ? texts.name : slot === 'tagline' ? texts.tagline : texts.pages?.[slot];
  const file = t?.[1] === undefined ? undefined : data!.files[t[1]];
  return t && file ? { file, key: t[0] } : null;
}

export const editAt = ({ file, key }: Where, base: string | null, text: string): BookEdit => ({ repo: file.repo, ref: file.ref, path: file.path, key, base, text });

export const slotName = (slot: string) => (slot === 'name' || slot === 'tagline' ? slot : slot.endsWith('.top') ? `page ${slot.slice(0, -4)}, above` : `page ${slot}`);
const order = (slot: string) => (slot === 'name' ? -2 : slot === 'tagline' ? -1 : parseFloat(slot) + (slot.endsWith('.top') ? 0 : 0.5));

/** Every place a lang key is shown: entry and slot, in the book's order. */
export function placesOf(data: LexicaEdit): Map<string, { entry: string; slot: string }[]> {
  const out = new Map<string, { entry: string; slot: string }[]>();
  for (const [entry, t] of Object.entries(data.entries)) {
    const all: [string, LexicaEdit['entries'][string]['name']][] = [['name', t.name], ['tagline', t.tagline], ...Object.entries(t.pages ?? {})];
    for (const [slot, x] of all) {
      if (!x || x[1] === undefined || !data.files[x[1]]) continue;
      const id = `${data.files[x[1]].path}\0${x[0]}`;
      out.set(id, [...(out.get(id) ?? []), { entry, slot }]);
    }
  }
  for (const v of out.values()) v.sort((a, b) => order(a.slot) - order(b.slot));
  return out;
}
export const placeId = (e: Pick<BookEdit, 'path' | 'key'>) => `${e.path}\0${e.key}`;
export const slotOrder = order;
