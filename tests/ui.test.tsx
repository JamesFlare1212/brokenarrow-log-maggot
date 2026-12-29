'@vitest-environment jsdom';
import { useState, type ReactNode } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AppEvent,
  Ban,
  Bootstrap,
  Bridge,
  PlayerProfile,
  RecordingState,
  RpcInputs,
  RpcMethod,
  RpcOutputs,
} from '@ba/contracts';
import { BATRACE_ORIGIN, configSchema } from '@ba/contracts';
import { formatMetric, formatDuration, formatTime, matchTitles, summarizeMaggot } from '@ba/shared';
import { App } from '../apps/web/src/app/App';
import { AppProvider, useApp } from '../apps/web/src/app/state';
import {
  capturedAccounts,
  capturedLocalMatch,
  capturedMatches,
  capturedPlayers,
  capturedReports,
  capturedProfiles,
  fixtureBootstrap,
  matchFixture,
  reportFixture,
} from './fixtures/ui';
import { useRequest } from '../apps/web/src/hooks/useRequest';
import { translate } from '../apps/web/src/hooks/useI18n';
import { SessionPanel } from '../apps/web/src/features/session/SessionPanel';
import { PlayersPanel } from '../apps/web/src/features/players/PlayersPanel';
import { ProfileDialog } from '../apps/web/src/features/players/ProfileDialog';
import { ReportMatchTable, ReportView } from '../apps/web/src/features/players/Reports';
import { ReplayDialog } from '../apps/web/src/features/replays/ReplayDialog';
import { RecordingSettings } from '../apps/web/src/features/replays/RecordingSettings';
import { ReplaysPanel } from '../apps/web/src/features/replays/ReplaysPanel';
import { DecksPanel } from '../apps/web/src/features/decks/DecksPanel';
import { SidebarProvider } from '../apps/web/src/components/ui/sidebar';
import { Button, Dialog } from '../apps/web/src/components/ui';
import { ApiStatus } from '../apps/web/src/components/ApiStatus';
import { UpdatePanel } from '../apps/web/src/features/settings/UpdatePanel';
import { UpdateButton } from '../apps/web/src/features/settings/UpdateButton';
import { MatchArchive } from '../apps/web/src/features/matches/MatchArchive';
import { BansPanel } from '../apps/web/src/features/bans/BansPanel';
import { MatchDialog } from '../apps/web/src/features/matches/MatchDialog';
import { CacheSettings } from '../apps/web/src/features/settings/CacheSettings';
import { Dashboard } from '../apps/web/src/features/overview/Dashboard';
import { Loading } from '../apps/web/src/components/ui';
import { Spinner } from '../apps/web/src/components/ui/spinner';
import { DevelopmentApp } from '../apps/web/src/dev/DevelopmentApp';

type Handler<K extends RpcMethod> = (input: RpcInputs[K]) => RpcOutputs[K] | Promise<RpcOutputs[K]>;
type Handlers = { [K in RpcMethod]: Handler<K> };
interface Call {
  method: RpcMethod;
  input: RpcInputs[RpcMethod];
}
const localPlayer = capturedPlayers.find((p) => p.id === fixtureBootstrap.session.localPlayerId)!;
const secondPlayer = capturedPlayers.find((p) => p.id !== localPlayer.id)!;
const missingHandlers: RpcMethod[] = [];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function nativeFixture(
  initial = structuredClone(fixtureBootstrap),
  overrides: Partial<Handlers> = {},
) {
  const backend = structuredClone(initial);
  const defaults: Partial<Handlers> = {
    'matches.list': ({ accountId }) =>
      structuredClone(capturedMatches.filter((m) => !accountId || m.localPlayerId === accountId)),
    'matches.detail': ({ fid }) => {
      const match = capturedMatches.find((match) => match.fid === fid);
      if (!match) throw new Error('No recorded match fixture for ' + fid);
      return structuredClone(match);
    },
    'matches.local': ({ id }) => {
      if (id !== capturedLocalMatch.id)
        throw new Error('No recorded local match fixture for ' + id);
      return structuredClone(capturedLocalMatch);
    },
    'accounts.list': () => structuredClone(capturedAccounts),
    'players.search': ({ query }) => ({
      source: 'local',
      players: structuredClone(
        capturedPlayers.filter(
          (player) =>
            player.id.includes(query) || player.name.toLowerCase().includes(query.toLowerCase()),
        ),
      ),
    }),
    'players.report': ({ id }) => {
      const report = capturedReports[id];
      if (!report) throw new Error('No recorded player report for ' + id);
      return structuredClone(report);
    },
    'players.profile': ({ id }) => {
      const profile = capturedProfiles[id];
      if (!profile) throw new Error('No recorded player profile for ' + id);
      return structuredClone(profile);
    },
    'players.maggot': ({ id }) => summarizeMaggot(id, []),
    'bans.list': () => [],
    'decks.list': () => ({
      found: false,
      decksDir: 'test-profile/Decks',
      backupsDir: '',
      decks: [],
      backups: [],
    }),
    'replays.list': () => [],
    'replays.directory': () => ({ dir: 'test-profile/recordings', count: 0 }),
    'displays.list': () => [],
  };
  const listeners = new Set<(event: AppEvent) => void>();
  const calls: Call[] = [];
  const timeline: string[] = [];
  let subscriptions = 0;
  let unsubscriptions = 0;

  const emit = (event: AppEvent) => {
    if (event.revision > backend.revision) {
      backend.revision = event.revision;
      switch (event.type) {
        case 'config':
          backend.config = structuredClone(event.config);
          break;
        case 'session':
          backend.session = structuredClone(event.session);
          break;
        case 'watcher':
          backend.watcher = structuredClone(event.watcher);
          break;
        case 'recording':
          backend.recording = structuredClone(event.recording);
          break;
      }
    }
    for (const callback of listeners) callback(structuredClone(event));
  };

  const api: Bridge = {
    invoke: async <K extends RpcMethod>(method: K, input: RpcInputs[K]): Promise<RpcOutputs[K]> => {
      calls.push({ method, input: structuredClone(input) });
      timeline.push(`invoke:${method}`);
      const override = overrides[method] as Handler<K> | undefined;
      if (override) return override(input);
      if (method === 'app.bootstrap') return structuredClone(backend) as RpcOutputs[K];
      if (method === 'config.update') {
        const config = configSchema.parse({
          ...backend.config,
          ...(input as RpcInputs['config.update']),
        });
        emit({ type: 'config', config, revision: backend.revision + 1 });
        return structuredClone(config) as RpcOutputs[K];
      }
      const handler = defaults[method] as Handler<K> | undefined;
      if (handler) return handler(input);
      missingHandlers.push(method);
      throw new Error(`UI test must provide an RPC handler for ${method}`);
    },
    subscribe: (callback) => {
      subscriptions++;
      timeline.push('subscribe');
      listeners.add(callback);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        unsubscriptions++;
        listeners.delete(callback);
      };
    },
  };

  return {
    api,
    calls,
    timeline,
    emit,
    backend,
    get activeSubscriptions() {
      return listeners.size;
    },
    get subscriptions() {
      return subscriptions;
    },
    get unsubscriptions() {
      return unsubscriptions;
    },
  };
}

function wrapper(api: Bridge) {
  return function TestProvider({ children }: { children: ReactNode }) {
    return (
      <AppProvider api={api}>
        <SidebarProvider>{children}</SidebarProvider>
      </AppProvider>
    );
  };
}

function bootstrapForApp(): Bootstrap {
  const bootstrap = structuredClone(fixtureBootstrap);
  bootstrap.config.panelOrder = ['current'];
  return bootstrap;
}

function bannedPlayer(): Ban {
  return {
    id: '9000',
    name: 'Banned Arrow',
    steamId: '',
    rating: 2200,
    firstSeenAt: 1000,
    lastSeenAt: 2000,
    encountered: true,
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  expect(missingHandlers.splice(0)).toEqual([]);
});

describe('API status indicator', () => {
  it('shows every endpoint before the first check and runs checks inside the details without duplicate requests', async () => {
    const pending = deferred<RpcOutputs['api.health']>();
    const onCheck = vi.fn(() => pending.promise);
    const native = nativeFixture(bootstrapForApp());
    render(<ApiStatus health={{ state: 'unknown', at: 0, checks: [] }} onCheck={onCheck} />, {
      wrapper: wrapper(native.api),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'API · 未知' }));
    const details = within(explanation());
    expect(details.getAllByText('未检查')).toHaveLength(31);
    expect(details.getByText('/api/players/search')).toBeTruthy();
    expect(details.getByText('/api/match')).toBeTruthy();
    const check = details.getByRole('button', { name: 'API 健康检查' });
    fireEvent.click(check);
    fireEvent.click(check);
    expect(onCheck).toHaveBeenCalledTimes(1);
    expect(check.getAttribute('aria-busy')).toBe('true');
    await act(async () =>
      pending.resolve({
        state: 'ok',
        at: 1000,
        checks: [
          '/api/players/search',
          '/api/players/info',
          '/api/leaderboard/ban',
          '/api/players/matches',
          '/api/match',
        ].map((path) => ({ path, ok: true, ms: 12, status: 200 })),
      }),
    );
    expect(screen.getByRole('button', { name: 'API · 服务可用' })).toBeTruthy();
    expect(details.getAllByText('HTTP 200 · 12 ms')).toHaveLength(5);
    expect(check.getAttribute('aria-busy')).toBe('false');
  });

  it('names the match detail API and preserves its block diagnostics beside the page fallback', async () => {
    const native = nativeFixture(bootstrapForApp());
    render(
      <ApiStatus
        health={{
          state: 'partial',
          at: Date.now(),
          checks: [
            {
              path: '/api/match?matchid=9227650',
              ok: false,
              status: 403,
              ms: 100,
              failure: 'blocked',
              rayId: 'match-health-ray',
              fallback: { path: '/match/9227650', ok: true, status: 200, ms: 200 },
            },
          ],
        }}
      />,
      { wrapper: wrapper(native.api) },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'API · 服务部分可用' }));
    const tooltip = within(explanation());
    for (const text of [
      '对局详情',
      '/api/match?matchid=9227650',
      '被 Cloudflare 拦截',
      'HTTP 403 · 100 ms',
      'Ray ID: match-health-ray',
      'fallback 成功',
      '/match/9227650',
      'HTTP 200 · 200 ms',
    ])
      expect(tooltip.getByText(text)).toBeTruthy();
  });

  it.each([true, false])(
    'shows fallback success %s below the API failure with the matching colors',
    async (ok) => {
      const native = nativeFixture(bootstrapForApp());
      render(
        <ApiStatus
          health={{
            state: ok ? 'partial' : 'down',
            at: Date.now(),
            checks: [
              {
                path: '/api/players/info?stbid=8863',
                ok: false,
                ms: 100,
                status: 403,
                failure: 'blocked',
                fallback: { path: '/player/8863', ok, ms: 200, status: ok ? 200 : 403 },
              },
            ],
          }}
        />,
        { wrapper: wrapper(native.api) },
      );
      const trigger = await screen.findByRole('button', {
        name: `API · ${ok ? '服务部分可用' : '服务不可用'}`,
      });
      expect(trigger.querySelector('[data-slot=badge]')?.getAttribute('data-variant')).toBe(
        ok ? 'warning' : 'destructive',
      );
      fireEvent.click(trigger);
      const tooltip = explanation();
      const blocked = within(tooltip).getByText('被 Cloudflare 拦截');
      const fallback = within(tooltip).getByText(ok ? 'fallback 成功' : 'fallback 失败');
      expect(blocked.classList.contains(ok ? 'text-warning' : 'text-destructive')).toBe(true);
      expect(fallback.classList.contains(ok ? 'text-success' : 'text-destructive')).toBe(true);
      expect(blocked.nextElementSibling).toBe(fallback);
      expect(within(tooltip).getByText('/player/8863')).toBeTruthy();
      expect(within(tooltip).getByText(`HTTP ${ok ? 200 : 403} · 200 ms`)).toBeTruthy();
    },
  );

  it('shows endpoint diagnostics in the native popover and dismisses on Escape or outside press', async () => {
    const user = userEvent.setup();
    const initial = bootstrapForApp();
    const native = nativeFixture(initial);
    const health = {
      state: 'partial' as const,
      at: Date.now(),
      checks: [
        { path: '/api/players/search?q=test&limit=1', ok: true, ms: 123, status: 200 },
        {
          path: '/api/players/info?stbid=8863',
          ok: false,
          ms: 456,
          status: 403,
          failure: 'blocked' as const,
          rayId: 'test-ray-EWR',
        },
        {
          path: '/api/leaderboard/ban?limit=1',
          ok: false,
          ms: 15000,
          status: null,
          failure: 'timeout' as const,
        },
        {
          path: '/api/players/matches?stbid=8863&limit=1',
          ok: false,
          ms: 50,
          status: 200,
          failure: 'invalid-response' as const,
        },
      ],
    };
    const view = render(<ApiStatus health={health} />, { wrapper: wrapper(native.api) });
    const trigger = await screen.findByRole('button', { name: 'API · 服务部分可用' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.click(trigger);
    const tooltip = explanation();
    expect(trigger.getAttribute('aria-controls')).toBe(tooltip.id);
    for (const text of [
      '玩家资料',
      '被 Cloudflare 拦截',
      'Ray ID: test-ray-EWR',
      '/api/players/info?stbid=8863',
      'HTTP 403 · 456 ms',
      '请求超时',
      '未收到 HTTP 响应 · 15000 ms',
      translate('zh', 'healthFailure_invalid-response'),
    ])
      expect(within(tooltip).getByText(text)).toBeTruthy();
    expect(tooltip.textContent).toContain('上次检查：');
    expect(tooltip.textContent).toContain('每 10 分钟');
    expect(tooltip.textContent).toContain('业务请求也会更新状态');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(trigger);
    expect(explanation()).toBeTruthy();
    await user.click(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
    view.rerender(<ApiStatus health={{ state: 'unknown', at: 0, checks: [] }} />);
    await user.click(trigger);
    expect(within(explanation()).getByText('尚无检查结果。')).toBeTruthy();
  });

  it('shows readable state and matching dot colors as health events arrive', async () => {
    const initial = bootstrapForApp();
    initial.health = { state: 'unknown', at: 0, checks: [] };
    const native = nativeFixture(initial);
    const { container } = render(<App />, { wrapper: wrapper(native.api) });
    await screen.findByText('API');
    const badge = container.querySelector('[data-slot=popover-trigger]')!;
    expect(badge.textContent).toContain('未知');
    expect(badge.querySelector('.sr-only')).toBeNull();
    for (const [state, tone, label] of [
      ['ok', 'success', '服务可用'],
      ['partial', 'warning', '服务部分可用'],
      ['down', 'danger', '服务不可用'],
    ] as const) {
      act(() =>
        native.emit({
          type: 'health',
          revision: native.backend.revision + 1,
          health: { state, at: Date.now(), checks: [] },
        }),
      );
      expect(badge.textContent).toContain(label);
      expect(badge.querySelector('[data-slot=badge]')?.getAttribute('data-variant')).toBe(
        tone === 'success'
          ? 'success'
          : tone === 'danger'
            ? 'destructive'
            : tone === 'warning'
              ? 'warning'
              : 'secondary',
      );
    }
  });
});

describe('application updates', () => {
  it('checks directly from the sidebar and replaces refresh with download when an update is found', async () => {
    const initial = bootstrapForApp();
    initial.updates = { ...initial.updates, mode: 'installed', status: 'idle' };
    const checking = deferred<RpcOutputs['updates.check']>();
    const f = nativeFixture(initial, {
      'updates.check': () => checking.promise,
      'updates.download': () => initial.updates,
    });
    render(<App />, { wrapper: wrapper(f.api) });
    const check = await screen.findByRole('button', { name: '检查更新' });
    expect(check.closest('[data-slot=sidebar-footer]')).not.toBeNull();
    expect(check.querySelector('svg')).not.toBeNull();
    expect(check.parentElement?.querySelector('[data-slot=sidebar-menu-badge]')).toBeNull();
    fireEvent.click(check);
    expect(check.querySelector('[data-slot=spinner]')).not.toBeNull();
    expect(check.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(check);
    await act(async () => checking.resolve(initial.updates));
    await waitFor(() =>
      expect(f.calls.filter((call) => call.method === 'updates.check')).toHaveLength(1),
    );
    act(() =>
      f.emit({
        type: 'updates',
        updates: { ...initial.updates, status: 'available', availableVersion: '4.0.1' },
        revision: 1,
      }),
    );
    const download = screen.getByRole('button', { name: '有新版本可用' });
    expect(download.querySelector('svg')).not.toBeNull();
    expect(download.textContent).toContain('有新版本可用');
    expect(download.getAttribute('data-variant')).toBe('notification');
    expect(download.getAttribute('data-active')).toBe('false');
    const badge = download.parentElement?.querySelector('[data-slot=sidebar-menu-badge]');
    expect(badge?.getAttribute('data-variant')).toBe('dot');
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
    act(() => download.focus());
    expect(
      screen.getByRole('button', { description: /下载完成后，点击“重启并安装”应用更新/ }),
    ).toBe(download);
    fireEvent.blur(download);
    expect(download.getAttribute('data-variant')).toBe('notification');
    expect(download.parentElement?.contains(badge!)).toBe(true);
    expect(f.calls.some((call) => call.method === 'updates.download')).toBe(false);
    fireEvent.click(download);
    await waitFor(() =>
      expect(f.calls.filter((call) => call.method === 'updates.download')).toHaveLength(1),
    );
    expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull();
  });

  it('shows native download progress and installs only after clicking the ready button', async () => {
    const initial = structuredClone(fixtureBootstrap);
    initial.session.current = null;
    initial.recording.phase = 'idle';
    initial.updates = {
      ...initial.updates,
      mode: 'installed',
      status: 'downloading',
      downloadPercent: 37,
    };
    const f = nativeFixture(initial, {
      'updates.install': () => ({ ...initial.updates, status: 'installing', downloadPercent: 100 }),
    });
    render(<UpdateButton />, { wrapper: wrapper(f.api) });
    const download = (await screen.findByRole('button', {
      name: '正在下载更新…',
    })) as HTMLButtonElement;
    expect(download.getAttribute('aria-disabled')).toBe('true');
    expect(download.textContent).toBe('正在下载更新…');
    expect(download.getAttribute('data-variant')).toBe('default');
    expect(download.parentElement?.querySelector('[data-slot=sidebar-menu-badge]')).toBeNull();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('37');
    expect(download.querySelector('.update-percent')).toBeNull();
    expect(download.querySelector('[data-icon="download"].fa-spin')).toBeNull();
    fireEvent.click(download);
    expect(f.calls.some((call) => call.method.startsWith('updates.'))).toBe(false);
    act(() =>
      f.emit({
        type: 'updates',
        updates: { ...initial.updates, status: 'downloaded', downloadPercent: 100 },
        revision: 1,
      }),
    );
    const install = screen.getByRole('button', { name: '重启并安装' }) as HTMLButtonElement;
    expect(install.getAttribute('aria-disabled')).toBeNull();
    expect(install.querySelector('svg')).not.toBeNull();
    expect(install.textContent).toContain('重启并安装');
    expect(install.getAttribute('data-variant')).toBe('default');
    expect(f.calls.some((call) => call.method === 'updates.install')).toBe(false);
    fireEvent.click(install);
    await waitFor(() =>
      expect(f.calls.filter((call) => call.method === 'updates.install')).toHaveLength(1),
    );
    act(() =>
      f.emit({
        type: 'updates',
        updates: { ...initial.updates, status: 'installing', downloadPercent: 100 },
        revision: 2,
      }),
    );
    expect(
      screen.getByRole('button', { name: '正在保存数据并重启安装…' }).getAttribute('aria-disabled'),
    ).toBe('true');
    expect(install.querySelector('[data-slot=spinner]')).not.toBeNull();
    fireEvent.click(install);
    expect(f.calls.filter((call) => call.method === 'updates.install')).toHaveLength(1);
  });

  it('retries failed downloads from the same button and offers portable downloads', async () => {
    const initial = structuredClone(fixtureBootstrap);
    initial.updates = {
      ...initial.updates,
      mode: 'installed',
      status: 'error',
      errorContext: 'download',
      error: 'Network unavailable',
      availableVersion: '4.0.1',
    };
    const f = nativeFixture(initial, {
      'updates.download': () => initial.updates,
      'updates.openDownload': () => null,
    });
    render(<UpdateButton />, { wrapper: wrapper(f.api) });
    fireEvent.click(await screen.findByRole('button', { name: '有新版本可用' }));
    await waitFor(() =>
      expect(f.calls.filter((call) => call.method === 'updates.download')).toHaveLength(1),
    );
    act(() =>
      f.emit({
        type: 'updates',
        updates: { ...initial.updates, mode: 'portable', status: 'available', error: null },
        revision: 1,
      }),
    );
    const download = screen.getByRole('button', { name: '有新版本可用' });
    act(() => download.focus());
    expect(screen.getByRole('button', { description: /便携版/ })).toBe(download);
    fireEvent.blur(download);
    await waitFor(() => expect(download.getAttribute('aria-disabled')).toBeNull());
    fireEvent.click(download);
    await waitFor(() =>
      expect(f.calls.filter((call) => call.method === 'updates.openDownload')).toHaveLength(1),
    );
    expect(f.calls.filter((call) => call.method === 'updates.download')).toHaveLength(1);
  });

  it('downloads only on click, shows native progress, and blocks restart until the match ends', async () => {
    const initial = structuredClone(fixtureBootstrap);
    initial.updates = {
      ...initial.updates,
      mode: 'installed',
      status: 'available',
      availableVersion: '4.0.1',
    };
    const f = nativeFixture(initial, {
      'updates.download': () => initial.updates,
      'updates.install': () => initial.updates,
    });
    render(<UpdatePanel />, { wrapper: wrapper(f.api) });
    const download = await screen.findByRole('button', { name: '下载更新' });
    expect(f.calls.some((call) => call.method === 'updates.download')).toBe(false);
    fireEvent.click(download);
    await waitFor(() =>
      expect(f.calls.some((call) => call.method === 'updates.download')).toBe(true),
    );
    act(() =>
      f.emit({
        type: 'updates',
        updates: { ...initial.updates, status: 'downloading', downloadPercent: 37 },
        revision: 1,
      }),
    );
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('37');
    act(() =>
      f.emit({
        type: 'updates',
        updates: { ...initial.updates, status: 'downloaded', downloadPercent: 100 },
        revision: 2,
      }),
    );
    const install = screen.getByRole('button', { name: '重启并安装' }) as HTMLButtonElement;
    expect(install.disabled).toBe(true);
    expect(screen.getByText('更新已就绪，请在对局和录制结束后点击“重启并安装”。')).toBeTruthy();
    act(() =>
      f.emit({ type: 'session', session: { ...initial.session, current: null }, revision: 3 }),
    );
    expect(install.disabled).toBe(false);
    fireEvent.click(install);
    await waitFor(() =>
      expect(f.calls.some((call) => call.method === 'updates.install')).toBe(true),
    );
  });

  it('keeps the update action and its explanation in sync for an interrupted historical match', async () => {
    const initial = bootstrapForApp();
    initial.updates = {
      ...initial.updates,
      mode: 'installed',
      status: 'downloaded',
      availableVersion: '4.0.1',
    };
    initial.watcher = {
      ...initial.watcher,
      live: false,
      staleRecoveredSessionId: initial.session.current!.sessionId,
    };
    const f = nativeFixture(initial, { 'updates.install': () => initial.updates });
    render(<UpdatePanel />, { wrapper: wrapper(f.api) });
    const install = await screen.findByRole('button', { name: '重启并安装' });
    expect(install.hasAttribute('disabled')).toBe(false);
    expect(screen.queryByText(translate('zh', 'updateBlocked'))).toBeNull();
    act(() =>
      f.emit({
        type: 'watcher',
        watcher: { ...initial.watcher, staleRecoveredSessionId: undefined },
        revision: 1,
      }),
    );
    expect(install.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(translate('zh', 'updateBlocked'))).toBeTruthy();
  });

  it('offers portable downloads without exposing an installer or accepting stale update events', async () => {
    const initial = structuredClone(fixtureBootstrap);
    initial.updates = {
      ...initial.updates,
      mode: 'portable',
      status: 'available',
      availableVersion: '4.0.1',
    };
    const f = nativeFixture(initial, { 'updates.openDownload': () => null });
    render(<UpdatePanel />, { wrapper: wrapper(f.api) });
    const page = await screen.findByRole('button', { name: '打开下载页面' });
    expect(screen.queryByRole('button', { name: '下载更新' })).toBeNull();
    expect(screen.queryByRole('button', { name: '重启并安装' })).toBeNull();
    fireEvent.click(page);
    await waitFor(() =>
      expect(f.calls.some((call) => call.method === 'updates.openDownload')).toBe(true),
    );
    act(() =>
      f.emit({
        type: 'updates',
        updates: { ...initial.updates, availableVersion: '4.0.2' },
        revision: 2,
      }),
    );
    act(() =>
      f.emit({
        type: 'updates',
        updates: { ...initial.updates, availableVersion: '4.0.0' },
        revision: 1,
      }),
    );
    expect(screen.getByText('发现新版本 v4.0.2')).toBeTruthy();
  });

  it('shows retry controls after a failed download', async () => {
    const initial = structuredClone(fixtureBootstrap);
    initial.updates = {
      ...initial.updates,
      mode: 'installed',
      status: 'error',
      availableVersion: '4.0.1',
      errorContext: 'download',
      error: 'Network unavailable',
    };
    const f = nativeFixture(initial, { 'updates.download': () => initial.updates });
    const { container } = render(<UpdatePanel />, { wrapper: wrapper(f.api) });
    fireEvent.click(await screen.findByRole('button', { name: '重试下载' }));
    expect(within(container).getByRole('alert').textContent).toContain('Network unavailable');
    await waitFor(() =>
      expect(f.calls.some((call) => call.method === 'updates.download')).toBe(true),
    );
  });
});

describe('first-launch analytics consent', () => {
  it.each([true, false])(
    'persists an explicit %s decision and does not prompt again',
    async (enabled) => {
      const initial = bootstrapForApp();
      initial.config.analyticsEnabled = true;
      initial.config.analyticsChoiceSaved = false;
      const native = nativeFixture(initial);
      const mounted = render(<App />, { wrapper: wrapper(native.api) });
      const dialog = await screen.findByRole('dialog', {
        name: translate('zh', 'analyticsConsentTitle'),
      });
      expect(within(dialog).getByText(translate('zh', 'analyticsConsentPrompt'))).toBeTruthy();
      expect(within(dialog).getByText(translate('zh', 'analyticsDescription'))).toBeTruthy();
      expect(within(dialog).getByText(translate('zh', 'analyticsPrivacy'))).toBeTruthy();
      expect(within(dialog).queryByRole('button', { name: translate('zh', 'close') })).toBeNull();
      await userEvent.setup().keyboard('{Escape}');
      expect(
        screen.getByRole('dialog', { name: translate('zh', 'analyticsConsentTitle') }),
      ).toBeTruthy();
      expect(native.calls.filter((call) => call.method === 'config.update')).toHaveLength(0);
      fireEvent.click(
        within(dialog).getByRole('button', {
          name: translate('zh', enabled ? 'analyticsConsentAccept' : 'analyticsConsentDecline'),
        }),
      );
      await waitFor(() =>
        expect(native.backend.config).toMatchObject({
          analyticsEnabled: enabled,
          analyticsChoiceSaved: true,
        }),
      );
      await waitFor(() =>
        expect(
          screen.queryByRole('dialog', { name: translate('zh', 'analyticsConsentTitle') }),
        ).toBeNull(),
      );
      mounted.unmount();
      render(<App />, { wrapper: wrapper(native.api) });
      await screen.findByRole('main', { name: '总览' });
      expect(
        screen.queryByRole('dialog', { name: translate('zh', 'analyticsConsentTitle') }),
      ).toBeNull();
    },
  );

  it('keeps the consent dialog open after a failed save and allows retrying the same choice', async () => {
    const initial = bootstrapForApp();
    initial.config.analyticsEnabled = true;
    initial.config.analyticsChoiceSaved = false;
    let fail = true;
    const native = nativeFixture(initial, {
      'config.update': async (patch) => {
        if (fail) {
          fail = false;
          throw new Error('Disk is busy');
        }
        const config = configSchema.parse({ ...native.backend.config, ...patch });
        native.emit({ type: 'config', config, revision: native.backend.revision + 1 });
        return config;
      },
    });
    render(<App />, { wrapper: wrapper(native.api) });
    const dialog = within(
      await screen.findByRole('dialog', { name: translate('zh', 'analyticsConsentTitle') }),
    );
    fireEvent.click(
      dialog.getByRole('button', { name: translate('zh', 'analyticsConsentAccept') }),
    );
    expect((await dialog.findByRole('alert')).textContent).toContain('Disk is busy');
    expect(native.backend.config.analyticsChoiceSaved).toBe(false);
    fireEvent.click(
      dialog.getByRole('button', { name: translate('zh', 'analyticsConsentAccept') }),
    );
    await waitFor(() => expect(native.backend.config.analyticsChoiceSaved).toBe(true));
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: translate('zh', 'analyticsConsentTitle') }),
      ).toBeNull(),
    );
  });
});

