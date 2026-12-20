import { expect, test } from '@playwright/test';
import type { ApiHealth, Bootstrap, Locale } from '@ba/contracts';
import { translate } from '../../apps/web/src/hooks/useI18n';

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
