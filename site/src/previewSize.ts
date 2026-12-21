// The recipe window's size in link preview pictures: just tall enough for the page it shows.

/** NEI's usual window height, the least a preview window gets. */
export const MIN_WINDOW = 166;
/** Room left under the last recipe. */
const MARGIN = 8;

/**
 * The window height (GUI pixels) for a page whose recipes take `used` pixels, when the full window is
 * `full` tall with `chrome` pixels of it outside the recipe area. Never taller than the full window,
 * so the page keeps the recipes it has in game at that height.
 */
export const previewHeight = (used: number, full: number, chrome: number) => Math.min(full, Math.max(MIN_WINDOW, used + chrome + MARGIN));

/** The even spacing above and between a page's recipes in a window of `avail` recipe pixels (NEI's evenRecipeSpacing). */
export const previewGap = (avail: number, used: number, count: number) => Math.max(0, Math.trunc((avail - used) / (count + 1)));
