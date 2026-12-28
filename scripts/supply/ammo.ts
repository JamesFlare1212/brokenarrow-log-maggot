import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { createCatalog, versions as releases, type UnitCatalog } from '@ba/units/core';
import { checkVersion } from './replay.ts';
import { nearestVersion } from '../../packages/shared/src/units/versions.ts';
import type { Unit } from './replay.ts';
import type { Draw } from './inventory.ts';

type Ammo = { Id: number; SupplyCost: number; ResupplyTime: number };
type Snapshot = {
  client: string;
  build: string;
  sourceSha256: string;
  tableSha256: string;
  rows: [number, number, number][];
};
const bundled = import.meta.filename.endsWith('.cjs');
const home = join(import.meta.dirname, bundled ? 'supply' : 'data');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const original = '9b2882e0f46c5d1e1a2bbd01c24fc6b36baf9483f82c3670dd3192177658cdbe';

function check(snapshot: Snapshot, client: string, build: string) {
  if (
    snapshot.client !== client ||
    snapshot.build !== build ||
    !snapshot.rows.length ||
    ![snapshot.sourceSha256, snapshot.tableSha256].every((v) => /^[a-f0-9]{64}$/.test(v)) ||
    (client === '1.3.0' && snapshot.tableSha256 !== original)
  )
    throw Error('Mismatched ammunition snapshot for ' + client);
  return ammoRows(snapshot.rows);
}

function ammoRows(rows: Snapshot['rows']) {
  const table = new Map<number, Ammo>();
  for (const [Id, SupplyCost, ResupplyTime] of rows) {
    if (
      !Number.isSafeInteger(Id) ||
      Id <= 0 ||
      table.has(Id) ||
      ![SupplyCost, ResupplyTime].every((n) => Number.isFinite(n) && n >= 0)
    )
      throw Error('Invalid ammunition record ' + Id);
    table.set(Id, { Id, SupplyCost, ResupplyTime });
  }
  return table;
}

export async function importAmmo(directory: string, client: string, build: string, root = home) {
  checkVersion(client, build);
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
  if (manifest.game_version !== client) throw Error('No matching ammunition table for ' + client);
  const data = (await readFile(join(directory, 'tables', 'Ammunitions.json'), 'utf8')).replaceAll(
    '\r\n',
    '\n',
  );
  const ammo: Ammo[] = JSON.parse(data);
  if (!Array.isArray(ammo) || manifest.row_counts?.Ammunitions !== ammo.length)
    throw Error('Incomplete ammunition table');
  const snapshot: Snapshot = {
    client,
    build,
    sourceSha256: manifest.source_sha256,
    tableSha256: hash(data),
    rows: ammo.sort((a, b) => a.Id - b.Id).map((a) => [a.Id, a.SupplyCost, a.ResupplyTime]),
  };
  check(snapshot, client, build);
  const content = JSON.stringify(snapshot);
  const path = join(root, client + '-' + hash(content) + '.json');
  await mkdir(root, { recursive: true });
  const existing = await snapshotDigest(client, root);
  if (existing && existing !== hash(content))
    throw Error('Conflicting ammunition snapshot for ' + client);
  try {
    await writeFile(path, content + '\n', { flag: 'wx' });
  } catch (e) {
    if (
      (e as NodeJS.ErrnoException).code !== 'EEXIST' ||
      (await readFile(path, 'utf8')).trim() !== content
    )
      throw e;
  }
  return { path, digest: hash(content), rows: snapshot.rows.length };
}

async function snapshotDigest(client: string, root: string) {
  const matches = (await readdir(root)).filter(
    (file) => file.startsWith(client + '-') && file.endsWith('.json'),
  );
  if (!matches.length) return;
  const digest = matches[0]!.slice(client.length + 1, -5);
  if (matches.length !== 1 || !/^[a-f0-9]{64}$/.test(digest))
    throw Error('Ambiguous ammunition snapshot for ' + client);
  return digest;
}

