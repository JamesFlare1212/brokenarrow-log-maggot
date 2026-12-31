import { clamp, within, type Death, type TimeRange } from './model';

export type LossWindow = {
  key: string;
  start: number;
  end: number;
  player: string;
  team: number;
  value: number;
  events: Death[];
  column: number;
};

export function lossWindows(
  events: readonly Death[],
  range: TimeRange,
  maxColumns = 15,
  fixedStep = 0,
) {
  const span = Math.max(1, range.end - range.start);
  const target = span / Math.max(1, maxColumns);
  const step =
    fixedStep >= 1 && span / fixedStep <= 90
      ? fixedStep
      : ([
          1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 450, 600, 900, 1200, 1800, 3600,
          7200, 14400,
        ].find((n) => n >= target) ?? Math.ceil(target));
  const count = Math.ceil(span / step);
  function row(id: string, player: string, team: number) {
    return {
      id,
      player,
      team,
      total: 0,
      cells: Array.from({ length: count }, (_, column): LossWindow => {
        const start = range.start + column * step;
        return {
          key: id + ':' + start + ':' + step,
          start,
          end: Math.min(start + step, range.end),
          column,
          player,
          team,
          value: 0,
          events: [],
        };
      }),
    };
  }
  const totals = row('*', '', -1);
  const players = new Map<string, ReturnType<typeof row>>();
  for (const event of events) {
    if (!within(range, event.second)) continue;
    const { playerId, player, team, cost } = event.victim;
    const entry = players.get(playerId) ?? row(playerId, player, team);
    players.set(playerId, entry);
    const col = clamp(Math.ceil((event.second - range.start) / step) - 1, 0, count - 1);
    for (const r of [totals, entry]) {
      r.total += cost;
      const cell = r.cells[col]!;
      cell.value += cost;
      cell.events.push(event);
    }
  }
  const rows = Array.from(players.values()).sort((a, b) => a.team - b.team || b.total - a.total);
  const peak = totals.cells.reduce((a, b) =>
    b.value > a.value || (!a.events.length && b.events.length) ? b : a,
  );
  const playerPeak = Math.max(0, ...rows.flatMap((r) => r.cells.map((c) => c.value)));
  return { rows, totals, peak, playerPeak, step, count };
}
