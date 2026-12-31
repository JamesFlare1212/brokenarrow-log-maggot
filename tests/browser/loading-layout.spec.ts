import { expect, test, type Locator, type Page } from '@playwright/test';

async function prepare(page: Page, lang = 'zh') {
  const waits = new Map<string, Promise<void>>();
  await page.route('**/__fixtures/rpc', async (route) => {
    const method = route.request().postDataJSON().method;
    if (method === 'app.bootstrap') {
      const res = await route.fetch();
      const json = await res.json();
      Object.assign(json.value.config, {
        lang,
        themeMode: 'light',
        sidebarCollapsed: false,
        analyticsChoiceSaved: true,
      });
      await route.fulfill({ response: res, json });
      return;
    }
    await waits.get(method);
    await route.continue();
  });
  return (...methods: string[]) => {
    let release!: () => void;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    for (const method of methods) waits.set(method, gate);
    return () => {
      for (const method of methods) waits.delete(method);
      release();
    };
  };
}
async function axes(parent: Locator, waiting: boolean) {
  return parent.evaluate((el, loading) => {
    const read = (id: string) => {
      const node = el.querySelector('[data-testid="' + (loading ? 'waiting-' : '') + id + '"]')!;
      const r = node.getBoundingClientRect();
      return [r.left, r.top, r.width].map(Math.round);
    };
    return {
      value: read('value-baseline'),
      loss: read('loss-baseline'),
      moments: read('moment-list'),
    };
  }, waiting);
}
async function geometry(target: Locator) {
  await expect(target).toBeVisible();
  return target.evaluate(async (el) => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const r = el.getBoundingClientRect();
    return [r.left, r.top, r.width, r.height].map(Math.round);
  });
}

