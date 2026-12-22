import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const directoryRoot = resolve('.test-data/ui-design-checks');
const checker = resolve('scripts/check-ui-design.mjs');
const directories: string[] = [];
const compliantSource = `
import { Card as Panel } from '@/components/ui/card';
export const Example = () => <Panel className="layout-card w-full"><span>Content</span></Panel>;
`;

async function put(directory: string, file: string, content: string) {
  const path = join(directory, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

async function fixture(source = compliantSource, css = '', optionalDocs = true) {
  await mkdir(directoryRoot, { recursive: true });
  const directory = await mkdtemp(join(directoryRoot, 'case-'));
  directories.push(directory);
  await Promise.all([
    put(directory, 'apps/web/src/Example.tsx', source),
    put(directory, 'apps/web/src/styles/layout.css', css),
    put(directory, 'docs/Usage.md', '[Home](../README.md)\n'),
    put(directory, 'README.md', '[Usage](docs/Usage.md)\n'),
    ...(optionalDocs
      ? [
          put(directory, 'AGENTS.md', '[Design](design-system/MASTER.md)\n'),
          put(directory, 'design-system/MASTER.md', '[Instructions](../AGENTS.md)\n'),
        ]
      : []),
  ]);
  return directory;
}

function check(directory: string) {
  return spawnSync(process.execPath, [checker, '--json'], {
    cwd: directory,
    encoding: 'utf8',
    windowsHide: true,
  });
}

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    const target = resolve(directory);
    if (!target.startsWith(directoryRoot + sep)) throw new Error('Unsafe audit fixture cleanup');
    await rm(target, { recursive: true, force: true });
  }
});

