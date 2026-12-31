import { expect, test } from '@playwright/test';
import type { ApiHealth, Bootstrap, Locale } from '@ba/contracts';
import { translate } from '../../apps/web/src/hooks/useI18n';

test('the API popover separates replay hosts and recorded fallback errors from live health', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1077, height: 800 });
  await page.goto('/#archive/match/10205642');
  const trigger = page.locator('.topbar-health [data-slot=popover-trigger]');
  await expect(trigger).toContainText('离线样本');
  await trigger.click();
  const popover = page.locator('[data-slot=popover-content]:has(.health-checks)');
  const matches = popover.locator('[data-service="matches"]');
  await matches.locator('summary').press('Enter');
  await expect(matches.locator('li')).toHaveCount(5);
  await expect(matches.getByText('/replay/{id}/meta')).toBeVisible();
  await expect(matches.locator('li').filter({ hasText: '主站' })).toContainText('HTTP 200');
  await expect(matches.locator('li').filter({ hasText: 'R2' })).toContainText('已收录');
  const backup = popover.locator('[data-service="compatibility"]');
  await backup.locator('summary').press('Space');
  await expect(backup.getByText('HTTP 401')).toBeVisible();
  await expect(popover).not.toContainText(/\d+ ms/);
  const refresh = popover.getByRole('button');
  await expect(refresh).toBeInViewport();
  await refresh.click();
  await expect(refresh).toBeEnabled();
  await expect(trigger).toContainText('离线样本');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

for (const lang of ['zh', 'en'] satisfies Locale[]) {
  test.describe(lang, () => {
    test.use({ locale: lang === 'zh' ? 'zh-CN' : 'en-US' });
    test('retries a failed startup and reports actual connection health', async ({ page }) => {
      const states = ['down', 'partial', 'unknown', 'ok'] as const;
      const labels = ['serviceDown', 'servicePartial', 'unknown', 'serviceConnected'];
      const t = (key: string) => translate(lang, key);
      let rejectBootstrap = true;
      let checks = 0;
      await page.route('**/__fixtures/rpc', async (route) => {
        const { method, input } = route.request().postDataJSON();
        if (method === 'app.bootstrap') {
          if (rejectBootstrap)
            return route.fulfill({ status: 503, json: { error: 'Snapshot unavailable' } });
          const response = await route.fetch();
          const { value }: { value: Bootstrap } = await response.json();
          value.config.lang = lang;
          value.health = { state: 'unknown', at: 0, checks: [] };
          return route.fulfill({ json: { value } });
        }
        if (method === 'api.health') {
          expect(input).toEqual({ force: true });
          const state = states[checks++];
          if (!state) throw new Error('Unexpected duplicate health check');
          const value: ApiHealth = {
            state,
            at: state === 'unknown' ? 0 : Date.now(),
            checks:
              state === 'partial' || state === 'down'
                ? [{ path: '/api/players/search', ok: false, status: 403, ms: 22 }]
                : [],
          };
          return route.fulfill({ json: { value } });
        }
        return route.continue();
      });
      await page.goto('/#settings/connection');
      await expect(page.getByRole('alert')).toHaveText('Snapshot unavailable');
      rejectBootstrap = false;
      await page.getByRole('button', { name: t('retry'), exact: true }).click();
      const card = page.getByRole('region', { name: t('health') });
      for (const [index, label] of labels.entries()) {
        await card.getByRole('button', { name: t(index === 0 ? 'healthCheck' : 'retry') }).click();
        await expect(card.getByRole('status')).toHaveText(t(label));
        await expect(card.getByText('HTTP 403 · 22 ms')).toHaveCount(index < 2 ? 1 : 0);
        await expect(page.getByText(t('success'), { exact: true })).toHaveCount(0);
      }
      expect(checks).toBe(states.length);
      await expect(card.getByRole('button', { name: t('healthCheck') })).toBeEnabled();
    });
  });
}
