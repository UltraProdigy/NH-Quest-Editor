// A guide page's source read as GuideNH 1.4 reads it (PageCompiler.parse), into the tree the exporter writes:
// Markdown turned into MDX tags, front matter apart. For the preview while a page is edited (dev only, loaded in edit
// mode); the build gets its trees from the exporter, so tests hold this to those for the pack's real pages.

import { fromMarkdown, type Extension as FromMarkdownExtension, type Handle } from 'mdast-util-from-markdown';
import { frontmatter } from 'micromark-extension-frontmatter';
import { frontmatterFromMarkdown } from 'mdast-util-frontmatter';
import { gfmTable } from 'micromark-extension-gfm-table';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough';
import { gfmStrikethroughFromMarkdown } from 'mdast-util-gfm-strikethrough';
import { splice } from 'micromark-util-chunked';
import { classifyCharacter } from 'micromark-util-classify-character';
import { resolveAll } from 'micromark-util-resolve-all';
import { htmlBlockNames, htmlRawNames } from 'micromark-util-html-tag-name';
import type { Code, Construct, Event, Extension, State, Token } from 'micromark-util-types';
import { load, YAML11_SCHEMA } from 'js-yaml';
import { mdxJsx, mdxJsxFromMarkdown, TagError, type JsxAttribute } from './mdx.ts';
import type { GuideNode } from './model.ts';

/** An mdast node, or one of the MDX tags it turns into. */
interface Md {
  type: string;
  name?: string | null;
  value?: string;
  children?: Md[];
  attributes?: JsxAttribute[];
  position?: { start: { line: number; offset?: number }; end: { line: number; offset?: number } };
  [k: string]: unknown;
}

export interface ParsedPage {
  /** The front matter but its navigation, as the exporter writes it. */
  frontmatter: Record<string, unknown>;
  navigation: { title: string; parent?: string; position: number; icon?: string } | null;
  tree: GuideNode & { type: 'root' };
}

// ---------------------------------------------------------------- before the parser

const lines = (s: string) => s.split('\n');

/** [^id] notes become tooltips, listed at the end. */
function footnotes(md: string): string {
  if (!md.includes('[^')) return md;
  const ls = lines(md), defs = new Map<string, string>(), body: string[] = [];
  for (let i = 0; i < ls.length; i++) {
    const m = /^\[\^([^\]]+)]:(.*)$/.exec(ls[i]);
    if (!m) {
      body.push(ls[i]);
      continue;
    }
    let def = m[2].trim();
    const unindent = (l: string) => (l.startsWith('\t') ? l.slice(1) : l.startsWith('    ') ? l.slice(4) : l);
    while (i + 1 < ls.length) {
      const next = ls[i + 1];
      if (next.startsWith('    ') || next.startsWith('\t')) {
        def += (def ? '\n' : '') + unindent(next);
        i++;
      } else if (next === '' && i + 2 < ls.length && (ls[i + 2].startsWith('    ') || ls[i + 2].startsWith('\t'))) {
        def += '\n\n' + unindent(ls[i + 2]);
        i += 2;
      } else break;
    }
    defs.set(m[1].trim(), def);
  }
  const numbers = new Map<string, number>();
  let out = body.join('\n').replace(/\[\^([^\]]+)]/g, (all, raw: string) => {
    const id = raw.trim();
    if (!numbers.has(id)) numbers.set(id, numbers.size + 1);
    return defs.has(id) ? `<Tooltip label="[${numbers.get(id)}]">${defs.get(id)}</Tooltip>` : all;
  });
  if (!defs.size) return out;
  if (out && !out.endsWith('\n')) out += '\n';
  if (out) out += '\n';
  return out + '<FootnoteList width="220">\n\n## Footnotes\n\n' + [...defs.values()].map((d, i) => `${i + 1}. ${d}\n`).join('') + '\n</FootnoteList>\n';
}

