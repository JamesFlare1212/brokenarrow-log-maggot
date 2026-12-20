'@vitest-environment jsdom';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { build } from '../package.json';
import { translate } from '../apps/web/src/hooks/useI18n';

it('keeps the localized brand, startup page and Windows product names in sync', () => {
  const zh = translate('zh', 'brand');
  expect(zh).toBe('断箭蛐工具');
  expect(translate('en', 'brand')).toBe('BARadar');
  const page = new DOMParser().parseFromString(
    readFileSync('apps/web/index.html', 'utf8'),
    'text/html',
  );
  expect(page.title).toBe(zh);
  expect(build.productName).toBe(zh);
  expect(build.nsis.shortcutName).toBe(zh);
});
