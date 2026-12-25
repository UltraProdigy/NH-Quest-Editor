// A book's structure in 3D on its page: the viewer's code loads with the first one on screen. Until it has, and where
// one can't be drawn, the page shows what it has without it.

import type { Gfx } from '../gui/core.ts';
import { invalidate } from '../gui/frame.ts';
import type { SpinOp } from '../view3d/bookScene.ts';

type Viewer = typeof import('../view3d/bookScene.ts');
let viewer: Viewer | null = null;
let state: 'idle' | 'loading' | 'failed' = 'idle';

/** Draws the structure; false when it isn't there (yet, or at all). */
export function drawSpin(gfx: Gfx, op: SpinOp): boolean {
  if (viewer) return viewer.drawSpin(gfx, op);
  if (state === 'idle') {
    state = 'loading';
    import('../view3d/bookScene.ts').then((m) => {
      viewer = m;
      invalidate();
    }, (e) => {
      state = 'failed';
      console.warn('Book structures:', e);
    });
  }
  return state === 'loading';
}
