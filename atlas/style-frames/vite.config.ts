import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = fileURLToPath(new URL('.', import.meta.url));
// Every folder here with an index.html is a page of its own: the kit's demo, and one folder for each style.
// FRAME=name works on that one alone and builds it into its own <name>/dist, so that people working side by side do not wipe or
// break each other's pages.
const only = process.env.FRAME;
const pages = readdirSync(here, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && (!only || entry.name === only) && existsSync(`${here}${entry.name}/index.html`))
  .map((entry) => `${here}${entry.name}/index.html`);
if (!pages.length) throw new Error(`no ${only}/index.html in ${here}`);

export default defineConfig({
  root: here,
  base: './',
  publicDir: false,
  ...(only && { cacheDir: `../node_modules/.vite/frame-${only}` }),
  plugins: [react()],
  // The relief lives in atlas/public and the packages in atlas/node_modules, one folder up. The places are in curation/.
  server: { fs: { allow: ['../..'] } },
  build: { outDir: only ? `${only}/dist` : 'dist', emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 900, rolldownOptions: { input: pages } },
});
