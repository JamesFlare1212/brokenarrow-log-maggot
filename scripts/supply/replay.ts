import { invalid, Reader, visitReplay } from '../../apps/server/src/replays/stream.ts';
import { replayBuild } from '../../packages/shared/src/units/versions.ts';

type Point = { x: number; z: number };
export type Player = {
  id: number;
  team: number;
  name: string;
  consumed: number;
  given: number;
  received: number;
  captured?: number;
  capturedByEnemy?: number;
  destroyed?: number;
};
export type Unit = {
  id: number;
  owner: Player;
  cost: number;
  signals: number[];
  healthGains?: Map<number, number>;
  orders: Map<number, number[]>;
  ammo: { time: number; id: number; count: number }[];
  shots?: { time: number; id: number; left: number; missile: boolean }[];
  abilities?: { time: number; kind: number; count: number; sync: boolean }[];
};
export type Change = Point & {
  time: number;
  id: number;
  owner: Player;
  amount: number;
  kind: 'deposit' | 'draw' | 'capture' | 'remove' | 'destroy';
  attacker?: number;
  previousOwner?: number;
  removalCode?: number;
  recoveredFrom?: number;
  nearby: { unit: Unit; distance: number }[];
};
export type Cargo = Point & {
  time: number;
  id: number;
  owner: Player;
  before?: number;
  after: number;
};
type Unload = Point & { id: number; time: number; amount: number };
type RecoveredPile = Unload & { truck: number; owner: number };
type StockSignal = { time: number; amount: number; point?: Point; confirmed?: boolean };
export type Evidence = {
  players: Player[];
  units: Unit[];
  changes: Change[];
  cargo: Cargo[];
  recoveredPiles?: RecoveredPile[];
};
interface Stat {
  Id: number;
  TeamId: number;
  Name: string;
  SupplyPointsConsumed: number;
  SupplyPointsConsumedByAllies: number;
  SupplyPointsConsumedFromAllies: number;
  SupplyCaptured?: number;
  SupplyCapturedByEnemy?: number;
  SupplyDestroyed?: number;
  UnitData: Record<string, { TotalSupplyPointsConsumed: number }>;
}
export function checkVersion(client: string, build: string) {
  if (!build || replayBuild(client) !== build)
    throw Error('Unverified replay version: ' + client + ' / ' + build);
}
function valid(n: number) {
  return Number.isFinite(n) && n >= 0 ? n : invalid();
}
function child(view: DataView, offset: number, size: number) {
  return new Reader(new Uint8Array(view.buffer, view.byteOffset + offset, size));
}
function transportId(ref: Reader) {
  if (!ref.end || ref.uint() !== 8) return;
  for (let i = 0; i < 5 && ref.offset + i < ref.end; i++) {
    if (ref.view.getUint8(ref.offset + i) < 128) return ref.uint();
  }
}
function fields(reader: Reader, onField: (key: number, v: number | Reader) => void) {
  while (reader.offset < reader.end) {
    const key = reader.uint(),
      tag = key >>> 3;
    switch (key & 7) {
      case 0:
        onField(tag, reader.uint());
        break;
      case 1:
        reader.take(8);
        break;
      case 2: {
        const n = reader.uint();
        onField(tag, child(reader.view, reader.take(n), n));
        break;
      }
      case 5:
        onField(tag, reader.view.getFloat32(reader.take(4), true));
        break;
      default:
        invalid();
    }
  }
}
const unloadWindow = 160;

function weaponShot(body: Reader, time: number, units: Map<number, Unit>, shooter?: number) {
  let code = 0,
    ammo = 0,
    left = 0,
    source = shooter;
  fields(body, (key, value) => {
    if (key === 1 && typeof value === 'number') code = value;
    if (key === 4 && typeof value === 'number' && shooter === undefined) source = value;
    if (key !== 3 || typeof value === 'number') return;
    fields(value, (tag, shot) => {
      if (tag !== 1 || typeof shot === 'number') return;
      fields(shot, (k, v) => {
        if (typeof v !== 'number') return;
        if (k === 3) ammo = v;
        if (k === 9) left = v;
      });
    });
  });
  if (code !== 101 || !ammo || source === undefined) return;
  const unit = units.get(source);
  if (unit) (unit.shots ??= []).push({ time, id: ammo, left, missile: shooter === undefined });
}

