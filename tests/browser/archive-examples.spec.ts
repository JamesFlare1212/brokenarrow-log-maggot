import { expect, test } from '@playwright/test';

test('archive versions show the actual patch and explain fallback without opening the match', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1077, height: 1312 });
  await page.route('**/__fixtures/rpc', async (route) => {
    if (route.request().postDataJSON().method !== 'matches.list') return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    const future = body.value.find((row: { fid: string }) => row.fid === '10284876');
    future.clientVersion = '1.5.0.3';
    await route.fulfill({ response, json: body });
  });
  await page.goto('/#archive');
  const card = page
    .locator('.archive-card')
    .filter({ has: page.locator('[data-match-open="10284876"]') });
  const version = card.getByRole('button', { name: '游戏版本 v1.5.0.3' });
  await expect(version).toHaveAttribute('data-variant', 'warning');
  await expect(version).toHaveText('v1.5.0.3');
  await version.hover();
  await expect(page.getByRole('tooltip')).toContainText('已回退到 v1.5.0.2');
  await version.click();
  await expect(page.getByRole('dialog')).toContainText('本地缺少该版本');
  await expect(page).toHaveURL(/#archive$/);
  await page.keyboard.press('Escape');
  await version.focus();
  await expect(version).toBeFocused();
  await expect(card.locator('.archive-card-time')).toContainText('19:01');
  await expect(
    page
      .locator('.archive-card')
      .filter({ has: page.locator('[data-match-open="10285126"]') })
      .getByTitle('游戏版本'),
  ).toHaveText('v1.5.0.2');
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(version).toBeVisible();
    expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('local replays and the two public samples open through ordinary archive cards as JamesFlare', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto('/#archive');
  for (const [fid, map, value] of [
    ['10285126', 'Kaliningrad', '3,210'],
    ['10284876', 'Parnu', '2,210'],
    ['10284444', 'Dam', '8,720'],
    ['10267773', 'Baltiisk', '2,115'],
    ['10267198', 'Airport', '2,350'],
    ['10266722', 'Airbase', '2,565'],
    ['10205642', 'NuclearLenin', '6,340'],
    ['10205196', 'Oil refinery', '6,125'],
  ] as const) {
    const card = page.locator('.archive-card-map[data-match-open="' + fid + '"]');
    await expect(card).toHaveText(map);
    await expect(page.locator('.archive-card').filter({ has: card })).toContainText('JamesFlare');
    await card.click();
    const mine = page.locator('.match-scoreboard-grid tr[data-self="true"]');
    await expect(mine).toHaveCount(1);
    await expect(mine).toContainText('JamesFlare');
    await expect(mine).toContainText(value);
    await expect(page.locator('.match-scoreboard-grid')).not.toContainText('ReMonarch');
    await page.getByTestId('match-detail-views').getByRole('tab', { name: '时间线' }).click();
    await page.getByTestId('view-map').click();
    await expect(page.getByTestId('loss-map')).toBeVisible();
    await expect(page.getByTestId('map-terrain')).toBeVisible();
    await page.getByTestId('view-settlement').click();
    const report = page.getByTestId('unit-record');
    await expect(report.getByTestId('kill-ledger')).toBeVisible();
    await expect(report).not.toContainText(/Alpha|Bravo/);
    await page.goto('/#archive');
  }
});

test('keeps a visible SVG in every frontier row, including the four-digit returns', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1077, height: 1312 });
  await page.goto('/#archive/match/10006836/timeline');
  await page.getByTestId('view-scatter').click();
  const list = page.getByTestId('pareto-list');
  const rows = list.locator('button');
  const targets = [
    ['Patriot PAC-2', '1,080'],
    ['S-400 Triumph', '2,155'],
  ] as const;
  for (const [unit, value] of targets) {
    const row = rows.filter({ hasText: unit }).filter({ hasText: value });
    await row.scrollIntoViewIfNeeded();
    await expect(row.locator('svg[data-icon]')).toBeVisible();
    await expect(row.locator('svg[data-icon] path')).toHaveCount(1);
    await row.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');
  }
  for (const width of [1077, 1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(list.locator('svg[data-icon]')).toHaveCount(await rows.count());
    await expect
      .poll(() =>
        rows.evaluateAll((buttons) =>
          buttons.every((button) => {
            const svg = button.querySelector('svg[data-icon]')?.getBoundingClientRect();
            return (
              !!svg &&
              svg.width >= 23 &&
              svg.height >= 11 &&
              button.scrollWidth <= button.clientWidth + 1
            );
          }),
        ),
      )
      .toBe(true);
  }
});
