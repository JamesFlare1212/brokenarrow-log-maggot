import { expect, test } from '@playwright/test';
import { expectCorners } from './corner-geometry';
import { recordingsRetired } from './recording-lifecycle';

for (const touch of [false, true]) {
  test.describe(touch ? 'touch control scale' : 'desktop control scale', () => {
    test.use({ hasTouch: touch, viewport: { width: touch ? 390 : 1280, height: 850 } });
    test('page actions, view options and field frames use the same height', async ({ page }) => {
      await page.route('**/__fixtures/rpc', async (route) => {
        if (route.request().postDataJSON().method !== 'app.bootstrap') return route.continue();
        const response = await route.fetch();
        const body = await response.json();
        Object.assign(body.value.config, {
          lang: touch ? 'en' : 'zh',
          analyticsChoiceSaved: true,
          sidebarCollapsed: true,
        });
        await route.fulfill({ response, json: body });
      });
      const actions = touch ? 44 : 36;
      const cases: Array<[string, string, number]> = [
        ['current', '.page-current .session-actions button', actions],
        ['radar', '.page-radar .session-actions button', actions],
        [
          'players',
          '.player-search-controls :is([data-slot="input-group"], button[type="submit"])',
          actions,
        ],
        [
          'archive',
          '.archive-toolbar :is(button:not([role="switch"], [role="tab"]), [role="tablist"])',
          actions,
        ],
        ['replays', '.replay-library .panel-card-actions button', actions],
        [
          'decks',
          '.deck-columns :is([data-slot=card-action], [data-slot=card-footer]) button',
          actions,
        ],
        [
          'bans',
          '.bans-panel [role="tablist"], .bans-toolbar :is(button, [data-slot="input-group"])',
          actions,
        ],
        ['archive/match/9484902', '.topbar button', 32],
      ];
      for (const [route, selector, height] of cases) {
        await page.goto('/#' + route);
        if (recordingsRetired && route === 'replays') {
          await expect(page.getByRole('note')).toBeVisible();
          continue;
        }
        if (route.startsWith('archive/match/'))
          await expect(page.locator('.match-detail-navigation')).toBeVisible();
        const controls = page.locator(selector).filter({ visible: true });
        await expect(controls.first(), route).toBeVisible();
        await expect
          .poll(
            () =>
              controls.evaluateAll((els) => [
                ...new Set(els.map((el) => el.getBoundingClientRect().height)),
              ]),
            { message: route },
          )
          .toEqual([height]);
        if (route === 'bans' || route === 'archive') {
          const compact = route === 'archive' && touch;
          if (compact) await page.getByRole('button', { name: 'Filter matches' }).click();
          const list = page.getByRole('tablist');
          const tabs = list.getByRole('tab');
          await expect(list).toHaveCSS('height', actions + 'px');
          await expect(tabs).toHaveCount(route === 'bans' ? 2 : 3);
          await expectCorners(tabs.first(), '[role=tablist]', ['TopLeft', 'BottomLeft']);
          await expectCorners(tabs.last(), '[role=tablist]', ['TopRight', 'BottomRight']);
          await expect
            .poll(() =>
              list.evaluate((el) => {
                const { top, bottom } = el.getBoundingClientRect();
                return [...el.querySelectorAll('[role=tab]')].every((tab) => {
                  const { left, width } = tab.getBoundingClientRect();
                  return [top + 1, bottom - 1].every(
                    (y) =>
                      document.elementFromPoint(left + width / 2, y)?.closest('[role=tab]') === tab,
                  );
                });
              }),
            )
            .toBe(true);
          if (compact) await page.keyboard.press('Escape');
        }
        const overflow = await controls.evaluateAll((els) =>
          els
            .filter((el) => {
              const rect = el.getBoundingClientRect();
              return rect.x < -1 || rect.right > innerWidth + 1;
            })
            .map((el) => el.textContent),
        );
        expect(overflow, route).toEqual([]);
      }
      await page.locator('.topbar a[href="#archive"]').click();
      const grid = page.locator('.archive-grid');
      await expect(grid).toBeVisible();
      const { x, width } = (await grid.boundingBox())!;
      const start = page
        .locator(touch ? '.archive-compact-actions button' : '#archive-account')
        .first();
      const end = page
        .locator(touch ? '.archive-compact-actions button' : '.archive-results-actions button')
        .last();
      if (!touch) {
        await expect(start).toHaveCSS('border-radius', '18px');
        await expect(start).toHaveCSS('corner-shape', 'superellipse(2)');
      }
      expect(Math.abs((await start.boundingBox())!.x - x)).toBeLessThan(1);
      const endBox = (await end.boundingBox())!;
      expect(Math.abs(endBox.x + endBox.width - x - width)).toBeLessThan(1);
      await page.getByRole('button', { name: touch ? 'List view' : '列表视图' }).click();
      const split = page
        .locator('.archive-table')
        .getByRole('group', { name: touch ? /^Actions:/ : /^操作:/ })
        .first()
        .getByRole('button');
      await expect(split).toHaveCount(2);
      for (const button of await split.all()) await expect(button).toHaveCSS('height', '28px');
      await expect(split.first()).toHaveCSS('border-radius', '18px 0px 0px 18px');
      await expect(split.last()).toHaveCSS('border-radius', '0px 18px 18px 0px');
    });
  });
}
