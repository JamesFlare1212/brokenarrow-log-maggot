import type { TimelineData, TimelineDeath, TimelinePoint, TimelineSortie } from '@ba/contracts';

export type View = 'overview' | 'life' | 'scatter' | 'settlement' | 'map';
export type ReplayTarget = number | { unitId: string; view: View };
export type TimeRange = { start: number; end: number; openStart?: boolean };
export type Unit = TimelineSortie;
export type Death = TimelineDeath & { victim: Unit; killer: Unit | null };
export type Side = 'both' | '0' | '1';
export type UnitFilter = { side: Side; player: string; search: string };
export const noFilter: UnitFilter = { side: 'both', player: '', search: '' };
export const teamName = (team: number) => (team === 0 ? 'Alpha' : 'Bravo');
export const teamText = (team: number) => (team === 0 ? 'text-alpha' : 'text-bravo');
export const teamBackground = (team: number) => (team === 0 ? 'bg-alpha' : 'bg-bravo');
export const ink = (team: number) => (team === 0 ? 'var(--alpha)' : 'var(--bravo)');
export const clock = (second: number) => {
  const s = Math.max(0, Math.floor(second));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export const fmt = (n: number) => integer.format(n);
export const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n);
export const roi = (unit: Unit) =>
  unit.cost > 0 ? (unit.killValue / unit.cost).toFixed(1) + '×' : '—';
export const within = (range: TimeRange, time: number) =>
  (range.openStart ? time > range.start : time >= range.start) && time <= range.end;
export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));
export const unitEnd = (unit: Unit, duration: number) =>
  unit.death ?? unit.returnedAt ?? (unit.refunded ? null : duration);
export const unitState = (unit: Unit) =>
  unit.refunded ? 'returned' : unit.death !== null ? 'lost' : 'alive';
export const frameAt = (frames: TimelinePoint[], second: number) =>
  frames[clamp(Math.floor(second), 0, frames.length - 1)]!;
export function timeTicks(range: TimeRange, width: number) {
  const span = range.end - range.start;
  const step =
    [1, 2, 5, 10, 15, 30, 60, 120, 180, 300, 600, 900, 1200, 1800, 3600, 7200, 14400].find(
      (s) => span / s <= Math.max(2, width / 88),
    ) ?? 21600;
  const ticks = [range.start];
  for (let i = Math.ceil(range.start / step) * step; i < range.end; i += step)
    if ((Math.min(i - range.start, range.end - i) * width) / span > 54) ticks.push(i);
  if (range.end > range.start) ticks.push(range.end);
  return ticks;
}
export function axis(max: number, count = 5) {
  const step = Math.max(1, max / count);
  const scale = 10 ** Math.floor(Math.log10(step));
  const multiple = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * scale >= step) ?? 10;
  const interval = Math.ceil(multiple * scale);
  const ticks = Array.from(
    { length: Math.ceil(Math.max(1, max) / interval) + 1 },
    (_, i) => i * interval,
  );
  return { ticks, top: ticks.at(-1)! };
}

export function indexReplay(data: TimelineData) {
  const units = new Map(data.sorties.map((unit) => [unit.id, unit]));
  const kills = new Map<string, Death[]>(),
    losses = new Map<string, Death>();
  const events: Death[] = [];
  for (const raw of data.replayDeaths) {
    const victim = units.get(raw.victimId);
    if (!victim) continue;
    const killer = raw.killerId ? (units.get(raw.killerId) ?? null) : null;
    const event = { ...raw, victim, killer };
    events.push(event);
    losses.set(victim.id, event);
    if (!killer) continue;
    const rows = kills.get(killer.id) ?? [];
    rows.push(event);
    kills.set(killer.id, rows);
  }
  return { units, events, kills, losses };
}

export function matchesFilter(unit: Unit, filter: UnitFilter) {
  const q = filter.search.trim().toLocaleLowerCase();
  return (
    (filter.side === 'both' || String(unit.team) === filter.side) &&
    (!filter.player || filter.player === unit.playerId) &&
    (!q ||
      [unit.unit, unit.baseName ?? '', unit.player, unit.netId, unit.unitId].some((value) =>
        value.toLocaleLowerCase().includes(q),
      ))
  );
}

