export function lossStep(span: number) {
  return Math.max(1, Math.min(60, Math.round(span / 40)));
}

export function plotLayout(width: number) {
  const narrow = width < 520;
  const left = narrow ? 44 : 56,
    right = width - 12,
    inner = Math.max(30, right - left);
  const top = 25,
    bottom = narrow ? 197 : 247,
    lossTop = bottom + 60,
    lossBottom = lossTop + 43;

  return { narrow, left, right, inner, top, bottom, lossTop, lossBottom, height: lossBottom + 28 };
}
