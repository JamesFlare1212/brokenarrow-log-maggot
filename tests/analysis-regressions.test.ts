import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  emptyMatch,
  emptyPlayer,
  mergeMatch,
  miniInfoFromReport,
  normalizeMatch,
  winnerFromAnalysis,
} from '@ba/shared';
import { Database } from '../apps/server/src/storage/database';
import { BatraceClient } from '../apps/server/src/network/client';
import { Analyzer } from '../apps/server/src/players/analyzer';
import { TrackerService } from '../apps/server/src/players/tracker';

const resources: Array<{ db: Database; client: BatraceClient }> = [];
function setup(
  fetchImpl: typeof fetch = async () => {
    throw new Error('Unexpected network');
  },
) {
  const db = new Database(':memory:');
  const client = new BatraceClient(db, { fetch: fetchImpl }, '4.0.0');
  resources.push({ db, client });
  const analyzer = new Analyzer(client, db);
  return { db, client, analyzer, tracker: new TrackerService(db, client, analyzer) };
}
afterEach(async () => {
  for (const { db, client } of resources.splice(0)) {
    await client.close();
    db.close();
  }
});
const points = Array.from({ length: 13 }, (_, i) => ({
  matchId: String(1000 + i),
  ratingBefore: 100,
  ratingAfter: 110,
  won: true,
}));
function ranking(ids = ['1', '2', '3', '4', '5']) {
  return [
    ...ids.map((playerId, i) => ({ playerId, teamId: 0, score: 5 - i })),
    ...['6', '7', '8', '9', '10'].map((playerId, i) => ({ playerId, teamId: 1, score: 5 - i })),
  ];
}
function cacheMatches(db: Database, mvpRanking: unknown[], economy?: unknown) {
  db.saveCache('analysis:1', { matchCount: 12, trend: { points: points.slice(0, 12) } }, 21600000);
  for (const p of points.slice(0, 12))
    db.saveCache(`amatch:${p.matchId}`, { mvpRanking, economy }, 86400000);
}

