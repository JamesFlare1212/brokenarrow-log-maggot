import { afterEach, describe, expect, it, vi } from 'vitest';
import { object, array } from '@ba/shared';
import { BatraceClient } from '../apps/server/src/network/client';
import { gameRoutes as routes, gameOrigins } from '../apps/server/src/network/game-routes';
import { GameApi } from '../apps/server/src/network/game-api';
import { gameStatistics } from '../apps/server/src/network/statistics';
import { StatusService } from '../apps/server/src/network/status';
import { Analyzer } from '../apps/server/src/players/analyzer';
import { TraceService } from '../apps/server/src/players/traces';
import { Database } from '../apps/server/src/storage/database';
import { responses } from './timeline-fixture';

const close: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of close.splice(0)) await cleanup();
});
const fid = '10205642',
  id = '8863',
  steam = '76561198107137733';
const fight = routes.fight(fid),
  meta = routes.meta(fid);
const sample = (key: string) => responses.get(key)!.value;
const byURL = new Map(
  [...responses.values()].map((record) => [
    gameOrigins[record.service as keyof typeof gameOrigins] + record.path,
    record,
  ]),
);
const missing = () => new Response('Not found', { status: 404 });
function setup(handler?: (path: string) => Response | undefined) {
  let time = 1900000000000;
  const db = new Database(':memory:');
  const fetch = vi.fn<typeof globalThis.fetch>(async (url) => {
    const { pathname, search } = new URL(String(url));
    const manual = handler?.(pathname + search);
    if (manual) return manual;
    const row = byURL.get(String(url));
    if (!row) return missing();
    return row.value === undefined
      ? new Response('', { status: row.status })
      : Response.json(row.value);
  });
  const client = new BatraceClient(
    db,
    { fetch },
    '4.6.2',
    () => time,
    async () => {},
    () => 0,
  );
  const api = new GameApi(client);
  close.push(async () => {
    await client.close();
    db.close();
  });
  return {
    db,
    fetch,
    client,
    api,
    advance: (ms = 1000) => (time += ms),
    paths: () =>
      fetch.mock.calls.map(([url]) => {
        const { pathname, search } = new URL(String(url));
        return pathname + search;
      }),
  };
}

