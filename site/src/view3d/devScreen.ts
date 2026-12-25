// Dev site only (/dev/structure/<id>/<shape>): one structure in the 3D view, with its shapes to step through.

import { Screen } from '../gui/screen.ts';
import { BasePanel, Transform, Align, type Gfx, type GuiRect } from '../gui/core.ts';
import { PanelButton, PanelGeneric } from '../gui/widgets.ts';
import { tex } from '../gui/theme.ts';
import { drawString } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import { itemName } from '../gui/items.ts';
import { invalidate } from '../gui/frame.ts';
import { dataUrlOf } from '../version.ts';
import { candidatesOf, materials, NONE, type Block, type StructureIndex } from './data.ts';
import { Gl } from './gl.ts';
import { loadIndex, Scene, type Where } from './scene.ts';
import { StructureView } from './view.ts';

const where: Where = (path) => dataUrlOf('latest', `structures/${path}`);
const nameOf = (key: string) => {
  const n = itemName(key.includes('@') ? key : `${key}@0`);
  return n.includes(':') ? itemName(key) : n;
};

/** The one structure loaded: a new one lets go of the last. */
let current: { id: string; scene: Promise<Scene | null> } | null = null;
let index: StructureIndex | null = null;

function sceneOf(id: string) {
  if (current?.id !== id) {
    const old = current;
    current = { id, scene: Scene.load(where, id, Gl.get()?.maxTexture) };
    void old?.scene.then((s) => s?.drop(Gl.get()), () => {});
  }
  return current.scene;
}

class Lines extends BasePanel {
  constructor(t: GuiRect, private lines: () => string[]) {
    super(t);
  }
  draw(gfx: Gfx) {
    const r = this.transform;
    let y = r.y();
    for (const l of this.lines()) {
      if (y + 9 > r.y() + r.h()) break;
      drawString(gfx, l, r.x(), y, 0xffffffff, true);
      y += 10;
    }
  }
}

export class StructureScreen extends Screen {
  private scene: Scene | null = null;
  private view: StructureView | null = null;
  private error = '';
  private picked: Block | null = null;

  constructor(parent: Screen | null, private id: string, private wantShape = 0) {
    super(parent);
    void loadIndex(where).then((ix) => {
      index = ix;
      if (!this.id && ix.structures[0]) {
        this.id = ix.structures[0].id;
        this.host?.notify(this);
      }
      this.load();
    }, (e) => this.fault(e));
  }

  route() {
    const n = this.scene?.shape ?? this.wantShape;
    return `#/structure/${encodeURIComponent(this.id)}${n ? `/${n}` : ''}`;
  }
  title() {
    return this.scene ? `${nameOf(this.scene.item)} (3D)` : 'Structure (3D)';
  }

  private fault(e: unknown) {
    this.error = `Could not load: ${(e as Error).message}`;
    invalidate();
  }

  private load() {
    if (!this.id) return;
    const id = this.id;
    sceneOf(id).then((s) => {
      if (id !== this.id) return;
      if (!s) this.error = `No structure ${id}`;
      else if (this.wantShape) s.select(this.wantShape, null);
      this.wantShape = 0;
      this.scene = s;
      this.picked = null;
      if (this.host) this.host.refresh();
      this.host?.notify(this);
    }, (e) => this.fault(e));
  }

  private step(d: number) {
    const list = index?.structures ?? [];
    const i = list.findIndex((s) => s.id === this.id);
    const next = list[(i + d + list.length) % list.length];
    if (!next) return;
    this.id = next.id;
    this.wantShape = 0;
    this.scene = null;
    this.view = null;
    this.error = '';
    this.host.refresh();
    this.host.notify(this);
    this.load();
  }

  build() {
    const root = this.root;
    root.add(new PanelGeneric(new Transform(Align.FULL_BOX, [0, 0, 0, 0], 1), tex('panel_main')));
    const s = this.scene;
    root.add(new Lines(new Transform(Align.TOP_EDGE, [8, 6, 8, -16]), () => [
      s ? `${nameOf(s.item)} §7${s.id}` : this.error || 'Loading...',
    ]));
    root.add(new PanelButton(Transform.at(Align.TOP_RIGHT, -50, 4, 20, 16), { text: '<', tooltip: ['Previous structure'], onClick: () => this.step(-1) }));
    root.add(new PanelButton(Transform.at(Align.TOP_RIGHT, -28, 4, 20, 16), { text: '>', tooltip: ['Next structure'], onClick: () => this.step(1) }));
    if (!s) return;
    if (s.choices.length > 1) {
      const pick = (d: number) => {
        const n = s.choices.length;
        const to = (s.shape + d + n) % n;
        if (this.view) this.view.setShape(to);
        else s.select(to, null);
        this.picked = null;
        this.host.notify(this);
      };
      root.add(new PanelButton(Transform.at(Align.TOP_LEFT, 8, 20, 20, 16), { text: '<', onClick: () => pick(-1) }));
      root.add(new Lines(Transform.at(Align.TOP_LEFT, 32, 24, 160, 10), () => [s.choices[s.shape]?.label ?? '']));
      root.add(new PanelButton(Transform.at(Align.TOP_LEFT, 196, 20, 20, 16), { text: '>', onClick: () => pick(1) }));
    }
    const area = new Transform(Align.FULL_BOX, [8, 40, 8, 64]);
    if (!this.view || this.view.scene !== s) {
      this.view = new StructureView(area, s);
      this.view.onSelect = (b) => {
        this.picked = b;
        invalidate();
      };
      this.view.onFail = () => this.host?.refresh();
      if (this.view.failed && !s.built) s.select(s.shape, null);
    } else this.view.transform = area;
    const view = this.view;
    if (view.failed) {
      root.add(new Lines(area, () => materials(s.file, s.blocks).map(([k, n]) => `§7${n} x §f${nameOf(k)}`)));
    } else root.add(view);
    root.add(new Lines(new Transform(Align.BOTTOM_EDGE, [8, -60, 8, 4]), () => this.info(s, Math.max(40, this.width - 48))));
  }

  private info(s: Scene, width: number): string[] {
    const b = this.picked;
    if (!b) return [`§7${s.blocks.length} blocks`];
    const p = s.file.palette[b.palette];
    const key = p ? p.item ?? `${p.block}@${p.meta}` : '?';
    const e = b.element === NONE ? undefined : s.file.elements?.[b.element];
    const out = [`${nameOf(key)} §7${b.x}, ${b.y}, ${b.z}`];
    if (e?.hatch !== undefined && s.file.hints?.[e.hatch]) out.push(`§7Hint ${e.hatch}: ${s.file.hints[e.hatch]}`);
    const cand = candidatesOf(s.file, b);
    if (cand.length > 1) out.push(...splitString(`§7${cand.length} candidates: ${cand.map(nameOf).join(', ')}`, width));
    return out.slice(0, 5);
  }
}
