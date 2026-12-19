// Hedges (OSM barrier=hedge, geo/features.js scene.hedges): clipped, rounded leafy walls along the mapped line --
// a bevelled profile (wider at the shoulders, narrower on top), the tileable canopy texture of the trees
// (vg_canopy, planar along the hedge), lit per vertex by the shared sun, and a few leaf cards on the top for a
// ragged crest. Solid: two walls and a top floor (Mario can jump onto a garden hedge; they are 0.5-1.8 m high).
// Pieces are left out where they would stand in a building, on a carriageway, in water, or by the spawn / a car.
//   buildHedges(scene.hedges, { P, light, groundY(xU, zU), free(xm, zm), emit(key, def, tri), collide(tri, n), mats, leaf })
//     -> { hedges, pieces, tris }
const H = (x, z, s = 0) => { let h = Math.imul(Math.round(x * 10) | 0, 73856093) ^ Math.imul(Math.round(z * 10) | 0, 19349663) ^ Math.imul(s + 1, 83492791); h ^= h >>> 13; h = Math.imul(h, 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function buildHedges(hedges, { P, light, groundY, free = () => true, emit, collide, mats, leaf = [70, 104, 52], maxPieces = 900 }) {
  const U = P.U;
  let pieces = 0, tris = 0, built = 0;
  const spots = [];
  const k = 64 / (2.5 * U);
  const lit = (c, n, ao) => { const s = light.shade(n, { ao }); return c.map((v, q) => Math.max(0, Math.min(255, Math.round(v * s[q] * 1.35)))); };
  const V = (x, y, z, s, t, c) => ({ x: Math.round(x), y: Math.round(y), z: Math.round(z), s, t, r: c[0], g: c[1], b: c[2], a: 255 });
  const tri = (key, a, b, c, out) => {
    // wind towards `out`
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    emit(key, mats[key], n[0] * out[0] + n[1] * out[1] + n[2] * out[2] >= 0 ? [a, b, c] : [a, c, b]);
    tris++;
  };
  for (const hg of hedges || []) {
    if (pieces >= maxPieces) break;
    const pts = hg.points || [];
    const hM = Math.max(0.5, Math.min(1.8, hg.height || 1.3)), hw = Math.max(0.25, Math.min(1, (hg.width || 0.8) / 2)) * U, h = hM * U;
    const col = leaf.map((v) => v * (0.9 + H(pts[0][0], pts[0][1], 3) * 0.2));
    let any = false;
    let along0 = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const L = Math.hypot(x1 - x0, z1 - z0);
      if (L < 0.2) continue;
      const n = Math.max(1, Math.ceil(L / 3));
      for (let q = 0; q < n; q++) {
        if (pieces >= maxPieces) break;
        const fa = q / n, fb = (q + 1) / n;
        const ax = x0 + (x1 - x0) * fa, az = z0 + (z1 - z0) * fa, bx = x0 + (x1 - x0) * fb, bz = z0 + (z1 - z0) * fb;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        // (the piece's middle and both ends must be free)
        if (!free(mx, mz) || !free(ax, az) || !free(bx, bz)) continue;
        const dx = (bx - ax) / (L / n), dz = (bz - az) / (L / n), nx = -dz, nz = dx;
        // overlap the neighbours by the half width: no gaps at bends
        const ext = hw / U;
        const A = [(ax - dx * ext) * U, (az - dz * ext) * U], B = [(bx + dx * ext) * U, (bz + dz * ext) * U];
        const gA = groundY(A[0], A[1]), gB = groundY(B[0], B[1]);
        const g0 = Math.min(gA, gB) - 12, topA = gA + h * (0.94 + H(ax, az, 5) * 0.12), topB = gB + h * (0.94 + H(bx, bz, 5) * 0.12);
        const s0 = (along0 + q * (L / n)) * U * k % 64;
        const sL = s0 + ((L / n) + 2 * ext) * U * k;
        // the profile: bottom (0.9 hw), shoulder at 0.72 h (hw), top (0.6 hw)
        const prof = [[0.9, 0], [1, 0.72], [0.6, 1]];
        const ring = (P0, gp, top, s) => prof.map(([w, f]) => [-1, 1].map((sg) => {
          const y = f === 0 ? g0 : gp + (top - gp) * f;
          const nrm = norm([nx * sg * (f < 1 ? 1 : 0.4), f === 1 ? 1 : f > 0.5 ? 0.5 : 0, nz * sg * (f < 1 ? 1 : 0.4)]);
          return V(P0[0] + nx * sg * w * hw, y, P0[1] + nz * sg * w * hw, s, (-(y - g0)) * k + 64, lit(col, nrm, f === 0 ? 0.55 : f < 1 ? 0.85 : 1));
        }));
        const ra = ring(A, gA, topA, s0), rb = ring(B, gB, topB, sL);
        for (let b = 0; b < 2; b++) for (let si = 0; si < 2; si++) {
          const out = [nx * (si ? 1 : -1), 0.3, nz * (si ? 1 : -1)];
          tri('c', ra[b][si], rb[b][si], rb[b + 1][si], out);
          tri('c', ra[b][si], rb[b + 1][si], ra[b + 1][si], out);
        }
        // top
        tri('c', ra[2][0], rb[2][0], rb[2][1], [0, 1, 0]);
        tri('c', ra[2][0], rb[2][1], ra[2][1], [0, 1, 0]);
        // end caps where the hedge starts / ends
        for (const [r, sgn, first] of [[ra, -1, i === 0 && q === 0], [rb, 1, i + 2 === pts.length && q === n - 1]]) {
          if (!first) continue;
          const out = [dx * sgn, 0, dz * sgn];
          tri('c', r[0][0], r[0][1], r[1][1], out); tri('c', r[0][0], r[1][1], r[1][0], out);
          tri('c', r[1][0], r[1][1], r[2][1], out); tri('c', r[1][0], r[2][1], r[2][0], out);
        }
        // a ragged crest: two small leaf cards on the top
        for (let c = 0; c < 2; c++) {
          const f = (c + 0.5) / 2, cx = A[0] + (B[0] - A[0]) * f, cz = A[1] + (B[1] - A[1]) * f, cy = (topA + (topB - topA) * f) + h * 0.05;
          const sz = Math.min(1.1 * U, hw * 2.1), yaw = H(cx, cz, 7) * Math.PI;
          const u = [Math.cos(yaw) * sz / 2, 0, Math.sin(yaw) * sz / 2];
          const cc = lit(col.map((v) => v * 1.08), [0, 1, 0], 1), cd = lit(col, [nx, 0.2, nz], 0.8);
          const [rs0, rt0, rw, rh] = [1, 1, 30, 30];
          const P1 = V(cx - u[0], cy - sz * 0.3, cz - u[2], rs0, rt0 + rh, cd), P2 = V(cx + u[0], cy - sz * 0.3, cz + u[2], rs0 + rw, rt0 + rh, cd);
          const P3 = V(cx + u[0], cy + sz * 0.35, cz + u[2], rs0 + rw, rt0 + rh * 0.35, cc), P4 = V(cx - u[0], cy + sz * 0.35, cz - u[2], rs0, rt0 + rh * 0.35, cc);
          emit('a', mats.a, [P1, P2, P3]); emit('a', mats.a, [P1, P3, P4]); tris += 2;
        }
        // collision: two walls and the top (a solid hedge), only for the hedges Mario can get over
        if (hM <= 1.8) {
          const w = hw * 0.95, yb = g0, yt = Math.min(topA, topB) - 4;
          const c4 = [[A[0] - nx * w, A[1] - nz * w], [B[0] - nx * w, B[1] - nz * w], [B[0] + nx * w, B[1] + nz * w], [A[0] + nx * w, A[1] + nz * w]].map(([x, z]) => [Math.round(x), Math.round(z)]);
          for (const [p, qq, sg] of [[c4[0], c4[1], -1], [c4[2], c4[3], 1]]) {
            const nn = [nx * sg, 0, nz * sg];
            collide([[p[0], yb, p[1]], [qq[0], yb, qq[1]], [qq[0], yt, qq[1]]], nn);
            collide([[p[0], yb, p[1]], [qq[0], yt, qq[1]], [p[0], yt, p[1]]], nn);
          }
          collide([[c4[0][0], yt, c4[0][1]], [c4[1][0], yt, c4[1][1]], [c4[2][0], yt, c4[2][1]]], [0, 1, 0]);
          collide([[c4[0][0], yt, c4[0][1]], [c4[2][0], yt, c4[2][1]], [c4[3][0], yt, c4[3][1]]], [0, 1, 0]);
        }
        if (!any) spots.push({ x: (A[0] + B[0]) / 2, z: (A[1] + B[1]) / 2, g: Math.min(gA, gB), h, nx, nz });
        pieces++; any = true;
      }
      along0 += L;
    }
    if (any) built++;
  }
  return { hedges: built, pieces, tris, spots };
}
