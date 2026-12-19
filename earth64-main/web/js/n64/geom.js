// 2D polygon helpers on [x, z] points: signed area, simplification, ear-clipping triangulation
// with holes, rectangle clipping, point-in-polygon.

export function signedArea(ring) {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function bounds(ring) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  return [x0, z0, x1, z1];
}

export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(x, z, outer, holes = []) {
  if (!pointInRing(x, z, outer)) return false;
  for (const h of holes) if (pointInRing(x, z, h)) return false;
  return true;
}

function distToSeg(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz;
  let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}
export { distToSeg };

// Douglas-Peucker on a closed ring; drops duplicate / collinear points. Keeps >= 3 points.
export function simplifyRing(ring, tol) {
  let pts = [];
  for (const p of ring) {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-6) pts.push(p);
  }
  if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-6) pts.pop();
  if (pts.length <= 3 || tol <= 0) return pts;
  // split at the two most distant points, simplify both halves
  let far = 0, fd = -1;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > fd) { fd = d; far = i; } }
  const dp = (arr) => {
    if (arr.length <= 2) return arr;
    let idx = -1, md = -1;
    for (let i = 1; i < arr.length - 1; i++) { const d = distToSeg(arr[i], arr[0], arr[arr.length - 1]); if (d > md) { md = d; idx = i; } }
    if (md <= tol) return [arr[0], arr[arr.length - 1]];
    const l = dp(arr.slice(0, idx + 1)), r = dp(arr.slice(idx));
    return l.slice(0, -1).concat(r);
  };
  const a = dp(pts.slice(0, far + 1));
  const b = dp(pts.slice(far).concat([pts[0]]));
  let out = a.slice(0, -1).concat(b.slice(0, -1));
  if (out.length < 3) return pts.length >= 3 ? pts.slice(0, 3) : pts;
  // drop near-collinear points left over
  for (let changed = true; changed && out.length > 3;) {
    changed = false;
    for (let i = 0; i < out.length && out.length > 3; i++) {
      const p = out[(i + out.length - 1) % out.length], q = out[i], r = out[(i + 1) % out.length];
      if (distToSeg(q, p, r) < Math.min(tol, 0.5) * 0.5 + 1e-9) { out.splice(i, 1); changed = true; i--; }
    }
  }
  return Math.abs(signedArea(out)) > 1e-6 ? out : pts;
}

// ---- triangulation ------------------------------------------------------------------------------

