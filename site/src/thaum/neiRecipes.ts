// Loads the NEI recipes that pages show. nei/data.ts's recipe() doesn't say when a file fails, and a page has to.

import { bookUrl, dataUrl, fetchJson } from '../gui/assets.ts';
import { invalidate } from '../gui/frame.ts';
import { itemsReady } from '../itemKeys.ts';
import { handlerList, itemKeyAt, oreMembers } from '../nei/data.ts';
import type { NeiHandler, NeiRecipe, NeiRecipeChunk } from '../nei/model.ts';
import type { Book } from './model.ts';
import type { NeiPlace } from './pages.ts';
import { sumOf } from './sum.ts';

const files = new Map<number, NeiRecipe[] | 'loading' | 'failed'>();

async function load(file: number) {
  files.set(file, 'loading');
  try {
    files.set(file, (await fetchJson<NeiRecipeChunk>(dataUrl(`nei/recipes/${file}.json`))).r);
  } catch (e) {
    console.warn('Thaumonomicon recipes:', e);
    files.set(file, 'failed');
  }
  invalidate();
}

/** 'old': NEI's data has another recipe there, or none, as it isn't the data the book was built with. */
export type Found = { h: NeiHandler; rec: NeiRecipe } | 'loading' | 'failed' | 'old';

const sums = new WeakMap<NeiRecipe, string>();
function sumAt(rec: NeiRecipe) {
  if (!sums.has(rec)) sums.set(rec, sumOf(rec, itemKeyAt, oreMembers));
  return sums.get(rec);
}

/** Recipe `n` of an NEI tab; `ask` starts loading it. */
export function neiRecipe([id, n, , sum]: Readonly<NeiPlace>, ask = false): Found {
  if (!itemsReady || !aspectsReady) return 'loading';
  if (!handlerList().length) return 'failed';
  const h = handlerList().find((x) => x.id === id);
  let start = 0;
  for (const [file, count] of h?.chunks ?? []) {
    if (n < start + count) {
      if (ask && !files.has(file)) void load(file);
      const got = files.get(file) ?? 'loading';
      if (typeof got === 'string') return got;
      const rec = got[n - start];
      return rec && sumAt(rec) === sum ? { h: h!, rec } : 'old';
    }
    start += count;
  }
  return 'old';
}

/** Loads the site anew. What the browser keeps for some minutes is asked for first, or it could be the same old mix. */
export async function reloadSite() {
  const urls = [bookUrl('thaumonomicon/index.json'), ...['nei/items.json', 'nei/handlers.json', ...[...files.keys()].map((n) => `nei/recipes/${n}.json`)].map(dataUrl)];
  await Promise.allSettled(urls.map((url) => fetch(url, { cache: 'no-cache' }).then((r) => r.arrayBuffer())));
  location.reload();
}

/** Asks again for what failed. NEI's own tables are only asked for once a visit, so without them the site loads anew. */
export function retryRecipes() {
  if (itemsReady && !handlerList().length) return location.reload();
  for (const [file, got] of files) if (got === 'failed') files.delete(file);
}

// ---------------------------------------------------------------- aspects

const ASPECT = 'aspectrecipeindex:aspect@0#';
const tagOf = new Map<string, string>();
const keyOf = new Map<string, string>();
let aspectsReady = false;

/** NEI's tabs hold aspects as items that only have a hash of {Aspect:"tag"}: works out which is which. */
export async function loadAspects(book: Book) {
  if (aspectsReady) return;
  try {
    await Promise.all([...book.aspects.keys()].map(async (tag) => {
      const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`{Aspect:"${tag}"}`));
      const short = [...new Uint8Array(hash).slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join('');
      tagOf.set(short, tag);
      keyOf.set(tag, ASPECT + short);
    }));
  } catch (e) {
    // Only https has crypto.subtle.
    console.warn('Thaumonomicon aspects:', e);
  }
  aspectsReady = true;
}

/** The aspect one of NEI's items stands for; its hash when that isn't known. */
export function aspectTag(key: string): string | undefined {
  if (!key.startsWith(ASPECT)) return undefined;
  const hash = key.slice(ASPECT.length);
  return tagOf.get(hash) ?? `Unknown aspect ${hash}`;
}

/** NEI's item for an aspect, once loadAspects has worked them out. */
export const aspectItem = (tag: string): string | undefined => keyOf.get(tag);
