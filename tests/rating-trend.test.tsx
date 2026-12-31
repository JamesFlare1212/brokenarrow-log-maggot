'@vitest-environment jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { RatingTrendPoint } from '@ba/contracts';
import { RatingTrendChart } from '../apps/web/src/features/players/RatingTrendChart';
import { buildRatingTrend } from '../apps/web/src/features/players/rating-trend';
import { LocaleContext } from '../apps/web/src/hooks/useI18n';
import { reportFixture } from './fixtures/ui';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const history: RatingTrendPoint[] = [
  { matchId: '10', endTime: 1800000000000, ratingBefore: 1900, ratingAfter: 1920 },
  { matchId: '11', endTime: 1800003600000, ratingBefore: 1920, ratingAfter: 1910 },
  { matchId: '12', endTime: 1800007200000, ratingBefore: 1910, ratingAfter: 1935 },
];

describe('rating trend data', () => {
  it('measures the full period from the first pre-match rating and retains match details', () => {
    const trend = buildRatingTrend(history);
    expect(trend).toMatchObject({ baseline: 1900, latest: 1935, change: 35, hasRatings: true });
    expect(trend.data.map(({ matchNumber, change }) => ({ matchNumber, change }))).toEqual([
      { matchNumber: 1, change: 20 },
      { matchNumber: 2, change: -10 },
      { matchNumber: 3, change: 25 },
    ]);
    expect(trend.domain[0]).toBeLessThan(1900);
    expect(trend.domain[1]).toBeGreaterThan(1935);
  });

  it('keeps missing endpoints unknown while retaining internal gaps and zero ratings', () => {
    const points = [
      { ...history[0]!, ratingBefore: null, ratingAfter: 0 },
      { ...history[1]!, ratingAfter: null },
      { ...history[2]!, ratingAfter: null },
    ];
    const trend = buildRatingTrend(points);
    expect(trend).toMatchObject({ baseline: null, latest: null, change: null, hasRatings: true });
    expect(trend.data.map((point) => point.ratingAfter)).toEqual([0, null, null]);
    expect(trend.data.map((point) => point.change)).toEqual([null, null, null]);
  });

  it('pads flat and single-point domains and treats an empty history as unavailable', () => {
    const trend = buildRatingTrend([{ ...history[0]!, ratingBefore: 0, ratingAfter: 0 }]);
    expect(trend).toMatchObject({ baseline: 0, latest: 0, change: 0, hasRatings: true });
    expect(trend.domain[0]).toBeLessThan(0);
    expect(trend.domain[1]).toBeGreaterThan(0);
    expect(buildRatingTrend([])).toMatchObject({ hasRatings: false, latest: null, change: null });
  });
});

describe('player rating chart', () => {
  it('shows loading placeholders, an honest empty state, and then the available history', async () => {
    const { rerender } = render(<RatingTrendChart report={null} pending />);
    const region = screen.getByRole('region', { name: 'ELO 趋势' });
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(region.querySelector('[data-slot="skeleton"]')).toBeTruthy();
    expect(screen.queryByText('暂无 ELO 趋势数据')).toBeNull();

    rerender(<RatingTrendChart report={reportFixture({ ratingTrend: [] })} />);
    expect(region.getAttribute('aria-busy')).toBe('false');
    expect(screen.getByText('暂无 ELO 趋势数据')).toBeTruthy();
    expect(region.querySelector('[data-slot="chart"]')).toBeNull();

    rerender(<RatingTrendChart report={reportFixture({ ratingTrend: history })} />);
    expect(screen.getByText('最近 3 场 · 从早到晚')).toBeTruthy();
    expect(screen.getByText('最近一场赛后 ELO').nextElementSibling?.textContent).toBe('1,935');
    expect(screen.getByText('区间变化').nextElementSibling?.textContent).toBe('+35.00');
    await act(() => vi.dynamicImportSettled());
    const chart = within(region).getByRole('img', { name: 'ELO 趋势' });
    expect(region.querySelector('[data-slot="chart"]')).toBeTruthy();
    expect(chart.getAttribute('width')).toBe('640');
    expect(chart.getAttribute('height')).toBe('200');
    expect(region.querySelector('[data-slot="skeleton"]')).toBeNull();

    rerender(<RatingTrendChart report={reportFixture({ ratingTrend: history })} pending />);
    expect(region.querySelector('[data-slot="skeleton"]')).toBeNull();
    expect(screen.getByText('+35.00')).toBeTruthy();
  });

  it.each([
    [1950, 'text-(--elo-increase)', '+50.00'],
    [1870, 'text-(--elo-decrease)', '-30.00'],
    [1900, '', '0.00'],
    [null, '', '—'],
  ] as const)(
    'uses signed semantic colors for a final rating of %s',
    (ratingAfter, color, label) => {
      render(
        <RatingTrendChart
          report={reportFixture({ ratingTrend: [history[0]!, { ...history[1]!, ratingAfter }] })}
        />,
      );
      const value = screen.getByText('区间变化').nextElementSibling!;
      expect(value.textContent).toBe(label);
      if (color) expect(value.classList.contains(color)).toBe(true);
      else expect(value.className).toBe('');
    },
  );

  it('offers one localized disclosure instead of focusable chart points', async () => {
    render(
      <LocaleContext.Provider value="en">
        <RatingTrendChart
          report={reportFixture({
            ratingTrend: [history[0]!, history[1]!, { ...history[2]!, ratingAfter: null }],
          })}
        />
      </LocaleContext.Provider>,
    );
    const region = screen.getByRole('region', { name: 'ELO trend' });
    expect(within(region).getByText('Last 3 matches · oldest to newest')).toBeTruthy();
    await act(() => vi.dynamicImportSettled());
    const chart = within(region).getByRole('img', { name: 'ELO trend' });
    expect(within(region).queryByRole('application')).toBeNull();
    expect(chart.hasAttribute('tabindex')).toBe(false);
    expect(chart.getAttribute('aria-describedby')).toBeNull();
    fireEvent.focus(chart);
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    const toggle = within(region).getByRole('button', { name: /Match-by-match ELO details/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(within(region).queryByRole('table')).toBeNull();
    fireEvent.click(toggle);
    const table = within(region).getByRole('table', { name: 'Match-by-match ELO details' });
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((header) => header.textContent),
    ).toEqual(['Match 1 · #10', 'Match 2 · #11', 'Match 3 · #12']);
    const missing = within(table).getByRole('row', { name: /Match 3 · #12/ });
    expect(
      within(missing)
        .getAllByRole('cell')
        .slice(0, 2)
        .map((cell) => cell.textContent),
    ).toEqual(['—', '—']);
    expect(table.querySelector('button, [tabindex]')).toBeNull();
  });
});
