import type { Highs, Model } from 'highs';
import type { Draw } from './inventory.ts';
import type { Evidence, Unit } from './replay.ts';
import { repairDemand, supplySyncMs, tickMs, type reloadRates, type supplyRules } from './ammo.ts';

export type Scenario = {
  radius: number;
  windowMs: number;
  rates?: ReturnType<typeof reloadRates>;
  rules?: ReturnType<typeof supplyRules>;
};
type Interval = { min: number; max: number };
type Mode = 'blind' | 'bounds' | 'coverage' | ReadonlyMap<string, Interval>;
type Bucket = {
  shares: Draw['shares'];
  pileOwner: number;
  choices: { unit: Unit; penalty: number; preferred: number }[];
  capacity: number;
  floor: number;
  minimum: number;
  ceiling: number;
};
const missingSignal = 2;
const matchedDemand = 3;
const remoteCost = 3;
const outsideCost = 1;
const packetCost = matchedDemand + 1;
const fractionalCost = 1 + matchedDemand + 2 * missingSignal + remoteCost + outsideCost;

function packetCeiling(amount: number, rate: number, choices: Bucket['choices']) {
  const whole = Math.floor(amount);
  if (choices.length < 2 || !rate) return whole;
  const ticks = Math.round((amount * 1000) / (rate * tickMs));
  const duration = ticks * tickMs;
  if (!ticks || duration > 2 * supplySyncMs || Math.abs(amount - (rate * duration) / 1000) >= 0.01)
    return whole;
  const scored = choices.reduce(
    (n, c) => n + Math.floor((c.preferred * duration) / 1000 + 1e-6),
    0,
  );
  return Math.min(whole, scored);
}

function recent(times: number[] | undefined, time: number, before: number, after: number) {
  if (!times) return false;
  let lo = 0,
    hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (times[mid]! < time - before) lo = mid + 1;
    else hi = mid;
  }
  return lo < times.length && times[lo]! <= time + after;
}
function buckets(draws: Draw[], { radius, windowMs, rates, rules }: Scenario, limitsOnly: boolean) {
  const groups = new Map<string, Bucket>();
  const lastSync = new Map<string, number>();
  const cursors = new Map<Unit, { rate: number; i: number }>();
  function demand(unit: Unit, time: number) {
    const list = rates?.get(unit);
    if (!list) return 0;
    const c = cursors.get(unit) ?? { rate: 0, i: 0 };
    while (c.i < list.length && list[c.i]!.time <= time) c.rate += list[c.i++]!.delta;
    cursors.set(unit, c);
    return c.rate > 1e-5 ? c.rate : 0;
  }
  for (const { shares, id, time, amount, nearby, pileOwner } of draws) {
    let inRange = 0;
    let inService = 0;
    const eligible = nearby
      .filter(({ unit, distance }) => {
        if (distance <= (rules?.radius ?? radius)) inService++;
        if (distance <= radius) inRange++;
        let repeated = false;
        if (distance <= 150 && recent(unit.signals, time, 0, 0)) {
          const key = id + ':' + unit.id;
          const previous = lastSync.get(key);
          repeated = previous !== undefined && time > previous && time - previous <= 500;
          lastSync.set(key, time);
        }
        return distance <= radius || repeated || recent(unit.orders.get(id), time, 120000, 120000);
      })
      .sort((a, b) => a.unit.id - b.unit.id);
    if (!eligible.length) continue;
    let key = '';
    for (const [from, share] of shares) key += from + ':' + share + ',';
    if (limitsOnly) {
      for (const q of eligible) key += '/' + q.unit.id;
      const existing = groups.get(key);
      if (existing) {
        existing.capacity += amount;
        existing.ceiling = existing.floor = existing.capacity;
      } else {
        const choices = eligible.map(({ unit }) => ({ unit, penalty: 0, preferred: 0 }));
        groups.set(key, {
          shares,
          pileOwner,
          choices,
          capacity: amount,
          minimum: 0,
          floor: amount,
          ceiling: amount,
        });
      }
      continue;
    }
    key += '>' + pileOwner;
    const choices = eligible.map(({ unit, distance }) => {
      const active = recent(unit.signals, time, windowMs, windowMs);
      const order = recent(unit.orders.get(id), time, 10000, 0);
      const remote = distance > radius && !recent(unit.orders.get(id), time, 120000, 0);
      const outside = rules && distance > rules.radius;
      const sole = inRange === 1 && distance <= radius;
      const penalty =
        (distance > radius ? outsideCost : 0) +
        (outside ? outsideCost : 0) +
        (remote ? remoteCost : 0) +
        (active ? 0 : order ? 1 : missingSignal) -
        (sole ? missingSignal : 0);
      const preferred = demand(unit, time) + repairDemand(unit.healthGains?.get(time) ?? 0, rules);
      key += '/' + unit.id + ':' + penalty;
      return { unit, penalty, preferred };
    });
    const rate = choices.reduce((s, c) => s + c.preferred, 0);
    const ceiling = packetCeiling(amount, rate, choices);
    if (rate > 0) {
      const duration = Math.min(supplySyncMs / 1000, amount / rate);
      for (const c of choices) c.preferred = Math.floor(c.preferred * duration + 1e-6);
    }
    let group = groups.get(key);
    if (group) choices.forEach((c, i) => (group!.choices[i]!.preferred += c.preferred));
    else group = { shares, choices, capacity: 0, floor: 0, minimum: 0, ceiling: 0, pileOwner };
    group.capacity += amount;
    const whole = Math.floor(amount);
    group.floor += whole;
    const roundingLoss = Math.max(0, inService - 1);
    group.minimum += Math.min(ceiling, Math.max(0, whole - roundingLoss));
    group.ceiling += ceiling;
    groups.set(key, group);
  }
  return groups.values();
}

