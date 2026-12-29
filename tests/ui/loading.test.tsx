'@vitest-environment jsdom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { RpcOutputs } from '@ba/contracts';
import { capturedMatches, matchFixture, reportFixture } from '../fixtures/ui';
import { translate } from '@/hooks/useI18n';
import { PlayersPanel } from '@/features/players/PlayersPanel';
import { ReportView } from '@/features/players/Reports';
import { ReplaysPanel } from '@/features/replays/ReplaysPanel';
import { DecksPanel } from '@/features/decks/DecksPanel';
import { MatchArchive } from '@/features/matches/MatchArchive';
import { BansPanel } from '@/features/bans/BansPanel';
import { MatchDialog } from '@/features/matches/MatchDialog';
import { CacheSettings } from '@/features/settings/CacheSettings';
import { Dashboard } from '@/features/overview/Dashboard';
import { Loading } from '@/components/ui';
import { Spinner } from '@/components/ui/spinner';
import { deferred } from '../fixtures/deferred';
import {
  localPlayer,
  nativeFixture,
  wrapper,
  bootstrapForApp,
  bannedPlayer,
  renderApp,
} from './native';

describe('application loading layouts', () => {
  it('retains a confirmed empty archive during a background refresh and refresh failure', async () => {
    const refresh = deferred<RpcOutputs['matches.list']>();
    let calls = 0;
    const native = nativeFixture(bootstrapForApp(), {
      'matches.list': () => (++calls === 1 ? [] : refresh.promise),
      'matches.scan': () => null,
    });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    await screen.findByText('第 0–0 条，共 0 条');
    const viewport = document.querySelector<HTMLElement>('.archive-grid-viewport')!;
    const empty = within(viewport).getByText(translate('zh', 'noFilteredMatches'));
    fireEvent.click(screen.getByRole('button', { name: translate('zh', 'refresh') }));
    await waitFor(() => expect(viewport.getAttribute('aria-busy')).toBe('true'));
    expect(viewport.querySelector('[data-slot="skeleton"]')).toBeNull();
    expect(viewport.contains(empty)).toBe(true);
    expect(screen.getByText('第 0–0 条，共 0 条')).toBeTruthy();
    await act(async () => refresh.reject(new Error('Archive refresh failed')));
    expect(viewport.getAttribute('aria-busy')).toBe('false');
    expect(screen.getByText('Archive refresh failed')).toBeTruthy();
    expect(viewport.querySelector('[data-slot="skeleton"]')).toBeNull();
  });
  it.each(['zh', 'en'] as const)(
    'reserves account rows in %s until the recognized-account request settles',
    async (locale) => {
      window.history.replaceState(null, '', '#settings/accounts');
      const pending = deferred<RpcOutputs['accounts.list']>();
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      const native = nativeFixture(initial, { 'accounts.list': () => pending.promise });
      renderApp(native.api);
      const panel = await screen.findByRole('tabpanel', { name: translate(locale, 'accounts') });
      await waitFor(() =>
        expect(panel.querySelector('.account-list [data-slot="skeleton"]')).toBeTruthy(),
      );
      expect(within(panel).queryByText(translate(locale, 'accountsEmpty'))).toBeNull();
      expect(within(panel).queryByRole('button', { name: translate(locale, 'delete') })).toBeNull();
      await act(async () => pending.resolve([]));
      expect(panel.querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(within(panel).getByText(translate(locale, 'accountsEmpty'))).toBeTruthy();
    },
  );

  it.each([false, true])(
    'reserves the first player search rows and removes them when failure is %s',
    async (fails) => {
      const pending = deferred<RpcOutputs['players.search']>();
      const native = nativeFixture(bootstrapForApp(), { 'players.search': () => pending.promise });
      render(<PlayersPanel />, { wrapper: wrapper(native.api) });
      fireEvent.change(await screen.findByLabelText(translate('zh', 'searchLabel')), {
        target: { value: 'loading-player' },
      });
      fireEvent.click(screen.getByRole('button', { name: translate('zh', 'search') }));
      const viewport = document.querySelector('.player-results-viewport')!;
      expect(viewport.getAttribute('aria-busy')).toBe('true');
      expect(viewport.querySelectorAll('.player-result-loading')).toHaveLength(5);
      expect(screen.queryByText(translate('zh', 'searchEmpty'))).toBeNull();
      await act(async () => {
        if (fails) pending.reject(new Error('Search unavailable'));
        else pending.resolve({ source: 'local', players: [] });
      });
      expect(document.querySelector('.player-results-viewport [data-slot="skeleton"]')).toBeNull();
      if (fails) {
        expect(viewport.isConnected).toBe(false);
        expect(screen.getByText('Search unavailable')).toBeTruthy();
      } else {
        expect(viewport.getAttribute('aria-busy')).toBe('false');
        expect(screen.getByText(translate('zh', 'searchEmpty'))).toBeTruthy();
      }
    },
  );
  it.each(['zh', 'en'] as const)(
    'localizes shared loading feedback in %s without nested announcements',
    async (locale) => {
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      const native = nativeFixture(initial);
      const view = render(<Loading />, { wrapper: wrapper(native.api) });
      await waitFor(() =>
        expect(within(view.container).getByRole('status').textContent).toBe(
          translate(locale, 'loading'),
        ),
      );
      expect(within(view.container).getAllByRole('status')).toHaveLength(1);
      expect(document.querySelector('[data-slot="spinner"]')?.getAttribute('aria-hidden')).toBe(
        'true',
      );
      view.rerender(<Spinner />);
      expect(
        within(view.container).getByRole('status', { name: translate(locale, 'loading') }),
      ).toBeTruthy();
    },
  );

  it('keeps cache sections mounted, reserves unknown values and retains usage while refreshing', async () => {
    const first = deferred<RpcOutputs['cache.stats']>();
    const next = deferred<RpcOutputs['cache.stats']>();
    let calls = 0;
    const native = nativeFixture(bootstrapForApp(), {
      'cache.stats': () => (++calls === 1 ? first.promise : next.promise),
    });
    render(<CacheSettings />, { wrapper: wrapper(native.api) });
    const cleanupHeading = await screen.findByText(translate('zh', 'cacheCleanup'));
    const usage = document.querySelector('.stats')!;
    expect(usage.querySelectorAll('[aria-busy="true"]')).toHaveLength(3);
    expect(document.querySelectorAll('.cache-category')).toHaveLength(2);
    expect(usage.textContent).not.toMatch(/\b0\b/);
    expect(
      screen
        .getByRole('button', { name: translate('zh', 'cacheClearAll') })
        .hasAttribute('disabled'),
    ).toBe(true);
    const data = {
      api: { entries: 3, expired: 2, bytes: 2048 },
      snapshots: { entries: 2, expired: 1, bytes: 1024 },
    };
    await act(async () => first.resolve(data));
    expect(usage.querySelector('[data-slot="skeleton"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: translate('zh', 'refresh') }));
    expect(document.querySelector('.stats')).toBe(usage);
    expect(usage.querySelector('[data-slot="skeleton"]')).toBeNull();
    expect(cleanupHeading.isConnected).toBe(true);
    expect(screen.getByText('3 KB')).toBeTruthy();
    await act(async () => next.reject(new Error('Usage refresh failed')));
    expect(screen.getByText('Usage refresh failed')).toBeTruthy();
    expect(screen.getByText('3 KB')).toBeTruthy();
  });

  it('keeps overview metrics unknown until history arrives and preserves the known room count', async () => {
    const pending = deferred<RpcOutputs['matches.list']>();
    const native = nativeFixture(bootstrapForApp(), { 'matches.list': () => pending.promise });
    render(<Dashboard />, { wrapper: wrapper(native.api) });
    await waitFor(() =>
      expect(document.querySelectorAll('.metric-content strong[aria-busy="true"]')).toHaveLength(3),
    );
    expect(document.querySelectorAll('.recent-matches tbody tr')).toHaveLength(3);
    expect(document.querySelectorAll('.metric-content strong[aria-busy="false"]')).toHaveLength(1);
    expect(screen.queryByText(translate('zh', 'noMatchesHint'))).toBeNull();
    await act(async () => pending.resolve([]));
    expect(document.querySelector('.recent-matches tbody')).toBeNull();
    expect(screen.getByText(translate('zh', 'noMatchesHint'))).toBeTruthy();
  });

  it.each(['archive', 'bans'] as const)(
    'keeps the %s table headers and column structure while waiting',
    async (kind) => {
      const matches = deferred<RpcOutputs['matches.list']>();
      const bans = deferred<RpcOutputs['bans.list']>();
      const native = nativeFixture(bootstrapForApp(), {
        'matches.list': () => matches.promise,
        'bans.list': () => bans.promise,
      });
      render(kind === 'archive' ? <MatchArchive /> : <BansPanel />, {
        wrapper: wrapper(native.api),
      });
      if (kind === 'archive')
        fireEvent.click(await screen.findByRole('button', { name: '列表视图' }));
      const table = await screen.findByRole('table');
      const header = table.querySelector('thead');
      const columns = kind === 'archive' ? 8 : 4;
      expect(table.getAttribute('aria-busy')).toBe('true');
      expect(table.querySelectorAll('th')).toHaveLength(columns);
      expect(table.querySelectorAll('tbody tr')).toHaveLength(kind === 'archive' ? 50 : 20);
      for (const row of table.querySelectorAll('tbody tr')) {
        expect(row.querySelectorAll('td')).toHaveLength(columns);
        expect(row.querySelector('[colspan]')).toBeNull();
      }
      expect(screen.queryByText('第 0–0 条，共 0 条')).toBeNull();
      await act(async () => {
        if (kind === 'archive') matches.resolve(capturedMatches);
        else bans.resolve([bannedPlayer()]);
      });
      expect(table.querySelector('thead')).toBe(header);
      expect(table.querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(table.getAttribute('aria-busy')).toBe('false');
    },
  );

  it('reserves both deck file panels and disables file actions before discovery settles', async () => {
    const pending = deferred<RpcOutputs['decks.list']>();
    const native = nativeFixture(bootstrapForApp(), { 'decks.list': () => pending.promise });
    render(<DecksPanel />, { wrapper: wrapper(native.api) });
    await waitFor(() =>
      expect(document.querySelectorAll('.deck-columns [data-slot="card"]')).toHaveLength(2),
    );
    expect(document.querySelectorAll('.deck-file-list[aria-busy="true"]')).toHaveLength(2);
    for (const button of document.querySelectorAll<HTMLButtonElement>('.deck-columns button'))
      expect(button.disabled).toBe(true);
    await act(async () =>
      pending.resolve({ found: false, decksDir: '', backupsDir: '', decks: [], backups: [] }),
    );
    expect(document.querySelector('.deck-columns [data-slot="skeleton"]')).toBeNull();
    expect(screen.getByRole('button', { name: translate('zh', 'settings') })).toBeTruthy();
  });

  it.each(['grid', 'list'] as const)(
    'reserves replay %s entries and avoids unknown zero counts',
    async (view) => {
      const pending = deferred<RpcOutputs['replays.list']>();
      const native = nativeFixture(bootstrapForApp(), { 'replays.list': () => pending.promise });
      render(<ReplaysPanel />, { wrapper: wrapper(native.api) });
      fireEvent.click(
        await screen.findByRole('button', {
          name: translate('zh', view === 'grid' ? 'gridView' : 'listView'),
        }),
      );
      const library = document.querySelector('.replay-library')!;
      expect(library.querySelectorAll('.replay-row')).toHaveLength(6);
      expect(library.textContent).not.toContain('0 B');
      expect(within(library as HTMLElement).queryByRole('button', { name: /^播放:/ })).toBeNull();
      await act(async () => pending.resolve([]));
      expect(library.querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(within(library as HTMLElement).getByText(translate('zh', 'empty'))).toBeTruthy();
    },
  );

  it('mounts the complete report shell without starting analysis before the report arrives', async () => {
    const native = nativeFixture(bootstrapForApp());
    const view = render(
      <ReportView report={null} pending id={localPlayer.id} name={localPlayer.name} />,
      { wrapper: wrapper(native.api) },
    );
    const report = await screen.findByRole('heading', { name: localPlayer.name });
    const units = screen.getByRole('table', { name: translate('zh', 'units') });
    expect(document.querySelectorAll('.stats dd[aria-busy="true"]')).toHaveLength(4);
    expect(screen.getByRole('button', { name: translate('zh', 'mapStatistics') })).toBeTruthy();
    expect(native.calls.some((call) => call.method === 'players.maggot')).toBe(false);
    view.rerender(
      <ReportView report={reportFixture({ id: localPlayer.id, name: localPlayer.name })} />,
    );
    await waitFor(() =>
      expect(native.calls.some((call) => call.method === 'players.maggot')).toBe(true),
    );
    expect(report.isConnected).toBe(true);
    expect(screen.getByRole('table', { name: translate('zh', 'units') })).toBe(units);
    expect(document.querySelector('.stats [data-slot="skeleton"]')).toBeNull();
  });

  it('mounts the match summary and both full team tables before details arrive', async () => {
    const pending = deferred<RpcOutputs['matches.detail']>();
    const native = nativeFixture(bootstrapForApp(), { 'matches.detail': () => pending.promise });
    render(<MatchDialog fid="1234567" />, { wrapper: wrapper(native.api) });
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.querySelectorAll('.match-team-table table')).toHaveLength(2));
    const overview = dialog.querySelector('.match-overview');
    expect(dialog.querySelector('.match-personal-card')).toBeNull();
    expect(dialog.querySelector('.match-detail-footnote')).toBeNull();
    expect(within(dialog).getAllByRole('tablist')).toHaveLength(2);
    expect(
      within(dialog)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['双方对照', '个人复盘', '交战关系', '时间线', '战绩总览', '作战效率', '补给与占点']);
    expect(within(dialog).queryByText('点击玩家展开详情')).toBeNull();
    for (const table of dialog.querySelectorAll('.match-team-table table')) {
      expect(table.querySelectorAll('th')).toHaveLength(7);
      expect(table.querySelectorAll('tbody td')).toHaveLength(35);
    }
    await act(async () => pending.resolve(matchFixture()));
    expect(dialog.querySelector('.match-overview')).toBe(overview);
    expect(dialog.querySelector('[data-slot="skeleton"]')).toBeNull();
  });
});
