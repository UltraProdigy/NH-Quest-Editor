// The two sides of a review or comparison as two buttons, the one shown pressed in.

import { Transform, type Anchor, type Panel } from '../gui/core.ts';
import { PanelButton } from '../gui/widgets.ts';
import { stringWidth } from '../gui/font.ts';
import { reviewHooks } from '../review/hooks.ts';
import { isPhone } from '../phoneMenu.ts';

/** Add the switch ending at `right` (from the anchor); returns its width. */
export function addSideSwitch(parent: { add<T extends Panel>(p: T): T }, anchor: Anchor, right: number, y: number, after?: () => void) {
  const shown = reviewHooks.showingBefore();
  const names = [reviewHooks.side(true), reviewHooks.side(false)];
  const widths = names.map((n) => Math.max(40, stringWidth(`§l${n}`) + 12));
  let x = right - widths[0] - widths[1];
  const start = x;
  [true, false].forEach((before, i) => {
    const on = before === shown;
    parent.add(new PanelButton(Transform.at(anchor, x, y, widths[i], 16), {
      text: on ? `${before ? '§c' : '§a'}§l${names[i]}` : names[i],
      active: !on,
      tooltip: on
        ? [`Showing the questbook ${reviewHooks.sideLong(before)}`, isPhone() ? '§7Tap the other side to switch' : '§7Press B or click the other side to switch']
        : [`Show the questbook ${reviewHooks.sideLong(before)}`, ...(isPhone() ? [] : ['§7B switches too'])],
      onClick: () => {
        reviewHooks.toggleBefore();
        after?.();
      },
    }));
    x += widths[i];
  });
  return right - start;
}
