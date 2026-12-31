import type { DiagramData, MatchPlayer, NetCapture, SupplyLink } from '@ba/contracts';
import { reduceCrossings } from '@ba/shared';

export function teamFlow(
  flow: DiagramData,
  team: number,
  captures: readonly NetCapture[],
  roster: readonly MatchPlayer[],
  showSelf: boolean,
) {
  const players = new Map(
    flow.inputs.map((p) => [p.id, { ...p, team, lost: 0, taken: 0, self: 0 }]),
  );
  const left = [...flow.left];
  const right = [...flow.right];
  const own: SupplyLink[] = [];
  let selfTotal: number | null = 0;
  for (const p of players.values()) {
    const consumed =
      p.consumed ?? roster.find((player) => Number(player.id) === p.id)?.supplyPoints;
    if (consumed == null || !Number.isFinite(consumed) || consumed < p.received) {
      selfTotal = null;
      continue;
    }
    const self = consumed - p.received;
    if (selfTotal !== null) selfTotal += self;
    if (!self || !showSelf) continue;
    p.self = self;
    if (!left.includes(p.id)) left.push(p.id);
    if (!right.includes(p.id)) right.push(p.id);
    own.push({ from: p.id, to: p.id, estimate: self, min: self, max: self });
  }
  const transfers = new Map<string, SupplyLink & { events: NetCapture[] }>();
  function participant(id: number, side: number) {
    const p = players.get(id) ?? {
      id,
      team: side,
      given: 0,
      received: 0,
      lost: 0,
      taken: 0,
      self: 0,
    };
    players.set(id, p);
    return p;
  }
  for (const event of captures) {
    if (event.score <= 0) continue;
    const from = event.from ?? -1 - event.team;
    const to = event.to;
    participant(from, 1 - event.team).lost += event.score;
    participant(to, event.team).taken += event.score;
    if (!left.includes(from)) left.push(from);
    if (!right.includes(to)) right.push(to);
    const key = from + '>' + to;
    const edge = transfers.get(key);
    if (edge) {
      edge.estimate += event.score;
      edge.min = edge.max = edge.estimate;
      edge.events.push(event);
    } else {
      transfers.set(key, {
        from,
        to,
        estimate: event.score,
        min: event.score,
        max: event.score,
        events: [event],
      });
    }
  }
  const links = [...own, ...flow.links, ...transfers.values()];
  if (own.length || transfers.size) reduceCrossings(left, right, links);
  const volume = (id: number, out: boolean) => {
    const p = players.get(id)!;
    return p.self + (out ? p.given + p.lost : p.received + p.taken);
  };
  return {
    players,
    left,
    right,
    links,
    team,
    volume,
    selfTotal,
    hasSelf: own.length > 0,
    hasCaptures: transfers.size > 0,
  };
}
