// Shapes of the recipe data in public/data/nei/ (written by scripts/build-recipes.ts).

/**
 * One slot of a recipe. A plain number is one item (its index in NeiItems.keys) with amount 1.
 * -1 marks a slot whose item is unknown.
 */
export type Slot = number | SlotObj;
export interface SlotObj {
  /** Item index, or the items the slot cycles through (alternatives, wildcard metas). */
  i?: number | number[];
  /** Ore dictionary entry (index into NeiItems.ore): the slot cycles through its members. */
  o?: number;
  /** Amount (absent: 1). Fluids are in mB. */
  n?: number;
  /** Chance out of 10000 (absent: always). */
  c?: number;
  /** Not consumed. */
  nc?: 1;
  /** GT: the recipe slot this stack is in, when it differs from its place in the list. */
  p?: number;
}

/**
 * A recipe. Which fields are set depends on the handler kind:
 * - shaped: w (grid width), g (grid slots by index, null = empty), o (output)
 * - shapeless: g (ingredients), o
 * - smelting: i (ingredient), o
 * - gt: e (EU/t), d (ticks), s (special value), ii/io (items in/out), fi/fo (fluids in/out),
 *   sp (special slot items), f (fusion start-up EU)
 */
export interface NeiRecipe {
  w?: number;
  g?: (Slot | null)[];
  o?: Slot;
  i?: Slot;
  e?: number;
  d?: number;
  s?: number;
  ii?: Slot[];
  io?: Slot[];
  fi?: Slot[];
  fo?: Slot[];
  sp?: Slot[];
  f?: number;
  /** GT description lines as the exporter recorded them, when they are not the standard ones. */
  t?: string[];
  /** GT description lines after the standard ones (heat, coil, cleanroom...). */
  x?: string[];
  /** Generic handlers: the positioned stacks. */
  ps?: GenericStack[];
  /** Generic handlers: text the handler draws, [text, x, y, colour, shadow, layer 0 back / 1 front, scale]. */
  tx?: [string, number, number, number, number, number, number?][];
  /** Generic handlers: lines drawn over the stacks, [x1, y1, x2, y2, ARGB, width in screen pixels]. */
  ln?: [number, number, number, number, number, number][];
  /** Generic handlers: areas with a tooltip of their own, [x, y, w, h, lines]. */
  tp?: [number, number, number, number, string[]][];
  /** Rows of inventory slots drawn under the stacks: x, y, rows (Items Containing Aspect). */
  sr?: [number, number, number];
  /** Generic handlers: pictures (NeiHandlers.pics) drawn under and over the stacks. */
  bg?: number;
  fg?: number;
  /** MobsInfo's tabs: the mob's sheet (mobs/<n>.png, laid out as NeiHandlers.mob says). */
  mob?: number;
  /** BetterQuesting's tab: the quest's id and name. */
  q?: string;
  qn?: string;
}

/** A stack of a generically captured handler (PositionedStack). */
export interface GenericStack {
  x: number;
  y: number;
  /** Size when not 16 x 16 (tanks and other stacks that draw themselves). */
  w?: number;
  h?: number;
  /** 0 ingredient, 1 result, 2 other. */
  r: number;
  s: Slot;
  /** Extra tooltip lines (PositionedStack.setTooltip). */
  tip?: string[];
  /** A display name the stack was given (ItemStack.setStackDisplayName), shown instead of the item's. */
  name?: string;
  /** Draws itself: pictured in the background, so no item is drawn. */
  d?: 1;
}

/** Cells reserved per sheet in NeiItems.icons (a 768 px sheet of 32 px icons has 576). */
export const ICON_CELLS = 1024;

export interface NeiItems {
  format: 2;
  generatedAt: string;
  source: { dailyTag: string };
  /** Item keys: "registryId@meta", "registryId@meta#nbtHash", or "fluid:name". */
  keys: string[];
  names: string[];
  /** Index into modNames, -1 for fluids. */
  mods: number[];
  modNames: string[];
  /** Icon of each item: sheet * ICON_CELLS + cell, or -1. */
  icons: number[];
  /** Icon size of each sheet (icons/<n>.png): 32, 64, 128 or 256 px; sheets are 768 px wide. */
  sheets: number[];
  /** Ore dictionary entries the recipes use: [name, member item indexes]. */
  ore: [name: string, members: number[]][];
  /** NEI's fluid display stacks: the fluid each shows ("fluid:name"), by item index. */
  fluid?: Record<number, string>;
  /** Forestry individuals: the species in their genome, by item index (looked up as "species:<uid>"). */
  species?: Record<number, string>;
}

