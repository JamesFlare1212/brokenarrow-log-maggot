import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { scripts } from '../package.json';

it('packages the checked build once, with standalone dist and both packaged smoke gates', () => {
  const workflow = readFileSync('.github/workflows/build.yml', 'utf8');
  const validate = readFileSync('.github/workflows/check.yml', 'utf8');
  expect(validate).toContain('run: pnpm check');
  expect(scripts.check.split(' && ')).toContain('pnpm lint');
  expect(scripts.lint).toBe('pnpm ui:check');
  expect(scripts['ui:check']).toContain('scripts/check-ui-design.mjs');
  expect(readFileSync('.github/workflows/continuous-corners.yml', 'utf8')).toContain(
    'run: pnpm lint',
  );
  expect(validate).toContain('node scripts/release-validation.mjs --merge');
  expect(workflow).toContain('uses: ./.github/workflows/check.yml');
  expect(workflow).toContain("needs.validate.result == 'success'");
  expect(workflow).toContain(
    "needs.validate.result == 'skipped' && needs.source.outputs.run-id != ''",
  );
  const commands = [...workflow.matchAll(/^ +run: (.+)$/gm)].map((match) => match[1]!.trim());
  expect(
    commands.filter((command) => /^pnpm (?:check|build|dist(?:\b|:)|smoke:packaged)/.test(command)),
  ).toEqual(['pnpm build', 'pnpm dist:built', 'pnpm smoke:packaged', 'pnpm smoke:packaged --real']);
  expect(scripts.check.split(' && ').at(-1)).toBe('pnpm build');
  expect(scripts.dist).toBe('pnpm build && pnpm dist:built');
  expect(scripts['dist:built']).toBe('electron-builder --win --publish never');
  expect(workflow).toMatch(
    /if: vars\.BA_RECORDING_SMOKE == '1'\s+run: node scripts\/recording-smoke\.mjs --codec=software-av1/,
  );
});

const vitestReport = {
  success: true,
  numTotalTestSuites: 1,
  numPassedTestSuites: 1,
  numFailedTestSuites: 0,
  numPendingTestSuites: 0,
  numTotalTests: 3,
  numPassedTests: 1,
  numPendingTests: 1,
  numTodoTests: 1,
  numFailedTests: 0,
  testResults: [
    {
      status: 'passed',
      assertionResults: ['passed', 'skipped', 'todo'].map((status) => ({ status })),
    },
  ],
};

const browserTest = (status: string, expectedStatus: string, ...attempts: string[]) => ({
  status,
  expectedStatus,
  results: attempts.map((status) => ({ status })),
});
const suites = (...tests: ReturnType<typeof browserTest>[]) => [
  { specs: [], suites: [{ specs: [{ ok: true, tests }] }] },
];
const browserReport = {
  errors: [],
  stats: { expected: 2, unexpected: 0, flaky: 1, skipped: 1 },
  suites: suites(
    browserTest('expected', 'passed', 'passed'),
    browserTest('expected', 'failed', 'failed'),
    browserTest('flaky', 'passed', 'failed', 'passed'),
    browserTest('skipped', 'skipped', 'skipped'),
  ),
};
const prefix = '## Changes\r\n\r\n- A change.\r\n\r\n## Downloads\r\n\r\n- A file.\r\n\r\n';
const notes = prefix + '## Validation\r\n\r\n- Historical count.\r\n';
const url = 'https://github.com/example/example/actions/runs/123/attempts/2';

