// The item under the mouse in NEI's screens, for keys of other mods. Read from outside: a change in src/nei/
// makes the site build every version's recipes again.

import type { Screen } from './gui/screen.ts';
import { itemKeyAt } from './nei/data.ts';

/** What NEI's screens keep to themselves. */
interface Nei {
  neiScreen?: boolean;
  lastMouse?: [number, number] | null;
  hovered?(mx: number, my: number): { item: number } | null;
  overlay?: {
    hoveredItem(mx: number, my: number): number | null;
    hoveredBookmark(mx: number, my: number): { key: string } | null;
  };
}

export function neiItemUnder(s: Screen): string | null {
  const nei = s as unknown as Nei;
  if (!nei.neiScreen || !nei.lastMouse) return null;
  const [mx, my] = nei.lastMouse;
  const item = nei.hovered?.(mx, my)?.item ?? nei.overlay?.hoveredItem(mx, my);
  return typeof item === 'number' ? itemKeyAt(item) : (nei.overlay?.hoveredBookmark(mx, my)?.key ?? null);
}
