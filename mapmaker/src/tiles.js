// Writer for bg_*_tilesZ (inflated layout), after tools/assetmgr/mktiles of the decompilation.
import { Writer, align } from './zip.js';

export const FLOORTYPE = { default: 0, wood: 1, stone: 2, carpet: 3, metal: 4, mud: 5, water: 6, dirt: 7, snow: 8 };
// Observed in the ROM's own levels: floors 0x1b, walls 0x1c.
export const TILE_FLOOR = 0x1b; // FLOOR1 | FLOOR2 | BLOCK_SIGHT | BLOCK_SHOOT
export const TILE_WALL = 0x1c;  // WALL | BLOCK_SIGHT | BLOCK_SHOOT
export const TILE_WALL_OPEN = 0x04; // wall that does not stop sight or bullets (fences, glass)
export const TILE_FLOOR_WATER = 0x0200 | 0x1b; // + UNDERWATER

function bboxIndices(v) {
  const idx = [0, 0, 0, 0, 0, 0];
  for (let i = 1; i < v.length; i++) {
    for (let a = 0; a < 3; a++) {
      if (v[i][a] < v[idx[a]][a]) idx[a] = i;
      if (v[i][a] > v[idx[3 + a]][a]) idx[3 + a] = i;
    }
  }
  return idx;
}

function tile(t) {
  const w = new Writer(14 + 6 * t.verts.length);
  const bb = bboxIndices(t.verts);
  w.u8(0).u8(t.verts.length).u16(t.flags).u16(t.floortype ?? 0);
  for (const i of bb) w.u8(i);
  w.u16(t.floorcol ?? 0x0888);
  for (const v of t.verts) w.s16(v[0]).s16(v[1]).s16(v[2]);
  return w.done();
}

/** rooms: array indexed by room number (0 = empty dummy). Each room: array of {verts:[[x,y,z]...], flags, floortype}. */
export function buildTiles(rooms) {
  const blobs = rooms.map((r) => Buffer.concat(r.map(tile)));
  const head = new Writer(8 + 4 * rooms.length);
  head.u32(rooms.length);
  let pos = 4 + 4 * rooms.length + 4;
  for (const b of blobs) { head.u32(pos); pos += b.length; }
  head.u32(pos);
  const out = Buffer.concat([head.done(), ...blobs]);
  const padded = Buffer.alloc(align(out.length, 16));
  out.copy(padded);
  return padded;
}
