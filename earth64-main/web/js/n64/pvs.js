// Potentially visible sets (performance): which chunks can be seen at all from a cell of the
// map, with the buildings' and the terrain's bulk in the way. In a street canyon most of the city is behind the
// next facade; the base skips those chunks before the frustum test (e64_level.c), so the RSP never sees them.
//
//   const pvs = computePvs(chunks, collision, extent, { cell: 1200 })
//   -> { cell, x0, z0, nx, nz, bytesPerCell, eyeMax: Int16Array(nx*nz), bits: Uint8Array(nx*nz*bytesPerCell), stats }
//
// Occluders: the roofs (collision kind 'roof', the floors on the wall tops) rasterised on a 1 m grid, eroded by one
// cell (narrow gaps get wider: conservative), and the terrain 1 m below its surface. Eyes: 3 x 3 spots per cell
// (not inside a building) at 1.5, 4.5 and 9 m over the ground: the game's camera behind Mario. A cell's set holds
// only for an eye no higher than eyeMax (the lowest ground of the cell + 9 m); higher (on a roof, flying) the base
// draws everything as before. From each eye: 256 azimuth rays marched over the occluders give the horizon (the
// steepest occluder up to each distance, the lower of the two rays bounding each azimuth bin); a chunk is hidden
// when its box top, at its nearest distance, stays under that horizon over all the bins its box spans.

