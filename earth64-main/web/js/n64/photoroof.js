// The photo on roofs, sharp: a roof's part of the orthophoto as a grid of 64 x 64 CI4 tiles (one TMEM load
// each) at up to the photo's own resolution, projected straight down onto any roof faces (flat roofs, and
// steep landmark roofs whose patterned tiles the photo shows -- a cathedral's glazed zigzag roof).
//   const pr = photoRoofs(blds, P, ctx)           // once per level: picks the texel size for the budget
//   pr.tiles(b) -> [{ label, x0, z0, x1, z1 }] | null   the building's tiles (made on first use)
//   pr.emit(b, polys3, colFn, emitTri)           clips each planar 3D polygon to the tiles and emits it
import { makeSampler, packTexels } from './texture.js';
import { clipHalf, triangulate3 } from './roofs.js';
import { signedArea } from './geom.js';

const TILE = 64;
const samplers = new WeakMap();

export function photoRoofs(blds, P, ctx, { want = () => false, budget = 200000, minTexelM = 0.14, maxTexelM = 0.7 } = {}) {
  if (!P.img || !P.imgX) return { tiles: () => null, emit: () => 0, texelM: 0 };
  if (!samplers.has(P.img)) samplers.set(P.img, makeSampler(P.img));
  const sampler = samplers.get(P.img);
  const photoM = (P.W / P.img.width) * P.mpu;
  // the texel size: as sharp as the photo when the budget allows (bytes per tile: 2048 + 32 palette)
  const cand = blds.filter(want);
  const fixed = cand.filter((b) => b.photoPitched).reduce((a, b) => a + Math.ceil((b.x1 - b.x0) * P.mpu / (TILE * photoM)) * Math.ceil((b.z1 - b.z0) * P.mpu / (TILE * photoM)) * 2080, 0);
  const areaM = cand.filter((b) => !b.photoPitched).reduce((a, b) => a + (b.x1 - b.x0) * (b.z1 - b.z0) * P.mpu * P.mpu, 0);
  const tiles = Math.max(1, Math.floor(budget / 2080));
  let texelM = Math.max(minTexelM, photoM * 0.95, Math.sqrt(areaM / (tiles * TILE * TILE)) * 1.25);
  texelM = Math.min(maxTexelM, texelM);
  let left = budget + fixed;
  const made = new Map();
  const tilesOf = (b) => {
    if (made.has(b)) return made.get(b);
    // (landmark roofs at the photo's own resolution)
    const tU = (b.photoPitched ? Math.max(minTexelM, photoM) : texelM) / P.mpu, span = TILE * tU;
    const nx = Math.max(1, Math.ceil((b.x1 - b.x0) / span)), nz = Math.max(1, Math.ceil((b.z1 - b.z0) / span));
    const cost = nx * nz * 2080;
    let out = null;
    if (cost <= left) {
      left -= cost;
      out = [];
      // centred grid: tile k covers [ox + k*span, ox + (k+1)*span]
      const ox = (b.x0 + b.x1) / 2 - (nx * span) / 2, oz = (b.z0 + b.z1) / 2 - (nz * span) / 2;
      const fp = Math.max(1, P.imgX(ox + tU) - P.imgX(ox));
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x0 = ox + i * span, z0 = oz + j * span;
        const rgb = new Float32Array(TILE * TILE * 3);
        for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
          const wx = x0 + (x + 0.5) * tU, wz = z0 + (y + 0.5) * tU;
          let c = sampler.sample(P.imgX(wx), P.imgZ(wz), fp);
          const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
          c = c.map((v) => Math.max(0, Math.min(255, (l + (v - l) * 1.15 - 128) * 1.06 + 132)));
          rgb.set(c, (y * TILE + x) * 3);
        }
        const label = `rph_${String(b.id).replace(/[^A-Za-z0-9_]/g, '_')}_${i}_${j}`;
        ctx.texData(label, packTexels(rgb, TILE, TILE, 'ci4'));
        out.push({ label, x0, z0, x1: x0 + span, z1: z0 + span });
      }
    }
    made.set(b, out);
    return out;
  };
  // polys3: planar polygons (CCW from above); colFn(x, y, z) -> [r, g, b]; emitTri(matLabel, [v, v, v])
  const emit = (b, polys3, colFn, emitTri, mkMat) => {
    const ts = tilesOf(b);
    if (!ts) return -1;
    let n = 0;
    for (const t of ts) {
      const m = mkMat(t.label);
      for (const poly of polys3) {
        let pc = clipHalf(poly, 1, 0, t.x1);
        pc = clipHalf(pc, -1, 0, -t.x0);
        pc = clipHalf(pc, 0, 1, t.z1);
        pc = clipHalf(pc, 0, -1, -t.z0);
        if (pc.length < 3 || Math.abs(signedArea(pc.map((p) => [p[0], p[2]]))) < 4) continue;
        const S = (x) => Math.max(0.5, Math.min(TILE - 0.5, ((x - t.x0) / (t.x1 - t.x0)) * TILE));
        const T = (z) => Math.max(0.5, Math.min(TILE - 0.5, ((z - t.z0) / (t.z1 - t.z0)) * TILE));
        const ring = signedArea(pc.map((p) => [p[0], p[2]])) > 0 ? pc : pc.slice().reverse();
        for (const tri of triangulate3(ring)) {
          const vs = tri.map((k) => { const p = ring[k]; return { x: Math.round(p[0]), y: Math.round(p[1]), z: Math.round(p[2]), s: S(p[0]), t: T(p[2]), c: colFn(p[0], p[1], p[2]) }; });
          n += emitTri(m, vs);
        }
      }
    }
    return n;
  };
  return { tiles: tilesOf, emit, texelM };
}
