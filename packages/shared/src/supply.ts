import type { NetCapture, SupplyLink, SupplyReport } from '@ba/contracts';

export function reduceCrossings(
  left: number[],
  right: number[],
  links: readonly { from: number; to: number; estimate: number }[],
) {
  const crossings = () =>
    links.reduce(
      (weight, a) =>
        weight +
        links.reduce(
          (sum, b) =>
            sum +
            (left.indexOf(a.from) < left.indexOf(b.from) &&
            right.indexOf(a.to) > right.indexOf(b.to)
              ? Math.sqrt(a.estimate * b.estimate)
              : 0),
          0,
        ),
      0,
    );
  let best = crossings();
  for (let pass = 0; pass < 4; pass++) {
    for (const axis of [right, left]) {
      for (let i = 0; i < axis.length; i++)
        for (let j = i + 1; j < axis.length; j++) {
          const swap = () => {
            [axis[i], axis[j]] = [axis[j]!, axis[i]!];
          };
          swap();
          const score = crossings();
          if (score < best) best = score;
          else swap();
        }
    }
  }
}

type Account = { id: number; team: number; given: number; received: number; consumed: number };
type Stock = {
  netCaptures: Omit<NetCapture, 'team'>[];
  explosionCost: { player: number; amount: number }[];
};
export function buildSupplyReport(
  version: string,
  players: Account[],
  stock: Stock,
  shares: SupplyLink[],
  control?: SupplyLink[],
  preferController = false,
): SupplyReport {
  const captures = stock.netCaptures.map((c) => {
    const winner = players.find((p) => p.id === c.to);
    if (
      !winner ||
      !(c.score > 0) ||
      (c.from !== null && !players.some((p) => p.id === c.from && p.team !== winner.team))
    )
      throw Error('Invalid capture in supply report');
    return { ...c, team: winner.team };
  });
  function byTeam(pairs: SupplyLink[], team: number) {
    const roster = players.filter((p) => p.team === team);
    const has = (id: number) => roster.some((p) => p.id === id);
    const links = pairs
      .filter((p) => has(p.from) && has(p.to))
      .map(({ from, to, estimate, min, max }) => ({ from, to, estimate, min, max }));
    const inputs = roster.map(({ id, given, received, consumed }) => ({
      id,
      given,
      received,
      consumed,
    }));
    const order = (key: 'given' | 'received') =>
      inputs
        .filter((p) => p[key] > 0)
        .sort((a, b) => b[key] - a[key])
        .map((p) => p.id);
    const left = order('given'),
      right = order('received');
    reduceCrossings(left, right, links);
    return {
      inputs,
      left,
      right,
      links,
      cost: stock.explosionCost.filter((p) => has(p.player)).reduce((s, p) => s + p.amount, 0),
      captured: captures.reduce((s, e) => s + (e.team === team ? 0 : e.score), 0),
    };
  }
  const teams = [0, 1].map((team) => {
    const base = byTeam(shares, team);
    if (!control) return base;
    const controller = byTeam(control, team);
    return JSON.stringify(controller.links) === JSON.stringify(base.links)
      ? base
      : { ...base, controller, preferController };
  });

  return { version, teams, captures };
}
