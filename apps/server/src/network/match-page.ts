import { object } from '@ba/shared';
import { findPageData } from './page-data';

export function hasMatchRoster(data: unknown): boolean {
  return typeof data === 'string' ? /\d+\s*=/.test(data) : Object.keys(object(data)).length > 0;
}

export function validateMatchInfo(value: unknown): unknown {
  const info = object(object(value).matchInfo);
  if (!hasMatchRoster(info.Data)) throw new Error('Match not found or incomplete BATrace response');
  return value;
}

export function parseMatchPage(html: string, id: string): unknown {
  const result = findPageData(html, (value) => {
    if (String(value.matchId) !== id) return;
    return validateMatchInfo(value.initialMatchData);
  });
  if (result) return result;
  throw new Error('BATrace match page has no complete data for the requested match');
}
