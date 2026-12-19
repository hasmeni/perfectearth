// Writer for bg_*_padsZ (inflated layout), after tools/assetmgr/mkpads of the decompilation.
import { Writer, align } from './zip.js';

const F = {
  INTPOS: 0x1, UPX: 0x2, UPY: 0x4, UPZ: 0x8, UPINV: 0x10, LOOKX: 0x20, LOOKY: 0x40, LOOKZ: 0x80, LOOKINV: 0x100,
  BBOX: 0x200,
};

/**
 * pads: [{ pos:[x,y,z], up:[x,y,z], dir:[x,y,z], bbox?:{xmin,xmax,ymin,ymax,zmin,zmax} }]
 * waypoints: [{ pad, waygroup, neighbours:[wpIndex...] }], waygroups: [{ neighbours:[groupIndex...] }]
 * Room is left unset (0x3ff): the game finds it from the position at load.
 */
export function buildPads({ pads, waypoints = [], waygroups = [] }) {
  // --- pad records
  // The compact form of mkpads: whole-number positions (INTPOS), and an up or look vector along an axis kept as a
  // flag instead of three floats. A waypoint pad is then 12 bytes instead of 40, which matters because each pad's
  // offset is 16 bits: the pad table must end below 64 KB.
  const axisFlags = (v, X, Y, Z, INV) => {
    const [x, y, z] = v, ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    if (ax === 1 && !y && !z) return X | (x < 0 ? INV : 0);
    if (!x && ay === 1 && !z) return Y | (y < 0 ? INV : 0);
    if (!x && !y && az === 1) return Z | (z < 0 ? INV : 0);
    return 0;
  };
  const recs = pads.map((p) => {
    const w = new Writer(64);
    const bb = p.bbox;
    const hasBbox = bb && (bb.xmin !== -100 || bb.xmax !== 100 || bb.ymin !== -100 || bb.ymax !== 100 || bb.zmin !== -100 || bb.zmax !== 100);
    const pos = p.pos.map(Math.round);
    if (pos.some((v) => v < -32768 || v > 32767)) throw new Error(`pad at ${pos} is outside the 16-bit world`);
    const upF = axisFlags(p.up, F.UPX, F.UPY, F.UPZ, F.UPINV), lookF = axisFlags(p.dir, F.LOOKX, F.LOOKY, F.LOOKZ, F.LOOKINV);
    const flags = F.INTPOS | upF | lookF | (hasBbox ? F.BBOX : 0);
    w.u32(((flags << 14) | 0x3ff0 | 0) >>> 0);
    w.s16(pos[0]).s16(pos[1]).s16(pos[2]).u16(0);
    if (!upF) w.f32(p.up[0]).f32(p.up[1]).f32(p.up[2]);
    if (!lookF) w.f32(p.dir[0]).f32(p.dir[1]).f32(p.dir[2]);
    if (hasBbox) w.f32(bb.xmin).f32(bb.xmax).f32(bb.ymin).f32(bb.ymax).f32(bb.zmin).f32(bb.zmax);
    w.pad(4);
    return w.done();
  });
  const padStart = align(0x14 + pads.length * 2, 4);
  const offsets = new Writer(pads.length * 2 + 8);
  let pos = padStart;
  for (const r of recs) {
    if (pos > 0xffff) throw new Error(`${pads.length} pads do not fit the 64 KB pad table (16-bit offsets)`);
    offsets.u16(pos); pos += r.length;
  }
  offsets.pad(4);
  const padBlob = Buffer.concat([offsets.done(), ...recs]);

  // --- waypoints
  const wpStart = 0x14 + padBlob.length;
  const wpRecs = new Writer(256);
  const wpNeigh = new Writer(256);
  let npos = wpStart + waypoints.length * 0x10 + 0x10;
  for (const wp of waypoints) {
    wpRecs.u32(wp.pad).u32(npos).u32(wp.waygroup).u32(0);
    for (const n of wp.neighbours) wpNeigh.u32(n);
    wpNeigh.u32(0xffffffff);
    npos += wp.neighbours.length * 4 + 4;
  }
  wpRecs.u32(0xffffffff).u32(0).u32(0).u32(0);
  const wpBlob = Buffer.concat([wpRecs.done(), wpNeigh.done()]);

  // --- waygroups
  const wgStart = wpStart + wpBlob.length;
  const members = waygroups.map(() => []);
  waypoints.forEach((wp, i) => members[wp.waygroup].push(i));
  const wgRecs = new Writer(256), wgWp = new Writer(256), wgNeigh = new Writer(256);
  let wpos = wgStart + waygroups.length * 0x0c + 0x0c;
  const wgWpLen = members.reduce((s, m) => s + m.length * 4 + 4, 0);
  let nposg = wpos + wgWpLen;
  waygroups.forEach((g, i) => {
    wgRecs.u32(nposg).u32(wpos).u32(0);
    nposg += g.neighbours.length * 4 + 4;
    wpos += members[i].length * 4 + 4;
    for (const m of members[i]) wgWp.u32(m);
    wgWp.u32(0xffffffff);
    for (const n of g.neighbours) wgNeigh.u32(n);
    wgNeigh.u32(0xffffffff);
  });
  wgRecs.u32(0).u32(0).u32(0);
  const wgBlob = Buffer.concat([wgRecs.done(), wgWp.done(), wgNeigh.done()]);

  const coverStart = wgStart + wgBlob.length;
  const head = new Writer(0x14);
  head.u32(pads.length).u32(0).u32(wpStart).u32(wgStart).u32(coverStart);
  const out = Buffer.concat([head.done(), padBlob, wpBlob, wgBlob]);
  const padded = Buffer.alloc(align(out.length, 16));
  out.copy(padded);
  return padded;
}
