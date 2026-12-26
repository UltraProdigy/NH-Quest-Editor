// A whole file edited as text (the guide's pages): its line endings kept, its changes as a diff, and find.

import { diffWordsWithSpace, structuredPatch } from 'diff';
import type { BookEdit } from './bookStore.ts';
import type { GuideEdit } from './editData.ts';

/** A text field holds \n only. */
export const forField = (text: string) => text.replace(/\r\n/g, '\n');
export const fromField = (value: string, base: string) => (base.includes('\r\n') ? value.replace(/\r?\n/g, '\r\n') : value);

export interface DiffRow {
  kind: ' ' | '+' | '-' | '@';
  text: string;
  /** Line numbers from 1 in the old and the new file. */
  old?: number;
  now?: number;
  /** A changed line beside the one it replaced: its text in pieces, true where it differs. */
  parts?: [string, boolean][];
}

/** Each line of a run of removed lines paired with one of the added lines after it, word by word. */
function pairWords(rows: DiffRow[]) {
  for (let i = 0; i < rows.length; ) {
    let d = i;
    while (d < rows.length && rows[d].kind === '-') d++;
    let a = d;
    while (a < rows.length && rows[a].kind === '+') a++;
    for (let k = 0; k < Math.min(d - i, a - d); k++) {
      const was = rows[i + k], now = rows[d + k];
      if (was.text.length + now.text.length > 20000) continue;
      const ch = diffWordsWithSpace(was.text, now.text);
      was.parts = ch.filter((c) => !c.added).map((c) => [c.value, !!c.removed]);
      now.parts = ch.filter((c) => !c.removed).map((c) => [c.value, !!c.added]);
    }
    i = Math.max(a, i + 1);
  }
  return rows;
}

/** The changed lines with 3 of context, as the patch has them. */
export function diffRows(base: string, text: string): DiffRow[] {
  const rows: DiffRow[] = [];
  for (const h of structuredPatch('a', 'b', forField(base), forField(text), '', '', { context: 3 }).hunks) {
    rows.push({ kind: '@', text: `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@` });
    let o = h.oldStart, n = h.newStart;
    for (const l of h.lines) {
      const k = l[0];
      if (k === '+') rows.push({ kind: '+', text: l.slice(1), now: n++ });
      else if (k === '-') rows.push({ kind: '-', text: l.slice(1), old: o++ });
      else if (k === ' ') rows.push({ kind: ' ', text: l.slice(1), old: o++, now: n++ });
    }
  }
  return pairWords(rows);
}

/** The next place of `q` from `from` (case aside), around the end; -1 if none. */
export function findIn(text: string, q: string, from: number, back = false): number {
  if (!q) return -1;
  const t = text.toLowerCase(), s = q.toLowerCase();
  if (back) {
    const i = from > 0 ? t.lastIndexOf(s, from - 1) : -1;
    return i >= 0 ? i : t.lastIndexOf(s);
  }
  const i = t.indexOf(s, from);
  return i >= 0 ? i : t.indexOf(s);
}

export const lineOf = (text: string, i: number) => {
  let n = 0;
  for (let at = text.indexOf('\n'); at >= 0 && at < i; at = text.indexOf('\n', at + 1)) n++;
  return n;
};

/** A guide page's file at the pack's tag; null when the page has none. */
export function pageFile(data: GuideEdit | null, id: string): Pick<BookEdit, 'repo' | 'ref' | 'path'> | null {
  const path = data && Object.hasOwn(data.pages, id) ? data.pages[id] : undefined;
  return data && path ? { repo: data.repo, ref: data.ref, path } : null;
}

/** Only whole-file edits of pages the guide has, at its tag, go into the patch. */
export function guideExportable(data: GuideEdit | null, edits: BookEdit[]): BookEdit[] {
  if (!data) return [];
  const paths = new Set(Object.values(data.pages));
  return edits.filter((e) => e.key === undefined && e.repo === data.repo && e.ref === data.ref && paths.has(e.path) && e.base !== null);
}
