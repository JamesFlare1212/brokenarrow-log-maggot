import { z } from 'zod';
import {
  DIAGNOSTIC_ERROR_TYPES,
  ANALYTICS_FEATURES,
  ANALYTICS_SECTIONS,
  isDiagnosticFilename,
} from './analytics';
import { configSchema, type PublicConfig } from './config';
import type { RecordingCodec } from './recording';
import type {
  Account,
  ApiHealth,
  Ban,
  Bootstrap,
  DeckList,
  Display,
  MaggotReport,
  Match,
  MiniInfo,
  Player,
  PlayerProfile,
  PlayerReport,
  RecordingState,
  SearchPlayer,
  Session,
  WatcherStatus,
  DeckSwitchAlert,
} from './models';
const configPatchSchema: z.ZodType<Partial<PublicConfig>> = z
  .object(
    Object.fromEntries(
      Object.entries(configSchema.shape).map(([key, schema]) => [
        key,
        (schema instanceof z.ZodDefault ? schema.removeDefault() : schema).optional(),
      ]),
    ),
  )
  .strict();
const id = z.string().regex(/^\d+$/).max(32);
const name = z.string().min(1).max(255);
const empty = z.null();
const roster = z
  .array(
    z.object({
      id,
      name: z.string().max(256),
      teamId: z.union([z.literal(0), z.literal(1), z.literal(100), z.null()]),
    }),
  )
  .max(100);
