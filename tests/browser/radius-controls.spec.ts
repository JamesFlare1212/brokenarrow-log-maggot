import { expect, test } from '@playwright/test';
import { expectButtonShape } from './button-shape';
import { expectCorners } from './corner-geometry';
import { fileURLToPath } from 'node:url';

const fixture = fileURLToPath(new URL('./radius-controls-fixture.tsx', import.meta.url)).replaceAll(
  '\\',
  '/',
);
type Corner = 'TopLeft' | 'TopRight' | 'BottomLeft' | 'BottomRight';
const left: Corner[] = ['TopLeft', 'BottomLeft'];
const right: Corner[] = ['TopRight', 'BottomRight'];

for (const touch of [false, true]) {
  test.describe(touch ? 'touch control corners' : 'desktop control corners', () => {
    test.use({
      hasTouch: touch,
      viewport: { width: touch ? 390 : 1280, height: 850 },
      reducedMotion: 'reduce',
    });
    test.beforeEach(async ({ page }) => {
      await page.route('**/__fixtures/rpc', async (route) => {
        if (route.request().postDataJSON().method !== 'app.bootstrap') return route.continue();
        const response = await route.fetch();
        const json = await response.json();
        Object.assign(json.value.config, { lang: 'en', analyticsChoiceSaved: true });
        Object.assign(json.value.session, {
          current: null,
          lobbyPlayers: [{ id: '75402', name: 'JamesFlare', teamId: null }],
        });
        await route.fulfill({ response, json });
      });
    });

    test('inline and block actions and active tabs follow their nearest frame corners', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(page.locator('[data-ready=true]')).toBeVisible();
      await page.evaluate(
        async (path) => (await import(path)).mountRadiusControls(),
        `/@fs/${fixture}`,
      );
      for (const frame of ['default', 'lg']) {
        for (const size of ['xs', 'icon-xs', 'sm', 'icon-sm']) {
          const group = page.locator(`#${frame}-${size}`);
          await expect(group).toHaveCSS(
            'height',
            `${frame === 'default' ? 32 : touch ? 44 : 36}px`,
          );
          for (const action of await group.getByRole('button').all())
            await expectButtonShape(action);
          await expectCorners(group.getByRole('button').first(), '[data-slot=input-group]', left);
          await expectCorners(group.getByRole('button').last(), '[data-slot=input-group]', right);
        }
      }
      const media = page.locator('#edge-media');
      await expect(media).toHaveCSS('overflow', 'hidden');
      await expect(media).toHaveCSS('padding-block-end', '0px');
      await expect(media.locator('img')).toHaveCSS('border-radius', '0px');
      const keycap = page.locator('#keycap');
      await expectCorners(keycap.locator('kbd'), '#keycap', right);
      const block = page.locator('#mixed-block');
      const actions = block.getByRole('button');
      for (const action of await actions.all())
        await expect(action).toHaveCSS('border-radius', '9px');
      await expectCorners(actions.nth(0), '#mixed-block', ['TopLeft']);
      await expectCorners(actions.nth(1), '#mixed-block', ['TopRight']);
      await expectCorners(actions.nth(2), '#mixed-block', ['BottomLeft']);
      await expectCorners(actions.nth(3), '#mixed-block', ['BottomRight']);
      for (const axis of ['horizontal', 'vertical']) {
        const list = page.locator(`#tabs-${axis}`).getByRole('tablist');
        const first = list.getByRole('tab').first();
        const last = list.getByRole('tab').last();
        await expectCorners(
          first,
          '[role=tablist]',
          axis === 'horizontal' ? left : ['TopLeft', 'TopRight'],
        );
        await first.press(axis === 'horizontal' ? 'ArrowRight' : 'ArrowDown');
        await expect(last).toHaveAttribute('aria-selected', 'true');
        await expectCorners(
          last,
          '[role=tablist]',
          axis === 'horizontal' ? right : ['BottomLeft', 'BottomRight'],
        );
      }
    });

    test('room suggestions, search clear, both result hovers and responsive directory actions', async ({
      page,
    }) => {
      await page.goto('/#players');
      const suggestion = page.locator('.suggestion-list button').first();
      await expect(suggestion).toBeVisible();
      await expect(suggestion).toHaveCSS('border-radius', '15px');
      await expectCorners(suggestion.locator('[data-slot=avatar]'), 'button', ['TopLeft']);
      await expectCorners(suggestion.locator('[data-slot=avatar-fallback]'), '[data-slot=avatar]', [
        'TopLeft',
        'BottomRight',
      ]);
      await expect(suggestion.locator('[data-slot=avatar-fallback]')).toHaveCSS(
        'border-radius',
        '9px',
      );
      const search = page.getByRole('searchbox');
      const field = page.locator('.player-search-controls [data-slot=input-group]');
      await expect(field).toHaveCSS('border-radius', touch ? '22px' : '18px');
      await search.fill('JamesFlare');
      await expect(field).toHaveCSS('border-radius', touch ? '22px' : '18px');
      const clear = field.getByRole('button');
      await expectButtonShape(clear);
      await expectCorners(clear, '[data-slot=input-group]', right);
      await expect(clear).toHaveAttribute('data-search-clear', '');
      await clear.click();
      await expect(search).toBeFocused();
      await expect(search).toHaveValue('');
      await search.fill('JamesFlare');
      await search.press('Enter');
      const row = page.locator('.search-result').first();
      const select = row.locator('.player-result-button');
      await select.click();
      await expect(select).toHaveAttribute('aria-pressed', 'true');
      const actions = row.locator('[data-menu-trigger]');
      for (const button of [select, actions]) {
        await button.hover();
        if (!touch) await expect(button).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await expect(button).toHaveCSS('border-radius', '16px');
        await expectCorners(button, '.search-result', button === select ? left : right);
      }
      await actions.click();
      await expect(page.getByRole('menu')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toBeHidden();
      await page.goto('/#settings/connection');
      const directory = page.locator('[data-slot=input-group]:has(#settings-log)');
      await expectButtonShape(directory);
      const buttons = directory.getByRole('button');
      await expect(buttons.first()).toBeVisible();
      for (const action of await buttons.all()) {
        await expect(action).toHaveCSS('border-radius', touch ? '9px' : '18px');
        await expect(action).toHaveCSS('corner-shape', 'superellipse(2)');
      }
      await expectCorners(
        touch ? buttons.first() : buttons.last(),
        '[data-slot=input-group]',
        touch ? ['BottomLeft'] : right,
      );
    });
  });
}
