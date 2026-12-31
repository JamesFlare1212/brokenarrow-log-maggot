import { describe, expect, it } from 'vitest';
import { decodeReplayPositions } from '../apps/server/src/replays/positions';

import { start, transform, death, refund, stream } from './replay-stream-fixture';
const details = {
  UnitDeaths: [{ VictimNetId: '173432', KillerNetId: '173417', Time: '1797522382' }],
  FightStatistic: {
    StartTime: '1797522316',
    TotalPlayTimeInSec: '2507',
    Data: { 1: { UnitData: { 173428: { SpawnTime: '1797522318', WasRefunded: true } } } },
  },
};
const expected = {
  positions: { 173432: { x: 5644.8837890625, z: 1307.7109375, ageSeconds: 0.099 } },
  refunds: { 173428: 99.4 },
};

describe('official replay stream', () => {
  it('uses the last transform before death and the gameplay clock for refunds', () => {
    const laterMovement = '0a1c10e0e1071a16d61300010101f09515070000803f0000004000004040';
    const bytes = Buffer.from('0000' + start + transform + death + laterMovement + refund, 'hex');
    expect(decodeReplayPositions(bytes.subarray(2), { details })).toEqual(expected);
  });

  it('accepts the numeric replay_model.json equivalent of the API metadata', () => {
    const model = {
      Details: {
        UnitDeaths: [{ VictimNetId: 173432, KillerNetId: 173417, Time: 1797522382 }],
        FightStatistic: {
          StartTime: 1797522316,
          TotalPlayTimeInSec: 2507,
          Data: { 1: { UnitData: { 173428: { SpawnTime: 1797522318, WasRefunded: true } } } },
        },
      },
    };
    expect(decodeReplayPositions(stream, model)).toEqual(expected);
  });

  it('rejects unconfirmed kills, clock mismatches and refunds absent from the official roster', () => {
    for (const change of [{ KillerNetId: '123' }, { VictimNetId: '123' }, { Time: '1797522392' }]) {
      expect(
        decodeReplayPositions(stream, {
          details: {
            UnitDeaths: [{ ...details.UnitDeaths[0], ...change }],
            FightStatistic: { ...details.FightStatistic, Data: {} },
          },
        }),
      ).toEqual({ positions: {}, refunds: {} });
    }
  });

  it('omits missing, stale or non-finite positions without inventing coordinates', () => {
    for (const update of [
      '',
      transform.replace('98e007', '98a007'),
      transform.replace('1267b045', '0000c07f'),
    ]) {
      const bytes = Buffer.from(start + update + death + refund, 'hex');
      expect(decodeReplayPositions(bytes, { details })).toEqual({
        positions: {},
        refunds: expected.refunds,
      });
    }
  });

  it('bounds nested lengths, varints, transform flags, event order and metadata counts', () => {
    for (const damaged of [
      '',
      transform + death,
      start + '0affffffffff7f',
      start + transform.slice(0, -2),
      start + transform.replace('d62800', 'd62a00'),
      start + transform.replace('f095157f', 'f0951575'),
      start + death.replace('ff00ff0b', 'ff00ff1b'),
      start + refund + death,
    ]) {
      expect(() => decodeReplayPositions(Buffer.from(damaged, 'hex'), { details })).toThrow(
        'Invalid or unsupported',
      );
    }
    expect(() =>
      decodeReplayPositions(stream, { details: { ...details, UnitDeaths: Array(100_001) } }),
    ).toThrow('Invalid or unsupported');
  });
});
