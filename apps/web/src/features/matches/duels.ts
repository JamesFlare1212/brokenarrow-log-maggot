import type { Death } from '../timeline/model';
export type Trade = {
  destroyed: number;
  lost: number;
  kills: number;
  losses: number;
  net: number;
  events: Death[];
};
function empty(): Trade {
  return { destroyed: 0, lost: 0, kills: 0, losses: 0, net: 0, events: [] };
}
export function indexDuels(events: Death[]) {
  const pairs = new Map<string, Trade>();
  const row = (a: string, b: string) => {
    const key = a + ':' + b;
    let trade = pairs.get(key);
    if (!trade) {
      trade = empty();
      pairs.set(key, trade);
    }
    return trade;
  };
  for (const e of events) {
    if (!e.killer || e.friendly || e.killer.team === e.victim.team) continue;
    const a = e.killer.playerId,
      b = e.victim.playerId;
    const forward = row(a, b),
      reverse = row(b, a);
    forward.destroyed += e.victim.cost;
    forward.net += e.victim.cost;
    forward.kills++;
    forward.events.push(e);
    reverse.lost += e.victim.cost;
    reverse.net -= e.victim.cost;
    reverse.losses++;
    reverse.events.push(e);
  }
  return row;
}
