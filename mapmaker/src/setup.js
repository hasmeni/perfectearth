// Writer for a multiplayer arena setup (Ump_setup<name>Z, inflated layout).
// Command encodings are from src/include/intro.h and props.h of the decompilation.
import { Writer, align } from './zip.js';

const OBJFLAG_FALL = 0x00000001;
export const WEAPON_MPLOCATION00 = 240; // 240..249 are the ten weapon slots
export const MODEL_MULTI_AMMO_CRATE = 0x00c1;

function genericObject(w, type, scale, model, pad, flags, flags2, flags3, maxdamage) {
  w.u32(((scale << 16) | type) >>> 0).u32(((model << 16) | (pad & 0xffff)) >>> 0).u32(flags).u32(flags2).u32(flags3);
  for (let i = 0; i < 14; i++) w.u32(0);
  w.u32(maxdamage).u32(0).u32(0).u32(0x0fff0000);
}

function weapon(w, pad, weaponNum) {
  genericObject(w, 0x08, 0x0100, 0, pad, OBJFLAG_FALL, 0, 0, 1000);
  w.u32((weaponNum << 24) >>> 0).u32(0x00ffffff).u32(0);
}

function ammoCrateMulti(w, pad) {
  genericObject(w, 0x14, 0x0100, MODEL_MULTI_AMMO_CRATE, pad, OBJFLAG_FALL, 0, 0, 1000);
  for (let i = 0; i < 19; i++) w.u32(0xffff0000);
}

// path / ailist tail copied from the ROM's arenas: an empty path table, and the ailist
// that initialises simulants (mp_init_simulants, rebuild_teams, rebuild_squadrons, set_ailist, endlist).
function tail(base) {
  const w = new Writer(64);
  w.u32(0).u32(0);   // paths[0] = { NULL, 0 } (terminator)
  w.u32(0x00040000); // unregistered_func1 (endlist)
  w.bytes([0x01, 0x85, 0x01, 0x45, 0x01, 0x46, 0x00, 0x05, 0xfd, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00]); // func1000
  w.u32(base + 0x0c).u32(0x1000); // ailists[0] = { func1000, 0x1000 }
  w.u32(0).u32(0);                // ailists[1] = { NULL, 0 }
  w.pad(16);
  return w.done();
}

/**
 * spec: {
 *   spawnPads: [padIndex], weaponPads: [padIndex | {pad, slot}] (slot 0-9 = MPLOCATION00..09; default i % 10), ammoPads: [padIndex],
 *   hillPads: [padIndex], casePads: [[padIndex(case), [respawn pads]]...]
 * }
 */
export function buildSetup(spec) {
  const w = new Writer(4096);
  for (let i = 0; i < 8; i++) w.u32(0); // header, patched below
  const propsAt = w.length;
  // Any number of pickups: the i-th takes weapon slot i % 10 of the match's weapon set (the ROM's arenas place
  // one of each; a big outdoor map needs many). The game respawns each one after it is picked up.
  spec.weaponPads.forEach((p, i) => weapon(w, typeof p === 'object' ? p.pad : p, WEAPON_MPLOCATION00 + (typeof p === 'object' ? p.slot : i % 10)));
  for (const p of spec.ammoPads || []) ammoCrateMulti(w, p);
  w.u32(0x34); // endprops
  const introAt = w.length;
  for (const p of spec.spawnPads) w.u32(0x00).u32(p).u32(0);
  (spec.casePads || []).forEach(([cp, respawns], id) => {
    w.u32(0x09).u32(id).u32(cp);
    for (const r of respawns) w.u32(0x0a).u32(id).u32(r);
  });
  for (const p of spec.hillPads || []) w.u32(0x0b).u32(p);
  w.u32(0x05).u32(0x00); // outfit(OUTFIT_DEFAULT)
  w.u32(0x0c);           // endintro
  w.u32(0xffffffff);     // path00 = { -1 }
  const tailAt = w.length;
  w.bytes(tail(tailAt));
  w.patch32(0x0c, introAt);
  w.patch32(0x10, propsAt);
  w.patch32(0x14, tailAt);        // paths
  w.patch32(0x18, tailAt + 0x1c); // ailists
  const out = w.done();
  const padded = Buffer.alloc(align(out.length, 16));
  out.copy(padded);
  return padded;
}
