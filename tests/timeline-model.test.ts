import { describe, expect, it } from 'vitest';
import { buildReplayTimeline, object } from '@ba/shared';
import { recordedReplay } from './timeline-fixture';
import {
  indexReplay,
  intervalUnit,
  scopedUnits,
  noFilter,
  tradePoints,
  within,
} from '../apps/web/src/features/timeline/model';
import {
  battlefieldGrid,
  cellsFor,
  located,
  density,
} from '../apps/web/src/features/timeline/density';

const { data, raw, stream } = recordedReplay();
const index = indexReplay(data);
describe('official replay data, no price or timing estimates', () => {
  it('joins the official roster, network IDs, loadouts and victims', () => {
    expect(data).toMatchObject({
      fid: '10205642',
      duration: 2507,
      mapId: 26,
      streamStatus: 'ready',
    });
    expect(data.players).toHaveLength(10);
    expect(data.sorties).toHaveLength(770);
    expect(data.replayDeaths).toHaveLength(405);
    const s = index.units.get('73352:173417')!;
    expect(s).toMatchObject({
      netId: '173417',
      unitId: '227',
      spawn: 2,
      death: null,
      kills: 5,
      cost: 325,
      killValue: 1950,
      options: ['530'],
    });
    expect(index.kills.get(s.id)?.map((e) => [e.second, e.victim.cost])).toEqual([
      [66, 265],
      [139, 380],
      [167, 395],
      [1289, 380],
      [1946, 530],
    ]);
    expect(index.events[0]).toMatchObject({
      victimId: expect.stringContaining(':173432'),
      killerId: s.id,
      second: 66,
    });
    expect(data.sorties.filter((u) => u.refunded)).toHaveLength(185);
    expect(data.sorties.filter((u) => u.refunded && u.returnedAt === null)).toHaveLength(0);
  });
  it('reconciles every second and every minute with an independent presence rule', () => {
    for (const point of data.frames) {
      const totals = [0, 0];
      for (const unit of data.sorties)
        if (
          unit.spawn <= point.second &&
          (unit.death ?? unit.returnedAt ?? Infinity) > point.second
        )
          totals[unit.team]! += unit.cost;
      if (totals[0] !== point.alpha || totals[1] !== point.bravo)
        throw new Error('Replay mismatch at ' + point.second);
    }
    for (const [i, p] of data.points.entries()) {
      const last = data.points[i - 1]?.second ?? -1;
      const lost = index.events.filter((e) => e.second > last && e.second <= p.second);
      for (const side of [0, 1])
        expect(side === 0 ? p.alphaLoss : p.bravoLoss).toBe(
          lost.filter((e) => e.victim.team === side).reduce((s, e) => s + e.victim.cost, 0),
        );
    }
    expect(data.frames.at(-1)).toMatchObject({ alpha: 14180, bravo: 8210 });
  });
  it('separates team kills, preserves a real missing archive and excludes unknown refund intervals', () => {
    const { data: legacy } = recordedReplay('10006426', { withoutStream: true });
    expect(legacy.streamStatus).toBe('unavailable');
    const events = indexReplay(legacy).events;
    const friendly = events.filter((e) => e.friendly);
    expect(friendly).toHaveLength(1);
    const shooter = friendly[0]!.killer!;
    expect(shooter.friendlyKills).toBe(1);
    expect(shooter.killValue).toBe(
      events
        .filter((e) => e.killerId === shooter.id && !e.friendly)
        .reduce((s, e) => s + e.victim.cost, 0),
    );
    expect(events.every((e) => e.position === null)).toBe(true);
    expect(legacy.sorties.some((u) => u.refunded && u.returnedAt === null)).toBe(true);
    const t = legacy.frames[600]!;
    expect(t.alpha).toBe(
      legacy.sorties
        .filter((u) => !u.refunded && !u.team && u.spawn <= 600 && (u.death ?? Infinity) > 600)
        .reduce((s, u) => s + u.cost, 0),
    );
  });
  it('finds real changes of leader and values player streaks only during the measured period', () => {
    const swing = data.moments.find((m) => m.id === 'turn:1383')!;
    expect(swing).toMatchObject({
      eventType: 'turning-point',
      team: 1,
      start: 1293,
      end: 1383,
      from: 870,
      to: -1345,
      value: 2215,
    });
    for (const m of data.moments.filter((m) => m.kind === 'turn')) {
      const from = data.frames[m.start]!,
        to = data.frames[m.end]!;
      expect(m.value).toBe(Math.abs(to.difference - from.difference));
      expect(from.difference * to.difference).toBeLessThan(0);
      expect(data.frames[m.end + 30]!.difference * to.difference).toBeGreaterThan(0);
    }
    for (const m of data.moments.filter((m) => m.eventType === 'kill-streak')) {
      const events = index.events.filter(
        (e) => within(m, e.second) && e.killer?.playerId === m.playerId && !e.friendly,
      );
      expect(m.end - m.start).toBeLessThanOrEqual(60);
      expect(events.length).toBeGreaterThanOrEqual(3);
      expect(m.value).toBe(events.reduce((s, e) => s + e.victim.cost, 0));
    }
  });
  it('never double counts preset boundaries and preserves equal Pareto ties', () => {
    const a = { start: 0, end: 900 },
      b = { start: 900, end: 1800, openStart: true };
    expect([within(a, 900), within(b, 900), within(b, 1800)]).toEqual([true, false, true]);
    const u = index.units.get('73352:173417')!;
    const first = intervalUnit(u, a, index.kills.get(u.id)!);
    expect(first).toMatchObject({ killValue: 1040, kills: 3, cost: 325 });
    expect(scopedUnits(data, noFilter, a, index).find((x) => x.id === u.id)).toEqual(first);
    const points = tradePoints(
      [
        [20, 200],
        [20, 200],
        [20, 100],
        [30, 200],
        [40, 250],
        [50, 80],
      ].map(([cost, killValue]) => ({ ...u, cost: cost!, killValue: killValue! })),
    );
    expect(points.filter((p) => p.frontier).map((p) => [p.key, p.units.length])).toEqual([
      ['20:200', 2],
      ['40:250', 1],
    ]);
  });
  it('maps all victim positions, without recomputing a bounding box for filtered teams', () => {
    const events = index.events.filter(located);
    const grid = battlefieldGrid(data, events);
    expect(grid.objectives).toHaveLength(9);
    expect(battlefieldGrid({ ...data, ranked: false }, events).objectives).toEqual([]);
    expect(grid.project({ x: 0, z: 9000 })).toEqual({ x: 0, y: 0 });
    const cells = cellsFor(grid, events);
    expect(cells[0]).toMatchObject({ key: 'G9', value: 4725, alpha: 2345, bravo: 2380 });
    expect(cells[0]?.events).toHaveLength(47);
    const one = events[0]!;
    expect(cellsFor(grid, [one])[0]!.key).toBe(grid.cell(one.position));
    const single = density(grid, [one]).peak;
    expect(density(grid, [one, one]).peak).toBeCloseTo(single * 2, 2);
  });
  it('accepts ZIP casing and numbers, disregards a mismatched stream and never trusts player score totals for prices', () => {
    const input = object(raw.value),
      details = structuredClone(object(input.details));
    const stats = object(details.FightStatistic);
    stats.StartTime = Number(stats.StartTime);
    const player = object(object(stats.Data)['8863']);
    player.TotalSpawnedUnitScore = 1;
    player.LossesScore = 1;
    const result = buildReplayTimeline({ Id: Number(input.id), Details: details }, stream);
    expect(result.data?.frames).toEqual(data.frames);
    expect(result.data?.sorties).toEqual(data.sorties);
    expect(
      buildReplayTimeline(raw.value, { ...stream!, fid: '1' }).data?.replayDeaths.every(
        (e) => !e.position,
      ),
    ).toBe(true);
  });
});

