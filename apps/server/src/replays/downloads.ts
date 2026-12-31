import { open, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { isGameId } from '../network/game-routes';
import { decodeReplayArchive } from './archive';

export function gameReplayDirectory(home = homedir()) {
  return join(
    home,
    'AppData',
    'LocalLow',
    'SteelBalalaikaStudio',
    'BrokenArrow',
    'Downloads',
    'Replays',
  );
}

const maxBytes = 64 * 1024 ** 2;
type SavedReplay = Awaited<ReturnType<typeof decodeReplayArchive>>;
type Hit = { at: number; source: 'local'; value: SavedReplay };

export class DownloadedReplays {
  private pending = new Map<string, Promise<Hit | null>>();
  private last?: { key: string; hit: Hit };
  constructor(private readonly directory?: string) {}
  async read(fid: string, meta: unknown, includeSupply = false): Promise<Hit | null> {
    if (!this.directory || !isGameId(fid)) return null;
    const key =
      fid +
      ':' +
      (meta ? createHash('sha256').update(JSON.stringify(meta)).digest('hex') : 'model');
    const pendingKey = key + (includeSupply ? ':supply' : '');
    const previous = this.pending.get(pendingKey);
    if (previous) return previous;
    const task = this.find(this.directory, fid, key, meta, includeSupply).finally(() =>
      this.pending.delete(pendingKey),
    );
    this.pending.set(pendingKey, task);
    return task;
  }
  private async find(
    directory: string,
    fid: string,
    key: string,
    meta: unknown,
    includeSupply: boolean,
  ): Promise<Hit | null> {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    const matches = entries.filter(
      (entry) =>
        entry.isFile() &&
        /^(?:[a-z]{2,8}_)?fight_([1-9]\d*)\.replay\.zip$/i.exec(entry.name)?.[1] === fid,
    );
    for (const entry of matches) {
      const handle = await open(join(directory, entry.name), 'r').catch(() => null);
      if (!handle) continue;
      try {
        const info = await handle.stat();
        if (!info.isFile() || info.size <= 0 || info.size > maxBytes) continue;
        const identity = [key, entry.name, info.ino, info.mtimeMs, info.size].join(':');
        if (
          this.last?.key === identity &&
          (!includeSupply || this.last.hit.value.supply !== undefined)
        )
          return this.last.hit;
        const bytes = Buffer.allocUnsafe(info.size);
        let offset = 0;
        while (offset < bytes.length) {
          const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
          if (!bytesRead) throw Error('Incomplete replay download');
          offset += bytesRead;
        }
        const value = await decodeReplayArchive(bytes, fid, meta, includeSupply);
        const hit: Hit = { value, source: 'local', at: Math.floor(info.mtimeMs) };
        this.last = { key: identity, hit };
        return hit;
      } catch {
      } finally {
        await handle.close();
      }
    }
    return null;
  }
}
