import { appendFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_OUTPUT, GH_TOKEN } = process.env;
async function api(path) {
  const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/${path}`, {
    headers: { Authorization: `Bearer ${GH_TOKEN}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error(`GitHub API returned ${response.status}`);
  return response.json();
}

async function findValidation() {
  const path = `workflows/check.yml/runs?event=push&branch=main&head_sha=${GITHUB_SHA}&per_page=1`;
  const deadline = Date.now() + 12 * 60_000;
  let run;
  do {
    const { workflow_runs } = await api(path);
    run = workflow_runs[0];
    if (!run || run.status === 'completed') break;
    console.log(`Waiting for main validation run ${run.id}`);
    await wait(15_000);
  } while (Date.now() < deadline);
  if (
    !run ||
    !Number.isSafeInteger(run.id) ||
    run.status !== 'completed' ||
    run.conclusion !== 'success' ||
    run.head_sha !== GITHUB_SHA ||
    run.head_repository?.full_name !== GITHUB_REPOSITORY ||
    run.event !== 'push' ||
    run.head_branch !== 'main' ||
    run.path !== '.github/workflows/check.yml'
  )
    return;

  const name = `validation-${GITHUB_SHA}`;
  const { artifacts } = await api(`runs/${run.id}/artifacts?name=${name}`);
  if (artifacts.some((artifact) => artifact.name === name && artifact.expired === false))
    return run.id;
}

const runId = await findValidation().catch((error) => console.warn(error.message));
if (runId) {
  console.log(`Using validation reports from main run ${runId}`);
  appendFileSync(GITHUB_OUTPUT, `run-id=${runId}\n`);
} else {
  console.log('No reusable reports. Running the full validation workflow.');
}
