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
export function combineTrades(trades: Trade[]): Trade {
  if (trades.length === 1) return trades[0]!;
  const total = empty();
  for (const trade of trades) {
    total.destroyed += trade.destroyed;
    total.lost += trade.lost;
    total.kills += trade.kills;
    total.losses += trade.losses;
    total.events.push(...trade.events);
  }
  total.net = total.destroyed - total.lost;
  total.events.sort((a, b) => a.second - b.second);
  return total;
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
