'@vitest-environment jsdom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { RecordingState, RpcInputs, RpcOutputs } from '@ba/contracts';
import { formatMetric, summarizeMaggot } from '@ba/shared';
import { App } from '@/app/App';
import { AppProvider } from '@/app/state';
import { capturedMatches, fixtureBootstrap, matchFixture, reportFixture } from '../fixtures/ui';
import { translate } from '@/hooks/useI18n';
import { SessionPanel } from '@/features/session/SessionPanel';
import { PlayersPanel } from '@/features/players/PlayersPanel';
import { ReplaysPanel } from '@/features/replays/ReplaysPanel';
import { Dashboard } from '@/features/overview/Dashboard';
import { deferred } from '../fixtures/deferred';
import { localPlayer, secondPlayer, nativeFixture, wrapper, bootstrapForApp } from './native';

describe('user interaction regressions', () => {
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
    await waitFor(() => expect(native.callsFor('players.maggot')).toHaveLength(1));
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
    expect(native.callsFor('players.maggot')).toHaveLength(1);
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
    await waitFor(() => expect(native.callsFor('players.maggot')).toHaveLength(2));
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
    expect(native.callsFor('players.maggot')).toHaveLength(2);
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
