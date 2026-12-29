import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { StringDecoder } from 'node:string_decoder';
import { gzipSync } from 'node:zlib';

const {
  LogParser,
  logGameVersion,
  REAL_DATA_TABLES,
  loadRealData,
  realMatchFacts,
  loadOfflineFixtureManifest,
  readOfflineFixtureRecords,
} = createRequire(import.meta.url)('../apps/server/dist/index.cjs');
const option = (name) => {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  if (!process.argv[index + 1] || process.argv[index + 1].startsWith('--'))
    throw new Error(`Missing ${name}`);
  return process.argv[index + 1];
};
const userDirectory = resolve(
  option('--user-data') || join(process.env.APPDATA || '', 'broken-arrow-log-assistant'),
);
const output = resolve(option('--out') || 'tests/fixtures/real');
const append = process.argv.includes('--append-local');
const previous = append || process.argv.includes('--logs-only') ? await loadRealData(output) : null;
const preserved = previous?.data;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

const secretKey =
  /authorization|cookie|password|secret|credential|privateheaders|token|api[_-]?key/i;
function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !secretKey.test(key))
        .map(([key, child]) => [key, sanitize(child)]),
    );
  if (typeof value === 'string') return value.replace(/[A-Za-z]:\\[^\r\n]+/g, '[local-path]');
  return value;
}

const source =
  preserved && option('--logs')
    ? null
    : new DatabaseSync(join(userDirectory, 'assistant.sqlite'), { readOnly: true });
let data;
let configuredLogs;
try {
  source?.exec('BEGIN');
  const settings =
    !preserved && source?.prepare("SELECT value FROM settings WHERE key='public'").get();
  const config = settings ? JSON.parse(settings.value) : {};
  configuredLogs = preserved
    ? source
        ?.prepare("SELECT json_extract(value,'$.logDir') dir FROM settings WHERE key='public'")
        .get()?.dir
    : config.logDir;
  const preferences =
    preserved?.preferences ??
    Object.fromEntries(
      [
        'theme',
        'lang',
        'panelOrder',
        'hiddenPanels',
        'collapsedPanels',
        'multiAccountBond',
        'banCardVisible',
        'replayQuality',
        'replayFps',
        'replayQualityScore',
      ]
        .filter((key) => config[key] !== undefined)
        .map((key) => [key, config[key]]),
    );
  const tables = preserved?.tables ?? {};
  for (const table of preserved ? [] : REAL_DATA_TABLES) {
    const exists = source
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
      .get(table);
    tables[table] = exists
      ? source
          .prepare(`SELECT * FROM ${table} ORDER BY rowid`)
          .all()
          .map((row) =>
            Object.fromEntries(
              Object.entries(row).map(([key, value]) => [
                key,
                key === 'payload' ? JSON.stringify(sanitize(JSON.parse(value))) : sanitize(value),
              ]),
            ),
          )
      : [];
  }
  const active =
    !preserved && source?.prepare("SELECT value FROM app_state WHERE key='activeAccountId'").get();
  data = {
    version: 1,
    capturedAt: Date.now(),
    preferences,
    activeAccountId: preserved
      ? preserved.activeAccountId
      : active
        ? JSON.parse(active.value)
        : null,
    tables,
    logs: [],
  };
  source?.exec('COMMIT');
} finally {
  source?.close();
}
if (!option('--logs') && !configuredLogs)
  throw new Error('Specify --logs or configure a GameLogs directory in the app');
