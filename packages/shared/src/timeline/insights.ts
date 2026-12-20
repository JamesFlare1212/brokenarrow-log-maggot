import type { TimelineDeath, TimelineMoment, TimelinePoint, TimelineSortie } from '@ba/contracts';

export function buildSeries(sorties: TimelineSortie[], duration: number) {
  const last = Math.ceil(duration);
  const deltas = [new Float64Array(last + 1), new Float64Array(last + 1)];
  const losses = [new Float64Array(last + 1), new Float64Array(last + 1)];
  for (const unit of sorties) {
    if (unit.refunded && unit.returnedAt === null) continue;
    const delta = deltas[unit.team]!;
    delta[Math.ceil(unit.spawn)]! += unit.cost;
    const exit = unit.death ?? unit.returnedAt;
    if (exit !== null) delta[Math.ceil(exit)]! -= unit.cost;
    if (unit.death !== null) losses[unit.team]![Math.ceil(unit.death)]! += unit.cost;
  }
  const frames: TimelinePoint[] = [];
  const points: TimelinePoint[] = [];
  let alpha = 0,
    bravo = 0,
    alphaLoss = 0,
    bravoLoss = 0;
  for (let i = 0; i <= last; i++) {
    const second = Math.min(i, duration);
    alpha += deltas[0]![i]!;
    bravo += deltas[1]![i]!;
    alphaLoss += losses[0]![i]!;
    bravoLoss += losses[1]![i]!;
    const prior = frames[Math.floor(second - 60)];
    const frame = {
      second,
      alpha,
      bravo,
      difference: alpha - bravo,
      alphaChange: alpha - (prior?.alpha ?? 0),
      bravoChange: bravo - (prior?.bravo ?? 0),
      alphaLoss: losses[0]![i]!,
      bravoLoss: losses[1]![i]!,
    };
    frames.push(frame);
    if (i % 60 === 0 || i === last) {
      const previous = points.at(-1);
      points.push({
        ...frame,
        alphaLoss,
        bravoLoss,
        alphaChange: alpha - (previous?.alpha ?? 0),
        bravoChange: bravo - (previous?.bravo ?? 0),
      });
      alphaLoss = bravoLoss = 0;
    }
  }
  return { frames, points };
}

type Kill = { second: number; unit: TimelineSortie; cost: number };

function strongestWindow(events: Kill[], width: number, minCount: number) {
  let start = 0,
    value = 0,
    best = 0,
    first = 0,
    last = 0;
  for (const [end, event] of events.entries()) {
    value += event.cost;
    while (event.second - events[start]!.second > width) value -= events[start++]!.cost;
    if (end - start + 1 >= minCount && value > best) {
      best = value;
      first = start;
      last = end + 1;
    }
  }
  return best ? { events: events.slice(first, last), value: best } : null;
}

function turningPoints(frames: TimelinePoint[]) {
  const candidates: TimelineMoment[] = [];
  const width = 90,
    hold = 30;
  for (let i = width + 30; i + hold < frames.length; i++) {
    const before = frames[i - width]!.difference,
      after = frames[i]!.difference;
    if (
      before * after >= 0 ||
      Math.min(Math.abs(before), Math.abs(after)) < 100 ||
      Math.abs(after - before) < 500
    )
      continue;
    if (frames[i + hold]!.difference * after <= 0) continue;
    const team = after > 0 ? 0 : 1;
    candidates.push({
      id: `turn:${i}`,
      kind: 'turn',
      eventType: 'turning-point',
      team,
      playerId: null,
      player: team === 0 ? 'Alpha' : 'Bravo',
      start: i - width,
      end: i,
      value: Math.abs(after - before),
      from: before,
      to: after,
      unit: '',
      sorties: [],
      weight: Math.abs(after - before),
    });
  }
  const chosen: TimelineMoment[] = [];
  for (const candidate of candidates.sort((a, b) => b.weight - a.weight)) {
    if (chosen.every((other) => Math.abs(candidate.end - other.end) >= 120)) chosen.push(candidate);
    if (chosen.length === 3) break;
  }
  return chosen;
}

export function buildMoments(
  sorties: TimelineSortie[],
  deaths: TimelineDeath[],
  frames: TimelinePoint[],
) {
  const moments = turningPoints(frames);
  const units = new Map(sorties.map((unit) => [unit.id, unit]));
  const streaks = new Map<string, Kill[]>();
  const losses: [Kill[], Kill[]] = [[], []];
  for (const death of deaths) {
    const victim = units.get(death.victimId)!;
    losses[victim.team]!.push({ second: death.second, unit: victim, cost: victim.cost });
    const killer = death.killerId && units.get(death.killerId);
    if (!killer || death.friendly) continue;
    const records = streaks.get(killer.playerId) ?? [];
    records.push({ second: death.second, unit: killer, cost: victim.cost });
    streaks.set(killer.playerId, records);
  }
  for (const [team, events] of losses.entries()) {
    const peak = strongestWindow(events, 60, 1);
    if (!peak) continue;
    moments.push({
      id: `loss:${team}`,
      kind: 'loss',
      eventType: 'loss-burst',
      team,
      playerId: null,
      player: team === 0 ? 'Alpha' : 'Bravo',
      start: peak.events[0]!.second,
      end: peak.events.at(-1)!.second,
      value: peak.value,
      unit: '',
      sorties: peak.events.map((e) => e.unit),
      weight: peak.value,
    });
  }
  for (const [playerId, events] of streaks) {
    const burst = strongestWindow(events, 60, 3);
    if (!burst) continue;
    const best = burst.events[0]!.unit;
    moments.push({
      id: `kills:${playerId}`,
      kind: 'highlight',
      eventType: 'kill-streak',
      playerId,
      player: best.player,
      team: best.team,
      unit: best.unit,
      start: burst.events[0]!.second,
      end: burst.events.at(-1)!.second,
      value: burst.value,
      sorties: burst.events.map((e) => e.unit),
      weight: burst.value,
    });
  }
  for (const side of [0, 1]) {
    const best = sorties
      .filter((unit) => unit.team === side && unit.cost > 0 && unit.killValue > unit.cost)
      .sort((a, b) => b.killValue / b.cost - a.killValue / a.cost || b.killValue - a.killValue)[0];
    if (!best) continue;
    const events = deaths.filter((e) => e.killerId === best.id && !e.friendly);
    moments.push({
      id: `trade:${best.id}`,
      kind: 'highlight',
      eventType: 'best-trade',
      playerId: best.playerId,
      player: best.player,
      team: side,
      unit: best.unit,
      start: events[0]!.second,
      end: events.at(-1)!.second,
      value: best.killValue,
      sorties: [best],
      weight: best.killValue / best.cost,
    });
  }
  return moments.sort((a, b) => a.start - b.start);
}
