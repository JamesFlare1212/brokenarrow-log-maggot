import { mkdtemp, rm, writeFile, mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { object } from '@ba/shared';
import { gameReplayDirectory, DownloadedReplays } from '../apps/server/src/replays/downloads';
import { decodeReplayArchive } from '../apps/server/src/replays/archive';
import { ReplayTimelineService } from '../apps/server/src/replays/timeline';
import { zipCreate } from '../apps/server/src/decks/zip';
import { BatraceClient } from '../apps/server/src/network/client';
import { GameApi } from '../apps/server/src/network/game-api';
import { Database } from '../apps/server/src/storage/database';
import { stream } from './replay-stream-fixture';
import { recordedReplay, responses } from './timeline-fixture';

const fid = '10205642',
  raw = recordedReplay(fid).raw,
  meta = object(raw.value);
const summary = object(responses.get('official:replay:' + fid)?.value);
const key = 'official:stream:v1:' + fid;
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanups.splice(0)) await fn();
});

async function archive(patch: Record<string, unknown> = {}) {
  const json = (v: unknown) => Buffer.from(JSON.stringify(v));
  const entries = [
    ['manifest.json', json({ formatVersion: 1, streamPath: 'stream/session.bin' })],
    ['metadata.json', json({ fightId: fid, mapId: 26 })],
    [
      'replay_model.json',
      json({ Id: Number(fid), IsPublic: true, Details: meta.details, ...patch }),
    ],
    ['stream/session.bin', stream],
  ] as const;
  const files = entries.map(([name, data], i) => ({
    name: String(i).repeat(name.length - 4) + '.dek',
    data,
  }));
  const bytes = await zipCreate(files);
  for (const [i, { name }] of files.entries()) {
    const local = bytes.indexOf(name),
      central = bytes.lastIndexOf(name);
    if (local < 0 || central <= local) throw Error('Missing ZIP header');
    bytes.write(entries[i]![0], local);
    bytes.write(entries[i]![0], central);
  }
  return bytes;
}

async function setup(http?: typeof fetch) {
  const root = resolve('.test-data/replay-downloads');
  await mkdir(root, { recursive: true });
  const home = await mkdtemp(join(root, 'profile-'));
  const dir = gameReplayDirectory(home);
  await mkdir(dir, { recursive: true });
  const db = new Database(':memory:');
  const network = vi.fn<typeof fetch>(
    http ??
      (async () => {
        throw Error('Unexpected request');
      }),
  );
  const client = new BatraceClient(
    db,
    { offline: http ? false : 'fixture-cache', fetch: network },
    '4.6.2',
    () => raw.at + 60_000,
    async () => {},
    () => 0,
  );
  const service = new ReplayTimelineService(new GameApi(client), db, dir);
  db.saveCache('official:meta:' + fid, meta, 120000, raw.at);
  const save = (patch: object) =>
    db.saveCache('official:replay:' + fid, { ...summary, ...patch }, 120000, raw.at);
  save({});
  cleanups.push(async () => {
    await client.close();
    db.close();
    await rm(home, { recursive: true, force: true });
  });
  return { db, service, dir, save, network, local: new DownloadedReplays(dir) };
}

