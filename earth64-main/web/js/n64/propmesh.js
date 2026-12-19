// The prop kit's mesher and shared model parts (propmodels.js, propmodels2.js): builds a prop in its local frame
// (a = right, y = up, c = forward = towards the street or the open space; metres), lights every vertex with the
// shared light (light.js), bakes ambient occlusion and grime into the vertex colours (darker towards the ground,
// darker in creases), winds triangles towards their normal (SM64's rule) and emits them per texture layer:
//   'o'  the opaque atlas (pk_atlas: plain faces sample its white block, the vertex colour carries the paint)
//   'p'  the opaque detail atlas (pk_atlas_p: vending fronts, AC fans, posters, kilims, nobori, manhole art)
//   'a'  the cut-out atlas (pk_atlas_a: flags, clothes, railings, foliage ...), two-sided
//   'w'  the double-resolution cut-outs (pk_atlas_w: wheels, chair legs, glazing), two-sided
// Parts built inside M.fine(() => ...) are small details: propkit.js puts them into the near chunks (they fade out
// with the clutter at ~20 m while the silhouette of a kiosk or a stall stays to ~36 m) -- a LOD for free.
//
//   const M = makeMesher({ U, light, atlas, emit(layer, tri, item, fine), collide(tri, kind) })
//   M.begin(item, X, Z, g, f, gmin)   (units; f = facing [fx, fz])
import { REGIONS } from './propatlas.js';

const clamp8 = (v) => Math.max(0, Math.min(255, Math.round(v)));

