// A 3D view of a structure as a panel: drawn by the shared WebGL canvas only when something changed, copied into the page.
// Mouse: left drag turns, right or middle drag moves, wheel zooms, a click picks a block. Touch: one finger turns,
// two move and pinch, a tap picks.

import { BasePanel, contains, type Gfx, type GuiRect, type TouchView } from '../gui/core.ts';
import { invalidate } from '../gui/frame.ts';
import type { Block } from './data.ts';
import { Orbit, pick } from './camera.ts';
import { Gl } from './gl.ts';
import type { Scene } from './scene.ts';

/** Device pixels per CSS pixel the picture is drawn at, at most. */
const MAX_DPR = 1.5;
const TURN = 0.01;
const CLICK_SLOP = 4;

export class StructureView extends BasePanel implements TouchView {
  readonly orbit = new Orbit();
  readonly zoomable = true;
  selected: Block | null = null;
  /** Hatch places outlined in their hint dot's colour. */
  hatches = false;
  /** Set once this view can't draw (no WebGL, or the context was lost): show the block list instead. */
  failed = false;
  onSelect: (b: Block | null) => void = () => {};
  /** Called when the view fails, and when it draws again after a lost context. */
  onFail: () => void = () => {};
  private gl: Gl | null;
  private cache = document.createElement('canvas');
  private dirty = true;
  private drawnAt = '';
  private guiToCss = 1;
  private drag: { b: number; x: number; y: number; moved: number } | null = null;
  private finger: [number, number] | null = null;
  private pinchAt: [number, number] | null = null;
  private stopLost: (() => void) | null = null;
  private stopRestored: (() => void) | null = null;
  private disposed = false;
  private byLoss = false;

  constructor(t: GuiRect, readonly scene: Scene) {
    super(t);
    this.gl = Gl.get() ?? Gl.lostOne();
    if (!this.gl) {
      this.failed = true;
      return;
    }
    this.stopLost = this.gl.whenLost(() => this.fail());
    this.stopRestored = this.gl.whenRestored(() => this.recover());
    if (this.gl.lost) {
      this.failed = this.byLoss = true;
      scene.select(scene.shape, null);
      this.orbit.fit(scene.built!.min, scene.built!.max);
      return;
    }
    try {
      scene.select(scene.shape, this.gl);
      this.orbit.fit(scene.built!.min, scene.built!.max);
    } catch (e) {
      console.warn('3D view:', e);
      this.fail();
    }
  }

  private fail() {
    if (this.failed) return;
    this.failed = true;
    this.byLoss = !!this.gl?.lost;
    if (!this.byLoss) {
      this.stopLost?.();
      this.stopRestored?.();
    }
    this.onFail();
  }

  /** Draws again once a lost context is back. */
  private recover() {
    if (this.disposed || !this.gl || !this.failed || !this.byLoss) return;
    this.failed = false;
    try {
      this.scene.select(this.scene.shape, this.gl);
    } catch (e) {
      console.warn('3D view:', e);
      this.fail();
      return;
    }
    this.decorate();
    this.dirty = true;
    this.onFail();
  }

  /** Shows shape i, keeping the camera unless the size changed a lot. */
  setShape(i: number) {
    if (this.failed) {
      this.scene.select(i, null);
      return;
    }
    this.scene.select(i, this.gl);
    const r = this.orbit.radius;
    const o = new Orbit();
    o.fit(this.scene.built!.min, this.scene.built!.max);
    this.orbit.centre = o.centre;
    this.orbit.radius = o.radius;
    if (Math.abs(o.radius - r) > r * 0.25) this.orbit.zoom = 1;
    this.select(null);
    this.decorate();
  }

  /** Builds the shape again after a pick, pin or layer changed, keeping the camera and the picked block if it is still shown. */
  refresh() {
    const at = this.selected;
    this.scene.select(this.scene.shape, this.failed ? null : this.gl);
    this.selected = at ? this.scene.shown.find((b) => b.x === at.x && b.y === at.y && b.z === at.z) ?? null : null;
    this.decorate();
    if (at && !this.selected) this.onSelect(null);
    this.dirty = true;
    invalidate();
  }

  setHatches(on: boolean) {
    this.hatches = on;
    this.decorate();
    this.dirty = true;
    invalidate();
  }

  private decorate() {
    if (!this.gl || this.failed) return;
    this.scene.outline(this.gl, this.selected);
    this.scene.markHatches(this.gl, this.hatches);
  }

  select(b: Block | null) {
    this.selected = b;
    if (this.gl && !this.failed) this.scene.outline(this.gl, b);
    this.dirty = true;
    this.onSelect(b);
  }

  /** Lets go of the GPU (the screen is closed). */
  dispose() {
    this.stopLost?.();
    this.stopRestored?.();
    this.disposed = true;
    this.scene.drop(this.gl);
    this.failed = true;
  }

