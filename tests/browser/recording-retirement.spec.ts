import { expect, test } from '@playwright/test';

for (const [lang, width, notice, settings] of [
  ['zh', 390, '对局录像将于 v4.10.0 退役', '录像设置'],
  ['en', 1280, 'Match recording will be retired in v4.10.0', 'Recording settings'],
] as const) {
  test(`shows the recording retirement date before recording is enabled (${lang})`, async ({
    page,
  }, info) => {
    let version = '4.9.12';
    await page.setViewportSize({ width, height: 800 });
    await page.route('**/__fixtures/rpc', async (route) => {
      if (route.request().postDataJSON().method !== 'app.bootstrap') return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      body.value.config.lang = lang;
      body.value.version.current = version;
      return route.fulfill({ response, json: body });
    });
    await page.goto('/#replays');
    const warning = page.getByRole('note', { name: notice });
    await expect(warning).toBeInViewport();
    await expect(warning).toContainText(lang === 'zh' ? '不会删除' : 'will not be deleted');
    expect(await warning.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('recordings.png') });
    await page.getByRole('button', { name: settings, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: settings });
    await expect(dialog.getByRole('note', { name: notice })).toBeInViewport();
    await expect(
      dialog.getByRole('switch', { name: lang === 'zh' ? '自动录制' : 'Auto-record' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await page.goto('/#settings/recording');
    await expect(
      page.getByRole('tabpanel', { name: settings }).getByRole('note', { name: notice }),
    ).toBeInViewport();
    await page.keyboard.press('/');
    const search = page.getByRole('dialog').getByRole('searchbox');
    await search.fill(lang === 'zh' ? '迁移' : 'move existing');
    await search.press('Enter');
    await expect(page.locator('#rec-migrate')).toBeInViewport();
    await expect(
      page.locator('#rec-migrate:focus, [data-slot=field]:focus:has(#rec-migrate)'),
    ).toHaveCount(1);
    version = '4.10.0';
    await page.reload();
    const files = page.getByRole('tabpanel', {
      name: lang === 'zh' ? '本地录像文件' : 'Saved recording files',
    });
    await expect(files.getByRole('note')).toContainText(
      lang === 'zh' ? '已于 v4.10.0 退役' : 'was retired in v4.10.0',
    );
    await expect(files.getByRole('switch')).toHaveCount(0);
    await page.goto('/#current');
    const tools = page.getByRole('button', {
      name: lang === 'zh' ? '开发工具' : 'Dev tools',
      exact: true,
    });
    const panel = page.getByRole('dialog', { name: lang === 'zh' ? '开发工具' : 'Dev tools' });
    const scenes =
      lang === 'zh'
        ? [
            ['仓库样本', '对局与玩家样本'],
            ['空数据', '所有列表从空状态开始'],
            ['状态模拟', '预览组队大厅'],
          ]
        : [
            ['Fixtures', 'match and player fixtures'],
            ['Empty', 'All lists start empty'],
            ['Simulation', 'Preview the party lobby'],
          ];
    for (const [scene, hint] of scenes) {
      await tools.click();
      const button = panel.getByRole('button', { name: scene, exact: true });
      if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
      await expect(panel.getByRole('status')).toContainText(hint!);
      await expect(panel.getByRole('status')).not.toContainText(/recording|录制|录像/i);
      await expect(panel.getByRole('combobox')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
    }
  });
}
