import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import loadHighs from 'highs';
import { checkVersion, readSupply } from './supply/replay.ts';
import { inventory } from './supply/inventory.ts';
import { ammoTable, importAmmo, reloadRates, supplyRules, unitConsumption } from './supply/ammo.ts';
import { solve, unmatchedSupply } from './supply/solver.ts';
import { attributeSupply, checks, reference } from './supply/attribution.ts';
import { mixedPiles } from './supply/policies.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    audit: { type: 'boolean' },
    compare: { type: 'boolean' },
    json: { type: 'boolean' },
    unit: { type: 'string' },
    ammo: { type: 'string' },
    'import-data': { type: 'string' },
    'replay-only': { type: 'boolean' },
  },
});
if (!positionals.length)
  throw Error(
    'Usage: pnpm supply:solve [--audit] [--compare] [--json] [--unit netId] [--ammo directory | --import-data directory | --replay-only] <replay.zip> ...',
  );
if ([values.ammo, values['import-data'], values['replay-only']].filter(Boolean).length > 1)
  throw Error('Choose one supply data source');
if (
  values.unit !== undefined &&
  (!/^[1-9]\d*$/.test(values.unit) ||
    !Number.isSafeInteger(Number(values.unit)) ||
    values['import-data'] ||
    values['replay-only'])
)
  throw Error('--unit requires a positive unit network ID and a supply data source');
const { readReplayEntries } = createRequire(import.meta.url)('../apps/server/dist/index.cjs');
const highs = await loadHighs();
async function analyze(path) {
  if ((await stat(path)).size > 100 * 1024 ** 2) throw Error('Oversized replay');
  const files = new Map(
    (await readReplayEntries(await readFile(path))).map((x) => [x.name, x.data]),
  );
  const json = (name) =>
    JSON.parse(
      files
        .get(name + '.json')
        .toString('utf8')
        .replace(/^\uFEFF/, ''),
    );
  const manifest = json('manifest'),
    meta = json('metadata'),
    model = json('replay_model');
  if (
    manifest.formatVersion !== 1 ||
    manifest.streamPath !== 'stream/session.bin' ||
    meta.fightId !== model.Id ||
    meta.serverCompileData !== manifest.gameVersion ||
    meta.mapId !== model.Details.FightStatistic.MapId
  )
    throw Error('Inconsistent replay identity or format');
  const version = model.ClientVersion,
    build = manifest.gameVersion;
  checkVersion(version, build);
  const evidence = readSupply(files.get(manifest.streamPath), model.Details.FightStatistic.Data);
  if (values['import-data']) {
    const snapshot = await importAmmo(values['import-data'], version, build);
    return { snapshot, version, build };
  }
  const profile = values['replay-only'] ? undefined : await ammoTable(version, build, values.ammo);
  const { draws, ...stock } = inventory(evidence);
  const players = evidence.players;
  const rates =
    profile && reloadRates(evidence.units, profile.table, profile.catalog, model.Details);
  const rules = profile?.version === version ? supplyRules(version) : undefined;
  let unit;
  if (values.unit !== undefined) {
    const target = evidence.units.find((u) => u.id === Number(values.unit));
    if (!target) throw Error('No recorded supply consumption for unit ' + values.unit);
    if (!profile) throw Error('No supply data for ' + version);
    unit = unitConsumption(target, profile.table, profile.catalog, model.Details, rules, draws);
  }
  const destroyedScore = stock.destructions.reduce((s, d) => s + Math.floor(d.amount), 0);
  const score = (key) =>
    players.every((p) => Number.isFinite(p[key])) ? players.reduce((s, p) => s + p[key], 0) : null;
  const recorded = {
    captured: score('captured'),
    capturedByEnemy: score('capturedByEnemy'),
    destroyed: score('destroyed'),
  };
  const discrepancies = players.flatMap((player) => {
    const observed = {
      captured: stock.seizures.reduce(
        (s, e) => s + (e.to === player.id ? Math.floor(e.amount) : 0),
        0,
      ),
      capturedByEnemy: stock.seizures.reduce(
        (s, e) => s + Math.floor(e.amount) * (e.shares[player.id] ?? 0),
        0,
      ),
      destroyed: stock.destructions.reduce(
        (s, e) => s + (e.attacker === player.id ? Math.floor(e.amount) : 0),
        0,
      ),
    };
    return Object.entries(observed).flatMap(([metric, value]) => {
      return value === player[metric]
        ? []
        : [{ player: player.id, metric, observed: value, recorded: player[metric] ?? null }];
    });
  });
  const scenarios = values.audit ? checks : [reference];
  const { shares, control, preferControl, pairs, runs } = attributeSupply(
    highs,
    evidence,
    draws,
    scenarios,
    { rates, rules },
    values.audit || values.compare,
  );
  const baseline = runs[0];
  const blind = values.audit
    ? (stock.mixed.length ? checks : [reference]).map((s) => {
        const { error, ownerError, paired, deviations } = solve(
          highs,
          evidence,
          draws,
          { ...s, rates, rules },
          true,
        );
        return { ...s, error, ownerError, deviations, ...(values.compare && { paired }) };
      })
    : [];
  const alternatives = values.compare && mixedPiles(draws, evidence.changes);
  const comparison = alternatives
    ? Object.entries({ shares: draws, ...alternatives }).flatMap(([rule, input]) =>
        scenarios.map((s, i) => {
          const existing =
            rule === 'shares' ? shares.runs[i] : rule === 'first' ? control?.runs[i] : undefined;
          const unmatched =
            existing?.unmatched ?? unmatchedSupply(highs, evidence, input, { ...s, rates, rules });
          const blindError =
            (rule === 'shares' ? blind[i]?.error : undefined) ??
            solve(highs, evidence, input, { ...s, rates, rules }, true).error;
          return { rule, ...s, unmatched, blindError };
        }),
      )
    : undefined;
  return {
    fid: model.Id,
    unit,
    comparison,
    version,
    build,
    dataSource: profile
      ? {
          mode: profile.version === version ? 'exact' : 'fallback',
          rules,
          version: profile.version,
          digest: profile.digest,
          sourceSha256: profile.sourceSha256,
        }
      : { mode: 'replay-only', reason: values['replay-only'] ? 'explicit' : 'no-snapshot' },
    recorded,
    recoveredPiles: evidence.recoveredPiles,
    discrepancies,
    destroyedScore,
    players,
    stock,
    ammoUnits: rates?.size,
    attribution: preferControl ? 'controller' : 'shares',
    total: baseline.total,
    consumption: baseline.consumption,
    unmatched: baseline.unmatched,
    untracked: baseline.untracked,
    maxUnmatched: Math.max(...runs.map((r) => r.unmatched)),
    maxSpread: Math.max(0, ...pairs.map((p) => p.spread)),
    ambiguous: pairs.filter((p) => p.max - p.min > 0.001).length,
    pairs,
    audit: values.audit
      ? {
          blindError: blind[0].error,
          blind,
          runs,
          control,
          shares: preferControl ? shares : undefined,
        }
      : undefined,
  };
}

