// NEI's favourite recipes (FavoriteRecipes, FavoriteStorage, RecipeSorting's FavoritesSorter): each
// item has at most one favourite recipe and each recipe is the favourite of at most one item. Kept in
// the browser, like the bookmarks. Free of the browser's other parts, for the tests.

/** Item key -> recipe ("<handler id>:<recipe number>"). */
export type Favorites = Record<string, string>;

/** FavoriteRecipes.setFavorite: the item's favourite becomes `rid`, or none. */
export function withFavorite(f: Favorites, key: string, rid: string | null): Favorites {
  const out: Favorites = {};
  for (const [k, r] of Object.entries(f)) if (k !== key && r !== rid) out[k] = r;
  if (rid) out[key] = rid;
  return out;
}

/** The item a recipe is the favourite of (FavoriteRecipes.getManualFavorite(recipeId)). */
export function favoriteItemOf(f: Favorites, rid: string): string | undefined {
  for (const [k, r] of Object.entries(f)) if (r === rid) return k;
  return undefined;
}

/** "Show favorite recipes first": a handler's favourite recipes ahead of the rest, each side in its order. */
export function favoritesFirst(recipes: number[], handlerId: string, f: Favorites): number[] {
  const fav = new Set<number>();
  const prefix = `${handlerId}:`;
  for (const r of Object.values(f)) if (r.startsWith(prefix) && !r.slice(prefix.length).includes(':')) fav.add(Number(r.slice(prefix.length)));
  if (!fav.size) return recipes;
  return [...recipes.filter((r) => fav.has(r)), ...recipes.filter((r) => !fav.has(r))];
}

const STORE_KEY = 'nhqe.favorites.v1';
const SORT_KEY = 'nhqe.favorites.first';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(v));
  } catch {
    // blocked storage: kept for this visit only
  }
}

let favorites: Favorites = read<Favorites>(STORE_KEY, {});
if (!favorites || typeof favorites !== 'object' || Array.isArray(favorites)) favorites = {};
let first = read<boolean>(SORT_KEY, false) === true;

export const favoriteOf = (rid: string) => favoriteItemOf(favorites, rid);
export const allFavorites = (): Favorites => favorites;
export function setFavorite(key: string, rid: string | null) {
  favorites = withFavorite(favorites, key, rid);
  write(STORE_KEY, favorites);
}

export const favoritesFirstOn = () => first;
export function toggleFavoritesFirst() {
  first = !first;
  write(SORT_KEY, first);
}
