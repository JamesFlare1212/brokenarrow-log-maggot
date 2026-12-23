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

test('loss markers default on and ground tracks follow the scale independently of heat', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/#archive/match/10205642/timeline');
  await page.getByTestId('view-map').click();
  const root = page.getByTestId('replay-analysis');
  const map = root.getByTestId('loss-map');
  const markers = map.getByTestId('loss-markers').locator('circle');
  const pins = root.getByRole('button', { name: '损失点', exact: true });
  const clear = root.getByRole('button', { name: '清除', exact: true });
  await expect(markers).toHaveCount(405);
  await expect(pins).toHaveAttribute('aria-pressed', 'true');
  await expect(clear).toBeHidden();
  await pins.click();
  await expect(markers).toHaveCount(0);
  await clear.click();
  await expect(markers).toHaveCount(405);
  await root.getByTestId('map-heat-layer').click();
  const opacity = () =>
    map.locator('canvas').evaluate((el) => {
      const canvas = el as HTMLCanvasElement;
      const { width, height } = canvas;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height);
      let sum = 0;
      for (let i = 3; i < data.length; i += 4) sum += data[i]!;
      return sum;
    });
  const tracks = root.getByRole('button', { name: '地面轨迹' });
  await tracks.click();
  await expect.poll(opacity).toBe(0);
  await tracks.click();
  await expect.poll(opacity).toBeGreaterThan(0);
  const linear = await opacity();
  await root.getByTestId('scale-log').click();
  await expect.poll(opacity).toBeGreaterThan(linear);
  await root.getByTestId('scale-linear').click();
  await expect.poll(opacity).toBe(linear);
});

test('a map click selects the exact point and sums only replay losses within 500 world units', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1077, height: 1312 });
  const response = await request.post('/__fixtures/rpc', {
    data: { method: 'matches.timeline', input: { fid: '10205642', includeStream: true } },
  });
  const { sorties, replayDeaths } = (await response.json()).value
    .data as import('@ba/contracts').TimelineData;
  await page.goto('/#archive/match/10205642/timeline');
  await page.getByTestId('view-map').click();
  const map = page.getByTestId('loss-map');
  const ring = map.getByTestId('map-selection');
  await expect(ring).toBeVisible();
  const circle = ring.getByTestId('map-radius');
  const bounds = (await map.boundingBox())!;
  const diameter = await circle.evaluate((node) => {
    const outline = node as SVGCircleElement;
    const matrix = outline.getScreenCTM()!;
    const width = 2 * outline.r.baseVal.value;
    return { width: width * matrix.a, height: width * matrix.d };
  });
  expect(diameter.width).toBeCloseTo(bounds.width / 9, 1);
  expect(diameter.height).toBeCloseTo(diameter.width, 1);
  const clickAt = async (x: number, z: number) => {
    const position = { x: (x * bounds.width) / 9000, y: ((9000 - z) * bounds.height) / 10500 };
    await map.hover({ position });
    await expect(map.getByTestId('map-hover')).toBeVisible();
    await map.click({ position });
    await expect(map.getByTestId('map-hover')).toHaveCount(0);
    const [cx, cz] = await ring.evaluate(
      (n) => [Number(n.getAttribute('data-x')), Number(n.getAttribute('data-z'))] as const,
    );
    expect(Math.abs(x - cx)).toBeLessThan(9000 / bounds.width + 1);
    expect(Math.abs(z - cz)).toBeLessThan(10500 / bounds.height + 1);
    const inside = replayDeaths.filter(
      (e) => e.position && Math.hypot(e.position.x - cx, e.position.z - cz) <= 500,
    );
    const ids = new Set(inside.map((e) => e.victimId));
    const cost = sorties.reduce((sum, u) => sum + (ids.has(u.id) ? u.cost : 0), 0);
    await expect(ring).toHaveAttribute('data-count', String(ids.size));
    await expect(page.getByTestId('circle-total')).toHaveText(cost.toLocaleString('en-US'));
    await expect(page.getByTestId('map-loss')).toHaveCount(ids.size);
    return cost;
  };
  const center = await clickAt(4720, 2710);
  expect(center).toBeGreaterThan(0);
  await page.keyboard.press('Backspace');
  expect(await clickAt(5200, 2310)).not.toBe(center);
  await page.keyboard.press('Delete');
  expect(await clickAt(300, 8650)).toBe(0);
  const compact = page.getByTestId('map-active');
  if (await compact.isVisible()) await compact.click();
  await expect(page.getByText('圈内没有战损记录').filter({ visible: true })).toHaveCount(1);
});

