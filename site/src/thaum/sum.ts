// A recipe's number in an NEI tab only holds for the NEI data the book was built with. The build (build-thaum.ts) puts
// a sum of the recipe beside its number, and the page only shows a recipe with the same sum. No browser.

import type { NeiRecipe, Slot } from '../nei/model.ts';

/** A sum of what a recipe shows, by the items' keys, so that it also tells when the item table is another one. */
export function sumOf(r: NeiRecipe, keyAt: (item: number) => string | undefined, oreAt: (ore: number) => readonly number[]): string {
  const slot = (s: Slot | null | undefined) => {
    if (s === null || s === undefined) return null;
    const o = typeof s === 'number' ? { i: s } : s;
    const items = o.i !== undefined ? [o.i].flat() : o.o !== undefined ? oreAt(o.o) : [];
    return [items.map((i) => keyAt(i) ?? null), o.n ?? 1];
  };
  const text = JSON.stringify([
    r.w, r.g?.map(slot), slot(r.i), slot(r.o), r.ps?.map((p) => [p.x, p.y, p.r, slot(p.s), p.name, p.tip]), r.tx?.map(([t]) => t),
  ]);
  // FNV-1a.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}
