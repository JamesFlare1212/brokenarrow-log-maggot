import type { GameStatistics } from '@ba/contracts';
import { array, mapName, number, object, text } from '@ba/shared';
import { projectConfig } from '../config';
import type { DataResult } from './client';
import { GameApi, searchEntry } from './game-api';
import { gameRoutes as routes, type GameRoute } from './game-routes';

function rows(value: unknown) {
  const data = object(value);
  return array(Array.isArray(value) ? value : (data.data ?? data.leaderboard)).map(object);
}
function counts(value: unknown) {
  return rows(value)
    .filter((r) => text(r.name) && number(r.count)! >= 0 && number(r.count) !== null)
    .map((r) => ({ name: text(r.name), count: Number(r.count) }));
}

const ranking = (value: unknown) =>
  rows(value).some(
    (row) => /^[1-9]\d*$/.test(text(row.id)) && number(row.elo ?? row.rating) !== null,
  );
export const statisticChecks = {
  ranking,
  counts: (raw: unknown) => counts(raw).length > 0,
  sides: (raw: unknown) => rows(raw).some((r) => Array.isArray(r.winData)),
  countries: (raw: unknown) => counts(object(raw).matchesCount).length > 0,
};

export async function gameStatistics(api: GameApi, force = false): Promise<GameStatistics> {
  const sources: DataResult[] = [];
  async function first(candidates: GameRoute[], valid: (raw: unknown) => boolean) {
    for (const route of candidates) {
      try {
        const response = await api.get(route, valid, projectConfig.cache.ttlMs.player, force);
        sources.push(response);
        return response.value;
      } catch {}
    }
    return null;
  }

  const [top, ratings, sides, countries, usage] = await Promise.all([
    first([routes.top, routes.board, routes.ratings, routes.individual], ranking),
    first([routes.maps, routes.mapData], statisticChecks.counts),
    first([routes.sides], statisticChecks.sides),
    first([routes.countries], statisticChecks.countries),
    first([routes.specs, routes.altSpecs], statisticChecks.counts),
  ]);
  if (!sources.length) throw new Error('Broken Arrow statistics unavailable');
  const leaders = rows(top)
    .filter((r) => ranking([r]))
    .slice(0, 20);
  const users = await api.users(
    leaders.map((r) => text(r.id)),
    force,
  );
  const players = new Map(
    users.map((r) => {
      const entry = searchEntry(r.value);
      return [entry.id, entry];
    }),
  );
  const directory =
    usage &&
    (await first([routes.specializations], (raw) => Array.isArray(object(raw).specializations)));
  const specs = new Map(
    array(object(directory).specializations)
      .map(object)
      .map((item) => [text(item.id), text(item.name)]),
  );
  const maps = new Map<string, GameStatistics['maps'][number]>();
  for (const { name, count } of counts(ratings)) {
    const key = /^sv_play_map_(\d+)$/.exec(name);
    const label = key ? mapName(Number(key[1])) : name;
    maps.set(label, { name: label, matches: count, alpha: null, bravo: null });
  }
  for (const row of rows(sides)) {
    const name = text(row.map);
    if (!name) continue;
    const wins = new Map(counts(row.winData).map((item) => [item.name, item.count]));
    maps.set(name, {
      name,
      matches: maps.get(name)?.matches ?? null,
      alpha: wins.get('Alpha') ?? null,
      bravo: wins.get('Bravo') ?? null,
    });
  }
  return {
    leaderboard: leaders.map((row, index) => {
      const id = text(row.id),
        player = players.get(id);
      return {
        id,
        place: number(row.place) ?? index + 1,
        name: player?.name || text(row.name) || '#' + id,
        level: player?.level ?? null,
        rating: number(row.elo ?? row.rating),
      };
    }),
    maps: [...maps.values()],
    specs: counts(usage).map((entry) => ({
      ...entry,
      name: specs.get(entry.name) || '#' + entry.name,
    })),
    countries: counts(object(countries).matchesCount).map((item) => ({
      ...item,
      name: item.name.replace('_', ' × '),
    })),
    updatedAt: Math.min(...sources.map((r) => r.at)),
    stale: sources.some((r) => r.source === 'stale'),
  };
}