test('the map snaps to visible objectives and keeps one diameter for the ruler, losses and preview', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/#archive/match/10205642/timeline');
  await page.getByTestId('view-map').click();
  const map = page.getByTestId('loss-map');
  const ring = map.getByTestId('map-selection');
  const slider = map.getByRole('slider');
  await expect(ring).toBeVisible();
  await map.scrollIntoViewIfNeeded();
  const bounds = (await slider.boundingBox())!;
  const nearC = {
    x: (4720 * bounds.width) / 9000 + 9,
    y: ((9000 - 2710) * bounds.height) / 10500,
  };
  const checkScale = async (radius: number, label: string) => {
    await expect(ring).toHaveAttribute('data-radius', String(radius));
    await expect(map.getByTestId('map-scale-label')).toHaveText(label);
    const width = (node: Element) => {
      const mark = node as SVGGraphicsElement;
      return mark.getBBox().width * mark.getScreenCTM()!.a;
    };
    const diameter = await ring.getByTestId('map-radius').evaluate(width);
    const ruler = await map.getByTestId('map-scale-bar').evaluate(width);
    expect(diameter).toBeCloseTo((2 * radius * (await slider.boundingBox())!.width) / 9000, 1);
    expect(ruler).toBeCloseTo(diameter, 1);
  };
  const center = () =>
    ring.evaluate((el) => [Number(el.getAttribute('data-x')), Number(el.getAttribute('data-z'))]);
  const initial = await center();
  await slider.hover({ position: nearC });
  const preview = map.getByTestId('map-preview-ring');
  await expect(preview).toHaveAttribute('data-x', '4720');
  await expect(preview).toHaveAttribute('data-z', '2710');
  await page.keyboard.down('Shift');
  await expect(preview).not.toHaveAttribute('data-x', '4720');
  await page.keyboard.up('Shift');
  await expect(preview).toHaveAttribute('data-x', '4720');
  const top = (await map.boundingBox())!.y;
  await page.mouse.wheel(0, -120);
  await checkScale(600, '1.2 km');
  expect(await center()).toEqual(initial);
  await expect(preview).toHaveAttribute('data-count', '72');
  await expect(preview).toHaveAttribute('data-value', '7040');
  await slider.click({ position: nearC });
  expect(await center()).toEqual([4720, 2710]);
  await expect(page.getByTestId('circle-total')).toHaveText('7,040');
  await expect(page.getByTestId('map-loss')).toHaveCount(72);
  await page.mouse.wheel(0, 120);
  await checkScale(500, '1 km');
  expect(await center()).toEqual([4720, 2710]);
  expect((await map.boundingBox())!.y).toBeCloseTo(top, 1);
  await expect(page.getByTestId('circle-total')).toHaveText('5,550');
  await expect(page.getByTestId('map-loss')).toHaveCount(61);
  await slider.press('-');
  await checkScale(400, '800 m');
  await slider.press('Control+d');
  await slider.click({ position: nearC, modifiers: ['Shift'] });
  expect((await center())[0]).toBeGreaterThan(4800);
  await page.getByRole('button', { name: '目标点', exact: true }).click();
  await slider.press('Backspace');
  await slider.click({ position: nearC });
  expect((await center())[0]).toBeGreaterThan(4800);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '半径缩小 100 m' }).click();
  await checkScale(300, '600 m');
  await page.getByRole('button', { name: /恢复默认半径/ }).click();
  await checkScale(500, '1 km');
});

