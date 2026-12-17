// Link previews. The site's Worker (worker/index.ts) opens a recipe or quest page with ?preview in
// a headless browser and screenshots the window once nothing on it is loading.

import type { Host } from './gui/screen.ts';
import { RecipeScreen } from './nei/recipeScreen.ts';
import { QuestScreen } from './screens/quest.ts';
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
 * window.linkPreview() gives the window's box in CSS pixels, and for recipes the NEI tab it shows,
 * once nothing has been loading for a moment; null until then (or when the page isn't a recipe
 * window or a quest). A quest's window is the whole screen.
 */
export function installPreview(host: Host) {
  let idleSince = 0;
  (window as unknown as { linkPreview: () => unknown }).linkPreview = () => {
    const s = host.screen;
    if (!(s instanceof RecipeScreen || s instanceof QuestScreen) || fetching || pendingImages()) {
      idleSince = 0;
      return null;
    }
    const now = performance.now();
    if (!idleSince) idleSince = now;
    if (now - idleSince < 300) return null;
    const r = s instanceof RecipeScreen ? s.previewRect() : { x: 0, y: 0, w: s.width, h: s.height };
    const k = host.scale / (window.devicePixelRatio || 1);
    const label = s instanceof RecipeScreen ? s.previewLabel() : '';
    return { x: r.x * k, y: r.y * k, width: r.w * k, height: r.h * k, label };
  };
}