for (const path of positionals) {
  try {
    const report = await analyze(path);
    if (values.json || report.snapshot) {
      console.log(JSON.stringify(report));
      continue;
    }
    const name = (id) => report.players.find((p) => p.id === id).name;
    if (report.unit) {
      const { events, ...summary } = report.unit;
      console.log(
        'Observed refills at nominal cost before scoring, not individual transfers',
        summary,
      );
      console.table(events);
    }
    if (report.recoveredPiles?.length) {
      console.log('Supply piles inferred from stock sync and unloading');
      console.table(report.recoveredPiles);
    }
    if (values.compare) {
      if (report.comparison) {
        console.table(report.comparison);
        const paired = report.audit?.blind[0]?.paired;
        if (paired) {
          console.log('Fixed consumption, changing attribution only');
          console.table(paired.usage);
          console.table(paired.changes);
        }
      } else console.log('No eligible two-deposit mixed pile', report.fid);
    }
    console.log(
      '#' + report.fid,
      report.version,
      report.build,
      report.dataSource.mode,
      report.dataSource.version ?? '',
      'team supply',
      report.total,
      'attribution',
      report.attribution,
      'unmatched',
      report.unmatched,
      'untracked incl. self',
      report.untracked,
    );
    console.log(
      'Captured (gross)',
      report.stock.captureScore,
      'net supplied to enemies',
      report.stock.netEnemy.toFixed(2),
      'explosion cost',
      report.stock.cost.toFixed(2),
      'removals unresolved',
      report.stock.unclassified.toFixed(2),
    );
    if (report.stock.enemySupply.length)
      console.table(
        report.stock.enemySupply.map((r) => ({
          from: name(r.from),
          to: name(r.to),
          captured: r.captured.toFixed(2),
          recovered: r.recovered.toFixed(2),
          net: r.net.toFixed(2),
        })),
      );
    if (report.stock.explosionCost.length)
      console.table(
        report.stock.explosionCost.map((r) => ({
          player: name(r.player),
          explosionCost: r.amount.toFixed(2),
          min: r.min.toFixed(2),
          max: r.max.toFixed(2),
        })),
      );
    console.table(
      report.pairs.map(({ from, to, ...amounts }) => ({
        from: name(from),
        to: name(to),
        ...amounts,
      })),
    );
    if (values.audit) {
      console.log(
        'Worst unmatched',
        report.maxUnmatched,
        'ambiguous pairs',
        report.ambiguous,
        'max estimate spread',
        report.maxSpread,
        'held-out L1 (shares)',
        report.audit.blindError,
      );
      if (report.audit.control) {
        console.log(
          'Mixed piles unmatched by share / by controller',
          (report.audit.shares?.runs ?? report.audit.runs)[0].unmatched,
          report.audit.control.runs[0].unmatched,
        );
        console.table(report.audit.blind);
      }
      if (report.discrepancies.length) console.table(report.discrepancies);
    }
  } catch (error) {
    process.exitCode = 1;
    console.error(path, error.message);
  }
}
