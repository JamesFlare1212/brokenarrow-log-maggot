import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Match, PublicConfig } from '@ba/contracts';
import { Database } from '../storage/database';
import { seedRecordedMatchCaches } from './match-fixtures';
import { seedOfflineFixtureCaches } from './offline-fixtures';
import { seedGameFixtures } from './game-fixtures';
import { playbackSamples } from './session-playback';
import { createHttpArchive } from './http-replay';

export const REAL_DATA_TABLES = [
  'players',
  'player_names',
  'accounts',
  'matches',
  'match_players',
  'match_views',
  'bans',
  'player_snapshots',
  'map_names',
  'api_cache',
  'deleted_log_matches',
] as const;
type FixtureValue = string | number | null;
export interface RealData {
  version: 1;
  capturedAt: number;
  preferences: Partial<PublicConfig>;
  activeAccountId: string | null;
  tables: Record<string, Record<string, FixtureValue>[]>;
  logs: Array<{ path: string; content: string; modifiedAt: number }>;
}
export interface RealDataManifest {
  version: 1;
  capturedAt: number;
  sha256: string;
  retainedSnapshots?: Array<{ sha256: string; logFiles: number }>;
  matchFids?: string[];
  source: { logFiles: number; logBytes: number; databaseMatches: number; databasePlayers: number };
  expected: {
    sessions: number;
    uniqueFids: number;
    withoutFid: number;
    logMatches: number;
    seededMatches: number;
  };
  files: Array<{
    path: string;
    sourceSha256: string;
    sourceBytes: number;
    sourceLines: number;
    eventSha256: string;
    eventLines: number;
    matchFactsSha256: string;
  }>;
}

export function realMatchFacts(matches: Iterable<Match>): string {
  return JSON.stringify(
    [...matches].map((match) => ({
      fid: match.fid,
      clientVersion: match.clientVersion,
      map: match.map,
      scenario: match.scenario,
      mode: match.mode,
      localPlayerId: match.localPlayerId,
      localPersona: match.localPersona,
      localDeck: match.localDeck,
      points: match.points,
      players: match.players,
      durationSec: match.durationSource === 'log' ? match.durationSec : null,
    })),
  );
}

export async function loadRealData(
  directory: string,
): Promise<{ data: RealData; manifest: RealDataManifest }> {
  const manifest = JSON.parse(
    await readFile(join(directory, 'manifest.json'), 'utf8'),
  ) as RealDataManifest;
  const bytes = await readFile(join(directory, 'snapshot.json.gz'));
  if (
    manifest.version !== 1 ||
    createHash('sha256').update(bytes).digest('hex') !== manifest.sha256
  )
    throw new Error('Real-data fixture checksum or version is invalid');
  const data = JSON.parse(
    gunzipSync(bytes, { maxOutputLength: 64 * 1024 * 1024 }).toString('utf8'),
  ) as RealData;
  if (data.version !== 1 || !Array.isArray(data.logs) || !data.tables)
    throw new Error('Unsupported real-data fixture');
  return { data, manifest };
}

function profileDirectories(logDir: string) {
  const profile = dirname(resolve(logDir || '.test-data/real-profile/GameLogs'));
  return { logDir, decksDir: join(profile, 'Decks'), replaySaveDir: join(profile, 'recordings') };
}

export function seedRealData(db: Database, data: RealData, logDir: string): void {
  if (
    Number(db.sql.prepare('SELECT COUNT(*) n FROM players').get()?.n) !== 0 ||
    Number(db.sql.prepare('SELECT COUNT(*) n FROM matches').get()?.n) !== 0
  )
    throw new Error('Real-data fixtures require an empty database');
  db.transaction(() => {
    for (const table of REAL_DATA_TABLES) {
      const allowed = new Set(
        db.sql
          .prepare(`PRAGMA table_info(${table})`)
          .all()
          .map((column) => String(column.name)),
      );
      for (const row of data.tables[table] || []) {
        const columns = Object.keys(row);
        if (!columns.length || columns.some((column) => !allowed.has(column)))
          throw new Error(`Unsupported fixture columns in ${table}`);
        db.sql
          .prepare(
            `INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`,
          )
          .run(...columns.map((column) => row[column]!));
      }
    }
    db.updateConfig({
      ...data.preferences,
      analyticsEnabled: false,
      analyticsChoiceSaved: true,
      ...profileDirectories(logDir),
      replayDisplayId: '',
      autoQueryCurrentMatch: false,
      banPollEnabled: false,
      matchSyncEnabled: false,
      replayEnabled: false,
    });
    db.setState('activeAccountId', data.activeAccountId);
    db.setState('realDataFixture', { capturedAt: data.capturedAt });
  });
}

