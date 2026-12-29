'@vitest-environment jsdom';
import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Bootstrap } from '@ba/contracts';
import { useApp } from '@/app/state';
import { fixtureBootstrap } from '../fixtures/ui';
import { useRequest } from '@/hooks/useRequest';
import { translate } from '@/hooks/useI18n';
import { deferred } from '../fixtures/deferred';
import { nativeFixture, wrapper, bootstrapForApp, bannedPlayer, renderApp } from './native';

describe('game log directory detection', () => {
  async function settings(native: ReturnType<typeof nativeFixture>) {
    renderApp(native.api);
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
      expect(native.callsFor('directory.detect')).toHaveLength(1);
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
