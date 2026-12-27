import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { langNotices, thirdParty } from './scripts/third-party.ts';

const root = fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '');

// Served at the root: pages have paths of their own (/quest/<id>), so assets can't be relative.
export default defineConfig(({ command }) => ({
  base: '/',
  // Pages for checking work on the dev site (routes.ts "dev"); left out of production builds.
  define: { __DEV_PAGES__: JSON.stringify(command === 'serve' || process.env.DEV_PAGES === '1') },
  plugins: [thirdParty(root, 'third-party.txt', () => langNotices(`${root}/public/data/latest/lang/index.json`)), {
    name: 'chunk-report',
    generateBundle(_: unknown, bundle: Record<string, { type: string; imports?: string[]; modules?: Record<string, { renderedLength: number }> }>) {
      for (const [file, c] of Object.entries(bundle)) {
        if (c.type !== 'chunk' || !c.modules) continue;
        const mods = Object.entries(c.modules).filter(([, m]) => m.renderedLength > 0).map(([id, m]) => `${id.replace(/^.*\/site\//, '')}=${m.renderedLength}`);
        console.log(`chunk ${file} imports [${(c.imports ?? []).join(' ')}]: ${mods.join(' ')}`);
      }
    },
  }],
  build: {
    target: 'es2022',
    assetsDir: 'app',
    // Generated data (public/data) is large; nothing to inline.
    assetsInlineLimit: 0,
  },
}));
