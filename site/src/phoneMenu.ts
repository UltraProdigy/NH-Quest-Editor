// The phone menu: on phone-sized touch screens the tab bar gives way to a menu under the page. A
// swipe right from the left edge, or the touch bar's Menu button, slides the page away to show it; a
// swipe left, a tap on the page or Back closes it. A screen with tabs of its own (menuRows) has them listed under the site's.

import { Gfx } from './gui/core.ts';
import type { Host, Screen } from './gui/screen.ts';
import { drawString, fontReady, stringWidth } from './gui/font.ts';
import { splitString } from './gui/text.ts';
import { pendingImages } from './gui/assets.ts';
import { BOOKS, bookOf, openBook, shownBooks } from './books.ts';
import type { BookId } from './routes.ts';

const PHONE = '(pointer: coarse) and (max-width: 700px), (pointer: coarse) and (max-height: 500px)';
/** CSS pixels from the left edge where a swipe opens it. */
const EDGE = 28;
/** CSS pixels a finger moves before it counts as a swipe; under the GUI's own, so the page has not started panning. */
const SLOP = 8;
/** px/ms: a flick this fast opens or closes it whatever the distance. */
const FLICK = 0.5;
const ANIM_MS = 200;
/** GUI pixels. */
const ROW = 22;
const PAD = 8;
const TOP = 6;
/** Where the names of a screen's own tabs start. */
const NAME_X = PAD + 20;
/** Screen pixels per GUI pixel. */
const scaleAt = (dpr: number) => Math.max(1, Math.round(2 * dpr));
const SHARE = 'Share';
const COPIED = 'Copied';
const SETTINGS = 'Settings';

export interface MenuShare {
  link: () => string | null;
  copy: (url: string) => Promise<boolean>;
  showLink: (url: string, top: number) => void;
  settings: () => void;
}

/** A tab of the screen shown, for the menu to list. */
export interface MenuRow {
  name: string;
  here: boolean;
  /** Draws its 12-pixel icon. */
  icon: (gfx: Gfx, x: number, y: number) => void;
  pick: () => void;
  /** What its row is made of, and the colour of its name on that. */
  back?: (gfx: Gfx, x: number, y: number, w: number, h: number) => void;
  color?: number;
}
const rowsOf = (s: Screen | null): MenuRow[] => (s as { menuRows?(): MenuRow[] } | null)?.menuRows?.() ?? [];

/** Whether the menu stands in for the tab bar. */
export const isPhone = () => document.body.classList.contains('phone');

/** The GUI scale for a screen of text and buttons on a phone: `css` pixels to a GUI pixel. */
export const phoneGui = (dpr: number, css = 1.5) => (isPhone() ? Math.ceil(css * dpr) : null);

/** What a phone's quest screens leave around them. */
export const PHONE_MARGIN = 2;

/** Opens the menu, for the touch bar's button: browsers may take the swipe for their own Back. */
export const phoneMenu = { open: () => {} };

type Row = { id: BookId | 'share' | 'settings' | MenuRow; y: number };

