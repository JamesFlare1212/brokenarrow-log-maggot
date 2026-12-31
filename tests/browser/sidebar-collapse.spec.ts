import { expect, test } from '@playwright/test';

test('workspace leaves no desktop gutter after sidebar collapse', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('/#current');
  const toggle = page.locator('button[aria-controls="workspace-sidebar"][aria-expanded]');
  const inset = toggle.locator('xpath=ancestor::main[1]');
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await expect.poll(async () => (await inset.boundingBox())?.x).toBeGreaterThan(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(async () => (await inset.boundingBox())?.x).toBe(0);
  await expect.poll(async () => (await inset.boundingBox())?.width).toBe(1200);
});

test('settings navigation is independent, searchable and restores focus to its opener', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/#players');
  const toggle = page.locator('button[aria-controls="workspace-sidebar"][aria-expanded]');
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  const opener = page.locator('.settings-button');
  await opener.click();
  const dialog = page.getByRole('dialog', { name: '设置' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('.workspace')).toBeVisible();
  const tabs = dialog.getByRole('tablist');
  await expect(tabs.getByRole('tab', { selected: true })).toHaveText('常规');
  await expect(tabs.getByRole('tab').first()).toHaveCSS('height', '36px');
  await page.keyboard.press('/');
  const search = dialog.getByRole('searchbox');
  await expect(search).toBeFocused();
  const consent = dialog.locator('#setting-analyticsEnabled');
  const original = await consent.getAttribute('aria-checked');
  await search.fill('统计与隐私详情');
  await search.press('Enter');
  const details = dialog.getByRole('button', { name: '统计与隐私详情' });
  await expect(details).toBeFocused();
  await expect(details).toHaveAttribute('aria-expanded', 'true');
  await expect(consent).toHaveAttribute('aria-checked', original!);
  await search.fill('透明度');
  await search.press('Enter');
  await expect(dialog.getByRole('slider', { name: '玻璃不透明度' })).toBeFocused();
  await search.fill('删除');
  await search.press('Enter');
  await expect(dialog.getByRole('heading', { name: '已识别的账号' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/#players$/);
  await expect(opener).toBeFocused();
});

test('narrow settings allow switching category and clearing a query before dismissing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#settings/appearance');
  const dialog = page.getByRole('dialog', { name: '设置' });
  await dialog.getByRole('button', { name: '设置分类' }).click();
  await expect(dialog.getByRole('tab').first()).toHaveCSS('height', '44px');
  const search = dialog.getByRole('searchbox');
  await search.fill('无匹配');
  await expect(dialog.getByText('没有匹配的设置')).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await dialog.getByRole('tab', { name: '导航' }).click();
  await expect(dialog.getByRole('tabpanel', { name: '导航' })).toBeVisible();
  await expect(dialog.getByRole('tablist')).toBeHidden();
  await page.mouse.click(3, 200);
  await expect(dialog).toBeHidden();
});
test('expanded navigation never paints hints over the dashboard after pointer travel', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1188, height: 1310 });
  await page.goto('/#current');
  const toggle = page.locator('button[aria-controls="workspace-sidebar"][aria-expanded]');
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  const sidebar = page.locator('#workspace-sidebar');
  const navigation = sidebar.locator('.nav-item');
  await expect(navigation.first()).toBeVisible();
  await page.clock.install();
  for (const item of await navigation.all()) {
    await item.hover();
    await page.clock.runFor(500);
    await expect(page.locator('[data-slot=tooltip-content]:visible')).toHaveCount(0);
  }
  const rail = sidebar.locator('[data-sidebar=rail]');
  await rail.hover();
  await page.clock.runFor(500);
  await expect(page.getByRole('tooltip')).toHaveText('拖动调整侧边栏宽度');
  await navigation.first().hover();
  await page.clock.runFor(500);
  await expect(page.locator('[data-slot=tooltip-content]:visible')).toHaveCount(0);
  await page.mouse.move(0, 0);
  await expect(page.locator('[data-slot=tooltip-content]:visible')).toHaveCount(0);
  await navigation.nth(1).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(navigation.first()).toBeFocused();
  await page.clock.runFor(500);
  await expect(page.locator('[data-slot=tooltip-content]:visible')).toHaveCount(0);
});

test('mobile navigation takes focus and returns it to the opener after Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#current');
  const opener = page.locator('button[aria-controls="workspace-sidebar"][aria-expanded]');
  await opener.click();
  const sidebar = page.getByRole('dialog').filter({ has: page.locator('[data-sidebar="close"]') });
  await expect(sidebar.locator('[data-sidebar="close"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sidebar).toBeHidden();
  await expect(opener).toBeFocused();
});
