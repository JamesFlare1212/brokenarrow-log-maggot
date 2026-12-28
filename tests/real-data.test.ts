import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Match } from '@ba/contracts';
import {
  loadRealData,
  prepareRealData,
  realMatchFacts,
  seedRealData,
  writeRealLogs,
  type RealData,
  type RealDataManifest,
} from '../apps/server/src/dev/real-data';
import { realDataTemplate } from './fixtures/real-profile';
import { LogArchive } from '../apps/server/src/logs/archive';
import { LogParser, logGameVersion } from '../apps/server/src/logs/parser';
import { Database } from '../apps/server/src/storage/database';
import { BatraceClient } from '../apps/server/src/network/client';
import { Analyzer } from '../apps/server/src/players/analyzer';
import { TrackerService } from '../apps/server/src/players/tracker';

const fixtures = resolve('tests/fixtures/real');
const databases: Database[] = [];
const clients: BatraceClient[] = [];
let data: RealData;
let manifest: RealDataManifest;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
async function temporary(): Promise<string> {
  const directory = await mkdtemp(join(dirname(realDataTemplate(fixtures)), 'real-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
function database(file = ':memory:'): Database {
  const db = new Database(file);
  databases.push(db);
  return db;
}
beforeAll(async () => {
  ({ data, manifest } = await loadRealData(fixtures));
});
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
  for (const db of databases.splice(0)) db.close();
});

describe('captured local real data', () => {
  it('extends the October capture without changing any original rows, log events or parser evidence', () => {
    expect(manifest.source).toEqual({
      logFiles: 296,
      logBytes: 465963212,
      databaseMatches: 13,
      databasePlayers: 600,
    });
    expect(manifest.expected).toEqual({
      sessions: 552,
      uniqueFids: 222,
      withoutFid: 329,
      logMatches: 551,
      seededMatches: 551,
    });
    expect(data.tables.api_cache).toHaveLength(399);
    const originalLogs = data.logs.map((log) => {
      const [timestamp, header, ...events] = log.content.split('\n');
      expect(timestamp).toMatch(/^\[\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}\]$/);
      expect(logGameVersion(header!)).toBeTruthy();
      return { ...log, content: events.join('\n') };
    });
    const originalFiles = manifest.files.map((file, index) => {
      const { content } = originalLogs[index]!;
      const matches = new Map<string, Match>();
      const parser = new LogParser((event) => {
        if (event.type === 'ended' || event.type === 'metadata')
          matches.set(event.match.sessionId, event.match);
      });
      parser.reset(file.path);
      parser.feed(content.split('\n'), true);
      const current = parser.snapshot().current;
      if (current) matches.set(current.sessionId, current);
      return {
        ...file,
        eventSha256: hash(content),
        eventLines: file.eventLines - 2,
        matchFactsSha256: hash(realMatchFacts(matches.values())),
      };
    });
    const increment = data.tables.api_cache!.slice(367);
    expect(
      increment.filter((row) => String(row.key).startsWith('amatch:')).map((row) => row.key),
    ).toEqual(['amatch:10284444', 'amatch:10284876', 'amatch:10285126']);
    expect(increment.filter((row) => String(row.key).startsWith('analysis:'))).toHaveLength(29);
    const latest = data.tables.api_cache!.slice(340, 367);
    expect(
      latest.filter((row) => String(row.key).startsWith('amatch:')).map((row) => row.key),
    ).toEqual(['amatch:10266722', 'amatch:10267198', 'amatch:10267773']);
    expect(latest.filter((row) => String(row.key).startsWith('analysis:'))).toHaveLength(24);
    expect(
      hash(
        JSON.stringify({
          ...data,
          capturedAt: 1796520925474,
          tables: { ...data.tables, api_cache: data.tables.api_cache!.slice(0, 340) },
          logs: originalLogs.slice(0, 293),
        }),
      ),
    ).toBe('07f6d0b7411a39edc1f7d86f9640fbd4d6591026971140c2f5dce1b01962fe9e');
    const added = data.tables.api_cache!.slice(101, 340);
    for (const [prefix, count] of [
      ['analysis:', 206],
      ['info:', 23],
      ['myMatches:', 10],
    ] as const)
      expect(added.filter((row) => String(row.key).startsWith(prefix))).toHaveLength(count);
    expect(
      hash(
        JSON.stringify({
          ...data,
          capturedAt: 1796516496260,
          logs: originalLogs.slice(0, 293),
          tables: { ...data.tables, api_cache: data.tables.api_cache!.slice(0, 101) },
        }),
      ),
    ).toBe('22a246142e4832b2f79ae1e02a5132026c864f9d851b1f4989ea445b94139298');
    expect(hash(JSON.stringify(originalFiles.slice(0, 293)))).toBe(
      '2188db154305d4c230208e19e6dfbc0e527ea35fac34ae5d372b3e150d7078a3',
    );
    expect(
      hash(
        JSON.stringify({
          ...data,
          capturedAt: 1793469013879,
          tables: { ...data.tables, api_cache: data.tables.api_cache!.slice(0, 28) },
          logs: originalLogs.slice(0, 272),
        }),
      ),
    ).toBe('aee952f0237039964968c168864f4a40d2e80267748788b7d72de4f299690d89');
    expect(hash(JSON.stringify(originalFiles.slice(0, 272)))).toBe(
      '3c6ce1ea22510f996e51872d729cc533c9b4da95599576ba423eb381b2f0d265',
    );
    expect(data.logs.at(-1)?.path).toBe('Gamelog__2026_12_23__23_19.log');
  });

  it('preserves the latest small rosters, game without points, and estimated duration as recorded', () => {
    const log = data.logs.find((log) => log.path === 'Gamelog__2026_10_30__21_15.log')!;
    const matches = new Map<string, Match>();
    const parser = new LogParser((event) => {
      if (event.type === 'ended' || event.type === 'metadata')
        matches.set(event.match.sessionId, event.match);
    });
    parser.reset(log.path);
    parser.feed(log.content.split('\n'), true);
    const current = parser.snapshot().current;
    if (current) matches.set(current.sessionId, current);
    const pve = [...matches.values()].filter((match) => match.mode === 'pve');
    expect(pve.map((match) => match.fid)).toEqual(['9483280', '9483782', '9484215', '9484264']);
    for (const match of pve)
      expect(match).toMatchObject({
        outcome: 'unknown',
        winnerTeamId: null,
        eloBefore: null,
        eloAfter: null,
      });
    expect(
      [...matches.values()].map((match) => ({
        fid: match.fid,
        map: match.map,
        players: match.players.length,
        durationSec: match.durationSec,
        durationSource: match.durationSource,
        points: match.points,
      })),
    ).toEqual([
      {
        fid: '9483280',
        map: 'Coast',
        players: 4,
        durationSec: 2910,
        durationSource: 'log',
        points: 1389.607,
      },
      {
        fid: '9483782',
        map: 'Oil refinery',
        players: 2,
        durationSec: 2070,
        durationSource: 'log',
        points: 2778.667,
      },
      {
        fid: '9484215',
        map: 'Coast',
        players: 2,
        durationSec: 50,
        durationSource: 'log',
        points: null,
      },
      {
        fid: '9484264',
        map: 'Coast',
        players: 2,
        durationSec: 2901,
        durationSource: 'log',
        points: 1425.692,
      },
      {
        fid: '9484902',
        map: 'Coal Mountain',
        players: 10,
        durationSec: 1155,
        durationSource: 'log',
        points: 5109.309,
      },
      {
        fid: '9485138',
        map: 'Baltiisk',
        players: 10,
        durationSec: 1556,
        durationSource: 'log',
        points: 6532.247,
      },
      {
        fid: '9485454',
        map: 'River',
        players: 10,
        durationSec: 934,
        durationSource: 'estimated',
        points: 3985.521,
      },
    ]);
  });

  it('matches the frozen parser facts for every original log and contains no credentials or local paths', () => {
    expect(data.logs).toHaveLength(manifest.source.logFiles);
    expect(manifest.source.logBytes).toBeGreaterThan(400_000_000);
    expect(manifest.expected.logMatches).toBeGreaterThan(400);
    let sessions = 0;
    let withoutFid = 0;
    const fids = new Set<string>();
    for (const [index, log] of data.logs.entries()) {
      const metadata = manifest.files[index]!;
      expect(log.path).toBe(metadata.path);
      expect(hash(log.content)).toBe(metadata.eventSha256);
      const matches = new Map<string, Match>();
      const parser = new LogParser((event) => {
        if (event.type === 'ended' || event.type === 'metadata')
          matches.set(event.match.sessionId, event.match);
      });
      parser.reset(log.path);
      parser.feed(log.content.split('\n'), true);
      const current = parser.snapshot().current;
      if (current) matches.set(current.sessionId, current);
      expect(hash(realMatchFacts(matches.values())), log.path).toBe(metadata.matchFactsSha256);
      sessions += matches.size;
      for (const match of matches.values()) {
        expect(match.clientVersion).toBe(logGameVersion(log.content.split('\n', 2)[1]!));
        if (match.fid) fids.add(match.fid);
        else withoutFid++;
      }
    }
    expect(manifest.matchFids).toEqual(
      [...new Set([...fids, ...data.tables.matches!.map((row) => String(row.fid))])].sort(),
    );
    expect({ sessions, withoutFid, uniqueFids: fids.size }).toEqual({
      sessions: manifest.expected.sessions,
      withoutFid: manifest.expected.withoutFid,
      uniqueFids: manifest.expected.uniqueFids,
    });
    const inspect = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(inspect);
        return;
      }
      if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
          if (
            /authorization|cookie|password|secret|credential|privateheaders|token|api[_-]?key/i.test(
              key,
            )
          )
            throw new Error('Private field in the fixture');
          inspect(child);
        }
      }
    };
    inspect(data);
    for (const rows of Object.values(data.tables))
      for (const row of rows) if (typeof row.payload === 'string') inspect(JSON.parse(row.payload));
    expect(JSON.stringify(data)).not.toMatch(/[A-Z]:\\\\/i);
    for (const row of data.tables.api_cache!.slice(101)) {
      const payload = String(row.payload);
      if (
        /\bBearer\s+[\w.+/=-]+|\beyJ[\w-]+\.[\w-]+\.[\w-]+|-----BEGIN [^-]*PRIVATE KEY|[A-Z]:[\\/]|\\\\\\\\|\/(?:Users|home|root|etc|tmp|mnt|var|opt)\/|https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b\d{1,3}(?:\.\d{1,3}){3}\b/i.test(
          payload,
        )
      )
        throw new Error(`Unexpected private or network identifier in ${row.key}`);
    }
  });

  it('scans the entire real corpus and deduplicates repeated recovery', async () => {
    const dir = join(realDataTemplate(fixtures), 'GameLogs');
    const db = database();
    const changed = vi.fn();
    await new LogArchive(db, changed).scan(dir);
    const matches = db.matches();
    const local = matches.filter((match) => !match.fid);
    expect(matches).toHaveLength(manifest.expected.logMatches);
    expect(matches.filter((match) => match.fid)).toHaveLength(manifest.expected.uniqueFids);
    expect(local).toHaveLength(manifest.expected.withoutFid);
    const fetchImpl = vi.fn<typeof fetch>();
    const client = new BatraceClient(db, { fetch: fetchImpl }, '4.5.4');
    clients.push(client);
    const tracker = new TrackerService(db, client, new Analyzer(client, db));
    for (const match of local)
      expect(tracker.localDetail(match.id)).toMatchObject({
        id: match.id,
        fid: null,
        players: match.players,
        points: match.points,
        durationSec: match.durationSec,
        outcome: match.outcome,
        mode: match.mode,
      });
    expect(() => tracker.localDetail('local:missing')).toThrow('Local match not found');
    expect(fetchImpl).not.toHaveBeenCalled();
    const ids = matches.map((match) => match.id);
    await new LogArchive(db, changed).scan(dir);
    expect(db.matches().map((match) => match.id)).toEqual(ids);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('merges real API records and all local logs while preserving scores and account views', async () => {
    const dir = join(realDataTemplate(fixtures), 'GameLogs');
    const db = database();
    seedRealData(db, data, dir);
    const originals = db.matches(data.activeAccountId || undefined);
    expect(originals).toHaveLength(manifest.source.databaseMatches);
    await new LogArchive(db).scan(dir);
    expect(db.matches()).toHaveLength(manifest.expected.seededMatches);
    for (const original of originals) {
      const merged = db.match(original.id, data.activeAccountId)!;
      expect(merged).toMatchObject({
        source: original.source,
        outcome: original.outcome,
        mode: original.mode,
        eloBefore: original.eloBefore,
        eloAfter: original.eloAfter,
      });
      for (const player of original.players)
        expect(merged.players.find((candidate) => candidate.id === player.id)).toMatchObject(
          player,
        );
    }
    expect(db.config()).toMatchObject({
      logDir: dir,
      decksDir: join(dirname(dir), 'Decks'),
      replaySaveDir: join(dirname(dir), 'recordings'),
      autoQueryCurrentMatch: false,
      banPollEnabled: false,
      matchSyncEnabled: false,
      replayEnabled: false,
    });
    expect(db.state('privateHeaders', null)).toBeNull();
    expect(() => seedRealData(db, data, dir)).toThrow(/empty database/);
  });

  it('serves recorded API analysis and recent matches offline without fetching or inventing missing data', async () => {
    const db = database();
    seedRealData(db, data, '');
    const fetchImpl = vi.fn<typeof fetch>();
    const client = new BatraceClient(db, { fetch: fetchImpl, offline: true }, '4.0.0');
    clients.push(client);
    const id = data.activeAccountId!;
    const analyzer = new Analyzer(client, db);
    const tracker = new TrackerService(db, client, analyzer);
    const cached = db.cache('analysis:' + id, true)!;
    expect(await client.analysisPlayer(id, true)).toMatchObject({
      source: 'stale',
      attempts: 0,
      at: cached.at,
      value: cached.value,
    });
    const profile = await tracker.profile(id, true);
    expect(profile.recentMatches.length).toBeGreaterThan(0);
    expect(profile.info?.stale).toBe(true);
    await expect(
      client.get('/api/missing', 'missing-fixture-response', 1000, { force: true }),
    ).rejects.toThrow(/no recorded response/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('prepares independent writable development profiles without modifying the committed snapshot', async () => {
    const dir = await temporary();
    const template = realDataTemplate(fixtures);
    const one = await prepareRealData(fixtures, dir, template);
    const two = await prepareRealData(fixtures, dir, template);
    expect(one).not.toBe(two);
    const first = database(join(one, 'assistant.sqlite'));
    const second = database(join(two, 'assistant.sqlite'));
    for (const [db, profile] of [
      [first, one],
      [second, two],
    ] as const) {
      expect(db.config()).toMatchObject({
        logDir: join(profile, 'GameLogs'),
        decksDir: join(profile, 'Decks'),
        replaySaveDir: join(profile, 'recordings'),
      });
      expect(db.matches()).toHaveLength(manifest.source.databaseMatches + 9);
      for (const id of [
        '10285126',
        '10284876',
        '10284444',
        '10267773',
        '10267198',
        '10266722',
        '10205642',
        '10205196',
      ]) {
        expect(db.match(id, '75402')).toMatchObject({
          localPlayerId: '75402',
          localPersona: 'JamesFlare',
        });
      }
    }
    const log = data.logs[0]!;
    await writeFile(join(one, 'GameLogs', log.path), 'edited');
    expect(await readFile(join(two, 'GameLogs', log.path), 'utf8')).toBe(log.content);
    expect(first.cache('amatch:9227650', true)).not.toBeNull();
    expect(first.cache('match:9227650', true)).not.toBeNull();
    expect(first.match('10006426')).toMatchObject({
      map: 'Baltiisk',
      mode: 'ranked',
      durationSec: 2700,
    });
    expect(first.state('replayFixture:10006426', null)).toBeNull();
    expect(first.cache('official:meta:10006426', true)?.value).toMatchObject({ id: 10006426 });
    expect(first.cache('official:stream:v1:10205642', true)?.value).toMatchObject({
      fid: '10205642',
    });
    expect(first.cache('match:10006836', true)).not.toBeNull();
    const match = first.matches()[0]!;
    first.deleteMatch(match.id);
    expect(second.match(match.id)).not.toBeNull();
    expect((await loadRealData(fixtures)).manifest.sha256).toBe(manifest.sha256);
  }, 30000);

  it('preserves exclusive writes and finishes in-flight log writes before reporting a collision', async () => {
    const dir = await temporary();
    const log = { path: 'nested/one.log', content: 'original', modifiedAt: 1700000000000 };
    await writeRealLogs({ ...data, logs: [log] }, dir);
    const other = { ...log, path: 'nested/two.log' };
    await expect(
      writeRealLogs({ ...data, logs: [{ ...log, content: 'changed' }, other] }, dir),
    ).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await readFile(join(dir, log.path), 'utf8')).toBe(log.content);
    expect((await stat(join(dir, other.path))).mtimeMs).toBe(other.modifiedAt);
    await expect(
      writeRealLogs({ ...data, logs: [{ ...log, path: '../escape.log' }] }, dir),
    ).rejects.toThrow(/escapes/);
  });
});
