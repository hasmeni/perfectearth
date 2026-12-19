// PD "1173" container: 0x11 0x73, 24-bit inflated length, then a raw deflate stream.
import { deflateRawSync } from 'node:zlib';

export function zip1173(buf) {
  const body = deflateRawSync(buf, { level: 9 });
  const out = Buffer.alloc(5 + body.length + 4); // a few spare zero bytes, as in the ROM
  out.writeUInt16BE(0x1173, 0);
  out.writeUIntBE(buf.length, 2, 3);
  body.copy(out, 5);
  return out;
}

export const align = (n, a) => (n + a - 1) & ~(a - 1);

/** Big-endian byte writer with a growable buffer. */
export class Writer {
  constructor(size = 1024) { this.b = Buffer.alloc(size); this.o = 0; }
  _need(n) { if (this.o + n > this.b.length) { const nb = Buffer.alloc(Math.max(this.b.length * 2, this.o + n)); this.b.copy(nb); this.b = nb; } }
  u8(v) { this._need(1); this.b.writeUInt8(v & 0xff, this.o); this.o += 1; return this; }
  u16(v) { this._need(2); this.b.writeUInt16BE(v & 0xffff, this.o); this.o += 2; return this; }
  s16(v) { this._need(2); this.b.writeInt16BE(v, this.o); this.o += 2; return this; }
  u32(v) { this._need(4); this.b.writeUInt32BE(v >>> 0, this.o); this.o += 4; return this; }
  s32(v) { this._need(4); this.b.writeInt32BE(v, this.o); this.o += 4; return this; }
  f32(v) { this._need(4); this.b.writeFloatBE(v, this.o); this.o += 4; return this; }
  bytes(buf) { this._need(buf.length); Buffer.from(buf).copy(this.b, this.o); this.o += buf.length; return this; }
  pad(a) { while (this.o % a) this.u8(0); return this; }
  patch32(at, v) { this.b.writeUInt32BE(v >>> 0, at); }
  get length() { return this.o; }
  done() { return this.b.subarray(0, this.o); }
}
