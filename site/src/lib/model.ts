// Shapes of the generated site data (public/data/*.json).
// Produced by scripts/build-quests.ts and scripts/build-items.ts, read by the site.

/** An item stack as BetterQuesting stores it. */
export interface ItemRef {
  /** Registry name, e.g. "gregtech:gt.metaitem.01". */
  id: string;
  /** Damage / meta value. 32767 is the ore dictionary wildcard. */
  dmg: number;
  /** Stack size. */
  n: number;
  /** Ore dictionary name, when the task accepts any item of that name. */
  ore?: string;
  /** NBT tag with type suffixes removed (longs as strings). */
  nbt?: Record<string, unknown>;
  /** Stack key "<id>@<dmg>#<hash>" for stacks with NBT; their exact icon is indexed under it. */
  k?: string;
}

export interface FluidRef {
  fluid: string;
  /** Amount in mB. */
  n: number;
}

/** Prerequisite link. type: 0 normal, 1 implicit, 2 hidden (BQ's line visibility). */
export type PrereqRef = [id: string, type?: number];

/** A task or reward: its BetterQuesting type id plus its properties with suffixes removed. */
export interface TaskData {
  type: string;
  [key: string]: unknown;
}

export interface Quest {
  id: string;
  name: string;
  desc: string;
  icon?: ItemRef;
  pre: PrereqRef[];
  tasks: TaskData[];
  rewards: TaskData[];
  /** Quest properties that differ from QuestbookData.defaults. */
  props: Record<string, unknown>;
}

/** Placement of a quest on a questline: [questId, x, y, width, height]. */
export type Placement = [id: string, x: number, y: number, w: number, h: number];

export interface QuestLine {
  id: string;
  name: string;
  desc: string;
  icon?: ItemRef;
  visibility: string;
  bgImage: string;
  bgSize: number;
  quests: Placement[];
}

export interface QuestbookData {
  format: 1;
  generatedAt: string;
  source: { repo: string; commit: string; date: string };
  /** Global questbook settings (QuestSettings.json), suffixes removed. */
  settings: Record<string, unknown>;
  /** Most common value of each quest property; Quest.props only lists the differences. */
  defaults: Record<string, unknown>;
  lines: QuestLine[];
  quests: Record<string, Quest>;
}

/**
 * One exchange of the Vending Machine (com.cubefury.vendingmachine.trade.Trade): coins and items
 * in, items out.
 */
export interface VendingTrade {
  /** Coins paid, as the coin items the questbook shows for them (CurrencyItem.getItemRepresentation). */
  coins: ItemRef[];
  /** Items consumed. */
  from: ItemRef[];
  /** Items that must be present but are not consumed. */
  keep: ItemRef[];
  /** Items received. */
  to: ItemRef[];
}

/** A trade group: trades that share a cooldown and unlock together (TradeGroup). */
export interface VendingGroup {
  id: string;
  category: string;
  /** Cooldown in seconds (-1: none). */
  cooldown: number;
  /** Trades allowed per cooldown (-1: no limit). */
  maxTrades: number;
  /** Quests that unlock the group (its "betterquesting" requirements). */
  quests: string[];
  trades: VendingTrade[];
}

/** public/data/vending.json: the modpack's config/vendingmachine/tradeDatabase.json. */
export interface VendingData {
  format: 1;
  source: QuestbookData['source'];
  groups: VendingGroup[];
}

/** Entry in the item index: display name and icon file. */
export interface ItemInfo {
  /** Display name. */
  n: string;
  /** Icon file name inside data/icons/, if one was rendered: the icon's own, or a sheet of several. */
  i?: string;
  /** In a sheet: where the icon's strip starts, and its layer size (absent: the whole file, as wide as a layer). */
  x?: number;
  y?: number;
  s?: number;
  /** Mod id. */
  m?: string;
  /**
   * Icons rendered from the exact quest stack are vertical strips of square layers: the animation
   * frames, then (when lit) the light layer and the optional texture layer. See
   * exporter/.../QuestStackIconExporter.java.
   */
  /** Number of animation frames (absent: 1). */
  f?: number;
  /** Length of each frame in game ticks. */
  t?: number[];
  /** Lit by the GUI item lights: 1 = frames are unlit colours plus a light layer, 2 = plus a texture layer. */
  l?: 1 | 2;
  /** Draw the enchantment glint over it. */
  g?: 1;
  /**
   * The item looks different on every render (a random pulse or a clock-driven glitch): the frames
   * are samples, and one is picked at random on every display frame.
   */
  r?: 1;
  /** The frames are a stretch of a drift with the clock (shaders): played forwards, then back. */
  b?: 1;
}

export interface ItemIndex {
  format: 1;
  generatedAt: string;
  /** stages: which game-data publish each export stage came from, when not all from the full export. */
  source: { dailyTag: string; stages?: Record<string, { release: string; from: 'full' | 'partial'; build: string; published: string }> };
  /** Keyed by "registryId@meta" for items and "fluid:name" for fluids. */
  items: Record<string, ItemInfo>;
}

export const itemKey = (id: string, dmg: number) => `${id}@${dmg}`;
export const fluidKey = (name: string) => `fluid:${name}`;
