// Aspect Recipe Index's "Items Containing Aspect" tab (ItemsContainingAspectHandler, with
// showUnscannedItems): one recipe per aspect, its result the aspect, below it every object that
// holds the aspect with the amount it holds (at most 64), most first, nine to a row.

/** The essentia an object smelts into: the data export's Thaumcraft essentiaSmelting recipes, with item keys. */
export interface ObjectAspects {
  key: string;
  aspects: { tag: string; amount: number }[];
}

export interface AspectItems {
  tag: string;
  items: { key: string; n: number }[];
}

/** Where the stacks go, relative to the recipe (STACKS_OVERLAY_START_X/Y and the result's place). */
export const ASPECT_RESULT = { x: 75, y: 5 } as const;
export const ASPECT_ROWS_AT = { x: 2, y: 30 } as const;

/** The aspects in `order` first (tags as Thaumcraft writes them), then the rest by tag. */
export function aspectItems(objects: ObjectAspects[], order: readonly string[] = []): AspectItems[] {
  const by = new Map<string, { key: string; n: number }[]>();
  for (const o of objects) {
    for (const a of o.aspects) {
      const n = Math.min(Math.trunc(a.amount), 64);
      if (n <= 0) continue;
      const tag = a.tag.toLowerCase();
      let list = by.get(tag);
      if (!list) by.set(tag, (list = []));
      if (!list.some((x) => x.key === o.key)) list.push({ key: o.key, n });
    }
  }
  const rank = new Map(order.map((t, i) => [t.toLowerCase(), i]));
  return [...by.entries()]
    .sort(([a], [b]) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || (a < b ? -1 : a > b ? 1 : 0))
    .map(([tag, items]) => ({ tag, items: items.map((x, i) => ({ ...x, i })).sort((a, b) => b.n - a.n || a.i - b.i).map(({ key, n }) => ({ key, n })) }));
}

/** A stack's place in the grid, and the recipe's height (getRecipeHeight). */
export const aspectSlot = (i: number) => ({ x: ASPECT_ROWS_AT.x + 1 + (i % 9) * 18, y: ASPECT_ROWS_AT.y + 1 + Math.trunc(i / 9) * 18 });
export const aspectRows = (count: number) => Math.trunc((count + 8) / 9);
export const aspectRecipeHeight = (count: number) => ASPECT_ROWS_AT.y + 18 * aspectRows(count) + 2;