const logDirectory = resolve(option('--logs') || configuredLogs);
const addresses = new Map();
function address(value) {
  if (!addresses.has(value)) {
    const index = addresses.size + 1;
    addresses.set(value, `198.18.${Math.floor(index / 256)}.${index % 256}`);
  }
  return addresses.get(value);
}
function eventLine(line) {
  if (logGameVersion(line)) return line;
  if (/^Log: \[AUTH\] Rest: Login success/.test(line)) return 'Log: [AUTH] Rest: Login success';
  if (/^Log: \[NET_ROOM\] Network lifecycle .*Action=Entered\b/.test(line)) {
    const fields = [
      ...line.matchAll(
        /\b(Stage|Action|ServerIp|ServerPort|ConnectionIp|ConnectionPort|FightId)=([^ |]+)/g,
      ),
    ].map(([, key, value]) => `${key}=${key.endsWith('Ip') ? address(value) : value}`);
    return 'Log: [NET_ROOM] Network lifecycle | ' + fields.join(' | ');
  }
  if (/^Log: \[NET_ROOM\] Connection closed\./.test(line)) {
    const lifetime = /LiveTime: (\d+) sec/.exec(line)?.[1];
    if (!lifetime) return null;
    const endpoint = /\bServer ([^,\s]+)/.exec(line)?.[1];
    const fightId = /\bFightId=(\d+)/.exec(line)?.[1];
    const colon = endpoint?.lastIndexOf(':');
    const server =
      endpoint && colon > 0 ? `${address(endpoint.slice(0, colon))}${endpoint.slice(colon)}` : null;
    return `Log: [NET_ROOM] Connection closed. ${server ? `Server ${server}, ` : ''}${fightId ? `FightId=${fightId} ` : ''}LiveTime: ${lifetime} sec`;
  }
  if (
    /^Log: (?:GetPersonaName\s|(?:\[LOBBY\] )?(?:Enter to lobby|Exit lobby)|Incoming client .* to lobby|Outgoing client .* exit|Start loading battle\.\.\.|(?:\[NET_ROOM\] GameRoom entered|Room entered - GameRoom)|Player list:\s*$|Room: \(GameRoom\||FID:\d+|Deck set to:|TOTAL POINTS:|GameController dispose called|\[NET_ROOM\] GameRoom exited|LoadSceneAsync: Hangar_Scene\b|Exit button pressed, exiting the game)/.test(
      line,
    ) ||
    /^ID:\s*\d+.*Team:\s*(?:Alpha|Bravo|Spectators)\s*$/.test(line)
  )
    return sanitize(line);
  return null;
}

async function files(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (!append && entry.isDirectory()) result.push(...(await files(path)));
    else if (
      entry.isFile() &&
      (append ? /^Gamelog__\d{4}_\d{2}_\d{2}__\d{2}_\d{2}\.(log|txt)$/i : /\.(log|txt)$/i).test(
        entry.name,
      )
    )
      result.push(path);
  }
  return result.sort();
}
const offlineDirectory = resolve('tests/fixtures/batrace/offline');
const offline = append ? await loadOfflineFixtureManifest(offlineDirectory) : null;
const archivedLogs = append
  ? previous.manifest.sha256 === offline.source.realSha256
    ? preserved.logs.length
    : previous.manifest.retainedSnapshots?.find(
        (capture) => capture.sha256 === offline.source.realSha256,
      )?.logFiles
  : 0;
if (
  append &&
  (!Number.isInteger(archivedLogs) || archivedLogs < 0 || archivedLogs > preserved.logs.length)
)
  throw new Error('Cannot identify the original offline archive log prefix');

function matchCollector(name) {
  const matches = new Map();
  const parser = new LogParser((event) => {
    if (event.type === 'ended' || event.type === 'metadata')
      matches.set(event.match.sessionId, event.match);
  });
  parser.reset(name);
  return {
    feed: (lines) => parser.feed(lines, true),
    finish() {
      const { current } = parser.snapshot();
      if (current) matches.set(current.sessionId, current);
      return matches;
    },
  };
}

function comparableMatches(matches) {
  return JSON.stringify(
    [...matches.values()].map(({ id: _id, sessionId: _session, ...match }) => sanitize(match)),
  );
}

const filesMetadata = [];
const fids = new Set();
const newFids = new Set();
const rosterIds = new Set();
let sessions = 0;
let withoutFid = 0;
for (const path of await files(logDirectory)) {
  const name = relative(logDirectory, path).replaceAll('\\', '/');
  const info = await stat(path);
  const sourceHash = createHash('sha256');
  const decoder = new StringDecoder('utf8');
  const events = [];
  const original = matchCollector(name);
  let pending = '';
  let timestamp = '';
  let emittedTimestamp = '';
  let lines = 0;
  const consume = (batch) => {
    original.feed(batch);
    for (const raw of batch) {
      lines++;
      const line = raw.replace(/^\uFEFF/, '').replace(/\r$/, '');
      if (/^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}\]$/.test(line)) {
        timestamp = line;
        continue;
      }
      const event = eventLine(line);
      if (event === null) continue;
      if (timestamp && timestamp !== emittedTimestamp) {
        events.push(timestamp);
        emittedTimestamp = timestamp;
      }
      events.push(event);
    }
  };
  for await (const chunk of createReadStream(path, { highWaterMark: 64 * 1024 })) {
    sourceHash.update(chunk);
    pending += decoder.write(chunk);
    const batch = pending.split('\n');
    pending = batch.pop() || '';
    consume(batch);
  }
  pending += decoder.end();
  if (pending) consume([pending]);
  const originalMatches = original.finish();
  const compact = matchCollector(name);
  compact.feed(events);
  const compactMatches = compact.finish();
  if (comparableMatches(originalMatches) !== comparableMatches(compactMatches))
    throw new Error(`Event extraction changed parsed match facts in ${name}`);
  const content = events.length ? events.join('\n') + '\n' : '';
  data.logs.push({ path: name, content, modifiedAt: info.mtimeMs });
  filesMetadata.push({
    path: name,
    sourceSha256: sourceHash.digest('hex'),
    sourceBytes: info.size,
    sourceLines: lines,
    eventSha256: hash(content),
    eventLines: events.length,
    matchFactsSha256: hash(realMatchFacts(compactMatches.values())),
  });
  sessions += originalMatches.size;
  const incremental = append && filesMetadata.length > archivedLogs;
  for (const match of originalMatches.values()) {
    if (incremental)
      for (const player of match.players)
        if (
          /^[1-9]\d*$/.test(player.id) &&
          player.teamId !== 100 &&
          !/\[Bot\]|^(AI|BOT)[_-]?\d*$/i.test(player.name)
        )
          rosterIds.add(player.id);
    if (match.fid) {
      if (incremental && !fids.has(match.fid)) newFids.add(match.fid);
      fids.add(match.fid);
    } else withoutFid++;
  }
}
if (!filesMetadata.length)
  throw new Error('No game logs found; refusing to replace the fixture with an empty corpus');
