import type { Draw } from './inventory.ts';
import type { Change } from './replay.ts';

export function mixedPiles(draws: Draw[], changes: Change[]) {
  const ids = new Set(draws.filter((d) => d.shares.size > 1).map((d) => d.id));
  if (!ids.size) return;
  const balances = new Map<number, number>();
  const layers = new Map<
    number,
    { first: number; last: number; before: number; added: number; used: number }
  >();
  const portions = new Map<Draw, { first: number; last: number; fifo: number; lifo: number }>();
  const owner = new Map<number, number>();
  const key = (d: Draw | Change) => [d.id, d.time, d.amount].join('/');
  const active = new Map<string, Draw>();
  for (const d of draws) {
    if (d.shares.size < 2) continue;
    if (active.has(key(d))) return;
    active.set(key(d), d);
  }
  for (const c of changes) {
    if (!ids.has(c.id)) continue;
    const level = balances.get(c.id) ?? 0;
    if (c.kind === 'capture') return;
    if (c.kind === 'deposit') {
      if (!level) owner.set(c.id, c.owner.id);
      if (level > 0) {
        if (layers.has(c.id) || owner.get(c.id) !== c.owner.id) return;
        const draw = draws.find((d) => d.id === c.id && d.time >= c.time && d.shares.size === 2);
        const last = draw && [...draw.shares.keys()].find((id) => id !== c.owner.id);
        if (
          !draw ||
          last === undefined ||
          Math.abs(draw.shares.get(last)! * (level + c.amount) - c.amount) > 0.01
        )
          return;
        layers.set(c.id, { first: c.owner.id, last, before: level, added: c.amount, used: 0 });
      }
      balances.set(c.id, level + c.amount);
      continue;
    }
    balances.set(c.id, Math.max(0, level - c.amount));
    const layer = layers.get(c.id);
    if (!layer || c.kind !== 'draw') continue;
    const d = active.get(key(c));
    if (d) {
      if (portions.has(d) || d.pileOwner !== layer.first || d.shares.size !== 2) return;
      const left = (n: number) => Math.max(0, Math.min(1, (n - layer.used) / c.amount));
      portions.set(d, {
        first: layer.first,
        last: layer.last,
        fifo: left(layer.before),
        lifo: 1 - left(layer.added),
      });
    }
    layer.used += c.amount;
  }
  if (draws.some((d) => d.shares.size > 1 && !portions.has(d))) return;
  function allocate(rule: 'fifo' | 'lifo' | 'last' | 'first') {
    return draws.map((d) => {
      const p = portions.get(d);
      if (!p) return d;
      const fraction = rule === 'first' ? 1 : rule === 'last' ? 0 : p[rule];
      const shares = new Map<number, number>();
      if (fraction > 0) shares.set(p.first, fraction);
      if (fraction < 1) shares.set(p.last, 1 - fraction);
      return { ...d, shares };
    });
  }
  return {
    first: allocate('first'),
    fifo: allocate('fifo'),
    lifo: allocate('lifo'),
    last: allocate('last'),
  };
}