export function installPhoneMenu(host: Host, share: MenuShare) {
  const body = document.body;
  const tray = document.createElement('div');
  tray.id = 'menu';
  tray.hidden = true;
  const canvas = document.createElement('canvas');
  tray.append(canvas);
  const shade = document.createElement('div');
  shade.id = 'menu-shade';
  shade.hidden = true;
  const handle = document.createElement('div');
  handle.id = 'menu-handle';
  body.append(tray, shade, handle);
  const gfx = new Gfx(canvas.getContext('2d', { alpha: false })!);
  const mq = window.matchMedia?.(PHONE);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  let phone = false;
  let open = false;
  let width = 240;
  let offset = 0;
  let rows: Row[] = [];
  let scale = 1;
  /** How far the list is scrolled, and how far it can be (GUI pixels). */
  let top = 0;
  let topMax = 0;
  let drawn = '';
  let reveal = false;
  let copiedUntil = 0;
  let settleTimer = 0;
  /** A history entry stands for the open menu, so Back closes it. */
  let entry = false;
  let popWait: (() => void) | null = null;

  const draw = () => {
    if (tray.hidden) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.floor(tray.clientWidth * dpr));
    const H = Math.max(1, Math.floor(tray.clientHeight * dpr));
    const ids = shownBooks();
    const now = bookOf(host.screen);
    const shareable = !!share.link();
    const copied = performance.now() < copiedUntil;
    const own = rowsOf(host.screen);
    const key = [W, H, dpr, ids, now, shareable, copied, fontReady(), top, own.length && pendingImages(), own.map((r) => r.name + r.here)].join();
    if (key === drawn) return;
    drawn = key;
    scale = scaleAt(dpr);
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const w = Math.ceil(W / scale);
    rows = ids.map((id, i) => ({ id, y: TOP + i * ROW }));
    let end = TOP + ids.length * ROW + 6;
    rows.push({ id: 'settings', y: end });
    end += ROW;
    if (shareable) {
      rows.push({ id: 'share', y: end });
      end += ROW;
    }
    end += 6;
    for (const r of own) {
      rows.push({ id: r, y: end });
      end += ROW;
    }
    topMax = Math.max(0, end + TOP - Math.floor(H / scale));
    // Opened with the screen's own tab in view, and the next few.
    const here = reveal ? rows.find((r) => typeof r.id === 'object' && r.id.here) : undefined;
    if (here) top = Math.max(0, here.y + ROW * 4 - Math.floor(H / scale));
    reveal = false;
    top = Math.min(top, topMax);
    const g = gfx.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    gfx.ox = gfx.oy = 0;
    gfx.s = gfx.base = scale;
    gfx.fill(0, 0, w, Math.ceil(H / scale), 0xff121215);
    gfx.oy = -Math.round(top * scale);
    if (own.length) gfx.fill(PAD, rows[rows.length - own.length].y - 4, w - PAD * 2, 1, 0xff2c2c33);
    for (const r of rows) {
      const ty = r.y + Math.trunc((ROW - 8) / 2);
      if (typeof r.id === 'object') {
        const { here, name, icon, back, color } = r.id;
        if (back) back(gfx, 0, r.y, w, ROW);
        else if (here) gfx.fill(0, r.y, w, ROW, 0xff3a3a42);
        icon(gfx, PAD + 2, r.y + 5);
        // On two lines where even the widest menu is too narrow.
        const lines = fontReady() ? splitString(name, w - NAME_X - PAD, true).slice(0, 2) : [];
        lines.forEach((l, i) => drawString(gfx, l, NAME_X, ty + i * 9 - (lines.length - 1) * 4, color ?? (here ? 0xffffffff : 0xffa0a0a0), true));
        continue;
      }
      if (r.id === 'settings') {
        gfx.fill(PAD, r.y - 4, w - PAD * 2, 1, 0xff2c2c33);
        if (fontReady()) drawString(gfx, SETTINGS, PAD + 2, ty, 0xffa0a0a0, true);
        continue;
      }
      if (r.id === 'share') {
        if (fontReady()) drawString(gfx, copied ? COPIED : SHARE, PAD + 2, ty, copied ? 0xff55ff55 : 0xffa0a0a0, true);
        continue;
      }
      const here = r.id === now;
      if (here) {
        gfx.fill(0, r.y, w, ROW, 0xff3a3a42);
        gfx.fill(0, r.y, 2, ROW, 0xffffcc33);
      }
      const { name, short } = BOOKS[r.id];
      const label = stringWidth(name) + PAD * 2 + 2 <= w ? name : short;
      if (fontReady()) drawString(gfx, label, PAD + 2, ty, here ? 0xffffffff : 0xffa0a0a0, true);
    }
  };

  const setOffset = (x: number, animate: boolean) => {
    offset = Math.max(0, Math.min(width, x));
    clearTimeout(settleTimer);
    body.classList.toggle('menu-anim', animate);
    body.style.setProperty('--slide', `${offset}px`);
    if (offset > 0 && tray.hidden) {
      tray.hidden = false;
      body.classList.add('slid');
      draw();
    }
  };

  const settle = (to: boolean, animate = true): Promise<void> => {
    open = to;
    setOffset(to ? width : 0, animate);
    shade.hidden = !to;
    if (!to) {
      const done = () => {
        if (open) return;
        body.classList.remove('slid', 'menu-anim');
        tray.hidden = true;
      };
      if (animate && !reduced?.matches) settleTimer = window.setTimeout(done, ANIM_MS + 30);
      else done();
    }
    if (to && !entry) {
      history.pushState({ ...(history.state ?? {}), menu: true }, '', location.href);
      entry = true;
    }
    if (!to && entry) {
      entry = false;
      return new Promise((resolve) => {
        const t = window.setTimeout(() => {
          popWait = null;
          resolve();
        }, 500);
        popWait = () => {
          clearTimeout(t);
          resolve();
        };
        history.back();
      });
    }
    return Promise.resolve();
  };

  const prepare = () => {
    // As wide as the longest name asks for; draw() has about 2 CSS pixels to a GUI pixel.
    const names = fontReady() ? rowsOf(host.screen).map((r) => stringWidth(r.name) + 1) : [];
    const dpr = window.devicePixelRatio || 1;
    const want = Math.ceil(((Math.max(0, ...names) + NAME_X + PAD) * scaleAt(dpr)) / dpr);
    width = Math.min(Math.max(240, want), Math.round(window.innerWidth * 0.8));
    body.style.setProperty('--menu-w', `${width}px`);
    drawn = '';
    reveal = true;
  };

  phoneMenu.open = () => {
    if (!phone || open) return;
    prepare();
    void settle(true);
  };

  /** Where a released drag goes: past 40% or a fast flick opens it. */
  const release = (trail: [number, number][]) => {
    const last = trail[trail.length - 1];
    const first = trail.find((p) => last[1] - p[1] <= 100) ?? last;
    const v = last[1] > first[1] ? (last[0] - first[0]) / (last[1] - first[1]) : 0;
    void settle(v > FLICK || (v > -FLICK && offset > width * 0.4));
  };

  const choose = async (id: Row['id']) => {
    if (id === 'share') {
      const url = share.link();
      if (!url) return;
      if (await share.copy(url)) {
        copiedUntil = performance.now() + 1500;
        draw();
        setTimeout(() => open && void settle(false), 600);
      } else {
        await settle(false);
        share.showLink(url, 4);
      }
      return;
    }
    await settle(false);
    if (id === 'settings') return share.settings();
    const s = host.screen;
    if (s?.popup && id !== bookOf(s)) s.closePopup();
    if (typeof id === 'object') return id.pick();
    if (!s || id === bookOf(s)) return;
    openBook(s, id);
    host.invalidate();
  };

  // The edge swipe, ahead of the GUI: let through until it is clearly a swipe right, then the GUI's
  // touch is cancelled and the page follows the finger.
  let edge: { x0: number; y0: number; claimed: boolean; trail: [number, number][] } | null = null;
  let cancelling = false;
  window.addEventListener(
    'touchstart',
    (e) => {
      if (edge?.claimed) {
        e.stopPropagation();
        return;
      }
      edge = null;
      if (!phone || open || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX > EDGE || !(e.target as Element | null)?.closest?.('#app')) return;
      edge = { x0: t.clientX, y0: t.clientY, claimed: false, trail: [[0, e.timeStamp]] };
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    'touchmove',
    (e) => {
      if (!edge) return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - edge.x0, dy = t.clientY - edge.y0;
      if (!edge.claimed) {
        if (dx > SLOP && dx > 2 * Math.abs(dy)) {
          edge.claimed = true;
          prepare();
          cancelling = true;
          const cancel = new Event('touchcancel');
          Object.defineProperty(cancel, 'touches', { value: [] });
          e.target?.dispatchEvent(cancel);
          cancelling = false;
        } else {
          if (Math.hypot(dx, dy) >= SLOP) edge = null;
          return;
        }
      }
      e.stopPropagation();
      e.preventDefault();
      edge.trail.push([dx, e.timeStamp]);
      if (edge.trail.length > 8) edge.trail.shift();
      setOffset(dx, false);
    },
    { capture: true, passive: false },
  );
  const edgeEnd = (e: TouchEvent) => {
    if (cancelling || !edge) return;
    if (!edge.claimed) {
      edge = null;
      return;
    }
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
    if (e.touches.length) return;
    const trail = edge.trail;
    edge = null;
    release(trail);
  };
  window.addEventListener('touchend', edgeEnd, { capture: true, passive: false });
  window.addEventListener('touchcancel', edgeEnd, { capture: true, passive: false });

  /** Dragging the open menu or the page beside it back; a tap does `tap`. */
  const draggable = (el: HTMLElement, tap: (e: PointerEvent) => void) => {
    let d: { id: number; x0: number; y0: number; top0: number; claimed: boolean; scrolls: boolean; trail: [number, number][] } | null = null;
    el.addEventListener('pointerdown', (e) => {
      if (d || !open) return;
      d = { id: e.pointerId, x0: e.clientX, y0: e.clientY, top0: top, claimed: false, scrolls: false, trail: [[width, e.timeStamp]] };
      el.setPointerCapture?.(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
      if (!d.claimed && !d.scrolls) {
        if (Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy)) d.claimed = true;
        else if (el === tray && topMax > 0 && Math.abs(dy) > SLOP) d.scrolls = true;
      }
      if (d.scrolls) {
        top = Math.max(0, Math.min(topMax, d.top0 - (dy * (window.devicePixelRatio || 1)) / scale));
        draw();
      }
      if (!d.claimed) return;
      d.trail.push([width + dx, e.timeStamp]);
      if (d.trail.length > 8) d.trail.shift();
      setOffset(width + dx, false);
    });
    el.addEventListener('pointerup', (e) => {
      if (!d || e.pointerId !== d.id) return;
      const was = d;
      d = null;
      if (was.claimed) release(was.trail);
      else if (!was.scrolls && Math.hypot(e.clientX - was.x0, e.clientY - was.y0) < SLOP * 2) tap(e);
    });
    el.addEventListener('pointercancel', (e) => {
      if (!d || e.pointerId !== d.id) return;
      const was = d;
      d = null;
      if (was.claimed) release(was.trail);
    });
  };
  draggable(shade, () => void settle(false));
  draggable(tray, (e) => {
    const r = canvas.getBoundingClientRect();
    const y = ((e.clientY - r.top) * (window.devicePixelRatio || 1)) / scale + top;
    const row = rows.find((w) => y >= w.y && y < w.y + ROW);
    if (row) void choose(row.id);
  });

  /** Drops a stale menu mark from the history entry shown; true if there was one. */
  const unmark = () => {
    const state = history.state as Record<string, unknown> | null;
    if (!state?.menu) return false;
    const rest = { ...state };
    delete rest.menu;
    history.replaceState(rest, '', location.href);
    return true;
  };
  window.addEventListener(
    'popstate',
    (e) => {
      if (popWait) {
        e.stopImmediatePropagation();
        const done = popWait;
        popWait = null;
        done();
      } else if (entry) {
        e.stopImmediatePropagation();
        entry = false;
        void settle(false);
      } else if (unmark()) {
        // Forward onto the entry of a menu since closed: nothing to show.
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  unmark();

  // The menu has the keys while open: Escape and Backspace close it, the rest wait.
  window.addEventListener(
    'keydown',
    (e) => {
      if (!open) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.key === 'Escape' || e.key === 'Backspace') void settle(false);
    },
    true,
  );

  const apply = () => {
    phone = !!mq?.matches;
    body.classList.toggle('phone', phone);
    if (!phone && (open || offset > 0)) {
      edge = null;
      void settle(false, false);
    }
  };
  mq?.addEventListener?.('change', apply);
  window.addEventListener('resize', () => {
    if (!open) return;
    prepare();
    setOffset(width, false);
    draw();
  });
  apply();

  return { draw, isPhone: () => phone };
}
