// Shape the heights grid for play: water basins, roads flattened across their width and smoothed
// along their length, a flat base under every building. Also building bases/heights and water levels.

import { samplePolyline, pointInPolygon, distToSegment, bounds, distToRing } from './polygon.js';

/** Vertices (c, r) of the grid whose position lies inside the polygon. */
function verticesInside(g, outline, holes, pad = 0) {
  const bb = bounds(outline);
  const c0 = Math.max(0, Math.floor((bb.x0 - pad + g.width / 2) / g.cellX)), c1 = Math.min(g.gw, Math.ceil((bb.x1 + pad + g.width / 2) / g.cellX));
  const r0 = Math.max(0, Math.floor((bb.z0 - pad + g.height / 2) / g.cellZ)), r1 = Math.min(g.gh, Math.ceil((bb.z1 + pad + g.height / 2) / g.cellZ));
  const out = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const x = g.vx(c), z = g.vz(r);
    if (pointInPolygon(x, z, outline, holes) || (pad > 0 && distToRing(x, z, outline) <= pad)) out.push(g.idx(c, r));
  }
  return out;
}

function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))];
}

/** Water: level = low percentile of the ground under it; the bed is dug `depth` below the level. */
export function shapeWater(g, water, { depth = 1.5 } = {}) {
  for (const w of water) {
    const idx = verticesInside(g, w.outline, w.holes);
    const hs = idx.map((i) => g.h[i]);
    for (const p of w.outline) hs.push(g.sample(p[0], p[1]));
    const level = percentile(hs, 0.15);
    w.level = level;
    for (const i of idx) g.h[i] = Math.min(g.h[i], level - depth);
  }
}

/** Roads: cross-section flat, profile smoothed along the road (window ~ smoothMeters). */
export function shapeRoads(g, roads, { smoothMeters = 16, minWidth = 1.5 } = {}) {
  const N = g.h.length;
  const sumW = new Float32Array(N), sumH = new Float32Array(N), maxW = new Float32Array(N);
  const step = Math.max(1, Math.min(g.cellX, g.cellZ) / 2);
  for (const road of roads) {
    if (road.bridge || road.width < minWidth) continue;
    const s = samplePolyline(road.points, step);
    const last = road.points[road.points.length - 1];
    s.push({ x: last[0], z: last[1] });
    if (s.length < 2) continue;
    const raw = s.map((p) => g.sample(p.x, p.z));
    const win = Math.max(1, Math.round(smoothMeters / step / 2));
    const prof = raw.map((_, i) => {
      let a = 0, n = 0;
      for (let k = Math.max(0, i - win); k <= Math.min(raw.length - 1, i + win); k++) { a += raw[k]; n++; }
      return a / n;
    });
    const half = road.width / 2;
    const R = half + 1.5 * Math.max(g.cellX, g.cellZ);
    for (let i = 0; i + 1 < s.length; i++) {
      const a = [s[i].x, s[i].z], b = [s[i + 1].x, s[i + 1].z];
      const c0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - R + g.width / 2) / g.cellX));
      const c1 = Math.min(g.gw, Math.ceil((Math.max(a[0], b[0]) + R + g.width / 2) / g.cellX));
      const r0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - R + g.height / 2) / g.cellZ));
      const r1 = Math.min(g.gh, Math.ceil((Math.max(a[1], b[1]) + R + g.height / 2) / g.cellZ));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const x = g.vx(c), z = g.vz(r);
        const d = distToSegment(x, z, a, b);
        if (d > R) continue;
        const w = d <= half + 0.5 ? 1 : Math.max(0, 1 - (d - half - 0.5) / (R - half - 0.5));
        if (w <= 0) continue;
        // height on the segment at the projection
        const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
        const hh = prof[i] + (prof[i + 1] - prof[i]) * t;
        const k = g.idx(c, r);
        const ww = w * w;
        sumW[k] += ww; sumH[k] += hh * ww;
        if (w > maxW[k]) maxW[k] = w;
      }
    }
  }
  for (let k = 0; k < N; k++) if (sumW[k] > 0) g.h[k] = g.h[k] * (1 - maxW[k]) + (sumH[k] / sumW[k]) * maxW[k];
}

