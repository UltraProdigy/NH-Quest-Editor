import { defineConfig } from 'vite';

// Served at the root: pages have paths of their own (/quest/<id>), so assets can't be relative.
export default defineConfig({
  base: '/',
  build: {
    target: 'es2022',
    assetsDir: 'app',
    // Generated data (public/data) is large; nothing to inline.
    assetsInlineLimit: 0,
  },
});
