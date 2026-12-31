import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { build, version } from '../package.json';

const path = `docs/releases/v${version}.md`;

it(`${path} contains the completed release sections in publication order`, () => {
  const notes = readFileSync(path, 'utf8');
  const sections = notes
    .replace(/<!--.*?-->/gs, '')
    .split(/^##[ \t]+/m)
    .slice(1)
    .map((section) => section.trim().split(/\r?\n/));
  expect(sections.map(([heading]) => heading)).toEqual(['Changes', 'Downloads', 'Validation']);
  for (const [heading, ...body] of sections) {
    expect(body.join('\n'), heading).toMatch(/^[-*] \S/m);
  }
  expect(notes).not.toMatch(
    /<Describe\b[^>]*>|<[A-Z][A-Z_0-9-]*>|\b(?:TBD|TODO|FIXME|[xX]\.[yY]\.[zZ])\b/,
  );

  const artifactName = (template: string) =>
    template.replace('${version}', version).replace('${arch}', 'x64').replace('${ext}', 'exe');
  const installer = artifactName(build.nsis.artifactName);
  const downloads = sections[1]!.slice(1).join('\n');
  const names = (downloads.match(/[\w.+-]+/g) ?? [])
    .map((word) => word.replace(/\.+$/, ''))
    .filter((word) => /.+\.(?:exe|ya?ml|blockmap)\b/i.test(word));
  expect(new Set(names)).toEqual(
    new Set([
      installer,
      artifactName(build.portable.artifactName),
      'latest.yml',
      `${installer}.blockmap`,
    ]),
  );
});
