import { expect, test } from '@playwright/test';
test('logistics keeps official totals without inventing links, then retries just the flow', async ({
  page,
}, testInfo) => {
  let requests = 0;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/__fixtures/rpc', (route) => {
    if (route.request().postDataJSON().method === 'matches.supply' && ++requests === 1)
      return route.fulfill({ json: { value: { supply: null } } });
    return route.continue();
  });
  await page.goto('/#archive/match/10267773');
  await page.getByRole('tab', { name: '交战关系' }).click();
  expect(requests).toBe(0);
  await page.getByRole('tab', { name: '后勤分工' }).click();
  const card = page.getByTestId('supply-flow');
  await expect(card.getByTestId('supply-totals')).toContainText('7,219');
  await expect(card.getByTestId('team-diagram')).toHaveCount(0);
  await card.screenshot({ path: testInfo.outputPath('totals.png') });
  await card.getByRole('button', { name: '重试' }).click();
  await expect(card.getByTestId('team-diagram')).toBeVisible();
  await expect(card.getByTestId('supply-totals')).toHaveCount(0);
  expect(requests).toBe(2);
});

for (const width of [1077, 390])
  test.describe(`offline supply flows at ${width}`, () => {
    test.use({
      colorScheme: width === 390 ? 'light' : 'dark',
      viewport: { width, height: width === 390 ? 844 : 970 },
    });

    test('attribute captured supplies to both teams', async ({ page }, testInfo) => {
      for (const fid of ['10205642', '10267198']) {
        await page.goto('/#archive/match/' + fid);
        await page.getByRole('tab', { name: '交战关系' }).click();
        await page.getByRole('tab', { name: '后勤分工' }).click();
        const card = page.getByTestId('supply-flow');
        await expect(page.getByTestId('supply-captures')).toHaveCount(0);
        await expect(card.locator('svg[role="group"]')).toHaveCount(1);
        const diagram = card.getByTestId('team-diagram');
        const links = diagram.locator('[data-kind="capture"]');
        await page.mouse.move(1, 1);
        for (const i of [0, 1]) {
          if (i)
            await card
              .getByRole('tablist', { name: '补给阵营' })
              .getByRole('tab', { selected: false })
              .click();
          await expect(links).toHaveCount(5);
          await expect(diagram.locator('[data-kind="supply"]').first()).toBeVisible();
          const values = await links.evaluateAll((nodes) =>
            nodes.map((node) =>
              Number(
                node
                  .getAttribute('aria-label')!
                  .split(' · ')[1]!
                  .split(' ')[0]!
                  .replaceAll(',', ''),
              ),
            ),
          );
          expect(values.reduce((a, b) => a + b, 0)).toBe(fid === '10205642' ? 10107 : 12349);
          let events = 0;
          for (const link of await links.all()) {
            await expect(link.locator('path').first()).toHaveAttribute('fill', /^url\(#/);
            await link.press('Enter');
            await expect(link).toHaveAttribute('aria-pressed', 'true');
            events += await diagram.getByTestId('supply-capture-event').count();
            if (fid === '10205642') {
              await expect(card).not.toContainText('4,181');
              await expect(card).not.toContainText('37:46');
              await expect(card).not.toContainText('38:29');
            }
            await link.press('Escape');
            await expect(link).toHaveAttribute('aria-pressed', 'false');
          }
          expect(events).toBe(fid === '10205642' ? 5 : 7);
          if (fid === '10205642') {
            const link = diagram.getByRole('button', { name: 'Zola → LWOLFACE · 3,352' });
            const alpha =
              (await card.getByRole('tab', { name: 'Alpha' }).getAttribute('aria-selected')) ===
              'true';
            await link.press('Enter');
            await expect(card.getByTestId('supply-flow-detail')).toContainText(
              alpha ? '缴获' : '被夺',
            );
            await expect(card.getByTestId('supply-flow-detail')).toContainText('3,352');
            await link.press('Escape');
          }
          await card.evaluate((node) => node.scrollIntoView({ block: 'center' }));
          await card.screenshot({ path: testInfo.outputPath('flow-' + fid + '-' + i + '.png') });
          expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
            1,
          );
        }
      }
    });

    test('preserve team focus and flow details', async ({ page }, testInfo) => {
      for (const fid of ['10285126', '10284444', '10267773', '10266722']) {
        await page.goto('/#archive/match/' + fid);
        await page.getByRole('tab', { name: '交战关系' }).click();
        await page.getByRole('tab', { name: '后勤分工' }).click();
        const card = page.getByTestId('supply-flow');
        await expect(card).toBeVisible();
        await expect(card.getByTestId('team-diagram')).toBeVisible();
        const diagram = card.getByTestId('team-diagram');
        const outflow = await diagram.getByText('流出', { exact: true }).boundingBox();
        const inflow = await diagram.getByText('流入', { exact: true }).boundingBox();
        const plot = await diagram.getByRole('group', { name: '补给连线' }).boundingBox();
        expect(Math.abs(outflow!.x + outflow!.width - plot!.x)).toBeLessThan(1);
        expect(Math.abs(inflow!.x - plot!.x - plot!.width)).toBeLessThan(1);
        await expect(
          card.getByRole('tablist', { name: '补给阵营' }).getByRole('tab', { selected: true }),
        ).toHaveText(fid === '10285126' ? 'Bravo' : 'Alpha');
        const captures = card.locator('[data-kind="capture"]');
        if (fid === '10267773') {
          const source = diagram.getByRole('button', { name: 'JamesFlare 6,618' });
          await source.hover({ position: { x: 30, y: 10 } });
          const before = await source.boundingBox();
          await page.mouse.down();
          try {
            await source.evaluate(async (el) => {
              await Promise.all(el.getAnimations().map((animation) => animation.finished));
            });
            expect(await source.boundingBox()).toEqual(before);
          } finally {
            await page.mouse.up();
          }
          await page.mouse.move(1, 1);
          await expect(source).toHaveAttribute('aria-pressed', 'true');
          expect(await source.boundingBox()).toEqual(before);
          await expect(diagram.getByTestId('supply-flow-detail')).toContainText(
            /JamesFlare.*流出.*6,618/,
          );
          await source.press('Escape');
          await expect(source).toHaveAttribute('aria-pressed', 'false');
        }
        if (fid === '10285126') {
          const self = diagram.locator('[data-kind="self"]');
          await expect(self).toHaveCount(5);
          await expect(card.locator('dd')).toHaveText(['8,535', '58,334', '9', '26,672']);
          const own = diagram.getByRole('button', { name: 'Джуниор · 自用 · 8,015' });
          await own.press('Enter');
          await expect(own).toHaveAttribute('aria-pressed', 'true');
          await expect(diagram.getByTestId('supply-flow-detail')).toContainText(
            /Джуниор.*自用.*消耗 13,827 − 取自队友 5,812.*8,015.*58%/,
          );
          await card.screenshot({ path: testInfo.outputPath('self-use.png') });
          const toggle = card.getByRole('switch', { name: '显示自用' });
          await toggle.click();
          await expect(self).toHaveCount(0);
          await expect(diagram.getByRole('button', { name: '清除选择' })).toHaveCount(0);
          await expect(card.locator('dd')).toHaveText(['8,535', '58,334', '4', '26,672']);
          await toggle.press('Space');
          await expect(self).toHaveCount(5);
        }
        if (fid === '10284444') {
          await expect(captures).toHaveCount(2);
          await expect(card).toContainText('16,689');
          await card.getByRole('button', { name: '6 条有范围' }).click();
          await expect(card.getByTestId('supply-flow-detail')).toContainText('可行范围');
          await card.getByRole('button', { name: '清除选择' }).click();
          const detail = card.getByTestId('supply-flow-detail');
          const taken = card.getByRole('button', { name: '1827637330 → Joneszer · 2,115' });
          await taken.press('Enter');
          await expect(detail).toContainText(
            /1827637330.*Joneszer.*缴获.*33:30.*34:25.*被毁.*1,881.*2,115/,
          );
          await taken.press('Escape');
          const lost = card.getByRole('button', {
            name: 'infinityhacks → Random Scientist · 1,579',
          });
          await lost.press('Enter');
          await expect(detail).toContainText(
            /infinityhacks.*Random Scientist.*被夺.*37:40.*终场剩余.*1,579/,
          );
          await card.screenshot({ path: testInfo.outputPath('capture-' + fid + '.png') });
          await lost.press('Escape');
        } else await expect(captures).toHaveCount(0);
        await card.scrollIntoViewIfNeeded();
        expect(await card.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
        await card.screenshot({ path: testInfo.outputPath(fid + '.png') });
        const link = card.locator('svg g[role=button]').first();
        await link.focus();
        await link.press('Enter');
        await expect(link).toHaveAttribute('aria-pressed', 'true');
        await expect(card).toContainText('选中流向');
        await link.press('Escape');
        await expect(link).toHaveAttribute('aria-pressed', 'false');
        await card
          .getByRole('tablist', { name: '补给阵营' })
          .getByRole('tab', { selected: false })
          .click();
        if (fid === '10284444') {
          await card.locator('summary').click();
          await expect(card.getByRole('tab', { name: '按控制者' })).toHaveAttribute(
            'aria-selected',
            'true',
          );
          await expect(card).toContainText('未归属 0');
          await expect(card).toContainText('队内已归属 13,091 / 13,091');
          await expect(
            card.getByRole('button', { name: '1827637330 → Joneszer · 2,115 被夺' }),
          ).toHaveCount(1);
          await expect(
            card.getByRole('button', { name: 'infinityhacks → Random Scientist · 1,579 缴获' }),
          ).toHaveCount(1);
          await card.screenshot({ path: testInfo.outputPath('mixed.png') });
          await card.getByRole('tab', { name: '按出资比例' }).click();
          await expect(card).toContainText('1,880');
          await expect(captures).toHaveCount(2);
          await card.getByRole('tab', { name: '按控制者' }).click();
          await expect(card).toContainText('未归属 0');
        }
        await expect(
          card.getByRole('tablist', { name: '补给阵营' }).getByRole('tab', { selected: true }),
        ).toHaveText(fid === '10285126' ? 'Alpha' : 'Bravo');
        expect(await card.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
      }
    });
  });
