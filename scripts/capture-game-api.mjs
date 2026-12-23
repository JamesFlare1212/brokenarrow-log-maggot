import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { gameOrigins, gameRoutes as routes } from '../apps/server/src/network/game-routes.ts';
import { healthPaths } from '../packages/contracts/src/health.ts';

const root = resolve('tests/fixtures');
const target = join(root, 'game-api');
const scratch = resolve('.test-data/game-api');
const real = JSON.parse(await readFile(join(root, 'real/manifest.json'), 'utf8'));
const read = async (path) => JSON.parse(await readFile(path, 'utf8'));
const checksum = (data) => createHash('sha256').update(data).digest('hex');
const previous = new Map();
const records = new Map();
const refresh = process.argv.includes('--refresh');
const refreshStreams = process.argv.includes('--refresh-streams');
await mkdir(target, { recursive: true });
await mkdir(scratch, { recursive: true });
const manifestFile = join(target, 'manifest.json');
const existing = await read(manifestFile).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
});
if (existing) {
  if (!/^[a-f0-9]{64}$/.test(existing.sha256)) throw new Error('Invalid capture manifest');
  const bytes = await readFile(join(target, 'responses.json.gz'));
  if (checksum(bytes) !== existing.sha256) throw new Error('Invalid game API archive');
  for (const record of JSON.parse(gunzipSync(bytes, { maxOutputLength: 64 * 1024 ** 2 })))
    previous.set(record.key, record);
}
const downloads = new Map();
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] !== '--replay') continue;
  const file = process.argv[++i];
  const fid = file && /^(?:[a-z]+_)?fight_([1-9]\d*)\.replay\.zip$/i.exec(basename(file))?.[1];
  if (!fid || downloads.has(fid))
    throw Error('Expected one downloaded replay per match after --replay');
  downloads.set(fid, file);
}
const archiveMatches = ['10205642', '10205196', '10006426'];
const showcase = ['8863', '75402'];
const reference = (route) => join(scratch, checksum(route.key) + '.json');
async function save(path, content) {
  const temporary = path + '.' + process.pid + '.tmp';
  await writeFile(temporary, content);
  await rename(temporary, path);
}
let nextRequest = 0;
async function capture(route, decode) {
  const { key, service, path } = route;
  if (records.has(key)) return records.get(key);
  let record =
    !refresh &&
    (previous.get(key) ??
      (await read(reference(route)).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      })));
  if (
    !record ||
    record.status >= 500 ||
    record.status === 429 ||
    (service === 'archive' && refreshStreams)
  ) {
    await wait(Math.max(nextRequest - Date.now(), 0));
    nextRequest = Date.now() + (service === 'batrace' ? 2000 : 1100);
    const response = await fetch(gameOrigins[service] + path, {
      headers: { 'User-Agent': 'brokenarrow-log-maggot/offline-fixture' },
      signal: AbortSignal.timeout(90000),
      redirect: 'error',
    });
    if (
      response.status === 429 ||
      response.status >= 500 ||
      (previous.get(key)?.value !== undefined && !response.ok)
    )
      throw new Error(key + ' HTTP ' + response.status + '. Resume capture later.');
    const bytes = Buffer.from(await response.arrayBuffer());
    record = { key, service, path, status: response.status, at: Date.now() };
    if (response.ok) {
      record.value = decode ? await decode(bytes) : JSON.parse(bytes.toString());
      if (service === 'archive') record.archiveSha256 = checksum(bytes);
    }
    console.log(record.status, key, bytes.length);
    await save(reference(route), JSON.stringify(record));
  }
  if (record.key !== key || record.path !== path || record.service !== service)
    throw new Error('Request no longer matches cached endpoint ' + key);
  records.set(key, record);
  return record;
}

for (const route of [
  routes.top,
  routes.maps,
  routes.sides,
  routes.countries,
  routes.specs,
  routes.units,
  routes.specializations,
  routes.mapData,
  routes.altSpecs,
  routes.board,
  routes.ratings,
  { service: 'batrace', path: '/api/leaderboard/ban?limit=100000&offset=0', key: 'ban:100000:0' },
  { service: 'batrace', path: '/api/players/search?q=Zola&limit=20', key: 'search:Zola:20' },
  routes.batch(showcase),
])
  await capture(route);

