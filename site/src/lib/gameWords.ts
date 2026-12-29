// Words the game's own screens show (BetterQuesting, NEI, GregTech's NEI handlers), by their lang key: in the language
// shown when the lang stage has them, else in English. Free of the browser, for the data build and the tests.

/** The English of the words the site draws itself, as the game's en_US.lang files have them. */
export const GAME_WORDS = {
  'nei.showHotkeys': 'Hold %s for hotkeys',
  'nei.key.alt': 'ALT',
  'nei.key.ctrl': 'CTRL',
  'nei.key.shift': 'SHIFT',
  'nei.mouse.left': 'LMB',
  'nei.mouse.right': 'RMB',
  'nei.mouse.scroll': 'Scroll',
  'nei.mouse.drag': 'Drag',
  'nei.itempanel.open_crafting': 'Recipe to make this item',
  'nei.itempanel.open_usage': 'Recipes that use this item',
  'nei.recipe.accepts': 'Accepts following',
  'nei.recipe.accepts.scroll': 'Change Item',
  'nei.recipe.badge.chance.consume': 'Consume Chance: %s',
  'nei.recipe.badge.chance.output': 'Output Chance: %s',
  'nei.recipe.badge.nc.tooltip': 'Does not get consumed in the process',
  'nei.recipe.page': 'Page %s/%s',
  'nei.recipe.shaped': 'Shaped Crafting',
  'nei.recipe.shapeless': 'Shapeless Crafting',
  'nei.recipe.furnace': 'Smelting',
  'nei.recipe.favorite': 'Favorite',
  'nei.recipe.favorite.change_result_index': 'Change Output',
  'nei.recipe.sort.favorites.enabled': 'Show favorite recipes first (enabled)',
  'nei.recipe.sort.favorites.disabled': 'Show favorite recipes first (disabled)',
  'nei.recipe.search.tooltip.name': 'Filter Syntax',
  'nei.recipe.search.tooltip.input': '%s§ftext§8 - §7search in inputs',
  'nei.recipe.search.tooltip.output': '%s§ftext§8 - §7search in outputs',
  'nei.recipe.search.tooltip.auxiliary': '%s§ftext§8 - §7search in other stacks',
  'nei.bookmark.add_item': 'Add Bookmark',
  'nei.bookmark.add_item_with_count': 'Add Bookmark with Count',
  'nei.bookmark.add_item_with_recipe': 'Add Bookmark with Recipe',
  'nei.bookmark.add_item_with_recipe_and_count': 'Add Bookmark with Recipe & Count',
  'nei.bookmark.change_quantity': 'Change Quantity',
  'nei.bookmark.change_quantity_step': 'Change Quantity with Multiplier',
  'nei.bookmark.item.sorting': 'Move Position',
  'nei.bookmark.group.sorting': 'Move Position',
  'nei.bookmark.group': 'Bookmarks Group',
  'nei.bookmark.group.toggle_collapse': 'Toggle Collapse/Expand',
  'nei.bookmark.group.toggle_mode': 'Toggle Group Mode',
  'nei.bookmark.group.include_group': 'Create/Include Group',
  'nei.bookmark.group.exclude_group': 'Remove/Exclude Group',
  'nei.bookmark.group.remove_recipe': 'Remove Group',
  'nei.bookmark.remove_item': 'Remove Item',
  'nei.bookmark.remove_recipe': 'Remove Recipe',
  'nei.bookmark.toggle.tip': 'Toggle visibility of the Bookmark Panel',
  'nei.itempanel.collapsed.button.tip': 'Collapse/Expand All Collapsible Items',
  'nei.itempanel.collapsed.hint.expand': 'Expand Group (%d items)',
  'nei.itempanel.collapsed.hint.collapse': 'Collapse Group (%d items)',
  'nei.itempanel.loading': 'Loading Item List...',
  'nei.itempanel.quantity.default': 'One stack',
  'nei.inventory.item_subsets': 'Item Subsets',
  'nei.inventory.search.placeholder': 'Search...',
  'nei.options': 'NEI Options',
  'GT5U.nei.display.total': 'Total: %s EU',
  'GT5U.nei.display.usage': 'Usage: %s EU/t %s',
  'GT5U.nei.display.voltage': 'Voltage: %s EU/t %s',
  'GT5U.nei.display.amperage': 'Amperage: %s A',
  'GT5U.nei.display.duration.seconds': 'Time: %s seconds',
  'GT5U.nei.display.duration.ticks': 'Time: %s ticks',
  'container.crafting': 'Crafting',
} as const;
export type GameWord = keyof typeof GAME_WORDS;

/** The handlers the data build makes itself, and the word NEI names them by. */
export const HANDLER_WORDS: Record<string, GameWord> = {
  'crafting.shaped': 'nei.recipe.shaped',
  'crafting.shapeless': 'nei.recipe.shapeless',
  smelting: 'nei.recipe.furnace',
};

/** The keys the site reads: its own list, and BetterQuesting's and the vanilla ones its lang files give tr(). */
export const usesWord = (key: string) => key in GAME_WORDS || /^(betterquesting|bq_standard|gui|container)\./.test(key);

/** java.lang.String.format subset: %s, %d, %n$s, %%. */
export function format(pattern: string, args: unknown[]): string {
  let auto = 0;
  return pattern.replace(/%(?:(\d+)\$)?([sdfn%])/g, (m, pos: string | undefined, kind: string) => {
    if (kind === '%') return '%';
    if (kind === 'n') return '\n';
    const idx = pos ? Number(pos) - 1 : auto++;
    if (idx >= args.length) return m;
    const v = args[idx];
    return kind === 'd' ? String(Math.trunc(Number(v))) : String(v);
  });
}

const shown = new Map<string, string>();

/** The language's words from here on (only those that differ from English). */
export function setGameWords(words: Record<string, string>) {
  shown.clear();
  for (const [k, v] of Object.entries(words)) shown.set(k, v);
}

export const gameWord = (key: string): string | undefined => shown.get(key);

/** A word as the game shows it, its %s filled in. */
export const word = (key: GameWord, ...args: unknown[]) => format(shown.get(key) ?? GAME_WORDS[key], args);

const KEY_WORDS: Record<string, GameWord> = {
  ALT: 'nei.key.alt', CTRL: 'nei.key.ctrl', SHIFT: 'nei.key.shift', LMB: 'nei.mouse.left', RMB: 'nei.mouse.right', Scroll: 'nei.mouse.scroll', Drag: 'nei.mouse.drag',
};

/** A hotkey as NEI writes it ("CTRL + SHIFT + A"), its key and mouse names in the language shown. */
export const hotkey = (keys: string) => keys.split(' + ').map((k) => (KEY_WORDS[k] ? word(KEY_WORDS[k]) : k)).join(' + ');
