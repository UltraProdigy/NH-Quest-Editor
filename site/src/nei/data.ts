// Loading and lookups for the recipe data (public/data/nei/, see model.ts). Everything is fetched
// the first time a recipe view needs it and cached.

import { fetchJson, dataUrl, image } from '../gui/assets.ts';
import { type Gfx, type Tooltip, type TouchView, keys as heldKeys } from '../gui/core.ts';
import { animating, changesAt, invalidate, nextStep } from '../gui/frame.ts';
import { drawString, stringWidth } from '../gui/font.ts';
import { drawItemKey, itemInfo, preloadIcons, itemFallback } from '../gui/items.ts';
import type {
  NeiItems, NeiHandlers, NeiHandler, NeiRecipe, NeiRecipeChunk, NeiIndexShard, Slot, SlotObj, NeiList, NeiTooltips, MobPreview,
  TooltipAnim,
} from './model.ts';
import { ICON_CELLS, plainIndexKey, shardOf, wideReadable } from './model.ts';
import { language, translations } from '../language.ts';

const DIR = 'nei/';

let items: NeiItems | null = null;
let handlers: NeiHandler[] = [];
let fuels: number[] = [];
let pics: [number, number, number, number][] = [];
let mobPreview: MobPreview | null = null;
let keyIndex = new Map<string, number>();
let speciesByKey = new Map<string, string>();
/** Ore names each item belongs to (only names some recipe uses). */
let oreOf = new Map<number, number[]>();
let loading: Promise<boolean> | null = null;
/** The English names of the items shown by another name. */
let english = new Map<number, string>();

/** Load the item table and the handler list. Resolves false when there is no recipe data. */
export function loadNei(): Promise<boolean> {
  loading ??= (async () => {
    try {
      const [it, hs, translate] = await Promise.all([
        fetchJson<NeiItems>(dataUrl(DIR + 'items.json')),
        fetchJson<NeiHandlers>(dataUrl(DIR + 'handlers.json')),
        language.code ? translations().then((m) => m.neiNames()).catch(() => null) : null,
      ]);
      if (translate) english = translate(it, hs.handlers);
      items = it;
      handlers = hs.handlers;
      fuels = hs.fuels ?? [];
      pics = hs.pics ?? [];
      mobPreview = hs.mob ?? null;
      keyIndex = new Map(it.keys.map((k, i) => [k, i]));
      speciesByKey = new Map(Object.entries(it.species ?? {}).map(([i, sp]) => [it.keys[Number(i)], sp]));
      itemFallback.draw = drawNeiKey;
      itemFallback.name = (key) => {
        const i = itemIndexOf(key);
        return i === undefined ? undefined : it.names[i];
      };
      invalidate();
      oreOf = new Map();
      it.ore.forEach(([, members], o) => {
        for (const m of members) {
          const list = oreOf.get(m);
          if (list) list.push(o);
          else oreOf.set(m, [o]);
        }
      });
      return true;
    } catch (e) {
      console.warn('No recipe data:', e);
      return false;
    }
  })();
  return loading;
}

