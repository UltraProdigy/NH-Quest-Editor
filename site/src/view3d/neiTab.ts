// BlockRenderer6343's multiblock page in NEI's recipe window: the 3D view, sliders for the tier, the layer and each channel,
// hatch highlights (H), and the picked block's candidates, shown in its place in turn. The blocks go to the catalyst panel.

import { Rect, keys as heldKeys, mouseButtons, type Gfx, type TipLine, type Tooltip, type TouchView } from '../gui/core.ts';
import { changesAt, invalidate, nextStep } from '../gui/frame.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { trim } from '../book/parts.ts';
import { Btn, guiButton, inside, LINESPACE, type Rect as Box } from '../nei/draw.ts';
import { drawNeiItem, itemName, itemTooltipLines, type StructureContext, type StructurePage } from '../nei/data.ts';
import { acceptsFollowing } from '../nei/recipeScreen.ts';
import { blockName, neiItem, structureUrl, type StructureEntry } from '../neiStructures.ts';
import { candidatesOf, controlsOf, findShape, firstShapeWith, materials, swapsFor, tierOf, NONE, type Block, type Control } from './data.ts';
import { Gl } from './gl.ts';
import { Scene } from './scene.ts';
import { StructureView } from './view.ts';

const ROW = 12, GAP = 1, SLOT = 16;
/** NEI's cycling stacks: one item a second. */
const CYCLE_MS = 1000;
/** The hint dots' colour codes (EnumColor's formatting). */
const FORMAT = 'ca9edb652413';

