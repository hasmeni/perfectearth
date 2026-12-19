// 2D polygon / polyline helpers in the local frame (x = east, z = south, metres).
//
// WINDING CONVENTION (the SCENE contract): an outline is "CCW seen from above". Looking down from +y
// with north at the top of the screen, x grows to the right and z grows downwards, and the ring turns
// counter-clockwise. In numbers: signedArea(ring) = 0.5 * sum(x_i * z_(i+1) - x_(i+1) * z_i) is NEGATIVE
// for an outer ring. Holes are the opposite (signedArea > 0). Rings are stored open (last != first).
// Equivalently: for consecutive outline points a -> b, the outside of the polygon is on the right of
// the direction of travel when seen from above, i.e. the outward wall normal is (-dz, dx) normalised,
// where (dx, dz) = b - a.

/** Shoelace signed area (see the convention above: < 0 = CCW from above = outer ring). */
export function signedArea(r) {
  let s = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const a = r[i], b = r[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export const area = (r) => Math.abs(signedArea(r));

export function isCCWFromAbove(r) { return signedArea(r) < 0; }

/** Return a copy wound CCW from above (outer ring). */
export function makeOuter(r) { return signedArea(r) < 0 ? r.slice() : r.slice().reverse(); }
/** Return a copy wound CW from above (hole). */
export function makeHole(r) { return signedArea(r) > 0 ? r.slice() : r.slice().reverse(); }

export function perimeter(r) {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    s += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return s;
}

export function centroid(r) {
  let cx = 0, cz = 0, a2 = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const c = a[0] * b[1] - b[0] * a[1];
    cx += (a[0] + b[0]) * c; cz += (a[1] + b[1]) * c; a2 += c;
  }
  if (Math.abs(a2) < 1e-9) {
    let sx = 0, sz = 0; for (const p of r) { sx += p[0]; sz += p[1]; }
    return [sx / r.length, sz / r.length];
  }
  return [cx / (3 * a2), cz / (3 * a2)];
}

export function bounds(pts) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of pts) {
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
    if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1];
  }
  return { x0, z0, x1, z1 };
}

/** Even-odd point in ring test. */
export function pointInRing(x, z, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Point in polygon with holes. */
export function pointInPolygon(x, z, outline, holes = []) {
  if (!pointInRing(x, z, outline)) return false;
  for (const h of holes) if (pointInRing(x, z, h)) return false;
  return true;
}

/** Distance from point to segment. */
export function distToSegment(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((x - a[0]) * dx + (z - a[1]) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a[0] + t * dx), z - (a[1] + t * dz));
}

export function distToRing(x, z, r) {
  let d = Infinity;
  for (let i = 0; i < r.length; i++) d = Math.min(d, distToSegment(x, z, r[i], r[(i + 1) % r.length]));
  return d;
}

export function distToPolyline(x, z, pts) {
  let d = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) d = Math.min(d, distToSegment(x, z, pts[i], pts[i + 1]));
  return d;
}

/** Remove the closing duplicate point, consecutive near-duplicates (< minDist) and collinear/spike points. */
export function cleanRing(r, minDist = 0.5, collinearEps = 0.05) {
  let pts = r.slice();
  if (pts.length > 1) {
    const a = pts[0], b = pts[pts.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) pts.pop();
  }
  let changed = true;
  let guard = 0;
  while (changed && pts.length >= 3 && guard++ < 1000) {
    changed = false;
    // near-duplicates
    const out = [];
    for (const p of pts) {
      const q = out[out.length - 1];
      if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) < minDist) { changed = true; continue; }
      out.push(p);
    }
    while (out.length > 1) {
      const a = out[0], b = out[out.length - 1];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < minDist) { out.pop(); changed = true; } else break;
    }
    pts = out;
    if (pts.length < 3) break;
    // collinear points and spikes (direction reversal): drop the middle point of any nearly-flat
    // triple, using a stack so runs collapse in one pass; the wrap-around is fixed by the outer loop.
    const removable = (p, c, q) => {
      const cross = (c[0] - p[0]) * (q[1] - p[1]) - (c[1] - p[1]) * (q[0] - p[0]);
      const base = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (base < 1e-9) return true;
      const h = Math.abs(cross) / base;
      const dot = (c[0] - p[0]) * (q[0] - c[0]) + (c[1] - p[1]) * (q[1] - c[1]);
      return (h < collinearEps && dot >= 0) || (h < collinearEps * 0.2 && dot < 0);
    };
    const out2 = [];
    for (const p of pts) {
      out2.push(p);
      while (out2.length >= 3 && removable(out2[out2.length - 3], out2[out2.length - 2], out2[out2.length - 1])) {
        out2.splice(out2.length - 2, 1); changed = true;
      }
    }
    // wrap-around triples
    let wrapGuard = 0;
    while (out2.length >= 3 && wrapGuard++ < out2.length + 4) {
      const n2 = out2.length;
      if (removable(out2[n2 - 2], out2[n2 - 1], out2[0])) { out2.splice(n2 - 1, 1); changed = true; continue; }
      if (removable(out2[n2 - 1], out2[0], out2[1])) { out2.splice(0, 1); changed = true; continue; }
      break;
    }
    pts = out2;
  }
  return pts.length >= 3 ? pts : [];
}

