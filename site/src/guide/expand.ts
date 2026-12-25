// What GuideNH does to a page's tree when it opens it and the export leaves undone: reads tags and tables back
// out of code blocks, puts templates in, and finds the formulas in text. Done once, when the site is built.

import { attr, parseTable, parseTags, plain, type Formula, type GuideNode } from './model.ts';

/** The formulas of a page that could be drawn, by their source. */
export type Drawn = Record<string, Formula>;
/** A template page's nodes, by the name tags call it by; undefined when there is none. */
export type Templates = (name: string) => GuideNode[] | undefined;

const MAX_DEPTH = 10;
/** How many nodes templates may add to a page. */
export const MAX_NODES = 50_000;

const text = (value: string): GuideNode => ({ type: 'text', value });
/** An attribute as templates read it: a bare name is empty, not "true". */
const raw = (n: GuideNode, name: string): string | undefined => {
  const a = n.attributes?.find((e) => e.name === name);
  return a && (a.value === undefined || a.value === null ? '' : attr(n, name));
};

/** Names of templates and their parameters: "_" is a space, and the first letter's case doesn't matter. */
export const templateName = (s: string) => s.replace(/_/g, ' ').trim().replace(/\s+/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** The name a page is a template by; null for other pages. */
export function templateOf(id: string): string | null {
  const m = /^.*[:/]templates\/(.+)\.md$/.exec(id);
  return m && templateName(m[1]);
}

/** GuideNH's own pages (special pages, categories), which only its menu opens. */
export const isMadeUp = (id: string) => /^[^:]*:__mediawiki\//.test(id);

/** `warn` hears, once each, what was refused. */
export function expandPage(nodes: readonly GuideNode[], templates: Templates, drawn: Drawn = {}, warn: (what: string) => void = () => {}): GuideNode[] {
  const said = new Set<string>();
  const job: Job = {
    templates,
    left: MAX_NODES,
    warn: (what) => {
      if (!said.has(what)) warn(what);
      said.add(what);
    },
  };
  return withFormulas(expand(unfold(nodes, false), null, job, []), drawn);
}

/** Reads tags back out of the code blocks among a container's children. */
function unfold(nodes: readonly GuideNode[], within: boolean): GuideNode[] {
  return nodes.flatMap((n) => {
    if (n.name === 'pre') {
      const src = within && attr(n, 'lang') === undefined ? plain(n) : '';
      const got = src && (parseTags(src) ?? parseTable(src));
      // The export names the files of the tags' src (scene structures and ponders).
      const files = (n as { assets?: Record<string, string> }).assets;
      if (got && files) for (const t of got) if (files[attr(t, 'src') ?? '']) t.asset = files[attr(t, 'src')!];
      return got ? unfold(got, true) : [n];
    }
    if (!n.children) return [n];
    return [{ ...n, children: unfold(n.children, /^([A-Z]|(td|th|details|blockquote)$)/.test(n.name ?? '')) }];
  });
}

// ---------------------------------------------------------------- templates

type Args = Map<string, { text: string; nodes: GuideNode[] }>;

function argsOf(n: GuideNode): Args {
  const out: Args = new Map();
  for (const a of n.attributes ?? []) {
    const s = a.name && a.name !== 'name' ? raw(n, a.name) : undefined;
    if (s !== undefined) out.set(templateName(a.name!), { text: s, nodes: [text(s)] });
  }
  for (const c of n.children ?? []) if (c.name === 'Arg' && raw(c, 'name')) out.set(templateName(raw(c, 'name')!), { text: plain(c).trim(), nodes: c.children ?? [] });
  return out;
}

const argOf = (args: Args, name: string | undefined) => {
  const a = name ? args.get(templateName(name)) : undefined;
  return a && (a.text.trim() || a.nodes.some((n) => n.name)) ? a : undefined;
};

/** What a template page gives the pages that use it. */
function bodyOf(nodes: readonly GuideNode[]): GuideNode[] {
  const only = nodes.filter((n) => n.name === 'OnlyInclude');
  if (only.length) return only.flatMap((n) => n.children ?? []);
  return nodes.flatMap((n) => (n.name === 'NoInclude' ? [] : n.name === 'IncludeOnly' ? (n.children ?? []) : [n]));
}

function choose(n: GuideNode, args: Args): GuideNode[] {
  const kids = (n.children ?? []).flatMap((c) => (c.name === 'p' ? (c.children ?? []) : [c]));
  const valueOf = (s: string | undefined) => (s === undefined ? '' : (args.get(templateName(s))?.text ?? s).trim());
  if (n.name === 'Switch') {
    const is = (n.attributes ?? []).some((a) => a.name === 'test') ? args.get(templateName(raw(n, 'test')!))?.text : undefined;
    const same = (v: string) => is !== undefined && (v.trim() === is.trim() || (!!v.trim() && !!is.trim() && Number(v) === Number(is)));
    return (kids.find((c) => c.name === 'Case' && same(raw(c, 'value') ?? '')) ?? kids.find((c) => c.name === 'Default'))?.children ?? [];
  }
  const yes = n.name === 'IfEq' ? valueOf(raw(n, 'a')) === valueOf(raw(n, 'b')) : !!argOf(args, raw(n, 'test'));
  const at = kids.findIndex((c) => c.name === 'Else');
  if (at < 0) return yes ? kids : [];
  return yes ? kids.slice(0, at) : [...(kids[at].children ?? []), ...kids.slice(at + 1)];
}

interface Job {
  templates: Templates;
  /** The nodes templates may still add. */
  left: number;
  warn(what: string): void;
}

/** Counts a node a template adds; false once there are too many. */
function room(job: Job): boolean {
  if (job.left > 0) return !!job.left--;
  job.warn(`templates add more than ${MAX_NODES} nodes; the rest is left out`);
  return false;
}
const roomFor = (job: Job, nodes: readonly GuideNode[]): boolean => nodes.every((n) => room(job) && roomFor(job, n.children ?? []));

/** `args`: inside a template, what it was given. `open`: the templates being put in. */
function expand(nodes: readonly GuideNode[], args: Args | null, job: Job, open: readonly string[]): GuideNode[] {
  return nodes.flatMap((n): GuideNode[] => {
    const again = (got: readonly GuideNode[]) => expand(got, args, job, open);
    if (args) {
      if (!room(job)) return [];
      if (n.name === 'Param') {
        const given = argOf(args, raw(n, 'name') || raw(n, 'pos'));
        if (given) return roomFor(job, given.nodes) ? given.nodes : [];
        const fallback = raw(n, 'default');
        return fallback !== undefined ? [text(fallback)] : again(n.children ?? []);
      }
      if (/^(If|IfEq|Switch)$/.test(n.name ?? '')) return again(choose(n, args));
      n = withParams(n, args);
    }
    if (n.name === 'Template') {
      const name = raw(n, 'name') ?? '';
      const key = templateName(name), loop = open.includes(key) || open.length >= MAX_DEPTH;
      const note = (s: string): GuideNode[] => [{ type: 'mdxJsxFlowElement', name: 'p', children: [text(s)] }];
      if (loop) {
        job.warn(`template ${name} is used inside itself or too deep`);
        return note(`Template inside itself: ${name}`);
      }
      const body = job.templates(key);
      if (!body) return note(`Unknown template: ${name}`);
      return expand(unfold(bodyOf(body), false), argsOf({ ...n, children: again(n.children ?? []) }), job, [...open, key]);
    }
    return [n.children ? { ...n, children: again(n.children) } : n];
  });
}

/** Attributes that are a whole <Param name="..." />, with what it stands for. */
function withParams(n: GuideNode, args: Args): GuideNode {
  let changed = false;
  const attributes = n.attributes?.map((a) => {
    const s = a.name ? raw(n, a.name) : undefined;
    const p = s === undefined ? null : /^\s*<Param\s([^]*?)\/?>\s*$/.exec(s);
    if (!p) return a;
    const of = (k: string) => new RegExp(`\\b${k}=["']([^"']*)["']`).exec(p[1])?.[1];
    changed = true;
    return { name: a.name, value: argOf(args, of('name') ?? of('pos'))?.text ?? of('default') ?? '' };
  });
  if (!changed) return n;
  // The item it named was the parameter's.
  const { ref: _, ...rest } = n;
  return { ...rest, attributes };
}

// ---------------------------------------------------------------- formulas

/** GuideNH's only shorthand; a single $ is a dollar. */
const FORMULA = /\$\$([^$]+?)\$\$/g;
const LABELLED = /^(FunctionGraph|Function|Plot|Point|Series|Slice|\w+Chart)$/;

function withFormulas(nodes: readonly GuideNode[], drawn: Drawn): GuideNode[] {
  const latexOf = (src: string) => (Object.hasOwn(drawn, src) ? { latex: { ...drawn[src] } } : undefined);
  return nodes.flatMap((n): GuideNode[] => {
    if (n.name === 'pre' || n.name === 'code') return [n];
    if (n.value !== undefined) {
      if (!n.value.includes('$$')) return [n];
      const out: GuideNode[] = [];
      let at = 0;
      for (const m of n.value.matchAll(FORMULA)) {
        const src = m[1].trim();
        if (!src) continue;
        if (m.index > at) out.push(text(n.value.slice(at, m.index)));
        out.push({ type: 'mdxJsxTextElement', name: 'Latex', attributes: [{ name: 'formula', value: src }], children: [], ...latexOf(src) });
        at = m.index + m[0].length;
      }
      if (at < n.value.length) out.push(at ? text(n.value.slice(at)) : n);
      return out;
    }
    const more: GuideNode = { ...n };
    if (n.children) more.children = withFormulas(n.children, drawn);
    if (LABELLED.test(n.name ?? '')) {
      for (const a of n.attributes ?? []) {
        for (const m of (a.name ? (attr(n, a.name) ?? '') : '').matchAll(FORMULA)) {
          const src = m[1].trim(), latex = latexOf(src);
          if (latex) more.formulas = { ...more.formulas, [src]: latex };
        }
      }
    }
    return [more];
  });
}

// ---------------------------------------------------------------- link previews

const SUMMARY = 200;

/** The start of a page's text, for its link previews. */
export function summaryOf(nodes: readonly GuideNode[]): string {
  const say = (n: GuideNode): string => {
    if (n.value !== undefined) return n.value;
    if (/^(ItemLink|FluidLink)$/.test(n.name ?? '') && !n.children?.length) return attr(n, 'showText') === 'false' ? '' : (n.ref?.name ?? '');
    if (n.name === 'Tooltip') return attr(n, 'label') ?? '';
    if (n.name === 'br') return ' ';
    return (n.children ?? []).map(say).join('');
  };
  let out = '';
  const walk = (list: readonly GuideNode[]) => {
    for (const n of list) {
      if (out.length >= SUMMARY) return;
      if (n.name === 'p') out += ` ${say(n).replace(/(^|[^\\])&[0-9a-fk-or]/gi, '$1').replace(/\\&/g, '&').replace(/§./g, '')}`;
      else if (/^(Row|Column|ContentTabs|Tab|details)$/.test(n.name ?? '')) walk(n.children ?? []);
    }
  };
  walk(nodes);
  out = out.replace(/\s+/g, ' ').replace(/ ([.,;:)])/g, '$1').trim();
  if (out.length <= SUMMARY) return out;
  return out.slice(0, SUMMARY).replace(/\s+\S*$/, '').replace(/[.,;:]+$/, '') + '...';
}

/** The first picture on a page worth a link preview; small ones are icons. */
export function pictureOf(nodes: readonly GuideNode[]): GuideNode | null {
  for (const n of nodes) {
    const [w, h] = n.assetSize ?? [0, 0];
    if (n.asset && w >= 100 && h >= 50) return n;
    const got = n.children && pictureOf(n.children);
    if (got) return got;
  }
  return null;
}
