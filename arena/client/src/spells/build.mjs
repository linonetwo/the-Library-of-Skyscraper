import { build } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
await build({
  root, configFile: false, publicDir: false, base: './',
  build: {
    outDir: process.argv[2] || '../dist-spells',
    emptyOutDir: false,
    rollupOptions: { input: `${root}spells.html` },
  },
});
