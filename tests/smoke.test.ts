import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { smokeResultFailures } from '../scripts/smoke-result.ts';
import sample from './fixtures/smoke-result.json';

const real = { windows: true, realData: true, expectedMatches: sample.matches };
const basic = { hasBridge: true, buttons: 5 };

it('applies only the checks required by the smoke mode and platform', () => {
  expect(smokeResultFailures(sample, real)).toEqual([]);
  expect(smokeResultFailures(basic, { windows: false, realData: false })).toEqual([]);
  expect(smokeResultFailures(basic, { windows: true, realData: false })).toEqual(['windowChrome']);
  expect(
    smokeResultFailures(
      { ...basic, windowChrome: sample.windowChrome },
      { windows: true, realData: false },
    ),
  ).toEqual([]);
  expect(
    smokeResultFailures({ ...sample, windowChrome: undefined }, { ...real, windows: false }),
  ).toEqual([]);
  expect(smokeResultFailures(basic, { ...real, windows: false })).toEqual([
    'matches',
    'matchDetails',
    'timeline',
  ]);
});

it('rejects missing or malformed renderer evidence', () => {
  for (const result of [null, undefined, [], true])
    expect(smokeResultFailures(result, real)).not.toEqual([]);
  for (const buttons of [undefined, '5', 4, 5.1, NaN, Infinity])
    expect(smokeResultFailures({ ...sample, buttons }, real)).toEqual(['buttons']);
  for (const hasBridge of [undefined, false, 1, 'true'])
    expect(smokeResultFailures({ ...sample, hasBridge }, real)).toEqual(['hasBridge']);
  for (const matches of [undefined, sample.matches - 1, String(sample.matches), -1])
    expect(smokeResultFailures({ ...sample, matches }, real)).toEqual(['matches']);
});

it.each(['windowChrome', 'matchDetails', 'timeline'] as const)(
  'requires every %s check, not just the checks present in the result',
  (group) => {
    for (const value of [undefined, [], {}, 'true', { unrelated: true }])
      expect(smokeResultFailures({ ...sample, [group]: value }, real)).not.toEqual([]);
    for (const key of Object.keys(sample[group])) {
      const incomplete: Record<string, boolean> = { ...sample[group] };
      delete incomplete[key];
      for (const value of [
        incomplete,
        { ...incomplete, [key]: false },
        { ...incomplete, [key]: 'true' },
      ])
        expect(smokeResultFailures({ ...sample, [group]: value }, real)).toEqual([
          `${group}.${key}`,
        ]);
    }
    expect(
      smokeResultFailures({ ...sample, [group]: { ...sample[group], newCheck: false } }, real),
    ).toEqual([`${group}.newCheck`]);
  },
);

it('waits for child output, cleans only its own profile (also on failure), and honors --keep', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'ba-smoke-test-'));
  const root = join(cwd, '.test-data/smoke');
  const historical = join(root, 'run-existing');
  const fixture = join(cwd, 'electron-double.cjs');
  try {
    mkdirSync(historical, { recursive: true });
    writeFileSync(join(historical, 'marker'), 'untouched');
    writeFileSync(
      fixture,
      `
      if (process.env.BA_SMOKE === '1') {
        const path = require('node:path').join(process.env.BA_USER_DATA, 'result.json');
        require('node:fs').writeFileSync(path, process.env.TEST_RESULT);
        process.on('beforeExit', () => console.log('SMOKE_RESULT', require('node:fs').readFileSync(path, 'utf8')));
      }
    `,
    );
    const run = (result: unknown, ...args: string[]) =>
      spawnSync(process.execPath, [resolve('scripts/smoke.mjs'), process.execPath, ...args], {
        cwd,
        encoding: 'utf8',
        timeout: 10000,
        env: {
          ...process.env,
          NODE_OPTIONS: `--require "${fixture.replaceAll('\\', '/')}"`,
          BA_SMOKE: '0',
          BA_USER_DATA: historical,
          TEST_RESULT: JSON.stringify(result),
        },
      });
    const passed = run(sample);
    expect(passed.status, passed.stderr).toBe(0);
    expect(readdirSync(root)).toEqual(['run-existing']);
    const failed = run({ ...sample, buttons: '5' });
    expect(failed.status, failed.stderr).toBe(1);
    expect(failed.stderr).toContain('"buttons"');
    expect(readdirSync(root)).toEqual(['run-existing']);
    const kept = run(sample, '--keep');
    expect(kept.status, kept.stderr).toBe(0);
    const runs = readdirSync(root).filter((name) => name !== 'run-existing');
    expect(runs).toHaveLength(1);
    expect(kept.stdout).toContain(join(root, runs[0]!));
    expect(JSON.parse(readFileSync(join(root, runs[0]!, 'result.json'), 'utf8'))).toEqual(sample);
    expect(readdirSync(historical)).toEqual(['marker']);
    expect(readFileSync(join(historical, 'marker'), 'utf8')).toBe('untouched');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
