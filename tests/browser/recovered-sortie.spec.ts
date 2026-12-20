import { expect, test } from '@playwright/test';

test('both scales show enemy kills and own losses, while idle survivors and refunds stay in the replay', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto('/#archive/match/10006836/timeline');
  await page.getByTestId('view-scatter').click();
  const plot = page.getByTestId('scatter-chart');
  const root = page.getByTestId('replay-analysis');
  for (const mode of ['kills', 'net']) {
    await page.getByTestId('metric-' + mode).click();
    for (const scale of ['log', 'linear']) {
      await root.getByTestId('scale-' + scale).click();
      const check = await plot.evaluate((svg) => {
        const bars = [...svg.querySelectorAll<SVGGElement>('[data-testid=zero-bar]')];
        const dots = [...svg.querySelectorAll<SVGGElement>('[data-testid=trade-point]')];
        const zero = dots.filter((d) => d.dataset.value === '0');
        const total = dots.reduce((n, e) => n + Number(e.dataset.count), 0);
        const costs = dots.map((e) => Number(e.dataset.key!.split(':')[0]));
        const aligned = zero.every((d) => {
          const b = bars.find((g) => g.dataset.key === d.dataset.key)!;
          const r = b.querySelector('[data-testid=zero-bar-segment]')!.getBoundingClientRect();
          const center = new DOMPoint().matrixTransform(d.getScreenCTM()!);
          const y = svg.querySelector('[data-y-value="0"] path')!.getBoundingClientRect().top;
          return (
            Math.abs(r.left + r.width / 2 - center.x) < 0.5 &&
            Math.abs(center.y - y) < 0.5 &&
            d.dataset.count === b.dataset.count
          );
        });
        return {
          min: Math.min(...costs),
          max: Math.max(...costs),
          bars: bars.length,
          dots: zero.length,
          aligned,
          total,
          tied: bars.reduce((n, e) => n + Number(e.dataset.count), 0),
        };
      });
      expect(check).toEqual({
        bars: mode === 'net' ? 3 : 43,
        dots: mode === 'net' ? 3 : 43,
        aligned: true,
        total: 450,
        min: 20,
        max: 500,
        tied: mode === 'net' ? 4 : 237,
      });
      await expect(plot.locator('[data-x-value="1500"]')).toHaveCount(0);
      await expect(plot.locator('[data-x-value="500"]')).toHaveCount(1);
      await expect(plot.locator('[data-key="1500:0"]')).toHaveCount(0);
      const front = root.getByTestId('pareto-list').getByRole('button').first();
      await expect(front).toContainText('Humvee');
      await expect(front).toContainText(mode === 'kills' ? '20 → 0' : '20 → -20');
      if (mode === 'kills') {
        await expect(
          root.getByTestId('zero-summary').getByRole('button', { name: /被击毁\s*237/ }),
        ).toBeVisible();
        const car = plot.locator('[data-testid="trade-point"][data-key="20:0"]');
        const bar = plot.locator('[data-testid="zero-bar"][data-key="20:0"]');
        await car.getByTestId('zero-point-hit').click();
        await expect(bar).toHaveAttribute('data-selected', 'true');
        await expect(root.getByTestId('point-unit')).toContainText('#132331');
        await plot.press('ArrowRight');
        await bar.locator('rect').first().click();
        await expect(car).toHaveAttribute('data-selected', 'true');
      } else {
        await expect(plot.locator('[data-key="20:0"]')).toHaveCount(0);
        await expect(plot.locator('[data-key="20:-20"]').first()).toBeVisible();
        const dot = plot.locator('[data-testid="trade-point"][data-key="120:0"]');
        const bar = plot.locator('[data-testid="zero-bar"][data-key="120:0"]');
        await bar.locator('rect').first().click();
        await expect(dot).toHaveAttribute('data-selected', 'true');
        await expect(page.getByTestId('point-unit')).toHaveCount(2);
        await plot.press('ArrowLeft');
        await expect(bar).toHaveAttribute('data-selected', 'false');
        await dot.getByTestId('zero-point-hit').click();
        await expect(bar).toHaveAttribute('data-selected', 'true');
        await expect(plot.getByTestId('zero-guide')).toHaveCount(1);
        await plot.scrollIntoViewIfNeeded();
        for (const key of ['125:15', '120:0']) {
          const target = plot.locator(`[data-testid=trade-point][data-key="${key}"]`);
          const [x, y] = await target.evaluate((el) => {
            const center = new DOMPoint().matrixTransform((el as SVGGElement).getScreenCTM()!);
            return [center.x, center.y] as const;
          });
          await page.mouse.move(x, y);
          await expect(plot.getByTestId('trade-focus')).toHaveAttribute('data-key', key);
          await page.mouse.click(x, y);
          await expect(target).toHaveAttribute('data-selected', 'true');
        }
      }
    }
  }
  const search = root.getByRole('searchbox');
  await search.fill('124701');
  await expect(plot).toHaveAttribute('aria-valuetext', /MiG-31BM/);
  for (const [id, cost] of [
    ['132331', 20],
    ['133249', 395],
  ] as const) {
    await search.fill(id);
    await expect(plot.getByTestId('trade-point')).toHaveAttribute('data-key', `${cost}:-${cost}`);
    await root.getByTestId('view-settlement').click();
    const record = root.getByTestId('unit-record');
    await expect(record.getByTestId('net-equation')).toContainText(`0 − ${cost} = -${cost}`);
    await record.getByRole('button', { name: '在投入与战果中定位' }).click();
    await expect(root.getByTestId('point-unit')).toContainText('#' + id);
  }
  for (const [id, label] of [
    ['132862', 'MiG-31K (S)'],
    ['133107', 'M1A2 SEP v2 Trophy'],
  ] as const) {
    await search.fill(id);
    await expect(plot).toHaveCount(0);
    await expect(root).toContainText('没有击毁敌军，也没有被击毁');
    await root.getByTestId('view-life').click();
    await expect(root.getByTestId('life-row')).toContainText(label);
    await root.getByTestId('view-settlement').click();
    await expect(root.getByTestId('unit-record')).toContainText('#' + id);
    await expect(
      root.getByTestId('unit-record').getByRole('button', { name: '在投入与战果中定位' }),
    ).toHaveCount(0);
    await root.getByTestId('view-scatter').click();
  }
});

