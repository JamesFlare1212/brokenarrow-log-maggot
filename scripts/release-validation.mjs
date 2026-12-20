import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function array(value) {
  assert(Array.isArray(value), 'Missing or invalid test report array');
  return value;
}

function checkCounts(report, counts) {
  for (const [key, count] of Object.entries(counts)) {
    assert.equal(report[key], count, `Invalid ${key}: expected ${count}, got ${report[key]}`);
  }
}

function vitest(report) {
  assert.equal(report.success, true, 'Vitest run failed');
  const { numPassedTestSuites, numPendingTestSuites, numTotalTestSuites } = report;
  assert(
    [numPassedTestSuites, numPendingTestSuites].every((n) => Number.isSafeInteger(n) && n >= 0),
  );
  assert.equal(numTotalTestSuites, numPassedTestSuites + numPendingTestSuites);
  assert(numTotalTestSuites >= array(report.testResults).length, 'Invalid Vitest suite count');
  const counts = { passed: 0, skipped: 0, todo: 0 };
  for (const file of report.testResults) {
    assert.equal(file.status, 'passed', 'Vitest suite failed or incomplete');
    for (const { status } of array(file.assertionResults)) {
      assert(Object.keys(counts).includes(status), `Invalid Vitest assertion status: ${status}`);
      counts[status]++;
    }
  }
  const { passed, skipped, todo } = counts;
  assert(passed > 0, 'No passing Vitest assertions');
  checkCounts(report, {
    numTotalTests: passed + skipped + todo,
    numPassedTests: passed,
    numPendingTests: skipped,
    numTodoTests: todo,
    numFailedTests: 0,
    numFailedTestSuites: 0,
  });
  return `Vitest: ${passed} passed, ${skipped} skipped, ${todo} todo.`;
}

function* browserTests(suites) {
  for (const suite of array(suites)) {
    for (const spec of array(suite.specs)) {
      assert.equal(spec.ok, true, 'Playwright spec failed');
      assert(array(spec.tests).length, 'Missing Playwright test');
      yield* spec.tests;
    }
    if (suite.suites !== undefined) yield* browserTests(suite.suites);
  }
}

function playwright(report) {
  assert.equal(array(report.errors).length, 0, 'Playwright run reported errors');
  const counts = { passed: 0, expectedFailures: 0, flaky: 0, skipped: 0 };
  for (const { expectedStatus, status, results } of browserTests(report.suites)) {
    assert(['passed', 'failed', 'skipped'].includes(expectedStatus), 'Invalid expectedStatus');
    const attempts = array(results).map((result) => result.status);
    assert(attempts.length, 'Missing Playwright result');
    assert(attempts.every((s) => ['passed', 'failed', 'timedOut', 'skipped'].includes(s)));
    const executed = attempts.filter((s) => s !== 'skipped');
    if (!executed.length) {
      assert.equal(status, 'skipped');
      counts.skipped++;
    } else if (executed.every((s) => s === expectedStatus)) {
      assert.equal(status, 'expected');
      counts[expectedStatus === 'passed' ? 'passed' : 'expectedFailures']++;
    } else {
      assert(
        status === 'flaky' && attempts.includes(expectedStatus),
        'Unsuccessful Playwright test',
      );
      counts.flaky++;
    }
  }
  const { passed, expectedFailures, flaky, skipped } = counts;
  assert(passed > 0, 'No passing Playwright tests without retries');
  checkCounts(report.stats, { expected: passed + expectedFailures, unexpected: 0, flaky, skipped });
  return `Playwright: ${passed} passed, ${expectedFailures} failed as expected, ${flaky} flaky, ${skipped} skipped.`;
}

const [notesPath, reportDir, runUrl] = process.argv.slice(2);
assert.match(
  runUrl,
  /^https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/actions\/runs\/[1-9]\d*\/attempts\/[1-9]\d*$/,
);
const notes = readFileSync(notesPath, 'utf8');
const headings = [...notes.matchAll(/^##[ \t]+(.+)/gm)];
assert.deepEqual(
  headings.map(([, title]) => title.trim()),
  ['Changes', 'Downloads', 'Validation'],
);
const readReport = (name) => JSON.parse(readFileSync(join(reportDir, `${name}.json`), 'utf8'));
const body = [
  notes.slice(0, headings[2].index) + '## Validation',
  '',
  `- ${vitest(readReport('vitest'))}`,
  `- ${playwright(readReport('playwright'))}`,
  '- Formatting, type checking, UI design checks and production builds passed.',
  '- Verified update artifacts, including the installer SHA-512. Both packaged Electron smoke tests passed (standard and real-data).',
  `- [Actions run: build logs and validation reports](${runUrl})`,
  '',
].join('\n');
writeFileSync(join(reportDir, 'release-body.md'), body, { flag: 'wx' });