const oneUnit = () => ({
  id: 5,
  details: {
    FightStatistic: {
      MapId: 3,
      StartTime: '1000',
      EndTime: '1020',
      TotalPlayTimeInSec: '20',
      Data: {
        1: {
          Id: '1',
          TeamId: '0',
          Name: 'P',
          UnitData: {
            99: { Id: '1', SpawnTime: '1001', DeathTime: '1015', Cost: '100', WasRefunded: false },
          },
        },
      },
    },
    UnitInfos: [{ UnitId: '1', Cost: '100' }],
    Units: { 99: { ClientId: '1', NetId: '99', InfoIndex: '0' } },
    UnitDeaths: [{ Time: '1015', VictimNetId: '99', KillerNetId: '404' }],
  },
});
describe('defensive replay validation', () => {
  it('keeps an unattributed victim instead of fabricating a killer', () => {
    const result = buildReplayTimeline(oneUnit());
    expect(result.data?.replayDeaths[0]).toMatchObject({
      second: 15,
      killerId: null,
      friendly: false,
    });
    expect(result.data?.frames[15]!.alpha).toBe(0);
  });
  it.each([NaN, Infinity, null, undefined, -1, '', false, 0, 86401, '3e8', [], {}])(
    'rejects malformed durations %j',
    (duration) => {
      const raw = oneUnit();
      Object.assign(raw.details.FightStatistic, { TotalPlayTimeInSec: duration });
      expect(buildReplayTimeline(raw).reason).toBe('invalid-time');
    },
  );
  it.each(['999', '1021', '-1', '', null, NaN, false])(
    'does not clamp invalid spawns %j',
    (time) => {
      const raw = oneUnit();
      Object.assign(raw.details.FightStatistic.Data[1].UnitData[99], { SpawnTime: time });
      expect(buildReplayTimeline(raw).reason).toBe('invalid-time');
    },
  );
  it.each(['-20', 'free', '', NaN, Infinity, null, undefined, {}, true, 1e12])(
    'never substitutes a catalog price for invalid cost %j',
    (cost) => {
      const raw = oneUnit();
      Object.assign(raw.details.UnitInfos[0]!, { Cost: cost });
      expect(buildReplayTimeline(raw).reason).toBe('missing-unit-data');
    },
  );
  it('rejects team, event, time and network identity mismatches', () => {
    const cases: Array<(input: ReturnType<typeof oneUnit>['details']) => void> = [
      (d) => {
        d.FightStatistic.Data[1].TeamId = '4';
      },
      (d) => {
        d.Units[99].ClientId = '2';
      },
      (d) => {
        d.UnitInfos[0]!.UnitId = '2';
      },
      (d) => {
        d.UnitDeaths[0]!.Time = '1017';
      },
      (d) => {
        d.UnitDeaths[0]!.VictimNetId = '1';
      },
      (d) => {
        d.UnitDeaths.push(d.UnitDeaths[0]!);
      },
      (d) => {
        d.UnitDeaths = [];
      },
      (d) => {
        d.Units[99].InfoIndex = '2';
      },
      (d) => {
        d.FightStatistic.Data[1].UnitData[99].WasRefunded = true;
      },
    ];
    for (const mutate of cases) {
      const raw = oneUnit();
      mutate(raw.details);
      expect(buildReplayTimeline(raw).status).toBe('unavailable');
    }
  });
});
