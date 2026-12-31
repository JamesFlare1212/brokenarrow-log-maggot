import { expect, test, type Locator } from '@playwright/test';
import { showRecordedMatches } from './recorded-matches';

test('match reviews start on the specified pages, use recorded awards, and open the original timeline at the selected kill', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1260, height: 900 });
  let requests = 0;
  page.on('request', (r) => {
    if (r.url().endsWith('/__fixtures/rpc') && r.postDataJSON().method === 'matches.timeline')
      requests++;
  });
  await page.goto('/#archive/match/10267773');
  const primary = page.getByTestId('match-detail-views');
  const secondary = page
    .getByTestId('review-tabs')
    .getByRole('tablist', { name: /^(双方对照|个人复盘|交战关系)$/ });
  const open = (name: string) => primary.getByRole('tab', { name, exact: true }).click();
  const select = (name: string) => secondary.getByRole('tab', { name, exact: true }).click();
  const current = () => secondary.locator('[role="tab"][aria-selected="true"]');
  await expect(primary.getByRole('tab')).toHaveText(['双方对照', '个人复盘', '交战关系', '时间线']);
  await expect(current()).toHaveText('战绩总览');
  await expect(page.getByTestId('team-comparison')).toContainText('2,300');
  await expect(page.getByRole('button', { name: '称号与评分' })).toHaveCount(0);
  const scoreboard = page.locator('.match-scoreboard-grid');
  await expect(scoreboard.locator('.match-award-button')).toHaveCount(8);
  await scoreboard.getByRole('button', { name: '爱兵如子' }).click();
  await expect(page.locator('[data-slot=popover-content] .match-award-evidence')).toContainText(
    '2.58',
  );
  await page.keyboard.press('Escape');
  await scoreboard
    .getByRole('button', { name: 'JamesFlare', exact: true })
    .click({ position: { x: 16, y: 14 } });
  await expect(scoreboard.locator('.match-player-expanded')).toHaveCount(1);
  await expect(scoreboard.getByRole('button', { name: '个人复盘' })).toHaveCount(0);
  await select('作战效率');
  await open('个人复盘');
  await expect(current()).toHaveText('支援贡献');
  const personal = page.getByTestId('personal-review');
  await expect(personal).toContainText('+4,063');
  await expect(personal).toContainText('4,744');
  const chooser = personal.getByRole('button', { name: /选择复盘玩家/ });
  await chooser.click();
  await expect(page.getByRole('menuitemradio')).toHaveCount(10);
  await expect(page.getByRole('menuitemradio', { name: /JamesFlare.*Alpha/ })).toBeVisible();
  await page.getByRole('menuitemradio', { name: /SolidSnake.*Bravo/ }).click();
  await expect(chooser).toContainText('SolidSnake');
  for (const n of ['1,339', '1,208', '+131']) await expect(personal).toContainText(n);
  await chooser.click();
  await page.getByRole('menuitemradio', { name: /JamesFlare.*Alpha/ }).click();
  expect(requests).toBe(0);
  await open('交战关系');
  await expect(current()).toHaveText('交战矩阵');
  const matrix = page.getByTestId('review-matrix');
  await expect(matrix).toContainText('250 次击毁');
  await expect(matrix.locator('[data-pair]')).toHaveCount(25);
  const exchanges = page.getByTestId('review-records');
  const firstGroup = exchanges.getByTestId('kill-group').first();
  await expect(firstGroup.getByTestId('kill-attacker')).toContainText('Ka-50Sh Akula');
  await expect(firstGroup.getByTestId('kill-subtotal')).toContainText('275');
  await expect(firstGroup.getByTestId('timeline-target')).toHaveCount(3);
  const dialog = page.getByRole('dialog', { name: '单位战果详情' });
  const inspect = async (button: Locator, unit: string) => {
    await button.click();
    await expect(dialog.getByRole('heading', { name: unit, exact: true })).toBeVisible();
    await expect(dialog.getByTestId('net-equation')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
  };
  await inspect(firstGroup.getByTestId('kill-attacker'), 'Ka-50Sh Akula');
  await inspect(firstGroup.getByTestId('timeline-target').first(), 'CV-22B Osprey');
  await expect(current()).toHaveText('交战矩阵');
  await exchanges.getByTestId('ledger-time').click();
  await expect(exchanges.getByTestId('kill-attacker')).toHaveCount(23);
  await expect(exchanges.getByTestId('timeline-death-row')).toHaveCount(23);
  await expect(exchanges.getByTestId('kill-ledger').locator('[aria-expanded]')).toHaveCount(0);
  await matrix.locator('[data-pair="5"]').press('ArrowRight');
  await expect(matrix.locator('[data-pair="6"]')).toHaveAttribute('aria-pressed', 'true');
  await matrix.getByRole('tab', { name: '击杀价值', exact: true }).click();
  await expect(matrix.locator('[data-pair="6"]')).toHaveText('590');
  await select('战果分布');
  await expect(page.getByTestId('review-distribution').locator('svg [role="button"]')).toHaveCount(
    10,
  );
  await select('后勤分工');
  const logistics = page.getByTestId('review-logistics');
  await expect(logistics.getByTestId('team-diagram')).toBeVisible();
  await expect(logistics).toContainText('14,532');
  await expect(logistics.getByText('队友间的补给收支')).toHaveCount(0);
  await open('双方对照');
  await expect(current()).toHaveText('作战效率');
  await open('个人复盘');
  await select('个人战绩');
  await expect(personal).toContainText('MiG-31BM');
  const top = personal.getByTestId('top-deployments');
  await expect(top.getByTestId('kill-group')).toHaveCount(3);
  await expect(top.getByTestId('timeline-target')).toHaveCount(4);
  await expect(top.locator('[aria-expanded]')).toHaveCount(0);
  await expect(top.getByTestId('kill-attacker').locator('strong[title]')).toHaveText([
    'MiG-31BM',
    'Su-25SM',
    'Su-25SM',
  ]);
  await inspect(top.getByTestId('kill-attacker').first(), 'MiG-31BM');
  await inspect(top.getByTestId('timeline-target').first(), 'F-22 Raptor');
  await expect(current()).toHaveText('个人战绩');
  await select('交战明细');
  const details = page.getByTestId('review-records');
  await expect(details).toContainText('1,310');
  await expect(details.getByTestId('kill-ledger')).toContainText('MiG-31BM');
  expect(requests).toBe(1);
  const mig = details.getByTestId('kill-group').filter({ hasText: 'MiG-31BM' }).first();
  await inspect(mig.getByTestId('kill-attacker'), 'MiG-31BM');
  await expect(current()).toHaveText('交战明细');
  await mig.getByRole('button', { name: '00:48', exact: true }).click();
  await page.mouse.move(2, 2);
  await expect(secondary).toHaveCount(0);
  await expect(primary.getByRole('tab', { name: '时间线' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByTestId('force-chart')).toHaveAttribute('aria-valuenow', '48');
  await expect(page.getByTestId('view-map')).toBeVisible();
  const playerFilter = page.getByRole('button', { name: /筛选玩家/ });
  for (const view of ['overview', 'life']) {
    if (view === 'life') await page.getByTestId('view-life').click();
    await playerFilter.click();
    await expect(page.getByRole('menuitemradio', { name: '全部玩家' })).toBeVisible();
    await expect(page.getByRole('menuitemradio', { name: /JamesFlare.*Alpha/ })).toBeVisible();
    await page.getByRole('menuitemradio', { name: /SolidSnake.*Bravo/ }).click();
    await expect(playerFilter).toContainText('SolidSnake');
  }
  await open('交战关系');
  await expect(current()).toHaveText('后勤分工');
});

test('matchup cells use the visible legend for gains, losses and neutral results', async ({
  page,
}) => {
  await page.goto('/#archive/match/10267773');
  await page.getByRole('tab', { name: '交战关系' }).click();
  const matrix = page.getByTestId('review-matrix');
  const legend = matrix.getByTestId('matrix-legend');
  await page.setViewportSize({ width: 320, height: 800 });
  const palette = () =>
    legend
      .locator('[data-swatch]')
      .evaluateAll((nodes) =>
        nodes
          .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
          .map((el) => getComputedStyle(el).backgroundColor),
      );
  const zero = legend.getByText('0', { exact: true });
  await expect(zero).toBeVisible();
  expect((await legend.boundingBox())!.height).toBe((await zero.boundingBox())!.height);
  await matrix.locator('[data-pair="3"]').press('ArrowRight');
  const last = matrix.locator('[data-pair="4"]');
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
  const colors = await palette();
  expect(new Set(colors).size).toBe(12);
  const losses = colors.slice(0, 6).reverse();
  const gains = colors.slice(6);
  for (const metric of ['净战果', '击杀价值', '损失价值']) {
    await matrix.getByRole('tab', { name: metric, exact: true }).click();
    const scale = await palette();
    expect(scale).toEqual(metric === '净战果' ? colors : metric === '击杀价值' ? gains : losses);
    const cells = await matrix
      .locator('[data-pair]')
      .evaluateAll((nodes) =>
        nodes.map((el) => ({ value: el.textContent, color: getComputedStyle(el).backgroundColor })),
      );
    if (metric === '击杀价值') {
      expect(cells.find((cell) => cell.value === '0')?.color).not.toBe(
        cells.find((cell) => cell.value === '·')?.color,
      );
    }
    for (const { value, color } of cells) {
      if (value === '·' || value === '0') expect(colors).not.toContain(color);
      else if (metric === '净战果') expect(value.startsWith('-') ? losses : gains).toContain(color);
      else expect(scale).toContain(color);
    }
  }
});

test('opponents list keeps inactive players selectable and explicit unit navigation follows the deployment', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1218, height: 850 });
  await page.goto('/#archive/match/10267773');
  await page.getByRole('tab', { name: '个人复盘' }).click();
  await page.getByRole('tab', { name: '交战明细' }).click();
  await page.getByRole('button', { name: /选择复盘玩家/ }).click();
  await page.getByRole('menuitemradio', { name: /Businka/ }).click();
  const summary = page.getByTestId('review-opponents');
  const active = summary.getByRole('button', { name: /WETGUY/ });
  await expect(active).toHaveAttribute('aria-pressed', 'true');
  await expect(active).toContainText('2,155');
  await expect(active).toContainText('+330');
  await expect(summary).toContainText('无直接击毁记录');
  await summary.getByRole('button', { name: 'SolidSnake' }).click();
  const record = page.getByTestId('review-records');
  await expect(record).toContainText('双方没有直接击毁记录');
  await active.click();
  const attacker = record.getByTestId('kill-attacker').first();
  const name = await attacker.locator('strong[title]').innerText();
  await attacker.press('Enter');
  const dialog = page.getByRole('dialog', { name: '单位战果详情' });
  await expect(dialog.getByRole('heading', { name, exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '在单位存续中定位' }).click();
  await expect(page.getByTestId('view-life')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-testid=life-row][data-selected=true]')).toContainText(name);
});

