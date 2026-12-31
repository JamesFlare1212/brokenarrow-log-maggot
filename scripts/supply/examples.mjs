import { buildSupplyReport } from '../../packages/shared/src/supply.ts';
import { format } from 'prettier';
import { readFile, writeFile } from 'node:fs/promises';
const lines = (await readFile(process.argv[2], 'utf8')).trim().split(/\r?\n/);
const examples = {};
for (const line of lines) {
  const { fid, version, players, pairs, stock, total, audit, attribution } = JSON.parse(line);
  if (!fid || !audit || examples[fid]) throw Error('Expected unique audited matches');
  if (!stock.netCaptures || players.some((p) => !Number.isFinite(p.consumed)))
    throw Error('Regenerate the supply audit for ' + fid);
  if (!total && !stock.netCaptures.length && !stock.cost && !players.some((p) => p.consumed > 0))
    continue;
  examples[fid] = buildSupplyReport(
    version,
    players,
    stock,
    audit.shares?.pairs ?? pairs,
    audit.control?.pairs,
    attribution === 'controller',
  );
}
await writeFile(
  new URL('../../tests/fixtures/game-api/supply-examples.json', import.meta.url),
  await format(JSON.stringify(examples), { parser: 'json' }),
);
console.log(Object.keys(examples).length, 'supply examples');
