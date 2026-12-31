import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

function assertChild(root: string, target: string): void {
  const child = relative(resolve(root), resolve(target));
  if (!child || child === '..' || child.startsWith('..' + sep) || isAbsolute(child)) {
    throw new Error('Refusing to clean a directory outside the test root');
  }
}

export function recordingDirectories(prefix: 'files-' | 'recorder-') {
  const workspace = resolve(process.cwd());
  const testRoot = resolve(workspace, '.test-data', 'recordings');
  const temporary: Array<{ path: string; root: string; workspace: string }> = [];

  async function temp(): Promise<string> {
    await mkdir(testRoot, { recursive: true });
    const root = await realpath(testRoot),
      realWorkspace = await realpath(workspace);
    assertChild(realWorkspace, root);
    const path = await mkdtemp(join(root, prefix));
    assertChild(root, path);
    temporary.push({ path, root, workspace: realWorkspace });
    return path;
  }

  async function cleanup() {
    for (const entry of temporary.splice(0)) {
      const target = await realpath(resolve(entry.path));
      assertChild(entry.workspace, target);
      assertChild(entry.root, target);
      await rm(target, { recursive: true, force: true });
    }
  }
  return { testRoot, temp, cleanup };
}
