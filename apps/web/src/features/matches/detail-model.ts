import type { Match, MatchPlayer, TeamId } from '@ba/contracts';
import { formatDelta, formatMetric } from '@ba/shared';

export const matchMetricGroups = {
  core: ['destructionScore', 'lossesScore', 'net', 'dlRatio', 'objectivesCaptured', 'eloDelta'],
  combat: ['killed', 'lossCount', 'averageKill', 'averageLoss', 'damageDealt', 'damageReceived'],
  support: [
    'supplyProvided',
    'supplyFromAllies',
    'netSupply',
    'supplyPoints',
    'objectivesCaptured',
    'exp',
  ],
} as const;
export const matchSections = {
  comparison: ['core', 'combat', 'support'],
  personal: ['summary', 'opponents', 'contribution'],
  relations: ['distribution', 'matrix', 'logistics'],
} as const;
export type PrimaryView = keyof typeof matchSections;
export type DetailView = (typeof matchSections)[PrimaryView][number];
export const defaultSections = {
  comparison: 'core',
  personal: 'contribution',
  relations: 'matrix',
} as const satisfies Record<PrimaryView, DetailView>;
export type MatchMetricGroup = keyof typeof matchMetricGroups;
export type MatchMetric =
  | Exclude<keyof MatchPlayer, 'id' | 'name' | 'teamId'>
  | 'eloDelta'
  | 'net'
  | 'netSupply'
  | 'averageKill'
  | 'averageLoss';
export const matchMetricLabels: Record<MatchMetric, string> = {
  lossCount: 'review.lossCount',
  supplyProvided: 'review.provided',
  supplyFromAllies: 'review.received',
  supplyDestroyed: 'review.destroyed',
  deployedValue: 'review.deployed',
  refundedValue: 'review.refunded',
  net: 'review.net',
  netSupply: 'review.netSupply',
  averageKill: 'review.avgKill',
  averageLoss: 'review.avgLoss',
  destructionScore: 'destruction',
  lossesScore: 'losses',
  dlRatio: 'D/L',
  objectivesCaptured: 'objectives',
  killed: 'kills',
  damageDealt: 'damage',
  damageReceived: 'received',
  supplyPoints: 'supply',
  exp: 'experience',
  medals: 'medals',
  oldRating: 'matchRatingBefore',
  newRating: 'matchRatingAfter',
  eloDelta: 'eloDelta',
};

export function playerEloDelta(player: MatchPlayer) {
  return player.newRating !== null && player.oldRating !== null
    ? player.newRating - player.oldRating
    : null;
}

export function metricValue(player: MatchPlayer, metric: MatchMetric): number | null {
  const diff = (a?: number | null, b?: number | null) => (a == null || b == null ? null : a - b);
  const avg = (a: number | null, b?: number | null) => (a == null || !b ? null : a / b);
  switch (metric) {
    case 'eloDelta':
      return playerEloDelta(player);
    case 'net':
      return diff(player.destructionScore, player.lossesScore);
    case 'netSupply':
      return diff(player.supplyProvided, player.supplyFromAllies);
    case 'averageKill':
      return avg(player.destructionScore, player.killed);
    case 'averageLoss':
      return avg(player.lossesScore, player.lossCount);
    case 'dlRatio':
      return player.lossesScore === 0
        ? player.destructionScore != null && player.destructionScore > 0
          ? Infinity
          : null
        : player.dlRatio;
    default:
      return player[metric] ?? null;
  }
}
export function total(players: MatchPlayer[], metric: MatchMetric): number | null {
  if (!players.length) return null;
  if (metric === 'averageKill' || metric === 'averageLoss') {
    const value = total(players, metric === 'averageKill' ? 'destructionScore' : 'lossesScore'),
      n = total(players, metric === 'averageKill' ? 'killed' : 'lossCount');
    return value == null || !n ? null : value / n;
  }
  const values = players.map((p) => metricValue(p, metric));
  if (
    [
      'objectivesCaptured',
      'supplyDestroyed',
      'supplyProvided',
      'supplyFromAllies',
      'supplyPoints',
    ].includes(metric)
  ) {
    if (values.every((n) => n === null)) return null;
  } else if (values.includes(null)) return null;
  return values.reduce<number>((sum, n) => sum + (n ?? 0), 0);
}
export function sortPlayers(players: MatchPlayer[], metric: MatchMetric, desc = true) {
  return players.slice().sort((a, b) => {
    const x = metricValue(a, metric),
      y = metricValue(b, metric);
    if (x === y) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return desc ? y - x : x - y;
  });
}
export function playerMetric(player: MatchPlayer, metric: MatchMetric) {
  const n = metricValue(player, metric);
  if (metric === 'eloDelta') return formatDelta(n);
  if (n === Infinity) return '∞';
  return (
    (n != null && n > 0 && (metric === 'net' || metric === 'netSupply') ? '+' : '') +
    formatMetric(n, ['dlRatio', 'oldRating', 'newRating'].includes(metric) ? 2 : 0)
  );
}

export function matchTeams(match: Match | null) {
  const local = match?.players.find((player) => player.id === match.localPlayerId);
  const order: TeamId[] = local?.teamId === 1 ? [1, 0, 100, null] : [0, 1, 100, null];
  return order.map((id) => {
    const players = match?.players.filter((player) => player.teamId === id) ?? [];
    const activeTeam = id === 0 || id === 1;
    const relation =
      activeTeam && (local?.teamId === 0 || local?.teamId === 1)
        ? id === local.teamId
          ? 'friendlyTeam'
          : 'enemyTeam'
        : null;
    const outcome = !activeTeam
      ? null
      : match?.winnerTeamId != null
        ? id === match.winnerTeamId
          ? 'win'
          : 'loss'
        : relation === 'friendlyTeam' && (match?.outcome === 'win' || match?.outcome === 'loss')
          ? match.outcome
          : 'unknown';
    return { id, players, relation, outcome };
  });
}
