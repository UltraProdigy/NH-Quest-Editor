// The page's 3D scenes: the viewer's code loads with the first scene on screen. Until it has, the scene's box is all
// there is; where a scene can't be drawn, the placeholder.

import type { Gfx, TouchView } from '../gui/core.ts';
import { invalidate } from '../gui/frame.ts';
import { drawString } from '../gui/font.ts';
import { splitString } from '../gui/text.ts';
import type { GuideNode } from './model.ts';
import { BUTTON, BUTTONS_OUT, type Bounds, type Plan } from './scenes.ts';

export interface SceneOp { node: GuideNode; plan: Plan; x: number; y: number; w: number; h: number; k: number; guessed: boolean }

type Viewer = typeof import('../view3d/guideScene.ts');
let viewer: Viewer | null = null;
let loading = false;
let broken = false;

/** Scenes' block bounds once loaded, which the layout sizes them by. */
export const sceneBounds = new WeakMap<GuideNode, Bounds>();
let onChange: () => void = () => {};

/** What to call when a loaded scene needs the page laid out again. */
export function whenScenesChange(f: () => void) {
  onChange = f;
}

const host = {
  changed(node: GuideNode, b: Bounds) {
    sceneBounds.set(node, b);
    if (guessed.has(node)) onChange();
  },
};
/** Scenes laid out before their size was known. */
const guessed = new WeakSet<GuideNode>();

export function drawScene(gfx: Gfx, op: SceneOp, mx: number, my: number) {
  if (op.guessed) guessed.add(op.node);
  else guessed.delete(op.node);
  if (viewer) return viewer.draw(gfx, op, mx, my, host);
  if (broken) return scenePlaceholder(gfx, op);
  gfx.fill(op.x, op.y, op.w, op.h, 0xff0a0a10);
  if (loading) return;
  loading = true;
  import('../view3d/guideScene.ts').then((m) => {
    viewer = m;
    invalidate();
  }, (e) => {
    console.warn('Guide scenes:', e);
    broken = true;
    invalidate();
  });
}

/** What a scene without its 3D shows: the note pages had before there was 3D. */
export function scenePlaceholder(gfx: Gfx, op: { x: number; y: number; w: number; h: number }) {
  gfx.fill(op.x, op.y, op.w, op.h, 0xff3a3a3a);
  gfx.fill(op.x + 1, op.y + 1, op.w - 2, op.h - 2, 0xff181818);
  gfx.clip(op.x, op.y, op.w, op.h);
  splitString('3D preview: not on the site yet', Math.max(20, op.w - 12)).forEach((line, i) => drawString(gfx, line, op.x + 6, op.y + 5 + i * 10, 0xff9a9a9a, true));
  gfx.endClip();
}

/** Whether a point is on a scene or its buttons. */
export const onScene = (op: SceneOp, x: number, y: number) => x >= op.x && y >= op.y && x < op.x + op.w + (op.plan.interactive ? BUTTONS_OUT + BUTTON : 0) && y < op.y + op.h;

export const sceneMouseDown = (op: SceneOp, x: number, y: number, b: number) => !!viewer?.mouseDown(op, x, y, b);
export const sceneScroll = (op: SceneOp, x: number, y: number, d: number) => !!viewer?.scroll(op, x, y, d);
export const sceneNoteAt = (op: SceneOp, x: number, y: number) => viewer?.noteAt(op, x, y) ?? -1;
export const sceneTouch = (op: SceneOp, x: number, y: number): TouchView | undefined => viewer?.touchView(op, x, y);
