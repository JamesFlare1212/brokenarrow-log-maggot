'@vitest-environment jsdom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { RpcInputs } from '@ba/contracts';
import { formatDuration, formatTime, matchTitles } from '@ba/shared';
import { App } from '@/app/App';
import { AppProvider } from '@/app/state';
import { capturedMatches, matchFixture } from '../fixtures/ui';
import { translate } from '@/hooks/useI18n';
import { SessionPanel } from '@/features/session/SessionPanel';
import { MatchArchive } from '@/features/matches/MatchArchive';
import { MatchDialog } from '@/features/matches/MatchDialog';
import { explanation } from '../fixtures/explanation';
import {
  localPlayer,
  nativeFixture,
  wrapper,
  bootstrapForApp,
  bannedPlayer,
  renderApp,
} from './native';

describe('user interaction regressions', () => {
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
    await waitFor(() => expect(native.callsFor('decks.list')).toHaveLength(2));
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
      renderApp(native.api);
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
    let view = renderApp(native.api);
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
    view = renderApp(native.api);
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
    renderApp(native.api);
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
    expect(native.callsFor('config.update').map((call) => call.input)).toContainEqual({
      hiddenPanels: ['players'],
    });
  });

  it('keeps settings available when all navigation pages are hidden', async () => {
    const bootstrap = bootstrapForApp();
    bootstrap.config.hiddenPanels = [...bootstrap.config.panelOrder];
    const native = nativeFixture(bootstrap);
    renderApp(native.api);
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
    const resultName = (name: string) =>
      name.replace(' #', '#').startsWith(`${localPlayer.name}#${localPlayer.id}`);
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
    renderApp(native.api);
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
    renderApp(native.api);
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
    renderApp(native.api);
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
});