const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function inTri(p, a, b, c) {
  const d1 = cross(a, b, p), d2 = cross(b, c, p), d3 = cross(c, a, p);
  const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

function segsIntersect(a, b, c, d) {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

// Triangulates a polygon (outer ring + hole rings). -> { pts: [[x,z]...], tris: [[i,j,k]...] } with
// every triangle wound like a positive-area ring (counter-clockwise in x/z maths orientation).
export function triangulate(outer, holes = []) {
  let ring = outer.slice();
  if (signedArea(ring) < 0) ring.reverse();
  const pts = ring.map((p) => [p[0], p[1]]);
  let idx = pts.map((_, i) => i);
  // bridge holes into the outer ring, rightmost hole first
  const hs = holes.filter((h) => h.length >= 3).map((h) => {
    const r = h.slice();
    if (signedArea(r) > 0) r.reverse();
    let m = 0;
    for (let i = 1; i < r.length; i++) if (r[i][0] > r[m][0]) m = i;
    return { r, m };
  }).sort((a, b) => b.r[b.m][0] - a.r[a.m][0]);
  for (const { r, m } of hs) {
    const hp = r[m];
    // the closest ring vertex that is visible from hp (no edge crossing)
    let best = -1, bd = Infinity;
    for (let k = 0; k < idx.length; k++) {
      const v = pts[idx[k]];
      const d = (v[0] - hp[0]) ** 2 + (v[1] - hp[1]) ** 2 + (v[0] < hp[0] ? 1e-3 : 0);
      if (d >= bd) continue;
      let ok = true;
      for (let e = 0; e < idx.length && ok; e++) {
        const a = pts[idx[e]], b = pts[idx[(e + 1) % idx.length]];
        if (segsIntersect(hp, v, a, b)) ok = false;
      }
      for (let e = 0; e < r.length && ok; e++) if (segsIntersect(hp, v, r[e], r[(e + 1) % r.length])) ok = false;
      if (ok) { bd = d; best = k; }
    }
    if (best < 0) continue; // cannot bridge: drop the hole
    const base = pts.length;
    for (const p of r) pts.push([p[0], p[1]]);
    const hidx = [];
    for (let k = 0; k <= r.length; k++) hidx.push(base + ((m + k) % r.length));
    const target = idx[best];
    idx = idx.slice(0, best + 1).concat(hidx, [target], idx.slice(best + 1));
  }
  const tris = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 100000) {
    let clipped = false;
    const n = idx.length;
    for (let i = 0; i < n; i++) {
      const ia = idx[(i + n - 1) % n], ib = idx[i], ic = idx[(i + 1) % n];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      if (cross(a, b, c) <= 1e-9) continue;
      let ok = true;
      for (let k = 0; k < n && ok; k++) {
        const j = idx[k];
        if (j === ia || j === ib || j === ic) continue;
        const p = pts[j];
        if ((p[0] === a[0] && p[1] === a[1]) || (p[0] === b[0] && p[1] === b[1]) || (p[0] === c[0] && p[1] === c[1])) continue;
        if (inTri(p, a, b, c)) ok = false;
      }
      if (!ok) continue;
      tris.push([ia, ib, ic]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      // degenerate input: drop the flattest vertex
      let bi = 0, bv = Infinity;
      for (let i = 0; i < n; i++) {
        const v = Math.abs(cross(pts[idx[(i + n - 1) % n]], pts[idx[i]], pts[idx[(i + 1) % n]]));
        if (v < bv) { bv = v; bi = i; }
      }
      const ia = idx[(bi + n - 1) % n], ib = idx[bi], ic = idx[(bi + 1) % n];
      if (cross(pts[ia], pts[ib], pts[ic]) > 1e-9) tris.push([ia, ib, ic]);
      idx.splice(bi, 1);
    }
  }
  if (idx.length === 3 && cross(pts[idx[0]], pts[idx[1]], pts[idx[2]]) > 1e-9) tris.push([idx[0], idx[1], idx[2]]);
  return { pts, tris };
}

// Sutherland-Hodgman: polygon (array of points with any extra fields interpolated by lerp) clipped
// to x0 <= x <= x1, z0 <= z <= z1. Points are [x, z, ...rest numbers].
export function clipRect(poly, x0, z0, x1, z1) {
  const clipEdge = (pts, inside, inter) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      const pi = inside(p), qi = inside(q);
      if (pi) out.push(p);
      if (pi !== qi) out.push(inter(p, q));
    }
    return out;
  };
  const lerp = (p, q, t) => p.map((v, k) => v + (q[k] - v) * t);
  let pts = poly;
  pts = clipEdge(pts, (p) => p[0] >= x0, (p, q) => lerp(p, q, (x0 - p[0]) / (q[0] - p[0])));
  if (pts.length < 3) return [];
  pts = clipEdge(pts, (p) => p[0] <= x1, (p, q) => lerp(p, q, (x1 - p[0]) / (q[0] - p[0])));
  if (pts.length < 3) return [];
  pts = clipEdge(pts, (p) => p[1] >= z0, (p, q) => lerp(p, q, (z0 - p[1]) / (q[1] - p[1])));
  if (pts.length < 3) return [];
  pts = clipEdge(pts, (p) => p[1] <= z1, (p, q) => lerp(p, q, (z1 - p[1]) / (q[1] - p[1])));
  return pts.length >= 3 ? pts : [];
}

// Minimum-area oriented bounding rectangle of a ring (rotating calipers over its edges).
// -> { cx, cz, ux, uz (unit long axis), hl (half length), hw (half width), area }
export function orientedRect(ring) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 1e-9) continue;
    const ux = (q[0] - p[0]) / l, uz = (q[1] - p[1]) / l;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const r of ring) {
      const a = r[0] * ux + r[1] * uz, b = -r[0] * uz + r[1] * ux;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) {
      const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
      best = { cx: ca * ux - cb * uz, cz: ca * uz + cb * ux, ux, uz, hl: (a1 - a0) / 2, hw: (b1 - b0) / 2, area };
    }
  }
  if (best && best.hw > best.hl) {
    const { ux, uz } = best;
    best = { ...best, ux: -uz, uz: ux, hl: best.hw, hw: best.hl };
  }
  return best;
}
