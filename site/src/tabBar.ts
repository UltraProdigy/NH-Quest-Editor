// The tab bar: a thin strip across the top of the page, one tab per area (the questbook, NEI, the
// books with data), and at the right a share button that copies the page's public address and the site settings. It has
// a canvas of its own above the GUI's, so nothing of the game sits under it. Phones get the side
// menu (phoneMenu.ts) in its place.

import { Gfx } from './gui/core.ts';
import type { Host } from './gui/screen.ts';
import { drawString, fontReady, stringWidth } from './gui/font.ts';
import { BOOKS, bookOf, openBook, shownBooks } from './books.ts';
import { fitTabs, type PlacedTab } from './tabs.ts';
import type { BookId } from './routes.ts';
import { shareLink } from './share.ts';
import { installPhoneMenu } from './phoneMenu.ts';
import { SettingsScreen } from './screens/settings.ts';

type Spot = BookId | 'share' | 'settings' | null;

/** Height in GUI pixels: one line of text and a little room. */
const H = 11;
const PAD = 5;
const SHARE = 'Share';
const COPIED = 'Copied';
const SETTINGS = 'Settings';
/** How long "Copied" shows, in ms. */
const COPIED_MS = 1500;

/** The clipboard, when the browser lets the page write to it. */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Where the clipboard can't be written: the address under the bar, selected, to copy by hand. */
function showLink(app: HTMLElement, link: string, top: number) {
  document.getElementById('share')?.remove();
  const box = document.createElement('div');
  box.id = 'share';
  box.style.top = `${top}px`;
  const field = document.createElement('input');
  field.readOnly = true;
  field.value = link;
  field.setAttribute('aria-label', 'Link to this page');
  box.append(field);
  app.append(box);
  field.focus();
  field.select();
  const close = () => box.isConnected && box.remove();
  field.addEventListener('blur', close);
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') close();
  });
}

/** Opens the site settings over the screen shown; from the settings it closes them. */
function toggleSettings(host: Host) {
  const s = host.screen;
  if (!s) return;
  if (s instanceof SettingsScreen) return host.back();
  if (s.popup) s.closePopup();
  host.show(new SettingsScreen(s));
}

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
  let hover: Spot = null;
  let drawn = '';
  /** The share button's place (GUI pixels), when the page shown is worth a link. */
  let share: { x: number; w: number } | null = null;
  let copiedUntil = 0;
  let settings = { x: 0, w: 0 };

  const link = () => (host.screen ? shareLink(host.screen.route(), location.search) : null);
  const at = (e: MouseEvent): Spot => {
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) * (window.devicePixelRatio || 1)) / scale;
    if (share && x >= share.x && x < share.x + share.w) return 'share';
    if (x >= settings.x && x < settings.x + settings.w) return 'settings';
    return placed.find((t) => x >= t.x && x < t.x + t.w)?.id ?? null;
  };

  const draw = () => {
    const dpr = window.devicePixelRatio || 1;
    const ids = shownBooks();
    const now = bookOf(host.screen);
    const W = Math.max(1, Math.floor(app.clientWidth * dpr));
    // The GUI's scale, but never so large that the bar stops being thin.
    const want = Math.max(1, Math.min(host.scale, Math.max(2, Math.ceil(dpr * 1.5))));
    const shareable = !!link();
    const copied = performance.now() < copiedUntil;
    const open = host.screen instanceof SettingsScreen;
    const key = [W, want, ids, now, hover, shareable, copied, open, fontReady()].join();
    if (key === drawn) return;
    drawn = key;
    const shareW = shareable ? Math.max(stringWidth(SHARE), stringWidth(COPIED)) + PAD * 2 : 0;
    const setW = stringWidth(SETTINGS) + PAD * 2;
    const fit = fitTabs(ids.map((id) => BOOKS[id]), W, want, stringWidth, PAD, shareW + setW);
    scale = fit.scale;
    placed = fit.tabs.map((t, i) => ({ ...t, id: ids[i] }));
    // Settings at the very right, so it stays where it is while the share button comes and goes.
    settings = { x: Math.floor(W / scale) - setW, w: setW };
    share = shareable ? { x: settings.x - shareW, w: shareW } : null;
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
    if (open) gfx.fill(settings.x, 0, settings.w, H, 0xff3a3a42);
    else if (hover === 'settings') gfx.fill(settings.x, 0, settings.w, H - 1, 0xff222228);
    if (fontReady()) drawString(gfx, SETTINGS, settings.x + PAD, 2, open ? 0xffffffff : hover === 'settings' ? 0xffffffa0 : 0xffa0a0a0, true);
    if (share) {
      if (hover === 'share' && !copied) gfx.fill(share.x, 0, share.w, H - 1, 0xff222228);
      const label = copied ? COPIED : SHARE;
      const color = copied ? 0xff55ff55 : hover === 'share' ? 0xffffffa0 : 0xffa0a0a0;
      if (fontReady()) drawString(gfx, label, share.x + Math.trunc((share.w - stringWidth(label)) / 2), 2, color, true);
    }
    canvas.title = hover === 'share' ? 'Copy a link to this page' : hover === 'settings' ? 'Site settings' : placed.map((t) => BOOKS[t.id].name).join(' · ');
  };

  const shareNow = async () => {
    const url = link();
    if (!url) return;
    if (await copy(url)) {
      copiedUntil = performance.now() + COPIED_MS;
      draw();
      setTimeout(draw, COPIED_MS + 20);
    } else showLink(app, url, canvas.getBoundingClientRect().bottom + 2);
  };

  canvas.addEventListener('mousemove', (e) => {
    const id = at(e);
    canvas.style.cursor = id && (id === 'settings' || id !== bookOf(host.screen)) ? 'pointer' : 'default';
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
    if (id === 'share') return void shareNow();
    if (id === 'settings') return toggleSettings(host);
    if (!s || !id || id === bookOf(s)) return;
    if (s.popup) s.closePopup();
    openBook(s, id);
    host.invalidate();
  });
  const menu = installPhoneMenu(host, { link, copy, showLink: (url, top) => showLink(app, url, top), settings: () => toggleSettings(host) });
  host.onFrame = () => {
    draw();
    menu.draw();
  };
  new ResizeObserver(draw).observe(app);
  // Its height, before a screen is laid out in what it leaves.
  draw();
}
