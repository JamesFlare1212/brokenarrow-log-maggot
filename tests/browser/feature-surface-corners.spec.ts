import { expect, test, type Page } from '@playwright/test';
import { recordingsRetired } from './recording-lifecycle';
import { expectCorners } from './corner-geometry';

async function seedFeatures(page: Page) {
  await page.route('**/__fixtures/rpc', async (route) => {
    const { method } = route.request().postDataJSON();
    if (method === 'app.bootstrap') {
      const response = await route.fetch();
      const json = await response.json();
      Object.assign(json.value.config, { lang: 'en', analyticsChoiceSaved: true });
      Object.assign(json.value.session, {
        phase: 'lobby',
        current: null,
        localPlayerId: '8863',
        lobbyPlayers: [{ id: '8863', name: 'Local Player', teamId: 0 }],
      });
      return route.fulfill({ response, json });
    }
    if (method === 'decks.list') {
      return route.fulfill({
        json: {
          value: {
            found: true,
            decksDir: 'Decks',
            backupsDir: 'Backups',
            decks: [{ name: 'Airborne', size: 3000, modifiedAt: 0 }],
            backups: [],
          },
        },
      });
    }
    if (method === 'replays.list') {
      return route.fulfill({
        json: {
          value: ['Local Player', 'A longer uploader name that wraps over multiple lines'].map(
            (uploaderName, index) => ({
              id: `river-${index}.webm`,
              fid: '9485138',
              map: 'River',
              uploaderId: '8863',
              uploaderName,
              teamId: 0,
              size: 9800000,
              createdAt: 1768000000000,
              durationSec: 91,
              test: false,
            }),
          ),
        },
      });
    }
    return route.continue();
  });
}

async function corner(page: Page, parent: string, child: string, side: 'topLeft' | 'bottomRight') {
  return page
    .locator(parent)
    .first()
    .locator(child)
    .first()
    .evaluate(
      (inner, { parent, side }) => {
        const outer = inner.closest(parent)!;
        const rect = outer.getBoundingClientRect();
        const content = inner.getBoundingClientRect();
        const top = side === 'topLeft';
        const radius = top ? 'borderTopLeftRadius' : 'borderBottomRightRadius';
        const paint = (node: Element) => {
          const style = getComputedStyle(node);
          const clip =
            style.backgroundClip === 'padding-box'
              ? parseFloat(top ? style.borderLeftWidth : style.borderRightWidth)
              : 0;
          return { radius: parseFloat(style[radius]) - clip, clip };
        };
        const a = paint(outer),
          b = paint(inner);
        return {
          outer: a.radius,
          inner: b.radius,
          dx: (top ? content.left - rect.left : rect.right - content.right) + b.clip - a.clip,
          dy: (top ? content.top - rect.top : rect.bottom - content.bottom) + b.clip - a.clip,
        };
      },
      { parent, side },
    );
}

for (const width of [1280, 900, 390]) {
  test(`feature surfaces align painted corners at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1280 ? 850 : 600 });
    await seedFeatures(page);
    await page.goto('/#current');
    const roster = '.player-card[data-variant=muted]';
    const trigger = page.locator(roster).locator('button.player-card-trigger');
    await trigger.hover();
    await expect
      .poll(() =>
        trigger.evaluate((el) => {
          const context = document.createElement('canvas').getContext('2d')!;
          context.fillStyle = getComputedStyle(el).backgroundColor;
          context.fillRect(0, 0, 1, 1);
          return context.getImageData(0, 0, 1, 1).data[3];
        }),
      )
      .toBeGreaterThan(0);
    await expect(page.locator(roster)).toHaveCSS(
      'corner-shape',
      await trigger.evaluate((el) => getComputedStyle(el).getPropertyValue('corner-shape')),
    );
    for (const side of ['topLeft', 'bottomRight'] as const) {
      const { outer, inner, dx, dy } = await corner(page, roster, '.player-card-trigger', side);
      expect(outer).toBeCloseTo(inner + dx, 2);
      expect(outer).toBeCloseTo(inner + dy, 2);
    }

    await page.goto('/#decks');
    const deck = '.deck-columns [data-slot=card]:has([data-slot=card-footer])';
    await expect(page.locator(deck).first()).toHaveCSS('overflow', 'hidden');
    expect(await corner(page, deck, '[data-slot=card-footer]', 'bottomRight')).toEqual({
      outer: 36,
      inner: 0,
      dx: 1,
      dy: 1,
    });

    await page.goto('/#replays');
    if (recordingsRetired) {
      await expect(page.getByRole('note')).toBeVisible();
      await expect(page.locator('.replay-library')).toHaveCount(0);
      return;
    }
    await expect(page.locator('button.replay-play')).toHaveCount(2);
    await expect(page.locator('.replay-preview-card')).toHaveCSS('border-radius', '36px');
    expect(
      await corner(page, '.replay-preview-card', '.recording-preview-media', 'bottomRight'),
    ).toEqual({ outer: 36, inner: 26, dx: 10, dy: 10 });
    await expect(page.locator('.recording-controls [data-slot=badge]')).toHaveCount(0);
    await expect(page.locator('.recording-preview-media')).toHaveCSS(
      'corner-shape',
      'superellipse(2)',
    );
    await expectCorners(page.locator('.recording-preview-media'), '.replay-preview-card', [
      'BottomLeft',
      'BottomRight',
    ]);
    const tile = '.replay-grid-card';
    await expect(page.locator('.replay-library')).not.toHaveCSS('backdrop-filter', 'none');
    await expect(page.locator(tile).first()).toHaveCSS('backdrop-filter', 'none');
    await expect(page.locator(tile).first()).toHaveCSS('overflow', 'hidden');
    expect(await corner(page, tile, '.replay-thumbnail', 'topLeft')).toEqual({
      outer: 36,
      inner: 0,
      dx: 1,
      dy: 1,
    });
    expect(await corner(page, tile, 'button.replay-play', 'bottomRight')).toEqual({
      outer: 36,
      inner: 35,
      dx: 1,
      dy: 1,
    });
    const duration = () => corner(page, '.replay-thumbnail', '.replay-duration', 'bottomRight');
    expect(await duration()).toEqual({ outer: 13, inner: 9, dx: 4, dy: 4 });
    await page.locator('.replay-library [data-slot=toggle-group-item]').last().click();
    await expect(page.locator(tile)).toHaveCount(0);
    expect(await duration()).toEqual({ outer: 13, inner: 9, dx: 4, dy: 4 });
    expect(await corner(page, 'button.replay-play', '.replay-thumbnail', 'topLeft')).toEqual({
      outer: 17,
      inner: 17,
      dx: 0,
      dy: 0,
    });
  });
}