export const HEADERLESS = '\ue000guidenh-headerless';
const FENCE = /^\s*(`{3,}|~{3,})/;
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/;
const ROW = /^\s*\|?.*\|.*$/;

/** A table whose first line is its delimiter gets a made-up header row, taken off again after parsing. */
function headerless(src: string): string {
  const ls = lines(src), out: string[] = [];
  let fence: string | null = null;
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i], f = FENCE.exec(l);
    if (f) {
      if (fence === null) fence = f[1];
      else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
      out.push(l);
      continue;
    }
    const isStart = DELIMITER.test(l) && i + 1 < ls.length && ROW.test(ls[i + 1]) && ls[i + 1].trim() !== '' && !(i > 0 && ROW.test(ls[i - 1]) && !DELIMITER.test(ls[i - 1]));
    if (fence === null && isStart) {
      let t = l.trim();
      if (t.startsWith('|')) t = t.slice(1);
      let n = 1, esc = false;
      for (const c of t) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '|') n++;
      }
      if (t.endsWith('|')) n--;
      n = Math.max(1, n);
      out.push('|' + ` ${HEADERLESS} |`.repeat(n), '|' + ' --- |'.repeat(n));
      continue;
    }
    out.push(l);
  }
  return out.join('\n');
}

const LATEX = /\$\$([^$]+?)\$\$/g;
const placeholder = (i: number) => `\ue000GUIDENH_LATEX_${i}_\ue001`;

/** {/* comments *\/} blanked out, but in code. */
function maskComments(md: string): string {
  const c = md.split('');
  let inFence = false, fenceChar = '', fenceLen = 0, code = 0, inComment = false, bracePending = false;
  const blank = (a: number, b: number) => {
    for (let i = a; i < b; i++) if (c[i] !== '\n') c[i] = ' ';
  };
  const run = (i: number, end: number, ch: string) => {
    let e = i;
    while (e < end && c[e] === ch) e++;
    return e - i;
  };
  let start = 0;
  while (start <= c.length) {
    let end = start;
    while (end < c.length && c[end] !== '\n') end++;
    if (!inComment) {
      let i = start, sp = 0;
      while (i < end && sp < 4 && c[i] === ' ') {
        i++;
        sp++;
      }
      if (sp <= 3 && i < end && (c[i] === '`' || c[i] === '~')) {
        const len = run(i, end, c[i]);
        if (len >= 3) {
          let closing = true;
          for (let j = i + len; j < end; j++) if (c[j] !== ' ' && c[j] !== '\t') closing = false;
          if (!inFence) {
            inFence = true;
            fenceChar = c[i];
            fenceLen = len;
          } else if (c[i] === fenceChar && len >= fenceLen && closing) inFence = false;
        }
      }
    }
    if (!inFence) {
      let i = start;
      while (i < end) {
        if (inComment) {
          if (bracePending) {
            let j = start;
            while (j < end && (c[j] === ' ' || c[j] === '\t')) j++;
            if (j < end && c[j] === '}') {
              blank(start, j + 1);
              inComment = bracePending = false;
              i = j + 1;
              continue;
            }
            blank(start, end);
            i = end;
            continue;
          }
          let close = -1;
          for (let j = i; j + 2 < end && close < 0; j++) {
            if (c[j] !== '*' || c[j + 1] !== '/') continue;
            let k = j + 2;
            while (k < end && (c[k] === ' ' || c[k] === '\t')) k++;
            if (k < end && c[k] === '}') close = k;
          }
          if (close >= 0) {
            blank(i, close + 1);
            inComment = false;
            i = close + 1;
            continue;
          }
          let star = -1;
          for (let j = i; j + 1 < end && star < 0; j++) if (c[j] === '*' && c[j + 1] === '/') star = j;
          if (star >= 0) {
            bracePending = true;
            blank(i, star + 2);
          } else blank(i, end);
          i = end;
          continue;
        }
        const r = run(i, end, '`');
        if (code) {
          if (r === code) {
            code = 0;
            i += r;
          } else i++;
          continue;
        }
        if (r) {
          code = r;
          i += r;
          continue;
        }
        if (i + 2 < end && c[i] === '{' && c[i + 1] === '/' && c[i + 2] === '*') {
          inComment = true;
          continue;
        }
        i++;
      }
    }
    if (end === c.length) break;
    start = end + 1;
  }
  return c.join('');
}

// ---------------------------------------------------------------- ==mark==, ++underline++, ^^wavy^^, ::dotted::

function pair(code: number, name: string, node: string): { syntax: Extension; mdast: FromMarkdownExtension } {
  const temp = `${name}SequenceTemporary`;
  const construct: Construct = {
    name,
    resolveAll(events: Event[], context) {
      for (let index = 0; index < events.length; index++) {
        const close = events[index][1] as Token & { _close?: boolean };
        if (events[index][0] !== 'enter' || close.type !== temp || !close._close) continue;
        for (let open = index - 1; open >= 0; open--) {
          const o = events[open][1] as Token & { _open?: boolean };
          if (events[open][0] !== 'exit' || o.type !== temp || !o._open || close.end.offset - close.start.offset !== o.end.offset - o.start.offset) continue;
          close.type = o.type = `${name}Sequence`;
          const outer: Token = { type: name, start: { ...o.start }, end: { ...close.end } };
          const inner: Token = { type: `${name}Text`, start: { ...o.end }, end: { ...close.start } };
          const next: Event[] = [['enter', outer, context], ['enter', o, context], ['exit', o, context], ['enter', inner, context]];
          const inside = context.parser.constructs.insideSpan.null;
          if (inside) splice(next, next.length, 0, resolveAll(inside, events.slice(open + 1, index), context));
          splice(next, next.length, 0, [['exit', inner, context], ['enter', close, context], ['exit', close, context], ['exit', outer, context]]);
          splice(events, open - 1, index - open + 3, next);
          index = open + next.length - 2;
          break;
        }
      }
      for (const e of events) if (e[1].type === temp) e[1].type = 'data';
      return events;
    },
    tokenize(effects, ok, nok) {
      const previous = this.previous, events = this.events;
      let size = 0;
      const more = (c: Code): State | undefined => {
        const before = classifyCharacter(previous);
        if (c === code) {
          if (size > 1) return nok(c);
          effects.consume(c);
          size++;
          return more;
        }
        if (size < 2) return nok(c);
        const token = effects.exit(temp) as Token & { _open?: boolean; _close?: boolean };
        const after = classifyCharacter(c);
        token._open = !after || (after === 2 && !!before);
        token._close = !before || (before === 2 && !!after);
        return ok(c);
      };
      return (c) => {
        if (previous === code && events[events.length - 1][1].type !== 'characterEscape') return nok(c);
        effects.enter(temp);
        return more(c);
      };
    },
  };
  const enter: Handle = function (token) {
    this.enter({ type: node, children: [] } as never, token);
  };
  const exit: Handle = function (token) {
    this.exit(token);
  };
  return {
    syntax: { text: { [code]: construct }, insideSpan: { null: [construct] }, attentionMarkers: { null: [code] } },
    mdast: { canContainEols: [node], enter: { [name]: enter }, exit: { [name]: exit } },
  };
}

