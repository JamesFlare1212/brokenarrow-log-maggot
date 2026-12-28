import { Worker } from 'node:worker_threads';
import { join } from 'node:path';
import type { SupplyReport } from '@ba/contracts';
import { object } from '@ba/shared';
import { checkVersion } from '../../../../scripts/supply/replay';

let queue = Promise.resolve();

export async function solveReplaySupply(
  stream: Uint8Array,
  model: Record<string, unknown>,
  client?: string,
  build?: string,
): Promise<SupplyReport | null> {
  if (!client || !build) return null;
  try {
    checkVersion(client, build);
    const { FightStatistic, Units, UnitInfos } = object(model.Details);
    const task = queue.then(
      () =>
        new Promise<SupplyReport | null>((resolve, reject) => {
          const file = join(
            import.meta.dirname,
            import.meta.filename.endsWith('.cjs') ? 'supply-worker.cjs' : 'supply-worker.ts',
          );
          const worker = new Worker(file, {
            workerData: { stream, details: { FightStatistic, Units, UnitInfos }, client, build },
            resourceLimits: { maxOldGenerationSizeMb: 384 },
          });
          const timer = setTimeout(() => void worker.terminate(), 30000);
          worker.once('error', reject);
          worker.once('message', resolve);
          worker.once('exit', () => {
            clearTimeout(timer);
            resolve(null);
          });
        }),
    );
    queue = task.then(
      () => {},
      () => {},
    );
    return await task;
  } catch {
    return null;
  }
}
