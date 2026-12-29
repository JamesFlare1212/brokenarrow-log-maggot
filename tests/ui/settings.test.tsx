'@vitest-environment jsdom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { type Bootstrap, type RpcInputs, type RpcOutputs, configSchema } from '@ba/contracts';
import { App } from '@/app/App';
import { translate } from '@/hooks/useI18n';
import { deferred } from '../fixtures/deferred';
import { localPlayer, nativeFixture, wrapper, bootstrapForApp, renderApp } from './native';

describe('settings pages and automatic saving', () => {
  it.each(['#about', '#settings/about', '#settings/updates'])(
    'redirects the legacy %s route to About in Settings',
    async (route) => {
      window.history.replaceState(null, '', route);
      const initial = bootstrapForApp();
      const native = nativeFixture(initial);
      renderApp(native.api);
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
    renderApp(native.api);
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
    await waitFor(() => expect(native.callsFor('updates.download')).toHaveLength(1));
    fireEvent.click(about.getByRole('button', { name: 'GitHub' }));
    fireEvent.click(about.getByRole('button', { name: 'BATrace' }));
    await waitFor(() =>
      expect(native.callsFor('external.open').map((call) => call.input)).toEqual([
        { url: 'https://github.com/JamesFlare1212/brokenarrow-log-maggot' },
        { url: 'https://dash.batrace.top/' },
      ]),
    );
  });

  async function openSettings(native: ReturnType<typeof nativeFixture>, appearance = false) {
    renderApp(native.api);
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
    renderApp(native.api);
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
      expect(native.callsFor('cache.clear').map((call) => call.input)).toEqual([
        { mode: 'expired' },
      ]),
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
    expect(native.callsFor('cache.clear').map((call) => call.input)).toEqual([{ mode: 'all' }]);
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
    renderApp(native.api);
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
    expect(native.callsFor('config.update').at(-1)?.input).toEqual({
      eloColorScheme: 'red-up',
    });

    cleanup();
    renderApp(native.api);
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
      native
        .callsFor('config.update')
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
        native
          .callsFor('config.update')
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
    expect(native.callsFor('config.update')).toEqual([]);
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
    expect(native.callsFor('config.update').map((call) => call.input)).toEqual([
      { darkTheme: 'forest' },
      { lightTheme: 'ocean', darkTheme: 'ocean' },
    ]);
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
    expect(native.callsFor('config.update').map((call) => call.input)).toEqual([
      { lightTheme: 'dark', darkTheme: 'dark' },
    ]);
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
      expect(native.callsFor('config.update')).toHaveLength(1);
      available = true;
      fireEvent.click(
        screen.getByRole('button', {
          name: label(recovery === 'retry' ? 'settingsRetry' : 'settingsDiscard'),
        }),
      );
      await waitFor(() => expect(status.textContent).toBe(label('settingsAutoSaved')));
      expect(screen.queryByText('Global save unavailable')).toBeNull();
      expect(native.callsFor('config.update')).toHaveLength(recovery === 'retry' ? 2 : 1);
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
    renderApp(native.api);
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
    renderApp(native.api);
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
    renderApp(native.api);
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
      renderApp(native.api);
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
    renderApp(native.api);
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