const PAIRS = [pair(61, 'guideMark', 'mark'), pair(43, 'guideUnderline', 'underline'), pair(94, 'guideWavyUnderline', 'wavy'), pair(58, 'guideDottedUnderline', 'dotted')];

// ---------------------------------------------------------------- helpers

const textOf = (n: Md): string => (n.type === 'text' || n.type === 'inlineCode' || n.type === 'html' ? (n.value ?? '') : (n.children ?? []).map(textOf).join(''));
const attribute = (name: string, value: unknown): JsxAttribute => ({ type: 'mdxJsxAttribute', name, value });
const expr = (name: string, n: number): JsxAttribute => attribute(name, { type: 'mdxJsxAttributeValueExpression', value: String(n) });
const flow = (name: string, children: Md[] = [], attributes: JsxAttribute[] = []): Md => ({ type: 'mdxJsxFlowElement', name, attributes, children });
const inline = (name: string, children: Md[] = [], attributes: JsxAttribute[] = []): Md => ({ type: 'mdxJsxTextElement', name, attributes, children });
const text = (value: string): Md => ({ type: 'text', value });

// ---------------------------------------------------------------- raw HTML (MarkdownHtmlRuntimeNormalizer)

const TABLE_FLOW = new Set(['table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td']);
const TABLE_CONTAINER = new Set(['table', 'colgroup', 'thead', 'tbody', 'tfoot', 'tr']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const INLINE = new Set('a abbr b bdi bdo big cite code data del dfn em font i ins kbd mark nobr q rp rt ruby s samp small span strike strong sub sup time tt u var'.split(' '));
// GuideNH's list of block names is CommonMark's before param and search were added.
const isHtml = (name: string) => (htmlBlockNames.includes(name) && name !== 'param' && name !== 'search') || htmlRawNames.includes(name) || VOID.has(name) || INLINE.has(name);

interface TagInfo { name: string; closing: boolean; selfClosing: boolean; attributes: [string, string][] }

function htmlAttributes(raw: string | undefined): [string, string][] {
  let s = (raw ?? '').trim();
  if (!s) return [];
  if (s.endsWith('/')) s = s.slice(0, -1);
  const out = new Map<string, string>();
  for (const m of s.matchAll(/([A-Za-z_:][A-Za-z0-9_:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) out.set(m[1], m[2] ?? m[3] ?? m[4] ?? '');
  return [...out];
}

function simpleTag(html: string | undefined): TagInfo | null {
  const m = /^<\s*(\/)?\s*([A-Za-z][A-Za-z0-9:-]*)([^>]*)>$/s.exec((html ?? '').trim());
  if (!m) return null;
  const closing = !!m[1], rest = m[3] ?? '', low = m[2].toLowerCase();
  return { name: isHtml(low) ? low : m[2], closing, selfClosing: !closing && rest.trim().endsWith('/'), attributes: htmlAttributes(rest) };
}

const attrs = (list: [string, string][]) => list.map(([k, v]) => attribute(k, v));

class HtmlTable {
  private els: Md[] = [];
  private closings: Iterator<string>;
  private implicit: boolean;
  root: Md | null = null;
  constructor(ancestors?: string[]) {
    this.closings = (ancestors ?? [])[Symbol.iterator]();
    this.implicit = !!ancestors;
    if (ancestors) {
      this.root = flow(this.closings.next().value!, []);
      this.els.push(this.root);
    }
  }
  private top() {
    return this.els[this.els.length - 1];
  }
  private addText(v: string) {
    const parent = this.top();
    if (!parent || !v) return;
    const s = v.replace(/\s+/g, ' ');
    if (!s.trim() && TABLE_CONTAINER.has(parent.name!)) return;
    parent.children!.push(text(s));
  }
  parse(src: string | undefined): boolean {
    if (src === undefined) return false;
    let at = 0;
    while (at < src.length) {
      const lt = src.indexOf('<', at), t = src.slice(at, lt < 0 ? src.length : lt);
      if (!this.els.length && t.trim()) return false;
      this.addText(t);
      if (lt < 0) break;
      if (src.startsWith('<!--', lt)) {
        const e = src.indexOf('-->', lt + 4);
        if (e < 0) return false;
        at = e + 3;
        continue;
      }
      let end = -1, q = '';
      for (let i = lt + 1; i < src.length && end < 0; i++) {
        if (q) {
          if (src[i] === q) q = '';
        } else if (src[i] === '"' || src[i] === "'") q = src[i];
        else if (src[i] === '>') end = i;
      }
      if (end < 0) return false;
      const info = simpleTag(src.slice(lt, end + 1));
      if (!info || !this.accept(info)) return false;
      at = end + 1;
    }
    return true;
  }
  private accept(info: TagInfo): boolean {
    if (info.closing) {
      if (!this.els.length) {
        const n = this.closings.next();
        return !n.done && n.value === info.name;
      }
      if (info.name !== this.top().name) return false;
      this.els.pop();
      return true;
    }
    const html = isHtml(info.name);
    const a = info.attributes.map(([k, v]) => attribute(html ? k.toLowerCase() : k, v));
    const el = TABLE_FLOW.has(info.name) ? flow(info.name, [], a) : inline(info.name, [], a);
    if (!this.els.length) {
      if (this.root || info.name !== 'table') return false;
      this.root = el;
    } else this.top().children!.push(el);
    if (!info.selfClosing && !VOID.has(info.name)) this.els.push(el);
    return true;
  }
  append(child: Md): boolean {
    if (!this.els.length) return false;
    this.top().children!.push(child);
    return true;
  }
  result(): Md | null {
    return !this.els.length || (this.implicit && this.els.length === 1 && this.top() === this.root) ? this.root : null;
  }
}

const PHRASING_TYPES = new Set(['paragraph', 'mdxJsxTextElement', 'link', 'strong', 'emphasis', 'delete', 'heading']);

function normalizeHtml(parent: Md, tables: string[] = []) {
  const tname = parent.type === 'mdxJsxFlowElement' ? parent.name : null, isTable = !!tname && TABLE_FLOW.has(tname);
  if (isTable) tables.unshift(tname!);
  for (const c of [...(parent.children ?? [])]) if (c.children) normalizeHtml(c, tables);
  if (PHRASING_TYPES.has(parent.type)) htmlPhrasing(parent.children!);
  else if (parent.children) {
    if (isTable && TABLE_CONTAINER.has(tname!)) htmlTableChildren(parent, tables);
    htmlFlow(parent.children);
  }
  if (isTable) tables.shift();
}

function htmlPhrasing(kids: Md[]) {
  for (let i = 0; i < kids.length; i++) {
    if (kids[i].type !== 'html') continue;
    const info = simpleTag(kids[i].value);
    if (!info) continue;
    if (((info.name === 'br' || info.name === 'wbr') && !info.closing) || (info.name === 'a' && !info.closing && info.selfClosing)) {
      kids[i] = inline(info.name, [], attrs(info.attributes));
      continue;
    }
    if (!/^(a|kbd|sub|sup)$/.test(info.name) || info.closing || info.selfClosing) continue;
    let close = -1;
    for (let j = i + 1; j < kids.length && close < 0; j++) {
      const t = kids[j].type === 'html' ? simpleTag(kids[j].value) : null;
      if (t && t.closing && t.name === info.name) close = j;
    }
    if (close < 0) continue;
    const el = inline(info.name, kids.slice(i + 1, close), attrs(info.attributes));
    normalizeHtml(el);
    kids.splice(i, close - i + 1, el);
  }
}

function htmlTableChildren(container: Md, tables: string[]) {
  const kids = container.children!;
  let parser: HtmlTable | null = null;
  for (let i = 0; i < kids.length; i++) {
    const c = kids[i];
    const src = c.type === 'html' ? c.value : c.type === 'code' && c.lang == null && c.meta == null ? c.value : undefined;
    if (src === undefined) {
      if (parser && !parser.append(c)) return;
      continue;
    }
    if (!parser) {
      parser = new HtmlTable([...tables]);
      for (let p = 0; p < i; p++) if (!parser.append(kids[p])) return;
    }
    if (!parser.parse(src)) return;
  }
  const got = parser?.result();
  if (got) kids.splice(0, kids.length, ...got.children!);
}

const FLOW_CONTENT = new Set(['paragraph', 'heading', 'thematicBreak', 'blockquote', 'list', 'listItem', 'table', 'html', 'code', 'definition', 'yaml', 'mdxJsxFlowElement', 'footnoteDefinition']);

function htmlFlow(kids: Md[]) {
  const closer = (from: number, name: string) => {
    for (let j = from; j < kids.length; j++) {
      const t = kids[j].type === 'html' ? simpleTag(kids[j].value) : null;
      if (t && t.closing && t.name === name) return j;
    }
    return -1;
  };
  const between = (a: number, b: number) => (kids.slice(a, b).every((k) => FLOW_CONTENT.has(k.type)) ? kids.slice(a, b) : null);
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i];
    if (k.type === 'paragraph' && !k.children?.length && k.position && k.position.start.offset === k.position.end.offset) {
      kids.splice(i--, 1);
      continue;
    }
    if (k.type !== 'html') continue;
    const table = new HtmlTable();
    if (table.parse(k.value) && table.result()) {
      kids[i] = table.result()!;
      continue;
    }
    const info = simpleTag(k.value);
    if (info && !info.closing && ((info.name === 'a' && info.selfClosing) || info.name === 'br' || info.name === 'wbr')) {
      kids[i] = flow(info.name, [], attrs(info.attributes));
      continue;
    }
    const d = /^<\s*details\b([^>]*)>(?:\s*<\s*summary\b[^>]*>(.*?)<\/\s*summary\s*>)?\s*$/is.exec(k.value ?? '');
    if (d) {
      const close = closer(i + 1, 'details'), inner = close < 0 ? null : between(i + 1, close);
      if (!inner) continue;
      const a = htmlAttributes(d[1]), open = a.some(([n]) => n === 'open');
      const el = flow('details', [], attrs(a.filter(([n]) => n !== 'open')));
      if (open) el.attributes!.push(attribute('open', ''));
      const summary = (d[2] ?? '').replace(/<[^>]*>/g, '').trim();
      if (summary) el.children!.push(flow('summary', [{ type: 'paragraph', children: [text(summary)] }]));
      el.children!.push(...inner);
      normalizeHtml(el);
      kids.splice(i, close - i + 1, el);
      continue;
    }
    if (!info || info.closing || info.selfClosing || info.name !== 'div') continue;
    const close = closer(i + 1, 'div'), inner = close < 0 ? null : between(i + 1, close);
    if (!inner) continue;
    const el = flow(info.name, inner, attrs(info.attributes));
    normalizeHtml(el);
    kids.splice(i, close - i + 1, el);
  }
}

// ---------------------------------------------------------------- tables (MarkdownTableEnhancer)

interface Cell extends Md { attrs?: [string, string][]; colspan?: number; rowspan?: number; atRow?: number; atCol?: number }

const ATTR_DEF = /^\s*\{:\s*([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*?)\s*}\s*$/;
const INLINE_ATTRS = /\s*\{:\s*(.*?)\s*}\s*$/;
const SAFE = new Set(['id', 'class', 'style', 'align', 'valign', 'color', 'bgcolor', 'background', 'widths']);
const isAttrDef = (s: string) => /^\{:\s*[A-Za-z][A-Za-z0-9_-]*\s*:/.test(s.trim());

function setAttr(list: [string, string][], k: string, v: string) {
  const i = list.findIndex(([n]) => n === k);
  if (i >= 0) list[i] = [k, v];
  else list.push([k, v]);
}

function parseAttrs(src: string, defs: Map<string, string>, depth = 0): [string, string][] {
  if (!src.trim() || depth > 8) return [];
  const out: [string, string][] = [], tokens: string[] = [];
  let tok = '', q = '';
  for (const c of src) {
    if (q) {
      tok += c;
      if (c === q) q = '';
    } else if (c === '"' || c === "'") {
      q = c;
      tok += c;
    } else if (/\s/.test(c)) {
      if (tok) tokens.push(tok);
      tok = '';
    } else tok += c;
  }
  if (tok) tokens.push(tok);
  for (const t of tokens) {
    if (t.startsWith('#') && t.length > 1) setAttr(out, 'id', t.slice(1));
    else if (t.startsWith('.') && t.length > 1) {
      const was = out.find(([n]) => n === 'class')?.[1];
      setAttr(out, 'class', was ? `${was} ${t.slice(1)}` : t.slice(1));
    } else {
      const eq = t.indexOf('=');
      if (eq > 0) {
        const k = t.slice(0, eq).toLowerCase();
        let v = t.slice(eq + 1);
        if (v.length >= 2 && ((v[0] === '"' && v.endsWith('"')) || (v[0] === "'" && v.endsWith("'")))) v = v.slice(1, -1);
        if (SAFE.has(k)) setAttr(out, k, v);
      } else if (defs.has(t)) for (const [k, v] of parseAttrs(defs.get(t)!, defs, depth + 1)) setAttr(out, k, v);
    }
  }
  return out;
}

function metaLine(s: string, defs: Map<string, string>): [string, string][] {
  const m = INLINE_ATTRS.exec(s.trim());
  if (!m || m.index !== 0 || isAttrDef(s)) return [];
  return parseAttrs(m[1], defs);
}

const paraText = (p: Md) => (p.children ?? []).filter((c) => c.type === 'text').map((c) => c.value).join('').trim();

function tableMeta(parent: Md, defs: Map<string, string>) {
  const kids = parent.children ?? [];
  for (let i = 0; i < kids.length; i++) {
    const t = kids[i];
    if (t.type !== 'table') continue;
    const tattrs = ((t.attrs as [string, string][]) ??= []);
    for (const at of [i - 1, i + 1]) {
      const p = kids[at];
      if (p?.type !== 'paragraph') continue;
      const s = paraText(p), a = metaLine(s, defs);
      if (!isAttrDef(s) && !a.length) continue;
      for (const [k, v] of a) setAttr(tattrs, k, v);
      kids.splice(at, 1);
      if (at < i) i--;
    }
    const rows = t.children!, last = rows[rows.length - 1];
    if (last) {
      const s = last.children!.map(textOf).join(' ').trim(), a = metaLine(s, defs);
      if (isAttrDef(s) || a.length) {
        for (const [k, v] of a) setAttr(tattrs, k, v);
        rows.pop();
      }
    }
  }
}

/** Takes `prefix` off the cell's first text that has it after its spaces. */
function stripPrefix(cell: Md, prefix: string): boolean {
  for (const c of cell.children ?? []) {
    if (c.type !== 'text') continue;
    const v = c.value!, s = v.length - v.trimStart().length;
    if (v.startsWith(prefix, s)) {
      c.value = v.slice(0, s) + v.slice(s + prefix.length);
      return true;
    }
  }
  return false;
}
function lastText(cell: Md): Md | undefined {
  const k = cell.children ?? [];
  for (let i = k.length - 1; i >= 0; i--) if (k[i].type === 'text') return k[i];
}
function stripTrailing(cell: Md, ch: string) {
  const t = lastText(cell);
  if (!t) return;
  const v = t.value!, e = v.trimEnd().length;
  if (e > 0 && v[e - 1] === ch) t.value = v.slice(0, e - 1) + v.slice(e);
}
function appendCell(target: Md, more: Md) {
  if (!more.children!.length) return;
  if (target.children!.length) target.children!.push({ type: 'break' });
  target.children!.push(...more.children!);
}
const continues = (line: string) => {
  let e = line.trimEnd().length, n = 0;
  while (e > 0 && line[e - 1] === '\\') {
    n++;
    e--;
  }
  return n % 2 === 1;
};

function rawCells(line: string): { cont: boolean }[] {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  const out: { cont: boolean }[] = [];
  let value = '';
  for (let i = 0; i < t.length;) {
    if (t[i] === '\\' && i + 1 < t.length) {
      value += t[i] + t[i + 1];
      i += 2;
      continue;
    }
    if (t[i] !== '|') {
      value += t[i++];
      continue;
    }
    let e = i + 1;
    while (e < t.length && t[e] === '|') e++;
    out.push({ cont: false });
    value = '';
    for (let n = 1; n < e - i; n++) out.push({ cont: true });
    i = e;
  }
  if (value) out.push({ cont: false });
  return out;
}

function enhanceTable(t: Md, src: string[], defs: Map<string, string>) {
  const rows = t.children as Md[];
  if (rows.length > 4096 || rows.some((r) => r.children!.length > 2048)) return;
  const lineOf = (r: Md) => (r.position ? r.position.start.line - 1 : -1);
  for (let i = 0; i + 1 < rows.length;) {
    const l = lineOf(rows[i]);
    if (l < 0 || l >= src.length || !continues(src[l])) {
      i++;
      continue;
    }
    const targets = rows[i].children!, adds = rows[i + 1].children!;
    for (let c = 0; c < Math.max(targets.length, adds.length); c++) {
      if (c >= targets.length) targets.push(adds[c]);
      else if (c < adds.length) {
        stripTrailing(targets[c], '\\');
        appendCell(targets[c], adds[c]);
      }
    }
    rows.splice(i + 1, 1);
  }
  for (const r of rows) for (const c of r.children!) stripTrailing(c, '\\');
  if (rows.length && rows[0].children!.some((c) => textOf(c).includes(HEADERLESS))) {
    t.headerless = true;
    rows.shift();
  }
  let active: Cell[] = [], previous: Cell[] = [];
  const covers = (c: Cell, col: number) => col >= c.atCol! && col < c.atCol! + c.colspan!;
  rows.forEach((row, r) => {
    const cells = [...row.children!] as Cell[];
    const l = lineOf(row), raw = l >= 0 && l < src.length ? rawCells(src[l]) : [];
    const kept: Cell[] = [], coverage = [...active];
    let ri = 0, cursor = 0;
    for (let si = 0; si < cells.length; si++) {
      const cell = cells[si];
      if (raw[ri]?.cont && !textOf(cell).trim()) {
        ri++;
        continue;
      }
      cell.attrs ??= [];
      const m = INLINE_ATTRS.exec(textOf(cell));
      if (m) {
        for (const [k, v] of parseAttrs(m[1], defs)) setAttr(cell.attrs, k, v);
        const lt = lastText(cell);
        if (lt) {
          const m2 = INLINE_ATTRS.exec(lt.value!);
          if (m2) lt.value = lt.value!.slice(0, m2.index);
        }
      }
      const up = stripPrefix(cell, '^^');
      const s = textOf(cell).trim(), left = s.startsWith(':'), right = s.endsWith(':');
      if (left || right) {
        setAttr(cell.attrs, 'align', left && right ? 'center' : left ? 'left' : 'right');
        if (left) stripPrefix(cell, ':');
        if (right) stripTrailing(cell, ':');
      }
      let span = 1;
      ri++;
      while (ri < raw.length && raw[ri].cont) {
        span++;
        ri++;
        if (si + 1 < cells.length && !textOf(cells[si + 1]).trim()) si++;
      }
      if (up) {
        let target: Cell | null = null;
        for (const p of previous) if (covers(p, cursor) && (!target || p.atRow! > target.atRow!)) target = p;
        if (target) {
          appendCell(target, cell);
          target.rowspan!++;
          for (const [k, v] of cell.attrs) setAttr(target.attrs!, k, v);
          if (!coverage.includes(target)) coverage.push(target);
          cursor = target.atCol! + target.colspan!;
          continue;
        }
      }
      while (coverage.some((c) => covers(c, cursor))) cursor++;
      cell.colspan = Math.max(1, span);
      cell.rowspan = Math.max(1, cell.rowspan ?? 1);
      cell.atRow = r;
      cell.atCol = cursor;
      kept.push(cell);
      cursor += cell.colspan;
    }
    row.children = kept;
    previous = [...coverage, ...kept];
    active = coverage.filter((c) => r + 1 < c.atRow! + c.rowspan!);
  });
}

function tables(root: Md, source: string) {
  const defs = new Map<string, string>();
  for (const l of lines(source)) {
    const m = ATTR_DEF.exec(l);
    if (m) defs.set(m[1], defs.has(m[1]) ? `${defs.get(m[1])} ${m[2]}` : m[2]);
  }
  const src = lines(source);
  tableMeta(root, defs);
  const visit = (n: Md) => {
    if (n.children) tableMeta(n, defs);
    if (n.type === 'table') enhanceTable(n, src, defs);
    for (const c of [...(n.children ?? [])]) visit(c);
  };
  visit(root);
}

// ---------------------------------------------------------------- Markdown to MDX tags (MdAstToMdxConverter)

const PHRASING_NAMES = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'summary', 'a', 'strong', 'em', 'del', 'u', 'wavy', 'dotted', 'mark', 'code', 'span']);
type Defs = Map<string, { url: string; title: string | null }>;

function convert(parent: Md, defs: Defs) {
  for (const c of [...(parent.children ?? [])]) if (c.children) convert(c, defs);
  const phrasing = parent.type === 'paragraph' || parent.type === 'mdxJsxTextElement' || parent.type === 'tableCell' ||
    (parent.type === 'mdxJsxFlowElement' && PHRASING_NAMES.has(parent.name ?? '')) || /^(link|strong|emphasis|delete|heading)$/.test(parent.type);
  if (phrasing) convertPhrasing(parent.children!, defs);
  else if (parent.children) convertFlow(parent.children, defs);
}

const WRAP: Record<string, string> = { strong: 'strong', emphasis: 'em', delete: 'del', underline: 'u', wavy: 'wavy', dotted: 'dotted', mark: 'mark' };

function convertPhrasing(kids: Md[], defs: Defs) {
  for (let i = 0; i < kids.length; i++) {
    const c = kids[i];
    let r: Md | null = null;
    if (WRAP[c.type]) r = inline(WRAP[c.type], c.children);
    else if (c.type === 'link') r = inline('a', c.children, [attribute('href', c.url)]);
    else if (c.type === 'linkReference') r = inline('a', c.children, [attribute('href', defs.get(c.identifier as string)?.url ?? '')]);
    else if (c.type === 'image') {
      r = inline('img', [], [attribute('src', c.url)]);
      if (c.alt != null) r.attributes!.push(attribute('alt', c.alt));
      if (c.title != null) r.attributes!.push(attribute('title', c.title));
    } else if (c.type === 'imageReference') {
      const d = defs.get(c.identifier as string);
      r = inline('img', [], [attribute('src', d?.url ?? '')]);
      if (d?.title != null) r.attributes!.push(attribute('title', d.title));
      if (c.alt != null) r.attributes!.push(attribute('alt', c.alt));
    } else if (c.type === 'inlineCode') r = inline('code', [text(c.value!)]);
    else if (c.type === 'html') r = inline('span', [text(c.value!)]);
    else if (c.type === 'break') r = inline('br');
    else if (c.type === 'paragraph') r = flow('p', c.children);
    if (r) {
      kids[i] = r;
      convert(r, defs);
    }
  }
}

function convertFlow(kids: Md[], defs: Defs) {
  for (let i = 0; i < kids.length; i++) {
    const c = kids[i];
    let r: Md | null = null;
    if (c.type === 'paragraph') {
      const only = c.children!.length === 1 && c.children![0].type === 'text' ? c.children![0].value!.trim() : null;
      r = only && only.startsWith('{:') && only.endsWith('}') ? flow('table-meta', [], [attribute('content', only)]) : flow('p', c.children);
    } else if (c.type === 'heading') r = flow(`h${c.depth}`, c.children, [expr('depth', c.depth as number)]);
    else if (c.type === 'list') {
      r = flow(c.ordered ? 'ol' : 'ul', c.children);
      if (c.ordered && c.start !== 1) r.attributes!.push(expr('start', (c.start as number) ?? 1));
    } else if (c.type === 'listItem') r = flow('li', c.children);
    else if (c.type === 'code') {
      r = flow('pre', [text(c.value!)]);
      if (c.lang != null) r.attributes!.push(attribute('lang', c.lang));
      if (c.meta != null) r.attributes!.push(attribute('meta', c.meta));
    } else if (c.type === 'blockquote') r = flow('blockquote', c.children);
    else if (c.type === 'table') {
      r = flow('table', c.children);
      const align = (c.align as (string | null)[] | undefined) ?? [];
      if (align.length) r.attributes!.push(attribute('align', align.map((a) => a ?? 'none').join(',')));
      for (const [k, v] of (c.attrs as [string, string][]) ?? []) r.attributes!.push(attribute(k, v));
      if (c.headerless) r.attributes!.push(attribute('header', 'false'));
    } else if (c.type === 'tableRow') r = flow('tr', c.children);
    else if (c.type === 'tableCell') {
      const cell = c as Cell;
      r = flow('td', c.children);
      if ((cell.colspan ?? 1) > 1) r.attributes!.push(expr('colspan', cell.colspan!));
      if ((cell.rowspan ?? 1) > 1) r.attributes!.push(expr('rowspan', cell.rowspan!));
      for (const [k, v] of cell.attrs ?? []) r.attributes!.push(attribute(k, v));
    } else if (c.type === 'thematicBreak') r = flow('hr');
    else if (c.type === 'definition') {
      r = flow('definition');
      if (c.identifier != null) r.attributes!.push(attribute('identifier', c.identifier));
      if (c.url != null) r.attributes!.push(attribute('url', c.url));
      if (c.title != null) r.attributes!.push(attribute('title', c.title));
    } else if (c.type === 'yaml') {
      kids.splice(i--, 1);
      continue;
    } else if (c.type === 'html') r = flow('div', [text(c.value!)]);
    if (r) {
      kids[i] = r;
      convert(r, defs);
    }
  }
}

// ---------------------------------------------------------------- the page

const PARSE = {
  extensions: [mdxJsx, frontmatter(['yaml']), gfmTable(), gfmStrikethrough(), ...PAIRS.map((p) => p.syntax)],
  mdastExtensions: [mdxJsxFromMarkdown(), frontmatterFromMarkdown(['yaml']), gfmTableFromMarkdown(), gfmStrikethroughFromMarkdown(), ...PAIRS.map((p) => p.mdast)],
};

/** Only what JSON keeps: no positions or working fields, no empty values. */
function clean(n: Md): GuideNode {
  if (n.type === 'text') return { type: 'text', value: n.value };
  const out: GuideNode = { type: n.type };
  if (n.children) out.children = n.children.map(clean);
  if (n.type === 'mdxJsxFlowElement' || n.type === 'mdxJsxTextElement') {
    out.name = n.name ?? undefined;
    out.attributes = (n.attributes ?? []).map((a) => (a.value === null || a.value === undefined ? { type: a.type, name: a.name } : { ...a })) as GuideNode['attributes'];
  }
  return out;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number) => String(n).padStart(2, '0');
/** YAML dates as the exporter writes them (Java's Date.toString in UTC). */
function javaDates(v: unknown): unknown {
  if (v instanceof Date) {
    if (isNaN(+v)) return String(v);
    return `${DAYS[v.getUTCDay()]} ${MONTHS[v.getUTCMonth()]} ${two(v.getUTCDate())} ${two(v.getUTCHours())}:${two(v.getUTCMinutes())}:${two(v.getUTCSeconds())} UTC ${v.getUTCFullYear()}`;
  }
  if (Array.isArray(v)) return v.map(javaDates);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, javaDates(x)]));
  return v;
}

