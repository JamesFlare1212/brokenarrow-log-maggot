'@vitest-environment jsdom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PlayerProfile, RpcOutputs } from '@ba/contracts';
import { summarizeMaggot } from '@ba/shared';
import { capturedMatches, capturedProfiles, matchFixture, reportFixture } from '../fixtures/ui';
import { translate } from '@/hooks/useI18n';
import { ProfileDialog } from '@/features/players/ProfileDialog';
import { ReportMatchTable, ReportView } from '@/features/players/Reports';
import { deferred } from '../fixtures/deferred';
import { explanation } from '../fixtures/explanation';
import { localPlayer, nativeFixture, wrapper, bootstrapForApp } from './native';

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
        expect(screen.getByRole('tab', { name: /^相遇记录 ?0$/ })).toBeTruthy();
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
    const encountersTab = await screen.findByRole('tab', { name: /^相遇记录 ?3$/ });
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
    await user.click(screen.getByRole('tab', { name: /^地图表现 ?2$/ }));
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
