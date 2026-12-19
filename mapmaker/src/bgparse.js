// Reader for Perfect Dark N64 bg_*.seg files (layout from port/src/preprocess/filebg.c).
import { inflate1173 as inflateZ } from './rom.js';

// sections may be stored without the 1173 magic (the port copies those as they are)
const inflate1173 = (b) => (b.length > 1 && (b.readUInt16BE(0) === 0x1173 || b.readUInt16BE(0) === 0x1172) ? inflateZ(b) : { data: Buffer.from(b) });

const BASE = 0x0f000000;

export function parseBg(d) {
  const infsize = d.readUInt32BE(0), s1cmp = d.readUInt32BE(4), primcmp = d.readUInt32BE(8);
  const prim = inflate1173(d.subarray(12, 12 + primcmp)).data;
  const u32 = (o) => prim.readUInt32BE(o);
  const ptrRooms = u32(4) - BASE, ptrPortals = u32(8) - BASE, ptrCmds = u32(12) - BASE, ptrLights = u32(16) ? u32(16) - BASE : 0;
  // rooms: 20 bytes each, entry 0 is a dummy
  const rooms = [];
  for (let j = 1; ; j++) {
    const o = ptrRooms + 20 * j, p = prim.readUInt32BE(o);
    if (!p) break;
    rooms.push({ index: j, addr: p, pos: [prim.readFloatBE(o + 4), prim.readFloatBE(o + 8), prim.readFloatBE(o + 12)],
      lightMin: prim[o + 16], lightMax: prim[o + 17], drawnwith: prim.readUInt16BE(o + 18) });
  }
  // portals: 8 bytes each, terminated by verticesoffset == 0
  const portals = [];
  let po = ptrPortals;
  for (; prim.readUInt16BE(po) !== 0; po += 8)
    portals.push({ vtxOffset: prim.readUInt16BE(po), room1: prim.readInt16BE(po + 2), room2: prim.readInt16BE(po + 4), flags: prim[po + 6], raw: prim.subarray(po, po + 8) });
  // bgcmds follow in prim at ptrCmds: 8 bytes (type u8, len u8, pad u16, param u32), 0 terminates
  const cmds = [];
  for (let o = ptrCmds; o + 8 <= prim.length; o += 8) {
    const type = prim[o]; if (type === 0) break;
    cmds.push({ type, len: prim[o + 1], param: prim.readUInt32BE(o + 4) });
  }
  // rooms' zipped data sits after the primary, addressed as BASE + infsize + k
  const rel = (addr) => 12 + primcmp + (addr - BASE - infsize);
  const roomEnds = rooms.map((r, i) => (i + 1 < rooms.length ? rooms[i + 1].addr : prim.readUInt32BE(ptrRooms + 20 * (r.index + 1))));
  rooms.forEach((r, i) => {
    const a = rel(r.addr), b = rel(roomEnds[i]);
    r.zipped = d.subarray(a, b);
    try { r.gfx = inflate1173(r.zipped).data; } catch (e) { r.err = String(e); }
  });
  // section 2/3
  let off = 12 + s1cmp;
  const s2inf = d.readUInt16BE(off) & 0x7fff, s2cmp = d.readUInt16BE(off + 2);
  const s2 = inflate1173(d.subarray(off + 4, off + 4 + s2cmp)).data;
  off += 4 + s2cmp; off = (off + 3) & ~3 ? off : off;
  return { infsize, s1cmp, primcmp, prim, ptrs: { ptrRooms, ptrPortals, ptrCmds, ptrLights }, rooms, portals, cmds,
    texIds: Array.from({ length: s2.length >> 1 }, (_, i) => s2.readUInt16BE(i * 2)), s2inf, s3off: off, size: d.length, s3off: off, portalVtxStart: po + 8 };
}

/** Decode a room's gfxdata header + blocks + vertices. */
export function parseRoom(room) {
  const g = room.gfx, base = room.addr;
  const hdr = {
    vertices: g.readUInt32BE(0) - base, colours: g.readUInt32BE(4) - base,
    opa: g.readUInt32BE(8) ? g.readUInt32BE(8) - base : 0, xlu: g.readUInt32BE(12) ? g.readUInt32BE(12) - base : 0,
    lightsIndex: g.readInt16BE(16), numLights: g.readInt16BE(18), numVertices: g.readInt16BE(20), numColours: g.readInt16BE(22),
  };
  const blocks = [];
  for (let o = 24; o + 20 <= Math.min(hdr.vertices, hdr.colours); o += 20) {
    const type = g[o];
    if (type > 1) break;
    blocks.push({ off: o, type, next: g.readUInt32BE(o + 4) ? g.readUInt32BE(o + 4) - base : 0, gdl: g.readUInt32BE(o + 8) ? g.readUInt32BE(o + 8) - base : 0,
      vertices: g.readUInt32BE(o + 12) - base, colours: g.readUInt32BE(o + 16) - base });
  }
  const verts = [];
  for (let i = 0; i < hdr.numVertices; i++) {
    const o = hdr.vertices + 12 * i;
    verts.push({ x: g.readInt16BE(o), y: g.readInt16BE(o + 2), z: g.readInt16BE(o + 4), flag: g[o + 6], color: g[o + 7], s: g.readInt16BE(o + 8), t: g.readInt16BE(o + 10) });
  }
  return { hdr, blocks, verts };
}