const scenes = new Map<string, Promise<Scene | null>>();
/** The last few structures stay loaded; older ones let go of the GPU and their data. */
function sceneOf(id: string): Promise<Scene | null> {
  let p = scenes.get(id);
  if (p) scenes.delete(id);
  else {
    p = Scene.load(structureUrl, id, Gl.get()?.maxTexture);
    p.catch(() => scenes.delete(id));
  }
  scenes.set(id, p);
  while (scenes.size > 4) {
    const [old, q] = scenes.entries().next().value!;
    scenes.delete(old);
    void q.then((s) => s?.drop(Gl.get()), () => {});
  }
  return p;
}
/** Which page last set a shared scene's shape and picks. */
const owners = new WeakMap<Scene, StructureTabPage>();

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export class StructureTabPage implements StructurePage {
  private scene: Scene | null = null;
  private view: StructureView | null = null;
  private error = '';
  private controls: Control[] = [];
  private tier = 1;
  private set: Record<string, number> = {};
  private layer = 0;
  private hatches = false;
  private picked: Block | null = null;
  private cand: string[] = [];
  private cycleFrom = 0;
  private step = 0;
  private shownCand = -1;
  private dragging = -1;
  private blocks: { i: number; n: number }[] = [];
  private area: Box = { x: 0, y: 0, w: 0, h: 0 };
  private rect = new Rect(0, 0, 0, 0);
  private seq = 0;

  constructor(private entry: StructureEntry, private ctx: StructureContext) {
    sceneOf(entry.id).then((s) => {
      if (!s) throw new Error(`no structure ${entry.id}`);
      this.scene = s;
      this.controls = controlsOf(s.file, s.choices);
      if (ctx.mode === 'usage') {
        const t = tierOf(s.file, ctx.key);
        const c = t && this.controls.find((x) => x.name === t.ch && x.kind === 'swap');
        if (t && c) this.set[t.ch] = Math.min(t.value, c.values[c.values.length - 1]);
        else if (t && this.controls.some((x) => x.kind === 'tier' && x.values.includes(t.value))) this.tier = t.value;
        else {
          const at = firstShapeWith(s.file, s.choices, ctx.key);
          if (at) {
            this.tier = at.tier;
            for (const [k, v] of Object.entries(at.ch)) if (this.controls.some((x) => x.name === k && x.kind === 'shape')) this.set[k] = v;
          }
        }
      }
      return this.apply();
    }).catch((e) => {
      console.warn('Multiblock tab:', e);
      this.error = 'Could not load';
      invalidate();
    });
  }

  title() {
    return blockName(this.entry.item);
  }

  catalysts() {
    return this.blocks;
  }

  /** Loads what the sliders ask for and shows it. */
  private async apply() {
    const s = this.scene;
    if (!s) return;
    const n = ++this.seq;
    const swaps = swapsFor(s.file, this.set);
    await s.useItems([...swaps.values()]).catch((e) => console.warn('Multiblock tab:', e));
    if (n !== this.seq) return;
    this.take(swaps);
  }

  private take(swaps = swapsFor(this.scene!.file, this.set)) {
    const s = this.scene!;
    owners.set(s, this);
    s.swaps.clear();
    for (const [e, k] of swaps) if (s.hasItem(k)) s.swaps.set(e, k);
    s.pins.clear();
    const shape = findShape(s.choices, this.tier, Object.fromEntries(this.controls.filter((c) => c.kind === 'shape').map((c) => [c.name, this.set[c.name] ?? 0])));
    const changed = shape !== s.shape || !this.view;
    s.layer = null;
    if (changed) s.select(shape, null);
    const layers = s.layers();
    this.layer = Math.min(this.layer, layers.length);
    s.layer = this.layer ? layers[this.layer - 1] : null;
    if (!this.view) {
      this.view = new StructureView(this.rect, s);
      this.view.onSelect = (b) => this.pick(b);
      this.view.onFail = () => invalidate();
      if (this.view.failed) s.select(shape, null);
    } else if (changed) this.view.setShape(shape);
    else this.view.refresh();
    this.view.setHatches(this.hatches);
    if (changed) this.pick(null);
    else if (this.picked) this.pinCandidate(true);
    this.blocks = this.materials();
    this.ctx.changed();
    invalidate();
  }

  /** The blocks of what's shown (channel picks, not the candidate shown in turn) with their counts, in BRUtil.getIngredients' order. */
  private materials(): { i: number; n: number }[] {
    const s = this.scene!;
    const counts = new Map<number, { i: number; n: number; group: number }>();
    for (const b of s.blocks) {
      const p = s.file.palette[b.palette];
      const k = (b.element !== NONE ? s.swaps.get(b.element) : undefined) ?? (p ? p.item ?? `${p.block}@${p.meta}` : undefined);
      const i = k === undefined ? undefined : neiItem(k);
      if (i === undefined) continue;
      const group = !b.x && !b.y && !b.z ? 2 : k!.startsWith('gregtech:gt.blockmachines') ? 0 : 1;
      const c = counts.get(i);
      if (c) c.n++;
      else counts.set(i, { i, n: 1, group });
    }
    return [...counts.values()]
      .sort((a, b) => a.group - b.group || a.n - b.n || (itemName(a.i) < itemName(b.i) ? -1 : itemName(a.i) > itemName(b.i) ? 1 : 0))
      .map(({ i, n }) => ({ i, n }));
  }

  private pick(b: Block | null) {
    const s = this.scene;
    this.picked = b;
    this.cand = b && s ? candidatesOf(s.file, b) : [];
    this.step = 0;
    this.shownCand = -1;
    this.cycleFrom = performance.now();
    if (s && s.pins.size) {
      s.pins.clear();
      this.view?.refresh();
    }
    if (s && this.cand.length > 1) {
      const n = this.seq;
      void s.useItems(this.cand).then(() => n === this.seq && this.picked === b && this.pinCandidate(true), () => {});
    }
    invalidate();
  }

  private candIndex(now: number) {
    const n = this.cand.length;
    if (n < 2) return 0;
    const k = Math.floor((now - this.cycleFrom) / CYCLE_MS) + this.step;
    return ((k % n) + n) % n;
  }

  /** Shows the candidate due now in the picked block's place. */
  private pinCandidate(force = false) {
    const s = this.scene, b = this.picked;
    if (!s || !b || this.cand.length < 2 || owners.get(s) !== this) return;
    const now = performance.now();
    // Shift holds the stack shown, as NEI does.
    if (heldKeys.shift && this.shownCand >= 0 && !force) {
      this.cycleFrom = now - (this.shownCand - this.step + 0.5) * CYCLE_MS;
      return;
    }
    const k = this.candIndex(now);
    if (k === this.shownCand && !force) return;
    this.shownCand = k;
    const at = `${b.x},${b.y},${b.z}`;
    if (s.hasItem(this.cand[k])) s.pins.set(at, this.cand[k]);
    else s.pins.delete(at);
    this.view?.refresh();
  }

  // ---------------------------------------------------------------- layout

  private rows(): { name: string; value: string | number; values: number[]; at: number; set(i: number): void }[] {
    const s = this.scene;
    if (!s) return [];
    const out = this.controls.map((c) => {
      const v = c.kind === 'tier' ? this.tier : this.set[c.name] ?? 0;
      return {
        name: cap(c.name),
        value: c.kind === 'tier' || v ? v : 'Not set',
        values: c.values,
        at: Math.max(0, c.values.indexOf(v)),
        set: (i: number) => {
          if (c.kind === 'tier') this.tier = c.values[i];
          else this.set[c.name] = c.values[i];
          void this.apply();
        },
      };
    });
    const layers = s.layers().length;
    out.splice(this.controls.some((c) => c.kind === 'tier') ? 1 : 0, 0, {
      name: 'Layer',
      value: this.layer || 'All',
      values: Array.from({ length: layers + 1 }, (_, i) => i),
      at: this.layer,
      set: (i: number) => {
        this.layer = i;
        void this.apply();
      },
    });
    return out;
  }

  private hasHatches() {
    return !!this.scene?.file.elements?.some((e) => e.hatch !== undefined);
  }

  private layout() {
    const a = this.area;
    const rows = this.rows();
    const top = a.y + a.h - rows.length * (ROW + GAP);
    const view = { x: a.x, y: a.y, w: a.w, h: Math.max(20, top - a.y - 2) };
    const sw = a.w - (this.hasHatches() ? 22 : 0);
    return {
      view,
      sliders: rows.map((r, i) => ({ ...r, r: { x: a.x, y: top + i * (ROW + GAP), w: sw, h: ROW } })),
      hatch: this.hasHatches() ? { x: a.x + a.w - 20, y: top, w: 20, h: ROW } : null,
      slot: this.cand.length > 1 ? { x: view.x + view.w - SLOT - 2, y: view.y + 2, w: SLOT, h: SLOT } : null,
      name: this.picked ? { x: view.x + 2, y: view.y + view.h - (this.dotOf(this.picked) !== undefined ? 20 : 10), w: view.w - 4, h: 20 } : null,
    };
  }

  private dotOf(b: Block) {
    return b.element === NONE ? undefined : this.scene?.file.elements?.[b.element]?.hatch;
  }

  // ---------------------------------------------------------------- drawing

  draw(gfx: Gfx, area: Box, mx: number, my: number) {
    this.area = area;
    const s = this.scene, view = this.view;
    if (!s || !view) {
      if (this.error) drawString(gfx, this.error, area.x + 4, area.y + 4, 0xffff5555, true);
      return;
    }
    if (owners.get(s) !== this) this.take();
    const l = this.layout();
    Object.assign(this.rect, { rx: l.view.x, ry: l.view.y, rw: l.view.w, rh: l.view.h });
    if (view.failed) {
      let y = l.view.y + 2;
      for (const [k, n] of materials(s.file, s.blocks)) {
        if (y + 9 > l.view.y + l.view.h) break;
        const count = `${n} x `;
        drawString(gfx, `§7${count}§f${trim(blockName(k), l.view.w - 4 - stringWidth(count))}`, l.view.x + 2, y, 0xffffffff, true);
        y += 10;
      }
    } else view.draw(gfx, mx, my);

    if (this.dragging >= 0 && !mouseButtons[0]) this.dragging = -1;
    l.sliders.forEach((row, i) => {
      if (this.dragging === i) this.slide(row, mx);
      const n = row.values.length;
      const hover = inside(row.r, mx, my);
      guiButton(gfx, row.r, '', Btn.DISABLED);
      const kx = row.r.x + (n > 1 ? Math.round((row.at / (n - 1)) * (row.r.w - 8)) : 0);
      guiButton(gfx, { x: kx, y: row.r.y, w: 8, h: ROW }, '', Btn.NORMAL);
      // A long channel name gives way to its value.
      const tail = `: ${row.value}`;
      const t = trim(row.name, row.r.w - 20 - stringWidth(tail)) + tail;
      drawString(gfx, t, row.r.x + Math.trunc(row.r.w / 2) - Math.trunc(stringWidth(t) / 2), row.r.y + 2, hover ? 0xffffffa0 : 0xffe0e0e0, true);
    });
    if (l.hatch) guiButton(gfx, l.hatch, 'H', this.hatches || inside(l.hatch, mx, my) ? Btn.HOVER : Btn.NORMAL);

    if (this.picked && this.cand.length > 1) {
      const now = performance.now();
      changesAt(this.cycleFrom + nextStep(now - this.cycleFrom, CYCLE_MS));
      this.pinCandidate();
    }
    if (l.slot) {
      const i = neiItem(this.cand[Math.max(0, this.shownCand)]);
      gfx.fill(l.slot.x - 1, l.slot.y - 1, SLOT + 2, SLOT + 2, 0x80000000);
      if (i !== undefined) drawNeiItem(gfx, i, l.slot.x, l.slot.y);
      if (inside(l.slot, mx, my)) gfx.fill(l.slot.x, l.slot.y, SLOT, SLOT, 0x80ffffff);
    }
    if (l.name && this.picked) {
      const b = this.picked;
      const name = this.crop(blockName(s.itemOf(b)), l.name.w);
      drawString(gfx, name, l.name.x, l.name.y, inside(l.name, mx, my) ? 0xffffffa0 : 0xffffffff, true);
      const dot = this.dotOf(b);
      if (dot !== undefined) drawString(gfx, `§6Hint dot: §${FORMAT[dot % 12]}${dot}`, l.name.x, l.name.y + 10, 0xffffffff, true);
    }
  }

  private crop(t: string, w: number) {
    if (stringWidth(t) <= w) return t;
    while (t && stringWidth(`${t}...`) > w) t = t.slice(0, -1);
    return `${t}...`;
  }

  private slide(row: { values: number[]; at: number; r: Box; set(i: number): void }, mx: number) {
    const n = row.values.length;
    if (n < 2) return;
    const i = Math.max(0, Math.min(n - 1, Math.round(((mx - row.r.x - 4) / Math.max(1, row.r.w - 8)) * (n - 1))));
    if (i !== row.at) row.set(i);
  }

  // ---------------------------------------------------------------- input

  private blockAt(mx: number, my: number): Block | null {
    const v = this.view;
    return v && inside(this.layout().view, mx, my) ? v.blockUnder(mx, my) : null;
  }

  private itemUnder(mx: number, my: number): string | null {
    const l = this.layout(), s = this.scene;
    if (!s) return null;
    if (l.slot && inside(l.slot, mx, my)) return this.cand[Math.max(0, this.shownCand)] ?? null;
    if (l.name && this.picked && inside(l.name, mx, my)) return s.itemOf(this.picked);
    return null;
  }

  mouseDown(mx: number, my: number, b: number) {
    if (!this.scene || !inside(this.area, mx, my)) return false;
    const l = this.layout();
    const item = this.itemUnder(mx, my);
    if (item && (b === 0 || b === 1)) {
      this.ctx.open(item.includes('@') ? item : `${item}@0`, b === 0 ? 'recipe' : 'usage');
      return true;
    }
    if (l.hatch && inside(l.hatch, mx, my)) {
      if (b === 0) this.toggleHatches();
      return true;
    }
    const i = l.sliders.findIndex((r) => inside(r.r, mx, my));
    if (i >= 0) {
      if (b === 0) {
        this.dragging = i;
        this.slide(l.sliders[i], mx);
      }
      return true;
    }
    return this.view?.mouseDown(mx, my, b) ?? false;
  }

  mouseUp(mx: number, my: number, b: number) {
    if (b === 0) this.dragging = -1;
    return this.view?.mouseUp(mx, my, b) ?? false;
  }

  scroll(mx: number, my: number, d: number) {
    if (!this.scene || !inside(this.area, mx, my)) return false;
    const l = this.layout();
    const row = l.sliders.find((r) => inside(r.r, mx, my));
    if (row) {
      const i = Math.max(0, Math.min(row.values.length - 1, row.at + (d > 0 ? -1 : 1)));
      if (i !== row.at) row.set(i);
      return true;
    }
    // Shift + scroll steps through the candidates, as over a cycling stack.
    if (heldKeys.shift && this.cand.length > 1 && (inside(l.view, mx, my))) {
      this.step = Math.max(0, this.shownCand) + (d > 0 ? 1 : -1);
      this.cycleFrom = performance.now();
      this.pinCandidate(true);
      return true;
    }
    return this.view?.scroll(mx, my, d) ?? false;
  }

  private toggleHatches() {
    this.hatches = !this.hatches;
    this.view?.setHatches(this.hatches);
  }

  key(e: KeyboardEvent) {
    if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey && this.hasHatches()) {
      this.toggleHatches();
      return true;
    }
    return false;
  }

  tooltip(mx: number, my: number): Tooltip {
    const s = this.scene;
    if (!s || !inside(this.area, mx, my) || mouseButtons[0] || mouseButtons[2]) return null;
    const l = this.layout();
    if (l.hatch && inside(l.hatch, mx, my)) return ['Toggle hatch position highlight'];
    if (l.slot && inside(l.slot, mx, my)) {
      const list = this.cand.map(neiItem).filter((i): i is number => i !== undefined);
      const i = neiItem(this.cand[Math.max(0, this.shownCand)]);
      return [...this.itemLines(this.cand[Math.max(0, this.shownCand)]), ...(i !== undefined && list.length > 1 ? [acceptsFollowing(list, i)] : [])];
    }
    const b = l.name && this.picked && inside(l.name, mx, my) ? this.picked : this.blockAt(mx, my);
    if (!b) return null;
    const lines: Tooltip = this.itemLines(s.itemOf(b));
    const dot = this.dotOf(b);
    const hint = dot !== undefined ? s.file.hints?.[dot] : undefined;
    if (dot !== undefined && hint) {
      lines.push('', `§6Hint dot: §${FORMAT[dot % 12]}${dot}`, ...splitString(`§6Valid hatches: ${hint}`, 200));
    }
    return lines;
  }

  private itemLines(key: string): (string | TipLine)[] {
    const i = neiItem(key);
    const lines = i === undefined ? [key] : itemTooltipLines(i);
    lines[0] += LINESPACE;
    return lines;
  }

  touchDrag(mx: number, my: number, pinch: boolean): TouchView | null | undefined {
    if (!this.scene || !inside(this.area, mx, my)) return undefined;
    const l = this.layout();
    if (!pinch && (this.itemUnder(mx, my) || (l.hatch && inside(l.hatch, mx, my)) || l.sliders.some((r) => inside(r.r, mx, my)))) return null;
    return this.view?.touchDrag(mx, my, pinch) ?? null;
  }

  hovered(mx: number, my: number): number | null {
    const b = this.blockAt(mx, my);
    const k = this.itemUnder(mx, my) ?? (b && this.scene ? this.scene.itemOf(b) : null);
    return k ? neiItem(k) ?? null : null;
  }
}
