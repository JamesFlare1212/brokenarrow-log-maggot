import { fileURLToPath } from 'node:url';
import { nodeBuild } from '../node-build.ts';
import { supplyWorker } from './supply-build.ts';

export default nodeBuild({
  entry: {
    index: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
    'supply-worker': supplyWorker,
  },
});
