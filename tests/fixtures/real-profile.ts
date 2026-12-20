import { rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { inject, onTestFinished } from 'vitest';
import type { AppEvent } from '@ba/contracts';
import { createBrowserFixtures } from '../../apps/server/src/dev/browser';

declare module 'vitest' {
  interface ProvidedContext {
    realDataTemplates: Record<string, string>;
  }
}

export function realDataTemplate(source: string) {
  const directory = inject('realDataTemplates')[resolve(source)];
  if (!directory) throw new Error('Missing real-data template for ' + source);
  return directory;
}

export function createBrowserProfile(
  source: string,
  version: string | (() => string),
  broadcast: (event: AppEvent) => void,
) {
  const template = realDataTemplate(source);
  const root = join(dirname(template), 'profiles');
  const pending = createBrowserFixtures(source, root, version, broadcast, template);
  onTestFinished(async () => {
    const service = await pending;
    await service.stop();
    if (dirname(service.directory) !== root) throw new Error('Unsafe cleanup path');
    await rm(service.directory, { recursive: true, force: true });
  });
  return pending;
}
