import { expect, test } from '@playwright/test';

test.use({ deviceScaleFactor: 1.25, viewport: { width: 1280, height: 850 } });

test('keeps standalone glass without compositing nested cards at fractional DPI', async ({
  page,
}) => {
  const fixture = new URL('./nested-card-material.fixture.tsx', import.meta.url).pathname;
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'import ' + JSON.stringify('/@fs' + fixture),
    }),
  );
  for (const mode of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: mode });
    const alpha = [];
    for (const opacity of [30, 80]) {
      await page.goto('/?mode=' + mode + '&opacity=' + opacity);
      await expect(page.locator('[data-overlay="portal"]')).toBeVisible();
      const { dpr, cards, overlays } = await page.evaluate(measure, [
        'outer',
        'single',
        'child',
        'wrapped',
        'deep',
      ]);
      expect(dpr).toBe(1.25);
      const fill = cards[0]!.fill;
      expect(fill[3]).toBeGreaterThan(0);
      alpha.push(fill[3]!);
      for (const card of cards) {
        if (card.name === 'outer' || card.name === 'single')
          expect(glass(card.filter), card.name).toBe(true);
        else expect(card.filter, card.name).toBe('none');
        expect(card.fill, card.name).toEqual(fill);
        expect(card.contentOpacity, card.name).toBe(1);
        expect(card.visible, card.name).toBe(true);
      }
      for (const overlay of overlays) expect(glass(overlay)).toBe(true);
    }
    expect(alpha[0]).toBeLessThan(alpha[1]!);
  }
});

function glass(filter: string) {
  const blur = filter.match(/\bblur\(([\d.]+)px\)/);
  const saturation = filter.match(/\bsaturate\(([\d.]+)(%?)\)/);
  return Boolean(
    blur &&
    Number(blur[1]) > 0 &&
    saturation &&
    Number(saturation[1]) / (saturation[2] ? 100 : 1) !== 1,
  );
}

function measure(names: string[]) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const paint = (color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
  };
  const pixel = () => Array.from(ctx.getImageData(0, 0, 1, 1).data);
  const cards = [];
  for (const name of names) {
    const card = document.querySelector(`[data-case="${name}"]`)!;
    const label = card.querySelector(`[data-label="${name}"]`)!;
    const style = getComputedStyle(card);
    ctx.clearRect(0, 0, 1, 1);
    paint(style.backgroundColor);
    const fill = pixel();
    const ancestors = [];
    for (let node: Element | null = label; node; node = node.parentElement)
      ancestors.push(getComputedStyle(node));
    const contentOpacity = ancestors.reduce((product, item) => product * Number(item.opacity), 1);
    paint(document.documentElement.dataset.mode === 'dark' ? 'black' : 'white');
    for (const item of ancestors.reverse()) paint(item.backgroundColor);
    const behind = pixel();
    paint(getComputedStyle(label).webkitTextFillColor);
    const distinct = pixel().some((channel, i) => channel !== behind[i]);
    const range = document.createRange();
    range.selectNodeContents(label);
    const rect = range.getBoundingClientRect();
    let left = Math.max(rect.left, 0);
    let top = Math.max(rect.top, 0);
    let right = Math.min(rect.right, innerWidth);
    let bottom = Math.min(rect.bottom, innerHeight);
    for (let node = label.parentElement; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      const box = node.getBoundingClientRect();
      if (style.overflowX !== 'visible') {
        left = Math.max(left, box.left + node.clientLeft);
        right = Math.min(right, box.left + node.clientLeft + node.clientWidth);
      }
      if (style.overflowY !== 'visible') {
        top = Math.max(top, box.top + node.clientTop);
        bottom = Math.min(bottom, box.top + node.clientTop + node.clientHeight);
      }
    }
    const visible =
      distinct &&
      !!label.textContent?.trim() &&
      right > left &&
      bottom > top &&
      label.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    cards.push({ name, filter: style.backdropFilter, fill, contentOpacity, visible });
  }
  const overlays = ['nested', 'portal'].map(
    (name) =>
      getComputedStyle(document.querySelector('[data-overlay=' + name + ']')!).backdropFilter,
  );
  return { dpr: window.devicePixelRatio, cards, overlays };
}
