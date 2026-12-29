'@vitest-environment jsdom';
import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { RpcOutputs } from '@ba/contracts';
import { BATRACE_ORIGIN } from '@ba/contracts';
import { formatMetric, formatTime } from '@ba/shared';
import { useApp } from '../apps/web/src/app/state';
import {
  capturedLocalMatch,
  capturedMatches,
  capturedProfiles,
  matchFixture,
  reportFixture,
} from './fixtures/ui';
import { translate } from '../apps/web/src/hooks/useI18n';
import { PlayersPanel } from '../apps/web/src/features/players/PlayersPanel';
import { ReportView } from '../apps/web/src/features/players/Reports';
import { ReplaysPanel } from '../apps/web/src/features/replays/ReplaysPanel';
import { DecksPanel } from '../apps/web/src/features/decks/DecksPanel';
import { Button, Dialog } from '../apps/web/src/components/ui';
import { MatchArchive } from '../apps/web/src/features/matches/MatchArchive';
import { BansPanel } from '../apps/web/src/features/bans/BansPanel';
import { MatchDialog } from '../apps/web/src/features/matches/MatchDialog';
import { CacheSettings } from '../apps/web/src/features/settings/CacheSettings';
import { Dashboard } from '../apps/web/src/features/overview/Dashboard';
import { Loading } from '../apps/web/src/components/ui';
import { Spinner } from '../apps/web/src/components/ui/spinner';
import { deferred } from './fixtures/deferred';
import {
  localPlayer,
  nativeFixture,
  wrapper,
  renderApp,
  bootstrapForApp,
  bannedPlayer,
} from './ui/native';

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

