// Reads the manual's Markdown the way the game does (OpenComputers' renderer/markdown) and lays it out. No browser.

export interface Look { bold?: boolean; italic?: boolean; strike?: boolean; code?: boolean; link?: string; /** A header's level. */ head?: number }
export type Segment = ({ t: 'text'; s: string } & Look) | { t: 'image'; title: string; of: string };

/** The game's marks, in its order: each is looked for in what the ones before it left. */
const MARKS: [RegExp, (m: RegExpExecArray, look: Look) => Segment][] = [
  [/^(#+)\s(.*)/, (m, look) => ({ t: 'text', s: m[2], ...look, head: m[1].length })],
  [/`(.*?)`/, (m, look) => ({ t: 'text', s: m[1], ...look, code: true })],
  [/!\[([^[]*)\]\(([^)]+)\)/, (m) => ({ t: 'image', title: m[1], of: m[2] })],
  [/\[([^[]+)\]\(([^)]+)\)/, (m, look) => ({ t: 'text', s: m[1], ...look, link: m[2] })],
  [/(\*\*|__)(\S.*?\S|$)\1/, (m, look) => ({ t: 'text', s: m[2], ...look, bold: true })],
  [/(\*|_)(\S.*?\S|$)\1/, (m, look) => ({ t: 'text', s: m[2], ...look, italic: true })],
  [/~~(\S.*?\S|$)~~/, (m, look) => ({ t: 'text', s: m[1], ...look, strike: true })],
];

export function segmentsOf(line: string): Segment[] {
  let all: Segment[] = [{ t: 'text', s: line.trimEnd() }];
  for (const [mark, make] of MARKS) {
    all = all.flatMap((seg) => {
      if (seg.t !== 'text' || seg.code) return [seg];
      const { t: _, s, ...look } = seg, out: Segment[] = [];
      const every = new RegExp(mark.source, 'g');
      let from = 0;
      for (let m = every.exec(s); m; m = every.exec(s)) {
        if (!m[0]) break;
        if (m.index > from) out.push({ ...seg, s: s.slice(from, m.index) });
        out.push(make(m, look));
        from = m.index + m[0].length;
      }
      if (!from) return [seg];
      if (from < s.length) out.push({ ...seg, s: s.slice(from) });
      return out;
    });
  }
  return all;
}

export const LINE = 10;
export const scaleOf = (look: Look) => (look.head ? Math.max(2, 5 - look.head) / 2 : 1);
/** The game's codes for how a piece of text looks. */
export const codesOf = (look: Look) => `${look.bold ? '§l' : ''}${look.italic ? '§o' : ''}${look.strike ? '§m' : ''}${look.head ? '§n' : ''}`;

export type Piece =
  | { t: 'text'; s: string; x: number; y: number; w: number; h: number; look: Look }
  | { t: 'image'; title: string; of: string; x: number; y: number; w: number; h: number };
/** A line of the Markdown laid out, from its own corner. */
export interface Laid { h: number; pieces: Piece[] }

/** A picture's size as the game draws it. */
export function sizeOf(of: string): [number, number] {
  const m = /^picture:[^:]+:(\d+):(\d+)$/.exec(of);
  return m ? [Number(m[1]), Number(m[2])] : [32, 32];
}

const WIDE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;
/** The pieces a text may break between: words with the spaces after them, and each sign of a script without spaces. */
const wordsOf = (s: string) => {
  const out: string[] = [];
  for (const w of s.match(/\s+|\S+\s*/g) ?? []) {
    if (!WIDE.test(w)) {
      out.push(w);
      continue;
    }
    let run = '';
    for (const c of w) {
      if (WIDE.test(c)) {
        // No line starts with closing punctuation.
        if (/[，。、；：？！）】》」]/.test(c) && (run || out.length)) {
          if (run) run += c;
          else out[out.length - 1] += c;
          continue;
        }
        if (run) out.push(run);
        out.push(c);
        run = '';
      } else if (/\s/.test(c) && !run && out.length) out[out.length - 1] += c;
      else run += c;
    }
    if (run) out.push(run);
  }
  return out;
};

export function layLine(line: string, width: number, measure: (s: string) => number): Laid {
  const segments = segmentsOf(line), pieces: Piece[] = [];
  const indent = /^[-*] /.test(line) ? measure(line.slice(0, 2)) : 0;
  let x = 0, y = 0, high = 0;
  const next = () => {
    y += high || LINE;
    x = indent;
    high = 0;
  };
  for (const seg of segments) {
    if (seg.t === 'image') {
      if (x > 0) next();
      const [w, h] = sizeOf(seg.of), k = Math.min(1, width / w);
      pieces.push({ t: 'image', title: seg.title, of: seg.of, x: Math.floor((width - w * k) / 2), y: y + 2, w: w * k, h: h * k });
      y += Math.ceil(h * k) + 4;
      x = high = 0;
      continue;
    }
    const { t: _, s, ...look } = seg, k = scaleOf(look), wide = (part: string) => measure(codesOf(look) + part) * k;
    let run = '', from = x;
    const put = () => {
      if (run) pieces.push({ t: 'text', s: run, x: from, y, w: wide(run), h: LINE * k, look });
      run = '';
    };
    for (let word of wordsOf(s)) {
      high = Math.max(high, LINE * k);
      if (from + wide(run + word.trimEnd()) > width && (run || from > indent)) {
        run = run.trimEnd();
        put();
        next();
        from = x;
        high = LINE * k;
        word = word.trimStart();
      }
      // One wider than the page is cut where it must be.
      while (wide(word.trimEnd()) > width - from && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && wide(word.slice(0, n)) > width - from) n--;
        run = word.slice(0, n);
        put();
        next();
        from = x;
        high = LINE * k;
        word = word.slice(n);
      }
      run += word;
      x = from + wide(run);
    }
    put();
  }
  return { h: y + (x > 0 || !y ? high || LINE : 0), pieces };
}

export const layPage = (text: string, width: number, measure: (s: string) => number): Laid[] => text.split('\n').map((l) => layLine(l, width, measure));
