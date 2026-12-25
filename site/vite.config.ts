import { defineConfig } from 'vite';

// Served at the root: pages have paths of their own (/quest/<id>), so assets can't be relative.
export default defineConfig(({ command }) => ({
  base: '/',
  // Pages for checking work on the dev site (routes.ts "dev"); left out of production builds.
  define: { __DEV_PAGES__: JSON.stringify(command === 'serve' || process.env.DEV_PAGES === '1') },
  build: {
    target: 'es2022',
    assetsDir: 'app',
    // Generated data (public/data) is large; nothing to inline.
    assetsInlineLimit: 0,
  },
}));
