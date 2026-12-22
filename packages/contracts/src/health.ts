import type { ApiHealthCheck } from './models';

export const healthGroups = {
  players: {
    user: '/user/{id}',
    batch: '/user?ids={ids}',
    recent: '/user/{id}/last_fights',
    personal: '/statistic/personal/{marketId}',
    steam: '/user/{steamId}?steam=true',
    market: '/user/{marketId}?market=true',
  },
  matches: {
    fight: '/fights/fight_{id}.json',
    replay: '/replay/{id}',
    meta: '/replay/{id}/meta',
    download: '/replays/fight_{id}.replay.zip',
    archive: '/replays/fight_{id}.replay.zip',
  },
  stats: {
    top: '/statistic/topshort/0/20',
    maps: '/statistic/mapsrating',
    sides: '/statistic/matches/teamsides',
    countries: '/statistic/matches/countries',
    specs: '/statistic/matches/specs',
  },
  batrace: {
    search: '/api/players/search',
    info: '/api/players/info',
    bans: '/api/leaderboard/ban',
    matches: '/api/players/matches',
    match: '/api/match',
    trace: '/api/players/{id}/trace',
    units: '/api/units',
    specializations: '/api/dek/specializations',
    playerAnalysis: '/api/analysis/player',
    matchAnalysis: '/api/analysis/match',
  },
  compatibility: {
    mapData: '/statistic/mapdata',
    altSpecs: '/statistic/specs',
    board: '/statistic/leaderboard/20',
    ratings: '/statistic/getRatingLeaderboard?limit=20&offset=0',
    individual: '/statistic/individualPlayerStats/20',
  },
} as const;

export const healthPaths = {
  ...healthGroups.players,
  ...healthGroups.matches,
  ...healthGroups.stats,
  ...healthGroups.batrace,
  ...healthGroups.compatibility,
};
export type HealthEndpoint = keyof typeof healthPaths;

export function resourceUnavailable(check: ApiHealthCheck) {
  if (check.failure !== 'http' || !check.endpoint) return false;
  const id = check.endpoint;
  if (Object.hasOwn(healthGroups.matches, id) && check.status === 403) return true;
  return (
    (check.status === 404 || check.status === 410) &&
    (Object.hasOwn(healthGroups.matches, id) ||
      Object.hasOwn(healthGroups.players, id) ||
      id === 'trace')
  );
}

export function affectsHealth(check: ApiHealthCheck) {
  return (
    !check.endpoint ||
    (!Object.hasOwn(healthGroups.compatibility, check.endpoint) && !resourceUnavailable(check))
  );
}
