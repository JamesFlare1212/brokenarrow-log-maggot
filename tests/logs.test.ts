import { appendFile, mkdtemp, open, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { blocksUpdateInstall, idleRecordingState } from '@ba/contracts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Database } from '../apps/server/src/storage/database';
import { LogParser, type LogEvent } from '../apps/server/src/logs/parser';
import { LogWatcher } from '../apps/server/src/logs/watcher';

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  return { ...fs, readdir: vi.fn(fs.readdir), open: vi.fn(fs.open) };
});

describe('log format and session regressions', () => {
  it.each([
    ['Log: BrokenArrow v.1.0.6.p', '1.0.6.p'],
    ['Log: BrokenArrow v.1.0.8.rc2', '1.0.8.rc2'],
    ['Version: 1.1.0.2.PTEStage3_12', '1.1.0.2.PTEStage3_12'],
    ['Version: 1.5.0.2', '1.5.0.2'],
    ['Version: 1.2.2.1.3.PTEVLD3', '1.2.2.1.3.PTEVLD3'],
  ])('keeps the game version within one file for %s', (header, version) => {
    const parser = new LogParser(() => {});
    const start = 'Log: Room entered - GameRoom, fight id: 123';
    parser.feed([header, 'Graphics Device Version: 3.4.5', start], true);
    expect(parser.snapshot().current?.clientVersion).toBe(version);
    parser.reset('next.log');
    parser.feed([start], true);
    expect(parser.snapshot().current?.clientVersion).toBeUndefined();
  });
  it.each([
    ['- Zombie Survival', 'pve'],
    ['- PvE (1-4p) Zombie invasion', 'pve'],
    ['- pVe cooperative defense', 'pve'],
    ['- PvP Zombie Survival', 'unknown'],
    ['- Coast_network', 'unknown'],
    ['- PvEvergreen', 'unknown'],
  ])('classifies scenario %s as %s without inventing an outcome', (scenario, mode) => {
    const events: LogEvent[] = [];
    const parser = new LogParser((event) => events.push(event));
    parser.feed([`Log: Start loading battle... map: Coast, scenario: ${scenario}`]);
    expect(events.find((event) => event.type === 'started')).toMatchObject({
      match: { mode, scenario, outcome: 'unknown', winnerTeamId: null },
    });
    parser.feed(['Log: GameController dispose called']);
    expect(events.find((event) => event.type === 'ended')).toMatchObject({
      match: { mode, outcome: 'unknown', eloBefore: null, eloAfter: null },
    });
  });

  it('classifies late PvE metadata during recovery and resets mode for the next match', () => {
    const parser = new LogParser(() => {});
    parser.feed(['Log: [NET_ROOM] GameRoom entered, fight id: 9483782'], true);
    const sessionId = parser.snapshot().current?.sessionId;
    parser.feed(
      ['Log: Start loading battle... map: Oil refinery, scenario: - PvE (1-4p) Zombie invasion'],
      true,
    );
    expect(parser.snapshot().current).toMatchObject({ fid: '9483782', sessionId, mode: 'pve' });
    parser.feed(['Log: Start loading battle... map: Coast, scenario: - Coast_network'], true);
    expect(parser.snapshot().current).toMatchObject({ mode: 'unknown' });
  });

  it('recognizes tagged lobby events, clears old members, and coalesces duplicate exits', () => {
    const events: LogEvent[] = [];
    const parser = new LogParser((event) => events.push(event));
    parser.feed([
      'Log: [LOBBY] Enter to lobby (id: 1776). Status Pending',
      'Log: Incoming client Friend:2 to lobby (id: 1776)',
    ]);
    expect(parser.snapshot()).toMatchObject({
      lobbyId: '1776',
      phase: 'lobby',
      lobbyPlayers: [{ id: '2' }],
    });
    parser.feed([
      'Log: [LOBBY] Exit lobby (id: 1776)',
      'Log: Exit lobby (id: 1776) and clear state.',
      'Log: [LOBBY] Exit lobby (id: 1776)',
    ]);
    expect(parser.snapshot()).toMatchObject({ lobbyId: '', phase: 'idle', lobbyPlayers: [] });
    expect(events.filter((e) => e.type === 'reset')).toHaveLength(2);
    parser.feed(['Log: [LOBBY] Enter to lobby (id: 42). Status Pending']);
    expect(parser.snapshot()).toMatchObject({ lobbyId: '42', lobbyPlayers: [] });
  });
  it('reads both roster formats, Unicode names, empty names, and updated teams', () => {
    const parser = new LogParser(() => {});
    parser.feed([
      'Log: GetPersonaName Player',
      'Log: Start loading battle... map: Dam, scenario: Test',
      'Log: Player list:',
      'ID: 1 Name: PlayerTeam: Alpha',
      'ID: 2 Name: 中文, Name: otherTeam: Bravo',
      'ID: 3, Name: , Team: Spectators',
    ]);
    expect(parser.snapshot().current?.players).toEqual([
      expect.objectContaining({ id: '1', name: 'Player', teamId: 0 }),
      expect.objectContaining({ id: '2', name: '中文, Name: other', teamId: 1 }),
      expect.objectContaining({ id: '3', name: '', teamId: 100 }),
    ]);
    expect(parser.snapshot().localPlayerId).toBe('1');
    parser.feed(['Log: Player list:', 'ID: 1, Name: Player, Team: Bravo']);
    expect(parser.snapshot().current?.players[0]?.teamId).toBe(1);
  });
  it('uses real timestamps during recovery while keeping historical effects suppressed', () => {
    const events: LogEvent[] = [];
    const parser = new LogParser((event) => events.push(event));
    parser.feed(
      ['[2026-10-13 23:05:30.118]', 'Log: Start loading battle... map: Dam, scenario: Test'],
      true,
    );
    expect(parser.isRecoveredMatch()).toBe(true);
    parser.feed(['[2026-10-13 23:22:01.248]', 'Log: GameController dispose called'], true);
    expect(events.find((e) => e.type === 'ended')).toMatchObject({
      recovering: true,
      match: {
        startedAt: new Date(2026, 9, 13, 23, 5, 30, 118).getTime(),
        endedAt: new Date(2026, 9, 13, 23, 22, 1, 248).getTime(),
        durationSec: 991,
        durationSource: 'estimated',
      },
    });
  });
  it('gives no-FID sessions stable identities across resets, restarts, and batch sizes', () => {
    const lines = [
      '[2026-07-21 01:48:00.000]',
      'Log: GetPersonaName Player',
      'Log: Start loading battle... map: Dam, scenario: Test',
      'Log: Player list:',
      'ID: 1, Name: Player, Team: Alpha',
      '[2026-07-21 02:00:00.000]',
      'Log: GameController dispose called',
    ];
    const db = new Database(':memory:');
    try {
      const parser = new LogParser((event) => {
        if (event.type === 'ended') db.saveMatch(event.match, false);
      });
      parser.reset('game.log');
      parser.feed(lines, true);
      const id = db.matches()[0]?.id;
      parser.reset('game.log');
      for (const line of lines) parser.feed([line], true);
      expect(db.matches()).toHaveLength(1);
      expect(db.matches()[0]?.id).toBe(id);
      const second = new LogParser(() => {});
      second.reset('game.log');
      second.feed(lines.slice(0, 3), true);
      expect(second.snapshot().current?.id).toBe(id);
      second.reset('different.log');
      second.feed(lines.slice(0, 3), true);
      expect(second.snapshot().current?.id).not.toBe(id);
    } finally {
      db.close();
    }
  });
  it('merges a fallback room entry with later map metadata and preserves its fight ID', () => {
    const events: LogEvent[] = [];
    const parser = new LogParser((event) => events.push(event));
    parser.feed(['Log: [NET_ROOM] GameRoom entered, fight id: 123']);
    const sessionId = parser.snapshot().current?.sessionId;
    parser.feed(['Log: Start loading battle... map: Dam, scenario: Test']);
    expect(parser.snapshot().current).toMatchObject({ fid: '123', map: 'Dam', sessionId });
    expect(events.filter((e) => e.type === 'started')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'ended')).toHaveLength(0);
  });
  it('ends old-format matches on a return to the hangar and on game exit', () => {
    const events: LogEvent[] = [];
    const parser = new LogParser((event) => events.push(event));
    parser.feed(['Log: Room entered - GameRoom', 'Log: LoadSceneAsync: Hangar_Scene ']);
    expect(parser.snapshot().current).toBeNull();
    parser.feed(['Log: Room entered - GameRoom', 'Log: Exit button pressed, exiting the game...']);
    expect(events.filter((e) => e.type === 'ended')).toHaveLength(2);
  });
  it('assigns unlabelled late duration to the pending ended match instead of the new match', () => {
    const events: LogEvent[] = [];
    const parser = new LogParser((event) => events.push(event));
    parser.feed(
      [
        'Log: Start loading battle... map: Dam, scenario: First',
        'Log: FID:1',
        'Log: GameController dispose called',
        'Log: Start loading battle... map: Coast, scenario: Second',
        'Log: FID:2',
        'Log: [NET_ROOM] Connection closed. Info LiveTime: 900 sec',
      ],
      true,
    );
    expect(parser.snapshot().current).toMatchObject({ fid: '2', durationSec: null });
    expect(events.find((e) => e.type === 'metadata')).toMatchObject({
      match: { fid: '1', durationSec: 900 },
    });
  });
  it('uses connection identity when two matches have pending network durations', () => {
    const events: LogEvent[] = [];
    const parser = new LogParser((event) => events.push(event));
    parser.feed(
      [
        'Log: [NET_ROOM] Network lifecycle | Stage=Game | Action=Entered | ServerIp=127.0.0.1 | ServerPort=1 | FightId=1',
        'Log: Start loading battle... map: Dam, scenario: First',
        'Log: FID:1',
        'Log: GameController dispose called',
        'Log: [NET_ROOM] Network lifecycle | Stage=Game | Action=Entered | ServerIp=127.0.0.2 | ServerPort=2 | FightId=2',
        'Log: Start loading battle... map: Coast, scenario: Second',
        'Log: FID:2',
        'Log: GameController dispose called',
        'Log: [NET_ROOM] Connection closed. Server 127.0.0.1:1, LiveTime: 900 sec',
      ],
      true,
    );
    expect(events.find((e) => e.type === 'metadata')).toMatchObject({
      match: { fid: '1', durationSec: 900 },
    });
  });
  it('matches proxy connection addresses rather than the logical game server', () => {
    const events: LogEvent[] = [];
    const parser = new LogParser((event) => events.push(event));
    parser.feed(
      [
        'Log: [NET_ROOM] Network lifecycle | Stage=Game | Action=Entered | ServerIp=127.0.0.1 | ServerPort=1 | ConnectionIp=127.0.0.2 | ConnectionPort=2 | FightId=1',
        'Log: Start loading battle... map: Dam, scenario: Test',
        'Log: FID:1',
        'Log: GameController dispose called',
        'Log: [NET_ROOM] Connection closed. Server 127.0.0.2:2, LiveTime: 900 sec',
      ],
      true,
    );
    expect(events.find((e) => e.type === 'metadata')).toMatchObject({
      match: { fid: '1', durationSec: 900 },
    });
  });
});

