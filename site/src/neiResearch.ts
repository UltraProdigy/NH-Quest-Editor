// A button on NEI's recipes that the Thaumonomicon shows, to the page that does. Drawn over NEI from outside, as a
// change in src/nei/ makes the site build every version's recipes again.

import type { HostOverlay, Screen } from './gui/screen.ts';
import { pointer, type Gfx, type Tooltip } from './gui/core.ts';
import { dataUrl, fetchJson } from './gui/assets.ts';
import { invalidate } from './gui/frame.ts';
import { drawItemKey } from './gui/items.ts';
import { handlerList, itemKeyAt, recipe, slotItems } from './nei/data.ts';
import { recipeSlots } from './nei/handlers.ts';
import { Btn, guiButton, inside, skinButton, type Rect } from './nei/draw.ts';

/** NEI tab -> recipe number -> the research that show it (books/thaumonomicon/recipes.json). */
type Research = [key: string, page: number, name: string];
type ShownIn = Record<string, Record<number, Research[]>>;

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

const BOOK_ITEM = 'Thaumcraft:ItemThaumonomicon@0';
/** Thaumcraft and the mods whose plain crafting recipes its book shows. */
const FAMILY = /^(thaum|forbiddenmagic:|taintedmagic:|witchinggadgets:|automagy:|gadomancy:)/i;
const PLAIN = /^(crafting|smelting)/;

const SIZE = 12;
/** Where a fourth button goes in the column at a recipe's right edge (NEI's RecipeWidget.layoutButtons, and the older one). */
export function buttonAt(p: { x: number; y: number; h: number }, modern: boolean, width: number, yShift: number, c: Rect): Rect {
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
  return { x, y: Math.max(c.y, Math.min(y, c.y + c.h - SIZE)), w: SIZE, h: SIZE };
}

export class NeiResearch implements HostOverlay {
  private shownIn: ShownIn | 'loading' | null = null;
  /** The screen it could not load for: another one asks again. */
  private failed: Screen | null = null;
  private screen: () => Screen | null;
  private on: () => boolean;
  private open: (from: Screen, key: string, page: number) => void;
  constructor(screen: () => Screen | null, on: () => boolean, open: (from: Screen, key: string, page: number) => void) {
    this.screen = screen;
    this.on = on;
    this.open = open;
  }

  private load(s: Screen) {
    if (this.shownIn || this.failed === s) return;
    this.shownIn = 'loading';
    fetchJson<ShownIn>(dataUrl('books/thaumonomicon/recipes.json')).then((got) => {
      this.shownIn = got;
      invalidate();
    }, (e) => {
      console.warn('Thaumonomicon:', e);
      this.shownIn = null;
      this.failed = s;
    });
  }

  /** The buttons on the page shown. Their list loads with the first recipe that can be in it. */
  private buttons(): { r: Rect; to: Research[] }[] {
    const s = this.screen(), w = windowOf(s);
    if (!s || !w || !this.on()) return [];
    const at = w.list[w.type]?.handler;
    const h = handlerList()[at];
    if (!h || !(h.id.startsWith('thaumcraft.') || PLAIN.test(h.id))) return [];
    const placed = w.placed();
    if (typeof this.shownIn !== 'object' || !this.shownIn) {
      const family = (n: number) => {
        const rec = recipe(at, n);
        return !!rec && recipeSlots(h, rec, 0).some((x) => !x.input && slotItems(x.slot).some((i) => i >= 0 && FAMILY.test(itemKeyAt(i))));
      };
      if (h.id.startsWith('thaumcraft.') || placed.some((p) => family(p.recipe))) this.load(s);
      return [];
    }
    const known = this.shownIn[h.id];
    if (!known) return [];
    const c = w.container();
    return placed.flatMap((p) => (known[p.recipe]?.length ? [{ r: buttonAt(p, w.modern, Math.max(166, h.width ?? 166), h.yShift, c), to: known[p.recipe] }] : []));
  }

  private at(mx: number, my: number) {
    // A finger needs more than the button.
    const more = pointer.touch ? 5 : 0;
    return this.buttons().find(({ r }) => inside({ x: r.x - more, y: r.y - more, w: r.w + more * 2, h: r.h + more * 2 }, mx, my));
  }

  covers(mx: number, my: number) {
    return !!this.at(mx, my);
  }

  draw(gfx: Gfx, mx: number, my: number) {
    const over = this.at(mx, my)?.r;
    for (const { r } of this.buttons()) {
      const hover = !!over && over.x === r.x && over.y === r.y;
      if (windowOf(this.screen())!.modern) skinButton(gfx, r, null, true, hover);
      else guiButton(gfx, r, '', hover ? Btn.HOVER : Btn.NORMAL);
      drawItemKey(gfx, BOOK_ITEM, r.x + 1, r.y + 1, SIZE - 2);
    }
  }

  mouseDown(mx: number, my: number, b: number) {
    const s = this.screen(), to = this.at(mx, my)?.to[0];
    if (s && to && b === 0) this.open(s, to[0], to[1]);
  }

  tooltip(mx: number, my: number): Tooltip {
    const to = this.at(mx, my)?.to;
    return to ? ['Open in the Thaumonomicon', `§7${to[0][2]}`, ...to.slice(1).map(([, , name]) => `§8Also in ${name}`)] : null;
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
