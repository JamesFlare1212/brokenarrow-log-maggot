import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { object, timestamp } from '@ba/shared';

interface ReplayManifest {
  version: 1;
  fightId: string;
  localPlayerId: string;
  formatVersion: number;
  clientVersion: string;
  archiveSha256: string;
  sha256: string;
}

export async function loadReplayFixture(directory: string) {
  const manifest = await readFile(join(directory, 'manifest.json'), 'utf8').then(
    (value) => JSON.parse(value) as ReplayManifest,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    },
  );
  if (!manifest) return null;
  const bytes = await readFile(join(directory, 'model.json.gz'));
  if (
    manifest.version !== 1 ||
    manifest.formatVersion !== 1 ||
    !/^[1-9]\d*$/.test(manifest.fightId) ||
    createHash('sha256').update(bytes).digest('hex') !== manifest.sha256
  )
    throw new Error('Replay fixture checksum or version is invalid');
  const payload = object(
    JSON.parse(gunzipSync(bytes, { maxOutputLength: 33 * 1024 * 1024 }).toString('utf8')),
  );
  const model = object(payload.model);
  const metadata = object(payload.metadata);
  const stats = object(object(model.Details).FightStatistic);
  const startedAt = timestamp(stats.StartTime);
  const endedAt = timestamp(stats.EndTime);
  if (
    String(model.Id) !== manifest.fightId ||
    String(metadata.fightId) !== manifest.fightId ||
    model.ClientVersion !== manifest.clientVersion ||
    startedAt === null ||
    endedAt === null ||
    !Object.hasOwn(object(stats.Data), manifest.localPlayerId)
  )
    throw new Error('Replay fixture identity or match data is invalid');
  return { manifest, model, metadata, stats, startedAt, endedAt };
}
