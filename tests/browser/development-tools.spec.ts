import { expect, test } from '@playwright/test';

test('replays the latest lobby, automatic lookups and report retries in an isolated profile', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1333, height: 850 });
  await page.goto('/#archive/match/10205642');
  const tools = page.getByRole('button', { name: '开发工具', exact: true });
  const panel = page.locator('.development-tools-panel');
  const action = (name: string) => panel.getByRole('button', { name, exact: true }).click();
  await expect(page.locator('.match-detail-page')).toContainText('NuclearLenin');
  await tools.click();
  await action('实战复演');
  await expect(panel).toContainText('#10267773');
  await expect(page).toHaveURL(/#radar$/);
  await action('开始对局');
  await expect(
    page.locator('.session-layout .player-rating strong').filter({ hasText: /\d/ }),
  ).toHaveCount(10, { timeout: 15000 });
  await action('结束对局');
  await expect(page).toHaveURL(/#archive$/);
  const card = page.locator('.archive-card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('等待战报');
  await expect(card).toContainText('JamesFlare');
  await page.keyboard.press('Escape');
  await expect(card).toContainText('24:16', { timeout: 30000 });
  await expect(card).not.toContainText('等待战报');
  await card.locator('[data-match-open="10267773"]').first().click();
  await page.getByTestId('match-detail-views').getByRole('tab', { name: '时间线' }).click();
  await page.getByTestId('view-map').click();
  await expect(page.getByTestId('loss-map')).toBeVisible();
  await expect(page.getByTestId('map-terrain')).toBeVisible();
  await tools.click();
  await action('退出复演');
  await expect(page).toHaveURL(/#archive\/match\/10205642$/);
  await expect(page.locator('.match-detail-page')).toContainText('NuclearLenin');
});

test('pending report preview follows the open match and restores its timeline in place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1077, height: 900 });
  await page.goto('/#archive/match/10205196');
  const tools = page.getByRole('button', { name: '开发工具', exact: true });
  const panel = page.locator('.development-tools-panel');
  const toggle = panel.getByRole('switch', { name: '等待战报' });
  const detail = page.locator('.match-detail-page');
  const rating = detail.locator('.match-outcome');
  await expect(rating).toContainText('+5.52');
  await tools.click();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeFocused();
  await expect(panel).toContainText('#10205196');
  await expect(rating).toContainText('等待战报');
  await expect(detail.locator('.match-player-cell')).toHaveCount(10);
  await expect(detail).toContainText('JamesFlare');
  await expect(detail).not.toContainText('+5.52');
  await page.keyboard.press('Escape');
  const timeline = detail.getByRole('tab', { name: '时间线' });
  await timeline.click();
  await expect(detail).toContainText('等待官方回放');
  await tools.click();
  await toggle.click();
  await expect(timeline).toHaveAttribute('aria-selected', 'true');
  await expect(detail.getByTestId('replay-analysis')).toBeVisible();
  await expect(rating).toContainText('+5.52');
  await expect(page).toHaveURL(/#archive\/match\/10205196$/);
});

test('toggling expiry refreshes the selected player without leaving a live party', async ({
  page,
}) => {
  await page.goto('/#players');
  const tools = page.getByRole('button', { name: '开发工具', exact: true });
  await tools.click();
  const simulation = page.getByRole('button', { name: '状态模拟', exact: true });
  await simulation.click();
  await page.getByRole('button', { name: '3', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.locator('[data-player-select="75402"]').click();
  const report = page.locator('.player-report-panel');
  const identity = report.getByRole('heading', { name: 'JamesFlare #75402' });
  await expect(identity).toBeVisible();
  const stale = report.getByText(/缓存数据，可能已过期/);
  await expect(stale).toHaveCount(0);
  await tools.click();
  const expired = page.getByRole('switch', { name: '缓存过期' });
  await expired.click();
  await expect(stale).toBeVisible();
  await expired.click();
  await expect(identity).toBeVisible();
  await expect(stale).toHaveCount(0);
  await expect(page.getByRole('button', { name: '3', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('the open player dialog shows the selected expiry state even for a fresh report', async ({
  page,
}) => {
  let stale = true;
  await page.route('**/__fixtures/rpc', async (route) => {
    const { method } = route.request().postDataJSON();
    if (!['players.profile', 'players.report'].includes(method)) return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    if (method === 'players.report') body.value.stale = stale;
    else if (body.value.info) body.value.info.stale = stale;
    await route.fulfill({ response, json: body });
  });
  await page.goto('/#archive/match/9485138');
  await page
    .locator('.match-detail-page')
    .getByRole('button', { name: 'JamesFlare', exact: true })
    .click({ button: 'right', position: { x: 32, y: 14 } });
  await page.getByRole('menuitem', { name: '查看玩家资料' }).click();
  const dialog = page.locator('.profile-dialog');
  const warning = dialog.getByText(/缓存数据，可能已过期/);
  const refresh = dialog.getByRole('button', { name: '刷新', exact: true });
  await expect(refresh).toBeEnabled();
  await expect(warning).toHaveCount(0);
  const tools = page.locator('.development-tools-launcher [data-slot="popover-trigger"]');
  await tools.click();
  const expiry = page.locator('.development-tools-panel').getByRole('switch', { name: '缓存过期' });
  await expiry.click();
  await expect(warning).toBeVisible();
  await expiry.click();
  await expect(refresh).toBeEnabled();
  await expect(warning).toHaveCount(0);
  stale = false;
  await expiry.click();
  await expect(warning).toBeVisible();
  await expiry.click();
  await expect(refresh).toBeEnabled();
  await expect(warning).toHaveCount(0);
  await expect(dialog).toBeVisible();
});

test('loading preview masks and restores a calculated Maggot Index in the open profile', async ({
  page,
}) => {
  let calculations = 0;
  page.on('request', (request) => {
    if (
      request.url().endsWith('/__fixtures/rpc') &&
      request.postDataJSON()?.method === 'players.maggot'
    )
      calculations++;
  });
  await page.goto('/#archive/match/9485138');
  await page
    .locator('.match-detail-page')
    .getByRole('button', { name: 'JamesFlare', exact: true })
    .click({ button: 'right', position: { x: 32, y: 14 } });
  await page.getByRole('menuitem', { name: '查看玩家资料' }).click();
  const card = page.locator('.profile-dialog .maggot-card');
  const score = card.locator('.maggot-score');
  await expect(score).toBeVisible();
  const initialScore = await score.innerText();
  const initialCalculations = calculations;
  const layout = () =>
    page
      .locator(
        '.profile-dialog .profile-analysis-grid, .profile-dialog .maggot-score-row > span:last-child, .profile-dialog .profile-unit-actions',
      )
      .evaluateAll((elements) =>
        elements.map((element) => {
          const { top, height } = element.getBoundingClientRect();
          return [top, height];
        }),
      );
  await page.locator('.development-tools-launcher [data-slot="popover-trigger"]').click();
  const toggle = page.getByRole('switch', { name: '加载状态' });
  const initialLayout = await layout();
  await toggle.click();
  await expect(score).toHaveCount(0);
  await expect(card.locator('.maggot-score-row [data-slot="skeleton"]')).toBeVisible();
  await expect(card.getByRole('status')).toContainText('0/12');
  await expect(card.getByRole('progressbar')).toHaveCount(0);
  const units = page.locator('.profile-dialog .profile-highlights');
  await expect(units.locator('tbody tr')).toHaveCount(15);
  await expect(units.locator('tbody tr').last()).toContainText('15');
  await expect(units.getByRole('button', { expanded: false })).toContainText('15');
  expect(await layout()).toEqual(initialLayout);
  await toggle.click();
  await expect(score).toHaveText(initialScore);
  await expect(card.getByRole('progressbar')).toHaveCount(0);
  expect(await layout()).toEqual(initialLayout);
  expect(calculations).toBe(initialCalculations);
});

test('previews loading in place and restores the active scene', async ({ page }) => {
  await page.goto('/#current');
  const recent = page.locator('.recent-matches');
  await expect(recent.getByRole('button').first()).toBeVisible();
  await page.getByRole('button', { name: '开发工具', exact: true }).click();
  const toggle = page.getByRole('switch', { name: '加载状态' });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(recent.locator('[data-slot="skeleton"]').first()).toBeVisible();
  await expect(page.locator('.session-actions [aria-busy="true"] .animate-spin')).toBeVisible();
  await page.getByRole('button', { name: '空数据', exact: true }).click();
  await expect(page.getByRole('button', { name: '空数据', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(toggle).toBeChecked();
  await expect(recent.locator('[data-slot="skeleton"]').first()).toBeVisible();
  await toggle.click();
  await expect(page.locator('.recent-card [data-slot="empty"]')).toBeVisible();
  await expect(page.locator('.session-actions .animate-spin')).toHaveCount(0);
});

for (const { width, height, x, y, side, edge, theme } of [
  { width: 900, height: 600, x: 800, y: 560, side: 'top', edge: 'right', theme: 'dark' },
  { width: 375, height: 350, x: 12, y: 8, side: 'bottom', edge: 'left', theme: 'light' },
] as const) {
  test(`development tools align ${edge} and leave a gap ${side === 'top' ? 'above' : 'below'} the launcher`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript(
      ({ x, y }) =>
        sessionStorage.setItem('brokenarrow:development-tool-position', JSON.stringify({ x, y })),
      { x, y },
    );
    let releaseBootstrap!: () => void;
    const bootstrap = new Promise<void>((resolve) => (releaseBootstrap = resolve));
    await page.route('**/__fixtures/rpc', async (route) => {
      if (route.request().postDataJSON().method === 'app.bootstrap') await bootstrap;
      await route.continue();
    });
    await page.goto('/#archive/match/9485138');
    const tools = page.getByRole('button', { name: '开发工具', exact: true });
    await tools.click();
    const panel = page.locator('.development-tools-panel');
    await expect(panel).toHaveAttribute('data-side', side);
    await expect(panel).toHaveAccessibleName('开发工具');
    await expect(panel.getByText('开发工具', { exact: true })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: '重置当前场景' })).toBeVisible();
    await expect
      .poll(async () => {
        const dock = await page.locator('.development-tools-launcher').boundingBox();
        const p = await panel.boundingBox();
        if (!dock || !p) return false;
        const gap = side === 'top' ? dock.y - p.y - p.height : p.y - dock.y - dock.height;
        const offset = p.x - dock.x + (edge === 'right' ? p.width - dock.width : 0);
        return (
          Math.abs(gap - 8) <= 1 &&
          Math.abs(offset) <= 1 &&
          p.x >= 7 &&
          p.y >= 7 &&
          p.x + p.width <= width - 7 &&
          p.y + p.height <= height - 7
        );
      })
      .toBe(true);
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    if (side === 'bottom')
      expect(await panel.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    const expired = panel.getByRole('switch', { name: '缓存过期' });
    await expect(expired).not.toBeChecked();
    const stale = page
      .locator('.match-detail-page')
      .getByText('对局数据暂时无法更新，正在显示缓存。');
    await expired.click();
    await expect(expired).toBeChecked();
    releaseBootstrap();
    await expect(stale).toBeVisible();
    await expect(expired).toBeFocused();
    await expired.click();
    await expect(stale).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(panel).not.toBeVisible();
    await expect(tools).toBeFocused();
  });
}

test('automatic dev tools avoid pagination and respect manual placement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/#archive');
  const dock = page.locator('.development-tools-launcher');
  const handle = dock.locator('.development-tools-handle');
  const pager = page.locator('.results-pagination [data-slot=pagination]');
  const next = pager.getByRole('link', { name: '下一页' });
  await expect(next).toHaveAttribute('aria-disabled', 'false');
  const clear = async () => {
    const bounds = await dock.boundingBox();
    if (!bounds) return false;
    return pager.evaluate(
      (p, d) =>
        [...p.children].every((child) => {
          const a = child.getBoundingClientRect();
          return (
            a.bottom <= d.y || a.top >= d.y + d.height || a.right <= d.x || a.left >= d.x + d.width
          );
        }),
      bounds,
    );
  };
  for (const width of [390, 320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(clear).toBe(true);
    await next.click();
    await expect(pager.getByRole('status')).toContainText(
      width === 390 ? '51' : width === 320 ? '101' : '151',
    );
  }
  await handle.press('Shift+ArrowUp');
  const pinned = await dock.boundingBox();
  await page.reload();
  await expect(next).toBeVisible();
  await expect.poll(() => dock.boundingBox()).toEqual(pinned);
  await handle.press('Home');
  await expect.poll(clear).toBe(true);
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem('brokenarrow:development-tool-position')),
    )
    .toBeNull();
});
