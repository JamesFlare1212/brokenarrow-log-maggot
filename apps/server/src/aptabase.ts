import { randomInt } from 'node:crypto';
import { object } from '@ba/shared';
import { z } from 'zod';
import {
  DIAGNOSTIC_ERROR_TYPES,
  diagnosticFrames,
  isDiagnosticFilename,
  type DiagnosticFrame,
  type RpcMethod,
} from '@ba/contracts';

export const MAX_PENDING_EVENTS = 200;
export const EVENT_TTL_MS = 5 * 60 * 1000;
export const SESSION_TIMEOUT_MS = 60 * 60 * 1000;
export const APTABASE_BATCH_SIZE = 20;
export type AnalyticsEventName =
  | 'app_first_open'
  | 'app_updated'
  | 'app_started'
  | 'resource_sample'
  | 'match_started'
  | 'feature_used'
  | 'section_viewed'
  | 'operation_completed'
  | 'app_error'
  | 'error_summary'
  | 'performance_sample'
  | 'update_state_changed'
  | 'update_outcome';
export type ErrorSource =
  | 'rpc'
  | 'background'
  | 'watcher'
  | 'recording'
  | 'update'
  | 'renderer'
  | 'renderer_rejection'
  | 'react'
  | 'renderer_crash'
  | 'main'
  | 'startup';
export interface AptabaseEvent {
  eventName: AnalyticsEventName;
  sessionId: string;
  timestamp: string;
  systemProps: {
    isDebug: boolean;
    osName: string;
    osVersion: string;
    locale: string;
    appVersion: string;
    engineName: string;
    engineVersion: string;
    sdkVersion: string;
  };
  props: Record<string, string | number>;
}
export interface PendingAnalyticsEvent {
  payload: AptabaseEvent;
  attempts: number;
  nextAttemptAt: number;
  expiresAt: number;
  delivered?: () => void;
}
export interface PendingUpdateStore {
  load(): unknown;
  save(value: PendingUpdate | null): void;
}
const versionSchema = z
  .string()
  .max(50)
  .regex(/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/);
export const appVersionMarkerSchema = z
  .object({
    version: versionSchema,
    previousVersion: versionSchema.optional(),
    reported: z.boolean(),
  })
  .strict();
export type AppVersionMarker = z.infer<typeof appVersionMarkerSchema>;
export const pendingUpdateSchema = z
  .object({
    fromVersion: versionSchema,
    targetVersion: versionSchema,
    stage: z.enum(['available', 'downloading', 'downloaded', 'installing']),
  })
  .strict();
export type PendingUpdate = z.infer<typeof pendingUpdateSchema>;
const timelineReasons = [
  'missing-unit-data',
  'invalid-time',
  'unsupported-mode',
  'replay-unavailable',
] as const;
const streamStates = ['deferred', 'ready', 'unavailable', 'private', 'pending', 'failed'] as const;
export function operationAvailability(method: RpcMethod, output: unknown) {
  if (method === 'matches.supply') return object(output).supply ? 'ready' : 'unavailable';
  if (method !== 'matches.timeline') return;
  const { status, reason, data } = object(output);
  if (status === 'unavailable')
    return timelineReasons.find((value) => value === reason) ?? 'unavailable';
  if (status === 'ready') {
    const { streamStatus } = object(data);
    return streamStates.find((value) => value === streamStatus);
  }
}
export type OperationAvailability = ReturnType<typeof operationAvailability>;

export function newSessionId(now: number): string {
  return `${Math.floor(now / 1000)}${randomInt(100000000).toString().padStart(8, '0')}`;
}
export function retryDelay(attempt: number, retryAfter: string | null, now: number): number {
  const explicit =
    retryAfter === null
      ? NaN
      : /^\d+$/.test(retryAfter)
        ? Number(retryAfter) * 1000
        : Date.parse(retryAfter) - now;
  if (Number.isFinite(explicit)) return Math.max(1000, Math.min(300000, explicit));
  return Math.round(
    Math.min(60000, 1000 * 2 ** Math.max(0, attempt - 1)) * (0.75 + Math.random() * 0.5),
  );
}
const errorCodes = [
  'ENOENT',
  'EACCES',
  'EPERM',
  'EIO',
  'EEXIST',
  'ENOSPC',
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'ABORT_ERR',
  'ERR_NETWORK',
  'ERR_INVALID_URL',
  'SQLITE_BUSY',
  'SQLITE_CORRUPT',
  'SQLITE_CONSTRAINT',
];
export function safeError(error: unknown, suppliedFrames?: DiagnosticFrame[]) {
  const value =
    error && typeof error === 'object'
      ? (error as { name?: unknown; code?: unknown; status?: unknown; stack?: unknown })
      : {};
  const frames =
    suppliedFrames
      ?.filter(
        (frame) =>
          isDiagnosticFilename(frame.filename) &&
          Number.isInteger(frame.lineno) &&
          frame.lineno > 0 &&
          Number.isInteger(frame.colno) &&
          frame.colno > 0,
      )
      .slice(0, 8) ?? diagnosticFrames(value.stack);
  return {
    type: DIAGNOSTIC_ERROR_TYPES.find((type) => type === value.name) ?? 'Error',
    code: errorCodes.find((code) => code === value.code) ?? 'UNKNOWN',
    status:
      typeof value.status === 'number' &&
      Number.isInteger(value.status) &&
      value.status >= 400 &&
      value.status <= 599
        ? value.status
        : undefined,
    frames,
  };
}
