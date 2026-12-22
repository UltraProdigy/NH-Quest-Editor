// Lays a guide page out at a width, as GuideNH does in game (its spacings, colours and text sizes), into a
// flat list of things to draw. Free of the browser: the font comes in through `Env`.
// What the site can't draw yet (scenes, charts) is a framed note; unknown tags show their text.

import {
  attr, num, plain, parseTags, resolveLink, slug, titleOf, itemKeyOf, type GuideNode, type GuideLink, type PageEntry,
} from './model.ts';
import { questIdOf } from './lookup.ts';
import { isUsage, RECIPES, type Shown } from './recipes.ts';

/** The recipes of a tag with the size of each one's box, or what to say when there are none. */
export interface Recipes {
  boxes: (Shown & { w: number; h: number })[];
  /** The item has more than these. */
  more: boolean;
  fallback?: string;
}

export interface Env {
  /** Width of a line of text with § codes. */
  width(s: string): number;
  /** Turns & codes into § codes, as the game's font does; an escaped & becomes \ue000. */
  convert(s: string): string;
  /** The page's id, and the pages links and lists can lead to. */
  page: string;
  entry(id: string): PageEntry | undefined;
  children(id: string): PageEntry[];
  itemName(key: string): string | undefined;
  /** The page that is about an item, or the list of them when there are several. */
  itemPage(key: string): GuideLink | null;
  quest(id: string): { name: string; tip: string[] } | null;
  /** null: not looked up yet. */
  recipes(tag: GuideNode): Recipes | null;
}

/** item: the item it stands for, whose recipes and usages it opens. late: part of a recipe tag, which changes once its recipes load. */
export type Op = { x: number; y: number; w: number; h: number; link?: GuideLink; tip?: string[]; item?: string; late?: boolean } & (
  | { kind: 'text'; text: string; scale: number; color: number }
  | { kind: 'rect'; color: number }
  /** crop: in the original picture's pixels, whose width is `natural`. */
  | { kind: 'pic'; src: string; crop: [number, number, number, number]; natural: number }
  | { kind: 'item'; key: string }
  | { kind: 'anchor'; name: string }
  /** about: the tag's item, which NEI lists the recipe under. */
  | { kind: 'recipe'; of: Shown; scale: number; about: string }
  /** Stands in for a tag whose recipes aren't known. */
  | { kind: 'wait'; tag: GuideNode }
);

const GAP = 5;
const LINE = 10;
/** Narrowest text beside a float; under it the float gets lines of its own. */
const MIN_BESIDE = 90;

const LINK = 0xff00d5ff;
const BODY = 0xffd2d2d2;
const NOTE = 0xff9a9a9a;
/** Between recipes side by side, at most this many. */
const RECIPE_GAP = 4;
const RECIPE_COLS = 4;
/** Items without a page of their own. */
const GRAY = 0xffaaaaaa;
const RED = 0xffff5555;
const BORDER = 0xff7c7c7c;
const ALERTS: Record<string, [title: string, color: number]> = {
  NOTE: ['ⓘ Note', 0xff638ef1],
  TIP: ['✦ Tip', 0xff61b75d],
  IMPORTANT: ['➤ Important', 0xff8755dd],
  WARNING: ['⚠ Warning', 0xffc79d3e],
  CAUTION: ['☢ Caution', 0xffe46150],
};
const NAMED: Record<string, number> = {
  black: 0x000000, dark_blue: 0x0000aa, dark_green: 0x00aa00, dark_aqua: 0x00aaaa, dark_red: 0xaa0000, dark_purple: 0xaa00aa,
  gold: 0xffaa00, gray: 0xaaaaaa, dark_gray: 0x555555, blue: 0x5555ff, green: 0x55ff55, aqua: 0x55ffff, red: 0xff5555,
  light_purple: 0xff55ff, yellow: 0xffff55, white: 0xffffff, link: 0x00d5ff, body_text: 0xd2d2d2,
};
const HEADINGS: Record<string, { scale: number; bold?: boolean; color?: number; line?: number }> = {
  h1: { scale: 1.3, bold: true, color: 0xffffffff, line: 0x7fffffff },
  h2: { scale: 1.1, line: 0x7fd2d2d2 },
  h3: { scale: 1.17 },
  h4: { scale: 1.1, bold: true },
  h5: { scale: 1, bold: true },
  h6: { scale: 1 },
};
/** Tags drawn in the flow of the text even where they stand alone. */
const INLINE = new Set([
  'a', 'strong', 'b', 'em', 'i', 'u', 'del', 's', 'code', 'kbd', 'sup', 'sub', 'br', 'img', 'Color', 'Tooltip', 'ItemLink', 'ItemImage', 'BlockImage',
  'FluidLink', 'FluidImage', 'ItemIcon', 'FluidIcon', 'FloatingImage', 'KeyBind', 'PlayerName', 'QuestLink',
]);
const SKIPPED = /^(IncludeOnly|summary|\w*Annotation|SoundArea)$/;
const CHARTS = /^(FunctionGraph|\w+Chart|Mermaid)$/;
const SCENES = /^(GameScene|StructureView|Scene)$/;

interface Style {
  scale: number;
  color: number;
  /** § codes for bold and the like. */
  codes: string;
  align: 0 | 1 | 2;
  code?: boolean;
  link?: GuideLink;
  tip?: string[];
  item?: string;
}
const BASE: Style = { scale: 1, color: BODY, codes: '', align: 0 };

type Box = { w: number; h: number; ops: Op[] };
type Tok =
  | { k: 'word'; s: string; fmt: string; st: Style; w: number }
  | { k: 'space'; fmt: string; st: Style; w: number }
  /** glued: on one line with the word after it. */
  | { k: 'box'; w: number; box: Box; glued?: boolean }
  | { k: 'float'; side: 0 | 1; box: Box }
  | { k: 'br'; clear: boolean };

