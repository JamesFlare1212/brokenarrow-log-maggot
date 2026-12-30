'@vitest-environment jsdom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { type RpcOutputs, configSchema } from '@ba/contracts';
import { fixtureBootstrap } from '../fixtures/ui';
import { translate } from '@/hooks/useI18n';
import { SectionView } from '@/app/analytics';
import { PanelVisibility } from '@/app/panel-visibility';
import { ApiStatus } from '@/components/ApiStatus';
import { UpdatePanel } from '@/features/settings/UpdatePanel';
import { UpdateButton } from '@/features/settings/UpdateButton';
import { deferred } from '../fixtures/deferred';
import { explanation } from '../fixtures/explanation';
import { nativeFixture, wrapper, bootstrapForApp, renderApp } from './native';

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
    const { container } = renderApp(native.api);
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
    renderApp(f.api);
    const check = await screen.findByRole('button', { name: '检查更新' });
    expect(check.closest('[data-slot=sidebar-footer]')).not.toBeNull();
    expect(check.querySelector('svg')).not.toBeNull();
    expect(check.parentElement?.querySelector('[data-slot=sidebar-menu-badge]')).toBeNull();
    fireEvent.click(check);
    expect(check.querySelector('[data-slot=spinner]')).not.toBeNull();
    expect(check.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(check);
    await act(async () => checking.resolve(initial.updates));
    await waitFor(() => expect(f.callsFor('updates.check')).toHaveLength(1));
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
    await waitFor(() => expect(f.callsFor('updates.download')).toHaveLength(1));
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
    await waitFor(() => expect(f.callsFor('updates.install')).toHaveLength(1));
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
    expect(f.callsFor('updates.install')).toHaveLength(1);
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
    await waitFor(() => expect(f.callsFor('updates.download')).toHaveLength(1));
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
    await waitFor(() => expect(f.callsFor('updates.openDownload')).toHaveLength(1));
    expect(f.callsFor('updates.download')).toHaveLength(1);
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
  it('only counts visible sections during saved consent and discards old sampling windows', async () => {
    const native = nativeFixture(bootstrapForApp(), { 'diagnostics.report': () => null });
    vi.stubGlobal('assistant', native.api);
    const disconnect = vi.fn();
    const observe = vi.fn();
    vi.stubGlobal(
      'PerformanceObserver',
      class {
        static supportedEntryTypes = ['longtask'];
        observe = observe;
        disconnect = disconnect;
      },
    );
    const content = (visible: boolean) => (
      <PanelVisibility.Provider value={visible}>
        <SectionView section="timeline_map" />
      </PanelVisibility.Provider>
    );
    const mounted = render(content(true), { wrapper: wrapper(native.api) });
    const consent = async (enabled: boolean) => {
      await act(async () => {
        await native.api.invoke('config.update', {
          analyticsEnabled: enabled,
          analyticsChoiceSaved: true,
        });
      });
    };
    await waitFor(() => expect(native.activeSubscriptions).toBe(1));
    expect(observe).not.toHaveBeenCalled();
    expect(native.callsFor('diagnostics.report')).toHaveLength(0);
    await consent(true);
    expect(observe).toHaveBeenCalledTimes(1);
    mounted.rerender(content(true));
    mounted.rerender(content(false));
    expect(native.callsFor('diagnostics.report')).toHaveLength(1);
    mounted.rerender(content(true));
    expect(native.callsFor('diagnostics.report')).toHaveLength(2);
    await consent(false);
    expect(disconnect).toHaveBeenCalledTimes(1);
    mounted.rerender(content(false));
    mounted.rerender(content(true));
    expect(native.callsFor('diagnostics.report')).toHaveLength(2);
    await consent(true);
    expect(observe).toHaveBeenCalledTimes(2);
    expect(native.callsFor('diagnostics.report')).toHaveLength(3);
  });
  it.each([true, false])(
    'persists an explicit %s decision and does not prompt again',
    async (enabled) => {
      const initial = bootstrapForApp();
      initial.config.analyticsEnabled = true;
      initial.config.analyticsChoiceSaved = false;
      const native = nativeFixture(initial);
      const mounted = renderApp(native.api);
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
      expect(native.callsFor('config.update')).toHaveLength(0);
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
      renderApp(native.api);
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
    renderApp(native.api);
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
