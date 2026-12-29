import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { idleRecordingState, isRecordingRetired, type AppEvent } from '@ba/contracts';
import { emptyMatch, matchReportWindow } from '@ba/shared';
import type { Platform } from '../apps/server/src/ports';

vi.mock('../apps/server/src/config', async (importOriginal) => {
  const original = await importOriginal<typeof import('../apps/server/src/config')>();
  return {
    ...original,
    projectConfig: {
      ...original.projectConfig,
      network: { ...original.projectConfig.network, requestOffsetMs: 0 },
    },
  };
});

vi.mock('../apps/server/src/storage/database', async (importOriginal) => {
  const original = await importOriginal<typeof import('../apps/server/src/storage/database')>();
  return {
    ...original,
    Database: class extends original.Database {
      constructor(_file: string) {
        super(':memory:');
      }
    },
  };
});
import { Application } from '../apps/server/src/app';
import { UpdateController, type UpdateEngine } from '../apps/desktop/src/updates/controller';

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function platform(fetchImpl: typeof fetch): Platform & Required<Pick<Platform, 'recordings'>> {
  return {
    version: '4.0.0',
    http: { fetch: fetchImpl },
    selectDirectory: vi.fn(async () => null),
    detectLogDirectory: vi.fn(async () => ''),
    openPath: vi.fn(async () => {}),
    openExternal: vi.fn(async () => {}),
    notify: vi.fn(),
    recordings: {
      status: vi.fn(idleRecordingState),
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      abort: vi.fn(async () => {}),
      displays: vi.fn(async () => []),
      thumbnail: vi.fn(async () => null),
      playback: vi.fn(async () => 'ba-replay://fixture'),
    },
  };
}
const applications = new Set<Application>();
function application(value: Platform, events: AppEvent[] = [], network = false) {
  const app = new Application(
    'in-memory-lifecycle-fixture-' + randomUUID(),
    value,
    (event) => events.push(event),
    network,
  );
  applications.add(app);
  return app;
}
afterEach(async () => {
  await Promise.all([...applications].map((app) => app.stop()));
  applications.clear();
});

describe('active overview account', () => {
  it('restores the persisted account and keeps it after the live roster disappears', async () => {
    const app = application(platform(vi.fn<typeof fetch>()));
    expect(app.snapshot().activeAccountId).toBeNull();
    app.db.setState('activeAccountId', '2');
    expect(app.snapshot()).toMatchObject({
      activeAccountId: '2',
      session: { localPlayerId: null },
    });

    app.parser.feed([
      'Log: GetPersonaName First player',
      'Log: Enter to lobby (id: 123)',
      'Log: Incoming client First player:1 to lobby',
    ]);
    expect(app.snapshot().activeAccountId).toBe('1');
    await vi.waitFor(() => expect(app.db.state('activeAccountId', null)).toBe('1'));

    app.parser.feed(['Log: Exit lobby']);
    expect(await app.invoke('app.bootstrap', null)).toMatchObject({
      activeAccountId: '1',
      session: { phase: 'idle', localPlayerId: null, lobbyPlayers: [] },
    });
  });
});

