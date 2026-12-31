import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { BatraceClient, Database } = createRequire(import.meta.url)('../apps/server/dist/index.cjs');

export const hash = (value) => createHash('sha256').update(value).digest('hex');

export const golden = (report) => ({
  ...report,
  matches: report.matches.map(({ awards, scoreLabels, ...match }) => ({
    ...match,
    ...(awards ? { awardsSha256: hash(JSON.stringify(awards)) } : {}),
    ...(scoreLabels ? { scoreLabelsSha256: hash(JSON.stringify(scoreLabels)) } : {}),
  })),
});

export async function withHistoryClient(requests, callback) {
  const db = new Database(':memory:');
  const version = JSON.parse(await readFile('package.json', 'utf8')).version;
  const client = new BatraceClient(
    db,
    {
      fetch: async (url, options) => {
        const parsed = new URL(String(url));
        const record = {
          path: parsed.pathname + parsed.search,
          at: Date.now(),
          status: null,
          contentType: null,
          body: null,
        };
        requests.push(record);
        try {
          const response = await fetch(url, options);
          record.status = response.status;
          record.contentType = response.headers.get('content-type');
          record.body = await response.clone().text();
          return response;
        } catch (error) {
          record.error = error.message;
          throw error;
        }
      },
    },
    version,
  );
  try {
    await callback(client);
  } finally {
    await client.close();
    db.close();
  }
}
