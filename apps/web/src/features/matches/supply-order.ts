import type { DiagramData, NetCapture, SupplyLink } from '@ba/contracts';
import { reduceCrossings } from '@ba/shared';

export function teamFlow(flow: DiagramData, team: number, captures: readonly NetCapture[]) {
  const players = new Map(flow.inputs.map((p) => [p.id, { ...p, team, lost: 0, taken: 0 }]));
  const left = [...flow.left];
  const right = [...flow.right];
  const transfers = new Map<string, SupplyLink & { events: NetCapture[] }>();
  function participant(id: number, side: number) {
    const p = players.get(id) ?? { id, team: side, given: 0, received: 0, lost: 0, taken: 0 };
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
  const links = [...flow.links, ...transfers.values()];
  if (transfers.size) reduceCrossings(left, right, links);
  return { players, left, right, links, team, hasCaptures: transfers.size > 0 };
}
