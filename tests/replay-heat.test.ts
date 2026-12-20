import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { MAP_NAMES } from '@ba/shared';
import { indexReplay } from '../apps/web/src/features/timeline/model';
import { lossWindows } from '../apps/web/src/features/timeline/loss-windows';
import {
  battlefieldGrid,
  cellsFor,
  located,
  paintDensity,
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
