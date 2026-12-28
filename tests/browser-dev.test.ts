import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AppEvent, CacheStats, Match, RpcOutputs } from '@ba/contracts';
import { createBrowserProfile, realDataTemplate } from './fixtures/real-profile';
import { Application } from '../apps/server/src/app';
import { loadRealData, prepareRealData } from '../apps/server/src/dev/real-data';

const source = resolve('tests/fixtures/real');
function create(events: AppEvent[] = [], version: string | (() => string) = '4.0.2') {
  return createBrowserProfile(source, version, (e) => events.push(e));
}

describe('browser development with repository fixtures', () => {
  it('replays a room through the watcher, roster, delayed report and timeline in a separate profile', async () => {
    const network = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('External network request'));
    const events: AppEvent[] = [];
    const service = await create(events);
    const id = randomUUID();
    const run = (action: string) => service.invoke('dev.playback', { action, id });
    const call = (method: string, input: unknown = null) =>
      service.invoke('dev.playback', { action: 'invoke', id, method, input });
    const original = await service.invoke('matches.list', {});
    await expect(run('start')).resolves.toMatchObject({ step: 1, fid: '10285126' });
    try {
      expect(await call('app.bootstrap')).toMatchObject({
        session: { phase: 'lobby' },
        watcher: { live: true },
      });
      await expect(call('dev.playback')).rejects.toThrow();
      await expect(call('directory.select', { kind: 'logs' })).rejects.toThrow();
      expect(await call('matches.list', {})).toHaveLength(0);
      expect(await call('api.health', { force: true })).toMatchObject({
        recorded: true,
        checks: expect.arrayContaining([
          expect.objectContaining({ endpoint: 'user', ok: true, status: 200 }),
        ]),
      });
      await run('advance');
      expect(await call('app.bootstrap')).toMatchObject({
        session: { phase: 'match', current: { fid: '10285126', localPlayerId: '75402' } },
      });
      await vi.waitFor(
        () =>
          expect(
            events.filter(
              (e) =>
                e.playbackId === id && e.type === 'roster' && e.player.teamId !== null && e.info,
            ),
          ).toHaveLength(10),
        { timeout: 12000 },
      );
      await run('advance');
      expect(await call('matches.list', {})).toMatchObject([
        { fid: '10285126', outcome: 'unknown', source: 'log' },
      ]);
      await vi.waitFor(
        async () =>
          expect(await call('matches.list', {})).toMatchObject([
            { fid: '10285126', outcome: 'loss', durationSec: 1864 },
          ]),
        { timeout: 26000, interval: 200 },
      );
      expect(
        await call('matches.timeline', { fid: '10285126', includeStream: true }),
      ).toMatchObject({ status: 'ready', data: { streamStatus: 'ready' } });
    } finally {
      await run('stop');
    }
    await expect(call('app.bootstrap')).rejects.toThrow();
    for (const fid of ['10267198', '10266722']) {
      await expect(
        service.invoke('dev.playback', { action: 'start', id, fid }),
      ).resolves.toMatchObject({ fid, step: 1 });
      try {
        await run('advance');
        expect(await call('app.bootstrap')).toMatchObject({
          session: { phase: 'match', current: { fid, localPlayerId: '75402' } },
        });
        await run('advance');
        expect(await call('matches.list', {})).toMatchObject([
          { fid, outcome: 'unknown', source: 'log' },
        ]);
      } finally {
        await run('stop');
      }
    }
    expect(await service.invoke('matches.list', {})).toEqual(original);
    expect(network).not.toHaveBeenCalled();
  }, 60000);
  it('uses the current project version after it changes without recreating the fixture service', async () => {
    let version = '4.0.2';
    const service = await create([], () => version);
    expect(await service.invoke('app.bootstrap', null)).toMatchObject({
      updates: { currentVersion: '4.0.2', mode: 'disabled' },
    });
    version = '4.3.0';
    expect(await service.invoke('app.bootstrap', null)).toMatchObject({
      updates: { currentVersion: '4.3.0', mode: 'disabled' },
    });
    expect(await service.invoke('updates.check', null)).toMatchObject({
      currentVersion: '4.3.0',
      mode: 'disabled',
    });
  }, 30000);

  it('clears only the working cache and replays recorded requests without going online', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network'));
    const service = await create();
    const before = (await service.invoke('cache.stats', null)) as CacheStats;
    expect(before.api.entries).toBeGreaterThan(0);
    const matches = (await service.invoke('matches.list', {})) as Match[];
    const local = matches.find((match) => !match.fid)!;
    expect(local).toBeDefined();
    expect(await service.invoke('matches.local', { id: local.id })).toMatchObject({
      id: local.id,
      fid: null,
      players: local.players,
    });
    await expect(service.invoke('matches.local', { id: '' })).rejects.toThrow();
    const result = (await service.invoke('cache.clear', {
      mode: 'all',
    })) as RpcOutputs['cache.clear'];
    expect(result.removed).toBe(before.api.entries + before.snapshots.entries);
    expect(result.stats.api.entries).toBe(0);
    expect(result.stats.snapshots.entries).toBe(0);
    expect(await service.invoke('matches.list', {})).toHaveLength(matches.length);
    const query = { fid: '10267773', includeStream: true, force: false };
    const cold = (await service.invoke(
      'matches.timeline',
      query,
    )) as RpcOutputs['matches.timeline'];
    expect(cold).toMatchObject({
      status: 'ready',
      source: 'network',
      data: { streamStatus: 'ready', mapName: 'Baltiisk' },
    });
    expect(cold.data?.replayDeaths.filter((e) => e.position)).toHaveLength(253);
    expect(await service.invoke('matches.timeline', query)).toMatchObject({
      source: 'cache',
      updatedAt: cold.updatedAt,
    });
    expect(await service.invoke('matches.timeline', { ...query, force: true })).toMatchObject({
      source: 'network',
      status: 'ready',
    });
    expect(
      await service.invoke('matches.timeline', { fid: '10006426', force: true }),
    ).toMatchObject({ status: 'ready', data: { streamOrigin: 'download' } });
    expect(await service.invoke('matches.timeline', { fid: '9485138', force: true })).toMatchObject(
      { status: 'unavailable', reason: 'replay-unavailable' },
    );
    expect(await service.invoke('matches.detail', { fid: '9227650', force: true })).toMatchObject({
      fid: '9227650',
    });
    expect(await service.invoke('players.report', { id: '8863', force: true })).toMatchObject({
      name: 'Zola',
    });
    expect(((await service.invoke('cache.stats', null)) as CacheStats).api.entries).toBeGreaterThan(
      0,
    );
    expect(fetch).not.toHaveBeenCalled();
    const fresh = await create();
    const restored = (await fresh.invoke('cache.stats', null)) as CacheStats;
    expect(restored.api.entries).toBe(before.api.entries);
  }, 90000);

  it('loads real logs and cached analysis offline, broadcasts preferences, and isolates edits', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network'));
    const { data, manifest } = await loadRealData(source);
    const events: AppEvent[] = [];
    const service = await create(events);
    const matches = (await service.invoke('matches.list', {})) as Match[];
    expect(matches).toHaveLength(manifest.expected.seededMatches + 2);
    expect(matches.filter((match) => match.fid === '10006426')).toHaveLength(1);
    expect(matches.slice(0, 10).map((m) => m.fid)).toEqual([
      '10285126',
      '10285048',
      '10284876',
      '10284444',
      '10284395',
      '10267773',
      '10267198',
      '10266722',
      '10205642',
      '10205196',
    ]);
    expect(matches[1]?.startedAt).toBe(Date.parse('2026-12-24T07:16:00.162Z'));
    expect(matches.filter((match) => match.fid === '10006836')).toHaveLength(1);
    const latest = await service.invoke('matches.detail', { fid: '10006836', force: true });
    expect(latest).toMatchObject({
      fid: '10006836',
      map: 'Oil refinery',
      mode: 'ranked',
      durationSec: 2700,
      points: 7989.704,
    });
    expect((latest as Match).players).toHaveLength(10);
    const playerId = data.activeAccountId!;
    expect(await service.invoke('players.profile', { id: playerId })).toMatchObject({
      id: playerId,
    });
    expect(await service.invoke('players.search', { query: playerId })).toMatchObject({
      players: expect.arrayContaining([expect.objectContaining({ id: playerId })]),
    });
    await service.invoke('config.update', {
      theme: 'forest',
      themeMode: 'light',
      lightTheme: 'forest',
      darkTheme: 'violet',
      glassOpacity: 40,
      eloColorScheme: 'red-up',
      sidebarCollapsed: true,
      sidebarWidth: 320,
      hiddenPanels: ['players', 'decks'],
    });
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'config',
        config: expect.objectContaining({
          theme: 'forest',
          themeMode: 'light',
          lightTheme: 'forest',
          darkTheme: 'violet',
          glassOpacity: 40,
          eloColorScheme: 'red-up',
          sidebarCollapsed: true,
          sidebarWidth: 320,
          hiddenPanels: ['players', 'decks'],
        }),
      }),
    );
    await service.invoke('matches.delete', { id: matches[0]!.id });
    expect(await service.invoke('matches.list', {})).toHaveLength(matches.length - 1);
    const fresh = await create();
    expect(fresh.directory).not.toBe(service.directory);
    expect(await fresh.invoke('matches.list', {})).toHaveLength(matches.length);
    expect((await loadRealData(source)).manifest.sha256).toBe(manifest.sha256);
    expect(fetch).not.toHaveBeenCalled();
  }, 90000);

  it('opens both current-version samples from JamesFlare’s archive with the same seat after refresh', async () => {
    const service = await create();
    const archived = (await service.invoke('matches.list', { accountId: '75402' })) as Match[];
    for (const [fid, map, deployments, score] of [
      ['10205642', 'NuclearLenin', 67, 6340],
      ['10205196', 'Oil refinery', 51, 6125],
    ] as const) {
      const samples = archived.filter((match) => match.fid === fid);
      expect(samples).toHaveLength(1);
      const summary = samples[0]!;
      expect(summary).toMatchObject({
        localPlayerId: '75402',
        localPersona: 'JamesFlare',
        map,
        mode: 'ranked',
      });
      for (const force of [false, true]) {
        const match = (await service.invoke('matches.detail', { fid, force })) as Match;
        expect(match.players).toHaveLength(10);
        expect(match.players).toEqual(summary.players);
        expect(match.players.find((p) => p.id === '75402')).toMatchObject({
          name: 'JamesFlare',
          teamId: 1,
          destructionScore: score,
        });
        const timeline = (await service.invoke('matches.timeline', {
          fid,
          force,
          includeStream: true,
        })) as RpcOutputs['matches.timeline'];
        const data = timeline.data!;
        expect(data.streamStatus).toBe('ready');
        expect(data.players.map((p) => p.id).sort()).toEqual(match.players.map((p) => p.id).sort());
        expect(data.players.find((p) => p.id === '75402')?.name).toBe('JamesFlare');
        expect(
          data.sorties.filter((u) => u.playerId === '75402' && u.player === 'JamesFlare'),
        ).toHaveLength(deployments);
        expect(data.replayDeaths.every((e) => !!e.position)).toBe(true);
        expect(JSON.stringify(data)).not.toContain('ReMonarch');
      }
    }
    await service.invoke('matches.scan', null);
    expect(await service.invoke('matches.list', { accountId: '75402' })).toHaveLength(
      archived.length,
    );
  }, 30000);

  it('queries each previous-match roster twice from the actual fixture cache without fetching', async () => {
    const template = realDataTemplate(source);
    const directory = await prepareRealData(source, dirname(template), template);
    const events: AppEvent[] = [];
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValue(new Error('Unexpected network'));
    const app = new Application(
      directory,
      {
        version: '4.6.2',
        http: { offline: 'fixture-cache', fetch },
        selectDirectory: async () => null,
        detectLogDirectory: async () => '',
        openPath: async () => {},
        openExternal: async () => {},
        notify: () => {},
      },
      (e) => events.push(e),
      false,
    );
    try {
      await app.invoke('matches.scan', null);
      const matches = await app.invoke('matches.list', {});
      for (const [fid, available] of [
        ['10006426', 10],
        ['10006836', 10],
        ['9530755', 5],
      ] as const) {
        let roster = matches.find((m) => m.fid === fid)!.players;
        for (let pass = 0; pass < 2; pass++) {
          if (pass && available === 10)
            roster = (await app.invoke('matches.detail', { fid, force: true })).players;
          expect(roster).toHaveLength(10);
          const requestId = randomUUID();
          expect(
            await app.invoke('session.query', {
              context: 'previous',
              requestId,
              fid,
              players: roster,
            }),
          ).toEqual({
            requestId,
            queried: available,
            skipped: 0,
            cancelled: false,
          });
          const rows = events
            .filter((e) => e.type === 'roster')
            .filter((e) => e.requestId === requestId);
          expect(rows.map((row) => row.player.id).sort()).toEqual(roster.map((p) => p.id).sort());
          for (const row of rows) {
            const analysis = app.db.cache('analysis:' + row.player.id, true);
            if (!analysis) {
              expect(row).toMatchObject({ info: null, error: null, cacheMiss: true });
              continue;
            }
            const { matchCount, trend } = analysis.value as {
              matchCount: number;
              trend: { points: { ratingAfter: number }[] };
            };
            const official = app.db.cache('official:user:' + row.player.id, true)?.value as
              { rt: number; rtgms: number; marketId: string } | undefined;
            const personal =
              official &&
              (app.db.cache('official:personal:' + official.marketId, true)?.value as
                { statisticByLobbyType: { Rating: { fightsCount?: number } } } | undefined);
            expect(row).toMatchObject({
              context: 'previous',
              info: {
                matchCount:
                  personal?.statisticByLobbyType.Rating.fightsCount ??
                  official?.rtgms ??
                  matchCount,
                elo: official?.rt ?? trend.points.at(-1)?.ratingAfter,
                updatedAt: analysis.at,
                fallback: false,
              },
              error: null,
            });
          }
        }
      }
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await app.stop();
      await rm(directory, { recursive: true, force: true });
    }
  }, 30000);

  it('validates requests and keeps native features and filesystem paths out of browser RPC', async () => {
    const service = await create();
    for (const [method, input] of [
      ['apm.history', null],
      ['config.update', { logDir: 'C:/real-game/GameLogs' }],
      ['replays.move', { from: 'C:/from', to: 'C:/to' }],
      ['replays.test', null],
      ['directory.select', { kind: 'logs' }],
      ['updates.install', null],
      ['__proto__', null],
    ])
      await expect(service.invoke(method, input)).rejects.toThrow('浏览器开发模式');
    await expect(service.invoke('matches.list', { accountId: 'invalid' })).rejects.toThrow();
    await expect(service.invoke('config.update', { inputHookEnabled: true })).rejects.toThrow();
    expect(await service.invoke('app.bootstrap', null)).toMatchObject({
      config: { replayEnabled: false },
      updates: { mode: 'disabled' },
    });
  }, 30000);
});
