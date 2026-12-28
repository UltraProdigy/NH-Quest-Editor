// BlockRenderer6343's multiblock tabs in NEI: a structure's 3D view on its controller's recipes and on the usages of every
// block it accepts. Only the index is read here; the view and its page load with the first page shown (view3d/neiTab.ts).
// Structures are the latest data only, so saved versions have no tab.

import { fetchJson, holding } from './gui/assets.ts';
import { invalidate } from './gui/frame.ts';
import { drawString } from './gui/font.ts';
import { itemLookup } from './gui/widgets.ts';
import { dataUrlOf, isSnapshot } from './version.ts';
import { itemCount, itemIndexOf, itemKeyAt, itemName, loadNei, structureTab, type StructureContext, type StructurePage } from './nei/data.ts';
import type { NeiHandler } from './nei/model.ts';

export const structureUrl = (path: string) => dataUrlOf('latest', `structures/${path}`);

export interface StructureEntry { id: string; item: string; file: string }
interface Index { structures: StructureEntry[]; uses?: string }

const TRIGGER = 'structurelib:item.structurelib.constructableTrigger@0';
const tab = (id: string, mod: string): NeiHandler => ({
  id, name: 'Multiblock Structure', tab: 'Multiblock Structure', mod, kind: 'structure', count: 0, chunks: [], catalysts: [],
  height: 168, yShift: 6, multiple: false,
});
// HandlerInfo of GTNEIMultiblockHandler and StructureCompatNEIHandler.
const GT = tab('blockrenderer6343.integration.gregtech.GTNEIMultiblockHandler', 'GregTech');
const SL = tab('blockrenderer6343.integration.structurelib.StructureCompatNEIHandler', 'StructureLib');

let cachedList: StructureEntry[] | null = null;
let index: Promise<{ list: StructureEntry[]; made: Map<string, number[]>; uses: Promise<Map<string, number[]>> } | null> | null = null;

function load() {
  index ??= fetchJson<Index>(structureUrl('index.json')).then((ix) => {
    const made = new Map<string, number[]>();
    ix.structures.forEach((s, n) => {
      const k = lower(s.item);
      made.set(k, [...(made.get(k) ?? []), n]);
    });
    const uses = ix.uses
      ? fetchJson<Record<string, number[]>>(structureUrl(ix.uses)).then((u) => new Map(Object.entries(u).map(([k, v]) => [lower(k), v])), () => new Map())
      : Promise.resolve(new Map<string, number[]>());
    GT.count = SL.count = ix.structures.length;
    cachedList = ix.structures;
    return { list: ix.structures, made, uses };
  }, () => null);
  return index;
}

/** The exporter writes block keys in lower case and meta 0 without "@0"; NEI keeps the registry's case. */
const lower = (key: string) => {
  const k = key.replace(/#.*$/, '');
  return (k.includes('@') ? k : `${k}@0`).toLowerCase();
};

let byLower: Map<string, number> | null = null;
/** NEI's item index for a structure's block key, whatever its case. */
export function neiItem(key: string): number | undefined {
  const exact = itemIndexOf(key.includes('@') ? key : `${key}@0`);
  if (exact !== undefined) return exact;
  if (!byLower) {
    byLower = new Map();
    for (let i = itemCount() - 1; i >= 0; i--) byLower.set(itemKeyAt(i).toLowerCase(), i);
  }
  return byLower.get(lower(key));
}

/** A block's name as NEI shows it, or its key when NEI doesn't know it. */
export function blockName(key: string): string {
  const i = neiItem(key);
  return i === undefined ? key : itemName(i);
}

let read: { list: StructureEntry[]; made: Map<string, number[]> } | null | undefined;
/** The structure one of these blocks is the controller of; undefined until the index has loaded (then it draws again). */
export function structureAmong(keys: string[]): StructureEntry | null | undefined {
  if (isSnapshot()) return null;
  if (read === undefined) {
    void load().then((ix) => {
      read = ix;
      invalidate();
    });
    return undefined;
  }
  for (const k of keys) {
    const n = read?.made.get(lower(k))?.[0];
    if (n !== undefined) return read!.list[n];
  }
  return null;
}

/** Opens a structure's multiblock tab in NEI. */
export function openStructure(e: StructureEntry) {
  const i = neiItem(e.item);
  itemLookup.open(i === undefined ? e.item : itemKeyAt(i), 'recipe', { handler: (e.id.startsWith('gt:') ? GT : SL).id });
}

/** A page that shows nothing until the view's code has loaded. */
class LazyPage implements StructurePage {
  private real: StructurePage | null = null;
  constructor(private entry: StructureEntry, ctx: StructureContext) {
    holding(import('./view3d/neiTab.ts')).then(({ StructureTabPage }) => {
      this.real = new StructureTabPage(entry, ctx);
      ctx.changed();
      invalidate();
    }, (e) => {
      console.warn('Multiblock tab:', e);
      this.failed = true;
      invalidate();
    });
  }
  private failed = false;
  title() {
    return blockName(this.entry.item);
  }
  catalysts() {
    return this.real?.catalysts() ?? [];
  }
  draw(gfx: Parameters<StructurePage['draw']>[0], area: { x: number; y: number; w: number; h: number }, mx: number, my: number) {
    if (this.real) return this.real.draw(gfx, area, mx, my);
    if (this.failed) drawString(gfx, 'Could not load', area.x + 4, area.y + 4, 0xffff5555, true);
  }
  mouseDown(mx: number, my: number, b: number) {
    return this.real?.mouseDown(mx, my, b) ?? false;
  }
  mouseUp(mx: number, my: number, b: number) {
    return this.real?.mouseUp(mx, my, b) ?? false;
  }
  scroll(mx: number, my: number, d: number) {
    return this.real?.scroll(mx, my, d) ?? false;
  }
  key(e: KeyboardEvent, mx: number, my: number) {
    return this.real?.key(e, mx, my) ?? false;
  }
  tooltip(mx: number, my: number) {
    return this.real?.tooltip(mx, my) ?? null;
  }
  touchDrag(mx: number, my: number, pinch: boolean) {
    return this.real?.touchDrag(mx, my, pinch);
  }
  hovered(mx: number, my: number) {
    return this.real?.hovered(mx, my) ?? null;
  }
}

export function installStructureTab() {
  structureTab.lookup = async (key, mode) => {
    if (isSnapshot()) return [];
    const ix = await load();
    if (!ix || !(await loadNei())) return [];
    const nums = mode === 'made' ? ix.made.get(lower(key)) ?? [] : (await ix.uses).get(lower(key)) ?? [];
    const icon = itemIndexOf(TRIGGER);
    for (const h of [GT, SL]) if (icon !== undefined) h.icon = icon;
    return [
      { handler: GT, recipes: nums.filter((n) => ix.list[n]?.id.startsWith('gt:')) },
      { handler: SL, recipes: nums.filter((n) => !ix.list[n]?.id.startsWith('gt:')) },
    ];
  };
  structureTab.page = (_h, r, ctx) => {
    const entry = cachedList?.[r];
    return entry ? new LazyPage(entry, ctx) : null;
  };
}
