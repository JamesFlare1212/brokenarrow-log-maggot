import { resolveVersion } from '@ba/units/core';
import sources from './sources.json' with { type: 'json' };
import { clientGameVersion } from './game-version.ts';

const builds = new Map([
  ['1.3.0', '01.12.2026 10:22:45'],
  ['1.5.0', '16.12.2026 11:00:01'],
  ['1.5.0.1', '16.12.2026 11:00:01'],
  ['1.5.0.2', '16.12.2026 11:00:01'],
]);

export function replayBuild(client: string) {
  return builds.get(client);
}

const catalogs = new Map(sources.versions.map((row) => [row.version, row.sha256]));

export function gameDataMatch(client?: string, server?: string) {
  if (
    !client ||
    !clientGameVersion(client) ||
    (server && builds.has(client) && replayBuild(client) !== server)
  )
    return;
  try {
    const match = resolveVersion(client, { strategy: 'previous' });
    if (catalogs.get(match.version) === match.sha256) return match;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
}

export function gameDataVersion(client?: string, server?: string) {
  return gameDataMatch(client, server)?.version;
}

function order(a: string, b: string) {
  const left = a.split('.').map(Number),
    right = b.split('.').map(Number);
  for (let i = 0; i < 4; i++) {
    const delta = (left[i] ?? -1) - (right[i] ?? -1);
    if (delta) return delta;
  }
  return 0;
}

export function nearestVersion(client: string, available: readonly string[]) {
  if (available.includes(client)) return client;
  if (!/^\d{1,5}(?:\.\d{1,5}){2,3}$/.test(client)) return;
  let best: string | undefined;
  for (const version of available) {
    if (order(version, client) < 0 && (!best || order(best, version) < 0)) best = version;
  }
  return best;
}
