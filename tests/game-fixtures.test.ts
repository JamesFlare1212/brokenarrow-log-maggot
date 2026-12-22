import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { array, object } from '@ba/shared';
import { loadGameFixtures, seedGameFixtures } from '../apps/server/src/dev/game-fixtures';
import { loadReplayFixture } from '../apps/server/src/dev/replay-fixture';
import { Database } from '../apps/server/src/storage/database';
import { BatraceClient, OfflineCacheMiss } from '../apps/server/src/network/client';
import { GameApi } from '../apps/server/src/network/game-api';
import { gameStatistics } from '../apps/server/src/network/statistics';
import { StatusService } from '../apps/server/src/network/status';
import { gameRoutes } from '../apps/server/src/network/game-routes';
import { TraceService } from '../apps/server/src/players/traces';

const source = resolve('tests/fixtures/game-api');
const close: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const f of close.splice(0)) await f();
});
const setup = () => {
  const db = new Database(':memory:');
  const fetch = vi.fn<typeof globalThis.fetch>();
  const client = new BatraceClient(db, { fetch, offline: 'fixture-cache' }, '4.6.2');
  close.push(async () => {
    await client.close();
    db.close();
  });
  return { db, fetch, client, api: new GameApi(client) };
};

describe('official API offline data', () => {
  it('has a real outcome for every archived FID and every documented service family', async () => {
    const records = await loadGameFixtures(source);
    const inventory = new Map(records.map((r) => [r.key, r]));
    const real = JSON.parse(await readFile(resolve('tests/fixtures/real/manifest.json'), 'utf8'));
    for (const fid of real.matchFids) expect(inventory.has(gameRoutes.meta(fid).key)).toBe(true);
    const recipes = Object.values(gameRoutes).filter((route) => typeof route !== 'function');
    for (const { key, path, service } of recipes)
      expect(inventory.get(key)).toMatchObject({ key, path, service });
    expect(
      records.filter((r) => r.key.startsWith('official:stream:') && r.value).length,
    ).toBeGreaterThanOrEqual(10);
    for (const r of records) {
      if (r.value === undefined) expect(r.status).toBeGreaterThanOrEqual(400);
      if (r.key.startsWith('trace:') && r.value)
        expect(Object.keys(object(r.value))).toEqual(['traceCount']);
    }
  });
  it('replays forced lookups and original failures without opening sockets or altering the profile', async () => {
    const { db, client, api, fetch } = setup();
    await seedGameFixtures(db, source);
    const before = db.sql.prepare('SELECT total_changes() AS n').get();
    const health = await new StatusService(db, client, false).probe();
    expect(health).toMatchObject({ state: 'unknown', recorded: true });
    expect(health.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ endpoint: 'meta', ok: true }),
        expect.objectContaining({ endpoint: 'board', status: 401, ok: false }),
      ]),
    );
    expect(health.checks).toHaveLength(31);
    expect(health.checks.find((check) => check.endpoint === 'download')).toMatchObject({
      head: true,
      status: 200,
    });
    expect((await api.lookup('steam:76561198107137733'))?.value).toMatchObject({ name: 'Zola' });
    expect((await api.lookup('market:76561198107137733'))?.value).toMatchObject({ name: 'Zola' });
    expect(array(object((await api.recent('8863', true)).value).matches)).toHaveLength(10);
    expect((await gameStatistics(api, true)).leaderboard).toHaveLength(20);
    await expect(api.meta('9485138', true)).rejects.toMatchObject({ status: 404, attempts: 0 });
    await expect(api.meta('123', true)).rejects.toBeInstanceOf(OfflineCacheMiss);
    await expect(client.game(gameRoutes.board, 1, { force: true })).rejects.toMatchObject({
      status: 401,
      attempts: 0,
    });
    const traces = new TraceService(db, client);
    expect(await traces.query({ id: '31462', sync: true })).toMatchObject({
      players: [{ count: 1, banned: false }],
    });
    expect(await traces.query({ id: '8863', sync: true })).toMatchObject({
      players: [{ count: 0, banned: false }],
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(db.sql.prepare('SELECT total_changes() AS n').get()).toEqual(before);
    expect(db.matches()).toEqual([]);
  });
  it('cross-checks an independent local ZIP against all official events without seeding it', async () => {
    const local = await loadReplayFixture(resolve('tests/fixtures/replay'));
    const entry = (await loadGameFixtures(source)).find(
      (r) => r.key === 'official:meta:' + local!.manifest.fightId,
    );
    const events = (details: unknown) =>
      array(object(details).UnitDeaths)
        .map(object)
        .map((e) => [e.Time, e.KillerNetId, e.VictimNetId].map(String));
    const recorded = events(object(entry!.value).details);
    expect(recorded).toHaveLength(534);
    expect(events(local!.model.Details)).toEqual(recorded);
  });
  it('rejects missing shards, corrupt bytes, mismatched inventories and invalid payloads atomically', async () => {
    const root = resolve('.test-data/game-fixture-tests');
    await mkdir(root, { recursive: true });
    const folder = await mkdtemp(join(root, 'temp-'));
    close.push(async () => rm(folder, { recursive: true, force: true }));
    const directory = join(folder, 'game-api');
    const { db } = setup();
    await seedGameFixtures(db, directory);
    await mkdir(directory);
    await mkdir(join(folder, 'real'));
    await copyFile(
      resolve('tests/fixtures/real/manifest.json'),
      join(folder, 'real/manifest.json'),
    );
    await copyFile(join(source, 'manifest.json'), join(directory, 'manifest.json'));
    await expect(seedGameFixtures(db, directory)).rejects.toMatchObject({ code: 'ENOENT' });
    const filename = join(directory, 'responses.json.gz');
    await writeFile(filename, Buffer.from('broken'));
    await expect(seedGameFixtures(db, directory)).rejects.toThrow(/checksum/);
    const manifest = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf8'));
    await copyFile(join(source, 'responses.json.gz'), filename);
    await writeFile(join(directory, 'manifest.json'), JSON.stringify({ ...manifest, streams: [] }));
    await expect(seedGameFixtures(db, directory)).rejects.toThrow(/inventory/);
    const records = await loadGameFixtures(source);
    records.find((r) => r.key === 'trace:8863')!.value = { traceCount: -1 };
    const bytes = gzipSync(JSON.stringify(records));
    await writeFile(filename, bytes);
    await writeFile(
      join(directory, 'manifest.json'),
      JSON.stringify({ ...manifest, sha256: createHash('sha256').update(bytes).digest('hex') }),
    );
    await expect(seedGameFixtures(db, directory)).rejects.toThrow(/trace count/);
    for (const table of ['api_cache', 'players', 'community_traces'])
      expect(db.sql.prepare('SELECT COUNT(*) AS n FROM ' + table).get()!.n).toBe(0);
    expect(db.state('recordedGameFailures', null)).toBeNull();
  });
});
