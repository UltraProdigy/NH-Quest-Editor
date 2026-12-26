// Upstream files at a tag or commit from raw.githubusercontent.com (not rate-limited), once per file.

export const RAW = 'https://raw.githubusercontent.com';

export class RawError extends Error {
  kind: 'offline' | 'missing' | 'failed';
  constructor(kind: RawError['kind'], message: string) {
    super(message);
    this.kind = kind;
  }
}

export const rawUrl = (repo: string, ref: string, path: string) =>
  `${RAW}/${repo}/${encodeURIComponent(ref)}/${path.split('/').map(encodeURIComponent).join('/')}`;

export function rawLoader(get: typeof fetch = (...a) => fetch(...a)) {
  const cache = new Map<string, Promise<string>>();
  return (repo: string, ref: string, path: string): Promise<string> => {
    const url = rawUrl(repo, ref, path);
    let p = cache.get(url);
    if (!p) {
      p = (async () => {
        let res: Response;
        try {
          res = await get(url);
        } catch {
          throw new RawError('offline', 'Could not reach GitHub');
        }
        if (res.status === 404) throw new RawError('missing', `${path} not found in ${repo} at ${ref}`);
        if (!res.ok) throw new RawError('failed', `GitHub answered ${res.status} for ${path}`);
        return res.text();
      })();
      cache.set(url, p);
      p.catch(() => cache.delete(url));
    }
    return p;
  };
}

export const loadRaw = rawLoader();