describe('analysis report regressions', () => {
  it('preserves the last 30 chronological ratings independently of the 12-match table', async () => {
    const { db, analyzer } = setup();
    const history = Array.from({ length: 35 }, (_, index) => ({
      matchId: String(100 + index),
      ratingBefore: 1800 + index * 3.5,
      ratingAfter: 1803.5 + index * 3.5,
      endTime: 1800000000000 + index * 3600000,
    }));
    db.saveCache('analysis:1', { trend: { points: history } }, 21600000);

    const report = await analyzer.report('1');
    expect(report.ratingTrend).toEqual(history.slice(-30));
    expect(report.ratingTrend.at(-1)?.ratingAfter).toBe(report.elo);
    expect(report.recentMatches).toHaveLength(12);
    expect(report.recentMatches[0]?.matchId).toBe('134');
  });
  it('keeps missing ratings as gaps and preserves zero instead of reconstructing scores', async () => {
    const { db, analyzer } = setup();
    db.saveCache(
      'analysis:1',
      {
        trend: {
          points: [
            { matchId: 1, ratingBefore: 0, ratingAfter: 0 },
            { matchId: 2, ratingBefore: 10, ratingAfter: 'invalid' },
            { matchId: 3, ratingAfter: 25.75 },
          ],
        },
      },
      21600000,
    );

    expect((await analyzer.report('1')).ratingTrend).toEqual([
      { matchId: '1', endTime: null, ratingBefore: 0, ratingAfter: 0 },
      { matchId: '2', endTime: null, ratingBefore: 10, ratingAfter: null },
      { matchId: '3', endTime: null, ratingBefore: null, ratingAfter: 25.75 },
    ]);
  });
  it.each([null, {}, { name: '' }])('rejects invalid fallback info %j', async (info) => {
    const { db, analyzer } = setup();
    db.saveCache('analysis:1', { error: 'Not found' }, 21600000);
    db.saveCache('info:1', { info }, 21600000);
    await expect(analyzer.report('1')).rejects.toThrow();
    expect(db.snapshot('1')).toBeNull();
  });
  it('excludes unknown outcomes and exposes the actual win-rate sample count', async () => {
    const { db, analyzer } = setup();
    db.saveCache(
      'analysis:1',
      {
        matchCount: 82,
        trend: {
          points: [
            { matchId: '1', won: true, kdRatio: 1 },
            { matchId: '2', won: false, kdRatio: 1 },
            { matchId: '3', won: null, kdRatio: 4 },
          ],
        },
      },
      21600000,
    );
    await expect(analyzer.report('1')).resolves.toMatchObject({
      matchCount: 82,
      sampleCount: 2,
      kd: 4,
      wins: 1,
      losses: 1,
      winRate: 50,
    });
  });
  it('persists successful fallback info and uses decided games for its win rate', async () => {
    const { db, analyzer } = setup();
    db.saveCache('analysis:1', {}, 21600000);
    db.saveCache(
      'info:1',
      {
        info: { name: 'Player', rating: 100 },
        statInfo: { fightsCountRt: 20, winCountRt: 6, lossCountRt: 4 },
      },
      21600000,
    );
    const report = await analyzer.report('1');
    expect(report).toMatchObject({ fallback: true, matchCount: 20, sampleCount: 10, winRate: 60 });
    expect(report.ratingTrend).toEqual([]);
    expect(db.snapshot('1')).toEqual(miniInfoFromReport(report));
  });
  it('force refresh also refreshes fallback info instead of returning a fresh old cache', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (url) =>
      String(url).includes('/analysis/player')
        ? new Response('No analysis', { status: 404 })
        : Response.json({ info: { name: 'New', rating: 200 } }),
    );
    const { db, analyzer } = setup(fetchImpl);
    db.saveCache('info:1', { info: { name: 'Old', rating: 100 } }, 21600000);
    await expect(analyzer.report('1', true)).resolves.toMatchObject({ fallback: true, elo: 200 });
    expect(fetchImpl.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      '/user/1',
      '/api/analysis/player',
      '/api/players/info',
    ]);
  });
  it('force failures never return stale analysis or stale fallback as success', async () => {
    const { db, analyzer } = setup(async () => new Response('Down', { status: 503 }));
    db.saveCache('analysis:1', { matchCount: 1, trend: { points: [] } }, 1, Date.now() - 10000);
    db.saveCache('info:1', { info: { name: 'Old' } }, 1, Date.now() - 10000);
    await expect(analyzer.report('1', true)).rejects.toThrow('503');
  });
});

