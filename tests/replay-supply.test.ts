import { describe, expect, it } from 'vitest';
import loadHighs from 'highs';
import { solveReplaySupply } from '../apps/server/src/replays/supply';
import { teamFlow } from '../apps/web/src/features/matches/supply-order';
import { inventory, type Draw } from '../scripts/supply/inventory';
import { mixedPiles } from '../scripts/supply/policies';
import {
  checkVersion,
  readSupply,
  type Change,
  type Player,
  type Unit,
} from '../scripts/supply/replay';
import { solve, unmatchedSupply } from '../scripts/supply/solver';
import {
  ammoTable,
  importAmmo,
  reloadRates,
  repairDemand,
  supplyRules,
  unitConsumption,
} from '../scripts/supply/ammo';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const highs = await loadHighs();
const player = (id: number, given = 0, received = 0): Player => ({
  id,
  consumed: received,
  given,
  received,
  name: 'same nickname',
  team: 0,
});
const unit = (owner: Player, cost: number): Unit => ({
  id: owner.id,
  owner,
  cost,
  signals: [],
  orders: new Map(),
  ammo: [],
});
const scenario = { radius: 100, windowMs: 1200 };
const change = (
  time: number,
  kind: Change['kind'],
  owner: Player,
  amount: number,
  id = 1,
): Change => ({ time, kind, owner, amount, id, nearby: [], x: 0, z: 0 });
const draw = (from: Player, amount: number, units: Unit[]): Draw => ({
  id: 10,
  pileOwner: from.id,
  time: 1000,
  amount,
  shares: new Map([[from.id, 1]]),
  nearby: units.map((unit) => ({ unit, distance: 20 })),
});

