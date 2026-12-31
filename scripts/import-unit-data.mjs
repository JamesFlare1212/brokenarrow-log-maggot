import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { loadVersion, latestVersion, versions, iconCatalogVersion } from '@ba/units/core';
import { iconsFor } from '@ba/unit-icons/match';
import { resolveVersion as iconVersion } from '@ba/unit-icons/versions';

function packageInfo(name) {
  return JSON.parse(readFileSync(new URL(import.meta.resolve(name + '/package.json')), 'utf8'));
}

function table(rows, select) {
  return Object.fromEntries(Object.values(rows).map((row) => [row.id, select(row)]));
}

async function compile(release) {
  const { version, buildId, sha256, path } = release;
  const bytes = readFileSync(new URL(import.meta.resolve('@ba/units/data/' + path)));
  const icons = iconVersion(buildId, { strategy: 'exact' });
  if (
    createHash('sha256').update(bytes).digest('hex') !== sha256 ||
    icons.version !== version ||
    icons.dataSha256 !== sha256 ||
    icons.manifestId !== release.manifestId
  )
    throw Error('Mismatched game data or icon index for ' + version);
  const data = await loadVersion(version, { strategy: 'exact' });
  const game = iconsFor(data);
  const units = table(data.units, (u) => ({
    name: u.name,
    icon: game.get('units', u)?.name,
    type: u.type,
    role: u.role,
    category: u.category,
    country: u.countryId,
    baseCost: u.baseCost,
  }));
  const slots = table(data.slots, (s) => ({
    unit: s.unitId,
    order: data.getUnit(s.unitId).slotIds.indexOf(s.id),
    zh: s.label.zh,
    en: s.label.en,
  }));
  const options = {};
  for (const row of Object.values(data.options)) {
    if (row.unitId === null) continue;
    if (slots[row.slotId]?.unit !== row.unitId || slots[row.slotId].order < 0)
      throw Error('Invalid slot for ' + version + ' option ' + row.id);
    options[row.id] = {
      slot: row.slotId,
      cost: row.cost,
      zh: row.label.zh,
      en: row.label.en,
      name: row.replaceName ?? undefined,
      variant: row.replaceUnitId ?? undefined,
      suffix: row.suffix ?? undefined,
      icon: game.get('unitOverrides', row)?.name,
      optionIcon: game.option(row)?.name,
    };
  }
  for (const [id, prices] of Object.entries(data.observedPrices)) {
    for (const [signature, cost] of Object.entries(prices)) {
      const ids = signature ? signature.split(',') : [];
      const total = ids.reduce((sum, idx) => sum + options[idx].cost, units[id].baseCost);
      if (total !== cost)
        throw Error(
          'Check recorded price for ' + version + ' unit ' + id + ' options ' + signature,
        );
    }
  }
  return { units, slots, options };
}

function difference(current, base) {
  const delta = {};
  for (const id of new Set([...Object.keys(current), ...Object.keys(base)])) {
    if (JSON.stringify(current[id]) !== JSON.stringify(base[id])) delta[id] = current[id] ?? null;
  }
  return delta;
}

const sources = {
  units: packageInfo('@ba/units').version,
  icons: packageInfo('@ba/unit-icons').version,
  versions: versions.map(({ version, buildId, sha256 }) => ({ version, buildId, sha256 })),
};
if (iconCatalogVersion !== sources.icons) throw Error('Update the BA-Units icon index');
const base = await compile(versions.find((r) => r.version === latestVersion));
const catalog = { version: latestVersion, ...base };
const history = {};

for (const release of versions) {
  const { version } = release;
  const current = version === latestVersion ? base : await compile(release);
  const delta = {};
  for (const key of Object.keys(base)) delta[key] = difference(current[key], base[key]);
  history[version] = delta;
}
console.log(versions.length, 'game versions, base', latestVersion);
for (const [name, data] of Object.entries({ catalog, history, sources })) {
  const output = new URL('../packages/shared/src/units/' + name + '.json', import.meta.url);
  const bytes = JSON.stringify(data) + '\n';
  if (process.argv.includes('--check')) {
    if (readFileSync(output, 'utf8').trimEnd() !== bytes.trimEnd())
      throw Error('Outdated ' + name + '.json. Run pnpm data:units.');
  } else writeFileSync(output, bytes);
}