export async function ammoTable(client: string, build: string, directory?: string, root = home) {
  checkVersion(client, build);
  const versions = (await readdir(root)).flatMap((file) => {
    const name = /^(\d+(?:\.\d+){2,3})-.*\.json$/.exec(file);
    return name ? [name[1]!] : [];
  });
  const release = releases.find((row) => row.version === client);
  if (release && root === home && !directory && !versions.includes(client)) {
    const url = bundled
      ? join(root, release.path)
      : createRequire(import.meta.filename).resolve('@ba/units/data/' + release.path);
    const raw = await readFile(url, 'utf8');
    if (hash(raw) !== release.sha256) throw Error('Mismatched ammunition data for ' + client);
    const data = createCatalog(JSON.parse(raw), client, { strategy: 'exact' });
    const rows: Snapshot['rows'] = Object.values(data.ammunition).map((row) => [
      row.id,
      row.supplyCost,
      row.resupplyTime,
    ]);
    if (!rows.length) throw Error('Incomplete ammunition table');
    return {
      table: ammoRows(rows),
      catalog: data,
      version: client,
      digest: hash(JSON.stringify(rows)),
      sourceSha256: release.sha256,
    };
  }
  const source = directory ? client : nearestVersion(client, versions);
  if (!source) return;
  const digest = await snapshotDigest(source, root);
  if (!digest) {
    if (directory) throw Error('No registered ammunition snapshot for ' + client);
    return;
  }
  const snapshot: Snapshot = JSON.parse(
    await readFile(join(root, source + '-' + digest + '.json'), 'utf8'),
  );
  if (hash(JSON.stringify(snapshot)) !== digest) throw Error('Damaged ammunition snapshot');
  checkVersion(source, snapshot.build);
  if (directory) {
    const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
    const data = (await readFile(join(directory, 'tables', 'Ammunitions.json'), 'utf8')).replaceAll(
      '\r\n',
      '\n',
    );
    if (
      manifest.game_version !== client ||
      manifest.source_sha256 !== snapshot.sourceSha256 ||
      hash(data) !== snapshot.tableSha256
    )
      throw Error('Unexpected ammunition revision');
  }
  return {
    table: check(snapshot, source, snapshot.build),
    version: source,
    digest,
    sourceSha256: snapshot.sourceSha256,
  };
}

type UnitInfo = { UnitId: number; Options?: number[] };
type Deployments = {
  Units?: Record<number, { InfoIndex: number }>;
  UnitInfos?: Record<number, UnitInfo>;
};

type Consumable = {
  kind: 'smoke' | 'decoy' | 'aps';
  cost: number;
  seconds: number;
  capacity: number;
};

function equipment(catalog: UnitCatalog, info: UnitInfo) {
  const channels = new Map<number, number>();
  const consumables = new Map<number, Consumable>();
  if (info.Options != null && !Array.isArray(info.Options)) return;
  try {
    const loadout = catalog.getLoadout(info.UnitId, info.Options ?? []);
    for (const weapon of loadout.weapons) {
      for (const id of new Set(weapon.ammo.map((a) => a.ammunitionId)))
        channels.set(id, (channels.get(id) ?? 0) + 1);
    }
    const ids = [
      ...loadout.effectiveUnit.abilityIds.filter((id) => catalog.abilities[id]?.isDefault),
      ...loadout.options.flatMap((option) => option.abilityIds),
    ];
    for (const id of ids) {
      const a = catalog.abilities[id];
      if (!a) continue;
      const smoke = a.smokeAmmoId && catalog.ammunition[a.smokeAmmoId];
      if (smoke && a.smokeQuantity)
        consumables.set(1, {
          kind: 'smoke',
          cost: smoke.supplyCost,
          seconds: smoke.resupplyTime,
          capacity: a.smokeQuantity,
        });
      if (a.isDecoy)
        consumables.set(2, {
          kind: 'decoy',
          cost: a.decoySupplyCost,
          seconds: a.decoyResupplyTime,
          capacity: a.decoyQuantity,
        });
      if (a.isAps)
        consumables.set(4, {
          kind: 'aps',
          cost: a.apsSupplyCost,
          seconds: a.apsResupplyTime,
          capacity: a.apsQuantity,
        });
    }
    return {
      channels,
      consumables,
      name: loadout.name,
      infantry: loadout.effectiveUnit.memberIds.length > 0,
    };
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
  }
}

export const tickMs = 100;
export const supplySyncMs = 3 * tickMs;

