// Street furniture: lamps along the streets (on the sidewalk next to the kerb, alternating sides, out
// of junctions), benches on plazas and pedestrian streets. Small vertex-coloured models lit by the
// shared light, with simple collision (lamp poles: four walls; benches: a box Mario can stand on).
// Styles by region: a dark green lantern on a post in old European towns, a grey cobra-head on a mast
// in America, a slim grey modern pole elsewhere.
//
//   const spots = placeProps(G, { free(xm, zm) -> bool })   (metres)
//   buildProp(spot, groundY(units), P, light, emit(tri), collide(tri))
import { MAT } from './ground.js';
import { makeMesher } from './propmesh.js';
import { LAMPS, plainAtlas } from './streetmodels.js';

const H = (x, z) => { let h = Math.imul(Math.round(x * 10) | 0, 73856093) ^ Math.imul(Math.round(z * 10) | 0, 19349663); h ^= h >>> 13; return (h >>> 0) / 4294967296; };

// the lamp style of a place: from the culture's street_lamp description when there is one (Paris lanterns, cobra
// heads, post-Soviet sodium lamps on concrete, Japanese bell heads, Indian tube-light brackets, Gulf twin arms ...),
// else from the region; `heritage` = the share of old-town lanterns among the modern poles
export function lampStyleOf(region, culture = null, iso = null) {
  const LS = { euro: 'lantern', cobra: 'cobra', jp: 'jp', post: 'modern' };
  const cl = region.climate && region.climate.street && region.climate.street.lamp;
  let base = region.alpine && region.europe ? 'modern' : cl ? LS[cl] || 'modern' : region.america ? 'cobra' : region.europe ? 'lantern' : 'modern';
  let heritage = 0;
  const p = culture && (culture.props || []).find((q) => q.id === 'street_lamp');
  const d = String((p && p.desc) || '').toLowerCase();
  if (iso === 'FR') { base = 'paris'; heritage = 0; }
  else if (/sodium|concrete pole/.test(d) || ['RU', 'BY', 'UA', 'KZ', 'KG', 'UZ', 'TJ', 'TM', 'MD', 'AM', 'AZ', 'GE'].includes(iso)) base = 'sodium';
  else if (/cobra/.test(d)) base = 'cobra';
  else if (/twin-arm|double arms?|two arms/.test(d)) base = 'twin';
  else if (iso === 'JP' || iso === 'KR' || iso === 'TW') base = 'jp';
  else if (['IN', 'BD', 'PK', 'LK', 'NP'].includes(iso)) base = 'tube';
  else if (/grey|steel|modern/.test(d)) base = 'modern';
  if (/lantern|cast-iron|heritage|ornate|colonial|candelabra|farola|acorn/.test(d) && base !== 'paris') heritage = /acorn/.test(d) ? 0.35 : region.europe ? 0.55 : 0.4;
  if (/^(only )?(black|ornate|cast-iron)|wall-bracket lantern on old|black cast-iron wall/.test(d) && !/grey/.test(d)) { base = 'lantern'; heritage = 0; }
  const heritageStyle = /acorn/.test(d) || iso === 'US' ? 'acorn' : 'lantern';
  const cols = ((p && p.colors) || []).map((h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h); if (!m) return null; const v = parseInt(m[1], 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }).filter(Boolean);
  return { base, heritage, heritageStyle, cols };
}