describe('ranked sample and ranking regressions', () => {
  it('allows one calculation across all players and releases it after failure or success', async () => {
    const { analyzer, client, db } = setup();
    cacheMatches(db, ranking());
    const request = vi.spyOn(client, 'analysisPlayer');
    const first = analyzer.maggot('1', () => {
      throw new Error('Progress observer stopped');
    });
    const overlapping = ['1', '2'].map((id) => analyzer.maggot(id, () => {}));
    await Promise.all([
      expect(first).rejects.toThrow('Progress observer stopped'),
      ...overlapping.map((query) => expect(query).rejects.toThrow('already running')),
    ]);
    expect(request).toHaveBeenCalledTimes(1);
    await expect(analyzer.maggot('1', () => {})).resolves.toMatchObject({ complete: true });
    db.saveCache('analysis:2', { trend: { points: [] } }, 21600000);
    await expect(analyzer.maggot('2', () => {})).resolves.toMatchObject({ complete: false });
    expect(request.mock.calls).toEqual([['1'], ['1'], ['2']]);
  });
  it.each(['spectator', 'duplicate', 'invalid-score'])(
    'rejects malformed five-versus-five sample: %s',
    async (kind) => {
      const { db, analyzer } = setup();
      const mvp = ranking(kind === 'duplicate' ? ['1', '2', '2', '3', '4'] : undefined);
      if (kind === 'spectator') mvp[9]!.teamId = 100;
      if (kind === 'invalid-score') mvp[9]!.score = NaN;
      cacheMatches(db, mvp);
      await expect(analyzer.maggot('1', () => {})).resolves.toMatchObject({
        complete: false,
        index: null,
        rows: [],
      });
    },
  );
  it('assigns the same average rank to tied scores regardless of array ordering', async () => {
    const { db, analyzer } = setup();
    cacheMatches(
      db,
      ranking().map((p) => ({ ...p, score: 0 })),
    );
    await expect(analyzer.maggot('1', () => {})).resolves.toMatchObject({
      index: 5.5,
      averageRank: 3,
    });
    cacheMatches(
      db,
      ranking(['5', '4', '3', '2', '1']).map((p) => ({ ...p, score: 0 })),
    );
    await expect(analyzer.maggot('1', () => {})).resolves.toMatchObject({
      index: 5.5,
      averageRank: 3,
    });
  });
  it('keeps known kill ranks when investment data is absent and shares partial tie positions', async () => {
    const { db, analyzer } = setup();
    const mvp = ranking();
    mvp[0]!.score = 4;
    cacheMatches(db, mvp, {
      players: ['1', '2', '3', '4', '5'].map((playerId) => ({ playerId, returnValue: 100 })),
    });
    const result = await analyzer.maggot('1', () => {});
    expect(result.rows[0]).toMatchObject({
      mvpRank: 1.5,
      killRank: 3,
      lossRank: null,
      kdRank: null,
    });
  });
  it('counts failed request attempts as well as successful requests', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (url) => {
      if (String(url).includes('/analysis/player'))
        return Response.json({ matchCount: 13, trend: { points } });
      if (String(url).endsWith('matchid=1012')) return new Response('Down', { status: 503 });
      return Response.json({ mvpRanking: ranking() });
    });
    const { analyzer } = setup(fetchImpl);
    const report = await analyzer.maggot('1', () => {});
    expect(report).toMatchObject({ complete: true, calls: 16 });
    expect(fetchImpl).toHaveBeenCalledTimes(16);
  });
});

