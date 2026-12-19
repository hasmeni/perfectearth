// Streams, ditches and small canals from the OSM waterway lines (scene.waterways, drawn downstream; geo/features.js):
//   - a channel that runs nearly level and is wide enough to swim in (a canal, a lowland river drawn only as a line)
//     becomes a water area like the mapped ones (a polygon around the line: prep.js digs it, water.js draws it, it gets
//     quays in town and a water box);
//   - everything else is a stream: a sloped channel carved into the ground (a flat bed, banks Mario can walk up, at most
//     35 degrees) with its own water surface following the slope downhill (a ribbon, water.js), falls where it drops
//     steeply. Streams are shallow (Mario wades: no water box -- SM64's boxes are flat).
// All distances here in metres; plan() returns units.
import { pointInPolygon } from './geom.js';

// depth of the water over the flat bed, and how high the banks stand above the water (m)
const DEPTH = { stream: 0.42, brook: 0.32, ditch: 0.28, drain: 0.32, canal: 1.1, river: 1.3 };
const BANK = 0.7; // bank slope (rise per run): ~35 deg, walkable
const FALL = 0.55; // a drop steeper than this (rise per run of the water surface) is a fall / cascade

function resample(pts, step) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(l / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}

// a polygon around a polyline (metres): the two offset lines joined at the ends (square caps, mitres limited)
export function bufferLine(pts, hw) {
  const L = [], R = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    // the mitre: the bisector of the two segments' normals, at most 1.6x the half width
    let nx = -dz, nz = dx, k = 1;
    if (i > 0 && i < pts.length - 1) {
      const p = pts[i - 1], q = pts[i], r = pts[i + 1];
      const u1 = [q[0] - p[0], q[1] - p[1]], u2 = [r[0] - q[0], r[1] - q[1]];
      const l1 = Math.hypot(...u1) || 1, l2 = Math.hypot(...u2) || 1;
      const n1 = [-u1[1] / l1, u1[0] / l1], n2 = [-u2[1] / l2, u2[0] / l2];
      const m = [n1[0] + n2[0], n1[1] + n2[1]], ml = Math.hypot(...m);
      if (ml > 1e-6) { nx = m[0] / ml; nz = m[1] / ml; k = Math.min(1.6, 1 / Math.max(0.2, nx * n1[0] + nz * n1[1])); }
    }
    const ext = i === 0 ? -hw * 0.3 : i === pts.length - 1 ? hw * 0.3 : 0; // (a little past the ends)
    const p = [pts[i][0] + dx * ext, pts[i][1] + dz * ext];
    L.push([p[0] + nx * hw * k, p[1] + nz * hw * k]);
    R.push([p[0] - nx * hw * k, p[1] - nz * hw * k]);
  }
  return [...L, ...R.reverse()];
}

/**
 * The scene's waterway lines -> { channels: [water-like { outline, level, kind }] (metres, for prep.js's lake list),
 * streams: [{ kind, pts: [[x, z]] (m), s: [surface m], width (m), depth, hw (half width of the flat bed), edge (the
 * water's half width), falls: [indices] }] }.
 *   ground(xm, zm): the ground height (m) before carving; wet(xm, zm): inside a mapped water area
 */
