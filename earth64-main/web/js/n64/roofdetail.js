// Roof details as geometry (docs/LOOK.md v3): dormers on pitched / mansard roof faces (Paris zinc mansards
// get a row of them), chimneys, ridge caps. E = buildings.js's emitters (see landmarks.js).
import { hash32 } from './bstyle.js';
import { pointInPolygon } from './geom.js';

const DORMER_STYLES = new Set(['haussmann', 'vienna_stucco', 'plaster_generic', 'brick_warehouse', 'alpine_chalet', 'mediterranean']);

// dormers along one sloped roof face. face: { pts (3D, eave edge first), edge: { ax, az, ux, uz, nx, nz }
// (n = inwards, up the slope), slope, depth }, y0 = the eave height. reach: collision on / off.
export function dormers(b, E, face, y0, roofTex, roofMat, rt, reach) {
  const U = E.U;
  if (!DORMER_STYLES.has(b.style) || face.wall) return 0;
  const h = hash32(`${b.id}:dor`);
  const mansard = face.slope > 1.5;
  if (!mansard && h % 3 === 0) return 0; // (not every pitched roof has dormers)
  const e = face.edge;
  const ring = face.pts.map((p) => [p[0], p[2]]);
  const eaveLen = Math.hypot(face.pts[1][0] - face.pts[0][0], face.pts[1][2] - face.pts[0][2]);
  const spacing = (mansard ? 3.1 : 4.6 + (h % 3)) * U;
  const nD = Math.floor((eaveLen - 1.2 * U) / spacing);
  if (nD < 1) return 0;
  const w = (mansard ? 0.62 : 0.7) * U, hf = (mansard ? 1.5 : 1.25) * U, g = 0.5 * U;
  const d0 = (mansard ? 0.25 : 0.9) * U; // the front, this far up the slope from the eave line
  const slope = face.slope;
  const dTop = (hf + g) / slope;
  if (d0 + dTop > (face.depth || 0) * 0.98) return 0; // (not enough roof)
  const front = E.tex('d/dormer'), fm = E.mat('d/dormer', { cms: 2, cmt: 2 });
  let n = 0;
  const startOff = (eaveLen - (nD - 1) * spacing) / 2;
  for (let k = 0; k < nD; k++) {
    const a = startOff + k * spacing;
    const P = (along, inward, y) => [e.ax + e.ux * along + e.nx * inward, y, e.az + e.uz * along + e.nz * inward];
    const yb = y0 + slope * d0, H = yb + hf;
    // inside the face (the corners of its footprint)
    const corners = [P(a - w, d0, 0), P(a + w, d0, 0), P(a - w, d0 + dTop, 0), P(a + w, d0 + dTop, 0)];
    if (!corners.every((c) => pointInPolygon(c[0], c[2], ring))) continue;
    const out = [-e.nx, 0, -e.nz];
    const tint = b.tint.map((v) => Math.min(1, 0.35 + 0.65 * v));
    const c = (p3, nn, kk = 1, t = tint) => E.col(nn, p3[0], p3[1], p3[2], kk, t);
    // front: window (bottom yb .. H) + its little gable
    const A = P(a - w, d0, yb), B = P(a + w, d0, yb), C = P(a + w, d0, H), D = P(a - w, d0, H), G = P(a, d0, H + g);
    n += E.quad(b, fm, E.V(...A, 0.5, front.h - 0.5, c(A, out)), E.V(...B, front.w - 0.5, front.h - 0.5, c(B, out)), E.V(...C, front.w - 0.5, 4, c(C, out)), E.V(...D, 0.5, 4, c(D, out)), out);
    n += E.tri(b, fm, [E.V(...D, 0.5, 2, c(D, out)), E.V(...C, front.w - 0.5, 2, c(C, out)), E.V(...G, front.w / 2, 0.5, c(G, out))], out);
    // cheeks (vertical triangles down to where they meet the roof)
    const dd = hf / slope;
    for (const s of [-1, 1]) {
      const nn = [e.ux * s, 0, e.uz * s];
      const F0 = P(a + s * w, d0, yb), F1 = P(a + s * w, d0, H), Bk = P(a + s * w, d0 + dd, H);
      n += E.tri(b, roofMat, [E.V(...F0, 0, 30, c(F0, nn, 0.9, rt)), E.V(...F1, 0, 4, c(F1, nn, 0.9, rt)), E.V(...Bk, 20, 4, c(Bk, nn, 0.9, rt))], nn);
      // roof slope of the dormer: eave edge (front .. back at H), ridge (front .. back at H + g)
      const R0 = P(a, d0, H + g), R1 = P(a, d0 + dTop, H + g);
      const rn = [e.ux * s * g, w, e.uz * s * g].map((v, i, arr) => v / Math.hypot(...arr));
      const sw = (Math.hypot(w, g) / (2.4 * U)) * roofTex.w, sd = (dTop / (2.4 * U)) * roofTex.h;
      n += E.quad(b, roofMat, E.V(...F1, 0, 0, c(F1, rn, 1, rt)), E.V(...R0, sw, 0, c(R0, rn, 1, rt)), E.V(...R1, sw, sd, c(R1, rn, 1, rt)), E.V(...Bk, 0, sd * (dd / dTop), c(Bk, rn, 1, rt)), rn);
      if (reach) {
        // (the dormer's roof as one floor triangle per side; the cheeks are inside the main roof's slope)
        const R = (p3) => p3.map((v) => Math.round(v));
        E.collision([R(F1), R(R0), R(R1)], [0, 1, 0], 'dormer');
      }
    }
    if (reach) {
      const R = (p3) => p3.map((v) => Math.round(v));
      E.collision([R(A), R(B), R(C)], out, 'dormer'); E.collision([R(A), R(C), R(D)], out, 'dormer');
    }
  }
  return n;
}