test('extreme cost and kill value keep their true positions and remain selectable on both scales', async ({
  page,
}) => {
  await page.route('**/__fixtures/rpc', async (route) => {
    if (route.request().postDataJSON().method !== 'matches.timeline') return route.continue();
    const res = await route.fetch(),
      json = await res.json();
    json.value.data.sorties.find((u: { netId: string }) => u.netId === '124701').cost = 25000;
    await route.fulfill({ response: res, json });
  });
  await page.goto('/#archive/match/10006836/timeline');
  await page.getByTestId('view-scatter').click();
  const chart = page.getByTestId('scatter-chart');
  for (const mode of ['linear', 'log']) {
    await page.getByTestId('scale-' + mode).click();
    await expect(chart.locator('[data-x-value="25000"]')).toHaveCount(1);
    const positions = await chart.evaluate((svg) => {
      const point = (key: string) => {
        const dot = svg.querySelector<SVGGElement>(`[data-testid=trade-point][data-key="${key}"]`)!;
        return new DOMPoint().matrixTransform(dot.getScreenCTM()!);
      };
      const a = point('50:180'),
        b = point('230:1080');
      return {
        cost: (b.x - a.x) / (point('25000:285').x - a.x),
        result: (b.y - a.y) / (point('325:2155').y - a.y),
      };
    });
    const transform = mode === 'log' ? Math.log : (v: number) => v;
    const fraction = (a: number, b: number, c: number) =>
      (transform(b) - transform(a)) / (transform(c) - transform(a));
    expect(positions.cost).toBeCloseTo(fraction(50, 230, 25000), 5);
    expect(positions.result).toBeCloseTo(fraction(180, 1080, 2155), 5);
    await chart.locator('[data-testid=trade-point][data-key="25000:285"]').click();
    await expect(page.getByTestId('point-unit')).toContainText('#124701');
    await chart.locator('[data-testid=trade-point][data-key="325:2155"]').click();
    await expect(page.getByTestId('point-unit')).toContainText('S-400 Triumph');
  }
  await page.getByRole('button', { name: '放大密集区' }).click();
  await expect(chart.locator('[data-key="25000:285"]')).toHaveCount(0);
  await page.getByRole('button', { name: '还原坐标' }).click();
  await expect(chart.locator('[data-testid=trade-point][data-key="25000:285"]')).toBeVisible();
});