export const neiLoaded = () => items !== null;
export const handlerList = () => handlers;
/** The smelting handler's fuels, when the export recorded them. */
export const fuelList = () => fuels;
export const itemCount = () => items?.keys.length ?? 0;
export const itemKeyAt = (i: number) => items?.keys[i] ?? '';
export const itemIndexOf = (key: string) => keyIndex.get(key) ?? keyIndex.get(key.replace(/#.*$/, ''));
export const oreName = (o: number) => items?.ore[o]?.[0] ?? '';
export const oreMembers = (o: number) => items?.ore[o]?.[1] ?? [];
/** Ore dictionary entries of items.json by name. */
export const oreEntries = () => items?.ore ?? [];

/** Draw a generic handler's picture with the recipe's origin at (x, y). */
export function picture(gfx: Gfx, n: number, x: number, y: number) {
  const p = pics[n];
  if (!p || !p[2]) return;
  const img = image(extraPics.get(n) ?? dataUrl(`${DIR}pictures/${n}.png`));
  if (img) gfx.image(img, 0, 0, p[2], p[3], x + p[0], y + p[1], p[2], p[3]);
}

/**
 * MobsInfo's mob in its box (MobUtils.renderMobPreview), turned towards the mouse (relative to the
 * recipe; null looks straight ahead) with the sheet's nearest turn.
 */
export function drawMob(gfx: Gfx, n: number, x: number, y: number, mouse: [number, number] | null) {
  const m = mobPreview;
  if (!m) return;
  const img = image(extraMobs.get(n) ?? dataUrl(`${DIR}mobs/${n}.png`));
  if (!img) return;
  const nearest = (list: number[], v: number) => {
    let best = 0;
    for (let i = 1; i < list.length; i++) if (Math.abs(list[i] - v) < Math.abs(list[best] - v)) best = i;
    return best;
  };
  const col = mouse ? nearest(m.yaws, Math.atan((m.anchor[0] - mouse[0]) / 40)) : nearest(m.yaws, 0);
  const row = mouse ? nearest(m.pitches, Math.atan((m.anchor[1] - 25 - mouse[1]) / 40)) : nearest(m.pitches, 0);
  const [bx, by, bw, bh] = m.box;
  const fw = bw * m.scale, fh = bh * m.scale;
  gfx.icon(img, col * fw, row * fh, fw, fh, x + bx, y + by, bw, bh);
}

// ---------------------------------------------------------------- NEI's item list

let list: NeiList | null = null;
let listLoading: Promise<NeiList | null> | null = null;
/** NEI's item list (list.json); null when the data has none (older exports). */
export function loadList(): Promise<NeiList | null> {
  listLoading ??= (async () => {
    if (!(await loadNei())) return null;
    try {
      list = await fetchJson<NeiList>(dataUrl(DIR + 'list.json'));
    } catch {
      list = null;
    }
    invalidate();
    return list;
  })();
  return listLoading;
}
export const itemList = () => list;

let tooltips: NeiTooltips | null = null;
let tooltipsLoading: Promise<NeiTooltips | null> | null = null;
/** The item list's tooltips, rarities and ore names (tooltips.json), loaded on first use. */
export function loadTooltips(): Promise<NeiTooltips | null> {
  tooltipsLoading ??= (async () => {
    try {
      const t = await fetchJson<NeiTooltips>(dataUrl(DIR + 'tooltips.json'));
      if (language.code && (await loadNei())) await translations().then((m) => m.neiTooltips(t, itemIndexOf)).catch(() => null);
      tooltips = t;
    } catch {
      tooltips = null;
    }
    invalidate();
    return tooltips;
  })();
  return tooltipsLoading;
}
export const tooltipData = () => tooltips;

// ---------------------------------------------------------------- index lookups

const shards = new Map<number, Promise<NeiIndexShard>>();
function shard(key: string): Promise<NeiIndexShard> {
  const n = shardOf(key);
  let p = shards.get(n);
  if (!p) {
    p = fetchJson<NeiIndexShard>(dataUrl(`${DIR}index/${n}.json`)).catch(() => ({}));
    shards.set(n, p);
  }
  return p;
}
const entry = async (key: string) => (await shard(key))[key];

/** Recipes of one handler shown for a lookup; null = every recipe of the handler (a catalyst). */
export interface HandlerRecipes {
  handler: number;
  recipes: number[] | null;
}

function merge(into: Map<number, Set<number> | null>, list: [number, number[]][] | undefined, gtOnly = false) {
  for (const [h, rs] of list ?? []) {
    if (gtOnly && handlers[h]?.kind !== 'gt') continue;
    if (into.has(h) && into.get(h) === null) continue;
    let set = into.get(h);
    if (!set) into.set(h, (set = new Set()));
    for (const r of rs) set.add(r);
  }
}
function finish(m: Map<number, Set<number> | null>): HandlerRecipes[] {
  return [...m.keys()]
    .sort((a, b) => a - b)
    .map((h) => {
      const set = m.get(h);
      return { handler: h, recipes: set ? [...set].sort((a, b) => a - b) : null };
    })
    .filter((e) => e.recipes === null || e.recipes.length > 0);
}

const baseKey = (key: string) => key.replace(/#.*$/, '');

/**
 * The fluid a stack with NBT holds, for stacks the index does not know by their full key (quest
 * items). Installed by main.ts.
 */
export const nbtFluidOf = { get: (_key: string): string | undefined => undefined };

/** The species of a Forestry individual among the quest stacks, by key. Installed by main.ts. */
export const nbtSpeciesOf = { get: (_key: string): string | undefined => undefined };

/** The species of a Forestry individual, whichever form of it. */
export function speciesOf(key: string): string | undefined {
  const i = itemIndexOf(key);
  return i === undefined ? undefined : speciesByKey.get(itemKeyAt(i));
}
/**
 * Where an item's recipes are indexed: bees, saplings and butterflies by species, as NEI's
 * breeding handlers match them; anything else by registry name and meta.
 */
function indexKey(key: string): string {
  const species = speciesByKey.get(key) ?? (key.includes('#') ? nbtSpeciesOf.get(key) : undefined);
  return species ? `species:${species}` : plainIndexKey(key);
}

/**
 * BetterQuesting's tab (handler kind "quest"): its recipes are the quests that give (made) or ask
 * for (used) an item, built from the questbook by quests.ts, which installs these.
 */
export const questTab = {
  made: async (_key: string): Promise<number[]> => [],
  used: async (_key: string): Promise<number[]> => [],
  recipe: (_r: number): NeiRecipe | null => null,
  /** Open a quest (clicking its name), from the recipe screen `from`. */
  open: (_from: unknown, _questId: string): void => {},
};

/** What a multiblock tab's page shows and does, in the recipe window's container. */
export interface StructurePage {
  /** The structure's name, shown where NEI shows the recipe's name. */
  title(): string;
  /** The blocks it is built of with how many of each, shown in the catalyst panel as BlockRenderer6343 does. */
  catalysts(): { i: number; n: number }[];
  draw(gfx: Gfx, area: { x: number; y: number; w: number; h: number }, mx: number, my: number): void;
  mouseDown(mx: number, my: number, b: number): boolean;
  mouseUp(mx: number, my: number, b: number): boolean;
  scroll(mx: number, my: number, d: number): boolean;
  key(e: KeyboardEvent, mx: number, my: number): boolean;
  tooltip(mx: number, my: number): Tooltip;
  touchDrag(mx: number, my: number, pinch: boolean): TouchView | null | undefined;
  /** The item under the mouse, for R, U and A. */
  hovered(mx: number, my: number): number | null;
}

export interface StructureContext {
  /** The lookup's item and mode: a block's usages open at the tier it belongs to. */
  key: string;
  mode: 'recipe' | 'usage';
  open(key: string, mode: 'recipe' | 'usage'): void;
  /** The blocks (catalysts) changed. */
  changed(): void;
}

/**
 * BlockRenderer6343's multiblock tabs (kind "structure"): the structures an item is the controller of (made) or a block
 * of (used), per tab, and the page for one. Installed by neiStructures.ts; without structures there are no tabs.
 */
export const structureTab = {
  lookup: async (_key: string, _mode: 'made' | 'used'): Promise<{ handler: NeiHandler; recipes: number[] }[]> => [],
  page: (_h: NeiHandler, _r: number, _ctx: StructureContext): StructurePage | null => null,
};

async function addStructures(m: Map<number, Set<number> | null>, key: string, mode: 'made' | 'used') {
  for (const { handler, recipes } of await structureTab.lookup(key, mode).catch(() => [])) {
    if (!recipes.length) continue;
    let h = handlers.indexOf(handler);
    if (h < 0) h = handlers.push(handler) - 1;
    m.set(h, new Set(recipes));
  }
}

async function addQuests(m: Map<number, Set<number> | null>, key: string, mode: 'made' | 'used') {
  const h = handlers.findIndex((x) => x.kind === 'quest');
  if (h < 0) return;
  const rs = await questTab[mode](key);
  if (rs.length) m.set(h, new Set(rs));
}

/** Keys whose GregTech recipes (gm) or usages (gu) also show for this one. */
async function related(key: string, e: NeiIndexShard[string] | undefined, kind: 'gm' | 'gu'): Promise<string[]> {
  const out = new Set(e?.[kind] ?? []);
  if (key.includes('#')) {
    // Stacks whose NBT matters to GregTech: data sticks and containers holding their fluid in NBT.
    for (const k of (await entry(key))?.[kind] ?? []) out.add(k);
    const fluid = nbtFluidOf.get(key);
    if (fluid) {
      out.add(`fluid:${fluid}`);
      for (const k of (await entry(`fluid:${fluid}`))?.[kind] ?? []) out.add(k);
    }
  }
  out.delete(baseKey(key));
  return [...out];
}

/**
 * The recipes that make an item ("R" in NEI). GregTech tabs also list the recipes of the items
 * GregTech relates to it (GTNEIDefaultHandler.loadCraftingRecipes): its unified and familiar
 * items, and for a fluid or a filled container the fluid and all its containers.
 */
export async function recipesFor(key: string): Promise<HandlerRecipes[]> {
  if (!(await loadNei())) return [];
  const m = new Map<number, Set<number> | null>();
  const ik = indexKey(key);
  const e = await entry(ik);
  merge(m, e?.m);
  if (ik !== baseKey(key)) merge(m, (await entry(baseKey(key)))?.m);
  for (const r of await Promise.all((await related(key, e, 'gm')).map(entry))) merge(m, r?.m, true);
  await addQuests(m, key, 'made');
  await addStructures(m, key, 'made');
  return finish(m);
}

/**
 * The recipes that use an item ("U" in NEI): as an ingredient, through its ore names, or as a
 * catalyst; GregTech tabs add the usages of related items (GTNEIDefaultHandler.loadUsageRecipes).
 */
export async function usagesFor(key: string): Promise<HandlerRecipes[]> {
  if (!(await loadNei())) return [];
  const base = baseKey(key);
  const m = new Map<number, Set<number> | null>();
  const ik = indexKey(key);
  const e = await entry(ik);
  const plain = ik === base ? undefined : await entry(base);
  for (const h of [...(e?.c ?? []), ...(plain?.c ?? [])]) m.set(h, null);
  merge(m, e?.u);
  merge(m, plain?.u);
  for (const r of await Promise.all((await related(key, e, 'gu')).map(entry))) merge(m, r?.u, true);
  const idx = keyIndex.get(base);
  if (idx !== undefined) {
    const ores = oreOf.get(idx) ?? [];
    const entries = await Promise.all(ores.map((o) => entry(`ore:${oreName(o)}`)));
    for (const oe of entries) merge(m, oe?.u);
  }
  await addQuests(m, key, 'used');
  await addStructures(m, key, 'used');
  return finish(m);
}

// ---------------------------------------------------------------- recipes

const chunks = new Map<number, NeiRecipeChunk | Promise<NeiRecipeChunk>>();

/** A recipe if its chunk has loaded; otherwise starts loading it and returns null. */
export function recipe(h: number, r: number): NeiRecipe | null {
  const hd = handlers[h];
  if (!hd) return null;
  if (hd.kind === 'quest') return questTab.recipe(r);
  if (extraHandlers.has(h)) return extraRecipes.get(h, r);
  let start = 0;
  for (const [file, count] of hd.chunks) {
    if (r < start + count) {
      const c = chunks.get(file);
      if (c && !(c instanceof Promise)) return c.r[r - start] ?? null;
      if (!c) {
        const p = fetchJson<NeiRecipeChunk>(dataUrl(`${DIR}recipes/${file}.json`));
        chunks.set(file, p);
        p.then((v) => {
          chunks.set(file, v);
          invalidate();
        }).catch(() => chunks.delete(file));
      }
      return null;
    }
    start += count;
  }
  return null;
}

/** A recipe, once its chunk has loaded. */
export async function loadRecipe(h: number, r: number): Promise<NeiRecipe | null> {
  const now = recipe(h, r);
  if (now) return now;
  let start = 0;
  for (const [file, count] of handlers[h]?.chunks ?? []) {
    if (r < start + count) {
      try {
        await chunks.get(file);
      } catch {
        return null;
      }
      return recipe(h, r);
    }
    start += count;
  }
  return null;
}

// ---------------------------------------------------------------- recipes the site adds

/**
 * Handlers, items and pictures the site adds after loading (another version's recipes, when
 * comparing versions): their recipes come from `extraRecipes`.
 */
export const extraRecipes = {
  get: (_h: number, _r: number): NeiRecipe | null => null,
  /** Which version a recipe is from (a tooltip line), the colour of its edge and what changed in it. */
  note: (_h: number, _r: number): RecipeNote | null => null,
};

export interface RecipeNote {
  text: string;
  color: number;
  /** Stacks (by "x,y" in the recipe) and description lines (by index) that differ from the other version. */
  marks?: { slots: Set<string>; lines: Set<number> };
}
const extraHandlers = new Set<number>();
const extraPics = new Map<number, string>();
const extraMobs = new Map<number, string>();

export function addHandler(h: NeiHandler): number {
  handlers.push(h);
  extraHandlers.add(handlers.length - 1);
  return handlers.length - 1;
}
/** An item this version's table lacks; it is drawn by name only. */
export function addItem(key: string, name: string): number {
  if (!items) return -1;
  const i = items.keys.length;
  items.keys.push(key);
  items.names.push(name);
  items.mods.push(-1);
  items.icons.push(-1);
  keyIndex.set(key, i);
  return i;
}
export function addOre(name: string, members: number[]): number {
  if (!items) return -1;
  items.ore.push([name, members]);
  return items.ore.length - 1;
}
/** A picture from another place (another version's data). */
export function addPicture(url: string, p: [number, number, number, number]): number {
  pics.push(p);
  extraPics.set(pics.length - 1, url);
  return pics.length - 1;
}
let mobCount = 1 << 20;
export function addMob(url: string): number {
  extraMobs.set(++mobCount, url);
  return mobCount;
}

// ---------------------------------------------------------------- slots

export const slotObj = (s: Slot): SlotObj => (typeof s === 'number' ? { i: s } : s);

/** The items a slot cycles through. */
export function slotItems(s: Slot | null | undefined): number[] {
  if (s === null || s === undefined || s === -1) return [];
  if (typeof s === 'number') return [s];
  if (s.i !== undefined) return typeof s.i === 'number' ? [s.i] : s.i;
  if (s.o !== undefined) return oreMembers(s.o);
  return [];
}

let cycleClock = 0;
let cycleLast = -1;
/**
 * The time cycling stacks follow: it stands still while Shift is held, as NEI's recipe widgets
 * stop cycling then (RecipeWidget.tickCycle, TemplateRecipeHandler.onUpdate).
 */
export function cycleTime(now: number): number {
  if (cycleLast >= 0 && now > cycleLast && !heldKeys.shift) cycleClock += now - cycleLast;
  cycleLast = Math.max(cycleLast, now);
  return cycleClock;
}

/** When cycleTime passes the next multiple of `step`; while it stands still, a look now and then. */
export function cycleNext(now: number, step: number): number {
  const time = cycleTime(now);
  return now + (heldKeys.shift ? 500 : nextStep(time, step) - time);
}

/** Items a slot was moved on by with Shift + scroll (RecipeWidget.scrollPermutations). */
const slotShift = new WeakMap<object, number>();
export function shiftSlot(s: Slot, d: number) {
  if (typeof s === 'object') slotShift.set(s, (slotShift.get(s) ?? 0) + d);
}

/** NEI cycles every multi-item slot once a second (20 ticks), all in step. */
export function slotItem(s: Slot | null | undefined, now: number): number {
  const list = slotItems(s);
  if (list.length <= 1) return list[0] ?? -1;
  preloadNeiItems(list);
  changesAt(cycleNext(now, 1000));
  const n = Math.floor(cycleTime(now) / 1000) + (typeof s === 'object' && s ? (slotShift.get(s) ?? 0) : 0);
  return list[((n % list.length) + list.length) % list.length];
}

export const slotAmount = (s: Slot | null | undefined) => (s && typeof s === 'object' ? (s.n ?? 1) : 1);

// ---------------------------------------------------------------- names and icons

export function itemName(i: number): string {
  return items?.names[i] ?? '?';
}

/** An item's English name, when it is shown by another. */
export const englishName = (i: number): string | undefined => english.get(i);

export function itemMod(i: number): string | null {
  if (!items) return null;
  const m = items.mods[i];
  return m >= 0 ? (items.modNames[m] ?? null) : null;
}

/**
 * An item's tooltip as NEI shows it (GuiContainerManager.itemDisplayNameMultiline): the name in its
 * rarity colour, the lines the item adds in gray, and the mod name (Waila). The lines come with
 * tooltips.json, which loads on first use.
 */
export function itemTooltipLines(i: number): string[] {
  if (!tooltips) void loadTooltips();
  const rarity = tooltips?.rarity[i];
  const out = [(rarity ? `§${rarity}` : '') + itemName(i)];
  let lines = tooltips?.lines[i] ?? [];
  const anim = tooltips?.anim?.[i];
  if (anim) {
    lines = [...lines];
    // Replace from the last, so the line numbers of the earlier ones still hold.
    for (const a of [...anim].sort((x, y) => y.line - x.line)) {
      lines.splice(a.line, a.lines, ...animFrame(a, performance.now()).split('\n'));
    }
    animating();
  }
  for (const l of lines) out.push(l.startsWith(TOOLTIP_HANDLER) ? l : `§7${l}§r`);
  const mod = itemMod(i);
  if (mod) out.push(`§9§o${mod}`);
  return out;
}

/** The text an animated tooltip line shows at `ms`. */
export function animFrame(a: TooltipAnim, ms: number): string {
  const total = a.frames.reduce((n, f) => n + f[1], 0);
  if (total <= 0) return a.frames[0]?.[0] ?? '';
  let t = Math.floor(ms / a.step) % total;
  for (const [text, steps] of a.frames) {
    if (t < steps) return text;
    t -= steps;
  }
  return a.frames[0][0];
}

/** GuiDraw.TOOLTIP_HANDLER: lines starting with it are drawn by code, not as text. */
const TOOLTIP_HANDLER = '\u00a7x';

const neiIconUrls = new WeakMap<readonly number[], string[]>();

/**
 * Whether item i is drawn from its quest icon: when NEI has none, or it moves (frames, glint).
 * Still ones look the same from NEI's sheets (lit ones too, at NEI's scale), which are in item list
 * order and so cost far fewer bytes per page than the questbook-ordered quest sheets.
 */
function questIcon(i: number): boolean {
  const info = itemInfo(items!.keys[i]);
  if (!info?.i) return false;
  return items!.icons[i] < 0 || (info.f ?? 1) > 1 || !!info.g;
}

/**
 * Ask for the icons of every item in a cycling slot (ore dictionary and other alternatives), so
 * the next item is loaded before it is shown. See preloadIcons in gui/items.ts.
 */
export function preloadNeiItems(list: readonly number[]) {
  if (!items) return;
  let urls = neiIconUrls.get(list);
  if (!urls) {
    const set = new Set<string>();
    const quest: string[] = [];
    for (const i of list) {
      const key = items.keys[i];
      if (key === undefined) continue;
      if (questIcon(i)) quest.push(key);
      else if (items.icons[i] >= 0) set.add(dataUrl(`${DIR}icons/${Math.floor(items.icons[i] / ICON_CELLS)}.png`));
    }
    urls = [...set];
    neiIconUrls.set(list, urls);
    if (quest.length) questKeys.set(list, quest);
  }
  for (const u of urls) image(u);
  const q = questKeys.get(list);
  if (q) preloadIcons(q);
}
const questKeys = new WeakMap<readonly number[], string[]>();

/** Draw item i into a 16x16 slot at (x, y), with an optional stack-size label. */
export function drawNeiItem(gfx: Gfx, i: number, x: number, y: number, label = '') {
  if (i < 0 || !items) return;
  const key = items.keys[i];
  // Moving stacks the quest pipeline rendered (animations, glint) look exactly like in game.
  if (questIcon(i)) {
    drawItemKey(gfx, key, x, y, 16, label);
    return;
  }
  // NEI's fluid display stacks look like their fluid, which may move.
  const fluid = items.fluid?.[i];
  if (fluid && (itemInfo(fluid)?.f ?? 0) > 1) {
    drawItemKey(gfx, fluid, x, y, 16, label);
    return;
  }
  const cell = items.icons[i];
  if (cell >= 0) {
    const sheet = Math.floor(cell / ICON_CELLS), n = cell % ICON_CELLS;
    const size = items.sheets[sheet];
    const img = image(dataUrl(`${DIR}icons/${sheet}.png`));
    if (img) {
      const cols = img.width / size;
      const sx = (n % cols) * size, sy = Math.floor(n / cols) * size;
      // Icons are a 32-unit canvas with the 16-unit item in the middle.
      gfx.icon(img, sx, sy, size, size, x - 8, y - 8, 32, 32);
    }
  } else drawItemKey(gfx, key, x, y, 16);
  if (label) drawStackLabel(gfx, label, x, y);
}

/** Whether drawNeiItem draws item i still, from a loaded sheet (the same picture every frame). */
export function neiStillIcon(i: number): boolean {
  if (i < 0 || !items || questIcon(i)) return false;
  const fluid = items.fluid?.[i];
  if (fluid && (itemInfo(fluid)?.f ?? 0) > 1) return false;
  const cell = items.icons[i];
  return cell >= 0 && !!image(dataUrl(`${DIR}icons/${Math.floor(cell / ICON_CELLS)}.png`));
}

/** Draw an item by key at any slot size from NEI's icon sheets; false when NEI has no icon for it. */
function drawNeiKey(gfx: Gfx, key: string, x: number, y: number, size: number): boolean {
  const i = itemIndexOf(key);
  if (i === undefined || !items || items.icons[i] < 0) return false;
  gfx.push();
  gfx.translate(x, y);
  gfx.scale(size / 16);
  const cell = items.icons[i];
  const sheet = Math.floor(cell / ICON_CELLS), n = cell % ICON_CELLS;
  const px = items.sheets[sheet];
  const img = image(dataUrl(`${DIR}icons/${sheet}.png`));
  if (img) {
    const cols = img.width / px;
    gfx.icon(img, (n % cols) * px, Math.floor(n / cols) * px, px, px, -8, -8, 32, 32);
  }
  gfx.pop();
  return true;
}

/** GuiContainerManager.drawItem's stack size with NEI's dynamic font size: smaller past two characters, k/M past four. */
export function drawStackSize(gfx: Gfx, n: number, x: number, y: number) {
  const label = wideReadable(n);
  const scale = label.length <= 2 ? 1 : label.length === 3 ? 0.8 : label.length === 4 ? 0.6 : 0.5;
  if (scale === 1) return drawStackLabel(gfx, label, x, y);
  gfx.push();
  gfx.scale(scale);
  drawString(gfx, label, Math.trunc((x + 16 - stringWidth(label) * scale) / scale), Math.trunc((y + 16 - 7 * scale) / scale), 0xffffffff, true);
  gfx.pop();
}

/** RenderItem.renderItemOverlayIntoGUI's stack size text. */
export function drawStackLabel(gfx: Gfx, label: string, x: number, y: number) {
  drawString(gfx, label, x + 17 - stringWidth(label), y + 9, 0xffffffff, true);
}
