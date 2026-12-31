import type { Change, Cargo, Evidence, Player } from './replay.ts';

type Shares = ReadonlyMap<number, number>;
type CaptureBalance = { event: number; from: number; amount: number; points: number };
type Lot = { origin: Player; holder: Player; part: number; balance?: CaptureBalance };
type Stock = { amount: number; lots: Lot[]; shares: Shares };
type Explosion = {
  id: number;
  time: number;
  attacker?: number;
  amount: number;
  costs: Record<number, number>;
};
export type Draw = Pick<Change, 'time' | 'id' | 'amount' | 'nearby'> & {
  shares: Shares;
  pileOwner: number;
};

function stockOf(amount: number, lots: Lot[]): Stock {
  const shares = new Map<number, number>();
  for (const { holder, part } of lots) shares.set(holder.id, (shares.get(holder.id) ?? 0) + part);
  return { amount, lots, shares };
}

function mix(stock: Stock | undefined, amount: number, added: Lot[]): Stock {
  if (!stock?.amount) return stockOf(amount, added);
  if (!amount) return stock;
  const total = stock.amount + amount;
  const combined = new Map<string, Lot>();
  for (const batch of [stock, { amount, lots: added }]) {
    for (const lot of batch.lots) {
      const key = [lot.origin.id, lot.holder.id, lot.balance?.event, lot.balance?.from].join(':');
      const part = (combined.get(key)?.part ?? 0) + (lot.part * batch.amount) / total;
      combined.set(key, { ...lot, part });
    }
  }
  return stockOf(total, [...combined.values()]);
}

function matchCargo(changes: Change[], cargo: Cargo[]) {
  const pairs = new Map<Change, Cargo>();
  const possible: { change: Change; load: Cargo; score: number }[] = [];
  let first = 0;
  for (const load of cargo) {
    const delta = load.after - (load.before ?? 0);
    while (first < changes.length && changes[first]!.time < load.time - 160) first++;
    for (let i = first; i < changes.length; i++) {
      const change = changes[i]!;
      if (change.time > load.time + 160) break;
      const dt = Math.abs(change.time - load.time);
      if (change.owner.team !== load.owner.team || !change.amount) continue;
      if (change.recoveredFrom !== undefined && change.recoveredFrom !== load.id) continue;
      const loading = delta > 0;
      if (
        loading
          ? change.kind !== 'draw' && !(change.kind === 'remove' && change.removalCode === 5)
          : change.kind !== 'deposit'
      )
        continue;
      const distance = Math.hypot(change.x - load.x, change.z - load.z);
      if (distance > 150) continue;
      const diff =
        load.before === undefined && load.after === 0
          ? 0
          : Math.abs(change.amount - Math.abs(delta));
      if (diff > Math.max(0.1, change.amount * 0.005)) continue;
      possible.push({ change, load, score: dt + distance + diff });
    }
  }
  const used = new Set<Cargo>();
  for (const { load, change } of possible.sort((a, b) => a.score - b.score)) {
    if (used.has(load) || pairs.has(change)) continue;
    used.add(load);
    pairs.set(change, load);
  }
  return pairs;
}

function explosionCosts(events: Explosion[], players: Player[]) {
  const result = new Map<number, { player: number; amount: number; min: number; max: number }>();
  const groups = new Map<number | undefined, Explosion[]>();
  for (const event of events) {
    const group = groups.get(event.attacker) ?? [];
    group.push(event);
    groups.set(event.attacker, group);
  }
  for (const [id, group] of groups) {
    const reported = players.find((p) => p.id === id)?.destroyed;
    const ceiling = group.reduce((s, e) => s + Math.floor(e.amount), 0);
    const bounded = reported != null && reported >= 0 && reported <= ceiling;
    const total = bounded ? reported : ceiling;
    const holders = new Set(group.flatMap((e) => Object.keys(e.costs).map(Number)));
    for (const player of holders) {
      const parts = group
        .map((e) => ({
          limit: Math.floor(e.amount),
          part: e.amount ? (e.costs[player] ?? 0) / e.amount : 0,
        }))
        .sort((a, b) => a.part - b.part);
      const bound = (ordered: typeof parts) => {
        let left = total,
          cost = 0;
        for (const { part, limit } of ordered) {
          const used = Math.min(left, limit);
          cost += used * part;
          left -= used;
        }
        return cost;
      };
      const loss = result.get(player) ?? { player, amount: 0, min: 0, max: 0 };
      if (ceiling)
        loss.amount += (total * parts.reduce((s, b) => s + b.limit * b.part, 0)) / ceiling;
      if (bounded) loss.min += bound(parts);
      loss.max += bound(parts.reverse());
      result.set(player, loss);
    }
  }
  return [...result.values()];
}

