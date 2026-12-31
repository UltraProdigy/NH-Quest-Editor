// Loads Binnie's databases (data/latest/books/binnie/), for every version.

import { bookUrl, fetchJson } from '../gui/assets.ts';
import { readBinnie, type Binnie } from './model.ts';

let loading: Promise<Binnie> | null = null;
/** The databases once they have loaded. */
export let binnie: Binnie | null = null;

export function loadBinnie(): Promise<Binnie> {
  loading ??= fetchJson<unknown>(bookUrl('binnie/index.json')).then((raw) => (binnie = readBinnie(raw))).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
