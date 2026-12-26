// The live preview of a guide page's source (dev only): loaded by the guide when its source is first opened, so the
// Markdown reader and its libraries stay out of every other visit.

import { loadRaw } from '../edit/raw.ts';
import type { GuideEdit } from '../edit/editData.ts';
import { templateOf } from './expand.ts';
import { parsePage } from './markdown.ts';
import { knownOf, previewPage, type Known } from './preview.ts';
import type { GuideNode, GuidePage } from './model.ts';

const templates = new Map<string, GuideNode[] | null>();
const loading = new Set<string>();

/** A short line about what went wrong. */
const say = (e: unknown) => {
  const s = String((e as Error)?.message ?? e).split('\n')[0].trim();
  return s.length > 90 ? s.slice(0, 87) + '...' : s;
};

export class PagePreview {
  private known: Known;
  private data: GuideEdit | null;
  private again: () => void;
  private text: string | null = null;
  /** The last page that could be shown, and what is wrong with the source since, if anything. */
  good: GuidePage | null = null;
  note = '';

  constructor(data: GuideEdit | null, built: GuidePage | null, again: () => void) {
    this.data = data;
    this.known = knownOf(built);
    this.again = again;
  }

  private template = (name: string): GuideNode[] | undefined => {
    const got = templates.get(name);
    if (got !== undefined) return got ?? undefined;
    const data = this.data, id = data && Object.keys(data.pages).find((p) => templateOf(p) === name);
    if (!data || !id || loading.has(name)) return undefined;
    loading.add(name);
    void loadRaw(data.repo, data.ref, data.pages[id]).then((src) => templates.set(name, parsePage(src).tree.children ?? []), () => templates.set(name, null)).finally(() => {
      loading.delete(name);
      this.text = null;
      this.again();
    });
    return undefined;
  };

  /** True when the page shown changes. */
  update(text: string): boolean {
    if (text === this.text) return false;
    this.text = text;
    try {
      this.good = previewPage(text, this.known, this.template).page;
      this.note = '';
    } catch (e) {
      this.note = say(e);
    }
    return true;
  }
  /** The reader couldn't lay out the page: the one before it stays. */
  failed(e: unknown, last: GuidePage | null) {
    this.note = say(e);
    this.good = last;
  }
}
