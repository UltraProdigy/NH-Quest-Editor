// The game version the site shows: the latest daily build, or a saved stable version (?v=2.9.1).
// data/versions.json lists them; each version's data lives in data/latest/ or data/v/<id>/.
// Snapshots are view-only: editing and pull request review work on the latest data.
// A saved version with a manifest is read from R2 (data.gtnh.app) through it (lib/versionData.ts).

import { isDevHost } from './devHost.ts';
import { pathFor } from './address.ts';
import type { BookId } from './routes.ts';
import { isManifest, remoteUrl, type VersionManifest } from './lib/versionData.ts';

export interface VersionInfo {
  id: string;
  label: string;
  /** Texture domains this version ships itself (data/<dir>/assets/<domain>/). */
  assets?: string[];
  /** NEI's recipe window: 2 for the one NEI 2.9.19 redrew, absent for the older one. */
  neiGui?: number;
  /** It ships GregTech's font (assets/gregtech/font/). */
  gtFont?: boolean;
  /** Books whose data it ships (data/<dir>/books/<id>/), listed by scripts/move-versions.ts. */
  books?: BookId[];
  /** Languages it has translations in (data/<dir>/lang/index.json), listed by scripts/move-versions.ts. */
  lang?: string[];
  /** Address of the version's manifest when its files are in R2 rather than the site's. */
  manifest?: string;
}

const params = new URLSearchParams(location.search);
const valid = (v: string | null) => (v && /^[\w.+-]+$/.test(v) ? v : '');

export const version = {
  id: valid(params.get('v')) || 'latest',
  /** The version it is compared with (?vs=<id>), or ''. */
  vs: valid(params.get('vs')),
  list: [] as VersionInfo[],
};
let assetDomains = new Set<string>();

export const isSnapshot = () => version.id !== 'latest';
/** Editing and review show only on the dev site and local builds. */
export const isDevSite = import.meta.env.DEV || isDevHost(location.hostname);
export const canChange = () => isDevSite && !isSnapshot();
export const dataDirOf = (id: string) => (id === 'latest' ? 'data/latest/' : `data/v/${id}/`);

const BASE = import.meta.env.BASE_URL;
const manifests = new Map<string, Promise<VersionManifest>>();
const loaded = new Map<string, VersionManifest>();

/** Fetches the manifest of a version kept in R2 (once); the others need none. Rejects if it can't. */
export function loadManifest(id: string): Promise<unknown> {
  const url = version.list.find((v) => v.id === id)?.manifest;
  if (!url) return Promise.resolve();
  let p = manifests.get(id);
  if (!p) {
    p = fetch(url).then(async (r) => {
      const m: unknown = r.ok ? await r.json() : null;
      if (!isManifest(m)) throw new Error(`couldn't read the file list of ${labelOf(id)} (${r.ok ? 'bad format' : `HTTP ${r.status}`})`);
      loaded.set(id, m);
      return m;
    });
    p.catch(() => manifests.delete(id));
    manifests.set(id, p);
  }
  return p;
}

/** A file of a version's data: the site's own, or its object in R2 (its manifest loaded first). */
export function dataUrlOf(id: string, path: string): string {
  const manifest = version.list.find((v) => v.id === id)?.manifest;
  if (!manifest) return `${BASE}${dataDirOf(id)}${path}`;
  const m = loaded.get(id);
  if (!m) throw new Error(`The file list of ${labelOf(id)} isn't loaded`);
  // A path the version doesn't have gets the site's own 404 rather than an R2 read.
  return remoteUrl(new URL(manifest).origin, m, path) ?? `${BASE}${dataDirOf(id)}${path}`;
}

export const versionAssets = (domain: string) => assetDomains.has(domain);
export const hasGtFont = () => !!version.list.find((v) => v.id === version.id)?.gtFont;
export const neiGui = () => version.list.find((v) => v.id === version.id)?.neiGui ?? 1;
export const labelOf = (id: string) => version.list.find((v) => v.id === id)?.label ?? id;
export const versionLabel = () => labelOf(version.id);
/** Under the name of a book's item that the version shown doesn't have. */
export const notHere = (): string[] => (isSnapshot() ? [`§7Not in ${versionLabel()}`] : []);
/** "?v=<id>" for a snapshot, "" for latest: for links that should open the same version. */
export const versionQuery = () => (isSnapshot() ? `?v=${encodeURIComponent(version.id)}` : '');

export async function loadVersions(base: string) {
  try {
    const r = await fetch(`${base}data/versions.json`);
    if (r.ok) version.list = ((await r.json()) as { versions: VersionInfo[] }).versions;
  } catch {
    // no list: latest only
  }
  if (!version.list.some((v) => v.id === version.id)) version.id = 'latest';
  if (version.vs === version.id || !version.list.some((v) => v.id === version.vs)) version.vs = '';
  assetDomains = new Set(version.list.find((v) => v.id === version.id)?.assets ?? []);
  // The compared version's (?vs=) loads with its questbook, so a failure there stops only the comparison.
  await loadManifest(version.id);
}

/** Reopen the site at another version, at `route` if given. A fresh load, so nothing of the old one is kept. */
export function switchVersion(id: string, route?: string) {
  const url = new URL(location.href);
  if (route) {
    url.pathname = pathFor(route);
    url.hash = '';
  }
  url.searchParams.delete('pr');
  url.searchParams.delete('vs');
  if (id === 'latest') url.searchParams.delete('v');
  else url.searchParams.set('v', id);
  location.assign(url.href);
}