function navigationOf(fm: Record<string, unknown>): ParsedPage['navigation'] {
  const nav = fm.navigation;
  if (!nav || typeof nav !== 'object' || Array.isArray(nav)) return null;
  const n = nav as Record<string, unknown>;
  if (typeof n.title !== 'string' && typeof n.title !== 'number') return null;
  const position = Math.trunc(Number(n.position ?? 0)) || 0;
  return {
    title: String(n.title), position,
    ...(n.parent != null ? { parent: String(n.parent) } : {}),
    ...(n.icon != null ? { icon: String(n.icon) } : {}),
  };
}

/** The source line holding `text` nearest to `line`: footnotes, headerless tables and formulas move lines before parsing. */
function sourceLine(source: string, text: string, line: number): number {
  let best = line, gap = Infinity;
  source.replace(/\r\n?/g, '\n').split('\n').forEach((l, i) => {
    if (l.includes(text) && Math.abs(i + 1 - line) < gap) [best, gap] = [i + 1, Math.abs(i + 1 - line)];
  });
  return best;
}

/** Throws on what GuideNH would show as a broken page, and on what this reader can't follow. */
export function parsePage(source: string): ParsedPage {
  let src = source.replace(/\r\n?/g, '\n');
  src = footnotes(src);
  const normalized = headerless(src);
  const formulas: string[] = [];
  let masked = normalized.replace(LATEX, (_, f: string) => `$$${placeholder(formulas.push(f) - 1)}$$`);
  masked = maskComments(masked);
  let root: Md;
  try {
    root = fromMarkdown(masked, PARSE) as unknown as Md;
  } catch (e) {
    throw e instanceof TagError ? new TagError(sourceLine(source, e.tag, e.line), e.tag, e.why) : e;
  }
  if (formulas.length) {
    const restore = (s: string) => s.replace(/\ue000GUIDENH_LATEX_(\d+)_\ue001/g, (m, i: string) => formulas[+i] ?? m);
    const walk = (n: Md) => {
      if (typeof n.value === 'string') n.value = restore(n.value);
      for (const a of n.attributes ?? []) {
        if (typeof a.value === 'string') a.value = restore(a.value);
        else if (a.value && typeof a.value === 'object') (a.value as { value: string }).value = restore((a.value as { value: string }).value);
      }
      for (const c of n.children ?? []) walk(c);
    };
    walk(root);
  }
  normalizeHtml(root);
  tables(root, normalized);
  const defs: Defs = new Map();
  for (const n of root.children!) if (n.type === 'definition' && !defs.has(n.identifier as string)) defs.set(n.identifier as string, { url: n.url as string, title: (n.title as string) ?? null });
  let fm: Record<string, unknown> = {};
  const yaml = root.children!.find((c) => c.type === 'yaml');
  if (yaml) {
    let got: unknown;
    try {
      got = load(yaml.value ?? '', { schema: YAML11_SCHEMA });
    } catch (e) {
      const { mark, reason } = e as { mark?: { line: number }; reason?: string };
      throw mark && reason ? new Error(`Line ${mark.line + 2}: front matter: ${reason}`) : e;
    }
    if (got !== null && got !== undefined) {
      if (typeof got !== 'object' || Array.isArray(got)) throw new Error('Line 2: front matter has to be names with values');
      fm = javaDates(got) as Record<string, unknown>;
    }
  }
  convert(root, defs);
  const { navigation: _, ...rest } = fm;
  return { frontmatter: rest, navigation: navigationOf(fm), tree: clean(root) as ParsedPage['tree'] };
}
