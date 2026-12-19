// A growing big-endian byte buffer for one N64 segment, with labels and pointer fixups
// (segmented addresses 0xSS000000 + offset, filled in by done()). Plain Uint8Array: runs in the
// browser and in Node.

export class Segment {
  constructor(segment = 0x0E, initial = 1 << 20) {
    this.segment = segment;
    this.buf = new Uint8Array(initial);
    this.dv = new DataView(this.buf.buffer);
    this.n = 0;
    this.labels = new Map();
    this.fixups = [];
  }
  grow(k) {
    if (this.n + k <= this.buf.length) return;
    const b = new Uint8Array(Math.max(this.buf.length * 2, this.n + k));
    b.set(this.buf.subarray(0, this.n));
    this.buf = b;
    this.dv = new DataView(b.buffer);
  }
  align(a) { this.grow(a); while (this.n % a) this.buf[this.n++] = 0; return this; }
  label(name) {
    if (this.labels.has(name)) throw new Error(`label ${name} twice`);
    this.labels.set(name, this.n);
    return this;
  }
  has(name) { return this.labels.has(name); }
  // labels this segment lacks are looked up in `ext` (another Segment) when the pointers are filled in
  setExt(seg) { this.ext = seg; return this; }
  u8(v) { this.grow(1); this.buf[this.n++] = v & 0xFF; return this; }
  u16(v) { this.grow(2); this.dv.setUint16(this.n, v & 0xFFFF); this.n += 2; return this; }
  s16(v) {
    this.grow(2);
    const r = Math.round(v);
    if (!(r >= -32768 && r <= 32767)) throw new Error(`s16 out of range: ${v}`);
    this.dv.setInt16(this.n, r); this.n += 2; return this;
  }
  u32(v) { this.grow(4); this.dv.setUint32(this.n, v >>> 0); this.n += 4; return this; }
  bytes(b) { this.grow(b.length); this.buf.set(b, this.n); this.n += b.length; return this; }
  zeros(k) { this.grow(k); this.buf.fill(0, this.n, this.n + k); this.n += k; return this; }
  // a segmented pointer to a label (+ add bytes), resolved in done()
  ref(name, add = 0) { this.fixups.push({ at: this.n, name, add }); return this.u32(0); }
  refAt(at, name, add = 0) { this.fixups.push({ at, name, add }); return this; }
  put32(at, v) { this.dv.setUint32(at, v >>> 0); return this; }
  put16(at, v) { this.dv.setUint16(at, v & 0xFFFF); return this; }
  offset(name) {
    if (!this.labels.has(name)) throw new Error(`no label ${name}`);
    return this.labels.get(name);
  }
  address(name) {
    // a label of another segment (`ext`: a streamed page's display lists use the resident blob's textures)
    if (!this.labels.has(name) && this.ext && this.ext.has(name)) return this.ext.address(name);
    return ((this.segment << 24) | this.offset(name)) >>> 0;
  }
  done() {
    for (const f of this.fixups) this.dv.setUint32(f.at, (this.address(f.name) + f.add) >>> 0);
    return this.buf.slice(0, this.n);
  }
}
