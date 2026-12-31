import type { DatabaseSync } from 'node:sqlite';
import type { Match } from '@ba/contracts';

export type MatchListRow = { fid: string | null; payload: string; view?: string };
type Entry = { payload: string; view?: string; overlay: boolean; projection: string };

export function readMatchRow(row: MatchListRow): Match {
  const match = JSON.parse(row.payload) as Match;
  return row.view ? Object.assign(match, JSON.parse(row.view)) : match;
}

export class MatchListCache {
  private entries = new Map<string, Entry>();
  private version = -1;
  private dataVersion;
  constructor(sql: DatabaseSync) {
    this.dataVersion = sql.prepare('PRAGMA main.data_version');
    sql.function('forget_match_projection', (key) => {
      const value = String(key);
      this.entries.delete(value.slice(value.lastIndexOf(':') + 1));
      return null;
    });
    for (const [operation, row] of [
      ['INSERT', 'NEW'],
      ['DELETE', 'OLD'],
      ['UPDATE', 'OLD'],
      ['UPDATE', 'NEW'],
    ]) {
      sql.exec(`CREATE TEMP TRIGGER forget_match_${operation}_${row} AFTER ${operation} ON main.api_cache
        WHEN ${row}.key GLOB 'match:*' OR ${row}.key GLOB 'amatch:*' OR ${row}.key GLOB 'official:fight:*' OR ${row}.key GLOB 'official:meta:*' OR ${row}.key GLOB 'official:replay:*'
        BEGIN SELECT forget_match_projection(${row}.key); END`);
    }
  }
  read(getRows: () => MatchListRow[], overlay: boolean, project: (match: Match) => Match): Match[] {
    const version = Number(this.dataVersion.get()!.data_version);
    if (this.version !== version) this.entries.clear();
    this.version = version;
    const next = new Map<string, Entry>();
    const matches = getRows().map((row) => {
      const entry = row.fid ? this.entries.get(row.fid) : undefined;
      if (
        entry &&
        entry.payload === row.payload &&
        entry.view === row.view &&
        entry.overlay === overlay
      ) {
        next.set(row.fid!, entry);
        return JSON.parse(entry.projection) as Match;
      }
      const match = project(readMatchRow(row));
      if (row.fid)
        next.set(row.fid, {
          payload: row.payload,
          view: row.view,
          overlay,
          projection: JSON.stringify(match),
        });
      return match;
    });
    this.entries = next;
    return matches;
  }
}
