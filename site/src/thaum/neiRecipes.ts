// Loads the NEI recipes that pages show. nei/data.ts's recipe() doesn't say when a file fails, and a page has to.

import { dataUrl, fetchJson } from '../gui/assets.ts';
import { invalidate } from '../gui/frame.ts';
import { itemsReady } from '../itemKeys.ts';
import { handlerList } from '../nei/data.ts';
import type { NeiHandler, NeiRecipe, NeiRecipeChunk } from '../nei/model.ts';
import type { Book } from './model.ts';
import type { NeiPlace } from './pages.ts';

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

/** 'gone': NEI's data has no such recipe. */
export type Found = { h: NeiHandler; rec: NeiRecipe } | 'loading' | 'failed' | 'gone';

/** Recipe `n` of an NEI tab; `ask` starts loading it. */
export function neiRecipe([id, n]: Readonly<NeiPlace>, ask = false): Found {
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
      return rec ? { h: h!, rec } : 'gone';
    }
    start += count;
  }
  return 'gone';
}

/** Asks again for what failed. NEI's own tables are only asked for once a visit, so without them the site loads anew. */
export function retryRecipes() {
  if (itemsReady && !handlerList().length) return location.reload();
  for (const [file, got] of files) if (got === 'failed') files.delete(file);
}

// ---------------------------------------------------------------- aspects

const ASPECT = 'aspectrecipeindex:aspect@0#';
const tagOf = new Map<string, string>();
let aspectsReady = false;

/** NEI's tabs hold aspects as items that only have a hash of {Aspect:"tag"}: works out which is which. */
export async function loadAspects(book: Book) {
  if (aspectsReady) return;
  try {
    await Promise.all([...book.aspects.keys()].map(async (tag) => {
      const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`{Aspect:"${tag}"}`));
      tagOf.set([...new Uint8Array(hash).slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join(''), tag);
    }));
  } catch (e) {
    // Only https has crypto.subtle; NEI's own icons show then.
    console.warn('Thaumonomicon aspects:', e);
  }
  aspectsReady = true;
}

/** The aspect one of NEI's items stands for. */
export const aspectTag = (key: string): string | undefined => (key.startsWith(ASPECT) ? tagOf.get(key.slice(ASPECT.length)) : undefined);
