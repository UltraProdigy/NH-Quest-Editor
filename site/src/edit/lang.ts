// Minecraft lang files: key=value lines, the last line of a key wins. Changes touch only that line's value.

const lineOf = (text: string, key: string): { start: number; end: number } | null => {
  let found: { start: number; end: number } | null = null;
  let start = 0;
  while (start <= text.length) {
    const nl = text.indexOf('\n', start);
    const end = nl < 0 ? text.length : nl;
    const line = text.slice(start, end).replace(/\r$/, '');
    const eq = line.indexOf('=');
    if (eq > 0 && !line.startsWith('#') && line.slice(0, eq) === key) found = { start: start + eq + 1, end: start + line.length };
    if (nl < 0) break;
    start = nl + 1;
  }
  return found;
};

/** The value of a key as written; null when the file doesn't have it. */
export function langValue(text: string, key: string): string | null {
  const at = lineOf(text, key);
  return at ? text.slice(at.start, at.end) : null;
}

/** The file with a key's value changed; throws when the file doesn't have the key. */
export function setLangValue(text: string, key: string, value: string): string {
  const at = lineOf(text, key);
  if (!at) throw new Error(`${key} is not in the file`);
  return text.slice(0, at.start) + value.replace(/\r?\n/g, '<br>') + text.slice(at.end);
}
