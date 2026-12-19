// Writer for bg_<name>.seg (the level geometry), uncompressed sections.
// Layout from port/src/preprocess/filebg.c and src/game/bg.c of the PD decompilation / PC port:
//   header 12 bytes | primary (rooms, bgcmds, portals) | room 1 | room 2 | ... | section 2 (texture ids) | section 3 (bboxes...)
// The port accepts a section without the 1173 magic and copies it as is, so nothing here is deflated.
import { Writer, align } from './zip.js';

const BASE = 0x0f000000;
const MAX_BLOCKS_PER_ROOM = 48; // bgLoadRoom keeps 50-entry arrays of block pointers

// The display list prologue every textured opaque block of the ROM's levels starts with.
const PROLOGUE = [
  [0xe7000000, 0x00000000], // pipe sync
  [0xba001402, 0x00100000],
  [0xb900031d, 0x0c182078],
  [0xfc26a004, 0x1f1093ff], // combiner: texture * shade
  [0xba001001, 0x00010000],
  [0xbb002801, 0xffffffff], // texture on
];
const AFTER_TEXTURE = [
  [0xba001102, 0x00000000],
  [0xba000c02, 0x00002000],
  [0xb7000000, 0x00002000], // geometry mode: cull back faces
];

/** Split a block's triangles into display list chunks of <= 16 distinct vertices and <= 4 triangles. */
function chunkTriangles(tris) {
  const chunks = [];
  let cur = null;
  const flush = () => { if (cur && cur.tris.length) chunks.push(cur); cur = null; };
  const keyOf = (v) => `${v.x},${v.y},${v.z},${v.s},${v.t},${v.c[0]},${v.c[1]},${v.c[2]}`;
  for (const tri of tris) {
    for (;;) {
      if (!cur) cur = { verts: [], keys: new Map(), tris: [] };
      const need = tri.filter((v) => !cur.keys.has(keyOf(v))).map(keyOf);
      const uniqueNeed = new Set(need).size;
      if (cur.tris.length < 4 && cur.verts.length + uniqueNeed <= 16) break;
      flush();
    }
    const idx = tri.map((v) => {
      const k = keyOf(v);
      if (!cur.keys.has(k)) { cur.keys.set(k, cur.verts.length); cur.verts.push(v); }
      return cur.keys.get(k);
    });
    cur.tris.push(idx);
  }
  flush();
  return chunks;
}

const q16 = (n) => Math.max(-32768, Math.min(32767, Math.round(n)));

/** Build one room's data. addr is the virtual address the room is loaded at. */
function buildRoom(room, addr) {
  const blocks = room.blocks.filter((b) => b.tris.length);
  if (blocks.length > MAX_BLOCKS_PER_ROOM) throw new Error(`room has ${blocks.length} blocks (max ${MAX_BLOCKS_PER_ROOM})`);
  const [px, py, pz] = room.pos;
  const vtxW = new Writer(4096), colW = new Writer(1024);
  const plan = blocks.map((b) => {
    const chunks = chunkTriangles(b.tris);
    const vStart = vtxW.length, cStart = colW.length;
    const placed = chunks.map((ch) => {
      const voff = vtxW.length - vStart, coff = colW.length - cStart;
      const colours = [];
      for (const v of ch.verts) {
        const key = v.c.join(',');
        let ci = colours.findIndex((c) => c.key === key);
        if (ci < 0) { ci = colours.length; colours.push({ key, rgb: v.c }); }
        v.ci = ci;
      }
      for (const v of ch.verts) {
        vtxW.s16(q16(v.x - px)).s16(q16(v.y - py)).s16(q16(v.z - pz)).u8(0).u8(v.ci * 4).s16(q16(v.s)).s16(q16(v.t));
      }
      for (const c of colours) colW.u8(c.rgb[0]).u8(c.rgb[1]).u8(c.rgb[2]).u8(255);
      return { ch, voff, coff, ncol: colours.length };
    });
    return { b, vStart, cStart, placed };
  });
  // layout
  const hdrLen = 24 + 20 * blocks.length;
  const vtxAt = align(hdrLen, 8);
  const colAt = vtxAt + align(vtxW.length, 8);
  let gdlAt = colAt + align(colW.length, 8);
  const gdls = plan.map((p) => {
    const g = new Writer(1024);
    for (const w of PROLOGUE) g.u32(w[0]).u32(w[1]);
    // 0xC0 texture command (texLoadFromGdl): smode<<22 | tmode<<20 | offset<<18 | subcmd; modes 0 wrap, 1 clamp, 2 mirror
    const mode = p.b.clamp ? 1 : 0;
    g.u32((0xc0000000 | (mode << 22) | (mode << 20) | (2 << 18) | 2) >>> 0).u32(p.b.texture & 0xfff);
    for (const w of AFTER_TEXTURE) g.u32(w[0]).u32(w[1]);
    for (const c of p.placed) {
      g.u32((0x07000000 | (((c.ncol - 1) << 2) << 16) | (c.ncol * 4)) >>> 0).u32((0x0d000000 | c.coff) >>> 0);
      const n = c.ch.verts.length;
      g.u32((0x04000000 | ((((n - 1) << 4) | 0) << 16) | (n * 12)) >>> 0).u32((0x0e000000 | c.voff) >>> 0);
      const t = c.ch.tris;
      const at = (i, k) => (t[i] ? t[i][k] : 0);
      const w0 = (0xb1000000 | (at(3, 2) << 12) | (at(2, 2) << 8) | (at(1, 2) << 4) | at(0, 2)) >>> 0;
      const w1 = ((at(3, 1) << 28) | (at(3, 0) << 24) | (at(2, 1) << 20) | (at(2, 0) << 16) | (at(1, 1) << 12) | (at(1, 0) << 8) | (at(0, 1) << 4) | at(0, 0)) >>> 0;
      g.u32(w0).u32(w1);
    }
    g.u32(0xb8000000).u32(0);
    const buf = g.done();
    const at = gdlAt;
    gdlAt += buf.length;
    return { buf, at };
  });
  const total = align(gdlAt, 16);
  const out = new Writer(total);
  out.u32(addr + vtxAt).u32(addr + colAt).u32(blocks.length ? addr + 24 : 0).u32(0);
  out.s16(-1).s16(0).s16(0).s16(0); // lightsindex, numlights, numvertices, numcolours (the last two are computed on load)
  plan.forEach((p, i) => {
    out.u32(0).u32(i + 1 < plan.length ? addr + 24 + 20 * (i + 1) : 0).u32(addr + gdls[i].at)
      .u32(addr + vtxAt + p.vStart).u32(addr + colAt + p.cStart);
  });
  out.pad(8);
  while (out.length < vtxAt) out.u8(0);
  out.bytes(vtxW.done()); out.pad(8);
  out.bytes(colW.done()); out.pad(8);
  for (const g of gdls) { while (out.length < g.at) out.u8(0); out.bytes(g.buf); }
  out.pad(16);
  // bounding box (local), over all vertices
  let bb = [32767, 32767, 32767, -32768, -32768, -32768];
  const vb = vtxW.done();
  for (let o = 0; o + 12 <= vb.length; o += 12) {
    for (let a = 0; a < 3; a++) { const v = vb.readInt16BE(o + 2 * a); if (v < bb[a]) bb[a] = v; if (v > bb[3 + a]) bb[3 + a] = v; }
  }
  if (!vb.length) bb = [0, 0, 0, 0, 0, 0];
  if (room.yRange) { // (world y) so a room with only ground still holds a player standing on it
    bb[1] = Math.min(bb[1], q16(room.yRange[0] - py));
    bb[4] = Math.max(bb[4], q16(room.yRange[1] - py));
  }
  return { data: out.done(), bbox: bb, textures: blocks.map((b) => b.texture) };
}

