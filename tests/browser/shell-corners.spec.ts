import { expect, test } from '@playwright/test';
import { expectButtonShape } from './button-shape';
import { expectCorners } from './corner-geometry';

for (const [width, height] of [
  [1280, 850],
  [900, 600],
] as const) {
  test(`the account and development launcher use continuous command corners at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/#current');
    const account = page.locator('.topbar-actions button:has(> [data-slot=avatar])');
    await account.hover();
    await expectButtonShape(account);
    await expectCorners(
      account.locator('[data-slot=avatar-fallback]'),
      '[data-slot=avatar]',
      ['TopRight', 'BottomRight'],
      0.05,
      'round',
    );
    const dock = page.locator('.development-tools-launcher');
    const handle = dock.locator('.development-tools-handle');
    await handle.hover();
    await expect(dock).toHaveCSS('border-radius', '21px');
    await expectCorners(handle, '.development-tools-launcher', ['TopLeft', 'BottomLeft']);
    await expectButtonShape(handle);
    const trigger = dock.locator('[data-slot=popover-trigger]');
    await expectCorners(trigger, '.development-tools-launcher', ['TopRight', 'BottomRight']);
    await trigger.press('Enter');
    await expectButtonShape(trigger);
    const panel = page.locator('.development-tools-panel');
    await expect(panel).toBeVisible();
    const reset = panel.getByRole('button', { name: '重置当前场景' });
    await expectButtonShape(reset);
    await expectCorners(reset, '.development-tools-panel', ['TopRight']);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  });
}

test('the service badge and full-width check button use the shared button shape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/#current');
  const trigger = page.locator('.topbar-health [data-slot=popover-trigger]');
  await trigger.hover();
  await expectButtonShape(trigger);
  await expectCorners(trigger.locator('[data-slot=badge]'), 'button', ['TopRight', 'BottomRight']);
  await trigger.click();
  await expectButtonShape(trigger);
  const popover = '[data-slot=popover-content]:has(.health-checks)';
  await expect(page.locator(popover)).toHaveCSS('border-radius', '26px');
  const action = page.locator(popover).getByRole('button');
  await expectButtonShape(action);
  await expectCorners(action, popover, ['BottomLeft', 'BottomRight']);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expectButtonShape(trigger);
});

test.describe('touch layout', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the large compact archive filter button retains its shape with a trailing badge', async ({
    page,
  }) => {
    await page.goto('/#archive');
    const trigger = page.locator('.archive-compact-actions button:has(> [data-slot=badge])');
    await trigger.tap();
    await expectButtonShape(trigger);
    await expect(trigger.locator('[data-slot=badge]')).toHaveCSS('height', '24px');
    await expectCorners(trigger.locator('[data-slot=badge]'), 'button', [
      'TopRight',
      'BottomRight',
    ]);
    await expect(page.locator('.archive-filter-popover')).toBeVisible();
  });
});