describe('match sync regressions', () => {
  it('keeps public FID lookups in the global archive, without an unrelated active account or encounters', async () => {
    const { db, tracker } = setup();
    db.observeAccount('1', 'Player One', 'Local Persona', 100);
    db.setState('activeAccountId', '1');
    const before = db.accounts();
    db.saveCache(
      'match:123',
      {
        matchInfo: { EndTime: 1700000000, Data: { '2': { Name: 'Two' }, '3': { Name: 'Three' } } },
      },
      86400000,
    );
    expect(await tracker.detail('123')).toMatchObject({ localPlayerId: null, outcome: 'unknown' });
    expect(db.match('123')).toMatchObject({
      localPlayerId: null,
      players: [{ id: '2' }, { id: '3' }],
    });
    expect(db.matches('1')).toEqual([]);
    expect(db.accounts()).toEqual(before);
    expect(db.player('2')).toBeNull();
    expect(db.deleteAccount('1')).toEqual({ removedMatches: 0 });
    expect(db.match('123')).not.toBeNull();
  });
  it('does not revive deleted FIDs from recent sync or a detail refresh; explicit add restores a shared match', async () => {
    const raw = {
      Data: { '1': { Name: 'One', OldRating: 10, NewRating: 11 }, '2': { Name: 'Two' } },
      EndTime: 1700000000,
    };
    const { db, tracker } = setup(async () => Response.json({ matchInfo: raw }));
    db.observeAccount('2', 'Two');
    db.setState('activeAccountId', '1');
    db.saveCache('myMatches:1:10', { matches: [{ matchId: '123', data: raw }] }, 86400000);
    await tracker.sync();
    expect(db.player('2')?.lastSeen).toBe(1700000000000);
    expect(db.matches('1')).toHaveLength(1);
    expect(db.deleteMatch('123')).toBe(true);
    await tracker.sync();
    expect(db.matches()).toEqual([]);
    expect(await tracker.detail('123', true)).toMatchObject({ fid: '123' });
    expect(db.match('123')).toBeNull();
    await tracker.detail('123', true, 'restore');
    expect(db.matches('1')).toHaveLength(1);
    expect(db.deleteAccount('1')).toEqual({ removedMatches: 0 });
    expect(db.match('123')?.localPlayerId).toBe('2');
    expect(db.matches('2')).toHaveLength(1);
  });
  it('does not recreate a deleted account when its in-flight recent feed returns a shared match', async () => {
    const { db, client, tracker } = setup();
    const data = { Data: { '1': { Name: 'One' }, '2': { Name: 'Two' } } };
    db.saveMatch(normalizeMatch(data, { id: '123', localId: '1' }));
    db.observeAccount('2', 'Two');
    db.setState('activeAccountId', '1');
    vi.spyOn(client, 'playerMatches').mockResolvedValue({
      source: 'network',
      at: Date.now(),
      value: { matches: [{ matchId: '123', data }] },
    });
    const pending = tracker.sync();
    expect(db.deleteAccount('1')).toEqual({ removedMatches: 0 });
    await pending;
    expect(db.accounts().map((account) => account.id)).toEqual(['2']);
    expect(db.matches('1')).toEqual([]);
    expect(db.matches('2')).toHaveLength(1);
  });
  it('requires explicit winner evidence rather than treating destruction score as a match result', () => {
    const teamComparison = {
      teamATotals: { destructionScore: 10000 },
      teamBTotals: { destructionScore: 100 },
    };
    expect(winnerFromAnalysis({ teamComparison })).toBeNull();
    expect(winnerFromAnalysis({ teamComparison, winnerTeamId: 1 })).toBe(1);
    expect(winnerFromAnalysis({ teamComparison, winnerTeamId: 0 })).toBe(0);
    expect(winnerFromAnalysis({ winnerTeamId: 100 })).toBeNull();
  });
  it('keeps a freshly completed detail after saving the earlier sparse recent snapshot', async () => {
    const { db, tracker } = setup();
    db.saveMatch({
      ...emptyMatch('123'),
      localPlayerId: '1',
      players: [{ ...emptyPlayer('1', 'Log name'), teamId: 1 }],
    });
    db.setState('activeAccountId', '1');
    db.saveCache(
      'myMatches:1:10',
      { matches: [{ matchId: '123', data: { Type: 1, Data: '@{1=;}' } }] },
      1800000,
      Date.now() - 10000,
    );
    db.saveCache(
      'match:123',
      { matchInfo: { Type: 1, WinnerTeam: 0, Data: { '1': { Name: 'API name', TeamId: 0 } } } },
      86400000,
    );
    await tracker.sync();
    expect(db.match('123', '1')).toMatchObject({
      outcome: 'win',
      players: [{ name: 'API name', teamId: 0 }],
    });
  });
  it('does not downgrade a newer API response when an older response arrives later', () => {
    const newer = normalizeMatch(
      { Data: { '1': { Name: 'New', TeamId: 0, OldRating: 100, NewRating: 110 } } },
      { id: '123', localId: '1', now: 200 },
    );
    const older = normalizeMatch(
      { Data: { '1': { Name: 'Old', TeamId: 1, OldRating: 100, NewRating: 90 } } },
      { id: '123', localId: '1', now: 100 },
    );
    expect(mergeMatch(newer, older)).toMatchObject({
      outcome: 'win',
      updatedAt: 200,
      players: [{ name: 'New', teamId: 0, newRating: 110 }],
    });
  });
});