test('paint and erase are additive, independent in size and undoable one gesture at a time', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/#archive/match/10205642/timeline');
  await page.getByTestId('view-map').click();
  const map = page.getByTestId('loss-map');
  const area = map.getByTestId('map-selection');
  await expect(area).toBeVisible();
  await map.scrollIntoViewIfNeeded();
  const frame = (await map.getByRole('slider').boundingBox())!;
  const move = (x: number, z: number) =>
    page.mouse.move(
      frame.x + (x * frame.width) / 9000,
      frame.y + ((9000 - z) * frame.height) / 10500,
    );
  await move(2000, 2710);
  await page.mouse.down();
  await move(7500, 2710);
  await expect(area).toHaveAttribute('data-strokes', '1');
  const cost = Number(await area.getAttribute('data-value'));
  expect(cost).toBeGreaterThanOrEqual(5550);
  await move(2000, 2710);
  await page.mouse.up();
  await expect(area).toHaveAttribute('data-value', String(cost));
  await move(5200, 900);
  await page.mouse.down();
  await move(6200, 900);
  await page.mouse.up();
  await expect(area).toHaveAttribute('data-strokes', '2');
  const combined = Number(await area.getAttribute('data-value'));
  expect(combined).toBeGreaterThan(cost);
  await expect(page.getByTestId('map-loss')).toHaveCount(
    Number(await area.getAttribute('data-count')),
  );
  await page.mouse.wheel(0, -100);
  await expect(area).toHaveAttribute('data-radius', '600');
  await expect(area).toHaveAttribute('data-value', String(combined));
  await page.getByTestId('view-life').click();
  await page.getByTestId('view-map').click();
  await expect(area).toHaveAttribute('data-strokes', '2');
  await expect(area).toHaveAttribute('data-radius', '600');
  await map.locator('[data-objective="C"]').click();
  await expect(area).toHaveAttribute('data-strokes', '3');
  const added = Number(await area.getAttribute('data-value'));
  expect(added).toBeGreaterThanOrEqual(combined);
  await page.keyboard.down('Alt');
  await map.locator('[data-objective="C"]').click();
  await page.keyboard.up('Alt');
  await expect(area).toHaveAttribute('data-value', String(added - 7040));
  await page.keyboard.press('Control+z');
  await expect(area).toHaveAttribute('data-value', String(added));
  await page.keyboard.press('Control+Shift+z');
  await expect(area).toHaveAttribute('data-value', String(added - 7040));
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(area).toHaveAttribute('data-strokes', '2');
  await expect(area).toHaveAttribute('data-value', String(combined));
  await page.keyboard.press('Control+y');
  await expect(area).toHaveAttribute('data-strokes', '3');
  await page.keyboard.press('Control+a');
  await expect(area).toHaveAttribute('data-count', '405');
  await expect(area).toHaveAttribute('data-value', '54465');
  await map.scrollIntoViewIfNeeded();
  const bounds = (await map.getByRole('slider').boundingBox())!;
  const cut = async () => {
    await page.keyboard.down('Alt');
    await page.mouse.move(bounds.x + bounds.width * 0.25, bounds.y + bounds.height * 0.6);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * 0.7, bounds.y + bounds.height * 0.6, {
      steps: 10,
    });
    await expect(area).toHaveAttribute('data-strokes', '1');
    expect(Number(await area.getAttribute('data-count'))).toBeLessThan(405);
  };
  await cut();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect(area).toHaveAttribute('data-count', '405');
  await cut();
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const remaining = await area.getAttribute('data-value');
  await page.keyboard.press('Backspace');
  await expect(area).toHaveCount(0);
  await expect(page.getByTestId('circle-total')).toHaveText('0');
  await page.keyboard.press('Control+z');
  await expect(area).toHaveAttribute('data-value', remaining!);
  await page.keyboard.press('Control+z');
  await expect(area).toHaveAttribute('data-count', '405');
  await page.keyboard.press('Delete');
  await expect(page.getByRole('button', { name: '重做', exact: true })).toBeDisabled();
  await map.getByRole('slider').press('ArrowDown');
  await map.getByRole('slider').press('Space');
  await expect(map.getByTestId('map-radius')).toBeVisible();
  const input = page.getByTestId('replay-analysis').getByRole('searchbox');
  await input.fill('a');
  await input.press('Control+a');
  await input.press('Backspace');
  await expect(input).toHaveValue('');
  await expect(map.getByTestId('map-radius')).toBeVisible();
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
    await page.locator('[data-cell="I5"]').tap();
    await expect(map.getByRole('slider')).toHaveAttribute('aria-valuetext', /I5.*12,030/);
    await page.getByRole('button', { name: 'Clear selection', exact: true }).tap();
    await map.tap({ position: { x: 19, y: 30 } });
    await expect(map.getByTestId('map-selection')).toHaveAttribute('data-value', '0');
    await page.getByTestId('map-active').tap();
    await expect(page.getByRole('dialog')).toContainText('No losses in this circle');
    await expect(map.getByTestId('map-hover')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Select entire map' }).tap();
    const selectedCount = Number(await map.getByTestId('map-selection').getAttribute('data-count'));
    await page.getByRole('button', { name: 'Erase from selection' }).tap();
    await map.tap({ position: { x: 19, y: 30 } });
    await expect(map.getByTestId('map-selection')).toHaveAttribute('data-strokes', '1');
    await page.getByRole('button', { name: 'Undo', exact: true }).tap();
    await expect(map.getByTestId('map-selection')).toHaveAttribute('data-strokes', '0');
    await expect(map.getByTestId('map-selection')).toHaveAttribute(
      'data-count',
      String(selectedCount),
    );
  });
});
