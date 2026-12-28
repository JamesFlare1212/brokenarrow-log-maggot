import type { Match, MatchTimelineResult, PlayerProfile } from '@ba/contracts';
import {
  array,
  awaitingMatchReport,
  object,
  text,
  normalizeMatch,
  normalizePlayer,
  replayVersion,
  playersFromData,
  winnerFromAnalysis,
  determineOutcome,
  matchTitles,
  matchScoreLabels,
  withScoreLabelEvidence,
  SCORE_LABEL_RULE,
  MAX_SCORE_LABELS,
} from '@ba/shared';
import type { Database } from '../storage/database';
import type { BatraceClient } from '../network/client';
import { TraceService } from './traces';
import { GameApi } from '../network/game-api';
import { gameRoutes } from '../network/game-routes';
import { ReplayTimelineService } from '../replays/timeline';
import type { Analyzer } from './analyzer';
export class TrackerService {
  readonly traces: TraceService;
  private game: GameApi;
  private replays: ReplayTimelineService;
  constructor(
    private db: Database,
    private client: BatraceClient,
    private analyzer: Analyzer,
    replayDirectory?: string,
  ) {
    this.game = new GameApi(client);
    this.traces = new TraceService(db, client);
    this.replays = new ReplayTimelineService(this.game, db, replayDirectory);
  }
  list(accountId?: string): Match[] {
    const recorded = this.client.offline && !!this.db.state('offlineBatraceFixture', null);
    return this.db.projectedMatches(accountId, recorded, (match) => {
      const raw = recorded && match.fid ? this.cachedReport(match.fid) : undefined;
      const complete = raw
        ? normalizeMatch(raw, {
            id: match.id,
            previous: match,
            localId: match.localPlayerId,
            now: match.updatedAt,
          })
        : match;
      return this.withAwards(
        recorded ? this.withCachedSupply(complete) : this.withCachedVersion(complete),
        raw,
      );
    });
  }
  private cachedReport(fid: string) {
    const official = this.db.cache('official:fight:' + fid, true);
    return official ? { matchInfo: official.value } : this.db.cache('match:' + fid, true)?.value;
  }
  private withAwards(match: Match, raw?: unknown, analysis?: unknown): Match {
    const cached = raw ?? (match.fid ? this.cachedReport(match.fid) : undefined);
    const scores =
      analysis ?? (match.fid ? this.db.cache(`amatch:${match.fid}`, true)?.value : undefined);
    return {
      ...match,
      titles: cached ? matchTitles(match, cached) : (match.titles ?? matchTitles(match)),
      scoreLabels:
        match.endedAt === null
          ? {}
          : scores
            ? matchScoreLabels(match, scores, cached)
            : match.scoreLabelRule === SCORE_LABEL_RULE
              ? withScoreLabelEvidence(
                  match,
                  Object.fromEntries(
                    Object.entries(match.scoreLabels ?? {}).map(([id, labels]) => [
                      id,
                      labels.slice(0, MAX_SCORE_LABELS),
                    ]),
                  ),
                  undefined,
                  cached,
                )
              : {},
      scoreLabelRule: SCORE_LABEL_RULE,
    };
  }
  private withCachedSupply(match: Match): Match {
    return this.withReplaySupply(this.withCachedVersion(match), this.supplySource(match)?.value);
  }
  private withCachedVersion(match: Match): Match {
    if (!match.fid || !/^[1-9]\d{0,31}$/.test(match.fid)) return match;
    const version = replayVersion(
      this.db.cache(gameRoutes.replay(match.fid).key, true)?.value,
      match.fid,
    );
    return version ? { ...match, clientVersion: version } : match;
  }
  private supplySource(match: Match) {
    if (
      !match.fid ||
      !/^[1-9]\d{0,31}$/.test(match.fid) ||
      !match.players.some((p) => p.supplyProvided == null || p.supplyFromAllies == null)
    )
      return undefined;
    return this.db.cache(gameRoutes.meta(match.fid).key, true);
  }
  private withReplaySupply(match: Match, value: unknown): Match {
    if (!value) return match;
    const meta = object(value);
    if (text(meta.id) !== match.fid) return match;
    const roster = object(object(object(meta.details).FightStatistic).Data);
    const players = match.players.map((p) => {
      const record = object(roster[p.id]);
      if (text(record.Id) !== p.id) return p;
      const stats = normalizePlayer(record, p.id);
      if (stats.teamId !== p.teamId) return p;
      return {
        ...p,
        supplyProvided: p.supplyProvided ?? stats.supplyProvided,
        supplyFromAllies: p.supplyFromAllies ?? stats.supplyFromAllies,
        supplyDestroyed: p.supplyDestroyed ?? stats.supplyDestroyed,
        supplyPoints: p.supplyPoints ?? stats.supplyPoints,
      };
    });
    return { ...match, players };
  }
  localDetail(id: string): Match {
    const match = this.db.match(id);
    if (!match) throw new Error('Local match not found');
    return this.withAwards(this.withCachedSupply(match));
  }
  timeline(fid: string, force = false, includeStream = false): Promise<MatchTimelineResult> {
    return this.replays.timeline(fid, force, includeStream);
  }
  supply(fid: string, force = false) {
    return this.replays.supply(fid, force);
  }
  async detail(
    fid: string,
    force = false,
    intent: 'lookup' | 'restore' | 'open' = 'lookup',
    onReport?: () => void,
  ): Promise<Match> {
    const previous = this.db.match(fid);
    if (previous?.mode === 'pve') return this.withAwards(previous);
    let result;
    try {
      result = await this.game.match(fid, force);
    } catch (error) {
      if (!force && previous)
        return {
          ...this.withAwards(this.withCachedSupply(previous)),
          warning: error instanceof Error ? error.message : String(error),
        };
      throw error;
    }
    const raw = object(result.value),
      data = object(raw.matchInfo);
    if (!raw.matchInfo || data.Data == null)
      throw new Error('Match not found or incomplete match response');
    if (
      typeof data.Data === 'string'
        ? !/\d+\s*=/.test(data.Data)
        : Object.keys(object(data.Data)).length === 0
    )
      throw new Error('Match has no valid roster');
    const active = this.db.state<string | null>('activeAccountId', null);
    const owner =
      previous?.localPlayerId ??
      (active &&
      (previous?.players.some((p) => p.id === active) ||
        playersFromData(data.Data).some((p) => p.id === active))
        ? active
        : null);
    let match = normalizeMatch(
      { ...data, localPlayerId: owner },
      {
        id: fid,
        previous: previous || undefined,
        localId: owner,
        now: result.at,
      },
    );
    if (previous && awaitingMatchReport(previous) && match.outcome === 'unknown')
      match.endedAt = previous.endedAt;
    match = this.withCachedVersion(match);
    const versionRequest =
      intent !== 'lookup' && !match.clientVersion && !awaitingMatchReport(match)
        ? this.game
            .replay(fid)
            .then((r) => replayVersion(r.value, fid))
            .catch(() => undefined)
        : undefined;
    let analysis: unknown;
    if (
      !this.client.offline &&
      result.source !== 'stale' &&
      ((match.endedAt !== null && match.durationSec) ||
        (match.mode === 'custom' && match.outcome === 'unknown'))
    ) {
      if (onReport) {
        this.db.saveMatch(match);
        onReport();
      }
      try {
        analysis = (await this.client.analysisMatch(fid, force)).value;
        if (match.mode === 'custom' && match.outcome === 'unknown') {
          const winner = winnerFromAnalysis(analysis),
            outcome = determineOutcome(match.players, match.localPlayerId, match.mode, winner);
          match = { ...match, winnerTeamId: outcome.winner, outcome: outcome.outcome };
        }
      } catch {}
    }
    const source = this.supplySource(match);
    const supply =
      source === null && this.client.fixtureCache && this.client.replaying
        ? await this.game.meta(fid).catch(() => null)
        : source;
    const clientVersion = await versionRequest;
    if (clientVersion) match.clientVersion = clientVersion;
    match = this.withAwards(this.withReplaySupply(match, supply?.value), result.value, analysis);
    if (result.source === 'stale')
      return { ...match, warning: 'Cached match data; BATrace is unavailable' };
    if (!this.client.offline) {
      if (intent === 'restore') this.db.restoreMatch(match);
      else this.db.saveMatch(match);
    }
    return match;
  }
  async recent(id: string, force = false): Promise<{ matches: Match[]; stale: boolean }> {
    const result = await this.game.recent(id, force),
      list = array(object(result.value).matches);
    const matches = list
      .map((v) => {
        const raw = object(v),
          fid = text(raw.matchId);
        return normalizeMatch(raw.data, {
          id: fid,
          localId: id,
          previous: this.db.match(fid, id) || undefined,
          now: result.at,
        });
      })
      .filter((m) => /^\d+$/.test(m.id));
    if (!this.client.offline && result.source !== 'stale')
      for (const match of matches) {
        if (match.mode !== 'custom' || match.outcome !== 'unknown') continue;
        try {
          const result = await this.client.analysisMatch(match.id),
            winner = winnerFromAnalysis(result.value),
            outcome = determineOutcome(match.players, id, match.mode, winner);
          match.winnerTeamId = winner;
          match.outcome = outcome.outcome;
        } catch {}
      }
    return {
      matches: matches.map((match) => this.withAwards(match)),
      stale: result.source === 'stale',
    };
  }
  async profile(id: string, force = false): Promise<PlayerProfile> {
    const local = this.db.player(id, this.client.offline),
      snapshot = this.db.snapshot(id),
      profile: PlayerProfile = {
        id,
        name: local?.name || snapshot?.name || this.db.cachedSearchName(id) || id,
        names: local?.names || [],
        firstSeen: local?.firstSeen ?? null,
        lastSeen: local?.lastSeen ?? null,
        encounters: this.db.encounters(id),
        banned: this.db.bans().find((b) => b.id === id) || null,
        recentMatches: [],
        recentError: null,
        latestElo: null,
        info: snapshot,
      };
    const results = await Promise.allSettled([
      this.recent(id, force),
      this.analyzer.report(id, force),
      this.traces.check(id, force),
    ]);
    if (results[2].status === 'fulfilled') profile.trace = this.traces.list(id)[0] ?? null;
    if (results[0].status === 'fulfilled') {
      profile.recentMatches = results[0].value.matches;
      profile.latestElo =
        profile.recentMatches.find((m) => m.mode === 'ranked' && m.eloAfter !== null)?.eloAfter ??
        null;
      if (results[0].value.stale) profile.recentError = 'Recent matches are cached';
    } else
      profile.recentError =
        results[0].reason instanceof Error ? results[0].reason.message : String(results[0].reason);
    if (results[1].status === 'fulfilled') {
      profile.info = this.analyzer.mini(results[1].value);
      if (results[1].value.official && profile.info.elo !== null)
        profile.latestElo = profile.info.elo;
      profile.name = results[1].value.name || profile.name;
    }
    return profile;
  }
  async sync(): Promise<void> {
    if (this.client.fixtureCache) return;
    const id = this.db.state<string | null>('activeAccountId', null);
    if (!id) return;
    const result = await this.recent(id);
    if (result.stale || this.db.state<string | null>('activeAccountId', null) !== id) return;
    const pending = this.db
      .matches()
      .filter(
        (m) => m.fid && m.mode !== 'pve' && m.outcome === 'unknown' && !awaitingMatchReport(m),
      )
      .slice(0, 20);
    this.db.transaction(() => {
      for (const match of result.matches) this.db.saveMatch(match);
    });
    for (const match of pending) {
      try {
        await this.detail(match.fid!);
      } catch {}
    }
    this.db.transaction(() => {
      this.db.setState('lastMatchSync', Date.now());
    });
  }
}
