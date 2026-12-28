import type {
  MatchTimelineResult,
  ReplayStream,
  StreamAvailability,
  TimelineUnitClass,
} from '@ba/contracts';
import {
  array,
  buildReplayTimeline,
  object,
  text,
  unitClass,
  catalogUnit,
  replayVersion,
  gameDataVersion,
} from '@ba/shared';
import { projectConfig } from '../config';
import { OfflineCacheMiss, type DataResult } from '../network/client';
import { GameApi } from '../network/game-api';
import { gameRoutes } from '../network/game-routes';
import type { Database } from '../storage/database';
import { canDownloadReplay, decodeReplayArchive } from './archive';
import { DownloadedReplays } from './downloads';

function unavailable(error: unknown) {
  return (
    error instanceof OfflineCacheMiss || [401, 403, 404, 410].includes(Number(object(error).status))
  );
}

export class ReplayTimelineService {
  private downloads: DownloadedReplays;
  constructor(
    private api: GameApi,
    private db: Database,
    replayDirectory?: string,
  ) {
    this.downloads = new DownloadedReplays(replayDirectory);
  }

  private async stream(
    fid: string,
    meta: unknown,
    force: boolean,
    includeSupply: boolean,
  ): Promise<{
    status: StreamAvailability;
    result?: DataResult | NonNullable<Awaited<ReturnType<DownloadedReplays['read']>>>;
  }> {
    const client = this.api.client;
    try {
      const summary = await this.api.replay(fid, force);
      if (!canDownloadReplay(summary.value, fid, client.time()))
        return { status: object(summary.value).isPublic === true ? 'pending' : 'private' };
      const route = gameRoutes.download(fid);
      const projected = (!meta || includeSupply) && !client.offline && client.cached(route.key);
      const refresh =
        force ||
        !!(
          projected &&
          ((!meta && !object(projected.value).model) ||
            (includeSupply && object(projected.value).supply === undefined))
        );
      const download = (target: typeof route) =>
        client.game(target, projectConfig.cache.ttlMs.units, {
          force: refresh,
          timeoutMs: 60_000,
          allowStale: !refresh,
          decode: (bytes) => decodeReplayArchive(bytes, fid, meta, includeSupply),
        });
      const result = await download(route).catch((error) => {
        if (
          (client.offline && !client.replaying) ||
          [401, 403, 429].includes(Number(object(error).status))
        )
          throw error;
        return download(gameRoutes.archive(fid));
      });
      if (!meta && !object(result.value).model) throw new OfflineCacheMiss();
      return { status: 'ready', result };
    } catch (error) {
      const code = Number(object(error).status);
      if (code === 401 || code === 403) return { status: 'private' };
      const result = await this.downloads.read(fid, meta, includeSupply);
      if (result) return { status: 'ready', result };
      if (client.replaying) {
        const saved = this.db.state<{ value: ReplayStream; at: number } | null>(
          'fixtureDownload:' + fid,
          null,
        );
        if (saved) return { status: 'ready', result: { ...saved, source: 'local' } };
      }
      return { status: unavailable(error) ? 'unavailable' : 'failed' };
    }
  }
  private async catalog() {
    const route = gameRoutes.units;
    const result = await this.api
      .get(route, (raw) => Array.isArray(object(raw).units), projectConfig.cache.ttlMs.units)
      .catch(() => null);
    const names = new Map<string, string>();
    const ground = new Set<string>();
    const classes = new Map<string, TimelineUnitClass>();
    for (const item of array(object(result?.value).units)) {
      const unit = object(item);
      const name = text(unit.hud_name || unit.name).trim();
      if (name) names.set(text(unit.id), name);
      const kind = unitClass(unit.type, unit.role);
      if (kind) classes.set(text(unit.id), kind);
      if (unit.type === 4 || unit.type === 2) ground.add(text(unit.id));
    }
    return { names, ground, classes };
  }

  async supply(fid: string, force = false) {
    if (this.db.match(fid)?.mode === 'pve') return { supply: null };
    const meta = await this.api.meta(fid, force).catch(() => undefined);
    const { result } = await this.stream(fid, meta?.value, force, true);
    const archive = result?.value as ReplayStream | undefined;
    return { supply: archive?.fid === fid ? (archive.supply ?? null) : null };
  }

  async timeline(fid: string, force = false, includeStream = false): Promise<MatchTimelineResult> {
    const previous = this.db.match(fid);
    if (previous?.mode === 'pve')
      return {
        status: 'unavailable',
        reason: 'unsupported-mode',
        data: null,
        source: 'local',
        updatedAt: previous.updatedAt,
      };
    const client = this.api.client;
    let meta: DataResult | undefined, failure: unknown;
    try {
      meta = await this.api.meta(fid, force);
    } catch (error) {
      failure = error;
    }
    const cached = !force && this.db.cache(gameRoutes.archive(fid).key, false, client.time());
    const spatial =
      includeStream || !meta || client.offline || cached
        ? await this.stream(fid, meta?.value, force, false)
        : { status: 'deferred' as const, result: undefined };
    const archive = spatial.result?.value as (ReplayStream & { model?: unknown }) | undefined;
    const input = meta?.value ?? archive?.model;
    const source = meta ?? spatial.result;
    if (!input || !source) {
      if (failure && !unavailable(failure)) throw failure;
      return {
        status: 'unavailable',
        reason: 'replay-unavailable',
        data: null,
        source: client.offline ? 'local' : 'network',
        updatedAt: null,
      };
    }
    const replay = object(input);
    const version =
      replayVersion(this.db.cache(gameRoutes.replay(fid).key, true)?.value, fid) ??
      previous?.clientVersion;
    const dataVersion = gameDataVersion(
      replayVersion(input, fid) ?? archive?.clientVersion ?? version,
      archive?.serverBuild,
    );
    const missing = array(object(replay.details ?? replay.Details).UnitInfos).some(
      (info) => !catalogUnit(text(object(info).UnitId), dataVersion),
    );
    const { names, ground, classes } = missing
      ? await this.catalog()
      : { names: undefined, ground: undefined, classes: undefined };
    const data = buildReplayTimeline(input, archive, names, spatial.status, ground, version);
    for (const unit of data.data?.sorties ?? []) {
      const kind = !unit.unitClass && classes?.get(unit.unitId);
      if (kind) unit.unitClass = kind;
    }
    if (data.data?.streamStatus === 'ready' && archive)
      data.data.streamOrigin =
        spatial.result?.source === 'local' || object(archive).fromDownload === true
          ? 'download'
          : 'service';
    const stale = source.source === 'stale' || spatial.result?.source === 'stale';
    return {
      ...data,
      source: stale ? 'stale' : source.source,
      updatedAt: source.at,
    };
  }
}
