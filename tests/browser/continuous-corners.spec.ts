import { expect, test, type Locator } from '@playwright/test';
import { expectCorners, expectPanelHeader } from './corner-geometry';

async function surface(node: Locator, radius: number) {
  await expect(node).toHaveCSS('corner-shape', 'superellipse(2)');
  await expect(node).toHaveCSS('border-radius', radius + 'px');
}

async function expectEnds(list: Locator, selector: string) {
  await expectCorners(list.first(), selector, ['TopLeft', 'BottomLeft']);
  await expectCorners(list.last(), selector, ['TopRight', 'BottomRight']);
}

for (const touch of [false, true]) {
  test.describe(touch ? 'narrow continuous corners' : 'desktop continuous corners', () => {
    test.use({
      viewport: { width: touch ? 390 : 1440, height: touch ? 870 : 1050 },
      hasTouch: touch,
      reducedMotion: 'reduce',
    });

    test('timeline frames stay in place through loading, navigation and selection', async ({
      page,
    }) => {
      let resume!: () => void;
      const gate = new Promise<void>((resolve) => {
        resume = resolve;
      });
      await page.route('**/__fixtures/rpc', async (route) => {
        const { method } = route.request().postDataJSON();
        if (method === 'matches.timeline') await gate;
        if (method !== 'app.bootstrap') return route.continue();
        const response = await route.fetch();
        const body = await response.json();
        Object.assign(body.value.config, {
          lang: 'zh',
          sidebarCollapsed: true,
          analyticsChoiceSaved: true,
          analyticsEnabled: false,
          themeMode: touch ? 'dark' : 'light',
        });
        await route.fulfill({ response, json: body });
      });
      const toolbar = async (root: Locator) => {
        const list = root.locator('[data-slot=tabs-list]').first();
        await expectEnds(list.locator('[role=tab]'), '[data-slot=tabs-list]');
        const group = root.getByTestId('scale-control');
        await expectEnds(group.locator('button'), '[data-testid=scale-control]');
        return Promise.all([list.boundingBox(), group.boundingBox()]);
      };
      await page.goto('/#archive/match/10205642/timeline');
      const pending = page.getByTestId('timeline-loading');
      let before;
      try {
        await expect(pending).toBeVisible();
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await expect(pending.getByTestId('scale-linear')).toBeDisabled();
        await surface(
          pending.getByTestId('waiting-moment-list').locator(':scope > div').first(),
          27,
        );
        await surface(pending.locator('[data-slot=skeleton]').first(), 9);
        before = await toolbar(pending);
      } finally {
        resume();
      }
      const root = page.getByTestId('replay-analysis');
      await expect(root.getByTestId('force-chart')).toBeVisible();
      await expect.poll(() => toolbar(root)).toEqual(before);
      await surface(root.getByTestId('moment').first(), 27);
      const checkMoment = async () => {
        if (!touch) {
          const divider = (id: string) =>
            root.getByTestId(id).evaluate((node) => node.getBoundingClientRect().bottom);
          expect(await divider('moment-header')).toBeCloseTo(await divider('selected-moment'), 1);
        }
        await expectCorners(
          root.getByTestId('moment-list').locator('[aria-pressed=true]'),
          '[data-slot=card]',
          ['BottomLeft', 'BottomRight'],
          0.5,
        );
      };
      await checkMoment();
      const loss = root.getByTestId('timeline-death-row').first();
      await expectCorners(loss.getByTestId('timeline-target'), '[data-testid=timeline-death-row]', [
        'TopLeft',
        'BottomLeft',
      ]);
      await expectCorners(loss.locator('button').last(), '[data-testid=timeline-death-row]', [
        'TopRight',
        'BottomRight',
      ]);
      const top = root.getByTestId('top-contributor').first();
      await surface(top, 27);
      await top.click();
      const dialog = page.getByRole('dialog');
      await expectPanelHeader(dialog, page.viewportSize()!.width, 10);
      await expect(dialog.locator('[data-slot=dialog-header] button')).toHaveCount(1);
      await expect(dialog.locator('.dialog-body [data-slot=card]')).toHaveCount(0);
      await surface(dialog.getByTestId('net-equation'), 18);
      await surface(dialog.getByTestId('unit-loadout').getByRole('list'), 18);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await root.getByTestId('view-scatter').click();
      await surface(root.getByTestId('pareto-list').locator('button').first(), 18);
      await surface(root.getByTestId('scatter-chart'), 18);
      await root.getByTestId('view-settlement').click();
      await surface(root.getByTestId('rank-unit').first(), 27);
      await surface(root.getByTestId('kill-attacker').first(), 27);
      await surface(root.getByTestId('kill-detail').first(), 27);
      await root.getByTestId('view-overview').click();
      const last = root.getByTestId('moment').last();
      await last.press('Enter');
      await expect(last).toBeFocused();
      await checkMoment();
      await root
        .getByTestId('moment')
        .filter({ hasText: 'happy8chimi' })
        .filter({ hasText: '连杀高光' })
        .first()
        .click();
      await root.getByRole('button', { name: '查看事件战损' }).click();
      await surface(root.getByTestId('loss-map'), 27);
      await expectEnds(root.getByTestId(/^domain-/), '[role=group]');
      await page.goto('/#archive/match/10006836/timeline');
      await page.getByTestId('view-map').click();
      await surface(page.getByTestId('time-loss-cell').first(), 9);
    });

    test('archive and ban lists share one clipping edge, including the overflow hint', async ({
      page,
    }) => {
      for (const path of ['archive', 'bans']) {
        await page.goto('/#' + path);
        if (path === 'archive')
          await page.getByRole('button', { name: /^(列表视图|List view)$/ }).click();
        const frame = page.locator('.page-' + path + ' .data-table-surface');
        const viewport = frame.locator('.data-table-scroll');
        await surface(frame, 36);
        await expect(viewport.locator('tbody tr').first()).toBeVisible();
        await expectCorners(viewport, '.data-table-surface', ['TopLeft', 'TopRight']);
        await viewport.focus();
        await expect(viewport).toBeFocused();
        if (touch) {
          await expect(frame.locator('.table-overflow-hint')).toBeVisible();
          await expect(viewport).toHaveCSS('border-bottom-left-radius', '0px');
        } else {
          await expectCorners(viewport, '.data-table-surface', ['BottomLeft', 'BottomRight']);
        }
      }
    });

    test('forms, errors and confirmation footers keep their corner centers', async ({ page }) => {
      await page.goto('/#archive');
      await page.getByRole('button', { name: /^(收录对局|Add match)$/ }).click();
      const dialog = page.getByRole('dialog');
      await surface(dialog, touch ? 32 : 36);
      await expectCorners(
        dialog.locator('[data-slot=dialog-header] button').last(),
        '[role=dialog]',
        ['TopRight'],
      );
      const cancel = dialog.locator('[data-slot=dialog-actions] button').last();
      await expectCorners(cancel, '[role=dialog]', ['BottomRight']);
      await dialog.locator('#match-id').fill('abc');
      await expect(dialog.locator('#match-id')).toHaveAttribute('aria-invalid', 'true');
      await expectCorners(cancel, '[role=dialog]', ['BottomRight']);
      await cancel.click();
      await page.goto('/#settings/cache');
      await page.getByRole('button', { name: /^(全部清空|Clear all)$/ }).click();
      const alert = page.getByRole('alertdialog');
      await surface(alert, 32);
      const footer = alert.locator('[data-slot=alert-dialog-footer]');
      await expect(footer).toHaveCSS('border-top-left-radius', '0px');
      await expectCorners(footer, '[role=alertdialog]', ['BottomLeft', 'BottomRight']);
      const dismiss = alert.locator('[data-slot=alert-dialog-cancel]');
      await expectCorners(
        touch ? dismiss : alert.locator('[data-slot=alert-dialog-action]'),
        '[role=alertdialog]',
        touch ? ['BottomLeft', 'BottomRight'] : ['BottomRight'],
      );
      await dismiss.click();
      await expect(alert).toBeHidden();
    });
  });
}

