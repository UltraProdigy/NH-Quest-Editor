// An edited page's source made into the tree the site shows: read as GuideNH reads it (markdown.ts), with templates
// put in and formulas found as the build does (expand.ts), and items, pictures, scenes and formulas the page had
// before taken from its built tree. What isn't known stays as the reader shows unknown things: names, text, the formula.

import { expandPage, type Drawn, type Templates } from './expand.ts';
import { parsePage, type ParsedPage } from './markdown.ts';
import { attr, type Formula, type GuideNode, type GuidePage } from './model.ts';

type Files = Pick<GuideNode, 'asset' | 'assetSize'> & { scene?: string; sceneSize?: unknown; ponder?: unknown };

/** What a built page already knows: by item tag, by file named, by formula. */
export interface Known {
  refs: Map<string, GuideNode['ref']>;
  fluids: Map<string, unknown>;
  files: Map<string, Files>;
  drawn: Drawn;
}

const isFluidTag = (n: GuideNode) => !!n.name?.startsWith('Fluid');
const isItemTag = (n: GuideNode) => !isFluidTag(n) && /^(Item|Block)|Recipe/.test(n.name ?? '');
const refKey = (n: GuideNode) => `${isFluidTag(n) ? 'f' : 'i'}|${attr(n, 'id') ?? ''}|${isFluidTag(n) ? '' : (attr(n, 'ore') ?? '')}`;
const srcKey = (n: GuideNode) => `${n.name}|${attr(n, 'src') ?? ''}`;
const FILE_KEYS = ['asset', 'assetSize', 'scene', 'sceneSize', 'ponder'] as const;

function each(nodes: readonly GuideNode[] | undefined, fn: (n: GuideNode) => void) {
  for (const n of nodes ?? []) {
    fn(n);
    each(n.children, fn);
  }
}

export function knownOf(page: GuidePage | null): Known {
  const k: Known = { refs: new Map(), fluids: new Map(), files: new Map(), drawn: {} };
  each(page?.tree?.children, (n) => {
    if (!n.name) return;
    if (n.ref && (isItemTag(n) || isFluidTag(n))) k.refs.set(refKey(n), n.ref);
    const fl = (n as { fluids?: Record<string, unknown> }).fluids;
    if (fl) for (const [a, ref] of Object.entries(fl)) k.fluids.set(`${a}|${attr(n, a) ?? ''}`, ref);
    const f = n as Files;
    if (FILE_KEYS.some((key) => f[key] !== undefined) && attr(n, 'src') !== undefined) {
      const got: Files = {};
      for (const key of FILE_KEYS) if (f[key] !== undefined) (got as Record<string, unknown>)[key] = f[key];
      k.files.set(srcKey(n), got);
    }
    if (n.name === 'Latex' && n.latex) k.drawn[attr(n, 'formula') ?? ''] = n.latex;
    for (const [src, l] of Object.entries(n.formulas ?? {})) k.drawn[src] = l.latex;
  });
  return k;
}

/** Puts what the old page knew on the new page's tags; copies, so the old page stays as it is. */
function annotate(nodes: GuideNode[], k: Known): GuideNode[] {
  return nodes.map((n) => {
    if (!n.name) return n;
    const out: GuideNode & Record<string, unknown> = { ...n };
    if (n.children) out.children = annotate(n.children, k);
    if ((isItemTag(n) && (attr(n, 'id') !== undefined || attr(n, 'ore') !== undefined)) || (isFluidTag(n) && attr(n, 'id') !== undefined)) {
      const ref = k.refs.get(refKey(n));
      if (ref) out.ref = ref;
    }
    if (!isFluidTag(n)) {
      const fl: Record<string, unknown> = {};
      for (const a of ['fluid', 'inputFluid', 'outputFluid']) {
        const ref = attr(n, a) !== undefined ? k.fluids.get(`${a}|${attr(n, a)}`) : undefined;
        if (ref) fl[a] = ref;
      }
      if (Object.keys(fl).length) out.fluids = fl;
    }
    if (attr(n, 'src') !== undefined) {
      const f = k.files.get(srcKey(n));
      if (f) Object.assign(out, structuredClone(f));
      delete out.assets;
    }
    if (n.name === 'Latex') {
      const l: Formula | undefined = k.drawn[attr(n, 'formula') ?? ''];
      if (l) out.latex = { ...l };
    }
    return out;
  });
}

/** The preview's short note about what went wrong, with its line when there is one. */
export function say(e: unknown): string {
  let s = String((e as Error)?.message ?? e).split('\n')[0].trim();
  const at = /\((\d+):\d+/.exec(s);
  if (!/^Line \d+:/.test(s) && at) s = `Line ${at[1]}: this line can't be read`;
  return s.length > 90 ? s.slice(0, 87) + '...' : s;
}

export interface Preview {
  page: GuidePage;
  parsed: ParsedPage;
}

/** Throws when the source can't be read; `templates` are other pages' trees as markdown.ts reads them. */
export function previewPage(source: string, known: Known, templates: Templates): Preview {
  const parsed = parsePage(source);
  const children = annotate(expandPage(parsed.tree.children ?? [], templates, known.drawn), known);
  return { parsed, page: { frontmatter: parsed.frontmatter, tree: { type: 'root', children } } };
}
