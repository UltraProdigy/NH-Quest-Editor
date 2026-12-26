// Which guide pages can be edited, from edit.json, and which edits go into the patch. No browser.

import type { BookEdit } from '../edit/bookStore.ts';
import type { GuideEdit } from '../edit/editData.ts';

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
