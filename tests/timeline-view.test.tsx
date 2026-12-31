'@vitest-environment jsdom';
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { LocaleContext } from '../apps/web/src/hooks/useI18n';
import { TimelineView } from '../apps/web/src/features/timeline/TimelineView';
import { recordedReplay } from './timeline-fixture';
const { data } = recordedReplay();
afterEach(() => cleanup());
describe('production replay UI', () => {
  it.each(['zh', 'en'] as const)('renders real records and localized controls in %s', (locale) => {
    render(
      <LocaleContext.Provider value={locale}>
        <TimelineView data={data} />
      </LocaleContext.Provider>,
    );
    expect(within(screen.getByTestId('timeline-views')).getAllByRole('tab')).toHaveLength(5);
    expect(
      within(
        screen.getByRole('tablist', {
          name: locale === 'zh' ? '击毁记录排列方式' : 'Kill log order',
        }),
      ).getAllByRole('tab'),
    ).toHaveLength(2);
    expect(screen.getByTestId('swing-driver').textContent).toContain('1,985');
    expect(screen.getByTestId('swing-driver').textContent).toContain('90%');
    expect(screen.getByTestId('selected-moment').textContent).toContain('1,345');
    expect(screen.getByTestId('force-chart').getAttribute('aria-valuenow')).toBe('1383');
    expect(screen.getByTestId('timeline-deaths-range').textContent).toContain('21:33');
    expect(screen.getByTestId('timeline-deaths-range').textContent).toContain('23:03');
    expect(screen.getByTestId('replay-analysis').textContent).not.toMatch(/timeline\.|NaN/);
    expect(screen.getAllByTestId('timeline-death-row')).toHaveLength(12);
    expect(
      screen.getByRole('tab', { name: locale === 'zh' ? '投入与战果' : 'Efficiency' }),
    ).toBeTruthy();
  });
  it('navigates only moments matching both the player and the event type', async () => {
    const user = userEvent.setup();
    render(<TimelineView data={data} />);
    const header = within(screen.getByTestId('moment-header'));
    await user.click(header.getByRole('button', { name: /筛选玩家/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: /LWOLFACE/ }));
    await user.click(header.getByRole('button', { name: '损失' }));
    expect(screen.getAllByTestId('moment')).toHaveLength(1);
    const chart = screen.getByTestId('force-chart');
    expect(chart.getAttribute('aria-valuenow')).toBe('1217');
    await user.click(header.getByRole('button', { name: '高光' }));
    expect(screen.getAllByTestId('moment')).toHaveLength(2);
    fireEvent.keyDown(chart, { key: 'Home' });
    expect(screen.queryByTestId('selected-moment')).toBeNull();
    await user.click(header.getByRole('button', { name: '上一个关键时刻' }));
    expect(chart.getAttribute('aria-valuenow')).toBe('1680');
    await user.click(header.getByRole('button', { name: '下一个关键时刻' }));
    expect(chart.getAttribute('aria-valuenow')).toBe('545');
    await user.click(header.getByRole('button', { name: '转折' }));
    expect(screen.queryByTestId('moment')).toBeNull();
    expect(header.getByRole('button', { name: '下一个关键时刻' }).hasAttribute('disabled')).toBe(
      true,
    );
  });

  it('walks an event into the contributing unit with the same interval by default', async () => {
    const user = userEvent.setup();
    render(<TimelineView data={data} />);
    await user.click(screen.getByTestId('top-contributor'));
    const modal = await screen.findByRole('dialog', { name: '单位战果详情' });
    expect(within(modal).getByText(/21:33–23:03 的战果/)).toBeTruthy();
    const scopes = within(modal).getByRole('tablist', { name: '时间范围' });
    expect(within(scopes).getByRole('tab', { name: '21:33–23:03', selected: true })).toBeTruthy();
    expect(within(modal).getByTestId('net-equation').textContent).toContain('+200');
    await user.click(within(scopes).getByRole('tab', { name: '整次部署' }));
    expect(within(scopes).getByRole('tab', { name: '整次部署', selected: true })).toBeTruthy();
    expect(within(modal).getByTestId('net-equation').textContent).toContain('+380');
    expect(within(modal).queryByText(/21:33–23:03 的战果/)).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('selected-moment').textContent).toContain('21:33');
  });
  it('offers keyboard navigation, row expansion and a distinct empty state', async () => {
    const user = userEvent.setup();
    render(<TimelineView data={{ ...data, moments: [] }} />);
    expect(screen.getByText('没有匹配的关键时刻')).toBeTruthy();
    const chart = screen.getByRole('slider');
    fireEvent.keyDown(chart, { key: 'Home' });
    expect(chart.getAttribute('aria-valuenow')).toBe('0');
    fireEvent.keyDown(chart, { key: 'PageUp' });
    expect(chart.getAttribute('aria-valuenow')).toBe('60');
    await user.click(screen.getByRole('button', { name: /加载更多/ }));
    expect(screen.getAllByTestId('timeline-death-row')).toHaveLength(46);
    const last = screen.getAllByTestId('kill-group').at(-1)!;
    expect(within(last).getAllByTestId('timeline-death-row')).toHaveLength(6);
    const total = within(last).getByTestId('kill-subtotal').textContent;
    await user.click(screen.getByRole('button', { name: /加载更多/ }));
    expect(within(last).getByTestId('kill-subtotal').textContent).toBe(total);
    await user.click(screen.getByTestId('view-life'));
    const first = (await screen.findAllByTestId('life-row'))[0]!.getAttribute('aria-label');
    expect(first).toContain('#173417');
    const search = screen.getByRole('searchbox');
    await user.type(search, 'no-unit');
    expect(screen.getByText('没有符合条件的单位')).toBeTruthy();
    await user.click(screen.getByText('清除筛选'));
    expect((await screen.findAllByTestId('life-row'))[0]!.getAttribute('aria-label')).toBe(first);
  });
  it('retains individual deployments in the efficient frontier and the settlement', async () => {
    const user = userEvent.setup();
    render(<TimelineView data={data} />);
    await user.click(screen.getByTestId('view-scatter'));
    const circles = await screen.findAllByTestId('trade-point');
    expect(circles.reduce((s, p) => s + Number(p.dataset.count), 0)).toBe(483);
    await user.click(screen.getByRole('button', { name: '只看前沿' }));
    expect(screen.getAllByTestId('trade-point').every((p) => p.dataset.frontier === 'true')).toBe(
      true,
    );
    await user.click(screen.getByTestId('view-settlement'));
    const report = await screen.findByTestId('unit-record');
    expect(report.textContent).toContain('1,950');
    expect(within(report).getAllByTestId('kill-detail')).toHaveLength(5);
  });
  it('shows the stack total and each team count once in the scatter preview', async () => {
    render(<TimelineView data={data} />);
    fireEvent.click(screen.getByTestId('view-scatter'));
    const points = await screen.findAllByTestId('trade-point');
    const point = points.find((item) => item.dataset.key === '90:215')!;
    fireEvent.pointerMove(point);
    const preview = within(screen.getByTestId('trade-preview'));
    expect(preview.getByText('同点 3 个单位').textContent).toBe('同点 3 个单位Alpha3');
  });
  it('totals losses without naming sides and labels friendly and unattributed victims separately', () => {
    const legacy = recordedReplay('10006426').data;
    const changed = structuredClone(legacy);
    const unassigned = changed.replayDeaths.find((e) => e.killerId && !e.friendly)!;
    unassigned.killerId = null;
    render(<TimelineView data={{ ...changed, moments: [] }} />);
    expect(screen.getByTestId('loss-count').textContent).toContain('损失 534 个单位');
    expect(screen.getByTestId('loss-count').textContent).toContain('友伤 1');
    expect(screen.getByTestId('loss-count').textContent).toContain(
      '击毁方未知 ' + changed.replayDeaths.filter((e) => !e.killerId).length,
    );
    const total = changed.sorties
      .filter((u) => u.death !== null)
      .reduce((sum, u) => sum + u.cost, 0);
    expect(screen.getByTestId('loss-total').textContent).toBe(
      '损失价值 ' + total.toLocaleString('en-US'),
    );
    expect(screen.getByTestId('death-records').textContent).not.toMatch(/Alpha|Bravo/);
  });
  it('preserves identities for simultaneous kills of two matching targets', async () => {
    const user = userEvent.setup();
    render(<TimelineView data={recordedReplay('10006426').data} />);
    await user.click(screen.getByTestId('view-settlement'));
    await user.type(screen.getByRole('searchbox'), '163785');
    const ledger = within(screen.getByTestId('unit-record'));
    expect(screen.getByTestId('unit-record').textContent).not.toMatch(/Alpha|Bravo/);
    expect(ledger.getAllByTestId('kill-attacker')).toHaveLength(1);
    expect(ledger.getByTestId('kill-attacker').textContent).toMatch(/Su-57.*395/);
    expect(ledger.getAllByTestId('kill-detail')).toHaveLength(2);
    expect(ledger.getByTestId('kill-ledger').textContent).not.toMatch(/#\d+/);
    expect(ledger.getByTestId('kill-subtotal').textContent).toMatch(/2.*300/);
    await user.click(ledger.getAllByTestId('kill-detail')[1]!);
    expect((await screen.findByRole('dialog')).textContent).toContain('#163410');
  });
  it('keeps missing spatial data separate from a legitimate zero-loss period', async () => {
    const user = userEvent.setup();
    render(<TimelineView data={recordedReplay('10006836').data} />);
    await user.click(screen.getByTestId('view-map'));
    expect(await screen.findByText('缺少坐标，按时段显示战损')).toBeTruthy();
    expect(screen.getByTestId('map-terrain').getAttribute('data-scene')).toBe('oil-refinery');
    expect(screen.getByTestId('time-total').textContent).toBe('48,565');
    const cells = screen.getAllByTestId('time-loss-cell');
    const count = (summary: boolean) =>
      cells
        .filter((c) => (c.dataset.row === '*') === summary)
        .reduce((s, c) => s + Number(c.dataset.count), 0);
    expect(count(true)).toBe(379);
    expect(count(false)).toBe(379);
    await user.click(cells[0]!);
    expect(screen.getAllByTestId('map-loss')).toHaveLength(Number(cells[0]!.dataset.count));
    expect(screen.queryByTestId('loss-map')).toBeNull();
    await user.click(screen.getByTestId('view-overview'));
    expect(await screen.findByTestId('force-chart')).toBeTruthy();
  });
});