/** Do segments ab and cd properly intersect (crossing, not just touching at shared endpoints)? */
function segsCross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  const eps = 1e-9;
  if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
      ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) return true;
  return false;
}

/** True if any two non-adjacent edges of the ring cross. O(n^2) but rings are small. */
export function isSelfIntersecting(r) {
  const n = r.length;
  if (n < 4) return false;
  // bounding-box prefilter per edge
  for (let i = 0; i < n; i++) {
    const a = r[i], b = r[(i + 1) % n];
    const ax0 = Math.min(a[0], b[0]), ax1 = Math.max(a[0], b[0]);
    const az0 = Math.min(a[1], b[1]), az1 = Math.max(a[1], b[1]);
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = r[j], d = r[(j + 1) % n];
      if (Math.max(c[0], d[0]) < ax0 || Math.min(c[0], d[0]) > ax1 ||
          Math.max(c[1], d[1]) < az0 || Math.min(c[1], d[1]) > az1) continue;
      if (segsCross(a, b, c, d)) return true;
    }
  }
  return false;
}

/** Convex hull (monotone chain), returned CCW from above. */
export function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  up.pop(); lo.pop();
  return makeOuter(lo.concat(up));
}

/** Sutherland-Hodgman clip of a ring to an axis-aligned rectangle {x0,z0,x1,z1}. */
export function clipRingToRect(r, rect) {
  let out = r;
  const edges = [
    [(p) => p[0] >= rect.x0, (a, b) => { const t = (rect.x0 - a[0]) / (b[0] - a[0]); return [rect.x0, a[1] + t * (b[1] - a[1])]; }],
    [(p) => p[0] <= rect.x1, (a, b) => { const t = (rect.x1 - a[0]) / (b[0] - a[0]); return [rect.x1, a[1] + t * (b[1] - a[1])]; }],
    [(p) => p[1] >= rect.z0, (a, b) => { const t = (rect.z0 - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), rect.z0]; }],
    [(p) => p[1] <= rect.z1, (a, b) => { const t = (rect.z1 - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), rect.z1]; }],
  ];
  for (const [inside, inter] of edges) {
    const inp = out; out = [];
    if (!inp.length) break;
    for (let i = 0; i < inp.length; i++) {
      const cur = inp[i], prev = inp[(i + inp.length - 1) % inp.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci) { if (!pi) out.push(inter(prev, cur)); out.push(cur); }
      else if (pi) out.push(inter(prev, cur));
    }
  }
  return out;
}

/** Is a ring fully inside the rect? */
export function ringInsideRect(r, rect, eps = 1e-6) {
  return r.every((p) => p[0] >= rect.x0 - eps && p[0] <= rect.x1 + eps && p[1] >= rect.z0 - eps && p[1] <= rect.z1 + eps);
}

