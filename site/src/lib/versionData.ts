// Saved versions kept in R2 (served from data.gtnh.app) instead of the site's static files.
//
// Bucket layout:
//   versions/o/<hash><ext>                 every file, named by content (first 20 hex of its SHA-1),
//                                          so a file the same in several versions is stored once
//   versions/<id>/manifest.<hash>.json     site path -> object, read by the site (VersionManifest)
//   versions/<id>/objects.<hash>.txt       every object the version uses, read by the uploader only
// Objects and manifests never change; a fix uploads new objects and a new manifest, and
// site/r2-versions.json points the build at it.

export const OBJECTS = 'versions/o/';

export interface VersionManifest {
  format: 1;
  id: string;
  /** Path in the version's data (as under data/v/<id>/) -> object name in versions/o/. */
  files: Record<string, string>;
  /** Folders whose file names already are object names (the quest icons), left out of files. */
  named?: string[];
}

/** site/r2-versions.json: the saved versions served from R2, by the manifest each uses. */
export interface MovedVersions {
  origin: string;
  moved: Record<string, string>;
}

const HASH = /^[0-9a-f]{20}$/;

/** The lower-case extension of a path's file name, with its dot, or ''. */
export function extOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i).toLowerCase() : '';
}

export const objectName = (hash: string, path: string) => hash + extOf(path);
export const manifestKey = (id: string, hash: string) => `versions/${id}/manifest.${hash}.json`;
export const objectsKey = (manifest: string) => manifest.replace(/\/manifest\.([0-9a-f]+)\.json$/, '/objects.$1.txt');

/** The object a path of the version is stored as, or null if the version has no such file. */
export function objectOf(m: VersionManifest, path: string): string | null {
  const p = path.replace(/^\/+/, '');
  const hit = m.files[p];
  if (hit) return hit;
  for (const dir of m.named ?? []) {
    if (!p.startsWith(dir)) continue;
    const name = p.slice(dir.length);
    if (HASH.test(name.slice(0, 20)) && name.slice(20) === extOf(name)) return name;
  }
  return null;
}

/** Where a path of the version is fetched from, or null if it has no such file. */
export function remoteUrl(origin: string, m: VersionManifest, path: string): string | null {
  const o = objectOf(m, path);
  return o ? `${origin.replace(/\/?$/, '/')}${OBJECTS}${o}` : null;
}

/** "data/v/<id>/<path>" split into id and path, or null for other paths. */
export function savedPath(path: string): { id: string; path: string } | null {
  const m = /^\/?data\/v\/([\w.+-]+)\/(.+)$/.exec(path);
  return m ? { id: m[1], path: m[2] } : null;
}

export function isManifest(x: unknown): x is VersionManifest {
  const m = x as VersionManifest;
  return !!m && m.format === 1 && typeof m.id === 'string' && !!m.files && typeof m.files === 'object';
}
