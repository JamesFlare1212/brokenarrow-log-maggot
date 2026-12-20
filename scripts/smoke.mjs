import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import electron from 'electron';
import { smokeResultFailures } from './smoke-result.ts';

const args = process.argv.slice(2);
const keep = args.includes('--keep');
const realData = args.includes('--real');
const executablePath = args.find((argument) => argument !== '--real' && argument !== '--keep');
const root = resolve('.test-data/smoke');
await mkdir(root, { recursive: true });
const runDirectory = await mkdtemp(join(root, 'run-'));
try {
  let directory = runDirectory;
  let expectedMatches;
  if (realData) {
    const server = createRequire(import.meta.url)('../apps/server/dist/index.cjs');
    const fixtures = resolve('tests/fixtures/real');
    const { manifest } = await server.loadRealData(fixtures);
    expectedMatches = manifest.expected.seededMatches + 2;
    directory = await server.prepareRealData(fixtures, runDirectory);
  }
  const environment = {
    ...process.env,
    BA_SMOKE: '1',
    BA_USER_DATA: directory,
    BA_OFFLINE: realData ? '1' : '0',
  };
  delete environment.ELECTRON_RUN_AS_NODE;
  const child = spawn(
    executablePath ? resolve(executablePath) : electron,
    executablePath ? [] : ['.'],
    {
      windowsHide: true,
      env: environment,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let output = '',
    errors = '',
    timedOut = false;
  child.stdout.setEncoding('utf8').on('data', (data) => {
    output += data;
    process.stdout.write(data);
  });
  child.stderr.setEncoding('utf8').on('data', (data) => {
    errors += data;
  });
  child.on('error', (error) => {
    errors += error.message;
  });
  const timeout = setTimeout(
    () => {
      timedOut = true;
      child.kill();
    },
    realData ? 60000 : 30000,
  );
  const code = await new Promise((resolve) => child.once('close', resolve));
  clearTimeout(timeout);
  const line = output.split(/\r?\n/).find((line) => line.startsWith('SMOKE_RESULT '));
  let result = null;
  try {
    result = line ? JSON.parse(line.slice(13)) : null;
  } catch {}
  const failures = smokeResultFailures(result, {
    windows: process.platform === 'win32',
    realData,
    expectedMatches,
  });
  if (timedOut || code !== 0 || failures.length) {
    console.error(errors || 'Electron smoke test failed');
    console.error(JSON.stringify({ timedOut, exitCode: code, failures, result }, null, 2));
    process.exitCode = 1;
  } else
    console.log(
      realData
        ? `Electron real-data smoke passed: ${result.matches} offline matches loaded, including two simulated account views; match navigation, scoreboards, and integrated timeline verified.`
        : 'Electron smoke passed: SQLite service, sandboxed preload, React renderer and integrated window chrome initialized.',
    );
} finally {
  if (keep) console.log(`Kept smoke profile in ${runDirectory}`);
  else await rm(runDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
