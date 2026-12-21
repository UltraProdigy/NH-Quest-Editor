// The tab bar: a thin strip across the top of the page, one tab per area (the questbook, NEI, the
// books with data). It has a canvas of its own above the GUI's, so nothing of the game sits under it.

import { Gfx } from './gui/core.ts';
import type { Host } from './gui/screen.ts';
import { drawString, fontReady, stringWidth } from './gui/font.ts';
import { BOOKS, bookOf, openBook, shownBooks } from './books.ts';
import { fitTabs, type PlacedTab } from './tabs.ts';
import type { BookId } from './routes.ts';

/** Height in GUI pixels: one line of text and a little room. */
const H = 11;

export function installTabBar(host: Host) {
  const gui = host.canvas;
  const app = document.createElement('div');
  app.id = 'app';
  gui.replaceWith(app);
  const canvas = document.createElement('canvas');
  canvas.id = 'tabs';
  app.append(canvas, gui);
  const gfx = new Gfx(canvas.getContext('2d', { alpha: false })!);

  let placed: (PlacedTab & { id: BookId })[] = [];
  let scale = 1;
  let hover: BookId | null = null;
  let drawn = '';

  const at = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) * (window.devicePixelRatio || 1)) / scale;
    return placed.find((t) => x >= t.x && x < t.x + t.w)?.id ?? null;
  };

  const draw = () => {
    const dpr = window.devicePixelRatio || 1;
    const ids = shownBooks();
    const now = bookOf(host.screen);
    const W = Math.max(1, Math.floor(app.clientWidth * dpr));
    // The GUI's scale, but never so large that the bar stops being thin.
    const want = Math.max(1, Math.min(host.scale, Math.max(2, Math.ceil(dpr * 1.5))));
    const key = [W, want, ids, now, hover, fontReady()].join();
    if (key === drawn) return;
    drawn = key;
    const fit = fitTabs(ids.map((id) => BOOKS[id]), W, want, stringWidth);
    scale = fit.scale;
    placed = fit.tabs.map((t, i) => ({ ...t, id: ids[i] }));
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H * scale) {
      canvas.height = H * scale;
      canvas.style.height = `${(H * scale) / dpr}px`;
    }
    const g = gfx.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    gfx.ox = gfx.oy = 0;
    gfx.s = gfx.base = scale;
    gfx.fill(0, 0, Math.ceil(W / scale), H, 0xff121215);
    gfx.fill(0, H - 1, Math.ceil(W / scale), 1, 0xff2c2c33);
    for (const t of placed) {
      const here = t.id === now, over = t.id === hover && !here;
      if (here) {
        gfx.fill(t.x, 0, t.w, H, 0xff3a3a42);
        gfx.fill(t.x, H - 1, t.w, 1, 0xffffcc33);
      } else if (over) gfx.fill(t.x, 0, t.w, H - 1, 0xff222228);
      if (fontReady()) drawString(gfx, t.label, t.x + Math.trunc((t.w - stringWidth(t.label)) / 2), 2, here ? 0xffffffff : over ? 0xffffffa0 : 0xffa0a0a0, true);
    }
    canvas.title = placed.map((t) => BOOKS[t.id].name).join(' · ');
  };

  canvas.addEventListener('mousemove', (e) => {
    const id = at(e);
    canvas.style.cursor = id && id !== bookOf(host.screen) ? 'pointer' : 'default';
    if (id !== hover) {
      hover = id;
      draw();
    }
  });
  canvas.addEventListener('mouseleave', () => {
    hover = null;
    draw();
  });
  canvas.addEventListener('click', (e) => {
    const s = host.screen;
    const id = at(e);
    if (!s || !id || id === bookOf(s)) return;
    if (s.popup) s.closePopup();
    openBook(s, id);
    host.invalidate();
  });
  host.onFrame = draw;
  new ResizeObserver(draw).observe(app);
}
