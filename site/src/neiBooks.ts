// Buttons on NEI's recipes that the Thaumonomicon or the Lexica Botania shows, to the page that does. Drawn over NEI from
// outside, as a change in src/nei/ makes the site build every version's recipes again.

import type { HostOverlay, Screen } from './gui/screen.ts';
import { pointer, type Gfx, type Tooltip } from './gui/core.ts';
import { dataUrl, fetchJson } from './gui/assets.ts';
import { invalidate } from './gui/frame.ts';
import { drawItemKey } from './gui/items.ts';
import { handlerList, itemKeyAt, recipe, slotItems } from './nei/data.ts';
import { recipeSlots } from './nei/handlers.ts';
import { Btn, guiButton, inside, skinButton, type Rect } from './nei/draw.ts';

/** NEI tab -> recipe number -> the entries that show it (a book's recipes.json). */
type Shown = [key: string, page: number, name: string];
type ShownIn = Record<string, Record<number, Shown[]>>;

/** A book with recipes of NEI's in it. */
export interface NeiBook {
  /** Its folder under books/. */
  id: string;
  name: string;
  item: string;
  /** The NEI tabs that are its own, and those of which it has a few that make something of `family`. */
  own: RegExp;
  some: RegExp;
  family: RegExp;
}
export const NEI_BOOKS: NeiBook[] = [
  {
    id: 'thaumonomicon', name: 'Thaumonomicon', item: 'Thaumcraft:ItemThaumonomicon@0', own: /^thaumcraft\./, some: /^(crafting|smelting)/,
    family: /^(thaum|forbiddenmagic:|taintedmagic:|witchinggadgets:|automagy:|gadomancy:)/i,
  },
  // NEI's own tab of the Lexica (botania.lexica) counts as its own too.
  { id: 'lexica', name: 'Lexica Botania', item: 'Botania:lexicon@0', own: /^botania\./, some: /^(crafting|extreme)/, family: /^(botania:|botanichorizons:|magicbees:|avaritia:|minecraft:web@)/i },
];

/** What NEI's recipe window keeps to itself. */
interface Window {
  neiScreen?: boolean;
  type: number;
  list: { handler: number }[];
  modern: boolean;
  placed(): { recipe: number; x: number; y: number; h: number }[];
  container(): Rect;
}
const windowOf = (s: Screen | null): Window | null => {
  const w = s as unknown as Window | null;
  return w?.neiScreen && typeof w.placed === 'function' && Array.isArray(w.list) ? w : null;
};

const SIZE = 12;
/**
 * Where a fourth button goes in the column at a recipe's right edge (NEI's RecipeWidget.layoutButtons, and the older one).
 * `n`: how many of the books' come before it; those stand side by side, as a crafting recipe has no room above.
 */
export function buttonAt(p: { x: number; y: number; h: number }, modern: boolean, width: number, yShift: number, c: Rect, n = 0): Rect {
  let x = p.x + 166 - SIZE, y = p.y + p.h - 6 - SIZE - 3 * (SIZE + 1);
  if (modern) {
    const space = Math.max(c.w, width) - width - (p.x - c.x);
    // NEI sets its columns' left by the three buttons it has.
    let col = 0, own = 0;
    y = p.h - 6;
    for (let i = 0; i < 4; i++) {
      if (i === 3) own = col;
      if (y !== p.h - 6 && y - SIZE < yShift) {
        col += SIZE + 2;
        y = p.h - 6;
      }
      y -= SIZE + (i < 3 ? 2 : 0);
    }
    x = p.x + width + Math.min(2, space - own - SIZE) + col;
    y += p.y;
  }
  return { x: x - n * (SIZE + 2), y: Math.max(c.y, Math.min(y, c.y + c.h - SIZE)), w: SIZE, h: SIZE };
}

interface Links {
  book: NeiBook;
  shownIn: ShownIn | 'loading' | null;
  /** The screen its list could not load for: another one asks again. */
  failed: Screen | null;
}
interface Button {
  r: Rect;
  book: NeiBook;
  to: Shown[];
}

