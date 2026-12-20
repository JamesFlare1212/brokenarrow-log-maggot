import { expect, test } from '@playwright/test';

test('flags are independent of ban history and explicit zero is a successful lookup', async ({
  page,
}) => {
  await page.goto('/#bans');
  await page.getByRole('button', { name: '社区标记', exact: true }).click();
  const marks = page.getByRole('region', { name: '社区标记' });
  const flagged = marks.getByRole('row').filter({ hasText: '#31462' });
  await expect(flagged).toContainText('1 次');
  await expect(flagged).toContainText('未见封禁记录');
  await expect(flagged).not.toContainText('已被封禁');
  const both = marks.getByRole('row').filter({ hasText: '#432943' });
  await expect(both).toContainText('2 次');
  await expect(both).toContainText('已被封禁');
  const input = page.getByRole('searchbox', { name: '筛选玩家或输入游戏 ID' });
  await input.fill('8863');
  await input.press('Enter');
  await expect(marks.getByRole('row').filter({ hasText: '#8863' })).toContainText('0 次');
  await input.fill('888888888888');
  await expect(page.getByRole('button', { name: '查询标记' })).toBeEnabled();
  await input.press('Enter');
  await expect(page.getByText(/失败 1 人/)).toBeVisible();
  await expect(marks).not.toContainText('0 次');
});

test('global data, official lookup and recorded statistics work offline', async ({ page }) => {
  await page.goto('/#players');
  await page.getByRole('button', { name: '全服统计' }).click();
  const dialog = page.getByRole('dialog', { name: '全服统计' });
  await expect(dialog.getByRole('tab', { name: 'ELO 排行' })).toBeVisible();
  for (const [tab, sample] of [
    ['地图', 'Baltiisk'],
    ['专精', 'USMC'],
    ['阵营', 'Russia × USA'],
  ] as const) {
    await dialog.getByRole('tab', { name: tab, exact: true }).click();
    await expect(dialog).toContainText(sample);
  }
  await page.keyboard.press('Escape');
  const input = page.locator('#player-search');
  await input.fill('8863');
  await input.press('Enter');
  await page.locator('[data-player-select="8863"]').first().click();
  const stats = page.getByRole('region', { name: '官方统计' });
  await expect(stats).toContainText('790');
  await expect(stats).toContainText('349');
});
