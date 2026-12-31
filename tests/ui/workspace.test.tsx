'@vitest-environment jsdom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { formatMetric } from '@ba/shared';
import { capturedMatches, capturedReports, fixtureBootstrap, matchFixture } from '../fixtures/ui';
import { translate } from '@/hooks/useI18n';
import { SessionPanel } from '@/features/session/SessionPanel';
import { DecksPanel } from '@/features/decks/DecksPanel';
import { DevelopmentApp } from '@/dev/DevelopmentApp';
import {
  localPlayer,
  secondPlayer,
  nativeFixture,
  wrapper,
  bootstrapForApp,
  renderApp,
} from './native';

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
      renderApp(native.api);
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
    renderApp(native.api);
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
      expect(native.callsFor('config.update')).toHaveLength(0);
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
      renderApp(native.api);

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
    renderApp(native.api);
    fireEvent.click(await screen.findByRole('button', { name: '打开导航' }));
    const dialog = await screen.findByRole('dialog', { name: translate('zh', 'workspaceNav') });
    expect(dialog.id).toBe('workspace-sidebar');
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭导航' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(native.backend.config.sidebarCollapsed).toBe(false);
    expect(native.callsFor('config.update')).toEqual([]);
  });
});
