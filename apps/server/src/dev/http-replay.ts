import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { setTimeout as wait } from 'node:timers/promises';
import { BATRACE_API_ORIGIN, BATRACE_ORIGIN } from '@ba/contracts';
import { OfflineCacheMiss, type HttpPort } from '../network/client';
import { gameOrigins, type GameRoute } from '../network/game-routes';
import type { Database } from '../storage/database';
import type { OfflineFixtureRecord } from './offline-fixtures';

type Frame = {
  status: number | null;
  contentType: string | null;
  body: string | null;
};
type Method = 'GET' | 'HEAD';

function address(method: string, url: URL) {
  if (
    url.username ||
    url.password ||
    url.protocol !== 'https:' ||
    (method !== 'GET' && method !== 'HEAD')
  )
    throw new OfflineCacheMiss();
  url.searchParams.sort();
  return method + ' ' + url.origin + url.pathname + url.search;
}

function legacyPath(key: string) {
  const [kind, id, limit] = key.split(':');
  if (!id || !/^[1-9]\d*$/.test(id)) return;
  switch (kind) {
    case 'analysis':
      return '/api/analysis/player?stbid=' + id;
    case 'info':
      return '/api/players/info?stbid=' + id;
    case 'myMatches':
      return '/api/players/matches?stbid=' + id + '&limit=' + limit;
    case 'match':
      return '/api/match?matchid=' + id;
    case 'amatch':
      return '/api/analysis/match?matchid=' + id;
  }
}

export function createHttpArchive(db: Database) {
  db.sql.exec('CREATE TABLE fixture_http(request TEXT PRIMARY KEY, frames BLOB NOT NULL) STRICT');
  const insert = db.sql.prepare('INSERT OR REPLACE INTO fixture_http VALUES(?,?)');
  const save = (url: string, frames: Frame[], method: Method = 'GET') => {
    const key = address(method, new URL(url));
    insert.run(key, deflateRawSync(JSON.stringify(frames), { level: 1 }));
  };
  const json = (body: string): Frame => ({ status: 200, contentType: 'application/json', body });
  const cache = (key: string, body: string) => {
    const path = legacyPath(key);
    if (path) save(BATRACE_API_ORIGIN + path, [json(body)]);
  };
  db.transaction(() => {
    for (const row of db.sql.prepare('SELECT key,payload FROM api_cache').iterate())
      cache(String(row.key), String(row.payload));
  });
  return {
    batrace(record: OfflineFixtureRecord) {
      if (!record.requests.length) {
        if (record.value !== undefined) cache(record.key, JSON.stringify(record.value));
        return;
      }
      const paths = new Map<string, Frame[]>();
      for (const { path, status, contentType, body } of record.requests) {
        const origin = path.startsWith('/api/') ? BATRACE_API_ORIGIN : BATRACE_ORIGIN;
        if (!path.startsWith('/') || path.startsWith('//'))
          throw new Error('Invalid recorded request path');
        const frames = paths.get(origin + path) ?? [];
        frames.push({ status, contentType, body });
        paths.set(origin + path, frames);
      }
      for (const [url, frames] of paths) save(url, frames);
    },
    game(
      route: Pick<GameRoute, 'service' | 'path'>,
      status: number,
      value: unknown,
      method: Method = 'GET',
    ) {
      const projected = route.service === 'archive' && value !== undefined;
      save(
        gameOrigins[route.service] + route.path,
        [
          {
            status,
            contentType:
              method === 'HEAD'
                ? 'application/zip'
                : projected
                  ? 'application/vnd.ba.replay-projection+json'
                  : 'application/json',
            body: value === undefined ? null : JSON.stringify(value),
          },
        ],
        method,
      );
    },
  };
}

export type HttpArchive = ReturnType<typeof createHttpArchive>;

export function replayHttp(db: Database): HttpPort {
  const find = db.sql.prepare('SELECT frames FROM fixture_http WHERE request = ?');
  const cursors = new Map<string, number>();
  const trace = process.env.BA_HTTP_TRACE === '1';
  return {
    offline: 'fixture-replay',
    async fetch(input, init) {
      const request = new Request(input, init);
      request.signal.throwIfAborted();
      const key = address(request.method, new URL(request.url));
      const row = find.get(key);
      if (!row) {
        if (trace) console.info('[replay] MISS', key.split('?')[0]);
        throw new OfflineCacheMiss();
      }
      const frames = JSON.parse(
        inflateRawSync(row.frames as Uint8Array, { maxOutputLength: 64 * 1024 ** 2 }).toString(),
      ) as Frame[];
      await wait(25, undefined, { signal: request.signal });
      const i = cursors.get(key) ?? 0;
      const frame = frames[i]!;
      if (i + 1 < frames.length) cursors.set(key, i + 1);
      if (trace) console.info('[replay]', frame.status ?? 'ERROR', key);
      if (frame.status === null) throw new TypeError('Recorded transport failure');
      return new Response(
        request.method === 'HEAD' || [204, 205, 304].includes(frame.status) ? null : frame.body,
        {
          status: frame.status,
          headers: frame.contentType ? { 'content-type': frame.contentType } : {},
        },
      );
    },
  };
}