test('long player and unit names keep key moments vertically scrollable without moving the time column', async ({
  page,
}) => {
  await prepare(page);
  const player = '我的超长测试玩家名用于检查关键时刻列表';
  const unit = 'Stryker ICV Javelin Trophy';
  await page.route('**/__fixtures/rpc', async (route) => {
    if (route.request().postDataJSON().method !== 'matches.timeline') return route.fallback();
    const response = await route.fetch();
    const json = await response.json();
    const trade = json.value.data.moments.find(
      (m: { eventType: string }) => m.eventType === 'best-trade',
    );
    Object.assign(trade, { player, unit });
    await route.fulfill({ response, json });
  });
  await page.goto('/#archive/match/10205642/timeline');
  const list = page.getByTestId('moment-list');
  const trade = list.getByTestId('moment').filter({ hasText: player });
  for (const width of [1333, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await trade.press('Enter');
    await expect(trade).toHaveAttribute('aria-pressed', 'true');
    await expect(trade.getByTitle(new RegExp(player))).toHaveAttribute('title', /投入 .* · 击毁 /);
    await expect(trade.getByTitle(new RegExp(unit))).toHaveAttribute('title', /×$/);
    const time = trade.getByText(/^\d\d:\d\d$/);
    const before = await geometry(time);
    await list.getByTestId('moment').last().press('Enter');
    await expect(list.getByTestId('moment').last()).toBeFocused();
    const scroll = await list.evaluate((node) => {
      node.scrollLeft = node.scrollWidth;
      return {
        left: node.scrollLeft,
        overflow: node.scrollWidth - node.clientWidth,
        top: node.scrollTop,
      };
    });
    expect(scroll.top).toBeGreaterThan(0);
    expect(scroll.left).toBe(0);
    expect(scroll.overflow).toBe(0);
    expect((await geometry(time))[0]).toBe(before[0]);
  }
});

for (const [width, language] of [
  [390, 'zh'],
  [1077, 'zh'],
  [1440, 'zh'],
  [414, 'en'],
  [1440, 'en'],
] as const) {
  test(
    'locks archived report, replay toolbar and plot while each API resolves at ' +
      width +
      ' ' +
      language,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      const hold = await prepare(page, language);
      const showArchive = hold('matches.list');
      await page.goto('/#archive');
      const first = page.locator('.archive-card').first();
      await expect(first.locator('.archive-card-title [data-slot=skeleton]')).toBeVisible();
      const queuedCard = await geometry(first);
      const lastPlayer = first.locator('.archive-card-players li').last();
      const queuedPlayer = await geometry(lastPlayer);
      showArchive();
      const card = page.locator('.archive-card-map[data-match-open="10006836"]');
      await expect(card).toBeVisible();
      expect(await geometry(first)).toEqual(queuedCard);
      expect(await geometry(lastPlayer)).toEqual(queuedPlayer);
      const showDetails = hold('matches.detail', 'replays.list');
      await card.click();
      const score = page.locator('.match-scoreboard-grid');
      await expect(page.locator('.match-overview')).toContainText('Oil refinery');
      await expect(page.locator('.match-outcome')).toHaveText(/-14\.94\s*ELO/);
      await expect(page.locator('.match-outcome')).toHaveCSS('white-space', 'nowrap');
      const crumb = page.locator('.topbar [data-slot=breadcrumb-page]');
      await expect(crumb).toContainText('10006836');
      expect(await crumb.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      const before = await geometry(score);
      const result = page.waitForResponse(
        (res) =>
          res.url().endsWith('/__fixtures/rpc') &&
          res.request().postDataJSON().method === 'matches.detail',
      );
      showDetails();
      await result;
      await expect(page.locator('.match-overview')).toContainText('#10006836');
      await expect(score.locator('table[aria-busy=true]')).toHaveCount(0);
      expect(await geometry(score)).toEqual(before);
      const showReplay = hold('matches.timeline');
      await page
        .getByTestId('match-detail-views')
        .getByRole('tab', { name: language === 'zh' ? '时间线' : 'Timeline', exact: true })
        .click();
      const loading = page.getByTestId('timeline-loading');
      await expect(loading.getByTestId('timeline-views').locator('[role=tab]')).toHaveCount(5);
      await expect(loading).toContainText(language === 'zh' ? '关键时刻' : 'Key moments');
      await expect(loading).toContainText(language === 'zh' ? '击毁记录' : 'Kill log');
      await expect(loading.locator('[data-slot=skeleton]')).not.toHaveCount(0);
      expect(
        await loading
          .locator('[data-slot=skeleton]')
          .evaluateAll((nodes) => Math.max(...nodes.map((n) => n.getBoundingClientRect().height))),
      ).toBeLessThan(36);
      const tools = await geometry(loading.getByTestId('scale-control'));
      const plot = await geometry(loading.getByTestId('timeline-wait-plot'));
      const baseline = await axes(loading, true);
      const totals = await geometry(loading.getByTestId('plot-totals'));
      const ledger = await geometry(loading.getByTestId('ledger-toolbar'));
      const labels = await geometry(
        loading.locator('[data-testid=ledger-key]:visible, [data-testid=ledger-columns]:visible'),
      );
      const momentBox = await geometry(
        loading.getByTestId('waiting-moment-list').locator(':scope > *').first(),
      );
      showReplay();
      const view = page.getByTestId('replay-analysis');
      await expect(view.getByTestId('force-chart')).toBeVisible();
      expect(await geometry(view.getByTestId('scale-control'))).toEqual(tools);
      const loaded = await geometry(view.getByTestId('force-chart'));
      const end = await axes(view, false);
      const currentMoment = await geometry(view.getByTestId('moment').first());
      const finalLabels = await geometry(
        view.locator('[data-testid=ledger-key]:visible, [data-testid=ledger-columns]:visible'),
      );
      for (const [before, after] of [
        [totals, await geometry(view.getByTestId('plot-totals'))],
        [ledger, await geometry(view.getByTestId('ledger-toolbar'))],
        [labels, finalLabels],
        [momentBox.slice(2), currentMoment.slice(2)],
      ] as const)
        for (let index = 0; index < before.length; index++)
          expect(
            Math.abs(after[index]! - before[index]!),
            JSON.stringify({ before, after }),
          ).toBeLessThanOrEqual(2);
      for (const key of ['value', 'loss', 'moments'] as const)
        for (let i = 0; i < 3; i++)
          expect(
            Math.abs(baseline[key][i]! - end[key][i]!),
            JSON.stringify({ key, baseline, end }),
          ).toBeLessThanOrEqual(2);
      for (let i = 0; i < 4; i++)
        expect(
          Math.abs(loaded[i]! - plot[i]!),
          JSON.stringify({ plot, loaded }),
        ).toBeLessThanOrEqual(2);
      await expect(page.locator('.match-detail-page')).toBeVisible();
      expect(await view.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
    },
  );
}

for (const width of [390, 1440]) {
  test(
    'reserves personal statistics and deck discovery without shifting the following card at ' +
      width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      const hold = await prepare(page);
      await page.goto('/#players');
      const search = page.locator('#player-search');
      await search.fill('8863');
      await search.press('Enter');
      const showReport = hold('players.report');
      await page.locator('[data-player-select="8863"]').first().click();
      const report = page.locator('.player-report-panel');
      await expect(report).toContainText('2,369');
      await expect(report.getByRole('region', { name: '官方统计' })).toHaveAttribute(
        'aria-busy',
        'true',
      );
      const before = await geometry(report.locator('.profile-analysis-grid'));
      const recent = await geometry(report.locator('.report-match-table'));
      const amount = await geometry(report.locator('.profile-unit-table thead th').nth(1));
      const identity = await geometry(report.locator('.report-identity-meta'));
      showReport();
      await expect(report.getByRole('region', { name: '官方统计' })).toContainText('790');
      expect(await geometry(report.locator('.profile-analysis-grid'))).toEqual(before);
      expect(await geometry(report.locator('.report-match-table'))).toEqual(recent);
      expect(await geometry(report.locator('.profile-unit-table thead th').nth(1))).toEqual(amount);
      expect(await geometry(report.locator('.report-identity-meta'))).toEqual(identity);
      const showFiles = hold('decks.list');
      await page.goto('/#decks');
      await expect(page.locator('#back-decks')).toHaveAttribute('aria-busy', 'true');
      const card = page.locator('.deck-columns [data-slot=card]').nth(1);
      const queued = await geometry(card);
      showFiles();
      await expect(page.locator('#back-decks')).toHaveAttribute('aria-busy', 'false');
      expect(await geometry(card)).toEqual(queued);
    },
  );
}

test('keeps the real terrain visible while the larger stream is pending and preserves it through refresh', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1050 });
  let release!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  await prepare(page);
  await page.route('**/__fixtures/rpc', async (route) => {
    const { method, input } = route.request().postDataJSON();
    if (method !== 'matches.timeline') return route.fallback();
    if (input.includeStream) {
      await gate;
      return route.fallback();
    }
    const res = await route.fetch(),
      json = await res.json(),
      data = json.value.data;
    data.streamStatus = 'deferred';
    delete data.streamOrigin;
    for (const event of data.replayDeaths) {
      event.position = null;
      delete event.track;
    }
    await route.fulfill({ response: res, json });
  });
  await page.goto('/#archive/match/10006426/timeline');
  await expect(page.getByTestId('force-chart')).toBeVisible();
  await page.getByTestId('view-map').click();
  const base = page.getByTestId('map-terrain');
  await expect(base).toHaveAttribute('data-scene', 'baltiisk');
  const waiting = await geometry(base);
  await expect(page.getByTestId('loss-map')).toHaveCount(0);
  await expect(page.getByTestId('loss-times')).toHaveCount(0);
  release();
  await expect(page.getByTestId('loss-map')).toBeVisible();
  expect(await geometry(base)).toEqual(waiting);
  await page.getByTestId('view-settlement').click();
  await expect(page.getByTestId('replay-analysis').getByRole('searchbox')).toHaveCount(1);
  await page.getByRole('searchbox').fill('163785');
  await expect(
    page.getByTestId('unit-record').locator('svg[data-icon="RuSu57Icon"]').first(),
  ).toBeVisible();
  const options = page.getByTestId('unit-loadout');
  await expect(options.getByRole('listitem')).toHaveCount(2);
  await expect(options.getByRole('button', { name: /参考加价/ })).toContainText('+170');
  await expect(options).toContainText('前弹舱');
  await expect(options).toContainText('Kh-58UShK');
  await expect(options.locator('svg[data-icon="WeaponKab500Icon"]')).toBeVisible();
  await expect(options.locator('svg[data-icon="WeaponKh58UshkIcon"]')).toBeVisible();
  await expect(options).toContainText('+80');
});

