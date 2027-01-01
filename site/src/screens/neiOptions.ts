// NEI's options button (bottom left) opens the site settings here; it does nothing else outside the
// game. Drawn over the screen by the host, so the screens in src/nei/ stay as NEI has them.

import type { Host, HostOverlay } from '../gui/screen.ts';
import type { Gfx, Tooltip } from '../gui/core.ts';
import { inside, type Rect } from '../nei/draw.ts';
import { SettingsScreen } from './settings.ts';

export class NeiOptions implements HostOverlay {
  constructor(private host: Host) {}

  private get screen() {
    const s = this.host.screen;
    return s && (s as { neiScreen?: boolean }).neiScreen ? s : null;
  }
  /** NEI's options button (ItemPanelOverlay.options). */
  private button(): Rect | null {
    const s = this.screen;
    if ((s as { coversOptions?: boolean } | null)?.coversOptions) return null;
    const own = (s as { optionsButton?(): Rect } | null)?.optionsButton?.();
    return own ?? (s && { x: 2, y: s.height - 22, w: 20, h: 20 });
  }

  covers(mx: number, my: number) {
    const b = this.button();
    return !!b && inside(b, mx, my);
  }

  draw(_gfx: Gfx, _mx: number, _my: number) {}

  mouseDown(_mx: number, _my: number, b: number) {
    const s = this.screen;
    if (!s) return;
    // A click beside everything: NEI's search field lets go of the keyboard.
    s.mouseDown(-1, -1, 0);
    if (b === 0) this.host.show(new SettingsScreen(s));
  }

  tooltip(): Tooltip {
    return ['Site settings', '§7Version, compare and GUI scale'];
  }
}
