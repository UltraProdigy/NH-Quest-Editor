// Comparing the questbook of two versions: the changes as review items, so they get the same
// list and marks as a pull request review.

import type { QuestbookData } from '../lib/model.ts';
import {
  questChanges, lineChanges, placementChanges, settingsChanges, type ReviewItem, type ItemStatus,
} from '../review/diff.ts';

const text = (v: unknown) => (v === undefined ? null : JSON.stringify(v));

/** The changes from questbook a (before) to b (after), in the order a review lists them. */
export function compareItems(a: QuestbookData, b: QuestbookData): ReviewItem[] {
  const out: ReviewItem[] = [];
  const push = (key: string, kind: ReviewItem['kind'], status: ItemStatus, head: unknown, extra: Partial<ReviewItem>) =>
    out.push({ key: key as ReviewItem['key'], kind, status, fields: [], master: 'clean', head: text(head), ...extra });

  const settings = settingsChanges(a.settings, b.settings);
  if (settings.length) push('s:', 's', 'changed', b.settings, { fields: settings });
  const ids = (x: QuestbookData) => x.lines.map((l) => l.id);
  if (text(ids(a)) !== text(ids(b))) {
    push('o:', 'o', 'changed', ids(b), { fields: [{ area: 'order', what: 'order', before: ids(a), after: ids(b) }] });
  }

  const linesA = new Map(a.lines.map((l) => [l.id, l]));
  const linesB = new Map(b.lines.map((l) => [l.id, l]));
  for (const id of new Set([...linesB.keys(), ...linesA.keys()])) {
    const la = linesA.get(id), lb = linesB.get(id);
    const { quests: _b, ...propsB } = lb ?? { quests: [] };
    if (!la || !lb) push(`l:${id}`, 'l', la ? 'removed' : 'added', lb ? propsB : undefined, { lineId: id });
    else {
      const fields = lineChanges(la, lb);
      if (fields.length) push(`l:${id}`, 'l', 'changed', propsB, { lineId: id, fields });
    }
    const pa = new Map((la?.quests ?? []).map((p) => [p[0], p]));
    const pb = new Map((lb?.quests ?? []).map((p) => [p[0], p]));
    for (const q of new Set([...pb.keys(), ...pa.keys()])) {
      const x = pa.get(q), y = pb.get(q);
      if (!x || !y) push(`e:${id}:${q}`, 'e', x ? 'removed' : 'added', y, { lineId: id, questId: q });
      else {
        const fields = placementChanges(x, y);
        if (fields.length) push(`e:${id}:${q}`, 'e', 'moved', y, { lineId: id, questId: q, fields });
      }
    }
  }

  for (const id of new Set([...Object.keys(b.quests), ...Object.keys(a.quests)])) {
    const qa = a.quests[id], qb = b.quests[id];
    if (!qa || !qb) push(`q:${id}`, 'q', qa ? 'removed' : 'added', qb, { questId: id });
    else {
      const fields = questChanges(qa, qb, a.defaults, b.defaults);
      if (fields.length) push(`q:${id}`, 'q', 'changed', qb, { questId: id, fields });
    }
  }
  return out;
}
