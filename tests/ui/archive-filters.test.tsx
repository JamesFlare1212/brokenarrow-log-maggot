'@vitest-environment jsdom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Ban, PlayerProfile, RpcOutputs } from '@ba/contracts';
import { formatTime } from '@ba/shared';
import { App } from '@/app/App';
import { AppProvider, useApp } from '@/app/state';
import { fixtureBootstrap, matchFixture, reportFixture } from '../fixtures/ui';
import { translate } from '@/hooks/useI18n';
import { MatchArchive } from '@/features/matches/MatchArchive';
import { BansPanel } from '@/features/bans/BansPanel';
import { MatchDialog } from '@/features/matches/MatchDialog';
import { deferred } from '../fixtures/deferred';
import { nativeFixture, wrapper, bootstrapForApp, bannedPlayer } from './native';

describe('user interaction regressions', () => {
  it.each(['zh', 'en'] as const)(
    'shows the PvE mode in the %s archive and match detail',
    async (locale) => {
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      const pve = matchFixture({
        mode: 'pve',
        source: 'log',
        outcome: 'unknown',
        winnerTeamId: null,
        scenario: '- Zombie Survival',
        eloBefore: null,
        eloAfter: null,
      });
      const native = nativeFixture(initial, {
        'matches.list': () => [pve],
        'matches.detail': () => pve,
      });
      render(<MatchArchive />, { wrapper: wrapper(native.api) });
      fireEvent.click(
        await screen.findByRole('switch', {
          name: translate(locale, 'hideUnknownResults'),
        }),
      );
      expect(await screen.findByText('PvE')).toBeTruthy();
      fireEvent.click(
        await screen.findByRole('button', {
          name: translate(locale, 'matchOpenDetail', {
            map: pve.map,
            time: formatTime(pve.endedAt ?? pve.startedAt, locale),
          }),
        }),
      );
      await waitFor(() =>
        expect(native.calls.some((call) => call.method === 'matches.detail')).toBe(true),
      );
      expect(
        await screen.findByText('PvE', {
          selector: '.match-detail-page [data-slot="badge"]',
        }),
      ).toBeTruthy();
      expect(location.hash).toBe('#archive/match/' + pve.fid);
    },
  );

  it('retains an invalid match draft, associates errors and allows retry without dismissing a pending save', async () => {
    const pending = deferred<RpcOutputs['matches.add']>();
    let attempts = 0;
    const native = nativeFixture(bootstrapForApp(), {
      'matches.add': () => {
        if (++attempts === 1) throw new Error('Match temporarily unavailable');
        return pending.promise;
      },
    });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    const addLabel = translate('zh', 'addMatch');
    fireEvent.click(await screen.findByRole('button', { name: addLabel }));
    const modal = screen.getByRole('dialog', { name: addLabel });
    const dialog = within(modal);
    const input = dialog.getByRole('textbox', { name: '对局 ID' }) as HTMLInputElement;
    const submit = dialog.getByRole('button', { name: addLabel });
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.change(input, { target: { value: 'invalid' } });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(dialog.getByRole('alert').textContent).toBe(translate('zh', 'matchIdInvalid'));
    expect(input.getAttribute('aria-describedby')).toBe(dialog.getByRole('alert').id);
    expect(submit.hasAttribute('disabled')).toBe(true);
    fireEvent.change(input, { target: { value: ' 9227650 ' } });
    fireEvent.click(submit);
    await dialog.findByText('Error: Match temporarily unavailable');
    expect(input.value).toBe(' 9227650 ');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    fireEvent.click(submit);
    expect(dialog.queryByRole('alert')).toBeNull();
    expect(input.disabled).toBe(true);
    expect(dialog.queryByRole('button', { name: '关闭' })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: addLabel })).toBe(modal);
    expect(native.callsFor('matches.add').map((call) => call.input)).toEqual([
      { fid: '9227650' },
      { fid: '9227650' },
    ]);
    await act(async () => pending.resolve(matchFixture({ fid: '9227650' })));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('adds a match from the archive dialog and refreshes the list after saving', async () => {
    const user = userEvent.setup();
    let saved: ReturnType<typeof matchFixture> | null = null;
    const native = nativeFixture(bootstrapForApp(), {
      'matches.list': () => (saved ? [saved] : []),
      'matches.add': ({ fid }) => {
        saved = matchFixture({ id: 'added-match', fid, map: 'Added match' });
        return saved;
      },
    });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    await user.click(await screen.findByRole('button', { name: translate('zh', 'addMatch') }));
    const dialog = within(screen.getByRole('dialog', { name: translate('zh', 'addMatch') }));
    const submit = dialog.getByRole('button', { name: translate('zh', 'addMatch') });
    expect(submit.hasAttribute('disabled')).toBe(true);
    const input = dialog.getByRole('textbox', { name: translate('zh', 'matchId') });
    await user.type(input, 'abc');
    expect(submit.hasAttribute('disabled')).toBe(true);
    await user.clear(input);
    await user.type(input, '9227650');
    await user.click(submit);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Added match')).toBeTruthy();
    expect(native.callsFor('matches.add')).toEqual([
      { method: 'matches.add', input: { fid: '9227650' } },
    ]);
  });

  it('keeps the ban table mounted while a filter request is pending', async () => {
    const pending = deferred<Ban[]>();
    const rows = [
      bannedPlayer(),
      { ...bannedPlayer(), id: '9001', name: 'Unmet player', encountered: false },
    ];
    const native = nativeFixture(bootstrapForApp(), {
      'bans.list': ({ metOnly }) => (metOnly ? pending.promise : rows),
    });
    render(<BansPanel />, { wrapper: wrapper(native.api) });
    await screen.findByRole('button', { name: 'Unmet player #9001' });
    const list = screen.getByRole('table', { name: '封禁追踪' });
    const viewport = list.closest<HTMLElement>('[aria-busy]')!;
    fireEvent.click(screen.getByRole('switch', { name: '只看相遇' }));
    expect(viewport.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('table', { name: '封禁追踪' })).toBe(list);
    expect(within(list).getAllByRole('row').slice(1)).toHaveLength(2);
    await act(async () => pending.resolve([rows[0]!]));
    expect(viewport.getAttribute('aria-busy')).toBe('false');
    expect(screen.getByRole('table', { name: '封禁追踪' })).toBe(list);
    expect(within(list).getAllByRole('row').slice(1)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Unmet player #9001' })).toBeNull();
    expect(screen.queryByRole('navigation', { name: '封禁追踪' })).toBeNull();
  });

  it('paginates bans, resets list scrolling and filters, and clamps refreshed results', async () => {
    let rows = Array.from({ length: 45 }, (_, index) => ({
      ...bannedPlayer(),
      id: String(9000 + index),
      name: `Banned player ${index}`,
      encountered: index < 3,
    }));
    const native = nativeFixture(bootstrapForApp(), {
      'bans.list': ({ metOnly }) => (metOnly ? rows.filter((row) => row.encountered) : rows),
      'bans.sync': () => rows,
    });
    render(<BansPanel />, { wrapper: wrapper(native.api) });
    await screen.findByText('第 1–20 条，共 45 条');
    const filter = screen.getByRole('switch', { name: '只看相遇' });
    expect(filter.getAttribute('aria-checked')).toBe('false');
    const list = screen.getByRole('table', { name: '封禁追踪' });
    expect(within(list).getAllByRole('row').slice(1)).toHaveLength(20);
    expect(
      screen.getByRole('link', { name: '上一页' }).getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    fireEvent.scroll(list.closest('.ban-list-paged')!, { target: { scrollTop: 150 } });
    fireEvent.click(screen.getByRole('link', { name: '下一页' }));
    expect(list.closest('.ban-list-paged')!.scrollTop).toBe(0);
    expect(screen.getByRole('button', { name: 'Banned player 20 #9020' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Banned player 0 #9000' })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: '第 3 页' }));
    expect(within(list).getAllByRole('row').slice(1)).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Banned player 44 #9044' })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: '下一页' }).getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    fireEvent.click(filter);
    expect(filter.getAttribute('aria-checked')).toBe('true');
    await screen.findByRole('button', { name: 'Banned player 0 #9000' });
    expect(within(list).getAllByRole('row').slice(1)).toHaveLength(3);
    expect(screen.queryByRole('navigation', { name: '封禁追踪' })).toBeNull();
    filter.focus();
    fireEvent.click(filter);
    expect(filter.getAttribute('aria-checked')).toBe('false');
    await screen.findByText('第 1–20 条，共 45 条');
    fireEvent.click(screen.getByRole('link', { name: '第 3 页' }));
    rows = rows.slice(0, 25);
    fireEvent.click(screen.getByRole('button', { name: '同步' }));
    await screen.findByText('第 21–25 条，共 25 条');
    expect(screen.getByRole('button', { name: 'Banned player 24 #9024' })).toBeTruthy();
    expect(within(list).getAllByRole('row').slice(1)).toHaveLength(5);
    expect(screen.getByRole('link', { name: '第 2 页' }).getAttribute('aria-current')).toBe('page');
  });

  it('preserves mobile archive filters through dismissal and view changes', async () => {
    vi.stubGlobal('innerWidth', 375);
    const native = nativeFixture(bootstrapForApp(), {
      'matches.list': () => [
        matchFixture({ id: 'won', fid: '8001', map: 'Won map', outcome: 'win' }),
        matchFixture({ id: 'lost', fid: '8002', map: 'Lost map', outcome: 'loss' }),
      ],
    });
    const user = userEvent.setup();
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    await screen.findByText('Won map');
    const trigger = screen.getByRole('button', { name: translate('zh', 'archiveFilters') });
    await user.click(trigger);
    await user.click(screen.getByRole('tab', { name: translate('zh', 'winsOnly') }));
    expect(screen.queryByText('Lost map')).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    await user.click(trigger);
    expect(
      screen.getByRole('tab', { name: translate('zh', 'winsOnly') }).getAttribute('aria-selected'),
    ).toBe('true');
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: translate('zh', 'listView') }));
    const table = screen.getByRole('table', { name: translate('zh', 'archive') });
    expect(within(table).getByText('Won map')).toBeTruthy();
    expect(within(table).queryByText('Lost map')).toBeNull();
    expect(native.callsFor('matches.list')).toHaveLength(1);
  });

  it('preserves archive sorting and pagination when switching views without reloading matches', async () => {
    const rows = Array.from({ length: 55 }, (_, index) =>
      matchFixture({
        id: `grid-${index}`,
        map: `Grid map ${index}`,
        endedAt: 1_700_000_000_000 + 55 - index,
        eloBefore: 1500,
        eloAfter: 1500 + index,
        outcome: index % 2 === 0 ? 'win' : 'loss',
      }),
    );
    const native = nativeFixture(bootstrapForApp(), { 'matches.list': () => rows });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    await screen.findByText('Grid map 0');
    const gridToggle = screen.getByRole('button', { name: '网格视图' });
    expect(gridToggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('list', { name: '对局档案' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '列表视图' }));
    fireEvent.click(screen.getByRole('button', { name: 'ELO 变化' }));
    fireEvent.click(screen.getByRole('link', { name: '下一页' }));
    fireEvent.click(gridToggle);
    const grid = screen.getByRole('list', { name: '对局档案' });
    expect(gridToggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('table', { name: '对局档案' })).toBeNull();
    expect(grid.children).toHaveLength(5);
    expect(grid.children[0]?.textContent).toContain('Grid map 4');
    expect(screen.getByText('第 51–55 条，共 55 条')).toBeTruthy();
    fireEvent.click(gridToggle);
    expect(screen.getByRole('list', { name: '对局档案' })).toBe(grid);
    fireEvent.click(screen.getByRole('button', { name: '列表视图' }));
    expect(
      within(screen.getByRole('table', { name: '对局档案' })).getAllByRole('row')[1]?.textContent,
    ).toContain('Grid map 4');
    fireEvent.click(gridToggle);
    const currentViewport = screen.getByRole('list', { name: '对局档案' }).parentElement!;
    currentViewport.scrollTop = 150;
    fireEvent.click(screen.getByRole('tab', { name: '胜利' }));
    expect(currentViewport.scrollTop).toBe(0);
    expect(screen.getByText('第 1–28 条，共 28 条')).toBeTruthy();
    expect(native.callsFor('matches.list')).toHaveLength(1);
    expect(native.callsFor('matches.detail')).toHaveLength(0);
  });

  it('shows archive team relationships, rating fallbacks and player navigation without querying details', async () => {
    const players = matchFixture()
      .players.slice(0, 4)
      .map((player, index) => ({
        ...player,
        teamId: ([0, 1, 100, null] as const)[index] ?? null,
        newRating: index === 0 ? 2056 : null,
        oldRating: index === 1 ? 1876 : null,
      }));
    const match = matchFixture({ players, localPlayerId: players[1]!.id });
    const native = nativeFixture(bootstrapForApp(), { 'matches.list': () => [match] });
    function ModalProbe() {
      const { modal } = useApp();
      return <output data-testid="archive-modal">{JSON.stringify(modal)}</output>;
    }
    render(
      <>
        <MatchArchive />
        <ModalProbe />
      </>,
      { wrapper: wrapper(native.api) },
    );
    await screen.findByText(match.map);
    fireEvent.click(screen.getByRole('button', { name: '网格视图' }));
    const grid = within(screen.getByRole('list', { name: '对局档案' }));
    expect(grid.getByText('4 位玩家')).toBeTruthy();
    expect(grid.getByRole('heading', { name: 'Alpha · 敌方队伍' })).toBeTruthy();
    expect(grid.getByRole('heading', { name: 'Bravo · 我方队伍' })).toBeTruthy();
    expect(grid.getByRole('heading', { name: '观战' })).toBeTruthy();
    expect(grid.getByRole('heading', { name: '未知' })).toBeTruthy();
    expect(grid.getByText('2,056')).toBeTruthy();
    expect(grid.getByText('1,876')).toBeTruthy();
    expect(grid.getAllByText('—')).toHaveLength(2);
    expect(grid.queryByRole('button', { name: /刷新/ })).toBeNull();
    fireEvent.click(grid.getByRole('button', { name: players[0]!.name }));
    expect(JSON.parse(screen.getByTestId('archive-modal').textContent!)).toEqual({
      type: 'profile',
      id: players[0]!.id,
      name: players[0]!.name,
    });
    expect(native.callsFor('matches.detail')).toHaveLength(0);
  });

  it('shows ELO changes on archive cards with signed values and neutral missing ratings', async () => {
    const cases = [
      { before: 1500, after: 1520, value: '+20.00', color: 'elo-increase' },
      { before: 1500, after: 1480, value: '-20.00', color: 'elo-decrease' },
      { before: 1500, after: 1500, value: '0.00', color: null },
      { before: null, after: 1520, value: '—', color: null },
      { before: 1500, after: null, value: '—', color: null },
    ];
    const rows = cases.map((entry, index) =>
      matchFixture({
        id: `elo-grid-${index}`,
        fid: String(9500000 + index),
        map: `ELO map ${index}`,
        outcome: 'win',
        eloBefore: entry.before,
        eloAfter: entry.after,
      }),
    );
    const native = nativeFixture(bootstrapForApp(), { 'matches.list': () => rows });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    fireEvent.click(await screen.findByRole('button', { name: '网格视图' }));
    await screen.findByText('ELO map 0');
    for (const [index, entry] of cases.entries()) {
      const card = screen
        .getByRole('heading', { name: `ELO map ${index}` })
        .closest('.archive-card')!;
      const badge = within(card as HTMLElement).getByLabelText(`ELO 变化: ${entry.value}`);
      expect(badge.textContent).toBe(entry.value);
      expect(badge.firstElementChild?.classList.contains('elo-increase')).toBe(
        entry.color === 'elo-increase',
      );
      expect(badge.firstElementChild?.classList.contains('elo-decrease')).toBe(
        entry.color === 'elo-decrease',
      );
    }
  });

  it('keeps a recently ended game visible and replaces the pending report in the open detail view', async () => {
    const now = Date.now();
    const pending = matchFixture({
      id: '99123',
      fid: '99123',
      map: 'Pending map',
      endedAt: now - 25_000,
      outcome: 'unknown',
      localDeck: 'Known deck',
      points: 214,
      eloBefore: null,
      eloAfter: null,
      winnerTeamId: null,
      source: 'log',
      mode: 'ranked',
      restarted: false,
      updatedAt: now - 25_000,
    });
    const expired = {
      ...pending,
      id: '99124',
      fid: '99124',
      map: 'Old map',
      endedAt: now - 600_000,
    };
    let latest = pending;
    const native = nativeFixture(bootstrapForApp(), {
      'matches.list': () => [latest, expired],
      'matches.detail': () => ({ ...pending, warning: 'HTTP 404' }),
    });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    await screen.findByText(pending.map);
    const grid = screen.getByRole('list', { name: '对局档案' });
    expect(screen.getByRole('switch', { name: '隐藏未知结果' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(within(grid).getByText('等待战报')).toBeTruthy();
    expect(within(grid).queryByText(expired.map)).toBeNull();
    expect(within(grid).getByText(pending.players[0]!.name)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '列表视图' }));
    await screen.findByText('待结算');
    fireEvent.click(screen.getByRole('button', { name: '网格视图' }));
    fireEvent.click(await screen.findByText(pending.map));
    const detail = await screen.findByRole('heading', { name: pending.map, level: 2 });
    const page = within(detail.closest<HTMLElement>('.match-details')!);
    expect(await page.findByText('等待战报')).toBeTruthy();
    expect(page.getByText(/Known deck/)).toBeTruthy();
    expect(page.queryByText('HTTP 404')).toBeNull();
    fireEvent.click(page.getByRole('tab', { name: '作战效率' }));
    latest = {
      ...pending,
      source: 'api',
      updatedAt: now,
      outcome: 'win',
      eloBefore: 1600,
      eloAfter: 1615,
    };
    act(() => native.emit({ type: 'matches', revision: 10 }));
    await waitFor(() => expect(page.getByText('+15.00')).toBeTruthy());
    expect(page.queryByText('等待战报')).toBeNull();
    expect(page.getByRole('tab', { name: '作战效率' }).getAttribute('aria-selected')).toBe('true');
    expect(native.callsFor('matches.detail')).toHaveLength(1);
  });

  it('follows only the pending game in a dialog without fetching the archive or polling the network', async () => {
    const match = matchFixture({
      endedAt: Date.now() - 30_000,
      outcome: 'unknown',
      winnerTeamId: null,
      eloBefore: null,
      eloAfter: null,
      mode: 'ranked',
      restarted: false,
    });
    let ready = false;
    const native = nativeFixture(bootstrapForApp(), {
      'matches.detail': () => match,
      'matches.local': () =>
        ready ? { ...match, outcome: 'loss', eloBefore: 1500, eloAfter: 1480 } : match,
    });
    render(<MatchDialog fid={match.fid!} />, { wrapper: wrapper(native.api) });
    await screen.findByText('等待战报');
    ready = true;
    act(() => native.emit({ type: 'matches', revision: 11 }));
    await screen.findByText('-20.00');
    expect(screen.queryByText('等待战报')).toBeNull();
    expect(native.callsFor('matches.list')).toHaveLength(0);
    expect(native.callsFor('matches.detail')).toHaveLength(1);
  });

  it('shows archive grid loading, missing rosters and empty filters with a working reset', async () => {
    const pending = deferred<RpcOutputs['matches.list']>();
    const native = nativeFixture(bootstrapForApp(), { 'matches.list': () => pending.promise });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    expect(
      (await screen.findByRole('button', { name: '网格视图' })).getAttribute('aria-pressed'),
    ).toBe('true');
    const viewport = document.querySelector<HTMLDivElement>('.archive-grid-viewport')!;
    expect(viewport.getAttribute('aria-busy')).toBe('true');
    expect(
      screen
        .getAllByRole('status')
        .some((status) => status.textContent === translate('zh', 'loading')),
    ).toBe(true);
    expect(viewport.querySelectorAll('.archive-card')).toHaveLength(6);
    expect(viewport.querySelectorAll('.archive-card-players')).toHaveLength(12);
    const match = matchFixture({
      id: 'local:empty',
      fid: null,
      map: '',
      players: [],
      outcome: 'unknown',
    });
    await act(async () => pending.resolve([match]));
    expect(viewport.getAttribute('aria-busy')).toBe('false');
    expect(screen.getByRole('switch', { name: '隐藏未知结果' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.queryByRole('list', { name: '对局档案' })).toBeNull();
    expect(screen.getByText('第 0–0 条，共 0 条')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }));
    expect(screen.getByRole('list', { name: '对局档案' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '未记录' })).toBeTruthy();
    expect(screen.queryByText(match.id)).toBeNull();
    expect(screen.getByText('暂无玩家数据')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /我方队伍|敌方队伍/ })).toBeNull();
    expect(native.callsFor('matches.list')).toHaveLength(1);
  });

  it('sorts a flat rating between gains and losses and keeps missing changes last', async () => {
    const rows = [1500, null, 1507, 1499].map((eloAfter, i) =>
      matchFixture({
        id: 'rating-' + i,
        map: 'Rating ' + i,
        endedAt: 1700000000000 - i,
        eloBefore: 1500,
        eloAfter,
      }),
    );
    const native = nativeFixture(bootstrapForApp(), { 'matches.list': () => rows });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    await screen.findByText('Rating 0');
    fireEvent.click(screen.getByRole('button', { name: '列表视图' }));
    const sort = screen.getByRole('button', { name: 'ELO 变化' });
    const order = () => screen.getAllByText(/^Rating \d$/).map((cell) => cell.textContent);
    fireEvent.click(sort);
    expect(order()).toEqual(['Rating 2', 'Rating 0', 'Rating 3', 'Rating 1']);
    fireEvent.click(sort);
    expect(order()).toEqual(['Rating 3', 'Rating 0', 'Rating 2', 'Rating 1']);
  });

  it('sorts the entire archive, resets the selected page and preserves sortable column semantics', async () => {
    const rows = Array.from({ length: 55 }, (_, index) =>
      matchFixture({
        id: `sorted-${index}`,
        map: `Sorted map ${index}`,
        endedAt: 1_700_000_000_000 + 55 - index,
        eloBefore: 1500,
        eloAfter: 1500 + index,
      }),
    );
    const native = nativeFixture(bootstrapForApp(), { 'matches.list': () => rows });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    await screen.findByText('Sorted map 0');
    fireEvent.click(screen.getByRole('button', { name: '列表视图' }));
    fireEvent.click(screen.getByRole('link', { name: '下一页' }));
    await screen.findByText('Sorted map 54');
    const viewport = document.querySelector<HTMLDivElement>('.archive-table')!;
    fireEvent.scroll(viewport, { target: { scrollTop: 180 } });
    const sort = screen.getByRole('button', { name: 'ELO 变化' });
    fireEvent.click(sort);
    expect(screen.getByRole('link', { name: '第 1 页' }).getAttribute('aria-current')).toBe('page');
    expect(sort.closest('th')?.getAttribute('aria-sort')).toBe('descending');
    expect(
      within(screen.getByRole('table', { name: '对局档案' })).getAllByRole('row')[1]?.textContent,
    ).toContain('Sorted map 54');
    expect(viewport.scrollTop).toBe(0);
    fireEvent.click(sort);
    expect(sort.closest('th')?.getAttribute('aria-sort')).toBe('ascending');
    expect(
      within(screen.getByRole('table', { name: '对局档案' })).getAllByRole('row')[1]?.textContent,
    ).toContain('Sorted map 0');
  });

  it('filters the ban table locally and resets pagination without another service request', async () => {
    const rows = Array.from({ length: 45 }, (_, index) => ({
      ...bannedPlayer(),
      id: String(9000 + index),
      name: `Banned player ${index}`,
    }));
    const native = nativeFixture(bootstrapForApp(), { 'bans.list': () => rows });
    render(<BansPanel />, { wrapper: wrapper(native.api) });
    await screen.findByRole('button', { name: 'Banned player 0 #9000' });
    fireEvent.click(screen.getByRole('link', { name: '第 3 页' }));
    const search = screen.getByRole('searchbox', { name: '筛选名字或 ID' });
    fireEvent.change(search, { target: { value: '9044' } });
    expect(screen.getByRole('button', { name: 'Banned player 44 #9044' })).toBeTruthy();
    expect(
      within(screen.getByRole('table', { name: '封禁追踪' })).getAllByRole('row'),
    ).toHaveLength(2);
    expect(screen.queryByRole('navigation', { name: '封禁追踪' })).toBeNull();
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.getByRole('link', { name: '第 1 页' }).getAttribute('aria-current')).toBe('page');
    expect(native.callsFor('bans.list')).toHaveLength(1);
  });

  it('makes archive records beyond 500 reachable and resets pagination when filters change', async () => {
    const rows = Array.from({ length: 525 }, (_, index) => ({
      ...matchFixture({ id: String(1000 + index) }),
      map: `Archive map ${index}`,
      endedAt: 1_700_000_000_000 + index,
      outcome: index % 2 === 0 ? ('win' as const) : ('loss' as const),
      localPlayerId: index % 2 === 0 ? '1' : '2',
    }));
    const native = nativeFixture(structuredClone(fixtureBootstrap), {
      'matches.list': ({ accountId }) =>
        accountId ? rows.filter((m) => m.localPlayerId === accountId) : rows,
      'accounts.list': () =>
        ['1', '2'].map((id) => ({
          id,
          name: 'Shared name',
          persona: id,
          firstSeen: 0,
          lastSeen: 0,
          matchCount: 0,
        })),
    });
    render(
      <AppProvider api={native.api}>
        <MatchArchive />
      </AppProvider>,
    );
    await screen.findByText('Archive map 524');
    fireEvent.click(screen.getByRole('button', { name: '列表视图' }));
    const table = document.querySelector<HTMLDivElement>('.archive-table')!;
    table.scrollTop = 900;
    expect(screen.getAllByRole('row')).toHaveLength(51);
    expect(screen.getByText('样本数: 525')).toBeTruthy();
    expect(screen.getByText('第 1–50 条，共 525 条')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: '上一页' }).getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    fireEvent.click(screen.getByRole('link', { name: '下一页' }));
    expect(screen.getByRole('link', { name: '第 2 页' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('Archive map 474')).toBeTruthy();
    expect(table.scrollTop).toBe(0);
    expect(screen.getByText('第 51–100 条，共 525 条')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '第 11 页' }));
    expect(screen.getByText('Archive map 0')).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(26);
    expect(
      screen.getByRole('link', { name: '下一页' }).getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    expect(screen.getByText('第 501–525 条，共 525 条')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '上一页' }));
    expect(screen.getByRole('link', { name: '第 10 页' }).getAttribute('aria-current')).toBe(
      'page',
    );
    table.scrollTop = 500;
    fireEvent.click(screen.getByRole('tab', { name: '胜利' }));
    expect(table.scrollTop).toBe(0);
    expect(screen.getByRole('link', { name: '第 1 页' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('样本数: 263')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '全部结果' }));
    fireEvent.click(screen.getByRole('link', { name: '第 11 页' }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: '账号' }));
    expect(screen.getByRole('option', { name: 'Shared name · #1' })).toBeTruthy();
    await user.click(screen.getByRole('option', { name: 'Shared name · #2' }));
    await waitFor(() => expect(screen.getByText('样本数: 262')).toBeTruthy());
    expect(screen.getByRole('link', { name: '第 1 页' }).getAttribute('aria-current')).toBe('page');
  });

  it('hides unknown outcomes by default, supports toggling, and resets pagination and filters', async () => {
    const rows = [
      ...Array.from({ length: 12 }, (_, index) =>
        matchFixture({
          id: String(3000 + index),
          map: `Known result ${index}`,
          endedAt: 1_700_000_000_000 + index,
          outcome: index % 2 === 0 ? 'win' : 'loss',
          localPlayerId: '1',
        }),
      ),
      ...Array.from({ length: 50 }, (_, index) =>
        matchFixture({
          id: String(4000 + index),
          map: `Unknown result ${index === 0 ? 'A' : index === 1 ? 'B' : index}`,
          endedAt: 1_700_000_000_200 - index,
          outcome: 'unknown',
          localPlayerId: '2',
        }),
      ),
      matchFixture({
        id: '5000',
        map: 'Spectator result',
        endedAt: 1_700_000_000_201,
        outcome: 'spectator',
        localPlayerId: '1',
      }),
    ];
    const native = nativeFixture(structuredClone(fixtureBootstrap), {
      'matches.list': ({ accountId }) =>
        accountId ? rows.filter((match) => match.localPlayerId === accountId) : rows,
      'accounts.list': () => [
        {
          id: '2',
          name: 'Unknown account',
          persona: '2',
          firstSeen: 0,
          lastSeen: 0,
          matchCount: 50,
        },
      ],
    });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    await screen.findByText('Known result 0');
    const toggle = screen.getByRole('switch', { name: '隐藏未知结果' }) as HTMLInputElement;
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByText('Unknown result A')).toBeNull();
    expect(screen.getByText('样本数: 13')).toBeTruthy();
    fireEvent.click(toggle);
    await screen.findByText('Unknown result A');
    expect(toggle.getAttribute('aria-checked') === 'true').toBe(false);
    fireEvent.click(screen.getByRole('link', { name: '下一页' }));
    const table = document.querySelector<HTMLDivElement>('.archive-grid-viewport')!;
    table.scrollTop = 900;
    toggle.focus();
    await userEvent.setup().keyboard(' ');
    expect(toggle.getAttribute('aria-checked') === 'true').toBe(true);
    expect(table.scrollTop).toBe(0);
    expect(screen.getByRole('link', { name: '第 1 页' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('样本数: 13')).toBeTruthy();
    const pagination = screen.getByRole('navigation', { name: '对局档案分页' });
    expect(within(pagination).getByText('第 1–13 条，共 13 条')).toBeTruthy();
    expect(
      within(pagination).getByRole('link', { name: '上一页' }).getAttribute('aria-disabled') ===
        'true',
    ).toBe(true);
    expect(
      within(pagination).getByRole('link', { name: '下一页' }).getAttribute('aria-disabled') ===
        'true',
    ).toBe(true);
    expect(within(pagination).queryByRole('combobox', { name: '页码' }) === null).toBe(true);
    expect(within(pagination).getByRole('link', { name: '第 1 页' })).toBeTruthy();
    expect(screen.queryByText('Unknown result A')).toBeNull();
    expect(screen.queryByText('Unknown result B')).toBeNull();
    expect(screen.getByText('Spectator result')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '胜利' }));
    expect(screen.getByText('样本数: 6')).toBeTruthy();
    expect(toggle.getAttribute('aria-checked') === 'true').toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: '全部结果' }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: '账号' }));
    await user.click(screen.getByRole('option', { name: 'Unknown account · #2' }));
    await screen.findByText('样本数: 0');
    expect(screen.getByRole('navigation', { name: '对局档案分页' })).toBeTruthy();
    expect(screen.getByText('第 0–0 条，共 0 条')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }));
    await screen.findByText('Unknown result A');
    expect(toggle.getAttribute('aria-checked') === 'true').toBe(false);
    expect(screen.getByText('样本数: 63')).toBeTruthy();
    expect(screen.getByRole('link', { name: '第 2 页' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: '账号' }).textContent).toBe('全部账号');
  });

  it('scans local logs before refreshing the archive and exposes a busy state during the scan', async () => {
    const pending = deferred<null>();
    let rows = [matchFixture({ id: '101' })];
    const native = nativeFixture(structuredClone(fixtureBootstrap), {
      'matches.list': () => rows,
      'matches.scan': () => pending.promise,
    });
    render(
      <AppProvider api={native.api}>
        <MatchArchive />
      </AppProvider>,
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '刷新' }).hasAttribute('disabled')).toBe(false),
    );
    const calls = native.calls.length;
    fireEvent.click(screen.getByRole('button', { name: '刷新' }));
    const scanning = screen.getByRole('button', { name: '扫描本地日志中…' });
    expect(scanning.hasAttribute('disabled')).toBe(true);
    expect(scanning.getAttribute('aria-busy')).toBe('true');
    expect(native.calls.slice(calls).map((call) => call.method)).toEqual(['matches.scan']);
    await act(async () => {
      rows = [...rows, matchFixture({ id: '102' })];
      pending.resolve(null);
      await pending.promise;
    });
    await screen.findByText('样本数: 2');
    expect(native.calls.slice(calls).map((call) => call.method)).toEqual([
      'matches.scan',
      'matches.list',
    ]);
  });

  it('keeps one dialog active while allowing a return from the player to the ban alert', async () => {
    const ban = bannedPlayer();
    const profile: PlayerProfile = {
      id: ban.id,
      name: ban.name,
      names: [],
      firstSeen: null,
      lastSeen: null,
      encounters: [],
      banned: ban,
      recentMatches: [],
      recentError: null,
      latestElo: 2200,
      info: null,
    };
    const native = nativeFixture(bootstrapForApp(), {
      'players.profile': () => profile,
      'players.report': ({ id }) => ({ ...reportFixture({ id }), name: ban.name }),
    });
    render(
      <AppProvider api={native.api}>
        <App />
      </AppProvider>,
    );
    await screen.findByRole('main', { name: '总览' });
    act(() => native.emit({ type: 'bans', list: [ban], newly: [ban], revision: 1 }));
    const alert = screen.getByRole('dialog', { name: translate('zh', 'banAlert') });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(within(alert).getByRole('button', { name: '调查羁绊' }));
    await screen.findByRole('dialog', { name: 'Banned Arrow · #9000' });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.queryByRole('dialog', { name: translate('zh', 'banAlert') })).toBeNull();
    await waitFor(() =>
      expect(native.calls.some((call) => call.method === 'players.profile')).toBe(true),
    );
    fireEvent.click(screen.getByRole('button', { name: '返回上一级' }));
    await screen.findByRole('dialog', { name: translate('zh', 'banAlert') });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });
});