test('large net losses fit on a narrow continuous axis without hiding the zero label', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 920 });
  await page.route('**/__fixtures/rpc', async (route) => {
    if (route.request().postDataJSON().method !== 'matches.timeline') return route.continue();
    const res = await route.fetch(),
      json = await res.json();
    json.value.data.sorties.find((u: { netId: string }) => u.netId === '124129').cost = 100000;
    await route.fulfill({ response: res, json });
  });
  await page.goto('/#archive/match/10006836/timeline');
  await page.getByTestId('view-scatter').click();
  await page.getByTestId('metric-net').click();
  const chart = page.getByTestId('scatter-chart');
  for (const mode of ['linear', 'log']) {
    await page.getByTestId('scale-' + mode).click();
    await expect(chart.locator('[data-y-value="0"] text')).toBeVisible();
    await expect(chart.locator('[data-y-value="-100000"] text')).toHaveText('-100,000');
    const fits = await chart.evaluate((svg) => {
      const bounds = svg.getBoundingClientRect();
      const labels = [...svg.querySelectorAll('[data-y-value] text')].map((n) =>
        n.getBoundingClientRect(),
      );
      const xs = [...svg.querySelectorAll('[data-x-value] text')].map((n) =>
        n.getBoundingClientRect(),
      );
      return (
        labels.every((r, i) => r.left >= bounds.left && (!i || r.bottom < labels[i - 1]!.top)) &&
        xs.every((r, i) => r.right <= bounds.right && (!i || r.left > xs[i - 1]!.right))
      );
    });
    expect(fits).toBe(true);
    await chart.locator('[data-testid=trade-point][data-key="100000:-99890"]').click();
    await expect(chart).toHaveAttribute('aria-valuetext', /100000.*-99890/);
  }
});

test.describe('mobile break-even chart', () => {
  test.use({ viewport: { width: 390, height: 866 }, hasTouch: true });
  test('both the point and its count open the same two break-even deployments', async ({
    page,
  }) => {
    await page.goto('/#archive/match/10006836/timeline');
    await page.getByTestId('view-scatter').tap();
    await page.getByTestId('metric-net').tap();
    const plot = page.getByTestId('scatter-chart');
    for (const key of ['trade-point', 'zero-bar']) {
      const marker = plot.locator('[data-testid="' + key + '"][data-key="120:0"]');
      await marker.locator('rect').first().tap();
      const zero = page.getByTestId('zero-units');
      await expect(zero).toContainText('#126707');
      await expect(zero).toContainText('#133110');
      await expect(zero.getByRole('button')).toHaveCount(2);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('scatter-active')).toContainText('120 → 0');
      await expect(plot.getByTestId('trade-focus')).toHaveAttribute('data-key', '120:0');
    }
  });
});

test('narrow pointer previews stay outside the scatter plot and the zero distribution', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/#archive/match/10205642/timeline');
  await page.getByTestId('view-scatter').click();
  const plot = page.getByTestId('scatter-chart');
  const preview = page.getByTestId('scatter-active');
  const stats = page.getByTestId('zero-summary');
  const marker = plot.locator('[data-testid=trade-point][data-key="30:0"]');
  await expect(marker).toBeVisible();
  for (const block of ['center', 'start'] as const) {
    await page.mouse.move(2, 2);
    await plot.evaluate((svg, block) => svg.scrollIntoView({ block, behavior: 'instant' }), block);
    const before = await plot.boundingBox();
    const pinned = await preview.textContent();
    const readout = await preview.boundingBox();
    const distribution = await stats.boundingBox();
    const { x, y } = await marker.evaluate((el) => {
      const origin = new DOMPoint().matrixTransform((el as SVGGElement).getScreenCTM()!);
      return { x: origin.x, y: origin.y };
    });
    await page.mouse.move(x, y);
    await expect(preview).toHaveAttribute('data-preview', 'true');
    await expect(preview).toContainText('预览');
    await expect(preview).toContainText('30 → 0');
    await expect(preview).toContainText('0.0×');
    await expect(preview).toHaveCSS('border-radius', '18px');
    await expect(preview).toHaveCSS('corner-shape', 'superellipse(2)');
    await expect(preview).toBeInViewport({ ratio: 0.99 });
    const hint = await preview.boundingBox();
    expect(await plot.boundingBox()).toEqual(before);
    expect(hint!.x).toBeGreaterThanOrEqual(before!.x - 1);
    expect(hint!.x + hint!.width).toBeLessThanOrEqual(before!.x + before!.width + 1);
    expect(hint).toEqual(readout);
    expect(hint!.y).toBeGreaterThanOrEqual(before!.y + before!.height);
    expect(hint!.y + hint!.height).toBeLessThanOrEqual(distribution!.y);
    expect(await stats.boundingBox()).toEqual(distribution);
    await page.mouse.move(2, 2);
    await expect(preview).not.toHaveAttribute('data-preview', 'true');
    await expect(preview).toHaveText(pinned!);
    await expect(preview).not.toContainText('预览');
  }
});
