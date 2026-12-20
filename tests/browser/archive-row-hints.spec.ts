import { expect, test } from '@playwright/test';
import { showRecordedMatches } from './recorded-matches';

test('shared archive hints follow the active rating and row actions without stealing focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await showRecordedMatches(page, ['9485454', '9485138']);
  await page.goto('/#archive');
  const ratings = page.locator('.archive-grid strong[tabindex]');
  const tooltip = page.getByRole('tooltip');
  const first = ratings.first();
  const second = ratings.nth(1);
  await first.hover();
  await expect(tooltip).toHaveText('ELO');
  await second.hover();
  await expect
    .poll(async () => {
      const hint = await tooltip.boundingBox(),
        target = await second.boundingBox();
      return (
        hint &&
        target &&
        Math.abs(hint.x + hint.width / 2 - target.x - target.width / 2) < 3 &&
        hint.y < target.y &&
        target.y - hint.y - hint.height < 18
      );
    })
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(tooltip).toHaveCount(0);
  await page.getByRole('button', { name: '列表视图' }).click();
  const rows = page.locator('.archive-table tbody tr');
  const a = rows.nth(0).locator('[data-menu-trigger]'),
    b = rows.nth(1).locator('[data-menu-trigger]');
  await a.hover();
  await expect(tooltip).toHaveText((await a.getAttribute('aria-label'))!);
  await b.focus();
  await b.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(b).toBeFocused();
  await expect(tooltip).toHaveText((await b.getAttribute('aria-label'))!);
  await b.press('Enter');
  const item = page.getByRole('menuitem', { name: '查看详情' });
  await expect(item).toBeVisible();
  const id = await b.getAttribute('data-match-open');
  await item.click();
  await expect(page).toHaveURL(new RegExp(`#archive/match/${id}$`));
  await page.locator('a[href="#archive"]').click();
  await expect(b).toBeFocused();
});