export class NeiBooks implements HostOverlay {
  private links: Links[] = NEI_BOOKS.map((book) => ({ book, shownIn: null, failed: null }));
  private screen: () => Screen | null;
  private on: (book: string) => boolean;
  private open: (book: string, from: Screen, key: string, page: number) => void;
  constructor(screen: () => Screen | null, on: (book: string) => boolean, open: (book: string, from: Screen, key: string, page: number) => void) {
    this.screen = screen;
    this.on = on;
    this.open = open;
  }

  private load(l: Links, s: Screen) {
    if (l.shownIn || l.failed === s) return;
    l.shownIn = 'loading';
    fetchJson<ShownIn>(dataUrl(`books/${l.book.id}/recipes.json`)).then((got) => {
      l.shownIn = got;
      invalidate();
    }, (e) => {
      console.warn(`${l.book.name}:`, e);
      l.shownIn = null;
      l.failed = s;
    });
  }

  /** The buttons on the page shown. A book's list loads with the first recipe that can be in it. */
  private buttons(): Button[] {
    const s = this.screen(), w = windowOf(s);
    if (!s || !w) return [];
    const at = w.list[w.type]?.handler;
    const h = handlerList()[at];
    if (!h) return [];
    const links = this.links.filter(({ book }) => (book.own.test(h.id) || book.some.test(h.id)) && this.on(book.id));
    if (!links.length) return [];
    const placed = w.placed();
    const makes = (n: number, family: RegExp) => {
      const rec = recipe(at, n);
      return !!rec && recipeSlots(h, rec, 0).some((x) => !x.input && slotItems(x.slot).some((i) => i >= 0 && family.test(itemKeyAt(i))));
    };
    for (const l of links) if (!l.shownIn && (l.book.own.test(h.id) || placed.some((p) => makes(p.recipe, l.book.family)))) this.load(l, s);
    const c = w.container();
    return placed.flatMap((p) => links.flatMap(({ book, shownIn }) => {
      const to = shownIn && shownIn !== 'loading' ? shownIn[h.id]?.[p.recipe] : undefined;
      return to?.length ? [{ book, to }] : [];
    }).map((b, n) => ({ ...b, r: buttonAt(p, w.modern, Math.max(166, h.width ?? 166), h.yShift, c, n) })));
  }

  private at(mx: number, my: number): Button | undefined {
    // A finger needs more than the button; between two of them the nearer one counts.
    const more = pointer.touch ? 5 : 0, far = ({ r }: Button) => Math.abs(mx - r.x - SIZE / 2);
    return this.buttons().filter(({ r }) => inside({ x: r.x - more, y: r.y - more, w: r.w + more * 2, h: r.h + more * 2 }, mx, my)).sort((a, b) => far(a) - far(b))[0];
  }

  covers(mx: number, my: number) {
    return !!this.at(mx, my);
  }

  draw(gfx: Gfx, mx: number, my: number) {
    const over = this.at(mx, my)?.r;
    for (const { r, book } of this.buttons()) {
      const hover = !!over && over.x === r.x && over.y === r.y;
      if (windowOf(this.screen())!.modern) skinButton(gfx, r, null, true, hover);
      else guiButton(gfx, r, '', hover ? Btn.HOVER : Btn.NORMAL);
      drawItemKey(gfx, book.item, r.x + 1, r.y + 1, SIZE - 2);
    }
  }

  mouseDown(mx: number, my: number, b: number) {
    const s = this.screen(), hit = this.at(mx, my);
    if (s && hit && b === 0) this.open(hit.book.id, s, hit.to[0][0], hit.to[0][1]);
  }

  tooltip(mx: number, my: number): Tooltip {
    const hit = this.at(mx, my);
    return hit ? [`Open in the ${hit.book.name}`, `§7${hit.to[0][2]}`, ...hit.to.slice(1).map(([, , name]) => `§8Also in ${name}`)] : null;
  }
}

/** Several overlays as one; the first that covers a place has it. */
export function overlays(list: HostOverlay[]): HostOverlay {
  const at = (mx: number, my: number) => list.find((o) => o.covers(mx, my));
  return {
    covers: (mx, my) => !!at(mx, my),
    draw: (gfx, mx, my) => list.forEach((o) => o.draw(gfx, mx, my)),
    mouseDown: (mx, my, b) => at(mx, my)?.mouseDown(mx, my, b),
    tooltip: (mx, my) => at(mx, my)?.tooltip(mx, my) ?? null,
  };
}
