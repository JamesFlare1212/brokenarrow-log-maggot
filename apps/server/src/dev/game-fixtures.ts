import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { healthPaths, type ApiHealth, type HealthEndpoint, type ReplayStream } from '@ba/contracts';
import { buildReplayTimeline, normalizeMatch, object, text } from '@ba/shared';
import type { Database } from '../storage/database';
import { gameOrigins, gameRoutes, type GameRoute } from '../network/game-routes';
import { projectConfig } from '../config';
import { saveTrace } from '../players/traces';
import { applyArchiveExamples, replaceSupplySeat } from './archive-examples';
import type { SupplyReport } from '@ba/contracts';
import type { HttpArchive } from './http-replay';

interface GameRecord extends Omit<GameRoute, 'endpoint'> {
  at: number;
  status: number;
  value?: unknown;
  archiveSha256?: string;
  saved?: { sha256: string; value: ReplayStream };
}

function recordedHealth(sample: unknown): ApiHealth {
  const { at, statuses } = object(sample);
  if (typeof at !== 'number' || !Number.isSafeInteger(at) || at <= 0)
    throw new Error('Invalid health capture timestamp');
  const checks: ApiHealth['checks'] = Object.entries(object(statuses)).map(([id, status]) => {
    if (
      !Object.hasOwn(healthPaths, id) ||
      typeof status !== 'number' ||
      !Number.isInteger(status) ||
      status < 100 ||
      status > 599
    )
      throw new Error('Invalid health capture');
    const endpoint = id as HealthEndpoint;
    const ok = status >= 200 && status < 300;
    return {
      endpoint,
      path: healthPaths[endpoint],
      status,
      ok,
      ms: 0,
      head: endpoint === 'download' || endpoint === 'archive',
      failure: ok ? undefined : 'http',
    };
  });
  return { state: 'unknown', recorded: true, at, checks };
}

async function loadGameCapture(directory: string) {
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
  const local = JSON.parse(await readFile(join(directory, '../real/manifest.json'), 'utf8'));
  const bytes = await readFile(join(directory, 'responses.json.gz'));
  if (
    manifest.version !== 1 ||
    createHash('sha256').update(bytes).digest('hex') !== manifest.sha256 ||
    (manifest.realSha256 !== local.sha256 &&
      !local.retainedSnapshots?.some((s: { sha256: string }) => s.sha256 === manifest.realSha256))
  )
    throw new Error('Invalid game API fixture version or checksum');
  const records = JSON.parse(
    gunzipSync(bytes, { maxOutputLength: 64 * 1024 ** 2 }).toString(),
  ) as GameRecord[];
  if (
    !Array.isArray(records) ||
    records.length !== manifest.recorded ||
    records.filter((r) => r.value !== undefined).length !== manifest.available
  )
    throw new Error('Invalid game API record count');
  const seen = new Set<string>();
  const replays: string[] = [];
  const streams: { fid: string; sha256: string }[] = [];
  const savedStreams: { fid: string; sha256: string }[] = [];
  for (const record of records) {
    const { key, service, at, status, value } = record;
    const fid = key.split(':').at(-1)!;
    const origin = key.startsWith('official:stream:')
      ? 'archive'
      : key.startsWith('official:fight:')
        ? 'fight'
        : key.startsWith('official:')
          ? 'official'
          : 'batrace';
    if (
      !Object.hasOwn(gameOrigins, service) ||
      service !== origin ||
      !record.path.startsWith('/') ||
      record.path.startsWith('//') ||
      (value !== undefined &&
        /^(?:official:(?:user|replay|meta):)/.test(key) &&
        text(object(value).id) !== fid) ||
      !Number.isSafeInteger(at) ||
      at <= 0 ||
      !Number.isInteger(status) ||
      status < 100 ||
      status > 599 ||
      (status >= 200 && status < 300) !== (value !== undefined) ||
      seen.has(key) ||
      !/^(?:official:[a-zA-Z0-9:,]+|catalog:(?:units|specializations)|trace:[1-9]\d*|ban:100000:0|search:Zola:20)$/.test(
        key,
      ) ||
      (service === 'archive' &&
        value &&
        (!/^[0-9a-f]{64}$/.test(record.archiveSha256 ?? '') ||
          key !== gameRoutes.archive(text(object(value).fid)).key))
    )
      throw new Error('Invalid or duplicate game API fixture');
    if (value && key.startsWith('official:meta:')) replays.push(fid);
    if (value && service === 'archive') streams.push({ fid, sha256: record.archiveSha256! });
    if (record.saved) {
      const { sha256, value: stream } = record.saved;
      const meta = records.find((r) => r.key === gameRoutes.meta(fid).key)?.value;
      const summary = records.find((r) => r.key === gameRoutes.replay(fid).key)?.value;
      if (
        service !== 'archive' ||
        value !== undefined ||
        !meta ||
        object(summary).isPublic !== true ||
        !/^[0-9a-f]{64}$/.test(sha256) ||
        stream.fid !== fid ||
        buildReplayTimeline(meta, stream).data?.streamStatus !== 'ready'
      )
        throw new Error('Invalid saved replay projection');
      savedStreams.push({ fid, sha256 });
    }
    seen.add(key);
  }
  if (
    JSON.stringify(manifest.replays) !== JSON.stringify(replays) ||
    JSON.stringify(manifest.streams) !== JSON.stringify(streams) ||
    JSON.stringify(manifest.savedStreams ?? []) !== JSON.stringify(savedStreams) ||
    streams.some((entry) => !replays.includes(entry.fid))
  )
    throw new Error('Game API replay inventory mismatch');
  const localIds = new Set<string>(local.matchFids);
  const localReplays = [...streams, ...savedStreams]
    .map(({ fid }) => fid)
    .filter((fid) => localIds.has(fid));
  return {
    records,
    localReplays,
    health: manifest.health ? recordedHealth(manifest.health) : undefined,
  };
}

