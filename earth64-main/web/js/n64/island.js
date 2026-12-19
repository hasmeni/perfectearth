// A rectangle of open sea (no land, no roads, no buildings) still has to be a level Mario can stand in:
// a small sandbank island rises in the middle (sand beach, a few palms or rocks by climate, shallow
// turquoise water around it); the spawn is on it. Works on a shallow copy of the scene.
//   const scene2 = withIsland(scene, climate)   (returns the scene unchanged when there is land)

export function needsIsland(scene, C) {
  if (!C || !C.seaOnly) return false;
  // land in the heights above the water anywhere? then the scene has its own ground
  const lvl = Math.max(...(scene.water || []).map((w) => w.level ?? 0));
  const hs = scene.ground.heights;
  let above = 0;
  for (let i = 0; i < hs.length; i++) if (hs[i] > lvl + 0.2) above++;
  return above < hs.length * 0.01;
}

const done = new WeakMap();
export function withIsland(scene, C) {
  if (done.has(scene)) return done.get(scene);
  const out = make(scene, C);
  done.set(scene, out);
  return out;
}
function make(scene, C) {
  if (!needsIsland(scene, C)) return scene;
  const { w, h } = scene.sizeMeters, { gw, gh } = scene.ground;
  const level = Math.max(...(scene.water || []).map((q) => q.level ?? 0));
  const R = Math.min(18, Math.min(w, h) * 0.08); // dry radius (m)
  const heights = Float32Array.from(scene.ground.heights);
  // a gentle dome: 1.4 m above the water in the middle, the shore at R, a shelf sloping to the sea floor
  const prof = (r) => {
    if (r < R) return level + 1.4 * (1 - Math.pow(r / R, 2)) + 0.02;
    if (r < R * 2.2) return level - (level + 0.4) * Math.pow((r - R) / (R * 1.2), 0.8) + 0.02;
    return null;
  };
  for (let j = 0; j <= gh; j++) for (let i = 0; i <= gw; i++) {
    const x = -w / 2 + (i * w) / gw, z = -h / 2 + (j * h) / gh;
    // a slightly irregular outline
    const a = Math.atan2(z, x), r = Math.hypot(x, z) * (1 + 0.12 * Math.sin(a * 3 + 1) + 0.07 * Math.sin(a * 5 + 2));
    const y = prof(r);
    if (y !== null) heights[j * (gw + 1) + i] = Math.max(heights[j * (gw + 1) + i], y);
  }
  // the shoreline as a hole in one sea polygon covering everything
  const hole = [];
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2; // (holes wind the other way: signed area > 0)
    const f = 1 + 0.12 * Math.sin(a * 3 + 1) + 0.07 * Math.sin(a * 5 + 2);
    hole.push([Math.cos(a) * R / f, Math.sin(a) * R / f]);
  }
  const outline = [[-w / 2, -h / 2], [-w / 2, h / 2], [w / 2, h / 2], [w / 2, -h / 2]];
  const water = [{ id: 'sea', outline, holes: [hole], level, kind: 'ocean' }];
  const trees = [];
  const warm = C.temp > 18;
  if (warm) for (const [x, z, hh] of [[-3, -2, 9], [4, 1.5, 7.5], [0.5, 5, 6.5]]) trees.push({ x, z, height: hh, radius: 3, kind: 'palm' });
  const landcover = [{ id: 'island', kind: 'beach', outline: hole.slice().reverse().map(([x, z]) => [x * 1.02, z * 1.02]), holes: [] }];
  return {
    ...scene,
    ground: { ...scene.ground, heights },
    water, trees, landcover,
    spawn: { x: -R * 0.4, z: R * 0.3, y: prof(R * 0.5), yaw: 0, source: 'island' },
    carSpots: [],
    meta: { ...scene.meta, island: { R, level } },
  };
}
