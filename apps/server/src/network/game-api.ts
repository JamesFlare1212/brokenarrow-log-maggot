import type { SearchPlayer } from '@ba/contracts';
import { array, number, object, text, validReplayPayload } from '@ba/shared';
import { projectConfig } from '../config';
import type { BatraceClient, DataResult } from './client';
import { gameRoutes as routes, type GameRoute } from './game-routes';

const ttl = projectConfig.cache.ttlMs;
const validId = (value: unknown) => /^[1-9]\d{0,31}$/.test(text(value));
const hasRoster = (value: unknown) =>
  Object.entries(object(object(value).Data)).some(
    ([key, p]) =>
      validId(key) && !!text(object(p).Name).trim() && String(object(p).Id ?? key) === key,
  );
const validUser = (value: unknown) =>
  validId(object(value).id) && !!text(object(value).name).trim();

export const gameChecks = {
  user: (id: string) => (value: unknown) => validUser(value) && text(object(value).id) === id,
  batch: (group: string[]) => (value: unknown) =>
    Array.isArray(value) &&
    value.every((u) => validUser(u) && group.includes(text(object(u).id))) &&
    group.every((id) => value.some((u) => text(object(u).id) === id)) &&
    value.length === group.length,
  alternate: (kind: 'steam' | 'market', value: string) => (raw: unknown) =>
    validUser(raw) && text(object(raw)[kind + 'Id']) === value,
  personal: (raw: unknown) => !!Object.keys(object(object(raw).statisticByLobbyType)).length,
  meta: (fid: string) => (raw: unknown) => {
    const meta = object(raw),
      details = object(meta.details);
    return text(meta.id) === fid && hasRoster(details.FightStatistic) && validReplayPayload(raw);
  },
  replay: (fid: string) => (raw: unknown) =>
    text(object(raw).id) === fid && typeof object(raw).isPublic === 'boolean',
  fight: (fid: string) => (raw: unknown) => {
    const r = object(raw);
    return (
      hasRoster(raw) &&
      text(r.Id ?? r.FightId ?? fid) === fid &&
      number(r.StartTime)! > 0 &&
      number(r.EndTime)! >= number(r.StartTime)!
    );
  },
  recent: (value: unknown) => Array.isArray(value) && value.every(validId),
};

export function searchEntry(value: unknown): SearchPlayer {
  const raw = object(value);
  return { id: text(raw.id), name: text(raw.name), level: number(raw.lvl), rating: number(raw.rt) };
}

export async function mapLimited<T, R>(values: T[], limit: number, run: (value: T) => Promise<R>) {
  const out: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, values.length) }, async () => {
      while (next < values.length) {
        const i = next++;
        out[i] = await run(values[i]!);
      }
    }),
  );
  return out;
}

