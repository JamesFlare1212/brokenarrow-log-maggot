'@vitest-environment jsdom';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PlayerProfile, RpcOutputs } from '@ba/contracts';
import { BATRACE_ORIGIN } from '@ba/contracts';
import { formatMetric, formatTime, summarizeMaggot } from '@ba/shared';
import { useApp } from '../apps/web/src/app/state';
import {
  capturedLocalMatch,
  capturedMatches,
  capturedProfiles,
  fixtureBootstrap,
  matchFixture,
  reportFixture,
} from './fixtures/ui';
import { translate } from '../apps/web/src/hooks/useI18n';
import { PlayersPanel } from '../apps/web/src/features/players/PlayersPanel';
import { ProfileDialog } from '../apps/web/src/features/players/ProfileDialog';
import { ReportMatchTable, ReportView } from '../apps/web/src/features/players/Reports';
import { ReplayDialog } from '../apps/web/src/features/replays/ReplayDialog';
import { RecordingSettings } from '../apps/web/src/features/replays/RecordingSettings';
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
import { explanation } from './fixtures/explanation';
import {
  localPlayer,
  secondPlayer,
  nativeFixture,
  wrapper,
  renderApp,
  bootstrapForApp,
  bannedPlayer,
} from './ui/native';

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
    await waitFor(() => expect(native.callsFor('players.maggot')).toHaveLength(1));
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
    await waitFor(() => expect(native.callsFor('players.maggot')).toHaveLength(2));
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