// chimneys: boxes standing on the roof (roofY gives the roof height under them), sticking out above it
export function chimneys(b, E, roofY, reach) {
  const U = E.U;
  const areaM = b.areaU / (U * U);
  if (areaM < 40 || b.style === 'church_stone' || b.style === 'glass_tower' || b.style === 'modern_office' || b.lm) return 0;
  const h = hash32(`${b.id}:chim`);
  const want = Math.min(2, 1 + Math.floor(areaM / 400));
  const brick = /hamburg|north_germany|netherlands|nyc|usa/.test(b.region || '') || b.style === 'brick_warehouse' || b.style === 'brownstone';
  const texName = brick ? 'd/chimney' : 'd/chimney_plaster';
  const tex = E.tex(texName), mat = E.mat(texName, { cms: 0, cmt: 0 });
  const capM = E.plainMat();
  let n = 0, placed = 0;
  const spots = [];
  for (let k = 0; k < 30 && placed < want; k++) {
    const hk = hash32(`${b.id}:c${k}`);
    const fx = 0.12 + 0.76 * ((hk % 1000) / 1000), fz = 0.12 + 0.76 * (((hk >>> 10) % 1000) / 1000);
    const x = b.x0 + (b.x1 - b.x0) * fx, z = b.z0 + (b.z1 - b.z0) * fz;
    const hw = (0.32 + ((hk >>> 20) % 3) * 0.08) * U, hd = 0.42 * U;
    const cs = [[x - hw, z - hd], [x + hw, z - hd], [x + hw, z + hd], [x - hw, z + hd]];
    if (!cs.every(([cx, cz]) => pointInPolygon(cx, cz, b.outer, b.holes))) continue;
    // away from the edges (inside by 1.2 m)
    const m = 1.2 * U;
    if (![[x - hw - m, z], [x + hw + m, z], [x, z - hd - m], [x, z + hd + m]].every(([cx, cz]) => pointInPolygon(cx, cz, b.outer, b.holes))) continue;
    if (spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 3 * U)) continue;
    const ys = cs.map(([cx, cz]) => roofY(b, cx, cz));
    const yLo = Math.min(...ys) - 0.2 * U, yHi = Math.max(...ys) + (1.1 + ((hk >>> 24) % 3) * 0.3) * U;
    if (yHi - yLo > 5 * U) continue;
    spots.push([x, z]);
    placed++;
    for (let i = 0; i < 4; i++) {
      const p = cs[i], q = cs[(i + 1) % 4];
      const ox = (p[0] + q[0]) / 2 - x, oz = (p[1] + q[1]) / 2 - z, ol = Math.hypot(ox, oz);
      const nn = [ox / ol, 0, oz / ol];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const sw = (len / U) * tex.w, th = ((yHi - yLo) / U) * tex.h;
      const col = (x3, y3, z3) => E.col(nn, x3, y3, z3, 1, [1, 1, 1]);
      n += E.quad(b, mat, E.V(p[0], yLo, p[1], 0, th, col(p[0], yLo, p[1])), E.V(q[0], yLo, q[1], sw, th, col(q[0], yLo, q[1])), E.V(q[0], yHi, q[1], sw, 0, col(q[0], yHi, q[1])), E.V(p[0], yHi, p[1], 0, 0, col(p[0], yHi, p[1])), nn);
      if (reach) {
        const R = (x3, y3, z3) => [Math.round(x3), Math.round(y3), Math.round(z3)];
        E.collision([R(p[0], yLo, p[1]), R(q[0], yLo, q[1]), R(q[0], yHi, q[1])], nn, 'chimney'); E.collision([R(p[0], yLo, p[1]), R(q[0], yHi, q[1]), R(p[0], yHi, p[1])], nn, 'chimney');
      }
    }
    // the cap: a dark slab a little wider
    const cw = hw + 0.08 * U, cd = hd + 0.08 * U, cy = yHi + 0.12 * U;
    const cc = [[x - cw, z - cd], [x + cw, z - cd], [x + cw, z + cd], [x - cw, z + cd]];
    const dark = (x3, y3, z3, nn) => E.col(nn, x3, y3, z3, 1, [0.42, 0.4, 0.38]);
    n += E.quad(b, capM, ...cc.map(([cx, cz]) => E.V(cx, cy, cz, 0, 0, dark(cx, cy, cz, [0, 1, 0]))), [0, 1, 0]);

    if (reach) {
      const R = (x3, z3) => [Math.round(x3), Math.round(yHi), Math.round(z3)];
      E.collision([R(...cs[0]), R(...cs[1]), R(...cs[2])], [0, 1, 0], 'chimney'); E.collision([R(...cs[0]), R(...cs[2]), R(...cs[3])], [0, 1, 0], 'chimney');
    }
    (b.obstacles ||= []).push([x, z, Math.max(hw, hd) + 0.6 * U]);
  }
  return n;
}
