// Climbers on walls: ivy (temperate Europe, the British Isles, North America, East Asia) and bougainvillea (the
// Mediterranean, the Middle East, the tropics, Mexico, Australia) as patches of leaf cards laid flat against a
// building's wall, a ragged top edge, bougainvillea with its magenta flower panicles (vg_bloom).
// Only where nothing else is on the wall: never within reach of a placed sign board (signs.js plan.placed: shop
// fascias, blades, plates, house numbers) or a prop kit wall item (propkit.js plan.items with `wall`), and only on
// stretches that face a yard / garden (soft ground in front) or, for bougainvillea, a pavement with no sign within
// 6 m (a blank side wall, a garden wall, not a shop front).
//   buildWallPlants({ blds, P, G, light, signs, props, groundY, emit(key, def, tri), mats, max }) -> { patches, tris }
import { MAT } from './ground.js';
import { REG } from './leafatlas.js';

const H = (x, z, s = 0) => { let h = Math.imul(Math.round(x) | 0, 73856093) ^ Math.imul(Math.round(z) | 0, 19349663) ^ Math.imul(s + 1, 83492791); h ^= h >>> 13; h = Math.imul(h, 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

const IVY = new Set(['eu', 'uk', 'nordic', 'us', 'ca', 'nz', 'ru']);
const BOUG = new Set(['mena', 'sasia', 'sea', 'latam', 'afr', 'au', 'tw', 'hk']);

export function climberKind(C, region) {
  if (!C || ['tundra', 'ice', 'alpine'].includes(C.biome)) return null;
  if (C.biome === 'mediterranean' || (BOUG.has(C.country) && C.temp > 16)) return 'bougainvillea';
  if (IVY.has(C.country) && ['temperate', 'boreal', 'steppe'].includes(C.biome)) return 'ivy';
  if (C.temp > 18) return 'bougainvillea';
  return null;
}

const SOFT = new Set([MAT.LAWN, MAT.GRASS, MAT.SOIL, MAT.DIRT, MAT.GRAVEL, MAT.FOREST, MAT.SCRUB, MAT.DRYGRASS]);
const PAVE = new Set([MAT.SIDEWALK, MAT.PLAZA, MAT.COBBLE]);

export function buildWallPlants({ blds, P, G, light, signs = [], props = [], groundY, emit, mats, max = 40, kind = null }) {
  const U = P.U, C = G.region.climate || {};
  kind = kind || climberKind(C, G.region);
  if (!kind) return { patches: 0, tris: 0, kind: null, spots: [] };
  // what is on the walls already: sign boards (corners, units) and prop kit wall items (metres)
  const boards = [];
  for (const s of signs) for (const c of s.corners || []) boards.push([c[0], c[2]]);
  const items = props.filter((it) => it.wall || it.roof || it.span).map((it) => [it.x * U, it.z * U]);
  const near = (x, z, list, r) => list.some(([a, b]) => Math.abs(a - x) < r && Math.abs(b - z) < r && Math.hypot(a - x, b - z) < r);
  const lit = (c, n, ao) => { const s = light.shade(n, { ao }); return c.map((v, q) => Math.max(0, Math.min(255, Math.round(v * s[q] * 1.35)))); };
  const V = (x, y, z, s, t, c) => ({ x: Math.round(x), y: Math.round(y), z: Math.round(z), s, t, r: c[0], g: c[1], b: c[2], a: 255 });
  const leafCol = kind === 'ivy' ? [58, 92, 46] : [76, 112, 50];
  const bloom = [226, 48, 156];
  let patches = 0, tris = 0;
  const spots = [];
  const cand = [];
  for (const b of blds) {
    const hM = (b.src && b.src.height) || 6;
    if (hM < 2.6) continue;
    const ring = b.outer;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 2.6 * U) continue;
      // the outward normal: the side where a point just off the wall is outside the footprint
      let nx = (q[1] - p[1]) / L, nz = -(q[0] - p[0]) / L;
      const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
      if (inRing(mx + nx * 20, mz + nz * 20, ring)) { nx = -nx; nz = -nz; }
      cand.push({ b, p, q, L, nx, nz, hM, r: H(mx, mz, 1) });
    }
  }
  cand.sort((a, b) => a.r - b.r);
  for (const w of cand) {
    if (patches >= max) break;
    if (w.r > (kind === 'ivy' ? 0.22 : 0.3)) break;
    const { p, q, L, nx, nz } = w;
    const dx = (q[0] - p[0]) / L, dz = (q[1] - p[1]) / L;
    // a patch on the wall: 1.6-4 m wide, somewhere along it
    const wid = Math.min(L - 0.6 * U, (1.6 + H(p[0], p[1], 2) * 2.4) * U);
    const a0 = 0.3 * U + H(q[0], q[1], 3) * Math.max(0, L - wid - 0.6 * U);
    const cx = p[0] + dx * (a0 + wid / 2), cz = p[1] + dz * (a0 + wid / 2);
    // the ground in front of it: a yard or garden; or (bougainvillea) a pavement with no sign anywhere near
    const fm = G.materialAt((cx + nx * 1.2 * U) * P.mpu, (cz + nz * 1.2 * U) * P.mpu);
    const soft = SOFT.has(fm);
    // (on a pavement only low walls -- compound and garden walls, sheds: a taller ground floor may be a shop's
    // shutters even with no sign on it)
    if (!soft && !(kind === 'bougainvillea' && PAVE.has(fm) && w.hM <= 5 && !near(cx, cz, boards, 6 * U))) continue;
    // nothing else on this stretch of wall
    let busy = false;
    for (let f = -0.5; f <= 0.5 && !busy; f += 0.25) {
      const x = cx + dx * wid * f, z = cz + dz * wid * f;
      if (near(x, z, boards, 1.4 * U) || near(x, z, items, 1.8 * U)) busy = true;
    }
    if (busy) continue;
    const g = Math.min(groundY(cx + nx * 30, cz + nz * 30), groundY(cx - dx * wid / 2 + nx * 30, cz - dz * wid / 2 + nz * 30), groundY(cx + dx * wid / 2 + nx * 30, cz + dz * wid / 2 + nz * 30));
    const top = Math.min(w.hM * 0.8, (kind === 'ivy' ? 2.5 + H(cx, cz, 4) * 4 : 2.2 + H(cx, cz, 4) * 2.4)) * U;
    // cards in columns up the wall, the top row ragged
    const cols = Math.max(2, Math.round(wid / (1.05 * U))), rows = Math.max(2, Math.round(top / (1.1 * U)));
    const n = [nx, 0.15, nz];
    const off = 5 + H(cx, cz, 5) * 3;
    for (let c = 0; c < cols; c++) {
      const colTop = top * (0.7 + 0.3 * H(cx + c, cz, 6)) * (c === 0 || c === cols - 1 ? 0.75 : 1);
      const rws = Math.max(1, Math.round(rows * colTop / top));
      for (let r = 0; r < rws; r++) {
        const f = (c + 0.5) / cols - 0.5;
        const sz = (1.25 + H(cx + c, cz + r, 7) * 0.5) * U * (r === rws - 1 ? 0.85 : 1);
        const px = cx + dx * wid * f + nx * (off + r * 1.5), pz = cz + dz * wid * f + nz * (off + r * 1.5);
        const py = g + (r + 0.55) * (colTop / rws);
        const roll = (H(px, pz, 8) - 0.5) * 1.2, cr = Math.cos(roll), sr = Math.sin(roll);
        const u = [dx * cr, sr, dz * cr], v = [-dx * sr, cr, -dz * sr];
        const region = kind === 'ivy' ? REG.broad : REG.fine;
        const col = leafCol.map((x) => x * (0.88 + H(px, pz, 9) * 0.24));
        const shade = (fy) => lit(col, n, 0.7 + 0.3 * fy);
        const [s0, t0, rw, rh] = region;
        const fl = H(px, pz, 10) < 0.5;
        const corner = (a, bb) => V(px + u[0] * a * sz / 2 + v[0] * bb * sz / 2, py + u[1] * a * sz / 2 + v[1] * bb * sz / 2, pz + u[2] * a * sz / 2 + v[2] * bb * sz / 2,
          s0 + 1 + ((fl ? -a : a) + 1) / 2 * (rw - 2), t0 + 1 + (1 - (bb + 1) / 2) * (rh - 2), shade((r + (bb + 1) / 2) / rws));
        const A = corner(-1, -1), B = corner(1, -1), Cc = corner(1, 1), D = corner(-1, 1);
        emit('a', mats.a, [A, B, Cc]); emit('a', mats.a, [A, Cc, D]); tris += 2;
        // bougainvillea: flower panicles over the upper leaves
        if (kind === 'bougainvillea' && r >= rws / 3 && H(px, pz, 11) < 0.75) {
          const bs = sz * 0.8, bx = px + nx * 3, bz = pz + nz * 3;
          const bc = lit(bloom.map((x) => x * (0.9 + H(px, pz, 12) * 0.2)), n, 0.95);
          const P1 = V(bx - dx * bs / 2, py - bs / 2, bz - dz * bs / 2, 1, 31, bc), P2 = V(bx + dx * bs / 2, py - bs / 2, bz + dz * bs / 2, 31, 31, bc);
          const P3 = V(bx + dx * bs / 2, py + bs / 2, bz + dz * bs / 2, 31, 1, bc), P4 = V(bx - dx * bs / 2, py + bs / 2, bz - dz * bs / 2, 1, 1, bc);
          emit('b', mats.b, [P1, P2, P3]); emit('b', mats.b, [P1, P3, P4]); tris += 2;
        }
      }
    }
    patches++;
    spots.push({ x: cx, z: cz, g, h: top, nx, nz });
  }
  return { patches, tris, kind, spots };
}

function inRing(x, z, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
