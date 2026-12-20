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
              Math.abs(inset - dx) < tolerance &&
              Math.abs(inset - dy) < tolerance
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
