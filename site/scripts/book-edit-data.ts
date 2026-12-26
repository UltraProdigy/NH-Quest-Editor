// The books' edit data (dev builds only): checks of what the export says about where texts live.

import type { EditText, LangFile } from '../src/edit/editData.ts';

/** What the exporter puts beside a text or name it lets through. */
export interface Where { lang?: string; file?: number; raw?: string; code?: boolean }
export interface NameWhere { nameLang?: string; nameFile?: number; nameRaw?: string }

const WHERE = ['lang', 'file', 'raw', 'code', 'nameLang', 'nameFile', 'nameRaw'];

/** A withheld text with any of its key, file or raw value fails the book. */
export function checkWithheld(tree: unknown, at = 'export') {
  if (Array.isArray(tree)) tree.forEach((x, i) => checkWithheld(x, `${at}[${i}]`));
  else if (tree && typeof tree === 'object') {
    const o = tree as Record<string, unknown>;
    if ('withheld' in o && WHERE.some((k) => k in o)) throw new Error(`${at}: a withheld text with its key or file`);
    for (const [k, v] of Object.entries(o)) checkWithheld(v, `${at}.${k}`);
  }
}

/** The export's lang files, each of a mod whose texts are shown. */
export function langFiles(files: LangFile[] | undefined, allowed: (mod: string) => boolean): LangFile[] {
  return (files ?? []).map((f, i) => {
    if (!allowed(f.mod)) throw new Error(`lang file ${i} is of a mod whose texts aren't shown`);
    // The exporter reads en_US.lang in any case, and a tag can be a mod's own version string.
    if (!/^[\w.-]+\/[\w.-]+$/.test(f.repo) || !/^src\/main\/resources\/assets\/[\w.-]+\/lang\/en_us\.lang$/i.test(f.path) || !/^[\w.+-]([\w.+ -]*[\w.+-])?$/.test(f.ref)) {
      throw new Error(`lang file ${i} isn't a mod's lang file`);
    }
    return { mod: f.mod, repo: f.repo, path: f.path, ref: f.ref };
  });
}

/** A shown text's edit data; one that isn't shown must have none. */
export function editText(t: Where | undefined, shown: boolean, files: LangFile[], at: string): EditText | undefined {
  if (!t) return undefined;
  const has = t.file !== undefined || t.raw !== undefined || t.code !== undefined;
  if (!shown) {
    if (has) throw new Error(`${at}: a text not shown with its file`);
    return undefined;
  }
  if (!t.lang) return undefined;
  if (t.code) return [t.lang];
  if (t.file === undefined) return undefined;
  if (!Number.isInteger(t.file) || !files[t.file]) throw new Error(`${at}: an unknown lang file`);
  return t.raw === undefined ? [t.lang, t.file] : [t.lang, t.file, t.raw];
}

export function editName(n: NameWhere, key: string | undefined, files: LangFile[], at: string): EditText | undefined {
  const lang = n.nameLang ?? key;
  if (n.nameFile === undefined || !lang) return undefined;
  if (!Number.isInteger(n.nameFile) || !files[n.nameFile]) throw new Error(`${at}: an unknown lang file`);
  return n.nameRaw === undefined ? [lang, n.nameFile] : [lang, n.nameFile, n.nameRaw];
}