for (const scale of [1.25, 1.5, 1.75]) {
  test(
    'nested controls use the painted border at ' + scale + 'x',
    async ({ playwright, baseURL }) => {
      const browser = await playwright.chromium.launch({
        channel: process.env.BA_BROWSER_CHANNEL || undefined,
        args: ['--force-device-scale-factor=' + scale, '--window-size=1800,1440'],
      });
      try {
        const page = await browser.newPage({ baseURL, viewport: null, reducedMotion: 'reduce' });
        await page.goto('/#players');
        const input = page.locator('#player-search');
        await input.fill('JamesFlare');
        const field = page.locator('.player-search-controls [data-slot=input-group]');
        const painted = await field.evaluate((el) => ({
          ratio: devicePixelRatio,
          actual: parseFloat(getComputedStyle(el).borderLeftWidth),
          token: parseFloat(getComputedStyle(el).getPropertyValue('--frame-stroke')),
        }));
        expect(painted.ratio).toBe(scale);
        expect(painted.token).toBeCloseTo(painted.actual, 4);
        await expectCorners(field.getByRole('button'), '[data-slot=input-group]', [
          'TopRight',
          'BottomRight',
        ]);
        await input.press('Enter');
        const row = page.locator('.search-result').first();
        await expectCorners(row.locator('.player-result-button'), '.search-result', [
          'TopLeft',
          'BottomLeft',
        ]);
        await expectCorners(row.locator('[data-menu-trigger]'), '.search-result', [
          'TopRight',
          'BottomRight',
        ]);
        await page.goto('/#settings/connection');
        await expectCorners(
          page.locator('[data-slot=input-group]:has(#settings-decks)'),
          '[data-slot=card]',
          ['BottomLeft', 'BottomRight'],
        );
        await page.goto('/#bans');
        await expectCorners(page.locator('.bans-table'), '.data-table-surface', [
          'TopLeft',
          'TopRight',
        ]);
      } finally {
        await browser.close();
      }
    },
  );
}