/** Pictures and boxes that text runs beside. */
class Floats {
  private list: { side: 0 | 1; x0: number; x1: number; y0: number; y1: number }[] = [];
  /** The free part of [x0, x1] for something `h` tall at y. */
  range(y: number, h: number, x0: number, x1: number): [number, number] {
    for (const f of this.list) {
      if (f.y0 >= y + h || f.y1 <= y) continue;
      if (f.side === 0) x0 = Math.max(x0, f.x1);
      else x1 = Math.min(x1, f.x0);
    }
    return [x0, x1];
  }
  /** The bottom of the first float to end after y (y when there is none). */
  next(y: number) {
    const ends = this.list.filter((f) => f.y1 > y).map((f) => f.y1);
    return ends.length ? Math.min(...ends) : y;
  }
  bottom(y: number) {
    return this.list.reduce((b, f) => Math.max(b, f.y1), y);
  }
  /** Where a float of this size goes at y or below. */
  place(side: 0 | 1, w: number, h: number, y: number, x0: number, x1: number): [number, number] {
    let [l, r] = this.range(y, h, x0, x1);
    while (r - l < w && this.next(y) > y) {
      y = this.next(y);
      [l, r] = this.range(y, h, x0, x1);
    }
    const x = side === 0 ? l : r - w;
    this.list.push(side === 0 ? { side, x0: x, x1: x + w + 5, y0: y, y1: y + h + 5 } : { side, x0: x - 5, x1: x + w, y0: y, y1: y + h + 5 });
    return [x, y];
  }
}

const move = (ops: Op[], dx: number, dy: number) => {
  for (const o of ops) {
    o.x += dx;
    o.y += dy;
  }
  return ops;
};

function parseColor(n: GuideNode, was: number): number {
  const id = attr(n, 'id');
  if (id !== undefined) {
    const c = NAMED[id.toLowerCase()];
    return c === undefined ? was : (0xff000000 | c) >>> 0;
  }
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{8})$/i.exec(attr(n, 'color') ?? '');
  if (!m) return was;
  const v = parseInt(m[1], 16);
  return (m[1].length === 6 ? 0xff000000 | v : v) >>> 0;
}

class Layout {
  ops: Op[] = [];
  private env: Env;
  constructor(env: Env) {
    this.env = env;
  }

  /** Lays something out on its own, at 0, 0. */
  private apart(fn: () => { y: number; used: number }): Box {
    const outer = this.ops;
    this.ops = [];
    const r = fn();
    const box = { w: Math.ceil(r.used), h: Math.ceil(r.y), ops: this.ops };
    this.ops = outer;
    return box;
  }

  private rect(x: number, y: number, w: number, h: number, color: number) {
    const o: Op = { kind: 'rect', x, y, w, h, color };
    this.ops.push(o);
    return o;
  }

  // -------------------------------------------------------------- text