describe('official game service priority and fallbacks', () => {
  it('keeps official IDs positive and limited to 32 digits before any request', async () => {
    const { api, fetch } = setup();
    const longest = '9'.repeat(32);
    expect(routes.fight(longest).key).toBe('official:fight:' + longest);
    for (const invalid of ['0', '01', longest + '9']) {
      expect(() => routes.batch([id, invalid])).toThrow('Invalid game identifier');
      expect(() => api.user(invalid)).toThrow('Invalid game identifier');
      expect(await api.lookup(invalid)).toBeNull();
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('groups real traffic by endpoint without IDs and separates missing replays from outages', async () => {
    let broken = false;
    const { db, client, api } = setup((path) =>
      broken && path.includes('/user/') ? Response.json({}) : undefined,
    );
    const changed = vi.fn();
    const status = new StatusService(db, client, true, changed);
    await api.user(id);
    await api.user('75402');
    await api.lookup('steam:' + steam);
    await expect(api.meta('9227650')).rejects.toThrow();
    await expect(client.game(routes.board, 0)).rejects.toThrow();
    expect(status.health().state).toBe('ok');
    expect(status.health().checks.map((c) => c.endpoint)).toEqual([
      'user',
      'steam',
      'meta',
      'board',
    ]);
    expect(JSON.stringify(status.health())).not.toContain(steam);
    expect(changed).toHaveBeenCalledTimes(5);
    broken = true;
    await expect(api.user(id, true)).rejects.toThrow();
    expect(status.health()).toMatchObject({ state: 'partial' });
    expect(status.health().checks[0]).toMatchObject({
      endpoint: 'user',
      failure: 'invalid-response',
      status: 200,
    });
    await api.user('75402');
    expect(status.health().state).toBe('partial');
    broken = false;
    await api.user(id, true);
    expect(status.health().state).toBe('ok');
  });
  it('prefers S3, coalesces reads, avoids leaking private headers and refreshes only on demand', async () => {
    const { db, fetch, api, paths } = setup();
    db.setState('privateHeaders', { 'X-Test-Private': 'private' });
    const [first, second] = await Promise.all([api.match(fid), api.match(fid)]);
    expect(first).toMatchObject({ source: 'network', value: { matchInfo: { MapId: 26 } } });
    expect(second).toEqual(first);
    expect(paths()).toEqual([fight.path]);
    const init = fetch.mock.calls[0]![1]!;
    expect(init.redirect).toBe('error');
    expect([...new Headers(init.headers).keys()]).toEqual([]);
    db.saveCache('match:' + fid, { matchInfo: { MapId: 3 } }, 100000, first.at);
    expect(await api.match(fid)).toMatchObject({
      source: 'cache',
      value: { matchInfo: { MapId: 26 } },
    });
    await api.match(fid, true);
    expect(paths()).toEqual([fight.path, fight.path]);
  });
  it('uses replay metadata for a missing report before trying BATrace', async () => {
    const { api, paths, db } = setup((path) => (path === fight.path ? missing() : undefined));
    const result = await api.match(fid);
    expect(paths()).toEqual([fight.path, meta.path]);
    expect(result).toMatchObject({ value: { matchInfo: { MapId: '26', Type: null } } });
    expect(db.cache(fight.key, true)).toBeNull();
    expect(db.cache(meta.key, true)).toBeTruthy();
  });
  it('discards mismatched reports and inconsistent deaths before caching, then uses BATrace JSON', async () => {
    const corrupt = structuredClone(object(sample(meta.key)));
    object(array(object(corrupt.details).UnitDeaths)[0]).VictimNetId = '1';
    const { api, paths, db } = setup((path) => {
      if (path === fight.path)
        return Response.json({ ...object(sample(fight.key)), FightId: '999' });
      if (path === meta.path) return Response.json(corrupt);
      if (path.startsWith('/api/match?')) return Response.json({ matchInfo: sample(fight.key) });
    });
    expect((await api.match(fid)).value).toEqual({ matchInfo: sample(fight.key) });
    expect(paths()).toEqual([fight.path, meta.path, '/api/match?matchid=' + fid]);
    expect(db.cache(fight.key, true)).toBeNull();
    expect(db.cache(meta.key, true)).toBeNull();
    expect(db.cache('match:' + fid, true)).toBeTruthy();
  });
  it('retains valid replay metadata when a forced refresh has an inconsistent unit link', async () => {
    const corrupt = structuredClone(object(sample(meta.key)));
    object(object(object(corrupt.details).Units)['173417']).ClientId = '999';
    const { api, client, db } = setup((path) =>
      path === meta.path ? Response.json(corrupt) : undefined,
    );
    db.saveCache(meta.key, sample(meta.key), 1, client.time() - 1000);
    await expect(api.meta(fid, true)).rejects.toThrow(/Invalid response/);
    expect((await api.meta(fid)).source).toBe('stale');
    expect(db.cache(meta.key, true)?.value).toEqual(sample(meta.key));
  });
  it('retains the ten most recent official IDs and fills only missing reports by exact ID', async () => {
    const ids = array(sample(routes.recent(id).key))
      .slice(0, 10)
      .map(String);
    const absent = ids[2]!;
    const { api, paths } = setup((path) => {
      if ([routes.fight(absent).path, routes.meta(absent).path].includes(path)) return missing();
      if (path.startsWith('/api/players/matches'))
        return Response.json({
          matches: [
            { matchId: '1', data: { MapId: 1 } },
            { matchId: ids[0], data: { MapId: 5 } },
            { matchId: absent, data: sample(routes.fight(absent).key) },
          ],
        });
    });
    const data = await api.recent(id);
    const rows = array(object(data.value).matches).map(object);
    expect(rows.map((row) => row.matchId)).toEqual(ids);
    expect(rows[0]?.data).toEqual(sample(fight.key));
    expect(rows[2]?.data).toEqual(sample(routes.fight(absent).key));
    expect(paths()[0]).toBe(routes.recent(id).path);
    expect(paths().at(-1)).toBe('/api/players/matches?stbid=8863&limit=10');
    expect(paths().filter((path) => path.startsWith('/fights/'))).toHaveLength(10);
  });
  it('uses ID-specific paths without converting Steam IDs through numbers', async () => {
    const { api, paths } = setup();
    for (const prefix of ['steam:', 'market：', ''])
      expect(await api.lookup(prefix + steam)).toMatchObject({ value: { name: 'Zola', id: 8863 } });
    expect(await api.lookup('id:8863')).toMatchObject({ value: { id: 8863 } });
    expect(await api.lookup('Zola')).toBeNull();
    expect(paths()).toEqual([
      '/user/' + steam + '?steam=true',
      '/user/' + steam + '?market=true',
      '/user/8863',
    ]);
    expect(() => routes.user('../1')).toThrow();
    expect(() => routes.fight('0')).toThrow();
    expect(() => routes.batch(['8863', '1&ids=2'])).toThrow();
  });
  it('rejects a mismatched batch, then fetches each official user individually', async () => {
    const { api, paths } = setup((path) =>
      path.includes('?ids=')
        ? Response.json([sample('official:user:8863'), sample('official:user:8863')])
        : undefined,
    );
    const players = await api.users(['8863', '75402']);
    expect(players.map((r) => object(r.value).name)).toEqual(['Zola', 'JamesFlare']);
    expect(paths()).toEqual(['/user?ids=8863,75402', '/user/8863', '/user/75402']);
  });
  it('uses official player and personal stats even when third-party analysis fails', async () => {
    const { db, client, paths } = setup();
    const report = await new Analyzer(client, db).report(id);
    expect(report).toMatchObject({
      name: 'Zola',
      elo: 2368.5461,
      matchCount: 1156,
      official: { rank: 4330, wins: 790, losses: 349, captured: 3107, friendly: 296 },
    });
    expect(paths()).toEqual([
      '/user/8863',
      '/statistic/personal/' + steam,
      '/api/analysis/player?stbid=8863',
    ]);
  });
  it('combines both official map tables with the specialization directory and paired leaderboard users', async () => {
    const { api, paths } = setup();
    const result = await gameStatistics(api);
    expect(result.leaderboard).toHaveLength(20);
    expect(result.leaderboard[0]).toMatchObject({ id: '46323', place: 1, rating: 3513.8123 });
    expect(paths().filter((path) => path.startsWith('/user?ids='))).toHaveLength(10);
    expect(result.maps).toHaveLength(25);
    expect(result.maps.find((m) => m.name === 'Baltiisk')).toMatchObject({
      matches: 326668,
      alpha: 150470,
      bravo: 169286,
    });
    expect(
      result.maps.every((m) => m.matches !== null && m.alpha !== null && m.bravo !== null),
    ).toBe(true);
    expect(result.countries[0]).toEqual({ name: 'Russia × USA', count: 2458136 });
    expect(result.specs).toContainEqual({ name: 'USMC', count: 7930013 });
    expect(paths()).not.toContain(routes.board.path);
  });
  it('tries legacy statistics routes in order only after the primary request fails', async () => {
    const { api, paths } = setup((path) => {
      if ([routes.top.path, routes.maps.path, routes.specs.path].includes(path)) return missing();
      if (path === routes.individual.path)
        return Response.json({ leaderboard: [{ id: 8863, rating: 2400 }] });
      if (path === routes.mapData.path) return Response.json(sample(routes.maps.key));
      if (path === routes.altSpecs.path) return Response.json(sample(routes.specs.key));
    });
    const stats = await gameStatistics(api);
    expect(stats.leaderboard[0]).toMatchObject({ name: 'Zola', rating: 2400 });
    expect(
      paths().filter((path) => /topshort|leaderboard|Leaderboard|individualPlayerStats/.test(path)),
    ).toEqual(
      [routes.top, routes.board, routes.ratings, routes.individual].map((route) => route.path),
    );
    expect(stats.maps[0]!.matches).toBe(326668);
    expect(stats.specs.length).toBeGreaterThan(5);
  });
});

describe('community flags stay separate from bans', () => {
  it('preserves a previous count through failures and stale reads, then accepts an explicit zero', async () => {
    let count: unknown = 2;
    const { db, client, advance } = setup((path) =>
      path.endsWith('/trace') ? Response.json({ traceCount: count }) : undefined,
    );
    const service = new TraceService(db, client);
    db.observe([{ id, name: 'Zola' }], client.time() - 8000);
    const initial = await service.query({ id, sync: true });
    expect(initial).toMatchObject({
      checked: 1,
      failed: 0,
      players: [{ name: 'Zola', count: 2, banned: false, encountered: true, failedAt: null }],
    });
    const checkedAt = initial.players[0]!.checkedAt;
    advance();
    count = null;
    expect(await service.query({ id, sync: true })).toMatchObject({
      failed: 1,
      players: [{ count: 2, checkedAt, failedAt: client.time() }],
    });
    const failure = client.time();
    advance();
    expect(await service.query({ id })).toMatchObject({
      players: [{ count: 2, checkedAt, failedAt: failure }],
    });
    expect(db.bans()).toEqual([]);
    expect(db.state('lastBanSync', null)).toBeNull();
    advance();
    count = 0;
    expect(await service.query({ id, sync: true })).toMatchObject({
      players: [{ count: 0, banned: false, failedAt: null }],
    });
    expect(service.list()).toEqual([]);
  });
  it('resolves a manually entered ID without inventing encounters, and shows a real ban separately', async () => {
    const { db, client, paths } = setup();
    const service = new TraceService(db, client);
    const result = await service.query({ id: '432943', sync: true });
    expect(paths()).toEqual(['/user/432943', '/api/players/432943/trace']);
    expect(result.players[0]).toMatchObject({
      count: 2,
      banned: false,
      encountered: false,
      lastEncounterAt: null,
    });
    expect(result.players[0]!.name).not.toBe('432943');
    db.saveBans([
      {
        id: '432943',
        name: result.players[0]!.name,
        steamId: '',
        rating: null,
        firstSeenAt: 1,
        lastSeenAt: 1,
        encountered: false,
      },
    ]);
    expect(service.list()[0]).toMatchObject({
      count: 2,
      banned: true,
      encountered: false,
      lastEncounterAt: null,
    });
    db.saveBans([{ ...db.bans()[0]!, encountered: true }]);
    expect(service.list()[0]).toMatchObject({ encountered: true, lastEncounterAt: null });
  });
  it('marks a failed first lookup unknown and rotates checks across 20 recently encountered players', async () => {
    let success = false;
    const { db, client, advance, paths } = setup((path) =>
      path.endsWith('/trace')
        ? success
          ? Response.json({ traceCount: 1 })
          : missing()
        : undefined,
    );
    const service = new TraceService(db, client);
    expect(await service.query({ id: '9999' })).toMatchObject({
      failed: 1,
      players: [{ count: null, checkedAt: null, banned: false }],
    });
    expect(service.list()).toEqual([]);
    const players = Array.from({ length: 25 }, (_, i) => ({
      id: String(i + 1),
      name: 'User ' + (i + 1),
    }));
    db.observe(players, client.time());
    advance();
    success = true;
    expect(await service.query({ sync: true })).toMatchObject({ checked: 20, failed: 0 });
    advance();
    expect(await service.query({ sync: true })).toMatchObject({ checked: 20, failed: 0 });
    expect(service.list()).toHaveLength(25);
    expect(paths()).toHaveLength(41);
    expect(db.bans()).toEqual([]);
  });
});