export function placeProps(G, { free = () => true, maxLamps = 90, maxBenches = 16, culture = null, iso = null } = {}) {
  const spots = [];
  const region = G.region;
  const LST = lampStyleOf(region, culture, iso);
  const near = (x, z, d) => spots.some((s) => Math.hypot(s.x - x, s.z - z) < d);
  const nearJunction = (x, z) => G.junctions.some((j) => Math.hypot(j.x - x, j.z - z) < j.r + 5);
  const nearTree = (x, z) => G.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 1.6);
  const okGround = (x, z, ...m) => m.includes(G.materialAt(x, z));
  // lamps: along drivable roads with sidewalks
  let lamps = 0;
  for (const ri of G.roads) {
    if (!ri.drivable || /service/.test(ri.kind) || !ri.SW.some((v) => v > 1.2)) continue;
    const spacing = region.america ? 30 : 26;
    let along = 0, next = spacing * (0.3 + H(ri.pts[0][0], ri.pts[0][1]) * 0.5), side = 1;
    for (let s = 0; s + 1 < ri.pts.length && lamps < maxLamps; s++) {
      const a = ri.pts[s], b = ri.pts[s + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.01) continue;
      const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      while (next <= along + len && lamps < maxLamps) {
        const t = (next - along) / len;
        const half = side > 0 ? ri.L[s] + (ri.L[s + 1] - ri.L[s]) * t : ri.R[s] + (ri.R[s + 1] - ri.R[s]) * t;
        const off = half + 0.65;
        // left of the direction = (uz, -ux) ... matching ground.js (d > 0 is left: (-uz, ux) * d? no: d = px*-uz + pz*ux)
        const nx = -uz * side, nz = ux * side;
        const x = a[0] + ux * next - ux * along + nx * off, z = a[1] + uz * (next - along) + nz * off;
        const px = a[0] + (b[0] - a[0]) * t + nx * off, pz = a[1] + (b[1] - a[1]) * t + nz * off;
        if (okGround(px, pz, MAT.SIDEWALK, MAT.KERB, MAT.PLAZA) && !nearJunction(px, pz) && !nearTree(px, pz) && !near(px, pz, 8) && free(px, pz)) {
          // the arm points to the road
          const narrow = half < 3.6 || /residential|living|pedestrian|unclassified/.test(ri.kind);
          const style = LST.heritage && H(px * 1.7, pz * 1.3) < LST.heritage * (narrow ? 1.3 : 0.6) ? LST.heritageStyle : LST.base;
          spots.push({ type: 'lamp', style, cols: LST.cols, x: px, z: pz, dir: [-nx, -nz], reach: Math.min(half * 0.5, 2.2) });
          lamps++;
          side = -side;
        }
        void x; void z;
        next += spacing;
      }
      along += len;
    }
  }
  // benches: beside pedestrian streets / plazas, facing the middle, and under plaza trees
  let benches = 0;
  for (const ri of G.roads) {
    if (ri.drivable || !/pedestrian|living_street/.test(ri.kind)) continue;
    const half = Math.max(3, (ri.r.width || 6) / 2);
    let along = 0, next = 9 + H(ri.pts[0][0], ri.pts[0][1]) * 8, side = 1;
    for (let s = 0; s + 1 < ri.pts.length && benches < maxBenches; s++) {
      const a = ri.pts[s], b = ri.pts[s + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.01) continue;
      const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      while (next <= along + len && benches < maxBenches) {
        const t = (next - along) / len;
        const off = half - 0.9;
        const nx = -uz * side, nz = ux * side;
        const px = a[0] + (b[0] - a[0]) * t + nx * off, pz = a[1] + (b[1] - a[1]) * t + nz * off;
        if (okGround(px, pz, MAT.PLAZA, MAT.SIDEWALK, MAT.COBBLE) && !near(px, pz, 6) && !nearTree(px, pz) && free(px, pz) && free(px + nx * 1.2, pz + nz * 1.2)) {
          spots.push({ type: 'bench', x: px, z: pz, dir: [-nx, -nz], along: [ux, uz] });
          benches++;
          side = -side;
        }
        next += 22;
      }
      along += len;
    }
  }
  return spots;
}

const clampC = (v) => Math.max(0, Math.min(255, Math.round(v)));

