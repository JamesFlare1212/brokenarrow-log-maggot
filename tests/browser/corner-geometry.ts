import { expect, type Locator } from '@playwright/test';

type Corner = 'TopLeft' | 'TopRight' | 'BottomLeft' | 'BottomRight';

export async function expectCorners(
  inner: Locator,
  outerSelector: string,
  corners: Corner[],
  tolerance = 0.05,
  curve: 'squircle' | 'round' = 'squircle',
) {
  await expect(inner).toBeVisible();
  await expect
    .poll(() =>
      inner.evaluate(
        (node, { outerSelector, corners, tolerance, curve }) => {
          const outer = node.parentElement!.closest(outerSelector);
          if (!outer) throw new Error('Missing corner frame ' + outerSelector);
          const read = (el: Element) => {
            const box = el.getBoundingClientRect();
            const css = getComputedStyle(el);
            const shape = css.getPropertyValue('corner-shape');
            const radii = {
              TopLeft: parseFloat(css.borderTopLeftRadius),
              TopRight: parseFloat(css.borderTopRightRadius),
              BottomLeft: parseFloat(css.borderBottomLeftRadius),
              BottomRight: parseFloat(css.borderBottomRightRadius),
            };
            const scale = Math.min(
              1,
              box.width / (radii.TopLeft + radii.TopRight),
              box.width / (radii.BottomLeft + radii.BottomRight),
              box.height / (radii.TopLeft + radii.BottomLeft),
              box.height / (radii.TopRight + radii.BottomRight),
            );
            return { box, shape, radius: (c: Corner) => radii[c] * scale };
          };
          const a = read(outer),
            b = read(node);
          const expected = curve === 'round' ? 'superellipse(1)' : 'superellipse(2)';
          return corners.flatMap((corner) => {
            const inset = a.radius(corner) - b.radius(corner);
            const dx = corner.endsWith('Left')
              ? b.box.left - a.box.left
              : a.box.right - b.box.right;
            const dy = corner.startsWith('Top')
              ? b.box.top - a.box.top
              : a.box.bottom - b.box.bottom;
            if (
              a.shape === expected &&
              b.shape === expected &&
              b.radius(corner) > 0 &&
              Math.abs(inset - dx) <= tolerance &&
              Math.abs(inset - dy) <= tolerance
            )
              return [];
            return [
              {
                corner,
                expected,
                outer: [a.shape, a.radius(corner)],
                inner: [b.shape, b.radius(corner)],
                dx,
                dy,
              },
            ];
          });
        },
        { outerSelector, corners, tolerance, curve },
      ),
    )
    .toEqual([]);
}

export async function expectPanelHeader(dialog: Locator, width: number, inset = 14) {
  await expect(dialog).toHaveCSS('border-radius', width < 768 ? '52px' : '56px');
  await expect(dialog).toHaveCSS('corner-shape', 'superellipse(2)');
  const header = dialog.locator('[data-slot=dialog-header]');
  const close = header.getByRole('button').last();
  await expect(close).toHaveCSS('corner-shape', 'superellipse(2)');
  await expect(close).toHaveCSS('height', '32px');
  await dialog.evaluate(async (node) => {
    await document.fonts.ready;
    await Promise.all(node.getAnimations().map((animation) => animation.finished));
  });
  const frame = (await dialog.boundingBox())!;
  const box = (await close.boundingBox())!;
  expect(frame.x + frame.width - box.x - box.width).toBeCloseTo(inset, 1);
  expect(box.y - frame.y).toBeCloseTo(inset, 1);
  const title = header.locator('[data-slot=dialog-title]:first-child');
  if (await title.count()) {
    expect((await title.boundingBox())!.x - frame.x).toBeCloseTo(width < 768 ? 16 : 20, 1);
  }
  if (width >= 768)
    expect((await header.boundingBox())!.height).toBeLessThanOrEqual(33 + 2 * inset);
}

export async function expectSettingsFrame(dialog: Locator, width: number) {
  await expectPanelHeader(dialog, width);
  await expect(dialog.locator('footer')).toHaveCount(0);
  const header = dialog.locator('.settings-page-toolbar');
  await expect(header.locator('.settings-save-state')).toBeVisible();
  const start =
    width < 768
      ? header.getByRole('button').first()
      : dialog.locator('.settings-sidebar [data-slot=input-group]');
  await expect(start).toHaveCSS('corner-shape', 'superellipse(2)');
  await expect(start).toHaveCSS('height', '32px');
  const frame = (await dialog.boundingBox())!;
  const left = (await start.boundingBox())!;
  expect(left.x - frame.x).toBeCloseTo(14, 1);
  expect(left.y - frame.y).toBeCloseTo(14, 1);
  const panel = (await dialog.getByRole('tabpanel').boundingBox())!;
  expect(panel.y + panel.height).toBeCloseTo(frame.y + frame.height, 1);
}

export async function expectSettingsContentEdge(item: Locator, edge: 'left' | 'right') {
  const narrow = await item.evaluate(() => innerWidth < 768);
  if (edge === 'right' || narrow) {
    await expectCorners(
      item,
      '.settings-page',
      [edge === 'right' ? 'BottomRight' : 'BottomLeft'],
      0.5,
    );
  } else {
    const inset = await item.evaluate((el) => {
      const panel = el.closest('[role=tabpanel]')!.getBoundingClientRect();
      return el.getBoundingClientRect().left - panel.left;
    });
    expect(inset).toBeCloseTo(20, 1);
  }
}
