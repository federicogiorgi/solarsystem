import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Version of the data files, added to their URLs: browsers cache them, and a page must never run
// with the data of an earlier release.
const dataHash = createHash('sha256');
for (const f of readdirSync('public/data').sort()) dataHash.update(readFileSync(`public/data/${f}`));
const dataVersion = dataHash.digest('hex').slice(0, 10);

export default defineConfig({
  base: './',
  define: { __DATA_VERSION__: JSON.stringify(dataVersion) },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
