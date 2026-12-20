import { expect, test } from '@playwright/test';
import { showRecordedMatches } from './recorded-matches';

test('returns to the live roster after its only previous match is deleted', async ({ page }) => {
  await showRecordedMatches(page, ['9485454', '9485138']);
  await page.goto('/#radar');
  await page.getByRole('button', { name: '开发工具', exact: true }).click();
  const demo = page.getByRole('button', { name: '状态模拟', exact: true });
  await demo.click();
  await expect(demo).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  const radar = page.locator('.page-radar');
  await expect(radar.locator('.match-id')).toHaveText('#9485454');
  const previous = radar.getByRole('button', { name: '上一局', exact: true });
  await previous.click();
  await expect(radar.locator('.match-id')).toHaveText('#9485138');
  const nav = page.getByRole('navigation', { name: '工作空间' });
  await nav.getByRole('button', { name: '对局档案', exact: true }).click();
  await page.getByRole('button', { name: '列表视图', exact: true }).click();
  const actions = page.getByRole('group', { name: '操作: #9485138' });
  await actions.getByRole('button', { name: /更多操作/ }).click();
  await page.getByRole('menuitem', { name: '删除', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '删除', exact: true }).click();
  await expect(actions).toHaveCount(0);
  await nav.getByRole('button', { name: '蛐雷达', exact: true }).click();
  await expect(radar.locator('.player-card')).toHaveCount(0);
  const back = radar.getByRole('button', { name: '返回当前局', pressed: true });
  await expect(back).toBeEnabled();
  await back.press('Enter');
  await expect(radar.locator('.match-id')).toHaveText('#9485454');
  await expect(radar.locator('.player-card')).toHaveCount(10);
  await expect(previous).toBeDisabled();
});

for (const width of [1120, 390]) {
  test(`empty data preserves the overview radar layout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/#current');
    const card = page.locator('.session-card');
    const prompt = card.getByText('等待游戏日志', { exact: true });
    const previous = card.getByRole('button', { name: '上一局' });
    await expect(previous).toBeEnabled();
    const actions = card.locator('.session-actions button');
    await expect(actions).toHaveCount(2);
    for (const action of await actions.all()) {
      await expect(action).toHaveCSS('corner-shape', 'superellipse(2)');
      await expect(action).toHaveCSS('border-radius', '18px');
    }
    await expect(card).toHaveCSS('corner-shape', 'superellipse(2)');
    await expect(card).toHaveCSS('border-radius', '36px');
    await expect(prompt).toBeVisible();
    const sample = (await card.boundingBox())!;
    const promptOffset = (await prompt.boundingBox())!.y - sample.y;
    await page.getByRole('button', { name: '开发工具', exact: true }).click();
    await page.getByRole('button', { name: '空数据', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(previous).toBeDisabled();
    await expect(prompt).toBeVisible();
    await expect.poll(async () => (await card.boundingBox())!.height).toBeCloseTo(sample.height, 1);
    expect((await prompt.boundingBox())!.y - (await card.boundingBox())!.y).toBeCloseTo(
      promptOffset,
      1,
    );
  });
}
