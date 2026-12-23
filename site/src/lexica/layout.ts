// Where the parts of the reader go. No browser.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Layout {
  /** Categories, entries and page side by side; the last two; or one at a time. */
  mode: 'wide' | 'pair' | 'single';
  frame: Box;
  /** The height of the bar over everything. */
  head: number;
  /** The column of categories. */
  cats: Box | null;
  list: Box | null;
  page: Box | null;
  /** The bar under the page. */
  bar: Box | null;
  /** The strip for the credit; none with a page alone. */
  foot: Box | null;
}

/** Room (GUI pixels) from which two and three columns show. */
const PAIR = 400, WIDE = 600;
const GAP = 3;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

/** `open`: whether an entry is open; `cats`: how wide the categories' names ask their column to be; `foot`: how high the credit gets in a width. */
export function layoutOf(W: number, H: number, { phone, open, cats, foot }: { phone: boolean; open: boolean; cats: number; foot: (w: number) => number }): Layout {
  const mode = phone || W < PAIR ? 'single' : W < WIDE ? 'pair' : 'wide';
  const side = phone ? 2 : 6, head = phone ? 26 : 22, barH = phone ? 28 : 22;
  const w = Math.min(W - side * 2, { wide: cats + 620, pair: WIDE, single: W }[mode]);
  const frame = { x: Math.floor((W - w) / 2), y: 3, w, h: H - 6 };
  const alone = mode === 'single' && open;
  const footH = alone ? 0 : foot(w - 12);
  const x = frame.x + 3, y = frame.y + head, room = w - 6, h = frame.h - head - 3 - footH;
  const out: Layout = { mode, frame, head, cats: null, list: null, page: null, bar: null, foot: alone ? null : { x, y: y + h, w: room, h: footH } };
  const pageAt = (px: number, pw: number) => {
    out.page = { x: px, y, w: pw, h: h - (open ? barH : 0) };
    if (open) out.bar = { x: px, y: y + h - barH, w: pw, h: barH };
  };
  if (mode === 'single') {
    if (alone) pageAt(x, room);
    else out.list = { x, y, w: room, h };
    return out;
  }
  const from = mode === 'wide' ? cats + GAP : 0;
  if (from) out.cats = { x, y, w: cats, h };
  const rest = room - from - GAP;
  const pw = mode === 'wide' ? clamp(rest * 0.54, 200, 320) : clamp(rest * 0.56, 200, 320);
  out.list = { x: x + from, y, w: rest - pw, h };
  pageAt(x + from + rest - pw + GAP, pw);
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
