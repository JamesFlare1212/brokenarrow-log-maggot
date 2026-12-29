import { afterEach } from 'vitest';
import { Database } from '../../apps/server/src/storage/database';
import { BatraceClient, type HttpPort } from '../../apps/server/src/network/client';

export function setupBatracePage() {
  const resources: Array<{ db: Database; client: BatraceClient }> = [];
  afterEach(async () => {
    for (const { db, client } of resources.splice(0)) {
      await client.close();
      db.close();
    }
  });
  return function setup(http: HttpPort) {
    const db = new Database(':memory:');
    let now = Date.now();
    const times: number[] = [];
    const client = new BatraceClient(
      db,
      {
        ...http,
        fetch: (url, init) => {
          times.push(now);
          return http.fetch(url, init);
        },
      },
      '4.0.0',
      () => now,
      async (ms) => {
        now += ms;
      },
      () => 0,
    );
    resources.push({ db, client });
    return { db, client, times, now };
  };
}

export function batracePageHtml(payload: string, splitAt?: number) {
  const chunks =
    splitAt === undefined ? [payload] : [payload.slice(0, splitAt), payload.slice(splitAt)];
  return `<html>${chunks.map((chunk) => `<script>self.__next_f.push(${JSON.stringify([1, chunk]).replaceAll('<', '\\u003c')})</script>`).join('')}</html>`;
}
