import { expect, test } from '@playwright/test';

for (const width of [1200, 390]) {
  test(`overview and empty state icons follow their surrounding UI at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/#current');
    const title = page.locator('.recent-card [data-slot="card-title"]');
    const glyph = title.locator('svg');
    await expect(glyph).toBeVisible();
    await expect(glyph).toHaveCSS(
      'width',
      await title.evaluate((el) => getComputedStyle(el).fontSize),
    );
    const compact = page.locator('.quick-tools button[data-size="icon-sm"]').first();
    await expect(compact.locator('svg')).toHaveCSS('width', '14px');
    expect((await compact.boundingBox())!.width).toBeGreaterThan(24);
    for (const [route, selector] of [
      ['current', '.dashboard'],
      ['radar', '.page-radar'],
      ['players', '.player-report-placeholder'],
    ]) {
      await page.goto('/#' + route);
      const media = page.locator(selector + ' [data-slot="empty-icon"]').first();
      await expect(media).toHaveCSS('width', '48px');
      await expect(media).toHaveCSS('height', '48px');
      await expect(media).toHaveCSS('border-radius', '24px');
      await expect(media).toHaveCSS('corner-shape', 'superellipse(2)');
      await expect(media.locator('svg')).toHaveCSS('width', '20px');
    }
    await page.goto('/#bans');
    await page.locator('.bans-panel [type=search]').fill('no-player-matches-this-filter');
    const small = page.locator('.bans-panel [data-slot="empty-icon"]');
    await expect(small).toHaveCSS('width', '32px');
    await expect(small).toHaveCSS('border-radius', '16px');
    await expect(small).toHaveCSS('corner-shape', 'superellipse(2)');
  });
}
