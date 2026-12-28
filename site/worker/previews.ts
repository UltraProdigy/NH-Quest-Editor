// Preview pictures in R2 (previews/ in the data bucket) and the monthly render budget. Kept free of
// Workers types so the tests can run it against a fake bucket.

import { modeOf } from './meta.ts';

/** The parts of an R2 bucket used here. */
export interface StoredObject {
  etag: string;
  uploaded: Date;
  customMetadata?: Record<string, string>;
}
export interface StoredBody extends StoredObject {
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}
export interface PutOptions {
  httpMetadata?: { contentType?: string };
  customMetadata?: Record<string, string>;
  onlyIf?: { etagMatches?: string };
}
export interface Bucket {
  get(key: string): Promise<StoredBody | null>;
  head(key: string): Promise<StoredObject | null>;
  put(key: string, value: ArrayBuffer | Uint8Array | string, options?: PutOptions): Promise<StoredObject | null>;
}

/** The bucket with previews/ moved to another folder, for a Worker that keeps its own pictures and render count. */
export function previewsIn(bucket: Bucket, root = 'previews'): Bucket {
  if (root === 'previews') return bucket;
  const at = (key: string) => key.replace(/^previews\//, `${root}/`);
  return {
    get: (key) => bucket.get(at(key)),
    head: (key) => bucket.head(at(key)),
    put: (key, value, options) => bucket.put(at(key), value, options),
  };
}

/**
 * Apps that fetch a page to show its link preview. Search engines are left out on purpose: they
 * crawl every page and would spend the render budget.
 */
const PREVIEWERS = new RegExp(
  [
    'discordbot', 'twitterbot', 'facebookexternalhit', 'facebookcatalog', 'slack', 'telegrambot', 'whatsapp',
    'linkedinbot', 'redditbot', 'mastodon', 'cardyb', 'skypeuripreview', 'microsoftpreview', 'embedly',
    'iframely', 'vkshare', 'pinterestbot', 'zulip', 'synapse', 'snap url preview',
  ].join('|'),
  'i',
);

export const isLinkPreviewer = (userAgent: string | null): boolean => !!userAgent && PREVIEWERS.test(userAgent);

const LATEST_TTL_S = 86400;

/** previews/<version or latest>/<mode>/<item>[/<handler>/<page>].png */
export function previewKey(p: URLSearchParams): string {
  const mode = modeOf(p);
  let key = `previews/${p.get('v') ?? 'latest'}/${mode}/${encodeURIComponent(p.get(mode)!)}`;
  if (p.has('handler')) key += `/${encodeURIComponent(p.get('handler')!)}/${p.get('page') ?? '1'}`;
  return `${key}.png`;
}

/** Seconds a stored picture stays good: a day for the latest daily, forever (null) for saved versions. */
export const pictureTtl = (p: URLSearchParams): number | null => (p.has('v') ? null : LATEST_TTL_S);

export function isFresh(p: URLSearchParams, uploaded: Date, now: Date): boolean {
  const ttl = pictureTtl(p);
  return ttl === null || now.getTime() - uploaded.getTime() < ttl * 1000;
}

/** How long browsers and the edge may keep the picture: saved ones 30 days, latest ones until they expire. */
export function cacheSeconds(p: URLSearchParams, uploaded: Date, now: Date): number {
  const ttl = pictureTtl(p);
  if (ttl === null) return 2592000;
  return Math.max(60, Math.floor(ttl - (now.getTime() - uploaded.getTime()) / 1000));
}

export interface Picture {
  title: string;
  label: string;
  uploaded: Date;
}

const pictureOf = (o: StoredObject): Picture => ({
  title: o.customMetadata?.title ?? '',
  label: o.customMetadata?.label ?? '',
  uploaded: o.uploaded,
});

/** The stored picture's details, or null when there's none or it has expired. */
export async function storedPicture(bucket: Bucket, p: URLSearchParams, now: Date): Promise<Picture | null> {
  const o = await bucket.head(previewKey(p));
  return o && isFresh(p, o.uploaded, now) ? pictureOf(o) : null;
}

export async function storedPictureBody(
  bucket: Bucket, p: URLSearchParams, now: Date,
): Promise<{ png: ArrayBuffer; picture: Picture } | null> {
  const o = await bucket.get(previewKey(p));
  return o && isFresh(p, o.uploaded, now) ? { png: await o.arrayBuffer(), picture: pictureOf(o) } : null;
}

export async function storePicture(bucket: Bucket, p: URLSearchParams, png: Uint8Array, title: string, label: string) {
  await bucket.put(previewKey(p), png, {
    httpMetadata: { contentType: 'image/png' },
    customMetadata: { title, label },
  });
}

/** Renders this month (UTC) and the browser time they took. */
export interface RenderCount {
  renders: number;
  ms: number;
}
export interface RenderCap {
  renders: number;
  hours: number;
}

export const DEFAULT_CAP: RenderCap = { renders: 5000, hours: 6 };

export const countKey = (now: Date) => `previews/_renders/${now.toISOString().slice(0, 7)}.json`;

/** The cap from the Worker's vars (PREVIEW_CAP_RENDERS, PREVIEW_CAP_HOURS), defaults for anything unset or bad. */
export function capOf(vars: { PREVIEW_CAP_RENDERS?: string; PREVIEW_CAP_HOURS?: string }): RenderCap {
  const num = (s: string | undefined, d: number) => {
    const n = Number(s);
    return s !== undefined && s.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : d;
  };
  return { renders: num(vars.PREVIEW_CAP_RENDERS, DEFAULT_CAP.renders), hours: num(vars.PREVIEW_CAP_HOURS, DEFAULT_CAP.hours) };
}

export const overCap = (c: RenderCount, cap: RenderCap): boolean =>
  c.renders >= cap.renders || c.ms >= cap.hours * 3600_000;

async function readCountObject(bucket: Bucket, now: Date): Promise<{ count: RenderCount; etag?: string }> {
  const o = await bucket.get(countKey(now));
  if (!o) return { count: { renders: 0, ms: 0 } };
  try {
    const c = JSON.parse(await o.text()) as Partial<RenderCount>;
    return { count: { renders: Number(c.renders) || 0, ms: Number(c.ms) || 0 }, etag: o.etag };
  } catch {
    return { count: { renders: 0, ms: 0 }, etag: o.etag };
  }
}

export const readCount = async (bucket: Bucket, now: Date) => (await readCountObject(bucket, now)).count;

/** Adds a render to this month's count. Retries when another render wrote it in between. */
export async function addRender(bucket: Bucket, now: Date, ms: number): Promise<RenderCount> {
  for (let attempt = 0; ; attempt++) {
    const { count, etag } = await readCountObject(bucket, now);
    const next = { renders: count.renders + 1, ms: count.ms + Math.round(ms) };
    const put = await bucket.put(countKey(now), JSON.stringify(next), {
      httpMetadata: { contentType: 'application/json' },
      ...(etag && attempt < 3 ? { onlyIf: { etagMatches: etag } } : {}),
    });
    if (put) return next;
  }
}
