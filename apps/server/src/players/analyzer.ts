import type { MaggotReport, MaggotRow, MiniInfo, PlayerReport } from '@ba/contracts';
import {
  array,
  object,
  number,
  text,
  timestamp,
  team,
  summarizeMaggot,
  MAP_NAMES,
  catalogUnit,
} from '@ba/shared';
import type { Database } from '../storage/database';
import { GameApi } from '../network/game-api';
import { type BatraceClient, OfflineCacheMiss } from '../network/client';
export class Analyzer {
  private maggotQueryRunning = false;
  private game: GameApi;
  constructor(
    private client: BatraceClient,
    private db: Database,
  ) {
    this.game = new GameApi(client);
  }
  async report(id: string, force = false): Promise<PlayerReport> {
    const user = await this.game.user(id, force).catch(() => null);
    const fields = object(user?.value);
    const market = text(fields.marketId);
    const personal =
      market && /^[1-9]\d*$/.test(market)
        ? await this.game.personal(market, force).catch(() => null)
        : null;
    const totals = object(personal?.value);
    const rating = object(object(totals.statisticByLobbyType).Rating);
    const official = user
      ? {
          rank: number(fields.rk),
          wins: number(rating.winsCount),
          losses: number(rating.losesCount),
          kd: number(rating.kdRatio),
          captured: number(totals.capturedZonesCount),
          friendly: number(totals.killsFriendlyFireCount),
          supplies: number(totals.supplyPointsConsumed),
        }
      : undefined;
    const recordedInfo = this.client.offline
      ? object(object(this.db.cache('info:' + id, true)?.value).info)
      : {};
    const name =
      text(fields.name) ||
      text(recordedInfo.name) ||
      this.db.player(id, this.client.offline)?.name ||
      this.db.cachedSearchName(id) ||
      id;
    try {
      const response = await this.client.analysisPlayer(id, force),
        a = object(response.value);
      if (a.matchCount == null && !Array.isArray(object(a.trend).points))
        throw new Error('No analysis');
      const points = array(object(a.trend).points).map(object),
        latest = points.at(-1) || {},
        wins = points.filter((p) => p.won === true).length,
        losses = points.filter((p) => p.won === false).length,
        sampleCount = wins + losses;
      const maps = array(a.mapPerformance).map(object);
      for (const map of maps) {
        const mapId = number(map.mapId),
          name = text(map.mapName);
        if (!this.client.fixtureCache && mapId !== null && name && !MAP_NAMES[mapId]) {
          MAP_NAMES[mapId] = name;
          this.db.sql
            .prepare(
              'INSERT INTO map_names VALUES(?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name',
            )
            .run(mapId, name);
        }
      }
      const report: PlayerReport = {
        id,
        name,
        ...(official && { official }),
        level: number(fields.lvl) ?? number(recordedInfo.level),
        fallback: false,
        matchCount:
          number(rating.fightsCount) ??
          number(fields.rtgms) ??
          number(a.matchCount) ??
          points.length,
        sampleCount,
        elo: number(fields.rt) ?? number(latest.ratingAfter),
        kd: number(latest.kdRatio),
        dmr: number(latest.dmr),
        winRate: sampleCount ? Math.round((wins / sampleCount) * 100) : null,
        wins,
        losses,
        updatedAt: response.at,
        stale:
          response.source === 'stale' || user?.source === 'stale' || personal?.source === 'stale',
        ratingTrend: points.slice(-30).map((p) => ({
          matchId: text(p.matchId),
          endTime: timestamp(p.endTime),
          ratingBefore: number(p.ratingBefore),
          ratingAfter: number(p.ratingAfter),
        })),
        recentMatches: points
          .slice(-12)
          .reverse()
          .map((p) => ({
            matchId: text(p.matchId),
            won: typeof p.won === 'boolean' ? p.won : null,
            eloDelta:
              number(p.ratingAfter) !== null && number(p.ratingBefore) !== null
                ? Number(p.ratingAfter) - Number(p.ratingBefore)
                : null,
            kd: number(p.kdRatio),
            dmr: number(p.dmr),
            destruction: number(p.destructionScore),
            losses: number(p.lossesScore),
            objectives: number(p.objectivesCaptured),
            endTime: timestamp(p.endTime),
          })),
        favUnits: array(a.highlightUnits)
          .map(object)
          .map((u) => ({
            name: catalogUnit(text(u.unitId))?.name ?? text(u.unitName, `unit:${u.unitId}`),
            icon: catalogUnit(text(u.unitId))?.icon,
            value: number(u.totalDamage),
            spawn: number(u.spawnCount),
            roi: number(u.avgRoi),
          })),
        categories: array(a.categoryPreferences)
          .map(object)
          .map((c) => ({
            key: text(c.categoryKey),
            pct: number(c.percentage),
            totalCost: number(c.totalCost),
          })),
        mapStats: maps.map((m) => ({
          mapId: number(m.mapId),
          name: MAP_NAMES[Number(m.mapId)] ?? text(m.mapName),
          matchCount: number(m.matchCount) ?? 0,
          winRate: number(m.winRate),
          avgKd: number(m.avgKd),
          avgDestructionScore: number(m.avgDestructionScore),
        })),
        style: text(object(a.playStyle).primaryStyle) || null,
      };
      if (!this.client.offline) this.db.saveSnapshot(id, this.mini(report));
      return report;
    } catch (analysisError) {
      try {
        const result = user
            ? {
                value: {
                  info: { name, level: fields.lvl, rating: fields.rt },
                  statInfo: {
                    winCountRt: rating.winsCount,
                    lossCountRt: rating.losesCount,
                    fightsCountRt: rating.fightsCount ?? fields.rtgms,
                  },
                },
                at: user.at,
                source: personal?.source === 'stale' ? 'stale' : user.source,
              }
            : await this.client.playerInfo(id, force),
          raw = object(result.value),
          info = object(raw.info),
          stats = object(raw.statInfo);
        if (!text(info.name).trim())
          throw new Error('Player not found or incomplete BATrace response');
        const wins = number(stats.winCountRt) ?? 0,
          losses = number(stats.lossCountRt) ?? 0,
          count = number(stats.fightsCountRt) ?? wins + losses;
        const report: PlayerReport = {
          id,
          name: text(info.name, name),
          level: number(info.level),
          fallback: true,
          ...(official && { official }),
          matchCount: count,
          sampleCount: wins + losses,
          elo: number(info.rating),
          kd: null,
          dmr: null,
          winRate: wins + losses ? Math.round((wins / (wins + losses)) * 100) : null,
          wins,
          losses,
          updatedAt: result.at,
          stale: result.source === 'stale',
          ratingTrend: [],
          recentMatches: [],
          favUnits: [],
          categories: [],
          mapStats: [],
          style: null,
        };
        if (!this.client.offline) this.db.saveSnapshot(id, this.mini(report));
        return report;
      } catch (infoError) {
        throw analysisError instanceof OfflineCacheMiss ? infoError : analysisError;
      }
    }
  }
  async rosterInfo(id: string): Promise<MiniInfo> {
    const saved = this.db.snapshot(id);
    if (saved && !saved.stale)
      return this.client.offline && !this.client.fixtureCache ? { ...saved, stale: true } : saved;
    try {
      return this.mini(await this.report(id));
    } catch (error) {
      if (saved) return saved;
      throw error;
    }
  }
  mini(report: PlayerReport): MiniInfo {
    return {
      name: report.name,
      elo: report.elo,
      kd: report.kd,
      winRate: report.winRate,
      matchCount: report.matchCount,
      sampleCount: report.sampleCount,
      fallback: report.fallback,
      category: report.categories[0]?.key ?? null,
      topUnits: report.favUnits.map((u) => u.name).join(', '),
      updatedAt: report.updatedAt,
      stale: report.stale,
    };
  }
  async maggot(
    id: string,
    progress: (done: number, scanned: number) => void,
  ): Promise<MaggotReport> {
    if (this.maggotQueryRunning) throw new Error('A Maggot Index query is already running');
    this.maggotQueryRunning = true;
    let calls = 0;
    try {
      const a = await this.client.analysisPlayer(id);
      calls += a.attempts ?? 0;
      if (a.source === 'stale' && !this.client.offline)
        throw new Error('Fresh ranked match data is required');
      const points = array(object(object(a.value).trend).points)
        .map(object)
        .filter(
          (p) =>
            /^\d+$/.test(text(p.matchId)) &&
            number(p.ratingBefore) !== null &&
            number(p.ratingAfter) !== null &&
            Math.abs(Number(p.ratingAfter) - Number(p.ratingBefore)) >= 0.01,
        )
        .slice(-30)
        .reverse();
      const rows: MaggotRow[] = [],
        seen = new Set<string>();
      for (const [i, p] of points.entries()) {
        if (rows.length >= 12) break;
        const matchId = text(p.matchId);
        if (seen.has(matchId)) continue;
        seen.add(matchId);
        try {
          const response = await this.client.analysisMatch(matchId),
            raw = object(response.value),
            mvp = array(raw.mvpRanking).map(object),
            me = mvp.find((p) => text(p.playerId) === id),
            myTeam = me ? team(me.teamId) : null;
          calls += response.attempts ?? 0;
          const active = mvp.filter((p) => team(p.teamId) === 0 || team(p.teamId) === 1);
          if (
            !me ||
            (myTeam !== 0 && myTeam !== 1) ||
            active.length !== 10 ||
            new Set(active.map((p) => text(p.playerId))).size !== 10 ||
            active.some((p) => !/^[1-9]\d*$/.test(text(p.playerId)) || number(p.score) === null) ||
            active.filter((p) => team(p.teamId) === 0).length !== 5 ||
            active.filter((p) => team(p.teamId) === 1).length !== 5
          )
            continue;
          const allies = active.filter((p) => team(p.teamId) === myTeam);
          const rankOf = (values: Array<{ id: string; value: number }>, ascending = false) => {
            const mine = values.find((p) => p.id === id)!.value;
            const better = values.filter((p) =>
              ascending ? p.value < mine : p.value > mine,
            ).length;
            const equal = values.filter((p) => p.value === mine).length;
            return better + (equal + 1) / 2;
          };
          const rank = rankOf(
            allies.map((p) => ({ id: text(p.playerId), value: Number(p.score) })),
          );
          const economy = array(object(raw.economy).players).map(object),
            stats = allies.map((p) => {
              const entries = economy.filter((e) => text(e.playerId) === text(p.playerId));
              const e = entries.length === 1 ? entries[0] : undefined;
              return {
                id: text(p.playerId),
                kill: e ? number(e.returnValue) : null,
                loss:
                  e && number(e.investment) !== null && number(e.refunded) !== null
                    ? Math.max(0, Number(e.investment) - Number(e.refunded))
                    : null,
              };
            });
          const rankMetric = (kind: 'kill' | 'loss' | 'kd'): number | null => {
            if (
              stats.some((s) =>
                kind === 'kill'
                  ? s.kill === null
                  : kind === 'loss'
                    ? s.loss === null
                    : s.kill === null || s.loss === null,
              )
            )
              return null;
            const value = (s: (typeof stats)[number]) =>
              kind === 'kill'
                ? s.kill || 0
                : kind === 'loss'
                  ? s.loss || 0
                  : (s.kill || 0) / (s.loss || 1);
            return rankOf(
              stats.map((s) => ({ id: s.id, value: value(s) })),
              kind === 'loss',
            );
          };
          rows.push({
            matchId,
            won: typeof p.won === 'boolean' ? p.won : null,
            mvpRank: rank,
            killRank: rankMetric('kill'),
            lossRank: rankMetric('loss'),
            kdRank: rankMetric('kd'),
            eloDelta: Number(p.ratingAfter) - Number(p.ratingBefore),
          });
        } catch (error) {
          calls += number(object(error).attempts) ?? 0;
        } finally {
          progress(rows.length, i + 1);
        }
      }
      return summarizeMaggot(id, rows, calls);
    } finally {
      this.maggotQueryRunning = false;
    }
  }
}