for (const width of [390, 1077, 1440]) {
  test(
    'keeps ban pagination, long-name rows and community flag columns aligned at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 1050 });
      const hold = await prepare(page);
      const resume = hold('bans.list');
      await page.goto('/#bans');
      const wrap = page.locator('.bans-table');
      await expect(wrap.locator('[data-slot=skeleton]').first()).toBeVisible();
      await expect(wrap.getByRole('columnheader')).toHaveText([
        '玩家',
        'ELO',
        '最近相遇',
        '封禁记录时间',
      ]);
      const identity = wrap.locator('tbody tr:first-child td:first-child');
      const playerCell = await geometry(identity);
      await expect(identity.locator('[data-slot=skeleton]')).toHaveCount(2);
      const frame = await geometry(wrap);
      const eighth = await geometry(wrap.locator('tbody tr').nth(7));
      const first = await geometry(wrap.locator('tbody tr').first());
      resume();
      await expect(wrap.locator('.ban-player-button').first()).toBeVisible();
      expect(await geometry(identity)).toEqual(playerCell);
      const name = await geometry(identity.locator('strong'));
      const id = await geometry(identity.getByText(/^#\d+$/));
      expect(id[0]).toBe(name[0]);
      expect(id[1]).toBeGreaterThanOrEqual(name[1]! + name[3]!);
      if (width >= 1077)
        expect(await wrap.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
      expect(await geometry(wrap)).toEqual(frame);
      expect(await geometry(wrap.locator('tbody tr').first())).toEqual(first);
      expect(await geometry(wrap.locator('tbody tr').nth(7))).toEqual(eighth);
      const show = hold('bans.traces');
      await page.getByRole('tab', { name: '社区标记', exact: true }).click();
      const marks = page.getByRole('region', { name: '社区标记' });
      await expect(marks.locator('[data-slot=skeleton]').first()).toBeVisible();
      const cells = async () =>
        marks.locator('tbody tr:first-child td').evaluateAll((items) =>
          items.map((el) => {
            const r = el.getBoundingClientRect();
            return [r.x, r.y, r.width, r.height].map(Math.round);
          }),
        );
      const waiting = await cells();
      expect(waiting[0]).toEqual(playerCell);
      show();
      await expect(marks).toContainText('#31462');
      expect(await cells()).toEqual(waiting);
    },
  );
}

test('a refresh keeps the inspected frontier, axis and selection in place', async ({ page }) => {
  await page.setViewportSize({ width: 1077, height: 1000 });
  const hold = await prepare(page);
  await page.goto('/#archive/match/10006836/timeline');
  await page.getByTestId('view-scatter').click();
  const pick = page.getByTestId('pareto-list').getByRole('button').filter({ hasText: '1,080' });
  await pick.click();
  const resume = hold('matches.timeline');
  const before = await geometry(pick);
  await page.locator('.match-detail-navigation button').last().click();
  await expect(page.getByTestId('match-timeline')).toHaveAttribute('aria-busy', 'true');
  await expect(pick).toHaveAttribute('aria-pressed', 'true');
  expect(await geometry(pick)).toEqual(before);
  resume();
  await expect(page.getByTestId('match-timeline')).toHaveAttribute('aria-busy', 'false');
  expect(await geometry(pick)).toEqual(before);
  await expect(pick).toHaveAttribute('aria-pressed', 'true');
});
