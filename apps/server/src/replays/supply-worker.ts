import { createRequire } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';
import { ammoTable, reloadRates, supplyRules } from '../../../../scripts/supply/ammo.ts';
import { attributeSupply, checks } from '../../../../scripts/supply/attribution.ts';
import { readSupply } from '../../../../scripts/supply/replay.ts';
import { inventory } from '../../../../scripts/supply/inventory.ts';
import { buildSupplyReport } from '../../../../packages/shared/src/supply.ts';

async function report() {
  const { stream, details, client, build } = workerData;
  const profile = await ammoTable(client, build);
  const evidence = readSupply(stream, details.FightStatistic.Data);
  const { draws, ...stock } = inventory(evidence);
  if (
    !draws.length &&
    !stock.netCaptures.length &&
    !stock.cost &&
    !evidence.players.some((p) => p.consumed > p.received)
  )
    return null;
  const bundled = import.meta.filename.endsWith('.cjs');
  const loadHighs: typeof import('highs').default = createRequire(import.meta.filename)(
    bundled ? './supply/highs.cjs' : 'highs',
  );
  const highs = await loadHighs();
  const rates = profile && reloadRates(evidence.units, profile.table, profile.catalog, details);
  const rules = profile?.version === client ? supplyRules(client) : undefined;
  const { shares, control, preferControl } = attributeSupply(
    highs,
    evidence,
    draws,
    checks,
    { rates, rules },
    true,
  );
  return buildSupplyReport(
    client,
    evidence.players,
    stock,
    shares.pairs,
    control?.pairs,
    preferControl,
  );
}
report().then((value) => parentPort!.postMessage(value));
