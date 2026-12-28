import { object } from '@ba/shared';
import { invalid, visitReplay } from './stream';

export interface ReplayPositions {
  positions: Record<string, { x: number; z: number; ageSeconds: number }>;
  refunds: Record<string, number>;
  tracks?: Record<string, number[]>;
}

const MAX_UNITS = 100_000;
const MAX_DURATION = 24 * 60 * 60;
const MAX_AGE_MS = 5_000;
const MAX_CLOCK_SKEW_MS = 2_000;

function integer(value: unknown) {
  if (typeof value === 'string' && /^\d{1,15}$/.test(value)) return Number(value);
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : NaN;
}

interface Victim {
  killer: number;
  time: number;
  observed?: number;
  x?: number;
  z?: number;
  trail?: number[];
}

function metadata(replay: unknown) {
  const raw = object(replay);
  const details = object(raw.details ?? raw.Details);
  const stats = object(details.FightStatistic);
  const start = integer(stats.StartTime);
  const duration = integer(stats.TotalPlayTimeInSec);
  const events = details.UnitDeaths;
  if (
    !Number.isFinite(start) ||
    !(duration > 0 && duration <= MAX_DURATION) ||
    !Array.isArray(events) ||
    events.length > MAX_UNITS
  )
    invalid();
  const victims = new Map<number, Victim>();
  for (const rawEvent of events) {
    const event = object(rawEvent);
    const id = integer(event.VictimNetId);
    const killer = integer(event.KillerNetId);
    const time = integer(event.Time) - start;
    if (!(id > 0 && killer >= 0 && time >= 0 && time <= duration)) continue;
    if (victims.has(id)) invalid();
    victims.set(id, { killer, time });
  }
  const refundable = new Map<number, number>();
  const roster = Object.values(object(stats.Data));
  if (roster.length > 100) invalid();
  let units = 0;
  for (const player of roster) {
    for (const [key, rawUnit] of Object.entries(object(object(player).UnitData))) {
      if (++units > MAX_UNITS) invalid();
      const unit = object(rawUnit);
      const id = integer(key);
      const spawn = integer(unit.SpawnTime) - start;
      if (unit.WasRefunded === true && id > 0 && spawn >= 0 && spawn <= duration)
        refundable.set(id, spawn);
    }
  }
  return { victims, refundable, duration, samples: 0 };
}

export function decodeReplayPositions(stream: Uint8Array, replay: unknown): ReplayPositions {
  const meta = metadata(replay);
  const output: ReplayPositions = { positions: {}, refunds: {} };
  visitReplay(stream, {
    position(id, now, x, z) {
      const victim = meta.victims.get(id);
      if (!victim) return;
      victim.observed = Math.abs(x) <= 100_000 && Math.abs(z) <= 100_000 ? now : undefined;
      if (victim.observed !== undefined && meta.samples < 60_000 && now >= 0) {
        const trail = (victim.trail ??= []);
        const last = trail.length;
        if (
          !last ||
          (last < 1800 && (x - trail[last - 2]!) ** 2 + (z - trail[last - 1]!) ** 2 >= 40 ** 2)
        ) {
          trail.push(Math.round(now / 1000), Math.round(x), Math.round(z));
          meta.samples++;
        }
      }
      victim.x = x;
      victim.z = z;
    },
    command(id, now, code, extended, view, offset, size) {
      if (code === 18 && size === 8) {
        const spawn = meta.refundable.get(id);
        const second = now / 1000;
        if (spawn !== undefined && second >= spawn && second <= meta.duration)
          output.refunds[id] ??= second;
      }
      if (extended !== 0xff || size !== 11 || view.getUint8(offset) !== 1) return;
      const victim = meta.victims.get(id);
      if (
        !victim ||
        victim.killer !== view.getUint32(offset + 1, true) ||
        Math.abs(now - victim.time * 1000) > MAX_CLOCK_SKEW_MS
      )
        return;
      meta.victims.delete(id);
      if (
        victim.observed === undefined ||
        victim.x === undefined ||
        victim.z === undefined ||
        now - victim.observed > MAX_AGE_MS
      )
        return;
      if (victim.trail && victim.trail.length >= 6) {
        (output.tracks ??= {})[id] = victim.trail;
      }
      output.positions[id] = {
        x: victim.x,
        z: victim.z,
        ageSeconds: (now - victim.observed) / 1000,
      };
    },
  });
  return output;
}