function localizeFixtureLog(content: string) {
  const anchor =
    /^\[(\d{4}-\d\d-\d\d \d\d:\d\d):\d\d\.\d{3}\]\r?\nLog: FID:\d+ .*\((\d{4}-\d\d-\d\d \d\d:\d\d)\)$/m.exec(
      content,
    );
  if (!anchor) return content;
  const utc = (time: string) => Date.parse(time.replace(' ', 'T') + 'Z');
  const minutes = (utc(anchor[2]!) - utc(anchor[1]!)) / 60000;
  const offset = Math.round(minutes / 15) * 15;
  if (!Number.isFinite(offset) || Math.abs(offset) > 840 || Math.abs(minutes - offset) > 1)
    return content;
  return content.replace(
    /^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3})\]$/gm,
    (line, time: string) => {
      const instant = utc(time) + offset * 60000;
      if (!Number.isFinite(instant)) return line;
      const local = new Date(instant - new Date(instant).getTimezoneOffset() * 60000);
      return '[' + local.toISOString().slice(0, -1).replace('T', ' ') + ']';
    },
  );
}

export async function writeRealLogs(data: RealData, directory: string): Promise<void> {
  const root = resolve(directory);
  const parents = new Set([root]);
  const files = data.logs.map((log) => {
    const target = resolve(root, log.path);
    const child = relative(root, target);
    if (!child || isAbsolute(child) || child === '..' || child.startsWith('..' + sep))
      throw new Error('Fixture log path escapes its directory');
    parents.add(dirname(target));
    return { target, log };
  });
  for (const dir of parents) await mkdir(dir, { recursive: true });
  const batchSize = 8;
  for (let start = 0; start < files.length; start += batchSize) {
    const results = await Promise.allSettled(
      files.slice(start, start + batchSize).map(async ({ target, log }) => {
        await writeFile(target, localizeFixtureLog(log.content), { flag: 'wx' });
        await utimes(target, log.modifiedAt / 1000, log.modifiedAt / 1000);
      }),
    );
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
  }
}

export async function prepareRealData(
  fixtureDirectory: string,
  developmentRoot: string,
  templateDirectory?: string,
): Promise<string> {
  const { data } = await loadRealData(fixtureDirectory);
  await mkdir(developmentRoot, { recursive: true });
  const userDir = await mkdtemp(join(resolve(developmentRoot), 'run-'));
  try {
    const directories = profileDirectories(join(userDir, 'GameLogs'));
    await writeRealLogs(data, directories.logDir);
    await mkdir(directories.decksDir);
    await mkdir(directories.replaySaveDir);
    const file = join(userDir, 'assistant.sqlite');
    if (templateDirectory) await copyFile(join(templateDirectory, 'assistant.sqlite'), file);
    const db = new Database(file);
    try {
      if (templateDirectory) db.updateConfig(directories);
      else {
        seedRealData(db, data, directories.logDir);
        await seedRecordedMatchCaches(db, resolve(fixtureDirectory, '../batrace/history'));
        const archive = createHttpArchive(db);
        await seedOfflineFixtureCaches(
          db,
          resolve(fixtureDirectory, '../batrace/offline'),
          undefined,
          archive,
        );
        const available = await seedGameFixtures(
          db,
          resolve(fixtureDirectory, '../game-api'),
          archive,
        );
        db.setState('fixtureHttpVersion', 1);
        db.setState('fixtureSessions', playbackSamples(data.logs, available));
      }
    } finally {
      db.close();
    }
    return userDir;
  } catch (error) {
    await rm(userDir, { recursive: true, force: true });
    throw error;
  }
}