function abilityState(body: Reader, time: number, unit: Unit) {
  let sync = false;
  const entries: { kind: number; count: number }[] = [];
  fields(body, (key, value) => {
    if (key === 2 && typeof value === 'number') sync = value === 1;
    if (key !== 1 || typeof value === 'number') return;
    let kind = 0,
      count = 0;
    fields(value, (k, v) => {
      if (typeof v !== 'number') return;
      if (k === 1) kind = v;
      if (k === 3) count = v;
    });
    if (kind === 1 || kind === 2 || kind === 4) entries.push({ kind, count });
  });
  for (const entry of entries) (unit.abilities ??= []).push({ time, ...entry, sync });
}

function isUnload(view: DataView, start: number, size: number) {
  return (
    size === 25 &&
    view.getUint32(start, true) === 0x15120d08 &&
    view.getFloat32(start + 4, true) === 0 &&
    view.getFloat32(start + 12, true) === 0
  );
}

function inferPiles(
  missing: Map<number, StockSignal>,
  unloads: Unload[],
  changes: Change[],
  units: Map<number, Unit>,
) {
  const proposals = new Map<number, RecoveredPile | null>();
  const deposits = changes.filter((c) => c.kind === 'deposit');
  for (const [id, { point, time, amount, confirmed }] of missing) {
    if (!point || !confirmed) continue;
    const matches = (q: Unload) =>
      Math.abs(q.time - time) <= unloadWindow &&
      Math.abs(q.amount - amount) < 0.01 &&
      Math.hypot(q.x - point.x, q.z - point.z) <= 15;
    const trucks = new Set(unloads.filter(matches).map((q) => q.id));
    if (trucks.size !== 1 || deposits.some(matches)) continue;
    const [truck] = trucks;
    if (truck === undefined) continue;
    const owner = units.get(truck)!.owner.id;
    proposals.set(
      truck,
      proposals.has(truck) ? null : { ...point, id, time, amount, truck, owner },
    );
  }
  const inferred = new Map<number, RecoveredPile>();
  for (const row of proposals.values()) if (row) inferred.set(row.id, row);
  return inferred;
}

export function readSupply(stream: Uint8Array, stats: Record<string, Stat>): Evidence {
  return parseSupply(stream, stats);
}

