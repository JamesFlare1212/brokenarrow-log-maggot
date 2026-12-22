import { expect, test, type Page } from '@playwright/test';
import { expectSettingsContentEdge, expectSettingsFrame } from './corner-geometry';

async function checkNavigationFrame(page: Page) {
  await page.route('**/__fixtures/rpc', async (route) => {
    if (route.request().postDataJSON().method !== 'app.bootstrap') return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    json.value.config.lang = 'zh';
    await route.fulfill({ response, json });
  });
  await page.goto('/#settings/navigation');
  const dialog = page.locator('.settings-page');
  await expectSettingsFrame(dialog, 768);
  const panel = dialog.getByRole('tabpanel');
  await expect(panel.locator('.panel-order-row').last()).toBeInViewport({ ratio: 1 });
  const cards = panel.locator('[data-slot=card]');
  await expect(cards).toHaveCount(2);
  for (const card of await cards.all()) {
    await expect(card).toHaveCSS('border-radius', '36px');
    await expect(card).toHaveCSS('corner-shape', 'superellipse(2)');
  }
  const frame = (await dialog.boundingBox())!;
  const tab = (await dialog.getByRole('tab').first().boundingBox())!;
  expect(tab.x - frame.x).toBeCloseTo(12, 1);
  await page.setViewportSize({ width: 768, height: 568 });
  await panel.evaluate((body) => {
    body.scrollTop = body.scrollHeight;
  });
  await expectSettingsContentEdge(cards.last(), 'right');
  await page.setViewportSize({ width: 768, height: 720 });
  const box = await cards.first().boundingBox();
  await dialog.locator('#settings-tab-appearance').click();
  const scrolled = dialog.getByRole('tabpanel');
  await expect(scrolled.locator('.appearance-settings')).toBeVisible();
  expect(await scrolled.evaluate((body) => body.scrollHeight > body.clientHeight)).toBe(true);
  expect(await scrolled.locator('.appearance-settings').boundingBox()).toMatchObject({
    x: box!.x,
    width: box!.width,
  });
  await dialog.locator('#settings-tab-connection').click();
  const folders = dialog.getByRole('tabpanel').locator('[data-slot=card]').first();
  await expect(folders).toBeVisible();
  expect(await folders.boundingBox()).toMatchObject({ x: box!.x, width: box!.width });
  await expectSettingsFrame(dialog, 768);
}

test('settings keep one continuous frame and the full navigation order at 768px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 720 });
  await checkNavigationFrame(page);
});

for (const scale of [1.5, 1.75]) {
  test(
    'navigation order stays concentric at native ' + scale + 'x',
    async ({ playwright, baseURL }) => {
      const browser = await playwright.chromium.launch({
        channel: process.env.BA_BROWSER_CHANNEL || undefined,
        args: ['--force-device-scale-factor=' + scale, '--window-size=768,720'],
      });
      try {
        const page = await browser.newPage({ baseURL, viewport: null, reducedMotion: 'reduce' });
        expect(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio])).toEqual([
          768,
          720,
          scale,
        ]);
        await checkNavigationFrame(page);
      } finally {
        await browser.close();
      }
    },
  );
}

for (const [width, height] of [
  [980, 456],
  [667, 375],
] as const) {
  test(`scrolled settings navigation preserves its corners and keyboard focus at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/#settings/about');
    const dialog = page.locator('.settings-page');
    const narrow = width < 768;
    if (narrow) await dialog.locator('button[aria-controls=settings-sidebar]').click();
    const last = dialog.getByRole('tab').last();
    await expect(last).toBeInViewport({ ratio: 1 });
    await dialog.getByRole('searchbox').press('Tab');
    await expect(last).toBeFocused();
    for (const key of ['Home', 'End']) {
      await page.keyboard.press(key);
      const focused = key === 'Home' ? dialog.getByRole('tab').first() : last;
      await expect(focused).toBeFocused();
      await expect
        .poll(() =>
          focused.evaluate((tab) => {
            const frame = tab.closest('[role=tablist]')!.parentElement!.getBoundingClientRect();
            const box = tab.getBoundingClientRect();
            return Math.min(
              box.left - frame.left,
              frame.right - box.right,
              box.top - frame.top,
              frame.bottom - box.bottom,
            );
          }),
        )
        .toBeGreaterThanOrEqual(3);
    }
    await expect(dialog).toHaveCSS('border-radius', narrow ? '52px' : '56px');
    await expect(last).toHaveCSS('corner-shape', 'superellipse(2)');
    const frame = (await dialog.boundingBox())!;
    const item = (await last.boundingBox())!;
    expect(item.x - frame.x).toBeCloseTo(12, 1);
    expect(frame.y + frame.height - item.y - item.height).toBeCloseTo(12, 0);
    if (narrow) expect(frame.x + frame.width - item.x - item.width).toBeCloseTo(12, 1);
  });
}
