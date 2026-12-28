import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rpcSchemas } from '@ba/contracts';
import { emptyMatch, buildReplayTimeline, replayVersion } from '@ba/shared';
import { Application } from '../apps/server/src/app';
import { createBrowserProfile } from './fixtures/real-profile';
import { Database } from '../apps/server/src/storage/database';
import { BatraceClient, type HttpPort } from '../apps/server/src/network/client';
import { Analyzer } from '../apps/server/src/players/analyzer';
import { TrackerService } from '../apps/server/src/players/tracker';
import { canDownloadReplay, decodeReplayArchive } from '../apps/server/src/replays/archive';
import { recordedReplay, responses } from './timeline-fixture';

const fid = '10205642';
const { raw, stream } = recordedReplay(fid);
const now = raw.at + 60_000;
const cleanups: Array<() => Promise<void>> = [];
function setup(http: HttpPort) {
  const db = new Database(':memory:');
  const client = new BatraceClient(
    db,
    http,
    '4.6.2',
    () => now,
    async () => {},
    () => 0,
  );
  const tracker = new TrackerService(db, client, new Analyzer(client, db));
  cleanups.push(async () => {
    await client.close();
    db.close();
  });
  return { db, client, tracker };
}
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});
const catalog = responses.get('catalog:units')!.value;
const summary = responses.get('official:replay:' + fid)!.value as Record<string, unknown>;
const metaKey = 'official:meta:' + fid;
const endpoint = 'https://api.brokenarrowgame.tech/replay/' + fid;
describe('official replay timeline RPC', () => {
  it('retains exact patch tags and separates a previous price table from recorded costs', () => {
    expect(replayVersion(summary, fid)).toBe('1.5.0.1');
    expect(replayVersion({ id: fid, clientVersion: '1.2.2.1.3.PTEVLD3' }, fid)).toBe(
      '1.2.2.1.3.PTEVLD3',
    );
    expect(replayVersion(summary, '10267773')).toBeUndefined();
    const known = buildReplayTimeline({ ...(raw.value as object), clientVersion: '1.5.0.1' }).data!;
    expect(known.optionDetails?.['1907']?.cost).toBe(70);
    const newer = buildReplayTimeline({ ...(raw.value as object), clientVersion: '1.5.0.2' }).data!;
    expect(newer.clientVersion).toBe('1.5.0.2');
    expect(newer.dataVersion).toBe('1.5.0.2');
    const future = buildReplayTimeline({
      ...(raw.value as object),
      clientVersion: '1.5.0.3',
    }).data!;
    expect(future.dataVersion).toBe('1.5.0.2');
    expect(newer.optionDetails?.['1907']?.cost).toBe(70);
    expect(newer.sorties.map((s) => s.cost)).toEqual(known.sorties.map((s) => s.cost));
    const conflict = buildReplayTimeline(
      { ...(raw.value as object), clientVersion: '1.3.0' },
      { ...stream!, clientVersion: '1.5.0.1' },
    ).data!;
    expect(conflict.optionDetails?.['1907']?.cost).toBeNull();
    expect(conflict.clientVersion).toBeUndefined();
    const wrongBuild = buildReplayTimeline(
      { ...(raw.value as object), clientVersion: '1.5.0.1' },
      { ...stream!, serverBuild: '01.12.2026 10:22:45' },
    ).data!;
    expect(wrongBuild.optionDetails?.['1907']?.cost).toBeNull();
  });
  it('validates input, defaults to a lazy metadata request and never accepts a custom host', () => {
    expect(rpcSchemas['matches.timeline'].parse({ fid })).toEqual({ fid, force: false });
    expect(rpcSchemas['matches.timeline'].parse({ fid, includeStream: true })).toEqual({
      fid,
      force: false,
      includeStream: true,
    });
    for (const input of [
      { fid: 'local:1' },
      { fid: '' },
      { fid, force: 'true' },
      { fid, includeStream: 'yes' },
      {},
    ])
      expect(rpcSchemas['matches.timeline'].safeParse(input).success).toBe(false);
  });
  it('upgrades a positions-only cache for logistics and reuses an analyzed projection', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 404 }));
    const { db, tracker } = setup({ fetch });
    db.saveCache(metaKey, raw.value, 120000, now);
    db.saveCache('official:replay:' + fid, summary, 120000, now);
    const key = 'official:stream:v1:' + fid;
    db.saveCache(key, stream, 120000, now);
    expect(await tracker.supply(fid)).toEqual({ supply: null });
    expect(fetch).toHaveBeenCalledTimes(2);
    const supply = { version: '1.5.0.1', teams: [], captures: [] };
    db.saveCache(key, { ...stream, supply }, 120000, now);
    expect(await tracker.supply(fid)).toEqual({ supply });
    expect(fetch).toHaveBeenCalledTimes(2);
    db.saveCache('official:replay:' + fid, { ...summary, isPublic: false }, 120000, now);
    expect(await tracker.supply(fid)).toEqual({ supply: null });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('reads only official replay facts, caches the validated response and shares concurrent reads', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (url) =>
      Response.json(String(url) === endpoint + '/meta' ? raw.value : catalog),
    );
    const { db, tracker } = setup({ fetch });
    db.setState('privateHeaders', { 'X-Private-Test': 'test-value' });
    db.saveCache('match:' + fid, { matchInfo: { Data: {}, TotalPlayTimeInSec: 1 } }, 86400000, now);
    expect(tracker.list()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    const [first, second] = await Promise.all([tracker.timeline(fid), tracker.timeline(fid)]);
    expect(first).toMatchObject({
      status: 'ready',
      source: 'network',
      updatedAt: now,
      data: { duration: 2507, streamStatus: 'deferred' },
    });
    expect(first.data?.sorties).toHaveLength(770);
    expect(second.data?.replayDeaths).toHaveLength(405);
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([endpoint + '/meta']);
    const headers = new Headers(fetch.mock.calls[0]![1]!.headers);
    expect(headers.has('X-Private-Test')).toBe(false);
    expect(headers.has('X-Client')).toBe(false);
    expect(first.data?.sorties.every((u) => u.icon)).toBe(true);
    expect((await tracker.timeline(fid)).source).toBe('cache');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(db.cache(metaKey, true)?.value).toEqual(raw.value);
    expect(db.cache('timeline:' + fid, true)).toBeNull();
    expect(tracker.list()).toEqual([]);
    await tracker.timeline(fid, true);
    expect(fetch.mock.calls.filter(([url]) => String(url) === endpoint + '/meta')).toHaveLength(2);
  });
  it('fetches the BATrace unit catalog only for unknown IDs without overriding known names or replay costs', async () => {
    const input = structuredClone(raw.value) as {
      details: {
        Units: Record<string, { ClientId: string; InfoIndex: string }>;
        UnitInfos: { UnitId: string; Cost: string }[];
        FightStatistic: { Data: Record<string, { UnitData: Record<string, { Id: string }> }> };
      };
    };
    const info = input.details.UnitInfos[0]!;
    info.UnitId = '900004';
    for (const [id, link] of Object.entries(input.details.Units)) {
      if (Number(link.InfoIndex) === 0) {
        const unit = input.details.FightStatistic.Data[link.ClientId]?.UnitData[id];
        if (unit) unit.Id = info.UnitId;
      }
    }
    const fetch = vi.fn<typeof globalThis.fetch>(async (url) =>
      Response.json(
        String(url) === endpoint + '/meta'
          ? input
          : {
              units: [
                { id: 900004, hud_name: 'Catalog fallback', role: 11, type: 4, cost: 999999 },
                { id: 1, hud_name: 'Wrong name', type: 2, role: 31 },
              ],
            },
      ),
    );
    const { db, tracker } = setup({ fetch });
    db.setState('privateHeaders', { 'X-Private-Test': 'local' });
    const { data } = await tracker.timeline(fid);
    expect(data?.sorties.find((u) => u.unitId === info.UnitId)).toMatchObject({
      unit: 'Catalog fallback',
      unitClass: 'tank',
      cost: Number(info.Cost),
    });
    expect(data?.sorties.some((u) => u.unit === 'Wrong name')).toBe(false);
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      endpoint + '/meta',
      'https://bot.batrace.top/api/units',
    ]);
    expect(new Headers(fetch.mock.calls[1]![1]!.headers).has('X-Private-Test')).toBe(true);
  });
  it('keeps honest errors for missing replays, without a local-score or BATrace fallback', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('', { status: 404 }));
    const { db, tracker } = setup({ fetch });
    db.saveCache(
      'match:' + fid,
      { matchInfo: responses.get('official:fight:' + fid)!.value },
      86400000,
      now,
    );
    db.setState('replayFixture:' + fid, raw.value);
    expect(await tracker.timeline(fid)).toMatchObject({
      status: 'unavailable',
      data: null,
      reason: 'replay-unavailable',
    });
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([endpoint + '/meta', endpoint]);
    db.saveMatch({ ...emptyMatch(fid, now), mode: 'pve' });
    expect((await tracker.timeline(fid, true)).reason).toBe('unsupported-mode');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('retains stale official metadata after failures without replacing it on a forced invalid refresh', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ ...(raw.value as object), id: 1 }),
    );
    const { db, tracker } = setup({ fetch });
    db.saveCache(metaKey, raw.value, 1, raw.at);
    db.saveCache('catalog:units', catalog, 120000, raw.at);
    expect(await tracker.timeline(fid)).toMatchObject({
      source: 'stale',
      status: 'ready',
      updatedAt: raw.at,
    });
    await expect(tracker.timeline(fid, true)).rejects.toThrow('Invalid response');
    expect(db.cache(metaKey, true, now)?.at).toBe(raw.at);
  });
  it.each([true, 'fixture-cache'] as const)(
    'force reads captured data without network or database mutations in %s mode',
    async (offline) => {
      const fetch = vi.fn<typeof globalThis.fetch>();
      const { db, tracker } = setup({ offline, fetch });
      for (const key of [
        metaKey,
        'official:replay:' + fid,
        'official:stream:v1:' + fid,
        'catalog:units',
      ]) {
        const record = responses.get(key)!;
        db.saveCache(key, record.value, 120000, raw.at);
      }
      const changes = () => db.sql.prepare('SELECT total_changes() AS n').get()!.n;
      const before = changes();
      const result = await tracker.timeline(fid, true);
      expect(result).toMatchObject({
        source: offline === true ? 'stale' : 'cache',
        status: 'ready',
        data: { streamStatus: 'ready' },
      });
      expect(result.data?.replayDeaths.filter((e) => e.position)).toHaveLength(405);
      expect(result.data?.replayDeaths.some((e) => e.track?.length)).toBe(true);
      expect(stream?.refunds).toBeTruthy();
      expect(await tracker.timeline('123', true)).toMatchObject({
        status: 'unavailable',
        data: null,
      });
      expect(changes()).toBe(before);
      expect(fetch).not.toHaveBeenCalled();
    },
  );
  it.each([
    [{ isPublic: false }, 'private'],
    [{ possibleTimeToDownloadReplay: '2100-01-01T12:00:00Z' }, 'pending'],
    [{ possibleTimeToDownloadReplay: 'invalid' }, 'pending'],
    [{ id: 123 }, 'failed'],
  ] as const)(
    'does not request a ZIP for restricted or mismatched metadata %j',
    async (patch, status) => {
      const fetch = vi.fn<typeof globalThis.fetch>(async () =>
        Response.json({ ...summary, ...patch }),
      );
      const { tracker, db } = setup({ fetch });
      db.saveCache(metaKey, raw.value, 120_000, raw.at);
      db.saveCache('catalog:units', catalog, 120_000, raw.at);
      expect(canDownloadReplay({ ...summary, ...patch }, fid, now)).toBe(false);
      const result = await tracker.timeline(fid, false, true);
      expect(result.data?.streamStatus).toBe(status);
      expect(result.data?.replayDeaths).toHaveLength(405);
      expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([endpoint]);
    },
  );
  it('bounds ZIP reads and retains all non-spatial charts when the archive has expired', async () => {
    expect(canDownloadReplay(summary, fid, now)).toBe(true);
    await expect(decodeReplayArchive(Buffer.from('not a zip'), fid, raw.value)).rejects.toThrow(
      'Invalid ZIP',
    );
    const fetch = vi.fn<typeof globalThis.fetch>(async (url) =>
      String(url) === endpoint ? Response.json(summary) : new Response('Expired', { status: 404 }),
    );
    const { tracker, db } = setup({ fetch });
    db.saveCache(metaKey, raw.value, 120000, raw.at);
    db.saveCache('catalog:units', catalog, 120000, raw.at);
    const result = await tracker.timeline(fid, false, true);
    expect(result.data?.streamStatus).toBe('unavailable');
    expect(result.data?.sorties).toHaveLength(770);
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      endpoint,
      'https://replays.brokenarrowgame.tech/replays/fight_10205642.replay.zip',
      'https://pub-a42fc71ab912452e8518924f70e2d5b4.r2.dev/replays/fight_10205642.replay.zip',
    ]);
  });
  it('serves the timeline independently of the recording backend, without a match event', async () => {
    const root = resolve('.test-data/timeline-rpc');
    await mkdir(root, { recursive: true });
    const dir = await mkdtemp(resolve(root, 'app-'));
    const events = vi.fn();
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(raw.value));
    const app = new Application(
      dir,
      {
        version: '4.10.0',
        http: { fetch },
        selectDirectory: async () => null,
        detectLogDirectory: async () => '',
        openPath: async () => {},
        openExternal: async () => {},
        notify: () => {},
      },
      events,
      false,
    );
    cleanups.push(async () => {
      await app.stop();
      await rm(dir, { recursive: true, force: true });
    });
    app.db.saveCache('catalog:units', catalog, 120_000);
    expect(await app.invoke('matches.timeline', { fid })).toMatchObject({
      status: 'ready',
      source: 'network',
    });
    expect(events.mock.calls.some(([event]) => event.type === 'matches')).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await app.invoke('matches.list', {})).toEqual([]);
  });
  it('replays the HTTP response at expiry and refreshes the browser cache', async () => {
    let time = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => time);
    cleanups.push(async () => {
      clock.mockRestore();
    });
    const service = await createBrowserProfile(resolve('tests/fixtures/real'), '4.6.2', () => {});
    const db = new DatabaseSync(resolve(service.directory, 'assistant.sqlite'), { readOnly: true });
    try {
      const expiry = Number(
        db.prepare('SELECT expires_at FROM api_cache WHERE key=?').get(metaKey)!.expires_at,
      );
      for (const [now, source] of [
        [expiry - 1, 'cache'],
        [expiry, 'network'],
        [expiry + 1, 'cache'],
      ] as const) {
        time = now;
        expect(await service.invoke('matches.timeline', { fid, force: false })).toMatchObject({
          status: 'ready',
          source,
          updatedAt: now < expiry ? raw.at : expiry,
          data: { duration: 2507 },
        });
      }
    } finally {
      db.close();
    }
  }, 30000);
});
