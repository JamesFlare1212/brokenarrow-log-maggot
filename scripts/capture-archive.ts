import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type {
  OfflineFixtureManifest,
  OfflineFixtureRecord,
} from '../apps/server/src/dev/offline-fixtures';

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
export async function unpack<T>(file: string, expectedHash?: string): Promise<T> {
  const bytes = await readFile(file);
  if (expectedHash && hash(bytes) !== expectedHash)
    throw new Error('Capture source checksum is invalid: ' + file);
  return JSON.parse(gunzipSync(bytes).toString('utf8'));
}
export async function atomic(file: string, bytes: string | Buffer) {
  await writeFile(file + '.tmp', bytes);
  await rename(file + '.tmp', file);
}

type Task = Pick<OfflineFixtureRecord, 'kind' | 'id' | 'key'>;
export async function publishCaptureArchive(
  output: string,
  recordsDirectory: string,
  previousFiles: OfflineFixtureManifest['files'],
  tasks: Task[],
  metadata: Omit<OfflineFixtureManifest, 'counts' | 'files' | 'completedAt'>,
) {
  const files: OfflineFixtureManifest['files'] = [];
  const counts: Partial<OfflineFixtureManifest['counts']> = {};
  const archivedKeys = new Set<string>();
  const reserved = new Set(previousFiles.map((file) => file.path));
  let next = previousFiles.length;
  async function stage(records: OfflineFixtureRecord[]) {
    const bytes = gzipSync(JSON.stringify(records), { level: 9 });
    for (;;) {
      const path = `responses-${String(next++).padStart(3, '0')}.json.gz`;
      if (reserved.has(path)) continue;
      try {
        await writeFile(join(output, path), bytes, { flag: 'wx' });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;
        throw error;
      }
      return {
        path,
        sha256: hash(bytes),
        records: records.length,
        keys: records.map((record) => record.key),
      };
    }
  }
  async function checkpointRecords(tasks: Task[]) {
    const records = await Promise.all(
      tasks.map(({ kind, id }) =>
        unpack<OfflineFixtureRecord>(join(recordsDirectory, `${kind}-${id}.json.gz`)),
      ),
    );
    for (const record of records) {
      const count = (counts[record.kind] ??= {
        recorded: 0,
        available: 0,
        unavailable: 0,
        requests: 0,
      });
      count.recorded++;
      count[record.error ? 'unavailable' : 'available']++;
      count.requests += record.requests.length;
    }
    return records;
  }
  for (const file of previousFiles) {
    const previous = await unpack<OfflineFixtureRecord[]>(join(output, file.path), file.sha256);
    const records = await checkpointRecords(previous);
    for (const record of records) archivedKeys.add(record.key);
    files.push(JSON.stringify(previous) === JSON.stringify(records) ? file : await stage(records));
  }
  const added = tasks.filter((task) => !archivedKeys.has(task.key));
  for (let offset = 0; offset < added.length; offset += 256) {
    files.push(await stage(await checkpointRecords(added.slice(offset, offset + 256))));
  }
  const manifest = { ...metadata, completedAt: Date.now(), counts, files };
  await atomic(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}
