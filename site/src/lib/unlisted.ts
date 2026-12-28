// The questbook's quests that no quest line holds (hidden triggers and the like), shown as one more
// quest line after the real ones. It exists only on the site: never saved, exported or edited as a line.

import type { ItemRef, Placement, QuestLine, QuestbookData } from './model.ts';

export const UNLISTED = 'unlisted';
export const UNLISTED_ICON: ItemRef = { id: 'minecraft:nether_star', dmg: 0, n: 1 };
/** Old links say "unassigned". */
export const isUnlisted = (lineId: string | undefined) => !!lineId && [UNLISTED, 'unassigned'].includes(lineId.replace(/=+$/, ''));

const SIZE = 24, PITCH = 36;
const plain = (s: string) => s.replace(/§./g, '').trim().toLowerCase();

/** The quests in no line, by name, laid out in a near-square grid; null when every quest has a line. */
export function unlistedLine(book: Pick<QuestbookData, 'lines' | 'quests'>): QuestLine | null {
  const held = new Set<string>();
  for (const l of book.lines) for (const [id] of l.quests) held.add(id);
  const ids = Object.values(book.quests)
    .filter((q) => !held.has(q.id))
    .sort((a, b) => (plain(a.name) < plain(b.name) ? -1 : plain(a.name) > plain(b.name) ? 1 : a.id < b.id ? -1 : 1))
    .map((q) => q.id);
  if (!ids.length) return null;
  const quests = grid(ids, Math.ceil(Math.sqrt(ids.length * 1.5)));
  return { id: UNLISTED, name: 'Unlisted Quests', icon: UNLISTED_ICON, desc: 'Quests that belong to no quest line, hidden triggers included.', visibility: 'NORMAL', bgImage: '', bgSize: 256, quests };
}

const grid = (ids: string[], cols: number): Placement[] => ids.map((id, i) => [id, (i % cols) * PITCH, Math.floor(i / cols) * PITCH, SIZE, SIZE]);

/** The grid again with the columns that let it be drawn largest in a w x h view (`margin` around it). */
export function fitGrid(l: QuestLine, w: number, h: number, margin: number): QuestLine {
  const ids = l.quests.map(([id]) => id);
  let best = 1, zoom = 0;
  for (let cols = 1; cols <= ids.length; cols++) {
    const rows = Math.ceil(ids.length / cols);
    const z = Math.min(w / ((cols - 1) * PITCH + SIZE + 2 * margin), h / ((rows - 1) * PITCH + SIZE + 2 * margin));
    if (z > zoom) [best, zoom] = [cols, z];
  }
  return { ...l, quests: grid(ids, best) };
}
