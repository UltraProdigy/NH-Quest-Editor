// What the builds of the Thaumonomicon and the Lexica Botania share: stacks as the exporter writes them and as the
// readers get them, and small helpers for the files.

import { createHash } from 'node:crypto';

/** An ingredient as the export writes it; null is an empty slot. */
export type Ingredient = { item: string; n?: number; nbt?: string } | { ore: string; n?: number } | { any: (Ingredient | null)[]; n?: number } | null;
export type Ores = Record<string, (Ingredient | null)[]>;
export type Out = Record<string, unknown>;

export const sha = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 8);
/** NEI's key for a stack, in lower case: "mod:name@meta", "mod:name@meta#nbtHash". */
export function keyOf(i: { item: string; nbt?: string }): string {
  const base = i.item.includes('@') ? i.item : `${i.item}@0`;
  return (i.nbt && i.nbt !== '{}' ? `${base}#${sha(i.nbt)}` : base).toLowerCase();
}

/** A stack as the reader gets it: NEI's key in lower case, or an object when there is more to say. */
export type Stack = string | { item: string; n: number } | { ore: string; n?: number } | { any: (Stack | null)[]; n?: number };
export function stackOf(i: Ingredient): Stack | null {
  if (!i) return null;
  const n = i.n !== undefined && i.n !== 1 ? { n: i.n } : {};
  if ('ore' in i) return { ore: i.ore, ...n };
  if ('any' in i) return { any: i.any.map(stackOf), ...n };
  return 'n' in n ? { item: keyOf(i), n: n.n! } : keyOf(i);
}
export const stacks = (list: Ingredient[] | undefined) => (list ?? []).map(stackOf);

/** Only the fields that are filled. */
export const filled = (o: Out): Out => Object.fromEntries(Object.entries(o).filter(([, v]) =>
  v !== undefined && v !== null && !(typeof v === 'object' && Object.keys(v).length === 0)));

/** The ore names the stacks in `v` use, with their items. */
export function oresIn(v: unknown, ores: Ores, found: Out = {}): Out {
  if (!v || typeof v !== 'object') return found;
  const ore = (v as { ore?: unknown }).ore;
  if (typeof ore === 'string') found[ore] = stacks(ores[ore]);
  for (const x of Object.values(v)) oresIn(x, ores, found);
  return found;
}

export const firstLine = (e: unknown) => String((e as Error)?.message ?? e).split('\n')[0];
/** A chunk's name, by its content. */
export const chunkName = (data: unknown) => `pages/${createHash('sha1').update(JSON.stringify(data)).digest('hex').slice(0, 20)}.json`;
/** A name without its colour codes. */
export const plain = (s: string) => s.replace(/§./g, '').trim();
export const kb = (n: number) => `${(n / 1024).toFixed(0)} KiB`;
