import type { Match, Metric } from '@ba/contracts';

export function matchEloDelta(match: Pick<Match, 'eloAfter' | 'eloBefore'>): number | null {
  return match.eloAfter !== null && match.eloBefore !== null
    ? match.eloAfter - match.eloBefore
    : null;
}

export function eloChangeClass(delta: Metric) {
  if (delta === null || delta === 0) return undefined;
  return delta > 0 ? 'elo-increase text-(--elo-increase)' : 'elo-decrease text-(--elo-decrease)';
}
