import { expect, test, type Page } from '@playwright/test';

async function prepare(page: Page, locale: 'zh' | 'en' = 'zh') {
  await page.route('**/__fixtures/rpc', async (route) => {
    if (route.request().postDataJSON().method !== 'app.bootstrap') return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    Object.assign(body.value.config, {
      lang: locale,
      sidebarCollapsed: true,
      analyticsEnabled: false,
      analyticsChoiceSaved: true,
    });
    await route.fulfill({ response, json: body });
  });
}

for (const locale of ['zh', 'en'] as const) {
  test(`match detail tab underlines follow the ${locale} label width`, async ({ page }) => {
    await prepare(page, locale);
    await page.goto('/#archive/match/9485454');
    const tabs = page.getByTestId('match-detail-views').getByRole('tab');
    await expect(tabs).toHaveCount(4);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    for (const tab of await tabs.all()) {
      await tab.hover();
      await page.mouse.down();
      await expect(tab).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await page.mouse.up();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expect(tab).toHaveCSS('box-shadow', 'none');
      await expect(tab).toHaveCSS('outline-style', 'none');
      const difference = await tab.evaluate((el) => {
        const text = document.createRange();
        text.selectNodeContents(el);
        return Math.abs(
          text.getBoundingClientRect().width - parseFloat(getComputedStyle(el, '::after').width),
        );
      });
      expect(difference).toBeLessThan(1);
    }
    await tabs.last().press('ArrowLeft');
    await expect(tabs.nth(2)).toBeFocused();
    await expect(tabs.nth(2)).toHaveCSS('outline-style', 'solid');
  });
}
test('legacy timing gaps and local-only matches remain honest empty states', async ({
  page,
  request,
}) => {
  await prepare(page);
  await page.goto('/#archive/match/8105853');
  await page.getByRole('tab', { name: '时间线', exact: true }).click();
  await expect(page.getByText('暂无时间线数据', { exact: true })).toBeVisible();
  await expect(page.getByTestId('replay-analysis')).toHaveCount(0);
  const response = await request.post('/__fixtures/rpc', {
    data: { method: 'matches.list', input: {} },
  });
  const local = (await response.json()).value.find((match: { fid: string | null }) => !match.fid);
  expect(local).toBeTruthy();
  await page.goto(`/#archive/match/${encodeURIComponent(local.id)}`);
  await page.getByRole('tab', { name: '时间线', exact: true }).click();
  await expect(
    page.getByText('该对局缺少比赛 ID，无法查询官方回放。', { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId('replay-analysis')).toHaveCount(0);
});

async function openReplay(page: Page, width = 1450, locale: 'zh' | 'en' = 'zh', fid = '10205642') {
  await page.setViewportSize({ width, height: 960 });
  await prepare(page, locale);
  await page.goto('/#archive/match/' + fid);
  await page
    .getByRole('tab', { name: locale === 'zh' ? '时间线' : 'Timeline', exact: true })
    .click();
  const root = page.getByTestId('replay-analysis');
  await expect(root.getByTestId('force-chart')).toBeVisible();
  return root;
}

for (const width of [1440, 1024, 390]) {
  test(
    'official replay exploration, locked moment, synchronized time and map at ' + width,
    async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const root = await openReplay(page, width);
      const active = root.getByTestId('selected-moment');
      await expect(active).toContainText('1,345');
      await expect(root.getByTestId('swing-driver')).toContainText('90%');
      await root.getByTestId('timeline-hit').hover({ position: { x: 47, y: 46 } });
      await expect(active).toContainText('21:33');
      await expect(root.getByTestId('timeline-deaths-range')).toContainText('23:03');
      await root.getByTestId('top-contributor').click();
      const dialog = page.getByRole('dialog', { name: '单位战果详情' });
      await expect(dialog).toContainText('21:33–23:03 的战果');
      await dialog.getByRole('button', { name: '在击杀结算中定位' }).click();
      await expect(root.getByTestId('unit-record')).toContainText('21:33–23:03 的战果');
      await expect(root.getByTestId('unit-record').locator('h3')).toHaveText('Airborne');
      await expect(root.getByTestId('unit-record')).toContainText('基础型号 · Airborne NGWS');
      await root.getByRole('button', { name: '返回原时刻' }).click();
      await expect(active).toContainText('1,345');
      await root.getByTestId('top-contributor').click();
      await dialog.getByRole('button', { name: '整次部署' }).click();
      await dialog.getByRole('button', { name: '在投入与战果中定位' }).click();
      await expect(root.getByTestId('timeline-range')).toContainText('全场');
      const current = root.locator('[data-testid=point-unit][aria-current=true]');
      await expect(current).toContainText('Airborne');
      await expect(current).toContainText('#175349');
      await expect(current.locator('[title="Airborne"]')).toHaveCount(1);
      await root.getByRole('button', { name: '返回原时刻' }).click();
      await root
        .getByTestId('moment')
        .filter({ hasText: 'happy8chimi' })
        .filter({ hasText: '连杀高光' })
        .first()
        .click();
      await expect(active).toContainText('940');
      await expect(root.getByTestId('timeline-death-row')).toHaveCount(8);
      await expect(root.getByTestId('loss-count')).toContainText('损失 8 个单位');
      await expect(root.getByTestId('loss-total')).toHaveText('损失价值 940');
      await expect(root.getByTestId('death-records')).not.toContainText(/Alpha|Bravo/);
      await root.getByRole('button', { name: '查看事件战损' }).click();
      await expect(root.getByTestId('loss-map')).toBeVisible();
      await expect(root).toContainText('已定位 8 / 8');
      const map = root.getByTestId('loss-map');
      await expect(map).toHaveAttribute('data-domain', 'selection');
      const peak = Number(await map.getAttribute('data-peak'));
      expect(peak).toBeGreaterThan(0);
      await root.getByTestId('domain-match').click();
      await expect(map).toHaveAttribute('data-domain', 'match');
      expect(Number(await map.getAttribute('data-peak'))).toBeGreaterThan(peak);
      await root.getByTestId('domain-selection').click();
      await expect(map).toHaveAttribute('data-peak', String(peak));
      await expect(root).toContainText('940');
      await root.getByRole('button', { name: '返回战局走势' }).click();
      await expect(active).toContainText('happy8chimi');
      await expect(root.getByTestId('timeline-death-row')).toHaveCount(8);
      expect(errors).toEqual([]);
    },
  );
}

test('kill ledger groups an attacker, reverses to chronological order and seeks to a loss', async ({
  page,
}) => {
  const root = await openReplay(page);
  const ledger = root.getByTestId('kill-ledger');
  const group = ledger.getByTestId('kill-group').first();
  await expect(group.getByTestId('kill-attacker')).toHaveCount(1);
  await expect(group.getByTestId('kill-attacker').locator('strong[title]')).toHaveText('Airborne');
  await expect(
    group.getByTestId('kill-attacker').locator('svg[data-icon="UsParatroopersBasicIcon"]'),
  ).toBeVisible();
  await expect(group.getByTestId('kill-subtotal')).toContainText('200');
  await expect(group.getByTestId('timeline-death-row')).toHaveCount(2);
  await expect(group.locator('[data-unit-class=infantry]')).toHaveCount(1);
  await expect(group.locator('[data-unit-class=tank]')).toHaveCount(1);
  await group.getByTestId('timeline-target').last().click();
  await expect(page.getByRole('dialog', { name: '单位战果详情' })).toContainText('T-72AV');
  await page.keyboard.press('Escape');
  await root.getByTestId('ledger-time').click();
  await expect(ledger.getByTestId('kill-attacker')).toHaveCount(12);
  const times = await ledger.locator('button[title^="在走势中定位"]').allTextContents();
  expect(times.slice(0, 4)).toEqual(['21:46', '21:50', '21:50', '21:51']);
  expect(times).toEqual([...times].sort());
  await ledger.getByRole('button', { name: '21:51', exact: true }).click();
  await expect(root.getByTestId('force-chart')).toHaveAttribute('aria-valuenow', '1311');
  await expect(root.getByTestId('force-chart')).toBeFocused();
});

test('reverse drag zoom, keyboard seeks, event pins, minute dialog, phases and reset', async ({
  page,
}) => {
  const root = await openReplay(page);
  await root.getByTestId('chart-pin').last().click();
  await expect(root.getByTestId('selected-moment')).toBeVisible();
  const chart = root.getByTestId('force-chart');
  await chart.press('Home');
  await expect(chart).toHaveAttribute('aria-valuenow', '0');
  await chart.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-valuenow', '1');
  const plot = root.getByTestId('timeline-hit');
  await plot.scrollIntoViewIfNeeded();
  const box = (await plot.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.75, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, box.y + 80, { steps: 8 });
  await page.mouse.up();
  await expect(root.getByTestId('timeline-range')).toContainText(/10:2\d–31:2\d/);
  await root
    .getByTestId('timeline-range')
    .getByRole('button', { name: /时间范围/ })
    .click();
  await page.getByRole('menuitemradio', { name: '15:00–30:00' }).click();
  await expect(chart).toHaveAttribute('aria-valuemin', '900');
  await expect(chart).toHaveAttribute('aria-valuemax', '1800');
  await root.getByRole('button', { name: '分钟数据' }).click();
  const minute = page.getByRole('dialog', { name: '分钟数据' });
  await minute.getByRole('button', { name: '03:00', exact: true }).click();
  await expect(minute).toHaveCount(0);
  await expect(chart).toHaveAttribute('aria-valuenow', '180');
  await expect(root.getByTestId('timeline-range')).toContainText('全场');
});

test('preserves panel-specific choices and identifies the same deployment across panels', async ({
  page,
}) => {
  const root = await openReplay(page);
  await root.getByTestId('view-life').click();
  const sort = root.getByRole('button', { name: /排序方式/ });
  const status = root.getByRole('button', { name: /单位状态/ });
  await status.click();
  await page.getByRole('menuitemradio', { name: '被击毁' }).click();
  await sort.click();
  await page.getByRole('menuitemradio', { name: '存续最长' }).click();
  await root.getByTestId('view-scatter').click();
  await root.getByRole('button', { name: '只看前沿' }).click();
  await root.getByRole('button', { name: '放大密集区' }).click();
  await expect(root.locator('[data-frontier=false]')).toHaveCount(0);
  await root.getByTestId('view-life').click();
  await expect(status).toContainText('被击毁');
  await expect(sort).toContainText('存续最长');
  await root.getByTestId('view-scatter').click();
  await expect(root.getByRole('button', { name: '只看前沿' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(root.getByRole('button', { name: '还原坐标' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await root.getByTestId('view-settlement').click();
  await expect(root.getByTestId('unit-record')).toContainText('1,950');
  await root.getByRole('button', { name: '在单位存续中定位' }).click();
  await expect(root.getByRole('status').filter({ hasText: '为显示该单位' })).toContainText(
    '单位状态',
  );
  await expect(root.locator('[data-testid=life-row][data-selected=true]')).toHaveAttribute(
    'aria-label',
    /173417/,
  );
  await root.locator('[data-testid=life-row][data-selected=true]').click();
  const dialog = page.getByRole('dialog', { name: '单位战果详情' });
  await expect(dialog.getByTestId('kill-detail')).toHaveCount(5);
  await dialog.getByRole('button', { name: '在投入与战果中定位' }).click();
  await expect(root.locator('[data-testid=point-unit][aria-current=true]')).toContainText('173417');
  await root.getByTestId('view-settlement').click();
  await sort.click();
  await page.getByRole('menuitemradio', { name: '回报最高' }).click();
  await expect(root.getByTestId('rank-metric').first()).toContainText('8.7×');
  await root.getByTestId('rank-unit').first().click();
  await expect(root.getByTestId('unit-record')).toContainText('8.7×');
});

test('narrow frontier, group selection, map grid and keyboard controls', async ({ page }) => {
  const root = await openReplay(page, 390, 'en');
  for (const key of ['overview', 'life', 'scatter', 'settlement', 'map']) {
    await root.getByTestId('view-' + key).click();
    expect(await root.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect(root).not.toContainText(/timeline\.|NaN|1 units at/);
  }
  await expect(root.getByTestId('map-active')).toContainText('G9');
  const grid = root.getByRole('slider');
  await grid.press('ArrowDown');
  await expect(root.getByTestId('map-active')).not.toContainText('G9');
  await root.locator('[data-cell="G9"]').click();
  await root.getByTestId('map-active').click();
  const dialog = page.getByRole('dialog').last();
  await expect(dialog).toContainText('4,725');
  await expect(dialog.getByTestId('map-loss')).toHaveCount(47);
  await page.keyboard.press('Escape');
  await root.getByTestId('view-scatter').click();
  await root.getByRole('button', { name: 'Filters & sort' }).click();
  await root.getByRole('button', { name: 'Frontier only' }).click();
  await root.getByRole('button', { name: 'Filters & sort' }).click();
  await expect(root.getByRole('button', { name: 'Filters & sort', exact: false })).toContainText(
    '1',
  );
  await root.getByTestId('scatter-chart').press('Home');
  await root.getByTestId('scatter-active').click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('uses the real map and exact time windows when replay positions are missing', async ({
  page,
}) => {
  const root = await openReplay(page, 1150, 'zh', '10006836');
  await root.getByTestId('view-map').click();
  await expect(root.getByText('缺少坐标，按时段显示战损')).toBeVisible();
  await expect(root.getByTestId('map-terrain')).toHaveAttribute('data-scene', 'oil-refinery');
  await expect(root.getByTestId('time-total')).toHaveText('48,565');
  const row = root.locator('[data-testid="time-loss-cell"]:not([data-row="*"])');
  expect(
    await row.evaluateAll((list) =>
      list.reduce((s, n) => s + Number(n.getAttribute('data-count')), 0),
    ),
  ).toBe(379);
  await row.first().click();
  await expect(root.getByTestId('map-loss')).toHaveCount(
    Number(await row.first().getAttribute('data-count')),
  );
  await root.getByTestId('map-loss').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await root.getByTestId('map-retry').click();
  await expect(root.getByTestId('map-retry')).toBeEnabled();
  await expect(root.getByTestId('loss-map')).toHaveCount(0);
  await root.getByTestId('view-settlement').click();
  await expect(root.getByTestId('unit-record')).toBeVisible();
});

test('preserves a scrolled lifetime page and a non-default hotspot when switching tabs', async ({
  page,
}) => {
  const root = await openReplay(page);
  await root.getByTestId('view-life').click();
  await root.getByRole('link', { name: '下一页' }).click();
  const first = await root.getByTestId('life-row').first().getAttribute('aria-label');
  const list = root.getByRole('region', { name: '单位存续时间' });
  await list.evaluate((el) => {
    el.scrollTop = 260;
  });
  await page.waitForFunction(
    () => document.querySelector('[data-testid="life-row"]')?.parentElement?.scrollTop === 260,
  );
  await root.getByTestId('view-map').click();
  await root.locator('[data-cell="H10"]').click();
  const map = root.getByRole('slider');
  await expect(map).toHaveAttribute('aria-valuetext', /H10/);
  await root.getByTestId('view-life').click();
  await expect(root.getByTestId('life-row').first()).toHaveAttribute('aria-label', first!);
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(260);
  await root.getByTestId('view-map').click();
  await expect(map).toHaveAttribute('aria-valuetext', /H10/);
});

test('retains both scale options per chart and resolves zero results into real deployments', async ({
  page,
}) => {
  const root = await openReplay(page);
  const plot = root.getByTestId('force-chart');
  const trend = plot.locator('[data-series=Alpha]');
  const linear = await trend.getAttribute('d');
  await root.getByTestId('scale-log').click();
  await expect(plot).toHaveAttribute('data-scale', 'log');
  expect(await trend.getAttribute('d')).not.toBe(linear);
  await expect(root.getByTestId('selected-moment')).toContainText('1,345');
  await root.getByTestId('view-scatter').click();
  const chart = root.getByTestId('scatter-chart');
  await expect(chart).toHaveAttribute('data-scale', 'log');
  const total = () =>
    root
      .getByTestId('trade-point')
      .evaluateAll((elements) =>
        elements.reduce((sum, el) => sum + Number(el.getAttribute('data-count')), 0),
      );
  expect(await total()).toBe(483);
  const zeros = root.getByTestId('zero-summary');
  await expect(zeros).toContainText('被击毁');
  await expect(zeros).toContainText('266');
  await expect(chart.getByTestId('zero-rail')).toHaveCount(1);
  await expect(root.getByRole('button', { name: '仅看有击毁' })).toHaveCount(0);
  await root.getByTestId('metric-net').click();
  await expect(chart).toHaveAttribute('data-metric', 'net');
  await expect(root.getByTestId('net-summary')).toContainText('负值 327');
  await expect(root.getByTestId('net-summary')).toContainText('正值 154');
  await expect(zeros).toContainText('战损持平');
  await chart.getByTestId('zero-rail').locator('[data-key="90:0"] rect').first().click();
  await expect(root.getByTestId('point-unit')).toHaveCount(1);
  await chart.press('ArrowLeft');
  await expect(chart).toHaveAttribute('aria-valuetext', /55.*0/);
  await chart.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-valuetext', /90.*0/);
  await zeros.getByRole('button', { name: /战损持平/ }).click();
  const even = page.getByRole('dialog', { name: /战损持平/ });
  await expect(even).toContainText('173444');
  await expect(even).toContainText('174129');
  await even.getByRole('button', { name: /173444/ }).click();
  const details = page.getByRole('dialog', { name: '单位战果详情' });
  await expect(details.getByTestId('net-equation')).toContainText('55 − 55 = 0');
  await page.keyboard.press('Escape');
  await expect(even).toBeVisible();
  await page.keyboard.press('Escape');
  await root.getByTestId('scale-linear').click();
  await expect(chart).toHaveAttribute('data-scale', 'linear');
  expect(await total()).toBe(483);
  const search = root.getByRole('searchbox');
  await search.fill('173424');
  await expect(chart).toHaveAttribute('aria-valuetext', /65.*-65/);
  await chart.press('Enter');
  await expect(details.getByTestId('net-equation')).toContainText('0 − 65 = -65');
  await page.keyboard.press('Escape');
  await search.fill('173446');
  await expect(chart).toHaveCount(0);
  await expect(root).toContainText('没有击毁敌军');
  await search.fill('175482');
  await expect(chart).toHaveAttribute('aria-valuetext', /125.*-45/);
  await chart.press('Enter');
  await expect(details.getByTestId('net-equation')).toContainText('80 − 125 = -45');
  await page.keyboard.press('Escape');
  await search.clear();
  await root.getByTestId('view-overview').click();
  await expect(plot).toHaveAttribute('data-scale', 'log');
  await root.getByTestId('view-scatter').click();
  await expect(chart).toHaveAttribute('data-scale', 'linear');
  await expect(chart).toHaveAttribute('data-metric', 'net');
  await root.getByTestId('view-map').click();
  await expect(root).toHaveAttribute('data-scale', 'linear');
  const map = root.getByTestId('loss-map');
  await expect(map.getByRole('slider')).toHaveAttribute('aria-valuetext', 'F7 · 3,315');
  const colors = await map
    .locator('canvas')
    .evaluate((el) => (el as HTMLCanvasElement).toDataURL());
  await root.getByTestId('scale-log').click();
  await expect
    .poll(() => map.locator('canvas').evaluate((el) => (el as HTMLCanvasElement).toDataURL()))
    .not.toBe(colors);
  await expect(map.getByRole('slider')).toHaveAttribute('aria-valuetext', 'F7 · 3,315');
  await map.locator('[data-cell="G9"]').click();
  await expect(map.getByRole('slider')).toHaveAttribute('aria-valuetext', 'G9 · 4,725');
});

test('mobile break-even detail and uncluttered presentation mode', async ({ page }) => {
  const root = await openReplay(page, 390);
  const launcher = page.getByRole('button', { name: '开发工具', exact: true });
  await launcher.click();
  await page.getByRole('button', { name: '隐藏开发工具浮窗' }).click();
  await expect(launcher).toBeHidden();
  await root.getByTestId('view-scatter').click();
  await root.getByTestId('metric-net').click();
  await expect(root.getByTestId('open-zero')).toContainText('2');
  await root.getByTestId('open-zero').click();
  const list = page.getByTestId('zero-costs');
  await expect(list).toBeVisible();
  const row = list.locator('[data-cost="55"]');
  await expect(row).toContainText('1');
  await expect.poll(async () => (await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await row.click();
  const units = page.getByRole('dialog', { name: /单位价值 55.*1/ });
  await expect(units).toBeVisible();
  const group = units.getByTestId('zero-units');
  await expect(group.getByRole('button')).toHaveCount(1);
  const candidate = group.getByRole('button').first();
  const identity = await candidate.innerText();
  await candidate.click();
  await expect(page.getByTestId('net-equation')).toContainText('55 − 55 = 0');
  await page.getByRole('button', { name: '返回上一级' }).click();
  await expect(group).toBeVisible();
  await expect(group.getByRole('button').first()).toContainText('#173444');
  expect(await group.locator('[aria-current=true]').innerText()).toBe(identity);
  await units.getByRole('button', { name: '返回上一级' }).click();
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+Period');
  await expect(launcher).toBeVisible();
});

test('opens both ordinary archived matches without any special developer shortcuts', async ({
  page,
}) => {
  await prepare(page);
  await page.goto('/#archive');
  const launcher = page.getByRole('button', { name: '开发工具', exact: true });
  await launcher.click();
  await expect(page.getByRole('button', { name: '#10205642', exact: true })).toHaveCount(0);
  await page.keyboard.press('Control+Shift+Period');
  for (const fid of ['10006426', '10006836']) {
    if (fid === '10006836') await page.goto('/#archive');
    await page.locator('.archive-card-map[data-match-open="' + fid + '"]').click();
    await page.getByTestId('match-detail-views').getByRole('tab', { name: '时间线' }).click();
    await expect(page.getByTestId('force-chart')).toBeVisible();
    await page.getByTestId('view-map').click();
    const map = page.getByTestId('map-terrain');
    await expect(map).toHaveAttribute(
      'data-scene',
      fid === '10006426' ? 'baltiisk' : 'oil-refinery',
    );
    await expect.poll(() => map.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1200);
    if (fid === '10006426') {
      await expect(page.getByTestId('loss-map')).toBeVisible();
      await expect(page.getByText(/已定位 534 \/ 534/)).toBeVisible();
      await expect(page.getByTestId('loss-map').getByRole('slider')).toHaveAttribute(
        'aria-valuetext',
        'H6 · 10,290',
      );
      await page.getByTestId('map-heat-layer').click();
      await expect(page.getByTestId('map-heat-layer')).toHaveAttribute('aria-pressed', 'false');
      await expect(map).toBeVisible();
      await page.getByTestId('heat-time').click();
      await expect(page.getByTestId('time-total')).toHaveText('65,280');
      await page.getByTestId('heat-space').click();
      await expect(page.getByTestId('loss-map')).toBeVisible();
    } else {
      await expect(page.getByTestId('time-total')).toHaveText('48,565');
    }
  }
});
