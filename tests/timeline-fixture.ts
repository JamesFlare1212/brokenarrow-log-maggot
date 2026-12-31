import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import type { ReplayStream } from '@ba/contracts';
import { buildReplayTimeline, replayVersion } from '@ba/shared';

const directory = resolve('tests/fixtures/game-api');
const bytes = readFileSync(join(directory, 'responses.json.gz'));
const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
if (createHash('sha256').update(bytes).digest('hex') !== manifest.sha256)
  throw new Error('Invalid official replay capture');
const entries = JSON.parse(gunzipSync(bytes, { maxOutputLength: 64 * 1024 ** 2 }).toString()) as {
  key: string;
  at: number;
  status: number;
  value?: unknown;
  saved?: { sha256: string; value: ReplayStream };
  service: string;
  path: string;
}[];
export const responses = new Map(entries.map((entry) => [entry.key, entry]));
export function recordedReplay(fid = '10205642', { withoutStream = false } = {}) {
  const raw = responses.get('official:meta:' + fid)!;
  const record = responses.get('official:stream:v1:' + fid);
  const stream = withoutStream
    ? undefined
    : ((record?.value ?? record?.saved?.value) as ReplayStream | undefined);
  const result = buildReplayTimeline(
    raw.value,
    stream,
    undefined,
    undefined,
    undefined,
    replayVersion(responses.get('official:replay:' + fid)?.value, fid),
  );
  if (result.status !== 'ready')
    throw new Error('Replay ' + fid + ' unavailable: ' + result.reason);
  if (stream) result.data.streamOrigin = record?.saved ? 'download' : 'service';
  return { raw, stream, data: result.data };
}