export function supplyRules(version: string) {
  if (!['1.3.0', '1.5.0', '1.5.0.1', '1.5.0.2'].includes(version)) return;
  return {
    radius: 75,
    repairPerTick: (0.35 * tickMs) / 1000,
    costPerTick: (25 * tickMs) / 1000,
    healing:
      version === '1.5.0.2'
        ? { gainPerTick: tickMs / 1000, costPerTick: (0.5 * tickMs) / 1000 }
        : undefined,
  };
}

export function repairDemand(gain: number, rules: ReturnType<typeof supplyRules>) {
  if (!rules || !gain) return 0;
  const ticks = Math.round(gain / rules.repairPerTick);
  if (
    ticks < 1 ||
    ticks * tickMs > 2 * supplySyncMs ||
    Math.abs(gain - ticks * rules.repairPerTick) > 0.0001
  )
    return 0;
  return (ticks * rules.costPerTick * 1000) / supplySyncMs;
}

type Equipment = ReturnType<typeof equipment>;
type Rate = { time: number; delta: number };
type ResourceEvent = {
  time: number;
  kind: 'ammo' | 'repair' | 'healing' | Consumable['kind'];
  amount: number;
  nominal: number;
  ammoId?: number;
  from?: number;
  fromTime?: number;
  to?: number;
  source?: 'shot' | 'missile' | 'sync';
};

function addRate(list: Rate[], start: number, time: number, rate: number) {
  if (start <= time) list.push({ time: start, delta: rate }, { time: time + 1, delta: -rate });
}

function ammoRates(
  u: Unit,
  table: Map<number, Ammo>,
  gear: Equipment,
  list: Rate[],
  log?: ResourceEvent[],
) {
  const previous = new Map<number, Unit['ammo'][number]>();
  const shots = u.shots ?? [];
  const fired = new Map<number, (typeof shots)[number]>();
  let index = 0;
  for (const event of u.ammo) {
    const { time, id, count } = event;
    while (index < shots.length && shots[index]!.time <= time) {
      const shot = shots[index++]!;
      fired.set(shot.id, shot);
    }
    const last = previous.get(id);
    previous.set(id, event);
    const shot = fired.get(id);
    fired.delete(id);
    const ammo = table.get(id);
    if (!ammo?.ResupplyTime || !ammo.SupplyCost) continue;
    const duration = (ammo.ResupplyTime * 1000) / (gear?.channels.get(id) ?? 1);
    const fast = duration <= supplySyncMs;
    let rate = (ammo.SupplyCost * 1000) / duration;
    const from = shot?.left ?? last?.count;
    const fromTime = shot?.time ?? last?.time;
    const elapsed = time - (fromTime ?? time);
    if (from !== undefined && elapsed > 0 && count > from) {
      const added = count - from;
      if (added <= Math.ceil((2 * supplySyncMs) / duration)) {
        log?.push({
          time,
          kind: 'ammo',
          amount: added,
          nominal: added * ammo.SupplyCost,
          ammoId: id,
          from,
          fromTime,
          to: count,
          source: shot ? (shot.missile ? 'missile' : 'shot') : 'sync',
        });
        if (fast && elapsed <= supplySyncMs + 2 * tickMs) {
          rate = Math.min(rate, (added * ammo.SupplyCost * 1000) / supplySyncMs);
        }
      }
    }
    const start = Math.max(time - (fast ? supplySyncMs - 1 : duration), last ? last.time + 1 : 0);
    addRate(list, start, time, rate);
  }
}

function abilityRates(u: Unit, gear: NonNullable<Equipment>, list: Rate[], log?: ResourceEvent[]) {
  const previous = new Map<number, NonNullable<Unit['abilities']>[number]>();
  for (const event of u.abilities ?? []) {
    const { time, kind, count, sync } = event;
    const spec = gear.consumables.get(kind);
    if (!spec?.seconds || !spec.cost || count > spec.capacity) continue;
    const last = previous.get(kind);
    if (sync && last?.count === count) continue;
    previous.set(kind, event);
    if (!sync || !last || count <= last.count || time <= last.time) continue;
    const added = count - last.count;
    const start = Math.max(last.time + 1, time - spec.seconds * 1000 * added);
    if (spec.kind === 'decoy') addRate(list, start, time, spec.cost / spec.seconds);
    log?.push({
      time,
      kind: spec.kind,
      amount: added,
      nominal: added * spec.cost,
      from: last.count,
      fromTime: last.time,
      to: count,
    });
  }
}