describe('concurrent room queries', () => {
  const players = [
    { id: '1', name: 'First player', teamId: 0 as const },
    { id: '2', name: 'Second player', teamId: 1 as const },
    { id: '3', name: 'Cached player', teamId: 1 as const },
  ];
  const analysis = { matchCount: 1, trend: { points: [] } };

  it('starts independent lookups together and publishes cached and faster players first', async () => {
    const first = deferred<Response>(),
      second = deferred<Response>();
    const fetchImpl = vi.fn<typeof fetch>((url) =>
      String(url).includes('stbid=1') ? first.promise : second.promise,
    );
    const events: AppEvent[] = [];
    const app = application(platform(fetchImpl), events);
    for (const id of ['1', '2', '3'])
      app.db.saveCache('official:user:' + id, { id, name: 'Player ' + id }, 21600000);
    app.db.saveCache('analysis:3', analysis, 21600000);
    const request = app.invoke('session.query', {
      context: 'previous',
      requestId: randomUUID(),
      players: [...players, players[1]!, { id: '4', name: '[Bot]', teamId: 0 }],
    });
    const roster = () => events.filter((event) => event.type === 'roster');
    try {
      await vi.waitFor(() => {
        expect(fetchImpl).toHaveBeenCalledTimes(2);
        expect(roster().map((event) => event.player.id)).toEqual(['3']);
      });
      second.resolve(Response.json(analysis));
      await vi.waitFor(() => expect(roster().map((event) => event.player.id)).toEqual(['3', '2']));
      first.resolve(Response.json(analysis));
      expect(await request).toMatchObject({ queried: 3, skipped: 2, cancelled: false });
      expect(roster().map((event) => event.player.id)).toEqual(['3', '2', '1']);
    } finally {
      first.resolve(Response.json(analysis));
      second.resolve(Response.json(analysis));
      await request;
    }
  });

  it.each([true, 'fixture-cache'] as const)(
    'reuses player summaries without fabricating missing players in offline mode %s',
    async (offline) => {
      const fetch = vi.fn<typeof globalThis.fetch>();
      const ports = platform(fetch);
      ports.http.offline = offline;
      const events: AppEvent[] = [];
      const app = application(ports, events);
      const snapshot = {
        name: 'First player',
        matchCount: 2,
        sampleCount: 2,
        elo: 1530,
        kd: 1.6,
        winRate: 50,
        fallback: false,
        category: null,
        topUnits: '',
        stale: false,
        updatedAt: 1,
      };
      app.db.saveSnapshot('1', snapshot);
      const result = await app.invoke('session.query', {
        context: 'previous',
        requestId: randomUUID(),
        players: players.slice(0, 2),
      });
      expect(result.queried).toBe(1);
      expect(events.find((e) => e.type === 'roster' && e.player.id === '1')).toMatchObject({
        info: { ...snapshot, stale: true },
        error: null,
      });
      expect(events.find((e) => e.type === 'roster' && e.player.id === '2')).toMatchObject({
        info: null,
        error: null,
        cacheMiss: true,
      });
      app.db.saveSnapshot('1', { ...snapshot, updatedAt: Date.now() });
      const report = vi.spyOn(app.client, 'analysisPlayer');
      await app.invoke('session.query', {
        context: 'previous',
        requestId: randomUUID(),
        players: players.slice(0, 1),
      });
      expect(report).not.toHaveBeenCalled();
      expect(events.at(-1)).toMatchObject({
        type: 'roster',
        info: { ...snapshot, updatedAt: expect.any(Number), stale: offline === true },
      });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('publishes one player failure without blocking another pending player', async () => {
    const pending = deferred<Response>();
    const fetchImpl = vi.fn<typeof fetch>(async (url) =>
      String(url).includes('stbid=2')
        ? pending.promise
        : new Response('Forbidden', { status: 403 }),
    );
    const events: AppEvent[] = [];
    const app = application(platform(fetchImpl), events);
    const request = app.invoke('session.query', {
      context: 'previous',
      requestId: randomUUID(),
      players: players.slice(0, 2),
    });
    try {
      await vi.waitFor(() =>
        expect(events.find((event) => event.type === 'roster')).toMatchObject({
          player: { id: '1' },
          info: null,
          error: expect.stringContaining('403'),
        }),
      );
      pending.resolve(Response.json(analysis));
      expect(await request).toMatchObject({ queried: 1, cancelled: false });
      expect(events.filter((event) => event.type === 'roster')).toHaveLength(2);
    } finally {
      pending.resolve(Response.json(analysis));
      await request;
    }
  });

  it('shares pending lookups with a replacement query and suppresses the old results', async () => {
    const pending = deferred<Response>();
    const fetchImpl = vi.fn<typeof fetch>(async () => (await pending.promise).clone());
    const events: AppEvent[] = [];
    const app = application(platform(fetchImpl), events);
    const oldId = randomUUID(),
      nextId = randomUUID();
    const previous = app.invoke('session.query', {
      context: 'previous',
      requestId: oldId,
      players: players.slice(0, 2),
    });
    try {
      await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
      const next = app.invoke('session.query', {
        context: 'previous',
        requestId: nextId,
        players: players.slice(0, 2),
      });
      pending.resolve(Response.json(analysis));
      const results = await Promise.all([previous, next]);
      expect(results[0]).toMatchObject({ queried: 0, cancelled: true });
      expect(results[1]).toMatchObject({ queried: 2, cancelled: false });
      expect(fetchImpl).toHaveBeenCalledTimes(4);
      expect(fetchImpl.mock.calls.map(([url]) => new URL(String(url)).pathname).sort()).toEqual([
        '/api/analysis/player',
        '/api/analysis/player',
        '/user/1',
        '/user/2',
      ]);
      const roster = events.filter((event) => event.type === 'roster');
      expect(roster).toHaveLength(2);
      expect(roster.every((event) => event.requestId === nextId)).toBe(true);
    } finally {
      pending.resolve(Response.json(analysis));
      await previous;
    }
  });

  it('suppresses concurrent current-room results after the session generation changes', async () => {
    const pending = deferred<Response>();
    const fetchImpl = vi.fn<typeof fetch>(async () => (await pending.promise).clone());
    const events: AppEvent[] = [];
    const app = application(platform(fetchImpl), events);
    app.parser.feed([
      'Log: Start loading battle... map: Dam, scenario: Test',
      'Log: Room: (GameRoom|123), Client: (First player|1)',
      'Log: Room: (GameRoom|123), Client: (Second player|2)',
    ]);
    const request = app.invoke('session.query', { context: 'current', requestId: randomUUID() });
    try {
      await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
      app.parser.reset();
      pending.resolve(Response.json(analysis));
      expect(await request).toMatchObject({ queried: 0, cancelled: true });
      expect(events.filter((event) => event.type === 'roster')).toEqual([]);
    } finally {
      pending.resolve(Response.json(analysis));
      await request;
    }
  });
});

describe('application cache management', () => {
  it('exposes cache usage and cleanup through validated native RPCs without network requests', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const app = application(platform(fetchImpl));
    app.db.saveCache('info:1', { name: 'Old' }, 1, Date.now() - 1000);
    app.db.saveCache('info:2', { name: 'Fresh' }, 21600000);
    expect((await app.invoke('cache.stats', null)).api).toMatchObject({ entries: 2, expired: 1 });
    const expired = await app.invoke('cache.clear', { mode: 'expired' });
    expect(expired.removed).toBe(1);
    expect(expired.stats.api).toMatchObject({ entries: 1, expired: 0 });
    await expect(app.invoke('cache.clear', {})).rejects.toThrow();
    expect((await app.invoke('cache.clear', { mode: 'all' })).removed).toBe(1);
    expect((await app.invoke('cache.stats', null)).api.bytes).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('recent match reports', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it('keeps log data, bypasses partial caches and publishes the result before optional analysis', async () => {
    vi.useFakeTimers();
    const events: AppEvent[] = [];
    const at = Date.now();
    const analysis = deferred<Response>();
    let attempts = 0;
    const fetchImpl = vi.fn<typeof fetch>(async (url) => {
      const path = new URL(String(url)).pathname;
      if (path === '/fights/fight_1234.json') {
        attempts++;
        if (attempts > 1)
          return Response.json({
            Id: 1234,
            StartTime: at - 45_000,
            EndTime: at,
            TotalPlayTimeInSec: 45,
            Data: {
              1: {
                Name: 'Local',
                TeamId: 0,
                OldRating: 1500,
                ...(attempts >= 3 && { NewRating: 1520 }),
              },
              2: { Name: 'Second', TeamId: 1, DestructionScore: 320 },
            },
          });
      }
      if (path === '/api/analysis/match' && attempts >= 3) return analysis.promise;
      return new Response(null, { status: 404 });
    });
    const app = application(platform(fetchImpl), events, true);
    app.parser.feed([
      'Log: GetPersonaName Local',
      'Log: Start loading battle... map: Dam, scenario: Test',
      'Log: Player list:',
      'ID: 1, Name: Local, Team: Alpha',
      'ID: 2, Name: Second, Team: Bravo',
      'Log: FID:1234',
      'Log: TOTAL POINTS: 25',
      'Log: GameController dispose called',
    ]);
    try {
      await vi.advanceTimersByTimeAsync(100);
      expect(attempts).toBe(1);
      expect(await app.invoke('matches.detail', { fid: '1234', force: false })).toMatchObject({
        map: 'Dam',
        outcome: 'unknown',
        points: 25,
        players: [{ name: 'Local' }, { name: 'Second' }],
      });
      app.event({ type: 'matches' });
      await vi.advanceTimersByTimeAsync(5000);
      expect(attempts).toBe(2);
      expect(app.db.match('1234')).toMatchObject({
        outcome: 'unknown',
        eloBefore: 1500,
        players: [{ name: 'Local' }, { destructionScore: 320 }],
      });
      const before = events.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(attempts).toBe(3);
      expect(events.slice(before).some((e) => e.type === 'matches')).toBe(true);
      expect(app.db.match('1234')).toMatchObject({
        map: 'Dam',
        points: 25,
        durationSec: 45,
        outcome: 'win',
        eloAfter: 1520,
      });
      analysis.resolve(Response.json({}));
      await vi.advanceTimersByTimeAsync(matchReportWindow);
      expect(attempts).toBe(3);
      expect(events.some((e) => e.type === 'error')).toBe(false);
    } finally {
      analysis.resolve(Response.json({}));
    }
  });

  it('limits forced retries to eligible matches and honors expiry, opt-out, deletion and shutdown', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 404 }));
    const app = application(platform(fetchImpl), [], true);
    const fightRequests = () =>
      fetchImpl.mock.calls.flatMap(([url]) => String(url).match(/fight_\d+.json/g) ?? []);
    const endedAt = Date.now() - matchReportWindow + 6_000;
    for (const match of [
      { ...emptyMatch('10'), endedAt },
      { ...emptyMatch('11'), endedAt: Date.now() - matchReportWindow },
      { ...emptyMatch('12'), endedAt, mode: 'pve' as const },
      { ...emptyMatch('13'), endedAt, restarted: true },
      { ...emptyMatch('14'), endedAt, outcome: 'spectator' as const },
      { ...emptyMatch('local:15'), endedAt },
      emptyMatch('16', Date.now()),
    ])
      app.db.saveMatch(match);
    app.event({ type: 'matches' });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fightRequests()).toEqual(['fight_10.json', 'fight_10.json']);
    await app.invoke('config.update', { matchSyncEnabled: false });
    app.db.saveMatch({ ...emptyMatch('20'), endedAt: Date.now() });
    app.event({ type: 'matches' });
    await vi.advanceTimersByTimeAsync(6000);
    expect(fightRequests()).toHaveLength(2);
    await app.invoke('config.update', { matchSyncEnabled: true });
    await vi.advanceTimersByTimeAsync(50);
    await app.invoke('matches.delete', { id: '20' });
    await vi.advanceTimersByTimeAsync(6000);
    expect(fightRequests().slice(2)).toEqual(['fight_20.json']);
    app.db.saveMatch({ ...emptyMatch('30'), endedAt: Date.now() });
    app.event({ type: 'matches' });
    await app.stop();
    await vi.advanceTimersByTimeAsync(matchReportWindow);
    expect(fightRequests()).toHaveLength(3);
  });
});