function parseSupply(
  stream: Uint8Array,
  stats: Record<string, Stat>,
  recovered?: Map<number, RecoveredPile>,
): Evidence {
  const players = new Map<number, Player>(),
    units = new Map<number, Unit>();
  for (const s of Object.values(stats)) {
    const owner = {
      id: valid(s.Id),
      team: valid(s.TeamId),
      name: s.Name,
      consumed: valid(s.SupplyPointsConsumed),
      given: valid(s.SupplyPointsConsumedByAllies),
      received: valid(s.SupplyPointsConsumedFromAllies),
      captured: s.SupplyCaptured,
      capturedByEnemy: s.SupplyCapturedByEnemy,
      destroyed: s.SupplyDestroyed,
    };
    if (players.has(owner.id)) invalid();
    players.set(owner.id, owner);
    let total = 0;
    for (const [key, u] of Object.entries(s.UnitData)) {
      const id = valid(Number(key)),
        cost = valid(u.TotalSupplyPointsConsumed);
      total += cost;
      if (units.has(id)) invalid();
      units.set(id, { id, owner, cost, signals: [], orders: new Map(), ammo: [] });
    }
    if (total !== owner.consumed || owner.received > total)
      throw Error('Inconsistent supply totals for ' + s.Id);
  }
  if (!players.size || players.size > 100 || units.size > 100000) invalid();
  const points = new Map<number, Point>(),
    carriers = new Map<number, number>(),
    piles = new Map<number, { owner: Player; level: number }>();
  const changes: Change[] = [],
    cargo: Cargo[] = [],
    hp = new Map<number, number>(),
    loads = new Map<number, number>();
  const initialLoads = new Map<number, number>();
  const unloads: Unload[] = [];
  const missing = new Map<number, StockSignal>();
  const spawned = new Set<number>();
  const consumers = [...units.values()].filter((u) => u.cost > 0);
  function position(id: number, time: number, x: number, z: number) {
    if (units.has(id) || piles.has(id)) points.set(id, { x, z });
    else if (missing.size) {
      const first = missing.get(id);
      if (first && time - first.time <= unloadWindow) first.point ??= { x, z };
    }
  }
  function board(id: number, ref: Reader) {
    const carrier = transportId(ref);
    if (carrier && carrier !== id && units.get(carrier)?.owner.team === units.get(id)?.owner.team)
      carriers.set(id, carrier);
    else carriers.delete(id);
  }
  function location(id: number) {
    let parent = carriers.get(id);
    for (let depth = 0; parent !== undefined; depth++) {
      if (depth >= carriers.size) return;
      id = parent;
      parent = carriers.get(id);
    }
    return points.get(id);
  }
  function record(time: number, id: number, kind: Change['kind'], amount: number) {
    const point = points.get(id) ?? invalid(),
      owner = piles.get(id)!.owner;
    const nearby: Change['nearby'] = [];
    if (kind === 'draw')
      for (const unit of consumers) {
        if (unit.owner.team !== owner.team) continue;
        const q = location(unit.id);
        if (!q) continue;
        const d = (q.x - point.x) ** 2 + (q.z - point.z) ** 2;
        if (d <= 225 ** 2) nearby.push({ unit, distance: Math.sqrt(d) });
      }
    const change: Change = { time, id, kind, owner, amount, nearby, ...point };
    changes.push(change);
    return change;
  }
  function variables(r: Reader, time: number) {
    if (r.uint() !== 1 || r.uint() !== 4) invalid();
    for (let count = r.uint(); count > 0; count--) {
      const id = r.netId(),
        len = r.uint(),
        q = child(r.view, r.take(len), len);
      q.byte();
      while (q.offset < q.end) {
        const code = q.uint(),
          size = q.uint(),
          offset = q.take(size);
        if (size !== 4) continue;
        const value = q.view.getFloat32(offset, true);
        const unit = units.get(id),
          pile = piles.get(id);
        if (code === 1 && unit) {
          const previous = hp.get(id);
          if (previous !== undefined && value > previous) {
            unit.signals.push(time);
            const gains = (unit.healthGains ??= new Map());
            gains.set(time, (gains.get(time) ?? 0) + (value - previous));
          }
          hp.set(id, value);
        } else if (code === 2 && unit) {
          const point = points.get(id);
          const initial = initialLoads.get(id);
          if (point && initial && !loads.has(id) && value === 0)
            unloads.push({ ...point, id, time, amount: initial });
          if (point)
            cargo.push({
              ...point,
              time,
              id,
              owner: unit.owner,
              before: loads.get(id),
              after: valid(value),
            });
          loads.set(id, value);
        } else if (code === 3 && pile) {
          const delta = valid(value) - pile.level;
          if (delta) record(time, id, delta > 0 ? 'deposit' : 'draw', Math.abs(delta));
          pile.level = value;
        } else if (code === 3 && !unit && !spawned.has(id)) {
          const inferred = recovered?.get(id);
          if (inferred && inferred.time === time) {
            points.set(id, { x: inferred.x, z: inferred.z });
            piles.set(id, { owner: players.get(inferred.owner) ?? invalid(), level: value });
            record(time, id, 'deposit', value).recoveredFrom = inferred.truck;
          } else if (!recovered) {
            const first = missing.get(id);
            if (!first) missing.set(id, { time, amount: valid(value) });
            else if (value < first.amount) first.confirmed = true;
          }
        }
      }
    }
    if (r.offset !== r.end) invalid();
  }
  visitReplay(stream, {
    position,
    command(id, time, code, _ext, view, start, size) {
      if (code === 10 && initialLoads.has(id) && !loads.has(id) && isUnload(view, start, size)) {
        const point = points.get(id);
        if (point) unloads.push({ ...point, id, time, amount: initialLoads.get(id)! });
      }
      if (id !== 0 || code !== 181) return;
      fields(child(view, start, size), (tag, data) => {
        if (tag !== 1 || typeof data === 'number') return;
        let unit: Unit | undefined;
        const ammo: Unit['ammo'] = [];
        fields(data, (key, n) => {
          if (key === 1 && typeof n === 'number') unit = units.get(n);
          if (key === 2 && typeof n !== 'number') {
            let id: number | undefined,
              count = 0;
            fields(n, (k, v) => {
              if (typeof v !== 'number') return;
              if (k === 1) id = v;
              if (k === 2) count = v;
            });
            if (id !== undefined) ammo.push({ time, id, count });
          }
        });
        if (unit) {
          unit.signals.push(time);
          for (const entry of ammo) unit.ammo.push(entry);
        }
      });
    },
    frame(type, sub, time, r) {
      if (type === 0xdd) return variables(r, time);
      if (type === 0xd2) {
        const flags = r.byte();
        r.byte();
        const len = r.byte();
        if (len !== 4 && len !== 6 && len !== 7) return;
        const kind = String.fromCharCode(
          ...new Uint8Array(r.view.buffer, r.view.byteOffset + r.take(len), len),
        );
        if (kind !== 'Supply' && kind !== 'Unit' && kind !== 'Missile') return;
        if (flags & 2) r.uint();
        const id = r.netId(),
          client = r.netId(),
          n = r.uint(),
          body = child(r.view, r.take(n), n);
        if (kind === 'Missile') return weaponShot(body, time, units);
        if (kind === 'Supply') {
          spawned.add(id);
          missing.delete(id);
          let amount = 0;
          fields(body, (k, v) => {
            if (k === 1 && typeof v === 'number') amount = valid(v);
          });
          piles.set(id, { owner: players.get(client) ?? invalid(), level: amount });
        } else if (units.has(id)) {
          fields(body, (k, v) => {
            if (!recovered && k === 5 && typeof v === 'number' && v > 0) initialLoads.set(id, v);
            if (k === 9 && typeof v !== 'number') board(id, v);
          });
        }
        const off = r.take(12);
        position(id, time, r.view.getFloat32(off, true), r.view.getFloat32(off + 8, true));
        if (kind === 'Supply') record(time, id, 'deposit', piles.get(id)!.level);
      } else if (type === 0xd4 || type === 0xd7) {
        let id = -1,
          owner = -1;
        let removalCode: number | undefined, attacker: number | undefined;
        fields(r, (k, v) => {
          if (typeof v === 'number') {
            if (k === 1) id = v;
            if (k === 2) owner = v;
          } else if (type === 0xd4 && k === 2 && v.end === 5) {
            removalCode = v.byte();
            attacker = units.get(v.view.getUint32(1, true))?.owner.id;
          }
        });
        const pile = piles.get(id);
        if (type === 0xd4) {
          if (pile) {
            const end = record(time, id, removalCode === 20 ? 'destroy' : 'remove', pile.level);
            end.removalCode = removalCode;
            if (removalCode === 20) end.attacker = attacker;
          }
          piles.delete(id);
          carriers.delete(id);
          points.delete(id);
        } else if (pile) {
          const previous = pile.owner;
          pile.owner = players.get(owner) ?? invalid();
          if (previous.team !== pile.owner.team)
            record(time, id, 'capture', pile.level).previousOwner = previous.id;
        }
      } else if (type === 2 && (sub === 100 || sub === 170)) {
        const id = r.netId(),
          unit = units.get(id);
        if (!unit || r.byte() !== 0) return;
        const length = r.uint();
        if (length !== r.end - r.offset + 1) return;
        if (sub === 100) weaponShot(r, time, units, id);
        else abilityState(r, time, unit);
      } else if (type === 2 && (sub === 50 || sub === 51)) {
        const id = r.netId();
        if (!units.has(id) || r.byte() !== 0) return;
        const length = r.uint();
        if (length !== r.end - r.offset + 1) return;
        let ref: Reader | undefined, passenger: number | undefined;
        fields(r, (k, v) => {
          if (k === 1 && typeof v !== 'number') ref = v;
          if (k === 2 && typeof v === 'number') passenger = v;
        });
        if (!ref || passenger !== id) return;
        if (sub === 50) board(id, ref);
        else if (carriers.has(id) && carriers.get(id) === transportId(ref)) {
          carriers.delete(id);
          points.delete(id);
        }
      } else if (type === 2 && sub === 26) {
        const start = r.offset,
          unit = units.get(r.netId());
        if (!unit || r.end - start < 9) return;
        const pile = r.view.getUint32(start + 5, true);
        if (!piles.has(pile)) return;
        const times = unit.orders.get(pile) ?? [];
        times.push(time);
        unit.orders.set(pile, times);
      }
    },
  });
  if (!recovered && missing.size) {
    const inferred = inferPiles(missing, unloads, changes, units);
    if (inferred.size) return parseSupply(stream, stats, inferred);
  }
  return {
    players: [...players.values()],
    units: consumers,
    changes,
    cargo,
    recoveredPiles: recovered && [...recovered.values()],
  };
}
