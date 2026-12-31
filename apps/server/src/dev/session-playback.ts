import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  assertBrowserFixtureRequest,
  BATRACE_ORIGIN,
  idleRecordingState,
  type AppEvent,
  type RpcInputs,
} from '@ba/contracts';
import type { Application } from '../app';
import type { Database } from '../storage/database';
import type { Platform } from '../ports';
import { gameOrigins, gameRoutes } from '../network/game-routes';
import { replayHttp } from './http-replay';
import { logGameVersion } from '../logs/parser';

type RecordedGame = { fid: string; parts: [string, string, string] };

export function playbackSamples(logs: { content: string }[], eligible: Set<string>) {
  const samples: RecordedGame[] = [];
  for (const { content } of logs) {
    if (!content.includes('Log: FID:')) continue;
    const login: string[] = [];
    let lobby: string[] = [],
      match: string[] = [],
      fid: string | undefined;
    for (const line of content.split('\n')) {
      if (!line || /^\[\d{4}-/.test(line)) continue;
      if (logGameVersion(line) || /^Log: (GetPersonaName|\[AUTH\])/.test(line)) login.push(line);
      if (/^Log: (?:\[LOBBY\] )?Enter to lobby/.test(line)) {
        lobby = [...login, line];
        match = [];
        fid = undefined;
        continue;
      }
      if (!lobby.length) continue;
      if (!match.length && !/^Log: (?:\[LOBBY\] )?Exit lobby/.test(line)) {
        lobby.push(line);
        continue;
      }
      if (/^Log: (?:\[NET_ROOM\] GameRoom exited|GameController dispose called)/.test(line)) {
        if (fid && eligible.has(fid))
          samples.push({ fid, parts: [lobby.join('\n'), match.join('\n'), line] });
        lobby = [];
        continue;
      }
      if (line.startsWith('Log: FID:')) fid = /^Log: FID:(\d+)/.exec(line)?.[1];
      match.push(line);
    }
  }
  return samples.reverse();
}

type Session = {
  directory: string;
  app: Application;
  file: string;
  step: number;
  game: RecordedGame;
  releaseAt: number;
};

export class SessionPlayback {
  private sessions = new Map<string, Session>();
  private changes = Promise.resolve();

  constructor(
    private root: string,
    private db: Database,
    private version: string,
    private create: (
      directory: string,
      platform: Platform,
      send: (event: AppEvent) => void,
    ) => Application,
    private broadcast: (event: AppEvent) => void,
  ) {}

  async command(input: RpcInputs['dev.playback']) {
    if (input.action === 'invoke') {
      const session = this.sessions.get(input.id);
      if (!session || input.method === 'dev.playback') throw new Error('Invalid playback request');
      const { method } = input;
      assertBrowserFixtureRequest(method, input.input);
      return session.app.invoke(method, input.input);
    }
    const task = this.changes.then(() =>
      this.change(input.id, input.action, input.action === 'start' ? input.fid : undefined),
    );
    this.changes = task.then(
      () => {},
      () => {},
    );
    return task;
  }
  private async change(id: string, action: 'start' | 'advance' | 'stop', preferred?: string) {
    if (action === 'stop') return this.stop(id);
    if (action === 'start') {
      if (this.sessions.has(id) || this.sessions.size >= 4)
        throw new Error('Playback already active');
      await this.start(id, preferred);
    }
    const session = this.sessions.get(id);
    if (!session || session.step >= session.game.parts.length)
      throw new Error('No more recorded events');
    const { app, file, game, step } = session;
    if (step === 2) session.releaseAt = Date.now() + 7000;
    try {
      await appendFile(file, game.parts[step]! + '\n');
      await app.watcher.poll();
      if (
        !app.watcher.status().error &&
        app.parser.snapshot().phase !== (step === 1 ? 'match' : 'lobby')
      )
        await app.watcher.poll();
      const status = app.watcher.status();
      if (status.error) throw new Error(status.error);
      session.step++;
      return { fid: game.fid, step: session.step };
    } catch (error) {
      await this.stop(id);
      throw error;
    }
  }

  private async start(id: string, preferred?: string) {
    const games = this.db.state<RecordedGame[]>('fixtureSessions', []);
    const game = games.find((g) => g.fid === preferred) ?? games[0];
    if (!game) throw new Error('No complete recorded lobby and match');
    const { fid } = game;
    const recorded = replayHttp(this.db);
    const delayed = new Set([
      ...[gameRoutes.fight(fid), gameRoutes.meta(fid), gameRoutes.replay(fid)].map(
        (route) => gameOrigins[route.service] + route.path,
      ),
      gameOrigins.batrace + '/api/match?matchid=' + fid,
      BATRACE_ORIGIN + '/match/' + fid,
    ]);
    const directory = await mkdtemp(join(this.root, 'play-'));
    const logDir = join(directory, 'GameLogs');
    const file = join(logDir, 'Gamelog__playback.log');
    const blocked = async (): Promise<never> => {
      throw new Error('Unavailable during offline playback');
    };
    try {
      await mkdir(logDir);
      await writeFile(file, '');
      const app = this.create(
        directory,
        {
          version: this.version,
          http: {
            offline: 'live-replay',
            fetch: async (input, init) => {
              const url = input instanceof Request ? input.url : String(input);
              if (Date.now() < (this.sessions.get(id)?.releaseAt ?? Infinity) && delayed.has(url))
                return new Response(null, { status: 404 });
              return recorded.fetch(input, init);
            },
          },
          detectLogDirectory: async () => logDir,
          selectDirectory: blocked,
          openPath: blocked,
          openExternal: blocked,
          notify: () => {},
          recordings: {
            status: idleRecordingState,
            start: blocked,
            stop: async () => {},
            abort: async () => {},
            displays: async () => [],
            thumbnail: async () => null,
            playback: blocked,
          },
        },
        (event) => this.broadcast({ ...event, playbackId: id }),
      );
      this.sessions.set(id, { app, directory, file, game, step: 0, releaseAt: Infinity });
      const config = this.db.config();
      app.db.updateConfig({
        lang: config.lang,
        theme: config.theme,
        themeMode: config.themeMode,
        lightTheme: config.lightTheme,
        darkTheme: config.darkTheme,
        glassOpacity: config.glassOpacity,
        logDir,
        decksDir: join(directory, 'Decks'),
        replaySaveDir: join(directory, 'Recordings'),
        replayEnabled: false,
        analyticsEnabled: false,
        analyticsChoiceSaved: true,
        autoQueryCurrentMatch: true,
        matchSyncEnabled: true,
        banPollEnabled: false,
      });
      await app.start();
      await app.watcher.poll();
    } catch (error) {
      if (this.sessions.has(id)) await this.stop(id);
      else await rm(directory, { recursive: true, force: true, maxRetries: 3 });
      throw error;
    }
  }
  private async stop(id: string) {
    const session = this.sessions.get(id);
    if (!session) return;
    this.sessions.delete(id);
    try {
      await session.app.stop();
    } finally {
      await rm(session.directory, { recursive: true, force: true, maxRetries: 3 });
    }
  }
  async close() {
    await this.changes;
    await Promise.all([...this.sessions.keys()].map((id) => this.stop(id)));
  }
}