export const rpcSchemas = {
  'diagnostics.report': z.discriminatedUnion('type', [
    z.object({ type: z.literal('section'), section: z.enum(ANALYTICS_SECTIONS) }).strict(),
    z.object({ type: z.literal('feature'), feature: z.enum(ANALYTICS_FEATURES) }).strict(),
    z
      .object({
        type: z.literal('error'),
        source: z.enum(['renderer', 'renderer_rejection', 'react']),
        errorType: z.enum(DIAGNOSTIC_ERROR_TYPES),
        frames: z
          .array(
            z
              .object({
                filename: z.string().refine(isDiagnosticFilename),
                lineno: z.number().int().positive().max(10000000),
                colno: z.number().int().positive().max(10000000),
              })
              .strict(),
          )
          .max(8)
          .optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('performance'),
        metric: z.literal('renderer_startup'),
        durationMs: z.number().finite().min(0).max(600000),
      })
      .strict(),
    z
      .object({
        type: z.literal('long_tasks'),
        count: z.number().int().min(1).max(100000),
        totalMs: z.number().finite().min(0).max(3600000),
        maxMs: z.number().finite().min(50).max(600000),
        blockingMs: z.number().finite().min(0).max(3600000),
        windowMs: z.number().finite().min(1).max(3600000),
      })
      .strict(),
  ]),
  'updates.check': empty,
  'updates.download': empty,
  'updates.install': empty,
  'updates.openDownload': empty,
  'app.bootstrap': empty,
  'dev.playback': z.discriminatedUnion('action', [
    z.object({ action: z.literal('start'), id: z.string().uuid(), fid: id.optional() }).strict(),
    z.object({ action: z.enum(['advance', 'stop']), id: z.string().uuid() }).strict(),
    z
      .object({
        action: z.literal('invoke'),
        id: z.string().uuid(),
        method: z.string().max(64),
        input: z.unknown(),
      })
      .strict(),
  ]),
  'config.update': configPatchSchema,
  'cache.stats': empty,
  'cache.clear': z.object({ mode: z.enum(['expired', 'all']) }).strict(),
  'directory.select': z.object({ kind: z.enum(['logs', 'replays', 'decks']) }),
  'directory.detect': empty,
  'players.search': z.object({ query: z.string().trim().min(1).max(200) }),
  'players.report': z.object({ id, force: z.boolean().optional() }),
  'players.maggot': z.object({ id, requestId: z.string().uuid() }),
  'players.profile': z.object({ id, force: z.boolean().default(false) }),
  'session.query': z.object({
    requestId: z.string().uuid(),
    context: z.enum(['current', 'previous']),
    players: roster.optional(),
    fid: id.optional(),
  }),
  'matches.list': z.object({ accountId: id.optional() }),
  'matches.scan': empty,
  'matches.local': z.object({ id: z.string().min(1).max(128) }).strict(),
  'matches.detail': z.object({ fid: id, force: z.boolean().default(false) }),
  'matches.timeline': z.object({
    fid: id,
    force: z.boolean().default(false),
    includeStream: z.boolean().optional(),
  }),
  'matches.supply': z.object({ fid: id, force: z.boolean().default(false) }),
  'matches.add': z.object({ fid: id }),
  'matches.delete': z.object({ id: z.string().min(1).max(128) }),
  'bans.list': z.object({ metOnly: z.boolean().default(false) }),
  'bans.sync': empty,
  'bans.traces': z.object({ sync: z.boolean().optional(), id: id.optional() }).strict(),
  'players.statistics': z.object({ force: z.boolean().optional() }).strict(),
  'accounts.list': empty,
  'accounts.delete': z.object({ id }),
  'decks.list': empty,
  'decks.backup': z.object({ names: z.array(name).max(2000), packageName: name }),
  'decks.deploy': z.object({ name }),
  'decks.delete': z.object({ kind: z.enum(['decks', 'backups']), names: z.array(name).max(2000) }),
  'decks.open': z.object({ kind: z.enum(['decks', 'backups']) }),
  'decks.switch': z.object({
    action: z.enum(['restore', 'ignore', 'dismiss']),
    packageRevision: z.string().min(1).max(256).optional(),
  }),
  'replays.list': empty,
  'replays.directory': empty,
  'replays.delete': z.object({ name }),
  'replays.clean': z.object({ days: z.number().int().min(0).max(36500) }),
  'replays.open': empty,
  'replays.play': z.object({ name }),
  'replays.move': z.object({ from: z.string().min(1).max(4096), to: z.string().min(1).max(4096) }),
  'replays.test': empty,
  'displays.list': empty,
  'displays.thumbnail': z.object({ id: z.string().max(256) }),
  'api.health': z.object({ force: z.boolean().default(false) }),
  'external.open': z.object({ url: z.url().regex(/^https?:\/\//) }),
} as const;
export type RpcMethod = keyof typeof rpcSchemas;
export type RpcInputs = { [K in RpcMethod]: z.infer<(typeof rpcSchemas)[K]> };
export interface RpcOutputs {
  'diagnostics.report': null;
  'updates.check': import('./updates').UpdateState;
  'updates.download': import('./updates').UpdateState;
  'updates.install': import('./updates').UpdateState;
  'updates.openDownload': null;
  'app.bootstrap': Bootstrap;
  'dev.playback': unknown;
  'config.update': PublicConfig;
  'cache.stats': import('./cache').CacheStats;
  'cache.clear': { removed: number; stats: import('./cache').CacheStats };
  'directory.select': string | null;
  'directory.detect': string;
  'players.search': { players: SearchPlayer[]; source: 'network' | 'cache' | 'local' | 'stale' };
  'players.report': PlayerReport;
  'players.maggot': MaggotReport;
  'players.profile': PlayerProfile;
  'session.query': { requestId: string; queried: number; skipped: number; cancelled: boolean };
  'matches.list': Match[];
  'matches.scan': null;
  'matches.local': Match;
  'matches.detail': Match;
  'matches.timeline': import('./timeline').MatchTimelineResult;
  'matches.supply': { supply: import('./supply').SupplyReport | null };
  'matches.add': Match;
  'matches.delete': { removed: boolean };
  'bans.list': Ban[];
  'bans.sync': Ban[];
  'bans.traces': { players: import('./models').CommunityTrace[]; checked: number; failed: number };
  'players.statistics': import('./models').GameStatistics;
  'accounts.list': Account[];
  'accounts.delete': { removedMatches: number };
  'decks.list': DeckList;
  'decks.backup': { name: string };
  'decks.deploy': { deployed: number };
  'decks.delete': { removed: number };
  'decks.open': null;
  'decks.switch': null;
  'replays.list': import('./models').Replay[];
  'replays.directory': { dir: string; count: number };
  'replays.delete': { removed: boolean };
  'replays.clean': { removed: number };
  'replays.open': null;
  'replays.play': { url: string };
  'replays.move': { moved: number; failed: string[] };
  'replays.test': null;
  'displays.list': Display[];
  'displays.thumbnail': string | null;
  'api.health': ApiHealth;
  'external.open': null;
}
export type AppEvent = (
  | { type: 'updates'; updates: import('./updates').UpdateState }
  | { type: 'config'; config: PublicConfig }
  | { type: 'session'; session: Session }
  | { type: 'watcher'; watcher: WatcherStatus }
  | {
      type: 'roster';
      requestId: string;
      context: 'current' | 'previous';
      generation: number;
      player: Player;
      info: MiniInfo | null;
      error: string | null;
      cacheMiss?: true;
    }
  | { type: 'maggot'; requestId: string; id: string; done: number; scanned: number; total: number }
  | { type: 'matches' }
  | { type: 'bans'; list: Ban[]; newly: Ban[] }
  | { type: 'recording'; recording: RecordingState }
  | { type: 'preview'; sessionId: string; dataUrl: string; hasAudio: boolean }
  | { type: 'replays' }
  | { type: 'decks'; alert: DeckSwitchAlert | null }
  | { type: 'health'; health: ApiHealth }
  | { type: 'error'; message: string }
) & { revision: number; playbackId?: string };
export const windowThemeColorsSchema = z
  .object({
    background: z.string().regex(/^#[\da-f]{6}$/i),
    foreground: z.string().regex(/^#[\da-f]{6}$/i),
  })
  .strict();
export type WindowThemeColors = z.infer<typeof windowThemeColorsSchema>;
export interface Bridge {
  setWindowTheme?(mode: 'light' | 'dark', colors?: WindowThemeColors): Promise<void>;
  invoke<K extends RpcMethod>(method: K, input: RpcInputs[K]): Promise<RpcOutputs[K]>;
  subscribe(callback: (event: AppEvent) => void): () => void;
}
export interface RecorderConfig {
  sessionId: string;
  sourceId: string;
  quality: number;
  fps: number;
  qualityScore: number;
  audio: 'default' | 'off';
  microphone: boolean;
}
export interface RecorderBridge {
  config(): Promise<RecorderConfig>;
  started(sessionId: string, hasAudio: boolean, codec: RecordingCodec): Promise<void>;
  chunk(sessionId: string, sequence: number, data: ArrayBuffer): Promise<void>;
  finish(sessionId: string, durationSec: number, hasAudio: boolean): Promise<void>;
  failure(sessionId: string, error: string): Promise<void>;
  preview(sessionId: string, dataUrl: string, hasAudio: boolean): void;
  stop(callback: (discard: boolean) => void): () => void;
}