describe('match archive row actions', () => {
  it.each(['zh', 'en'] as const)(
    'refreshes a match directly in %s, rejects repeated clicks, and keeps the row while reloading',
    async (locale) => {
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      const match = matchFixture({ outcome: 'win' });
      const detail = deferred<RpcOutputs['matches.detail']>();
      const list = deferred<RpcOutputs['matches.list']>();
      let listCalls = 0;
      const native = nativeFixture(initial, {
        'matches.list': () => (++listCalls === 1 ? [match] : list.promise),
        'matches.detail': () => detail.promise,
      });
      render(<MatchArchive />, { wrapper: wrapper(native.api) });
      fireEvent.click(await screen.findByRole('button', { name: translate(locale, 'listView') }));
      const row = (await screen.findByText(match.map)).closest('tr')!;
      const refresh = within(row).getByRole('button', { name: /^(刷新|Refresh)/ });
      fireEvent.click(refresh);
      fireEvent.click(refresh);
      fireEvent.click(refresh.parentElement!);
      expect(native.callsFor('matches.detail')).toEqual([
        { method: 'matches.detail', input: { fid: match.fid, force: true } },
      ]);
      expect(refresh.hasAttribute('disabled')).toBe(true);
      expect(refresh.getAttribute('aria-busy')).toBe('true');
      act(() =>
        native.emit({
          type: 'watcher',
          watcher: native.backend.watcher,
          revision: native.backend.revision + 1,
        }),
      );
      const currentRefresh = within(row).getByRole('button', { name: /^(刷新|Refresh)/ });
      expect(currentRefresh.hasAttribute('disabled')).toBe(true);
      fireEvent.click(currentRefresh);
      expect(native.callsFor('matches.detail')).toHaveLength(1);
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.querySelector('.match-detail-page')).toBeNull();
      const user = userEvent.setup();
      await user.click(within(row).getByRole('button', { name: /^(更多操作|More actions)/ }));
      expect(
        screen
          .getByRole('menuitem', { name: translate(locale, 'delete') })
          .getAttribute('aria-disabled'),
      ).toBe('true');
      await user.keyboard('{Escape}');
      await act(async () => detail.resolve(match));
      expect(listCalls).toBe(2);
      expect(refresh.hasAttribute('disabled')).toBe(true);
      expect(screen.getByText(match.map).closest('tr')).toBe(row);
      expect(row.querySelector('[data-slot="skeleton"]')).toBeNull();
      await act(async () => list.resolve([match]));
      expect(refresh.hasAttribute('disabled')).toBe(false);
      expect(refresh.getAttribute('aria-busy')).toBe('false');
      expect(document.querySelector('.match-detail-page')).toBeNull();
    },
  );

  it('keeps a failed refresh in the archive, reports the error, and allows retry', async () => {
    const match = matchFixture({ outcome: 'win' });
    const pending = deferred<RpcOutputs['matches.detail']>();
    let attempts = 0;
    const native = nativeFixture(bootstrapForApp(), {
      'matches.list': () => [match],
      'matches.detail': () => (++attempts === 1 ? pending.promise : match),
    });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    fireEvent.click(await screen.findByRole('button', { name: '列表视图' }));
    const row = (await screen.findByText(match.map)).closest('tr')!;
    const refresh = within(row).getByRole('button', { name: /^刷新/ });
    fireEvent.click(refresh);
    await act(async () => pending.reject(new Error('Match refresh unavailable')));
    expect(await screen.findByText('Error: Match refresh unavailable')).toBeTruthy();
    expect(refresh.hasAttribute('disabled')).toBe(false);
    expect(native.callsFor('matches.list')).toHaveLength(1);
    expect(screen.getByText(match.map).closest('tr')).toBe(row);
    fireEvent.click(refresh);
    await waitFor(() => expect(refresh.getAttribute('aria-busy')).toBe('false'));
    expect(attempts).toBe(2);
    expect(native.callsFor('matches.list')).toHaveLength(2);
    expect(document.querySelector('.match-detail-page')).toBeNull();
  });

  it('disables remote actions without a match ID but still allows confirmed deletion', async () => {
    const match = capturedLocalMatch;
    const remove = vi.fn(() => ({ removed: true }));
    const native = nativeFixture(bootstrapForApp(), {
      'matches.list': () => [match],
      'matches.delete': remove,
    });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    fireEvent.click(await screen.findByRole('switch', { name: '隐藏未知结果' }));
    fireEvent.click(await screen.findByRole('button', { name: '列表视图' }));
    const row = (await screen.findByText(match.map)).closest('tr')!;
    expect(within(row).getByRole('button', { name: /^查看/ }).hasAttribute('disabled')).toBe(false);
    const user = userEvent.setup();
    await user.click(within(row).getByRole('button', { name: /^更多操作/ }));
    expect(
      screen.getByRole('menuitem', { name: '查看详情' }).getAttribute('aria-disabled'),
    ).not.toBe('true');
    expect(
      screen.getByRole('menuitem', { name: '在 BATrace 打开' }).getAttribute('aria-disabled'),
    ).toBe('true');
    expect(native.calls.some((call) => call.method === 'matches.detail')).toBe(false);
    await user.click(screen.getByRole('menuitem', { name: '删除' }));
    const dialog = await screen.findByRole('alertdialog', { name: '删除对局记录？' });
    expect(remove).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: '删除' }));
    await waitFor(() => expect(remove).toHaveBeenCalledExactlyOnceWith({ id: match.id }));
  });
});

