// Street-level geometry that gives the city depth: raised kerbs along the carriageways (a granite
// step, <= 20 units, Mario walks over it), bollards closing pedestrian zones, traffic lights at the
// junctions of main roads, parked cars along wide streets, planters and a fountain on plazas, bus
// shelters, bushes along lawn edges. Vertex-coloured low-poly models lit by the shared light (light.js),
// with simple, solid collision (cars and planters are boxes Mario can jump on, poles stop him).
//
//   const S = placeStreet(G, { free(xm, zm), avoid: [[xm, zm, r], ...], ... })   (metres, ground.js G)
//   buildStreet(S, ctx) with ctx = { P, light, groundY(xU, zU), emit(kind, tri), collide(tri, kind) }
//     emit kinds: 'kerb' | 'prop' | 'car' | 'water'  (level.js puts them into chunks / materials)
import { MAT } from './ground.js';
import { makeMesher } from './propmesh.js';
import { utilityPole, busShelter, plainAtlas } from './streetmodels.js';

const H = (x, z, s = 0) => { let h = Math.imul(Math.round(x * 10) | 0, 73856093) ^ Math.imul(Math.round(z * 10) | 0, 19349663) ^ Math.imul(s + 1, 83492791); h ^= h >>> 13; h = Math.imul(h, 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const PAVED_SIDE = new Set([MAT.SIDEWALK, MAT.KERB, MAT.PLAZA, MAT.COBBLE, MAT.GRASS, MAT.LAWN, MAT.SOIL, MAT.QUAY]);
const ROAD = new Set([MAT.ASPHALT, MAT.MANHOLE]);

// ---- placement (metres) ---------------------------------------------------------------------------
export function placeStreet(G, { free = () => true, avoid = [], carModels = null, maxPoles = 70, maxVending = 24, maxCars = 60, maxLights = 40, maxBollards = 120, maxPlanters = 14, maxBushes = 90, maxShelters = 4 } = {}) {
  const region = G.region;
  const out = { kerbs: [], bollards: [], lights: [], cars: [], planters: [], fountain: null, shelters: [], bushes: [], poles: [], wires: [], vending: [] };
  const mAt = (x, z) => G.materialAt(x, z);
  const nearJ = (x, z, extra = 0) => G.junctions.some((j) => Math.hypot(j.x - x, j.z - z) < j.r + extra);
  const blocked = (x, z, r) => avoid.some(([ax, az, ar]) => Math.hypot(ax - x, az - z) < ar + r);
  const taken = [];
  const clear = (x, z, r) => !taken.some(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) < tr + r) && !blocked(x, z, r);
  const take = (x, z, r) => taken.push([x, z, r]);
  for (const t of G.trees) take(t.x, t.z, 1.2);

  // walk a road polyline: fn(px, pz, ux, uz, s, t, along) every `step` metres
  const walk = (ri, step, fn) => {
    let along = 0, next = 0;
    for (let s = 0; s + 1 < ri.pts.length; s++) {
      const a = ri.pts[s], b = ri.pts[s + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) continue;
      const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      while (next <= along + len) { const t = (next - along) / len; fn(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, ux, uz, s, t, next); next += step; }
      along += len;
    }
  };
  const halfAt = (ri, s, t, side) => { const A = side > 0 ? ri.L : ri.R; return A[s] + (A[s + 1] - A[s]) * t; };

  // ---- kerbs: where the carriageway's edge has asphalt inside and paving / grass outside
  for (const ri of G.roads) {
    if (!ri.drivable) continue;
    for (const side of [1, -1]) {
      let run = [];
      const flush = () => { if (run.length >= 3) out.kerbs.push({ pts: simplify(run, 0.07), side }); run = []; };
      walk(ri, 0.4, (px, pz, ux, uz, s, t) => {
        const e = halfAt(ri, s, t, side);
        const nx = -uz * side, nz = ux * side; // outward (towards the kerb side)
        const kx = px + nx * e, kz = pz + nz * e;
        const ok = PAVED_SIDE.has(mAt(kx + nx * 0.4, kz + nz * 0.4)) && ROAD.has(mAt(kx - nx * 0.35, kz - nz * 0.35)) && free(kx, kz) && !nearJ(kx, kz, -1);
        if (ok) run.push([kx, kz, nx, nz]); else flush();
      });
      flush();
    }
  }

  // ---- bollards: across pedestrian streets where they meet the traffic
  for (const ri of G.roads) {
    if (ri.drivable || !/pedestrian|living_street/.test(ri.kind) || out.bollards.length >= maxBollards) continue;
    const width = Math.max(4, (ri.r.width || 6));
    for (const end of [0, 1]) {
      const pts = end ? ri.pts.slice().reverse() : ri.pts;
      const p = pts[0], q = pts[1];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 4) continue;
      const ux = (q[0] - p[0]) / len, uz = (q[1] - p[1]) / len;
      // is there a carriageway at (or just beyond) this end?
      let road = false;
      for (let d = -4; d <= 1.5 && !road; d += 0.5) if (ROAD.has(mAt(p[0] + ux * d, p[1] + uz * d))) road = true;
      if (!road) continue;
      // the first paved spot inward, + 0.8 m
      let d0 = null;
      for (let d = 0; d <= Math.min(14, len); d += 0.4) if (!ROAD.has(mAt(p[0] + ux * d, p[1] + uz * d)) && mAt(p[0] + ux * d, p[1] + uz * d) !== MAT.KERB) { d0 = d + 0.8; break; }
      if (d0 === null) continue;
      const cx = p[0] + ux * d0, cz = p[1] + uz * d0;
      const n = Math.max(2, Math.floor(width / 1.6));
      for (let k = 0; k < n; k++) {
        const o = (k - (n - 1) / 2) * 1.6;
        const bx = cx - uz * o, bz = cz + ux * o;
        if (free(bx, bz) && PAVED_SIDE.has(mAt(bx, bz)) && clear(bx, bz, 0.4)) { out.bollards.push({ x: bx, z: bz }); take(bx, bz, 0.4); }
      }
    }
  }

  // ---- traffic lights: junctions of main roads (every junction in America), one per approach
  const MAIN = /^(motorway|trunk|primary|secondary|tertiary)/;
  for (const J of G.junctions) {
    if (out.lights.length >= maxLights) break;
    const roads = [...new Set(G.roads.filter((ri) => ri.drivable && (region.america || MAIN.test(ri.kind)) && alongOf(ri, J.x, J.z, Math.max(...ri.L, ...ri.R) + 1.5) !== null))];
    if (roads.length < (region.america ? 1 : 2)) continue;
    for (const ri of roads) {
      const a = alongOf(ri, J.x, J.z, 99);
      const total = polyLen(ri.pts);
      for (const dir of [-1, 1]) {
        const d = a + dir * (J.r + 2.2);
        if (d < 0 || d > total) continue;
        const p = pointAt(ri.pts, d);
        if (!p) continue;
        // traffic towards the junction drives along -dir * u; its right-hand side
        const fx = -dir * p.ux, fz = -dir * p.uz; // facing direction of the traffic
        const rx = region.driveLeft ? fz : -fz, rz = region.driveLeft ? -fx : fx; // its kerb side (right, or left in left-hand traffic)
        const side = (rx * -p.uz + rz * p.ux) > 0 ? 1 : -1; // which side array (left of the road direction = +)
        const e = halfAt(ri, p.s, p.t, side) + 0.7;
        const lx = p.x + rx * e, lz = p.z + rz * e;
        if (!free(lx, lz) || !PAVED_SIDE.has(mAt(lx, lz)) || !clear(lx, lz, 0.6)) continue;
        // mast arms over the road (the Americas, East Asia, the Middle East), horizontal heads in East Asia
        const armC = region.us || ['latam', 'jp', 'kr', 'tw', 'cn', 'mena'].includes(region.country);
        out.lights.push({ x: lx, z: lz, face: [-fx, -fz], arm: armC ? Math.min(halfAt(ri, p.s, p.t, side) * 0.8, 5) : 0, flat: ['jp', 'kr', 'tw', 'cn'].includes(region.country), left: !!region.driveLeft });
        take(lx, lz, 0.6);
      }
    }
  }

  // ---- parked cars: along wide carriageways, at the kerb, away from junctions and crossings
  const PALETTE = [[176, 30, 34], [30, 52, 120], [210, 210, 214], [40, 42, 46], [120, 124, 130], [26, 90, 60], [200, 160, 40], [90, 30, 40], [150, 156, 166], [236, 236, 232]];
  for (const ri of G.roads) {
    if (!ri.drivable || /service|motorway|trunk/.test(ri.kind) || out.cars.length >= maxCars) continue;
    for (const side of [1, -1]) {
      let gapTo = 0;
      walk(ri, 1, (px, pz, ux, uz, s, t, along) => {
        if (along < gapTo || out.cars.length >= maxCars) return;
        const e = halfAt(ri, s, t, side), other = halfAt(ri, s, t, -side);
        // room for a parking lane on this side: at least ~3 m from the centre (a lane stays free)
        if (e + other < 7.5 || e < 3.6) return;
        const nx = -uz * side, nz = ux * side;
        const off = e - 1.15;
        const cx = px + nx * off, cz = pz + nz * off;
        // the whole car on plain asphalt, no junction, no crossing near
        const okAt = (d) => { const x = cx + ux * d, z = cz + uz * d; return ROAD.has(mAt(x, z)) && ROAD.has(mAt(x + nx * 0.9, z + nz * 0.9)) && ROAD.has(mAt(x - nx * 0.9, z - nz * 0.9)) && !nearJ(x, z, 5); };
        if (![-2.4, -1.2, 0, 1.2, 2.4].every(okAt) || !clear(cx, cz, 2.6) || !free(cx, cz)) return;
        if (H(cx, cz, 3) < 0.3) { gapTo = along + 4 + H(cx, cz, 4) * 8; return; } // a free space
        const col = PALETTE[Math.floor(H(cx, cz, 5) * PALETTE.length)];
        // the car faces the way the traffic on its side of the road goes (left- or right-hand traffic)
        const flip = (side > 0) !== !!region.driveLeft;
        const u = flip ? [-ux, -uz] : [ux, uz];
        if (carModels) {
          const pk = carModels.pick(H(cx, cz, 5), H(cx, cz, 6), H(cx, cz, 8));
          const Lm = carModels.types[pk.type].L;
          // (long ones -- vans, trucks, buses -- need plain kerb-side asphalt over their whole length)
          if (Lm > 5) { const hl = Lm / 2 - 0.3, ds = []; for (let d = -hl; d <= hl + 1e-6; d += Math.max(1, hl / 5)) ds.push(d); ds.push(hl); if (!ds.every(okAt) || !clear(cx, cz, Lm / 2)) { gapTo = along + 2; return; } }
          out.cars.push({ x: cx, z: cz, u, kerb: [nx, nz], color: col, kind: pk.type, type: pk.type, paint: pk.paint, L: Lm });
          take(cx, cz, Math.max(2.3, Lm / 2));
          gapTo = along + Lm + 0.9 + H(cx, cz, 7) * 1.4;
          return;
        }
        out.cars.push({ x: cx, z: cz, u, color: col, kind: H(cx, cz, 6) < 0.25 ? 'van' : 'car' });
        take(cx, cz, 2.3);
        gapTo = along + 5.4 + H(cx, cz, 7) * 1.4;
      });
    }
  }

  // ---- utility poles with overhead wires (Japan, the Americas, South / South-East Asia, Africa, Australia):
  // along one side of the ordinary streets, wires sagging from pole to pole; not in high-rise downtowns
  const C = region.climate || {};
  const ST = C.street || {};
  const tallTown = (G.meanBuildingH || 0) > 22 && !['jp', 'sea', 'sasia', 'afr', 'latam'].includes(C.country);
  if (ST.poles && !tallTown && maxPoles > 0) {
    for (const ri of G.roads) {
      if (!ri.drivable || /motorway|trunk/.test(ri.kind) || out.poles.length >= maxPoles) continue;
      const side = H(ri.pts[0][0], ri.pts[0][1], 51) < 0.5 ? 1 : -1;
      let last = null, nextAt = 6 + H(ri.pts[0][0], ri.pts[0][1], 52) * 10;
      walk(ri, 1, (px, pz, ux, uz, s2, t2, along) => {
        if (along < nextAt || out.poles.length >= maxPoles) return;
        const e = halfAt(ri, s2, t2, side) + 0.35;
        const nx = -uz * side, nz = ux * side;
        const x = px + nx * e, z = pz + nz * e;
        if (!free(x, z) || nearJ(x, z, 1.5) || !clear(x, z, 0.5) || ROAD.has(mAt(x, z))) { nextAt = along + 2; last = null; return; }
        const p = { x, z, n: [nx, nz], u: [ux, uz], tr: H(x, z, 53) < 0.3 };
        if (last && Math.hypot(last.x - x, last.z - z) < 48) out.wires.push([last, p]);
        out.poles.push(p);
        take(x, z, 0.5);
        last = p;
        nextAt = along + 28 + H(x, z, 54) * 8;
      });
    }
  }
  // ---- vending machines (Japan): in pairs against the house fronts along the sidewalks
  if (ST.vending && maxVending > 0) {
    for (const ri of G.roads) {
      if (!ri.drivable || out.vending.length >= maxVending) continue;
      for (const side of [1, -1]) {
        let nextAt = 15 + H(ri.pts[0][0], side, 61) * 40;
        walk(ri, 1, (px, pz, ux, uz, s2, t2, along) => {
          if (along < nextAt || out.vending.length >= maxVending) return;
          const nx = -uz * side, nz = ux * side;
          const e0 = halfAt(ri, s2, t2, side);
          // the house front: the first non-free point beyond the carriageway (within 6 m)
          let wall = null;
          for (let d = e0 + 1.2; d < e0 + 6; d += 0.25) if (!free(px + nx * d, pz + nz * d)) { wall = d; break; }
          if (wall === null) return;
          const d = wall - 0.5;
          const x = px + nx * d, z = pz + nz * d;
          if (d - e0 < 1.4 || !free(x, z) || nearJ(x, z, 2) || !clear(x, z, 1.1)) return;
          const n2 = 1 + (H(x, z, 62) < 0.6 ? 1 : 0);
          for (let k = 0; k < n2; k++) {
            const xk = x + ux * k * 0.95, zk = z + uz * k * 0.95;
            if (!free(xk, zk)) continue;
            out.vending.push({ x: xk, z: zk, n: [-nx, -nz], u: [ux, uz], c: Math.floor(H(xk, zk, 63) * 4) });
            take(xk, zk, 0.6);
          }
          nextAt = along + 35 + H(x, z, 64) * 50;
        });
      }
    }
  }

  // ---- plazas: a fountain on the biggest open spot, planters around
  {
    const cand = [];
    const W = G.nx * G.res, Hh = G.nz * G.res;
    const step = 3;
    for (let z = G.Z0 + 4; z < G.Z0 + Hh - 4; z += step) for (let x = G.X0 + 4; x < G.X0 + W - 4; x += step) {
      if (mAt(x, z) !== MAT.PLAZA || !free(x, z)) continue;
      // free radius: plaza all around
      let r = 0;
      for (let rr = 1.5; rr <= 14; rr += 1.5) {
        let ok = true;
        for (let k = 0; k < 12 && ok; k++) { const a = (k / 12) * Math.PI * 2, qx = x + Math.cos(a) * rr, qz = z + Math.sin(a) * rr; const m = mAt(qx, qz); if (!(m === MAT.PLAZA || m === MAT.SIDEWALK || m === MAT.COBBLE) || !free(qx, qz)) ok = false; }
        if (!ok) break;
        r = rr;
      }
      if (r >= 3) cand.push({ x, z, r });
    }
    cand.sort((a, b) => b.r - a.r);
    if (cand.length && cand[0].r >= 9 && clear(cand[0].x, cand[0].z, 5)) {
      out.fountain = { x: cand[0].x, z: cand[0].z, r: Math.min(4.2, cand[0].r * 0.32) };
      take(cand[0].x, cand[0].z, out.fountain.r + 2.5);
    }
    for (const c of cand) {
      if (out.planters.length >= maxPlanters) break;
      if (c.r < 4.5 || !clear(c.x, c.z, 7)) continue;
      out.planters.push({ x: c.x, z: c.z, kind: H(c.x, c.z, 9) < 0.5 ? 'flowers' : 'shrub', u: [1, 0] });
      take(c.x, c.z, 1.2);
      take(c.x, c.z, 7);
    }
  }

  // ---- bus shelters: main roads with a wide sidewalk
  for (const ri of G.roads) {
    if (!ri.drivable || !/^(primary|secondary|tertiary)/.test(ri.kind) || out.shelters.length >= maxShelters) continue;
    let done = false;
    walk(ri, 8, (px, pz, ux, uz, s, t, along) => {
      if (done || along < 30 || out.shelters.length >= maxShelters) return;
      for (const side of [1, -1]) {
        const e = halfAt(ri, s, t, side);
        const nx = -uz * side, nz = ux * side;
        const sw = ri.SW[s];
        if (sw < 3.2) continue;
        const cx = px + nx * (e + sw - 1.0), cz = pz + nz * (e + sw - 1.0);
        const fits = [-1.8, 0, 1.8].every((d) => { const x = cx + ux * d, z = cz + uz * d; return free(x, z) && (mAt(x, z) === MAT.SIDEWALK || mAt(x, z) === MAT.PLAZA) && free(x + nx * 0.9, z + nz * 0.9); });
        if (!fits || nearJ(cx, cz, 8) || !clear(cx, cz, 2.2)) continue;
        out.shelters.push({ x: cx, z: cz, u: [ux, uz], n: [-nx, -nz] });
        take(cx, cz, 2.2);
        done = true;
        break;
      }
    });
  }

  // ---- bushes: along the edges of lawns (towards paths and pavements)
  {
    const step = 2.2;
    const W = G.nx * G.res, Hh = G.nz * G.res;
    for (let z = G.Z0 + 2; z < G.Z0 + Hh - 2 && out.bushes.length < maxBushes; z += step) for (let x = G.X0 + 2; x < G.X0 + W - 2 && out.bushes.length < maxBushes; x += step) {
      const jx = x + (H(x, z, 11) - 0.5) * 1.6, jz = z + (H(x, z, 12) - 0.5) * 1.6;
      const m = mAt(jx, jz);
      if (m !== MAT.GRASS && m !== MAT.LAWN) continue;
      // an edge: paving within 1.6 m, but not right at it
      let edge = false, tooClose = false;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const m1 = mAt(jx + Math.cos(a) * 1.7, jz + Math.sin(a) * 1.7), m0 = mAt(jx + Math.cos(a) * 0.8, jz + Math.sin(a) * 0.8);
        if (m1 !== MAT.GRASS && m1 !== MAT.LAWN) edge = true;
        if (m0 !== MAT.GRASS && m0 !== MAT.LAWN) tooClose = true;
      }
      if (!edge || tooClose || !free(jx, jz) || H(jx, jz, 13) < 0.35 || !clear(jx, jz, 0.9)) continue;
      out.bushes.push({ x: jx, z: jz, r: 0.55 + H(jx, jz, 14) * 0.45, flowers: region.europe && H(jx, jz, 15) < 0.2 });
      take(jx, jz, 0.9);
    }
  }
  out.climate = region.climate;
  return out;
}

