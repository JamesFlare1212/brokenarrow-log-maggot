import { object, validReplayPayload, replayVersion } from '@ba/shared';
import { readReplayEntries } from '../decks/zip';
import { decodeReplayPositions } from './positions';
import { solveReplaySupply } from './supply';

export function canDownloadReplay(raw: unknown, fid: string, now: number) {
  const summary = object(raw);
  if (String(summary.id) !== fid || summary.isPublic !== true) return false;
  const opens = summary.possibleTimeToDownloadReplay;
  if (opens == null) return true;
  return typeof opens === 'string' && Date.parse(opens) <= now;
}

function sameDeaths(a: unknown, b: unknown) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length > 100_000)
    return false;
  const identities = new Map(
    a.map((item) => {
      const { VictimNetId, KillerNetId, Time } = object(item);
      return [String(VictimNetId), String(KillerNetId ?? 0) + ':' + String(Time)];
    }),
  );
  return b.every((item) => {
    const { VictimNetId, KillerNetId, Time } = object(item);
    const id = String(VictimNetId);
    return (
      identities.get(id) === String(KillerNetId ?? 0) + ':' + String(Time) && identities.delete(id)
    );
  });
}

export async function decodeReplayArchive(
  bytes: Buffer,
  fid: string,
  meta?: unknown,
  includeSupply = false,
) {
  const entries = new Map((await readReplayEntries(bytes)).map(({ name, data }) => [name, data]));
  const json = (name: string) =>
    object(
      JSON.parse(
        entries
          .get(name)!
          .toString('utf8')
          .replace(/^\uFEFF/, ''),
      ),
    );
  const manifest = json('manifest.json');
  const metadata = json('metadata.json');
  const model = json('replay_model.json');
  const stream = entries.get('stream/session.bin');
  const stats = object(object(model.Details).FightStatistic);
  const details = object(object(meta).details ?? object(meta).Details);
  const reference = object(details.FightStatistic);
  const clientVersion = replayVersion(model, fid);
  const serverBuild =
    typeof manifest.gameVersion === 'string' && manifest.gameVersion === metadata.serverCompileData
      ? manifest.gameVersion
      : undefined;
  if (
    manifest.formatVersion !== 1 ||
    manifest.gameVersion !== metadata.serverCompileData ||
    manifest.streamPath !== 'stream/session.bin' ||
    !stream ||
    String(metadata.fightId) !== fid ||
    String(model.Id) !== fid ||
    !canDownloadReplay(
      {
        id: model.Id,
        isPublic: model.IsPublic,
        possibleTimeToDownloadReplay: model.PossibleTimeToDownloadReplay,
      },
      fid,
      Date.now(),
    ) ||
    (!meta && !validReplayPayload(model)) ||
    Number(metadata.mapId) !== Number(stats.MapId) ||
    (meta &&
      (String(object(meta).id ?? object(meta).Id) !== fid ||
        !sameDeaths(details.UnitDeaths, object(model.Details).UnitDeaths) ||
        Number(reference.MapId) !== Number(stats.MapId) ||
        Number(reference.StartTime) !== Number(stats.StartTime) ||
        Number(reference.TotalPlayTimeInSec) !== Number(stats.TotalPlayTimeInSec)))
  )
    throw new Error('Invalid replay format or identity');
  return {
    fid,
    ...(clientVersion && { clientVersion }),
    ...(serverBuild && { serverBuild }),
    mapId: Number(stats.MapId),
    start: Number(stats.StartTime),
    ...decodeReplayPositions(stream, meta ?? model),
    ...(includeSupply && {
      supply: await solveReplaySupply(stream, model, clientVersion, serverBuild),
    }),
    ...(!meta && { model }),
  };
}