export function unitConsumption(
  u: Unit,
  table: Map<number, Ammo>,
  catalog: UnitCatalog | undefined,
  details: Deployments,
  rules: ReturnType<typeof supplyRules>,
  draws: Draw[],
) {
  const index = details.Units?.[u.id]?.InfoIndex;
  const info = index !== undefined && details.UnitInfos?.[index];
  const gear = catalog && info ? equipment(catalog, info) : undefined;
  const nearby = new Map<number, Draw[]>();
  if (rules) {
    for (const draw of draws) {
      if (!draw.nearby.some((q) => q.unit.id === u.id && q.distance <= rules.radius)) continue;
      const bin = Math.floor(draw.time / supplySyncMs);
      const list = nearby.get(bin) ?? [];
      list.push(draw);
      nearby.set(bin, list);
    }
  }
  function candidates(time: number, exact: boolean) {
    const bin = Math.floor(time / supplySyncMs);
    return (exact ? [bin] : [bin - 1, bin, bin + 1])
      .flatMap((k) => nearby.get(k) ?? [])
      .filter((d) => Math.abs(d.time - time) <= (exact ? 0 : supplySyncMs));
  }
  const events: ResourceEvent[] = [];
  const rates: Rate[] = [];
  ammoRates(u, table, gear, rates, events);
  if (gear) abilityRates(u, gear, rates, events);
  for (const [time, gain] of u.healthGains ?? []) {
    if (gear?.infantry) {
      if (!rules?.healing) continue;
      const { gainPerTick, costPerTick } = rules.healing;
      const ticks = Math.round(gain / gainPerTick);
      if (
        ticks < 1 ||
        ticks * tickMs > 2 * supplySyncMs ||
        Math.abs(gain - ticks * gainPerTick) > 0.0001
      )
        continue;
      const nominal = ticks * costPerTick;
      if (candidates(time, true).some((d) => d.amount + 0.01 >= nominal))
        events.push({ time, kind: 'healing', amount: gain, nominal });
      continue;
    }
    const nominal = (repairDemand(gain, rules) * supplySyncMs) / 1000;
    if (nominal) events.push({ time, kind: 'repair', amount: gain, nominal });
  }
  const nominal = { ammo: 0, repair: 0, healing: 0, smoke: 0, decoy: 0, aps: 0 };
  for (const e of events) nominal[e.kind] += e.nominal;
  const shots = u.shots ?? [];
  return {
    id: u.id,
    name: gear?.name,
    owner: u.owner.id,
    recorded: u.cost,
    shots: shots.length,
    missiles: shots.filter((s) => s.missile).length,
    unquantifiedHealthGains:
      (u.healthGains?.size ?? 0) -
      events.filter((e) => e.kind === 'repair' || e.kind === 'healing').length,
    unpricedAbilityKinds: [
      ...new Set((u.abilities ?? []).map((e) => e.kind).filter((k) => !gear?.consumables.has(k))),
    ],
    unquantifiedAmmoSyncs: u.ammo.length - events.filter((e) => e.kind === 'ammo').length,
    nominal,
    nominalTotal: Object.values(nominal).reduce((s, n) => s + n, 0),
    events: events
      .sort((a, b) => a.time - b.time)
      .map((e) => ({
        ...e,
        nearbyPileIds: [
          ...new Set(
            candidates(e.time, e.kind === 'healing' || e.kind === 'repair').map((d) => d.id),
          ),
        ],
      })),
  };
}

export function reloadRates(
  units: Unit[],
  table: Map<number, Ammo>,
  catalog?: UnitCatalog,
  details?: Deployments,
) {
  const events = new Map<Unit, Rate[]>();
  const loadouts = new Map<number, Equipment>();
  for (const u of units) {
    if (!u.ammo.length && !u.abilities?.length) continue;
    const index = details?.Units?.[u.id]?.InfoIndex;
    if (catalog && index !== undefined && !loadouts.has(index)) {
      const info = details?.UnitInfos?.[index];
      if (info) loadouts.set(index, equipment(catalog, info));
    }
    const gear = index !== undefined ? loadouts.get(index) : undefined;
    const list: Rate[] = [];
    ammoRates(u, table, gear, list);
    if (gear) abilityRates(u, gear, list);
    if (list.length)
      events.set(
        u,
        list.sort((a, b) => a.time - b.time),
      );
  }
  return events;
}