export class GameApi {
  constructor(readonly client: BatraceClient) {}
  async get(
    route: GameRoute,
    valid: (value: unknown) => boolean,
    lifetime: number,
    force = false,
    allowStale = !force,
  ) {
    const check = (value: unknown) => {
      if (!valid(value))
        throw new Error('Incomplete game data for ' + route.key.split(':').slice(0, 2).join(':'));
      return value;
    };
    let parsedHere = false;
    const result = await this.client.game(route, lifetime, {
      force,
      allowStale,
      parse: (raw) => {
        const value = check(JSON.parse(raw));
        parsedHere = true;
        return value;
      },
    });
    if (!parsedHere) check(result.value);
    return result;
  }
  user(id: string, force = false) {
    return this.get(routes.user(id), gameChecks.user(id), ttl.player, force);
  }
  async users(ids: string[], force = false) {
    if (!ids.length) return [];
    const groups: string[][] = [];
    for (let i = 0; i < ids.length; i += 2) groups.push(ids.slice(i, i + 2));
    const batches = await mapLimited(groups, 3, async (group) => {
      if (group.length > 1) {
        try {
          const r = await this.get(routes.batch(group), gameChecks.batch(group), ttl.player, force);
          return array(r.value).map((u) => ({ ...r, value: u }));
        } catch {}
      }
      return (await Promise.all(group.map((id) => this.user(id, force).catch(() => null)))).filter(
        (user): user is DataResult => user !== null,
      );
    });
    return batches.flat();
  }
  async lookup(query: string) {
    const explicit = /^(steam|market|id)[:：]\s*([1-9]\d{0,31})$/i.exec(query);
    const value = explicit?.[2] ?? query;
    if (!validId(value)) return null;
    const type = explicit?.[1]?.toLowerCase();
    if (type === 'id' || (!type && value.length < 16)) {
      const result = await this.user(value).catch(() => null);
      if (result || type === 'id') return result;
    }
    for (const kind of ['steam', 'market'] as const) {
      if (type && type !== kind) continue;
      const result = await this.get(
        routes.alternate(kind, value),
        gameChecks.alternate(kind, value),
        ttl.player,
      ).catch(() => null);
      if (result) return result;
    }
    if (!type && value.length >= 16) return this.user(value).catch(() => null);
    return null;
  }
  personal(marketId: string, force = false) {
    return this.get(routes.personal(marketId), gameChecks.personal, ttl.player, force);
  }
  meta(fid: string, force = false) {
    return this.get(routes.meta(fid), gameChecks.meta(fid), ttl.match, force);
  }
  replay(fid: string, force = false) {
    return this.get(routes.replay(fid), gameChecks.replay(fid), ttl.match, force, false);
  }
  async officialMatch(fid: string, force = false) {
    const report = await this.get(routes.fight(fid), gameChecks.fight(fid), ttl.match, force).catch(
      () => null,
    );
    if (report && (report.source !== 'stale' || this.client.offline))
      return { ...report, value: { matchInfo: report.value } };
    try {
      const meta = await this.meta(fid, force);
      const stats = object(object(object(meta.value).details).FightStatistic);
      return {
        ...meta,
        value: { matchInfo: { ...stats, Type: Number(stats.Type) === 0 ? null : stats.Type } },
      };
    } catch (error) {
      if (report) return { ...report, value: { matchInfo: report.value } };
      throw error;
    }
  }
  async match(fid: string, force = false): Promise<DataResult> {
    if (
      !force &&
      !this.client.offline &&
      !this.client.cached(routes.fight(fid).key) &&
      !this.client.cached(routes.meta(fid).key) &&
      this.client.cached('match:' + fid)
    )
      return this.client.match(fid);
    const official = await this.officialMatch(fid, force).catch(() => null);
    if (official && (official.source !== 'stale' || this.client.offline)) return official;
    try {
      return await this.client.match(fid, force);
    } catch (error) {
      if (official) return official;
      throw error;
    }
  }
  async recent(id: string, force = false): Promise<DataResult> {
    if (
      !force &&
      !this.client.offline &&
      !this.client.cached(routes.recent(id).key) &&
      this.client.cached('myMatches:' + id + ':10')
    )
      return this.client.playerMatches(id);
    const feed = await this.get(
      routes.recent(id),
      gameChecks.recent,
      ttl.playerMatches,
      force,
    ).catch(() => null);
    if (!feed) return this.client.playerMatches(id, force);
    const ids = [...new Set(array(feed.value).map(String))].slice(0, 10);
    const reports = await mapLimited(ids, 3, async (fid) => {
      try {
        const result = await this.officialMatch(fid, force);
        const stats = object(result.value).matchInfo;
        return Object.hasOwn(object(object(stats).Data), id)
          ? { matchId: fid, data: stats, source: result.source }
          : null;
      } catch {
        return null;
      }
    });
    const matches = reports.filter((row) => row !== null);
    let stale = feed.source === 'stale' || matches.some((m) => m.source === 'stale');
    if (matches.length < ids.length) {
      const backup = await this.client.playerMatches(id, force).catch(() => null);
      if (backup) {
        const missing = new Map(
          array(object(backup.value).matches)
            .map(object)
            .map((row) => [text(row.matchId), row.data]),
        );
        for (const [index, fid] of ids.entries()) {
          if (!reports[index] && missing.has(fid)) {
            matches.push({ matchId: fid, data: missing.get(fid), source: backup.source });
            stale ||= backup.source === 'stale';
          }
        }
        if (!matches.length) return backup;
        matches.sort((a, b) => ids.indexOf(a.matchId) - ids.indexOf(b.matchId));
      }
      if (!matches.length) throw new Error('Recent match reports are unavailable');
    }
    return { ...feed, source: stale ? 'stale' : feed.source, value: { matches } };
  }
}
