import { describe, expect, it } from 'vitest';
import {
  indexReplay,
  scopedUnits,
  noFilter,
  tradePoints,
  tradeValue,
  tradeRatio,
} from '../apps/web/src/features/timeline/model';
import {
  valueScale,
  netScale,
  magnitude,
  legendValue,
  heatContrast,
} from '../apps/web/src/features/timeline/scales';
import { recordedReplay } from './timeline-fixture';

const { data } = recordedReplay();
const index = indexReplay(data);

describe('loss-adjusted returns in the official replay', () => {
  it('reconciles zero, negative and positive deployments without collapsing their identities', () => {
    const kills = tradePoints(data.sorties);
    const net = tradePoints(data.sorties, 'net');
    for (const groups of [kills, net]) {
      expect(groups.flatMap((p) => p.units.map((u) => u.id)).sort()).toEqual(
        data.sorties
          .filter((u) => u.kills > 0 || u.death !== null)
          .map((u) => u.id)
          .sort(),
      );
      for (const point of groups) {
        const dominated = groups.some(
          (p) => p !== point && p.cost <= point.cost && p.value >= point.value,
        );
        expect(point.frontier).toBe(!dominated);
      }
    }
    expect(kills.flatMap((p) => p.units)).toHaveLength(483);
    const destroyed = kills.filter((p) => p.value === 0).flatMap((p) => p.units);
    expect(destroyed).toHaveLength(266);
    expect(destroyed.every((u) => u.death !== null && u.kills === 0)).toBe(true);
    expect(
      [-1, 0, 1].map(
        (sign) => net.filter((p) => Math.sign(p.value) === sign).flatMap((p) => p.units).length,
      ),
    ).toEqual([327, 2, 154]);
    const neutral = net.filter((p) => p.value === 0).flatMap((p) => p.units);
    expect(neutral.filter((u) => u.refunded)).toHaveLength(0);
    expect(neutral.filter((u) => !u.refunded && u.death === null)).toHaveLength(0);
    expect(
      neutral
        .filter((u) => u.death !== null)
        .map((u) => u.id)
        .sort(),
    ).toEqual(['115648:173444', '451691:174129']);
    expect(net.reduce((sum, p) => sum + p.units.length * p.value, 0)).toBe(0);
    expect(tradeRatio(net.find((p) => p.key === '120:-65')!)).toBe('-0.5×');
  });
  it('retains enemy kills and own losses, excluding idle survivors and uneventful refunds', () => {
    const oil = recordedReplay('10006836').data;
    const mig = oil.sorties.find((u) => u.netId === '132862')!;
    const car = oil.sorties.find((u) => u.netId === '132331')!;
    expect(mig).toMatchObject({
      unit: 'MiG-31K (S)',
      cost: 1500,
      refunded: true,
      kills: 0,
      death: null,
    });
    expect(car).toMatchObject({ unit: 'Humvee', cost: 20, refunded: false, kills: 0, death: 1627 });
    const survivor = oil.sorties.find((u) => u.netId === '133107')!;
    expect(survivor).toMatchObject({ refunded: false, kills: 0, death: null });
    for (const metric of ['kills', 'net'] as const) {
      const groups = tradePoints(oil.sorties, metric);
      const plotted = groups.flatMap((p) => p.units);
      expect(plotted).toHaveLength(450);
      expect(plotted).not.toContain(mig);
      expect(plotted).toContain(car);
      expect(groups.find((p) => p.units.includes(car))?.value).toBe(metric === 'net' ? -20 : 0);
      expect(plotted.filter((u) => u.kills === 0 && u.death !== null)).toHaveLength(237);
      expect(plotted).not.toContain(survivor);
      expect(plotted.filter((u) => u.refunded)).toHaveLength(11);
      expect(Math.max(...plotted.map((u) => u.cost))).toBe(500);
      expect(Math.min(...plotted.map((u) => u.cost))).toBe(20);
      const lost = oil.sorties.find((u) => u.death !== null && !u.kills)!;
      expect(plotted).toContain(lost);
      const scorer = plotted.find((u) => u.refunded)!;
      const quiet = { ...scorer, kills: 0, killValue: 0 };
      expect(tradePoints([quiet, car, mig, lost], metric, { start: 0, end: 1 })).toEqual([]);
      expect(tradePoints([{ ...mig, kills: 1, killValue: 0 }], metric)).toHaveLength(1);
      const scoped = scopedUnits(oil, noFilter, { start: 0, end: 900 }, indexReplay(oil));
      const early = tradePoints(scoped, metric, { start: 0, end: 900 });
      expect(early.flatMap((p) => p.units.map((u) => u.id)).sort()).toEqual(
        scoped
          .filter((u) => u.kills > 0 || (u.death !== null && u.death <= 900))
          .map((u) => u.id)
          .sort(),
      );
    }
    expect(oil.sorties).toHaveLength(686);
  });

  it('charges the victim when destroyed, exactly once at a phase boundary', () => {
    const victim = index.units.get('8863:173424')!;
    expect(victim).toMatchObject({ death: 256, cost: 65, killValue: 0 });
    expect(tradeValue(victim, 'kills')).toBe(0);
    expect(tradeValue(victim, 'net', { start: 0, end: 255 })).toBe(0);
    expect(tradeValue(victim, 'net', { start: 0, end: 256 })).toBe(-65);
    expect(tradeValue(victim, 'net', { start: 256, end: 800, openStart: true })).toBe(0);
    for (const metric of ['kills', 'net'] as const) {
      expect(tradePoints([victim], metric, { start: 0, end: 255 })).toHaveLength(0);
      expect(tradePoints([victim], metric, { start: 0, end: 256 })).toHaveLength(1);
      expect(tradePoints([victim], metric, { start: 256, end: 800, openStart: true })).toHaveLength(
        0,
      );
    }
    const totals = new Map<string, number>();
    for (const range of [
      { start: 0, end: 256 },
      { start: 256, end: 900, openStart: true },
      { start: 900, end: data.duration, openStart: true },
    ]) {
      for (const unit of scopedUnits(data, noFilter, range, index))
        totals.set(unit.id, (totals.get(unit.id) ?? 0) + tradeValue(unit, 'net', range));
    }
    for (const unit of data.sorties) {
      const expected = unit.killValue - (unit.death === null ? 0 : unit.cost);
      expect(totals.get(unit.id)).toBe(expected);
    }
  });
  it('keeps friendly fire out of gains but records the loss for its victim', () => {
    const legacy = recordedReplay('10006426').data;
    const { victim, killer } = indexReplay(legacy).events.find((e) => e.friendly)!;
    expect(tradeValue(victim, 'net')).toBe(victim.killValue - victim.cost);
    const expected = indexReplay(legacy)
      .events.filter((e) => e.killerId === killer!.id && !e.friendly)
      .reduce((sum, e) => sum + e.victim.cost, 0);
    expect(tradeValue(killer!, 'kills')).toBe(expected);
  });
});

