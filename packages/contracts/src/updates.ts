import type { RecordingState, Session, WatcherStatus } from './models';

export const UPDATE_RELEASES_URL =
  'https://github.com/JamesFlare1212/brokenarrow-log-maggot/releases/latest';

export interface UpdateState {
  mode: 'installed' | 'portable' | 'disabled';
  status:
    | 'disabled'
    | 'idle'
    | 'checking'
    | 'available'
    | 'downloading'
    | 'downloaded'
    | 'installing'
    | 'error';
  currentVersion: string;
  availableVersion: string | null;
  downloadPercent: number | null;
  checkedAt: number | null;
  error: string | null;
  errorContext: 'check' | 'download' | 'install' | null;
  notAppliedVersion: string | null;
}

export function blocksUpdateInstall(
  session: Session,
  watcher: WatcherStatus,
  recording?: RecordingState,
): boolean {
  const match = session.current;
  return (
    watcher.recovering ||
    Boolean(
      match && match.endedAt === null && match.sessionId !== watcher.staleRecoveredSessionId,
    ) ||
    recording?.phase === 'starting' ||
    recording?.phase === 'recording' ||
    recording?.phase === 'stopping'
  );
}

export function initialUpdateState(
  currentVersion: string,
  mode: UpdateState['mode'] = 'disabled',
): UpdateState {
  return {
    mode,
    status: mode === 'disabled' ? 'disabled' : 'idle',
    currentVersion,
    availableVersion: null,
    downloadPercent: null,
    checkedAt: null,
    error: null,
    errorContext: null,
    notAppliedVersion: null,
  };
}