test('all three deployments remain expanded past twelve kills and nested details restore the final row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 980, height: 700 });
  await showRecordedMatches(page, ['10205196']);
  await page.goto('/#current');
  await page
    .locator('.recent-matches')
    .getByRole('button', { name: 'Oil refinery', exact: true })
    .click();
  const match = page.locator('.match-dialog');
  await match.getByRole('tab', { name: '个人复盘' }).click();
  await match.getByRole('tab', { name: '个人战绩' }).click();
  const top = match.getByTestId('top-deployments');
  await expect(top.getByTestId('kill-group')).toHaveCount(3);
  await expect(top.getByTestId('timeline-target')).toHaveCount(22);
  const last = top.getByTestId('timeline-target').last();
  await last.scrollIntoViewIfNeeded();
  await last.focus();
  const y = (await last.boundingBox())!.y;
  await last.press('Enter');
  const unit = page.getByRole('dialog', { name: '单位战果详情' });
  await expect(unit.getByRole('heading', { name: 'Sprut-SDM', exact: true })).toBeVisible();
  await unit.getByRole('button', { name: /Weapons Squad/ }).click();
  await expect(unit.getByRole('heading', { name: 'Weapons Squad', exact: true })).toBeVisible();
  await unit.getByRole('button', { name: '返回上一级' }).click();
  await expect(unit.getByRole('heading', { name: 'Sprut-SDM', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(unit).toHaveCount(0);
  await expect(last).toBeFocused();
  expect(Math.abs((await last.boundingBox())!.y - y)).toBeLessThanOrEqual(0.5);
});

test('missing replay data leaves report comparisons available and never displays an empty matchup as a zero', async ({
  page,
}) => {
  await page.goto('/#archive/match/9485138');
  await page.getByRole('tab', { name: '交战关系' }).click();
  await expect(page.getByText('本局缺少官方回放，无法还原逐次交战。')).toBeVisible();
  await expect(page.getByTestId('review-matrix')).toHaveCount(0);
  await page.getByRole('tab', { name: '战果分布' }).click();
  await expect(page.getByTestId('review-distribution')).toBeVisible();
});