describe('application analytics', () => {
  it('counts live match starts while excluding recovered logs, metadata, and repeated room notifications', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({}));
    const p = platform(fetchImpl);
    p.analytics = { enabled: true, distribution: 'installed' };
    const app = application(p, [], true);
    try {
      await app.invoke('config.update', { analyticsEnabled: true, matchSyncEnabled: false });
      const start = 'Log: Start loading battle... map: Dam, scenario: Test';
      app.parser.reset('private-game.log');
      app.parser.feed([start, 'Log: GameController dispose called'], true);
      app.parser.recovered();
      app.parser.feed([
        start,
        'Log: [NET_ROOM] GameRoom entered, fight id: 9227650',
        'Log: [NET_ROOM] GameRoom entered, fight id: 9227650',
        'Log: FID:9227650',
      ]);
      app.parser.feed(['Log: TOTAL POINTS: 100', 'Log: GameController dispose called']);
      app.parser.feed([
        'Log: Room entered - GameRoom, fight id: 9227651',
        start,
        'Log: [NET_ROOM] GameRoom entered, fight id: 9227651',
      ]);
      await vi.advanceTimersByTimeAsync(1000);
      const matches = fetchImpl.mock.calls
        .flatMap(([, init]) => JSON.parse(String(init?.body)))
        .filter((event) => event.eventName === 'match_started');
      expect(matches).toHaveLength(2);
      expect(JSON.stringify(matches)).not.toMatch(/private-game|9227650|9227651|Dam|Test/);
      app.parser.reset('private-game.log');
      app.parser.feed([start], true);
      app.parser.recovered();
      await app.invoke('config.update', { analyticsEnabled: false });
      app.parser.feed(['Log: GameController dispose called', start]);
      await vi.advanceTimersByTimeAsync(1000);
      expect(
        fetchImpl.mock.calls
          .flatMap(([, init]) => JSON.parse(String(init?.body)))
          .filter((event) => event.eventName === 'match_started'),
      ).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([true, false])(
    'captures startup failures before service start only with saved consent: %s',
    async (consent) => {
      vi.useFakeTimers();
      const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({}));
      const p = platform(fetchImpl);
      p.analytics = { enabled: true, distribution: 'installed' };
      const app = application(p, [], true);
      app.db.updateConfig({
        analyticsEnabled: consent,
        analyticsChoiceSaved: true,
      });
      app.reportError('startup', new TypeError('private startup detail'));
      await vi.advanceTimersByTimeAsync(1000);
      const errors = fetchImpl.mock.calls
        .flatMap(([, init]) => JSON.parse(String(init?.body)))
        .filter((event) => event.eventName === 'app_error');
      expect(errors).toHaveLength(consent ? 1 : 0);
      if (consent)
        expect(errors[0].props).toMatchObject({ source: 'startup', error_level: 'fatal' });
      expect(JSON.stringify(errors)).not.toContain('private startup detail');
      vi.useRealTimers();
    },
  );

  it.each(['unsupported', 'disabled', 'offline', 'no-network'] as const)(
    'never sends analytics in %s mode even with a saved opt-in',
    async (mode) => {
      vi.useFakeTimers();
      const fetchImpl = vi.fn<typeof fetch>();
      const p = platform(fetchImpl);
      if (mode !== 'unsupported')
        p.analytics = { enabled: mode !== 'disabled', distribution: 'installed' };
      p.http.offline = mode === 'offline';
      const app = application(p, [], mode !== 'no-network');
      try {
        await app.invoke('config.update', { analyticsEnabled: true });
        app.parser.feed(['Log: Start loading battle... map: Dam, scenario: Test']);
        await vi.advanceTimersByTimeAsync(5000);
        expect(fetchImpl).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('applies consent immediately and keeps raw RPC inputs and error messages private', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({}));
    const p = platform(fetchImpl);
    p.analytics = { enabled: true, distribution: 'installed' };
    const app = application(p, [], true);
    try {
      await app.invoke('config.update', { analyticsEnabled: true, lang: 'en' });
      await expect(
        app.invoke('replays.play', { name: 'private-player-recording.webm' }),
      ).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(2000);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const bodies = fetchImpl.mock.calls.flatMap(([, init]) =>
        JSON.parse(String(init?.body)).map((event: unknown) => JSON.stringify(event)),
      );
      expect(bodies[0]).toContain('"locale":"en"');
      expect(bodies[1]).toContain('"operation":"recording_play"');
      expect(bodies[1]).toContain('"result":"failure"');
      expect(bodies.join('')).not.toMatch(/private-player|\.webm|in-memory-lifecycle/);
      await app.invoke('config.update', { analyticsEnabled: false });
      await expect(
        app.invoke('replays.play', { name: 'private-player-recording.webm' }),
      ).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

it('syncs bans beyond the first 500 and only notifies once for observed players', async () => {
  const host = platform(vi.fn<typeof fetch>());
  const app = application(host, [], true);
  app.db.observe([{ id: '501', name: 'Seen' }]);
  const leaderboard = Array.from({ length: 501 }, (_, i) => ({ id: i + 1, name: 'P' + (i + 1) }));
  const get = vi.spyOn(app.client, 'get').mockResolvedValue({
    value: { offset: 0, total: 501, leaderboard },
    source: 'network',
    at: 1,
  });
  expect(await app.invoke('bans.sync', null)).toHaveLength(501);
  expect(get.mock.calls[0]?.[0]).toBe('/api/leaderboard/ban?limit=100000&offset=0');
  await app.invoke('bans.sync', null);
  expect(host.notify).toHaveBeenCalledExactlyOnceWith('Ban tracker', 'P501');
});

it.each([
  { offset: 0, total: 0, leaderboard: [] },
  { offset: 1, total: 1, leaderboard: [{ id: 2 }] },
  { offset: 0, total: 2, leaderboard: [{ id: 2 }] },
  { offset: 0, total: 2, leaderboard: [{ id: 2 }, { id: '2' }] },
  { offset: 0, total: 2, leaderboard: [{ id: 2 }, { id: 0 }] },
])('rejects invalid ban snapshot %# without changing saved bans or sync time', async (value) => {
  const app = application(platform(vi.fn<typeof fetch>()), [], true);
  app.db.setState('lastBanSync', 123);
  vi.spyOn(app.client, 'get').mockResolvedValue({ value, source: 'network', at: 1 });
  await expect(app.invoke('bans.sync', null)).rejects.toThrow('Invalid or incomplete');
  expect(app.db.bans()).toEqual([]);
  expect(app.db.state('lastBanSync', 0)).toBe(123);
});

it.each([true, false])(
  'still runs match sync after ban failure (match failure: %s)',
  async (failMatch) => {
    const events: AppEvent[] = [];
    const app = application(platform(vi.fn<typeof fetch>()), events, true);
    app.db.setState('activeAccountId', '123');
    vi.spyOn(app.client, 'get').mockImplementation(async (path) => {
      if (path.includes('leaderboard/ban')) throw new Error('ban unavailable');
      return { value: {}, source: 'network', at: 1 };
    });
    const matches = vi.spyOn(app.client, 'playerMatches').mockImplementation(async () => {
      if (failMatch) throw new Error('match unavailable');
      return { value: { matches: [] }, source: 'network', at: 1 };
    });
    await app.start();
    await vi.waitFor(() => {
      expect(matches).toHaveBeenCalledExactlyOnceWith('123', false);
      expect(events.flatMap((e) => (e.type === 'error' ? [e.message] : []))).toEqual([
        'Ban sync: ban unavailable',
        ...(failMatch ? ['Match sync: match unavailable'] : []),
      ]);
      expect(app.db.state('lastMatchSync', null) !== null).toBe(!failMatch);
      expect(events.some((e) => e.type === 'matches')).toBe(!failMatch);
    });
  },
);

it('probes health at startup and publishes recovery after ten minutes independently of hourly sync', async () => {
  vi.useFakeTimers();
  let available = false;
  const fetchImpl = vi.fn<typeof fetch>(async () =>
    available ? Response.json({ ok: true }) : new Response('missing', { status: 404 }),
  );
  const events: AppEvent[] = [];
  const app = application(platform(fetchImpl), events, true);
  const requests = vi.spyOn(app.client, 'get').mockImplementation(async () => {
    if (!available) throw Object.assign(new Error('Unavailable'), { status: 404 });
    return { value: { ok: true }, source: 'network', at: Date.now() };
  });
  app.db.updateConfig({ banPollEnabled: false, matchSyncEnabled: false });
  app.db.setState('health', { state: 'ok', at: Date.now(), checks: [] });
  try {
    expect(app.snapshot().health.state).toBe('unknown');
    await app.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(app.snapshot().health.state).toBe('down');
    expect(events.some((event) => event.type === 'health' && event.health.state === 'down')).toBe(
      true,
    );
    available = true;
    await vi.advanceTimersByTimeAsync(55_000);
    expect(app.snapshot().health.state).toBe('down');
    expect(requests).toHaveBeenCalledTimes(15);
    await vi.advanceTimersByTimeAsync(539_999);
    expect(app.snapshot().health.state).toBe('down');
    expect(requests).toHaveBeenCalledTimes(15);
    await vi.advanceTimersByTimeAsync(1);
    expect(app.snapshot().health.state).toBe('ok');
    expect(events.some((event) => event.type === 'health' && event.health.state === 'ok')).toBe(
      true,
    );
    expect(requests).toHaveBeenCalledTimes(28);
  } finally {
    await app.stop();
    vi.useRealTimers();
  }
});

it('finds searched players offline without turning network, cache or stale hits into encounters', async () => {
  const players = [
    { id: '21', name: 'BATrace-only name', level: 3, rating: 1500 },
    { id: '22', name: 'Never met', level: 4, rating: 1600 },
  ];
  let online = true;
  const p = platform(
    vi.fn<typeof fetch>(async (url) =>
      online && String(url).includes('/api/players/search')
        ? Response.json({ players })
        : new Response(null, { status: 403 }),
    ),
  );
  const app = application(p);
  const search = (query: string) => app.invoke('players.search', { query });
  expect(await search('bat')).toEqual({ players, source: 'network' });
  expect(
    app.db.saveBans(
      players.map((player) => ({
        ...player,
        steamId: '',
        firstSeenAt: 1,
        lastSeenAt: 1,
        encountered: false,
      })),
    ),
  ).toEqual([]);
  expect(await app.invoke('bans.list', { metOnly: true })).toEqual([]);
  const first = await app.invoke('players.profile', { id: '21' });
  expect(first).toMatchObject({
    name: players[0]!.name,
    firstSeen: null,
    lastSeen: null,
    names: [],
    encounters: [],
  });

  app.parser.feed([
    '[2020-01-02 03:04:05.000]',
    'Log: GetPersonaName Local',
    'Log: Start loading battle... map: Dam, scenario: Skirmish',
    'Log: Player list:',
    'ID: 1, Name: Local, Team: Alpha',
    'ID: 21, Name: In-game name, Team: Bravo',
    'Log: FID:1234',
    'Log: GameController dispose called',
  ]);
  const at = new Date(2020, 0, 2, 3, 4, 5).getTime();
  const met = [{ id: '21', encountered: true, lastEncounterAt: at }];
  expect(await app.invoke('bans.list', { metOnly: true })).toMatchObject(met);
  expect(await search('bat')).toEqual({ players, source: 'cache' });
  online = false;
  app.db.saveCache('search:bat:20', { players }, 0);
  expect(await search('bat')).toEqual({ players, source: 'stale' });
  expect(await search('never')).toEqual({ players: [players[1]], source: 'local' });
  expect(await search('21')).toMatchObject({
    source: 'local',
    players: [{ id: '21', name: 'In-game name' }],
  });
  expect(await app.invoke('bans.list', { metOnly: true })).toMatchObject(met);
  expect(app.db.player('21')).toMatchObject({
    name: 'In-game name',
    firstSeen: at,
    lastSeen: at,
    names: [{ name: 'In-game name' }],
  });
  expect(app.db.player('22')).toBeNull();
  expect(app.db.encounters('22')).toEqual([]);
  app.db.clearCache('all');
  expect(await search('never')).toEqual({ players: [], source: 'local' });
  expect(await app.invoke('bans.list', { metOnly: true })).toMatchObject(met);
});

it('publishes business request health changes without waiting for a scheduled probe', async () => {
  let available = false;
  const fetchImpl = vi.fn<typeof fetch>(async () =>
    available ? Response.json({ players: [] }) : new Response('Forbidden', { status: 403 }),
  );
  const events: AppEvent[] = [];
  const app = application(platform(fetchImpl), events);
  await app.invoke('players.search', { query: 'first' });
  expect(app.snapshot().health.state).toBe('down');
  available = true;
  await app.invoke('players.search', { query: 'second' });
  expect(app.snapshot().health.state).toBe('ok');
  expect(
    events.filter((event) => event.type === 'health').map((event) => event.health.state),
  ).toEqual(['down', 'ok']);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it('imports historical logs on startup and directory change without replacing the live session or running historical effects', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ba-archive-lifecycle-'));
  const p = platform(vi.fn<typeof fetch>());
  const events: AppEvent[] = [];
  const app = application(p, events);
  const lines = (fid: string) =>
    `Log: Start loading battle... map: Dam, scenario: Test\nLog: FID:${fid}\nLog: GameController dispose called\n`;
  try {
    const logs = join(dir, 'logs');
    await mkdir(join(logs, 'history'), { recursive: true });
    await writeFile(join(logs, 'Gamelog__latest.log'), lines('101'));
    await writeFile(join(logs, 'history', 'old.txt'), lines('102'));
    app.db.updateConfig({ logDir: logs, replayEnabled: true });
    await app.start();
    await app.invoke('matches.scan', null);
    expect(app.db.matches()).toHaveLength(2);
    expect(p.recordings.start).not.toHaveBeenCalled();
    await app.watcher.poll();
    const session = app.parser.snapshot();
    const aborts = vi.mocked(p.recordings.abort).mock.calls.length;
    await appendFile(join(logs, 'history', 'old.txt'), lines('103'));
    await app.invoke('matches.scan', null);
    expect(app.db.matches()).toHaveLength(3);
    expect(app.parser.snapshot()).toEqual(session);
    expect(p.recordings.abort).toHaveBeenCalledTimes(aborts);
    expect(p.recordings.start).not.toHaveBeenCalled();
    expect(events.some((event) => event.type === 'matches')).toBe(true);
    const other = join(dir, 'other');
    await mkdir(other);
    await writeFile(join(other, 'old.log'), lines('104'));
    await app.invoke('config.update', { logDir: other });
    await app.invoke('matches.scan', null);
    expect(app.db.matches()).toHaveLength(4);
  } finally {
    await app.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

it('reports automatic archive scan failures and leaves manual scans available for retry', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ba-archive-error-'));
  const events: AppEvent[] = [];
  const app = application(platform(vi.fn<typeof fetch>()), events);
  try {
    const missing = join(dir, 'logs');
    app.db.updateConfig({ logDir: missing });
    await app.start();
    await vi.waitFor(() =>
      expect(
        events.some((event) => event.type === 'error' && event.message.includes(missing)),
      ).toBe(true),
    );
    await expect(app.invoke('matches.scan', null)).rejects.toThrow();
    await mkdir(missing);
    await expect(app.invoke('matches.scan', null)).resolves.toBeNull();
  } finally {
    await app.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

it('keeps the app open after downloading and settles the install RPC before closing the database', async () => {
  const p = platform(vi.fn<typeof fetch>());
  const app = application(p);
  const info = { version: '4.0.1', files: [], path: '', sha512: '', releaseDate: '' };
  const engine = Object.assign(new EventEmitter(), {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    allowPrerelease: true,
    allowDowngrade: true,
    channel: 'latest',
    checkForUpdates: vi.fn(async () => ({
      isUpdateAvailable: true,
      updateInfo: info,
      versionInfo: info,
    })),
    downloadUpdate: vi.fn(async () => ['installer.exe']),
    quitAndInstall: vi.fn(),
  }) satisfies UpdateEngine;
  const controller = new UpdateController({
    version: p.version,
    mode: 'installed',
    engine,
    emit: (updates) => app.event({ type: 'updates', updates }),
    canInstall: () => true,
    prepareInstall: () => app.stop(),
    installFailed: vi.fn(),
  });
  p.updates = controller;
  try {
    await controller.check();
    expect((await app.invoke('updates.download', null)).status).toBe('downloaded');
    expect(engine.quitAndInstall).not.toHaveBeenCalled();
    await expect(app.invoke('app.bootstrap', null)).resolves.toBeTruthy();
    expect((await app.invoke('updates.install', null)).status).toBe('installing');
    await vi.waitFor(() => expect(engine.quitAndInstall).toHaveBeenCalledWith(true, true));
    expect(p.recordings.stop).toHaveBeenCalled();
    await expect(app.invoke('app.bootstrap', null)).rejects.toThrow('Application closed');
  } finally {
    controller.dispose();
  }
});

describe('recording retirement', () => {
  it.each([
    ['4.6.2', false],
    ['4.9.99', false],
    ['4.10.0', true],
    ['4.10.0-rc.1+build.2', true],
    ['4.11.0', true],
    ['5.0.0', true],
    ['3.99.0', false],
    ['', false],
    ['unknown', false],
  ])('compares the release line for %j', (version, retired) => {
    expect(isRecordingRetired(version)).toBe(retired);
  });

  it.each([
    ['4.6.2', true],
    ['4.9.99', true],
    ['4.10.0', false],
    ['5.0.0', false],
  ])('applies %s to live, recovered, mid-match and test capture', async (version, available) => {
    const p = platform(vi.fn<typeof fetch>());
    p.version = version;
    const app = application(p);
    const recorder = p.recordings;
    const start = 'Log: Start loading battle... map: Dam, scenario: Test';
    app.db.updateConfig({ replayEnabled: true });
    vi.useFakeTimers();
    try {
      await app.start();
      vi.spyOn(app.watcher, 'status').mockReturnValue({ ...app.watcher.status(), live: true });
      expect(app.db.config().replayEnabled).toBe(available);
      expect(app.snapshot().config.replayEnabled).toBe(available);
      app.parser.feed([start], true);
      app.parser.recovered();
      await vi.advanceTimersByTimeAsync(300);
      expect(recorder.start).toHaveBeenCalledTimes(available ? 1 : 0);

      app.parser.feed(['Log: GameController dispose called', start]);
      expect(recorder.start).toHaveBeenCalledTimes(available ? 2 : 0);
      await app.invoke('config.update', { replayEnabled: false });
      expect(await app.invoke('config.update', { replayEnabled: true })).toMatchObject({
        replayEnabled: available,
      });
      expect(recorder.start).toHaveBeenCalledTimes(available ? 3 : 0);

      const manual = app.invoke('replays.test', null);
      if (available) {
        await expect(manual).resolves.toBeNull();
        expect(recorder.start).toHaveBeenLastCalledWith(
          app.parser.snapshot().current,
          app.db.config(),
          true,
        );
      } else {
        await expect(manual).rejects.toThrow(/retired/);
        expect(app.snapshot().recording.phase).toBe('idle');
        await app.stop();
        for (const method of Object.values(recorder)) expect(method).not.toHaveBeenCalled();
      }
    } finally {
      await app.stop();
      vi.useRealTimers();
    }
  });

  it.each([
    ['4.9.99', true],
    ['4.10.0-beta.1', false],
  ])('keeps saved videos accessible on %s (in-app management: %s)', async (version, management) => {
    const root = await mkdtemp(join(tmpdir(), 'ba-retired-videos-'));
    const from = join(root, 'saves'),
      to = join(root, 'elsewhere');
    const p = platform(vi.fn<typeof fetch>());
    p.version = version;
    const app = application(p);
    try {
      await mkdir(from);
      for (const name of ['old.mp4', 'old.webm']) await writeFile(join(from, name), name);
      app.db.updateConfig({ replayEnabled: true, replaySaveDir: from });
      if (management) {
        expect(await app.invoke('replays.play', { name: 'old.webm' })).toEqual({
          url: 'ba-replay://fixture',
        });
        expect(await app.invoke('replays.move', { from, to })).toEqual({ moved: 2, failed: [] });
        expect(await app.invoke('replays.delete', { name: 'old.mp4' })).toEqual({ removed: true });
        expect(await app.invoke('replays.clean', { days: 0 })).toEqual({ removed: 1 });
        expect(await app.invoke('replays.directory', null)).toEqual({ dir: to, count: 0 });
        return;
      }
      expect(
        await app.invoke('config.update', { replaySaveDir: to, replayEnabled: true, lang: 'en' }),
      ).toMatchObject({ replaySaveDir: from, replayEnabled: false, lang: 'en' });
      await expect(app.invoke('replays.test', null)).rejects.toThrow(/retired/);
      await expect(app.invoke('replays.play', { name: 'old.webm' })).rejects.toThrow(/retired/);
      await expect(app.invoke('replays.delete', { name: 'old.mp4' })).rejects.toThrow(/retired/);
      await expect(app.invoke('replays.clean', { days: 0 })).rejects.toThrow(/retired/);
      await expect(app.invoke('replays.move', { from, to })).rejects.toThrow(/retired/);
      await expect(app.invoke('displays.list', null)).rejects.toThrow(/retired/);
      await expect(app.invoke('displays.thumbnail', { id: 'screen:1' })).rejects.toThrow(/retired/);
      await expect(app.invoke('directory.select', { kind: 'replays' })).rejects.toThrow(/retired/);
      expect(p.selectDirectory).not.toHaveBeenCalled();
      for (const method of Object.values(p.recordings)) expect(method).not.toHaveBeenCalled();
      expect(await app.invoke('replays.directory', null)).toEqual({ dir: from, count: 2 });
      expect((await app.invoke('replays.list', null)).map((r) => r.id).sort()).toEqual([
        'old.mp4',
        'old.webm',
      ]);
      await app.invoke('replays.open', null);
      expect(p.openPath).toHaveBeenCalledWith(from);
      expect(await readdir(root)).toEqual(['saves']);
      for (const name of ['old.mp4', 'old.webm'])
        expect(await readFile(join(from, name), 'utf8')).toBe(name);
    } finally {
      await app.stop();
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('configuration updates', () => {
  it('checks the log directory before decks and rejects the whole patch on either failure', async () => {
    const events: AppEvent[] = [];
    const app = application(platform(vi.fn<typeof fetch>()), events);
    const before = app.snapshot().config;
    const patch = { logDir: 'package.json', decksDir: 'package.json', lang: 'en' };
    await expect(app.invoke('config.update', patch)).rejects.toThrow(
      'GameLogs directory does not exist',
    );
    await expect(app.invoke('config.update', { ...patch, logDir: '.' })).rejects.toThrow(
      'Decks directory does not exist',
    );
    expect(app.snapshot().config).toEqual(before);
    expect(events).toEqual([]);
  });

  it('does not reset other settings or stop recording and input when changing language', async () => {
    const p = platform(vi.fn<typeof fetch>());
    const events: AppEvent[] = [];
    const app = application(p, events);
    const before = app.db.updateConfig({
      logDir: 'custom-logs',
      decksDir: 'custom-decks',
      theme: 'forest',
      replayEnabled: true,
      replaySaveDir: 'custom-recordings',
    });
    const watch = vi.spyOn(app.watcher, 'start');

    const config = await app.invoke('config.update', { lang: 'en' });

    expect(config).toEqual({ ...before, lang: 'en' });
    expect(app.snapshot().config).toEqual(config);
    expect(events).toContainEqual({ type: 'config', config, revision: 1 });
    expect(watch).not.toHaveBeenCalled();
    expect(p.recordings.stop).not.toHaveBeenCalled();
  });
});

describe('application shutdown', () => {
  it('rejects new work and ignores live log starts while recording finalization is pending', async () => {
    const p = platform(
      vi.fn<typeof fetch>(async () => {
        throw new Error('No networking in this test');
      }),
    );
    const finalization = deferred<void>();
    const stopStarted = deferred<void>();
    p.recordings.stop = vi.fn(async () => {
      stopStarted.resolve();
      await finalization.promise;
    });
    const app = application(p);
    app.db.updateConfig({ replayEnabled: true });
    const close = vi.spyOn(app.db, 'close');
    const stopping = app.stop();
    await stopStarted.promise;
    app.parser.feed([
      'Log: GetPersonaName Zola',
      'Log: Start loading battle... map: Dam, scenario: Test',
    ]);
    await expect(app.invoke('app.bootstrap', null)).rejects.toThrow('Application closed');
    expect(p.recordings.start).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    finalization.resolve();
    await stopping;
    expect(close).toHaveBeenCalledTimes(1);
    await app.stop();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('cancels an in-flight RPC before closing SQL and never writes a late cache or snapshot', async () => {
    const started = deferred<void>();
    let signal: AbortSignal | null | undefined;
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      signal = init?.signal;
      started.resolve();
      return new Promise<Response>((_resolve, reject) => {
        if (!signal) return reject(new Error('Missing abort signal'));
        if (signal.aborted) reject(signal.reason);
        else signal.addEventListener('abort', () => reject(signal?.reason), { once: true });
      });
    });
    const events: AppEvent[] = [];
    const app = application(platform(fetchImpl), events);
    const close = vi.spyOn(app.db, 'close');
    const cache = vi.spyOn(app.db, 'saveCache');
    const snapshot = vi.spyOn(app.db, 'saveSnapshot');
    const request = app.invoke('players.report', { id: '8863' });
    const rejected = expect(request).rejects.toThrow();
    await started.promise;
    await Promise.all([app.stop(), rejected]);
    expect(signal?.aborted).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
    expect(cache).not.toHaveBeenCalled();
    expect(snapshot).not.toHaveBeenCalled();
    expect(events.filter((event) => event.type === 'error')).toEqual([]);
  });

  it('lets a cancelled foreground health probe settle before closing SQL', async () => {
    const started = deferred<void>();
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      started.resolve();
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) return reject(new Error('Missing abort signal'));
        if (signal.aborted) reject(signal.reason);
        else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    });
    const app = application(platform(fetchImpl));
    const close = vi.spyOn(app.db, 'close');
    const write = vi.spyOn(app.db, 'setState');
    const probe = app.invoke('api.health', { force: true });
    const settled = probe.then(
      () => null,
      (error) => error,
    );
    await started.promise;
    await app.stop();
    const error: unknown = await settled;
    if (error instanceof Error) expect(error.message).not.toMatch(/closed|not open/i);
    const closedAt = close.mock.invocationCallOrder[0]!;
    expect(write.mock.invocationCallOrder.every((order) => order < closedAt)).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('also drains the scheduled background health probe before closing SQL', async () => {
    vi.useFakeTimers();
    const started = deferred<void>();
    const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/players/search?q=test')) {
        started.resolve();
        return new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) return reject(new Error('Missing abort signal'));
          if (signal.aborted) reject(signal.reason);
          else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      }
      if (url.includes('/api/leaderboard/ban')) return Response.json({ leaderboard: [] });
      return Response.json({ ok: true });
    });
    const app = application(platform(fetchImpl), [], true);
    const close = vi.spyOn(app.db, 'close');
    const write = vi.spyOn(app.db, 'setState');
    try {
      await app.start();
      await vi.advanceTimersByTimeAsync(3_600_000);
      await started.promise;
      await app.stop();
    } finally {
      vi.useRealTimers();
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(fetchImpl.mock.calls.length).toBeGreaterThan(0);
    expect(
      fetchImpl.mock.calls.every(([input, init]) => {
        const hostname = new URL(String(input)).hostname;
        const client = new Headers(init?.headers).get('X-Client');
        return hostname === 'bot.batrace.top' || hostname === 'dash.batrace.top'
          ? client === 'brokenarrow-log-maggot'
          : hostname === 'api.brokenarrowgame.tech' && client === null;
      }),
    ).toBe(true);
    const closedAt = close.mock.invocationCallOrder[0]!;
    expect(write.mock.invocationCallOrder.every((order) => order < closedAt)).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
  });
});
