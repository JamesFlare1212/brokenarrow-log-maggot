import type { CommunityTrace } from '@ba/contracts';
import { number, object, text } from '@ba/shared';
import { projectConfig } from '../config';
import type { BatraceClient } from '../network/client';
import { GameApi, mapLimited } from '../network/game-api';
import { gameRoutes } from '../network/game-routes';
import { readEncounterStatus, type Database } from '../storage/database';

function countOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid BATrace trace count');
  return value;
}

export function saveTrace(db: Database, id: string, count: unknown, at: number) {
  db.sql
    .prepare(
      `INSERT INTO community_traces(player_id,count,checked_at) VALUES(?,?,?)
    ON CONFLICT(player_id) DO UPDATE SET count=excluded.count,checked_at=excluded.checked_at,failed_at=NULL
    WHERE excluded.checked_at >= MAX(COALESCE(community_traces.checked_at,0),COALESCE(community_traces.failed_at,0))`,
    )
    .run(id, countOf(count), at);
}

export class TraceService {
  constructor(
    private db: Database,
    private client: BatraceClient,
  ) {}
  list(id?: string): CommunityTrace[] {
    return this.db.sql
      .prepare(
        `SELECT t.*,p.name,p.observed,p.last_seen,e.player_id AS legacy_player_id,e.encounter_at,
        json_extract(b.payload,'$.encountered') AS previously_met,
        b.player_id IS NOT NULL AS banned
      FROM community_traces t LEFT JOIN players p ON p.id=t.player_id
      LEFT JOIN bans b ON b.player_id=t.player_id
      LEFT JOIN (SELECT player_id,MAX(at) encounter_at FROM legacy_encounters GROUP BY player_id) e ON e.player_id=t.player_id
      WHERE CASE WHEN ? IS NULL THEN t.count>0 ELSE t.player_id=? END
      ORDER BY t.count DESC,t.checked_at DESC,t.player_id`,
      )
      .all(id ?? null, id ?? null)
      .map((row) => ({
        id: String(row.player_id),
        name: text(row.name) || String(row.player_id),
        count: number(row.count),
        checkedAt: number(row.checked_at),
        failedAt: number(row.failed_at),
        ...readEncounterStatus(row, row.previously_met === 1),
        banned: !!row.banned,
      }));
  }
  async check(id: string, force = false) {
    try {
      const response = await this.client.game(
        gameRoutes.trace(id),
        projectConfig.cache.ttlMs.bans,
        {
          force,
          parse: (raw) => ({ traceCount: countOf(object(JSON.parse(raw)).traceCount) }),
        },
      );
      const value = countOf(object(response.value).traceCount);
      if (!this.client.offline) saveTrace(this.db, id, value, response.at);
      return true;
    } catch {
      if (!this.client.offline)
        this.db.sql
          .prepare(
            `INSERT INTO community_traces(player_id,failed_at) VALUES(?,?)
        ON CONFLICT(player_id) DO UPDATE SET failed_at=excluded.failed_at`,
          )
          .run(id, this.client.time());
      return false;
    }
  }
  async query({ id, sync }: { id?: string; sync?: boolean }) {
    let checked = 0,
      failed = 0;
    if (id && sync && !this.client.offline && !this.db.player(id)) {
      const user = await new GameApi(this.client).user(id).catch(() => null);
      if (user) this.db.ensurePlayer(id, text(object(user.value).name));
    }
    if (id || sync) {
      const ids = id
        ? [id]
        : this.db.sql
            .prepare(
              `SELECT pool.id FROM (
          SELECT id FROM players WHERE observed=1 UNION
          SELECT player_id AS id FROM community_traces WHERE count>0
        ) pool
        LEFT JOIN players p ON p.id=pool.id
        LEFT JOIN community_traces t ON t.player_id=pool.id
        WHERE pool.id NOT GLOB '*[^0-9]*' AND pool.id GLOB '[1-9]*'
        ORDER BY COALESCE(t.failed_at,t.checked_at,0),p.last_seen DESC,pool.id LIMIT 20`,
            )
            .all()
            .map((row) => String(row.id))
            .filter((value) => /^[1-9]\d*$/.test(value));
      const results = await mapLimited(ids, 3, (player) => this.check(player, !!sync));
      checked = results.filter(Boolean).length;
      failed = results.length - checked;
    }
    return { players: this.list(id), checked, failed };
  }
}
