// Where the parts of the open book go. No browser.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Layout {
  /** Categories, entries and page side by side; the last two; or one at a time. */
  mode: 'wide' | 'pair' | 'single';
  /** The book with its cover. */
  frame: Box;
  /** Its leaves; the left one of two is turned, so that their stitches are in the middle. */
  leaves: { box: Box; turned: boolean }[];
  /** Where the ribbon with the list's name starts, or that of a page alone. */
  ribbon: { x: number; y: number; most: number };
  /** The page's name over it, beside a list. */
  name: Box | null;
  /** The column of categories. */
  cats: Box | null;
  list: Box | null;
  page: Box | null;
  /** The strip under the page with the arrows. */
  bar: Box | null;
  /** The strip under the book for the credit; none with a page alone. */
  foot: Box | null;
}

/** Room (GUI pixels) from which two and three columns show. */
const PAIR = 400, WIDE = 600;
/** Between the categories and the entries. */
const GAP = 5;
/** How wide the cover's edges are: along the stitches, along the pages' edges, over and under the leaf. */
const SPINE = 6, SIDE = 8, TOP = 7, BOTTOM = 8;
/** What stays free of a leaf: by its stitches, by the edges of the pages under it, and at its foot. */
const STITCHES = 8, EDGES = 14, FOOT = 6;
/** Where things start under the ribbons, from the book's top. */
const UNDER_RIBBON = 36, UNDER_NAME = 27;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

/** `open`: whether an entry is open; `cats`: how wide the categories' names ask their column to be; `foot`: how high the credit gets in a width. */
export function layoutOf(W: number, H: number, { phone, open, cats, foot }: { phone: boolean; open: boolean; cats: number; foot: (w: number) => number }): Layout {
  const mode = phone || W < PAIR ? 'single' : W < WIDE ? 'pair' : 'wide';
  const side = phone ? 2 : 8, barH = phone ? 28 : 18;
  const w = Math.min(W - side * 2, { wide: cats + 620, pair: WIDE, single: W }[mode]);
  const alone = mode === 'single' && open, footH = alone ? 0 : foot(w);
  const frame = { x: Math.floor((W - w) / 2), y: 3, w, h: H - 6 - footH };
  const y = frame.y + TOP, h = frame.h - TOP - BOTTOM, foots = y + h - FOOT;
  const out: Layout = {
    mode, frame, leaves: [], ribbon: { x: frame.x - side, y: frame.y + 8, most: 0 }, name: null, cats: null, list: null, page: null, bar: null,
    foot: alone ? null : { x: frame.x, y: frame.y + frame.h, w, h: footH },
  };
  const pageAt = (x: number, pw: number, top: number) => {
    out.page = { x, y: top, w: pw, h: foots - top - (open ? barH : 0) };
    if (open) out.bar = { x, y: foots - barH, w: pw, h: barH };
  };
  const list = frame.y + UNDER_RIBBON;
  if (mode === 'single') {
    const leaf = { x: frame.x + SPINE, y, w: w - SPINE - SIDE, h };
    out.leaves = [{ box: leaf, turned: false }];
    out.ribbon.most = leaf.x + leaf.w - EDGES - out.ribbon.x;
    const x = leaf.x + STITCHES, room = leaf.w - STITCHES - EDGES;
    if (alone) pageAt(x, room, list);
    else out.list = { x, y: list, w: room, h: foots - list };
    return out;
  }
  const from = mode === 'wide' ? cats + GAP : 0;
  const rest = w - (SIDE + EDGES + STITCHES) * 2 - from;
  const pw = clamp(rest * (mode === 'wide' ? 0.54 : 0.56), 200, 320), left = frame.x + SIDE, x = left + EDGES;
  const leftW = EDGES + from + rest - pw + STITCHES, right = left + leftW;
  out.leaves = [{ box: { x: left, y, w: leftW, h }, turned: true }, { box: { x: right, y, w: STITCHES + pw + EDGES, h }, turned: false }];
  if (from) out.cats = { x, y: list, w: cats, h: foots - list };
  out.list = { x: x + from, y: list, w: rest - pw, h: foots - list };
  out.ribbon.most = right - STITCHES - out.ribbon.x;
  out.name = { x: right + STITCHES, y: frame.y + 12, w: pw, h: 11 };
  pageAt(right + STITCHES, pw, frame.y + (open ? UNDER_NAME : TOP + 4));
  return out;
}

export interface Run {
  text: string;
  /** Where it leads. */
  link?: string;
}
/** The credit's lines in a width: its words and the links' one after the other. */
export function creditLines(parts: readonly Run[], width: number, measure: (s: string) => number): Run[][] {
  const lines: Run[][] = [[]];
  let used = 0;
  for (const { text, link } of parts) {
    // A link stays in one piece.
    for (const word of link ? [text] : text.split(' ')) {
      const line = lines[lines.length - 1], last = line[line.length - 1];
      const space = line.length ? ' ' : '', w = measure(space + word);
      if (line.length && used + w > width) {
        lines.push([{ text: word, link }]);
        used = measure(word);
        continue;
      }
      used += w;
      if (last && last.link === link) last.text += space + word;
      else if (last && space) {
        // The space goes with the words, so that the link isn't wider than it reads.
        if (link) {
          last.text += space;
          line.push({ text: word, link });
        } else line.push({ text: space + word, link });
      } else line.push({ text: word, link });
    }
  }
  return lines;
}
