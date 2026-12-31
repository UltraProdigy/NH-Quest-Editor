// Loads the Witchery books (data/latest/books/witchery/), for every version.

import { bookUrl, fetchJson } from '../gui/assets.ts';
import { readShelf, type Shelf } from './model.ts';

let loading: Promise<Shelf> | null = null;
/** The books once they have loaded. */
export let witchery: Shelf | null = null;

export function loadWitchery(): Promise<Shelf> {
  loading ??= fetchJson<unknown>(bookUrl('witchery/index.json')).then((raw) => (witchery = readShelf(raw))).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
