// Perfect Dark N64 ROM reader: byte order, file table, zlib files. No DOM, runs in Node 22+.
import { inflateRawSync } from 'node:zlib';

export const FILES_TABLE = 0x28080; // in the inflated data segment (ntsc-1.0 and ntsc-final)
export const DATA_SEG = 0x39850;    // ROM offset of the zipped data segment

/** Return a big-endian (z64) copy of any N64 dump (z64, v64, n64). */
export function toBigEndian(buf) {
  const b = buf[0];
  if (b === 0x80) return buf;
  const out = Buffer.from(buf);
  if (b === 0x37) { // v64: 16-bit byte swapped
    for (let i = 0; i + 1 < out.length; i += 2) { const t = out[i]; out[i] = out[i + 1]; out[i + 1] = t; }
  } else if (b === 0x40) { // n64: 32-bit word swapped (little endian)
    for (let i = 0; i + 3 < out.length; i += 4) {
      const a = out[i], b1 = out[i + 1];
      out[i] = out[i + 3]; out[i + 1] = out[i + 2]; out[i + 2] = b1; out[i + 3] = a;
    }
  } else throw new Error('Not an N64 ROM (first byte 0x' + b.toString(16) + ')');
  return out;
}

/** Inflate a PD "1173" compressed blob. Returns { data, unused } (unused = bytes after the stream). */
export function inflate1173(buf) {
  const h = buf.readUInt16BE(0);
  if (h !== 0x1173 && h !== 0x1172) throw new Error('not 1173/1172: 0x' + h.toString(16));
  const skip = h === 0x1173 ? 5 : 2;
  const data = inflateRawSync(buf.subarray(skip), { info: true });
  const used = data.engine.bytesWritten;
  return { data: data.buffer, unused: buf.length - skip - used };
}

export class PdRom {
  constructor(buf) {
    this.rom = toBigEndian(buf);
    this.data = inflate1173(this.rom.subarray(DATA_SEG, DATA_SEG + 0x200000)).data;
    this.offsets = [];
    for (let i = FILES_TABLE; ; i += 4) {
      const o = this.data.readUInt32BE(i);
      if (o === 0 && this.offsets.length) break;
      this.offsets.push(o);
    }
    const tbl = this.offsets[this.offsets.length - 1];
    this.names = [];
    for (let i = tbl; ; i += 4) {
      const o = this.rom.readUInt32BE(i);
      if (o === 0 && this.names.length) break;
      const a = tbl + o;
      this.names.push(this.rom.toString('latin1', a, this.rom.indexOf(0, a)));
    }
    this.byName = new Map(this.names.map((n, i) => [n, i]));
  }
  get fileCount() { return this.offsets.length - 1; }
  /** Raw (possibly still zipped) bytes of file index i. */
  raw(i) { return this.rom.subarray(this.offsets[i], this.offsets[i + 1]); }
  /** Bytes of a file by name; zipped files ("...Z" or 1173 magic) are inflated. */
  file(name) {
    const i = typeof name === 'number' ? name : this.byName.get(name);
    if (i === undefined) throw new Error('no such file: ' + name);
    const r = this.raw(i);
    return r.readUInt16BE(0) === 0x1173 ? inflate1173(r).data : Buffer.from(r);
  }
}