export function inventory({
  changes,
  cargo,
  players = [],
}: Pick<Evidence, 'changes' | 'cargo'> & { players?: Player[] }) {
  const piles = new Map<number, Stock>(),
    trucks = new Map<number, Stock>();
  const pairs = matchCargo(changes, cargo);
  const draws: Draw[] = [],
    mixed: { id: number; time: number; shares: Record<string, number> }[] = [];
  let transfers = 0;
  const own = (owner: Player): Lot[] => [{ origin: owner, holder: owner, part: 1 }];
  const enemy = new Map<
    string,
    { from: number; to: number; captured: number; recovered: number; net: number }
  >();
  const destructions: Explosion[] = [];
  type Fate = 'held' | 'retaken' | 'depleted' | 'destroyed' | 'transferred' | 'mixed' | 'removed';
  const seizures: {
    id: number;
    time: number;
    amount: number;
    previousController?: number;
    shares: Record<number, number>;
    to: number;
    score: number;
    recovered: number;
    remaining: number;
    fate: Fate;
    until?: number;
  }[] = [];
  const held = new Map<number, (typeof seizures)[number]>();
  const balances: CaptureBalance[][] = [];
  let unclassified = 0;
  for (const change of changes) {
    const { id, amount, owner, kind, time, nearby } = change;
    const stock = piles.get(id),
      truck = pairs.get(change);
    const previous = held.get(id);
    if (previous) {
      if (kind === 'draw' && !truck) previous.remaining = Math.max(0, previous.remaining - amount);
      else {
        previous.until = time;
        previous.fate =
          kind === 'capture'
            ? 'retaken'
            : kind === 'destroy'
              ? 'destroyed'
              : kind === 'deposit'
                ? 'mixed'
                : truck || change.removalCode === 5
                  ? 'transferred'
                  : change.removalCode === 10
                    ? 'depleted'
                    : 'removed';
        held.delete(id);
      }
    }
    if (kind === 'capture') {
      if (!stock || Math.abs(amount - stock.amount) > 0.01)
        throw Error('Inconsistent captured stock at ' + time);
      if (!stock.amount || stock.lots.every((l) => l.holder.team === owner.team)) continue;
      const score = Math.floor(amount);
      const seizure: (typeof seizures)[number] = {
        id,
        time,
        amount,
        previousController: change.previousOwner,
        shares: Object.fromEntries(stock.shares),
        to: owner.id,
        score,
        recovered: 0,
        remaining: amount,
        fate: 'held',
      };
      seizures.push(seizure);
      held.set(id, seizure);
      const entries: CaptureBalance[] = [];
      const event = balances.push(entries) - 1;
      const lots = stock.lots.map(({ origin, holder, part, balance }) => {
        const reclaimed = origin.team === owner.team;
        if (reclaimed) {
          if (!balance) throw Error('Missing capture at ' + time);
          seizure.recovered += score * part;
          balance.amount -= stock.amount * part;
          balance.points -= score * part;
        }
        const to = reclaimed ? holder.id : owner.id;
        const key = origin.id + '>' + to;
        const row = enemy.get(key) ?? { from: origin.id, to, captured: 0, recovered: 0, net: 0 };
        if (reclaimed) row.recovered += stock.amount * part;
        else row.captured += stock.amount * part;
        row.net = row.captured - row.recovered;
        if (row.net < -0.001) throw Error('Recovered more than captured at ' + time);
        enemy.set(key, row);
        if (reclaimed) return { origin, holder: owner, part };
        const entry = { event, from: holder.id, amount: stock.amount * part, points: score * part };
        entries.push(entry);
        return { origin, holder: owner, part, balance: entry };
      });
      piles.set(id, stockOf(stock.amount, lots));
    } else if (kind === 'deposit') {
      const carried = truck && trucks.get(truck.id);
      const source = own(truck?.owner ?? owner);
      const taken = Math.min(amount, carried?.amount ?? 0);
      const next = mix(carried ? mix(stock, taken, carried.lots) : stock, amount - taken, source);
      piles.set(id, next);
      if (next.shares.size > 1) mixed.push({ id, time, shares: Object.fromEntries(next.shares) });
      if (truck) {
        if (!truck.after) trucks.delete(truck.id);
        else trucks.set(truck.id, stockOf(truck.after, carried?.lots ?? source));
      }
    } else {
      if (!stock || amount > stock.amount + 0.01) throw Error('Invalid stock balance at ' + time);
      if (truck) {
        const before = truck.before ?? 0;
        const held = trucks.get(truck.id) ?? stockOf(before, own(truck.owner));
        trucks.set(truck.id, mix(held, amount, stock.lots));
        transfers++;
      } else if (kind === 'destroy') {
        const costs: Record<number, number> = {};
        for (const [player, part] of stock.shares) {
          costs[player] = amount * part;
        }
        destructions.push({ id, time, amount, attacker: change.attacker, costs });
      } else if (kind === 'remove' && change.removalCode !== 10) {
        unclassified += amount;
      } else if (kind === 'draw')
        draws.push({ id, amount, time, nearby, shares: stock.shares, pileOwner: owner.id });
      stock.amount = Math.max(0, stock.amount - amount);
      if (kind === 'remove' || kind === 'destroy') piles.delete(id);
    }
  }
  const enemySupply = [...enemy.values()];
  const netCaptures = seizures.flatMap((capture, index) => {
    const open = balances[index]!.filter((b) => b.amount > 0.001 && b.points > 0);
    const score = Math.round(open.reduce((sum, b) => sum + b.points, 0));
    if (!score) return [];
    const sources = new Set(open.map((b) => b.from));
    return [
      {
        id: capture.id,
        time: capture.time,
        from: sources.size === 1 ? open[0]!.from : null,
        to: capture.to,
        score,
        fate: capture.fate,
        remaining: Math.floor(capture.remaining),
        until: capture.until,
      },
    ];
  });
  const explosionCost = explosionCosts(destructions, players);
  return {
    draws,
    mixed,
    transfers,
    unmatchedCargo: cargo.length - pairs.size,
    unclassified,
    captures: seizures.length,
    seizures,
    netCaptures,
    captureScore: seizures.reduce((n, e) => n + Math.floor(e.amount), 0),
    enemySupply,
    netEnemy: enemySupply.reduce((n, t) => n + t.net, 0),
    destructions,
    explosionCost,
    cost: explosionCost.reduce((n, t) => n + t.amount, 0),
    destroyed: destructions.reduce((n, t) => n + t.amount, 0),
  };
}
