'@vitest-environment jsdom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PlayerProfile, RpcOutputs } from '@ba/contracts';
import { fixtureBootstrap, reportFixture } from '../fixtures/ui';
import { translate } from '@/hooks/useI18n';
import { PlayersPanel } from '@/features/players/PlayersPanel';
import { ProfileDialog } from '@/features/players/ProfileDialog';
import { ReplayDialog } from '@/features/replays/ReplayDialog';
import { RecordingSettings } from '@/features/replays/RecordingSettings';
import { deferred } from '../fixtures/deferred';
import {
  localPlayer,
  secondPlayer,
  nativeFixture,
  wrapper,
  bootstrapForApp,
  renderApp,
} from './native';

describe('UX failure recovery', () => {
  it('discards a failed sidebar preference and provides an exit after a settings save failure', async () => {
    const initial = bootstrapForApp();
    const native = nativeFixture(initial, {
      'config.update': () => {
        throw new Error('Preferences are read-only');
      },
    });
    const { container } = renderApp(native.api);
    fireEvent.click(await screen.findByRole('button', { name: '折叠侧边栏' }));
    const alert = await within(container).findByRole('alert');
    expect(alert.textContent).toContain('Preferences are read-only');
    fireEvent.click(within(alert).getByRole('button', { name: '放弃未保存的更改' }));
    await waitFor(() => expect(within(container).queryByRole('alert')).toBeNull());
    expect(document.querySelector('.app-shell')?.classList.contains('sidebar-collapsed')).toBe(
      false,
    );
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const page = within(await screen.findByRole('dialog', { name: '设置' }));
    fireEvent.click(screen.getByRole('tab', { name: '外观' }));
    fireEvent.click(page.getByRole('button', { name: '森林 · 深色' }));
    await page.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    const prompt = within(await screen.findByRole('dialog', { name: '更改尚未保存' }));
    fireEvent.click(prompt.getByRole('button', { name: '放弃未保存的更改' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe(initial.config.theme));
    const writes = native.callsFor('config.update').length;
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    await screen.findByRole('dialog', { name: '设置' });
    expect(native.callsFor('config.update')).toHaveLength(writes);
    expect(within(container).queryByRole('alert')).toBeNull();
  });

  it('clears a connection error on retry and blocks duplicate checks while waiting', async () => {
    history.replaceState(null, '', '#settings/connection');
    const pending = deferred<RpcOutputs['api.health']>();
    let attempts = 0;
    const native = nativeFixture(bootstrapForApp(), {
      'api.health': () => {
        if (++attempts === 1) throw new Error('Connection timed out');
        return pending.promise;
      },
    });
    const { container } = renderApp(native.api);
    const check = await screen.findByRole('button', { name: '检查连接' });
    fireEvent.click(check);
    await screen.findByText('Error: Connection timed out');
    fireEvent.click(check);
    fireEvent.click(check);
    expect(attempts).toBe(2);
    expect(check.hasAttribute('disabled')).toBe(true);
    expect(screen.queryByText('Error: Connection timed out')).toBeNull();
    await act(async () => pending.resolve(fixtureBootstrap.health));
    await waitFor(() => expect(check.hasAttribute('disabled')).toBe(false));
    expect(within(container).queryByRole('alert')).toBeNull();
  });

  it('uses a newer health event instead of an older connection check response', async () => {
    history.replaceState(null, '', '#settings/connection');
    const pending = deferred<RpcOutputs['api.health']>();
    const native = nativeFixture(bootstrapForApp(), { 'api.health': () => pending.promise });
    renderApp(native.api);
    const card = within(await screen.findByRole('region', { name: 'API 健康检查' }));
    fireEvent.click(card.getByRole('button', { name: '检查连接' }));
    act(() =>
      native.emit({
        type: 'health',
        health: { state: 'partial', at: 200, checks: [] },
        revision: 1,
      }),
    );
    await act(async () => pending.resolve({ state: 'ok', at: 100, checks: [] }));
    expect(card.getByRole('status').textContent).toBe('服务部分可用');
    expect(card.getByRole('button', { name: '重试' })).toBeTruthy();
    act(() =>
      native.emit({ type: 'health', health: { state: 'ok', at: 300, checks: [] }, revision: 2 }),
    );
    expect(card.getByRole('status').textContent).toBe('服务可用');
    expect(card.getByRole('button', { name: '检查连接' })).toBeTruthy();
  });

  it('returns from a room report to its player and ignores the cancelled response', async () => {
    const pending = deferred<RpcOutputs['players.report']>();
    const bootstrap = bootstrapForApp();
    bootstrap.session.current = null;
    bootstrap.session.lobbyPlayers = [{ ...localPlayer, teamId: null }];
    const native = nativeFixture(bootstrap, { 'players.report': () => pending.promise });
    render(<PlayersPanel />, { wrapper: wrapper(native.api) });
    fireEvent.click(await screen.findByRole('button', { name: localPlayer.name }));
    expect(document.activeElement).toBe(document.querySelector('.player-report-panel'));
    fireEvent.click(screen.getByRole('button', { name: translate('zh', 'backToPlayers') }));
    const player = screen.getByRole('button', { name: localPlayer.name });
    expect(document.activeElement).toBe(player);
    await act(async () => pending.resolve(reportFixture({ name: 'Cancelled room report' })));
    expect(screen.queryByRole('heading', { name: /Cancelled room report/ })).toBeNull();
    expect(
      screen.getByRole('heading', { name: translate('zh', 'currentRoomPlayers') }),
    ).toBeTruthy();
  });

  it('copies only the name and ID from a player search result with a rating', async () => {
    const user = userEvent.setup();
    const copy = vi.spyOn(navigator.clipboard, 'writeText');
    const player = { id: '8863', name: 'Zola', level: 12, rating: 1900 };
    const native = nativeFixture(bootstrapForApp(), {
      'players.search': () => ({ source: 'network', players: [player] }),
    });
    render(<PlayersPanel />, { wrapper: wrapper(native.api) });
    await user.type(await screen.findByRole('searchbox'), player.name);
    await user.click(screen.getByRole('button', { name: '搜索' }));
    await user.click(await screen.findByRole('button', { name: '操作: Zola' }));
    await user.click(await screen.findByRole('menuitem', { name: '复制' }));
    expect(copy).toHaveBeenCalledExactlyOnceWith('Zola 8863');
  });

  it('returns from a search report without clearing the query or results', async () => {
    const native = nativeFixture(bootstrapForApp(), {
      'players.search': () => ({ source: 'local', players: [localPlayer] }),
    });
    render(<PlayersPanel />, { wrapper: wrapper(native.api) });
    const input = await screen.findByLabelText(translate('zh', 'searchLabel'));
    fireEvent.change(input, { target: { value: localPlayer.name } });
    fireEvent.click(screen.getByRole('button', { name: translate('zh', 'search') }));
    const result = await screen.findByRole('button', { name: new RegExp('^' + localPlayer.name) });
    fireEvent.click(result);
    await screen.findByRole('button', { name: translate('zh', 'backToPlayers') });
    fireEvent.click(screen.getByRole('button', { name: translate('zh', 'backToPlayers') }));
    expect((input as HTMLInputElement).value).toBe(localPlayer.name);
    expect(result.isConnected).toBe(true);
    expect(document.activeElement).toBe(result);
    expect(result.getAttribute('aria-pressed')).toBe('false');
  });

  it('invalidates the previous selection and its late report when a new search is submitted', async () => {
    const pending = deferred<RpcOutputs['players.report']>();
    let reports = 0;
    const native = nativeFixture(bootstrapForApp(), {
      'players.search': ({ query }) => ({
        source: 'network',
        players: query === 'first' ? [localPlayer] : [],
      }),
      'players.report': () =>
        ++reports === 1
          ? { ...reportFixture({ id: localPlayer.id }), name: 'Previous selection' }
          : pending.promise,
    });
    render(<PlayersPanel />, { wrapper: wrapper(native.api) });
    const search = await screen.findByLabelText(translate('zh', 'searchLabel'));
    fireEvent.change(search, { target: { value: 'first' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    const result = await screen.findByRole('button', { name: new RegExp('^' + localPlayer.name) });
    fireEvent.click(result);
    await screen.findByRole('heading', { name: /^Previous selection/ });
    fireEvent.click(result);
    fireEvent.change(search, { target: { value: 'missing' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    await screen.findByText('没有找到匹配的玩家');
    await act(async () =>
      pending.resolve({ ...reportFixture({ id: localPlayer.id }), name: 'Late selection' }),
    );
    expect(screen.queryByRole('heading', { name: /Previous selection|Late selection/ })).toBeNull();
    expect(screen.queryByRole('button', { name: '查蛆指数' })).toBeNull();
  });

  it('keeps search results in place during another query and cancels late results when cleared', async () => {
    const pending = deferred<RpcOutputs['players.search']>();
    const native = nativeFixture(bootstrapForApp(), {
      'players.search': ({ query }) =>
        query === 'first' ? { source: 'local', players: [localPlayer] } : pending.promise,
    });
    render(<PlayersPanel />, { wrapper: wrapper(native.api) });
    const input = (await screen.findByRole('searchbox', {
      name: translate('zh', 'searchLabel'),
    })) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'first' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    const result = await screen.findByRole('button', { name: new RegExp('^' + localPlayer.name) });
    await screen.findByText(
      translate('zh', 'searchResultSummary', { query: 'first', count: 1 }) +
        ' · ' +
        translate('zh', 'offline'),
    );
    fireEvent.change(input, { target: { value: 'second' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    expect(result.isConnected).toBe(true);
    expect(result.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(translate('zh', 'searchingPlayers'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '清除搜索' }));
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(document.querySelector('.player-results-card')).toBeNull();
    await act(async () => pending.resolve({ source: 'local', players: [secondPlayer] }));
    expect(document.querySelector('.player-results-card')).toBeNull();
    expect(screen.queryByText(translate('zh', 'searchingPlayers'))).toBeNull();
  });

  it('associates search failures with the input and recovers on a second submit', async () => {
    let attempts = 0;
    const native = nativeFixture(bootstrapForApp(), {
      'players.search': () => {
        if (++attempts === 1) throw new Error('Search temporarily unavailable');
        return { source: 'local', players: [localPlayer] };
      },
    });
    const { container } = render(<PlayersPanel />, { wrapper: wrapper(native.api) });
    const input = await screen.findByRole('searchbox', { name: translate('zh', 'searchLabel') });
    fireEvent.change(input, { target: { value: localPlayer.name } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    const error = await within(container).findByRole('alert');
    expect(error.textContent).toBe('Search temporarily unavailable');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(error.id);
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    await screen.findByRole('button', { name: new RegExp('^' + localPlayer.name) });
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(within(container).queryByRole('alert')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBe('player-search-hint');
  });

  it('keeps profile content in place while its two refresh requests finish separately', async () => {
    const nextProfile = deferred<PlayerProfile>();
    const nextReport = deferred<RpcOutputs['players.report']>();
    const profile: PlayerProfile = {
      id: localPlayer.id,
      name: 'Profile owner',
      names: [],
      firstSeen: null,
      lastSeen: null,
      encounters: [],
      banned: null,
      recentMatches: [],
      recentError: null,
      latestElo: 1500,
      info: {
        elo: 1500,
        kd: 2,
        winRate: 50,
        matchCount: 100,
        sampleCount: 100,
        category: null,
        topUnits: '',
        updatedAt: Date.now(),
        stale: false,
      },
    };
    const native = nativeFixture(bootstrapForApp(), {
      'players.profile': ({ force }) => (force ? nextProfile.promise : profile),
      'players.report': ({ force }) => (force ? nextReport.promise : reportFixture({ elo: 1501 })),
    });
    render(<ProfileDialog id={localPlayer.id} name="Profile owner" />, {
      wrapper: wrapper(native.api),
    });
    const report = await screen.findByText('1,501');
    const records = document.querySelector('.profile-records');
    await userEvent.setup().click(screen.getByRole('tab', { name: /^地图表现/ }));
    const refresh = screen.getByRole('button', { name: '刷新' });
    const header = refresh.closest<HTMLElement>('[data-slot="dialog-header"]')!;
    expect(header).toBeTruthy();
    expect(Array.from(header.querySelectorAll('button'))).toEqual([
      screen.getByRole('button', { name: translate('zh', 'openPlayerOnBatrace') }),
      screen.getByRole('button', { name: '复制玩家战绩摘要' }),
      refresh,
      screen.getByRole('button', { name: '关闭' }),
    ]);
    expect(Array.from(header.querySelectorAll('button'), (button) => button.textContent)).toEqual([
      '',
      '',
      '',
      '',
    ]);
    fireEvent.click(refresh);
    expect(report.isConnected).toBe(true);
    expect(document.querySelector('.profile-records')).toBe(records);
    expect(screen.queryByText('加载中…')).toBeNull();
    await act(async () => nextProfile.resolve({ ...profile, latestElo: 1600 }));
    expect(document.querySelector('.profile-records')).toBe(records);
    expect(screen.getByRole('tab', { name: /^地图表现/ }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getAllByText('最近一场 K/D')).toHaveLength(1);
    expect(refresh.hasAttribute('disabled')).toBe(true);
    await act(async () => nextReport.resolve(reportFixture({ elo: 1601 })));
    await screen.findByText('1,601');
    expect(refresh.hasAttribute('disabled')).toBe(false);
  });

  it('retries failed playback in place and exposes the selected playback speed', async () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    let attempts = 0;
    const native = nativeFixture(bootstrapForApp(), {
      'replays.play': () => {
        if (++attempts === 1) throw new Error('Replay temporarily unavailable');
        return { url: 'ba-replay://test/clip.webm' };
      },
    });
    const view = render(<ReplayDialog id="clip.webm" title="Replay" />, {
      wrapper: wrapper(native.api),
    });
    try {
      await screen.findByText('Replay temporarily unavailable');
      fireEvent.click(screen.getByRole('button', { name: '重试' }));
      await waitFor(() =>
        expect(view.container.ownerDocument.querySelector('video')).not.toBeNull(),
      );
      const speed = screen.getByRole('button', { name: '3×' });
      fireEvent.click(speed);
      expect(speed.getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByRole('button', { name: '1×' }).getAttribute('aria-pressed')).toBe('false');
      const video = document.querySelector('video')!;
      expect(video.playbackRate).toBe(3);
      fireEvent.error(video);
      fireEvent.click(screen.getByRole('button', { name: '重试' }));
      await waitFor(() => expect(attempts).toBe(3));
      fireEvent.loadedMetadata(document.querySelector('video')!);
      expect(document.querySelector('video')!.playbackRate).toBe(3);
    } finally {
      view.unmount();
      pause.mockRestore();
      load.mockRestore();
    }
  });

  it('waits for a slow display thumbnail before polling again', async () => {
    vi.useFakeTimers();
    const pending = deferred<string | null>();
    const native = nativeFixture(bootstrapForApp(), {
      'displays.thumbnail': () => pending.promise,
    });
    try {
      await act(async () => {
        render(<RecordingSettings />, { wrapper: wrapper(native.api) });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(native.callsFor('displays.thumbnail')).toHaveLength(1);
      await act(async () => pending.resolve('data:image/png;base64,preview'));
      expect(screen.getByAltText('显示器').getAttribute('src')).toBe(
        'data:image/png;base64,preview',
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(native.callsFor('displays.thumbnail')).toHaveLength(2);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });
});
