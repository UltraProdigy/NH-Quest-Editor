// The game version the site shows: the latest daily build, or a saved stable version (?v=2.9.1).
// data/versions.json lists them; each version's data lives in data/latest/ or data/v/<id>/.
// Snapshots are view-only: editing and pull request review work on the latest data.

export interface VersionInfo {
  id: string;
  label: string;
  /** Texture domains this version ships itself (data/<dir>/assets/<domain>/). */
  assets?: string[];
  /** NEI's recipe window: 2 for the one NEI 2.9.19 redrew, absent for the older one. */
  neiGui?: number;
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
/** Editing and review show only on the dev site (dev.questbook.gtnh.app) and local builds. */
export const isDevSite = import.meta.env.DEV || /^(dev\.|localhost$|127\.0\.0\.1$)/.test(location.hostname);
export const canChange = () => isDevSite && !isSnapshot();
export const dataDirOf = (id: string) => (id === 'latest' ? 'data/latest/' : `data/v/${id}/`);
export const dataDir = () => dataDirOf(version.id);
export const versionAssets = (domain: string) => assetDomains.has(domain);
export const neiGui = () => version.list.find((v) => v.id === version.id)?.neiGui ?? 1;
export const labelOf = (id: string) => version.list.find((v) => v.id === id)?.label ?? id;
export const versionLabel = () => labelOf(version.id);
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
}

/** Reopen the site at another version. A fresh load, so nothing of the old one is kept. */
export function switchVersion(id: string) {
  const url = new URL(location.href);
  url.searchParams.delete('pr');
  url.searchParams.delete('vs');
  if (id === 'latest') url.searchParams.delete('v');
  else url.searchParams.set('v', id);
  location.assign(url.href);
}
