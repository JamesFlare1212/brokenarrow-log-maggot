import { awaitingMatchReport, matchReportWindow } from '@ba/shared';
import type { Database } from '../storage/database';
import type { TrackerService } from './tracker';

const delays = [5_000, 10_000, 20_000, 30_000];
type Attempt = { timer?: ReturnType<typeof setTimeout>; retries: number; expires: number };

export class PendingReports {
  private attempts = new Map<string, Attempt>();

  constructor(
    private db: Database,
    private tracker: TrackerService,
    private run: (task: Promise<void>) => void,
    private changed: () => void,
  ) {}

  refresh() {
    const now = Date.now();
    const pending = new Set<string>();
    if (this.db.config().matchSyncEnabled) {
      for (const match of this.db.matchesEndedSince(now - matchReportWindow)) {
        if (!awaitingMatchReport(match, now)) continue;
        const { fid, endedAt } = match;
        pending.add(fid);
        if (this.attempts.has(fid)) continue;
        const attempt: Attempt = { retries: 0, expires: endedAt + matchReportWindow };
        this.attempts.set(fid, attempt);
        attempt.timer = setTimeout(() => this.run(this.poll(fid, attempt)), 0);
      }
    }
    for (const [fid, attempt] of this.attempts) {
      if (pending.has(fid)) continue;
      clearTimeout(attempt.timer);
      this.attempts.delete(fid);
    }
  }

  has(fid: string) {
    return this.attempts.has(fid);
  }

  private async poll(fid: string, attempt: Attempt) {
    if (this.attempts.get(fid) !== attempt) return;
    const match = this.db.match(fid);
    if (!match || !awaitingMatchReport(match) || Date.now() >= attempt.expires) {
      this.attempts.delete(fid);
      return;
    }
    try {
      await this.tracker.detail(fid, true, 'lookup', this.changed);
      this.changed();
    } catch {}
    if (this.attempts.get(fid) !== attempt) return;
    const delay = delays[Math.min(attempt.retries++, delays.length - 1)]!;
    const remaining = attempt.expires - Date.now();
    if (remaining <= 0) this.attempts.delete(fid);
    else
      attempt.timer = setTimeout(
        () => this.run(this.poll(fid, attempt)),
        Math.min(delay, remaining),
      );
  }

  stop() {
    for (const attempt of this.attempts.values()) clearTimeout(attempt.timer);
    this.attempts.clear();
  }
}
