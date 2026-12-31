import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

export function browserFixtures(): Plugin {
  let fixtures: Awaited<ReturnType<(typeof import('../../server/src'))['createBrowserFixtures']>>;
  return {
    name: 'browser-fixtures',
    apply: 'serve',
    async configureServer(server) {
      const require = createRequire(import.meta.url);
      const entry = require.resolve('../../server/dist/index.cjs');
      const serverCode = readFileSync(entry);
      delete require.cache[entry];
      const { createBrowserFixtures, gameReplayDirectory } = require(
        entry,
      ) as typeof import('../../server/src');
      const packagePath = fileURLToPath(new URL('../../../package.json', import.meta.url));
      const fixtureDirectory = fileURLToPath(
        new URL('../../../tests/fixtures/real/', import.meta.url),
      );
      const fixtureManifests = [
        'manifest.json',
        '../game-api/manifest.json',
        '../batrace/offline/manifest.json',
      ].map((file) => resolve(fixtureDirectory, file));
      const version = () =>
        (JSON.parse(readFileSync(packagePath, 'utf8')) as { version: string }).version;
      fixtures = await createBrowserFixtures(
        fixtureDirectory,
        fileURLToPath(new URL('../../../.test-data/web-dev', import.meta.url)),
        version,
        (event) => server.ws.send('ba:fixture-event', event),
        undefined,
        process.env.BA_TEST_CAPTURE_ONLY === '1' ? undefined : gameReplayDirectory(),
      );
      server.watcher.add([packagePath, dirname(entry), ...fixtureManifests]);
      let pending: ReturnType<typeof setTimeout> | undefined;
      const reload = (path: string) => {
        const file = resolve(path);
        if (file === entry) {
          clearTimeout(pending);
          pending = setTimeout(() => {
            if (existsSync(entry) && !serverCode.equals(readFileSync(entry))) void server.restart();
          }, 150);
        } else if (fixtureManifests.includes(file)) void server.restart();
        else if (file === packagePath) server.ws.send({ type: 'full-reload' });
      };
      const onBuild = (path: string) => {
        if (resolve(path) === entry) reload(path);
      };
      server.watcher.on('change', reload).on('add', onBuild);
      server.httpServer?.once('close', () => {
        clearTimeout(pending);
        server.watcher.off('change', reload).off('add', onBuild);
      });
      server.config.logger.info(`Browser fixture profile: ${fixtures.directory}`);
      server.middlewares.use('/__fixtures/rpc', async (request, response) => {
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.setHeader('Cache-Control', 'no-store');
        if (
          request.method !== 'POST' ||
          !request.headers['content-type']?.startsWith('application/json') ||
          (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`)
        ) {
          response.statusCode = 403;
          response.end(JSON.stringify({ error: 'Expected a same-origin JSON POST' }));
          return;
        }
        try {
          const chunks: Buffer[] = [];
          let length = 0;
          for await (const chunk of request) {
            const bytes = Buffer.from(chunk);
            length += bytes.length;
            if (length > 1024 * 1024) throw new Error('Request too large');
            chunks.push(bytes);
          }
          const { method, input } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          response.end(JSON.stringify({ value: await fixtures.invoke(method, input) }));
        } catch (error) {
          response.statusCode = 400;
          response.end(
            JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
          );
        }
      });
    },
    async buildEnd() {
      await fixtures?.stop();
    },
  };
}
