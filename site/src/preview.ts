// Link previews. The site's Worker (worker/index.ts) opens a recipe page with ?preview in a
// headless browser and screenshots the recipe window once nothing on it is loading.

import type { Host } from './gui/screen.ts';
import { RecipeScreen } from './nei/recipeScreen.ts';
import { pendingImages } from './gui/assets.ts';

/** The GUI scale the pictures are taken at. */
export const PREVIEW_SCALE = 2;

let fetching = 0;

/** Count requests in flight. Call before anything loads. */
export function watchLoading() {
  const f = window.fetch.bind(window);
  window.fetch = (...args) => {
    fetching++;
    return f(...args).finally(() => fetching--);
  };
}

/**
 * window.recipePreview() gives the recipe window's box in CSS pixels once nothing has been loading
 * for a moment, and null until then (or when the page isn't a recipe window).
 */
export function installPreview(host: Host) {
  let idleSince = 0;
  (window as unknown as { recipePreview: () => unknown }).recipePreview = () => {
    const s = host.screen;
    if (!(s instanceof RecipeScreen) || fetching || pendingImages()) {
      idleSince = 0;
      return null;
    }
    const now = performance.now();
    if (!idleSince) idleSince = now;
    if (now - idleSince < 300) return null;
    const r = s.previewRect();
    const k = host.scale / (window.devicePixelRatio || 1);
    return { x: r.x * k, y: r.y * k, width: r.w * k, height: r.h * k };
  };
}