export function planWaterways(scene, { ground, wet, log = () => {} }) {
  const { w, h } = scene.sizeMeters;
  const channels = [], streams = [];
  const roads = (scene.roads || []).filter((r) => !r.bridge && !r.tunnel && r.points && r.points.length > 1 && r.width >= 2);
  const blds = (scene.buildings || []).filter((b) => b.outline && b.outline.length > 2).map((b) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of b.outline) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    return { b, x0, z0, x1, z1 };
  });
  const nearRoad = (x, z, m) => {
    for (const r of roads) {
      const R = r.width / 2 + m;
      for (let i = 0; i + 1 < r.points.length; i++) {
        const a = r.points[i], b = r.points[i + 1];
        if (x < Math.min(a[0], b[0]) - R || x > Math.max(a[0], b[0]) + R || z < Math.min(a[1], b[1]) - R || z > Math.max(a[1], b[1]) + R) continue;
        const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
        if (Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < R) return true;
      }
    }
    return false;
  };
  const inBuilding = (x, z, m) => blds.some((o) => x > o.x0 - m && x < o.x1 + m && z > o.z0 - m && z < o.z1 + m && pointInPolygon(x, z, o.b.outline, o.b.holes || []));
  for (const ww of scene.waterways || []) {
    if (!DEPTH[ww.kind] || !ww.points || ww.points.length < 2) continue;
    const width = Math.max(0.8, Math.min(30, ww.width || 2));
    const step = width < 3 ? 1.0 : 1.5;
    const pts = resample(ww.points, step);
    // runs of the line that may be carved: not in mapped water, buildings, under roads (culverts / small bridges the
    // map does not tag: the road stays whole) or at the level's edge
    const ok = pts.map(([x, z]) => Math.abs(x) < w / 2 - 1 && Math.abs(z) < h / 2 - 1 && !wet(x, z) && !inBuilding(x, z, 0.6) && !nearRoad(x, z, Math.max(0.5, width / 2)));
    let i = 0;
    while (i < pts.length) {
      if (!ok[i]) { i++; continue; }
      let j = i;
      while (j + 1 < pts.length && ok[j + 1]) j++;
      const run = pts.slice(i, j + 1);
      i = j + 1;
      if (run.length < 4 || (run.length - 1) * step < 5) continue;
      plan(ww, run, width, step);
    }
  }
  log(`waterways: ${streams.length} streams (${streams.reduce((a, s) => a + s.falls.length, 0)} fall steps), ${channels.length} channels as water areas`);
  return { channels, streams };

  function plan(ww, run, width, step) {
    let g = run.map(([x, z]) => ground(x, z));
    // drawn upstream (a mapping error): turn it round
    if (g[0] < g[g.length - 1] - 1.5) { run.reverse(); g = g.reverse(); }
    const depth = Math.min(DEPTH[ww.kind], 0.25 + width * 0.12);
    const fb = Math.max(0.25, Math.min(0.6, 0.2 + width * 0.06)); // the banks above the water
    // the surface: never rising downstream, under the ground beside it by the freeboard, smoothed (a moving average,
    // then the running minimum again)
    let s = g.map((v) => v - fb);
    for (let k = 1; k < s.length; k++) s[k] = Math.min(s[k], s[k - 1]);
    const sm = s.map((_, k) => { let a = 0, n = 0; for (let q = Math.max(0, k - 2); q <= Math.min(s.length - 1, k + 2); q++) { a += s[q]; n++; } return a / n; });
    s = sm.map((v, k) => Math.min(v, g[k] - fb * 0.6));
    for (let k = 1; k < s.length; k++) s[k] = Math.min(s[k], s[k - 1]);
    const drop = s[0] - s[s.length - 1];
    // level and wide: a water area (canal, lowland river) with quays, a water box, swimming
    if (width >= 3.5 && drop < 0.35 && (ww.kind === 'canal' || ww.kind === 'river' || ww.kind === 'drain')) {
      channels.push({ outline: bufferLine(run, width / 2), level: Math.min(...s) + fb * 0.4, kind: ww.kind, channel: true });
      return;
    }
    const falls = [];
    for (let k = 0; k + 1 < s.length; k++) if ((s[k] - s[k + 1]) / step > FALL) falls.push(k);
    const hw = Math.max(0.25, width / 2 * 0.55);
    streams.push({ kind: ww.kind, name: ww.name, pts: run, s, g, width, depth, fb, hw, edge: hw + depth / BANK, falls, step });
  }
}

/**
 * The streams in units, with the carve (the ground lowered to the channel: a flat bed, banks at BANK) and a spatial
 * index. -> { streams (units), carve(x, z) -> target height or Infinity, waterAt(x, z) -> the surface height or -Infinity }
 */
export function streamsInUnits(list, { U, vs, toY }) {
  const out = list.map((st) => ({
    ...st,
    P: st.pts.map(([x, z]) => [x * U, z * U]),
    S: st.s.map((v) => toY(v)),
    D: st.depth * vs, HW: st.hw * U, EDGE: st.edge * U, BANKK: BANK * vs / U,
  }));
  // segments in a hash grid (8 m cells)
  const CELL = 8 * U, grid = new Map();
  const R = (st) => st.HW + 6 * U;
  out.forEach((st, si) => {
    for (let k = 0; k + 1 < st.P.length; k++) {
      const a = st.P[k], b = st.P[k + 1], r = R(st);
      for (let gx = Math.floor((Math.min(a[0], b[0]) - r) / CELL); gx <= Math.floor((Math.max(a[0], b[0]) + r) / CELL); gx++) {
        for (let gz = Math.floor((Math.min(a[1], b[1]) - r) / CELL); gz <= Math.floor((Math.max(a[1], b[1]) + r) / CELL); gz++) {
          const key = gx * 65536 + gz;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(si, k);
        }
      }
    }
  });
  // nearest point on each candidate segment: (distance, surface there)
  const near = (x, z, fn) => {
    const c = grid.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL));
    if (!c) return;
    for (let q = 0; q < c.length; q += 2) {
      const st = out[c[q]], k = c[q + 1];
      const a = st.P[k], b = st.P[k + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
      const d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
      fn(st, d, st.S[k] + (st.S[k + 1] - st.S[k]) * t);
    }
  };
  const carve = (x, z) => {
    let best = Infinity;
    near(x, z, (st, d, s) => {
      if (d > st.HW + 6 * U) return;
      const bed = s - st.D;
      const y = d <= st.HW ? bed : bed + (d - st.HW) * st.BANKK;
      if (y < best) best = y;
    });
    return best;
  };
  const waterAt = (x, z) => {
    let best = -Infinity;
    near(x, z, (st, d, s) => { if (d <= st.EDGE && s > best) best = s; });
    return best;
  };
  return { streams: out, carve, waterAt };
}
