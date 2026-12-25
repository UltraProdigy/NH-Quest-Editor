// The page's 3D scenes: the viewer's code loads with the first scene on screen. Until it has, and where a scene
// can't be drawn, the scene's box is all there is.

import type { Gfx, TouchView } from '../gui/core.ts';
import { invalidate } from '../gui/frame.ts';
import type { GuideNode } from './model.ts';
import { BUTTON, BUTTONS_OUT, type Bounds, type Plan } from './scenes.ts';

export interface SceneOp { node: GuideNode; plan: Plan; x: number; y: number; w: number; h: number; k: number; guessed: boolean }

type Viewer = typeof import('../view3d/guideScene.ts');
let viewer: Viewer | null = null;
let loading = false;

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
  gfx.fill(op.x, op.y, op.w, op.h, 0xff0a0a10);
  if (loading) return;
  loading = true;
  import('../view3d/guideScene.ts').then((m) => {
    viewer = m;
    invalidate();
  }, (e) => console.warn('Guide scenes:', e));
}

/** Whether a point is on a scene or its buttons. */
export const onScene = (op: SceneOp, x: number, y: number) => x >= op.x && y >= op.y && x < op.x + op.w + (op.plan.interactive ? BUTTONS_OUT + BUTTON : 0) && y < op.y + op.h;

export const sceneMouseDown = (op: SceneOp, x: number, y: number, b: number) => !!viewer?.mouseDown(op, x, y, b);
export const sceneScroll = (op: SceneOp, x: number, y: number, d: number) => !!viewer?.scroll(op, x, y, d);
export const sceneNoteAt = (op: SceneOp, x: number, y: number) => viewer?.noteAt(op, x, y) ?? -1;
export const sceneTouch = (op: SceneOp, x: number, y: number): TouchView | undefined => viewer?.touchView(op, x, y);
