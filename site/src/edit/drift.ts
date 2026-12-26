// Saved edits against a newer export: carried to the new tag when upstream left their text alone, flagged when it changed it or it is gone.

import { applyPatch, structuredPatch } from 'diff';
import type { BookEdit } from './bookStore.ts';
import type { GuideEdit, LangFile, LexicaEdit, ThaumEdit } from './editData.ts';
import { langValue } from './lang.ts';
import { RawError } from './raw.ts';
import { isNewFile } from '../guide/editing.ts';

export type Here = Pick<BookEdit, 'repo' | 'ref' | 'path'>;
/** Where an edit's text is written now; null when the export no longer has it. */
export type Locate = (e: BookEdit) => Here | null;
export type Drift =
  | { kind: 'changed'; at: Here; theirs: string }
  | { kind: 'gone'; why: string }
  | { kind: 'unchecked'; why: string };

export const sameHere = (a: Here, b: Here) => a.repo === b.repo && a.path === b.path && a.ref === b.ref;

/** Edits still at their text's file and ref are left as they are; the rest are compared with the file now. */
export async function rebase(edits: BookEdit[], locate: Locate, load: (repo: string, ref: string, path: string) => Promise<string>) {
  const drift = new Map<BookEdit, Drift>();
  let moved = false;
  const out = await Promise.all(edits.map(async (e): Promise<BookEdit | null> => {
    const at = locate(e);
    if (!at) {
      drift.set(e, { kind: 'gone', why: e.key === undefined ? 'File gone' : 'Key gone' });
      return e;
    }
    if (sameHere(at, e)) return e;
    let theirs: string | null;
    try {
      const file = await load(at.repo, at.ref, at.path);
      theirs = e.key === undefined ? file : langValue(file, e.key);
    } catch (err) {
      if (err instanceof RawError && err.kind === 'missing') theirs = null;
      else {
        drift.set(e, { kind: 'unchecked', why: (err as Error).message });
        return e;
      }
    }
    if (theirs === null && e.base === null && e.key === undefined) {
      // A new file upstream still hasn't.
      moved = true;
      return { ...e, ...at };
    }
    if (theirs === null) {
      drift.set(e, { kind: 'gone', why: e.key === undefined ? 'File gone' : 'Key gone' });
      return e;
    }
    moved = true;
    if (theirs === e.text) return null;
    if (theirs === e.base) return { ...e, ...at };
    drift.set(e, { kind: 'changed', at, theirs });
    return e;
  }));
  return { edits: out.filter((e): e is BookEdit => e !== null), drift, moved };
}

/**
 * Mine on the new upstream: a key keeps its text; a file gets its changes made again on theirs, null when they don't fit;
 * a new file upstream now has too takes the place of theirs.
 */
export function keepMine(e: BookEdit, d: Extract<Drift, { kind: 'changed' }>): BookEdit | null {
  if (e.key !== undefined || e.base === null) return { ...e, ...d.at, base: d.theirs };
  const text = applyPatch(d.theirs, structuredPatch('a', 'b', e.base, e.text, '', '', { context: 3 }));
  return text === false ? null : { ...e, ...d.at, base: d.theirs, text };
}

/** Where a file's field starts: mine made again on theirs when upstream changed it, mine read-only when that doesn't fit. */
export function fieldStart(e: BookEdit | null, d: Drift | null, base: string): { text: string; locked: boolean } {
  if (!e || d?.kind !== 'changed') return { text: e?.text ?? base, locked: false };
  const merged = keepMine(e, d);
  return merged ? { text: merged.text, locked: false } : { text: e.text, locked: true };
}

const langIndex = (files: LangFile[], texts: Iterable<[string, number | undefined]>, skip: (f: LangFile) => boolean) => {
  const out = new Map<string, LangFile[]>();
  for (const [key, i] of texts) {
    const f = i === undefined ? undefined : files[i];
    if (!f || skip(f)) continue;
    const all = out.get(key) ?? [];
    if (!all.includes(f)) out.set(key, [...all, f]);
  }
  return out;
};

function* langTexts(texts: Iterable<{ name?: unknown; about?: unknown; tagline?: unknown; pages?: Record<string, unknown> }>): Iterable<[string, number | undefined]> {
  for (const t of texts) {
    for (const x of [t.name, t.about, t.tagline, ...Object.values(t.pages ?? {})] as ([string, number?] | undefined)[]) if (x) yield [x[0], x[1]];
  }
}

const langLocate = (index: Map<string, LangFile[]>): Locate => (e) => {
  const all = e.key === undefined ? undefined : index.get(e.key);
  const f = all?.find((x) => x.repo === e.repo && x.path === e.path) ?? all?.[0];
  return f ? { repo: f.repo, ref: f.ref, path: f.path } : null;
};

export function lexicaLocate(data: LexicaEdit): Locate {
  return langLocate(langIndex(data.files, langTexts(Object.values(data.entries)), () => false));
}
export function thaumLocate(data: ThaumEdit, keptOut: readonly string[]): Locate {
  return langLocate(langIndex(data.files, langTexts(Object.values(data.research)), (f) => keptOut.includes(f.mod)));
}
export function guideLocate(data: GuideEdit): Locate {
  const paths = new Set(Object.values(data.pages));
  const here = (e: BookEdit) => e.key === undefined && (paths.has(e.path) || (e.base === null && isNewFile(data, e.path)));
  return (e) => (here(e) ? { repo: data.repo, ref: data.ref, path: e.path } : null);
}
