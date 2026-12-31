import { expect, test, type Locator, type Page } from '@playwright/test';
import { setFixtureConfig } from './fixture-config';
import { watchResizeErrors } from './resize-errors';

async function prepare(page: Page, locale: 'zh' | 'en' = 'zh') {
  await setFixtureConfig(page, {
    lang: locale,
    sidebarCollapsed: true,
    analyticsEnabled: false,
    analyticsChoiceSaved: true,
  });
}

test('an unresolved recent report stays visible until its original deadline, even without new events', async ({
  page,
}) => {
  const now = new Date('2027-01-01T00:00:00Z');
  await page.clock.install({ time: now });
  await page.setViewportSize({ width: 1077, height: 900 });
  await prepare(page);
  await page.route('**/__fixtures/rpc', async (route) => {
    const { method } = route.request().postDataJSON();
    if (method !== 'matches.list') return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    const match = body.value.find((row: { fid: string }) => row.fid === '10205642');
    Object.assign(match, {
      endedAt: now.getTime() - 540_000,
      updatedAt: now.getTime(),
      outcome: 'unknown',
      winnerTeamId: null,
      eloBefore: null,
      eloAfter: null,
      source: 'log',
    });
    body.value = [match];
    await route.fulfill({ response, json: body });
  });
  await page.goto('/#archive');
  const hide = page.getByRole('switch', { name: '隐藏未知结果' });
  await expect(hide).toHaveAttribute('aria-checked', 'true');
  const card = page.locator('.archive-card').filter({ hasText: 'NuclearLenin' });
  await expect(card.getByTestId('pending-report')).toBeVisible();
  await expect(card).toContainText('JamesFlare');
  await page.clock.fastForward(61_000);
  await expect(card).toHaveCount(0);
  await hide.click();
  await expect(card).toBeVisible();
  await expect(card.getByTestId('pending-report')).toHaveCount(0);
});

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

test('back and forward follow the timeline link within the same match', async ({ page }) => {
  await prepare(page);
  const match = '/#archive/match/10205642';
  await page.goto(match);
  const views = page.getByTestId('match-detail-views');
  const comparison = views.getByRole('tab', { name: '双方对照' });
  const timeline = views.getByRole('tab', { name: '时间线' });
  await expect(comparison).toHaveAttribute('aria-selected', 'true');
  await page.goto(match + '/timeline');
  await expect(timeline).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('view-scatter').click();
  await expect(page.getByTestId('scatter-chart')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(match);
  await expect(comparison).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('scatter-chart')).toBeHidden();
  await page.goForward();
  await expect(page).toHaveURL(match + '/timeline');
  await expect(timeline).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('replay-analysis')).toBeVisible();
});