/**
 * Buildings: each footprint gets a flat base. Grid vertices inside are set to the mean ground
 * height under the footprint; building.base = the lowest ground along the outline (minus a small
 * sink) so walls never float on a slope; height is extended so the roof stays at mean + tagged height.
 */
export function shapeBuildings(g, buildings, { sink = 0.25 } = {}) {
  for (const b of buildings) {
    const idx = verticesInside(g, b.outline, b.holes);
    const edge = [];
    for (let i = 0; i < b.outline.length; i++) {
      const p = b.outline[i], q = b.outline[(i + 1) % b.outline.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const n = Math.max(1, Math.ceil(L / Math.min(g.cellX, g.cellZ)));
      for (let k = 0; k < n; k++) edge.push(g.sample(p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n));
    }
    const all = edge.concat(idx.map((i) => g.h[i]));
    const mean = all.reduce((a, v) => a + v, 0) / all.length;
    const mn = Math.min(...edge, mean);
    for (const i of idx) g.h[i] = mean;
    b.base = mn - sink;
    b.groundMean = mean;
    b.height = b.height + (mean - b.base);
    b.minHeight = b.minHeight > 0 ? b.minHeight + (mean - b.base) : 0;
  }
}

/** Shift everything so the lowest ground vertex is at 0. */
export function makeRelative(g, scene) {
  const m = g.min();
  if (!m) return;
  for (let i = 0; i < g.h.length; i++) g.h[i] -= m;
  for (const b of scene.buildings) { b.base -= m; if (b.groundMean != null) b.groundMean -= m; }
  for (const w of scene.water) w.level -= m;
}

/**
 * Elevation models often carry the buildings (radar / photogrammetry surface models): a block of towers
 * becomes a hill (the Dubai Marina dome, a ramp up to Copacabana's high-rise row). Grid vertices inside (or
 * within ~2 m of) building footprints are filled in from the open ground around them (Laplace inpainting),
 * where that is lower than the model by more than 1.5 m.
 */
export function removeBuildingBumps(g, buildings, { pad = 2 } = {}) {
  if (!buildings || !buildings.length) return 0;
  const W = g.gw + 1, n = W * (g.gh + 1);
  const mask = new Uint8Array(n);
  for (const b of buildings) {
    if (!b.outline || b.outline.length < 3) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of b.outline) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const c0 = Math.max(0, Math.floor((x0 - pad + g.width / 2) / g.cellX)), c1 = Math.min(g.gw, Math.ceil((x1 + pad + g.width / 2) / g.cellX));
    const r0 = Math.max(0, Math.floor((z0 - pad + g.height / 2) / g.cellZ)), r1 = Math.min(g.gh, Math.ceil((z1 + pad + g.height / 2) / g.cellZ));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const x = g.vx(c), z = g.vz(r);
      if (inRingPad(x, z, b.outline, pad)) mask[r * W + c] = 1;
    }
  }
  let masked = 0; for (const v of mask) masked += v;
  if (!masked || masked > n * 0.92) return 0;
  // Laplace fill: start from the mean of the open ground, relax
  let open = 0, sum = 0; for (let i = 0; i < n; i++) if (!mask[i]) { open++; sum += g.h[i]; }
  const f = Float32Array.from(g.h); const mean = sum / Math.max(1, open);
  for (let i = 0; i < n; i++) if (mask[i]) f[i] = mean;
  for (let it = 0; it < 300; it++) {
    for (let r = 0; r <= g.gh; r++) for (let c = 0; c <= g.gw; c++) {
      const i = r * W + c;
      if (!mask[i]) continue;
      let s2 = 0, k = 0;
      if (c > 0) { s2 += f[i - 1]; k++; } if (c < g.gw) { s2 += f[i + 1]; k++; }
      if (r > 0) { s2 += f[i - W]; k++; } if (r < g.gh) { s2 += f[i + W]; k++; }
      f[i] = s2 / k;
    }
  }
  let changed = 0;
  for (let i = 0; i < n; i++) if (mask[i] && g.h[i] > f[i] + 1.5) { g.h[i] = f[i]; changed++; }
  return changed;
}
function inRingPad(x, z, r, pad) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
  }
  if (inside) return true;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const ax = r[j][0], az = r[j][1], bx = r[i][0], bz = r[i][1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    if (Math.hypot(ax + dx * t - x, az + dz * t - z) < pad) return true;
  }
  return false;
}
