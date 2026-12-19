// Spawn point and car spots. Yaw convention (same as SM64): yaw in radians, facing direction
// (sin yaw, cos yaw) in (x, z); yaw 0 faces +z (south), yaw = PI/2 faces +x (east).

import { bounds, pointInPolygon, distToRing, distToPolyline, samplePolyline } from './polygon.js';
import { DRIVABLE } from './features.js';

class Index {
  constructor(items, getBounds, cell = 40) {
    this.cell = cell; this.map = new Map();
    items.forEach((it, i) => {
      const b = getBounds(it);
      for (let cx = Math.floor(b.x0 / cell); cx <= Math.floor(b.x1 / cell); cx++)
        for (let cz = Math.floor(b.z0 / cell); cz <= Math.floor(b.z1 / cell); cz++) {
          const k = cx + ',' + cz; if (!this.map.has(k)) this.map.set(k, []); this.map.get(k).push(i);
        }
    });
  }
  near(x, z, r) {
    const out = new Set();
    for (let cx = Math.floor((x - r) / this.cell); cx <= Math.floor((x + r) / this.cell); cx++)
      for (let cz = Math.floor((z - r) / this.cell); cz <= Math.floor((z + r) / this.cell); cz++) {
        const l = this.map.get(cx + ',' + cz); if (l) for (const i of l) out.add(i);
      }
    return out;
  }
}

export function makeFreeTest(scene, grid) {
  const half = { x: scene.sizeMeters.w / 2, z: scene.sizeMeters.h / 2 };
  const bIdx = new Index(scene.buildings, (b) => bounds(b.outline));
  const wIdx = new Index(scene.water, (w) => bounds(w.outline), 80);
  const tIdx = new Index(scene.trees, (t) => ({ x0: t.x - t.radius, z0: t.z - t.radius, x1: t.x + t.radius, z1: t.z + t.radius }), 20);
  /** clearance: metres from buildings; margin: metres from the bbox edge */
  return function isFree(x, z, { clearance = 2.5, margin = 6, maxSlope = 0.35 } = {}) {
    if (Math.abs(x) > half.x - margin || Math.abs(z) > half.z - margin) return false;
    for (const i of bIdx.near(x, z, clearance + 1)) {
      const b = scene.buildings[i];
      if (pointInPolygon(x, z, b.outline, b.holes) || distToRing(x, z, b.outline) < clearance) return false;
      for (const h of b.holes || []) if (distToRing(x, z, h) < clearance) return false;
    }
    for (const i of wIdx.near(x, z, 2)) {
      const w = scene.water[i];
      if (pointInPolygon(x, z, w.outline, w.holes) || distToRing(x, z, w.outline) < 1.5) return false;
    }
    for (const i of tIdx.near(x, z, 12)) {
      const t = scene.trees[i];
      if (Math.hypot(t.x - x, t.z - z) < Math.max(1.2, t.radius * 0.35) + 0.8) return false;
    }
    if (grid) {
      const h0 = grid.sample(x, z), d = 2;
      const s = Math.max(Math.abs(grid.sample(x + d, z) - h0), Math.abs(grid.sample(x - d, z) - h0), Math.abs(grid.sample(x, z + d) - h0), Math.abs(grid.sample(x, z - d) - h0)) / d;
      if (s > maxSlope) return false;
    }
    return true;
  };
}

const yawOf = (dx, dz) => Math.atan2(dx, dz);
const SPAWN_PREF = { pedestrian: 0, living_street: 1, footway: 2, residential: 3, service: 4, unclassified: 4, tertiary: 5, secondary: 6, primary: 7 };

export function chooseSpawn(scene, grid, isFree) {
  const cands = [];
  for (const p of scene.plazas || []) {
    const bb = bounds(p.outline);
    const cx = (bb.x0 + bb.x1) / 2, cz = (bb.z0 + bb.z1) / 2;
    for (const [x, z] of [[cx, cz], ...p.outline.map((q) => [(q[0] * 1 + cx * 3) / 4, (q[1] * 1 + cz * 3) / 4])])
      if (pointInPolygon(x, z, p.outline, p.holes)) cands.push({ x, z, yaw: yawOf(-x, -z), pen: 0 });
  }
  for (const r of scene.roads) {
    if (r.bridge) continue;
    const pref = SPAWN_PREF[r.kind] ?? 5;
    for (const s of samplePolyline(r.points, 4)) cands.push({ x: s.x, z: s.z, yaw: yawOf(s.dx, s.dz), pen: pref * 6 });
  }
  const score = (c) => Math.hypot(c.x, c.z) + c.pen;
  cands.sort((a, b) => score(a) - score(b));
  for (const c of cands.slice(0, 4000)) if (isFree(c.x, c.z, { clearance: 3 })) return { x: c.x, z: c.z, yaw: c.yaw, source: 'road' };
  // fallback: spiral search for any free spot near the centre
  for (let rad = 0; rad < Math.max(scene.sizeMeters.w, scene.sizeMeters.h); rad += 2) {
    const n = Math.max(1, Math.round(rad * 1.5));
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (isFree(x, z, { clearance: 2 })) return { x, z, yaw: yawOf(-x, -z) || 0, source: 'search' };
    }
  }
  for (let rad = 0; rad < Math.max(scene.sizeMeters.w, scene.sizeMeters.h); rad += 2) {
    const n = Math.max(1, Math.round(rad * 1.5));
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (isFree(x, z, { clearance: 0.6, margin: 2, maxSlope: 5 })) return { x, z, yaw: 0, source: 'fallback' };
    }
  }
  return { x: 0, z: 0, yaw: 0, source: 'centre' };
}

export function chooseCarSpots(scene, isFree, { max = 6, spacing = 25 } = {}) {
  const cands = [];
  for (const r of scene.roads) {
    if (!r.drivable || r.bridge || r.width < 4) continue;
    for (const s of samplePolyline(r.points, 6)) cands.push({ x: s.x, z: s.z, yaw: yawOf(s.dx, s.dz), w: r.width });
  }
  const sp = scene.spawn;
  cands.sort((a, b) => Math.hypot(a.x - sp.x, a.z - sp.z) - Math.hypot(b.x - sp.x, b.z - sp.z) - (b.w - a.w) * 0.5);
  const out = [];
  for (const c of cands) {
    if (out.length >= max) break;
    if (Math.hypot(c.x - sp.x, c.z - sp.z) < 8) continue;
    if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < spacing)) continue;
    if (!isFree(c.x, c.z, { clearance: 3.2, margin: 10, maxSlope: 0.25 })) continue;
    out.push({ x: c.x, z: c.z, yaw: c.yaw });
  }
  // no streets at all (park, beach): park the cars on open ground around the spawn
  if (!out.length) {
    for (let k = 0; k < 64 && out.length < Math.min(2, max); k++) {
      const a = k * 2.39996, rad = 10 + k * 1.5, x = sp.x + Math.cos(a) * rad, z = sp.z + Math.sin(a) * rad;
      if (out.some((o) => Math.hypot(o.x - x, o.z - z) < spacing)) continue;
      if (isFree(x, z, { clearance: 4, margin: 10, maxSlope: 0.2 })) out.push({ x, z, yaw: yawOf(x - sp.x, z - sp.z) });
    }
  }
  return out;
}