if (append) {
  for (const [i, old] of preserved.logs.entries()) {
    if (
      JSON.stringify(old) !== JSON.stringify(data.logs[i]) ||
      JSON.stringify(previous.manifest.files[i]) !== JSON.stringify(filesMetadata[i])
    )
      throw new Error(
        `Original log changed, missing or reordered: ${old.path}; refusing incremental import`,
      );
  }
  const pending = new Set([
    ...[...newFids].flatMap((fid) => [`match:${fid}`, `amatch:${fid}`]),
    ...[...rosterIds].flatMap((id) => [`analysis:${id}`, `info:${id}`, `myMatches:${id}:10`]),
  ]);
  for (const row of data.tables.api_cache) pending.delete(row.key);
  for await (const record of readOfflineFixtureRecords(offlineDirectory, offline, pending))
    pending.delete(record.key);
  const initialRows = data.tables.api_cache.length;
  const db = new DatabaseSync(join(userDirectory, 'assistant.sqlite'), { readOnly: true });
  try {
    db.exec('BEGIN');
    const select = db.prepare('SELECT key,at,expires_at,payload FROM api_cache WHERE key=?');
    for (const key of pending) {
      const row = select.get(key);
      if (!row) continue;
      const [kind, id] = key.split(':');
      const value = JSON.parse(row.payload);
      if (!value || value.error || value.success === false) continue;
      if (
        kind === 'analysis' &&
        ((value.stbid != null && String(value.stbid) !== id) ||
          (value.matchCount == null && !Array.isArray(value.trend?.points)))
      )
        continue;
      if (
        kind === 'info' &&
        (typeof value.info?.name !== 'string' ||
          !value.info.name.trim() ||
          (value.info.id != null && String(value.info.id) !== id) ||
          (value.statInfo?.playerId != null && String(value.statInfo.playerId) !== id))
      )
        continue;
      if (kind === 'myMatches' && (!Array.isArray(value.matches) || value.matches.length > 10))
        continue;
      data.tables.api_cache.push({ ...row, payload: JSON.stringify(sanitize(value)) });
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
  if (
    filesMetadata.length === preserved.logs.length &&
    initialRows === data.tables.api_cache.length
  ) {
    console.log('No new logs or local cache responses; retained the existing snapshot.');
    process.exit(0);
  }
}
const bytes = gzipSync(Buffer.from(JSON.stringify(data)), { level: 9 });
const manifest = {
  version: 1,
  capturedAt: data.capturedAt,
  sha256: hash(bytes),
  ...(previous &&
    previous.manifest.files.every(
      (file, i) =>
        file.path === filesMetadata[i]?.path && file.sourceSha256 === filesMetadata[i].sourceSha256,
    ) && {
      retainedSnapshots: [
        ...(previous.manifest.retainedSnapshots ?? []),
        { sha256: previous.manifest.sha256, logFiles: previous.manifest.source.logFiles },
      ],
    }),
  matchFids: [
    ...new Set([...fids, ...data.tables.matches.map((match) => match.fid).filter(Boolean)]),
  ].sort(),
  source: {
    logFiles: filesMetadata.length,
    logBytes: filesMetadata.reduce((sum, file) => sum + file.sourceBytes, 0),
    databaseMatches: data.tables.matches.length,
    databasePlayers: data.tables.players.length,
  },
  expected: {
    sessions,
    uniqueFids: fids.size,
    withoutFid,
    logMatches: fids.size + withoutFid,
    seededMatches:
      new Set([...fids, ...data.tables.matches.map((match) => match.fid || match.id)]).size +
      withoutFid,
  },
  files: filesMetadata,
};
await mkdir(output, { recursive: true });
await writeFile(join(output, 'snapshot.json.gz'), bytes);
await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(
  JSON.stringify(
    {
      output,
      ...manifest.source,
      ...manifest.expected,
      cacheRows: data.tables.api_cache.length,
      fixtureBytes: bytes.length,
    },
    null,
    2,
  ),
);
