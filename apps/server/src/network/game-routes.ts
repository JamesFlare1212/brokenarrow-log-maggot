import { healthPaths, type HealthEndpoint } from '../../../../packages/contracts/src/health.ts';

export const gameOrigins = {
  official: 'https://api.brokenarrowgame.tech',
  fight: 'https://s3.brokenarrowgame.tech',
  replays: 'https://replays.brokenarrowgame.tech',
  archive: 'https://pub-a42fc71ab912452e8518924f70e2d5b4.r2.dev',
  batrace: 'https://bot.batrace.top',
} as const;

export interface GameRoute {
  service: keyof typeof gameOrigins;
  path: string;
  key: string;
  endpoint: HealthEndpoint;
}

export function isGameId(value: string): boolean {
  return /^[1-9]\d{0,31}$/.test(value);
}

function id(value: string) {
  if (!isGameId(value)) throw new Error('Invalid game identifier');
  return value;
}
function route(
  service: GameRoute['service'],
  endpoint: HealthEndpoint,
  key: string,
  value?: string,
): GameRoute {
  const path = healthPaths[endpoint].replace(/\{\w+\}/, () =>
    endpoint === 'batch' ? value! : id(value!),
  );
  return { service, endpoint, path, key };
}
function official(endpoint: HealthEndpoint, key: string, value?: string) {
  return route('official', endpoint, 'official:' + key, value);
}

export const gameRoutes = {
  user: (player: string) => official('user', 'user:' + player, player),
  batch: (players: string[]) => {
    const ids = players.map(id).join(',');
    return official('batch', 'users:' + ids, ids);
  },
  alternate: (type: 'steam' | 'market', value: string) => official(type, type + ':' + value, value),
  recent: (player: string) => official('recent', 'recent:' + player, player),
  personal: (market: string) => official('personal', 'personal:' + market, market),
  fight: (fid: string) => route('fight', 'fight', 'official:fight:' + fid, fid),
  replay: (fid: string) => official('replay', 'replay:' + fid, fid),
  meta: (fid: string) => official('meta', 'meta:' + fid, fid),
  download: (fid: string) => route('replays', 'download', 'official:stream:v1:' + fid, fid),
  archive: (fid: string) => route('archive', 'archive', 'official:stream:v1:' + fid, fid),
  trace: (player: string) => route('batrace', 'trace', 'trace:' + player, player),
  units: route('batrace', 'units', 'catalog:units'),
  specializations: route('batrace', 'specializations', 'catalog:specializations'),
  maps: official('maps', 'maps'),
  mapData: official('mapData', 'mapdata'),
  sides: official('sides', 'sides'),
  countries: official('countries', 'countries'),
  specs: official('specs', 'specs'),
  altSpecs: official('altSpecs', 'altSpecs'),
  top: official('top', 'top:20'),
  board: official('board', 'board:20'),
  ratings: official('ratings', 'ratings:20'),
  individual: official('individual', 'individual:20'),
} as const;
