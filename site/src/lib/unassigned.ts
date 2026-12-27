// The questbook's quests that no quest line holds (hidden triggers and the like), shown as one more
// quest line after the real ones. It exists only on the site: never saved, exported or edited as a line.

import type { Placement, QuestLine, QuestbookData } from './model.ts';

export const UNASSIGNED = 'unassigned';
export const isUnassigned = (lineId: string | undefined) => !!lineId && lineId.replace(/=+$/, '') === UNASSIGNED;

const SIZE = 24, PITCH = 36;
const plain = (s: string) => s.replace(/§./g, '').trim().toLowerCase();

/** The quests in no line, by name, laid out in a near-square grid; null when every quest has a line. */
export function unassignedLine(book: Pick<QuestbookData, 'lines' | 'quests'>): QuestLine | null {
  const held = new Set<string>();
  for (const l of book.lines) for (const [id] of l.quests) held.add(id);
  const ids = Object.values(book.quests)
    .filter((q) => !held.has(q.id))
    .sort((a, b) => (plain(a.name) < plain(b.name) ? -1 : plain(a.name) > plain(b.name) ? 1 : a.id < b.id ? -1 : 1))
    .map((q) => q.id);
  if (!ids.length) return null;
  const cols = Math.ceil(Math.sqrt(ids.length * 1.5));
  const quests: Placement[] = ids.map((id, i) => [id, (i % cols) * PITCH, Math.floor(i / cols) * PITCH, SIZE, SIZE]);
  return { id: UNASSIGNED, name: 'Unassigned Quests', desc: 'Quests that belong to no quest line, hidden triggers included.', visibility: 'NORMAL', bgImage: '', bgSize: 256, quests };
}