/** Liang-Barsky clip of a polyline to a rect: returns an array of polylines (pieces inside). */
export function clipPolylineToRect(pts, rect) {
  const pieces = [];
  let cur = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    let t0 = 0, t1 = 1, ok = true;
    const pq = [[-dx, a[0] - rect.x0], [dx, rect.x1 - a[0]], [-dz, a[1] - rect.z0], [dz, rect.z1 - a[1]]];
    for (const [p, q] of pq) {
      if (Math.abs(p) < 1e-12) { if (q < 0) { ok = false; break; } }
      else {
        const t = q / p;
        if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; }
        else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
      }
    }
    if (!ok) { if (cur) { pieces.push(cur); cur = null; } continue; }
    const pa = [a[0] + t0 * dx, a[1] + t0 * dz], pb = [a[0] + t1 * dx, a[1] + t1 * dz];
    if (!cur) cur = [pa];
    else if (t0 > 0) { pieces.push(cur); cur = [pa]; }
    cur.push(pb);
    if (t1 < 1) { pieces.push(cur); cur = null; }
  }
  if (cur) pieces.push(cur);
  return pieces.filter((p) => p.length >= 2 && polylineLength(p) > 0.5);
}

export function polylineLength(pts) {
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++) s += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  return s;
}

/** Douglas-Peucker simplification of a polyline (keeps endpoints). */
export function simplifyPolyline(pts, tol = 0.3) {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop();
    let dmax = 0, idx = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const d = distToSegment(pts[i][0], pts[i][1], pts[i0], pts[i1]);
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax > tol && idx > 0) { keep[idx] = 1; stack.push([i0, idx], [idx, i1]); }
  }
  const out = pts.filter((_, i) => keep[i]);
  // also drop points closer than 0.5 m to the previous kept one (except the last)
  const res = [out[0]];
  for (let i = 1; i < out.length; i++) {
    const q = res[res.length - 1], p = out[i];
    if (i === out.length - 1 || Math.hypot(p[0] - q[0], p[1] - q[1]) >= 0.5) res.push(p);
  }
  return res;
}

/** Resample a polyline at a fixed step; returns points with direction. */
export function samplePolyline(pts, step) {
  const out = [];
  let carry = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-9) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    let t = carry;
    while (t <= L) { out.push({ x: a[0] + ux * t, z: a[1] + uz * t, dx: ux, dz: uz }); t += step; }
    carry = t - L;
  }
  return out;
}

/**
 * Full polygon repair pipeline used for buildings and water:
 *   clean (dedupe < minDist, collinear/spikes) -> clip to rect -> clean -> self-intersection repair
 *   -> wind (outer CCW from above). Returns null if the polygon is degenerate.
 */
export function repairPolygon(outline, holes, rect, { minDist = 0.5, minArea = 2 } = {}) {
  let o = cleanRing(outline, minDist);
  if (o.length < 3) return null;
  if (rect && !ringInsideRect(o, rect)) { o = cleanRing(clipRingToRect(o, rect), minDist); if (o.length < 3) return null; }
  let repaired = false;
  if (isSelfIntersecting(o)) {
    const hull = convexHull(o);
    if (area(hull) <= 1.3 * area(o) && area(o) > minArea) { o = hull; repaired = true; } else return null;
  }
  if (area(o) < minArea) return null;
  o = makeOuter(o);
  const hs = [];
  for (const h0 of holes || []) {
    let h = cleanRing(h0, minDist);
    if (h.length < 3) continue;
    if (rect && !ringInsideRect(h, rect)) { h = cleanRing(clipRingToRect(h, rect), minDist); if (h.length < 3) continue; }
    if (isSelfIntersecting(h) || area(h) < 1) continue;
    // a hole must lie inside the outline
    const c = centroid(h);
    if (!pointInRing(c[0], c[1], o)) continue;
    hs.push(makeHole(h));
  }
  return { outline: o, holes: hs, repaired };
}

/** Quick hash-ish key for duplicate detection. */
export function ringKey(r) {
  const c = centroid(r);
  return `${Math.round(c[0] * 2)}:${Math.round(c[1] * 2)}:${Math.round(area(r))}`;
}

/** Overlap ratio estimate of two rings by sampling (used for duplicate merging). */
export function overlapRatio(a, b, samples = 64) {
  const bb = bounds(a);
  let ina = 0, inb = 0;
  const n = Math.ceil(Math.sqrt(samples));
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = bb.x0 + (i + 0.5) / n * (bb.x1 - bb.x0), z = bb.z0 + (j + 0.5) / n * (bb.z1 - bb.z0);
    if (pointInRing(x, z, a)) { ina++; if (pointInRing(x, z, b)) inb++; }
  }
  return ina ? inb / ina : 0;
}
