import type {
  MatchTimelineResult,
  ReplayStream,
  StreamAvailability,
  TimelineData,
  TimelineDeath,
  TimelinePlayer,
  TimelineSortie,
} from '@ba/contracts';
import { catalogUnit, resolveLoadout } from '../units';
import { gameDataVersion } from '../units/versions';
import { mapName, modeFromScenario } from '../matches';
import { object, team, text, replayVersion } from '../values';
import { buildMoments, buildSeries } from './insights';

export { buildSeries };
export type TimelineBuildResult =
  | Pick<Extract<MatchTimelineResult, { status: 'ready' }>, 'status' | 'reason' | 'data'>
  | Pick<Extract<MatchTimelineResult, { status: 'unavailable' }>, 'status' | 'reason' | 'data'>;

const MAX_DURATION = 24 * 60 * 60;
const MAX_SORTIES = 100_000;
function unavailable(reason: Extract<TimelineBuildResult, { status: 'unavailable' }>['reason']) {
  return { status: 'unavailable', reason, data: null } as const;
}
function numeric(value: unknown, max = Number.MAX_SAFE_INTEGER) {
  const n = typeof value === 'string' && /^\d{1,16}(\.\d+)?$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}
function identifier(value: unknown): string | null {
  if (typeof value === 'string' && /^\d{1,32}$/.test(value)) return value;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? String(value)
    : null;
}

export function buildReplayTimeline(
  raw: unknown,
  stream?: ReplayStream,
  unitNames: ReadonlyMap<string, string> = new Map(),
  streamStatus: StreamAvailability = 'unavailable',
  ground: ReadonlySet<string> = new Set(),
  summaryVersion?: string,
): TimelineBuildResult {
  const records = readReplayRecords(raw, stream, unitNames, streamStatus, ground, summaryVersion);
  if (records.status !== 'ready') return records;
  const { sorties, replayDeaths, duration } = records.data;
  const { frames, points } = buildSeries(sorties, duration);
  return {
    status: 'ready',
    reason: null,
    data: {
      ...records.data,
      frames,
      points,
      moments: buildMoments(sorties, replayDeaths, frames),
    },
  };
}

export function validReplayPayload(raw: unknown) {
  return readReplayRecords(raw).status === 'ready';
}

