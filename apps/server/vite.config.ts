import { defineConfig } from 'vite';
import { builtinModules } from 'node:module';
import { fileURLToPath } from 'node:url';
import { supplyAssets, supplyWorker } from './supply-build.ts';
export default defineConfig({
  plugins: [supplyAssets()],
  resolve: {
    alias: {
      '@ba/contracts': fileURLToPath(
        new URL('../../packages/contracts/src/index.ts', import.meta.url),
      ),
      '@ba/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    lib: {
      entry: {
        index: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
        'supply-worker': supplyWorker,
      },
      formats: ['cjs'],
      fileName: (_format, name) => name + '.cjs',
    },
    rollupOptions: { external: [...builtinModules, ...builtinModules.map((m) => `node:${m}`)] },
  },
});