const ids = new Set([
  ...archiveMatches,
  ...real.matchFids.slice().sort((a, b) => Number(b) - Number(a)),
]);
const players = new Set([...showcase, '432943', '23886']);
const reports = new Set(archiveMatches);
const localMatches = new Set(real.matchFids);
for (const id of showcase) {
  const { value: user } = await capture(routes.user(id));
  if (user?.marketId) {
    await capture(routes.personal(user.marketId));
    await capture(routes.alternate('market', user.marketId));
  }
  if (user?.steamId) await capture(routes.alternate('steam', user.steamId));
  const { value: recent } = await capture(routes.recent(id));
  for (const fid of recent?.slice(0, 10) ?? []) {
    reports.add(fid);
    ids.add(fid);
  }
}
for (const fid of ids) {
  const { value: meta } = await capture(routes.meta(fid));
  if (meta && localMatches.has(fid)) reports.add(fid);
  if (meta || archiveMatches.includes(fid) || fid === '9227650') await capture(routes.replay(fid));
  if (meta)
    for (const id of Object.keys(meta?.details?.FightStatistic?.Data ?? {})) players.add(id);
}
for (const fid of new Set([...reports, '9227650', '9953978'])) await capture(routes.fight(fid));
for (const id of players) {
  const { value: user } = await capture(routes.user(id));
  if (user?.marketId) await capture(routes.personal(user.marketId));
  await capture(routes.trace(id), (bytes) => ({
    traceCount: JSON.parse(bytes.toString()).traceCount,
  }));
}
const top = records.get(routes.top.key)?.value;
for (let i = 0; i < (top?.length ?? 0); i += 2)
  await capture(routes.batch(top.slice(i, i + 2).map((row) => String(row.id))));
await capture(routes.individual);
const { decodeReplayArchive, canDownloadReplay, Database, BatraceClient, StatusService } =
  createRequire(import.meta.url)('../apps/server/dist/index.cjs');
async function captureHealth() {
  const db = new Database(':memory:');
  const client = new BatraceClient(db, { fetch }, (await read(resolve('package.json'))).version);
  try {
    const { at, checks } = await new StatusService(db, client).probe();
    const statuses = {};
    for (const check of checks) {
      const endpoint =
        check.endpoint ??
        Object.keys(healthPaths).find((key) => healthPaths[key] === check.path.split('?')[0]);
      if (endpoint && check.status !== null && (check.ok || check.failure === 'http'))
        statuses[endpoint] = check.status;
    }
    if (!Object.keys(statuses).length) throw new Error('No HTTP health samples available');
    return { at, statuses };
  } finally {
    await client.close();
    db.close();
  }
}
for (const fid of ids) {
  const summary = records.get(routes.replay(fid).key)?.value;
  const meta = records.get(routes.meta(fid).key)?.value;
  if (!meta || !canDownloadReplay(summary, fid, Date.now())) continue;
  const record = await capture(routes.archive(fid), (bytes) =>
    decodeReplayArchive(bytes, fid, meta),
  );
  const file = downloads.get(fid);
  if (file) {
    const bytes = await readFile(file);
    const value = await decodeReplayArchive(bytes, fid, meta);
    downloads.delete(fid);
    if (record.value === undefined) {
      record.saved = { sha256: checksum(bytes), value };
      console.log('Verified saved replay', fid, Object.keys(value.positions).length, 'positions');
    }
  } else if (record.value === undefined && previous.get(record.key)?.saved) {
    record.saved = previous.get(record.key).saved;
  }
}
if (downloads.size)
  throw Error(
    'Cannot match archived replay to public metadata: ' + [...downloads.keys()].join(', '),
  );
const values = [...records.values()];
const raw = Buffer.from(JSON.stringify(values));
if (raw.length > 64 * 1024 ** 2) throw new Error('Game API archive exceeds import limit');
const bytes = gzipSync(raw, { level: 9 });
const manifest = {
  version: 1,
  realSha256: real.sha256,
  sha256: checksum(bytes),
  recorded: values.length,
  available: values.filter((record) => record.value !== undefined).length,
  replays: values
    .filter((record) => record.value && record.key.startsWith('official:meta:'))
    .map((record) => record.key.split(':').at(-1)),
  savedStreams: values
    .filter((record) => record.saved)
    .map((record) => ({ fid: record.saved.value.fid, sha256: record.saved.sha256 })),
  streams: values
    .filter((record) => record.archiveSha256)
    .map((record) => ({ fid: record.key.split(':').at(-1), sha256: record.archiveSha256 })),
  health: refresh || !existing?.health ? await captureHealth() : existing.health,
};
await save(join(target, 'responses.json.gz'), bytes);
await save(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
console.log(manifest);
