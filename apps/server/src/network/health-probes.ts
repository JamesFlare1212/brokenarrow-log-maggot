import { healthPaths } from '@ba/contracts';
import { object, text } from '@ba/shared';
import { canDownloadReplay } from '../replays/archive';
import { gameChecks as valid } from './game-api';
import { statisticChecks as stats } from './statistics';
import { gameRoutes as routes, type GameRoute } from './game-routes';
import { parsePlayerPage } from './player-page';
import { parseMatchPage, validateMatchInfo } from './match-page';

export interface Probe {
  path: string;
  route?: GameRoute;
  parse?: (raw: string) => unknown;
  head?: boolean;
  fallback?: Probe;
}
const player = '8863';
const players = [player, '75402'];
const replay = '10205642';
const match = '9227650';

function game(route: GameRoute, valid?: (raw: unknown) => boolean): Probe {
  return {
    route,
    path: healthPaths[route.endpoint],
    parse: (raw) => {
      const data: unknown = JSON.parse(raw);
      if (valid && !valid(data)) throw new Error('Invalid health response');
      return data;
    },
  };
}

export function regularProbes(): Probe[] {
  return [
    {
      path: '/api/players/search?q=test&limit=1',
    },
    {
      path: '/api/players/info?stbid=' + player,
      fallback: {
        path: '/player/' + player,
        parse: (raw) => parsePlayerPage(raw, player),
      },
    },
    {
      path: '/api/leaderboard/ban?limit=1',
    },
    {
      path: '/api/players/matches?stbid=' + player + '&limit=1',
    },
    {
      path: '/api/match?matchid=' + match,
      parse: (raw) => validateMatchInfo(JSON.parse(raw)),
      fallback: { path: '/match/' + match, parse: (raw) => parseMatchPage(raw, match) },
    },
    game(routes.user(player), valid.user(player)),
    game(routes.recent(player), valid.recent),
    game(routes.replay(replay), valid.replay(replay)),
    game(routes.top, stats.ranking),
    game(routes.maps, stats.counts),
    game(routes.sides, stats.sides),
    game(routes.countries, stats.countries),
    game(routes.specs, stats.counts),
  ];
}

export function extendedProbes(user: unknown, summary: unknown, now: number): Probe[] {
  const probes: Probe[] = [
    game(routes.batch(players), valid.batch(players)),
    game(routes.fight(match), valid.fight(match)),
    game(routes.meta(replay), valid.meta(replay)),
    game(routes.trace(player), (raw) => {
      const n = object(raw).traceCount;
      return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
    }),
    game(routes.units, (raw) => Array.isArray(object(raw).units)),
    game(routes.specializations, (raw) => Array.isArray(object(raw).specializations)),
    { path: '/api/analysis/player?stbid=' + player },
    { path: '/api/analysis/match?matchid=' + match },
    game(routes.mapData, stats.counts),
    game(routes.altSpecs, stats.counts),
    game(routes.board, stats.ranking),
    game(routes.ratings, stats.ranking),
    game(routes.individual, stats.ranking),
  ];
  for (const type of ['market', 'steam'] as const) {
    const id = text(object(user)[type + 'Id']);
    if (!/^[1-9]\d{0,31}$/.test(id)) continue;
    if (type === 'market') probes.push(game(routes.personal(id), valid.personal));
    probes.push(game(routes.alternate(type, id), valid.alternate(type, id)));
  }
  if (canDownloadReplay(summary, replay, now)) {
    probes.push({ ...game(routes.download(replay)), head: true });
    probes.push({ ...game(routes.archive(replay)), head: true });
  }
  return probes;
}
