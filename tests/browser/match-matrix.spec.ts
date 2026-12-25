import { test, expect, type Page } from '@playwright/test';

async function openMatrix(page: Page, fid = '10267773') {
  await page.setViewportSize({ width: 1218, height: 1000 });
  await page.goto('/#archive/match/' + fid);
  await page.getByRole('tab', { name: '交战关系' }).click();
  const matrix = page.getByTestId('review-matrix');
  const records = page.getByTestId('review-records');
  const cells = matrix.locator('[data-pair]');
  await expect(cells).toHaveCount(25);
  return {
    matrix,
    cells,
    records,
    count: records.getByTestId('record-count'),
    rows: records.getByTestId('timeline-death-row'),
  };
}

test('fixed team colors swap the Bravo palette without changing the matchup perspective', async ({
  page,
}) => {
  const { matrix, cells, records } = await openMatrix(page, '10267198');
  const selected = cells.and(page.locator('[aria-pressed=true]'));
  const bravo = matrix.getByText('Bravo', { exact: true });
  const alpha = matrix.getByText('Alpha', { exact: true });
  const legend = () =>
    matrix
      .locator('[data-swatch]')
      .evaluateAll((items) =>
        items
          .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
          .map((el) => getComputedStyle(el).backgroundColor),
      );
  const original = await selected.getAttribute('aria-label');
  const colors = await legend();
  const opener = page.locator('.settings-button');
  const group = page.getByRole('group', { name: '阵营配色' });
  async function setScheme(scheme: 'fixed' | 'relative') {
    const toggle = page.locator('button[aria-controls="workspace-sidebar"][aria-expanded]');
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    await opener.click();
    const search = page.getByRole('dialog', { name: '设置' }).getByRole('searchbox');
    await search.fill('Bravo');
    await search.press('Enter');
    await expect(group).toBeInViewport();
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/__fixtures/rpc') &&
        response.request().postDataJSON().input?.teamColorScheme === scheme,
    );
    const option = group.getByRole('button', {
      name: scheme === 'fixed' ? '按阵营代号' : '按敌我',
    });
    await option.click();
    await expect(option).toHaveAttribute('aria-pressed', 'true');
    expect((await saved).ok()).toBe(true);
    await page.keyboard.press('Escape');
    await expect(group).toBeHidden();
  }
  await expect(bravo).toHaveClass(/text-ally/);
  await setScheme('fixed');
  await expect(bravo).toHaveClass(/text-enemy/);
  await expect(alpha).toHaveClass(/text-ally/);
  expect(await legend()).toEqual([...colors].reverse());
  await expect(selected).toHaveAttribute('aria-label', original!);
  await records.getByRole('tab', { name: '击毁', exact: true }).click();
  await expect(records.getByTestId('kill-attacker').first()).toHaveClass(/bg-enemy/);
  await expect(records.getByTestId('record-count')).toHaveText('28');
  await page.reload();
  await page.getByRole('tab', { name: '交战关系' }).click();
  await expect(bravo).toHaveClass(/text-enemy/);
  await setScheme('relative');
  await expect(bravo).toHaveClass(/text-ally/);
  expect(await legend()).toEqual(colors);
});

