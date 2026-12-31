import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import {
  readOfflineFixtureRecords,
  type OfflineFixtureManifest,
  type OfflineFixtureRecord,
} from '../apps/server/src/dev/offline-fixtures';
import { publishCaptureArchive } from '../scripts/capture-archive.ts';

it('keeps the published manifest readable after a partial update and resumes without overwriting shards', async () => {
  const root = await mkdtemp(join(tmpdir(), 'capture-publish-'));
  const checkpoints = join(root, 'records');
  const manifestPath = join(root, 'manifest.json');
  const metadata = {
    version: 1 as const,
    capturedAt: 1,
    source: { realSha256: '', historySha256: '', medalSha256: '' },
    players: [],
    matches: [],
  };
  const info = (id: string): OfflineFixtureRecord => ({
    kind: 'info',
    key: 'info:' + id,
    id,
    source: 'recorded',
    at: 1,
    value: id,
    requests: [],
  });
  const [one, two, three] = [info('1'), info('2'), info('3')] as const;
  const checkpoint = (record: OfflineFixtureRecord) =>
    writeFile(join(checkpoints, `info-${record.id}.json.gz`), gzipSync(JSON.stringify(record)));
  async function load(json: string) {
    const records = [];
    for await (const record of readOfflineFixtureRecords(
      root,
      JSON.parse(json) as OfflineFixtureManifest,
    ))
      records.push(record);
    return records;
  }
  try {
    await mkdir(checkpoints);
    await checkpoint(one);
    await checkpoint(two);
    const first = await publishCaptureArchive(root, checkpoints, [], [one], metadata);
    const old = await publishCaptureArchive(root, checkpoints, first.files, [one, two], metadata);
    const published = await readFile(manifestPath, 'utf8');
    expect(await load(published)).toEqual([one, two]);
    const orphan = join(root, 'responses-002.json.gz');
    await writeFile(orphan, 'interrupted earlier run');
    const changed = { ...one, at: 2 };
    await checkpoint(changed);
    const update = () =>
      publishCaptureArchive(root, checkpoints, old.files, [one, two, three], metadata);
    await expect(update()).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readdir(root)).toContain('responses-003.json.gz');
    expect(await readFile(manifestPath, 'utf8')).toBe(published);
    expect(await load(published)).toEqual([one, two]);
    await checkpoint(three);
    const current = await update();
    expect(current.files[0]!.path).not.toBe(old.files[0]!.path);
    expect(current.files[1]).toEqual(old.files[1]);
    expect(await load(await readFile(manifestPath, 'utf8'))).toEqual([changed, two, three]);
    expect(await readFile(orphan, 'utf8')).toBe('interrupted earlier run');
    expect(await load(published)).toEqual([one, two]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
