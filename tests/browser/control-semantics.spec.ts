import { expect, test, type Page } from '@playwright/test';
import type { PublicConfig } from '../../packages/contracts/src';

async function isolateSettings(page: Page) {
  let config: PublicConfig;
  await page.route('**/__fixtures/rpc', async (route) => {
    const { method, input } = route.request().postDataJSON();
    if (method === 'app.bootstrap') {
      const response = await route.fetch();
      const body = await response.json();
      config = { ...body.value.config, lang: 'zh' };
      return route.fulfill({ response, json: { value: { ...body.value, config } } });
    }
    if (method === 'config.update') {
      Object.assign(config, input);
      return route.fulfill({ json: { value: config } });
    }
    return route.continue();
  });
}

for (const [route, ready] of [
  ['current', '.dashboard'],
  ['players', '.players-panel'],
  ['settings/appearance', '.appearance-settings'],
  ['settings/recording', '#settings-panel-recording'],
] as const) {
  test(`exposes named controls without nested buttons on ${route}`, async ({ page }) => {
    await page.goto(`/#${route}`);
    const content = page.locator(ready);
    await expect(content).toBeVisible();
    const controls = 'button, [role="button"]';
    await expect(content.locator(controls).locator(controls)).toHaveCount(0);
    for (const role of ['button', 'tab', 'switch', 'combobox', 'slider', 'searchbox'] as const) {
      await expect(content.getByRole(role, { name: /^\s*$/ })).toHaveCount(0);
    }
    const tabs = page.getByRole('tab');
    await expect(tabs).toHaveCount(await page.getByRole('tablist').getByRole('tab').count());
  });
}

test('selected navigation and line tabs retain their visible indicators', async ({ page }) => {
  await page.goto('/#settings/appearance');
  const settings = page.locator('.settings-tabs');
  const selected = settings.getByRole('tab', { selected: true });
  const inactive = settings.getByRole('tab', { selected: false }).first();
  await expect(selected).toBeVisible();
  expect(await selected.evaluate((tab) => getComputedStyle(tab).backgroundColor)).not.toBe(
    await inactive.evaluate((tab) => getComputedStyle(tab).backgroundColor),
  );
  await page.goto('/#archive/match/9485138');
  const list = page.getByTestId('match-detail-views');
  const first = list.getByRole('tab').first();
  const next = list.getByRole('tab').nth(1);
  const underline = (tab: typeof first) =>
    tab.evaluate((el) => getComputedStyle(el, '::after').opacity);
  await expect.poll(() => underline(first)).toBe('1');
  await expect.poll(() => underline(next)).toBe('0');
  await next.click();
  await expect.poll(() => underline(next)).toBe('1');
  await expect.poll(() => underline(first)).toBe('0');
});

test('a single-value slider has one keyboard stop and announces its units', async ({ page }) => {
  await isolateSettings(page);
  await page.goto('/#settings/appearance');
  const opacity = page.locator('#glass-opacity');
  const slider = opacity.getByRole('slider');
  await expect(slider).toHaveCount(1);
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveValue('40');
  await expect(slider).toHaveAttribute('aria-valuetext', '40%');
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('45');
  await page.keyboard.press('Tab');
  await expect(opacity.locator(':focus')).toHaveCount(0);
});

test('a closed select displays the option label before the popup mounts', async ({ page }) => {
  await isolateSettings(page);
  await page.goto('/#settings/general');
  const language = page.locator('#settings-language');
  await expect(language).toHaveText('中文');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await language.press('Enter');
  await page.getByRole('option', { name: 'English' }).click();
  await expect(language).toHaveText('English');
  await expect(language).toBeFocused();
});