describe('match detail navigation and disclosure', () => {
  it('opens a local grid card and navigates between local and online records', async () => {
    const local = capturedLocalMatch;
    const remote = capturedMatches[0]!;
    history.replaceState(null, '', '#archive');
    const native = nativeFixture(bootstrapForApp(), { 'matches.list': () => [remote, local] });
    renderApp(native.api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('switch', { name: '隐藏未知结果' }));
    const opener = await screen.findByRole('button', {
      name: translate('zh', 'matchOpenDetail', {
        map: local.map,
        time: formatTime(local.endedAt ?? local.startedAt, 'zh'),
      }),
    });
    expect(opener.hasAttribute('disabled')).toBe(false);
    const card = within(opener.closest('.archive-card')! as HTMLElement);
    await user.click(card.getByText('本地日志'));
    const page = within(document.querySelector('.match-detail-page')! as HTMLElement);
    await page.findByText(formatMetric(local.points));
    await user.click(screen.getByRole('button', { name: '上一局' }));
    await waitFor(() =>
      expect(native.calls).toContainEqual({
        method: 'matches.detail',
        input: { fid: remote.fid, force: false },
      }),
    );
    expect(page.queryByText('本地日志')).toBeNull();
    await user.click(screen.getByRole('button', { name: '下一局' }));
    await page.findByText(formatMetric(local.points));
    expect(location.hash).toBe('#archive/match/' + encodeURIComponent(local.id));
    await user.click(screen.getByRole('link', { name: '对局档案' }));
    await waitFor(() => expect(document.querySelector('.match-detail-page')).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it.each(['zh', 'en'] as const)(
    'opens recorded local details from the %s list and preserves missing values',
    async (locale) => {
      history.replaceState(null, '', '#archive');
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      const match = capturedLocalMatch;
      const native = nativeFixture(initial, { 'matches.list': () => [match] });
      renderApp(native.api);
      const user = userEvent.setup();
      await user.click(
        await screen.findByRole('switch', { name: translate(locale, 'hideUnknownResults') }),
      );
      await user.click(screen.getByRole('button', { name: translate(locale, 'listView') }));
      const row = (await screen.findByText(match.map)).closest('tr')!;
      expect(within(row).getAllByText(translate(locale, 'matchUnrecorded'))).toHaveLength(2);
      const open = within(row).getByRole('button', {
        name: translate(locale, 'matchOpenDetail', {
          map: match.map,
          time: formatTime(match.endedAt ?? match.startedAt, locale),
        }),
      });
      await user.click(open);
      await waitFor(() =>
        expect(native.calls).toContainEqual({ method: 'matches.local', input: { id: match.id } }),
      );
      const page = within(document.querySelector('.match-detail-page')! as HTMLElement);
      expect(await page.findByText(translate(locale, 'matchLocalOnlyHint'))).toBeTruthy();
      const breadcrumb = screen.getByRole('navigation', { name: translate(locale, 'breadcrumb') });
      expect(breadcrumb.textContent).toContain(translate(locale, 'matchLocalOnly'));
      expect(breadcrumb.textContent).not.toContain(match.id);
      expect(page.getByText(translate(locale, 'matchLocalOnly'))).toBeTruthy();
      const points = page.getByText(translate(locale, 'matchLogPoints'));
      expect(points.textContent).toContain(formatMetric(match.points));
      const scoreboard = page.getByRole('region', { name: translate(locale, 'matchScoreboard') });
      expect(scoreboard.querySelectorAll('.match-player-toggle')).toHaveLength(
        match.players.length,
      );
      expect(
        screen
          .getByRole('button', { name: translate(locale, 'matchRefreshCurrent') })
          .hasAttribute('disabled'),
      ).toBe(true);
      expect(
        page
          .getByRole('button', { name: translate(locale, 'openBatrace') })
          .hasAttribute('disabled'),
      ).toBe(true);
      expect(page.queryByRole('button', { name: translate(locale, 'matchCopyId') })).toBeNull();
      expect(page.queryByText(match.id)).toBeNull();
      expect(page.queryByText(translate(locale, 'loading'))).toBeNull();
      expect(
        native.calls.some(
          (call) =>
            call.method === 'matches.detail' ||
            call.method === 'external.open' ||
            call.method === 'replays.list',
        ),
      ).toBe(false);
      expect(location.hash).toBe('#archive/match/' + encodeURIComponent(match.id));
      await user.click(
        within(breadcrumb).getByRole('link', { name: translate(locale, 'archive') }),
      );
      await waitFor(() => expect(document.querySelector('.match-detail-page')).toBeNull());
      expect(document.activeElement).toBe(open);
    },
  );

  it('loads a local-only detail deep link without a summary and returns a missing record error locally', async () => {
    const match = capturedLocalMatch;
    history.replaceState(null, '', '#archive/match/' + encodeURIComponent(match.id));
    const native = nativeFixture(bootstrapForApp(), { 'matches.list': () => [] });
    const mounted = render(<MatchArchive />, { wrapper: wrapper(native.api) });
    await screen.findByText(translate('zh', 'matchLocalOnlyHint'));
    const page = within(document.querySelector('.match-detail-page')! as HTMLElement);
    expect(await page.findByText(translate('zh', 'matchLocalOnlyHint'))).toBeTruthy();
    await page.findByText(formatMetric(match.points));
    expect(native.calls.some((call) => call.method === 'matches.detail')).toBe(false);
    mounted.unmount();
    history.replaceState(null, '', '#archive/match/' + encodeURIComponent('local:missing'));
    const missing = nativeFixture(bootstrapForApp(), { 'matches.list': () => [] });
    render(<MatchArchive />, { wrapper: wrapper(missing.api) });
    expect(
      await screen.findByText(/No recorded local match fixture for local:missing/),
    ).toBeTruthy();
    expect(missing.calls.some((call) => call.method === 'matches.detail')).toBe(false);
  });

  it('opens details from the keyboard menu, follows filtered sorting, and restores archive focus and scroll', async () => {
    history.replaceState(null, '', '#archive');
    const rows = [
      matchFixture({
        id: 'nav-a',
        fid: '101',
        map: 'First victory',
        outcome: 'win',
        endedAt: 3000,
      }),
      matchFixture({
        id: 'nav-b',
        fid: '102',
        map: 'Hidden defeat',
        outcome: 'loss',
        endedAt: 2000,
      }),
      matchFixture({
        id: 'nav-c',
        fid: '103',
        map: 'Second victory',
        outcome: 'win',
        endedAt: 1000,
      }),
    ];
    const native = nativeFixture(bootstrapForApp(), {
      'matches.list': () => rows,
      'matches.detail': ({ fid }) => rows.find((match) => match.fid === fid)!,
    });
    renderApp(native.api);
    await screen.findByText('First victory');
    fireEvent.click(screen.getByRole('button', { name: '列表视图' }));
    fireEvent.click(screen.getByRole('tab', { name: '胜利' }));
    const table = screen.getByRole('table', { name: '对局档案' });
    const viewport = table.closest<HTMLElement>('.archive-table')!;
    viewport.scrollTop = 120;
    const opener = within(table).getByRole('button', { name: /更多操作：First victory/ });
    opener.focus();
    const user = userEvent.setup();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(await screen.findByRole('menuitem', { name: '查看详情' }));
    await user.keyboard('{Enter}');
    const heading = await screen.findByRole('heading', { name: 'First victory' });
    expect(document.activeElement).toBe(heading);
    expect(screen.queryByRole('table', { name: '对局档案' })).toBeNull();
    expect(screen.getByRole('button', { name: '上一局' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '下一局' }));
    await screen.findByRole('heading', { name: 'Second victory' });
    expect(screen.getByRole('button', { name: '下一局' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('link', { name: '对局档案' }));
    await screen.findByRole('table', { name: '对局档案' });
    expect(screen.getByRole('tab', { name: '胜利' }).getAttribute('aria-selected')).toBe('true');
    expect(viewport.scrollTop).toBe(120);
    expect(document.activeElement).toBe(opener);
    expect(native.callsFor('matches.list')).toHaveLength(1);
  });

  it('ignores selection and secondary controls but opens a noninteractive archive row', async () => {
    const match = matchFixture();
    const openExternal = vi.fn(() => null);
    const native = nativeFixture(bootstrapForApp(), {
      'matches.list': () => [match],
      'external.open': openExternal,
    });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    fireEvent.click(await screen.findByRole('button', { name: '列表视图' }));
    const map = await screen.findByText(match.map);
    expect(map.closest('button')).toBeNull();
    const selection = vi
      .spyOn(window, 'getSelection')
      .mockReturnValue({ toString: () => match.map } as Selection);
    fireEvent.click(map);
    expect(native.calls.some((call) => call.method === 'matches.detail')).toBe(false);
    selection.mockRestore();
    const row = map.closest('tr')!;
    await userEvent.setup().click(within(row).getByRole('button', { name: /^更多操作/ }));
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(native.calls.some((call) => call.method === 'matches.detail')).toBe(false);
    await userEvent.setup().click(screen.getByRole('menuitem', { name: '在 BATrace 打开' }));
    expect(openExternal).toHaveBeenCalledExactlyOnceWith({
      url: `${BATRACE_ORIGIN}/match/${match.fid}`,
    });
    expect(document.querySelector('.match-detail-page')).toBeNull();
    fireEvent.click(map);
    await screen.findByRole('heading', { name: match.map });
    expect(native.callsFor('matches.detail')).toHaveLength(1);
  });

  it.each(['zh', 'en'] as const)(
    'shows archive actions only for the detail route and returns through its parent or sidebar in %s',
    async (locale) => {
      const match = matchFixture();
      history.replaceState(null, '', `#archive/match/${match.fid}`);
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      initial.config.panelOrder = ['current', 'archive'];
      const native = nativeFixture(initial, { 'matches.list': () => [match] });
      renderApp(native.api);
      const heading = await screen.findByRole('heading', { name: match.map });
      expect(heading.closest('.match-detail-page')).toBeTruthy();
      const breadcrumb = within(
        screen.getByRole('navigation', { name: translate(locale, 'breadcrumb') }),
      );
      expect(
        breadcrumb
          .getByRole('link', {
            name: `${translate(locale, 'matchDetail')} #${match.fid}`,
          })
          .getAttribute('aria-current'),
      ).toBe('page');
      const parent = breadcrumb.getByRole('link', {
        name: translate(locale, 'archive'),
      });
      parent.focus();
      await userEvent.setup().keyboard('{Enter}');
      expect(await screen.findByRole('list', { name: translate(locale, 'archive') })).toBeTruthy();
      expect(location.hash).toBe('#archive');
      expect(
        breadcrumb.queryByText(`${translate(locale, 'matchDetail')} #${match.fid}`),
      ).toBeNull();
      fireEvent.click(document.querySelector('[data-match-open]')!);
      await screen.findByRole('heading', { name: match.map });
      expect(
        within(document.querySelector('.match-details')!).queryByRole('button', {
          name: translate(locale, 'archive'),
        }),
      ).toBeNull();
      expect(
        screen.getByRole('group', { name: translate(locale, 'matchDetail') }).closest('.topbar'),
      ).toBeTruthy();
      fireEvent.click(breadcrumb.getByRole('link', { name: translate(locale, 'archive') }));
      expect(await screen.findByRole('list', { name: translate(locale, 'archive') })).toBeTruthy();
      expect(location.hash).toBe('#archive');
      fireEvent.click(document.querySelector('[data-match-open]')!);
      await screen.findByRole('heading', { name: match.map });
      fireEvent.click(
        document.querySelector(`.nav-item[aria-label="${translate(locale, 'archive')}"]`)!,
      );
      expect(await screen.findByRole('list', { name: translate(locale, 'archive') })).toBeTruthy();
      expect(location.hash).toBe('#archive');
      expect(document.querySelector('.match-detail-page')).toBeNull();
      expect(screen.queryByRole('group', { name: translate(locale, 'matchDetail') })).toBeNull();
    },
  );

  it.each(['zh', 'en'] as const)(
    'keeps player breadcrumbs scoped to the visible page and restores the result focus in %s',
    async (locale) => {
      history.replaceState(null, '', '#players');
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      initial.config.panelOrder = ['current', 'players'];
      const native = nativeFixture(initial);
      const user = userEvent.setup();
      renderApp(native.api);
      await user.type(await screen.findByRole('searchbox'), localPlayer.id);
      await user.click(screen.getByRole('button', { name: translate(locale, 'search') }));
      const opener = await waitFor(() => {
        const button = document.querySelector<HTMLButtonElement>(
          `[data-player-select="${localPlayer.id}"]`,
        );
        expect(button).toBeTruthy();
        return button!;
      });
      await user.click(opener);
      const label = `${localPlayer.name} #${localPlayer.id}`;
      const navigation = () =>
        within(screen.getByRole('navigation', { name: translate(locale, 'breadcrumb') }));
      expect(await navigation().findByRole('link', { name: label })).toBeTruthy();
      await user.click(navigation().getByRole('link', { name: translate(locale, 'overview') }));
      expect(navigation().queryByText(label)).toBeNull();
      await user.click(
        within(
          screen.getByRole('navigation', { name: translate(locale, 'workspaceNav') }),
        ).getByRole('button', { name: translate(locale, 'players') }),
      );
      expect(await navigation().findByRole('link', { name: label })).toBeTruthy();
      const parent = navigation().getByRole('link', {
        name: translate(locale, 'players'),
      });
      parent.focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(navigation().queryByText(label)).toBeNull());
      expect(document.activeElement).toBe(opener);
    },
  );

  it('does not replace the next match with a late response from the previous one', async () => {
    const pending = deferred<RpcOutputs['matches.detail']>();
    const first = matchFixture({ id: 'race-a', fid: '201', map: 'Pending match', endedAt: 2000 });
    const second = matchFixture({ id: 'race-b', fid: '202', map: 'Current match', endedAt: 1000 });
    const native = nativeFixture(bootstrapForApp(), {
      'matches.list': () => [first, second],
      'matches.detail': ({ fid }) => (fid === first.fid ? pending.promise : second),
    });
    history.replaceState(null, '', '#archive');
    renderApp(native.api);
    fireEvent.click(await screen.findByRole('button', { name: /查看 Pending match/ }));
    fireEvent.click(screen.getByRole('button', { name: '下一局' }));
    await screen.findByRole('heading', { name: 'Current match' });
    await act(async () => pending.resolve(first));
    expect(screen.queryByRole('heading', { name: 'Pending match' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Current match' })).toBeTruthy();
  });

  it('keeps local Bravo first, preserves unknown results and distinguishes missing values from zero', async () => {
    const match = matchFixture({ outcome: 'unknown', winnerTeamId: null });
    const local = match.players.find((player) => player.teamId === 1)!;
    match.localPlayerId = local.id;
    local.lossesScore = 0;
    local.destructionScore = 100;
    local.objectivesCaptured = 0;
    match.players.find((player) => player.teamId === 0)!.destructionScore = null;
    const native = nativeFixture(bootstrapForApp(), { 'matches.detail': () => match });
    render(<MatchDialog fid={match.fid!} />, { wrapper: wrapper(native.api) });
    await screen.findByRole('heading', { name: match.map });
    const teams = document.querySelectorAll('.match-team');
    expect(teams[0]!.getAttribute('aria-label')).toBe('Bravo');
    expect(teams[0]!.querySelector('.match-team-heading')!.textContent).toContain('未知');
    expect(teams[1]!.querySelector('.match-team-total')!.textContent).toContain('—');
    const row = screen.getByRole('button', { name: local.name }).closest('tr')!;
    expect(row.hasAttribute('data-self')).toBe(true);
    expect(within(row).queryByText(translate('zh', 'you'), { exact: true })).toBeNull();
    expect(row.textContent).toContain('∞');
    expect(within(row).getAllByText('0').length).toBeGreaterThan(0);
    expect(screen.queryByText('胜利')).toBeNull();
    expect(screen.queryByText('失败')).toBeNull();
  });

  it('preserves expanded statistics and the selected group through a failed refresh and supports all recordings', async () => {
    const match = matchFixture();
    const local = match.players[0]!;
    let detailCalls = 0;
    let replayCalls = 0;
    const native = nativeFixture(bootstrapForApp(), {
      'matches.detail': () => {
        if (++detailCalls > 1) throw new Error('Detail refresh failed');
        return match;
      },
      'replays.list': () => {
        if (++replayCalls === 1) throw new Error('Recording service unavailable');
        return ['First camera', 'Second camera'].map((name, index) => ({
          id: `replay-${index}`,
          fid: match.fid,
          map: match.map,
          uploaderId: null,
          uploaderName: name,
          teamId: 0,
          size: 100,
          createdAt: 0,
          durationSec: 60,
          test: false,
        }));
      },
    });
    function ModalProbe() {
      const { modal } = useApp();
      return <output data-testid="replay-route">{JSON.stringify(modal)}</output>;
    }
    render(
      <>
        <MatchDialog fid={match.fid!} />
        <ModalProbe />
      </>,
      { wrapper: wrapper(native.api) },
    );
    await screen.findByRole('heading', { name: match.map });
    await screen.findByText(/Recording service unavailable/);
    const user = userEvent.setup();
    screen.getByRole('tab', { name: '战绩总览' }).focus();
    await user.keyboard('{ArrowRight}');
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: '作战效率' }).getAttribute('aria-selected')).toBe(
        'true',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: local.name }));
    const expansion = document.querySelector('.match-player-details')!;
    expect(expansion.querySelectorAll('dt')).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: '刷新' }));
    await screen.findByText('Detail refresh failed');
    expect(document.querySelector('.match-player-details')).toBe(expansion);
    expect(screen.getByRole('tab', { name: '作战效率' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.click(await screen.findByRole('button', { name: '观看录像 · Second camera' }));
    expect(JSON.parse(screen.getByTestId('replay-route').textContent!)).toMatchObject({
      type: 'replay',
      id: 'replay-1',
    });
  });

  it('opens grid cards by click or keyboard and restores focus through detail and profile navigation', async () => {
    history.replaceState(null, '', '#archive');
    const match = matchFixture();
    const native = nativeFixture(bootstrapForApp(), { 'matches.list': () => [match] });
    renderApp(native.api);
    await screen.findByText(match.map);
    expect(screen.getByRole('button', { name: '网格视图' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    const grid = screen.getByRole('list', { name: '对局档案' });
    const card = within(grid)
      .getByRole('heading', { name: match.map })
      .closest<HTMLElement>('.archive-card')!;
    const cardOpener = within(card).getByRole('button', { name: /查看 .* 的对局详情/ });
    expect(within(card).queryByText('查看详情')).toBeNull();
    const viewport = grid.parentElement!;
    viewport.scrollTop = 150;
    fireEvent.click(card.querySelector('.archive-card-meta')!);
    await screen.findByRole('heading', { name: match.map });
    fireEvent.click(screen.getByRole('link', { name: '对局档案' }));
    await waitFor(() => expect(document.activeElement).toBe(cardOpener));
    expect(viewport.scrollTop).toBe(150);
    await userEvent.setup().keyboard('{Enter}');
    await screen.findByRole('heading', { name: match.map });
    const player = match.players.find((player) => capturedProfiles[player.id])!;
    fireEvent.click(screen.getByRole('button', { name: player.name }));
    const opener = screen.getByRole('button', { name: player.name });
    fireEvent.contextMenu(opener, { button: 2, clientX: 20, clientY: 30 });
    await userEvent.setup().click(screen.getByRole('menuitem', { name: '查看玩家资料' }));
    const profile = await screen.findByRole('dialog');
    fireEvent.click(within(profile).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: player.name }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

describe('shared dialog focus recovery', () => {
  function FocusHarness() {
    const [route, setRoute] = useState<'first' | 'second' | null>(null);
    return (
      <>
        <Button onClick={() => setRoute('first')}>Open dialog</Button>
        {route === 'first' && (
          <Dialog open title="First dialog" onClose={() => setRoute(null)}>
            <Button onClick={() => setRoute('second')}>Open next dialog</Button>
          </Dialog>
        )}
        {route === 'second' && (
          <Dialog open title="Second dialog" onClose={() => setRoute(null)}>
            <Button>Next action</Button>
          </Dialog>
        )}
      </>
    );
  }

  it('returns focus to the connected opener after the final dialog closes', async () => {
    const user = userEvent.setup();
    render(<FocusHarness />);
    const opener = screen.getByRole('button', { name: 'Open dialog' });
    await user.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'First dialog' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('does not restore focus to the old opener while another dialog replaces the first', async () => {
    const user = userEvent.setup();
    render(<FocusHarness />);
    const opener = screen.getByRole('button', { name: 'Open dialog' });
    await user.click(opener);
    const first = await screen.findByRole('dialog', { name: 'First dialog' });
    const focus = vi.spyOn(opener, 'focus');
    await user.click(within(first).getByRole('button', { name: 'Open next dialog' }));
    const second = await screen.findByRole('dialog', { name: 'Second dialog' });
    await waitFor(() => expect(second.contains(document.activeElement)).toBe(true));
    expect(screen.queryByRole('dialog', { name: 'First dialog' })).toBeNull();
    expect(focus).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});