export function nrmOf(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - b[0], vy = c[1] - b[1], vz = c[2] - b[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

export function makeMesher({ U, light, atlas, emit, collide }) {
  let F = null;
  const M = { n: 0, base: 0, U, rect: atlas.rect, fineOn: false };
  M.begin = (it, X, Z, g, f, gmin = g) => {
    const l = Math.hypot(f[0], f[1]) || 1, fx = f[0] / l, fz = f[1] / l;
    F = { X, Z, g, fx, fz, rx: -fz, rz: fx, it };
    M.n = 0; M.it = it; M.base = Math.min(0, (gmin - g) / U) - 0.04; M.fineOn = false; M.shadowRect = undefined;
  };
  // small details: near tier only (see the header)
  M.fine = (fn) => { const o = M.fineOn; M.fineOn = true; try { fn(); } finally { M.fineOn = o; } };
  const W = (a, y, c) => [F.X + (F.rx * a + F.fx * c) * U, F.g + y * U, F.Z + (F.rz * a + F.fz * c) * U];
  M.W = W;
  const wn = (n) => [F.rx * n[0] + F.fx * n[2], n[1], F.rz * n[0] + F.fz * n[2]];
  M.wn = wn;
  // baked occlusion: the bottom 45 cm darken towards the ground (contact AO and grime), k = 0.68 .. 1
  const aoK = (y) => { const t = Math.max(0, Math.min(1, (y - M.base) / 0.45)); return 0.68 + 0.32 * t * (2 - t); };
  const lit = (col, n, k = 1) => { const s = light.shade(n); return [clamp8(col[0] * s[0] * 1.1 * k), clamp8(col[1] * s[1] * 1.1 * k), clamp8(col[2] * s[2] * 1.1 * k)]; };
  const vtx = (p, st, c) => ({ x: Math.round(p[0]), y: Math.round(p[1]), z: Math.round(p[2]), s: st[0], t: st[1], r: c[0], g: c[1], b: c[2], a: 255 });
  const put = (layer, A, B, C, n) => {
    const g = nrmOf([A.x, A.y, A.z], [B.x, B.y, B.z], [C.x, C.y, C.z]);
    if (!g[0] && !g[1] && !g[2]) return;
    emit(layer, g[0] * n[0] + g[1] * n[1] + g[2] * n[2] >= 0 ? [A, B, C] : [A, C, B], F.it, M.fineOn);
    M.n++;
  };
  const layerOf = (reg, alpha) => {
    const at = reg ? REGIONS[reg]?.[0] || 'o' : 'o';
    const isA = alpha ?? (at === 'a' || at === 'w');
    return at === 'w' ? 'w' : isA ? 'a' : at === 'p' ? 'p' : 'o';
  };
  M.layerOf = layerOf;
  const uvOf = (reg, alpha) => {
    if (!reg) { const w = alpha ? atlas.awhite : atlas.white; return [w, w, w, w]; }
    const [s0, t0, s1, t1] = atlas.rect(reg);
    return [[s0, t1], [s1, t1], [s1, t0], [s0, t0]];
  };
  // a quad p0..p3 (local, counter-clockwise seen from n: bottom-left, bottom-right, top-right, top-left)
  // o.ns: per-vertex normals (smooth shading); o.ks: per-vertex brightness; o.sub: [u0, v0, u1, v1] part of the region
  M.face = (p, n, col, reg = null, { alpha = null, dbl = false, ao = true, k = 1, uv = null, ns = null, ks = null, sub = null } = {}) => {
    const layer = layerOf(reg, alpha);
    const isA = layer === 'a' || layer === 'w';
    const nw = wn(n);
    let st = uv || uvOf(reg, isA);
    if (sub && reg && !uv) { const [s0, t0, s1, t1] = atlas.rect(reg), S = (u) => s0 + (s1 - s0) * u, T = (v) => t1 - (t1 - t0) * v; st = [[S(sub[0]), T(sub[1])], [S(sub[2]), T(sub[1])], [S(sub[2]), T(sub[3])], [S(sub[0]), T(sub[3])]]; }
    const cs = p.map((q, i) => lit(col, ns ? wn(ns[i]) : nw, k * (ks ? ks[i] : 1) * (ao ? aoK(q[1]) : 1)));
    const V4 = p.map((q, i) => vtx(W(...q), st[i], cs[i]));
    put(layer, V4[0], V4[1], V4[2], nw); put(layer, V4[0], V4[2], V4[3], nw);
    if (dbl && (layer === 'o' || layer === 'p')) { const nb = nw.map((v) => -v), cb = p.map((q) => lit(col, nb, k * 0.85 * (ao ? aoK(q[1]) : 1))); const B4 = p.map((q, i) => vtx(W(...q), st[i], cb[i])); put(layer, B4[0], B4[2], B4[1], nb); put(layer, B4[0], B4[3], B4[2], nb); }
  };
  M.tri = (p, n, col, { alpha = false, k = 1, st = null, ns = null, ao = true, reg = null } = {}) => {
    const nw = wn(n), w = alpha ? atlas.awhite : atlas.white;
    const V3 = p.map((q, i) => vtx(W(...q), st ? st[i] : w, lit(col, ns ? wn(ns[i]) : nw, k * (ao ? aoK(q[1]) : 1))));
    put(reg ? layerOf(reg, alpha) : alpha ? 'a' : 'o', V3[0], V3[1], V3[2], nw);
  };
  // an axis-aligned box in the local frame; o.uv / o.cols per face: f(ront +c) b(ack) l(eft -a) r(ight +a) t(op)
  M.box = (a0, a1, y0, y1, c0, c1, col, o = {}) => {
    const { top = true, bottom = false, uv = {}, cols = {}, skip = '', taper = 0, k = 1, subs = {} } = o;
    const ta = (a1 - a0) * taper / 2, tc = (c1 - c0) * taper / 2;
    const A0 = a0 + ta, A1 = a1 - ta, C0 = c0 + tc, C1 = c1 - tc;
    const ny = taper ? 0.3 : 0;
    if (!skip.includes('f')) M.face([[a0, y0, c1], [a1, y0, c1], [A1, y1, C1], [A0, y1, C1]], [0, ny, 1], cols.f || col, uv.f, { k, sub: subs.f });
    if (!skip.includes('b')) M.face([[a1, y0, c0], [a0, y0, c0], [A0, y1, C0], [A1, y1, C0]], [0, ny, -1], cols.b || col, uv.b, { k, sub: subs.b });
    if (!skip.includes('r')) M.face([[a1, y0, c1], [a1, y0, c0], [A1, y1, C0], [A1, y1, C1]], [1, ny, 0], cols.r || col, uv.r, { k, sub: subs.r });
    if (!skip.includes('l')) M.face([[a0, y0, c0], [a0, y0, c1], [A0, y1, C1], [A0, y1, C0]], [-1, ny, 0], cols.l || col, uv.l, { k, sub: subs.l });
    if (top) M.face([[A0, y1, C1], [A1, y1, C1], [A1, y1, C0], [A0, y1, C0]], [0, 1, 0], cols.t || col, uv.t, { ao: false, k, sub: subs.t });
    if (bottom) M.face([[a0, y0, c0], [a1, y0, c0], [a1, y0, c1], [a0, y0, c1]], [0, -1, 0], cols.u || col, null, { ao: false, k: k * 0.7 });
  };
  // a box centred at (a, c) with half sizes
  M.cbox = (a, c, ha, hc, y0, y1, col, o) => M.box(a - ha, a + ha, y0, y1, c - hc, c + hc, col, o);
  // a box with chamfered vertical edges (an octagon in plan; ch = the chamfer in m) and smooth-shaded corners:
  // reads as a rounded cabinet (post boxes, kiosks, bins, AC units) for 8 more triangles than a box.
  // o.front: a region for the front face (+c), o.frontCol; o.top: false; o.cap: a chamfered top edge height
  M.rbox = (a0, a1, y0, y1, c0, c1, col, o = {}) => {
    const ch = Math.min(o.ch ?? 0.05, (a1 - a0) / 2.2, (c1 - c0) / 2.2), { top = true, k = 1 } = o;
    const P = [[a0 + ch, c1], [a1 - ch, c1], [a1, c1 - ch], [a1, c0 + ch], [a1 - ch, c0], [a0 + ch, c0], [a0, c0 + ch], [a0, c1 - ch]];
    const N = [[0, 1], [0.7, 0.7], [1, 0], [0.7, -0.7], [0, -1], [-0.7, -0.7], [-1, 0], [-0.7, 0.7]];
    // vertex normals: the straight faces keep their own, the chamfers blend into them (soft corners)
    for (let e = 0; e < 8; e++) {
      const p = P[e], q = P[(e + 1) % 8], n = N[e];
      const sm = e % 2 === 1; // chamfer faces
      const np = sm ? norm([N[e - 1][0] + n[0], 0, N[e - 1][1] + n[1]]) : [n[0], 0, n[1]];
      const nq = sm ? norm([N[(e + 1) % 8][0] + n[0], 0, N[(e + 1) % 8][1] + n[1]]) : [n[0], 0, n[1]];
      const reg = e === 0 ? o.front || null : e === 4 ? o.back || null : null;
      const cc = e === 0 && o.frontCol ? o.frontCol : col;
      if (e === 0 && o.skipFront) continue;
      M.face([[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], [n[0], 0, n[1]], cc, reg, { k, ns: [np, nq, nq, np], sub: e === 0 ? o.frontSub : null });
    }
    if (top) {
      // the top: a fan of 6 triangles over the octagon
      const yt = y1, ctr = [(a0 + a1) / 2, yt, (c0 + c1) / 2];
      for (let e = 0; e < 8; e += 1) { const p = P[e], q = P[(e + 1) % 8]; if (e % 2 === 1) continue; M.tri([ctr, [p[0], yt, p[1]], [q[0], yt, q[1]]], [0, 1, 0], o.topCol || col, { k: k * 1.02, ao: false }); M.tri([ctr, [q[0], yt, q[1]], [P[(e + 2) % 8][0], yt, P[(e + 2) % 8][1]]], [0, 1, 0], o.topCol || col, { k: k * 1.02, ao: false }); }
    }
  };
  // a solid of revolution around the vertical axis at (a, c): prof = [[r, y], ...] bottom to top, n sides,
  // smooth (Gouraud) shading from per-vertex normals; o.cols[i] colours ring band i (default col), o.cap: close
  // the top with a fan (if the last radius > 0), o.rot, o.bands: { i: region } to texture a band (u around).
  M.lathe = (a, c, prof, n, col, o = {}) => {
    const { rot = 0, cap = true, k = 1, cols = null, bands = {}, half = false } = o;
    const ring = (r, y, s) => { const t = rot + (s / n) * Math.PI * (half ? 1 : 2); return [a + Math.cos(t) * r, y, c + Math.sin(t) * r]; };
    const segs = half ? n : n;
    for (let i = 0; i + 1 < prof.length; i++) {
      const [r0, y0] = prof[i], [r1, y1] = prof[i + 1];
      if (r0 < 1e-4 && r1 < 1e-4) continue;
      // profile normal (outward, up/down): perpendicular to the band's slope; smooth between bands
      const bn = (j) => { const [ra, ya] = prof[Math.max(0, j - 1)], [rb, yb] = prof[Math.min(prof.length - 1, j + 1)]; const dy = yb - ya, dr = rb - ra; const l = Math.hypot(dy, dr) || 1; return [dy / l, -dr / l]; };
      const own = (() => { const dy = y1 - y0, dr = r1 - r0, l = Math.hypot(dy, dr) || 1; return [dy / l, -dr / l]; })();
      // hard edge where the profile turns sharply (> ~50 degrees): own normal
      const sharp = (j) => { if (j <= 0 || j >= prof.length - 1) return true; const a1 = Math.atan2(prof[j][1] - prof[j - 1][1], prof[j][0] - prof[j - 1][0]), a2 = Math.atan2(prof[j + 1][1] - prof[j][1], prof[j + 1][0] - prof[j][0]); return Math.abs(a1 - a2) > 0.9; };
      const n0 = sharp(i) ? own : bn(i), n1 = sharp(i + 1) ? own : bn(i + 1);
      const cc = cols ? cols[Math.min(i, cols.length - 1)] || col : col;
      const R = bands[i] ? atlas.rect(bands[i]) : null;
      for (let s = 0; s < segs; s++) {
        const t0 = rot + (s / n) * Math.PI * (half ? 1 : 2), t1 = rot + ((s + 1) / n) * Math.PI * (half ? 1 : 2), tm = (t0 + t1) / 2;
        const N = (pn, t) => [Math.cos(t) * pn[0], pn[1], Math.sin(t) * pn[0]];
        const st = R ? [[R[0] + (R[2] - R[0]) * s / n, R[3]], [R[0] + (R[2] - R[0]) * (s + 1) / n, R[3]], [R[0] + (R[2] - R[0]) * (s + 1) / n, R[1]], [R[0] + (R[2] - R[0]) * s / n, R[1]]] : null;
        const fn = N(own, tm);
        if (r1 < 1e-4) M.tri([ring(r0, y0, s), ring(r0, y0, s + 1), [a, y1, c]], fn, cc, { k, ns: [N(n0, t0), N(n0, t1), [0, 1, 0]] });
        else if (r0 < 1e-4) M.tri([[a, y0, c], ring(r1, y1, s + 1), ring(r1, y1, s)], fn, cc, { k, ns: [[0, -1, 0], N(n1, t1), N(n1, t0)] });
        else M.face([ring(r0, y0, s), ring(r0, y0, s + 1), ring(r1, y1, s + 1), ring(r1, y1, s)], fn, cc, bands[i] || null, { k, uv: st, ns: [N(n0, t0), N(n0, t1), N(n1, t1), N(n1, t0)] });
      }
    }
    const [rl, yl] = prof[prof.length - 1];
    if (cap && rl > 1e-4) for (let s = 0; s < segs; s++) M.tri([[a, yl, c], ring(rl, yl, s), ring(rl, yl, s + 1)], [0, 1, 0], cols ? cols[cols.length - 1] || col : col, { k, ao: false });
  };
  // an n-sided prism / frustum / cone around the vertical axis at (a, c) (flat shaded)
  M.cyl = (a, c, y0, y1, r0, r1, n, col, o = {}) => {
    const { top = true, bottom = false, uv = null, segCols = null, rot = 0, k = 1, inside = false } = o;
    const R = uv ? atlas.rect(uv) : null;
    for (let s = 0; s < n; s++) {
      const a0 = rot + (s / n) * Math.PI * 2, a1 = rot + ((s + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
      const cc = segCols ? segCols[s % segCols.length] : col;
      const slope = (r0 - r1) / Math.max(0.01, y1 - y0);
      let nn = [Math.cos(am), slope, Math.sin(am)]; const l = Math.hypot(...nn); nn = nn.map((v) => v / l);
      if (inside) nn = [-nn[0], nn[1], -nn[2]];
      const p0 = [a + Math.cos(a0) * r0, y0, c + Math.sin(a0) * r0], p1 = [a + Math.cos(a1) * r0, y0, c + Math.sin(a1) * r0];
      const q0 = [a + Math.cos(a0) * r1, y1, c + Math.sin(a0) * r1], q1 = [a + Math.cos(a1) * r1, y1, c + Math.sin(a1) * r1];
      const st = !R ? null : o.uvPer ? [[R[0], R[3]], [R[2], R[3]], [R[2], R[1]], [R[0], R[1]]] : [[R[0] + (R[2] - R[0]) * s / n, R[3]], [R[0] + (R[2] - R[0]) * (s + 1) / n, R[3]], [R[0] + (R[2] - R[0]) * (s + 1) / n, R[1]], [R[0] + (R[2] - R[0]) * s / n, R[1]]];
      if (r1 <= 0.001) M.tri([p0, p1, [a, y1, c]], nn, cc, { k, st: st ? [st[0], st[1], [(st[2][0] + st[3][0]) / 2, st[2][1]]] : null, reg: uv });
      else M.face([p0, p1, q1, q0], nn, cc, uv, { k, uv: st });
    }
    if (top && r1 > 0.001) for (let s = 0; s < n; s++) {
      const a0 = rot + (s / n) * Math.PI * 2, a1 = rot + ((s + 1) / n) * Math.PI * 2;
      M.tri([[a, y1, c], [a + Math.cos(a0) * r1, y1, c + Math.sin(a0) * r1], [a + Math.cos(a1) * r1, y1, c + Math.sin(a1) * r1]], [0, 1, 0], segCols ? segCols[s % segCols.length] : col, { k, ao: false });
    }
    if (bottom) for (let s = 0; s < n; s++) {
      const a0 = rot + (s / n) * Math.PI * 2, a1 = rot + ((s + 1) / n) * Math.PI * 2;
      M.tri([[a, y0, c], [a + Math.cos(a0) * r0, y0, c + Math.sin(a0) * r0], [a + Math.cos(a1) * r0, y0, c + Math.sin(a1) * r0]], [0, -1, 0], segCols ? segCols[s % segCols.length] : col, { k: k * 0.6, ao: false });
    }
  };
  // a cut-out card (two-sided): centre (a, y0..y1, c), half width hw along the direction (da, dc)
  M.card = (a, c, y0, y1, hw, da, dc, col, reg, { flip = false, sub = null } = {}) => {
    const l = Math.hypot(da, dc) || 1, ux = da / l, uz = dc / l;
    const p = [[a - ux * hw, y0, c - uz * hw], [a + ux * hw, y0, c + uz * hw], [a + ux * hw, y1, c + uz * hw], [a - ux * hw, y1, c - uz * hw]];
    let uv = null;
    if (reg) {
      let [s0, t0, s1, t1] = atlas.rect(reg);
      if (sub) { const S = (u) => s0 + (s1 - s0) * u, T = (v) => t1 - (t1 - t0) * v; [s0, t0, s1, t1] = [S(sub[0]), T(sub[3]), S(sub[2]), T(sub[1])]; }
      uv = flip ? [[s1, t1], [s0, t1], [s0, t0], [s1, t0]] : [[s0, t1], [s1, t1], [s1, t0], [s0, t0]];
    }
    M.face(p, [-uz, 0, ux], col, reg, { alpha: true, ao: false, uv });
  };
  // a sagging wire / string between two local points: a thin vertical ribbon, both sides
  M.wire = (A, B, sag, hw, col, segs = 4, { alpha = false, at = null } = {}) => {
    let prev = null;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, P = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t - sag * 4 * t * (1 - t), A[2] + (B[2] - A[2]) * t];
      if (at) at(P, t, i);
      if (prev) {
        const n = [-(P[2] - prev[2]), 0, P[0] - prev[0]];
        const l = Math.hypot(n[0], n[2]) || 1;
        M.face([[prev[0], prev[1] - hw, prev[2]], [P[0], P[1] - hw, P[2]], [P[0], P[1] + hw, P[2]], [prev[0], prev[1] + hw, prev[2]]], [n[0] / l, 0.3, n[2] / l], col, null, { dbl: !alpha, alpha, ao: false });
      }
      prev = P;
    }
  };
  // a rounded low blob (heads, domes, bird bodies): a squashed octahedron with smooth normals, 8 triangles
  M.blob = (a, y, c, r, ry, col, k = 1, { rc = r, rot = 0.4 } = {}) => {
    const ring = [0, 1, 2, 3].map((i) => [a + Math.cos(i * Math.PI / 2 + rot) * r, y, c + Math.sin(i * Math.PI / 2 + rot) * rc]);
    const rn = [0, 1, 2, 3].map((i) => [Math.cos(i * Math.PI / 2 + rot), 0, Math.sin(i * Math.PI / 2 + rot)]);
    for (let i = 0; i < 4; i++) {
      const p = ring[i], q = ring[(i + 1) % 4], m = [Math.cos((i + 0.5) * Math.PI / 2 + rot), 0, Math.sin((i + 0.5) * Math.PI / 2 + rot)];
      M.tri([p, q, [a, y + ry, c]], [m[0], 0.7, m[2]], col, { k, ns: [rn[i], rn[(i + 1) % 4], [0, 1, 0]], ao: false });
      M.tri([q, p, [a, y - ry * 0.8, c]], [m[0], -0.6, m[2]], col, { k: k * 0.8, ns: [rn[(i + 1) % 4], rn[i], [0, -1, 0]], ao: false });
    }
  };
  // a flat ellipse lying on a plane (dials, lids, signs): centre, two half axes as local vectors, n segments
  M.disc = (C, ux, vy, n, nrm, col, { k = 1, reg = null } = {}) => {
    const R = reg ? atlas.rect(reg) : null;
    const pt = (t) => [C[0] + ux[0] * Math.cos(t) + vy[0] * Math.sin(t), C[1] + ux[1] * Math.cos(t) + vy[1] * Math.sin(t), C[2] + ux[2] * Math.cos(t) + vy[2] * Math.sin(t)];
    const stOf = (t) => (R ? [(R[0] + R[2]) / 2 + Math.cos(t) * (R[2] - R[0]) / 2, (R[1] + R[3]) / 2 - Math.sin(t) * (R[3] - R[1]) / 2] : null);
    for (let s = 0; s < n; s++) {
      const t0 = (s / n) * Math.PI * 2, t1 = ((s + 1) / n) * Math.PI * 2;
      M.tri([C, pt(t0), pt(t1)], nrm, col, { k, ao: false, reg, st: R ? [[(R[0] + R[2]) / 2, (R[1] + R[3]) / 2], stOf(t0), stOf(t1)] : null });
    }
  };
  // ---- collision (world units, rounded)
  const P3 = (a, y, c) => W(a, y, c).map(Math.round);
  const colQuad = (p, q, r, s, n, kind) => {
    for (const t of [[p, q, r], [p, r, s]]) { const g = nrmOf(...t); collide(g[0] * n[0] + g[1] * n[1] + g[2] * n[2] >= 0 ? t : [t[0], t[2], t[1]], kind); }
  };
  M.solid = (a0, a1, y0, y1, c0, c1, kind = 'prop', { top = true } = {}) => {
    const B = [[a0, c0], [a1, c0], [a1, c1], [a0, c1]];
    const yb = Math.min(y0, M.base - 0.2);
    for (let e = 0; e < 4; e++) {
      const [pa, pc] = B[e], [qa, qc] = B[(e + 1) % 4];
      const n = wn([(pa + qa) / 2 - (a0 + a1) / 2, 0, (pc + qc) / 2 - (c0 + c1) / 2]);
      colQuad(P3(pa, yb, pc), P3(qa, yb, qc), P3(qa, y1, qc), P3(pa, y1, pc), n, kind);
    }
    if (top) colQuad(...B.map(([a, c]) => P3(a, y1, c)), [0, 1, 0], kind);
  };
  M.pole = (a, c, r, y1, kind = 'prop') => M.solid(a - r, a + r, M.base - 0.2, y1, c - r, c + r, kind, { top: false });
  // the contact shadow under the item (local rect a0..a1 x c0..c1, or none): propkit.js lays it on the ground
  M.shadow = (a0, a1, c0, c1, dark = 1) => { M.shadowRect = a0 === null ? null : [a0, a1, c0, c1, dark]; };
  M.lit = lit;
  return M;
}

// ---- helpers for the builders ----------------------------------------------------------------------------------
export const K = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const GREY = [128, 130, 132], DARK = [44, 46, 48], STEEL = [150, 154, 158], WHITE = [238, 238, 232], WOOD = [150, 106, 66], STONE = [190, 184, 172], GOLD = [214, 170, 60], CONCRETE = [176, 172, 164], TERRA = [176, 96, 60], IRON = [36, 38, 40], BRASS = [196, 160, 80];
export const c0 = (it, d) => it.cols[0] || d, c1 = (it, d) => it.cols[1] || d, c2 = (it, d) => it.cols[2] || d;
export const sz = (it, i, lo, hi, d) => { const v = it.sz && it.sz[i]; return Number.isFinite(v) && v > 0 ? Math.max(lo, Math.min(hi, v)) : d; };
// a deterministic 0..1 per item and salt
export const rh = (it, s) => { const x = Math.sin((it.seed || 0.37) * 12.9898 * (s + 1) + s * 78.233) * 43758.5453; return x - Math.floor(x); };

// a sub-frame inside an item: (x along the object, y, z across) at (a0, c0) turned by yaw -> local [a, y, c]
export const subFrame = (a0, c0, yaw) => { const ca = Math.cos(yaw), sa = Math.sin(yaw); return (x, y, z) => [a0 + x * ca - z * sa, y, c0 + x * sa + z * ca]; };
// a thin double-sided strip between two points (x, y along the object's length / height), in the plane z = z0
export function strip(M, F, x0, y0, x1, y1, w, col, z0 = 0) {
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, ox = -dy / l * w / 2, oy = dx / l * w / 2;
  const p = [F(x0 - ox, y0 - oy, z0), F(x1 - ox, y1 - oy, z0), F(x1 + ox, y1 + oy, z0), F(x0 + ox, y0 + oy, z0)];
  const n0 = F(0, 0, 1), o = F(0, 0, 0), nrm = [n0[0] - o[0], 0, n0[2] - o[2]];
  M.face(p, nrm, col, null, { dbl: true, ao: false });
}
// a wheel: a cut-out disc card in the plane z = z0
export function wheel(M, F, x, y, r, reg, z0 = 0) {
  const p = [F(x - r, y - r, z0), F(x + r, y - r, z0), F(x + r, y + r, z0), F(x - r, y + r, z0)];
  const n0 = F(0, 0, 1), o = F(0, 0, 0);
  const [s0, t0, s1, t1] = M.rect(reg);
  M.face(p, [n0[0] - o[0], 0, n0[2] - o[2]], [255, 255, 255], reg, { alpha: true, ao: false, uv: [[s0, t1], [s1, t1], [s1, t0], [s0, t0]] });
}
// a sub-framed box (x along, z across, y up) for vehicles and furniture turned inside an item
export function fbox(M, F, x0, x1, y0, y1, z0, z1, col, { top = true, taper = 0, k = 1 } = {}) {
  const P = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const tx = (x1 - x0) * taper / 2, tz = (z1 - z0) * taper / 2;
  const Q = [[x0 + tx, z0 + tz], [x1 - tx, z0 + tz], [x1 - tx, z1 - tz], [x0 + tx, z1 - tz]];
  const o = F(0, 0, 0);
  for (let e = 0; e < 4; e++) {
    const p = F(P[e][0], 0, P[e][1]), q = F(P[(e + 1) % 4][0], 0, P[(e + 1) % 4][1]), pt = F(Q[e][0], 0, Q[e][1]), qt = F(Q[(e + 1) % 4][0], 0, Q[(e + 1) % 4][1]);
    const mx = (P[e][0] + P[(e + 1) % 4][0]) / 2 - (x0 + x1) / 2, mz = (P[e][1] + P[(e + 1) % 4][1]) / 2 - (z0 + z1) / 2;
    const m = F(mx, 0, mz);
    M.face([[p[0], y0, p[2]], [q[0], y0, q[2]], [qt[0], y1, qt[2]], [pt[0], y1, pt[2]]], [m[0] - o[0], taper ? 0.3 : 0, m[2] - o[2]], col, null, { k });
  }
  if (top) M.face(Q.map((q) => { const w = F(q[0], 0, q[1]); return [w[0], y1, w[2]]; }), [0, 1, 0], col, null, { ao: false, k });
}

// a bistro / café chair: seat, a curved back (two segments), legs as two crossed cut-out cards (~16 triangles)
export function chair(M, a, c, rot, col, h = 0.45, w = 0.42, { back = 0.42, rattan = false } = {}) {
  const ca = Math.cos(rot), sa = Math.sin(rot);
  const R = (x, z) => [a + x * ca - z * sa, c + x * sa + z * ca];
  const hw = w / 2;
  const s = [R(-hw, -hw), R(hw, -hw), R(hw, hw), R(-hw, hw)];
  M.face(s.map(([x, z]) => [x, h, z]), [0, 1, 0], col, null, { ao: false, k: 1.05 });
  M.face(s.map(([x, z]) => [x, h - 0.04, z]), [0, -1, 0], K(col, 0.7), null, { ao: false });
  // the seat's front edge (a thickness)
  M.face([[s[3][0], h - 0.04, s[3][1]], [s[2][0], h - 0.04, s[2][1]], [s[2][0], h, s[2][1]], [s[3][0], h, s[3][1]]], [-sa, 0, ca], K(col, 0.9), null, { ao: false, dbl: true });
  M.card(a, c, M.base, h - 0.02, hw * 1.25, ca - sa, sa + ca, K(col, 0.9), 'legs');
  M.card(a, c, M.base, h - 0.02, hw * 1.25, ca + sa, sa - ca, K(col, 0.9), 'legs');
  // back: a bent panel (two segments, the sides swept forward a little: a bistro chair's hoop)
  const bc = rattan ? K(col, 1.1) : col;
  const p0 = R(-hw, -hw + 0.04), p1 = R(0, -hw - 0.06), p2 = R(hw, -hw + 0.04);
  const up = (p, y, d) => { const q = R(0, -hw - 0.06 - d); const o = [q[0] - p1[0], q[1] - p1[1]]; return [p[0] + o[0], y, p[1] + o[1]]; };
  for (const [pa, pb] of [[p0, p1], [p1, p2]]) M.face([[pa[0], h, pa[1]], [pb[0], h, pb[1]], up(pb, h + back, 0.07), up(pa, h + back, 0.07)], [sa, 0.15, -ca], bc, null, { dbl: true, ao: false });
}
export function table(M, a, c, r, h, col, round = true, { foot = true } = {}) {
  if (round) { M.cyl(a, c, h - 0.035, h, r, r, 6, col, { bottom: false }); }
  else M.cbox(a, c, r, r, h - 0.035, h, col, { bottom: false });
  if (foot && round) {
    // a bistro table: one cast-iron column on a round foot
    M.cyl(a, c, M.base, 0.05, 0.2, 0.16, 5, IRON, { top: true });
    M.cyl(a, c, 0.05, h - 0.035, 0.025, 0.025, 3, IRON, { top: false });
  } else {
    M.card(a, c, M.base, h - 0.03, r * 0.9, 1, 0, K(col, 0.8), 'tlegs');
    M.card(a, c, M.base, h - 0.03, r * 0.9, 0, 1, K(col, 0.8), 'tlegs');
  }
}
// a parasol: a pole, a ribbed canopy (n panels alternating cols, a scalloped valance), a darker underside
export function parasol(M, a, c, h, r, cols, sides = 8, { valance = true, finial = true } = {}) {
  M.cyl(a, c, M.base, h, 0.025, 0.025, 4, [220, 220, 214], { top: false });
  const segCols = Array.from({ length: sides }, (_, i) => cols[i % cols.length]);
  const rise = r * 0.3, yE = h - rise;
  for (let s = 0; s < sides; s++) {
    const a0 = (s / sides) * Math.PI * 2, a1 = ((s + 1) / sides) * Math.PI * 2, am = (a0 + a1) / 2;
    const P0 = [a + Math.cos(a0) * r, yE, c + Math.sin(a0) * r], P1 = [a + Math.cos(a1) * r, yE, c + Math.sin(a1) * r];
    // each panel sags a little between its ribs: a mid point lower and further in
    const Pm = [a + Math.cos(am) * r * 0.62, yE + rise * 0.55, c + Math.sin(am) * r * 0.62];
    const nm = [Math.cos(am) * 0.45, 0.9, Math.sin(am) * 0.45];
    M.tri([P0, P1, [a, h, c]], nm, segCols[s], { ao: false, ns: [[Math.cos(a0) * 0.5, 0.85, Math.sin(a0) * 0.5], [Math.cos(a1) * 0.5, 0.85, Math.sin(a1) * 0.5], [0, 1, 0]] });
    void Pm;
    M.tri([P1, P0, [a, h - 0.05, c]], [0, -1, 0], segCols[s], { k: 0.6, ao: false });
    if (valance) M.face([[P0[0], yE - 0.14, P0[2]], [P1[0], yE - 0.14, P1[2]], P1, P0], [Math.cos(am), 0, Math.sin(am)], segCols[s], null, { dbl: true, ao: false, k: 0.95 });
  }
  if (finial) M.blob(a, h + 0.03, c, 0.04, 0.05, [230, 228, 220]);
}
// four-legged animal: a tapered body with a rounded back, legs, neck, head with snout, ears, tail
export function quadruped(M, L, Hh, col, { head = 0.3, horns = null, hump = false, tailUp = false, sit = false, spots = null, snout = 0.5, ears = 'up', belly = null, lie = false } = {}) {
  const w = L * 0.3, leg = Hh * 0.55, dark = K(col, 0.72), bel = belly || K(col, 1.08);
  const hc = L / 2 + head * 0.3;
  if (lie) {
    // lying down (cats and dogs in the shade): a low loaf, the head up
    M.rbox(-w / 2, w / 2, M.base, Hh * 0.45, -L * 0.45, L * 0.35, col, { ch: w * 0.3 });
    M.box(-w * 0.35, w * 0.35, Hh * 0.45, Hh * 0.5, -L * 0.35, L * 0.25, K(col, 1.06), { taper: 0.3 });
  } else if (sit) {
    M.rbox(-w / 2, w / 2, M.base, Hh * 0.62, -L * 0.28, L * 0.12, col, { ch: w * 0.25 });
    M.box(-w * 0.42, w * 0.42, Hh * 0.62, Hh * 0.72, -L * 0.24, L * 0.1, col, { taper: 0.35 });
    for (const sg of [-1, 1]) M.box(sg * w * 0.3 - 0.025, sg * w * 0.3 + 0.025, M.base, Hh * 0.5, L * 0.08, L * 0.16, dark, { top: false });
  } else {
    M.rbox(-w / 2, w / 2, leg, Hh * 0.92, -L / 2, L / 2, col, { ch: w * 0.28, top: false });
    M.box(-w / 2 * 0.98, w / 2 * 0.98, Hh * 0.92, Hh, -L / 2 * 0.95, L / 2 * 0.95, K(col, 1.04), { taper: 0.25 });
    M.face([[-w / 2, leg, -L / 2], [w / 2, leg, -L / 2], [w / 2, leg, L / 2], [-w / 2, leg, L / 2]], [0, -1, 0], bel, null, { ao: false, k: 0.75 });
    for (const c of [L / 2 - L * 0.12, -L / 2 + L * 0.12]) for (const sg of [-1, 1]) M.box(sg * w * 0.3 - L * 0.032, sg * w * 0.3 + L * 0.032, M.base, leg + 0.03, c - L * 0.035, c + L * 0.035, c > 0 ? dark : K(col, 0.8), { top: false, taper: -0.1 });
  }
  if (spots) M.box(-w / 2 - 0.006, w / 2 + 0.006, Hh * 0.7, Hh * 0.93, -L * 0.25, L * 0.05, spots, { top: false, skip: 'fb' });
  // neck + head + snout, forward (+c)
  const hy = lie ? Hh * 0.75 : sit ? Hh * 0.98 : Hh + head * 0.45, hz = lie ? L * 0.3 : sit ? L * 0.2 : hc;
  M.box(-head * 0.32, head * 0.32, hy - head * 0.95, hy - head * 0.15, hz - head * 0.6, hz - head * 0.05, col, { taper: 0.1 });
  M.rbox(-head * 0.42, head * 0.42, hy - head * 0.42, hy + head * 0.4, hz - head * 0.3, hz + head * 0.35, col, { ch: head * 0.12 });
  M.box(-head * 0.24, head * 0.24, hy - head * 0.42, hy - head * 0.02, hz + head * 0.35, hz + head * (0.35 + snout), K(col, 0.95), { taper: 0.12 });
  M.box(-head * 0.08, head * 0.08, hy - head * 0.12, hy - head * 0.02, hz + head * (0.35 + snout), hz + head * (0.37 + snout), [30, 28, 28], { top: false });
  // eyes: two dark dots on the head's front corners
  M.fine(() => { for (const sg of [-1, 1]) M.face([[sg * head * 0.3 - 0.02, hy + head * 0.05, hz + head * 0.352], [sg * head * 0.3 + 0.02, hy + head * 0.05, hz + head * 0.352], [sg * head * 0.3 + 0.02, hy + head * 0.05 + 0.035, hz + head * 0.352], [sg * head * 0.3 - 0.02, hy + head * 0.05 + 0.035, hz + head * 0.352]], [0, 0, 1], [20, 18, 16], null, { ao: false }); });
  if (horns) for (const sg of [-1, 1]) M.tri([[sg * head * 0.3, hy + head * 0.38, hz], [sg * head * 0.62, hy + head * 1.0, hz - head * 0.2], [sg * head * 0.12, hy + head * 0.38, hz + 0.04]], [sg, 0.3, 0], horns);
  for (const sg of [-1, 1]) {
    if (ears === 'up') { M.tri([[sg * head * 0.4, hy + head * 0.36, hz - head * 0.05], [sg * head * 0.34, hy + head * 0.9, hz - head * 0.12], [sg * head * 0.1, hy + head * 0.38, hz - head * 0.05]], [0, 0.3, 1], dark, { k: 1.1 }); M.tri([[sg * head * 0.1, hy + head * 0.38, hz - head * 0.07], [sg * head * 0.34, hy + head * 0.9, hz - head * 0.14], [sg * head * 0.4, hy + head * 0.36, hz - head * 0.07]], [0, 0.3, -1], dark); }
    else M.face([[sg * head * 0.42, hy + head * 0.32, hz - head * 0.12], [sg * head * 0.42, hy + head * 0.32, hz + head * 0.14], [sg * head * 0.5, hy - head * 0.3, hz + head * 0.06], [sg * head * 0.5, hy - head * 0.3, hz - head * 0.06]], [sg, 0, 0], dark, null, { dbl: true, ao: false });
  }
  if (hump) M.lathe(0, L * 0.3, [[w * 0.36, Hh * 0.95], [w * 0.3, Hh + 0.12], [0.02, Hh + 0.2]], 5, col);
  const tc = lie ? -L * 0.45 : sit ? -L * 0.28 : -L / 2;
  const t0 = Hh * (sit || lie ? 0.1 : 0.88), t1 = Hh * (tailUp ? 1.45 : 0.42);
  M.face([[-0.022, t0, tc], [0.022, t0, tc], [0.018, t1, tc - L * (lie ? 0.4 : 0.25)], [-0.018, t1, tc - L * (lie ? 0.4 : 0.25)]], [0, 0.5, -1], dark, null, { dbl: true, ao: false });
}

// a bicycle (~40 triangles): two wheel discs, the frame as thin strips, saddle, bars, a rack or basket
export function bicycle(M, a0, c0, yaw, col, { basket = false, dutch = false } = {}) {
  const F = subFrame(a0, c0, yaw), r = 0.34;
  wheel(M, F, -0.52, r, r, 'wheel'); wheel(M, F, 0.52, r, r, 'wheel');
  const BB = [-0.04, 0.3], seat = [-0.2, 0.8], head = [0.34, 0.82];
  if (dutch) {
    // an omafiets: a low step-through frame, a chain guard, an upright bar, a rear carrier
    strip(M, F, BB[0], BB[1], head[0], head[1] - 0.06, 0.05, col);
    strip(M, F, BB[0] + 0.02, BB[1] + 0.05, head[0] - 0.02, head[1] - 0.22, 0.04, col);
    fbox(M, F, -0.5, -0.06, 0.26, 0.36, -0.03, 0.03, K(col, 0.8), { top: true });
    fbox(M, F, -0.72, -0.28, 0.68, 0.7, -0.1, 0.1, [40, 40, 42]);
  } else strip(M, F, seat[0], seat[1] - 0.04, head[0], head[1], 0.04, col);
  if (!dutch) strip(M, F, BB[0], BB[1], head[0], head[1] - 0.06, 0.045, col);
  strip(M, F, BB[0], BB[1], seat[0], seat[1], 0.04, col);
  strip(M, F, seat[0], seat[1] - 0.05, -0.52, r, 0.03, col);
  strip(M, F, BB[0], BB[1], -0.52, r, 0.03, col);
  strip(M, F, head[0], head[1] + 0.12, 0.52, r, 0.035, K(col, 0.9));
  // mudguards (Dutch / Japanese city bikes): a strip over each wheel
  if (dutch || basket) M.fine(() => { for (const x of [-0.52, 0.52]) strip(M, F, x - 0.28, r + 0.24, x + 0.28, r + 0.3, 0.05, [200, 200, 204]); });
  const s = F(seat[0], seat[1] + 0.04, 0);
  M.cbox(s[0], s[2], 0.08, 0.08, seat[1] + 0.02, seat[1] + 0.08, [34, 32, 30]);
  const h0 = F(head[0] - (dutch ? 0.12 : 0.04), head[1] + 0.15, -0.27), h1 = F(head[0] - (dutch ? 0.12 : 0.04), head[1] + 0.15, 0.27);
  M.face([h0, h1, [h1[0], h1[1] + 0.035, h1[2]], [h0[0], h0[1] + 0.035, h0[2]]], [0, 0, 1], [50, 50, 52], null, { dbl: true, ao: false });
  if (basket) { const b = F(0.6, 0, 0); M.cbox(b[0], b[2], 0.15, 0.15, 0.72, 0.9, [170, 172, 176], { top: false }); }
}
// a parked scooter (~50 triangles): tyres, the rear cowl, seat, floorboard, front shield, bars, a mirror
export function scooter(M, a0, c0, yaw, col) {
  const F = subFrame(a0, c0, yaw), r = 0.26;
  wheel(M, F, -0.62, r, r, 'tyre'); wheel(M, F, 0.62, r, r, 'tyre');
  // (~44 triangles: rows of six along a pavement in Hanoi or Rome)
  fbox(M, F, -0.72, -0.08, 0.3, 0.66, -0.16, 0.16, col, { taper: 0.14 });
  fbox(M, F, -0.62, -0.06, 0.66, 0.76, -0.13, 0.13, [38, 36, 36], { taper: 0.1 });
  fbox(M, F, -0.1, 0.44, 0.24, 0.32, -0.14, 0.14, [70, 70, 72]);
  fbox(M, F, 0.34, 0.46, 0.32, 1.0, -0.17, 0.17, col, { taper: 0.06 });
  strip(M, F, 0.36, 1.06, 0.48, 1.04, 0.05, [44, 44, 46], 0);
  M.fine(() => { const hb = [F(0.43, 1.03, -0.33), F(0.43, 1.03, 0.33)]; M.face([hb[0], hb[1], [hb[1][0], hb[1][1] + 0.04, hb[1][2]], [hb[0][0], hb[0][1] + 0.04, hb[0][2]]], [0, 0, 1], [44, 44, 46], null, { dbl: true, ao: false }); });
  strip(M, F, 0.45, 0.62, 0.62, r, 0.05, [90, 90, 94]);
  M.fine(() => { const t = F(-0.74, 0.5, 0); M.cbox(t[0], t[2], 0.03, 0.08, 0.48, 0.56, [200, 40, 30], { top: false }); });
}