  draw(gfx: Gfx, _mx: number, _my: number) {
    if (this.failed || !this.gl) return;
    const r = this.transform;
    const x0 = gfx.dx(r.x()), y0 = gfx.dy(r.y()), w = gfx.dx(r.x() + r.w()) - x0, h = gfx.dy(r.y() + r.h()) - y0;
    const canvas = gfx.g.canvas;
    // Off screen: nothing drawn, no animation asked for.
    if (w < 2 || h < 2 || x0 >= canvas.width || y0 >= canvas.height || x0 + w <= 0 || y0 + h <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    this.guiToCss = gfx.base / dpr;
    const k = Math.min(1, MAX_DPR / dpr);
    const rw = Math.max(1, Math.round(w * k)), rh = Math.max(1, Math.round(h * k));
    const size = `${rw}x${rh}`;
    if (this.scene.animated) {
      if (!gfx.moves(r.x(), r.y(), r.w(), r.h(), gfx.soon(), () => this.draw(gfx, _mx, _my))) return;
      if (this.scene.animate(this.gl, gfx.now)) this.dirty = true;
    }
    if (this.dirty || size !== this.drawnAt) this.render(rw, rh);
    if (this.failed) return;
    if (!this.scene.animated && gfx.hidden(x0, y0, x0 + w, y0 + h)) return;
    const g = gfx.g;
    g.save();
    g.imageSmoothingEnabled = k < 1;
    g.drawImage(this.cache, 0, 0, rw, rh, x0, y0, w, h);
    g.restore();
  }

  private render(w: number, h: number) {
    const gl = this.gl!, s = this.scene;
    if (!s.ready(gl)) {
      s.upload(gl);
      this.decorate();
    }
    if (!s.gpu) return;
    const { m, eye } = this.orbit.matrix(w / h);
    s.sort(gl, eye);
    try {
      gl.draw(s.gpu, m, w, h);
    } catch (e) {
      console.warn('3D view:', e);
      this.fail();
      return;
    }
    if (this.cache.width !== w || this.cache.height !== h) {
      this.cache.width = w;
      this.cache.height = h;
    }
    const c = this.cache.getContext('2d')!;
    c.clearRect(0, 0, w, h);
    c.drawImage(gl.canvas, 0, gl.canvas.height - h, w, h, 0, 0, w, h);
    this.dirty = false;
    this.drawnAt = `${w}x${h}`;
  }

  private inside(mx: number, my: number) {
    return !this.failed && contains(this.transform, mx, my);
  }

  /** The block under a point of the screen. */
  blockUnder(mx: number, my: number): Block | null {
    const r = this.transform, s = this.scene;
    if (!s.built || this.failed) return null;
    const ray = this.orbit.ray((mx - r.x()) / r.w(), (my - r.y()) / r.h(), r.w() / r.h());
    return (ray ? pick(s.grid, ray.from, ray.dir, s.built.min.map(Math.floor), s.built.max.map(Math.ceil)) : null)?.block ?? null;
  }

  /** Picks the block under a point of the screen. */
  pickAt(mx: number, my: number) {
    if (this.scene.built) this.select(this.blockUnder(mx, my));
  }

  mouseDown(mx: number, my: number, b: number) {
    if (!this.inside(mx, my)) return false;
    const d = { b, x: 0, y: 0, moved: 0 };
    this.drag = d;
    let last: [number, number] | null = null;
    const move = (e: MouseEvent) => {
      if (last) {
        const dx = e.clientX - last[0], dy = e.clientY - last[1];
        d.moved += Math.abs(dx) + Math.abs(dy);
        if (d.moved > CLICK_SLOP) this.dragBy(b === 0 ? 'turn' : 'move', dx, dy);
      }
      last = [e.clientX, e.clientY];
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return true;
  }

  mouseUp(mx: number, my: number, b: number) {
    const d = this.drag;
    if (!d || d.b !== b) return false;
    this.drag = null;
    if (b === 0 && d.moved <= CLICK_SLOP && this.inside(mx, my)) this.pickAt(mx, my);
    return true;
  }

  /** A drag in CSS pixels. */
  private dragBy(how: 'turn' | 'move', dx: number, dy: number) {
    if (how === 'turn') this.orbit.rotate(dx * TURN, dy * TURN);
    else this.orbit.move(dx, dy, this.transform.h() * this.guiToCss);
    this.dirty = true;
    invalidate();
  }

  scroll(mx: number, my: number, d: number) {
    if (!this.inside(mx, my)) return false;
    this.orbit.zoomBy(d < 0 ? 1.15 : 1 / 1.15);
    this.dirty = true;
    return true;
  }

  touchDrag(mx: number, my: number, pinch = false): TouchView | null | undefined {
    if (!this.inside(mx, my)) return undefined;
    if (pinch) this.pinchAt = null;
    return this;
  }

  beginDrag(mx: number, my: number) {
    this.finger = [mx, my];
  }
  dragTo(mx: number, my: number) {
    if (!this.finger) return;
    this.dragBy('turn', (mx - this.finger[0]) * this.guiToCss, (my - this.finger[1]) * this.guiToCss);
    this.finger = [mx, my];
  }
  endDrag() {
    this.finger = null;
  }
  stopFling() {}
  pointAt(mx: number, my: number): [number, number] {
    return [mx, my];
  }
  zoomLevel() {
    return this.orbit.zoom;
  }
  pinchTo(z: number, px: number, py: number, mx: number, my: number) {
    const from = this.pinchAt ?? [px, py];
    this.orbit.zoom = 1;
    this.orbit.zoomBy(z);
    this.dragBy('move', (mx - from[0]) * this.guiToCss, (my - from[1]) * this.guiToCss);
    this.pinchAt = [mx, my];
  }
}