it('requires exactly one result per discovered browser test, even when totals match', () => {
  const directory = mkdtempSync(join(tmpdir(), 'browser-reports-'));
  try {
    const write = (file: string, data: unknown) =>
      writeFileSync(join(directory, file + '.json'), JSON.stringify(data));
    const report = (...titles: string[]) => ({
      errors: [],
      suites: [
        {
          title: 'example.spec.ts',
          specs: titles.map((title) => ({
            file: 'example.spec.ts',
            title,
            ok: true,
            tests: [browserTest('expected', 'passed', 'passed')],
          })),
        },
      ],
      stats: { expected: titles.length, unexpected: 0, flaky: 0, skipped: 0 },
    });
    const merge = () =>
      spawnSync(
        process.execPath,
        [resolve('scripts/release-validation.mjs'), '--merge', directory],
        { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } },
      );
    write('vitest', vitestReport);
    write('inventory', report('A', 'B'));
    write('visual', report('A'));
    expect(merge().status).toBe(1);
    write('interaction', report('A'));
    expect(merge().status).toBe(1);
    expect(existsSync(join(directory, 'playwright.json'))).toBe(false);
    write('interaction', report('B'));
    const result = merge();
    expect(result.status, result.stderr).toBe(0);
    expect(
      JSON.parse(readFileSync(join(directory, 'playwright.json'), 'utf8')).stats.expected,
    ).toBe(2);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function generate(vitest: unknown, playwright: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'release-validation-'));
  try {
    const source = join(dir, 'notes.md');
    const body = join(dir, 'release-body.md');
    writeFileSync(source, notes);
    for (const [name, report] of Object.entries({ vitest, playwright })) {
      if (report !== undefined) writeFileSync(join(dir, `${name}.json`), JSON.stringify(report));
    }
    const result = spawnSync(
      process.execPath,
      [resolve('scripts/release-validation.mjs'), source, dir, url],
      {
        encoding: 'utf8',
      },
    );
    if (result.error) throw result.error;
    expect(readFileSync(source, 'utf8')).toBe(notes);
    return { result, body: existsSync(body) ? readFileSync(body, 'utf8') : undefined };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it('keeps authored sections and publishes only observed outcomes, not attempts or historical counts', () => {
  const { result, body } = generate(vitestReport, browserReport);
  expect(result.status, result.stderr).toBe(0);
  expect(body?.startsWith(prefix + '## Validation\n')).toBe(true);
  expect(body).not.toContain('Historical count');
  expect(body).toContain('Vitest: 1 passed, 1 skipped, 1 todo.');
  expect(body).toContain('Playwright: 1 passed, 1 failed as expected, 1 flaky, 1 skipped.');
  expect(body).toContain(`](${url})`);
});

it.each([
  ['missing Vitest report', undefined, browserReport],
  ['missing Playwright report', vitestReport, undefined],
  ['failed Vitest run', { ...vitestReport, success: false }, browserReport],
  ['failed Vitest suite', { ...vitestReport, numFailedTestSuites: 1 }, browserReport],
  ['inconsistent Vitest totals', { ...vitestReport, numTotalTests: 1 }, browserReport],
  ['missing Vitest assertions', { ...vitestReport, testResults: [] }, browserReport],
  [
    'malformed Vitest assertion status',
    {
      ...vitestReport,
      testResults: [
        {
          status: 'passed',
          assertionResults: [['passed'], 'skipped', 'todo'].map((status) => ({ status })),
        },
      ],
    },
    browserReport,
  ],
  [
    'only todo Vitest assertions',
    {
      ...vitestReport,
      numTotalTests: 1,
      numPassedTests: 0,
      numPendingTests: 0,
      testResults: [{ status: 'passed', assertionResults: [{ status: 'todo' }] }],
    },
    browserReport,
  ],
  [
    'only skipped Playwright tests',
    vitestReport,
    {
      ...browserReport,
      stats: { expected: 0, unexpected: 0, flaky: 0, skipped: 1 },
      suites: suites(browserTest('skipped', 'skipped', 'skipped')),
    },
  ],
  ['Playwright runner error', vitestReport, { ...browserReport, errors: [{}] }],
  ['inconsistent Playwright totals', vitestReport, { ...browserReport, stats: {} }],
  ['missing Playwright suites', vitestReport, { ...browserReport, suites: [] }],
])('does not produce a release body: %s', (_, vitest, playwright) => {
  const { result, body } = generate(vitest, playwright);
  expect(result.status).toBe(1);
  expect(body).toBeUndefined();
});

it.each([
  browserTest('unexpected', 'passed', 'failed'),
  browserTest('expected', 'failed', 'passed'),
  browserTest('expected', 'passed', 'failed', 'passed'),
  browserTest('expected', 'passed'),
  browserTest('expected', 'passed', 'unknown'),
])('rejects invalid or failed Playwright results ($status, $expectedStatus, $results)', (test) => {
  const { result, body } = generate(vitestReport, {
    ...browserReport,
    stats: { expected: 1, unexpected: 0, flaky: 0, skipped: 0 },
    suites: suites(test),
  });
  expect(result.status).toBe(1);
  expect(body).toBeUndefined();
});
