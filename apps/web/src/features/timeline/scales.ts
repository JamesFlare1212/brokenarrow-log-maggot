import { axis, clamp } from './model';

export type ScaleMode = 'linear' | 'log';

interface ChartScale {
  ticks: number[];
  top: number;
  positiveStart: number;
  zeroRail: boolean;
  ratio: (value: number) => number;
}

export function valueScale(
  values: Iterable<number>,
  mode: ScaleMode,
  pixels: number,
  {
    steps = 5,
    signed = false,
    spacing = 27,
    fitEnd = false,
  }: { steps?: number; signed?: boolean; spacing?: number; fitEnd?: boolean } = {},
): ChartScale {
  let max = 0,
    min = Infinity,
    zero = false;
  for (const number of values) {
    if (!Number.isFinite(number)) continue;
    const value = Math.abs(number);
    if (value === 0) zero = true;
    else min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const { top, ticks } = axis(max, steps);
  if (mode === 'linear' && fitEnd && !signed && max > 0) {
    const ratio = (n: number) => clamp(n / max, 0, 1);
    const labels = ticks.filter((tick) => tick === 0 || (1 - ratio(tick)) * pixels >= spacing);
    return { top: max, ticks: [...labels, max], positiveStart: 0, zeroRail: false, ratio };
  }
  const low = signed ? -top : 0;
  if (mode === 'linear' || !max)
    return {
      top,
      ticks: signed
        ? [
            ...ticks
              .slice(1)
              .reverse()
              .map((n) => -n),
            ...ticks,
          ]
        : ticks,
      positiveStart: 0,
      zeroRail: false,
      ratio: (n) => clamp((n - low) / (top - low), 0, 1),
    };
  if (signed) {
    const constant = Math.min(100, Math.max(1, top / 8));
    const transform = (n: number) => Math.sign(n) * Math.log1p(Math.abs(n) / constant);
    const half = transform(top);
    const positive = Array.from({ length: steps }, (_, i) => {
      const value = constant * Math.expm1((half * (i + 1)) / steps);
      const round = 10 ** Math.floor(Math.log10(value));
      return Math.min(top, Math.max(1, Math.round((Math.round((value / round) * 2) * round) / 2)));
    });
    positive[steps - 1] = top;
    const unique = [...new Set(positive)];
    return {
      ticks: [
        ...unique
          .slice()
          .reverse()
          .map((n) => -n),
        0,
        ...unique,
      ],
      top,
      positiveStart: 0,
      zeroRail: false,
      ratio: (n) => clamp(0.5 + transform(n) / (2 * half), 0, 1),
    };
  }
  const candidates: number[] = [];
  for (let exp = Math.floor(Math.log10(min)) - 1; exp <= Math.ceil(Math.log10(max)) + 1; exp++) {
    for (const multiplier of [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8])
      candidates.push(multiplier * 10 ** exp);
  }
  const base = Math.max(
    1,
    candidates.filter((n) => Number.isInteger(n) && n <= min * 0.94).at(-1) ?? Math.floor(min / 2),
  );
  const high =
    fitEnd && max > base
      ? max
      : (candidates.find((n) => Number.isInteger(n) && n >= max * 1.015) ?? Math.ceil(max * 1.1));
  const gap = zero ? Math.min(0.22, Math.max(18, spacing) / Math.max(1, pixels)) : 0;
  const ratio = (n: number) =>
    n <= 0 ? 0 : clamp(gap + ((1 - gap) * Math.log(n / base)) / Math.log(high / base), gap, 1);
  const logTicks = [base];
  for (const n of candidates) {
    if (n <= base || n >= high || !Number.isInteger(n)) continue;
    const distance = (ratio(n) - ratio(logTicks.at(-1)!)) * pixels;
    const remaining = (1 - ratio(n)) * pixels;
    if (distance >= spacing && remaining >= spacing) logTicks.push(n);
  }
  logTicks.push(high);
  return {
    ticks: zero ? [0, ...logTicks] : logTicks,
    top: high,
    positiveStart: base,
    zeroRail: zero,
    ratio,
  };
}

export const heatContrast = 20;
export function magnitude(value: number, maximum: number, mode: ScaleMode, contrast = 100) {
  const ratio = maximum > 0 ? clamp(value / maximum, 0, 1) : 0;
  return mode === 'log' ? Math.log1p(ratio * contrast) / Math.log1p(contrast) : ratio;
}
export function legendValue(position: number, maximum: number, mode: ScaleMode, contrast = 100) {
  return (
    maximum * (mode === 'log' ? Math.expm1(position * Math.log1p(contrast)) / contrast : position)
  );
}

export function netScale(values: number[], mode: ScaleMode, pixels: number): ChartScale {
  const negative = values.reduce((a, b) => Math.max(a, -b), 0);
  const positive = values.reduce((a, b) => Math.max(a, b), 0);
  if (!positive && !negative) return valueScale([0], mode, pixels);
  const transform = (n: number) =>
    mode === 'log' ? Math.sign(n) * Math.log1p(Math.abs(n) / 50) : n;
  const share =
    Math.abs(transform(negative)) / (Math.abs(transform(negative)) + transform(positive));
  const below = axis(negative, Math.max(1, Math.round(6 * share)));
  const above = axis(positive, Math.max(1, Math.round(6 * (1 - share))));
  const lo = negative > 0 ? -below.top : 0,
    hi = positive > 0 ? above.top : 0;
  const ratio = (n: number) =>
    clamp((transform(n) - transform(lo)) / (transform(hi) - transform(lo)), 0, 1);
  const ticks =
    mode === 'linear'
      ? [
          ...below.ticks
            .slice(1)
            .reverse()
            .map((n) => -n)
            .filter((n) => n >= lo),
          ...above.ticks.filter((n) => n <= hi),
        ]
      : [-1, 1].flatMap((side) => {
          const cap = side < 0 ? -lo : hi;
          if (!cap) return side < 0 ? [] : [0];
          const values: number[] = [0];
          for (let n = 10; n < cap; n *= 10) {
            for (const factor of [1, 2, 5]) {
              const next = side * n * factor;
              if (Math.abs(next) >= cap) continue;
              if (
                Math.abs(ratio(next) - ratio(values.at(-1)!)) * pixels >= 28 &&
                Math.abs(ratio(next) - ratio(side * cap)) * pixels >= 28
              )
                values.push(next);
            }
          }
          values.push(side * cap);
          return side < 0 ? values.slice(1).reverse() : values;
        });
  const readable = ticks.filter(
    (tick) => tick === 0 || Math.abs(ratio(tick) - ratio(0)) * pixels >= 18,
  );
  return { top: hi, ticks: readable, zeroRail: false, positiveStart: 0, ratio };
}
