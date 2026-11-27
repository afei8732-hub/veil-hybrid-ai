import { defineConfig } from 'vite';

/**
 * Static build only: Veil has no backend. `base: './'` keeps the same bundle
 * working from a GitHub Pages project subpath, from `vite preview`, and from
 * any local static server.
 */
const buildLabel = process.env.GITHUB_SHA ? `pages-${process.env.GITHUB_SHA.slice(0, 7)}` : 'dev';

export default defineConfig({
  base: './',
  define: {
    __BUILD_LABEL__: JSON.stringify(buildLabel),
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: false,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
});
