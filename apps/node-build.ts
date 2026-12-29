import { builtinModules } from 'node:module';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { supplyAssets } from './server/supply-build.ts';

interface NodeBuildOptions {
  entry: Record<string, string>;
  alias?: Record<string, string>;
  external?: string[];
}

export function nodeBuild({ entry, alias, external = [] }: NodeBuildOptions) {
  return defineConfig({
    plugins: [supplyAssets()],
    resolve: {
      alias: {
        '@ba/contracts': fileURLToPath(
          new URL('../packages/contracts/src/index.ts', import.meta.url),
        ),
        '@ba/shared': fileURLToPath(new URL('../packages/shared/src/index.ts', import.meta.url)),
        ...alias,
      },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'node22',
      minify: false,
      lib: {
        entry,
        formats: ['cjs'],
        fileName: (_format, name) => `${name}.cjs`,
      },
      rollupOptions: {
        external: [...external, ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
      },
    },
  });
}
