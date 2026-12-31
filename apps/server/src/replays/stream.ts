const MAX_BYTES = 96 * 1024 * 1024;
const MAX_FRAMES = 1_000_000;
export function invalid(): never {
  throw new Error('Invalid or unsupported official replay stream');
}

export class Reader {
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

export interface ReplayVisitor {
  position(id: number, now: number, x: number, z: number): void;
  command(
    id: number,
    now: number,
    code: number,
    extended: number | null,
    view: DataView,
    offset: number,
    size: number,
  ): void;
  frame?(type: number, subtype: number | null, now: number, reader: Reader): void;
}

function transforms(reader: Reader, now: number, visitor: ReplayVisitor) {
  reader.uint();
  reader.uint();
  for (let count = reader.uint(); count > 0; count--) {
    const id = reader.netId();
    let mask = reader.byte();
    if (mask === 0) {
      if (reader.byte() !== 2 || reader.byte() !== 0) invalid();
      mask = 0xff;
    }
    if ((mask & 7) !== 0 && (mask & 7) !== 7) invalid();
    if ((mask & 120) !== 0 && (mask & 120) !== 120) invalid();
    if (mask & 7) {
      const offset = reader.take(12);

      visitor.position(
        id,
        now,
        reader.view.getFloat32(offset, true),
        reader.view.getFloat32(offset + 8, true),
      );
    }
    if (mask & 120) reader.take(16);
    if (mask & 128) reader.take(12);
  }
}

function commands(reader: Reader, now: number, visitor: ReplayVisitor) {
  for (let groups = reader.uint(); groups > 0; groups--) {
    const id = reader.netId();
    for (let count = reader.uint(); count > 0; count--) {
      const code = reader.byte();
      const extended = code === 0xff ? reader.view.getUint16(reader.take(2)) : null;
      const size = reader.uint();
      const offset = reader.take(size);

      visitor.command(id, now, code, extended, reader.view, offset, size);
    }
  }
}

export function visitReplay(stream: Uint8Array, visitor: ReplayVisitor) {
  if (!stream.length || stream.length > MAX_BYTES) invalid();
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
      transforms(reader, time - start, visitor);
    } else if (start !== undefined && type === 0xd1 && subtype === 0) {
      commands(reader, time - start, visitor);
    } else {
      if (start !== undefined) visitor.frame?.(type, subtype, time - start, reader);
      reader.offset = reader.end;
    }
    if (reader.offset !== reader.end) invalid();
  }
  if (start === undefined) invalid();
}
