import { expect, test, type Page } from '@playwright/test';
import { showRecordedMatches } from './recorded-matches';

function previousQuery(page: Page) {
  return page.waitForResponse((response) => {
    if (!response.url().endsWith('/__fixtures/rpc')) return false;
    const { method, input } = response.request().postDataJSON();
    return method === 'session.query' && input.context === 'previous';
  });
}

test('previous Baltiisk roster shows all ten cached player reports after repeated refresh', async ({
  page,
}) => {
  await showRecordedMatches(page, ['10006426']);
  await page.goto('/#current');
  const card = page.locator('.session-card');
  for (const name of [/^(上一局|Previous match)$/, /^(刷新粗查|Refresh players)$/]) {
    const [response] = await Promise.all([
      previousQuery(page),
      card.getByRole('button', { name }).click(),
    ]);
    await expect(response.json()).resolves.toMatchObject({
      value: { queried: 10, skipped: 0, cancelled: false },
    });
    await expect(card.locator('.match-id')).toHaveText('#10006426');
    const stats = card.locator('.player-analysis > span:not([aria-hidden])');
    await expect(stats).toHaveCount(10);
    for (const row of await stats.all()) {
      await expect(row).toBeVisible();
      await expect(row).toHaveText(/(?:近期胜率|Recent win rate)\s*\d+%.*K\/D\s*\d/i);
    }
    await expect(card.locator('.player-analysis-error')).toHaveCount(0);
  }
});