describe('settings pages and automatic saving', () => {
  it.each(['#about', '#settings/about', '#settings/updates'])(
    'redirects the legacy %s route to About in Settings',
    async (route) => {
      window.history.replaceState(null, '', route);
      const initial = bootstrapForApp();
      const native = nativeFixture(initial);
      render(<App />, { wrapper: wrapper(native.api) });
      const settings = within(
        await screen.findByRole('dialog', { name: '设置' }, { timeout: 5000 }),
      );
      expect(location.hash).toBe('#settings/about');
      expect(screen.getByRole('tab', { name: '关于' }).getAttribute('aria-selected')).toBe('true');
      const about = within(settings.getByRole('region', { name: '关于' }));
      expect(about.getByText('v' + initial.version.current)).toBeTruthy();
      expect(about.getByRole('button', { name: '检查更新' })).toBeTruthy();
      expect(about.getByRole('button', { name: 'GitHub' })).toBeTruthy();
      expect(about.getByRole('button', { name: 'BATrace' })).toBeTruthy();
      expect(settings.queryByText(translate('zh', 'aboutText'))).toBeNull();
      expect(screen.queryByRole('tab', { name: '应用更新' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: '关闭' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
      expect(
        within(screen.getByRole('navigation', { name: '工作空间' })).queryByRole('button', {
          name: '关于',
        }),
      ).toBeNull();
    },
  );

  it('keeps updates in About and download and project links working', async () => {
    const initial = bootstrapForApp();
    initial.updates = {
      ...initial.updates,
      mode: 'installed',
      status: 'available',
      availableVersion: '4.1.1',
    };
    const native = nativeFixture(initial, {
      'updates.download': () => initial.updates,
      'external.open': () => null,
    });
    render(<App />, { wrapper: wrapper(native.api) });
    await screen.findByRole('main', { name: '总览' });
    expect(screen.queryByRole('button', { name: '查看更新' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const settings = within(await screen.findByRole('dialog', { name: '设置' }));
    fireEvent.click(screen.getByRole('tab', { name: '关于' }));
    expect(location.hash).toBe('#settings/about');
    const about = within(settings.getByRole('region', { name: '关于' }));
    expect(about.getByText('发现新版本 v4.1.1')).toBeTruthy();
    expect(about.getByText('下载完成后，点击“重启并安装”应用更新。')).toBeTruthy();
    fireEvent.click(about.getByRole('button', { name: '下载更新' }));
    await waitFor(() =>
      expect(native.calls.filter((call) => call.method === 'updates.download')).toHaveLength(1),
    );
    fireEvent.click(about.getByRole('button', { name: 'GitHub' }));
    fireEvent.click(about.getByRole('button', { name: 'BATrace' }));
    await waitFor(() =>
      expect(
        native.calls.filter((call) => call.method === 'external.open').map((call) => call.input),
      ).toEqual([
        { url: 'https://github.com/JamesFlare1212/brokenarrow-log-maggot' },
        { url: 'https://dash.batrace.top/' },
      ]),
    );
  });

  async function openSettings(native: ReturnType<typeof nativeFixture>, appearance = false) {
    render(<App />, { wrapper: wrapper(native.api) });
    await screen.findByRole('main', { name: '总览' });
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const dialog = await screen.findByRole('dialog', { name: '设置' });
    if (appearance) fireEvent.click(within(dialog).getByRole('tab', { name: '外观' }));
    return within(dialog);
  }

  const cacheStats = {
    api: { entries: 3, expired: 2, bytes: 2048 },
    snapshots: { entries: 2, expired: 1, bytes: 1024 },
  };

  it('opens the cache settings route and updates usage after cleaning expired entries', async () => {
    window.history.replaceState(null, '', '#settings/cache');
    const clearing = deferred<RpcOutputs['cache.clear']>();
    const native = nativeFixture(bootstrapForApp(), {
      'cache.stats': () => cacheStats,
      'cache.clear': () => clearing.promise,
    });
    render(<App />, { wrapper: wrapper(native.api) });
    const panel = within(await screen.findByRole('tabpanel', { name: '缓存' }));
    expect(screen.getByRole('tab', { name: '缓存' }).getAttribute('aria-selected')).toBe('true');
    expect(await panel.findByText('3 KB')).toBeTruthy();
    const apiUsage = within(
      panel.getByRole('group', { name: translate('zh', 'cacheCategory.api') }),
    );
    expect(apiUsage.getAllByRole('term').map((node) => node.textContent)).toEqual([
      translate('zh', 'cacheEntriesShort'),
      translate('zh', 'cacheExpiredShort'),
    ]);
    expect(apiUsage.getAllByRole('definition').map((node) => node.textContent)).toEqual(['3', '2']);
    fireEvent.click(panel.getByRole('button', { name: translate('zh', 'cacheClearExpired') }));
    await waitFor(() =>
      expect(
        native.calls.filter((call) => call.method === 'cache.clear').map((call) => call.input),
      ).toEqual([{ mode: 'expired' }]),
    );
    expect(
      panel
        .getByRole('button', { name: translate('zh', 'cacheClearAll') })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(panel.getByRole('button', { name: '刷新' }).hasAttribute('disabled')).toBe(true);
    clearing.resolve({
      removed: 3,
      stats: {
        api: { entries: 1, expired: 0, bytes: 1024 },
        snapshots: { entries: 1, expired: 0, bytes: 512 },
      },
    });
    expect(await panel.findByText('已清理 3 条缓存。')).toBeTruthy();
    expect(
      panel
        .getByRole('button', { name: translate('zh', 'cacheClearExpired') })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(
      panel
        .getByRole('button', { name: translate('zh', 'cacheClearAll') })
        .hasAttribute('disabled'),
    ).toBe(false);
  });

  it('requires confirmation to clear all cache and keeps cancellation harmless', async () => {
    const user = userEvent.setup();
    const native = nativeFixture(bootstrapForApp(), {
      'cache.stats': () => cacheStats,
      'cache.clear': () => ({
        removed: 5,
        stats: {
          api: { entries: 0, expired: 0, bytes: 0 },
          snapshots: { entries: 0, expired: 0, bytes: 0 },
        },
      }),
    });
    await openSettings(native);
    expect(native.calls.some((call) => call.method === 'cache.stats')).toBe(false);
    await user.click(screen.getByRole('tab', { name: '缓存' }));
    const panel = within(screen.getByRole('tabpanel', { name: '缓存' }));
    await panel.findByText('3 KB');
    const clear = panel.getByRole('button', { name: translate('zh', 'cacheClearAll') });
    await user.click(clear);
    let dialog = within(
      await screen.findByRole('alertdialog', { name: translate('zh', 'cacheClearAll') }),
    );
    expect(dialog.getByText(translate('zh', 'cachePreserved'))).toBeTruthy();
    await user.click(dialog.getByRole('button', { name: '取消' }));
    expect(native.calls.some((call) => call.method === 'cache.clear')).toBe(false);
    await user.click(clear);
    dialog = within(
      await screen.findByRole('alertdialog', { name: translate('zh', 'cacheClearAll') }),
    );
    await user.click(dialog.getByRole('button', { name: translate('zh', 'cacheClearAll') }));
    expect(await panel.findByText('已清理 5 条缓存。')).toBeTruthy();
    expect(
      panel
        .getByRole('button', { name: translate('zh', 'cacheClearAll') })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(
      native.calls.filter((call) => call.method === 'cache.clear').map((call) => call.input),
    ).toEqual([{ mode: 'all' }]);
  });

  it('allows retry after cache loading or cleanup fails without displaying false success', async () => {
    let available = false;
    const native = nativeFixture(bootstrapForApp(), {
      'cache.stats': () => {
        if (!available) throw new Error('Cache statistics unavailable');
        return cacheStats;
      },
      'cache.clear': () => {
        throw new Error('Cache cleanup failed');
      },
    });
    await openSettings(native);
    fireEvent.click(screen.getByRole('tab', { name: '缓存' }));
    const panel = within(screen.getByRole('tabpanel', { name: '缓存' }));
    expect((await panel.findByRole('alert')).textContent).toContain('Cache statistics unavailable');
    expect(
      panel
        .getByRole('button', { name: translate('zh', 'cacheClearAll') })
        .hasAttribute('disabled'),
    ).toBe(true);
    available = true;
    fireEvent.click(panel.getByRole('button', { name: '刷新' }));
    await panel.findByText('3 KB');
    fireEvent.click(panel.getByRole('button', { name: translate('zh', 'cacheClearExpired') }));
    expect((await panel.findByRole('alert')).textContent).toContain('Cache cleanup failed');
    expect(panel.queryByText('已清理 3 条缓存。')).toBeNull();
    const apiUsage = within(
      panel.getByRole('group', { name: translate('zh', 'cacheCategory.api') }),
    );
    expect(apiUsage.getAllByRole('term').map((node) => node.textContent)).toEqual([
      translate('zh', 'cacheEntriesShort'),
      translate('zh', 'cacheExpiredShort'),
    ]);
    expect(apiUsage.getAllByRole('definition').map((node) => node.textContent)).toEqual(['3', '2']);
    expect(
      panel
        .getByRole('button', { name: translate('zh', 'cacheClearExpired') })
        .hasAttribute('disabled'),
    ).toBe(false);
  });

  it('opens a modal, uses addressable tabs, and returns to the previous page with its input intact', async () => {
    const native = nativeFixture(bootstrapForApp());
    render(<App />, { wrapper: wrapper(native.api) });
    await screen.findByRole('main', { name: '总览' });
    act(() =>
      native.emit({
        type: 'config',
        revision: native.backend.revision + 1,
        config: { ...native.backend.config, panelOrder: ['current', 'players'] },
      }),
    );
    fireEvent.click(
      within(screen.getByRole('navigation', { name: '工作空间' })).getByRole('button', {
        name: '玩家查询',
      }),
    );
    fireEvent.change(screen.getByRole('searchbox', { name: translate('zh', 'searchLabel') }), {
      target: { value: localPlayer.name },
    });
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const page = within(await screen.findByRole('dialog', { name: '设置' }));
    expect(screen.getByRole('main', { name: '玩家查询', hidden: true })).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(8);
    expect(page.queryByRole('button', { name: '保存' })).toBeNull();
    expect(page.queryByRole('button', { name: '取消' })).toBeNull();
    expect(location.hash).toBe('#settings/general');
    fireEvent.click(screen.getByRole('tab', { name: '游戏连接' }));
    expect(location.hash).toBe('#settings/connection');
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    expect(location.hash).toBe('#players');
    expect(
      (screen.getByRole('searchbox', { name: translate('zh', 'searchLabel') }) as HTMLInputElement)
        .value,
    ).toBe(localPlayer.name);
  });

  it('previews glass opacity in five-percent steps, saves it, and restores the default', async () => {
    const native = nativeFixture(bootstrapForApp());
    const page = await openSettings(native, true);
    const slider = page.getByRole('slider', { name: translate('zh', 'glassOpacity') });
    const opacity = () => document.documentElement.style.getPropertyValue('--glass-opacity');
    const resetName = '恢复默认透明度（50%）';
    expect(page.getByRole('button', { name: resetName }).hasAttribute('disabled')).toBe(true);
    expect(slider.getAttribute('min')).toBe('40');
    expect(slider.getAttribute('max')).toBe('100');
    expect((slider as HTMLInputElement).value).toBe('50');
    expect(slider.getAttribute('aria-valuetext')).toBe('50%');
    expect(opacity()).toBe('50%');
    fireEvent.keyDown(slider, { key: 'End' });
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect((slider as HTMLInputElement).value).toBe('100');
    expect(opacity()).toBe('100%');
    expect(document.documentElement.classList.contains('[--glass-blur:0px]!')).toBe(true);
    fireEvent.keyDown(slider, { key: 'Home' });
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect((slider as HTMLInputElement).value).toBe('40');
    expect(opacity()).toBe('40%');
    expect(document.documentElement.classList.contains('[--glass-blur:0px]!')).toBe(false);
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(opacity()).toBe('45%');
    expect(slider.getAttribute('aria-valuetext')).toBe('45%');
    expect(page.getByRole('button', { name: resetName }).hasAttribute('disabled')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    expect(native.backend.config.glassOpacity).toBe(45);
    expect(opacity()).toBe('45%');
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const reopened = within(await screen.findByRole('dialog', { name: '设置' }));
    fireEvent.click(screen.getByRole('tab', { name: '外观' }));
    expect(
      reopened
        .getByRole('slider', { name: translate('zh', 'glassOpacity') })
        .getAttribute('aria-valuetext'),
    ).toBe('45%');
    fireEvent.click(reopened.getByRole('button', { name: '浅色' }));
    expect(opacity()).toBe('45%');
    fireEvent.click(reopened.getByRole('button', { name: '深色' }));
    expect(opacity()).toBe('45%');
    fireEvent.click(reopened.getByRole('button', { name: resetName }));
    expect(opacity()).toBe('50%');
    expect(
      reopened
        .getByRole('slider', { name: translate('zh', 'glassOpacity') })
        .getAttribute('aria-valuetext'),
    ).toBe('50%');
    expect(reopened.getByRole('button', { name: resetName }).hasAttribute('disabled')).toBe(true);
    await waitFor(() => expect(native.backend.config.glassOpacity).toBe(50));
  });

  it('previews and saves ELO color preferences and restores them after remounting', async () => {
    const native = nativeFixture(bootstrapForApp());
    const page = await openSettings(native, true);
    const group = within(page.getByRole('group', { name: 'ELO 涨跌配色' }));
    expect(group.getByRole('button', { name: '涨绿跌红' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(document.documentElement.dataset.eloColorScheme).toBe('green-up');
    fireEvent.click(group.getByRole('button', { name: '涨红跌绿' }));
    expect(document.documentElement.dataset.eloColorScheme).toBe('red-up');
    await waitFor(() => expect(native.backend.config.eloColorScheme).toBe('red-up'));
    expect(native.calls.filter((call) => call.method === 'config.update').at(-1)?.input).toEqual({
      eloColorScheme: 'red-up',
    });

    cleanup();
    render(<App />, { wrapper: wrapper(native.api) });
    const reopened = within(await screen.findByRole('group', { name: 'ELO 涨跌配色' }));
    expect(reopened.getByRole('button', { name: '涨红跌绿' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(document.documentElement.dataset.eloColorScheme).toBe('red-up');
    fireEvent.click(reopened.getByRole('button', { name: '涨红跌绿' }));
    expect(reopened.getByRole('button', { name: '涨红跌绿' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(reopened.getByRole('button', { name: '涨绿跌红' }));
    expect(document.documentElement.dataset.eloColorScheme).toBe('green-up');
    await waitFor(() => expect(native.backend.config.eloColorScheme).toBe('green-up'));
  });

  it('autosaves separate light and dark palettes and restores them when switching modes and reopening', async () => {
    const initial = bootstrapForApp();
    initial.config.themeMode = 'dark';
    const native = nativeFixture(initial);
    const page = await openSettings(native, true);
    expect(within(page.getByRole('group', { name: '主题' })).getAllByRole('button')).toHaveLength(
      3,
    );
    expect(page.getByRole('heading', { name: '主题', level: 3 })).toBeTruthy();
    expect(page.getByRole('heading', { name: '配色模式', level: 3 })).toBeTruthy();
    expect(
      within(page.getByRole('region', { name: '配色模式' })).getByRole('button', {
        name: '森林 · 浅色',
      }),
    ).toBeTruthy();
    expect(
      within(page.getByRole('group', { name: 'ELO 涨跌配色' })).getAllByRole('button'),
    ).toHaveLength(2);
    fireEvent.click(page.getByRole('button', { name: '森林 · 浅色' }));
    expect(document.documentElement.dataset.mode).toBe('dark');
    fireEvent.click(page.getByRole('button', { name: '紫夜 · 深色' }));
    await waitFor(() =>
      expect(native.backend.config).toMatchObject({
        lightTheme: 'forest',
        darkTheme: 'violet',
        themeMode: 'dark',
      }),
    );
    expect(document.documentElement.dataset).toMatchObject({ mode: 'dark', theme: 'violet' });
    fireEvent.click(page.getByRole('button', { name: '浅色' }));
    await waitFor(() => expect(native.backend.config.themeMode).toBe('light'));
    expect(document.documentElement.dataset).toMatchObject({ mode: 'light', theme: 'forest' });
    expect(page.getByRole('button', { name: '森林 · 浅色' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(page.getByRole('button', { name: '紫夜 · 深色' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const reopened = within(await screen.findByRole('dialog', { name: '设置' }));
    fireEvent.click(screen.getByRole('tab', { name: '外观' }));
    expect(reopened.getByRole('button', { name: '森林 · 浅色' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(reopened.getByRole('button', { name: '紫夜 · 深色' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(
      native.calls
        .filter((call) => call.method === 'config.update')
        .every((call) =>
          Object.keys(call.input!).every((key) =>
            ['lightTheme', 'darkTheme', 'themeMode'].includes(key),
          ),
        ),
    ).toBe(true);
  });

  it.each(['system', 'light', 'dark'] as const)(
    'keeps %s mode when changing individual palettes or a whole pair',
    async (mode) => {
      vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
      );
      const initial = bootstrapForApp();
      initial.config.themeMode = mode;
      initial.config.lightTheme = 'dark';
      initial.config.darkTheme = 'dark';
      const native = nativeFixture(initial);
      const page = await openSettings(native, true);
      const resolvedMode = mode === 'light' ? 'light' : 'dark';
      fireEvent.click(page.getByRole('button', { name: '森林 · 浅色' }));
      await waitFor(() => expect(native.backend.config.lightTheme).toBe('forest'));
      expect(native.backend.config.themeMode).toBe(mode);
      expect(document.documentElement.dataset).toMatchObject({
        mode: resolvedMode,
        theme: mode === 'light' ? 'forest' : 'dark',
      });
      fireEvent.click(page.getByRole('button', { name: '紫夜 · 深色' }));
      await waitFor(() => expect(native.backend.config.darkTheme).toBe('violet'));
      expect(native.backend.config.themeMode).toBe(mode);
      expect(document.documentElement.dataset).toMatchObject({
        mode: resolvedMode,
        theme: mode === 'light' ? 'forest' : 'violet',
      });
      fireEvent.click(page.getByRole('button', { name: '深海 · 选择整组配色' }));
      await waitFor(() =>
        expect(native.backend.config).toMatchObject({
          lightTheme: 'ocean',
          darkTheme: 'ocean',
          themeMode: mode,
        }),
      );
      expect(document.documentElement.dataset).toMatchObject({
        mode: resolvedMode,
        theme: 'ocean',
      });
      expect(
        page
          .getByRole('button', { name: translate('zh', 'themeMode.' + mode) })
          .getAttribute('aria-pressed'),
      ).toBe('true');
      expect(
        native.calls
          .filter((call) => call.method === 'config.update')
          .every((call) => !Object.keys(call.input!).includes('themeMode')),
      ).toBe(true);
    },
  );

  it('keeps picked spheres selected, supports arrow-key selection and applies pairs from the card surface', async () => {
    const initial = bootstrapForApp();
    initial.config.themeMode = 'system';
    initial.config.lightTheme = 'forest';
    initial.config.darkTheme = 'violet';
    const native = nativeFixture(initial);
    const page = await openSettings(native, true);
    const user = userEvent.setup();
    const light = page.getByRole('button', { name: '森林 · 浅色' });
    const dark = page.getByRole('button', { name: '森林 · 深色' });
    light.focus();
    await user.keyboard(' ');
    expect(light.getAttribute('aria-pressed')).toBe('true');
    expect(native.calls.filter((call) => call.method === 'config.update')).toEqual([]);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(dark);
    await user.keyboard(' ');
    await waitFor(() => expect(native.backend.config.darkTheme).toBe('forest'));
    expect(native.backend.config.themeMode).toBe('system');
    expect(light.getAttribute('aria-pressed')).toBe('true');
    expect(dark.getAttribute('aria-pressed')).toBe('true');
    expect(page.getByRole('button', { name: '紫夜 · 深色' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    const ocean = page.getByRole('button', { name: '深海 · 选择整组配色' });
    fireEvent.click(ocean.closest('[data-theme-library-card]')!);
    await waitFor(() =>
      expect(native.backend.config).toMatchObject({
        lightTheme: 'ocean',
        darkTheme: 'ocean',
        themeMode: 'system',
      }),
    );
    expect(
      native.calls.filter((call) => call.method === 'config.update').map((call) => call.input),
    ).toEqual([{ darkTheme: 'forest' }, { lightTheme: 'ocean', darkTheme: 'ocean' }]);
  });

  it('selects a full palette pair with the keyboard, preserves system mode, and keeps swatches independent', async () => {
    const initial = bootstrapForApp();
    initial.config.themeMode = 'system';
    initial.config.lightTheme = 'forest';
    initial.config.darkTheme = 'violet';
    const native = nativeFixture(initial);
    const page = await openSettings(native, true);
    const user = userEvent.setup();
    const card = page.getByRole('button', { name: '石墨 · 选择整组配色' });
    card.focus();
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(native.backend.config).toMatchObject({
        lightTheme: 'dark',
        darkTheme: 'dark',
        themeMode: 'system',
      }),
    );
    expect(
      native.calls.filter((call) => call.method === 'config.update').map((call) => call.input),
    ).toEqual([{ lightTheme: 'dark', darkTheme: 'dark' }]);
    expect(card.getAttribute('aria-pressed')).toBe('true');
    expect(page.getByRole('button', { name: '石墨 · 浅色' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(page.getByRole('button', { name: '石墨 · 深色' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(page.getByRole('button', { name: '紫夜 · 深色' }));
    await waitFor(() =>
      expect(native.backend.config).toMatchObject({
        lightTheme: 'dark',
        darkTheme: 'violet',
        themeMode: 'system',
      }),
    );
    expect(card.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(page.getByRole('button', { name: '森林 · 选择整组配色' }));
    await waitFor(() =>
      expect(native.backend.config).toMatchObject({
        lightTheme: 'forest',
        darkTheme: 'forest',
        themeMode: 'system',
      }),
    );
  });

  it('follows the OS by default and uses each saved palette, including after leaving settings', async () => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const media = {
      matches: false,
      addEventListener: (_: string, callback: (event: MediaQueryListEvent) => void) =>
        listeners.add(callback),
      removeEventListener: (_: string, callback: (event: MediaQueryListEvent) => void) =>
        listeners.delete(callback),
    };
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => media),
    );
    const native = nativeFixture(bootstrapForApp());
    const page = await openSettings(native, true);
    expect(page.getByRole('button', { name: '跟随系统' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(page.getByRole('button', { name: '森林 · 浅色' }));
    fireEvent.click(page.getByRole('button', { name: '深海 · 深色' }));
    await waitFor(() =>
      expect(native.backend.config).toMatchObject({
        lightTheme: 'forest',
        darkTheme: 'ocean',
        themeMode: 'system',
      }),
    );
    expect(document.documentElement.dataset).toMatchObject({ mode: 'light', theme: 'forest' });
    act(() => {
      media.matches = true;
      listeners.forEach((callback) => callback({ matches: media.matches } as MediaQueryListEvent));
    });
    expect(document.documentElement.dataset).toMatchObject({ mode: 'dark', theme: 'ocean' });
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    act(() => {
      media.matches = false;
      listeners.forEach((callback) => callback({ matches: media.matches } as MediaQueryListEvent));
    });
    expect(document.documentElement.dataset).toMatchObject({ mode: 'light', theme: 'forest' });
  });

  it('retains failed changes, displays the save error, and retries the same patch', async () => {
    let failed = false;
    const initial = bootstrapForApp();
    initial.config.themeMode = 'dark';
    const native = nativeFixture(initial, {
      'config.update': (patch) => {
        if (!failed) {
          failed = true;
          throw new Error('Disk is busy');
        }
        const config = configSchema.parse({ ...native.backend.config, ...patch });
        native.emit({ type: 'config', config, revision: native.backend.revision + 1 });
        return config;
      },
    });
    const page = await openSettings(native, true);
    fireEvent.click(page.getByRole('button', { name: '森林 · 深色' }));
    expect((await page.findByRole('alert')).textContent).toContain('Disk is busy');
    expect(native.backend.config.darkTheme).toBeUndefined();
    expect(document.documentElement.dataset).toMatchObject({ mode: 'dark', theme: 'forest' });
    fireEvent.click(page.getByRole('button', { name: '重试保存' }));
    await waitFor(() =>
      expect(native.backend.config).toMatchObject({ darkTheme: 'forest', themeMode: 'dark' }),
    );
    await waitFor(() => expect(page.queryByRole('alert')).toBeNull());
    expect(page.getByRole('status').textContent).toBe('已自动保存');
  });

  it.each([
    ['zh', 'retry'],
    ['en', 'retry'],
    ['zh', 'discard'],
    ['en', 'discard'],
  ] as const)(
    'keeps a global save failure visible on Recording in %s until %s succeeds',
    async (locale, recovery) => {
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      let available = false;
      const native = nativeFixture(initial, {
        'displays.thumbnail': () => null,
        'config.update': (patch) => {
          if (!available) throw new Error('Global save unavailable');
          const config = configSchema.parse({ ...native.backend.config, ...patch });
          native.emit({ type: 'config', config, revision: native.backend.revision + 1 });
          return config;
        },
      });
      history.replaceState(null, '', '#settings/appearance');
      render(<App />, { wrapper: wrapper(native.api), reactStrictMode: true });
      const label = (key: string) => translate(locale, key);
      fireEvent.keyDown(await screen.findByRole('slider', { name: label('glassOpacity') }), {
        key: 'End',
      });
      await screen.findByText('Global save unavailable');
      fireEvent.click(screen.getByRole('tab', { name: label('recordingSettings') }));
      await screen.findByRole('tabpanel', { name: label('recordingSettings') });
      const status = document.querySelector('.settings-page .settings-save-state')!;
      await waitFor(() => expect(status.textContent).toBe(label('settingsSaveFailed')));
      expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toContain(
        'Global save unavailable',
      );
      expect(native.backend.config.glassOpacity).toBe(initial.config.glassOpacity);
      expect(native.calls.filter(({ method }) => method === 'config.update')).toHaveLength(1);
      available = true;
      fireEvent.click(
        screen.getByRole('button', {
          name: label(recovery === 'retry' ? 'settingsRetry' : 'settingsDiscard'),
        }),
      );
      await waitFor(() => expect(status.textContent).toBe(label('settingsAutoSaved')));
      expect(screen.queryByText('Global save unavailable')).toBeNull();
      expect(native.calls.filter(({ method }) => method === 'config.update')).toHaveLength(
        recovery === 'retry' ? 2 : 1,
      );
      expect(native.backend.config.glassOpacity).toBe(
        recovery === 'retry' ? 100 : initial.config.glassOpacity,
      );
    },
  );

  it('shows a global in-flight save on Recording until that write completes', async () => {
    const initial = bootstrapForApp();
    const saved = deferred<Bootstrap['config']>();
    const native = nativeFixture(initial, {
      'displays.thumbnail': () => null,
      'config.update': async () => {
        const config = await saved.promise;
        native.emit({ type: 'config', config, revision: native.backend.revision + 1 });
        return config;
      },
    });
    const page = await openSettings(native, true);
    fireEvent.keyDown(page.getByRole('slider', { name: translate('zh', 'glassOpacity') }), {
      key: 'End',
    });
    await waitFor(() =>
      expect(native.calls.some((call) => call.method === 'config.update')).toBe(true),
    );
    fireEvent.click(screen.getByRole('tab', { name: '录像设置' }));
    const status = document.querySelector('.settings-page .settings-save-state')!;
    expect(status.textContent).toBe(translate('zh', 'settingsSaving'));
    await act(async () =>
      saved.resolve(configSchema.parse({ ...initial.config, glassOpacity: 100 })),
    );
    await waitFor(() => expect(status.textContent).toBe(translate('zh', 'settingsAutoSaved')));
  });

  it('keeps a recording-owned failure in the page status until its retry succeeds', async () => {
    let available = false;
    const initial = bootstrapForApp();
    const native = nativeFixture(initial, {
      'displays.thumbnail': () => null,
      'config.update': (patch) => {
        if (!available) throw new Error('Recording save unavailable');
        const config = configSchema.parse({ ...native.backend.config, ...patch });
        native.emit({ type: 'config', config, revision: native.backend.revision + 1 });
        return config;
      },
    });
    history.replaceState(null, '', '#settings/recording');
    render(<App />, { wrapper: wrapper(native.api) });
    const panel = within(await screen.findByRole('tabpanel', { name: '录像设置' }));
    fireEvent.click(panel.getByRole('switch', { name: '自动录制' }));
    await panel.findByText('Recording save unavailable');
    const status = document.querySelector('.settings-page .settings-save-state')!;
    await waitFor(() => expect(status.textContent).toBe(translate('zh', 'settingsSaveFailed')));
    available = true;
    fireEvent.click(panel.getByRole('button', { name: '重试保存' }));
    await waitFor(() => expect(status.textContent).toBe(translate('zh', 'settingsAutoSaved')));
    expect(native.backend.config.replayEnabled).toBe(!initial.config.replayEnabled);
  });

  it('serializes saves and keeps the newest choices visible when an older save completes', async () => {
    const writes: Array<{
      patch: RpcInputs['config.update'];
      result: ReturnType<typeof deferred<Bootstrap['config']>>;
    }> = [];
    const initial = bootstrapForApp();
    initial.config.themeMode = 'dark';
    const native = nativeFixture(initial, {
      'config.update': (patch) => {
        const result = deferred<Bootstrap['config']>();
        writes.push({ patch, result });
        return result.promise.then((config) => {
          native.emit({ type: 'config', config, revision: native.backend.revision + 1 });
          return config;
        });
      },
    });
    const page = await openSettings(native, true);
    fireEvent.click(page.getByRole('button', { name: '森林 · 浅色' }));
    fireEvent.click(page.getByRole('button', { name: '暖橙 · 浅色' }));
    fireEvent.click(page.getByRole('button', { name: '紫夜 · 深色' }));
    expect(writes).toHaveLength(1);
    await act(async () =>
      writes[0]!.result.resolve(
        configSchema.parse({ ...native.backend.config, ...writes[0]!.patch }),
      ),
    );
    expect(writes).toHaveLength(2);
    expect(writes[1]!.patch).toEqual({
      lightTheme: 'orange',
      darkTheme: 'violet',
    });
    expect(document.documentElement.dataset).toMatchObject({ mode: 'dark', theme: 'violet' });
    expect(page.getByRole('button', { name: '暖橙 · 浅色' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    await act(async () =>
      writes[1]!.result.resolve(
        configSchema.parse({ ...native.backend.config, ...writes[1]!.patch }),
      ),
    );
    expect(native.backend.config).toMatchObject({
      lightTheme: 'orange',
      darkTheme: 'violet',
      themeMode: 'dark',
    });
    expect(page.getByRole('status').textContent).toBe('已自动保存');
  });

  it('preserves settings tab keyboard navigation through the dialog categories', async () => {
    const user = userEvent.setup();
    await openSettings(nativeFixture(bootstrapForApp()));
    screen.getByRole('tab', { name: '导航' }).focus();
    await user.keyboard('{ArrowDown}');
    const connection = screen.getByRole('tab', { name: '游戏连接' });
    expect(document.activeElement).toBe(connection);
    expect(connection.getAttribute('aria-selected')).toBe('true');
    expect(connection.tabIndex).toBe(0);
    expect(screen.getByRole('tabpanel', { name: '游戏连接' })).toBeTruthy();
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '关于' }));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '常规' }));
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '关于' }));
    await user.keyboard('{Home}');
    expect(location.hash).toBe('#settings/general');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '常规' }));
  });

  it('keeps dialog categories available when the workspace sidebar is collapsed', async () => {
    const native = nativeFixture(bootstrapForApp());
    render(<App />, { wrapper: wrapper(native.api) });
    await screen.findByRole('main', { name: '总览' });
    const workspaceToggle = screen.getByRole('button', { name: '折叠侧边栏' });
    expect(workspaceToggle.closest('.topbar')).not.toBeNull();
    expect(workspaceToggle.getAttribute('aria-controls')).toBe('workspace-sidebar');
    expect(workspaceToggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(workspaceToggle);
    await waitFor(() => expect(native.backend.config.sidebarCollapsed).toBe(true));
    expect(workspaceToggle.getAttribute('aria-expanded')).toBe('false');
    expect(Boolean(document.querySelector('[data-slot=sidebar][data-state=collapsed]'))).toBe(true);
    expect(document.getElementById('workspace-sidebar')?.hasAttribute('inert')).toBe(true);
    expect(screen.queryByRole('button', { name: '设置' })).toBeNull();
    history.replaceState(null, '', '#settings/appearance');
    fireEvent(window, new HashChangeEvent('hashchange'));
    await screen.findByRole('dialog', { name: '设置' });
    expect(screen.getByRole('tab', { name: '外观' }).getAttribute('aria-selected')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    expect(native.backend.config.sidebarCollapsed).toBe(true);
  });

  it('keeps analytics opt-in and saves keyboard changes without changing other preferences', async () => {
    history.replaceState(null, '', '#settings/general');
    const native = nativeFixture(bootstrapForApp());
    render(<App />, { wrapper: wrapper(native.api) });
    const page = within(await screen.findByRole('dialog', { name: '设置' }));
    const checkbox = page.getByRole('switch', {
      name: translate('zh', 'analyticsEnabledShort') + ' · ' + translate('zh', 'analyticsEnabled'),
    }) as HTMLInputElement;
    expect(checkbox.getAttribute('aria-label')).toContain(
      page.getByText(translate('zh', 'analyticsEnabledShort')).textContent,
    );
    expect(checkbox.getAttribute('aria-checked') === 'true').toBe(false);
    expect(checkbox.getAttribute('aria-describedby')).toBe(
      'analytics-description analytics-privacy',
    );
    expect(page.getByText(translate('zh', 'analyticsSummary')).textContent).toContain(
      'aptabase.jamesflare.com',
    );
    expect(page.queryByText(translate('zh', 'analyticsDescription'))).toBeNull();
    fireEvent.click(page.getByRole('button', { name: translate('zh', 'analyticsDetails') }));
    expect(await page.findByText(translate('zh', 'analyticsDescription'))).toBeTruthy();
    expect(page.getByText(translate('zh', 'analyticsPrivacy'))).toBeTruthy();
    fireEvent.click(page.getByRole('button', { name: translate('zh', 'analyticsDetails') }));
    await waitFor(() =>
      expect(page.queryByText(translate('zh', 'analyticsDescription'))).toBeNull(),
    );
    const before = structuredClone(native.backend.config);
    checkbox.focus();
    await userEvent.setup().keyboard(' ');
    await waitFor(() => expect(native.backend.config.analyticsEnabled).toBe(true));
    expect(native.backend.config).toEqual({ ...before, analyticsEnabled: true });
    fireEvent.click(checkbox);
    await waitFor(() => expect(native.backend.config.analyticsEnabled).toBe(false));
    expect(native.backend.config).toEqual(before);
  });

  it('waits for a pending save and prevents duplicate dialog closes', async () => {
    history.replaceState(null, '', '#current');
    const initial = bootstrapForApp();
    initial.config.lang = 'en';
    initial.config.analyticsEnabled = false;
    initial.config.analyticsChoiceSaved = true;
    const pending = deferred<RpcOutputs['config.update']>();
    const native = nativeFixture(initial, { 'config.update': () => pending.promise });
    const user = userEvent.setup();
    const popstates = vi.fn();
    window.addEventListener('popstate', popstates);
    try {
      render(<App />, { wrapper: wrapper(native.api) });
      await user.click(await screen.findByRole('button', { name: 'Settings' }));
      await user.click(await screen.findByRole('tab', { name: 'General' }));
      await user.click(
        screen.getByRole('switch', { name: 'Share stats · Send optional usage statistics' }),
      );
      await waitFor(() =>
        expect(native.calls.some((call) => call.method === 'config.update')).toBe(true),
      );
      const parent = screen.getByRole('button', { name: 'Close' });

      await user.click(parent);
      expect(parent.hasAttribute('disabled')).toBe(true);
      parent.focus();
      await user.keyboard('{Enter}');
      expect(location.hash).toBe('#settings/general');
      expect(popstates).not.toHaveBeenCalled();
      await act(async () => pending.resolve({ ...initial.config, analyticsEnabled: true }));
      await waitFor(() => expect(location.hash).toBe('#current'));
      expect(popstates).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('popstate', popstates);
    }
  });

  it('opens a settings tab directly and saves both label and switch activation', async () => {
    history.replaceState(null, '', '#settings/automation');
    const native = nativeFixture(bootstrapForApp());
    render(<App />, { wrapper: wrapper(native.api) });
    const page = within(await screen.findByRole('dialog', { name: '设置' }));
    expect(screen.getByRole('tab', { name: '常规' }).getAttribute('aria-selected')).toBe('true');
    const checkbox = page.getByRole('switch', {
      name: translate('zh', 'autoQuery'),
    }) as HTMLInputElement;
    fireEvent.click(page.getByText(translate('zh', 'autoQuery')));
    await waitFor(() => expect(native.backend.config.autoQueryCurrentMatch).toBe(false));
    expect(checkbox.getAttribute('aria-checked') === 'true').toBe(false);
    fireEvent.click(checkbox);
    await waitFor(() => expect(native.backend.config.autoQueryCurrentMatch).toBe(true));
    checkbox.focus();
    await userEvent.setup().keyboard(' ');
    await waitFor(() => expect(native.backend.config.autoQueryCurrentMatch).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    expect(location.hash).toBe('#current');
  });
});

describe('auto-record controls and preview', () => {
  it('keeps only the saved folder accessible via the old recording routes after retirement', async () => {
    history.replaceState(null, '', '#replays');
    const initial = bootstrapForApp();
    initial.version.current = '4.10.0';
    initial.config.replayEnabled = true;
    const native = nativeFixture(initial, { 'replays.open': () => null });
    render(<App />, { wrapper: wrapper(native.api) });
    const notice = await screen.findByRole('note', { name: '对局录像已于 v4.10.0 退役' });
    await userEvent.setup().click(within(notice).getByRole('button', { name: '打开目录' }));
    expect(screen.queryByRole('switch', { name: '自动录制' })).toBeNull();
    expect(screen.queryByRole('button', { name: '对局录像' })).toBeNull();
    act(() => {
      history.pushState(null, '', '#settings/recording');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const settings = await screen.findByRole('tabpanel', { name: '本地录像文件' });
    expect(within(settings).getByRole('note')).toBeTruthy();
    expect(within(settings).queryByRole('switch')).toBeNull();
    expect(native.calls.filter(({ method }) => /^(replays|displays)\./.test(method))).toEqual([
      { method: 'replays.open', input: null },
    ]);
  });

  it('opens the configured recording directory beside its path', async () => {
    const native = nativeFixture(bootstrapForApp(), { 'replays.open': () => null });
    render(<ReplaysPanel />, { wrapper: wrapper(native.api) });
    const input = await screen.findByRole('textbox', { name: '保存目录' });
    const directory = input.closest('footer')!;
    await userEvent.setup().click(within(directory).getByRole('button', { name: '打开目录' }));
    expect(native.calls.filter((call) => call.method === 'replays.open')).toEqual([
      { method: 'replays.open', input: null },
    ]);
  });

  it.each([
    ['删除全部录像', 0],
    ['删除 30 天前录像', 30],
  ] as const)('cleans recordings only after confirming %s', async (name, days) => {
    const user = userEvent.setup();
    const clean = vi.fn(() => ({ removed: 1 }));
    const list = vi.fn(() => []);
    const native = nativeFixture(bootstrapForApp(), {
      'replays.clean': clean,
      'replays.list': list,
    });
    render(<ReplaysPanel />, { wrapper: wrapper(native.api) });
    const open = async () => {
      await user.click(await screen.findByRole('button', { name: '操作' }));
      await user.click(await screen.findByRole('menuitem', { name }));
      return within(await screen.findByRole('alertdialog', { name }));
    };
    await user.click((await open()).getByRole('button', { name: '取消' }));
    expect(clean).not.toHaveBeenCalled();
    expect(list).toHaveBeenCalledTimes(1);
    await user.click((await open()).getByRole('button', { name }));
    expect(clean).toHaveBeenCalledExactlyOnceWith({ days });
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  it('switches the replay library between cards and a list without reloading recordings', async () => {
    const native = nativeFixture(bootstrapForApp(), {
      'replays.list': () => [
        {
          id: 'view-switch.webm',
          fid: null,
          map: 'Dam',
          uploaderId: null,
          uploaderName: 'Raven',
          teamId: null,
          size: 1024,
          createdAt: 1700000000000,
          durationSec: 60,
          test: true,
        },
      ],
    });
    render(<ReplaysPanel />, { wrapper: wrapper(native.api) });
    await screen.findByRole('button', { name: '播放: Dam' });
    const library = within(screen.getByRole('list', { name: '录像库' }));
    const user = userEvent.setup();
    const grid = screen.getByRole('button', { name: '网格视图' });
    const list = screen.getByRole('button', { name: '列表视图' });
    expect(grid.getAttribute('aria-pressed')).toBe('true');
    expect(library.getByRole('button', { name: '播放: Dam' })).toBeTruthy();
    await user.click(list);
    expect(list.getAttribute('aria-pressed')).toBe('true');
    expect(library.getByRole('button', { name: '播放: Dam' })).toBeTruthy();
    await user.click(library.getByRole('button', { name: '操作: Dam' }));
    expect(await screen.findByRole('menuitem', { name: '删除' })).toBeTruthy();
    await user.keyboard('{Escape}');
    await user.click(grid);
    expect(grid.getAttribute('aria-pressed')).toBe('true');
    expect(native.calls.filter((call) => call.method === 'replays.list')).toHaveLength(1);
  });

  it('toggles directly only from the switch and keeps settings behind their own button', async () => {
    history.replaceState(null, '', '#replays');
    const initial = bootstrapForApp();
    initial.config.replayEnabled = false;
    const native = nativeFixture(initial, { 'displays.thumbnail': () => null });
    render(<App />, { wrapper: wrapper(native.api) });
    const toggle = (await screen.findByRole('switch', {
      name: '自动录制',
    })) as HTMLInputElement;
    const user = userEvent.setup();

    await user.click(screen.getByText('自动录制'));
    await user.click(toggle.parentElement!);
    expect(native.calls.filter((call) => call.method === 'config.update')).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked') === 'true').toBe(true));
    expect(native.backend.config.replayEnabled).toBe(true);
    expect(native.calls.filter((call) => call.method === 'config.update').at(-1)?.input).toEqual({
      replayEnabled: true,
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('录制开始后显示预览')).toBeTruthy();
    expect(screen.queryByText('自动录制未开启')).toBeNull();

    toggle.focus();
    await user.keyboard(' ');
    await waitFor(() => expect(toggle.getAttribute('aria-checked') === 'true').toBe(false));
    expect(native.backend.config.replayEnabled).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(screen.getByRole('button', { name: '录像设置' }));
    const dialog = within(await screen.findByRole('dialog', { name: '录像设置' }));
    const saves = native.calls.filter((call) => call.method === 'config.update').length;
    await user.click(dialog.getByText('自动录制'));
    expect(native.calls.filter((call) => call.method === 'config.update')).toHaveLength(saves);
    expect(native.backend.config.replayEnabled).toBe(false);
  });

  it.each([
    { enabled: false, phase: 'idle', message: '自动录制未开启' },
    { enabled: true, phase: 'idle', message: '录制开始后显示预览' },
    { enabled: true, phase: 'starting', message: '等待预览画面' },
    { enabled: true, phase: 'recording', message: '等待预览画面' },
    { enabled: false, phase: 'stopping', message: '保存中' },
    { enabled: true, phase: 'error', message: '预览暂不可用' },
  ] as const)(
    'shows the correct preview for $phase with auto-record $enabled',
    async ({ enabled, phase, message }) => {
      const initial = bootstrapForApp();
      initial.config.replayEnabled = enabled;
      initial.recording.phase = phase;
      const native = nativeFixture(initial);
      render(<ReplaysPanel />, { wrapper: wrapper(native.api) });
      await screen.findByRole('switch', { name: '自动录制' });
      const preview = document.querySelector('.recording-preview-media') as HTMLElement;
      expect(within(preview).getByText(message)).toBeTruthy();
    },
  );
});

describe('recording settings automatic saving', () => {
  async function open(native: ReturnType<typeof nativeFixture>) {
    history.replaceState(null, '', '#replays');
    render(<App />, { wrapper: wrapper(native.api) });
    fireEvent.click(await screen.findByRole('button', { name: '录像设置' }));
    return within(await screen.findByRole('dialog', { name: '录像设置' }));
  }

  it('locks folder controls in open settings, discards an unfinished edit and ignores a late folder picker', async () => {
    const picker = deferred<string>();
    const initial = bootstrapForApp();
    initial.config.replaySaveDir = 'A:/Recordings';
    const native = nativeFixture(initial, {
      'directory.select': () => picker.promise,
      'displays.thumbnail': () => null,
    });
    const dialog = await open(native);
    const input = dialog.getByRole('textbox', { name: '保存目录' }) as HTMLInputElement;
    const select = dialog.getByRole('button', { name: '选择' });
    const migrate = dialog.getByRole('switch', { name: '更换目录时迁移已有录像' });
    fireEvent.click(select);
    fireEvent.change(input, { target: { value: 'B:/Incomplete' } });
    const phase = (phase: Bootstrap['recording']['phase']) =>
      act(() =>
        native.emit({
          type: 'recording',
          recording: { ...native.backend.recording, phase },
          revision: native.backend.revision + 1,
        }),
      );
    for (const status of ['starting', 'recording', 'stopping'] as const) {
      phase(status);
      expect(input.value).toBe(initial.config.replaySaveDir);
      for (const control of [input, select, migrate])
        expect(control.hasAttribute('disabled')).toBe(true);
    }
    phase('idle');
    await act(async () => picker.resolve('B:/Stale'));
    for (const control of [input, select, migrate])
      expect(control.hasAttribute('disabled')).toBe(false);
    fireEvent.click(dialog.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      native.calls.filter(({ method }) => method === 'config.update' || method === 'replays.move'),
    ).toEqual([]);
  });

  it('does not migrate when recording starts during a folder lookup and can retry afterwards', async () => {
    const info = deferred<RpcOutputs['replays.directory']>();
    const native = nativeFixture(bootstrapForApp(), {
      'replays.directory': () => info.promise,
      'replays.move': () => ({ moved: 1, failed: [] }),
      'displays.thumbnail': () => null,
    });
    const dialog = await open(native);
    fireEvent.click(dialog.getByRole('switch', { name: '更换目录时迁移已有录像' }));
    const input = dialog.getByRole('textbox', { name: '保存目录' });
    fireEvent.change(input, { target: { value: 'B:/Recordings' } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(native.calls.some(({ method }) => method === 'replays.directory')).toBe(true),
    );
    act(() =>
      native.emit({
        type: 'recording',
        recording: { ...native.backend.recording, phase: 'starting' },
        revision: native.backend.revision + 1,
      }),
    );
    await act(async () => info.resolve({ dir: 'A:/Recordings', count: 1 }));
    expect(
      native.calls.filter(({ method }) => method === 'config.update' || method === 'replays.move'),
    ).toEqual([]);
    act(() =>
      native.emit({
        type: 'recording',
        recording: { ...native.backend.recording, phase: 'error' },
        revision: native.backend.revision + 1,
      }),
    );
    fireEvent.click(dialog.getByRole('button', { name: '重试保存' }));
    await waitFor(() => expect(native.backend.config.replaySaveDir).toBe('B:/Recordings'));
  });

  it('saves display and audio choices and restores automatic display selection', async () => {
    const native = nativeFixture(bootstrapForApp(), {
      'displays.list': () => [{ id: 'screen:1:0', label: 'Display 2', thumbnail: '' }],
      'displays.thumbnail': () => null,
    });
    const dialog = await open(native);
    const user = userEvent.setup();
    const display = dialog.getByRole('combobox', { name: '显示器' });
    await user.click(display);
    await user.click(screen.getByRole('option', { name: 'Display 2' }));
    await waitFor(() => expect(native.backend.config.replayDisplayId).toBe('screen:1:0'));
    await user.click(display);
    await user.click(screen.getByRole('option', { name: '自动选择开录时鼠标所在的屏幕' }));
    await waitFor(() => expect(native.backend.config.replayDisplayId).toBe(''));
    await user.click(dialog.getByRole('combobox', { name: '系统声音' }));
    await user.click(screen.getByRole('option', { name: '关闭声音' }));
    await waitFor(() => expect(native.backend.config.replayAudio).toBe('off'));
    expect(dialog.getByRole('switch', { name: /录制麦克风/ }).hasAttribute('disabled')).toBe(true);
  });

  it('starts at the new minimums and saves the highest resolution, frame rate and quality score', async () => {
    const initial = bootstrapForApp();
    Object.assign(initial.config, { replayQuality: 720, replayFps: 30, replayQualityScore: 20 });
    const native = nativeFixture(initial, { 'displays.thumbnail': () => null });
    const dialog = await open(native);
    const quality = dialog.getByRole('slider', { name: '分辨率' });
    const fps = dialog.getByRole('slider', { name: '帧率' });
    const bitrate = dialog.getByRole('slider', { name: '质量分数' });
    expect(quality.getAttribute('aria-valuetext')).toBe('720p');
    expect(fps.getAttribute('min')).toBe('30');
    expect(fps.getAttribute('max')).toBe('120');
    expect(bitrate.getAttribute('min')).toBe('1');
    expect(bitrate.getAttribute('max')).toBe('51');
    fireEvent.keyDown(fps, { key: 'ArrowRight' });
    expect((fps as HTMLInputElement).value).toBe('40');
    for (const slider of [quality, fps, bitrate]) fireEvent.keyDown(slider, { key: 'End' });
    fireEvent.click(dialog.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(native.backend.config).toMatchObject({
      replayQuality: 2160,
      replayFps: 120,
      replayQualityScore: 51,
    });
    fireEvent.click(screen.getByRole('button', { name: '录像设置' }));
    const reopened = within(await screen.findByRole('dialog', { name: '录像设置' }));
    expect(reopened.getByRole('slider', { name: '分辨率' }).getAttribute('aria-valuetext')).toBe(
      '2160p',
    );
    expect((reopened.getByRole('slider', { name: '帧率' }) as HTMLInputElement).value).toBe('120');
    expect((reopened.getByRole('slider', { name: '质量分数' }) as HTMLInputElement).value).toBe(
      '51',
    );
  });

  it('opens recording settings as a sidebar tab and preserves pending changes when leaving it', async () => {
    history.replaceState(null, '', '#settings/recording');
    const native = nativeFixture(bootstrapForApp(), { 'displays.thumbnail': () => null });
    render(<App />, { wrapper: wrapper(native.api) });
    const panel = within(await screen.findByRole('tabpanel', { name: '录像设置' }));
    expect(screen.getByRole('tab', { name: '录像设置' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByRole('dialog', { name: '设置' })).toBeTruthy();
    const directory = panel.getByRole('textbox', { name: '保存目录' });
    const destination = 'F:\\Recordings';
    fireEvent.change(directory, { target: { value: destination } });
    fireEvent.keyDown(panel.getByRole('slider', { name: /帧率/ }), { key: 'Home' });
    for (let index = 0; index < 2; index++)
      fireEvent.keyDown(panel.getByRole('slider', { name: /帧率/ }), { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('tab', { name: '常规' }));
    await waitFor(() => expect(native.backend.config.replaySaveDir).toBe(destination));
    expect(native.backend.config.replayFps).toBe(50);
    expect(screen.queryByRole('button', { name: '录像设置' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '录像设置' }));
    expect(location.hash).toBe('#settings/recording');
    expect((screen.getByRole('textbox', { name: '保存目录' }) as HTMLInputElement).value).toBe(
      destination,
    );
  });

  it('autosaves controls and flushes the latest slider value before starting a recording test', async () => {
    const initial = bootstrapForApp();
    const saving = deferred<RpcOutputs['config.update']>();
    let config = initial.config;
    let saves = 0;
    const native = nativeFixture(initial, {
      'displays.thumbnail': () => null,
      'config.update': async (patch) => {
        config = configSchema.parse({ ...config, ...patch });
        if (++saves === 1) return saving.promise;
        return config;
      },
      'replays.test': () => {
        expect(config.replayFps).toBe(120);
        return null;
      },
    });
    const dialog = await open(native);
    expect(dialog.queryByRole('button', { name: '保存' })).toBeNull();
    expect(dialog.queryByRole('button', { name: '取消' })).toBeNull();
    fireEvent.keyDown(dialog.getByRole('slider', { name: /帧率/ }), { key: 'Home' });
    for (let index = 0; index < 2; index++)
      fireEvent.keyDown(dialog.getByRole('slider', { name: /帧率/ }), { key: 'ArrowRight' });
    fireEvent.click(dialog.getByRole('button', { name: '录制 60 秒测试' }));
    await waitFor(() => expect(saves).toBe(1));
    expect(native.calls.some((call) => call.method === 'replays.test')).toBe(false);
    fireEvent.keyDown(dialog.getByRole('slider', { name: /帧率/ }), { key: 'End' });
    await act(async () => saving.resolve(config));
    await waitFor(() =>
      expect(native.calls.filter((call) => call.method === 'replays.test')).toHaveLength(1),
    );
    expect(saves).toBe(2);
    expect(dialog.queryByText('已自动保存')).toBeNull();
    fireEvent.click(dialog.getByRole('switch', { name: '自动录制' }));
    await waitFor(() => expect(config.replayEnabled).toBe(!initial.config.replayEnabled));
  });

  it('keeps the original folder after a failed migration and retries before saving the new folder', async () => {
    const initial = bootstrapForApp();
    const destination = 'D:\\Recordings';
    let attempts = 0;
    const native = nativeFixture(initial, {
      'displays.thumbnail': () => null,
      'replays.move': () => ({ moved: 0, failed: ++attempts === 1 ? ['match.webm'] : [] }),
    });
    const dialog = await open(native);
    fireEvent.click(dialog.getByRole('switch', { name: '更换目录时迁移已有录像' }));
    const directory = dialog.getByRole('textbox', { name: '保存目录' });
    fireEvent.change(directory, { target: { value: destination } });
    expect(native.calls.some((call) => call.method === 'replays.move')).toBe(false);
    fireEvent.blur(directory);
    await dialog.findByRole('button', { name: '重试保存' });
    expect(native.backend.config.replaySaveDir).toBe(initial.config.replaySaveDir);
    expect(native.calls.some((call) => call.method === 'config.update')).toBe(false);
    expect((directory as HTMLInputElement).value).toBe(destination);
    fireEvent.click(dialog.getByRole('button', { name: '重试保存' }));
    await waitFor(() => expect(native.backend.config.replaySaveDir).toBe(destination));
    expect(attempts).toBe(2);
    expect(
      native.calls
        .filter((call) => ['replays.move', 'config.update'].includes(call.method))
        .map((call) => call.method),
    ).toEqual(['replays.move', 'replays.move', 'config.update']);
  });

  it('keeps the dialog open when closing cannot save and flushes the directory on retry', async () => {
    let fail = true;
    const initial = bootstrapForApp();
    const native = nativeFixture(initial, {
      'displays.thumbnail': () => null,
      'config.update': (patch) => {
        if (fail) throw new Error('Disk unavailable');
        return configSchema.parse({ ...initial.config, ...patch });
      },
    });
    const dialog = await open(native);
    const destination = 'E:\\Recordings';
    fireEvent.change(dialog.getByRole('textbox', { name: '保存目录' }), {
      target: { value: destination },
    });
    fireEvent.click(dialog.getByRole('button', { name: '关闭' }));
    await dialog.findByText('Disk unavailable');
    expect(screen.getByRole('dialog', { name: '录像设置' })).toBeTruthy();
    fail = false;
    fireEvent.click(dialog.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(native.calls.filter((call) => call.method === 'config.update').at(-1)?.input).toEqual({
      replaySaveDir: destination,
    });
  });
});

describe('game log directory detection', () => {
  async function settings(native: ReturnType<typeof nativeFixture>) {
    render(<App />, { wrapper: wrapper(native.api) });
    await screen.findByRole('main', { name: '总览' });
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const page = within(await screen.findByRole('dialog', { name: '设置' }));
    fireEvent.click(screen.getByRole('tab', { name: '游戏连接' }));
    return page;
  }

  it('retains and autosaves a manual path when detection finds nothing', async () => {
    const native = nativeFixture(bootstrapForApp(), { 'directory.detect': () => '' });
    const page = await settings(native);
    const input = page.getByRole('textbox', { name: '游戏日志目录' }) as HTMLInputElement;
    const manual = 'G:\\Games\\Broken Arrow\\GameLogs';
    fireEvent.change(input, { target: { value: manual } });
    fireEvent.click(page.getByRole('button', { name: '自动检测 Steam' }));
    await page.findByRole('alert');
    expect(input.value).toBe(manual);
    expect(page.getByRole('alert').textContent).toContain('已保留原路径');
    expect(input.getAttribute('aria-describedby')).toBe('settings-log-feedback');
    await waitFor(() => expect(native.backend.config.logDir).toBe(manual));
  });

  it('automatically saves a detected directory', async () => {
    const detected = 'G:\\SteamLibrary\\steamapps\\common\\Broken Arrow\\GameLogs';
    const native = nativeFixture(bootstrapForApp(), { 'directory.detect': () => detected });
    const page = await settings(native);
    fireEvent.click(page.getByRole('button', { name: '自动检测 Steam' }));
    await page.findByText(translate('zh', 'logDetectFound'));
    await waitFor(() => expect(native.backend.config.logDir).toBe(detected));
  });

  it.each(['type', 'select'])(
    'ignores late detection after a manual %s and prevents duplicate requests',
    async (method) => {
      const pending = deferred<string>();
      const manual = 'H:\\游戏\\GameLogs';
      const native = nativeFixture(bootstrapForApp(), {
        'directory.detect': () => pending.promise,
        'directory.select': () => manual,
      });
      const page = await settings(native);
      const input = page.getByRole('textbox', { name: '游戏日志目录' }) as HTMLInputElement;
      fireEvent.click(page.getByRole('button', { name: '自动检测 Steam' }));
      const detecting = page.getByRole('button', { name: '正在检测…' }) as HTMLButtonElement;
      expect(detecting.disabled).toBe(true);
      expect(detecting.getAttribute('aria-busy')).toBe('true');
      fireEvent.click(detecting);
      expect(native.calls.filter((call) => call.method === 'directory.detect')).toHaveLength(1);
      if (method === 'type') fireEvent.change(input, { target: { value: manual } });
      else {
        fireEvent.click(page.getAllByRole('button', { name: '选择' })[0]!);
        await waitFor(() => expect(input.value).toBe(manual));
      }
      await act(async () => pending.resolve('C:\\old\\GameLogs'));
      expect(input.value).toBe(manual);
      expect(page.queryByRole('alert')).toBeNull();
      await waitFor(() => expect(native.backend.config.logDir).toBe(manual));
    },
  );

  it('keeps the path on failure and clears the error after a successful retry', async () => {
    let attempts = 0;
    const native = nativeFixture(bootstrapForApp(), {
      'directory.detect': () => {
        if (!attempts++) throw new Error('Access denied');
        return 'G:\\Steam\\GameLogs';
      },
    });
    const original = native.backend.config.logDir;
    const page = await settings(native);
    fireEvent.click(page.getByRole('button', { name: '自动检测 Steam' }));
    await page.findByRole('alert');
    expect((page.getByRole('textbox', { name: '游戏日志目录' }) as HTMLInputElement).value).toBe(
      original,
    );
    expect(page.getByRole('alert').textContent).toContain('重试或手动选择');
    fireEvent.click(page.getByRole('button', { name: '自动检测 Steam' }));
    await page.findByText(translate('zh', 'logDetectFound'));
    expect(page.queryByRole('alert')).toBeNull();
  });

  it('flushes pending text on return and ignores a late detection after leaving', async () => {
    const pending = deferred<string>();
    const native = nativeFixture(bootstrapForApp(), { 'directory.detect': () => pending.promise });
    const page = await settings(native);
    fireEvent.click(page.getByRole('button', { name: '自动检测 Steam' }));
    fireEvent.change(page.getByRole('textbox', { name: '游戏日志目录' }), {
      target: { value: 'G:\\latest\\GameLogs' },
    });
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    expect(native.backend.config.logDir).toBe('G:\\latest\\GameLogs');
    await act(async () => pending.resolve('C:\\late\\GameLogs'));
    expect(native.backend.config.logDir).toBe('G:\\latest\\GameLogs');
  });
});

describe('request and native event ordering', () => {
  it('keeps the newest request when A finishes or fails after B', async () => {
    const a = deferred<string>();
    const b = deferred<string>();
    const lateFailure = deferred<string>();
    const { result } = renderHook(() => useRequest<string>());
    let requestA!: Promise<string | null>;
    let requestB!: Promise<string | null>;
    act(() => {
      requestA = result.current.load(() => a.promise);
      requestB = result.current.load(() => b.promise);
    });
    await act(async () => {
      b.resolve('Player B');
      await requestB;
    });
    expect(result.current.data).toBe('Player B');
    expect(result.current.pending).toBe(false);
    await act(async () => {
      a.resolve('Player A');
      await requestA;
    });
    expect(result.current.data).toBe('Player B');

    let failed!: Promise<string | null>;
    let latest!: Promise<string | null>;
    act(() => {
      failed = result.current.load(() => lateFailure.promise);
      latest = result.current.load(async () => 'Player C');
    });
    await act(async () => {
      await latest;
    });
    await act(async () => {
      lateFailure.reject(new Error('Old request failed'));
      await failed;
    });
    expect(result.current.data).toBe('Player C');
    expect(result.current.error).toBeNull();
    expect(result.current.pending).toBe(false);
  });

  it('subscribes before bootstrap, replays newer buffered events in order and rejects late stale state', async () => {
    const bootstrap = structuredClone(fixtureBootstrap);
    bootstrap.revision = 4;
    bootstrap.watcher.listening = false;
    const pending = deferred<Bootstrap>();
    const native = nativeFixture(bootstrap, { 'app.bootstrap': () => pending.promise });
    const { result } = renderHook(() => useApp(), { wrapper: wrapper(native.api) });
    expect(native.timeline.slice(0, 2)).toEqual(['subscribe', 'invoke:app.bootstrap']);
    act(() => {
      native.emit({
        type: 'watcher',
        watcher: { ...bootstrap.watcher, listening: true, file: 'latest.log' },
        revision: 7,
      });
      native.emit({
        type: 'watcher',
        watcher: { ...bootstrap.watcher, file: 'older.log' },
        revision: 6,
      });
      native.emit({
        type: 'watcher',
        watcher: { ...bootstrap.watcher, file: 'already-in-snapshot.log' },
        revision: 4,
      });
    });
    await act(async () => {
      pending.resolve(bootstrap);
      await pending.promise;
    });
    expect(result.current.state.revision).toBe(7);
    expect(result.current.state.watcher.listening).toBe(true);
    expect(result.current.state.watcher.file).toBe('latest.log');
    act(() => {
      native.emit({
        type: 'watcher',
        watcher: { ...bootstrap.watcher, listening: true, file: 'live.log' },
        revision: 8,
      });
      native.emit({
        type: 'watcher',
        watcher: { ...bootstrap.watcher, file: 'late.log' },
        revision: 5,
      });
    });
    expect(result.current.state.revision).toBe(8);
    expect(result.current.state.watcher.file).toBe('live.log');
  });

  it.each(['zh', 'en'] as const)(
    'releases a failed bootstrap and resubscribes before retry (%s)',
    async (locale) => {
      const language = vi
        .spyOn(navigator, 'language', 'get')
        .mockReturnValue(`${locale}-${locale.toUpperCase()}`);
      try {
        const initial = bootstrapForApp();
        const first = deferred<Bootstrap>();
        const retry = deferred<Bootstrap>();
        let attempts = 0;
        const native = nativeFixture(initial, {
          'app.bootstrap': () => (++attempts === 1 ? first.promise : retry.promise),
        });
        const { result, unmount } = renderHook(() => useApp(), { wrapper: wrapper(native.api) });
        act(() => native.emit({ type: 'bans', newly: [bannedPlayer()], list: [], revision: 1 }));
        await act(async () => first.reject(new Error('Snapshot unavailable')));
        expect(native.activeSubscriptions).toBe(0);
        expect(screen.getByText('Snapshot unavailable').closest('[role=alert]')).toBeTruthy();
        act(() =>
          native.emit({ type: 'config', config: { ...initial.config, lang: locale }, revision: 2 }),
        );
        const snapshot = structuredClone(native.backend);
        const button = screen.getByRole('button', { name: translate(locale, 'retry') });
        fireEvent.click(button);
        fireEvent.click(button);
        expect(native.timeline).toEqual([
          'subscribe',
          'invoke:app.bootstrap',
          'subscribe',
          'invoke:app.bootstrap',
        ]);
        expect(native.activeSubscriptions).toBe(1);
        expect(screen.queryByText('Snapshot unavailable')).toBeNull();
        act(() => {
          native.emit({
            type: 'watcher',
            watcher: { ...initial.watcher, file: 'retried.log' },
            revision: 4,
          });
          native.emit({ type: 'matches', revision: 3 });
          native.emit({ type: 'error', message: 'Already in snapshot', revision: 2 });
        });
        await act(async () => retry.resolve(snapshot));
        expect(result.current.state).toMatchObject({
          revision: 4,
          config: { lang: locale },
          watcher: { file: 'retried.log' },
          matchesRevision: 1,
        });
        expect(result.current.modal).toBeNull();
        expect(screen.queryByText('Already in snapshot')).toBeNull();
        act(() => native.emit({ type: 'matches', revision: 5 }));
        expect(result.current.state.matchesRevision).toBe(2);
        unmount();
        expect(native.activeSubscriptions).toBe(0);
        expect(native.unsubscriptions).toBe(2);
      } finally {
        language.mockRestore();
      }
    },
  );

  it('does not reopen a ban dialog or emit an error toast for stale revisions', async () => {
    const bootstrap = structuredClone(fixtureBootstrap);
    bootstrap.revision = 10;
    const native = nativeFixture(bootstrap);
    const { result } = renderHook(() => useApp(), { wrapper: wrapper(native.api) });
    await waitFor(() => expect(result.current?.state.revision).toBe(10));
    act(() => {
      native.emit({ type: 'bans', list: [bannedPlayer()], newly: [bannedPlayer()], revision: 9 });
      native.emit({ type: 'error', message: 'Stale error', revision: 8 });
    });
    expect(result.current.modal).toBeNull();
    expect(screen.queryByText('Stale error')).toBeNull();
  });

  it('shows a buffered ban alert after bootstrap', async () => {
    const bootstrap = structuredClone(fixtureBootstrap);
    const pending = deferred<Bootstrap>();
    const native = nativeFixture(bootstrap, { 'app.bootstrap': () => pending.promise });
    const { result } = renderHook(() => useApp(), { wrapper: wrapper(native.api) });
    act(() =>
      native.emit({ type: 'bans', list: [bannedPlayer()], newly: [bannedPlayer()], revision: 1 }),
    );
    await act(async () => {
      pending.resolve(bootstrap);
      await pending.promise;
    });
    expect(result.current.modal?.type).toBe('banAlert');
  });

  it('cleans up StrictMode subscriptions and ignores bootstrap results from the discarded mount', async () => {
    const first = deferred<Bootstrap>();
    const second = deferred<Bootstrap>();
    let bootstraps = 0;
    const native = nativeFixture(structuredClone(fixtureBootstrap), {
      'app.bootstrap': () => (++bootstraps === 1 ? first.promise : second.promise),
    });
    const { result, unmount } = renderHook(() => useApp(), {
      wrapper: wrapper(native.api),
      reactStrictMode: true,
    });
    expect(native.subscriptions).toBe(2);
    expect(native.unsubscriptions).toBe(1);
    expect(native.activeSubscriptions).toBe(1);
    const current = structuredClone(fixtureBootstrap);
    current.revision = 5;
    await act(async () => {
      second.resolve(current);
      await second.promise;
    });
    const discarded = structuredClone(fixtureBootstrap);
    discarded.revision = 100;
    discarded.watcher.listening = false;
    await act(async () => {
      first.resolve(discarded);
      await first.promise;
    });
    expect(result.current.state.revision).toBe(5);
    expect(result.current.state.watcher.listening).toBe(true);
    unmount();
    expect(native.activeSubscriptions).toBe(0);
    expect(native.unsubscriptions).toBe(2);
  });
});

describe('user interaction regressions', () => {
  it.each(['zh', 'en'] as const)(
    'starts every workspace page with its content instead of a heading banner in %s',
    async (lang) => {
      const initial = structuredClone(fixtureBootstrap);
      initial.config.lang = lang;
      initial.config.panelOrder = [
        'current',
        'radar',
        'players',
        'archive',
        'replays',
        'decks',
        'bans',
      ];
      initial.config.hiddenPanels = [];
      const native = nativeFixture(initial);
      render(<App />, { wrapper: wrapper(native.api) });
      const navigation = within(
        await screen.findByRole('navigation', { name: translate(lang, 'workspaceNav') }),
      );
      for (const panel of initial.config.panelOrder) {
        const label = translate(lang, panel === 'current' ? 'overview' : panel);
        fireEvent.click(navigation.getByRole('button', { name: label }));
        const workspace = await screen.findByRole('main', { name: label });
        const content = workspace.querySelector('#main-content')!;
        expect(content.getAttribute('aria-label')).toBe(label);
        expect(content.hasAttribute('aria-labelledby')).toBe(false);
        expect(content.querySelector('.page-heading, #page-title, [data-log-status]')).toBeNull();
        expect(within(workspace).queryByRole('heading', { level: 1 })).toBeNull();
        expect(within(workspace).queryByText(translate(lang, `pageHint.${panel}`))).toBeNull();
        expect(within(workspace).queryByText(translate(lang, 'listening'))).toBeNull();
        expect(
          content.querySelector(':scope > :not([hidden])')?.classList.contains(`page-${panel}`),
        ).toBe(true);
        expect(
          within(workspace).getByRole('navigation', { name: translate(lang, 'breadcrumb') })
            .textContent,
        ).toContain(label);
        fireEvent.click(screen.getByRole('link', { name: translate(lang, 'skipContent') }));
        expect(document.activeElement).toBe(content);
      }
      expect(native.backend.watcher.listening).toBe(true);
    },
  );
  it('sends the displayed backup identity when restoring a deck reminder', async () => {
    const initial = bootstrapForApp();
    initial.deckAlert = {
      packageRevision: 'review-backup',
      pair: 'Alice>Bob',
      from: 'Alice',
      to: 'Bob',
      count: 1,
      names: ['Alice.dek'],
      fid: '123',
    };
    const restore = vi.fn(async () => null);
    const native = nativeFixture(initial, { 'decks.switch': restore });
    render(<DecksPanel />, { wrapper: wrapper(native.api) });
    fireEvent.click(await screen.findByRole('button', { name: translate('zh', 'restore') }));
    await waitFor(() =>
      expect(restore).toHaveBeenCalledExactlyOnceWith({
        action: 'restore',
        packageRevision: 'review-backup',
      }),
    );
  });

  it('closes mobile navigation with one Escape and restores its opener focus', async () => {
    vi.stubGlobal('innerWidth', 375);
    const native = nativeFixture(bootstrapForApp());
    const user = userEvent.setup();
    render(<App />, { wrapper: wrapper(native.api) });
    const trigger = await screen.findByRole('button', {
      name: translate('zh', 'openNavigation'),
    });
    await user.click(trigger);
    const navigation = await screen.findByRole('dialog', { name: translate('zh', 'workspaceNav') });
    expect(document.activeElement).toBe(
      within(navigation).getByRole('button', { name: translate('zh', 'closeNavigation') }),
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it.each(['current', 'radar'] as const)(
    'shows pre-match party teammates and their stats on the %s page from development tools',
    async (page) => {
      history.replaceState(null, '', `#${page}`);
      const bootstrap = bootstrapForApp();
      bootstrap.config.panelOrder = [page];
      const native = nativeFixture(bootstrap, {
        'cache.stats': () => ({
          api: { entries: 0, expired: 0, bytes: 0 },
          snapshots: { entries: 0, expired: 0, bytes: 0 },
        }),
      });
      render(<DevelopmentApp api={native.api} />);
      const tools = within(
        document
          .querySelector('[data-development-layer]')!
          .shadowRoot!.querySelector<HTMLElement>('.development-tools-theme')!,
      );
      fireEvent.click(tools.getByRole('button', { name: '开发工具' }));
      const lobby = within(await tools.findByRole('group', { name: '组队大厅人数' }));
      expect(
        lobby.getByRole('button', { name: '1' }).getAttribute('aria-disabled') === 'true',
      ).toBe(true);
      fireEvent.click(tools.getByRole('button', { name: '状态模拟' }));
      await waitFor(() =>
        expect(
          lobby.getByRole('button', { name: '1' }).getAttribute('aria-disabled') === 'true',
        ).toBe(false),
      );
      for (const count of [1, 2, 3, 4, 5, 2, 5]) {
        const option = lobby.getByRole('button', { name: String(count) });
        fireEvent.click(option);
        await waitFor(() =>
          expect(document.querySelectorAll(`.page-${page} .player-card`)).toHaveLength(count),
        );
        expect(option.getAttribute('aria-pressed')).toBe('true');
        const roster = document.querySelector<HTMLElement>(`.page-${page} .session-roster`)!;
        expect(within(roster).getByRole('heading', { name: '组队大厅' })).toBeTruthy();
        expect(within(roster).getByRole('heading', { name: /^Alpha/ })).toBeTruthy();
        expect(within(roster).getByText('等待开局')).toBeTruthy();
        expect(within(roster).queryByRole('heading', { name: capturedMatches[0]!.map })).toBeNull();
        expect(within(roster).queryByText(capturedMatches[0]!.localDeck)).toBeNull();
        expect(roster.querySelectorAll('.team-column')).toHaveLength(1);
        expect(roster.querySelectorAll('.team-0 .player-card')).toHaveLength(count);
        expect(roster.querySelector('.team-1, .team-100, .team-null, .match-id')).toBeNull();
        const localCard = within(roster)
          .getByRole('button', { name: localPlayer.name })
          .closest('.player-card')!;
        expect(localCard.querySelector('.player-analysis')?.textContent).toContain(
          `${capturedReports[localPlayer.id]!.winRate}%`,
        );
        expect(localCard.querySelector('.player-rating')?.textContent).toContain(
          formatMetric(capturedReports[localPlayer.id]!.elo, 0),
        );
      }
      fireEvent.click(lobby.getByRole('button', { name: '5v5' }));
      await waitFor(() =>
        expect(document.querySelectorAll(`.page-${page} .player-card`)).toHaveLength(10),
      );
      expect(screen.getByRole('heading', { name: capturedMatches[0]!.map })).toBeTruthy();
      expect(document.querySelectorAll(`.page-${page} .team-0 .player-card`)).toHaveLength(5);
      expect(document.querySelectorAll(`.page-${page} .team-1 .player-card`)).toHaveLength(5);
      expect(native.calls.filter((call) => call.method === 'config.update')).toHaveLength(0);
      if (page === 'current') {
        const toolsCard = document.querySelector<HTMLElement>('.quick-tools')!;
        expect(within(toolsCard).queryByRole('heading', { name: '快捷工具' })).toBeNull();
        expect(within(toolsCard).getByRole('button', { name: /玩家查询/ })).toBeTruthy();
      }
    },
  );

  it.each(['current', 'radar'] as const)(
    'opens player details with pointer and keyboard from the %s roster',
    async (page) => {
      history.replaceState(null, '', `#${page}`);
      const bootstrap = bootstrapForApp();
      bootstrap.config.panelOrder = ['current', 'radar'];
      const native = nativeFixture(bootstrap);
      const user = userEvent.setup();
      render(<App />, { wrapper: wrapper(native.api) });

      for (const [player, key] of [
        [localPlayer, null],
        [secondPlayer, '{Enter}'],
        [localPlayer, ' '],
      ] as const) {
        const trigger = await screen.findByRole('button', { name: player.name });
        if (key) {
          act(() => trigger.focus());
          await user.keyboard(key);
        } else {
          await user.click(trigger);
        }
        const dialog = await screen.findByRole('dialog', { name: new RegExp(`#${player.id}$`) });
        await within(dialog).findByText('最近一场 K/D');
        expect(native.calls).toContainEqual({
          method: 'players.profile',
          input: { id: player.id, force: false },
        });
        await user.click(within(dialog).getByRole('button', { name: '关闭' }));
        await waitFor(() => expect(document.querySelector('.profile-dialog')).toBeNull());
      }
      expect(document.querySelector('button button')).toBeNull();
    },
  );

  it('highlights the saved local player when the current session has no login identity', async () => {
    const bootstrap = bootstrapForApp();
    const match = matchFixture({ localPlayerId: localPlayer.id });
    bootstrap.session.localPlayerId = null;
    bootstrap.session.localName = '';
    bootstrap.session.current = match;
    const native = nativeFixture(bootstrap);
    render(<SessionPanel standalone />, { wrapper: wrapper(native.api) });
    const name = await screen.findByRole('button', { name: localPlayer.name });
    const card = name.closest('.player-card') as HTMLElement;
    expect(card.getAttribute('data-variant')).toBe('muted');
    expect(within(card).queryByText('你')).toBeNull();
    expect(screen.getByText('我方队伍')).toBeTruthy();
  });

  it('supports partial, full, and keyboard deck selection through the same checkbox controls', async () => {
    const native = nativeFixture(bootstrapForApp(), {
      'decks.list': () => ({
        found: true,
        decksDir: 'test-profile/Decks',
        backupsDir: 'test-profile/Backups',
        decks: [
          { name: 'Armored.deck', size: 8200, modifiedAt: 1 },
          { name: 'Airborne.deck', size: 6400, modifiedAt: 1 },
        ],
        backups: [],
      }),
    });
    render(<DecksPanel />, { wrapper: wrapper(native.api) });
    const files = within(await screen.findByRole('group', { name: '当前卡组' }));
    const user = userEvent.setup();
    const emptyBackups = within(screen.getByRole('group', { name: '备份卡组' }));
    expect(await emptyBackups.findByText('暂无备份')).toBeTruthy();
    expect(emptyBackups.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: '恢复到当前卡组' })).toBeNull();
    const all = files.getByRole('checkbox', { name: '全选' });
    const first = files.getByRole('checkbox', { name: 'Armored.deck' });
    const second = files.getByRole('checkbox', { name: 'Airborne.deck' });
    await user.click(first);
    expect(all.getAttribute('aria-checked')).toBe('mixed');
    await user.click(all);
    expect(first.getAttribute('aria-checked')).toBe('true');
    expect(second.getAttribute('aria-checked')).toBe('true');
    await user.click(all);
    expect(first.getAttribute('aria-checked')).toBe('false');
    expect(second.getAttribute('aria-checked')).toBe('false');
    document.getElementById('front-decks')!.focus();
    await user.keyboard('{Control>}a{/Control}');
    expect(all.getAttribute('aria-checked')).toBe('true');
  });

  it('closes narrow-screen navigation without changing the desktop collapse preference', async () => {
    vi.stubGlobal('innerWidth', 375);
    const native = nativeFixture(bootstrapForApp());
    render(<App />, { wrapper: wrapper(native.api) });
    fireEvent.click(await screen.findByRole('button', { name: '打开导航' }));
    const dialog = await screen.findByRole('dialog', { name: translate('zh', 'workspaceNav') });
    expect(dialog.id).toBe('workspace-sidebar');
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭导航' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(native.backend.config.sidebarCollapsed).toBe(false);
    expect(native.calls.filter((call) => call.method === 'config.update')).toEqual([]);
  });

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
    expect(
      native.calls.filter((call) => call.method === 'matches.add').map((call) => call.input),
    ).toEqual([{ fid: '9227650' }, { fid: '9227650' }]);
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
    expect(native.calls.filter((call) => call.method === 'matches.add')).toEqual([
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
    expect(native.calls.filter((call) => call.method === 'matches.list')).toHaveLength(1);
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
    expect(native.calls.filter((call) => call.method === 'matches.list')).toHaveLength(1);
    expect(native.calls.filter((call) => call.method === 'matches.detail')).toHaveLength(0);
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
    expect(native.calls.filter((call) => call.method === 'matches.detail')).toHaveLength(0);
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
    expect(native.calls.filter((call) => call.method === 'matches.detail')).toHaveLength(1);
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
    expect(native.calls.filter((c) => c.method === 'matches.list')).toHaveLength(0);
    expect(native.calls.filter((c) => c.method === 'matches.detail')).toHaveLength(1);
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
    expect(native.calls.filter((call) => call.method === 'matches.list')).toHaveLength(1);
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
    expect(native.calls.filter((call) => call.method === 'bans.list')).toHaveLength(1);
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

  it('changes workspace labels in settings without restoring the removed listening status banner', async () => {
    const native = nativeFixture(bootstrapForApp());
    const view = render(
      <AppProvider api={native.api}>
        <App />
      </AppProvider>,
    );
    await screen.findByRole('main', { name: '总览' });
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    await screen.findByRole('dialog', { name: '设置' });
    fireEvent.click(screen.getByRole('tab', { name: '常规' }));
    const language = screen.getByRole('combobox', { name: '语言' });
    const user = userEvent.setup();
    await user.click(language);
    expect(screen.getByRole('option', { name: '中文' })).toBeTruthy();
    await user.click(screen.getByRole('option', { name: 'English' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull());
    await screen.findByRole('main', { name: 'Overview' });
    expect(screen.queryByText('Listening')).toBeNull();
    expect(screen.queryByText('Not listening')).toBeNull();
    expect(view.container.querySelector('[data-log-status]')).toBeNull();
    expect(document.documentElement.lang).toBe('en');
    expect(native.backend.config.lang).toBe('en');
    expect(native.backend.watcher.listening).toBe(true);
  });

  it('applies saved panel order and keeps standalone tools visible while preserving overview collapse preferences', async () => {
    const bootstrap = bootstrapForApp();
    bootstrap.config.panelOrder = ['current', 'players', 'decks'];
    bootstrap.config.collapsedPanels = ['decks'];
    const native = nativeFixture(bootstrap, {
      'decks.list': () => ({
        found: true,
        decksDir: '',
        backupsDir: '',
        decks: [],
        backups: [],
      }),
    });
    render(
      <AppProvider api={native.api}>
        <App />
      </AppProvider>,
    );
    await screen.findByRole('main', { name: '总览' });
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const dialog = await screen.findByRole('dialog', { name: '设置' });
    fireEvent.click(screen.getByRole('tab', { name: '导航' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '上移 卡组工具' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    const navigation = screen.getByRole('navigation', { name: '工作空间' });
    expect(
      within(navigation)
        .getAllByRole('button')
        .map((button) => button.textContent?.trim()),
    ).toEqual([translate('zh', 'overview'), '卡组工具', translate('zh', 'players')]);
    fireEvent.click(within(navigation).getByRole('button', { name: '卡组工具' }));
    expect(screen.getByRole('main', { name: '卡组工具' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '卡组工具 展开' })).toBeNull();
    expect(await screen.findByRole('group', { name: '当前卡组' })).toBeTruthy();
    expect(screen.getByRole('group', { name: '备份卡组' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: '刷新' })).toHaveLength(2);
    const backups = screen.getByRole('heading', { name: '备份卡组' }).closest('section')!;
    fireEvent.click(within(backups).getByRole('button', { name: '刷新' }));
    await waitFor(() =>
      expect(native.calls.filter((call) => call.method === 'decks.list')).toHaveLength(2),
    );
    expect(native.backend.config.collapsedPanels).toEqual(['decks']);
    expect(native.backend.config.panelOrder).toEqual(['current', 'decks', 'players']);
  });

  it.each(['zh', 'en'] as const)(
    'keeps keyboard focus in the moved row at both navigation boundaries in %s',
    async (lang) => {
      history.replaceState(null, '', '#settings/navigation');
      const bootstrap = bootstrapForApp();
      bootstrap.config.lang = lang;
      bootstrap.config.panelOrder = ['current', 'players', 'decks'];
      const native = nativeFixture(bootstrap);
      const user = userEvent.setup();
      render(<App />, { wrapper: wrapper(native.api) });
      const up = await screen.findByRole('button', {
        name: translate(lang, 'moveUp') + ' ' + translate(lang, 'players'),
      });
      const down = screen.getByRole('button', {
        name: translate(lang, 'moveDown') + ' ' + translate(lang, 'players'),
      });
      up.focus();
      await user.keyboard('{Enter}');
      await waitFor(() =>
        expect(native.backend.config.panelOrder).toEqual(['players', 'current', 'decks']),
      );
      expect((up as HTMLButtonElement).disabled).toBe(true);
      expect(document.activeElement).toBe(down);
      await user.keyboard('{Enter}');
      await waitFor(() =>
        expect(native.backend.config.panelOrder).toEqual(['current', 'players', 'decks']),
      );
      expect(document.activeElement).toBe(down);
      await user.keyboard('{Enter}');
      await waitFor(() =>
        expect(native.backend.config.panelOrder).toEqual(['current', 'decks', 'players']),
      );
      expect((down as HTMLButtonElement).disabled).toBe(true);
      expect(document.activeElement).toBe(up);
      await user.keyboard('{Enter}');
      await waitFor(() =>
        expect(native.backend.config.panelOrder).toEqual(['current', 'players', 'decks']),
      );
      expect(document.activeElement).toBe(up);
    },
  );

  it('saves page visibility in both navigation menus and restores pages in their saved order', async () => {
    const bootstrap = bootstrapForApp();
    bootstrap.config.panelOrder = ['current', 'players', 'decks'];
    const native = nativeFixture(bootstrap);
    const user = userEvent.setup();
    let view = render(<App />, { wrapper: wrapper(native.api) });
    fireEvent.click(await screen.findByRole('button', { name: '设置' }));
    await screen.findByRole('dialog', { name: '设置' });
    fireEvent.click(screen.getByRole('tab', { name: '导航' }));
    const players = screen.getByRole('switch', { name: '在导航中显示 玩家查询' });
    players.focus();
    await user.keyboard(' ');
    fireEvent.click(screen.getByRole('switch', { name: '在导航中显示 卡组工具' }));
    fireEvent.click(screen.getByRole('button', { name: '上移 卡组工具' }));
    await waitFor(() => {
      expect(native.backend.config.hiddenPanels).toEqual(['players', 'decks']);
      expect(native.backend.config.panelOrder).toEqual(['current', 'decks', 'players']);
    });
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    expect(
      within(screen.getByRole('navigation', { name: '工作空间' })).getAllByRole('button'),
    ).toHaveLength(1);
    view.unmount();
    vi.stubGlobal('innerWidth', 390);
    view = render(<App />, { wrapper: wrapper(native.api) });
    await screen.findByRole('main', { name: '总览' });
    fireEvent.click(screen.getByRole('button', { name: '打开导航' }));
    const dialog = within(screen.getByRole('dialog', { name: translate('zh', 'workspaceNav') }));
    const navigation = within(dialog.getByRole('navigation', { name: '工作空间' }));
    expect(navigation.queryByRole('button', { name: '玩家查询' })).toBeNull();
    expect(navigation.queryByRole('button', { name: '卡组工具' })).toBeNull();
    expect(navigation.getByRole('button', { name: '总览' })).toBeTruthy();

    view.unmount();
    vi.stubGlobal('innerWidth', 1024);
    window.history.replaceState(null, '', '#settings/navigation');
    render(<App />, { wrapper: wrapper(native.api) });
    await screen.findByRole('dialog', { name: '设置' });
    const restoredPlayers = screen.getByRole('switch', {
      name: '在导航中显示 玩家查询',
    });
    expect(restoredPlayers.getAttribute('aria-checked') === 'true').toBe(false);
    fireEvent.click(restoredPlayers);
    fireEvent.click(screen.getByRole('switch', { name: '在导航中显示 卡组工具' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    expect(
      within(screen.getByRole('navigation', { name: '工作空间' }))
        .getAllByRole('button')
        .map((button) => button.textContent?.trim()),
    ).toEqual(['总览', '卡组工具', '玩家查询']);
    expect(native.backend.config.hiddenPanels).toEqual([]);
    expect(
      native.calls.filter((call) => call.method === 'config.update').map((call) => call.input),
    ).toContainEqual({ hiddenPanels: ['players'] });
  });

  it('keeps settings available when all navigation pages are hidden', async () => {
    const bootstrap = bootstrapForApp();
    bootstrap.config.hiddenPanels = [...bootstrap.config.panelOrder];
    const native = nativeFixture(bootstrap);
    render(<App />, { wrapper: wrapper(native.api) });
    fireEvent.click(await screen.findByRole('button', { name: '设置' }));
    await screen.findByRole('dialog', { name: '设置' });
    fireEvent.click(screen.getByRole('tab', { name: '导航' }));
    const toggle = screen.getByRole('switch', { name: '在导航中显示 总览' });
    expect(toggle.getAttribute('aria-checked') === 'true').toBe(false);
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull());
    expect(
      within(screen.getByRole('navigation', { name: '工作空间' })).getByRole('button', {
        name: '总览',
      }),
    ).toBeTruthy();
    expect(native.backend.config.hiddenPanels).toEqual([]);
  });

  it('opens a deep link and preserves scroll positions, search and filters when navigating back', async () => {
    window.history.replaceState(null, '', '#archive');
    const native = nativeFixture();
    render(
      <AppProvider api={native.api}>
        <App />
      </AppProvider>,
    );
    await screen.findByRole('main', { name: '对局档案' });
    const scroll = document.querySelector<HTMLElement>('.workspace-scroll')!;
    fireEvent.scroll(scroll, { target: { scrollTop: 180 } });
    const navigation = screen.getByRole('navigation', { name: '工作空间' });
    fireEvent.click(screen.getByRole('tab', { name: '失败' }));
    await screen.findByText(
      `样本数: ${capturedMatches.filter((m) => m.outcome === 'loss').length}`,
    );
    fireEvent.click(within(navigation).getByRole('button', { name: '玩家查询' }));
    expect(scroll.scrollTop).toBe(0);
    const search = screen.getByLabelText(translate('zh', 'searchLabel'));
    fireEvent.change(search, { target: { value: localPlayer.name } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    const resultName = (name: string) => name.startsWith(`${localPlayer.name} #${localPlayer.id}`);
    await screen.findByRole('button', { name: resultName });
    fireEvent.scroll(scroll, { target: { scrollTop: 90 } });
    act(() => {
      window.location.hash = 'archive';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByRole('tab', { name: '失败' }).getAttribute('aria-selected')).toBe('true');
    expect(scroll.scrollTop).toBe(180);
    expect(document.activeElement).toBe(document.getElementById('main-content'));
    fireEvent.click(within(navigation).getByRole('button', { name: '玩家查询' }));
    expect(scroll.scrollTop).toBe(90);
    expect((screen.getByLabelText(translate('zh', 'searchLabel')) as HTMLInputElement).value).toBe(
      localPlayer.name,
    );
    expect(screen.getByRole('button', { name: resultName })).toBeTruthy();
    expect(window.location.hash).toBe('#players');
  });

  it('keeps ban tracking out of overview even for legacy visibility preferences and available on its own page', async () => {
    const initial = bootstrapForApp();
    initial.config.panelOrder = ['current', 'bans'];
    initial.config.banCardVisible = true;
    const list = vi.fn(() => [bannedPlayer()]);
    const native = nativeFixture(initial, { 'bans.list': list });
    render(<App />, { wrapper: wrapper(native.api) });
    await screen.findByRole('main', { name: '总览' });
    expect(screen.queryByRole('group', { name: '封禁追踪' })).toBeNull();
    expect(list).not.toHaveBeenCalled();
    const nav = within(screen.getByRole('navigation', { name: '工作空间' }));
    fireEvent.click(nav.getByRole('button', { name: '封禁追踪' }));
    expect(screen.getByRole('main', { name: '封禁追踪' })).toBeTruthy();
    await screen.findByRole('button', { name: /Banned Arrow/ });
    expect(list).toHaveBeenCalledTimes(1);
    fireEvent.click(nav.getByRole('button', { name: '总览' }));
    expect(screen.queryByRole('group', { name: '封禁追踪' })).toBeNull();
  });

  it('copies room analysis into radar and preserves the view independently on both pages', async () => {
    const bootstrap = bootstrapForApp();
    bootstrap.config.panelOrder = ['current', 'radar'];
    const query = vi.fn((input: RpcInputs['session.query']) => ({
      requestId: input.requestId,
      queried: 0,
      skipped: 0,
      cancelled: false,
    }));
    const native = nativeFixture(bootstrap, { 'session.query': query });
    render(<App />, { wrapper: wrapper(native.api) });
    await screen.findByRole('main', { name: '总览' });
    expect(screen.getByRole('button', { name: '刷新粗查' })).toBeTruthy();
    const overviewPrevious = screen.getByRole('button', { name: '上一局' });
    await waitFor(() => expect(overviewPrevious.hasAttribute('disabled')).toBe(false));
    fireEvent.click(overviewPrevious);
    await screen.findByRole('button', { name: '返回当前局' });
    const nav = within(screen.getByRole('navigation', { name: '工作空间' }));
    fireEvent.click(nav.getByRole('button', { name: '蛐雷达' }));
    expect(location.hash).toBe('#radar');
    expect(screen.getByRole('main', { name: '蛐雷达' })).toBeTruthy();
    const previous = await screen.findByRole('button', { name: '上一局' });
    await waitFor(() => expect(previous.hasAttribute('disabled')).toBe(false));
    fireEvent.click(previous);
    await waitFor(() =>
      expect(query).toHaveBeenCalledWith(expect.objectContaining({ context: 'previous' })),
    );
    const restore = await screen.findByRole('button', { name: '返回当前局' });
    await waitFor(() => expect(restore.hasAttribute('disabled')).toBe(false));
    fireEvent.click(nav.getByRole('button', { name: '总览' }));
    expect(screen.getByRole('button', { name: '刷新粗查' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '返回当前局' })).toBeTruthy();
    fireEvent.click(nav.getByRole('button', { name: '蛐雷达' }));
    fireEvent.click(screen.getByRole('button', { name: '返回当前局' }));
    fireEvent.click(screen.getByRole('button', { name: '刷新粗查' }));
    await waitFor(() =>
      expect(query).toHaveBeenCalledWith(expect.objectContaining({ context: 'current' })),
    );
  });

  it('opens radar directly from its URL', async () => {
    history.replaceState(null, '', '#radar');
    const native = nativeFixture(bootstrapForApp());
    render(<App />, { wrapper: wrapper(native.api) });
    expect(await screen.findByRole('main', { name: '蛐雷达' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '刷新粗查' })).toBeTruthy();
  });

  it('shows previous-match score labels and titles on radar and hides them when returning to a live match', async () => {
    const bootstrap = bootstrapForApp();
    const previous = matchFixture({
      id: '987654321',
      fid: '987654321',
      endedAt: 1000,
      titles: {
        [localPlayer.id]: [{ id: 'carry', kind: 'good', params: { d: 6000, l: 1000, net: 5000 } }],
      },
      scoreLabels: {
        [localPlayer.id]: [
          { id: 'destruction', score: 100, threshold: 100 },
          { id: 'damage', score: 98, threshold: 98 },
          { id: 'efficiency', score: 95, threshold: 95 },
        ],
      },
    });
    const native = nativeFixture(bootstrap, {
      'matches.list': () => [previous],
      'matches.detail': () => previous,
      'session.query': ({ requestId }) => ({ requestId, queried: 0, skipped: 0, cancelled: false }),
    });
    render(<SessionPanel standalone />, { wrapper: wrapper(native.api) });
    const button = await screen.findByRole('button', { name: '上一局' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    expect(screen.queryByRole('button', { name: '大腿' })).toBeNull();
    expect(screen.queryByRole('button', { name: '击杀王' })).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByRole('button', { name: '击杀王' })).toBeTruthy();
    const playerHeading = screen
      .getByRole('button', { name: localPlayer.name })
      .closest('.player-card')!
      .querySelector('.player-heading')!;
    expect(playerHeading.querySelector('[data-award-source="score"]')?.parentElement).toBe(
      playerHeading,
    );
    expect(document.querySelector('.session-roster .player-avatar')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: '大腿' }));
    const evidence = within(await screen.findByRole('dialog', { name: '大腿' }));
    expect(evidence.getByText('本局赢方净交换最高：摧毁 6000 − 损失 1000 = 5000。')).toBeTruthy();
    const back = screen.getByRole('button', { name: '返回当前局' });
    await waitFor(() => expect(back.hasAttribute('disabled')).toBe(false));
    fireEvent.click(back);
    expect(screen.queryByRole('button', { name: '大腿' })).toBeNull();
    expect(screen.queryByRole('button', { name: '击杀王' })).toBeNull();
    expect(document.querySelector('button button')).toBeNull();
  });

  it('copies the match identifier without its display prefix', async () => {
    const bootstrap = bootstrapForApp();
    bootstrap.session.current = matchFixture({ fid: '987654321' });
    const native = nativeFixture(bootstrap);
    const user = userEvent.setup();
    const copy = vi.spyOn(navigator.clipboard, 'writeText');
    render(<SessionPanel standalone />, { wrapper: wrapper(native.api) });
    const button = await screen.findByRole('button', {
      name: `${translate('zh', 'copy')} ${translate('zh', 'matchId')}: 987654321`,
    });
    await user.click(button);
    expect(copy).toHaveBeenCalledExactlyOnceWith('987654321');
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    try {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
      fireEvent.click(button);
      const notifications = await screen.findByRole('region', { name: '通知' });
      expect(
        await within(notifications).findByText(translate('zh', 'clipboardUnavailable')),
      ).toBeTruthy();
    } finally {
      if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('requires explicit confirmation before deleting a match and restores focus after cancellation', async () => {
    const user = userEvent.setup();
    const match = matchFixture();
    const remove = vi.fn(() => ({ removed: true }));
    const native = nativeFixture(bootstrapForApp(), {
      'matches.list': () => [match],
      'matches.delete': remove,
    });
    render(<MatchArchive />, { wrapper: wrapper(native.api) });
    fireEvent.click(await screen.findByRole('button', { name: '列表视图' }));
    const trigger = await screen.findByRole('button', {
      name: translate('zh', 'matchActions', {
        map: match.map,
        time: formatTime(match.endedAt ?? match.startedAt, 'zh'),
      }),
    });
    const openConfirmation = async () => {
      await user.click(trigger);
      await user.click(await screen.findByRole('menuitem', { name: '删除' }));
      return screen.findByRole('alertdialog', { name: '删除对局记录？' });
    };
    let dialog = await openConfirmation();
    expect(within(dialog).getByText(`${match.map} · #${match.fid || match.id}`)).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '取消' }));
    expect(remove).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(remove).not.toHaveBeenCalled();
    dialog = await openConfirmation();
    await user.click(within(dialog).getByRole('button', { name: '取消' }));
    expect(remove).not.toHaveBeenCalled();
    dialog = await openConfirmation();
    await user.click(document.querySelector('[data-slot=alert-dialog-overlay]')!);
    expect(screen.getByRole('alertdialog')).toBe(dialog);
    expect(remove).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: '删除' }));
    await waitFor(() => expect(remove).toHaveBeenCalledExactlyOnceWith({ id: match.id }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('preserves match facts and title evidence in the detail dialog without embedding explanations in the table', async () => {
    const match = matchFixture();
    match.titles = matchTitles(match);
    const native = nativeFixture(bootstrapForApp(), { 'matches.detail': () => match });
    render(<MatchDialog fid={match.fid!} />, { wrapper: wrapper(native.api) });
    const map = await screen.findByRole('heading', { name: match.map });
    const dialog = map.closest('[role="dialog"]') as HTMLElement;
    const overview = dialog.querySelector('.match-overview') as HTMLElement;
    expect(overview.textContent).not.toContain(match.localPersona);
    expect(within(overview).getByText(formatDuration(match.durationSec))).toBeTruthy();
    expect(within(overview).getByText(formatTime(match.endedAt, 'zh'))).toBeTruthy();
    expect(dialog.querySelectorAll('tbody tr')).toHaveLength(match.players.length);
    const [playerId, titles] = Object.entries(match.titles).find(([, list]) => list.length > 0)!;
    const player = match.players.find((p) => p.id === playerId)!;
    const name = within(dialog).getByRole('button', { name: player.name });
    const heading = name.closest('.match-player-heading') as HTMLElement;
    const title = within(heading).getByRole('button', {
      name: translate('zh', `title.${titles[0]!.id}`),
    });
    expect(title.getAttribute('data-slot')).toBe('badge');
    fireEvent.click(title);
    expect(name.getAttribute('aria-expanded')).toBe('false');
    expect(dialog.querySelector('.match-player-details')).toBeNull();
    const tooltip = explanation();
    expect(tooltip.textContent).not.toMatch(/\{\w+\}/);
    expect(dialog.contains(tooltip)).toBe(false);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(screen.getByRole('dialog')).toBe(dialog);
    fireEvent.click(name);
    expect(name.getAttribute('aria-expanded')).toBe('true');
    const labels = Array.from(
      dialog.querySelectorAll('.match-player-metrics dt'),
      (term) => term.textContent,
    );
    expect(labels).toHaveLength(12);
    expect(labels).toContain(translate('zh', 'matchRatingBefore'));
    expect(labels).toContain(translate('zh', 'matchRatingAfter'));
    expect(labels).not.toContain(translate('zh', 'eloDelta'));
    expect(
      within(name.closest('table')!).getByRole('columnheader', {
        name: translate('zh', 'eloDelta'),
      }),
    ).toBeTruthy();
    expect(document.querySelector('button button')).toBeNull();
  });

  it('loads the overview recording count and refreshes it after library and folder changes', async () => {
    const pending = deferred<RpcOutputs['replays.directory']>();
    let count = 3;
    const directory = vi
      .fn(async () => ({ dir: 'test-profile/recordings', count }))
      .mockImplementationOnce(() => pending.promise);
    const native = nativeFixture(bootstrapForApp(), {
      'replays.directory': directory,
    });
    render(<Dashboard />, { wrapper: wrapper(native.api) });
    const metrics = await screen.findByLabelText('房间概览');
    const metric = within(metrics)
      .getByText('对局录像')
      .closest('[data-slot="card"]') as HTMLElement;
    expect(within(metric).getByText('对局录像')).toBeTruthy();
    expect(metric.querySelector('[aria-busy="true"] [data-slot="skeleton"]')).toBeTruthy();
    expect(screen.queryByText('房间玩家')).toBeNull();
    await act(async () => pending.resolve({ dir: 'test-profile/recordings', count }));
    expect(within(metric).getByText('3')).toBeTruthy();

    count = 4;
    act(() => native.emit({ type: 'replays', revision: 1 }));
    await within(metric).findByText('4');
    count = 2;
    act(() => native.emit({ type: 'replays', revision: 2 }));
    await within(metric).findByText('2');
    count = 0;
    act(() =>
      native.emit({
        type: 'config',
        config: { ...native.backend.config, replaySaveDir: 'test-profile/other-recordings' },
        revision: 3,
      }),
    );
    await within(metric).findByText('0');
    expect(directory).toHaveBeenCalledTimes(4);
  });

  it('shows an unavailable recording count and retries without reporting an empty library', async () => {
    const directory = vi
      .fn()
      .mockRejectedValueOnce(new Error('Recording directory unavailable'))
      .mockResolvedValue({ dir: 'test-profile/recordings', count: 5 });
    const native = nativeFixture(bootstrapForApp(), { 'replays.directory': directory });
    render(<Dashboard />, { wrapper: wrapper(native.api) });
    const notice = await screen.findByText('Recording directory unavailable');
    const metric = screen.getByText('录像库').closest('[data-slot="card"]') as HTMLElement;
    expect(within(metric).getByText('—')).toBeTruthy();
    expect(within(metric).queryByText('0')).toBeNull();
    fireEvent.click(
      within(notice.closest('[role="alert"]')!).getByRole('button', { name: '重试' }),
    );
    await within(metric).findByText('5');
    expect(screen.queryByText('Recording directory unavailable')).toBeNull();
  });

  it('summarizes eligible completed matches for the current account', async () => {
    const win = structuredClone(capturedMatches.find((m) => m.outcome === 'win')!);
    const loss = structuredClone(capturedMatches.find((m) => m.outcome === 'loss')!);
    const restarted = matchFixture({ id: 'restarted', restarted: true });
    const otherAccount = matchFixture({ id: 'other-account', localPlayerId: secondPlayer.id });
    const native = nativeFixture(bootstrapForApp(), {
      'matches.list': () => [win, loss, restarted, otherAccount],
    });
    render(
      <AppProvider api={native.api}>
        <App />
      </AppProvider>,
    );
    await screen.findByText('1 胜 · 1 负');
    const metric = screen.getByText('近期胜率').closest('[data-slot="card"]') as HTMLElement;
    expect(within(metric).getByText('50%')).toBeTruthy();
    const rating = screen.getByText('最近 ELO').closest('[data-slot="card"]') as HTMLElement;
    expect(within(rating).getByText(formatMetric(win.eloAfter, 0))).toBeTruthy();
    const archive = screen.getByText('已收录对局').closest('[data-slot="card"]') as HTMLElement;
    expect(within(archive).getByText('4')).toBeTruthy();
  });

  it('restores personal overview metrics in an empty room without using another archived account', async () => {
    const bootstrap = bootstrapForApp();
    bootstrap.session.phase = 'idle';
    bootstrap.session.localPlayerId = null;
    bootstrap.session.current = null;
    bootstrap.session.lobbyPlayers = [];
    const personal = matchFixture({ endedAt: 1000, outcome: 'win', eloAfter: 1962 });
    const otherAccount = matchFixture({
      id: 'other-account',
      localPlayerId: secondPlayer.id,
      endedAt: 2000,
      outcome: 'loss',
      eloAfter: 2200,
    });
    const native = nativeFixture(bootstrap, {
      'matches.list': () => [otherAccount, personal],
    });
    render(<Dashboard />, { wrapper: wrapper(native.api) });
    await screen.findByText('1 胜 · 0 负');
    const rating = screen.getByText('最近 ELO').closest('[data-slot="card"]') as HTMLElement;
    expect(within(rating).getByText(formatMetric(personal.eloAfter, 0))).toBeTruthy();
    const winRate = screen.getByText('近期胜率').closest('[data-slot="card"]') as HTMLElement;
    expect(within(winRate).getByText('100%')).toBeTruthy();
    const archive = screen.getByText('已收录对局').closest('[data-slot="card"]') as HTMLElement;
    expect(within(archive).getByText('2')).toBeTruthy();

    const switched = { ...bootstrap.session, localPlayerId: secondPlayer.id };
    act(() => native.emit({ type: 'session', session: switched, revision: 1 }));
    await screen.findByText('0 胜 · 1 负');
    expect(within(rating).getByText(formatMetric(otherAccount.eloAfter, 0))).toBeTruthy();

    act(() => native.emit({ type: 'session', session: bootstrap.session, revision: 2 }));
    expect(within(rating).getByText(formatMetric(otherAccount.eloAfter, 0))).toBeTruthy();
    expect(within(winRate).getByText('0%')).toBeTruthy();

    act(() =>
      native.emit({
        type: 'session',
        session: { ...switched, localPlayerId: 'unrecorded-account' },
        revision: 3,
      }),
    );
    expect(within(rating).getByText('—')).toBeTruthy();
    expect(within(winRate).getByText('—')).toBeTruthy();
  });

  it('keeps overview metrics unknown when no current or remembered account is available', async () => {
    const bootstrap = bootstrapForApp();
    bootstrap.activeAccountId = null;
    bootstrap.session.localPlayerId = null;
    bootstrap.session.current = null;
    bootstrap.session.lobbyPlayers = [];
    const native = nativeFixture(bootstrap);
    render(<Dashboard />, { wrapper: wrapper(native.api) });
    const archive = (await screen.findByText('已收录对局')).closest(
      '[data-slot="card"]',
    ) as HTMLElement;
    await within(archive).findByText(String(capturedMatches.length));
    for (const label of ['最近 ELO', '近期胜率']) {
      const metric = screen.getByText(label).closest('[data-slot="card"]') as HTMLElement;
      expect(within(metric).getByText('—')).toBeTruthy();
    }
  });

  it('keeps the initial empty room height after showing a taller previous-match roster', async () => {
    const bootstrap = structuredClone(fixtureBootstrap);
    bootstrap.session.phase = 'idle';
    bootstrap.session.current = null;
    bootstrap.session.lobbyPlayers = [];
    const previous = matchFixture();
    const native = nativeFixture(bootstrap, {
      'matches.list': () => [previous],
      'matches.detail': () => previous,
      'session.query': ({ requestId }) => ({
        requestId,
        queried: 0,
        skipped: previous.players.length,
        cancelled: false,
      }),
    });
    const rect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains('session-layout')) {
        return new DOMRect(0, 0, 900, this.querySelector('.team-grid') ? 650 : 489);
      }
      return rect.call(this);
    });
    render(<SessionPanel />, { wrapper: wrapper(native.api) });
    const toggle = await screen.findByRole('button', { name: '上一局' });
    await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false));
    const layout = document.querySelector<HTMLElement>('.session-layout')!;
    expect(layout.style.minHeight).toBe('');
    fireEvent.click(toggle);
    await screen.findByRole('button', { name: '返回当前局' });
    expect(layout.querySelectorAll('.player-card')).toHaveLength(previous.players.length);
    await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false));
    fireEvent.click(toggle);
    await screen.findByText('等待游戏日志');
    expect(layout.querySelector('.team-grid')).toBeNull();
    expect(layout.style.minHeight).toBe('');
  });

  it('safely disables an empty lobby and releases refresh after a fulfilled zero-row query', async () => {
    const bootstrap = structuredClone(fixtureBootstrap);
    bootstrap.session.phase = 'lobby';
    bootstrap.session.current = null;
    bootstrap.session.lobbyPlayers = [];
    let queries = 0;
    const native = nativeFixture(bootstrap, {
      'session.query': ({ requestId }) => {
        queries++;
        return { requestId, queried: 0, skipped: 0, cancelled: false };
      },
    });
    render(
      <AppProvider api={native.api}>
        <SessionPanel />
      </AppProvider>,
    );
    const refresh = await screen.findByRole('button', { name: '刷新粗查' });
    expect(refresh.hasAttribute('disabled')).toBe(true);
    expect(queries).toBe(0);
    act(() =>
      native.emit({
        type: 'session',
        revision: 1,
        session: {
          ...bootstrap.session,
          lobbyPlayers: [{ id: localPlayer.id, name: localPlayer.name, teamId: null }],
        },
      }),
    );
    expect(refresh.hasAttribute('disabled')).toBe(false);
    fireEvent.click(refresh);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '刷新粗查' }).hasAttribute('disabled')).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: '刷新粗查' }));
    await waitFor(() => expect(queries).toBe(2));
    expect(screen.getByRole('button', { name: '刷新粗查' }).hasAttribute('disabled')).toBe(false);
  });

  it('automatically calculates selected players in sequence and reuses their own results', async () => {
    const first = deferred<RpcOutputs['players.maggot']>();
    const second = deferred<RpcOutputs['players.maggot']>();
    const native = nativeFixture(structuredClone(fixtureBootstrap), {
      'players.search': () => ({
        source: 'network',
        players: [
          { ...localPlayer, name: 'First Player' },
          { ...secondPlayer, name: 'Second Player' },
        ],
      }),
      'players.report': ({ id }) =>
        reportFixture({ id, name: id === localPlayer.id ? 'First Player' : 'Second Player' }),
      'players.maggot': ({ id }) => (id === localPlayer.id ? first.promise : second.promise),
    });
    render(<PlayersPanel />, { wrapper: wrapper(native.api) });
    fireEvent.change(await screen.findByLabelText(translate('zh', 'searchLabel')), {
      target: { value: 'Player' },
    });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    fireEvent.click(await screen.findByRole('button', { name: /^First Player/ }));
    await waitFor(() =>
      expect(native.calls.filter((call) => call.method === 'players.maggot')).toHaveLength(1),
    );
    expect(screen.queryByRole('button', { name: '查蛆指数' })).toBeNull();
    const firstCall = native.calls.find((call) => call.method === 'players.maggot')!;
    const firstInput = firstCall.input as RpcInputs['players.maggot'];
    act(() =>
      native.emit({ type: 'maggot', ...firstInput, done: 6, scanned: 8, total: 12, revision: 1 }),
    );
    expect(
      within(screen.getByRole('region', { name: '蛐指数' })).getByRole('status').textContent,
    ).toContain('6/12');
    fireEvent.click(screen.getByRole('button', { name: /^Second Player/ }));
    await screen.findByRole('heading', { name: `Second Player #${secondPlayer.id}` });
    expect((await screen.findAllByText('等待计算')).length).toBeGreaterThan(0);
    expect(
      within(screen.getByRole('region', { name: '蛐指数' })).getByRole('status').textContent,
    ).toContain('0/12');
    expect(native.calls.filter((call) => call.method === 'players.maggot')).toHaveLength(1);
    const complete = (id: string, rank: number) =>
      summarizeMaggot(
        id,
        Array.from({ length: 12 }, (_, i) => ({
          matchId: capturedMatches[i]!.id,
          won: true,
          mvpRank: rank,
          killRank: rank,
          lossRank: rank,
          kdRank: rank,
          eloDelta: 14,
        })),
        13,
      );
    await act(async () => first.resolve(complete(localPlayer.id, 1)));
    await waitFor(() =>
      expect(native.calls.filter((call) => call.method === 'players.maggot')).toHaveLength(2),
    );
    const secondCard = screen.getByRole('region', { name: '蛐指数' });
    expect(secondCard.querySelector('.maggot-score')).toBeNull();
    await act(async () => second.resolve(complete(secondPlayer.id, 5)));
    expect(secondCard.querySelector('.maggot-score')?.textContent).toBe('10');
    expect(within(secondCard).queryByRole('table')).toBeNull();
    expect(within(secondCard).queryByRole('button', { name: '查看计算明细' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^First Player/ }));
    await screen.findByRole('heading', { name: `First Player #${localPlayer.id}` });
    expect(
      screen.getByRole('region', { name: '蛐指数' }).querySelector('.maggot-score')?.textContent,
    ).toBe('1');
    expect(native.calls.filter((call) => call.method === 'players.maggot')).toHaveLength(2);
  });

  it('uses the same recording shape for bootstrap and events and never revives stopped or foreign previews', async () => {
    const bootstrap = structuredClone(fixtureBootstrap);
    bootstrap.config.replayEnabled = true;
    const active: RecordingState = {
      ...bootstrap.recording,
      phase: 'recording',
      sessionId: 'recording-1',
      fid: capturedMatches[0]!.fid,
      map: capturedMatches[0]!.map,
      sourceId: 'screen:0:0',
      seconds: 12,
      startedAt: 1000,
    };
    bootstrap.recording = active;
    const native = nativeFixture(bootstrap);
    render(
      <AppProvider api={native.api}>
        <ReplaysPanel />
      </AppProvider>,
    );
    await screen.findByText('正在录制');
    act(() =>
      native.emit({
        type: 'preview',
        sessionId: 'recording-1',
        dataUrl: 'data:image/png;base64,first',
        hasAudio: true,
        revision: 1,
      }),
    );
    expect(screen.getByAltText('录制预览').getAttribute('src')).toBe('data:image/png;base64,first');
    act(() =>
      native.emit({
        type: 'recording',
        recording: { ...active, seconds: 44, sourceId: 'screen:1:0', codec: 'av1' },
        revision: 2,
      }),
    );
    expect(screen.getByText(/AV1/)).toBeTruthy();
    const idle: RecordingState = { ...fixtureBootstrap.recording };
    act(() => native.emit({ type: 'recording', recording: idle, revision: 3 }));
    expect(screen.queryByAltText('录制预览')).toBeNull();
    act(() =>
      native.emit({
        type: 'preview',
        sessionId: 'recording-1',
        dataUrl: 'data:image/png;base64,late',
        hasAudio: true,
        revision: 4,
      }),
    );
    expect(screen.queryByAltText('录制预览')).toBeNull();
    act(() => {
      native.emit({
        type: 'recording',
        recording: { ...active, sessionId: 'recording-2' },
        revision: 5,
      });
      native.emit({
        type: 'preview',
        sessionId: 'recording-1',
        dataUrl: 'data:image/png;base64,foreign',
        hasAudio: false,
        revision: 6,
      });
    });
    expect(screen.queryByAltText('录制预览')).toBeNull();
    act(() =>
      native.emit({
        type: 'preview',
        sessionId: 'recording-2',
        dataUrl: 'data:image/png;base64,current',
        hasAudio: false,
        revision: 7,
      }),
    );
    expect(screen.getByAltText('录制预览').getAttribute('src')).toBe(
      'data:image/png;base64,current',
    );
  });
});

describe('profile refresh and report scopes', () => {
  it.each(['zh', 'en'] as const)(
    'localizes the index scale and sample tooltip while keeping cached values during refresh in %s',
    async (locale) => {
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      const next = deferred<RpcOutputs['players.maggot']>();
      const rows = Array.from({ length: 12 }, (_, index) => ({
        matchId: capturedMatches[index]!.id,
        won: true,
        mvpRank: index >= 3 && index < 10 ? 4 : 3,
        killRank: 3,
        lossRank: 3,
        kdRank: 3,
        eloDelta: 14,
      }));
      const complete = summarizeMaggot(localPlayer.id, rows);
      let requests = 0;
      const native = nativeFixture(initial, {
        'players.maggot': () => (++requests === 1 ? complete : next.promise),
      });
      render(<ProfileDialog id={localPlayer.id} name={localPlayer.name} />, {
        wrapper: wrapper(native.api),
      });
      const label = (key: string, vars: Record<string, string | number> = {}) =>
        translate(locale, key, vars);
      const card = await screen.findByRole('region', { name: label('maggot') });
      const scale = await within(card).findByRole('img', {
        name: label('maggotScaleValue', { value: '7.5' }),
      });
      expect(within(card).getByText(label('up'))).toBeTruthy();
      const scope = label('maggotSample', { n: 12 });
      expect(within(card).queryByText(scope)).toBeNull();
      const user = userEvent.setup();
      await user.click(within(card).getByRole('button', { name: label('maggotSampleInfo') }));
      expect(explanation().textContent).toContain(scope);
      expect(card.contains(explanation())).toBe(false);
      await user.keyboard('{Escape}');
      fireEvent.click(screen.getByRole('button', { name: label('refresh') }));
      await waitFor(() => expect(requests).toBe(2));
      expect(
        within(card).getByRole('img', {
          name: label('maggotScaleValue', { value: '7.5' }),
        }),
      ).toBe(scale);
      expect(within(card).getByText('7.5')).toBeTruthy();
      expect(within(card).getByRole('status').textContent).toContain(label('maggotCalculating'));
      await act(async () =>
        next.resolve(
          summarizeMaggot(
            localPlayer.id,
            rows.map((row) => ({ ...row, mvpRank: 2 })),
          ),
        ),
      );
      expect(
        within(card).getByRole('img', {
          name: label('maggotScaleValue', { value: '2.3' }),
        }),
      ).toBe(scale);
      expect(within(card).queryByRole('progressbar')).toBeNull();
      expect(within(card).getByText(label('flat'))).toBeTruthy();
    },
  );

  it.each(['zh', 'en'] as const)(
    'shows deployments, ROI, precise preferences, and missing values in the %s query report',
    async (locale) => {
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      const native = nativeFixture(initial);
      const report = reportFixture({
        favUnits: [
          { name: 'Zero metrics', value: 0, spawn: 0, roi: 0 },
          { name: 'Missing metrics', value: null, spawn: null, roi: null },
        ],
        categories: [
          { key: 'support', pct: 0, totalCost: 0 },
          { key: 'logistic', pct: 0.1, totalCost: 300 },
          { key: 'Unrecognized category', pct: null, totalCost: null },
        ],
      });
      render(<ReportView report={report} />, { wrapper: wrapper(native.api) });
      const label = (key: string) => translate(locale, key);
      const units = await screen.findByRole('table', { name: label('units') });
      expect(within(units).getByRole('columnheader', { name: label('deployments') })).toBeTruthy();
      expect(within(units).getByRole('columnheader', { name: 'ROI' })).toBeTruthy();
      const rows = within(units).getAllByRole('row').slice(1);
      expect(rows).toHaveLength(2);
      expect(
        within(rows[0]!)
          .getAllByRole('cell')
          .slice(1)
          .map((cell) => cell.textContent),
      ).toEqual(['0', '0', '0']);
      expect(
        within(rows[1]!)
          .getAllByRole('cell')
          .slice(1)
          .map((cell) => cell.textContent),
      ).toEqual(['—', '—', '—']);
      const preferences = screen.getByRole('region', { name: label('preference') });
      expect(within(preferences).getByText('0.1%')).toBeTruthy();
      expect(within(preferences).getByText('300')).toBeTruthy();
      expect(within(preferences).getByText('Unrecognized category')).toBeTruthy();
      expect(within(preferences).getAllByRole('progressbar')).toHaveLength(2);
      expect(
        within(preferences)
          .getByRole('progressbar', { name: label('cat.logistic') })
          .getAttribute('aria-valuenow'),
      ).toBe('0.1');
      expect(within(preferences).queryByText('—%')).toBeNull();
    },
  );

  it.each(['profile', 'report'] as const)(
    'keeps pending profile sections in place when the %s response arrives first',
    async (first) => {
      const profileRequest = deferred<RpcOutputs['players.profile']>();
      const reportRequest = deferred<RpcOutputs['players.report']>();
      const maggotRequest = deferred<RpcOutputs['players.maggot']>();
      const profile = structuredClone(capturedProfiles[localPlayer.id]!);
      profile.encounters = [];
      const report = reportFixture({ id: localPlayer.id, elo: 2345 });
      const native = nativeFixture(bootstrapForApp(), {
        'players.profile': () => profileRequest.promise,
        'players.report': () => reportRequest.promise,
        'players.maggot': () => maggotRequest.promise,
      });
      render(<ProfileDialog id={localPlayer.id} name={localPlayer.name} />, {
        wrapper: wrapper(native.api),
      });

      await screen.findByText('最近一场 K/D');
      expect(screen.getByRole('heading', { name: '作战偏好' })).toBeTruthy();
      expect(screen.getByRole('region', { name: '蛐指数' })).toBeTruthy();
      const copy = screen.getByRole('button', { name: '复制玩家战绩摘要' });
      expect(copy.hasAttribute('disabled')).toBe(true);
      const matchTable = screen.getByRole('table', { name: '对局数据' });
      expect(matchTable.getAttribute('aria-busy')).toBe('true');
      expect(within(matchTable).getAllByRole('columnheader')).toHaveLength(9);
      expect(screen.getByRole('tab', { name: '相遇记录' })).toBeTruthy();
      expect(screen.queryByText('暂无对局数据')).toBeNull();

      if (first === 'profile') {
        await act(async () => profileRequest.resolve(profile));
        expect(screen.getByRole('tab', { name: '相遇记录 0' })).toBeTruthy();
        expect(matchTable.getAttribute('aria-busy')).toBe('true');
        expect(copy.hasAttribute('disabled')).toBe(true);
        expect(screen.queryByText('暂无对局数据')).toBeNull();
        await act(async () => reportRequest.resolve(report));
      } else {
        await act(async () => reportRequest.resolve(report));
        expect(screen.getByText('2,345')).toBeTruthy();
        expect(copy.hasAttribute('disabled')).toBe(false);
        await userEvent.setup().click(screen.getByRole('tab', { name: '相遇记录' }));
        expect(screen.getByRole('table', { name: '相遇记录' }).getAttribute('aria-busy')).toBe(
          'true',
        );
        expect(screen.queryByText('暂无相遇记录')).toBeNull();
        await act(async () => profileRequest.resolve(profile));
        expect(screen.getByText('暂无相遇记录')).toBeTruthy();
        await userEvent.setup().click(screen.getByRole('tab', { name: /^对局数据/ }));
      }

      expect(screen.getByText('2,345')).toBeTruthy();
      expect(copy.hasAttribute('disabled')).toBe(false);
      const loadedTable = screen.getByRole('table', { name: '对局数据' });
      expect(loadedTable.getAttribute('aria-busy')).toBe('false');
      expect(within(loadedTable).getByText('#' + report.recentMatches[0]!.matchId)).toBeTruthy();
      expect(
        within(screen.getByRole('region', { name: '蛐指数' })).getByRole('status').textContent,
      ).toContain('0/12');
      await act(async () => maggotRequest.resolve(summarizeMaggot(localPlayer.id, [])));
      expect(screen.queryByRole('progressbar', { name: '自动计算中' })).toBeNull();
    },
  );

  it.each([
    { locale: 'zh', fails: false },
    { locale: 'en', fails: false },
    { locale: 'zh', fails: true },
    { locale: 'en', fails: true },
  ] as const)(
    'keeps cached preferences in their table and rows in $locale when report failure is $fails',
    async ({ locale, fails }) => {
      const profileRequest = deferred<RpcOutputs['players.profile']>();
      const reportRequest = deferred<RpcOutputs['players.report']>();
      const report = reportFixture();
      report.favUnits = report.favUnits.slice(0, 2);
      report.categories = report.categories.slice(0, 2);
      const profile = structuredClone(capturedProfiles[localPlayer.id]!);
      profile.info = {
        ...profile.info!,
        category: report.categories[0]!.key,
        topUnits: report.favUnits.map((unit) => unit.name).join(', '),
      };
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      const native = nativeFixture(initial, {
        'players.profile': () => profileRequest.promise,
        'players.report': () => reportRequest.promise,
      });
      const { container } = render(<ProfileDialog id={localPlayer.id} name={localPlayer.name} />, {
        wrapper: wrapper(native.api),
      });
      const label = (key: string) => translate(locale, key);
      const table = await screen.findByRole('table', { name: label('units') });
      const header = within(table).getAllByRole('columnheader');
      const unitRow = table.querySelector('tbody tr');
      const preferences = screen.getByRole('region', { name: label('preference') });
      const categoryList = preferences.querySelector('ul');
      const unitRowCount = 15;
      expect(table.querySelectorAll('tbody tr')).toHaveLength(unitRowCount);
      const categoryRowCount = categoryList!.children.length;

      await act(async () => profileRequest.resolve(profile));
      expect(screen.getByRole('table', { name: label('units') })).toBe(table);
      expect(within(table).getAllByRole('columnheader')).toEqual(header);
      expect(table.querySelector('tbody tr')).toBe(unitRow);
      expect(table.querySelectorAll('tbody tr')).toHaveLength(unitRowCount);
      expect(table.getAttribute('aria-busy')).toBe('true');
      for (const unit of report.favUnits) {
        const row = within(table).getByText(unit.name).closest('tr')!;
        expect(row.getAttribute('aria-hidden')).toBeNull();
        expect(row.querySelectorAll('td [data-slot="skeleton"]')).toHaveLength(3);
        expect(within(row).queryByText('—')).toBeNull();
      }
      expect(preferences.querySelector('ul')).toBe(categoryList);
      expect(categoryList!.children).toHaveLength(categoryRowCount);
      expect(
        within(preferences).getByText(label('cat.' + report.categories[0]!.key.toLowerCase())),
      ).toBeTruthy();
      expect(within(preferences).queryByRole('progressbar')).toBeNull();

      await act(async () => {
        if (fails) reportRequest.reject(new Error('Report unavailable'));
        else reportRequest.resolve(report);
      });
      expect(screen.getByRole('table', { name: label('units') })).toBe(table);
      expect(table.getAttribute('aria-busy')).toBe('false');
      expect(table.querySelectorAll('tbody tr')).toHaveLength(2);
      expect(table.querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(preferences.querySelector('ul')).toBe(categoryList);
      if (fails) {
        expect(within(container).getByRole('alert').textContent).toContain('Report unavailable');
        expect(within(table).getAllByText('—')).toHaveLength(6);
        expect(within(preferences).queryByRole('progressbar')).toBeNull();
      } else {
        expect(categoryList!.children).toHaveLength(report.categories.length);
        expect(within(preferences).getAllByRole('progressbar')).toHaveLength(
          report.categories.filter((category) => category.pct !== null).length,
        );
      }
    },
  );

  it.each([
    { locale: 'zh', first: 'profile' },
    { locale: 'en', first: 'profile' },
    { locale: 'zh', first: 'report' },
    { locale: 'en', first: 'report' },
  ] as const)(
    'reserves the encounter summary and retains its table in $locale when $first arrives first',
    async ({ locale, first }) => {
      const profileRequest = deferred<RpcOutputs['players.profile']>();
      const reportRequest = deferred<RpcOutputs['players.report']>();
      const profile = structuredClone(capturedProfiles[localPlayer.id]!);
      profile.encounters = [
        { matchId: '1', at: 1000, map: 'Dam', relation: 'same', won: true, custom: false },
        { matchId: '2', at: 2000, map: 'Coast', relation: 'opponent', won: false, custom: false },
        { matchId: '3', at: null, map: 'Airport', relation: 'same', won: null, custom: true },
      ];
      const initial = bootstrapForApp();
      initial.config.lang = locale;
      const native = nativeFixture(initial, {
        'players.profile': () => profileRequest.promise,
        'players.report': () => reportRequest.promise,
      });
      render(<ProfileDialog id={localPlayer.id} name={localPlayer.name} />, {
        wrapper: wrapper(native.api),
      });
      const label = (key: string) => translate(locale, key);
      await userEvent.setup().click(await screen.findByRole('tab', { name: label('encounters') }));
      const table = screen.getByRole('table', { name: label('encounters') });
      const header = table.querySelector('thead');
      const summary = document.querySelector('.profile-encounter-summary')!;
      expect(summary.getAttribute('aria-busy')).toBe('true');
      expect(summary.querySelectorAll('dt')).toHaveLength(4);
      expect(summary.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(4);
      expect(Array.from(summary.querySelectorAll('dd'), (value) => value.textContent)).toEqual([
        '',
        '',
        '',
        '',
      ]);

      if (first === 'report') {
        await act(async () => reportRequest.resolve(reportFixture()));
        expect(summary.getAttribute('aria-busy')).toBe('true');
        expect(table.getAttribute('aria-busy')).toBe('true');
      }
      await act(async () => profileRequest.resolve(profile));
      expect(document.querySelector('.profile-encounter-summary')).toBe(summary);
      expect(summary.getAttribute('aria-busy')).toBe('false');
      expect(summary.querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(Array.from(summary.querySelectorAll('dd'), (value) => value.textContent)).toEqual([
        '2',
        '1',
        '1',
        '0',
      ]);
      expect(screen.getByRole('table', { name: label('encounters') })).toBe(table);
      expect(table.querySelector('thead')).toBe(header);
      expect(table.getAttribute('aria-busy')).toBe('false');
      expect(within(table).getAllByRole('row')).toHaveLength(4);
      if (first === 'profile') {
        await act(async () => reportRequest.resolve(reportFixture()));
        expect(document.querySelector('.profile-encounter-summary')).toBe(summary);
        expect(table.querySelector('thead')).toBe(header);
      }
    },
  );

  it('keeps every unit in the adaptive viewport and retains expansion on refresh', async () => {
    const report = reportFixture();
    report.favUnits = Array.from({ length: 20 }, (_, index) => ({
      ...report.favUnits[0]!,
      name: `${report.favUnits[0]!.name} ${index + 1}`,
      value: 123_456_789_012,
    }));
    report.categories = Array.from({ length: 9 }, (_, index) => ({
      ...report.categories[0]!,
      key: `Additional category ${index + 1}`,
    }));
    const native = nativeFixture(bootstrapForApp());
    const view = render(<ReportView report={report} />, { wrapper: wrapper(native.api) });
    const table = await screen.findByRole('table', { name: translate('zh', 'units') });
    expect(within(table).getAllByRole('row')).toHaveLength(21);
    expect(table.closest('.profile-highlights')?.getAttribute('data-expanded')).toBe('false');
    const preferences = screen.getByRole('region', { name: translate('zh', 'preference') });
    expect(within(preferences).getAllByRole('listitem')).toHaveLength(3);
    const unitsToggle = screen.getByRole('button', {
      name: translate('zh', 'showAllUnits', { count: 20 }),
    });
    fireEvent.click(unitsToggle);
    expect(unitsToggle.getAttribute('aria-expanded')).toBe('true');
    expect(table.closest('.profile-highlights')?.getAttribute('data-expanded')).toBe('true');
    fireEvent.click(
      screen.getByRole('button', {
        name: translate('zh', 'showAllCategories', { count: 9 }),
      }),
    );
    expect(within(table).getAllByRole('row')).toHaveLength(21);
    expect(within(table).getByText(report.favUnits.at(-1)!.name)).toBeTruthy();
    expect(within(preferences).getAllByRole('listitem')).toHaveLength(9);
    expect(within(preferences).getByText('Additional category 9')).toBeTruthy();
    view.rerender(<ReportView report={report} pending />);
    expect(within(table).getAllByRole('row')).toHaveLength(21);
    expect(within(preferences).getAllByRole('listitem')).toHaveLength(9);
    fireEvent.click(unitsToggle);
    expect(within(table).getAllByRole('row')).toHaveLength(21);
    expect(unitsToggle.getAttribute('aria-expanded')).toBe('false');
    expect(table.closest('.profile-highlights')?.getAttribute('data-expanded')).toBe('false');
  });

  it('marks ELO increases and decreases while leaving zero and missing values neutral', async () => {
    const native = nativeFixture(bootstrapForApp());
    const report = reportFixture();
    report.recentMatches = [20, -20, 0, null].map((eloDelta, index) => ({
      ...report.recentMatches[0]!,
      matchId: String(index + 1),
      eloDelta,
    }));
    render(<ReportMatchTable report={report} label="ELO changes" />, {
      wrapper: wrapper(native.api),
    });
    const table = await screen.findByRole('table', { name: 'ELO changes' });
    const cells = Array.from(table.querySelectorAll('td.elo-column'));
    expect(cells.map((cell) => cell.textContent)).toEqual(['+20.00', '-20.00', '0.00', '—']);
    expect(
      cells.map((cell) => [
        cell.classList.contains('elo-increase'),
        cell.classList.contains('elo-decrease'),
      ]),
    ).toEqual([
      [true, false],
      [false, true],
      [false, false],
      [false, false],
    ]);
  });

  it('keeps profile data available when automatic calculation fails and supports retry', async () => {
    let attempts = 0;
    const native = nativeFixture(bootstrapForApp(), {
      'players.maggot': ({ id }) => {
        if (++attempts === 1) throw new Error('Analysis unavailable');
        return summarizeMaggot(id, []);
      },
    });
    render(<ProfileDialog id={localPlayer.id} name={localPlayer.name} />, {
      wrapper: wrapper(native.api),
    });
    await screen.findByText('Analysis unavailable');
    const card = screen.getByRole('region', { name: '蛐指数' });
    expect(within(card).getByRole('alert').textContent).toContain('Analysis unavailable');
    expect(screen.getByText('最近一场 K/D')).toBeTruthy();
    expect(screen.getByRole('button', { name: '刷新' }).hasAttribute('disabled')).toBe(false);
    expect(attempts).toBe(1);
    fireEvent.click(within(card).getByRole('button', { name: '重试' }));
    await within(card).findByText('样本不足');
    expect(within(card).queryByRole('alert')).toBeNull();
    expect(within(card).queryByText('需要 12 场有效的五人队排位；当前 0 场。')).toBeNull();
    const user = userEvent.setup();
    await user.click(within(card).getByRole('button', { name: '查看蛐指数样本说明' }));
    expect(explanation().textContent).toContain('需要 12 场有效的五人队排位；当前 0 场。');
    await user.keyboard('{Escape}');
    expect(within(card).getByRole('img', { name: '暂无指数刻度位置' })).toBeTruthy();
    expect(card.querySelector('.maggot-score')?.textContent).toBe('—');
    expect(within(card).queryByText('稳定')).toBeNull();
    expect(within(card).queryByRole('button', { name: '查看计算明细' })).toBeNull();
    expect(attempts).toBe(2);
  });

  it('shows one profile summary and switches record tabs with the keyboard while retaining aliases', async () => {
    const profile: PlayerProfile = {
      id: localPlayer.id,
      name: 'Profile player',
      names: [
        { name: 'Profile player', firstSeen: 1000, lastSeen: 2000 },
        { name: 'Previous alias', firstSeen: 500, lastSeen: 900 },
      ],
      firstSeen: 500,
      lastSeen: 2000,
      encounters: [],
      banned: null,
      recentMatches: [matchFixture()],
      recentError: null,
      latestElo: 1995,
      info: {
        elo: 1995,
        kd: 1.66,
        winRate: 50,
        matchCount: 100,
        sampleCount: 100,
        category: null,
        topUnits: '',
        updatedAt: 1000,
        stale: true,
      },
    };
    const native = nativeFixture(bootstrapForApp(), {
      'players.profile': () => profile,
      'players.report': () =>
        reportFixture({ id: localPlayer.id, name: profile.name, elo: 1995, stale: true }),
    });
    render(<ProfileDialog id={localPlayer.id} name={profile.name} />, {
      wrapper: wrapper(native.api),
    });
    await screen.findByText('1,995');
    expect(screen.getAllByText('1,995')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: '刷新' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '查蛆指数' })).toBeNull();
    expect(screen.getByRole('region', { name: '蛐指数' })).toBeTruthy();
    expect(
      screen.getAllByRole('button', { name: translate('zh', 'openPlayerOnBatrace') }),
    ).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: '复制玩家战绩摘要' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '调查羁绊' })).toBeNull();
    expect(screen.queryByRole('heading', { name: '相遇记录' })).toBeNull();
    expect(screen.getAllByText(/缓存数据，可能已过期/)).toHaveLength(1);
    const matchData = screen.getByRole('table', { name: '对局数据' });
    expect(within(matchData).getAllByRole('columnheader')).toHaveLength(9);
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    expect(screen.queryByRole('tab', { name: /^近期对局/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /^对局数据明细/ })).toBeNull();
    const user = userEvent.setup();
    const dataTab = screen.getByRole('tab', { name: /^对局数据/ });
    expect(dataTab.getAttribute('aria-selected')).toBe('true');
    dataTab.focus();
    await user.keyboard('{ArrowRight}');
    const mapsTab = screen.getByRole('tab', { name: /^地图表现/ });
    await waitFor(() => expect(mapsTab.getAttribute('aria-selected')).toBe('true'));
    expect(screen.getByRole('list', { name: '地图表现' })).toBeTruthy();
    expect(screen.queryByRole('table', { name: '对局数据' })).toBeNull();
    await user.keyboard('{End}');
    expect(await screen.findByText('暂无相遇记录')).toBeTruthy();
    await user.click(dataTab);
    expect(screen.getByRole('table', { name: '对局数据' })).toBeTruthy();
    const aliases = document.querySelector<HTMLElement>('.profile-name-history')!;
    const aliasList = within(aliases).getByRole('list', { name: '名字历史' });
    expect(within(aliasList).getAllByRole('listitem')).toHaveLength(1);
    expect(aliasList.getAttribute('tabindex')).toBe('0');
    expect(within(aliases).getByText('Previous alias')).toBeTruthy();
    expect(within(aliases).queryByText('Profile player')).toBeNull();
  });

  it('omits removed recent-list notices and keeps teammate outcomes separate from opponents', async () => {
    const profile: PlayerProfile = {
      id: localPlayer.id,
      name: 'Profile player',
      names: [],
      firstSeen: null,
      lastSeen: null,
      encounters: [
        { matchId: '1', at: 1000, map: 'Dam', relation: 'same', won: true, custom: false },
        {
          matchId: '2',
          at: 2000,
          map: 'Frontiers',
          relation: 'opponent',
          won: false,
          custom: false,
        },
        {
          matchId: '3',
          at: null,
          map: 'Unknown result',
          relation: 'same',
          won: null,
          custom: true,
        },
      ],
      banned: null,
      recentMatches: [matchFixture()],
      recentError: 'Recent matches are cached',
      latestElo: null,
      info: null,
    };
    const native = nativeFixture(bootstrapForApp(), {
      'players.profile': () => profile,
      'players.report': () =>
        reportFixture({
          winRate: null,
          mapStats: [
            { mapId: 1, name: 'Dam', matchCount: 5, winRate: 0, avgKd: 0, avgDestructionScore: 0 },
            {
              mapId: 2,
              name: 'Frontiers',
              matchCount: 0,
              winRate: null,
              avgKd: null,
              avgDestructionScore: null,
            },
          ],
        }),
    });
    const { container } = render(<ProfileDialog id={localPlayer.id} name={profile.name} />, {
      wrapper: wrapper(native.api),
    });
    await screen.findByRole('table', { name: '对局数据' });
    const encountersTab = await screen.findByRole('tab', { name: '相遇记录 3' });
    expect(screen.queryByText('正在显示缓存对局，刷新可获取最新记录。')).toBeNull();
    expect(within(container).queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Recent matches are cached')).toBeNull();
    expect(screen.queryByText('—%')).toBeNull();
    const user = userEvent.setup();
    await user.click(encountersTab);
    expect(screen.getByText('同队获胜').nextElementSibling?.textContent).toBe('1');
    expect(screen.getByText('同队落败').nextElementSibling?.textContent).toBe('0');
    const encounters = screen.getByRole('table', { name: '相遇记录' });
    expect(within(encounters).getAllByRole('row')).toHaveLength(4);
    expect(within(encounters).getByText('自定义')).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: '地图表现 2' }));
    const maps = screen.getByRole('list', { name: '地图表现' });
    expect(within(maps).getByText('0%')).toBeTruthy();
    expect(within(maps).getAllByText('—')).toHaveLength(3);
    expect(within(maps).getAllByText('0')).toHaveLength(2);
    expect(
      within(maps).getByRole('progressbar', { name: 'Dam · 胜率' }).getAttribute('aria-valuenow'),
    ).toBe('0');
    expect(within(maps).queryByRole('progressbar', { name: 'Frontiers · 胜率' })).toBeNull();
    expect(screen.queryByRole('table', { name: '相遇记录' })).toBeNull();
  });

  it('keeps the latest profile ELO when the report is unavailable and no cached metrics exist', async () => {
    const native = nativeFixture(bootstrapForApp(), {
      'players.profile': () => ({
        id: localPlayer.id,
        name: 'Fallback player',
        names: [],
        firstSeen: null,
        lastSeen: null,
        encounters: [],
        banned: null,
        recentMatches: [],
        recentError: null,
        latestElo: 1456,
        info: null,
      }),
      'players.report': () => {
        throw new Error('Report unavailable');
      },
    });
    const { container } = render(<ProfileDialog id={localPlayer.id} name="Fallback player" />, {
      wrapper: wrapper(native.api),
    });
    await screen.findByText('1,456');
    expect(within(container).getByRole('alert').textContent).toContain('Report unavailable');
    expect(screen.queryByRole('table')).toBeNull();
    expect(document.querySelector('.profile-name-history')).toBeNull();
  });

  it('refreshes the profile and full report together and explains metric and sample scopes', async () => {
    const refreshProfile = deferred<RpcOutputs['players.profile']>();
    const refreshReport = deferred<RpcOutputs['players.report']>();
    const profile: PlayerProfile = {
      id: localPlayer.id,
      name: 'Player',
      names: [],
      firstSeen: null,
      lastSeen: null,
      encounters: [],
      banned: null,
      recentMatches: [],
      recentError: null,
      latestElo: null,
      info: null,
    };
    const native = nativeFixture(bootstrapForApp(), {
      'players.profile': ({ force }) => (force ? refreshProfile.promise : profile),
      'players.report': ({ id, force }) =>
        force ? refreshReport.promise : reportFixture({ id, elo: 1001, sampleCount: 12 }),
    });
    render(<ProfileDialog id={localPlayer.id} name="Player" />, { wrapper: wrapper(native.api) });
    await screen.findByText('1,001');
    await waitFor(() =>
      expect(native.calls.filter((call) => call.method === 'players.maggot')).toHaveLength(1),
    );
    expect(screen.getByText('最近一场 K/D')).toBeTruthy();
    expect(screen.getByText('最近一场 DMR')).toBeTruthy();
    expect(screen.queryByText('总场次')).toBeNull();
    expect(screen.queryByRole('heading', { name: '玩家概览' })).toBeNull();
    await userEvent.setup().click(screen.getByRole('tab', { name: /^地图表现/ }));
    const mapsGrid = screen.getByRole('list', { name: '地图表现' });
    fireEvent.click(screen.getByRole('button', { name: '刷新' }));
    expect(screen.getByRole('button', { name: '刷新' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('1,001')).toBeTruthy();
    expect(screen.getByRole('list', { name: '地图表现' })).toBe(mapsGrid);
    expect(screen.getByRole('button', { name: '复制玩家战绩摘要' }).hasAttribute('disabled')).toBe(
      false,
    );
    expect(document.querySelector('.profile-overview [data-slot="skeleton"]')).toBeNull();
    await act(async () => {
      refreshProfile.resolve(profile);
      refreshReport.resolve(reportFixture({ id: localPlayer.id, elo: 2002, sampleCount: 12 }));
    });
    await screen.findByText('2,002');
    expect(screen.getByRole('tab', { name: /^地图表现/ }).getAttribute('aria-selected')).toBe(
      'true',
    );
    await waitFor(() =>
      expect(native.calls.filter((call) => call.method === 'players.maggot')).toHaveLength(2),
    );
    expect(screen.queryByText('1,001')).toBeNull();
    expect(
      native.calls.some(
        (call) =>
          call.method === 'players.profile' && 'force' in call.input! && call.input.force === true,
      ),
    ).toBe(true);
    expect(
      native.calls.some(
        (call) =>
          call.method === 'players.report' && 'force' in call.input! && call.input.force === true,
      ),
    ).toBe(true);
  });
});

describe('UX failure recovery', () => {
  it('discards a failed sidebar preference and provides an exit after a settings save failure', async () => {
    const initial = bootstrapForApp();
    const native = nativeFixture(initial, {
      'config.update': () => {
        throw new Error('Preferences are read-only');
      },
    });
    const { container } = render(<App />, { wrapper: wrapper(native.api) });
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
    const writes = native.calls.filter((call) => call.method === 'config.update').length;
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    await screen.findByRole('dialog', { name: '设置' });
    expect(native.calls.filter((call) => call.method === 'config.update')).toHaveLength(writes);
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
    const { container } = render(<App />, { wrapper: wrapper(native.api) });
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
    render(<App />, { wrapper: wrapper(native.api) });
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
      expect(native.calls.filter((call) => call.method === 'displays.thumbnail')).toHaveLength(1);
      await act(async () => pending.resolve('data:image/png;base64,preview'));
      expect(screen.getByAltText('显示器').getAttribute('src')).toBe(
        'data:image/png;base64,preview',
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(native.calls.filter((call) => call.method === 'displays.thumbnail')).toHaveLength(2);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });
});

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
      render(<App />, { wrapper: wrapper(native.api) });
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
      expect(native.calls.filter((call) => call.method === 'matches.detail')).toEqual([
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
      expect(native.calls.filter((call) => call.method === 'matches.detail')).toHaveLength(1);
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
    expect(native.calls.filter((call) => call.method === 'matches.list')).toHaveLength(1);
    expect(screen.getByText(match.map).closest('tr')).toBe(row);
    fireEvent.click(refresh);
    await waitFor(() => expect(refresh.getAttribute('aria-busy')).toBe('false'));
    expect(attempts).toBe(2);
    expect(native.calls.filter((call) => call.method === 'matches.list')).toHaveLength(2);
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
    render(<App />, { wrapper: wrapper(native.api) });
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
      render(<App />, { wrapper: wrapper(native.api) });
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
    render(<App />, { wrapper: wrapper(native.api) });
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
    expect(native.calls.filter((call) => call.method === 'matches.list')).toHaveLength(1);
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
    expect(native.calls.filter((call) => call.method === 'matches.detail')).toHaveLength(1);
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
      render(<App />, { wrapper: wrapper(native.api) });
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
      render(<App />, { wrapper: wrapper(native.api) });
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
    render(<App />, { wrapper: wrapper(native.api) });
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
    render(<App />, { wrapper: wrapper(native.api) });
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

function explanation() {
  return (
    document.querySelector<HTMLElement>('[data-slot="popover-content"]') ??
    screen.getByRole('tooltip')
  );
}
