import { array, object, text } from '@ba/shared';
import type { SupplyReport } from '@ba/contracts';

export const archiveExamples = ['10205642', '10205196'] as const;
const seat = '254680';
const account = '75402';
const persona = 'JamesFlare';

export function replaceSupplySeat(report: SupplyReport) {
  const id = (value: number) => (value === Number(seat) ? Number(account) : value);
  for (const team of report.teams) {
    for (const data of [team, team.controller]) {
      if (!data) continue;
      data.left = data.left.map(id);
      data.right = data.right.map(id);
      for (const input of data.inputs) input.id = id(input.id);
      for (const link of data.links) {
        link.from = id(link.from);
        link.to = id(link.to);
      }
    }
  }
  for (const event of report.captures) {
    if (event.from !== null) event.from = id(event.from);
    event.to = id(event.to);
  }
}

function replaceParticipant(value: unknown) {
  const player = object(value);
  if (text(player.Id) !== seat) throw new Error('Unexpected replay fixture seat');
  player.Id = typeof player.Id === 'number' ? Number(account) : account;
  player.Name = persona;
}

function replaceScore(value: unknown) {
  const roster = object(object(value).Data);
  if (Object.hasOwn(roster, account)) throw new Error('Fixture account already in roster');
  replaceParticipant(roster[seat]);
  roster[account] = roster[seat];
  delete roster[seat];
}

export function applyArchiveExamples(
  records: readonly { key: string; value?: unknown }[],
  owner: string | null,
) {
  if (owner !== account) return [];
  const byKey = new Map(records.map(({ key, value }) => [key, value]));
  const included: string[] = [];
  for (const fid of archiveExamples) {
    const fight = byKey.get('official:fight:' + fid);
    const meta = object(byKey.get('official:meta:' + fid));
    const replay = object(byKey.get('official:replay:' + fid));
    if (!fight || !meta.details || !replay.summary) continue;
    const details = object(meta.details);
    replaceScore(fight);
    replaceScore(details.FightStatistic);
    for (const model of [meta, replay]) {
      const players = array(object(model.summary).Participants);
      const index = players.findIndex((p) => text(object(p).Id) === seat);
      replaceParticipant(players[index]);
      const names = array(model.clientNames);
      if (names.length === players.length) names[index] = persona;
    }
    for (const side of [replay.clientAlphaIds, replay.clientBravoIds]) {
      const ids = array(side);
      const index = ids.findIndex((id) => text(id) === seat);
      if (index >= 0) ids[index] = Number(account);
    }
    for (const deployed of Object.values(object(details.Units))) {
      const unit = object(deployed);
      if (text(unit.ClientId) === seat) unit.ClientId = account;
    }
    included.push(fid);
  }
  return included;
}
