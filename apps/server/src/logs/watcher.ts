import { readdir, stat, open } from 'node:fs/promises';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { isDeepStrictEqual } from 'node:util';
import { setImmediate as yieldLoop } from 'node:timers/promises';
import type { WatcherStatus } from '@ba/contracts';
import { errorMessage } from '@ba/shared';
import { LogParser } from './parser';

const STALE_RECOVERY_AGE_MS = 24 * 60 * 60 * 1000;

export class LogWatcher {
  private timer: ReturnType<typeof setInterval> | null = null;
  private generation = 0;
  private activePoll: Promise<void> | null = null;
  private offset = 0;
  private decoder = new StringDecoder('utf8');
  private pending = '';
  private pendingRecovering = false;
  private recoveryEnd = 0;
  private identity = '';
  private published?: WatcherStatus;
  private staleRecovery: { sessionId: string; mtimeMs: number } | null = null;
  private state: WatcherStatus = {
    dir: '',
    file: null,
    listening: false,
    recovering: false,
    live: false,
    error: null,
  };
  constructor(
    private parser: LogParser,
    private changed: (status: WatcherStatus) => void,
  ) {}
  status(): WatcherStatus {
    return this.staleRecovery && !this.state.error
      ? { ...this.state, staleRecoveredSessionId: this.staleRecovery.sessionId }
      : { ...this.state };
  }
  private publish(force = false): void {
    const status = this.status();
    if (!force && isDeepStrictEqual(this.published, status)) return;
    this.published = status;
    this.changed({ ...status });
  }
  start(dir: string): void {
    this.stop();
    this.state.dir = dir;
    this.state.listening = !!dir;
    const generation = this.generation;
    this.publish(true);
    if (!dir || generation !== this.generation) return;
    void this.poll();
    this.timer = setInterval(() => void this.poll(), 1500);
  }
  stop(): void {
    this.generation++;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.state.listening = false;
    this.clear();
    this.parser.reset();
  }
  private clear(): void {
    this.offset = 0;
    this.pending = '';
    this.pendingRecovering = false;
    this.recoveryEnd = 0;
    this.decoder = new StringDecoder('utf8');
    this.identity = '';
    this.staleRecovery = null;
    this.state.file = null;
    this.state.live = false;
    this.state.recovering = false;
    this.state.error = null;
  }
  poll(): Promise<void> {
    if (!this.state.listening) return Promise.resolve();
    return (this.activePoll ??= this.pollUntilCurrent());
  }
  private async pollUntilCurrent(): Promise<void> {
    try {
      let generation: number;
      do {
        generation = this.generation;
        await this.read(generation);
      } while (generation !== this.generation && this.state.listening);
    } finally {
      this.activePoll = null;
    }
  }
  private async read(generation: number): Promise<void> {
    try {
      const entries = await readdir(this.state.dir, { withFileTypes: true });
      if (generation !== this.generation) return;
      const candidates = await Promise.all(
        entries
          .filter((e) => e.isFile() && /\.(log|txt)$/i.test(e.name))
          .map(async (e) => {
            const path = join(this.state.dir, e.name);
            return { path, info: await stat(path), native: /^Gamelog__/i.test(e.name) };
          }),
      );
      if (generation !== this.generation) return;
      candidates.sort(
        (a, b) => Number(b.native) - Number(a.native) || b.info.mtimeMs - a.info.mtimeMs,
      );
      const selected = candidates[0];
      if (!selected) {
        if (this.state.file) {
          this.clear();
          this.parser.reset();
        } else this.state.error = null;
        if (generation === this.generation) this.publish();
        return;
      }
      const identity = selected.path + ':' + selected.info.ino + ':' + selected.info.birthtimeMs;
      const switched = identity !== this.identity || selected.info.size < this.offset;
      if (switched) {
        this.clear();
        this.identity = identity;
        this.state.file = selected.path;
        this.parser.reset(selected.path);
        if (generation !== this.generation) return;
        this.recoveryEnd = selected.info.size;
      }
      if (
        this.staleRecovery &&
        (selected.info.mtimeMs !== this.staleRecovery.mtimeMs || selected.info.size !== this.offset)
      )
        this.staleRecovery = null;
      const age = Date.now() - selected.info.mtimeMs;
      this.state.live = age < 120000;
      const recovering = this.offset < this.recoveryEnd;
      this.state.recovering = recovering;
      this.state.error = null;
      this.publish(switched);
      const end = selected.info.size;
      if (generation !== this.generation) return;
      if (this.offset < end) {
        const handle = await open(selected.path, 'r');
        try {
          const buffer = Buffer.alloc(64 * 1024);
          while (this.offset < end && generation === this.generation) {
            const { bytesRead } = await handle.read(
              buffer,
              0,
              Math.min(buffer.length, end - this.offset),
              this.offset,
            );
            if (generation !== this.generation || !bytesRead) break;
            this.offset += bytesRead;
            const firstRecovering = this.pendingRecovering || recovering;
            this.pending += this.decoder.write(buffer.subarray(0, bytesRead));
            const lines = this.pending.split('\n');
            this.pending = lines.pop() ?? '';
            if (lines.length) {
              this.parser.feed(lines.slice(0, 1), firstRecovering);
              if (generation !== this.generation) return;
              if (lines.length > 1) this.parser.feed(lines.slice(1), recovering);
              if (generation !== this.generation) return;
              this.pendingRecovering = recovering && buffer[bytesRead - 1] !== 10;
            } else this.pendingRecovering = firstRecovering;
            await yieldLoop();
          }
        } finally {
          await handle.close();
        }
      }
      if (generation !== this.generation) return;
      if (recovering || this.parser.isRecovering()) {
        this.parser.recovered();
        if (generation !== this.generation) return;
        this.state.recovering = false;
        if (
          recovering &&
          this.offset === end &&
          end === this.recoveryEnd &&
          age >= STALE_RECOVERY_AGE_MS
        ) {
          const match = this.parser.snapshot().current;
          if (match)
            this.staleRecovery = { sessionId: match.sessionId, mtimeMs: selected.info.mtimeMs };
        }
      }
      this.publish();
    } catch (error) {
      if (generation === this.generation) {
        this.state.live = false;
        this.state.error = errorMessage(error);
        this.publish();
      }
    }
  }
}
