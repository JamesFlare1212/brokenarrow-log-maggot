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
}

function route(service: GameRoute['service'], path: string, key: string): GameRoute {
  return { service, path, key };
}
function id(value: string) {
  if (!/^[1-9]\d{0,31}$/.test(value)) throw new Error('Invalid game identifier');
  return value;
}
function official(path: string, key: string) {
  return route('official', path, 'official:' + key);
}

export const gameRoutes = {
  user: (player: string) => official(`/user/${id(player)}`, 'user:' + player),
  batch: (players: string[]) => {
    const ids = players.map(id).join(',');
    return official('/user?ids=' + ids, 'users:' + ids);
  },
  alternate: (type: 'steam' | 'market', value: string) =>
    official(`/user/${id(value)}?${type}=true`, type + ':' + value),
  recent: (player: string) => official(`/user/${id(player)}/last_fights`, 'recent:' + player),
  personal: (market: string) => official(`/statistic/personal/${id(market)}`, 'personal:' + market),
  fight: (fid: string) => route('fight', `/fights/fight_${id(fid)}.json`, 'official:fight:' + fid),
  replay: (fid: string) => official(`/replay/${id(fid)}`, 'replay:' + fid),
  meta: (fid: string) => official(`/replay/${id(fid)}/meta`, 'meta:' + fid),
  download: (fid: string) =>
    route('replays', `/replays/fight_${id(fid)}.replay.zip`, 'official:stream:v1:' + fid),
  archive: (fid: string) =>
    route('archive', `/replays/fight_${id(fid)}.replay.zip`, 'official:stream:v1:' + fid),
  trace: (player: string) =>
    route('batrace', `/api/players/${id(player)}/trace`, 'trace:' + player),
  units: route('batrace', '/api/units', 'catalog:units'),
  specializations: route('batrace', '/api/dek/specializations', 'catalog:specializations'),
  maps: official('/statistic/mapsrating', 'maps'),
  mapData: official('/statistic/mapdata', 'mapdata'),
  sides: official('/statistic/matches/teamsides', 'sides'),
  countries: official('/statistic/matches/countries', 'countries'),
  specs: official('/statistic/matches/specs', 'specs'),
  altSpecs: official('/statistic/specs', 'altSpecs'),
  top: official('/statistic/topshort/0/20', 'top:20'),
  board: official('/statistic/leaderboard/20', 'board:20'),
  ratings: official('/statistic/getRatingLeaderboard?limit=20&offset=0', 'ratings:20'),
  individual: official('/statistic/individualPlayerStats/20', 'individual:20'),
} as const;
