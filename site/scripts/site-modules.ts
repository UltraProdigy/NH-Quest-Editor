// Lets a script or test import the site's own modules, which expect a bundler and a browser: enough of both to load.

import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'rolldown/utils';

/** `fetch` answers what the modules load. Call it before importing them with the function it gives. */
export function siteModules(fetch: (url: string, init?: RequestInit) => Promise<Response>) {
  registerHooks({
    load(url, ctx, next) {
      if (!url.includes('/src/')) return next(url, ctx);
      const src = readFileSync(fileURLToPath(url), 'utf8');
      if (url.endsWith('.json')) return { format: 'module', source: `export default ${src}`, shortCircuit: true };
      const code = src.replaceAll('import.meta.env', '({ BASE_URL: "/", DEV: false })');
      return { format: 'module', source: transformSync('x.ts', code, { typescript: { onlyRemoveTypeImports: true } }).code, shortCircuit: true };
    },
  });
  Object.assign(globalThis, {
    location: new URL('http://localhost/'), window: globalThis, addEventListener() {},
    document: { createElement: () => ({ getContext: () => null, style: {} }), addEventListener() {}, documentElement: { style: {} } },
    localStorage: { getItem: () => null, setItem() {} }, Image: class {}, fetch,
  });
  return <T>(file: string) => import(new URL(`../src/${file}`, import.meta.url).href) as Promise<T>;
}