describe('UI design guard', () => {
  it('keeps one fixed 16px card-layout gap without responsive overrides', async () => {
    const css = await readFile('apps/web/src/styles/layout.css', 'utf8');
    expect(css.match(/--content-gap\s*:[^;]+;/g)).toEqual(['--content-gap: 16px;']);
  });

  it.each([
    `className={cn('bg-white')}`,
    `className="dark:bg-white"`,
    `className={enabled ? 'bg-white' : 'p-4'}`,
    `className={cn({ 'dark:bg-white': enabled })}`,
    `className={cn('w-72', enabled && 'hover:ring-red-500')}`,
    `className="md:focus:outline-red-500!"`,
  ])('rejects static surface overrides in %s', async (attribute) => {
    const directory = await fixture(
      compliantSource +
        `import { PopoverContent as Popup } from '@/components/ui/popover';
export const Floating = () => <Popup ${attribute}>Details</Popup>;`,
    );
    const result = check(directory);
    expect(result.status, result.stderr).toBe(1);
    expect(JSON.parse(result.stderr).overlayOverrides).toHaveLength(1);
  });

  it.each([
    ['SelectContent', 'select'],
    ['ContextMenuContent', 'context-menu'],
  ])('protects the nested menu radius on %s', async (component, module) => {
    const directory = await fixture(
      `import { ${component} as Menu } from '@/components/ui/${module}';
export const Example = () => <Menu className="w-48 rounded-xl" />;`,
    );
    const result = check(directory);
    expect(result.status, result.stderr).toBe(1);
    expect(JSON.parse(result.stderr).overlayOverrides).toHaveLength(1);
  });

  it('rejects per-edge overrides on standalone controls, including forced straight edges', async () => {
    const directory = await fixture(`import { Button as Action } from '@/components/ui/button';
      import { Card } from '@/components/ui/card';
      const split = <Action className="rounded-r-none!" />;
      const flat = <Action className="rounded-t-none!" />;
      const square = <Action className="rounded-none!" />;
      const detached = <Action data-joined="flush" className="w-28" />;
      const override = <Action className="hover:rounded-md" />;
      const variable = <Action className="[--radius-control:6px]" />;
      const shape = <Card className="lg:[corner-shape:round]" />;`);
    const result = check(directory);
    expect(result.status, result.stderr).toBe(1);
    const failures = JSON.parse(result.stderr);
    expect(failures.featureOverrides).toHaveLength(1);
    expect(failures.consumerClassIssues.map(({ classes }: { classes: string }) => classes)).toEqual(
      [
        'rounded-r-none!',
        'rounded-t-none!',
        'rounded-none!',
        'w-28',
        'hover:rounded-md',
        '[--radius-control:6px]',
      ],
    );
  });

  it('rejects inconsistent frame corners, local radii and navigation overrides', async () => {
    const directory = await fixture(`
      import { TabsList as Rail, TabsTrigger as Tab } from '@/components/ui/tabs';
      const frame = <div className="rounded-(--radius-panel) [corner-shape:squircle] md:rounded-t-[calc(var(--control-standard-radius)+var(--spacing))]" />;
      const radius = <section className="rounded-[24px] [corner-shape:squircle]" />;
      const pill = <section className="w-full h-24 rounded-full" />;
      const circle = <span className="size-3 rounded-full" />;
      const track = <div className="h-1 w-full rounded-full" />;
      const start = <div className="first:rounded-l-(--radius-panel) [corner-shape:squircle]" />;
      const end = <div className="last:rounded-e-[inherit] [corner-shape:inherit]" />;
      const missing = <div className="rounded-(--radius-detail)" />;
      const inline = <div style={{ borderTopLeftRadius: 18, '--radius-panel': '18px' }} />;
      const shape = <div className="rounded-(--radius-control) [corner-shape:round]" />;
      const wrong = <Rail className="[&>[role=tab]]:h-9"><Tab className="hover:bg-foreground/5!" /></Rail>;
    `);
    const result = check(directory);
    expect(result.status).toBe(1);
    const { cornerIssues, consumerClassIssues } = JSON.parse(result.stderr);
    expect(
      cornerIssues.filter(({ token }: { token?: string }) => token === 'rounded-full'),
    ).toHaveLength(1);
    expect(cornerIssues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          token: 'md:rounded-t-[calc(var(--control-standard-radius)+var(--spacing))]',
        }),
        expect.objectContaining({ token: 'rounded-[24px]' }),
        expect.objectContaining({ token: 'first:rounded-l-(--radius-panel)' }),
        expect.objectContaining({ token: 'last:rounded-e-[inherit]' }),
        expect.objectContaining({ token: 'rounded-(--radius-detail)' }),
        expect.objectContaining({ token: '[corner-shape:round]' }),
        expect.objectContaining({ prop: 'borderTopLeftRadius' }),
        expect.objectContaining({ prop: '--radius-panel' }),
      ]),
    );
    expect(
      consumerClassIssues.map(({ component }: { component: string }) => component).sort(),
    ).toEqual(['Rail', 'Tab']);
  });

  it('preserves layout-only conditional classes and outline geometry', async () => {
    const directory = await fixture(
      compliantSource +
        `import { PopoverContent as Popup } from '@/components/ui/popover';
export const Floating = () => <Popup className={cn('w-72', enabled && 'max-h-40', {'border-0': enabled}, 'ring-2 outline-offset-2')}>Details</Popup>;`,
    );
    const result = check(directory);
    expect(result.status, result.stderr).toBe(0);
  });

  it('rejects raw palette utilities, manual overlay stacking and interpolated conditional utilities', async () => {
    const directory =
      await fixture(`import { TooltipContent as Hint } from '@/components/ui/tooltip';
      import { cn as cx } from '@/lib/utils';
      const panel = <Hint className="md:z-[51]" />;
      const colors = <div className={cx('hover:text-rose-500/50!', active && 'bg-[#ffff]')} />;
      const dynamic = <span className={\`flex \${active ? 'gap-1' : 'gap-2'}\`} />;
      const layout = <div className={cx('text-foreground', active && 'gap-1')} />;`);
    const result = check(directory);
    expect(result.status, result.stderr).toBe(1);
    expect(JSON.parse(result.stderr).consumerClassIssues).toMatchObject([
      { reason: 'Use the shared overlay stacking order' },
      { colors: ['text-rose-500/50', 'bg-[#ffff]'] },
      { reason: 'Compose conditional utilities with cn' },
    ]);
  });

  it('allows layout-only overlays with aliased imports', async () => {
    const directory = await fixture(
      compliantSource +
        `import { PopoverContent as Popup } from '@/components/ui/popover';
export const Floating = () => <Popup className="w-72 p-4">Details</Popup>;`,
    );
    const result = check(directory);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ overlaySites: 1, overlayOverrides: [] });
  });

  it('rejects a feature-specific inverse overlay surface', async () => {
    const directory = await fixture(
      compliantSource +
        `import { TooltipContent as Hint } from '@/components/ui/tooltip';
export const Floating = () => <Hint className="bg-foreground text-background">Details</Hint>;`,
    );
    const result = check(directory);
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stderr).overlayOverrides).toHaveLength(1);
  });

  it('allows layout-only card styling, renamed imports, and deliberate table surfaces', async () => {
    const directory = await fixture(
      compliantSource,
      `.layout-card { --card-spacing: 1rem; }
       @media (forced-colors: active) { .table-frame { background: Canvas; border: 1px solid CanvasText; } }`,
    );
    const result = check(directory);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      cardSites: 1,
      featureOverrides: [],
      cssOverrides: [],
      brokenLinks: [],
    });
  });

  it.each([
    {
      name: 'feature surface overrides',
      source: compliantSource.replace('layout-card w-full', 'layout-card bg-white shadow-lg'),
      css: '',
      issue: 'featureOverrides',
    },
    {
      name: 'card radius overrides in CSS',
      source: compliantSource,
      css: '.layout-card { border-radius: 2rem; }',
      issue: 'cssOverrides',
    },
    {
      name: 'page-specific card geometry',
      source: compliantSource.replace('<Panel ', '<Panel variant="settings" '),
      css: '',
      issue: 'retiredVariants',
    },
    {
      name: 'retired card-choice variants',
      source: 'export const Example = () => <ToggleGroup variant="appearance" />;',
      css: '',
      issue: 'retiredVariants',
    },
  ])('rejects $name', async ({ source, css, issue }) => {
    const directory = await fixture(source, css);
    const result = check(directory);
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stderr)[issue]).toHaveLength(1);
  });

  it('rejects renderer-local stylesheets even when they only set custom properties', async () => {
    const directory = await fixture();
    const files = ['components/toolbar.css', 'features/player/panel.module.css'];
    for (const file of files)
      await put(directory, `apps/web/src/${file}`, ':root { --size: 24px; }');
    const result = check(directory);
    expect(result.status, result.stderr).toBe(1);
    expect(
      JSON.parse(result.stderr).cssBoundaryViolations.map((issue: { file: string }) => issue.file),
    ).toEqual(files.map((file) => `apps/web/src/${file}`));
  });

  it('allows shared variables, native geometry, the recorder and the Shadow host, but not page styling hidden alongside them', async () => {
    const directory = await fixture(
      compliantSource,
      `
      @container workspace (max-width: 48rem) { .session-layout { --rows: 2; } }
      :root[data-window-controls-overlay="true"] .page-toolbar { height: env(titlebar-area-height); }
      @supports selector(::-webkit-scrollbar) { .dialog-body::-webkit-scrollbar-thumb:hover { background: gray; } }
      @media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
    `,
    );
    const shadow = 'apps/web/src/dev/tools.css';
    const capture = 'apps/web/src/recorder.css';
    await put(directory, shadow, ':host, :host::backdrop { pointer-events: none; }');
    await put(directory, capture, 'html, body { overflow: hidden; } #capture { opacity: 0; }');
    const pass = check(directory);
    expect(pass.status, pass.stderr).toBe(0);
    await put(directory, shadow, ':host, .panel { background: white; }');
    await put(directory, capture, '#capture .panel { padding: 1rem; }');
    await put(
      directory,
      'apps/web/src/styles/panel.css',
      `
      @layer components { .panel { --gap: 2px; @media (min-width: 20rem) { gap: var(--gap); } } }
      @utility feature-header { padding: 1rem; }
    `,
    );
    const fail = check(directory);
    expect(fail.status, fail.stderr).toBe(1);
    expect(JSON.parse(fail.stderr).cssBoundaryViolations).toMatchObject([
      { file: shadow, selector: '.panel' },
      { file: capture, selector: '#capture .panel' },
      { file: 'apps/web/src/styles/panel.css', selector: '.panel', properties: ['gap'] },
      { file: 'apps/web/src/styles/panel.css', selector: '@utility', properties: ['padding'] },
    ]);
  });

  it('allows @apply only on document defaults directly in the shared base layer', async () => {
    const directory = await fixture();
    const file = 'apps/web/src/styles/index.css';
    const defaults = `/* .panel { @apply grid; } */
      @layer base { html, body { @apply font-sans; } * { @apply border-border; } }
      :root { --example: '@apply'; }`;
    await put(directory, file, defaults);
    const pass = check(directory);
    expect(pass.status, pass.stderr).toBe(0);
    await put(
      directory,
      file,
      defaults +
        `
      @layer base { body, .panel { @apply bg-white; } }
      @layer components { body { @apply grid; } }
      @layer base { .panel { body { @apply grid; } } }`,
    );
    const fail = check(directory);
    expect(fail.status, fail.stderr).toBe(1);
    expect(JSON.parse(fail.stderr).cssBoundaryViolations).toMatchObject(
      [4, 5, 6].map((line) => ({ file, line })),
    );
  });

  it('checks the remaining documents without requiring AGENTS.md or design-system', async () => {
    const directory = await fixture(compliantSource, '', false);
    const result = check(directory);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      documentationFiles: 2,
      checkedLinks: 2,
      brokenLinks: [],
    });
    await put(directory, 'docs/Usage.md', '[Design](../design-system/MASTER.md)\n');
    const fail = check(directory);
    expect(fail.status, fail.stderr).toBe(1);
    expect(JSON.parse(fail.stderr).brokenLinks).toEqual([
      { file: join('docs', 'Usage.md'), target: '../design-system/MASTER.md' },
    ]);
  });

  it('checks links inside optional documents whenever they exist', async () => {
    const directory = await fixture();
    await put(directory, 'design-system/MASTER.md', '[Retired](retired.md)\n');
    await put(directory, 'AGENTS.md', '[Old API](old-api.md)\n');
    const result = check(directory);
    expect(result.status, result.stderr).toBe(1);
    expect(JSON.parse(result.stderr).brokenLinks).toEqual([
      { file: 'AGENTS.md', target: 'old-api.md' },
      { file: join('design-system', 'MASTER.md'), target: 'retired.md' },
    ]);
  });

  it('rejects stale documentation links without rewriting documentation', async () => {
    const directory = await fixture();
    const path = join(directory, 'README.md');
    const markdown = '[Old tokens](apps/web/src/styles/retired-tokens.css)\n';
    await writeFile(path, markdown);
    const result = check(directory);
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stderr).brokenLinks).toEqual([
      { file: 'README.md', target: 'apps/web/src/styles/retired-tokens.css' },
    ]);
    expect(await readFile(path, 'utf8')).toBe(markdown);
  });
});