describe('offline replay supply attribution', () => {
  const frame = (header: number[], data: number[]) => {
    const packet = [...header, data.length, 0, ...data];
    return [10, packet.length + 2, 26, packet.length, ...packet];
  };
  const xyz = (x: number) => {
    const bytes = Buffer.alloc(12);
    bytes.writeFloatLE(x);
    return [...bytes];
  };
  const spawn = (name: string, id: number, x: number, body: number[]) =>
    frame(
      [0xd2, 0],
      [0, 0, name.length, ...Buffer.from(name), 2 * id, 2, body.length, ...body, ...xyz(x)],
    );
  const move = (id: number, x: number) => frame([0xd6], [0, 0, 1, 2 * id, 7, ...xyz(x)]);
  const level = (n: number) => frame([0xdd, 0], [1, 4, 1, 18, 7, 0, 3, 4, ...xyz(n).slice(0, 4)]);

  it('runs the on-demand worker against a real stream layout and rejects a conflicting build', async () => {
    const stream = Uint8Array.from(
      [
        frame([0, 0x98], [20]),
        spawn('Supply', 9, 0, [8, 10]),
        spawn('Unit', 3, 10, []),
        level(5),
      ].flat(),
    );
    const model = {
      Details: {
        FightStatistic: {
          Data: {
            1: {
              Id: 1,
              TeamId: 0,
              Name: 'A',
              SupplyPointsConsumed: 0,
              SupplyPointsConsumedByAllies: 5,
              SupplyPointsConsumedFromAllies: 0,
              UnitData: {},
            },
            2: {
              Id: 2,
              TeamId: 0,
              Name: 'B',
              SupplyPointsConsumed: 5,
              SupplyPointsConsumedByAllies: 0,
              SupplyPointsConsumedFromAllies: 5,
              UnitData: { 3: { TotalSupplyPointsConsumed: 5 } },
            },
          },
        },
      },
    };
    expect(await solveReplaySupply(stream, model, '1.5.0.2', '01.12.2026 10:22:45')).toBeNull();
    const report = await solveReplaySupply(stream, model, '1.5.0.2', '16.12.2026 11:00:01');
    expect(report?.teams[0]?.links).toEqual([{ from: 1, to: 2, estimate: 5, min: 5, max: 5 }]);
    expect(teamFlow(report!.teams[0]!, 0, [], [], true).selfTotal).toBe(0);
  });

  it('includes pure self-use once even without any player-to-player flow or visible pile draw', async () => {
    const stream = Uint8Array.from([...frame([0, 0x98], [20]), ...spawn('Unit', 3, 10, [])]);
    const player = {
      Id: 1,
      TeamId: 0,
      Name: 'A',
      SupplyPointsConsumed: 604,
      SupplyPointsConsumedByAllies: 0,
      SupplyPointsConsumedFromAllies: 0,
      UnitData: { 3: { TotalSupplyPointsConsumed: 604 } },
    };
    const model = { Details: { FightStatistic: { Data: { 1: player } } } };
    const report = await solveReplaySupply(stream, model, '1.5.0.2', '16.12.2026 11:00:01');
    const team = report!.teams[0]!;
    const graph = teamFlow(team, 0, [], [], true);
    expect(graph.left).toEqual([1]);
    expect(graph.right).toEqual([1]);
    expect(graph.links).toEqual([{ from: 1, to: 1, estimate: 604, min: 604, max: 604 }]);
    expect(graph.volume(1, true)).toBe(604);
    expect(graph.volume(1, false)).toBe(604);
    expect(teamFlow(team, 0, [], [], false)).toMatchObject({ links: [], selfTotal: 604 });
    expect(team.links).toEqual([]);
  });

  it('reads post-shot stock from weapon and missile messages, and distinguishes ability syncs', () => {
    const shot = [8, 101, 26, 6, 10, 4, 24, 77, 72, 3];
    const stream = Uint8Array.from(
      [
        frame([0, 0x98], [20]),
        spawn('Unit', 2, 0, []),
        frame([2, 100], [4, 0, shot.length + 1, ...shot]),
        spawn('Missile', 3, 0, [8, 101, 26, 4, 10, 2, 24, 77, 32, 2]),
        frame([2, 170], [4, 0, 5, 10, 2, 8, 2]),
        frame([2, 170], [4, 0, 9, 10, 4, 8, 2, 24, 1, 16, 1]),
      ].flat(),
    );
    const { units } = readSupply(stream, {
      a: {
        Id: 1,
        TeamId: 0,
        Name: 'A',
        SupplyPointsConsumed: 100,
        SupplyPointsConsumedByAllies: 0,
        SupplyPointsConsumedFromAllies: 0,
        UnitData: { 2: { TotalSupplyPointsConsumed: 100 } },
      },
    });
    expect(units[0]?.shots).toMatchObject([
      { id: 77, left: 3, missile: false },
      { id: 77, left: 0, missile: true },
    ]);
    expect(units[0]?.abilities).toMatchObject([
      { kind: 2, count: 0, sync: false },
      { kind: 2, count: 1, sync: true },
    ]);
  });

  it('prices replenishment from observed balances without charging shots or repeated countermeasure syncs', async () => {
    const p = (await ammoTable('1.5.0.1', '16.12.2026 11:00:01'))!;
    const u = unit(player(1), 205);
    u.shots = [
      { time: 1000, id: 77, left: 3, missile: true },
      { time: 1400, id: 77, left: 2, missile: true },
      { time: 8500, id: 77, left: 2, missile: true },
    ];
    u.ammo.push({ time: 6600, id: 77, count: 3 });
    u.abilities = [
      { time: 1000, kind: 2, count: 0, sync: false },
      { time: 4100, kind: 2, count: 1, sync: true },
      { time: 4200, kind: 2, count: 1, sync: true },
      { time: 4250, kind: 2, count: 0, sync: false },
    ];
    u.healthGains = new Map([
      [6000, 0.07],
      [6200, 0.15],
    ]);
    const details = {
      Units: { 1: { InfoIndex: 0 } },
      UnitInfos: [{ UnitId: 380, Options: [1721, 1722] }],
    };
    const result = unitConsumption(u, p.table, p.catalog, details, supplyRules('1.5.0.1'), []);
    expect(result.nominal).toEqual({
      ammo: 100,
      decoy: 100,
      repair: 5,
      healing: 0,
      smoke: 0,
      aps: 0,
    });
    expect(result.events).toMatchObject([
      { kind: 'decoy', amount: 1 },
      { kind: 'repair', amount: 0.07 },
      { kind: 'ammo', amount: 1, from: 2, to: 3, source: 'missile' },
    ]);
    expect(unitConsumption(u, p.table, undefined, details, undefined, []).nominalTotal).toBe(100);
    expect(
      reloadRates([u], p.table, p.catalog, details)
        .get(u)
        ?.filter((e) => e.delta > 0),
    ).toHaveLength(2);
  });

  it('requires a matching nearby draw for infantry healing, and only prices the verified version', async () => {
    const p = (await ammoTable('1.5.0.2', '16.12.2026 11:00:01'))!;
    const u = unit(player(1), 1);
    u.healthGains = new Map([
      [1000, 0.3],
      [1100, 0.3],
      [1200, 0.15],
      [1400, 0.105],
    ]);
    const details = {
      Units: { 1: { InfoIndex: 0 } },
      UnitInfos: [{ UnitId: 110, Options: [1509] }],
    };
    const stock = draw(player(2), 0.15, [u]);
    const audit = (version: string) =>
      unitConsumption(u, p.table, p.catalog, details, supplyRules(version), [
        stock,
        { ...stock, time: 1100, nearby: [{ unit: u, distance: 80 }] },
        { ...stock, time: 1200 },
      ]);
    const result = audit('1.5.0.2');
    expect(result.nominal.healing).toBeCloseTo(0.15);
    expect(result.events).toMatchObject([{ time: 1000, kind: 'healing', nearbyPileIds: [10] }]);
    expect(result.unquantifiedHealthGains).toBe(3);
    expect(audit('1.5.0.1').events).toEqual([]);
  });

  it('recovers a missing supply spawn only with a unique unloading vehicle and matching stock', () => {
    const unload = (id: number) =>
      frame([0xd1, 0], [1, id * 2, 1, 10, 25, 8, 13, 18, 21, ...xyz(0), 1, ...Array(8).fill(0)]);
    const truck = (id: number) => spawn('Unit', id, 5, [45, ...xyz(3000).slice(0, 4)]);
    const replay = (orders: number[][], amount = 3000, x = 0) =>
      readSupply(
        Uint8Array.from(
          [
            frame([0, 0x98], [20]),
            truck(2),
            truck(3),
            spawn('Unit', 4, 10, []),
            level(amount),
            move(9, x),
            ...orders,
            level(amount - 10),
          ].flat(),
        ),
        {
          a: {
            Id: 1,
            TeamId: 0,
            Name: 'A',
            SupplyPointsConsumed: 10,
            SupplyPointsConsumedByAllies: 0,
            SupplyPointsConsumedFromAllies: 0,
            UnitData: {
              2: { TotalSupplyPointsConsumed: 0 },
              3: { TotalSupplyPointsConsumed: 0 },
              4: { TotalSupplyPointsConsumed: 10 },
            },
          },
        },
      );
    const data = replay([unload(2)]);
    expect(data.recoveredPiles).toMatchObject([{ id: 9, truck: 2, owner: 1, amount: 3000 }]);
    expect(inventory(data).draws).toMatchObject([
      { amount: 10, pileOwner: 1, nearby: [{ unit: { id: 4 } }] },
    ]);
    expect(replay([]).changes).toHaveLength(0);
    expect(replay([unload(2), unload(3)]).changes).toHaveLength(0);
    expect(replay([unload(2)], 2000).changes).toHaveLength(0);
    expect(replay([unload(2)], 3000, 100).changes).toHaveLength(0);
  });

  it('follows infantry inside a moving carrier only between boarding and exit events', () => {
    const ride = (code: number) => frame([2, code], [4, 0, 7, 10, 2, 8, 3, 16, 2]);
    const stream = Uint8Array.from(
      [
        frame([0, 0x98], [20]),
        spawn('Supply', 9, 0, [8, 10]),
        spawn('Unit', 3, 20, []),
        spawn('Unit', 2, 500, [74, 2, 8, 3]),
        level(9),
        ride(51),
        move(2, 450),
        level(8),
        ride(50),
        move(3, 70),
        level(7),
        ride(51),
        move(2, 40),
        level(6),
      ].flat(),
    );
    const { changes } = readSupply(stream, {
      a: {
        Id: 1,
        TeamId: 0,
        Name: 'A',
        SupplyPointsConsumed: 3,
        SupplyPointsConsumedByAllies: 0,
        SupplyPointsConsumedFromAllies: 0,
        UnitData: { 2: { TotalSupplyPointsConsumed: 3 }, 3: { TotalSupplyPointsConsumed: 0 } },
      },
    });
    expect(changes.slice(1).map((c) => c.nearby.map((q) => q.distance))).toEqual([
      [20],
      [],
      [70],
      [40],
    ]);
  });

  it('prefers per-packet whole points even with competing reload signals, while preserving fractional capacity', () => {
    const donor = player(1, 3),
      owner = player(2, 0, 3);
    const target = unit(owner, 4);
    target.signals = [1000];
    const evidence = { players: [donor, owner], units: [target], changes: [], cargo: [] };
    const draws = [draw(donor, 3.75, [target]), { ...draw(owner, 1.75, [target]), time: 5000 }];
    const rates = new Map([
      [
        target,
        [
          { time: 900, delta: 20 },
          { time: 1100, delta: -20 },
        ],
      ],
    ]);
    const blind = solve(highs, evidence, draws, { ...scenario, rates }, true);
    expect(blind.pairs[0]?.estimate).toBe(3);
    expect(blind.deviations).toEqual([]);
    target.cost = 5;
    expect(solve(highs, evidence, draws, { ...scenario, rates }, true).untracked).toBe(0);
  });

  it('preserves fractional stock while flooring the official capture score per event', () => {
    const a = player(1),
      b = { ...player(2), team: 1 };
    const result = inventory({
      cargo: [],
      changes: [
        change(0, 'deposit', a, 2115.568),
        change(1, 'capture', b, 2115.568),
        change(2, 'draw', b, 233.95),
        change(3, 'destroy', b, 1881.618),
        change(4, 'deposit', b, 1579.16, 2),
        change(5, 'capture', a, 1579.16, 2),
      ],
    });
    expect(result.captureScore).toBe(3694);
    expect(result.seizures).toMatchObject([
      { score: 2115, until: 3, fate: 'destroyed' },
      { score: 1579, fate: 'held' },
    ]);
    expect(result.seizures[0]?.remaining).toBeCloseTo(1881.618);
  });

  it('splits draws at a batch boundary without assigning later deposits to earlier consumption', () => {
    const a = player(1),
      b = player(2);
    const changes = [
      change(0, 'deposit', a, 150),
      change(200, 'draw', a, 50),
      change(1000, 'deposit', a, 200),
      change(1200, 'draw', a, 150),
      change(1400, 'draw', a, 150),
    ];
    const { draws } = inventory({
      changes,
      cargo: [{ time: 1000, id: 99, owner: b, x: 0, z: 0, after: 0 }],
    });
    const options = mixedPiles(draws, changes)!;
    expect(options.first.map((d) => d.shares.get(a.id))).toEqual([1, 1, 1]);
    expect(options.last.map((d) => d.shares.get(a.id))).toEqual([1, undefined, undefined]);
    expect(options.fifo[1]!.shares.get(a.id)).toBeCloseTo(2 / 3);
    expect(options.lifo[2]!.shares.get(a.id)).toBeCloseTo(2 / 3);
    expect(draws[1]!.shares.get(a.id)).toBeCloseTo(1 / 3);
  });
  it('keeps a disconnected supplier’s stake when a teammate controls their stock at seizure', () => {
    const supplier = player(1),
      enemy = { ...player(3), team: 1 };
    const stock = inventory({
      cargo: [],
      changes: [
        change(0, 'deposit', supplier, 711),
        { ...change(1, 'capture', enemy, 711), previousOwner: 2 },
        change(2, 'destroy', enemy, 711),
      ],
    });
    expect(stock.seizures).toMatchObject([{ previousController: 2, shares: { 1: 1 }, to: 3 }]);
    expect(stock.enemySupply).toMatchObject([{ from: 1, to: 3, net: 711 }]);
    expect(stock.explosionCost).toMatchObject([{ player: 3, amount: 711 }]);
  });
  it('only charges the stock actually lost across repeated seizures, including an allied recapture', () => {
    const a = player(1),
      ally = player(2),
      b = { ...player(3), team: 1 };
    const stock = inventory({
      changes: [
        change(0, 'deposit', a, 1000),
        change(100, 'capture', b, 1000),
        change(200, 'capture', ally, 1000),
        change(300, 'capture', b, 1000),
        change(400, 'draw', b, 200),
        change(500, 'capture', a, 800),
        change(600, 'destroy', a, 800),
      ],
      cargo: [],
    });
    expect(stock.enemySupply).toEqual([
      { from: 1, to: 3, captured: 2000, recovered: 1800, net: 200 },
    ]);
    expect(stock.netEnemy).toBe(200);
    expect(stock.netCaptures).toMatchObject([{ time: 300, from: 2, to: 3, score: 200 }]);
    expect(stock.explosionCost).toMatchObject([{ player: 1, amount: 800 }]);
    expect(stock.draws).toHaveLength(1);
    expect([...stock.draws[0]!.shares]).toEqual([[3, 1]]);
  });

  it('tracks the original source on a stolen load moved to a new mixed pile', () => {
    const a = player(1),
      enemy = { ...player(2), team: 1 },
      b = { ...player(3), team: 1 };
    const truck = { id: 100, owner: enemy, x: 0, z: 0 };
    const stock = inventory({
      changes: [
        change(0, 'deposit', a, 800),
        change(500, 'capture', enemy, 800),
        { ...change(1000, 'remove', enemy, 800), removalCode: 5 },
        change(1600, 'deposit', b, 800, 2),
        change(2000, 'deposit', b, 800, 2),
        change(2300, 'draw', b, 400, 2),
        change(2800, 'capture', a, 1200, 2),
      ],
      cargo: [
        { ...truck, time: 1001, after: 800 },
        { ...truck, time: 1999, before: 800, after: 0 },
      ],
    });
    expect(stock.transfers).toBe(1);
    expect(stock.netCaptures).toMatchObject([
      { time: 500, from: 1, to: 2, score: 200 },
      { time: 2800, from: 3, to: 1, score: 600 },
    ]);
    expect(stock.enemySupply.map((r) => [r.from, r.to, r.net])).toEqual([
      [1, 2, 200],
      [3, 1, 600],
    ]);
    expect(stock.destroyed).toBe(0);
  });
  it('credits the ally who recaptures the pile without giving the enemy anything twice', () => {
    const a = player(1),
      b = player(2),
      enemy = { ...player(3), team: 1 };
    const result = inventory({
      cargo: [],
      changes: [
        change(0, 'deposit', a, 1000),
        change(20, 'capture', enemy, 1000),
        change(50, 'capture', b, 1000),
        change(60, 'draw', b, 10),
        change(80, 'capture', enemy, 990),
        change(100, 'destroy', enemy, 990),
      ],
    });
    expect([...result.draws[0]!.shares]).toEqual([[2, 1]]);
    expect(result.netEnemy).toBe(990);
    expect(result.netCaptures).toMatchObject([{ time: 80, from: 2, to: 3, score: 990 }]);
    expect(result.seizures.map((s) => [s.recovered, s.fate])).toEqual([
      [0, 'retaken'],
      [1000, 'retaken'],
      [0, 'destroyed'],
    ]);
    expect(result.explosionCost).toMatchObject([{ player: 3, amount: 990 }]);
  });

  it('splits explosion costs by surviving shares and never mistakes removal for a kill or pickup', () => {
    const a = player(1),
      b = player(2);
    const stock = inventory({
      changes: [
        change(0, 'deposit', a, 1000),
        change(1000, 'deposit', a, 1000),
        change(1300, 'draw', a, 500),
        { ...change(1900, 'destroy', a, 1500), attacker: 8 },
        change(2400, 'deposit', a, 300, 2),
        { ...change(3000, 'remove', a, 300, 2), removalCode: 10 },
      ],
      cargo: [
        { time: 1000, id: 99, owner: b, x: 0, z: 0, after: 0 },
        { time: 1900, id: 101, owner: a, x: 0, z: 0, after: 1500 },
      ],
    });
    expect(stock.destructions).toMatchObject([{ attacker: 8, costs: { 1: 750, 2: 750 } }]);
    expect(stock.destroyed).toBe(1500);
    expect(stock.transfers).toBe(0);
    expect(stock.draws).toHaveLength(1);
  });
  it('bounds the owners’ costs with the attacker total and never charges the attacker', () => {
    const a = player(1),
      b = player(2),
      killer = { ...player(3), team: 1, destroyed: 146 };
    const result = inventory({
      players: [a, b, killer],
      cargo: [],
      changes: [
        change(0, 'deposit', a, 100),
        change(0, 'deposit', b, 50, 2),
        { ...change(1, 'destroy', a, 100), attacker: 3 },
        { ...change(2, 'destroy', b, 50, 2), attacker: 3 },
      ],
    });
    expect(result.cost).toBeCloseTo(146);
    expect(result.explosionCost).toMatchObject([
      { player: 1, min: 96, max: 100 },
      { player: 2, min: 46, max: 50 },
    ]);
  });

  it('identifies older ammo tables explicitly and rejects mismatched replay builds', async () => {
    const current = await ammoTable('1.3.0', '01.12.2026 10:22:45');
    expect(current?.table.size).toBe(645);
    expect(current?.table.get(220)).toMatchObject({ SupplyCost: 250, ResupplyTime: 20 });
    const recent = await ammoTable('1.5.0.1', '16.12.2026 11:00:01');
    expect(recent?.version).toBe('1.5.0.1');
    expect(recent?.table.size).toBe(646);
    expect(recent?.table.get(995)).toMatchObject({ SupplyCost: 500, ResupplyTime: 30 });
    await expect(ammoTable('1.3.0', '16.12.2026 11:00:01')).rejects.toThrow(/version/);
  });

  it('rejects mismatched or truncated imports and preserves existing snapshots', async () => {
    const root = await mkdtemp(join(tmpdir(), 'supply-data-'));
    try {
      const load = () => importAmmo(root, '1.5.0.1', '16.12.2026 11:00:01', root);
      const manifest = (version: string, count: number) =>
        writeFile(
          join(root, 'manifest.json'),
          JSON.stringify({
            game_version: version,
            source_sha256: 'a'.repeat(64),
            row_counts: { Ammunitions: count },
          }),
        );
      await manifest('1.5.0.2', 1);
      await expect(load()).rejects.toThrow(/matching/);
      await mkdir(join(root, 'tables'));
      await writeFile(
        join(root, 'tables', 'Ammunitions.json'),
        JSON.stringify([{ Id: 1, SupplyCost: 2, ResupplyTime: 3 }]),
      );
      await manifest('1.5.0.1', 2);
      await expect(load()).rejects.toThrow(/Incomplete/);
      await manifest('1.5.0.1', 1);
      const snapshot = await load();
      expect(await load()).toEqual(snapshot);
      expect(
        (await ammoTable('1.5.0.1', '16.12.2026 11:00:01', undefined, root))?.table.get(1)
          ?.SupplyCost,
      ).toBe(2);
      await writeFile(snapshot.path, 'changed');
      await expect(load()).rejects.toThrow();
      expect(await readFile(snapshot.path, 'utf8')).toBe('changed');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('preserves fractional stock through a pickup, a second drop and self-use', () => {
    const a = player(1, 250, 0),
      b = player(2, 250),
      c = player(3, 0, 500);
    const target = unit(c, 500);
    const changes: Change[] = [];
    const push = (
      time: number,
      id: number,
      owner: Player,
      kind: Change['kind'],
      amount: number,
    ) => {
      changes.push({
        time,
        id,
        owner,
        kind,
        amount,
        x: 0,
        z: 0,
        nearby: [{ unit: target, distance: 0 }],
      });
    };
    push(0, 1, a, 'deposit', 1000);
    push(1000, 1, a, 'deposit', 1000);
    push(2000, 1, a, 'draw', 500);
    push(3000, 2, c, 'deposit', 500);
    push(4000, 2, c, 'draw', 500);
    push(5000, 1, a, 'deposit', 500);
    push(6000, 1, a, 'draw', 400);
    const truck = { id: 12, x: 0, z: 0, owner: c };
    const evidence = {
      players: [a, b, c],
      units: [target],
      changes,
      cargo: [
        { ...truck, time: 991, owner: b, id: 11, after: 0 },
        { ...truck, time: 2001, after: 500 },
        { ...truck, time: 3010, before: 500, after: 0 },
        { ...truck, time: 5002, after: 0 },
      ],
    };
    const { draws, transfers } = inventory(evidence);
    expect(transfers).toBe(1);
    expect(draws).toHaveLength(2);
    expect([...draws[0]!.shares]).toEqual([
      [1, 0.5],
      [2, 0.5],
    ]);
    expect([...draws[1]!.shares]).toEqual([
      [1, 0.375],
      [2, 0.375],
      [3, 0.25],
    ]);
    const report = solve(highs, evidence, draws.slice(0, 1), scenario);
    const blind = solve(highs, evidence, draws.slice(0, 1), scenario, true);
    expect(blind.error).toBe(0);
    expect(blind.ownerError).toBe(1000);
    expect(blind.paired?.usage).toEqual([{ owner: 3, to: 3, assigned: 500, self: 0 }]);
    expect(blind.paired?.changes).toEqual([
      { player: 1, metric: 'given', actual: 250, shares: 250, owner: 0 },
      { player: 2, metric: 'given', actual: 250, shares: 250, owner: 0 },
      { player: 3, metric: 'received', actual: 500, shares: 500, owner: 0 },
    ]);
    expect(report.unmatched).toBe(0);
    expect(report.pairs.map((p) => [p.from, p.to, p.estimate])).toEqual([
      [1, 3, 250],
      [2, 3, 250],
    ]);
    const own = player(3, 0, 300);
    const u = unit(own, 400);
    const self = solve(
      highs,
      { ...evidence, players: [player(1, 150), player(2, 150), own], units: [u] },
      [{ ...draws[1]!, nearby: [{ unit: u, distance: 0 }] }],
      scenario,
    );
    expect(self.untracked).toBe(0);
    expect(self.pairs.map((p) => p.estimate)).toEqual([150, 150]);
  });

  it('uses synchronized repair steps as a preference only for verified versions', () => {
    const rules = supplyRules('1.5.0.2');
    expect(repairDemand(0.1049995, rules)).toBeCloseTo(25);
    expect(repairDemand(0.035, rules)).toBeCloseTo(25 / 3);
    expect(repairDemand(0.15, rules)).toBe(0);
    expect(repairDemand(0.3, rules)).toBe(0);
    expect(repairDemand(0.105, supplyRules('1.5.0.3'))).toBe(0);
    const players = [player(1, 10), player(2, 10), player(3, 0, 10), player(4, 0, 10)];
    const a = unit(players[2]!, 10),
      b = unit(players[3]!, 10);
    a.healthGains = new Map([[1000, 0.14]]);
    const result = solve(
      highs,
      { players, units: [a, b], changes: [], cargo: [] },
      [draw(players[0]!, 10, [a, b]), { ...draw(players[1]!, 10, [a, b]), time: 3000 }],
      { ...scenario, rules },
    );
    expect(result.pairs.find((p) => p.from === 1 && p.to === 3)).toMatchObject({
      estimate: 10,
      min: 0,
      max: 10,
    });
  });

  it('matches the VDV Kornet-M shared missile channels without multiplying the rifle mounts', async () => {
    const profile = await ammoTable('1.5.0.1', '16.12.2026 11:00:01');
    const u = unit(player(1), 600);
    u.ammo.push(
      { time: 1808521, id: 131, count: 3 },
      { time: 1810921, id: 131, count: 4 },
      { time: 1813321, id: 131, count: 5 },
      { time: 1816021, id: 131, count: 6 },
      { time: 1817021, id: 361, count: 120 },
      { time: 1817321, id: 361, count: 123 },
    );
    const events = reloadRates([u], profile!.table, profile!.catalog, {
      Units: { [u.id]: { InfoIndex: 0 } },
      UnitInfos: [{ UnitId: 110, Options: [1509] }],
    }).get(u)!;
    const rate = (t: number) => events.reduce((n, e) => n + (e.time <= t ? e.delta : 0), 0);
    expect(rate(1806020)).toBe(0);
    expect(rate(1806021)).toBe(60);
    expect(rate(1808500)).toBe(60);
    expect(rate(1813500)).toBe(0);
    expect(rate(1817021)).toBeCloseTo(2);
    expect(rate(1817321)).toBeCloseTo(1);
    expect(rate(1817322)).toBeCloseTo(0);
    const unverified = reloadRates([u], profile!.table);
    expect(unverified.get(u)![0]).toEqual({ time: 1803521, delta: 30 });
  });

  it('rounds concurrent reloads separately while leaving the entire packet feasible', () => {
    const players = [player(1, 11), player(2, 1), player(3, 0, 6), player(4, 0, 6)];
    const units = players.slice(2).map((p) => unit(p, 6));
    for (const u of units) u.signals = [1000];
    const evidence = { players, units, changes: [], cargo: [] };
    const draws = [draw(players[0]!, 11, units), { ...draw(players[1]!, 2, units), time: 5000 }];
    const rates = new Map(
      units.map((u) => [
        u,
        [
          { time: 1000, delta: 330 / 18 },
          { time: 1001, delta: -330 / 18 },
        ],
      ]),
    );
    const blind = solve(highs, evidence, draws, { ...scenario, rates }, true);
    expect(blind.pairs.filter((pair) => pair.from === 1).map((pair) => pair.estimate)).toEqual([
      5, 5,
    ]);
    expect(blind.deviations).toEqual([
      { player: 1, given: -1, received: 0 },
      { player: 2, given: 1, received: 0 },
    ]);
    const linked = solve(highs, evidence, draws, { ...scenario, rates });
    expect(linked.unmatched).toBe(0);
    expect(
      linked.pairs.filter((pair) => pair.from === 1).map((pair) => [pair.min, pair.max]),
    ).toEqual([
      [5, 6],
      [5, 6],
    ]);
  });

  it('prefers a rounding loss of at most one point for two consumers in one packet', () => {
    const players = [player(1, 9), player(2, 7), player(3, 0, 8), player(4, 0, 8)];
    const units = players.slice(2).map((p) => unit(p, 8));
    for (const u of units) u.signals = [5000];
    const draws = [draw(players[0]!, 10, units), { ...draw(players[1]!, 8, units), time: 5000 }];
    const blind = solve(highs, { players, units, changes: [], cargo: [] }, draws, scenario, true);
    expect(blind.error).toBe(0);
  });

  it('reports multiple feasible transfers despite a preferred ammunition timing and equal totals', () => {
    const players = [player(1, 100), player(2, 100), player(3, 0, 100), player(4, 0, 100)];
    const a = unit(players[2]!, 100),
      b = unit(players[3]!, 100);
    a.ammo.push({ time: 2000, id: 220, count: 1 });
    const evidence = { players, units: [a, b], changes: [], cargo: [] };
    const draws = [
      draw(players[0]!, 100, [a, b]),
      { ...draw(players[1]!, 100, [a, b]), time: 3000 },
    ];
    const rates = reloadRates(
      [a, b],
      new Map([[220, { Id: 220, SupplyCost: 250, ResupplyTime: 20 }]]),
    );
    const report = solve(highs, evidence, draws, { ...scenario, rates });
    expect(report.unmatched).toBe(0);
    expect(report.pairs).toHaveLength(4);
    for (const flow of report.pairs) expect([flow.min, flow.max]).toEqual([0, 100]);
  });

  it('keeps timing preferences when identical candidate sets collapse for transfer bounds', () => {
    const players = [player(1, 100), player(2, 100), player(3, 0, 100), player(4, 0, 100)];
    const a = unit(players[2]!, 100),
      b = unit(players[3]!, 100);
    a.signals = [1000];
    b.signals = [5000];
    const evidence = { players, units: [a, b], changes: [], cargo: [] };
    const draws = [
      draw(players[0]!, 25, [a, b]),
      draw(players[1]!, 100, [a, b]),
      { ...draw(players[0]!, 75, [a, b]), time: 5000 },
    ];
    const result = solve(highs, evidence, draws, scenario);
    expect(result.pairs.find((p) => p.from === 1 && p.to === 4)).toMatchObject({
      min: 0,
      max: 100,
    });
    expect(result.pairs.find((p) => p.from === 1 && p.to === 4)!.estimate).toBeGreaterThanOrEqual(
      75,
    );
    expect(unmatchedSupply(highs, evidence, draws.slice(1), scenario)).toBe(25);
  });

  it('never invents a donor for missing stock or counts a concurrent drop twice', () => {
    const players = [player(1, 100), player(2, 0, 50), player(3, 0, 50)];
    const units = players.slice(1).map((p) => unit(p, 50));
    const result = solve(
      highs,
      { players, units, changes: [], cargo: [] },
      [draw(players[0]!, 60, units)],
      scenario,
    );
    expect(result.unmatched).toBe(40);
    expect(result.untracked).toBe(40);
    expect(result.pairs.reduce((n, t) => n + t.estimate, 0)).toBeCloseTo(60);
    expect(result.pairs.map(({ min, max }) => [min, max])).toEqual([
      [10, 50],
      [10, 50],
    ]);
  });

  it('requires repeated synchronized activity to support a contact beyond the search radius', () => {
    const players = [player(1, 20), player(2, 0, 20)];
    const target = unit(players[1]!, 20);
    const evidence = { players, units: [target], changes: [], cargo: [] };
    const draws = [1000, 1300].map((time) => ({
      ...draw(players[0]!, 20, []),
      time,
      nearby: [{ unit: target, distance: 83 }],
    }));
    target.signals = [1300];
    expect(solve(highs, evidence, draws, { ...scenario, radius: 75 }).unmatched).toBe(20);
    target.signals = [1000, 1300];
    expect(solve(highs, evidence, draws, { ...scenario, radius: 75 }).unmatched).toBe(0);
  });

  it('rejects an unknown client or a mismatched server build even with the same stream layout', () => {
    expect(() => checkVersion('1.5.0.2', '16.12.2026 11:00:01')).not.toThrow();
    expect(() => checkVersion('1.5.0.2', '01.12.2026 10:22:45')).toThrow(/version/);
    expect(() => checkVersion('1.5.0.3', '16.12.2026 11:00:01')).toThrow(/version/);
  });
});