// one prop: emit(tri of {x,y,z,s,t,r,g,b,a}) for the look, collide([[x,y,z] x3]) for Mario
export function buildProp(sp, g, P, light, emit, collide) {
  const U = P.U;
  const X = sp.x * U, Z = sp.z * U;
  const lit = (c, n) => { const s = light.shade(n); return { r: clampC(c[0] * s[0] * 1.1), g: clampC(c[1] * s[1] * 1.1), b: clampC(c[2] * s[2] * 1.1) }; };
  const V = (x, y, z, c) => ({ x: Math.round(x), y: Math.round(y), z: Math.round(z), s: 0, t: 0, ...c, a: 255 });
  let n = 0;
  // an axis-aligned-in-its-frame box: centre (cx, cz) in units, half sizes along (ax, az) = unit frame vectors
  const box = (cx, cz, y0, y1, hu, hv, fu, col, { top = true, bottom = false, solid = false, bottomColor = null } = {}) => {
    const fv = [-fu[1], fu[0]];
    const P4 = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([a, b]) => [cx + fu[0] * a + fv[0] * b, cz + fu[1] * a + fv[1] * b]);
    for (let k = 0; k < 4; k++) {
      const p = P4[k], q = P4[(k + 1) % 4];
      const mx = (p[0] + q[0]) / 2 - cx, mz = (p[1] + q[1]) / 2 - cz, ml = Math.hypot(mx, mz) || 1;
      const nrm = [mx / ml, 0, mz / ml];
      const c = lit(col, nrm), cb = lit(col.map((v) => v * 0.8), nrm);
      const A = V(p[0], y0, p[1], cb), B = V(q[0], y0, q[1], cb), C = V(q[0], y1, q[1], c), D = V(p[0], y1, p[1], c);
      emit(out([A, B, C], nrm)); emit(out([A, C, D], nrm)); n += 2;
      if (solid) { collide(outP([[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]]], nrm)); collide(outP([[p[0], y0, p[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], nrm)); }
    }
    if (top) {
      const c = lit(col, [0, 1, 0]);
      const T = P4.map((p) => V(p[0], y1, p[1], c));
      emit(out([T[0], T[1], T[2]], [0, 1, 0])); emit(out([T[0], T[2], T[3]], [0, 1, 0])); n += 2;
      if (solid) { const Q = P4.map((p) => [Math.round(p[0]), Math.round(y1), Math.round(p[1])]); collide(outP([Q[0], Q[1], Q[2]], [0, 1, 0])); collide(outP([Q[0], Q[2], Q[3]], [0, 1, 0])); }
    }
    if (bottom) {
      const c = bottomColor ? { r: bottomColor[0], g: bottomColor[1], b: bottomColor[2] } : lit(col.map((v) => v * 0.6), [0, -1, 0]);
      const T = P4.map((p) => V(p[0], y0, p[1], c));
      emit(out([T[0], T[1], T[2]], [0, -1, 0])); emit(out([T[0], T[2], T[3]], [0, -1, 0])); n += 2;
    }
  };
  // a four-sided cap
  const pyramid = (cx, cz, y0, y1, hu, fu, col) => {
    const fv = [-fu[1], fu[0]];
    const P4 = [[-hu, -hu], [hu, -hu], [hu, hu], [-hu, hu]].map(([a, b]) => [cx + fu[0] * a + fv[0] * b, cz + fu[1] * a + fv[1] * b]);
    const T = V(cx, y1, cz, lit(col, [0, 1, 0]));
    for (let k = 0; k < 4; k++) {
      const p = P4[k], q = P4[(k + 1) % 4];
      const mx = (p[0] + q[0]) / 2 - cx, mz = (p[1] + q[1]) / 2 - cz, ml = Math.hypot(mx, mz) || 1;
      const nrm = [mx / ml * 0.7, 0.7, mz / ml * 0.7];
      emit(out([V(p[0], y0, p[1], lit(col, nrm)), V(q[0], y0, q[1], lit(col, nrm)), T], nrm)); n++;
    }
  };
  // a collision post (so Mario and the cars bump into poles)
  const post = (r, top) => {
    const c4 = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([a, b]) => [Math.round(X + a), Math.round(Z + b)]);
    for (let k = 0; k < 4; k++) {
      const p = c4[k], q = c4[(k + 1) % 4];
      const o = [(p[0] + q[0]) / 2 - X, 0, (p[1] + q[1]) / 2 - Z];
      const quad = [[p[0], g - 20, p[1]], [q[0], g - 20, q[1]], [q[0], top, q[1]], [p[0], top, p[1]]];
      collide(outP([quad[0], quad[1], quad[2]], o)); collide(outP([quad[0], quad[2], quad[3]], o));
    }
  };
  const fu = sp.dir || [1, 0];
  if (sp.type === 'lamp') {
    // the lamp models (streetmodels.js: per-country styles) through the prop kit's mesher
    const M = makeMesher({ U, light, atlas: plainAtlas, emit: (layer, tri) => { emit(tri); n++; }, collide: (tri) => collide(tri) });
    M.begin({ fam: 'lamp' }, X, Z, g, fu, g);
    (LAMPS[sp.style] || LAMPS.modern)(M, { reach: sp.reach || 1.5, cols: sp.cols || [] });
  } else if (sp.type === 'bench') {
    // seat (wood) on two iron legs, a backrest at the back (away from the street's middle)
    const along = [fu[1], -fu[0]];
    const len = 0.9 * U, dep = 0.22 * U;
    const wood = [150, 104, 64], iron = [52, 54, 56];
    const seatY = g + 0.42 * U;
    box(X, Z, g - 4, seatY - 0.06 * U, dep * 0.8, len * 0.8, fu, iron, { top: false });
    box(X, Z, seatY - 0.06 * U, seatY, dep, len, fu, wood);
    const bx = X - fu[0] * dep * 0.9, bz = Z - fu[1] * dep * 0.9;
    box(bx, bz, seatY + 0.08 * U, seatY + 0.42 * U, 0.03 * U, len, fu, wood);
    // collision: a box to the seat height (Mario jumps on it)
    collideBox(collide, X, Z, g - 20, Math.round(seatY), dep * 1.05, len * 1.02, fu);
  }
  return n;
}

function collideBox(collide, cx, cz, y0, y1, hu, hv, fu) {
  const fv = [-fu[1], fu[0]];
  const P4 = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([a, b]) => [Math.round(cx + fu[0] * a + fv[0] * b), Math.round(cz + fu[1] * a + fv[1] * b)]);
  for (let k = 0; k < 4; k++) {
    const p = P4[k], q = P4[(k + 1) % 4];
    const o = [(p[0] + q[0]) / 2 - cx, 0, (p[1] + q[1]) / 2 - cz];
    collide(outP([[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]]], o));
    collide(outP([[p[0], y0, p[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], o));
  }
  const Q = P4.map((p) => [p[0], y1, p[1]]);
  collide(outP([Q[0], Q[1], Q[2]], [0, 1, 0])); collide(outP([Q[0], Q[2], Q[3]], [0, 1, 0]));
}

// winding helpers: the triangle's SM64 normal ((b - a) x (c - b)) towards dir
function nrmOf(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - b[0], vy = c[1] - b[1], vz = c[2] - b[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}
function out(tri, dir) {
  const n = nrmOf(...tri.map((v) => [v.x, v.y, v.z]));
  return n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] >= 0 ? tri : [tri[0], tri[2], tri[1]];
}
function outP(tri, dir) {
  const n = nrmOf(...tri);
  return n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] >= 0 ? tri : [tri[0], tri[2], tri[1]];
}
