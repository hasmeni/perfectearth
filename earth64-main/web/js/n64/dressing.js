// Ground dressing: the small plants that make open ground feel alive up close, and boulders.
// - plants are crossed cut-out cards from one 64x32 RGBA16 atlas painted in the place's own colours
//   (leafatlas.js plantAtlas): grass tufts, grass with wildflowers (climate-coloured), broad weeds or ferns, and the
//   climate's special plant (reeds / dry grass, big tropical leaves, agave rosettes);
// - placed on a jittered grid over the ground materials (ground.js G.materialAt), patchy (a smooth noise field: they
//   grow in drifts, not evenly), ferns on forest floors, reeds in wetlands, a few weeds in pavement cracks; drawn only
//   near the camera (lodFar);
// - boulders (low-poly, solid: Mario can stand on them) on rock, scree, desert and tundra ground.
//   const D = placeDressing(G, { free(xm, zm), maxTufts, maxRocks })
//   buildDressing(D, { P, light, groundY, emitTuft(tex, tri), emitRock(tri), collide(tri) }) -> { tufts, rocks, tris }
//   dressingTextures(D) -> Map(label -> texture)
import { MAT } from './ground.js';
import { plantAtlas, PLANT_REG } from './leafatlas.js';

const H = (x, z, s = 0) => { let h = Math.imul(Math.round(x * 10) | 0, 73856093) ^ Math.imul(Math.round(z * 10) | 0, 19349663) ^ Math.imul(s + 1, 83492791); h ^= h >>> 13; h = Math.imul(h, 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const ROCK_ON = new Set([MAT.ROCK, MAT.SCREE, MAT.SAND, MAT.DRYGRASS, MAT.SCRUB, MAT.SNOW]);
const PAVED = new Set([MAT.SIDEWALK, MAT.PLAZA, MAT.COBBLE]);
// kinds: 0 grass, 1 grass + flowers, 2 weeds / fern, 3 the climate's special
const G0 = 0, FLOWER = 1, WEED = 2, SPECIAL = 3;

// a smooth value noise in 0..1 (drifts of ~12 m)
function noise(x, z, s = 0) {
  const c = 12, i = Math.floor(x / c), j = Math.floor(z / c), fx = x / c - i, fz = z / c - j;
  const sm = (t) => t * t * (3 - 2 * t);
  const v = (a, b) => H(a * 7.1, b * 3.3, s + 11);
  const a = v(i, j) * (1 - sm(fx)) + v(i + 1, j) * sm(fx), b = v(i, j + 1) * (1 - sm(fx)) + v(i + 1, j + 1) * sm(fx);
  return a * (1 - sm(fz)) + b * sm(fz);
}

const inPoly = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };

export function placeDressing(G, { free = () => true, maxTufts = 2200, maxRocks = 90, beds = [] } = {}) {
  const C = G.region.climate || {};
  const biome = C.biome || 'temperate';
  const meadowy = ['temperate', 'alpine', 'boreal', 'mediterranean', 'steppe'].includes(biome);
  const wet = biome === 'rainforest' || (biome === 'savanna' && (C.humid || 0) > 0.45);
  const fernFloor = ['temperate', 'boreal', 'alpine', 'rainforest'].includes(biome);
  const dry = (C.arid || 0) > 0.55;
  const americas = (G.region.lon || 0) < -30;
  const special = wet ? 'tropical' : biome === 'desert' && americas ? 'agave' : 'reeds';
  const out = { tufts: [], rocks: [], climate: C, special, fern: fernFloor };
  const w = G.nx * G.res, h = G.nz * G.res;
  const step = 2.2;
  const cand = [];
  for (let z = G.Z0 + step / 2; z < G.Z0 + h; z += step) for (let x = G.X0 + step / 2; x < G.X0 + w; x += step) {
    const jx = x + (H(x, z, 1) - 0.5) * step * 0.9, jz = z + (H(x, z, 2) - 0.5) * step * 0.9;
    const m = G.materialAt(jx, jz);
    const q = H(jx, jz, 3), patch = 0.25 + 1.5 * noise(jx, jz);
    let kind = -1, p = 0;
    if (m === MAT.LAWN) { p = 0.1 * patch; kind = q < p * 0.25 && meadowy ? FLOWER : G0; }
    else if (m === MAT.GRASS) { p = 0.55 * patch; kind = meadowy && noise(jx, jz, 5) > 0.55 && H(jx, jz, 8) < 0.6 ? FLOWER : H(jx, jz, 8) < 0.12 ? WEED : wet && H(jx, jz, 9) < 0.1 ? SPECIAL : G0; }
    else if (m === MAT.FIELD) { p = 0.2 * patch; kind = G0; }
    else if (m === MAT.SCRUB) { p = 0.45 * patch; kind = H(jx, jz, 8) < 0.3 ? (dry ? SPECIAL : WEED) : G0; }
    else if (m === MAT.DRYGRASS) { p = 0.55 * patch; kind = special === 'tropical' ? G0 : H(jx, jz, 8) < 0.6 ? SPECIAL : G0; }
    else if (m === MAT.WETLAND) { p = 0.65 * patch; kind = special === 'reeds' || H(jx, jz, 8) < 0.5 ? SPECIAL : G0; }
    else if (m === MAT.FOREST) { p = 0.55 * patch; kind = fernFloor && H(jx, jz, 8) < 0.65 ? WEED : wet && H(jx, jz, 8) < 0.85 ? SPECIAL : G0; }
    else if (m === MAT.DIRT || m === MAT.SOIL) { p = 0.07 * patch; kind = WEED; }
    else if (PAVED.has(m)) { p = 0.012; kind = H(jx, jz, 8) < 0.5 ? WEED : G0; }
    else if ((m === MAT.SAND) && special === 'agave') { p = 0.015; kind = SPECIAL; }
    if (kind < 0 || q >= p || !free(jx, jz)) continue;
    // a special plant that does not fit the place falls back to grass
    if (kind === SPECIAL && special === 'reeds' && !(m === MAT.WETLAND || m === MAT.DRYGRASS || m === MAT.SCRUB)) kind = G0;
    cand.push({ x: jx, z: jz, m, kind, crack: PAVED.has(m), r: H(jx, jz, 4) });
    if (ROCK_ON.has(m) && free(jx, jz)) {
      const pr = m === MAT.ROCK ? 0.07 : m === MAT.SCREE ? 0.12 : m === MAT.SNOW ? 0.01 : biome === 'desert' || biome === 'tundra' || biome === 'alpine' ? 0.02 : 0.004;
      if (H(jx, jz, 5) < pr) out.rocks.push({ x: jx, z: jz, s: 0.35 + Math.pow(H(jx, jz, 6), 2) * (m === MAT.ROCK ? 1.6 : 0.9), seed: Math.floor(H(jx, jz, 7) * 1e6) });
    }
  }
  // rocks on bare rock / scree / sand (no plants there)
  for (let z = G.Z0 + step / 2; z < G.Z0 + h; z += step * 1.3) for (let x = G.X0 + step / 2; x < G.X0 + w; x += step * 1.3) {
    const m = G.materialAt(x, z);
    if (!(m === MAT.ROCK || m === MAT.SCREE || m === MAT.SAND || m === MAT.SNOW) || !free(x, z)) continue;
    const pr = m === MAT.ROCK ? 0.09 : m === MAT.SCREE ? 0.15 : m === MAT.SNOW ? 0.012 : biome === 'desert' ? 0.03 : 0.006;
    if (H(x, z, 15) < pr) out.rocks.push({ x, z, s: 0.35 + Math.pow(H(x, z, 16), 2) * (m === MAT.ROCK ? 1.6 : 0.9), seed: Math.floor(H(x, z, 17) * 1e6) });
  }
  // flower beds (OSM landuse=flowerbed): flowers on a 0.8 m grid, every one a flowering tuft
  for (const b of beds) {
    const o = b.outline || [];
    if (o.length < 3) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if ((x1 - x0) * (z1 - z0) > 4000) continue;
    for (let z = z0 + 0.4; z < z1; z += 0.8) for (let x = x0 + 0.4; x < x1; x += 0.8) {
      const jx = x + (H(x, z, 70) - 0.5) * 0.5, jz = z + (H(x, z, 71) - 0.5) * 0.5;
      if (!inPoly(jx, jz, o) || !free(jx, jz)) continue;
      cand.push({ x: jx, z: jz, m: MAT.SOIL, kind: FLOWER, crack: false, r: H(jx, jz, 72) * 0.3, bed: true });
    }
  }
  // undergrowth round park and wild trees on soft ground (not street trees in paving): ferns / weeds / tropical
  // leaves / grass in a ring 1-2.5 m from the trunk -- a layered park instead of trunks on bare lawn
  for (const t of G.trees || []) {
    const m0 = G.materialAt(t.x, t.z);
    if (!(m0 === MAT.GRASS || m0 === MAT.LAWN || m0 === MAT.FOREST || m0 === MAT.SCRUB || m0 === MAT.WETLAND || m0 === MAT.DRYGRASS)) continue;
    if (H(t.x, t.z, 40) > (m0 === MAT.LAWN ? 0.35 : 0.75)) continue;
    const n = 2 + Math.floor(H(t.x, t.z, 41) * 3);
    for (let k = 0; k < n; k++) {
      const a = H(t.x, t.z, 42 + k) * Math.PI * 2, d = 1 + H(t.x, t.z, 50 + k) * 1.6;
      const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
      const m = G.materialAt(x, z);
      if (m === MAT.ASPHALT || m === MAT.SIDEWALK || m === MAT.PLAZA || m === MAT.WATER || m === MAT.ROOF || !free(x, z)) continue;
      const kind = wet ? (H(x, z, 60) < 0.6 ? SPECIAL : WEED) : fernFloor && H(x, z, 60) < 0.6 ? WEED : meadowy && H(x, z, 60) < 0.3 ? FLOWER : G0;
      cand.push({ x, z, m, kind, crack: false, r: H(x, z, 61) * 0.5, under: true });
    }
  }
  // keep an even spread when there are too many
  if (cand.length > maxTufts) { cand.sort((a, b) => a.r - b.r); cand.length = maxTufts; }
  out.tufts = cand;
  if (out.rocks.length > maxRocks) { out.rocks.sort((a, b) => b.s - a.s); out.rocks.length = maxRocks; }
  return out;
}

// wildflower colours by climate (what blooms in its meadows; the season is a neutral early summer)
const FLOWERS = {
  temperate: [[250, 248, 240], [255, 214, 60], [180, 140, 236], [236, 120, 170]],
  alpine: [[250, 248, 240], [255, 210, 50], [120, 130, 240], [230, 110, 190]],
  boreal: [[250, 248, 240], [255, 220, 70], [200, 120, 220], [250, 250, 250]],
  mediterranean: [[226, 40, 34], [255, 214, 60], [190, 120, 230], [250, 248, 240]],
  steppe: [[255, 210, 60], [230, 60, 40], [200, 150, 236], [250, 248, 240]],
  rainforest: [[236, 60, 50], [255, 150, 30], [240, 90, 170], [255, 230, 80]],
  savanna: [[255, 200, 40], [240, 110, 40], [250, 248, 240], [214, 70, 160]],
  desert: [[255, 210, 60], [255, 150, 40], [250, 248, 240], [230, 120, 170]],
};

export function dressingTextures(D = {}) {
  const C = D.climate || {};
  const pal = C.palette || {};
  return new Map([['vg_plants', plantAtlas({ grass: pal.grass, dry: pal.dryGrass, flowers: FLOWERS[C.biome] || FLOWERS.temperate, special: D.special || 'reeds', fern: !!D.fern })]]);
}

export function buildDressing(D, { P, light, groundY, emitTuft, emitRock, collide }) {
  const U = P.U, C = D.climate || {};
  const pal = C.palette || {};
  let tris = 0;
  const V = (x, y, z, s, t, c) => ({ x: Math.round(x), y: Math.round(y), z: Math.round(z), s, t, r: Math.max(0, Math.min(255, Math.round(c[0]))), g: Math.max(0, Math.min(255, Math.round(c[1]))), b: Math.max(0, Math.min(255, Math.round(c[2]))), a: 255 });
  const sh = light.shade([0, 1, 0]);
  // (heights, m: grass, flowers, weeds / ferns, special)
  const SIZE = [[0.35, 0.6], [0.4, 0.62], [0.45, 0.85], D.special === 'tropical' ? [0.8, 1.3] : D.special === 'agave' ? [0.55, 0.9] : [0.9, 1.45]];
  for (const t of D.tufts) {
    const X = t.x * U, Z = t.z * U, g = groundY(X, Z);
    const [h0, h1] = SIZE[t.kind];
    let hh = (h0 + (h1 - h0) * t.r) * U;
    if (t.crack) hh *= 0.5; // weeds in pavement cracks: small
    if (t.under) hh *= 1.35; // undergrowth round trees: fuller
    if (t.bed) hh = (0.4 + t.r * 0.5) * U; // flower beds: knee-high
    if (t.kind === WEED && !D.fern) hh *= 0.65;
    const ww = hh * (t.kind === SPECIAL && D.special !== 'reeds' ? 1.0 : 0.62);
    const [s0, t0, rw, rh] = PLANT_REG[t.kind];
    const lv = 0.88 + t.r * 0.2;
    const cTop = sh.map((v) => 255 * v * 0.97 * lv), cBot = sh.map((v) => 255 * v * 0.58 * lv);
    const a0 = H(t.x, t.z, 9) * Math.PI;
    // three cards for the big plants (a fuller clump), two for grass
    const n = t.kind === SPECIAL && D.special !== 'reeds' ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k * Math.PI) / n;
      const flip = (k + Math.floor(t.r * 4)) % 2;
      const dx = Math.cos(a) * ww / 2, dz = Math.sin(a) * ww / 2;
      const sl = s0 + (flip ? rw - 0.5 : 0.5), sr = s0 + (flip ? 0.5 : rw - 0.5);
      // the top leans a little (wind, growth)
      const lx = (H(t.x, t.z, 20 + k) - 0.5) * hh * 0.25, lz = (H(t.x, t.z, 30 + k) - 0.5) * hh * 0.25;
      const A = V(X - dx, g - 3, Z - dz, sl, t0 + rh - 0.5, cBot), B = V(X + dx, g - 3, Z + dz, sr, t0 + rh - 0.5, cBot);
      const Cc = V(X + dx + lx, g + hh, Z + dz + lz, sr, t0 + 0.5, cTop), Dd = V(X - dx + lx, g + hh, Z - dz + lz, sl, t0 + 0.5, cTop);
      emitTuft('vg_plants', [A, B, Cc]); emitTuft('vg_plants', [A, Cc, Dd]);
      tris += 2;
    }
  }
  // boulders: a squashed, jittered octahedron-ish rock (8 faces + a ring), collision = its faces
  const rockC = pal.rock || [140, 136, 130];
  for (const r of D.rocks) {
    const X = r.x * U, Z = r.z * U, g = groundY(X, Z);
    const s = r.s * U;
    let q = r.seed;
    const rnd = () => { q = (q * 1103515245 + 12345) >>> 0; return q / 4294967296; };
    const n = 7, ring = [], top = [X + (rnd() - 0.5) * s * 0.3, g + s * (0.7 + rnd() * 0.4), Z + (rnd() - 0.5) * s * 0.3];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd() * 0.5, rr = s * (0.8 + rnd() * 0.45);
      ring.push([X + Math.cos(a) * rr, g + s * (0.25 + rnd() * 0.15), Z + Math.sin(a) * rr]);
    }
    const foot = ring.map(([x, , z]) => [X + (x - X) * 1.08, g - 0.25 * s, Z + (z - Z) * 1.08]);
    const col = rockC.map((v) => v * (0.85 + rnd() * 0.25));
    const face = (a, b, c) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nrm = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const cx = (a[0] + b[0] + c[0]) / 3 - X, cy = (a[1] + b[1] + c[1]) / 3 - (g + s * 0.3), cz = (a[2] + b[2] + c[2]) / 3 - Z;
      if (nrm[0] * cx + nrm[1] * cy + nrm[2] * cz < 0) { nrm = nrm.map((v) => -v); [b, c] = [c, b]; }
      const l = Math.hypot(...nrm) || 1, nn = nrm.map((v) => v / l);
      const shd = light.shade(nn, { ao: 0.75 + 0.25 * Math.max(0, nn[1]) });
      const cc = col.map((v, k) => Math.min(255, v * shd[k] * 1.1));
      const tri = [a, b, c].map((p) => V(p[0], p[1], p[2], 0, 0, cc));
      emitRock(tri);
      if (r.s >= 0.6) collide([a, b, c].map((p) => p.map(Math.round)), nn);
      tris++;
    };
    for (let k = 0; k < n; k++) {
      const a = ring[k], b = ring[(k + 1) % n], fa = foot[k], fb = foot[(k + 1) % n];
      face(top, a, b);
      face(a, fa, fb); face(a, fb, b);
    }
  }
  return { tufts: D.tufts.length, rocks: D.rocks.length, tris };
}
