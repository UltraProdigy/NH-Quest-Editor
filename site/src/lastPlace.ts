// On phones the site opens where it was left: the page, and the spot on it. Kept in localStorage.

/** Where the quest map was, and NEI's search. */
export interface Spots {
  map?: { line: string; zoom: number; center: [number, number] };
  nei?: { search: string; page: number };
}
export interface Place {
  route: string;
  spots: Spots;
}

/** A screen that has a spot to come back to. */
export interface Spotted {
  spot?(): Spots;
  toSpot?(s: Spots): void;
}

const KEY = 'nhqe.place.v1';
/** Pages that open over others or start a job: the one under them is the place. */
const PASSING = new Set(['search', 'edits', 'bookEdits', 'review', 'compare', 'settings', 'structure']);

interface Chained extends Spotted {
  parent: Chained | null;
  route(): string;
}

/** The place a screen stands for, with the spots of those under it. */
export function placeOf(top: Chained | null, nei: Spots['nei']): Place | null {
  let s = top;
  while (s && PASSING.has(s.route().slice(2).split('/')[0])) s = s.parent;
  if (!s) return null;
  const spots: Spots = { nei };
  const route = s.route();
  for (; s; s = s.parent) Object.assign(spots, s.spot?.());
  return { route, spots };
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** What was stored, without anything that is not as it should be. */
export function readPlace(raw: string | null): Place | null {
  try {
    const p = JSON.parse(raw ?? 'null') as Place | null;
    if (!p || typeof p.route !== 'string' || !p.route.startsWith('#/')) return null;
    const { map, nei } = p.spots ?? {};
    const spots: Spots = {};
    if (map && typeof map.line === 'string' && num(map.zoom) && num(map.center?.[0]) && num(map.center?.[1])) spots.map = map;
    if (nei && typeof nei.search === 'string' && num(nei.page)) spots.nei = nei;
    return { route: p.route, spots };
  } catch {
    return null;
  }
}

export function loadPlace(): Place | null {
  try {
    return readPlace(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function savePlace(p: Place | null) {
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // storage unavailable: nothing is remembered
  }
}
