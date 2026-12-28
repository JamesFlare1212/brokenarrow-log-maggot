import { join, resolve } from 'node:path';
import { stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type {
  AppEvent,
  Ban,
  Bootstrap,
  DeckSwitchAlert,
  Match,
  MigrationStatus,
  RpcMethod,
  RpcInputs,
  RpcOutputs,
  Session,
} from '@ba/contracts';
import {
  rpcSchemas,
  idleRecordingState,
  isRecordingActive,
  isRecordingRetired,
  initialUpdateState,
  UPDATE_RELEASES_URL,
  hasAnalyticsChoice,
} from '@ba/contracts';
import { array, object, text, number, errorMessage, MAP_NAMES } from '@ba/shared';
import { Database } from './storage/database';
import { migrateLegacy } from './storage/migrate';
import { BatraceClient, OfflineCacheMiss } from './network/client';
import { replayHttp } from './dev/http-replay';
import { SessionPlayback } from './dev/session-playback';
import { GameApi, searchEntry, mapLimited } from './network/game-api';
import { PendingReports } from './players/pending-reports';
import { gameStatistics } from './network/statistics';
import { StatusService } from './network/status';
import { Analyzer } from './players/analyzer';
import { searchPlayers } from './players/search';
import { TrackerService } from './players/tracker';
import { LogParser, type LogEvent } from './logs/parser';
import { LogWatcher } from './logs/watcher';
import { LogArchive } from './logs/archive';
import { DeckService } from './decks/service';
import { ReplayFiles } from './replays/files';
import { projectConfig } from './config';
import type { Platform } from './ports';
import { AnalyticsService, type AppVersionMarker, type ErrorSource } from './analytics';
import { appVersionMarkerSchema } from './aptabase';
type EventInput = AppEvent extends infer E
  ? E extends AppEvent
    ? Omit<E, 'revision'>
    : never
  : never;
type Handlers = {
  [K in RpcMethod]: (input: RpcInputs[K]) => RpcOutputs[K] | Promise<RpcOutputs[K]>;
};
export class Application {
  readonly db: Database;
  readonly files: ReplayFiles;
  readonly parser: LogParser;
  readonly watcher: LogWatcher;
  private archive: LogArchive;
  readonly client: BatraceClient;
  private game: GameApi;
  private analyzer: Analyzer;
  private tracker: TrackerService;
  private pendingReports?: PendingReports;
  private playback?: SessionPlayback;
  private decks: DeckService;
  private statuses: StatusService;
  private revision = 0;
  private queryIds = new Map<string, string>();
  private timers: Array<ReturnType<typeof setInterval>> = [];
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private syncPending = false;
  private banPending: Promise<Ban[]> | null = null;
  private autoKey = '';
  private restoredSession = '';
  private disposed = false;
  private closing = false;
  private stopTask: Promise<void> | null = null;
  private tasks = new Set<Promise<unknown>>();
  private lifetime = new AbortController();
  private deckAlert: DeckSwitchAlert | null = null;
  private migration: MigrationStatus = {
    completed: false,
    imported: {},
    warnings: [],
    backupDir: null,
  };
  private handlers: Handlers;
  private analytics: AnalyticsService;
  private analyticsRecordingActive = false;
  private replayMove: Promise<RpcOutputs['replays.move']> | null = null;
  private recordingTransitions = 0;
  private recordingGeneration = 0;
  constructor(
    private dir: string,
    private platform: Platform,
    private broadcast: (event: AppEvent) => void,
    private network = true,
  ) {
    this.db = new Database(join(dir, 'assistant.sqlite'));
    this.analytics = new AnalyticsService({
      allowed: !!platform.analytics?.enabled && network && !platform.http.offline,
      fetch: platform.http.fetch,
      version: platform.version,
      distribution: platform.analytics?.distribution ?? 'installed',
      pendingUpdates: {
        load: () => this.db.state('analytics:pendingUpdate', null),
        save: (value) => {
          if (!this.disposed) this.db.setState('analytics:pendingUpdate', value);
        },
      },
      sampleRuntime: platform.analytics?.sampleRuntime,
    });
    this.files = new ReplayFiles(this.db, dir, () => this.requireRecordings());
    const transport =
      platform.http.offline === 'fixture-cache' &&
      this.db.state<number>('fixtureHttpVersion', 0) === 1
        ? replayHttp(this.db)
        : platform.http;
    const http = {
      ...transport,
      fetch: ((input, options = {}) =>
        transport.fetch(input, {
          ...options,
          signal: AbortSignal.any([
            this.lifetime.signal,
            ...(options.signal ? [options.signal] : []),
          ]),
        })) as typeof fetch,
    };
    this.client = new BatraceClient(this.db, http, platform.version);
    this.game = new GameApi(this.client);
    this.analyzer = new Analyzer(this.client, this.db);
    this.tracker = new TrackerService(
      this.db,
      this.client,
      this.analyzer,
      platform.gameReplayDirectory,
    );
    if ((network || this.client.replaying) && !this.client.offline) {
      this.pendingReports = new PendingReports(
        this.db,
        this.tracker,
        (task) => this.fire(task),
        () => this.event({ type: 'matches' }),
      );
    }
    this.decks = new DeckService(this.db);
    this.statuses = new StatusService(this.db, this.client, !this.client.offline, (health) =>
      this.event({ type: 'health', health }),
    );
    this.parser = new LogParser((event) => this.onLog(event));
    this.watcher = new LogWatcher(this.parser, (watcher) =>
      this.event({ type: 'watcher', watcher }),
    );
    this.archive = new LogArchive(this.db, () => this.event({ type: 'matches' }));
    this.handlers = {
      'diagnostics.report': (input) => {
        if (input.type === 'feature') this.analytics.feature(input.feature);
        else if (input.type === 'error')
          this.analytics.error(input.source, { name: input.errorType }, undefined, input.frames);
        else if (input.type === 'long_tasks') this.analytics.longTasks(input);
        else this.analytics.performance(input.metric, input.durationMs);
        return null;
      },
      'updates.check': () => platform.updates?.check() ?? initialUpdateState(platform.version),
      'updates.download': () => {
        if (!platform.updates) throw new Error('Updates unavailable');
        return platform.updates.download();
      },
      'updates.install': () => {
        if (!platform.updates) throw new Error('Updates unavailable');
        return platform.updates.install();
      },
      'updates.openDownload': async () => {
        await platform.openExternal(UPDATE_RELEASES_URL);
        return null;
      },
      'app.bootstrap': () => this.snapshot(),
      'dev.playback': (input) => {
        if (!this.client.fixtureCache || !this.client.replaying || this.network)
          throw new Error('Session playback requires an isolated development profile');
        this.playback ??= new SessionPlayback(
          this.dir,
          this.db,
          this.platform.version,
          (directory, platform, send) => new Application(directory, platform, send, false),
          this.broadcast,
        );
        return this.playback.command(input);
      },
      'cache.stats': () => this.db.cacheStats(),
      'cache.clear': ({ mode }) => this.db.clearCache(mode),
      'config.update': async (patch) => {
        if (
          patch.logDir &&
          !(await stat(patch.logDir)
            .then((s) => s.isDirectory())
            .catch(() => false))
        )
          throw new Error('GameLogs directory does not exist');
        if (
          patch.decksDir &&
          !(await stat(patch.decksDir)
            .then((s) => s.isDirectory())
            .catch(() => false))
        )
          throw new Error('Decks directory does not exist');
        const recordings = this.recordings;
        if (!recordings) {
          patch = Object.fromEntries(
            Object.entries(patch).filter(([key]) => !key.startsWith('replay')),
          );
          patch.replayEnabled = false;
        }
        const before = this.db.config();
        if (patch.replaySaveDir !== undefined && patch.replaySaveDir !== before.replaySaveDir)
          this.requireAvailableRecordingFolder();
        const next = this.db.updateConfig({
          ...patch,
          ...(typeof patch.analyticsEnabled === 'boolean'
            ? {
                analyticsChoiceSaved: true,
              }
            : {}),
        });
        this.analytics.configure(next.analyticsEnabled && hasAnalyticsChoice(next), next.lang);
        if (platform.updates) this.analytics.observeUpdate(platform.updates.status());
        this.event({ type: 'config', config: next });
        if (next.matchSyncEnabled !== before.matchSyncEnabled) this.pendingReports?.refresh();
        if (before.logDir !== next.logDir) {
          this.archive.cancel();
          this.watcher.start(next.logDir);
          this.scanArchive(next.logDir);
        }
        if (before.replayEnabled && !next.replayEnabled)
          await this.changeRecording((r) => r.stop(this.parser.snapshot().current || undefined));
        if (!before.replayEnabled && next.replayEnabled) {
          const session = this.parser.snapshot();
          if (session.current && !session.recovering && this.watcher.status().live)
            await this.startRecording(session.current);
        }
        return next;
      },
      'directory.select': async ({ kind }) => {
        if (kind !== 'replays') return platform.selectDirectory(kind);
        this.requireAvailableRecordingFolder();
        const generation = this.recordingGeneration;
        const original = this.files.dir();
        const dir = await platform.selectDirectory(kind);
        return generation === this.recordingGeneration &&
          original === this.files.dir() &&
          !this.replayMove &&
          !isRecordingActive(this.requireRecordings().status().phase)
          ? dir
          : null;
      },
      'directory.detect': () => platform.detectLogDirectory(),
      'players.statistics': ({ force }) => gameStatistics(this.game, force),
      'players.search': async ({ query }) => {
        const official = await this.game.lookup(query);
        if (official) return { players: [searchEntry(official.value)], source: official.source };
        try {
          const r = await this.client.get(
            `/api/players/search?q=${encodeURIComponent(query)}&limit=20`,
            `search:${query}:20`,
            projectConfig.cache.ttlMs.search,
            { allowStale: true },
          );
          return { players: searchPlayers(r.value), source: r.source };
        } catch {
          return {
            players: this.db.localSearch(query, this.client.offline),
            source: 'local' as const,
          };
        }
      },
      'players.report': ({ id, force }) => this.analyzer.report(id, force),
      'players.maggot': ({ id, requestId }) =>
        this.analyzer.maggot(id, (done, scanned) =>
          this.event({ type: 'maggot', requestId, id, done, scanned, total: 12 }),
        ),
      'players.profile': ({ id, force }) => this.tracker.profile(id, force),
      'session.query': (input) => this.query(input),
      'matches.list': ({ accountId }) => this.tracker.list(accountId),
      'matches.local': ({ id }) => this.tracker.localDetail(id),
      'matches.timeline': ({ fid, force, includeStream }) =>
        this.tracker.timeline(fid, force, includeStream),
      'matches.supply': ({ fid, force }) => this.tracker.supply(fid, force),
      'matches.scan': async () => {
        await this.archive.scan(this.db.config().logDir);
        return null;
      },
      'matches.detail': async ({ fid, force }) => {
        if (!force && this.pendingReports?.has(fid)) return this.tracker.localDetail(fid);
        const match = await this.tracker.detail(fid, force, 'open');
        this.event({ type: 'matches' });
        return match;
      },
      'matches.add': async ({ fid }) => {
        const match = await this.tracker.detail(fid, true, 'restore');
        this.event({ type: 'matches' });
        return match;
      },
      'matches.delete': ({ id }) => {
        const removed = this.db.deleteMatch(id);
        this.event({ type: 'matches' });
        return { removed };
      },
      'bans.list': ({ metOnly }) => this.db.bans(metOnly),
      'bans.sync': () => this.syncBans(),
      'bans.traces': (input) => this.tracker.traces.query(input),
      'accounts.list': () => this.db.accounts(),
      'accounts.delete': ({ id }) => {
        const result = this.db.deleteAccount(id);
        this.event({ type: 'matches' });
        return result;
      },
      'decks.list': () => this.decks.list(),
      'decks.backup': (input) => this.decks.backup(input.names, input.packageName),
      'decks.deploy': async ({ name }) => {
        const result = await this.decks.deploy(name);
        this.event({ type: 'decks', alert: this.deckAlert });
        return result;
      },
      'decks.delete': (input) => this.decks.remove(input.kind, input.names),
      'decks.open': async ({ kind }) => {
        const p = await this.decks.paths();
        if (!p.found) throw new Error('Deck directory not found');
        await platform.openPath(kind === 'decks' ? p.decks : p.backups);
        return null;
      },
      'decks.switch': async ({ action, packageRevision }) => {
        const alert = this.deckAlert;
        if (!alert || !packageRevision || alert.packageRevision !== packageRevision) {
          if (action === 'restore')
            throw new Error('Deck backup changed; reopen the account-switch reminder');
          return null;
        }
        await this.decks.switchAction(action, packageRevision);
        if (this.deckAlert === alert) this.deckAlert = null;
        this.event({ type: 'decks', alert: this.deckAlert });
        return null;
      },
      'replays.list': () => this.files.list(),
      'replays.directory': async () => ({
        dir: this.files.dir(),
        count: (await this.files.list()).length,
      }),
      'replays.delete': async ({ name }) => {
        const result = await this.files.remove(name);
        this.event({ type: 'replays' });
        return result;
      },
      'replays.clean': async ({ days }) => {
        const result = await this.files.clean(days);
        this.event({ type: 'replays' });
        return result;
      },
      'replays.open': async () => {
        await platform.openPath(this.files.dir());
        return null;
      },
      'replays.play': async ({ name }) => ({
        url: await this.requireRecordings().playback(await this.files.path(name)),
      }),
      'replays.move': ({ from, to }) => this.moveReplays(from, to),
      'replays.test': async () => {
        this.requireAvailableRecordingFolder();
        await this.startRecording(this.parser.snapshot().current || this.blankTestMatch(), true);
        return null;
      },
      'displays.list': () => this.requireRecordings().displays(),
      'displays.thumbnail': ({ id }) => this.requireRecordings().thumbnail(id),
      'api.health': ({ force }) => (force ? this.probeHealth(true) : this.statuses.health()),
      'external.open': async ({ url }) => {
        await platform.openExternal(url);
        return null;
      },
    };
  }
  private get recordings() {
    return isRecordingRetired(this.platform.version) ? undefined : this.platform.recordings;
  }
  private requireRecordings() {
    const recordings = this.recordings;
    if (!recordings) throw new Error('Recording is retired');
    return recordings;
  }
  private requireIdleRecording(): void {
    const recorder = this.requireRecordings();
    if (this.recordingTransitions || isRecordingActive(recorder.status().phase))
      throw new Error('A recording is already active; wait until it finishes saving');
  }
  private requireAvailableRecordingFolder(): void {
    this.requireIdleRecording();
    if (this.replayMove) throw new Error('Wait for the recording folder move to finish');
  }
  private async moveReplays(from: string, to: string) {
    this.requireIdleRecording();
    const move = async () => {
      if (resolve(from) !== resolve(this.files.dir()))
        throw new Error('Recording source directory changed; reopen settings');
      const result = await this.files.move(from, to);
      if (!result.failed.length) {
        const config = this.db.updateConfig({ replaySaveDir: to });
        this.event({ type: 'config', config });
      }
      this.event({ type: 'replays' });
      return result;
    };
    const task = this.replayMove ? this.replayMove.then(move, move) : move();
    this.replayMove = task;
    try {
      return await task;
    } finally {
      if (this.replayMove === task) this.replayMove = null;
    }
  }
  private async changeRecording(
    run: (recorder: NonNullable<Platform['recordings']>) => Promise<void>,
  ) {
    const recorder = this.recordings;
    if (!recorder) return;
    const generation = ++this.recordingGeneration;
    while (this.replayMove) {
      await this.replayMove.catch(() => {});
      if (generation !== this.recordingGeneration) return;
    }
    this.recordingTransitions++;
    try {
      await run(recorder);
    } finally {
      this.recordingTransitions--;
    }
  }
  private startRecording(match: Match, test = false) {
    return this.changeRecording(async (recorder) => {
      if (!this.closing) await recorder.start(match, this.db.config(), test);
    });
  }
  private blankTestMatch(): Match {
    return {
      id: 'test:' + randomUUID(),
      fid: null,
      sessionId: randomUUID(),
      mapId: null,
      map: 'Recording test',
      scenario: '',
      startedAt: Date.now(),
      endedAt: null,
      durationSec: null,
      durationSource: null,
      localDeck: '',
      points: null,
      players: [],
      mode: 'unknown',
      winnerTeamId: null,
      localPlayerId: null,
      localPersona: '',
      outcome: 'unknown',
      eloBefore: null,
      eloAfter: null,
      restarted: false,
      source: 'log',
      updatedAt: Date.now(),
    };
  }
  event(event: EventInput, cause?: unknown): void {
    if (!this.disposed && !this.closing) {
      if (event.type === 'matches') this.pendingReports?.refresh();
      if (event.type === 'recording') {
        const active = event.recording.phase === 'recording';
        if (active !== this.analyticsRecordingActive)
          this.analytics.feature('replays', active ? 'start' : 'stop');
        this.analyticsRecordingActive = active;
      }
      if (event.type === 'updates') this.analytics.observeUpdate(event.updates);
      if (event.type === 'error') this.analytics.error('background', cause ?? new Error());
      if (event.type === 'watcher' && event.watcher.error)
        this.analytics.error('watcher', new Error());
      if (event.type === 'recording' && event.recording.error)
        this.analytics.error('recording', new Error());
    }
    if (!this.disposed && !this.closing)
      this.broadcast({ ...event, revision: ++this.revision } as AppEvent);
  }
  reportError(source: ErrorSource, error: unknown): void {
    try {
      if (source === 'startup' && !this.disposed && !this.closing) {
        const config = this.db.config();
        this.analytics.configure(
          config.analyticsEnabled && hasAnalyticsChoice(config),
          config.lang,
        );
      }
      this.analytics.error(source, error);
    } catch {}
  }
  sampleResources(): void {
    this.analytics.sampleResources();
  }
  private fire(task: Promise<unknown>): void {
    this.tasks.add(task);
    void task.then(
      () => this.tasks.delete(task),
      () => this.tasks.delete(task),
    );
  }
  snapshot(): Bootstrap {
    const session = this.parser.snapshot();
    const config = this.db.config();
    const recordings = this.recordings;
    if (!recordings) config.replayEnabled = false;
    return {
      updates: this.platform.updates?.status() ?? initialUpdateState(this.platform.version),
      revision: this.revision,
      config,
      session,
      activeAccountId:
        session.localPlayerId ?? this.db.state<string | null>('activeAccountId', null),
      watcher: this.watcher.status(),
      recording: recordings?.status() ?? idleRecordingState(),
      health: this.statuses.health(),
      version: { current: this.platform.version },
      migration: this.migration,
      deckAlert: this.deckAlert,
    };
  }
  async invoke<K extends RpcMethod>(method: K, input: unknown): Promise<RpcOutputs[K]> {
    if (this.disposed || this.closing) throw new Error('Application closed');
    const parsed = rpcSchemas[method].parse(input) as RpcInputs[K],
      handler = this.handlers[method] as (
        input: RpcInputs[K],
      ) => RpcOutputs[K] | Promise<RpcOutputs[K]>;
    const completed = this.analytics.beginOperation(method);
    const task = Promise.resolve().then(() => handler(parsed));
    this.tasks.add(task);
    void task.then(
      (result) => {
        this.tasks.delete(task);
        const failedUpdate =
          method.startsWith('updates.') &&
          result &&
          typeof result === 'object' &&
          'error' in result &&
          !!result.error;
        completed(!failedUpdate);
      },
      (error) => {
        this.tasks.delete(task);
        completed(false, error);
      },
    );
    return task;
  }
  async start(): Promise<void> {
    const startedAt = performance.now();
    this.migration = await migrateLegacy(this.db, this.dir);
    if (this.platform.analytics?.enabled && this.network && !this.platform.http.offline) {
      try {
        let stored: unknown;
        try {
          stored = this.db.state('analytics:appVersion', null);
        } catch {}
        const saved = appVersionMarkerSchema.safeParse(stored);
        const previous = saved.success ? saved.data : null;
        const observed: AppVersionMarker =
          previous?.version === this.platform.version
            ? previous
            : {
                version: this.platform.version,
                ...(previous ? { previousVersion: previous.version } : {}),
                reported: false,
              };
        this.db.setState('analytics:appVersion', observed);
        this.analytics.observeAppVersion(observed, () => {
          if (!this.disposed)
            this.db.setState('analytics:appVersion', { ...observed, reported: true });
        });
      } catch {}
    }
    const config = this.db.config();
    if (config.replayEnabled && !this.recordings) this.db.updateConfig({ replayEnabled: false });
    this.analytics.configure(config.analyticsEnabled && hasAnalyticsChoice(config), config.lang);
    if (this.platform.updates) this.analytics.observeUpdate(this.platform.updates.status());
    for (const row of this.db.sql.prepare('SELECT id,name FROM map_names').all())
      MAP_NAMES[Number(row.id)] ??= String(row.name);
    this.watcher.start(this.db.config().logDir);
    this.scanArchive(this.db.config().logDir);
    this.timers.push(
      setInterval(
        () => this.scanArchive(this.db.config().logDir),
        projectConfig.background.archiveScanIntervalMs,
      ),
    );
    this.timers.push(
      setInterval(() => {
        if (!this.network) return;
        this.fire(this.syncBackground());
      }, projectConfig.background.syncIntervalMs),
    );
    this.timers.push(
      setInterval(() => {
        if (this.network) this.fire(this.probeHealth());
      }, projectConfig.background.healthProbeIntervalMs),
    );
    if (this.recordings)
      this.timers.push(
        setInterval(() => {
          const recording = this.recordings?.status();
          if (recording?.phase === 'recording') this.event({ type: 'recording', recording });
        }, 1000),
      );
    if (this.network) {
      this.pendingReports?.refresh();
      this.fire(this.probeHealth());
      this.fire(this.syncBackground());
    }
    this.analytics.performance('service_startup', performance.now() - startedAt);
  }
  private scanArchive(dir: string): void {
    this.fire(
      this.archive
        .scan(dir)
        .catch((error) => this.event({ type: 'error', message: errorMessage(error) }, error)),
    );
  }
  private onLog(event: LogEvent): void {
    if (this.disposed || this.closing) return;
    if (event.type === 'started' || event.type === 'ended') {
      this.queryIds.delete('current');
      this.autoKey = '';
    }
    if (event.type === 'session') {
      const session = event.session;
      this.event({ type: 'session', session });
      if (this.debounce) clearTimeout(this.debounce);
      this.debounce = setTimeout(() => {
        this.debounce = null;
        this.flushSession(this.parser.snapshot());
      }, 250);
    }
    if (event.type === 'reset') {
      this.queryIds.clear();
      this.autoKey = '';
      this.restoredSession = '';
      if (this.deckAlert) {
        this.deckAlert = null;
        this.event({ type: 'decks', alert: null });
      }
      const recordings = this.recordings;
      if (recordings && recordings.status().phase !== 'stopping')
        void this.changeRecording((r) => r.abort()).catch((e) =>
          this.event({ type: 'error', message: errorMessage(e) }, e),
        );
    }
    if (event.type === 'started' && !event.recovering) {
      this.analytics.matchStarted(event.match.sessionId);
      const config = this.db.config();
      this.fire(
        this.decks
          .onMatchStart(this.parser.snapshot())
          .then((revision) => {
            if (
              !revision ||
              this.disposed ||
              this.closing ||
              this.decks.currentPackageRevision() !== revision
            )
              return;
            if (this.deckAlert?.packageRevision !== revision) this.deckAlert = null;
            this.event({ type: 'decks', alert: this.deckAlert });
          })
          .catch((e) => this.event({ type: 'error', message: errorMessage(e) }, e)),
      );
      if (config.replayEnabled)
        void this.startRecording(event.match).catch((e) =>
          this.event({ type: 'error', message: errorMessage(e) }, e),
        );
    }
    if (event.type === 'ended' || event.type === 'metadata') {
      if (event.recovering) this.db.observe(event.match.players, 0);
      this.db.saveMatch(event.match, !event.recovering);
      this.event({ type: 'matches' });
      if (event.type === 'ended' && !event.recovering) {
        void this.changeRecording((r) => r.stop(event.match)).catch((e) =>
          this.event({ type: 'error', message: errorMessage(e) }, e),
        );
      }
    }
  }
  private flushSession(session: Session): void {
    if (this.disposed || this.closing) return;
    const players = session.current?.players ?? session.lobbyPlayers;
    const live = !!this.watcher.status().live;
    this.db.observe(players, live ? Date.now() : 0);
    if (session.localPlayerId) {
      this.db.observeAccount(
        session.localPlayerId,
        session.localName,
        session.localName,
        live ? Date.now() : 0,
      );
      this.db.setState('activeAccountId', session.localPlayerId);
    }
    if (session.recovering) return;
    if (
      session.current &&
      this.parser.isRecoveredMatch() &&
      this.watcher.status().live &&
      this.restoredSession !== session.current.sessionId
    ) {
      this.restoredSession = session.current.sessionId;
      const recordings = this.recordings;
      if (this.db.config().replayEnabled && recordings?.status().phase === 'idle')
        void this.startRecording(session.current).catch((e) =>
          this.event({ type: 'error', message: errorMessage(e) }, e),
        );
    }
    const isCurrentSession = () => {
      if (this.disposed || this.closing) return false;
      const current = this.parser.snapshot();
      return (
        current.generation === session.generation &&
        current.accountKey === session.accountKey &&
        current.current?.sessionId === session.current?.sessionId
      );
    };
    this.fire(
      this.decks
        .switchAlert(session, isCurrentSession)
        .then((alert) => {
          if (
            alert &&
            isCurrentSession() &&
            alert.packageRevision === this.decks.currentPackageRevision()
          ) {
            this.deckAlert = alert;
            this.event({ type: 'decks', alert });
          }
        })
        .catch((e) => this.event({ type: 'error', message: errorMessage(e) }, e)),
    );
    const key =
      session.generation +
      ':' +
      (session.current?.fid ?? session.lobbyId) +
      ':' +
      players
        .map((p) => p.id + ':' + p.teamId)
        .sort()
        .join(',');
    if (
      (this.network || (this.client.replaying && !this.client.offline)) &&
      live &&
      this.db.config().autoQueryCurrentMatch &&
      players.length &&
      key !== this.autoKey
    ) {
      this.autoKey = key;
      void this.query({ context: 'current', requestId: randomUUID() }).catch((e) =>
        this.event({ type: 'error', message: errorMessage(e) }, e),
      );
    }
  }
  private async query(input: RpcInputs['session.query']): Promise<RpcOutputs['session.query']> {
    const session = this.parser.snapshot(),
      players =
        input.context === 'previous'
          ? input.players || []
          : (session.current?.players ?? session.lobbyPlayers);
    const unique = [...new Map(players.map((p) => [p.id, p])).values()]
      .filter(
        (p) =>
          /^\d+$/.test(p.id) &&
          p.id !== '0' &&
          p.teamId !== 100 &&
          !/\[Bot\]|^(AI|BOT)[_-]?\d*$/i.test(p.name),
      )
      .slice(0, projectConfig.queries.maxRoomPlayers);
    const me = players.find((p) => p.id === session.localPlayerId);
    unique.sort((a, b) => Number(b.teamId !== me?.teamId) - Number(a.teamId !== me?.teamId));
    this.queryIds.set(input.context, input.requestId);
    let queried = 0,
      cancelled = false;
    const active = () => {
      const current = this.parser.snapshot();
      return (
        this.queryIds.get(input.context) === input.requestId &&
        (input.context !== 'current' ||
          (current.generation === session.generation &&
            current.current?.sessionId === session.current?.sessionId))
      );
    };
    if (active() && input.context === 'current' && this.network && this.db.config().banPollEnabled)
      this.fire(mapLimited(unique, 3, (p) => this.tracker.traces.check(p.id)));
    await Promise.all(
      unique.map(async (player) => {
        let info = null,
          error: string | null = null,
          cacheMiss: true | undefined;
        try {
          info = await this.analyzer.rosterInfo(player.id);
        } catch (e) {
          if (e instanceof OfflineCacheMiss) cacheMiss = true;
          else error = errorMessage(e);
        }
        if (!active()) {
          cancelled = true;
          return;
        }
        if (info) queried++;
        this.event({
          type: 'roster',
          requestId: input.requestId,
          context: input.context,
          generation: session.generation,
          player,
          info,
          error,
          ...(cacheMiss && { cacheMiss }),
        });
      }),
    );
    return {
      requestId: input.requestId,
      queried,
      skipped: players.length - unique.length,
      cancelled,
    };
  }
  private syncBans(): Promise<Ban[]> {
    if (this.banPending) return this.banPending;
    this.banPending = (async () => {
      const result = await this.client.get(
          '/api/leaderboard/ban?limit=100000&offset=0',
          'ban:100000:0',
          projectConfig.cache.ttlMs.bans,
          { force: true },
        ),
        page = object(result.value),
        now = Date.now(),
        list: Ban[] = array(page.leaderboard)
          .map(object)
          .map((p) => ({
            id: text(p.id),
            name: text(p.name),
            steamId: text(p.steam_id),
            rating: number(p.rating),
            firstSeenAt: now,
            lastSeenAt: now,
            encountered: false,
          }));
      if (
        page.offset !== 0 ||
        !list.length ||
        page.total !== list.length ||
        list.some(({ id }) => !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) ||
        new Set(list.map(({ id }) => id)).size !== list.length
      )
        throw new Error('Invalid or incomplete BATrace ban leaderboard');
      const newly = this.db.saveBans(list);
      this.db.setState('lastBanSync', now);
      const all = this.db.bans();
      this.event({ type: 'bans', list: all, newly });
      if (newly.length) this.platform.notify('Ban tracker', newly.map((b) => b.name).join(', '));
      return all;
    })().finally(() => (this.banPending = null));
    return this.banPending;
  }
  private async syncBackground(): Promise<void> {
    if (this.syncPending || this.disposed || this.closing) return;
    this.syncPending = true;
    try {
      if (this.db.config().banPollEnabled) {
        try {
          await this.syncBans();
        } catch (error) {
          this.event({ type: 'error', message: `Ban sync: ${errorMessage(error)}` }, error);
        }
        if (!this.closing) {
          try {
            await this.tracker.traces.query({ sync: true });
          } catch (error) {
            this.event({ type: 'error', message: `BATrace flags: ${errorMessage(error)}` }, error);
          }
        }
      }
      if (!this.closing && this.db.config().matchSyncEnabled) {
        try {
          await this.tracker.sync();
          this.event({ type: 'matches' });
        } catch (error) {
          this.event({ type: 'error', message: `Match sync: ${errorMessage(error)}` }, error);
        }
      }
    } finally {
      this.syncPending = false;
    }
  }
  private async probeHealth(full = false) {
    const health = await this.statuses.probe(full);
    this.event({ type: 'health', health });
    return health;
  }
  async stop(): Promise<void> {
    if (this.stopTask) return this.stopTask;
    this.stopTask = this.stopInternal();
    return this.stopTask;
  }
  private async stopInternal(): Promise<void> {
    if (this.disposed) return;
    this.closing = true;
    this.pendingReports?.stop();
    const failures: unknown[] = [];
    if (this.playback) await this.playback.close().catch((error) => failures.push(error));
    try {
      await this.analytics.flush();
    } catch (error) {
      failures.push(error);
    }
    this.analytics.close();
    const match = this.parser.snapshot().current;
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    if (this.debounce) clearTimeout(this.debounce);
    this.queryIds.clear();
    this.watcher.stop();
    this.archive.cancel();
    const recording = this.changeRecording((r) => r.stop(match || undefined));
    this.lifetime.abort();
    const results = await Promise.allSettled([
      recording,
      Promise.resolve().then(() => this.client.close()),
      ...[...this.tasks, this.banPending].filter((p): p is Promise<unknown> => p !== null),
    ]);
    for (const result of results.slice(0, 2))
      if (result.status === 'rejected') failures.push(result.reason);
    this.disposed = true;
    try {
      this.db.close();
    } catch (error) {
      failures.push(error);
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length) throw new AggregateError(failures, 'Application disposal failed');
  }
}