// ---- building (units) ---------------------------------------------------------------------------
const clampC = (v) => Math.max(0, Math.min(255, Math.round(v)));

export function buildStreet(S, { P, light, groundY, emit, collide }) {
  const U = P.U;
  const stats = { kerbTris: 0, propTris: 0, carTris: 0 };
  const lit = (c, n, k = 1.08) => { const s = light.shade(n); return [clampC(c[0] * s[0] * k), clampC(c[1] * s[1] * k), clampC(c[2] * s[2] * k)]; };
  const V = (x, y, z, c) => ({ x: Math.round(x), y: Math.round(y), z: Math.round(z), s: 0, t: 0, r: c[0], g: c[1], b: c[2], a: 255 });
  let kind = 'prop';
  const tri = (a, b, c, dir) => { emit(kind, outV([a, b, c], dir)); if (kind === 'kerb' || kind === 'kerbpaint') stats.kerbTris++; else if (kind === 'car') stats.carTris++; else stats.propTris++; };
  const quad = (a, b, c, d, dir) => { tri(a, b, c, dir); tri(a, c, d, dir); };
  const colQuad = (p, q, r, s, dir, k) => { collide(outP([p, q, r], dir), k); collide(outP([p, r, s], dir), k); };

  // an oriented box: centre (cx, cz) units, frame fu (unit), half sizes hu (along fu) / hv, y0..y1;
  // taper: the top face shrinks by this fraction; opts: solid (collision walls + top), colours per face
  const box = (cx, cz, y0, y1, hu, hv, fu, col, { top = true, solid = false, taper = 0, topCol = null, sideCol = null, k = 'prop', bottomDark = 0.82 } = {}) => {
    const fv = [-fu[1], fu[0]];
    const at = (a, b, s) => [cx + (fu[0] * a + fv[0] * b) * s, cz + (fu[1] * a + fv[1] * b) * s];
    const B = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([a, b]) => at(a, b, 1));
    const T = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([a, b]) => at(a * (1 - taper), b * (1 - taper), 1));
    for (let e = 0; e < 4; e++) {
      const p = B[e], q = B[(e + 1) % 4], pt = T[e], qt = T[(e + 1) % 4];
      const mx = (p[0] + q[0]) / 2 - cx, mz = (p[1] + q[1]) / 2 - cz, ml = Math.hypot(mx, mz) || 1;
      const nrm = [mx / ml, taper * 1.5, mz / ml];
      const cc = sideCol ? sideCol(e) : col;
      const ct = lit(cc, nrm), cb = lit(cc.map((v) => v * bottomDark), nrm);
      quad(V(p[0], y0, p[1], cb), V(q[0], y0, q[1], cb), V(qt[0], y1, qt[1], ct), V(pt[0], y1, pt[1], ct), [nrm[0], 0, nrm[2]]);
      if (solid) colQuad([Math.round(p[0]), Math.round(y0), Math.round(p[1])], [Math.round(q[0]), Math.round(y0), Math.round(q[1])], [Math.round(q[0]), Math.round(y1), Math.round(q[1])], [Math.round(p[0]), Math.round(y1), Math.round(p[1])], [mx, 0, mz], k);
    }
    if (top) {
      const c = lit(topCol || col, [0, 1, 0]);
      quad(...T.map((p) => V(p[0], y1, p[1], c)), [0, 1, 0]);
      if (solid) { const Q = T.map((p) => [Math.round(p[0]), Math.round(y1), Math.round(p[1])]); colQuad(Q[0], Q[1], Q[2], Q[3], [0, 1, 0], k); }
    }
  };
  // an n-sided prism (round things), optional collision
  const prism = (cx, cz, y0, y1, r0, r1, n, col, { top = true, solid = false, k = 'prop', inside = false } = {}) => {
    for (let s = 0; s < n; s++) {
      const a0 = (s / n) * Math.PI * 2, a1 = ((s + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
      const nrm = inside ? [-Math.cos(am), 0, -Math.sin(am)] : [Math.cos(am), 0, Math.sin(am)];
      const cb = lit(col.map((v) => v * 0.84), nrm), ct = lit(col, nrm);
      const p = [cx + Math.cos(a0) * r0, cz + Math.sin(a0) * r0], q = [cx + Math.cos(a1) * r0, cz + Math.sin(a1) * r0];
      const pt = [cx + Math.cos(a0) * r1, cz + Math.sin(a0) * r1], qt = [cx + Math.cos(a1) * r1, cz + Math.sin(a1) * r1];
      quad(V(p[0], y0, p[1], cb), V(q[0], y0, q[1], cb), V(qt[0], y1, qt[1], ct), V(pt[0], y1, pt[1], ct), nrm);
      if (solid) colQuad([Math.round(p[0]), Math.round(y0), Math.round(p[1])], [Math.round(q[0]), Math.round(y0), Math.round(q[1])], [Math.round(qt[0]), Math.round(y1), Math.round(qt[1])], [Math.round(pt[0]), Math.round(y1), Math.round(pt[1])], nrm, k);
      if (top) { const c = lit(col, [0, 1, 0]); tri(V(cx, y1, cz, c), V(pt[0], y1, pt[1], c), V(qt[0], y1, qt[1], c), [0, 1, 0]); }
    }
  };
  // a pole Mario bumps into: four collision walls
  const post = (x, z, y0, y1, r) => {
    const c4 = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([a, b]) => [Math.round(x + a), Math.round(z + b)]);
    for (let e = 0; e < 4; e++) { const p = c4[e], q = c4[(e + 1) % 4]; colQuad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], [(p[0] + q[0]) / 2 - x, 0, (p[1] + q[1]) / 2 - z], 'prop'); }
  };

  // ---- kerbs: a granite step, the face towards the road, a bevel down to the pavement behind
  kind = 'kerb';
  const kerbM = (S.climate && S.climate.street && S.climate.street.kerbM) || 0.13;
  const kh = Math.round(Math.min(20, Math.max(6, kerbM * U)));   // height (per country: 12 cm in the UK .. 20 cm in South Asia)
  const kw = 0.16 * U, kb = 0.1 * U;                               // top width, bevel
  const granite = [178, 176, 170], face = [150, 148, 144];
  const KP = S.kerbPaint || null; // painted kerbs (propkit.js): a stripe texture along the run, white in the vertex colour
  for (const k of S.kerbs) {
    const painted = KP && H(k.pts[0][0], k.pts[0][1], 77) < KP.share;
    kind = painted ? 'kerbpaint' : 'kerb';
    let runS = 0;
    const pts = k.pts.map(([x, z, nx, nz]) => {
      const X = x * U, Z = z * U;
      const yIn = groundY(X - nx * 6, Z - nz * 6), yOut = groundY(X + nx * (kw + kb), Z + nz * (kw + kb));
      const y = Math.max(yIn, yOut);
      return { X, Z, nx, nz, yIn, yOut, yt: y + kh };
    });
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      const L = Math.hypot(b.X - a.X, b.Z - a.Z);
      if (L < 4) continue;
      const nrmFace = [-(a.nx + b.nx) / 2, 0, -(a.nz + b.nz) / 2];
      const cF = lit(face, nrmFace, 1.0), cFb = lit(face.map((v) => v * 0.7), nrmFace, 1.0), cT = lit(granite, [0, 1, 0], 1.0), cB = lit(granite.map((v) => v * 0.9), [(a.nx + b.nx) / 2 * 0.6, 0.8, (a.nz + b.nz) / 2 * 0.6], 1.0);
      const fA = V(a.X, a.yIn - 4, a.Z, cFb), fB = V(b.X, b.yIn - 4, b.Z, cFb);
      const tA = V(a.X, a.yt, a.Z, cF), tB = V(b.X, b.yt, b.Z, cF);
      const tA2 = V(a.X + a.nx * kw, a.yt, a.Z + a.nz * kw, cT), tB2 = V(b.X + b.nx * kw, b.yt, b.Z + b.nz * kw, cT);
      const tAt = { ...tA, r: cT[0], g: cT[1], b: cT[2] }, tBt = { ...tB, r: cT[0], g: cT[1], b: cT[2] };
      const bA = V(a.X + a.nx * (kw + kb), a.yOut - 1, a.Z + a.nz * (kw + kb), cB), bB = V(b.X + b.nx * (kw + kb), b.yOut - 1, b.Z + b.nz * (kw + kb), cB);
      const tA2b = { ...tA2, r: cB[0], g: cB[1], b: cB[2] }, tB2b = { ...tB2, r: cB[0], g: cB[1], b: cB[2] };
      if (painted) {
        // s: 4 texels per metre along the run (the stripe texture repeats every 2 m); colours: white, lit
        const s0 = runS * 4, s1 = (runS + L / U) * 4;
        const wF = lit([236, 236, 232], nrmFace, 1.0), wT = lit([246, 246, 242], [0, 1, 0], 1.0);
        for (const [v, ss, tt, c] of [[fA, s0, 3.5, wF], [fB, s1, 3.5, wF], [tB, s1, 0.5, wF], [tA, s0, 0.5, wF], [tAt, s0, 0.5, wT], [tBt, s1, 0.5, wT], [tB2, s1, 3.5, wT], [tA2, s0, 3.5, wT]]) Object.assign(v, { s: ss, t: tt, r: c[0], g: c[1], b: c[2] });
      }
      runS += L / U;
      quad(fA, fB, tB, tA, nrmFace);
      quad(tAt, tBt, tB2, tA2, [0, 1, 0]);
      // collision: the top (a floor); the face is lower than Mario's wall checks, the bevel is a slope
      const P3 = (v) => [v.x, v.y, v.z];
      colQuad(P3(tA), P3(tB), P3(tB2), P3(tA2), [0, 1, 0], 'kerb');
    }
  }

  kind = 'prop';
  // ---- bollards
  for (const b of S.bollards) {
    const X = b.x * U, Z = b.z * U, g = groundY(X, Z), r = 0.1 * U, h = 0.9 * U;
    prism(X, Z, g - 4, g + h, r, r, 6, [58, 60, 62], { top: false });
    prism(X, Z, g + h, g + h + 0.06 * U, r * 1.05, r * 0.5, 6, [150, 150, 146]);
    prism(X, Z, g + h * 0.72, g + h * 0.8, r * 1.02, r * 1.02, 6, [210, 206, 196], { top: false }); // a reflective band
    post(X, Z, g - 20, Math.round(g + h), Math.max(10, r));
  }

  // ---- traffic lights: a pole, a black head with three lamps towards the traffic
  for (const l of S.lights) {
    const X = l.x * U, Z = l.z * U, g = groundY(X, Z);
    const r = 0.06 * U, h = 3.1 * U;
    const fu = l.face, fr = [-fu[1], fu[0]];
    prism(X, Z, g - 4, g + h, r, r, 6, [62, 66, 70], { top: true });
    prism(X, Z, g - 4, g + 0.25 * U, r * 1.8, r * 1.4, 6, [70, 74, 78], { top: true });
    let hx = X, hz = Z, hy = g + h - 1.0 * U;
    if (l.arm > 0) {
      // America: a mast arm over the road, the head hanging at its end
      const reach = l.arm * U;
      const dx = l.left ? -fr[0] : fr[0], dz = l.left ? -fr[1] : fr[1]; // towards the middle of the road
      box(X + dx * reach / 2, Z + dz * reach / 2, g + h - 0.12 * U, g + h, reach / 2, r, [dx, dz], [62, 66, 70]);
      hx = X + dx * reach; hz = Z + dz * reach; hy = g + h - 1.1 * U;
    }
    const on = Math.floor(H(l.x, l.z, 21) * 3);
    const cols = [[255, 50, 40], [255, 180, 40], [60, 230, 110]];
    if (l.flat) {
      // East Asia: a long horizontal head, green / amber / red from the kerb side outwards (pale grey in Japan)
      const hw = 0.5 * U, hd = 0.12 * U, hh = 0.3 * U;
      box(hx + fu[0] * (r + hd), hz + fu[1] * (r + hd), hy + 0.5 * U, hy + 0.5 * U + hh, hd, hw, fu, [150, 152, 150], { topCol: [160, 160, 158] });
      for (let k = 0; k < 3; k++) {
        const off = (k - 1) * hw * 0.62 * (l.left ? -1 : 1);
        const c = k === on ? cols[2 - k] : cols[2 - k].map((v) => v * 0.22 + 14);
        const px = hx + fu[0] * (r + 2 * hd + 1) + fr[0] * off, pz = hz + fu[1] * (r + 2 * hd + 1) + fr[1] * off, s = hh * 0.36, cy = hy + 0.5 * U + hh / 2;
        quad(V(px - fr[0] * s, cy - s, pz - fr[1] * s, c), V(px + fr[0] * s, cy - s, pz + fr[1] * s, c), V(px + fr[0] * s, cy + s, pz + fr[1] * s, c), V(px - fr[0] * s, cy + s, pz - fr[1] * s, c), [fu[0], 0, fu[1]]);
      }
    } else {
      const hw = 0.16 * U, hd = 0.12 * U, hh = 0.95 * U;
      box(hx + fu[0] * (r + hd), hz + fu[1] * (r + hd), hy, hy + hh, hd, hw, fu, [30, 32, 34], { topCol: [36, 38, 40] });
      // a backplate (a wider dark board behind the head, the white rim of Dutch / Belgian / US heads reads too)
      box(hx + fu[0] * (r + 0.02 * U), hz + fu[1] * (r + 0.02 * U), hy - 0.08 * U, hy + hh + 0.08 * U, 0.02 * U, hw * 1.7, fu, [24, 26, 28], { topCol: [30, 32, 34] });
      // visors: a hood over each lamp
      for (let k = 0; k < 3; k++) {
        const cy = hy + hh - (k + 0.5) * (hh / 3) + hw * 0.62;
        box(hx + fu[0] * (r + 2 * hd + 0.09 * U), hz + fu[1] * (r + 2 * hd + 0.09 * U), cy - 0.025 * U, cy, 0.09 * U, hw * 0.8, fu, [26, 28, 30], { taper: 0 });
      }
      // lamps: red / amber / green from the top, one lit
      for (let k = 0; k < 3; k++) {
        const cy = hy + hh - (k + 0.5) * (hh / 3);
        const c = k === on ? cols[k] : cols[k].map((v) => v * 0.22 + 14);
        const px = hx + fu[0] * (r + 2 * hd + 1), pz = hz + fu[1] * (r + 2 * hd + 1), s = hw * 0.62;
        quad(V(px - fr[0] * s, cy - s, pz - fr[1] * s, c), V(px + fr[0] * s, cy - s, pz + fr[1] * s, c), V(px + fr[0] * s, cy + s, pz + fr[1] * s, c), V(px - fr[0] * s, cy + s, pz - fr[1] * s, c), [fu[0], 0, fu[1]]);
      }
    }
    post(X, Z, g - 20, Math.round(g + h), Math.max(10, r * 1.5));
  }

  // ---- parked cars: body, glasshouse, wheels; a solid box (Mario lands on the roof)
  kind = 'car';
  for (const c of S.cars) {
    if (c.type) continue; // (textured models: cars.js, built by level.js)
    const X = c.x * U, Z = c.z * U, g = groundY(X, Z);
    const fu = c.u, van = c.kind === 'van';
    const L = (van ? 2.45 : 2.2) * U, W = 0.88 * U;
    const y0 = g + 0.22 * U, y1 = g + (van ? 1.25 : 0.9) * U;
    const body = c.color, glass = [44, 52, 64];
    box(X, Z, y0, y1, L, W, fu, body, { topCol: body.map((v) => v * 1.02) });
    if (van) {
      box(X + fu[0] * L * 0.1, Z + fu[1] * L * 0.1, y1, y1 + 0.75 * U, L * 0.86, W * 0.96, fu, body, { taper: 0.04, sideCol: (e) => (e === 1 ? glass : body) });
    } else {
      // the glasshouse: dark windows, the roof in the body colour
      const gx = X - fu[0] * L * 0.08, gz = Z - fu[1] * L * 0.08;
      box(gx, gz, y1, y1 + 0.5 * U, L * 0.52, W * 0.9, fu, glass, { taper: 0.12, topCol: body });
    }
    // wheels: a dark strip along each side under the body
    for (const b of [1, -1]) {
      const wx = X + -fu[1] * W * 0.8 * b, wz = Z + fu[0] * W * 0.8 * b;
      box(wx, wz, g - 2, y0 + 4, L * 0.82, 0.1 * U, fu, [24, 24, 26], { top: false, bottomDark: 1 });
    }
    // lights: a bright strip front and back
    // collision: the body as one box up to the roof
    collideBox(collide, X, Z, g - 20, Math.round(y1 + (van ? 0.75 : 0.45) * U), L, W, fu, 'car');
  }

  kind = 'prop';
  // ---- utility poles + overhead wires (streetmodels.js: the pole by kind -- wood, round concrete, slotted
  // rectangular concrete, steel -- Japan's clutter of sleeves, step bolts, transformer pairs and plates; the wires
  // from both cross-arms, a tangle of telecom cables lower down in Japan and South Asia)
  {
    const country = (S.climate && S.climate.country) || '';
    const iso = S.iso || '';
    const up = S.culture && (S.culture.props || []).find((q) => q.id === 'utility_pole');
    const ud = String((up && up.desc) || '').toLowerCase();
    const kind = /lightening holes|rectangular|slotted|square/.test(ud) ? 'slotted' : /wood|creosot|timber/.test(ud) ? 'wood' : /steel tube|steel pole/.test(ud) && !/concrete/.test(ud) ? 'steel'
      : /concrete/.test(ud) ? 'concrete' : ['us', 'ca', 'au', 'nz', 'latam', 'afr'].includes(country) ? 'wood' : 'concrete';
    const jp = iso === 'JP' || iso === 'KR' || iso === 'TW';
    const tangle = jp || kind === 'slotted' || /tangle|bundle|coil|many cables|giant black/.test(ud);
    const top = 8.6 * U;
    const M = makeMesher({ U, light, atlas: plainAtlas, emit: (layer, tri, _it, fine) => { emit(fine ? 'propfine' : 'prop', tri); stats.propTris++; }, collide: (tri, k) => collide(tri, k || 'prop') });
    const poleArms = new Map();
    for (const p of S.poles) {
      const X = p.x * U, Z = p.z * U, g = groundY(X, Z);
      M.begin({ fam: 'pole' }, X, Z, g, [p.u[1], -p.u[0]], g);
      poleArms.set(p, utilityPole(M, { h: top / U, kind, jp, tr: p.tr }).arms);
    }
    const wireC = [36, 38, 40];
    const wire = (A, B, sag, hw, col) => {
      const segs = 4;
      let prev = null;
      for (let k = 0; k <= segs; k++) {
        const t = k / segs, y = A[1] + (B[1] - A[1]) * t - sag * 4 * t * (1 - t);
        const P = [A[0] + (B[0] - A[0]) * t, y, A[2] + (B[2] - A[2]) * t];
        if (prev) {
          const c = lit(col, [0, 1, 0], 1);
          quad(V(prev[0], prev[1] - hw, prev[2], c), V(P[0], P[1] - hw, P[2], c), V(P[0], P[1] + hw, P[2], c), V(prev[0], prev[1] + hw, prev[2], c), [-(P[2] - prev[2]), 0, P[0] - prev[0]]);
          quad(V(prev[0], prev[1] + hw, prev[2], c), V(P[0], P[1] + hw, P[2], c), V(P[0], P[1] - hw, P[2], c), V(prev[0], prev[1] - hw, prev[2], c), [(P[2] - prev[2]), 0, -(P[0] - prev[0])]);
        }
        prev = P;
      }
    };
    for (const [a, b] of S.wires) {
      const ga = groundY(a.x * U, a.z * U), gb = groundY(b.x * U, b.z * U);
      const arms = poleArms.get(a) || [top / U - 0.3];
      for (const [ai, ay] of arms.entries()) for (const off of [-0.8, 0, 0.8]) {
        const ox = a.u[0] * off * U, oz = a.u[1] * off * U;
        const y = (ay + 0.1) * U;
        wire([a.x * U + ox, ga + y, a.z * U + oz], [b.x * U + ox, gb + y, b.z * U + oz], (0.6 + ai * 0.3 + Math.abs(off) * 0.1) * U, 3.5, wireC);
      }
      if (tangle) {
        // telecom cables lower down: a thick black one and two thin ones, sagging more
        for (const [k, dy] of [[0, 2.3], [1, 2.6], [2, 2.75]]) {
          const ox = -a.n[0] * (0.25 + k * 0.06) * U, oz = -a.n[1] * (0.25 + k * 0.06) * U;
          wire([a.x * U + ox, ga + top - dy * U, a.z * U + oz], [b.x * U + ox, gb + top - dy * U, b.z * U + oz], (0.9 + k * 0.25) * U, k ? 3.5 : 6, k ? wireC : [24, 24, 26]);
        }
      }
    }
    // vending machines: a white / red / blue / green cabinet, the lit display rows facing the street
    const BODY = [[236, 236, 232], [200, 40, 40], [40, 90, 180], [50, 140, 80]];
    for (const v of S.vending) {
      const X = v.x * U, Z = v.z * U, g = groundY(X, Z);
      const hu = 0.45 * U, hv = 0.37 * U, h = 1.85 * U, body = BODY[v.c % 4];
      // (fu = along the street, the front faces v.n)
      box(X, Z, g - 4, g + h, hu, hv, v.u, body, { solid: true, sideCol: (e) => body });
      // the front panel: rows of drinks (bright) over the dispenser (dark)
      const fx = X + v.n[0] * (hv + 1), fz = Z + v.n[1] * (hv + 1);
      const rows = [[0.95, 1.65, [248, 246, 236]], [0.55, 0.9, [60, 64, 70]], [0.15, 0.4, [40, 40, 44]]];
      for (const [y0, y1, col] of rows) {
        const c = lit(col, [v.n[0], 0.2, v.n[1]], 1.15);
        const a = [fx - v.u[0] * hu * 0.86, fz - v.u[1] * hu * 0.86], b = [fx + v.u[0] * hu * 0.86, fz + v.u[1] * hu * 0.86];
        quad(V(a[0], g + y0 * U, a[1], c), V(b[0], g + y0 * U, b[1], c), V(b[0], g + y1 * U, b[1], c), V(a[0], g + y1 * U, a[1], c), [v.n[0], 0, v.n[1]]);
      }
      // coloured cans: little dots in the bright panel
      for (let r = 0; r < 3; r++) for (let k = 0; k < 6; k++) {
        const cc = lit([[220, 60, 50], [60, 120, 200], [240, 200, 50], [80, 170, 90]][(r * 6 + k + v.c) % 4], [v.n[0], 0.2, v.n[1]], 1.1);
        const u0 = -hu * 0.78 + (k / 6) * hu * 1.56, u1 = u0 + hu * 0.18, y0 = g + (1.05 + r * 0.2) * U, y1 = y0 + 0.1 * U;
        const ax = fx + v.n[0] * 1 + v.u[0] * u0, az = fz + v.n[1] * 1 + v.u[1] * u0, bx = fx + v.n[0] * 1 + v.u[0] * u1, bz = fz + v.n[1] * 1 + v.u[1] * u1;
        quad(V(ax, y0, az, cc), V(bx, y0, bz, cc), V(bx, y1, bz, cc), V(ax, y1, az, cc), [v.n[0], 0, v.n[1]]);
      }
    }
  }
  // ---- planters: a stone trough with soil and a shrub or flowers
  for (const p of S.planters) {
    const X = p.x * U, Z = p.z * U, g = groundY(X, Z);
    const hs = 0.65 * U, h = 0.5 * U, stone = [186, 180, 170];
    box(X, Z, g - 4, g + h, hs, hs, [1, 0], stone, { topCol: stone, solid: true });
    box(X, Z, g + h, g + h + 2, hs * 0.84, hs * 0.84, [1, 0], [74, 58, 44], { top: true });
    if (p.kind === 'flowers') {
      const fl = [[220, 60, 70], [240, 200, 60], [236, 236, 230], [170, 80, 170]][Math.floor(H(p.x, p.z, 31) * 4)];
      prism(X, Z, g + h, g + h + 0.32 * U, hs * 0.8, hs * 0.55, 8, [70, 120, 50], { top: false });
      prism(X, Z, g + h + 0.32 * U, g + h + 0.42 * U, hs * 0.55, hs * 0.1, 8, fl);
    } else {
      blob(X, g + h + 0.55 * U, Z, hs * 1.0, 0.6 * U, [72, 112, 52], H(p.x, p.z, 32));
    }
  }

  // ---- bushes
  for (const b of S.bushes) {
    const X = b.x * U, Z = b.z * U, g = groundY(X, Z), r = b.r * U;
    blob(X, g + r * 0.62, Z, r, r * 0.75, b.flowers ? [84, 118, 60] : [62, 104, 46], H(b.x, b.z, 41), b.flowers ? [232, 120, 150] : null);
  }

  // ---- bus shelters (streetmodels.js): a steel frame, a glazed back wall, a curved roof with a fascia band in the
  // culture's colour, a lit advertising box, a bench, the stop flag
  {
    const bs = S.culture && (S.culture.props || []).find((q) => q.id === 'bus_shelter' || q.id === 'bus_stop_pole');
    const hex = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); if (!m) return null; const v = parseInt(m[1], 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
    const bc = ((bs && bs.colors) || []).map(hex).filter(Boolean).filter((c) => c[0] + c[1] + c[2] < 690 && Math.max(...c) - Math.min(...c) > 40);
    const M = makeMesher({ U, light, atlas: plainAtlas, emit: (layer, tri, _it, fine) => { emit(fine ? 'propfine' : 'prop', tri); stats.propTris++; }, collide: (tri, k) => collide(tri, k || 'prop') });
    for (const sh of S.shelters) {
      const X = sh.x * U, Z = sh.z * U, g = groundY(X, Z);
      M.begin({ fam: 'shelter' }, X, Z, g, sh.n, g);
      busShelter(M, { band: bc[0] || [40, 110, 190], flag: bc[1] || bc[0] || [200, 40, 40], poster: [[240, 200, 80], [230, 110, 80], [120, 190, 120]][Math.floor(H(sh.x, sh.z, 71) * 3)] });
    }
  }

  // ---- the fountain: a round basin (a rim Mario can stand on), water, a column with a bowl
  if (S.fountain) {
    const f = S.fountain;
    const X = f.x * U, Z = f.z * U, g = groundY(X, Z), R = f.r * U;
    const stone = [196, 190, 178], n = 16;
    const rimH = 0.45 * U, rimW = 0.32 * U;
    prism(X, Z, g - 4, g + rimH, R, R, n, stone, { top: false, solid: true });
    prism(X, Z, g + rimH, g + rimH + 0.04 * U, R, R - rimW, n, stone, { top: false });
    // the rim's top as a ring of floors
    for (let s = 0; s < n; s++) {
      const a0 = (s / n) * Math.PI * 2, a1 = ((s + 1) / n) * Math.PI * 2, y = Math.round(g + rimH + 0.04 * U);
      const P4 = [[R, a0], [R, a1], [R - rimW, a1], [R - rimW, a0]].map(([r, a]) => [Math.round(X + Math.cos(a) * r), y, Math.round(Z + Math.sin(a) * r)]);
      colQuad(P4[0], P4[1], P4[2], P4[3], [0, 1, 0], 'prop');
      const c = lit(stone, [0, 1, 0]);
      quad(...P4.map((p) => V(p[0], p[1], p[2], c)), [0, 1, 0]);
    }
    prism(X, Z, g + 0.05 * U, g + rimH, R - rimW, R - rimW, n, stone.map((v) => v * 0.9), { top: false, inside: true });
    // the basin floor (below the water) and the water surface
    const wy = g + rimH - 0.1 * U;
    prism(X, Z, g + 0.05 * U, g + 0.05 * U, R - rimW, R - rimW, n, [70, 96, 100], { top: true });
    for (let s = 0; s < n; s++) {
      const a0 = (s / n) * Math.PI * 2, a1 = ((s + 1) / n) * Math.PI * 2, y = Math.round(g + 0.05 * U);
      colQuad([Math.round(X), y, Math.round(Z)], [Math.round(X + Math.cos(a0) * (R - rimW)), y, Math.round(Z + Math.sin(a0) * (R - rimW))], [Math.round(X + Math.cos(a1) * (R - rimW)), y, Math.round(Z + Math.sin(a1) * (R - rimW))], [Math.round(X), y, Math.round(Z)], [0, 1, 0], 'prop');
    }
    kind = 'water';
    const wc = [150, 200, 210];
    for (let s = 0; s < n; s++) {
      const a0 = (s / n) * Math.PI * 2, a1 = ((s + 1) / n) * Math.PI * 2, rr = R - rimW;
      const uv = (x, z) => ({ s: ((x - X) / U) * 16, t: ((z - Z) / U) * 16 });
      const A = { ...V(X, wy, Z, wc), ...uv(X, Z) }, B = { ...V(X + Math.cos(a0) * rr, wy, Z + Math.sin(a0) * rr, wc), ...uv(X + Math.cos(a0) * rr, Z + Math.sin(a0) * rr) }, C = { ...V(X + Math.cos(a1) * rr, wy, Z + Math.sin(a1) * rr, wc), ...uv(X + Math.cos(a1) * rr, Z + Math.sin(a1) * rr) };
      tri(A, B, C, [0, 1, 0]);
    }
    kind = 'prop';
    // column, bowl, a spout of water
    prism(X, Z, g, g + 1.3 * U, 0.22 * U, 0.16 * U, 8, stone, { top: false, solid: true });
    prism(X, Z, g + 1.3 * U, g + 1.55 * U, 0.2 * U, 0.85 * U, 10, stone, { top: true });
    prism(X, Z, g + 1.55 * U, g + 2.2 * U, 0.1 * U, 0.04 * U, 6, [200, 230, 240], { top: true });
  }

  return stats;

  // a lumpy bush / shrub: a squashed octahedron sphere (two rings), lit per vertex, optional blossoms
  function blob(X, Y, Z, r, ry, col, seed, flowers = null) {
    const ring = 7, rows = [[-0.55, 0.85], [0.3, 0.95], [0.82, 0.55]];
    const pts = [];
    for (const [yy, rr] of rows) {
      const row = [];
      for (let k = 0; k < ring; k++) {
        const a = (k / ring) * Math.PI * 2 + (yy > 0 ? 0.45 : 0) + seed * 6;
        const j = 0.86 + H(seed * 100 + k, yy * 10, 51) * 0.28;
        row.push([X + Math.cos(a) * r * rr * j, Y + yy * ry, Z + Math.sin(a) * r * rr * j, [Math.cos(a) * rr, yy, Math.sin(a) * rr]]);
      }
      pts.push(row);
    }
    const topP = [X, Y + ry * 1.05, Z, [0, 1, 0]], botP = [X, Y - ry * 0.95, Z, [0, -1, 0]];
    const cOf = (p, k) => { const nl = Math.hypot(...p[3]) || 1; const c = lit(col, p[3].map((v) => v / nl), 1.15); return flowers && H(p[0], p[2], 61 + k) < 0.3 && p[3][1] > 0 ? flowers : c; };
    const VV = (p, k = 0) => V(p[0], p[1], p[2], cOf(p, k));
    const C = [X, Y, Z];
    const outC = (a, b, c) => { emit(kind, outward([a, b, c], C)); stats.propTris++; };
    for (let k = 0; k < ring; k++) {
      const k1 = (k + 1) % ring;
      outC(VV(botP), VV(pts[0][k]), VV(pts[0][k1]));
      for (let rI = 0; rI + 1 < rows.length; rI++) {
        outC(VV(pts[rI][k]), VV(pts[rI][k1]), VV(pts[rI + 1][k], 1));
        outC(VV(pts[rI][k1]), VV(pts[rI + 1][k1], 1), VV(pts[rI + 1][k], 1));
      }
      outC(VV(pts[rows.length - 1][k], 2), VV(pts[rows.length - 1][k1], 2), VV(topP, 2));
    }
  }
}

