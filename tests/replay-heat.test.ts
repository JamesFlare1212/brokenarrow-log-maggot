import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { MAP_NAMES } from '@ba/shared';
import { indexReplay } from '../apps/web/src/features/timeline/model';
import { lossWindows } from '../apps/web/src/features/timeline/loss-windows';
import {
  battlefieldGrid,
  cellsFor,
  circleLosses,
  lossHotspots,
  located,
  paintDensity,
  selectionLosses,
} from '../apps/web/src/features/timeline/density';
import maps from '../apps/web/src/features/timeline/map-reference.json';
import { recordedReplay } from './timeline-fixture';

describe('game map and temporal loss heatmaps', () => {
  it('matches all known multiplayer scenes and keeps the game terrain anchored in world coordinates', () => {
    expect(Object.keys(maps).sort()).toEqual(
      Object.values(MAP_NAMES)
        .filter((m) => m !== 'Test_map')
        .sort(),
    );
    const { data } = recordedReplay();
    for (const [mapName, scene] of Object.entries(maps)) {
      const path = 'apps/web/src/features/timeline/maps/' + scene.slug + '.jpg';
      expect(readFileSync(path).subarray(0, 3).toString('hex')).toBe('ffd8ff');
      const sample = indexReplay(data).events.filter(located)[0]!;
      const grid = battlefieldGrid({ ...data, mapName }, [
        { ...sample, position: { x: -200, z: scene.height + 60, ageSeconds: 0 } },
      ]);
      const box = grid.image!;
      const origin = grid.project({ x: 0, z: 0 });
      const corner = grid.project({ x: scene.width, z: scene.height });
      expect(grid.unproject(corner.x, corner.y)).toEqual({ x: scene.width, z: scene.height });
      expect(grid.unproject(origin.x, origin.y)).toEqual({ x: 0, z: 0 });
      expect(box.left).toBeGreaterThan(0);
      expect(box.top).toBeGreaterThan(0);
      expect(box.left * grid.columns).toBeCloseTo(origin.x);
      expect((box.top + box.height) * grid.rows).toBeCloseTo(origin.y);
      expect((box.left + box.width) * grid.columns).toBeCloseTo(corner.x);
      expect(box.top * grid.rows).toBeCloseTo(corner.y);
      expect((box.width * grid.columns) / (box.height * grid.rows)).toBeCloseTo(
        scene.width / scene.height,
      );
    }
    expect(battlefieldGrid({ ...data, mapName: 'Test_map' }, []).image).toBeUndefined();
  });
  it('measures a 500 m radius across grid lines, including only the exact boundary and interior', () => {
    const { data } = recordedReplay();
    const deaths = indexReplay(data).events.filter(located);
    const grid = battlefieldGrid(data, deaths);
    const center = { x: 740, z: 3000 };
    const events = [
      [0, 0],
      [300, 400],
      [500, 0],
      [0, -500.01],
      [400, 400],
    ].map(([dx, dz], i) => ({
      ...deaths[i]!,
      position: { ...deaths[i]!.position, x: center.x + dx!, z: center.z + dz! },
    }));
    expect(grid.cell(events[1]!.position)).not.toBe(grid.cell(center));
    const area = circleLosses(grid, events, center);
    expect(area.events).toEqual(events.slice(0, 3));
    expect(circleLosses(grid, events, center, 400).events).toEqual(events.slice(0, 1));
    expect(circleLosses(grid, events, center, 600).events).toEqual(events);
    expect(area.value).toBe(events.slice(0, 3).reduce((sum, e) => sum + e.victim.cost, 0));
    expect(circleLosses(grid, deaths, { x: 4720, z: 2710 })).toMatchObject({
      value: 5550,
      alpha: 2065,
      bravo: 3485,
      events: { length: 61 },
    });
    expect(circleLosses(grid, deaths, { x: 0, z: 0 })).toMatchObject({ value: 0, events: [] });
    expect(lossHotspots(grid, deaths)[0]).toMatchObject({
      key: 'H10',
      value: 6300,
      alpha: 2750,
      bravo: 3550,
    });
    const hotspots = lossHotspots(grid, deaths, 600);
    for (const [i, spot] of hotspots.entries()) {
      expect(spot.value).toBeLessThanOrEqual(hotspots[i - 1]?.value ?? Infinity);
      expect(spot.value).toBe(circleLosses(grid, deaths, spot.center, 600).value);
    }
  });
  it('paints continuous round strokes without gaps, double counting or bridging strokes', () => {
    const { data } = recordedReplay();
    const deaths = indexReplay(data).events.filter(located);
    const grid = battlefieldGrid(data, deaths);
    const points = [
      [2000, 1100],
      [3100, 1000],
      [2000, 1100.1],
      [3000, 2000],
      [2800, 3000],
    ];
    const events = points.map(([x, z], i) => ({
      ...deaths[i]!,
      position: { ...deaths[i]!.position, x: x!, z: z! },
    }));
    const a = { x: 1000, z: 1000 },
      b = { x: 3000, z: 1000 },
      c = { x: 3000, z: 3000 };
    const strokes = [
      [a, b, a, b],
      [{ x: 1000, z: 3000 }, c],
    ].map((points) => ({ points, radius: 100, erase: false }));
    const area = selectionLosses(grid, events, { center: c, strokes }, 100);
    expect(area.events).toEqual([events[0], events[1], events[4]]);
    expect(area.value).toBe(area.events.reduce((sum, event) => sum + event.victim.cost, 0));
    expect(
      selectionLosses(grid, events, {
        center: c,
        strokes: strokes.map((s) => ({ ...s, radius: 200 })),
      }).events,
    ).toHaveLength(4);
    const erase = { points: [b, c], radius: 100, erase: true };
    const dab = { points: [b], radius: 120, erase: false };
    const selected = (...edits: (typeof erase)[]) =>
      selectionLosses(grid, events, { center: c, strokes: [...strokes, ...edits] }).events;
    expect(selected(erase)).toEqual([events[0], events[4]]);
    expect(selected(erase, dab)).toEqual(area.events);
    expect(selected(erase, dab, erase)).toEqual(selected(erase));
    expect(
      selectionLosses(grid, events, { center: c, full: true, strokes: [erase] }).events,
    ).toEqual([events[0], events[2], events[4]]);
  });
  it('leaves zero density transparent in both scales and preserves the map below peaks', () => {
    const array = new Uint8ClampedArray(12);
    const ctx = {
      createImageData: () => ({ data: array }),
      putImageData: () => {},
    } as unknown as CanvasRenderingContext2D;
    for (const mode of ['linear', 'log'] as const) {
      paintDensity(
        ctx,
        { field: Float32Array.from([0, 15, 100]), width: 3, height: 1, peak: 100 },
        100,
        mode,
      );
      expect(array[3]).toBe(0);
      expect(array[7]).toBeGreaterThan(0);
      expect(array[7]).toBeLessThan(array[11]!);
      expect(array[11]).toBeLessThan(255);
    }
  });
  it.each([
    ['10006426', 534, 65280],
    ['10006836', 379, 48565],
  ] as const)('conserves every recorded loss at all viewport widths in #%s', (fid, n, value) => {
    const { data } = recordedReplay(fid);
    const { events } = indexReplay(data);
    for (const max of [4, 7, 12, 19, 24, 48]) {
      const dist = lossWindows(events, { start: 0, end: data.duration }, max);
      expect(dist.count).toBeLessThanOrEqual(max);
      expect(dist.totals.total).toBe(value);
      expect(dist.rows.reduce((n, r) => n + r.total, 0)).toBe(value);
      const entries = dist.rows.flatMap((row) => row.cells.flatMap((c) => c.events));
      expect(entries).toHaveLength(n);
      expect(new Set(entries.map((e) => e.victimId)).size).toBe(n);
      expect(dist.peak.value).toBe(Math.max(...dist.totals.cells.map((c) => c.value)));
    }
    const positions = events.filter(located);
    const grid = battlefieldGrid(data, positions);
    const cells = cellsFor(grid, positions);
    if (fid === '10006426') {
      expect(grid.scene?.slug).toBe('baltiisk');
      expect(cells[0]).toMatchObject({ key: 'H6', value: 10290, alpha: 5240, bravo: 5050 });
      expect(cells[0]?.events).toHaveLength(91);
    } else {
      expect(grid.scene?.slug).toBe('oil-refinery');
      expect(cells).toEqual([]);
      expect(grid.objectives).toHaveLength(11);
    }
  });
  it('counts a boundary once and respects ranges opened by a chart selection', () => {
    const first = indexReplay(recordedReplay().data).events[0]!;
    const events = [0, 60, 61, 120, 121].map((second) => ({ ...first, second }));
    expect(
      lossWindows(events, { start: 0, end: 120 }, 2).totals.cells.map((c) => c.events.length),
    ).toEqual([2, 2]);
    expect(
      lossWindows(events, { start: 60, end: 120, openStart: true }, 1).totals.cells[0]?.events.map(
        (e) => e.second,
      ),
    ).toEqual([61, 120]);
  });
});