describe('incremental log boundaries', () => {
  it('opens a log only for new bytes and publishes only watcher transitions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ba-idle-poll-'));
    const changed = vi.fn();
    const watcher = new LogWatcher(new LogParser(() => {}), changed);
    const opens = vi.mocked(open).mockClear();
    const file = join(dir, 'first.log'),
      replacement = join(dir, 'Gamelog__next.log');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      watcher.start(dir);
      await watcher.poll();
      await watcher.poll();
      expect(changed).toHaveBeenCalledTimes(1);
      await writeFile(file, 'line\n');
      await watcher.poll();
      expect(changed.mock.calls.slice(1).map(([s]) => s.recovering)).toEqual([true, false]);
      changed.mockClear();
      expect(opens).toHaveBeenCalledTimes(1);
      await watcher.poll();
      await watcher.poll();
      expect(changed).not.toHaveBeenCalled();
      expect(opens).toHaveBeenCalledTimes(1);
      const old = new Date(Date.now() - 300_000);
      await utimes(file, old, old);
      await watcher.poll();
      expect(changed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ live: false }));
      expect(opens).toHaveBeenCalledTimes(1);
      await writeFile(replacement, '');
      await watcher.poll();
      expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ file: replacement }));
      expect(opens).toHaveBeenCalledTimes(1);
      await appendFile(replacement, 'new\n');
      await watcher.poll();
      expect(opens).toHaveBeenCalledTimes(2);
      await rm(replacement);
      await rm(file);
      await watcher.poll();
      expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ file: null }));
      changed.mockClear();
      await watcher.poll();
      expect(changed).not.toHaveBeenCalled();
    } finally {
      watcher.stop();
      vi.useRealTimers();
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('exempts only an unchanged, day-old recovered match from the update lock', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ba-stale-update-'));
    const path = join(directory, 'Gamelog__interrupted.log');
    const parser = new LogParser(() => {});
    const watcher = new LogWatcher(parser, () => {});
    const blocked = () => blocksUpdateInstall(parser.snapshot(), watcher.status());
    const start = 'Log: Start loading battle... map: Dam, scenario: Test\n';
    const old = new Date(Date.now() - 3 * 86400_000);
    try {
      await writeFile(path, start);
      await utimes(path, old, old);
      watcher.start(directory);
      await watcher.poll();
      const session = parser.snapshot(),
        status = watcher.status();
      expect(session.current?.endedAt).toBeNull();
      expect(status.staleRecoveredSessionId).toBe(session.current!.sessionId);
      expect(blocked()).toBe(false);
      for (const phase of ['starting', 'recording', 'stopping'] as const)
        expect(blocksUpdateInstall(session, status, { ...idleRecordingState(), phase })).toBe(true);
      expect(blocksUpdateInstall(session, { ...status, recovering: true })).toBe(true);
      await watcher.poll();
      expect(blocked()).toBe(false);
      await appendFile(path, 'Log: FID:22\n');
      await watcher.poll();
      expect(parser.snapshot().current?.sessionId).toBe(session.current!.sessionId);
      expect(blocked()).toBe(true);
      await utimes(path, old, old);
      await watcher.poll();
      expect(watcher.status().live).toBe(false);
      expect(blocked()).toBe(true);
      await appendFile(path, 'Log: GameController dispose called\n');
      await watcher.poll();
      expect(blocked()).toBe(false);
      await appendFile(path, start);
      await watcher.poll();
      expect(blocked()).toBe(true);
      const quiet = new Date(Date.now() - 5 * 60_000);
      await utimes(path, quiet, quiet);
      watcher.start(directory);
      await watcher.poll();
      expect(watcher.status().live).toBe(false);
      expect(blocked()).toBe(true);
    } finally {
      watcher.stop();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('keeps a partial historical start historical and reads the following start as live', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ba-logs-'));
    const path = join(directory, 'Gamelog__test.log');
    const events: LogEvent[] = [];
    let recovered = false;
    const parser = new LogParser((event) => {
      events.push(event);
      if (event.type === 'session' && !event.session.recovering && event.session.localName)
        recovered = true;
    });
    const watcher = new LogWatcher(parser, () => {});
    try {
      await writeFile(
        path,
        'Log: GetPersonaName Player\nLog: Start loading battle... map: Dam, scenario: Old',
      );
      watcher.start(directory);
      await watcher.poll();
      expect(recovered).toBe(true);
      await appendFile(
        path,
        '\nLog: GameController dispose called\nLog: Start loading battle... map: Coast, scenario: New\n',
      );
      await watcher.poll();
      expect(events.flatMap((e) => (e.type === 'started' ? [e.recovering] : []))).toEqual([
        true,
        false,
      ]);
    } finally {
      watcher.stop();
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('preserves Unicode split across the 64 KiB read boundary and keeps identities on restart', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ba-logs-'));
    const path = join(directory, 'Gamelog__test.log');
    let sawRoster!: () => void;
    const firstRoster = new Promise<void>((resolve) => (sawRoster = resolve));
    const parser = new LogParser((event) => {
      if (event.type === 'session' && event.session.current?.players.length) sawRoster();
    });
    const watcher = new LogWatcher(parser, () => {});
    const scans = vi.mocked(readdir).mockClear();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let reading: Promise<void> | undefined;
    try {
      const prefix =
        'Log: GetPersonaName 测试\nLog: Start loading battle... map: Dam, scenario: Test\nLog: Player list:\n';
      const row = 'ID: 1, Name: 测试, Team: Alpha\n';
      const padding =
        'x'.repeat(65535 - Buffer.byteLength(prefix) - Buffer.byteLength('ID: 1, Name: ') - 1) +
        '\n';
      await writeFile(path, prefix + padding + row);
      watcher.start(directory);
      reading = watcher.poll();
      await firstRoster;
      expect(parser.snapshot().current?.players[0]?.name).toBe('测试');
      const id = parser.snapshot().current?.id;
      watcher.start(join(directory, 'superseded'));
      watcher.start(directory);
      expect(scans).toHaveBeenCalledTimes(1);
      await reading;
      expect(scans.mock.calls.map(([dir]) => dir)).toEqual([directory, directory]);
      expect(parser.snapshot().current?.players[0]?.name).toBe('测试');
      expect(parser.snapshot().current?.id).toBe(id);
    } finally {
      watcher.stop();
      vi.useRealTimers();
      await reading;
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('cancels a pending restart when stopped during a directory read', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ba-logs-'));
    const watcher = new LogWatcher(new LogParser(() => {}), () => {});
    const scans = vi.mocked(readdir).mockClear();
    try {
      watcher.start(directory);
      const reading = watcher.poll();
      watcher.start(directory);
      watcher.stop();
      await reading;
      expect(scans).toHaveBeenCalledTimes(1);
      expect(watcher.status()).toMatchObject({ listening: false, file: null });
    } finally {
      watcher.stop();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