function collideBox(collide, cx, cz, y0, y1, hu, hv, fu, kind) {
  const fv = [-fu[1], fu[0]];
  const P4 = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([a, b]) => [Math.round(cx + fu[0] * a + fv[0] * b), Math.round(cz + fu[1] * a + fv[1] * b)]);
  for (let k = 0; k < 4; k++) {
    const p = P4[k], q = P4[(k + 1) % 4];
    const o = [(p[0] + q[0]) / 2 - cx, 0, (p[1] + q[1]) / 2 - cz];
    collide(outP([[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]]], o), kind);
    collide(outP([[p[0], y0, p[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], o), kind);
  }
  const Q = P4.map((p) => [p[0], y1, p[1]]);
  collide(outP([Q[0], Q[1], Q[2]], [0, 1, 0]), kind); collide(outP([Q[0], Q[2], Q[3]], [0, 1, 0]), kind);
}

// ---- helpers -------------------------------------------------------------------------------------
function nrmOf(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - b[0], vy = c[1] - b[1], vz = c[2] - b[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}
function outV(tri, dir) { const n = nrmOf(...tri.map((v) => [v.x, v.y, v.z])); return n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] >= 0 ? tri : [tri[0], tri[2], tri[1]]; }
function outP(tri, dir) { const n = nrmOf(...tri); return n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] >= 0 ? tri : [tri[0], tri[2], tri[1]]; }
function outward(tri, c) {
  const m = [0, 1, 2].map((k) => (tri[0][['x', 'y', 'z'][k]] + tri[1][['x', 'y', 'z'][k]] + tri[2][['x', 'y', 'z'][k]]) / 3);
  return outV(tri, [m[0] - c[0], m[1] - c[1], m[2] - c[2]]);
}
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    let bi = -1, bd = tol;
    const ax = pts[a][0], az = pts[a][1], dx = pts[b][0] - ax, dz = pts[b][1] - az, L = Math.hypot(dx, dz) || 1e-9;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dz - (pts[i][1] - az) * dx) / L; if (d > bd) { bd = d; bi = i; } }
    // also split long runs (the ground under a kerb is not flat for ever)
    if (bi < 0 && Math.hypot(dx, dz) > 12 && b - a > 1) bi = (a + b) >> 1;
    if (bi >= 0) { keep[bi] = 1; st.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function polyLen(pts) { let s = 0; for (let i = 0; i + 1 < pts.length; i++) s += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); return s; }
function pointAt(pts, d) {
  let along = 0;
  for (let s = 0; s + 1 < pts.length; s++) {
    const a = pts[s], b = pts[s + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9) continue;
    if (d <= along + len) { const t = (d - along) / len; return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, ux: (b[0] - a[0]) / len, uz: (b[1] - a[1]) / len, s, t }; }
    along += len;
  }
  return null;
}
function alongOf(ri, x, z, tol) {
  let along = 0, best = null, bd = tol;
  for (let s = 0; s + 1 < ri.pts.length; s++) {
    const p = ri.pts[s], q = ri.pts[s + 1], dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz) || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (len * len)));
    const d = Math.hypot(p[0] + dx * t - x, p[1] + dz * t - z);
    if (d < bd) { bd = d; best = along + len * t; }
    along += len;
  }
  return best;
}