test('the matrix combines only selected pairs, supports reversible box selection and keeps group boundaries', async ({
  page,
}) => {
  const { matrix, cells, records, count, rows } = await openMatrix(page);
  const selected = () =>
    matrix
      .locator('[data-pair][aria-pressed=true]')
      .evaluateAll((nodes) => nodes.map((n) => Number(n.getAttribute('data-pair'))));
  const center = async (i: number) => {
    const box = (await cells.nth(i).boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  await cells.nth(1).click();
  await cells.nth(4).click({ modifiers: ['Control'] });
  expect(await selected()).toEqual([1, 4]);
  await cells.nth(1).click({ modifiers: ['Control'] });
  expect(await selected()).toEqual([4]);
  await cells.nth(4).click();
  await cells.nth(7).click({ modifiers: ['Shift'] });
  expect(await selected()).toEqual([4, 5, 6, 7]);
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await selected()).toEqual([4, 5, 6]);
  await page.keyboard.press('Control+Space');
  expect(await selected()).toEqual([4, 5]);
  await page.mouse.move(...(await center(13)));
  await page.mouse.down();
  await page.mouse.move(...(await center(6)), { steps: 6 });
  await expect(matrix.getByTestId('matrix-box')).toBeVisible();
  await page.mouse.up();
  expect(await selected()).toEqual([6, 7, 8, 11, 12, 13]);
  await expect(count).toHaveText('33');
  await expect(records).toContainText('1,615 ∶ 3,845');
  await expect(rows).toHaveCount(33);
  await page.mouse.move(...(await center(0)));
  await page.mouse.down();
  await page.mouse.move(...(await center(20)), { steps: 3 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await selected()).toEqual([6, 7, 8, 11, 12, 13]);
  await cells.nth(6).press('Control+a');
  expect(await selected()).toHaveLength(25);
  await expect(count).toHaveText('250');
  await expect(records).toContainText('15,370 ∶ 17,670');
  await records.getByTestId('ledger-time').click();
  await expect(rows).toHaveCount(100);
  await records.getByRole('button', { name: '查看全部 250 条交战' }).click();
  await expect(rows).toHaveCount(250);
  const ids = await rows.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-victim')));
  expect(new Set(ids).size).toBe(250);
  for (const [name, n] of [
    ['击毁', 129],
    ['被击毁', 121],
    ['全部', 250],
  ] as const) {
    await records.getByRole('tab', { name, exact: true }).click();
    await expect(count).toHaveText(String(n));
    await expect(rows).toHaveCount(100);
  }
  await matrix.getByRole('tab', { name: '损失价值' }).click();
  expect(await selected()).toHaveLength(25);
  await matrix.getByRole('button', { name: '取消全选' }).click();
  await expect(records).toHaveCount(0);
  await cells.nth(0).click();
  await expect(records).toContainText('双方没有直接击毁记录');
});

for (const [fid, team, kills, lost] of [
  ['10267773', 0, 10, 13],
  ['10267198', 1, 28, 18],
] as const) {
  test('the attacker stays left and colors follow the local side in ' + fid, async ({ page }) => {
    const { matrix, records, rows, count } = await openMatrix(page, fid);
    await expect(rows).toHaveCount(kills + lost);
    const ledger = records.getByTestId('kill-ledger');
    await expect(ledger).not.toContainText(/#\d+/);
    await expect(ledger.locator('[data-team]')).not.toHaveCount(0);
    await expect(ledger.locator('[title*="#"]')).toHaveCount(0);
    for (const [name, n, attacker] of [
      ['被击毁', lost, 1 - team],
      ['击毁', kills, team],
    ] as const) {
      await records.getByRole('tab', { name, exact: true }).click();
      await expect(count).toHaveText(String(n));
      await expect(rows).toHaveCount(n);
      const groups = ledger.getByTestId('kill-group');
      const left = groups.first().getByTestId('kill-attacker');
      const right = groups.first().getByTestId('timeline-target').first();
      expect((await left.boundingBox())!.x).toBeLessThan((await right.boundingBox())!.x);
      await expect(
        ledger.getByTestId('kill-attacker').locator('[data-team]').first(),
      ).toHaveAttribute('data-team', String(attacker));
      const wrong = await ledger.locator('[data-team]').evaluateAll((nodes, team) => {
        const ctx = document.createElement('canvas').getContext('2d')!;
        return nodes.filter((n) => {
          ctx.fillStyle = getComputedStyle(n.parentElement!.querySelector('strong')!).color;
          ctx.fillRect(0, 0, 1, 1);
          const [r, , b] = ctx.getImageData(0, 0, 1, 1).data;
          return Number(n.getAttribute('data-team')) === team ? b! <= r! : r! <= b!;
        }).length;
      }, team);
      expect(wrong).toBe(0);
    }
    await records.getByRole('tab', { name: '被击毁' }).click();
    const attacker = records.getByTestId('kill-attacker').first();
    await attacker.click();
    await expect(
      page
        .getByRole('dialog', { name: '单位战果详情' })
        .locator('.text-enemy [data-unit-class]')
        .first(),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(attacker).toBeFocused();
    await page.setViewportSize({ width: 1218, height: 1550 });
    const tall = (await matrix.locator('[data-pair]').first().boundingBox())!.height;
    await page.setViewportSize({ width: 1218, height: 720 });
    await expect
      .poll(async () => (await matrix.locator('[data-pair]').first().boundingBox())!.height)
      .toBeLessThan(tall);
    await expect(rows).toHaveCount(lost);
  });
}
