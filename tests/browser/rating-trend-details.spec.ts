import { expect, test } from '@playwright/test';
import { openRadarProfile } from './recorded-matches';

for (const width of [1200, 390]) {
  test(`keyboard users can read the same match as the ELO tooltip at ${width}px`, async ({
    page,
  }) => {
    const dialog = await openRadarProfile(page, '9485138', '75402', 'JamesFlare');
    await page.setViewportSize({ width, height: 800 });
    const trend = dialog.getByRole('region', { name: 'ELO 趋势', exact: true });
    const chart = trend.getByRole('img');
    const toggle = trend.getByRole('button', { name: /逐场 ELO 明细/ });
    await expect(chart).toBeVisible();
    await expect(trend.getByRole('table')).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const box = (await chart.boundingBox())!;
    await chart.hover({ position: { x: box.width * 0.45, y: box.height / 2 } });
    const tooltip = trend.locator('[data-slot=chart-tooltip-content]');
    await expect(tooltip).toBeVisible();
    const [match, time, , rating, , change] = (await tooltip.innerText()).split('\n');
    expect(match).toMatch(/^第 \d+ 场 · #\d+$/);
    await page.mouse.move(0, 0);
    await toggle.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(trend.locator(':focus')).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Enter');
    const viewport = trend.getByRole('region', { name: '逐场 ELO 明细' });
    const table = viewport.getByRole('table', { name: '逐场 ELO 明细' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(table.getByRole('rowheader')).toHaveCount(30);
    const row = table
      .getByRole('row')
      .filter({ has: page.getByRole('rowheader', { name: match, exact: true }) });
    await expect(row.getByRole('cell')).toHaveText([rating!, change!, time!]);
    await expect(table.getByRole('columnheader')).toHaveText([
      '对局 ID',
      '赛后 ELO',
      'ELO 变化',
      '时间',
    ]);
    await page.keyboard.press('Tab');
    await expect(viewport).toBeFocused();
    await page.keyboard.press('End');
    await expect(table.getByRole('rowheader').last()).toBeInViewport();
    await page.keyboard.press('Tab');
    await expect(trend.locator(':focus')).toHaveCount(0);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Space');
    await expect(chart).toBeVisible();
    await expect(table).toHaveCount(0);
    await expect(toggle).toBeFocused();
  });
}