/** A ModularUI drawable the exporter read: a texture (or part of one), or just its class. */
export interface GtDrawable {
  type: string;
  /** Resource location, e.g. "gregtech:textures/gui/progressbar/arrow.png". */
  location?: string;
  /** The part of the texture used, as fractions of its size. */
  u0?: number;
  v0?: number;
  u1?: number;
  v1?: number;
  /** AdaptableUITexture: the part's size in GUI pixels and its border, drawn as a nine-slice. */
  imageWidth?: number;
  imageHeight?: number;
  borderU?: number;
  borderV?: number;
  /** A wrapper's drawable. */
  inner?: GtDrawable;
}

/** A widget of GregTech's NEI template, positioned relative to the recipe (window offset included). */
export interface GtWidget {
  type: string;
  pos: [number, number];
  size: [number, number];
  background?: GtDrawable[];
  /** Slot widgets: which stacks they hold, and the slot number. */
  slot?: 'itemIn' | 'itemOut' | 'special' | 'fluidIn' | 'fluidOut';
  index?: number;
  /** DrawableWidget: the picture (logo, extra textures). */
  drawable?: GtDrawable;
  /** ProgressBar: the empty and full textures, the direction it fills and its step count. */
  empty?: GtDrawable;
  full?: GtDrawable;
  direction?: string;
  imageSize?: number;
}

export interface GtTemplate {
  size: [number, number];
  background: GtDrawable[];
  widgets: GtWidget[];
}

/** GregTech's NEI view of one recipe map tab, as the exporter recorded it. */
export interface GtLayout {
  /** Slot counts of the template: item in, item out, fluid in, fluid out. */
  max?: [number, number, number, number];
  amperage?: number;
  useSpecialSlot?: boolean;
  /** NEIRecipeProperties.recipeBackgroundSize and recipeBackgroundOffset. */
  bgSize?: [number, number];
  bgOffset?: [number, number];
  /** GTNEIDefaultHandler.WINDOW_OFFSET. */
  offset?: [number, number];
  template?: GtTemplate;
  /** Positions (slot frames, without the offset) for recipes with more stacks than the template, by count. */
  itemIn?: Record<string, [number, number][]>;
  itemOut?: Record<string, [number, number][]>;
  fluidIn?: Record<string, [number, number][]>;
  fluidOut?: Record<string, [number, number][]>;
}

export interface NeiHandler {
  id: string;
  name: string;
  /**
   * quest: BetterQuesting's tab, whose recipes the site makes from the questbook (quests.ts).
   * structure: BlockRenderer6343's multiblock tab, a 3D view per structure (neiStructures.ts).
   */
  kind: 'shaped' | 'shapeless' | 'smelting' | 'gt' | 'generic' | 'quest' | 'structure';
  count: number;
  /** Recipe chunks: [file number, recipe count], in recipe order. */
  chunks: [number, number][];
  catalysts: Slot[];
  icon?: Slot;
  /** Tab tooltip (getRecipeTabName) and mod name, when they differ from name / the default. */
  tab?: string;
  mod?: string;
  /** NEI shows chance and "not consumed" badges on stacks. */
  badges?: boolean;
  /** HandlerInfo: recipe height and the gap above each recipe. */
  height: number;
  yShift: number;
  layout?: GtLayout;
  /** GT: the most item/fluid inputs/outputs any recipe has, for when the layout was not recorded. */
  max?: [number, number, number, number];
  /** Recipe width when not NEI's default 166 (HandlerInfo). */
  width?: number;
  /** HandlerInfo.multipleWidgetsAllowed: false when NEI shows one recipe per page. */
  multiple?: false;
  /** Each recipe's height (getRecipeHeight), for handlers whose recipes are not all `height` tall. */
  heights?: number[];
  /**
   * Generic handlers whose foreground moves with the tick counter (progress bars): the period in
   * ticks, the ticks within it where the picture changes, and the picture (pics, -1 for none) of the
   * moving part from each of those ticks on. Recipes' own foregrounds leave that part out.
   */
  anim?: { period: number; keys: number[]; pics: number[] };
}