test.describe('team filter', () => {
  test.use({ deviceScaleFactor: 1.5 });
  for (const [fid, friendly, width, scheme] of [
    ['10267773', 'Alpha', 1077, 'dark'],
    ['10267198', 'Bravo', 390, 'light'],
  ] as const) {
    test(
      'matches the local ' + friendly + ' perspective in the chart and menu',
      async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        const root = await openReplay(page, width, 'zh', fid);
        const colors = await root
          .getByTestId('force-chart')
          .locator('[data-series]')
          .evaluateAll((nodes) =>
            Object.fromEntries(
              nodes.map((n) => [n.getAttribute('data-series'), getComputedStyle(n).stroke]),
            ),
          );
        await root.getByTestId('view-life').click();
        if (width < 500) await root.getByRole('button', { name: '筛选与排序' }).click();
        const trigger = root.getByRole('button', { name: /^筛选阵营 · / });
        await trigger.click();
        const menu = page.getByRole('menu', { name: '筛选阵营' });
        for (const name of ['Alpha', 'Bravo']) {
          const item = menu.getByRole('menuitemradio', { name, exact: true });
          await item.hover();
          const label = item.getByText(name, { exact: true });
          await expect(label).toHaveClass(name === friendly ? /text-ally/ : /text-enemy/);
          await expect(label.locator('[aria-hidden=true]')).toHaveCSS(
            'background-color',
            colors[name],
          );
          await expect(label).toHaveCSS('color', colors[name]);
        }
        await menu.getByRole('menuitemradio', { name: friendly }).press('Enter');
        await expect(trigger).toHaveText(friendly);
        await expect(trigger.getByText(friendly)).toHaveCSS('color', colors[friendly]);
        await trigger.click();
        await menu.getByRole('menuitemradio', { name: '双方阵营' }).click();
        await expect(trigger).toHaveText('双方阵营');
      },
    );
  }
});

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
      const scopes = dialog.getByRole('tablist', { name: '时间范围' });
      const interval = scopes.getByRole('tab', { name: '21:33–23:03' });
      await expect(interval).toHaveAttribute('aria-selected', 'true');
      await expect(dialog.getByTestId('kill-detail')).toHaveCount(2);
      await dialog.getByTestId('kill-detail').filter({ hasText: 'T-72AV' }).click();
      await expect(dialog.locator('h3')).toHaveText('T-72AV');
      await expect(scopes).toHaveCount(0);
      await dialog.getByRole('button', { name: '返回上一级' }).click();
      await interval.press('ArrowRight');
      await expect(scopes.getByRole('tab', { name: '整次部署' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(dialog.getByTestId('kill-detail')).toHaveCount(4);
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

test('the kill ledger shares a centered divider and lends space to long unit names', async ({
  page,
}) => {
  const resizeErrors = await watchResizeErrors(page);
  const root = await openReplay(page, 1077);
  const ledger = root.getByTestId('death-records').getByTestId('kill-ledger');
  const check = async (table: Locator, equal: boolean) => {
    await expect(table.getByTestId('ledger-columns')).toBeVisible();
    await expect
      .poll(() =>
        table.evaluate((el) => {
          const header = el.querySelector('[data-testid=ledger-columns]')!;
          const left = header.firstElementChild!.getBoundingClientRect();
          const right = header.lastElementChild!.getBoundingClientRect();
          const aligned = Array.from(el.querySelectorAll('[data-testid=kill-group]')).every(
            (row) =>
              Math.abs(row.firstElementChild!.getBoundingClientRect().right - left.right) < 1 &&
              Math.abs(row.lastElementChild!.getBoundingClientRect().left - right.left) < 1,
          );
          const singleLine = Array.from(el.querySelectorAll('strong[title]')).every(
            (label) =>
              label.getBoundingClientRect().height <=
              parseFloat(getComputedStyle(label).lineHeight) + 1,
          );
          return {
            aligned,
            singleLine,
            overflow: el.scrollWidth - el.clientWidth,
            split:
              Math.abs(left.width - right.width) < 1
                ? 'equal'
                : right.width > left.width
                  ? 'right'
                  : 'left',
          };
        }),
      )
      .toEqual({ aligned: true, singleLine: true, overflow: 0, split: equal ? 'equal' : 'right' });
  };
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await check(ledger, true);
  await ledger.getByTestId('kill-attacker').filter({ hasText: 'Airborne' }).first().click();
  const dialog = page.getByRole('dialog', { name: '单位战果详情' });
  await check(dialog.getByTestId('kill-ledger'), true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.setViewportSize({ width: 640, height: 900 });
  await check(ledger, false);
  await root.getByTestId('ledger-time').click();
  await check(ledger, false);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(ledger.getByTestId('ledger-key')).toBeVisible();
  await expect(ledger.getByTestId('ledger-columns')).toBeHidden();
  await page.setViewportSize({ width: 1077, height: 900 });
  await check(ledger, true);
  expect(resizeErrors).toEqual([]);
});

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

test('unit details center below native controls and fit long replay names on either side', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1333, height: 850 });
  await prepare(page);
  for (const [fid, netId, attacker, target] of [
    ['10197041', '24581', 'Chernye Berety RShG', 'CAAT SABER'],
    ['10006836', '132717', 'Stryker ICV Javelin Trophy', 'Spetsnaz Vympel RMG'],
    ['10006836', '126549', 'T-72B3AM obr. 16', 'Stryker ICV Javelin Trophy'],
  ] as const) {
    await page.goto('/#archive/match/' + fid + '/timeline');
    await page.evaluate(() => {
      document.documentElement.dataset.windowControlsOverlay = 'true';
    });
    const root = page.getByTestId('replay-analysis');
    await root.getByTestId('view-life').click();
    await root.getByRole('searchbox').fill(netId);
    await root.getByTestId('life-row').filter({ hasText: attacker }).first().click();
    const dialog = page.getByRole('dialog', { name: '单位战果详情' });
    await expect(dialog.getByRole('tablist')).toHaveCount(0);
    const group = dialog.getByTestId('kill-group');
    await expect(group.getByTestId('kill-attacker')).toContainText(attacker);
    await expect(
      group.getByTestId('kill-detail').filter({ hasText: target }).first(),
    ).toBeVisible();
    await dialog.evaluate(async (el) => {
      await document.fonts.ready;
      await Promise.all(el.getAnimations().map((animation) => animation.finished));
    });
    const frame = (await dialog.boundingBox())!;
    expect(frame.y).toBeGreaterThanOrEqual(48);
    expect(frame.y + frame.height / 2).toBeCloseTo(425, 0);
    for (const label of await group.locator('strong[title]').all()) {
      const lines = await label.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length;
      });
      expect(lines, (await label.textContent()) ?? '').toBe(1);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
});

test('a short sortie zooms in place on one match axis and separates delayed kills', async ({
  page,
}) => {
  const root = await openReplay(page, 1077);
  await root.getByTestId('view-settlement').click();
  await root.getByRole('searchbox').fill('177421');
  const card = root.getByTestId('unit-record');
  await expect(card.locator('h3')).toHaveText('MiG-31BM');
  async function expectSortie(container: Locator) {
    const life = container.getByTestId('unit-lifetime');
    await expect(life).toContainText('部署 27:06');
    await expect(life).toContainText('存续 00:22');
    await expect(life).toContainText('被击毁 27:28');
    await expect(life.getByTestId('life-band')).toHaveCount(1);
    await expect(life.getByTestId('life-ticks')).toHaveCount(0);
    await expect(life.getByRole('button')).toHaveCount(0);
    const hits = life.getByTestId('life-hit');
    await expect(hits).toHaveCount(2);
    await expect(hits.first()).toHaveAttribute('data-count', '1');
    await expect(hits.last()).toHaveAttribute('data-count', '5');
    await expect(hits.last()).toHaveAttribute('title', /离场后 · 27:29[\s\S]*27:30/);
    const band = (await life.getByTestId('life-band').boundingBox())!;
    const bar = (await life.getByTestId('life-span').boundingBox())!;
    const tail = (await life.getByTestId('life-after-exit').boundingBox())!;
    expect((bar.x + bar.width / 2 - band.x) / band.width).toBeCloseTo(1637 / 2507, 1);
    expect(bar.width).toBeGreaterThan(36);
    expect((bar.width + tail.width) / band.width).toBeLessThan(0.18);
    expect(tail.width / bar.width).toBeCloseTo(2 / 22, 2);
    const exit = (await life.getByTestId('life-end').boundingBox())!;
    const hit = (await hits.first().boundingBox())!;
    expect(hit.y + hit.height).toBeLessThan(exit.y);
    expect((await hits.last().boundingBox())!.y).toBeGreaterThan(exit.y + exit.height);
  }
  await expectSortie(card);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectSortie(card);
  await expect(card.getByTestId('kill-detail')).toHaveCount(6);
  await root.getByTestId('view-life').click();
  const row = root.getByTestId('life-row');
  await expect(row).toHaveCount(1);
  const band = (await row.getByTestId('life-band').boundingBox())!;
  const bar = (await row.getByTestId('life-span').boundingBox())!;
  expect(bar.width / band.width).toBeCloseTo(22 / 2507, 3);
  await row.click();
  const dialog = page.getByRole('dialog', { name: '单位战果详情' });
  await expectSortie(dialog);
});

test('loadouts show all options in order and reflow without hiding the last slot', async ({
  page,
}) => {
  const root = await openReplay(page, 1077);
  await root.getByTestId('view-settlement').click();
  const loadout = root.getByTestId('unit-loadout');
  await expect(page.locator('.match-metadata').getByTitle('游戏版本')).toHaveText('v1.5.0.1');
  const items = loadout.getByRole('listitem');
  const rowSizes = () =>
    items.evaluateAll((nodes) => {
      const rows = new Map<number, number>();
      for (const node of nodes) {
        const top = node.getBoundingClientRect().top;
        rows.set(top, (rows.get(top) ?? 0) + 1);
      }
      return [...rows.values()];
    });
  await root.getByRole('searchbox').fill('173459');
  await expect(items).toContainText(['#1907', '#1911', '#1910']);
  expect(await rowSizes()).toEqual([3]);
  const price = loadout.getByRole('button', { name: /参考加价/ });
  await expect(price).toContainText('+75');
  await price.press('Enter');
  await expect(page.getByText(/参考加价已核对游戏版本 v1\.5\.0\.1/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(price).toBeFocused();
  await root.getByRole('searchbox').fill('178821');
  await expect(items).toContainText(['#900', '#2061', '#891', '#883', '#1929']);
  expect(await rowSizes()).toEqual([3, 2]);
  await page.setViewportSize({ width: 390, height: 900 });
  await expect.poll(rowSizes).toEqual([2, 2, 1]);
  await expect(items.last()).toBeVisible();
  expect(await loadout.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test('narrow frontier, group selection, map radius and keyboard controls', async ({ page }) => {
  const root = await openReplay(page, 390, 'en');
  for (const key of ['overview', 'life', 'scatter', 'settlement', 'map']) {
    await root.getByTestId('view-' + key).click();
    expect(await root.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect(root).not.toContainText(/timeline\.|NaN|1 units at/);
  }
  await expect(root.getByTestId('map-active')).toContainText('H10');
  const grid = root.getByRole('slider');
  const ring = root.getByTestId('map-selection');
  const initialZ = Number(await ring.getAttribute('data-z'));
  await grid.press('ArrowDown');
  expect(Number(await ring.getAttribute('data-z'))).toBeCloseTo(initialZ - 100);
  await grid.press('Shift+ArrowUp');
  expect(Number(await ring.getAttribute('data-z'))).toBeCloseTo(initialZ - 75);
  await root.locator('[data-cell="G9"]').click();
  await root.getByTestId('map-active').click();
  const dialog = page.getByRole('dialog').last();
  await expect(dialog).toContainText('6,185');
  await expect(dialog.getByTestId('map-loss')).toHaveCount(59);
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

test('lifetimes fill the page, keep the anchor through resizes and restore the chosen map point', async ({
  page,
}) => {
  const root = await openReplay(page, 1077);
  await root.getByTestId('view-life').click();
  const rows = root.getByTestId('life-row');
  const pager = root.getByRole('navigation', { name: '单位存续时间' });
  const verifyPage = async () => {
    await expect(pager).toBeVisible();
    await expect
      .poll(() =>
        pager.evaluate((el) => Math.abs(innerHeight - el.getBoundingClientRect().bottom - 25)),
      )
      .toBeLessThanOrEqual(1);
    const list = root.getByRole('region', { name: '单位存续时间' });
    expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await expect(rows.last()).toBeInViewport({ ratio: 0.99 });
  };
  await verifyPage();
  const initial = await rows.count();
  await page.setViewportSize({ width: 1077, height: 1312 });
  await expect.poll(() => rows.count()).toBeGreaterThan(initial);
  await verifyPage();
  const count = await rows.count();
  await root.getByRole('link', { name: '下一页' }).click();
  const first = await rows.first().getAttribute('aria-label');
  await expect(pager).toContainText('第 ' + (count + 1) + '–' + count * 2 + ' 条');
  await page.setViewportSize({ width: 1077, height: 960 });
  await expect(rows).toHaveCount(initial);
  await expect(root.getByRole('button', { name: first!, exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1077, height: 1312 });
  await expect(rows).toHaveCount(count);
  await root.getByTestId('view-map').click();
  const map = root.getByTestId('loss-map');
  const ring = map.getByTestId('map-selection');
  await map.click({ position: { x: 300, y: 345 } });
  const center = await ring.evaluate((el) => [
    el.getAttribute('data-x'),
    el.getAttribute('data-z'),
  ]);
  await root.getByTestId('view-life').click();
  await expect(rows.first()).toHaveAttribute('aria-label', first!);
  await verifyPage();
  await root.getByTestId('view-map').click();
  await expect(ring).toHaveAttribute('data-x', center[0]!);
  await expect(ring).toHaveAttribute('data-z', center[1]!);
});

test.describe('return metric tabs', () => {
  test.use({ deviceScaleFactor: 1.5, colorScheme: 'dark' });
  test('keep the scatter plot in place on desktop and narrow screens', async ({ page }) => {
    const root = await openReplay(page, 1077, 'zh', '10267773');
    await root.getByTestId('view-scatter').click();
    const tabs = root.getByRole('tablist', { name: '战果口径' });
    const kills = tabs.getByRole('tab', { name: '击毁价值' });
    const net = tabs.getByRole('tab', { name: '净战果' });
    const chart = root.getByTestId('scatter-chart');
    await expect(chart).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1077, 390]) {
      await page.setViewportSize({ width, height: 960 });
      await kills.focus();
      await expect(kills).toHaveAttribute('aria-selected', 'true');
      const before = await chart.boundingBox();
      if (!before) throw new Error('Missing scatter plot');
      const expected = { ...before, y: expect.closeTo(before.y, 0) };
      const controls = await tabs.boundingBox();
      await kills.press('ArrowRight');
      await expect(net).toBeFocused();
      await net.press('Enter');
      await expect(net).toHaveAttribute('aria-selected', 'true');
      await expect(chart).toHaveAttribute('data-metric', 'net');
      await expect(root.getByTestId('net-summary')).toBeVisible();
      expect(await tabs.boundingBox()).toEqual(controls);
      expect(await chart.boundingBox()).toEqual(expected);
      await kills.click();
      await expect(chart).toHaveAttribute('data-metric', 'kills');
      expect(await chart.boundingBox()).toEqual(expected);
    }
  });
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
  const height = (await chart.boundingBox())?.height;
  await root.getByTestId('metric-kills').click();
  await expect(chart.getByTestId('zero-rail')).toBeVisible();
  expect((await chart.boundingBox())?.height).toBe(height);
  await root.getByTestId('metric-net').click();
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
  await expect(map.getByRole('slider')).toHaveAttribute(
    'aria-valuetext',
    'F7 · 直径 1 km · 57 个单位 · 5,325',
  );
  const colors = await map
    .locator('canvas')
    .evaluate((el) => (el as HTMLCanvasElement).toDataURL());
  await root.getByTestId('scale-log').click();
  await expect
    .poll(() => map.locator('canvas').evaluate((el) => (el as HTMLCanvasElement).toDataURL()))
    .not.toBe(colors);
  await expect(map.getByRole('slider')).toHaveAttribute(
    'aria-valuetext',
    'F7 · 直径 1 km · 57 个单位 · 5,325',
  );
  await root.locator('[data-cell="G9"]').click();
  await expect(map.getByRole('slider')).toHaveAttribute(
    'aria-valuetext',
    'G9 · 直径 1 km · 59 个单位 · 6,185',
  );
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
        'H6 · 直径 1 km · 101 个单位 · 12,240',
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
