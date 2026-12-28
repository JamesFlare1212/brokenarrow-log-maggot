import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { versions } from '@ba/units/core';
import type { Plugin } from 'vite';
import { replayBuild } from '../../packages/shared/src/units/versions.ts';

export const supplyWorker = fileURLToPath(
  new URL('./src/replays/supply-worker.ts', import.meta.url),
);

export function supplyAssets(): Plugin {
  return {
    name: 'supply-assets',
    config: () => ({
      define: { 'import.meta.filename': '__filename', 'import.meta.dirname': '__dirname' },
    }),
    generateBundle() {
      const resolve = createRequire(import.meta.url).resolve;
      const copy = (file: string, name = basename(file)) =>
        this.emitFile({ type: 'asset', fileName: 'supply/' + name, source: readFileSync(file) });
      const runtime = resolve('highs/runtime');
      copy(runtime);
      copy(join(dirname(runtime), 'highs.js'), 'highs.cjs');
      const snapshots = fileURLToPath(new URL('../../scripts/supply/data/', import.meta.url));
      const files = readdirSync(snapshots).filter((n) => n.endsWith('.json'));
      for (const name of files) copy(join(snapshots, name));
      for (const v of versions) {
        if (replayBuild(v.version) && !files.some((name) => name.startsWith(v.version + '-')))
          copy(resolve('@ba/units/data/' + v.path));
      }
    },
  };
}
