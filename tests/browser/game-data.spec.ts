import { expect, test } from '@playwright/test';

test('flags are independent of ban history and explicit zero is a successful lookup', async ({
  page,
}) => {
  await page.goto('/#bans');
  const tabs = page.getByRole('tablist', { name: '封禁追踪' });
  const flags = tabs.getByRole('tab', { name: '社区标记' });
  const bans = tabs.getByRole('tab', { name: '封禁记录' });
  const metOnly = page.getByRole('switch', { name: '只看相遇' });
  await expect(metOnly).not.toBeChecked();
  await bans.press('End');
  await expect(flags).toBeFocused();
  await expect(flags).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: '社区标记' })).toBeVisible();
  const marks = page.getByRole('region', { name: '社区标记' });
  const flagged = marks.getByRole('row').filter({ hasText: '#31462' });
  await expect(flagged).toContainText('1 次');
  await expect(flagged).toContainText('未见封禁记录');
  await expect(flagged).not.toContainText('已被封禁');
  const both = marks.getByRole('row').filter({ hasText: '#432943' });
  await expect(both).toContainText('2 次');
  await expect(both).toContainText('已被封禁');
  await metOnly.click();
  await expect(flagged).toBeVisible();
  await expect(both).toHaveCount(0);
  await bans.click();
  await expect(metOnly).toBeChecked();
  await expect(page.getByRole('tabpanel').getByText('#432943')).toHaveCount(0);
  await flags.click();
  await expect(flagged).toBeVisible();
  await expect(both).toHaveCount(0);
  const input = page.getByRole('searchbox', { name: '筛选玩家或输入游戏 ID' });
  await input.fill('432943');
  await expect(marks.getByText('没有匹配的相遇记录')).toBeVisible();
  await metOnly.press('Space');
  await expect(both).toBeVisible();
  await expect(input).toHaveValue('432943');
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