function readReplayRecords(
  raw: unknown,
  stream?: ReplayStream,
  unitNames: ReadonlyMap<string, string> = new Map(),
  streamStatus: StreamAvailability = 'unavailable',
  ground: ReadonlySet<string> = new Set(),
  summaryVersion?: string,
):
  | Extract<TimelineBuildResult, { status: 'unavailable' }>
  | {
      status: 'ready';
      data: Omit<TimelineData, 'frames' | 'points' | 'moments'>;
    } {
  const replay = object(raw);
  const fid = identifier(replay.id ?? replay.Id);
  const details = object(replay.details ?? replay.Details);
  const stats = object(details.FightStatistic);
  const roster = Object.entries(object(stats.Data));
  const deaths = details.UnitDeaths;
  const infos = details.UnitInfos;
  const units = object(details.Units);
  if (
    stats.mode === 'pve' ||
    modeFromScenario(text(stats.scenario ?? replay.ScenarioName)) === 'pve'
  )
    return unavailable('unsupported-mode');
  if (
    !fid ||
    !Array.isArray(deaths) ||
    deaths.length > MAX_SORTIES ||
    !roster.length ||
    roster.length > 100 ||
    !Array.isArray(infos) ||
    infos.length > MAX_SORTIES
  )
    return unavailable('missing-unit-data');
  const start = numeric(stats.StartTime, Number.MAX_SAFE_INTEGER - MAX_DURATION);
  const elapsed = numeric(stats.TotalPlayTimeInSec, MAX_DURATION);
  const end = numeric(stats.EndTime);
  const mapId = numeric(stats.MapId);
  if (
    start === null ||
    elapsed === null ||
    elapsed <= 0 ||
    (stats.EndTime !== undefined && (end === null || end < start + elapsed))
  )
    return unavailable('invalid-time');
  let duration = elapsed;
  const boundary =
    end !== null && end - start === elapsed + 1 && elapsed < MAX_DURATION ? elapsed + 1 : elapsed;
  if (mapId === null || !Number.isSafeInteger(mapId)) return unavailable('missing-unit-data');
  if (
    stream &&
    (stream.fid !== fid ||
      stream.start !== start ||
      stream.mapId !== mapId ||
      !stream.positions ||
      !stream.refunds)
  ) {
    stream = undefined;
    streamStatus = 'failed';
  }

  const players: TimelinePlayer[] = [];
  const versions = new Set(
    [replayVersion(replay, fid), replayVersion(stream, fid), summaryVersion].filter(Boolean),
  );
  const clientVersion = versions.size === 1 ? [...versions][0] : undefined;
  const dataVersion = gameDataVersion(clientVersion, stream?.serverBuild);
  const optionDetails: NonNullable<TimelineData['optionDetails']> = {};
  const sorties: TimelineSortie[] = [];
  const byNetId = new Map<string, TimelineSortie>();
  const expectedDeaths = new Map<string, number>();
  for (const [key, value] of roster) {
    const player = object(value);
    const side = team(player.TeamId, true);
    if (side === 100) continue;
    const id = identifier(player.Id ?? key);
    if (!id || id !== key || (side !== 0 && side !== 1)) return unavailable('missing-unit-data');
    const name = text(player.Name).trim() || id;
    const records = Object.entries(object(player.UnitData));
    if (
      (!records.length && (numeric(player.TotalSpawnedUnitScore) ?? 0) > 0) ||
      sorties.length + records.length > MAX_SORTIES
    )
      return unavailable('missing-unit-data');
    players.push({ id, name, team: side });
    for (const [netId, value] of records) {
      const unit = object(value);
      const link = object(units[netId]);
      const index = numeric(link.InfoIndex);
      if (
        identifier(netId) === null ||
        byNetId.has(netId) ||
        identifier(link.ClientId) !== id ||
        (link.NetId !== undefined && identifier(link.NetId) !== netId) ||
        index === null ||
        !Number.isSafeInteger(index)
      )
        return unavailable('missing-unit-data');
      const info = object(infos[index]);
      const unitId = identifier(info.UnitId);
      const cost = numeric(info.Cost, 10_000_000);
      const damage = numeric(unit.TotalDamageDealt ?? 0, 1e12);
      if (
        unitId === null ||
        cost === null ||
        damage === null ||
        (unit.Id !== undefined && identifier(unit.Id) !== unitId) ||
        (unit.Cost !== undefined && numeric(unit.Cost) !== cost) ||
        (unit.WasRefunded !== undefined && typeof unit.WasRefunded !== 'boolean')
      )
        return unavailable('missing-unit-data');
      const refunded = unit.WasRefunded === true;
      const spawnAt = numeric(unit.SpawnTime);
      const deathAt = unit.DeathTime === undefined ? 0 : numeric(unit.DeathTime);
      if (
        spawnAt === null ||
        spawnAt < start ||
        spawnAt > start + boundary ||
        deathAt === null ||
        (deathAt > 0 && (refunded || deathAt < spawnAt || deathAt > start + boundary))
      )
        return unavailable('invalid-time');
      duration = Math.max(duration, spawnAt - start, deathAt - start);
      if (deathAt) expectedDeaths.set(netId, deathAt);
      const returned = refunded ? numeric(stream?.refunds[netId], duration) : null;
      const options = Array.isArray(info.Options)
        ? info.Options.map(identifier).filter((x): x is string => x !== null)
        : [];
      const loadout = resolveLoadout(unitId, options, optionDetails, dataVersion);
      const sortie: TimelineSortie = {
        id: `${id}:${netId}`,
        netId,
        unitId,
        options,
        playerId: id,
        player: name,
        team: side,
        ...(loadout ?? { unit: unitNames.get(unitId)?.trim() || `Unit #${unitId}`, role: null }),
        spawn: spawnAt - start,
        death: null,
        refunded,
        returnedAt: returned !== null && returned >= spawnAt - start ? returned : null,
        kills: 0,
        killValue: 0,
        friendlyKills: 0,
        damage,
        cost,
        lossCost: cost,
      };
      byNetId.set(netId, sortie);
      sorties.push(sortie);
    }
  }
  if (!sorties.length) return unavailable('missing-unit-data');
  const replayDeaths: TimelineDeath[] = [];
  for (const value of deaths) {
    const event = object(value);
    const victim = byNetId.get(identifier(event.VictimNetId) ?? '');
    const killer = byNetId.get(identifier(event.KillerNetId) ?? '');
    const at = numeric(event.Time);
    if (!victim || victim.death !== null || victim.refunded)
      return unavailable('missing-unit-data');
    if (
      at === null ||
      at < start + victim.spawn ||
      at > start + boundary ||
      (expectedDeaths.has(victim.netId) && expectedDeaths.get(victim.netId) !== at)
    )
      return unavailable('invalid-time');
    expectedDeaths.delete(victim.netId);
    victim.death = at - start;
    duration = Math.max(duration, victim.death);
    const friendly = killer?.team === victim.team;
    if (killer) {
      if (friendly) killer.friendlyKills++;
      else {
        killer.kills++;
        killer.killValue += victim.cost;
      }
    }
    const point = stream?.positions[victim.netId];
    const position =
      point &&
      Number.isFinite(point.x) &&
      Number.isFinite(point.z) &&
      Math.abs(point.x) <= 100_000 &&
      Math.abs(point.z) <= 100_000 &&
      Number.isFinite(point.ageSeconds) &&
      point.ageSeconds >= 0 &&
      point.ageSeconds <= 5
        ? point
        : null;
    const type = catalogUnit(victim.unitId, dataVersion)?.type;
    const track =
      position && (type === 4 || type === 2 || (!type && ground.has(victim.unitId)))
        ? stream?.tracks?.[victim.netId]
        : undefined;
    replayDeaths.push({
      second: victim.death,
      victimId: victim.id,
      killerId: killer?.id ?? null,
      friendly,
      position,
      ...(track &&
        track.length <= 1800 &&
        track.length % 3 === 0 &&
        track.every(Number.isFinite) && { track }),
    });
  }
  if (expectedDeaths.size) return unavailable('missing-unit-data');
  replayDeaths.sort((a, b) => a.second - b.second);
  sorties.sort((a, b) => a.spawn - b.spawn);
  players.sort((a, b) => a.team - b.team);
  return {
    status: 'ready',
    data: {
      fid,
      mapId,
      ...(clientVersion && { clientVersion }),
      ...(dataVersion && { dataVersion }),
      ...(stream?.serverBuild && { serverBuild: stream.serverBuild }),
      optionDetails,
      mapName: mapName(mapId),
      ranked: numeric(stats.Type) === 0,
      objectiveCount: numeric(stats.TotalObjectiveZonesCount),
      duration,
      sorties,
      players,
      replayDeaths,
      streamStatus: stream ? 'ready' : streamStatus,
    },
  };
}
