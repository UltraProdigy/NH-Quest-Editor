// The books' item keys are lower case and may leave out a meta of 0; NEI's are as registered.

import { itemCount, itemIndexOf, itemKeyAt, itemName, loadNei } from './nei/data.ts';

let keys: Map<string, string> | null = null;
/** Whether NEI's item table was asked for and has answered (with or without data). */
export let itemsReady = false;

export async function loadItemKeys() {
  await loadNei();
  if (keys) return;
  keys = new Map();
  for (let i = 0; i < itemCount(); i++) {
    const key = itemKeyAt(i);
    const low = key.toLowerCase();
    const plain = low.replace(/#.*$/, '');
    keys.set(low, key);
    if (!keys.has(plain)) keys.set(plain, key);
    // Without its meta: whichever the item has first.
    const id = plain.replace(/@\d+$/, '');
    if (!keys.has(id)) keys.set(id, key);
  }
  itemsReady = true;
}

/** NEI's key for one of a book's. */
export function neiKey(key: string): string {
  const low = key.toLowerCase();
  const plain = low.replace(/#.*$/, '');
  const at = plain.includes('@') ? plain : `${plain}@0`;
  // An item whose meta means nothing (an aspect) may be written with any; NEI has it at 0.
  const nbt = low.includes('#') ? keys?.get(low.replace(/(@\d+)?#/, '@0#')) : undefined;
  return keys?.get(low) ?? nbt ?? keys?.get(at) ?? keys?.get(plain) ?? keys?.get(plain.replace(/@\d+$/, '')) ?? key;
}

export function neiName(key: string): string | undefined {
  const i = itemIndexOf(neiKey(key));
  return i === undefined ? undefined : itemName(i);
}