describe('chart scales', () => {
  it.each(['linear', 'log'] as const)(
    'keeps a continuous %s scale across an isolated result and an extreme loss',
    (mode) => {
      const costs = [50, 100, 500, 25000];
      const x = valueScale(costs, mode, 650, { fitEnd: true });
      expect(x.ticks.at(-1)).toBe(25000);
      expect(x.ratio(25000)).toBe(1);
      const share = (x.ratio(500) - x.ratio(50)) / (x.ratio(25000) - x.ratio(50));
      expect(share).toBeCloseTo(mode === 'linear' ? 450 / 24950 : Math.log(10) / Math.log(500), 10);

      const y = netScale([-100000, -100, -50, 0, 30, 60, 90, 130, 310], mode, 280);
      const lossShare = (y.ratio(0) - y.ratio(-100)) / (y.ratio(0) - y.ratio(-100000));
      expect(lossShare).toBeCloseTo(mode === 'linear' ? 0.001 : Math.log(3) / Math.log(2001), 10);
      expect(y.ticks).toContain(0);
      for (const tick of y.ticks.filter((n) => n !== 0))
        expect(Math.abs(y.ratio(tick) - y.ratio(0)) * 280).toBeGreaterThanOrEqual(18);
      expect(y.ratio(-100000)).toBeGreaterThanOrEqual(0);
      expect(y.ratio(310)).toBeGreaterThan(y.ratio(0));
    },
  );
  it('uses ratios for positive values with a separate origin, preserving missing and all-zero cases', () => {
    const axis = valueScale([0, 10, 100, 1000], 'log', 320);
    expect(axis.zeroRail).toBe(true);
    expect(axis.ratio(0)).toBe(0);
    expect(axis.ratio(10)).toBeGreaterThan(0);
    expect(axis.ratio(100) - axis.ratio(10)).toBeCloseTo(axis.ratio(1000) - axis.ratio(100), 10);
    const linear = valueScale([0, 10, 100, 1000], 'linear', 320);
    expect(linear.ratio(100) / linear.ratio(10)).toBeCloseTo(10, 10);
    for (const values of [[], [0], [1], [0, 1], [NaN, Infinity, 1, 1], [65, 65]]) {
      const result = valueScale(values, 'log', 256);
      expect(result.ticks.every(Number.isSafeInteger)).toBe(true);
      expect(new Set(result.ticks).size).toBe(result.ticks.length);
      expect(result.ticks.map(result.ratio).every(Number.isFinite)).toBe(true);
    }
  });
  it.each(['linear', 'log'] as const)(
    'preserves signed order and a unique zero on %s axes',
    (mode) => {
      for (const values of [[-500, 0, 40, 100, 1950], [-40, -20], [150, 350], [0], [0, 0], [55]]) {
        const axis = netScale(values, mode, 350);
        expect(axis.ticks.filter((v) => v === 0)).toHaveLength(1);
        expect(axis.ticks.at(0)).toBeLessThanOrEqual(Math.min(...values));
        expect(axis.ticks.at(-1)).toBeGreaterThanOrEqual(Math.max(...values));
        for (const [i, value] of axis.ticks.entries()) {
          expect(axis.ratio(value)).toBeGreaterThanOrEqual(0);
          expect(axis.ratio(value)).toBeLessThanOrEqual(1);
          if (i > 0) expect(axis.ratio(value)).toBeGreaterThan(axis.ratio(axis.ticks[i - 1]!));
        }
      }
      const gap = valueScale([-3000, 4000], mode, 230, { signed: true, steps: 3 });
      expect(gap.ratio(0)).toBe(0.5);
      expect(gap.ratio(-150)).toBeCloseTo(1 - gap.ratio(150), 10);
      for (const value of [0, 1, 70, 3300, 4750])
        expect(legendValue(magnitude(value, 4750, mode), 4750, mode)).toBeCloseTo(value, 8);
      for (const n of [0, 1, 65, 385, 3893]) {
        const intensity = magnitude(n, 3893, mode, heatContrast);
        expect(legendValue(intensity, 3893, mode, heatContrast)).toBeCloseTo(n, 8);
      }
      expect(magnitude(0, 0, mode)).toBe(0);
    },
  );
});
