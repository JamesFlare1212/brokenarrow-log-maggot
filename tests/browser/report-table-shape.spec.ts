import { expect, test } from '@playwright/test';
import { openRadarProfile } from './recorded-matches';

test('radar player statistics scroll inside the rounded report frame', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  const dialog = await openRadarProfile(page, '9485454', '75402', 'JamesFlare');
  const frame = dialog.locator('.report-match-table');
  const result = frame.getByRole('row').getByRole('button', { name: '#9216783', exact: true });
  await expect(result).toBeVisible();
  await expect(frame).toHaveCSS('border-radius', '36px');
  await expect(frame).toHaveCSS('corner-shape', 'superellipse(2)');
  const firstColumn = [frame.locator('thead th').first(), frame.locator('tbody td').first()];
  for (const cell of firstColumn) await expect(cell).toHaveCSS('padding-inline-start', '20px');
  await page.setViewportSize({ width: 390, height: 720 });
  for (const cell of firstColumn) await expect(cell).toHaveCSS('padding-inline-start', '16px');
  await frame.focus();
  await frame.press('ArrowRight');
  await expect.poll(() => frame.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});