export function computePvs(chunks, collision, extent, { cell = 1200, res = 100, az = 256, heights = [450, 900], spots = 3, log = () => {} } = {}) {
  const t0 = Date.now();
  const E = Math.ceil(extent);
  const W = Math.ceil((2 * E) / res) + 1;
  const gx = (x) => Math.floor((x + E) / res);
  const NEG = -1e9;
  const ground = new Float32Array(W * W).fill(NEG);
  const roof = new Float32Array(W * W).fill(NEG);
  // (landmarks: lmplace.js names their collision lm_<kind>; their roofs occlude like the buildings' did -- the
  // generic Palace of Westminster hid the streets behind it, the model did not: +30 chunks at the suite's street1 --
  // and their walkable tops (lm_floor) count where they stand 6 m over the ground: not plazas, steps or the arena)
  const lmFloor = new Float32Array(W * W).fill(NEG);
  // rasterise floors at cell centres
  const raster = (tri, grid) => {
    const [a, b, c] = tri;
    const x0 = Math.max(0, gx(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, gx(Math.max(a[0], b[0], c[0])));
    const z0 = Math.max(0, gx(Math.min(a[2], b[2], c[2]))), z1 = Math.min(W - 1, gx(Math.max(a[2], b[2], c[2])));
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (!d) return;
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const x = -E + (i + 0.5) * res, z = -E + (j + 0.5) * res;
      const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      const y = l1 * a[1] + l2 * b[1] + l3 * c[1];
      if (y > grid[j * W + i]) grid[j * W + i] = y;
    }
  };
  let roofs = 0;
  for (const c of collision) {
    const t = c.tri;
    const ny = (t[1][2] - t[0][2]) * (t[2][0] - t[0][0]) - (t[1][0] - t[0][0]) * (t[2][2] - t[0][2]);
    if (c.kind === 'ground') raster(t, ground);
    else if (c.kind === 'roof' || c.kind === 'lm_roof') { raster(t, roof); roofs++; }
    else if (c.kind === 'lm_floor') raster(t, lmFloor);
    void ny;
  }
  // ground under buildings (no ground triangles there): the neighbours'
  for (let pass = 0; pass < 40; pass++) {
    let open = 0;
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      if (ground[j * W + i] !== NEG) continue;
      let s = 0, n = 0;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < W && jj < W && ground[jj * W + ii] !== NEG) { s += ground[jj * W + ii]; n++; } }
      if (n) ground[j * W + i] = s / n; else open++;
    }
    if (!open) break;
  }
  for (let k = 0; k < W * W; k++) if (ground[k] === NEG) ground[k] = 0;
  for (let k = 0; k < W * W; k++) if (lmFloor[k] > ground[k] + 600 && lmFloor[k] > roof[k]) roof[k] = lmFloor[k];
  // occluders: roofs eroded by one cell, the terrain 1 m down
  const occ = new Float32Array(W * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    let m = roof[j * W + i];
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const ii = i + a, jj = j + b;
      m = Math.min(m, ii < 0 || jj < 0 || ii >= W || jj >= W ? NEG : roof[jj * W + ii]);
    }
    occ[j * W + i] = Math.max(m, ground[j * W + i] - 100);
  }
  // ray steps: every 0.8 res out to 2000, then 3.5 % further each
  const dist = [];
  for (let d = res * 0.6; d < 2 * E * 1.5; d += d < 2000 ? res * 0.8 : d * 0.035) dist.push(d);
  const NS = dist.length;
  const dirs = [];
  for (let a = 0; a <= az; a++) { const ang = (a / az) * Math.PI * 2; dirs.push([Math.sin(ang), Math.cos(ang)]); }
  // the chunks' boxes
  const n = chunks.length;
  const bpc = Math.ceil(n / 8);
  const nc = Math.ceil((2 * E) / cell);
  const L = heights.length;
  // level l holds for an eye up to the cell's lowest ground + heights[l]; with heightfield occluders a higher eye
  // at the same spot sees everything a lower one does, so each level only needs its top eye
  const eyeMax = new Int16Array(L * nc * nc).fill(-32768);
  const bits = new Uint8Array(L * nc * nc * bpc);
  const occH = new Float32Array((az + 1) * NS);
  const hor = new Float32Array(az * NS);
  const TWO_PI = Math.PI * 2;
  let eyes = 0, hiddenSum = 0, cellsOn = 0;
  for (let cj = 0; cj < nc; cj++) for (let ci = 0; ci < nc; ci++) {
    const cx0 = -E + ci * cell, cz0 = -E + cj * cell;
    const vis = []; for (let l = 0; l < L; l++) vis.push(new Uint8Array(n));
    const spotVis = new Uint8Array(n);
    let minGround = Infinity, any = false;
    for (let sj = 0; sj < spots; sj++) for (let si = 0; si < spots; si++) {
      const x = cx0 + cell * (si + 0.5) / spots, z = cz0 + cell * (sj + 0.5) / spots;
      if (Math.abs(x) > E || Math.abs(z) > E) continue;
      const gi = Math.min(W - 1, gx(x)), gj = Math.min(W - 1, gx(z));
      const g = ground[gj * W + gi];
      if (roof[gj * W + gi] > g + 150) continue; // inside a building: no camera there
      any = true;
      minGround = Math.min(minGround, g);
      // occluder heights along every ray
      for (let a = 0; a <= az; a++) {
        const [dx, dz] = dirs[a];
        for (let k = 0; k < NS; k++) {
          const px = x + dx * dist[k], pz = z + dz * dist[k];
          const ii = Math.floor((px + E) / res), jj = Math.floor((pz + E) / res);
          occH[a * NS + k] = ii >= 0 && jj >= 0 && ii < W && jj < W ? occ[jj * W + ii] : NEG;
        }
      }
      // each chunk's nearest distance, the ray step before it and its azimuth range from this spot
      const geo = [];
      for (let c = 0; c < n; c++) {
        if (vis[0][c]) continue; // (seen from the lowest level already: from every level)
        const b = chunks[c];
        const qx = x < b.x0 ? b.x0 - x : x > b.x1 ? x - b.x1 : 0, qz = z < b.z0 ? b.z0 - z : z > b.z1 ? z - b.z1 : 0;
        const dmin = Math.hypot(qx, qz);
        if (dmin < dist[0] * 2) { for (let l = 0; l < L; l++) vis[l][c] = 1; continue; }
        let lo = 0, hi = NS - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (dist[mid] < dmin) lo = mid; else hi = mid - 1; }
        let amin = Infinity, amax = -Infinity, ref = null;
        for (const [px, pz] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) {
          let ang = Math.atan2(px - x, pz - z);
          if (ref === null) ref = ang;
          while (ang - ref > Math.PI) ang -= TWO_PI;
          while (ang - ref < -Math.PI) ang += TWO_PI;
          if (ang < amin) amin = ang; if (ang > amax) amax = ang;
        }
        geo.push(c, dmin, lo, Math.floor((amin / TWO_PI) * az), Math.floor((amax / TWO_PI) * az));
      }
      // the highest level first; a lower level only tests what this spot's higher eye saw
      spotVis.fill(1);
      for (let l = L - 1; l >= 0; l--) {
        const ey = g + heights[l];
        eyes++;
        // horizon: the steepest occluder up to each step (the lower of the bin's two bounding rays)
        for (let a = 0; a < az; a++) {
          let m1 = -Infinity, m2 = -Infinity;
          for (let k = 0; k < NS; k++) {
            const t1 = (occH[a * NS + k] - ey) / dist[k], t2 = (occH[(a + 1) * NS + k] - ey) / dist[k];
            if (t1 > m1) m1 = t1;
            if (t2 > m2) m2 = t2;
            hor[a * NS + k] = m1 < m2 ? m1 : m2;
          }
        }
        const v = vis[l];
        for (let q = 0; q < geo.length; q += 5) {
          const c = geo[q];
          if (!spotVis[c]) continue;
          let seen = false;
          const tb = (chunks[c].y1 - ey) / geo[q + 1], lo = geo[q + 2];
          for (let a = geo[q + 3]; a <= geo[q + 4]; a++) {
            const aa = ((a % az) + az) % az;
            if (tb > hor[aa * NS + lo]) { seen = true; break; }
          }
          if (seen) v[c] = 1; else spotVis[c] = 0;
        }
      }
    }
    const k = cj * nc + ci;
    if (!any) continue; // all inside buildings: the base draws everything there
    cellsOn++;
    for (let l = 0; l < L; l++) {
      eyeMax[l * nc * nc + k] = Math.max(-32767, Math.min(32767, Math.floor(minGround + heights[l])));
      let hidden = 0;
      const base = (l * nc * nc + k) * bpc;
      for (let c = 0; c < n; c++) { if (vis[l][c]) bits[base + (c >> 3)] |= 1 << (c & 7); else hidden++; }
      if (l === 0) hiddenSum += hidden;
    }
  }
  const stats = { pvsCells: cellsOn, pvsEyes: eyes, pvsHiddenMean: cellsOn ? Math.round(hiddenSum / cellsOn) : 0, pvsBytes: L * nc * nc * (bpc + 2), pvsMs: Date.now() - t0, pvsRoofs: roofs };
  log(`pvs: ${nc}x${nc} cells of ${cell} units, ${eyes} eyes, ${stats.pvsHiddenMean} of ${n} chunks hidden per cell on average (low eyes), ${stats.pvsBytes} bytes, ${stats.pvsMs} ms`);
  return { cell, x0: -E, z0: -E, nx: nc, nz: nc, levels: L, bytesPerCell: bpc, eyeMax, bits, stats };
}