type Term = [number, number];
type Sum = Term[];
function entries(terms: Sum) {
  return { indices: terms.map((t) => t[0]), values: terms.map((t) => t[1]) };
}
const clean = (value: number) =>
  Math.abs(value) < 0.00005 ? 0 : Math.round(value * 10000) / 10000;
const sum = (terms: Sum, values: Float64Array) =>
  terms.reduce((n, [i, c]) => n + c * values[i]!, 0);

function optimize(
  highs: Highs,
  model: Model,
  { players, units }: Evidence,
  draws: Draw[],
  scenario: Scenario,
  mode: Mode,
) {
  const blind = mode === 'blind';
  const limitsOnly = mode === 'bounds' || mode === 'coverage';
  const given = new Map<number, Sum>(),
    received = new Map<number, Sum>(),
    self = new Map<number, Sum>();
  const flows = new Map<string, { from: number; to: number; terms: Sum }>();
  const limits = new Map<Unit, Sum>([...units].sort((a, b) => a.id - b.id).map((u) => [u, []]));
  const external: Sum = [],
    assigned: Sum = [],
    score: Sum = [];
  const stock = new Map<number, number>();
  const mixed: { col: number; to: number; owner: number; shares: Draw['shares'] }[] = [];
  for (const p of players) {
    given.set(p.id, []);
    received.set(p.id, []);
    self.set(p.id, []);
    stock.set(p.id, 0);
  }
  const colUpper: number[] = [],
    rowUpper: number[] = [];
  const starts = [0],
    indices: number[] = [],
    coefficients: number[] = [];
  function constraint(terms: Sum, limit: number) {
    if (!terms.length) return;
    rowUpper.push(limit);
    for (const [index, value] of terms) {
      indices.push(index);
      coefficients.push(value);
    }
    starts.push(indices.length);
  }
  function variable(limit: number) {
    return colUpper.push(limit) - 1;
  }
  for (const { shares, choices, capacity, floor, minimum, ceiling, pileOwner } of buckets(
    draws,
    scenario,
    limitsOnly,
  )) {
    const used: Sum = [];
    const scarcity = 1 / choices.length;
    for (const { unit, penalty, preferred } of choices) {
      const col = variable(Math.min(capacity, unit.cost));
      used.push([col, 1]);
      limits.get(unit)!.push([col, 1]);
      assigned.push([col, -1]);
      if (!limitsOnly && penalty !== scarcity) score.push([col, penalty - scarcity]);
      if (preferred > 0) {
        const matched = variable(preferred);
        constraint(
          [
            [col, -1],
            [matched, 1],
          ],
          0,
        );
        score.push([matched, -matchedDemand]);
      }
      const to = unit.owner.id;
      if (blind && shares.size > 1) mixed.push({ col, to, owner: pileOwner, shares });
      let shared = 0;
      for (const [from, part] of shares) {
        if (from === to) {
          self.get(to)!.push([col, part]);
          continue;
        }
        shared += part;
        const key = from + '>' + to;
        const pair = flows.get(key) ?? { from, to, terms: [] as Sum };
        pair.terms.push([col, part]);
        flows.set(key, pair);
        given.get(from)!.push([col, part]);
      }
      if (shared) {
        external.push([col, -shared]);
        received.get(to)!.push([col, shared]);
      }
    }
    if (minimum > 0) {
      const covered = variable(minimum);
      const coverage: Sum = used.map(([i]) => [i, -1]);
      coverage.push([covered, 1]);
      constraint(coverage, 0);
      score.push([covered, -packetCost]);
    }
    if (floor > ceiling) {
      const rounding = variable(floor - ceiling);
      used.push([rounding, -1]);
      score.push([rounding, packetCost]);
    }
    if (capacity > floor) {
      const excess = variable(capacity - floor);
      used.push([excess, -1]);
      score.push([excess, fractionalCost]);
    }
    constraint(used, ceiling);
  }
  for (const [u, terms] of limits) {
    constraint(terms, u.cost);
    stock.set(u.owner.id, stock.get(u.owner.id)! + u.cost);
  }
  if (!blind)
    for (const p of players) {
      constraint(given.get(p.id)!, p.given);
      constraint(received.get(p.id)!, p.received);
      constraint(self.get(p.id)!, stock.get(p.id)! - p.received);
    }
  const count = colUpper.length;
  if (count)
    model.passModel({
      numCols: count,
      numRows: rowUpper.length,
      colCost: new Float64Array(count),
      colLower: new Float64Array(count),
      colUpper,
      rowLower: new Float64Array(rowUpper.length).fill(-highs.infinity),
      rowUpper,
      matrix: {
        format: 'csr',
        numRows: rowUpper.length,
        numCols: count,
        starts,
        indices,
        values: coefficients,
      },
    });
  function run(terms: Sum, lock = false) {
    if (!terms.length) return 0;
    const { indices, values } = entries(terms);
    const selection = { kind: 'set' as const, indices };
    model.changeColsCost(selection, values);
    if (model.run().modelStatus !== highs.constants.modelStatus.optimal)
      throw Error('Supply optimization failed');
    const value = model.getObjectiveValue();
    model.changeColsCost(selection, values.fill(0));
    if (lock) model.addRow(-highs.infinity, value + 1e-7, entries(terms));
    return value;
  }
  const total = players.reduce((n, p) => n + p.given, 0);
  if (total !== players.reduce((n, p) => n + p.received, 0))
    throw Error('Unbalanced official supply totals');
  if (mode === 'coverage') return clean(total + run(external));
  const balanced = !blind && Math.abs(total + run(external, true)) < 1e-7;
  const consumption = units.reduce((n, u) => n + u.cost, 0);
  const untracked = clean(consumption + run(assigned, true));
  const candidates = [...flows.values()].filter(
    (f) =>
      blind ||
      (players.some((p) => p.id === f.from && p.given) &&
        players.some((p) => p.id === f.to && p.received)),
  );
  const bounds = new Map<(typeof candidates)[number], Interval>();
  if (typeof mode !== 'string') {
    for (const pair of candidates)
      bounds.set(pair, mode.get(pair.from + '>' + pair.to) ?? { min: 0, max: 0 });
  } else if (mode === 'bounds') {
    const donors = new Map(players.map((p) => [p.id, { left: p.given, count: 0 }]));
    const recipients = new Map(players.map((p) => [p.id, { left: p.received, count: 0 }]));
    const pending = candidates.map((pair) => {
      const source = donors.get(pair.from)!,
        sink = recipients.get(pair.to)!;
      source.count++;
      sink.count++;
      return { pair, source, sink };
    });
    const fixed = ({ source, sink }: (typeof pending)[number]) =>
      balanced && (source.count === 1 || sink.count === 1 || source.left === 0 || sink.left === 0);
    while (pending.length) {
      const index = pending.findIndex(fixed);
      const { pair, source, sink } = pending.splice(Math.max(0, index), 1)[0]!;
      const min = index >= 0 ? Math.min(source.left, sink.left) : run(pair.terms);
      const max = index >= 0 ? min : -run(pair.terms.map(([i, c]) => [i, -c]));
      bounds.set(pair, { min: clean(min), max: clean(max) });
      if (Math.abs(max - min) < 1e-7) {
        for (const side of [source, sink]) {
          side.left = Math.max(0, side.left - min);
          side.count--;
        }
      }
    }
  }
  const result = candidates
    .map((pair) => ({ ...pair, ...(bounds.get(pair) ?? { min: 0, max: Infinity }) }))
    .filter((pair) => pair.max > 0);
  if (score.length) {
    const { indices, values } = entries(score);
    model.changeColsCost({ kind: 'set', indices }, values);
  }
  if (count && model.run().modelStatus !== highs.constants.modelStatus.optimal)
    throw Error('Supply reconciliation failed');
  const values = count ? model.getSolution().colValue : new Float64Array();
  const residuals = new Map(
    players.map((p) => [
      p.id,
      {
        given: p.given - sum(given.get(p.id)!, values),
        received: p.received - sum(received.get(p.id)!, values),
      },
    ]),
  );
  const l1 = () =>
    [...residuals.values()].reduce((s, p) => s + Math.abs(p.given) + Math.abs(p.received), 0);
  const error = l1();
  const original = new Map([...residuals].map(([id, row]) => [id, { ...row }]));
  const usage = new Map<string, { owner: number; to: number; assigned: number; self: number }>();
  for (const { col, to, owner, shares } of mixed) {
    if (blind && values[col]! > 0) {
      const key = owner + '>' + to;
      const item = usage.get(key) ?? { owner, to, assigned: 0, self: 0 };
      item.assigned += values[col]!;
      item.self += values[col]! * (shares.get(to) ?? 0);
      usage.set(key, item);
    }
    for (const [from, fraction] of shares) {
      if (from === to) continue;
      residuals.get(from)!.given += values[col]! * fraction;
      residuals.get(to)!.received += values[col]! * fraction;
    }
    if (owner !== to) {
      residuals.get(owner)!.given -= values[col]!;
      residuals.get(to)!.received -= values[col]!;
    }
  }
  const unmatched = clean(total + sum(external, values));
  const pairs = result.map(({ terms, ...pair }) => ({
    ...pair,
    estimate: clean(sum(terms, values)),
  }));
  return {
    radius: scenario.radius,
    windowMs: scenario.windowMs,
    ammo: !!scenario.rates,
    total,
    consumption,
    unmatched,
    untracked,
    error: clean(error),
    ...(blind && {
      deviations: [...original].flatMap(([player, row]) => {
        const given = clean(-row.given),
          received = clean(-row.received);
        return given || received ? [{ player, given, received }] : [];
      }),
    }),
    ...(blind &&
      mixed.length > 0 && {
        ownerError: clean(l1()),
        paired: {
          usage: [...usage.values()].map((v) => ({
            ...v,
            assigned: clean(v.assigned),
            self: clean(v.self),
          })),
          changes: players.flatMap((p) =>
            (['given', 'received'] as const).flatMap((metric) => {
              const shares = clean(p[metric] - original.get(p.id)![metric]);
              const owner = clean(p[metric] - residuals.get(p.id)![metric]);
              return shares === owner
                ? []
                : [{ player: p.id, metric, actual: p[metric], shares, owner }];
            }),
          ),
        },
      }),
    pairs,
  };
}
function runModel(highs: Highs, evidence: Evidence, draws: Draw[], scenario: Scenario, mode: Mode) {
  const model = highs.createModel();
  try {
    model.options.set({ output_flag: false });
    return optimize(highs, model, evidence, draws, scenario, mode);
  } finally {
    model.dispose();
  }
}
export function solve(
  highs: Highs,
  evidence: Evidence,
  draws: Draw[],
  scenario: Scenario,
  blind = false,
) {
  function evaluate(mode: Exclude<Mode, 'coverage'>) {
    const result = runModel(highs, evidence, draws, scenario, mode);
    if (typeof result === 'number') throw Error('Missing supply attribution');
    return result;
  }
  if (blind) return evaluate('blind');
  const limits = evaluate('bounds');
  if (limits.pairs.every((pair) => pair.min === pair.max)) return limits;
  return evaluate(
    new Map(limits.pairs.map(({ from, to, min, max }) => [from + '>' + to, { min, max }])),
  );
}
export function unmatchedSupply(
  highs: Highs,
  evidence: Evidence,
  draws: Draw[],
  scenario: Scenario,
) {
  const gap = runModel(highs, evidence, draws, scenario, 'coverage');
  if (typeof gap !== 'number') throw Error('Missing supply coverage');
  return gap;
}