describe('official replays in the game download directory', () => {
  it('supports the Windows game location without embedding an account name', () => {
    expect(gameReplayDirectory('profile')).toBe(
      join(
        'profile',
        'AppData',
        'LocalLow',
        'SteelBalalaikaStudio',
        'BrokenArrow',
        'Downloads',
        'Replays',
      ),
    );
  });
  it('uses an exact regional file after an offline miss, handles partial writes and never stores the ZIP', async () => {
    const { db, service, network, dir, local } = await setup();
    const file = join(dir, 'ru_fight_' + fid + '.replay.zip');
    const bytes = await archive();
    await writeFile(join(dir, 'fight_' + fid + '1.replay.zip'), bytes);
    await writeFile(join(dir, 'unrelated_' + fid + '.replay.zip'), bytes);
    await writeFile(file, bytes.subarray(0, 100));
    expect(await local.read('../' + fid, meta)).toBeNull();
    expect((await service.timeline(fid, true)).data?.streamStatus).toBe('unavailable');
    await writeFile(file, bytes);
    const [a, b] = await Promise.all([service.timeline(fid, true), service.timeline(fid, true)]);
    expect(a.data?.streamOrigin).toBe('download');
    expect(a.data?.streamStatus).toBe('ready');
    expect(a.data?.replayDeaths.filter((e) => e.position).map((e) => e.position)).toEqual([
      { x: 5644.8837890625, z: 1307.7109375, ageSeconds: 0.099 },
    ]);
    expect(a.data?.sorties.find((u) => u.netId === '173428')?.returnedAt).toBe(99.4);
    expect(a.data?.replayDeaths).toEqual(b.data?.replayDeaths);
    expect(network).not.toHaveBeenCalled();
    expect(db.cache(key, true)).toBeNull();
    expect(await readFile(file)).toEqual(bytes);
    db.sql.prepare('DELETE FROM api_cache').run();
    const offline = await service.timeline(fid, false);
    expect(offline).toMatchObject({
      source: 'local',
      status: 'ready',
      data: { streamOrigin: 'download' },
    });
    expect(offline.data?.replayDeaths).toEqual(a.data?.replayDeaths);
  });
  it('checks public status, timing, game identity and individual deaths on every metadata revision', async () => {
    const { dir, local, save, service } = await setup();
    const file = join(dir, 'fight_' + fid + '.replay.zip');
    for (const patch of [
      { IsPublic: false },
      { Id: 10006836 },
      { PossibleTimeToDownloadReplay: '2100-01-01T00:00:00Z' },
    ]) {
      await writeFile(file, await archive(patch));
      expect(await local.read(fid, meta)).toBeNull();
    }
    const bytes = await archive();
    await writeFile(file, bytes);
    expect(await local.read(fid, meta)).not.toBeNull();
    const other = structuredClone(meta) as { details: { UnitDeaths: { Time: string }[] } };
    other.details.UnitDeaths[0]!.Time = '1';
    expect(await local.read(fid, other)).toBeNull();
    await expect(decodeReplayArchive(bytes, fid, other)).rejects.toThrow('identity');
    save({ isPublic: false });
    expect((await service.timeline(fid)).data?.streamStatus).toBe('private');
    save({ possibleTimeToDownloadReplay: '2099-01-01T00:00:00Z' });
    expect((await service.timeline(fid)).data?.streamStatus).toBe('pending');
  });
  it('tries the game host then its official mirror before loading a saved copy, without sending private headers', async () => {
    const bytes = await archive();
    const { db, network, service, dir } = await setup(async (url) =>
      String(url).includes('.r2.dev/')
        ? new Response(Uint8Array.from(bytes))
        : new Response('Expired', { status: 404 }),
    );
    db.setState('privateHeaders', { 'X-Private-Test': 'private' });
    await writeFile(join(dir, 'fight_' + fid + '.replay.zip'), bytes);
    expect((await service.timeline(fid, false, true)).data?.streamOrigin).toBe('service');
    expect(network.mock.calls.map(([url]) => new URL(String(url)).hostname)).toEqual([
      'replays.brokenarrowgame.tech',
      'pub-a42fc71ab912452e8518924f70e2d5b4.r2.dev',
    ]);
    for (const [, init] of network.mock.calls)
      expect(new Headers(init?.headers).has('X-Private-Test')).toBe(false);
    expect(db.cache(key, true)?.value).toMatchObject({ fid, refunds: { 173428: 99.4 } });
  });
  it('keeps an HTTP denial distinct from a missing game archive', async () => {
    const { network, service, dir } = await setup(
      async () => new Response('Forbidden', { status: 403 }),
    );
    await writeFile(join(dir, 'fight_' + fid + '.replay.zip'), await archive());
    expect((await service.timeline(fid, false, true)).data?.streamStatus).toBe('private');
    expect(network).toHaveBeenCalledTimes(1);
  });
});
