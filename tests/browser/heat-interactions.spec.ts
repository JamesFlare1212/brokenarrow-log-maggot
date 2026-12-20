import { test, expect } from '@playwright/test';

test('the chosen interval, peak and selected player survive a narrow viewport and keyboard movement', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/#archive/match/10006836/timeline');
  await page.getByTestId('view-map').click();
  const matrix = page.getByTestId('time-grid');
  const selected = matrix.locator('[aria-pressed=true]');
  await expect(matrix).toHaveAttribute('data-step', '180');
  await expect(selected).toHaveAttribute('data-value', '6820');
  await expect(selected).toHaveAttribute('aria-label', /39:00–42:00/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(matrix).toHaveAttribute('data-step', '180');
  await expect(selected).toHaveAttribute('data-value', '6820');
  expect(await matrix.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await selected.press('ArrowUp');
  await expect(selected).not.toHaveAttribute('data-row', '*');
  const player = await selected.getAttribute('data-row');
  const chosen = await selected.getAttribute('data-window');
  await page.getByTestId('scale-log').click();
  await expect(selected).toHaveAttribute('data-window', chosen!);
  await page.getByTestId('time-details').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('map-loss')).toHaveCount(
    Number(await selected.getAttribute('data-count')),
  );
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 960 });
  await expect(selected).toHaveAttribute('data-row', player!);
  await page.getByRole('button', { name: /时间粒度/ }).click();
  await page.getByRole('menuitemradio', { name: '每格 05:00' }).click();
  await expect(matrix).toHaveAttribute('data-step', '300');
  await expect(page.getByTestId('time-total')).toHaveText('48,565');
  await expect(selected).toHaveAttribute('data-value', '10905');
  await expect(selected).toHaveAttribute('aria-label', /40:00–45:00/);
});

test('mobile recovery is visible and copies the complete local game folder without exposing a username', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    let value = '';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          value = text;
        },
        readText: async () => value,
      },
    });
  });
  await page.goto('/#archive/match/10006836/timeline');
  await page.getByTestId('view-map').click();
  const read = page.getByTestId('map-retry');
  await expect(read).toBeVisible();
  await read.click();
  await expect(read).toBeEnabled();
  await page.getByTestId('time-show-map').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('map-terrain')).toHaveAttribute('data-scene', 'oil-refinery');
  await expect(dialog).toContainText('fight_10006836.replay.zip');
  await dialog.getByTestId('copy-download-directory').click();
  await expect(dialog.getByTestId('copy-download-directory')).toContainText('已复制');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    String.raw`%USERPROFILE%\AppData\LocalLow\SteelBalalaikaStudio\BrokenArrow\Downloads\Replays`,
  );
});

test('deployment identity stays separate from combat role, including friendly fire', async ({
  page,
}) => {
  await page.goto('/#archive/match/10006426/timeline');
  await page.getByTestId('view-settlement').click();
  const root = page.getByTestId('replay-analysis');
  await root.getByRole('searchbox').fill('163785');
  const ledger = root.getByTestId('unit-record').getByTestId('kill-ledger');
  await expect(ledger.getByTestId('ledger-columns')).toContainText('击毁方');
  await expect(ledger.getByTestId('ledger-columns')).toContainText('被毁单位');
  await expect(ledger.getByTestId('kill-attacker').locator('[data-team="1"]')).toHaveCount(1);
  await expect(ledger.getByTestId('kill-detail').locator('[data-team="0"]')).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 860 });
  await expect(ledger.getByTestId('ledger-key')).toBeVisible();
  await expect(
    root.getByTestId('unit-record').locator('svg[data-icon=RuSu57Icon]').first(),
  ).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 940 });
  await root.getByRole('searchbox').clear();
  await root.getByRole('searchbox').fill('164741');
  const friendly = root
    .getByTestId('unit-record')
    .getByTestId('kill-group')
    .filter({ hasText: '友伤' })
    .first();
  await expect(friendly).toBeVisible();
  const team = await friendly
    .getByTestId('kill-attacker')
    .locator('[data-team]')
    .getAttribute('data-team');
  await expect(
    friendly.getByTestId('kill-detail').filter({ hasText: '友伤' }).locator('[data-team]'),
  ).toHaveAttribute('data-team', team!);
});

test.describe('touch interaction and sticky time labels', () => {
  test.use({ viewport: { width: 414, height: 896 }, hasTouch: true });
  test('clips only complete tick labels and shows exactly one selected heat cell', async ({
    page,
  }) => {
    await page.route('**/__fixtures/rpc', async (route) => {
      if (route.request().postDataJSON().method !== 'app.bootstrap') return route.continue();
      const response = await route.fetch();
      const json = await response.json();
      Object.assign(json.value.config, { lang: 'en', themeMode: 'dark' });
      await route.fulfill({ response, json });
    });
    await page.goto('/#archive/match/10006836/timeline');
    await page.getByTestId('view-map').tap();
    const grid = page.getByTestId('time-grid');
    await expect(grid).toBeVisible();
    for (const left of [9999, 15, 86, 125, 0]) {
      await grid.evaluate((el, x) => {
        el.scrollLeft = x;
      }, left);
      await expect
        .poll(() =>
          grid.evaluate((el) => {
            const labels = Array.from(el.querySelectorAll<HTMLElement>('[data-time-tick]'));
            const track = labels[0]!.parentElement!;
            const x0 = track.previousElementSibling!.getBoundingClientRect().right;
            const x1 = track.nextElementSibling!.getBoundingClientRect().left;
            const visible = labels.filter(
              (label) => getComputedStyle(label).visibility !== 'hidden',
            );
            return (
              visible.length > 0 &&
              visible.every((label) => {
                const rect = label.getBoundingClientRect();
                return rect.left >= x0 && rect.right <= x1;
              })
            );
          }),
        )
        .toBe(true);
    }
    await grid.getByTestId('time-loss-cell').first().tap();
    await expect(grid.locator('[data-window][aria-pressed=true]')).toHaveCount(1);
    await page.goto('/#archive/match/10006426/timeline');
    await page.getByTestId('view-map').tap();
    const map = page.getByTestId('loss-map');
    await map.locator('[data-cell="I5"]').tap();
    await expect(map.getByRole('slider')).toHaveAttribute('aria-valuetext', /I5.*9,710/);
    await expect(map.getByTestId('map-hover')).toHaveCount(0);
  });
});
