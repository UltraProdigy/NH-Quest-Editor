// The language the game's text is shown in: one the version shown has translations in, or English (null).
// The translations' code (langApply.ts) loads only when one is shown.

import type { Credit } from './book/words.ts';

export const language = {
  code: null as string | null,
  /** The one that would be shown but for edit mode. */
  wanted: null as string | null,
  /** The book parts the shown language translates, and the credit for them. */
  parts: [] as string[],
  credit: null as Credit | null,
};

export const translations = () => import('./langApply.ts');

/** A browser language tag ("pt-BR", "zh-Hans-CN", "ru") as one of `listed` ("pt_BR"). */
function fromBrowser(tag: string, listed: readonly string[]): string | null {
  const [lang, ...rest] = tag.toLowerCase().split('-');
  const exact = listed.find((c) => c.toLowerCase() === [lang, ...rest].join('_'));
  if (exact) return exact;
  // Traditional Chinese readers don't get Simplified.
  if (lang === 'zh' && rest.some((p) => ['hant', 'tw', 'hk', 'mo'].includes(p))) return null;
  return listed.find((c) => c.toLowerCase().split('_')[0] === lang) ?? null;
}

/**
 * The language to show: `?lang=` for this visit, else the one picked ("en" for English), else the
 * browser's first that is listed; null for English.
 */
export function pickLanguage(listed: readonly string[], asked: string | null, picked: string, browser: readonly string[]): string | null {
  const known = (c: string | null) => (c ? (listed.find((l) => l.toLowerCase() === c.toLowerCase().replace('-', '_')) ?? null) : null);
  if (asked && (/^en([_-]|$)/i.test(asked) || known(asked))) return known(asked);
  if (picked === 'en') return null;
  if (known(picked)) return known(picked);
  for (const tag of browser) {
    if (/^en(-|$)/i.test(tag)) return null;
    const c = fromBrowser(tag, listed);
    if (c) return c;
  }
  return null;
}

/** A book's credits, with the translation's before the site's own while the book is shown translated. */
export function withTranslation(credits: Credit[], part: string): Credit[] {
  if (!language.code || !language.credit || !language.parts.includes(part)) return credits;
  return [...credits.slice(0, -1), language.credit, ...credits.slice(-1)];
}
