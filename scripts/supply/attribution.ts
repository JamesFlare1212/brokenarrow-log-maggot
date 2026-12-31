import type { Highs } from 'highs';
import { solve, type Scenario } from './solver.ts';
import type { Evidence } from './replay.ts';
import type { Draw } from './inventory.ts';
export const reference = { radius: 100, windowMs: 1200 };
export const checks = [
  reference,
  ...[75, 90, 125, 150].map((radius) => ({ ...reference, radius })),
  ...[500, 2600].map((windowMs) => ({ ...reference, windowMs })),
];

export function attributeSupply(
  highs: Highs,
  evidence: Evidence,
  draws: Draw[],
  scenarios: Scenario[],
  { rates, rules }: Pick<Scenario, 'rates' | 'rules'>,
  compare: boolean,
) {
  function attribution(input: Draw[]) {
    const runs = scenarios.map((s) => solve(highs, evidence, input, { ...s, rates, rules }));
    const keys = new Map<string, { from: number; to: number }>();
    for (const run of runs) for (const pair of run.pairs) keys.set(pair.from + '>' + pair.to, pair);
    const pairs = [...keys.values()].map(({ from, to }) => {
      const found = runs.map((r) => r.pairs.find((p) => p.from === from && p.to === to));
      const estimates = found.map((p) => p?.estimate ?? 0);
      return {
        from,
        to,
        estimate: estimates[0]!,
        min: Math.min(...found.map((p) => p?.min ?? 0)),
        max: Math.max(...found.map((p) => p?.max ?? 0)),
        spread: Number((Math.max(...estimates) - Math.min(...estimates)).toFixed(4)),
      };
    });

    return { pairs, runs };
  }
  const shares = attribution(draws);
  const control =
    (compare || shares.runs[0]!.unmatched > 0) && draws.some((d) => d.shares.size > 1)
      ? attribution(
          draws.map((d) => (d.shares.size > 1 ? { ...d, shares: new Map([[d.pileOwner, 1]]) } : d)),
        )
      : undefined;
  const preferControl = control && control.runs[0]!.unmatched < shares.runs[0]!.unmatched;
  const { pairs, runs } = preferControl ? control! : shares;

  return { shares, control, preferControl, pairs, runs };
}