  /** The words of a text, each with the § codes in force. */
  private words(text: string, st: Style, out: Tok[]) {
    const s = this.env.convert(text);
    let fmt = '';
    let word = '';
    const w = (t: string) => this.env.width(st.codes + fmt + t) * st.scale;
    const end = () => {
      if (word) out.push({ k: 'word', s: word, fmt, st, w: w(word) });
      word = '';
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '§' && i + 1 < s.length) {
        end();
        const f = s[i + 1].toLowerCase();
        const n = f === 'x' ? 14 : f === 'g' ? 30 : 2;
        const code = s.slice(i, i + n);
        if (f === 'r') fmt = '';
        else fmt = /[0-9a-fxgq]/.test(f) ? code : fmt + code;
        i += n - 1;
      } else if (/\s/.test(c) && c !== '\u00a0') {
        end();
        if (out[out.length - 1]?.k !== 'space') out.push({ k: 'space', fmt, st, w: w(' ') });
      } else word += c;
    }
    end();
  }

  /** The item or fluid a tag names; undefined for a template's own page, which names none yet. */
  private keyOf(n: GuideNode): string | undefined {
    const id = attr(n, 'id')?.trim();
    if (n.ref?.item) return n.ref.item;
    if (n.ref?.fluid) return `fluid:${n.ref.fluid}`;
    if (!id && attr(n, 'fluid')) return `fluid:${attr(n, 'fluid')!.trim().toLowerCase()}`;
    if (!id || id.includes('<Param')) return undefined;
    return n.name?.startsWith('Fluid') ? `fluid:${id.toLowerCase()}` : itemKeyOf(id);
  }
  /** A tag's item and its tooltip, for its icon and words. */
  private about(n: GuideNode): Partial<Style> {
    const hidden = (attr(n, 'noTooltip') ?? 'false') !== 'false' || attr(n, 'showTooltip') === 'false';
    return { item: this.keyOf(n), tip: hidden ? undefined : [this.nameOf(n)] };
  }
  /** Where an item's link leads: what it says itself, else the item's page unless that is this one. */
  private pageOf(n: GuideNode): GuideLink | null {
    const to = attr(n, 'linksTo');
    const link = to ? resolveLink(to, this.env.page, (id) => !!this.env.entry(id)) : null;
    if (link) return link;
    const key = this.keyOf(n);
    const page = key ? this.env.itemPage(key) : null;
    return page && (page.page !== this.env.page || page.anchor) ? { ...page } : null;
  }

  private itemBox(n: GuideNode, st: Style, size: number, glued = false): Tok {
    const op: Op = { kind: 'item', key: this.keyOf(n) ?? ':', x: 0, y: 0, w: size, h: size, link: st.link, ...this.about(n) };
    return { k: 'box', w: size, glued, box: { w: size, h: size, ops: [op] } };
  }
  private nameOf(n: GuideNode): string {
    const id = attr(n, 'id') ?? '';
    // A template's own page names no item yet.
    if (id.includes('<Param')) return 'an item';
    if (!id && attr(n, 'fluid')) return this.env.itemName(`fluid:${attr(n, 'fluid')!.toLowerCase()}`) ?? attr(n, 'fluid')!;
    return n.ref?.name ?? this.env.itemName(itemKeyOf(id)) ?? id;
  }

  private picture(n: GuideNode, st: Style, w: number): Tok | null {
    const title = attr(n, 'title') ?? attr(n, 'alt');
    const notes = (n.children ?? []).filter((c) => c.name === 'ImageAnnotation').map((c) => plain(c).replace(/<[^>]*>/g, '').trim()).filter(Boolean);
    const tip = notes.length ? notes : title ? [title] : undefined;
    const [nw, nh] = n.assetSize ?? [num(n, 'w') ?? 64, num(n, 'h') ?? 64];
    const cw = num(n, 'width') ?? num(n, 'w'), ch = num(n, 'height') ?? num(n, 'h');
    // width and height are the part of the picture shown (with x and y), not its size on the page.
    const crop: [number, number, number, number] = cw && ch ? [num(n, 'x') ?? 0, num(n, 'y') ?? 0, Math.min(cw, nw), Math.min(ch, nh)] : [0, 0, nw, nh];
    if (!n.asset && !n.assetSize && !cw) return null;
    const dw = num(n, 'displayWidth'), dh = num(n, 'displayHeight');
    let pw = dw ?? (dh ? (dh * crop[2]) / crop[3] : crop[2] * 0.25 * (num(n, 'scaleX') ?? 1));
    let ph = dh ?? (dw ? (dw * crop[3]) / crop[2] : crop[3] * 0.25 * (num(n, 'scaleY') ?? 1));
    if (pw > w) {
      ph *= w / pw;
      pw = w;
    }
    pw = Math.max(1, Math.round(pw));
    ph = Math.max(1, Math.round(ph));
    const op: Op = { kind: 'pic', src: n.asset ?? '', crop, natural: nw, x: 0, y: 0, w: pw, h: ph, link: st.link, tip };
    const box = { w: pw, h: ph, ops: [op] };
    if (n.name !== 'FloatingImage' || attr(n, 'wrap') === 'inline') return { k: 'box', w: pw, box };
    return { k: 'float', side: attr(n, 'align') === 'right' ? 1 : 0, box };
  }

  private inline(nodes: GuideNode[], st: Style, w: number, out: Tok[] = []): Tok[] {
    for (const n of nodes) {
      if (n.value !== undefined) {
        this.words(n.value, st, out);
        continue;
      }
      const kids = n.children ?? [];
      const go = (more: Partial<Style>) => this.inline(kids, { ...st, ...more }, w, out);
      const name = n.name ?? '';
      if (SKIPPED.test(name)) continue;
      switch (name) {
        case 'strong': case 'b': go({ codes: st.codes + '§l' }); break;
        case 'em': case 'i': go({ codes: st.codes + '§o' }); break;
        case 'u': go({ codes: st.codes + '§n' }); break;
        case 'del': case 's': go({ codes: st.codes + '§m' }); break;
        case 'code': go({ color: 0xffe6edf3, code: true }); break;
        case 'kbd': go({ codes: st.codes + '§l', color: 0xffe8edf5 }); break;
        case 'Color': go({ color: parseColor(n, st.color) }); break;
        case 'br': out.push({ k: 'br', clear: /all|left|right/.test(attr(n, 'clear') ?? '') }); break;
        case 'a': {
          const href = attr(n, 'href');
          const link = href ? resolveLink(href, this.env.page, (id) => !!this.env.entry(id)) : null;
          if (!link) go(href ? { tip: ['§7This page isn\'t in the guide'] } : {});
          else {
            const to = link.page && this.env.entry(link.page);
            go({ link, color: LINK, tip: [link.url ? `§9${link.url}` : to ? titleOf(to) : ''] });
          }
          break;
        }
        case 'Tooltip': {
          const tip = plain(n).trim();
          this.words(attr(n, 'label') ?? tip, { ...st, codes: st.codes + '§n', tip: tip ? [tip] : undefined }, out);
          break;
        }
        case 'ItemLink': case 'FluidLink': {
          const icon = attr(n, 'showIcon');
          const link = this.pageOf(n);
          const own: Style = { ...st, ...this.about(n), ...(link ? { link, color: LINK } : { color: GRAY, codes: st.codes + '§o' }) };
          const text = attr(n, 'showText') !== 'false';
          if (icon && icon !== 'false' && icon !== 'none') {
            out.push(this.itemBox(n, own, Math.max(8, Math.round(10 * st.scale)), text));
            if (text) this.words('\u00a0', own, out);
          }
          if (!text) break;
          if (kids.length) this.inline(kids, own, w, out);
          else this.words(this.nameOf(n), own, out);
          break;
        }
        case 'ItemImage': case 'FluidImage': case 'BlockImage': case 'ItemIcon': case 'FluidIcon': {
          // In text an icon of 16 at scale 1; larger ones never wider than the page.
          const size = Math.max(4, Math.min(w, Math.round(16 * (num(n, 'scale') ?? 1))));
          out.push(this.itemBox(n, st, size, !!attr(n, 'label')));
          if (attr(n, 'label')) this.words(`\u00a0${this.nameOf(n)}`, { ...st, ...this.about(n) }, out);
          break;
        }
        case 'img': case 'FloatingImage': {
          const t = this.picture(n, st, w);
          if (t) out.push(t);
          else this.words(`[${attr(n, 'title') ?? attr(n, 'alt') ?? 'Picture'}]`, { ...st, color: NOTE }, out);
          break;
        }
        case 'Latex': {
          const l = n.latex;
          if (l?.src) {
            // Its text is as tall as a line at scale 1.
            const k = Math.min((LINE / (l.referenceHeight || 28)) * (num(n, 'scale') ?? 1), w / l.width);
            const bw = Math.max(1, Math.round(l.width * k)), bh = Math.max(1, Math.round(l.height * k));
            const tip = attr(n, 'tooltip');
            out.push({ k: 'box', w: bw, box: { w: bw, h: bh, ops: [{ kind: 'pic', src: l.src, crop: [0, 0, l.width, l.height], natural: l.width, x: 0, y: 0, w: bw, h: bh, tip: tip ? [tip] : undefined }] } });
          } else this.words(attr(n, 'formula') ?? '', { ...st, codes: st.codes + '§o' }, out);
          if (kids.length) go({});
          break;
        }
        case 'KeyBind':
          this.words(`[${(attr(n, 'id') ?? attr(n, 'action') ?? '').replace(/^key\.|\.desc$/g, '').replace(/[._]/g, ' ')}]`, { ...st, codes: st.codes + '§l' }, out);
          break;
        case 'PlayerName': this.words('Player', st, out); break;
        case 'QuestLink': {
          const id = questIdOf(attr(n, 'id') ?? '');
          const q = this.env.quest(id);
          const more = q ? { link: { quest: id }, color: LINK, tip: q.tip } : { codes: st.codes + '§o', color: RED, tip: ['§cThis version has no such quest'] };
          this.words(attr(n, 'text') ?? q?.name ?? 'Unknown quest', { ...st, ...more }, out);
          break;
        }
        default:
          if (RECIPES.test(name)) {
            const box = this.recipes(n, w);
            out.push({ k: 'box', w: box.w, box });
          } else go({});
      }
    }
    return out;
  }

  /** Sets text in lines from y on, beside the floats. */
  private flow(toks: Tok[], x: number, y: number, w: number, align: 0 | 1 | 2, fl: Floats): { y: number; used: number } {
    let used = 0;
    let line: Tok[] = [];
    let lw = 0;
    let space: Tok | null = null;
    let range = fl.range(y, LINE, x, x + w);
    const room = () => range[1] - range[0];
    const down = (to: number) => {
      y = to;
      range = fl.range(y, LINE, x, x + w);
    };
    const flush = () => {
      let h = LINE;
      for (const t of line) h = Math.max(h, t.k === 'word' || t.k === 'space' ? LINE * t.st.scale : t.k === 'box' ? t.box.h + 1 : 0);
      h = Math.ceil(h);
      const x0 = range[0] + (align ? Math.max(0, Math.floor((room() - lw) / (align === 1 ? 2 : 1))) : 0);
      let cx = x0;
      let run: { op: Op & { kind: 'text' }; st: Style; fmt: string } | null = null;
      for (const t of line) {
        if (t.k === 'box') {
          run = null;
          this.ops.push(...move(t.box.ops, Math.round(cx), Math.round(y + (h - t.box.h) / 2)));
          cx += t.w;
          continue;
        }
        if (t.k !== 'word' && t.k !== 'space') continue;
        const s = t.k === 'space' ? ' ' : t.s;
        if (run && run.st === t.st && run.fmt === t.fmt) {
          run.op.text += s;
          run.op.w += t.w;
        } else {
          const th = LINE * t.st.scale;
          const op: Op & { kind: 'text' } = {
            kind: 'text', text: t.st.codes + t.fmt + s, scale: t.st.scale, color: t.st.color, x: cx, y: y + (h - th) / 2, w: t.w, h: th, link: t.st.link, tip: t.st.tip, item: t.st.item,
          };
          run = { op, st: t.st, fmt: t.fmt };
          if (t.st.code) this.codeBacks.push(op);
          this.ops.push(op);
        }
        cx += t.w;
      }
      used = Math.max(used, cx - x);
      line = [];
      lw = 0;
      space = null;
      down(y + h);
    };
    const put = (unit: Exclude<Tok, { k: 'br' | 'float' | 'space' }>[]) => {
      const uw = unit.reduce((n, t) => n + t.w, 0);
      const sw = line.length && space ? (space as { w: number }).w : 0;
      if (lw + sw + uw <= room()) {
        if (line.length && space) line.push(space);
        line.push(...unit);
        lw += sw + uw;
        space = null;
        return;
      }
      if (line.length) {
        flush();
        return put(unit);
      }
      // Too wide even for a line of its own: under the floats, then in pieces.
      const next = fl.next(y);
      if (room() < w && next > y) {
        down(next);
        return put(unit);
      }
      if (unit.length > 1) {
        for (const t of unit) put([t]);
        return;
      }
      const t = unit[0];
      if (t.k === 'word' && t.s.length > 1) {
        let n = 1;
        const wide = (k: number) => this.env.width(t.st.codes + t.fmt + t.s.slice(0, k)) * t.st.scale;
        while (n + 1 < t.s.length && wide(n + 1) <= room()) n++;
        put([{ ...t, s: t.s.slice(0, n), w: Math.min(wide(n), room()) }]);
        flush();
        const s = t.s.slice(n);
        return put([{ ...t, s, w: this.env.width(t.st.codes + t.fmt + s) * t.st.scale }]);
      }
      line.push(t);
      lw += t.w;
      flush();
    };
    let unit: Exclude<Tok, { k: 'br' | 'float' | 'space' }>[] = [];
    const endUnit = () => {
      if (unit.length) put(unit);
      unit = [];
    };
    for (const t of toks) {
      if (t.k === 'word') unit.push(t);
      else if (t.k === 'box') {
        endUnit();
        if (t.glued) unit.push(t);
        else put([t]);
      } else if (t.k === 'space') {
        endUnit();
        space = t;
      } else if (t.k === 'br') {
        endUnit();
        if (!t.clear || line.length) flush();
        if (t.clear) down(fl.bottom(y));
      } else {
        endUnit();
        if (w - t.box.w < MIN_BESIDE) {
          if (line.length) flush();
          down(fl.bottom(y));
          this.ops.push(...move(t.box.ops, x + (t.side ? w - t.box.w : 0), y));
          used = Math.max(used, t.box.w);
          down(y + t.box.h + 3);
        } else {
          // A float in the middle of a line starts under it.
          const [fx, fy] = fl.place(t.side, t.box.w, t.box.h, line.length ? y + LINE : y, x, x + w);
          this.ops.push(...move(t.box.ops, fx, fy));
          used = Math.max(used, t.side ? w : fx + t.box.w - x);
          if (!line.length) down(y);
        }
      }
    }
    endUnit();
    if (line.length) flush();
    return { y, used };
  }
  /** Inline code, which gets a background once the page is laid out. */
  private codeBacks: Op[] = [];

  // -------------------------------------------------------------- blocks

  private isInline(n: GuideNode) {
    return n.value !== undefined || n.type === 'mdxJsxTextElement' || INLINE.has(n.name ?? '');
  }

  /** Blocks under each other; runs of text and inline tags between them are paragraphs. */
  blocks(nodes: GuideNode[], x: number, y: number, w: number, st: Style, fl: Floats, gap = GAP): { y: number; used: number } {
    let used = 0;
    let any = false;
    const add = (fn: (y: number) => { y: number; used: number }) => {
      const y0 = any ? y + gap : y;
      const before = this.ops.length;
      const r = fn(y0);
      used = Math.max(used, r.used);
      if (r.y > y0) {
        y = r.y;
        any = true;
      } else if (this.ops.length > before && !any) y = r.y;
    };
    for (let i = 0; i < nodes.length; ) {
      const n = nodes[i];
      if (!this.isInline(n)) {
        add((y0) => this.block(n, x, y0, w, st, fl));
        i++;
        continue;
      }
      let end = i + 1;
      // In game a tag that stands alone is a paragraph of its own.
      const alone = (m: GuideNode) => m.type === 'mdxJsxFlowElement';
      if (!alone(n)) while (end < nodes.length && this.isInline(nodes[end]) && !alone(nodes[end])) end++;
      const run = nodes.slice(i, end);
      i = end;
      if (n.name === 'a' && attr(n, 'name')) this.anchor(attr(n, 'name')!, any ? y + gap : y);
      add((y0) => this.flow(this.inline(run, st, w), x, y0, w, st.align, fl));
    }
    return { y, used };
  }

  private anchor(name: string, y: number) {
    this.ops.push({ kind: 'anchor', name: slug(name), x: 0, y, w: 0, h: 0 });
  }

  /** Room for a block that text can't wrap around: beside the floats if that's wide enough, else under them. */
  private beside(y: number, x: number, w: number, want: number, fl: Floats): [x: number, y: number, w: number] {
    for (;;) {
      const [l, r] = fl.range(y, 40, x, x + w);
      if (r - l >= Math.min(w, want) || fl.next(y) <= y) return [l, y, r - l];
      y = fl.next(y);
    }
  }

  /** Something not on the site yet, as a framed note; about an item, it opens its recipes. */
  private note(text: string, x: number, y: number, w: number, about?: GuideNode): { y: number; used: number } {
    const st: Style = { ...BASE, color: NOTE, ...(about && this.about(about)) };
    const inner = this.apart(() => {
      const toks: Tok[] = [];
      if (about) {
        toks.push(this.itemBox(about, st, 16));
        this.words('\u00a0', st, toks);
      }
      this.words(text, st, toks);
      return this.flow(toks, 0, 0, Math.max(20, w - 12), 0, new Floats());
    });
    const bw = Math.min(w, inner.w + 12), bh = inner.h + 9;
    this.rect(x, y, bw, bh, 0xff3a3a3a);
    this.rect(x + 1, y + 1, bw - 2, bh - 2, 0xff181818);
    this.ops.push(...move(inner.ops, x + 6, y + 5));
    return { y: y + bh, used: bw };
  }

  /** A tag's recipes, as many side by side as fit; one wider than the page is scaled down to it. */
  private recipes(n: GuideNode, w: number): Box {
    // A link to NEI, not recipes.
    const got = n.name === 'NeiRecipeLink' ? { boxes: [], more: false } : this.env.recipes(n);
    const note = (s: string) => (y: number) => this.note(s, 0, y, w, n);
    const name = `${isUsage(n.name ?? '') ? 'Uses' : 'Recipes'}: ${this.nameOf(n)}`;
    const box = this.apart(() => {
      if (got?.fallback && !got.boxes.length) return this.flow(this.wordsOf(got.fallback, { ...BASE, color: RED }), 0, 0, w, 0, new Floats());
      if (!got?.boxes.length) return note(got ? name : `${name} (loading)`)(0);
      const bw = Math.max(...got.boxes.map((b) => b.w));
      const cols = Math.max(1, Math.min(RECIPE_COLS, got.boxes.length, Math.floor((w + RECIPE_GAP) / (bw + RECIPE_GAP))));
      const scale = Math.min(1, w / bw);
      const ends: number[] = Array(cols).fill(0);
      for (const { w: rw, h: rh, ...of } of got.boxes) {
        // The next one goes where the most room is left.
        const c = ends.indexOf(Math.min(...ends));
        this.ops.push({ kind: 'recipe', of, scale, about: this.keyOf(n) ?? '', x: c * (bw + RECIPE_GAP), y: ends[c], w: rw * scale, h: rh * scale });
        ends[c] += Math.ceil(rh * scale) + RECIPE_GAP;
      }
      const y = Math.max(...ends);
      const used = cols * bw * scale + (cols - 1) * RECIPE_GAP;
      if (!got.more) return { y: y - RECIPE_GAP, used };
      const more = note(`More ${name.toLowerCase().replace(/:.*/, '')} of ${this.nameOf(n)}`)(y);
      return { y: more.y, used: Math.max(used, more.used) };
    });
    if (!got) box.ops.push({ kind: 'wait', tag: n, x: 0, y: 0, w: box.w, h: box.h });
    for (const o of box.ops) o.late = true;
    return box;
  }

  private box(b: Box, x: number, y: number) {
    this.ops.push(...move(b.ops, x, y));
    return { y: y + b.h, used: b.w };
  }

  private block(n: GuideNode, x: number, y: number, w: number, st: Style, fl: Floats): { y: number; used: number } {
    const kids = n.children ?? [];
    const name = n.name ?? '';
    if (SKIPPED.test(name)) return { y, used: 0 };
    const h = HEADINGS[name];
    if (h) {
      this.anchor(plain(n), y);
      const r = this.flow(this.inline(kids, { ...st, scale: h.scale, color: h.color ?? st.color, codes: h.bold ? '§l' : st.codes }, w), x, y, w, st.align, fl);
      if (!h.line) return r;
      const [l, rr] = fl.range(r.y, 1, x, x + w);
      this.rect(l, r.y, rr - l, 1, h.line);
      return { y: r.y + 1, used: w };
    }
    switch (name) {
      case 'p': return this.flow(this.inline(kids, st, w), x, y, w, st.align, fl);
      case 'ul': case 'ol': return this.list(n, x, y, w, st, fl);
      case 'table': return this.table(n, x, y, w, st, fl);
      case 'blockquote': return this.quote(n, x, y, w, st, fl);
      case 'pre': return this.code(plain(n), x, y, w, fl);
      case 'hr': {
        const [l, r] = fl.range(y, 6, x, x + w);
        this.rect(l, y + 2, r - l, 1, 0xff9b9b9b);
        return { y: y + 5, used: w };
      }
      case 'Row': return this.row(n, x, y, w, st, fl);
      case 'ItemGrid': return this.flow(this.inline(this.unfold(kids).filter((k) => k.name), st, w), x, y, w, st.align, fl);
      case 'Column': case 'ContentTabs': case 'Tab': case 'details': return this.column(n, x, y, w, st, fl);
      case 'Latex': {
        const r = this.flow(this.inline([{ ...n, children: [] }], st, w), x, y, w, st.align, fl);
        if (!kids.length) return r;
        const c = this.blocks(kids, x, r.y + GAP, w, st, fl);
        return { y: c.y, used: Math.max(r.used, c.used) };
      }
      case 'SubPages': {
        const id = attr(n, 'id');
        const of = id ? resolveLink(id, this.env.page, (p) => !!this.env.entry(p))?.page : this.env.page;
        const pages = of ? this.env.children(of) : [];
        const items = pages.map((p): GuideNode => ({ name: 'li', children: [{ name: 'a', type: 'mdxJsxTextElement', attributes: [{ name: 'href', value: p.id }], children: [{ value: titleOf(p) }] }] }));
        return this.list({ name: 'ul', children: items }, x, y, w, st, fl);
      }
      case 'Special': case 'Category': return this.note('This list of pages is only in the game for now.', x, y, w);
      case 'Template': return this.note(`Part of this page (${attr(n, 'name') ?? 'template'}) isn't on the site yet.`, x, y, w);
    }
    if (RECIPES.test(name)) {
      const align = attr(n, 'align') ?? attr(n, 'float');
      if (attr(n, 'wrap') === 'square') {
        const box = this.recipes(n, w);
        if (w - box.w >= MIN_BESIDE) {
          const [fx, fy] = fl.place(align === 'right' ? 1 : 0, box.w, box.h, y, x, x + w);
          this.box(box, fx, fy);
          return { y, used: w };
        }
      }
      const [bx, by, bw] = this.beside(y, x, w, 180, fl);
      const box = this.recipes(n, bw);
      const free = Math.max(0, bw - box.w);
      const dx = align === 'right' ? free : align === 'center' ? free >> 1 : 0;
      return { y: this.box(box, bx + dx, by).y, used: bx - x + dx + box.w };
    }
    if (SCENES.test(name) || CHARTS.test(name)) {
      const [bx, by, bw] = this.beside(y, x, w, 120, fl);
      if (SCENES.test(name)) return this.note('3D preview: not on the site yet', bx, by, bw);
      return this.note(`Chart${attr(n, 'title') ? `: ${attr(n, 'title')}` : ''} (not on the site yet)`, bx, by, bw);
    }
    return this.blocks(this.unfold(kids), x, y, w, st, fl);
  }

  private list(n: GuideNode, x: number, y: number, w: number, st: Style, fl: Floats): { y: number; used: number } {
    let used = 0;
    let no = num(n, 'start') ?? 1;
    let first = true;
    const items = (n.children ?? []).filter((c) => c.name === 'li');
    const indent = n.name === 'ol' ? Math.max(10, this.env.width(`${no + items.length - 1}.`) + 4) : 10;
    for (const li of items) {
      if (!first) y += 2;
      first = false;
      const [l] = fl.range(y, LINE, x, x + w);
      const mark = this.ops.length;
      if (n.name === 'ol') {
        const s = `${no++}.`;
        const tw = this.env.width(s);
        this.ops.push({ kind: 'text', text: s, scale: 1, color: BODY, x: l + indent - 3 - tw, y, w: tw, h: LINE });
      } else this.rect(l + 5, y + 4, 2, 2, BODY);
      const r = this.blocks(li.children ?? [], x + indent, y, w - indent, { ...st, align: 0 }, fl, 2);
      // Level with the text when an icon made its line taller.
      const text = this.ops.slice(mark + 1).find((o) => o.kind === 'text');
      if (text && text.y > y && text.y < y + 40) this.ops[mark].y += text.y - y;
      y = Math.max(r.y, y + LINE);
      used = Math.max(used, r.used + indent);
    }
    return { y, used };
  }

  private quote(n: GuideNode, x: number, y: number, w: number, st: Style, fl: Floats): { y: number; used: number } {
    const [bx, by, bw] = this.beside(y, x, w, 140, fl);
    let kids = n.children ?? [];
    let accent = 0xff4fa3ff;
    let title: string | null = null;
    const first = kids[0]?.children?.[0];
    const m = /^\s*\[!(\w+)\]\s*/.exec(first?.value ?? '');
    const alert = m && ALERTS[m[1].toUpperCase()];
    if (m && alert) {
      [title, accent] = alert;
      kids = [{ ...kids[0], children: [{ ...first, value: first!.value!.slice(m[0].length) }, ...kids[0].children!.slice(1)] }, ...kids.slice(1)];
    }
    const back = this.rect(bx, by, bw, 0, 0x40ffffff);
    const side = this.rect(bx, by, 3, 0, accent);
    let cy = by + 6;
    if (title) cy = this.flow(this.wordsOf(title, { ...BASE, codes: '§l', color: accent }), bx + 9, cy, bw - 15, 0, new Floats()).y + 2;
    const own = new Floats();
    const r = this.blocks(this.unfold(kids), bx + 9, cy, bw - 15, { ...st, align: 0 }, own, 4);
    back.h = side.h = Math.max(own.bottom(r.y), cy) + 5 - by;
    return { y: by + back.h, used: bw };
  }

  private wordsOf(s: string, st: Style): Tok[] {
    const out: Tok[] = [];
    this.words(s, st, out);
    return out;
  }

  code(text: string, x: number, y: number, w: number, fl: Floats): { y: number; used: number } {
    const [bx, by, bw] = this.beside(y, x, w, 140, fl);
    const border = this.rect(bx, by, bw, 0, 0xff30363d);
    const back = this.rect(bx + 1, by + 1, bw - 2, 0, 0xff0d1117);
    let cy = by + 6;
    // Code keeps its spaces and breaks only where a line is too long.
    for (let line of text.replace(/&/g, '\ue000').replace(/\t/g, '    ').replace(/\s+$/, '').split('\n')) {
      do {
        let n = line.length;
        if (this.env.width(line) > bw - 12) {
          n = 1;
          while (n < line.length && this.env.width(line.slice(0, n + 1)) <= bw - 12) n++;
        }
        const part = line.slice(0, n);
        if (part.trim()) this.ops.push({ kind: 'text', text: part, scale: 1, color: 0xffe6edf3, x: bx + 6, y: cy, w: this.env.width(part), h: LINE });
        cy += LINE;
        line = line.slice(n);
      } while (line);
    }
    border.h = cy + 5 - by;
    back.h = border.h - 2;
    return { y: by + border.h, used: bw };
  }

  /** Reads tags back out of the code blocks among a container's children. */
  private unfold(kids: GuideNode[]): GuideNode[] {
    return kids.flatMap((k) => (k.name === 'pre' && attr(k, 'lang') === undefined ? (parseTags(plain(k)) ?? [k]) : [k]));
  }

  private column(n: GuideNode, x: number, y: number, w: number, st: Style, fl: Floats): { y: number; used: number } {
    let kids = this.unfold(n.children ?? []);
    const title = n.name === 'details' ? kids.filter((k) => k.name === 'summary').map(plain).join(' ') : n.name === 'Column' ? '' : (attr(n, 'title') ?? '');
    if (title) kids = [{ name: 'p', children: [{ name: 'strong', type: 'mdxJsxTextElement', children: [{ value: title }] }] }, ...kids];
    const cw = Math.min(w, num(n, 'width') ?? w);
    const align = attr(n, 'align');
    const float = attr(n, 'wrap') === 'square' && w - cw >= MIN_BESIDE;
    if (cw === w && !float) {
      const own = new Floats();
      const [bx, by, bw] = this.beside(y, x, w, 140, fl);
      const r = this.blocks(kids, bx, by, bw, st, own, num(n, 'gap') ?? GAP);
      return { y: own.bottom(r.y), used: r.used };
    }
    const own = new Floats();
    const b = this.apart(() => {
      const r = this.blocks(kids, 0, 0, cw, st, own, num(n, 'gap') ?? GAP);
      return { y: own.bottom(r.y), used: cw };
    });
    if (float) {
      const [fx, fy] = fl.place(align === 'right' ? 1 : 0, b.w, b.h, y, x, x + w);
      this.box(b, fx, fy);
      return { y, used: w };
    }
    const [bx, by, bw] = this.beside(y, x, w, cw, fl);
    const free = Math.max(0, bw - b.w);
    return this.box(b, bx + (align === 'center' ? free >> 1 : align === 'right' ? free : 0), by);
  }

  /** Children side by side, wrapping to more rows. */
  private row(n: GuideNode, x: number, y: number, w: number, st: Style, fl: Floats): { y: number; used: number } {
    const [bx, by, bw] = this.beside(y, x, w, 140, fl);
    const kids = this.unfold(n.children ?? []).filter((k) => k.value === undefined || k.value.trim());
    const gap = Math.max(0, num(n, 'gap') ?? GAP);
    // Text would take the whole width: columns share it while that leaves them readable.
    const wide = kids.filter((k) => /^(Column|p|ul|ol|table|blockquote|ContentTabs)$/.test(k.name ?? '') && num(k, 'width') === undefined).length;
    const each = Math.floor((bw - gap * (kids.length - 1)) / Math.max(1, kids.length));
    const share = wide && each >= 120 ? each : bw;
    const boxes = kids.map((k) =>
      this.apart(() => {
        const own = new Floats();
        const cw = Math.min(bw, num(k, 'width') && k.name === 'Column' ? num(k, 'width')! : RECIPES.test(k.name ?? '') ? bw : share);
        const r = this.blocks([k], 0, 0, cw, st, own);
        return { y: own.bottom(r.y), used: r.used };
      }),
    );
    let cy = by;
    let used = 0;
    for (let i = 0; i < boxes.length; ) {
      let lw = boxes[i].w;
      let end = i + 1;
      while (end < boxes.length && lw + gap + boxes[end].w <= bw) lw += gap + boxes[end++].w;
      const line = boxes.slice(i, end);
      const h = Math.max(...line.map((b) => b.h));
      const free = Math.max(0, bw - lw);
      let cx = bx + (attr(n, 'align') === 'right' ? free : attr(n, 'align') === 'center' ? free >> 1 : 0);
      for (const b of line) {
        this.box(b, cx, cy + (attr(n, 'alignItems') === 'center' ? (h - b.h) >> 1 : 0));
        cx += b.w + gap;
      }
      used = Math.max(used, lw);
      cy += h + (end < boxes.length ? gap : 0);
      i = end;
    }
    return { y: cy, used: used + (bx - x) };
  }

  // -------------------------------------------------------------- tables

  /** The widest unbreakable piece and the widest line of a cell's text. */
  private measure(nodes: GuideNode[], st: Style, w: number): [min: number, natural: number] {
    let min = 0, natural = 0, unit = 0, line = 0;
    for (const t of this.inline(nodes, st, w)) {
      if (t.k === 'br' || t.k === 'float') {
        unit = line = 0;
        if (t.k === 'float') min = Math.max(min, t.box.w);
        continue;
      }
      unit = t.k === 'word' ? unit + t.w : t.k === 'box' ? t.w : 0;
      line += t.w;
      min = Math.max(min, unit);
      natural = Math.max(natural, line);
      if (t.k === 'box') unit = 0;
    }
    return [min, natural];
  }

  private table(n: GuideNode, x: number, y: number, w: number, st: Style, fl: Floats): { y: number; used: number } {
    const PAD = 2;
    const rows: { node: GuideNode; head: boolean }[] = [];
    const caption: GuideNode[] = [];
    for (const c of n.children ?? []) {
      if (c.name === 'tr') rows.push({ node: c, head: false });
      else if (/^(thead|tbody|tfoot)$/.test(c.name ?? '')) for (const r of c.children ?? []) if (r.name === 'tr') rows.push({ node: r, head: c.name === 'thead' });
      if (c.name === 'caption') caption.push(...(c.children ?? []));
    }
    interface Cell { node: GuideNode; row: number; col: number; cs: number; rs: number; st: Style; box?: Box }
    const cells: Cell[] = [];
    const taken = new Set<string>();
    const aligns = (attr(n, 'align') ?? '').split(',').map((a) => a.trim());
    let cols = 0;
    rows.forEach(({ node, head }, row) => {
      const tds = (node.children ?? []).filter((c) => c.name === 'td' || c.name === 'th');
      const bold = head || (row === 0 && attr(n, 'header') !== 'false' && !tds.some((c) => c.name === 'th'));
      let col = 0;
      for (const td of tds) {
        while (taken.has(`${row},${col}`)) col++;
        const span = (k: string) => Math.max(1, Math.min(64, Math.trunc(num(td, k) ?? 1)));
        const cs = span('colspan'), rs = Math.min(span('rowspan'), rows.length - row);
        for (let r = row; r < row + rs; r++) for (let c = col; c < col + cs; c++) taken.add(`${r},${c}`);
        const a = attr(td, 'align') ?? attr(node, 'align') ?? (aligns.length > 1 ? aligns[col] : '');
        cells.push({
          node: td, row, col, cs, rs,
          st: { ...st, codes: bold || td.name === 'th' ? st.codes + '§l' : st.codes, align: a === 'center' ? 1 : a === 'right' ? 2 : 0 },
        });
        col += cs;
        cols = Math.max(cols, col);
      }
    });
    if (!cols) return { y, used: 0 };
    let tx: number, tw: number;
    [tx, y, tw] = this.beside(y, x, w, Math.min(w, Math.max(160, cols * 40)), fl);
    if (caption.length) y = this.flow(this.inline(caption, { ...st, codes: '§l' }, tw), tx, y, tw, 1, new Floats()).y + 2;

    // In game: the widths the page gives (scaled to fit), else equal columns.
    const hints = (attr(n, 'widths') ?? '').split(',').map((v) => parseInt(v, 10)).filter((v) => v > 0).slice(0, cols);
    let widths: number[] = Array(cols).fill(tw / cols);
    if (hints.length) {
      const sum = hints.reduce((a, b) => a + b, 0);
      const rest = cols - hints.length;
      const k = sum > tw * (rest ? 0.8 : 1) ? (tw * (rest ? 0.8 : 1)) / sum : 1;
      widths = widths.map((_, i) => (i < hints.length ? hints[i] * k : (tw - sum * k) / rest));
      if (!rest && k === 1) widths[cols - 1] += tw - sum;
    }
    // Where that would break words, by what the columns hold.
    const min = Array(cols).fill(8), natural = Array(cols).fill(8);
    for (const c of cells) {
      if (c.cs > 1) continue;
      const [a, b] = this.measure(c.node.children ?? [], c.st, tw);
      min[c.col] = Math.max(min[c.col], a + PAD * 2 + 1);
      natural[c.col] = Math.max(natural[c.col], b + PAD * 2 + 1);
    }
    if (widths.some((v, i) => v < min[i])) {
      const need = min.reduce((a, b) => a + b, 0);
      const more = natural.reduce((a, b, i) => a + b - min[i], 0);
      widths = need >= tw ? min.map((v) => (v * tw) / need) : min.map((v, i) => v + (tw - need) * (more ? (natural[i] - v) / more : 1 / cols));
    }
    const at = [0];
    let sum = 0;
    for (const v of widths) at.push(Math.round((sum += v)));

    const heights: number[] = Array(rows.length).fill(LINE + PAD);
    const total = (a: number, b: number) => heights.slice(a, b).reduce((p, q) => p + q, 0);
    for (const c of cells) {
      const cw = Math.max(4, at[c.col + c.cs] - at[c.col] - PAD * 2);
      c.box = this.apart(() => {
        const own = new Floats();
        const r = this.blocks(this.unfold(c.node.children ?? []), 0, 0, cw, c.st, own, 2);
        return { y: own.bottom(r.y), used: r.used };
      });
      if (c.rs === 1) heights[c.row] = Math.max(heights[c.row], c.box.h + PAD * 2);
    }
    for (const c of cells) {
      if (c.rs > 1) heights[c.row + c.rs - 1] += Math.max(0, c.box!.h + PAD * 2 - total(c.row, c.row + c.rs));
    }
    for (const c of cells) {
      const cx = tx + at[c.col], cy = y + total(0, c.row);
      const cw = at[c.col + c.cs] - at[c.col], ch = total(c.row, c.row + c.rs);
      // Lines between cells only, none around the table.
      if (c.col + c.cs < cols) this.rect(cx + cw - 1, cy, 1, ch, BORDER);
      if (c.row + c.rs < rows.length) this.rect(cx, cy + ch - 1, cw, 1, BORDER);
      const va = attr(c.node, 'valign');
      const free = ch - PAD * 2 - c.box!.h;
      this.box(c.box!, cx + PAD, cy + PAD + (va === 'middle' || va === 'center' ? free >> 1 : va === 'bottom' ? free : 0));
    }
    return { y: y + total(0, rows.length), used: tx - x + tw };
  }

  /** The finished list, with inline code's backgrounds under everything. */
  finish(): Op[] {
    const backs = this.codeBacks.map((o): Op => ({ kind: 'rect', x: o.x - 1, y: o.y, w: o.w + 1, h: o.h, color: 0x40000000 }));
    return [...backs, ...this.ops];
  }
}

export interface PageLayout {
  ops: Op[];
  height: number;
}

/** A page's blocks at a width, with `footer` under them. */
export function layoutPage(tree: GuideNode[], footer: GuideNode[], width: number, env: Env): PageLayout {
  const l = new Layout(env);
  const fl = new Floats();
  const body = l.blocks(tree, 0, 0, width, BASE, fl);
  const end = l.blocks(footer, 0, fl.bottom(body.y) + GAP * 2, width, { ...BASE, color: NOTE }, new Floats(), 2);
  return { ops: l.finish(), height: Math.ceil(end.y) };
}

/** Where the page has to be scrolled to for what was at `top` to stay there, once recipes have loaded. */
export function keepPlace(was: PageLayout, now: PageLayout, top: number): number {
  const a = was.ops.filter((o) => !o.late), b = now.ops.filter((o) => !o.late);
  if (a.length !== b.length) return (top * now.height) / Math.max(1, was.height);
  let best = -1;
  for (let i = 0; i < a.length; i++) if (best < 0 || Math.abs(a[i].y - top) < Math.abs(a[best].y - top)) best = i;
  return best < 0 ? top : top + b[best].y - a[best].y;
}
