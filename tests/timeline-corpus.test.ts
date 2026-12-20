import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { buildReplayTimeline, object } from '@ba/shared';
import {
  loadOfflineFixtureManifest,
  readOfflineFixtureRecords,
} from '../apps/server/src/dev/offline-fixtures';
import { loadGameFixtures } from '../apps/server/src/dev/game-fixtures';
import { recordedReplay } from './timeline-fixture';
import { battlefieldGrid, cellsFor, located } from '../apps/web/src/features/timeline/density';
import { indexReplay } from '../apps/web/src/features/timeline/model';

describe('archived official replay corpus', () => {
  it('checks every recorded stream against its replay, including out-of-bounds aircraft and final ticks', async () => {
    const records = await loadGameFixtures(resolve('tests/fixtures/game-api'));
    const metas = records.filter((r) => r.key.startsWith('official:meta:') && r.value);
    expect(metas.length).toBeGreaterThanOrEqual(12);
    let decoded = 0,
      positioned = 0;
    for (const raw of metas) {
      const { data, stream } = recordedReplay(String(object(raw.value).id));
      const { duration, frames, points, sorties, replayDeaths, moments } = data;
      expect(frames.at(-1)?.second).toBe(duration);
      expect(points.at(-1)?.second).toBe(duration);
      expect(frames.length).toBeLessThanOrEqual(86401);
      expect(
        frames.every(
          (p, i) =>
            Object.values(p).every(Number.isFinite) &&
            p.alpha >= 0 &&
            p.bravo >= 0 &&
            (!i || p.second > frames[i - 1]!.second),
        ),
      ).toBe(true);
      expect(moments.every((m) => m.start >= 0 && m.end >= m.start && m.end <= duration)).toBe(
        true,
      );
      expect(sorties.filter((u) => u.death !== null)).toHaveLength(replayDeaths.length);
      expect(sorties.every((s) => s.icon && s.baseName && !s.unit.startsWith('Unit #'))).toBe(true);
      expect(
        sorties.every((s) =>
          s.options.every((id) => data.optionDetails?.[id]?.unitId === s.unitId),
        ),
      ).toBe(true);
      const { events } = indexReplay(data);
      const known = events.filter(located);
      expect(events.every((e) => e.victim.death === e.second)).toBe(true);
      expect(sorties.reduce((s, u) => s + u.killValue, 0)).toBe(
        events.reduce((s, e) => s + (e.friendly || !e.killer ? 0 : e.victim.cost), 0),
      );
      expect(points.reduce((s, p) => s + p.alphaLoss + p.bravoLoss, 0)).toBe(
        events.reduce((s, e) => s + e.victim.cost, 0),
      );
      if (stream) {
        decoded++;
        positioned += known.length;
        expect(known.length, raw.key).toBeGreaterThanOrEqual(events.length * 0.99);
        expect(known.every((e) => e.position.ageSeconds >= 0 && e.position.ageSeconds <= 5)).toBe(
          true,
        );
        const grid = battlefieldGrid(data, known);
        const cells = cellsFor(grid, known);
        expect(cells.reduce((s, c) => s + c.events.length, 0)).toBe(known.length);
        expect(cells.reduce((s, c) => s + c.value, 0)).toBe(
          known.reduce((s, e) => s + e.victim.cost, 0),
        );
        expect(
          cells.every((c) => c.col >= 0 && c.row >= 0 && c.col < grid.columns && c.row < grid.rows),
        ).toBe(true);
      } else expect(known.length).toBe(0);
    }
    expect(decoded).toBeGreaterThanOrEqual(11);
    expect(positioned).toBeGreaterThanOrEqual(2769);
    const saved = recordedReplay('10006426').data;
    expect(saved.streamOrigin).toBe('download');
    expect(saved.replayDeaths.filter((e) => e.position)).toHaveLength(534);
    expect(saved.sorties.filter((u) => u.returnedAt !== null)).toHaveLength(179);
    expect(recordedReplay('10196744').data.duration).toBe(306);
  });
  it('never reverse-calculates a timeline from a BATrace report, even with timed units', async () => {
    const directory = resolve('tests/fixtures/batrace/offline');
    const manifest = await loadOfflineFixtureManifest(directory);
    const keys = new Set(manifest.matches.map((id) => 'match:' + id));
    let checked = 0;
    for await (const record of readOfflineFixtureRecords(directory, manifest, keys)) {
      if (!record.value) continue;
      expect(buildReplayTimeline(record.value).status, record.key).toBe('unavailable');
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });
});
