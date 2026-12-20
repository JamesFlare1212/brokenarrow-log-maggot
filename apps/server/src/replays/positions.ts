import { object } from '@ba/shared';

export interface ReplayPositions {
  positions: Record<string, { x: number; z: number; ageSeconds: number }>;
  refunds: Record<string, number>;
  tracks?: Record<string, number[]>;
}

const MAX_BYTES = 96 * 1024 * 1024;
const MAX_FRAMES = 1_000_000;
const MAX_UNITS = 100_000;
const MAX_DURATION = 24 * 60 * 60;
const MAX_AGE_MS = 5_000;
const MAX_CLOCK_SKEW_MS = 2_000;

function invalid(): never {
  throw new Error('Invalid or unsupported official replay stream');
}

class Reader {
  offset = 0;
  end: number;
  readonly view: DataView;

  constructor(bytes: Uint8Array) {
    this.end = bytes.length;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  take(length: number) {
    const start = this.offset;
    this.offset += length;
    if (this.offset > this.end) invalid();
    return start;
  }

  byte() {
    return this.view.getUint8(this.take(1));
  }

  uint() {
    let value = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const byte = this.byte();
      if (shift === 28 && byte > 15) invalid();
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    return invalid();
  }

  netId() {
    const encoded = this.uint();
    return (encoded >>> 1) ^ -(encoded & 1);
  }
}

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

function transforms(reader: Reader, now: number, meta: ReturnType<typeof metadata>) {
  reader.uint();
  reader.uint();
  for (let count = reader.uint(); count > 0; count--) {
    const victim = meta.victims.get(reader.netId());
    let mask = reader.byte();
    if (mask === 0) {
      if (reader.byte() !== 2 || reader.byte() !== 0) invalid();
      mask = 0xff;
    }
    if ((mask & 7) !== 0 && (mask & 7) !== 7) invalid();
    if ((mask & 120) !== 0 && (mask & 120) !== 120) invalid();
    if (mask & 7) {
      const offset = reader.take(12);
      if (victim) {
        const x = reader.view.getFloat32(offset, true);
        const z = reader.view.getFloat32(offset + 8, true);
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
      }
    }
    if (mask & 120) reader.take(16);
    if (mask & 128) reader.take(12);
  }
}

function commands(
  reader: Reader,
  now: number,
  meta: ReturnType<typeof metadata>,
  output: ReplayPositions,
) {
  for (let groups = reader.uint(); groups > 0; groups--) {
    const id = reader.netId();
    for (let count = reader.uint(); count > 0; count--) {
      const code = reader.byte();
      const extended = code === 0xff ? reader.view.getUint16(reader.take(2)) : null;
      const size = reader.uint();
      const offset = reader.take(size);
      if (code === 18 && size === 8) {
        const spawn = meta.refundable.get(id);
        const second = now / 1000;
        if (spawn !== undefined && second >= spawn && second <= meta.duration)
          output.refunds[id] ??= second;
      }
      if (extended !== 0xff || size !== 11 || reader.view.getUint8(offset) !== 1) continue;
      const victim = meta.victims.get(id);
      if (
        !victim ||
        victim.killer !== reader.view.getUint32(offset + 1, true) ||
        Math.abs(now - victim.time * 1000) > MAX_CLOCK_SKEW_MS
      )
        continue;
      meta.victims.delete(id);
      if (
        victim.observed === undefined ||
        victim.x === undefined ||
        victim.z === undefined ||
        now - victim.observed > MAX_AGE_MS
      )
        continue;
      if (victim.trail && victim.trail.length >= 6) {
        (output.tracks ??= {})[id] = victim.trail;
      }
      output.positions[id] = {
        x: victim.x,
        z: victim.z,
        ageSeconds: (now - victim.observed) / 1000,
      };
    }
  }
}

export function decodeReplayPositions(stream: Uint8Array, replay: unknown): ReplayPositions {
  if (!stream.length || stream.length > MAX_BYTES) invalid();
  const meta = metadata(replay);
  const output: ReplayPositions = { positions: {}, refunds: {} };
  const reader = new Reader(stream);
  let start: number | undefined;
  let previous = 0;
  let frames = 0;
  while (reader.offset < stream.length) {
    reader.end = stream.length;
    if (++frames > MAX_FRAMES || reader.byte() !== 10) invalid();
    const length = reader.uint();
    reader.end = reader.offset + length;
    if (reader.end > stream.length) invalid();
    let tag = reader.byte();
    let time = 0;
    if (tag === 16) {
      time = reader.uint();
      tag = reader.byte();
    }
    if (tag !== 26 || time < previous) invalid();
    previous = time;
    const size = reader.uint();
    if (reader.offset + size !== reader.end) invalid();
    const type = reader.byte();
    const subtype = type === 0xd6 ? null : reader.byte();
    const payload = reader.view.getUint16(reader.take(2), true);
    if (reader.offset + payload !== reader.end) invalid();
    if (type === 0 && subtype === 0x98 && payload === 1 && reader.byte() === 20) {
      if (start !== undefined) invalid();
      start = time;
    } else if (start !== undefined && type === 0xd6) {
      transforms(reader, time - start, meta);
    } else if (start !== undefined && type === 0xd1 && subtype === 0) {
      commands(reader, time - start, meta, output);
    } else {
      reader.offset = reader.end;
    }
    if (reader.offset !== reader.end) invalid();
  }
  if (start === undefined) invalid();
  return output;
}
