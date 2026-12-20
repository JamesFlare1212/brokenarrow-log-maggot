import { readdir, rm } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import type { TestProject } from 'vitest/node';

export default async function setup(project: TestProject) {
  const root = join(project.tmpDir, 'real-profiles');
  const cleanup = () => rm(root, { recursive: true, force: true });
  async function prepare(files: string[]) {
    await cleanup();
    const sources = new Set<string>();
    for (const file of files) {
      switch (basename(file)) {
        case 'browser-dev.test.ts':
        case 'timeline-rpc.test.ts':
        case 'real-data.test.ts':
          sources.add(resolve('tests/fixtures/real'));
          break;
        case 'offline-ui.test.tsx':
          sources.add(resolve(process.env.BA_TEST_FIXTURE_DIRECTORY || 'tests/fixtures/real'));
      }
    }
    const templates: Record<string, string> = {};
    for (const source of sources) {
      const { prepareRealData } = await import('../apps/server/src/dev/real-data');
      const directory = await prepareRealData(source, root);
      if ((await readdir(directory)).includes('assistant.sqlite-wal'))
        throw new Error('Real-data template still has a WAL: ' + directory);
      templates[source] = directory;
    }
    project.provide('realDataTemplates', templates);
  }
  await prepare(project.vitest.state.getPaths());
  project.onTestsRerun((specs) => prepare(specs.map((spec) => spec.moduleId)));
  return cleanup;
}