export function intervalUnit(unit: Unit, range: TimeRange, kills: Death[]) {
  const active = kills.filter((e) => within(range, e.second));
  const hostile = active.filter((e) => !e.friendly);
  return {
    ...unit,
    kills: hostile.length,
    killValue: hostile.reduce((sum, e) => sum + e.victim.cost, 0),
    friendlyKills: active.length - hostile.length,
  };
}

export function scopedUnits(
  data: TimelineData,
  filter: UnitFilter,
  range: TimeRange,
  index: ReturnType<typeof indexReplay>,
) {
  const full = !range.openStart && range.start === 0 && range.end === data.duration;
  const units: Unit[] = [];
  for (const unit of data.sorties) {
    if (!matchesFilter(unit, filter)) continue;
    if (full) {
      units.push(unit);
      continue;
    }
    const events = (index.kills.get(unit.id) ?? []).filter((e) => within(range, e.second));
    const end = unitEnd(unit, data.duration);
    if (
      !events.length &&
      (unit.spawn > range.end ||
        (end ?? unit.spawn) < range.start ||
        (range.openStart && (end ?? unit.spawn) === range.start))
    )
      continue;
    units.push(intervalUnit(unit, range, events));
  }
  return units;
}

export type TradeMetric = 'kills' | 'net';
export function lostInRange(unit: Unit, range?: TimeRange) {
  return unit.death !== null && (!range || within(range, unit.death));
}
export function tradeValue(unit: Unit, metric: TradeMetric, range?: TimeRange) {
  return unit.killValue - (metric === 'net' && lostInRange(unit, range) ? unit.cost : 0);
}
export function tradeRatio(point: TradePoint) {
  return point.cost > 0 ? (point.value / point.cost).toFixed(1) + '×' : '—';
}
export interface TradePoint {
  key: string;
  cost: number;
  value: number;
  units: Unit[];
  frontier: boolean;
}
export function showInTrade(unit: Unit, range?: TimeRange) {
  return unit.kills > 0 || lostInRange(unit, range);
}

export function tradePoints(units: Unit[], metric: TradeMetric = 'kills', range?: TimeRange) {
  const groups = new Map<string, TradePoint>();
  for (const unit of units) {
    if (!showInTrade(unit, range)) continue;
    const value = tradeValue(unit, metric, range);
    const key = unit.cost + ':' + value;
    const group = groups.get(key) ?? { key, cost: unit.cost, value, units: [], frontier: false };
    group.units.push(unit);
    groups.set(key, group);
  }
  const points = [...groups.values()].sort((a, b) => a.cost - b.cost || b.value - a.value);
  let best = -Infinity;
  for (const point of points) {
    point.frontier = point.value > best;
    best = Math.max(best, point.value);
  }
  return points;
}
export function valueFlow(sorties: Unit[], period: TimeRange, side: number) {
  const rows = [0, 1].map((team) => {
    const row = { team, deploy: 0, loss: 0, refund: 0 };
    for (const unit of sorties) {
      if (unit.team !== team || (unit.refunded && unit.returnedAt === null)) continue;
      if (within(period, unit.spawn)) row.deploy += unit.cost;
      if (unit.death !== null && within(period, unit.death)) row.loss += unit.cost;
      if (unit.returnedAt !== null && within(period, unit.returnedAt)) row.refund += unit.cost;
    }
    return row;
  });
  const leader = rows[side]!,
    other = rows[1 - side]!;
  const factors = [
    { key: 'deploy', value: leader.deploy - other.deploy },
    { key: 'loss', value: other.loss - leader.loss },
    { key: 'refund', value: other.refund - leader.refund },
  ];
  const net = factors.reduce((total, item) => total + item.value, 0);
  const driver = [...factors].sort((a, b) => b.value - a.value)[0]!;
  return { rows, factors, net, driver };
}
export function clusterBounds(points: TradePoint[], only: boolean) {
  const candidates = only ? points.filter((p) => p.frontier) : points;
  const quantile = (values: number[]) =>
    values.sort((a, b) => a - b)[Math.floor(values.length * 0.65)] ?? 1;
  return {
    cost: quantile(candidates.map((p) => p.cost)),
    value: quantile(candidates.map((p) => Math.abs(p.value))),
  };
}
export const byValue = (a: Unit, b: Unit) =>
  b.killValue - a.killValue || b.kills - a.kills || a.cost - b.cost || a.spawn - b.spawn;
