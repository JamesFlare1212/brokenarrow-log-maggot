import { expect, test } from '@playwright/test';
import { recordingsRetired } from './recording-lifecycle';

test('debugs a recorded timeline, switches to an empty archive, and records a simulated clip', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const reportIds = new Set<string>();
  page.on('response', (r) => {
    if (!r.url().endsWith('/__fixtures/rpc')) return;
    if (!r.ok()) errors.push(`${r.status()}: ${r.request().postData()}`);
    else {
      const { method, input } = r.request().postDataJSON();
      if (method === 'players.report') reportIds.add(input.id);
    }
  });
  const tools = page.getByRole('button', { name: '开发工具', exact: true });
  const selectScene = async (name: string) => {
    await tools.click();
    const mode = page.getByRole('button', { name, exact: true });
    await mode.click();
    await expect(mode).toHaveAttribute('aria-pressed', 'true');
    return mode;
  };
  const closeTools = async () => {
    await page.keyboard.press('Escape');
    await expect(tools).toHaveAttribute('aria-expanded', 'false');
    await expect(tools).toBeFocused();
  };
  await page.goto('/#archive/match/10006426');
  const detail = page.locator('.match-detail-page');
  const heading = detail.getByRole('heading', { name: 'Baltiisk', exact: true });
  await expect(heading).toBeFocused();
  const demo = await selectScene('状态模拟');
  await expect(heading).toBeVisible();
  await expect(demo).toBeFocused();
  expect(reportIds.size).toBe(10);
  const timeline = detail.getByRole('tab', { name: '时间线', exact: true });
  await timeline.click();
  await expect(tools).toHaveAttribute('aria-expanded', 'false');
  await expect(timeline).toBeFocused();
  await expect(detail.getByTestId('moment')).toHaveCount(17);
  await selectScene('空数据');
  await expect(page).toHaveURL(/#archive$/);
  await expect(detail).toHaveCount(0);
  await closeTools();
  await selectScene('状态模拟');
  await closeTools();
  if (recordingsRetired) {
    await expect(page.getByRole('button', { name: '对局录像', exact: true })).toHaveCount(0);
    await tools.click();
    await expect(page.getByLabel('录制状态', { exact: true })).toHaveCount(0);
    await closeTools();
  } else {
    await page.getByRole('button', { name: '对局录像', exact: true }).click();
    await tools.click();
    const recording = page.getByLabel('录制状态', { exact: true });
    await recording.press('Enter');
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(recording).toBeFocused();
    await recording.press('Enter');
    await expect(page.getByRole('option', { name: '空闲' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: '录制中（模拟）' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.recording-preview img')).toBeVisible();
    await closeTools();
    await page.getByRole('button', { name: '录像设置', exact: true }).click();
    const settings = page.getByRole('dialog', { name: '录像设置' });
    await expect(settings.getByRole('textbox', { name: '保存目录' })).toBeDisabled();
    await expect(settings.getByRole('switch', { name: '更换目录时迁移已有录像' })).toBeDisabled();
    await expect(settings.getByRole('button', { name: '选择' })).toBeDisabled();
    await expect(settings.getByText('请等本次录像保存完成后再更换目录。')).toBeVisible();
    await page.keyboard.press('Escape');
    await tools.click();
    await recording.click();
    await page.getByRole('option', { name: '空闲' }).click();
    await page.keyboard.press('Escape');
    const play = page.locator('.replay-play').first();
    await expect(play).toHaveAccessibleName(/River/);
    await play.click();
    const video = page.locator('video');
    await expect(video).toHaveAttribute('src', /^blob:/);
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
      .toBeGreaterThan(1);
    await page.keyboard.press('Escape');
  }
  await selectScene('仓库样本');
  await closeTools();
  await expect(page.locator('.replay-play')).toHaveCount(0);
  expect(errors).toEqual([]);
});