/**
 * rooms:   [{ pos:[x,y,z], blocks:[{ texture, tris:[[v,v,v]...] }] }]   v = { x,y,z (world), s,t (S10.5 texels), c:[r,g,b] }
 * portals: [{ room1, room2 (1-based room numbers), verts:[[x,y,z]...] }]   verts ordered so the normal faces room1
 * Returns a Buffer: the bg file.
 */
export function buildBg({ rooms, portals }) {
  const R = rooms.length;
  // primary
  const pv = new Writer(1024);
  const pp = new Writer(256);
  portals.forEach((p, i) => {
    pp.u16(i + 1).s16(p.room1).s16(p.room2).u8(0).u8(0);
    pv.u8(p.verts.length).u8(0).u8(0).u8(0);
    for (const v of p.verts) pv.f32(v[0]).f32(v[1]).f32(v[2]);
  });
  pp.u16(0).s16(0).s16(0).u8(0).u8(0); // portal terminator
  pv.u32(0);                           // portal vertex terminator
  const roomsAt = 24, cmdsAt = roomsAt + 20 * (R + 3), portalsAt = cmdsAt + 8;
  const primLen = align(portalsAt + pp.length + pv.length, 16);
  // rooms
  let cursor = BASE + primLen;
  const built = rooms.map((r) => { const b = buildRoom(r, cursor); cursor += b.data.length; return { ...b, addr: cursor - b.data.length }; });
  const endAddr = cursor;
  const prim = new Writer(primLen);
  prim.u32(0).u32(BASE + roomsAt).u32(BASE + portalsAt).u32(BASE + cmdsAt).u32(0).u32(0);
  for (let i = 0; i < 20; i++) prim.u8(0); // room 0 (dummy)
  rooms.forEach((r, i) => {
    prim.u32(built[i].addr).f32(r.pos[0]).f32(r.pos[1]).f32(r.pos[2]).u8(r.light?.[0] ?? 128).u8(r.light?.[1] ?? 255).u16(0);
  });
  prim.u32(endAddr); for (let i = 0; i < 16; i++) prim.u8(0); // end marker row
  for (let i = 0; i < 20; i++) prim.u8(0);                    // terminator row
  prim.u32(0).u32(0);                                          // bgcmds terminator
  prim.bytes(pp.done()).bytes(pv.done()).pad(16);
  const primBuf = prim.done();
  if (primBuf.length !== primLen) throw new Error(`primary size mismatch ${primBuf.length} vs ${primLen}`);
  // section 2: texture id list
  const texIds = [...new Set(built.flatMap((b) => b.textures))].sort((a, b) => a - b);
  const s2 = new Writer(64); for (const t of texIds) s2.u16(t);
  // section 3: bboxes, gfxdatalen/16, light counts
  const s3 = new Writer(64);
  built.forEach((b) => b.bbox.forEach((v) => s3.s16(v)));
  built.forEach((b) => s3.u16(Math.min(0xffff, Math.ceil((b.data.length * 2 + 0x400) / 16))));
  built.forEach(() => s3.u8(0));
  const roomBytes = Buffer.concat(built.map((b) => b.data));
  const head = new Writer(12);
  head.u32(primBuf.length).u32(primBuf.length + roomBytes.length).u32(primBuf.length);
  const s2h = new Writer(4); s2h.u16(s2.length).u16(s2.length);
  const s3h = new Writer(4); s3h.u16(s3.length).u16(s3.length);
  return Buffer.concat([head.done(), primBuf, roomBytes, s2h.done(), s2.done(), s3h.done(), s3.done()]);
}