export interface NeiHandlers {
  format: 1;
  handlers: NeiHandler[];
  /** The fuels the smelting handler shows in turn (item indexes). */
  fuels?: number[];
  /** Generic handlers' pictures (pictures/<n>.png): x, y relative to the recipe, width, height. */
  pics?: [number, number, number, number][];
  mob?: MobPreview;
}

/**
 * MobsInfo's mob preview: the mob rendered at `scale` pixels per GUI unit, filling `box` (x, y,
 * width, height relative to the recipe), once for each turn. A sheet holds a row per pitch and a
 * column per yaw, as atan(look / 40) where look is the anchor (less 25 for pitch) minus the mouse,
 * which is what GuiInventory.func_147046_a turns the mob by.
 */
export interface MobPreview {
  box: [number, number, number, number];
  anchor: [number, number];
  scale: number;
  yaws: number[];
  pitches: number[];
}

/** NEI's item list (list.json): item indexes in NEI's order, and the collapsible groups. */
export interface NeiList {
  format: 1;
  items: number[];
  /** Group of each listed item (index into groups), -1 for none. */
  group: number[];
  /** [display name, expanded by default]. */
  groups: [string, number][];
}

/** tooltips.json: what the item panel's tooltips and NEI's search read beyond items.json. */
export interface NeiTooltips {
  format: 1;
  /** Tooltip lines under the name, by item index. */
  lines: Record<number, string[]>;
  /** Rarity colour code of the name, by item index, when not white. */
  rarity: Record<number, string>;
  /** Ore dictionary names, and the ones each listed item has. */
  ores: string[];
  ore: Record<number, number[]>;
  /** NEI's identifier search (&): numeric item ids by registry name, and whole identifiers of stacks that differ (fluids). */
  ids?: Record<string, number>;
  idents?: Record<number, string>;
  /** NEI's item subsets (%): full name and [start, length] runs of positions in the item list. */
  subsets?: [name: string, runs: number[]][];
  /** Lines whose text changes over time, by item index. */
  anim?: Record<number, TooltipAnim[]>;
}

/**
 * Tooltip text that changes over time (GTNHLib's animated tooltips: GregTech's UXV+ tiers): the
 * lines from `line` (an index into NeiTooltips.lines) spanning `lines` lines, sampled every `step` ms
 * as [text, number of steps] runs that loop. Text with several lines has them joined by "\n".
 */
export interface TooltipAnim {
  line: number;
  lines: number;
  step: number;
  frames: [text: string, steps: number][];
}

export interface NeiRecipeChunk {
  /** Handler index. */
  h: number;
  r: NeiRecipe[];
}

/**
 * Index entry of one key (an item's base key "registryId@meta", "fluid:name" or "ore:name"):
 * m = recipes that make it, u = recipes that use it, as [handler, recipe numbers] pairs;
 * c = handlers it is a catalyst of; gm / gu = other keys whose GregTech recipes / usages GregTech's
 * tabs show for this one too (unified and familiar items, a fluid and its containers).
 */
export type NeiIndexShard = Record<
  string,
  { m?: [number, number[]][]; u?: [number, number[]][]; c?: number[]; gm?: string[]; gu?: string[] }
>;

export const INDEX_SHARDS = 256;

/** The key an item's recipes are indexed under: without its NBT, but for aspects, which are one item told apart by it. */
export const plainIndexKey = (key: string) => (key.startsWith('aspectrecipeindex:aspect@0#') ? key : key.replace(/#.*$/, ''));

/** FNV-1a hash of a key, to pick its index shard. */
export function shardOf(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % INDEX_SHARDS;
}

/** ReadableNumberConverter.toWideReadableForm: at most four characters (its "precision" divides whole numbers, so none shows). */
export function wideReadable(n: number): string {
  let base = Math.trunc(n), e = -1, s = String(base);
  while (s.length > 4) {
    base = Math.trunc(base / 1000);
    s = String(base) + 'kMGTPE'[++e];
  }
  return s;
}
