import { fileURLToPath } from 'node:url';
import { nodeBuild } from '../node-build.ts';
import { supplyWorker } from '../server/supply-build.ts';

export default nodeBuild({
  entry: {
    'supply-worker': supplyWorker,
    main: fileURLToPath(new URL('./src/main.ts', import.meta.url)),
    preload: fileURLToPath(new URL('./src/preload.ts', import.meta.url)),
    'recorder-preload': fileURLToPath(new URL('./src/recorder-preload.ts', import.meta.url)),
  },
  alias: { '@ba/server': fileURLToPath(new URL('../server/src/index.ts', import.meta.url)) },
  external: ['electron', 'electron-updater'],
});
