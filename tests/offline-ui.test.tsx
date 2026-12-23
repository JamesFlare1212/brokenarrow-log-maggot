'@vitest-environment jsdom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolve } from 'node:path';
import {
  browserFixtureAccess,
  type AppEvent,
  type Bridge,
  type RpcInputs,
  type RpcMethod,
  type RpcOutputs,
} from '@ba/contracts';
import { AppProvider } from '../apps/web/src/app/state';
import { App } from '../apps/web/src/app/App';
import { MatchDialog } from '../apps/web/src/features/matches/MatchDialog';
import { ProfileDialog } from '../apps/web/src/features/players/ProfileDialog';
import { createBrowserProfile } from './fixtures/real-profile';
import { loadRealData } from '../apps/server/src/dev/real-data';
import { formatMetric } from '@ba/shared';
import { translate } from '../apps/web/src/hooks/useI18n';

const source = resolve(process.env.BA_TEST_FIXTURE_DIRECTORY || 'tests/fixtures/real');
const t = (key: string) => translate('zh', key);
async function setup() {
  const listeners = new Set<(event: AppEvent) => void>();
  const service = await createBrowserProfile(source, '4.3.0', (event) => {
    for (const listener of listeners) listener(event);
  });
  await service.invoke('config.update', { lang: 'zh' });
  const calls: Array<{ method: RpcMethod; input: unknown }> = [];
  const completed: Array<{ method: RpcMethod; input: unknown }> = [];
  const api: Bridge = {
    invoke: async <K extends RpcMethod>(method: K, input: RpcInputs[K]): Promise<RpcOutputs[K]> => {
      calls.push({ method, input });
      const result = await service.invoke(method, input);
      completed.push({ method, input });
      return result as RpcOutputs[K];
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return { api, calls, completed };
}
afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('UI backed by the complete recorded BATrace service', () => {
  it('can navigate the captured workspace without denied background requests', async () => {
    const { api, calls, completed } = await setup();
    render(
      <AppProvider api={api} access={browserFixtureAccess}>
        <App />
      </AppProvider>,
    );
    await waitFor(
      () => expect(completed).toContainEqual({ method: 'replays.directory', input: null }),
      { timeout: 10000 },
    );
    for (const [panel, method] of [
      ['radar', null],
      ['players', null],
      ['replays', 'replays.list'],
      ['decks', 'decks.list'],
      ['bans', 'bans.list'],
      ['archive', 'accounts.list'],
    ] as const) {
      const before = completed.length;
      fireEvent.click(
        document.querySelector<HTMLButtonElement>(`.nav-item[aria-label="${t(panel)}"]`)!,
      );
      await waitFor(() => {
        expect(document.querySelector(`.page-${panel}:not([hidden])`)).toBeTruthy();
        if (panel === 'radar') {
          expect(
            document.querySelector('.page-radar .session-actions button[aria-pressed]:enabled'),
          ).toBeTruthy();
          expect(calls.filter((call) => call.method === 'matches.list')).toHaveLength(1);
        }
        if (method)
          expect(
            completed.slice(before).map((call) => call.method),
            panel,
          ).toContain(method);
      });
    }
    fireEvent.click(document.querySelector<HTMLButtonElement>('.settings-button')!);
    await act(() => vi.dynamicImportSettled());
    const settings = within(
      await screen.findByRole('dialog', { name: t('settings') }, { timeout: 5000 }),
    );
    const openTab = async (key: string) => {
      const name = t(key);
      fireEvent.click(settings.getByRole('tab', { name }));
      return settings.findByRole('tabpanel', { name });
    };
    const connection = await openTab('gameConnection');
    expect(connection.querySelector<HTMLInputElement>('#settings-log')?.readOnly).toBe(true);
    const general = await openTab('generalSettings');
    expect(
      general.querySelector<HTMLButtonElement>('#setting-autoQueryCurrentMatch')?.disabled,
    ).toBe(true);
    const accounts = await openTab('accounts');
    expect(accounts.querySelector<HTMLButtonElement>('#setting-multiAccountBond')?.disabled).toBe(
      false,
    );
    const recording = await openTab('recordingSettings');
    expect(within(recording).getByText(t('devModeHint.captured'))).toBeTruthy();
    expect(
      (within(recording).getByRole('button', { name: t('recordingTest') }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      calls.some(({ method }) => method === 'displays.thumbnail' || method === 'config.update'),
    ).toBe(false);
    await waitFor(() =>
      expect(completed.map((call) => call.method).sort()).toEqual(
        calls.map((call) => call.method).sort(),
      ),
    );
  }, 30000);

  it('renders real match statistics, titles, score labels, and evidence after an offline refresh', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network'));
    const { api, completed } = await setup();
    render(
      <AppProvider api={api}>
        <MatchDialog fid="9227650" />
      </AppProvider>,
    );
    await screen.findByRole('heading', { name: 'Dam' });
    expect(document.querySelector('.match-dialog .match-detail-navigation')).toBeNull();
    const refresh = screen.getByRole('button', { name: t('refresh') });
    expect(refresh.closest('[data-slot="dialog-header"]')).toBeTruthy();
    await waitFor(() => expect(document.querySelectorAll('.match-player-cell')).toHaveLength(10));
    const match = await api.invoke('matches.detail', { fid: '9227650', force: false });
    const awarded = match.players.find(
      (player) => match.titles?.[player.id]?.length && match.scoreLabels?.[player.id]?.length,
    )!;
    fireEvent.click(screen.getByRole('button', { name: awarded.name }));
    expect(
      document.querySelectorAll('[data-award-source="title"] .match-award-button').length,
    ).toBeGreaterThan(0);
    expect(
      document.querySelectorAll('[data-award-source="score"] .match-award-button').length,
    ).toBeGreaterThan(0);
    fireEvent.click(
      document.querySelector<HTMLButtonElement>('[data-award-source="title"] .match-award-button')!,
    );
    const details = await Promise.resolve(explanation());
    expect(details.querySelector('.match-award-evidence')?.textContent).toMatch(/\d/);
    expect(details.textContent).not.toContain(t('title.condition.evidence'));
    fireEvent.click(refresh);
    await waitFor(() =>
      expect(completed).toContainEqual({
        method: 'matches.detail',
        input: { fid: '9227650', force: true },
      }),
    );
    expect(document.querySelectorAll('.match-player-cell')).toHaveLength(10);
    expect(fetch).not.toHaveBeenCalled();
  }, 30000);

  it('automatically calculates the recorded player index and refreshes the profile offline', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network'));
    const { data } = await loadRealData(source);
    const id = data.activeAccountId!;
    const { api, calls, completed } = await setup();
    render(
      <AppProvider api={api}>
        <ProfileDialog id={id} name={id} />
      </AppProvider>,
    );
    const matchData = await screen.findByRole('table', { name: t('matchStatistics') });
    await waitFor(() => expect(within(matchData).getAllByRole('row')).toHaveLength(13), {
      timeout: 10000,
    });
    expect(within(matchData).getAllByRole('columnheader')).toHaveLength(9);
    expect(screen.queryByRole('tab', { name: new RegExp(t('recent')) })).toBeNull();
    expect(screen.getAllByText(t('latestKd'))).toHaveLength(1);
    const report = await api.invoke('players.report', { id });
    const ratingTrend = screen.getByRole('region', { name: t('ratingTrend') });
    expect(report.ratingTrend.length).toBeGreaterThan(0);
    expect(
      within(ratingTrend).getByText(
        translate('zh', 'ratingTrendRange', { count: report.ratingTrend.length }),
      ),
    ).toBeTruthy();
    expect(
      within(ratingTrend).getByText(t('ratingTrendLatest')).nextElementSibling?.textContent,
    ).toBe(formatMetric(report.ratingTrend.at(-1)!.ratingAfter, 1));
    const units = screen.getByRole('table', { name: t('units') });
    expect(report.favUnits.length).toBeGreaterThan(3);
    expect(within(units).getAllByRole('row').slice(1)).toHaveLength(report.favUnits.length);
    expect(units.closest('.profile-highlights')?.getAttribute('data-expanded')).toBe('false');
    fireEvent.click(
      screen.getByRole('button', {
        name: translate('zh', 'showAllUnits', { count: report.favUnits.length }),
      }),
    );
    const unitRows = within(units).getAllByRole('row').slice(1);
    expect(unitRows).toHaveLength(report.favUnits.length);
    expect(within(units).getByRole('columnheader', { name: t('deployments') })).toBeTruthy();
    for (const [index, unit] of report.favUnits.entries()) {
      const cells = within(unitRows[index]!).getAllByRole('cell');
      expect(cells[0]!.textContent).toContain(unit.name);
      expect(cells.slice(1).map((cell) => cell.textContent)).toEqual([
        formatMetric(unit.value, 0),
        formatMetric(unit.spawn, 0),
        formatMetric(unit.roi),
      ]);
    }
    const preferences = screen.getByRole('region', { name: t('preference') });
    expect(report.categories).toHaveLength(7);
    expect(within(preferences).getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(
      within(preferences).getByRole('button', {
        name: translate('zh', 'showAllCategories', { count: report.categories.length }),
      }),
    );
    expect(within(preferences).getAllByRole('listitem')).toHaveLength(7);
    for (const category of report.categories) {
      expect(
        within(preferences)
          .getByRole('progressbar', { name: t('cat.' + category.key) })
          .getAttribute('aria-valuenow'),
      ).toBe(String(category.pct));
      expect(within(preferences).getByText(formatMetric(category.totalCost, 0))).toBeTruthy();
    }
    expect(screen.queryByRole('button', { name: t('maggot') })).toBeNull();
    await waitFor(
      () => expect(completed.filter((call) => call.method === 'players.maggot')).toHaveLength(1),
      { timeout: 10000 },
    );
    const maggot = screen.getByRole('region', { name: t('maggot') });
    const index = maggot.querySelector('.maggot-score')?.textContent;
    expect(index).toBeTruthy();
    expect(index).not.toBe('—');
    const scope = translate('zh', 'maggotSample', { n: 12 });
    expect(within(maggot).queryByText(scope)).toBeNull();
    const sampleInfo = within(maggot).getByRole('button', { name: t('maggotSampleInfo') });
    fireEvent.click(sampleInfo);
    expect(explanation().textContent).toContain(scope);
    fireEvent.click(sampleInfo);
    await waitFor(() => expect(document.querySelector('[data-slot="popover-content"]')).toBeNull());
    expect(within(maggot).queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('refresh') }));
    await waitFor(() => {
      expect(completed).toContainEqual({ method: 'players.profile', input: { id, force: true } });
      expect(completed).toContainEqual({ method: 'players.report', input: { id, force: true } });
    });
    await waitFor(
      () => expect(completed.filter((call) => call.method === 'players.maggot')).toHaveLength(2),
      { timeout: 10000 },
    );
    expect(calls.filter((call) => call.method === 'players.maggot')).toHaveLength(2);
    expect(within(units).getAllByRole('row').slice(1)).toHaveLength(report.favUnits.length);
    expect(within(preferences).getAllByRole('listitem')).toHaveLength(report.categories.length);
    expect(maggot.querySelector('.maggot-score')?.textContent).toBe(index);
    expect(within(maggot).queryByRole('button', { name: '查看计算明细' })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  }, 30000);
});

function explanation() {
  return (
    document.querySelector<HTMLElement>('[data-slot="popover-content"]') ??
    screen.getByRole('tooltip')
  );
}