export async function loadGameFixtures(directory: string) {
  return (await loadGameCapture(directory)).records;
}

export async function seedGameFixtures(db: Database, directory: string, archive?: HttpArchive) {
  const directoryExists = await stat(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!directoryExists) return new Set<string>();
  const { records, localReplays, health } = await loadGameCapture(directory);
  const owner = db.state<string | null>('activeAccountId', null);
  const examples = db.state('realDataFixture', null) ? applyArchiveExamples(records, owner) : [];
  const supplies: Record<string, SupplyReport> = JSON.parse(
    await readFile(join(directory, 'supply-examples.json'), 'utf8').catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return '{}';
        throw error;
      },
    ),
  );
  for (const record of records) {
    if (record.service !== 'archive') continue;
    const stream = record.saved?.value ?? (record.value as ReplayStream | undefined);
    if (!stream || !Object.hasOwn(supplies, stream.fid)) continue;
    const supply = supplies[stream.fid]!;
    if (examples.includes(stream.fid)) replaceSupplySeat(supply);
    stream.supply = supply;
  }
  const failures: Record<string, { message: string; status: number; at: number }> = {};
  const ttl = projectConfig.cache.ttlMs;
  db.transaction(() => {
    if (health) {
      db.setState('recordedApiHealth', health);
      for (const check of health.checks) {
        if (
          check.head &&
          check.status &&
          (check.endpoint === 'archive' || check.endpoint === 'download')
        )
          archive?.game(gameRoutes[check.endpoint]('10205642'), check.status, undefined, 'HEAD');
      }
    }
    for (const record of records) {
      const { key, at, status, value, service, saved } = record;
      archive?.game(record, status, value);
      if (saved && archive)
        db.setState('fixtureDownload:' + saved.value.fid, { value: saved.value, at });
      if (value === undefined) {
        failures[key] = { message: 'Recorded HTTP ' + status, status, at };
        if (saved) db.saveCache(key, { ...saved.value, fromDownload: true }, ttl.units, at, false);
        else db.sql.prepare('DELETE FROM api_cache WHERE key=?').run(key);
        continue;
      }
      const lifetime =
        service === 'archive' || key.startsWith('catalog:')
          ? ttl.units
          : key.startsWith('trace:') || key.startsWith('ban:')
            ? ttl.bans
            : /^(official:(meta|replay|fight):)/.test(key)
              ? ttl.match
              : key.startsWith('search:')
                ? ttl.search
                : key.startsWith('official:recent:')
                  ? ttl.playerMatches
                  : ttl.player;
      db.saveCache(key, value, lifetime, at, false);
      if (key.startsWith('official:user:')) {
        const user = object(value);
        db.ensurePlayer(text(user.id), text(user.name));
      }
    }
    for (const { key, value, at } of records) {
      if (key.startsWith('trace:') && value)
        saveTrace(db, key.slice(6), object(value).traceCount, at);
    }
    db.setState('recordedGameFailures', failures);
    if (owner) {
      for (const fid of [...localReplays, ...examples]) {
        const fight = db.cache(gameRoutes.fight(fid).key, true);
        if (!fight || !Object.hasOwn(object(object(fight.value).Data), owner)) continue;
        const match = normalizeMatch(fight.value, { id: fid, localId: owner, now: fight.at });
        match.localPersona = match.players.find((p) => p.id === owner)?.name ?? match.localPersona;
        db.saveMatch(match, false);
      }
    }
  });
  return new Set(
    localReplays.filter((fid) =>
      records.some(
        (record) => record.key === gameRoutes.archive(fid).key && record.value !== undefined,
      ),
    ),
  );
}
