// What stands in the streets and parks, and the way up to the roofs: lamps, parked vehicles, crates, barriers,
// planters, benches, trees, bushes, and outside stairs. All of it is level geometry with collision: nothing moves, so
// every player in a LAN match has the same cover in the same place, and no engine change is needed to draw it.
import { TILE_FLOOR, TILE_WALL, TILE_WALL_OPEN, FLOORTYPE } from './tiles.js';

const U = 100;
const DRIVE = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service']);
const CAR_COLOURS = [[200, 202, 206], [44, 46, 52], [150, 26, 28], [34, 62, 118], [96, 102, 108], [228, 228, 224], [34, 78, 58], [122, 104, 76]];
const area2 = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

export function addExtras(c) {
  const { scene, rand, log, X0, Z0, W, H, meshH, slopeAt, roomOf, roomsNear, addTile, emitSurface, facing, blds, covers, inRing,
    openAt, rawWater, inPassage, inColumn, nearRoadAt, segDist, bboxOf, inBB, samp, img, profile, lat } = c;
  const solids = []; // { poly: [[x,z]...], bb, top }: what stops people
  const lamps = [];  // { x, y, z }
  const roofs = [];  // { b, foot, steps: [[x,z,y]...], land: [x,z,y], inside: [x,z,y] }
  const taken = [];  // keep-clear circles { x, z, r }
  const P = (x, y, z) => [Math.round(x * U), Math.round(y * U), Math.round(z * U)];

  const doors = blds.flatMap((b) => (b.enter ? b.enter.doors.map((d) => ({ x: d.mid[0] + d.out[0] * 1.5, z: d.mid[1] + d.out[1] * 1.5 })) : []));
  const raisedOver = (x, z) => blds.some((b) => b.raised && covers(b, x, z));
  const solidNear = (x, z, m) => solids.some((s) => inBB([s.bb[0] - m, s.bb[1] - m, s.bb[2] + m, s.bb[3] + m], x, z) &&
    (inRing(x, z, s.poly) || s.poly.some((p, i) => segDist(x, z, p, s.poly[(i + 1) % s.poly.length]) < m)));
  /** Open, level, dry ground for something of radius r, with `gap` metres left to walk round it. */
  const free = (x, z, r, gap = 1.5) => {
    if (x < X0 + 2 + r || x > X0 + W - 2 - r || z < Z0 + 2 + r || z > Z0 + H - 2 - r) return false;
    if (doors.some((d) => Math.hypot(d.x - x, d.z - z) < r + 2.2) || taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r)) return false;
    if (solidNear(x, z, r + gap) || slopeAt(x, z) > 0.22 || rawWater(x, z) || inPassage(x, z, -(r + gap)) || raisedOver(x, z) || inColumn(x, z, r + gap) || !openAt(x, z)) return false;
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * Math.PI * 2, px = x + Math.cos(a) * (r + gap), pz = z + Math.sin(a) * (r + gap);
      if (!openAt(px, pz) || rawWater(px, pz)) return false;
    }
    return true;
  };

  // ---- shapes. A box stands on (x, z), turned by `ang` (its length along (cos, sin)), from y0 to y1; `inset` pulls
  // the top in and `shift` slides it along the length.
  const corners = (x, z, ang, L, Wd) => {
    const ux = Math.cos(ang), uz = Math.sin(ang);
    return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => [x + ux * a * L / 2 - uz * b * Wd / 2, z + uz * a * L / 2 + ux * b * Wd / 2]);
  };
  const box = (x, z, ang, L, Wd, y0, y1, tex, colour, { inset = [0, 0], top = tex, topColour = colour, fit = false, rep = 2, shift = 0 } = {}) => {
    const room = roomOf(x, z), lo = corners(x, z, ang, L, Wd);
    const hi = corners(x + Math.cos(ang) * shift, z + Math.sin(ang) * shift, ang, L - 2 * inset[0], Wd - 2 * inset[1]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, w = i % 2 ? Wd : L;
      const q = [P(lo[i][0], y0, lo[i][1]), P(lo[j][0], y0, lo[j][1]), P(hi[j][0], y1, hi[j][1]), P(hi[i][0], y1, hi[i][1])];
      const uvs = fit ? [[0, 1], [1, 1], [1, 0], [0, 0]] : [[0, (y1 - y0) / rep], [w / rep, (y1 - y0) / rep], [w / rep, 0], [0, 0]];
      const at = new Map(q.map((p, k) => [p.join(), uvs[k]]));
      emitSurface(facing(q, [(lo[i][0] + lo[j][0]) / 2 - x, 0, (lo[i][1] + lo[j][1]) / 2 - z]), tex, colour, (p) => at.get(p.join()) || [0, 0], { room });
    }
    const t = hi.map((p) => P(p[0], y1, p[1])), tuv = fit ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[0, 0], [L / rep, 0], [L / rep, Wd / rep], [0, Wd / rep]];
    const tu = new Map(t.map((p, k) => [p.join(), tuv[k]]));
    emitSurface(facing(t, [0, 1, 0]), top, topColour, (p) => tu.get(p.join()) || [0, 0], { room });
  };
  /** Collision for a box: its sides, and a top that can be stood on (by whoever drops off a roof). */
  const solidBox = (x, z, ang, L, Wd, y0, y1) => {
    const poly = corners(x, z, ang, L, Wd), bb = bboxOf(poly), rs = roomsNear(bb[0], bb[1], bb[2], bb[3], 1);
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % 4];
      const verts = facing([P(p[0], y0 - 0.4, p[1]), P(q[0], y0 - 0.4, q[1]), P(q[0], y1, q[1]), P(p[0], y1, p[1])], [(p[0] + q[0]) / 2 - x, 0, (p[1] + q[1]) / 2 - z]);
      for (const r of rs) addTile(r, { verts, flags: TILE_WALL, floortype: 0 });
    });
    const t = facing(poly.map((p) => P(p[0], y1, p[1])), [0, 1, 0]);
    for (const r of rs) addTile(r, { verts: t, flags: TILE_FLOOR, floortype: FLOORTYPE.stone });
    solids.push({ poly, bb, top: y1 });
  };
  /** A round blob of leaves: six sides, three rings. */
  const blob = (x, y, z, r, h, colour) => {
    const room = roomOf(x, z), n = 6, off = rand() * 6;
    const at = (k, ry, rr) => { const a = off + k / n * Math.PI * 2, j = 1 + 0.14 * Math.sin(k * 2.7 + off * 5); return P(x + Math.cos(a) * rr * j, y + ry, z + Math.sin(a) * rr * j); };
    const top = P(x, y + h, z), bot = P(x, y, z), uv = (p) => [(p[0] + p[2]) / U / 2.2, p[1] / U / 2.2];
    const side = (t, dir, f) => emitSurface(facing(t, dir), 'leaf', colour.map((v) => v * f), uv, { room });
    for (let k = 0; k < n; k++) {
      const a = (k + 0.5) / n * Math.PI * 2 + off, ox = Math.cos(a), oz = Math.sin(a), k1 = (k + 1) % n;
      const l0 = at(k, h * 0.28, r * 0.92), l1 = at(k1, h * 0.28, r * 0.92), u0 = at(k, h * 0.68, r * 0.78), u1 = at(k1, h * 0.68, r * 0.78);
      side([l0, l1, bot], [ox * 0.2, -1, oz * 0.2], 0.66);
      side([l0, l1, u1, u0], [ox, 0.2, oz], 0.9);
      side([u0, u1, top], [ox * 0.5, 1, oz * 0.5], 1.1);
    }
  };
  const trunk = (x, z, y0, y1, r) => box(x, z, rand() * 3, r * 2, r * 2, y0 - 0.3, y1, 'bark', [190, 180, 170], { inset: [r * 0.3, r * 0.3], rep: 1.5 });

  const roads = (scene.roads || []).filter((r) => !r.tunnel && (r.layer || 0) <= 0 && !r.bridge && (r.points || []).length > 1);
  /** Points along a road every `step` metres: { x, z, ux, uz }. */
  const along = function* (r, step, start = step / 2) {
    let s = 0, next = start;
    for (let k = 0; k + 1 < r.points.length; k++) {
      const p = r.points[k], q = r.points[k + 1], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.01) continue;
      while (next <= s + len) { const t = (next - s) / len; yield { x: p[0] + (q[0] - p[0]) * t, z: p[1] + (q[1] - p[1]) * t, ux: (q[0] - p[0]) / len, uz: (q[1] - p[1]) / len }; next += step; }
      s += len;
    }
  };
  const vehicleSegs = roads.filter((r) => DRIVE.has(r.kind) || /motorway|trunk|_link/.test(r.kind))
    .flatMap((r) => r.points.slice(1).map((q, k) => ({ r, p: r.points[k], q, hw: (r.width || 5) / 2 })));
  const onVehicleRoad = (x, z, m = 0) => vehicleSegs.some((s) => segDist(x, z, s.p, s.q) < s.hw + m);
  const junctionNear = (x, z, r, ux, uz, m) => vehicleSegs.some((s) => {
    if (s.r === r || segDist(x, z, s.p, s.q) > s.hw + m) return false;
    const l = Math.hypot(s.q[0] - s.p[0], s.q[1] - s.p[1]) || 1;
    return Math.abs(((s.q[0] - s.p[0]) * uz - (s.q[1] - s.p[1]) * ux) / l) > 0.4;
  });
  /** Up to n of `list`, spread evenly (farthest first), no two closer than min. */
  const spread = (list, n, min = 0) => {
    const out = [], left = list.map((o) => ({ o, d: Infinity }));
    while (out.length < n && left.length) {
      let bi = 0; for (let i = 1; i < left.length; i++) if (left[i].d > left[bi].d) bi = i;
      const b = left[bi]; left[bi] = left[left.length - 1]; left.pop();
      if (b.d < min) break;
      out.push(b.o);
      for (const e of left) e.d = Math.min(e.d, Math.hypot(e.o.x - b.o.x, e.o.z - b.o.z));
    }
    return out;
  };

  // ---------------- the way up: outside stairs against a wall, one flight along a long wall or two beside a short one
  const LANE = 1.6, SLOPE = 0.7, LAND = 2;
  const cands = [];
  for (const b of blds) {
    if (b.raised || Math.abs(area2(b.outer)) < 60 || b.top - b.gmin < 3.2 || b.top - b.gmax > 15) continue;
    let best = null;
    b.outer.forEach((p, e) => {
      const q = b.outer[(e + 1) % b.outer.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 4 || (b.gaps && b.gaps.has('0:' + e))) return;
      const ux = (q[0] - p[0]) / len, uz = (q[1] - p[1]) / len, ox = uz, oz = -ux; // (ox, oz) points out of the building
      for (const sg of [1, -1]) for (const flights of [1, 2]) {
        const s0 = sg > 0 ? len - 0.4 : 0.4, bx = p[0] + ux * s0, bz = p[1] + uz * s0, wx = -ux * sg, wz = -uz * sg;
        const at = (a, d) => [bx + wx * a + ox * d, bz + wz * a + oz * d]; // a along the wall from the top landing, d out from it
        const rise = b.top - b.gmin, run = rise / SLOPE / flights, total = flights === 1 ? LAND + run : LAND + run + LAND, wide = LANE * flights;
        if (total > 26 || (flights === 2 && rise < 5) || (best && total * wide >= best.cost)) continue;
        // all of it, and a way past it, on open ground clear of the carriageway
        let ok = true, lo = Infinity, hi = -Infinity;
        for (let a = -0.6; ok && a <= total + (flights === 1 ? 2.2 : 0.8) + 0.01; a += 0.8) for (let d = 0.35; d <= wide + 1.3; d += 0.65) {
          const [x, z] = at(a, d);
          if (!openAt(x, z) || rawWater(x, z) || raisedOver(x, z) || inColumn(x, z, 0.6) || inPassage(x, z, -1) ||
            (d < wide + 0.2 && onVehicleRoad(x, z)) || doors.some((v) => Math.hypot(v.x - x, v.z - z) < 1.6)) { ok = false; break; }
          if (d <= wide) { const h = meshH(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
        }
        if (!ok || hi - lo > 1.2) continue;
        // the roof beside the landing is this building's, with nothing taller standing on it
        if ([-1.3, -3].some((d) => { const [x, z] = at(LAND / 2, d); return !covers(b, x, z) || blds.some((o) => o !== b && !o.raised && o.top > b.top + 0.2 && covers(o, x, z)); })) continue;
        best = { b, at, run, total, wide, flights, cost: total * wide, lo, x: bx, z: bz, n: [ox, oz], w: [wx, wz] };
      }
    });
    if (best) cands.push(best);
  }
  const overlaps = (s) => { for (let a = 0; a <= s.total; a += 1) for (let d = 0.4; d <= s.wide; d += 0.8) { const [x, z] = s.at(a, d); if (solidNear(x, z, 1.4)) return true; } return false; };
  const RAIL = [52, 56, 62];
  for (const s of spread(cands, 24, 14)) {
    if (roofs.length >= 8) break;
    if (overlaps(s)) continue;
    const { b, at, run, total, flights, lo } = s, top = b.top, base = lo - 0.5;
    const out = [s.n[0], 0, s.n[1]], away = [s.w[0], 0, s.w[1]], neg = (v) => v.map((k) => -k);
    const tiles = (verts, flags) => {
      const xs = verts.map((v) => v[0] / U), zs = verts.map((v) => v[2] / U);
      for (const r of roomsNear(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), 1)) addTile(r, { verts, flags, floortype: flags === TILE_FLOOR ? FLOORTYPE.stone : 0 });
    };
    const uvTop = (p) => [p[0] / U / 2, p[2] / U / 2], uvSide = (p) => [(p[0] + p[2]) / U / 2, -p[1] / U / 2];
    const pt = (a, d, y) => { const [x, z] = at(a, d); return P(x, y, z); };
    /** A handrail from p to q (points with the height of the walkway there): a bar to see and a wall to people, not bullets. */
    const rail = (p, q, dir) => {
      const up = (v, h) => [v[0], v[1] + h, v[2]];
      for (const nn of [dir, neg(dir)]) emitSurface(facing([up(p, 92), up(q, 92), up(q, 102), up(p, 102)], nn), 'paint', RAIL, uvSide);
      tiles(facing([p, q, up(q, 105), up(p, 105)], neg(dir)), TILE_WALL_OPEN);
    };
    /** A solid piece of stair from a0 (height y0) to a1 (height y1), between d0 and d1 from the wall. */
    const piece = (a0, y0, a1, y1, d0, d1) => {
      const k = Math.max(1, Math.ceil((a1 - a0) / 4));
      for (let i = 0; i < k; i++) {
        const A = a0 + (a1 - a0) * i / k, B = a0 + (a1 - a0) * (i + 1) / k, yA = y0 + (y1 - y0) * i / k, yB = y0 + (y1 - y0) * (i + 1) / k;
        const f = facing([pt(A, d0, yA), pt(B, d0, yB), pt(B, d1, yB), pt(A, d1, yA)], [0, 1, 0]);
        emitSurface(f, 'concrete', [228, 226, 220], uvTop); tiles(f, TILE_FLOOR);
        const side = facing([pt(A, d1, base), pt(B, d1, base), pt(B, d1, yB), pt(A, d1, yA)], out);
        emitSurface(side, 'concrete', [206, 204, 198], uvSide); tiles(side, TILE_WALL);
        rail(pt(A, d1, yA), pt(B, d1, yB), out);
      }
    };
    const end = (a, d0, d1, y, dir) => {
      const q = facing([pt(a, d0, base), pt(a, d1, base), pt(a, d1, y), pt(a, d0, y)], dir);
      emitSurface(q, 'concrete', [200, 198, 192], uvSide); tiles(q, TILE_WALL); rail(pt(a, d0, y), pt(a, d1, y), dir);
    };
    const steps = [], ring = (pts) => { const poly = pts.map(([a, d]) => at(a, d)); solids.push({ poly, bb: bboxOf(poly), top }); };
    let foot;
    end(0, 0, LANE, top, neg(away));
    if (flights === 1) {
      const gy = meshH(...at(total, LANE / 2));
      piece(0, top, LAND, top, 0, LANE); piece(LAND, top, total, gy, 0, LANE);
      const [ax, az] = at(total + 1.3, LANE / 2); foot = { x: ax, z: az };
      for (const f of [0.1, 0.5, 0.9]) { const [x, z] = at(total - run * f, LANE / 2); steps.push([x, z, gy + (top - gy) * f]); }
      ring([[0, 0], [total, 0], [total, LANE], [0, LANE]]);
    } else {
      const gy = meshH(...at(LAND, LANE * 1.5)), mid = gy + (top - gy) / 2, m0 = LAND + run;
      piece(0, top, LAND, top, 0, LANE); piece(LAND, top, m0, mid, 0, LANE);
      piece(LAND, gy, m0, mid, LANE, LANE * 2); piece(m0, mid, total, mid, 0, LANE * 2);
      end(total, 0, LANE * 2, mid, away);
      const [ax, az] = at(LAND - 1.3, LANE * 1.5 + 0.1); foot = { x: ax, z: az };
      for (const f of [0.15, 0.85]) { const [x, z] = at(LAND + run * f, LANE * 1.5); steps.push([x, z, gy + (mid - gy) * f]); }
      { const [x, z] = at(m0 + LAND / 2, LANE); steps.push([x, z, mid]); }
      for (const f of [0.15, 0.85]) { const [x, z] = at(m0 - run * f, LANE / 2); steps.push([x, z, mid + (top - mid) * f]); }
      ring([[0, 0], [total, 0], [total, LANE * 2], [LAND, LANE * 2], [LAND, LANE], [0, LANE]]);
    }
    taken.push({ x: foot.x, z: foot.z, r: 2.2 });
    roofs.push({ b, foot, steps, land: [...at(LAND / 2, LANE / 2), top], inside: [...at(LAND / 2, -1.3), top] });
  }
  log(`roof stairs: ${roofs.length} of ${cands.length} suitable buildings`);

  // ---------------- street lamps
  const lampAt = [];
  for (const r of roads) {
    if (!DRIVE.has(r.kind) && r.kind !== 'pedestrian' && !(r.kind === 'footway' && profile.time !== 'day')) continue;
    let side = 1;
    for (const p of along(r, DRIVE.has(r.kind) ? 24 : 30)) {
      side = -side;
      const hw = (r.width || 4) / 2 + 0.5;
      for (const sd of [side, -side]) {
        const x = p.x - p.uz * hw * sd, z = p.z + p.ux * hw * sd;
        if (onVehicleRoad(x, z, 0.1) || lampAt.some((l) => Math.hypot(l.x - x, l.z - z) < 17) || !free(x, z, 0.15, 0.7)) continue;
        lampAt.push({ x, z, dx: p.uz * sd, dz: -p.ux * sd });
        break;
      }
    }
  }
  const POST = [62, 68, 74], lit = profile.lamp > 0;
  for (const l of spread(lampAt, 110)) {
    if (!free(l.x, l.z, 0.15, 0.5)) continue;
    const y = meshH(l.x, l.z), ang = Math.atan2(l.dz, l.dx), hx = l.x + l.dx * 1.1, hz = l.z + l.dz * 1.1;
    box(l.x, l.z, ang, 0.16, 0.16, y - 0.2, y + 4.8, 'paint', POST, { inset: [0.03, 0.03] });
    box(l.x + l.dx * 0.6, l.z + l.dz * 0.6, ang, 1.3, 0.1, y + 4.72, y + 4.82, 'paint', POST);
    box(hx, hz, ang, 0.6, 0.3, y + 4.55, y + 4.72, lit ? 'glow' : 'paint', lit ? [255, 255, 255] : [190, 190, 186], { top: 'paint', topColour: POST });
    emitSurface(facing(corners(hx, hz, ang, 0.6, 0.3).map((q) => P(q[0], y + 4.55, q[1])), [0, -1, 0]), lit ? 'glow' : 'paint', [255, 255, 255], () => [0, 0]);
    solidBox(l.x, l.z, ang, 0.24, 0.24, y, y + 4.8);
    lamps.push({ x: hx, y: y + 4.4, z: hz });
  }

  // ---------------- parked cars and vans along the kerbs, clear of junctions
  const carAt = [];
  for (const r of roads) {
    if (!DRIVE.has(r.kind) || (r.width || 0) < 5) continue;
    for (const p of along(r, 6.5, 8)) for (const sd of [1, -1]) {
      if (rand() > 0.5 || (r.width < 6.5 && sd < 0)) continue; // (a narrow street keeps one side free)
      const off = r.width / 2 - 1.05, x = p.x - p.uz * off * sd, z = p.z + p.ux * off * sd;
      if (junctionNear(x, z, r, p.ux, p.uz, 5)) continue;
      carAt.push({ x, z, ang: Math.atan2(p.uz, p.ux) + (sd > 0 ? Math.PI : 0) });
    }
  }
  let cars = 0;
  for (const v of spread(carAt, 400)) {
    if (cars >= Math.min(46, Math.round(W * H / 2600))) break;
    const ux = Math.cos(v.ang), uz = Math.sin(v.ang), van = rand() < 0.2, L = van ? 5 : 4.3, Wd = van ? 2 : 1.8;
    if (![-1.4, 0, 1.4].every((a) => free(v.x + ux * a, v.z + uz * a, 0.95, 0.9))) continue;
    const at = (a, b, y) => P(v.x + ux * a - uz * b, y, v.z + uz * a + ux * b);
    const ys = corners(v.x, v.z, v.ang, L, Wd).map((q) => meshH(...q));
    if (Math.max(...ys) - Math.min(...ys) > 0.35) continue; // level enough to stand on its wheels
    const y = Math.min(...ys), col = profile.taxis && rand() < 0.45 ? [236, 178, 28] : CAR_COLOURS[Math.floor(rand() * CAR_COLOURS.length)];
    box(v.x, v.z, v.ang, L - 0.3, Wd - 0.16, y - 0.1, y + 0.42, 'paint', [30, 30, 33]);
    if (van) {
      box(v.x, v.z, v.ang, L, Wd, y + 0.36, y + 1.15, 'paint', col);
      box(v.x - ux * 0.45, v.z - uz * 0.45, v.ang, L - 0.9, Wd, y + 1.15, y + 2.1, 'paint', col, { inset: [0.1, 0.1] });
      box(v.x + ux * 1.9, v.z + uz * 1.9, v.ang, 1, Wd - 0.14, y + 1.15, y + 1.95, 'glass', [200, 210, 220], { inset: [0.3, 0.08], shift: -0.28, fit: true });
      solidBox(v.x, v.z, v.ang, L, Wd, y, y + 2.1);
    } else {
      box(v.x, v.z, v.ang, L, Wd, y + 0.32, y + 0.88, 'paint', col, { inset: [0.06, 0.05] });
      box(v.x - ux * 0.2, v.z - uz * 0.2, v.ang, 2.5, Wd - 0.14, y + 0.88, y + 1.42, 'glass', [190, 200, 210], { inset: [0.48, 0.14], shift: -0.1, top: 'paint', topColour: col, fit: true });
      solidBox(v.x, v.z, v.ang, L, Wd, y, y + 1.2);
    }
    for (const b of [0.6, -0.6]) for (const [a, n, k] of [[L / 2 + 0.01, 1, [255, 250, 225]], [-L / 2 - 0.01, -1, [200, 20, 16]]]) { // head and tail lamps
      emitSurface(facing([at(a, b - 0.16, y + 0.45), at(a, b + 0.16, y + 0.45), at(a, b + 0.16, y + 0.62), at(a, b - 0.16, y + 0.62)], [ux * n, 0, uz * n]), 'paint', k, () => [0, 0]);
    }
    cars++;
  }

  // ---------------- cover: crates and concrete barriers on open ground, planters where people walk
  const open = [];
  for (let z = Z0 + 5; z < Z0 + H - 5; z += 4) for (let x = X0 + 5; x < X0 + W - 5; x += 4) {
    const px = x + rand() * 2 - 1, pz = z + rand() * 2 - 1;
    if (free(px, pz, 1.3, 1.7)) open.push({ x: px, z: pz, road: onVehicleRoad(px, pz, 0.5), walk: nearRoadAt(px, pz, 1) });
  }
  const want = Math.round(W * H / 2600);
  const crate = (x, z, y, s, ang) => box(x, z, ang, s, s, y, y + s, 'crate', [236, 226, 214], { fit: true });
  let crates = 0, barriers = 0, planters = 0, benches = 0;
  for (const p of spread(open.filter((q) => !q.road), Math.min(34, Math.round(want * 0.75)), 9)) {
    if (!free(p.x, p.z, 1.3, 1.5)) continue;
    const y = meshH(p.x, p.z), ang = rand() * Math.PI, k = rand(), ux = Math.cos(ang), uz = Math.sin(ang), s = 1.15;
    if (p.walk && k < 0.3) { // a tub of earth with a bush in it
      box(p.x, p.z, ang, 2, 2, y - 0.2, y + 0.75, 'concrete', [226, 222, 214], { top: 'bark', topColour: [120, 100, 84] });
      solidBox(p.x, p.z, ang, 2, 2, y, y + 0.9); blob(p.x, y + 0.65, p.z, 0.95, 1.1, [104, 150, 70]);
      planters++;
      continue;
    }
    crate(p.x - ux * 0.6, p.z - uz * 0.6, y - 0.05, s, ang); crate(p.x + ux * 0.62, p.z + uz * 0.62, y - 0.05, s, ang + 0.06);
    solidBox(p.x, p.z, ang, 2.4, 1.2, y, y + 1.1);
    if (k > 0.45) { crate(p.x - ux * 0.45, p.z - uz * 0.45, y + 1.1, s * 0.9, ang - 0.12); solidBox(p.x - ux * 0.45, p.z - uz * 0.45, ang - 0.12, 1.04, 1.04, y + 1.5, y + 2.13); }
    crates++;
  }
  for (const p of spread(open.filter((q) => q.road), 90, 12)) {
    if (barriers >= Math.min(22, Math.round(want * 0.5))) break;
    const seg = vehicleSegs.reduce((m, s) => { const d = segDist(p.x, p.z, s.p, s.q); return d < m.d ? { d, s } : m; }, { d: Infinity }).s;
    const ang = Math.atan2(seg.q[1] - seg.p[1], seg.q[0] - seg.p[0]) + Math.PI / 2 + (rand() - 0.5) * 0.5, ux = Math.cos(ang), uz = Math.sin(ang);
    if (![-1, 0, 1].every((a) => free(p.x + ux * a, p.z + uz * a, 0.5, 1.7))) continue;
    const y = meshH(p.x, p.z);
    box(p.x, p.z, ang, 2.9, 0.66, y - 0.2, y + 0.35, 'concrete', [230, 228, 222], { inset: [0, 0.12] });
    box(p.x, p.z, ang, 2.9, 0.42, y + 0.35, y + 1.05, 'concrete', [236, 234, 228], { inset: [0, 0.1] });
    solidBox(p.x, p.z, ang, 2.9, 0.6, y, y + 1.05);
    barriers++;
  }

  // ---------------- trees: the mapped ones, then wherever the map has woods, parks or grass, or the photo shows leaves
  const BUILT = new Set(['urban', 'residential', 'campus']), BARE = new Set(['pitch', 'railway', 'bare', 'playground']);
  const land = (scene.landcover || []).filter((l) => l.outline && l.outline.length > 2 && !BUILT.has(l.kind)).map((l) => ({ kind: l.kind, o: l.outline, holes: l.holes || [], bb: bboxOf(l.outline) }));
  const landAt = (x, z) => { let k = null; for (const l of land) if (inBB(l.bb, x, z) && inRing(x, z, l.o) && !l.holes.some((h) => inRing(x, z, h))) { if (BARE.has(l.kind)) return l.kind; k = k === 'forest' ? k : l.kind; } return k; };
  const rgb = [0, 0, 0];
  const leafy = (x, z) => { // how much like a tree's crown the photo is here, 0 to 1
    let g = 0;
    for (let k = 0; k < 5; k++) {
      const a = k * 1.2566, r = k ? 1.3 : 0;
      samp(((x + Math.cos(a) * r - X0) / W) * img.width, ((z + Math.sin(a) * r - Z0) / H) * img.height, rgb, 0);
      const [R, G, B] = rgb, l = (R + G + B) / 3;
      if (G > R * 1.04 && G > B * 1.08 && l > 22 && l < 125) g++;
    }
    return g / 5;
  };
  const treeAt = [];
  for (const t of scene.trees || []) { const x = t.x ?? t[0], z = t.z ?? t[1]; if (Number.isFinite(x) && Number.isFinite(z)) treeAt.push({ x, z, sure: true }); }
  for (let z = Z0 + 4; z < Z0 + H - 4; z += 5) for (let x = X0 + 4; x < X0 + W - 4; x += 5) {
    const px = x + rand() * 3 - 1.5, pz = z + rand() * 3 - 1.5, kind = landAt(px, pz), g = leafy(px, pz), k = rand();
    if (BARE.has(kind)) continue;
    const chance = kind === 'forest' ? 0.75 : kind ? (g >= 0.6 ? 0.7 : 0.12) : g >= 0.8 ? 0.7 : 0;
    if (k < chance) treeAt.push({ x: px, z: pz, sure: kind === 'forest', kind });
  }
  const tropical = Math.abs(lat) < 27, cold = Math.abs(lat) > 50;
  const TREES = Math.min(230, Math.round(W * H / 420));
  let trees = 0, bushes = 0;
  for (const t of [...spread(treeAt.filter((q) => q.sure), 2 * TREES), ...spread(treeAt.filter((q) => !q.sure), 2 * TREES)]) {
    if (trees >= TREES) break;
    if (onVehicleRoad(t.x, t.z, 0.6) || !free(t.x, t.z, 0.3, 1.3)) continue;
    const y = meshH(t.x, t.z), s = 0.8 + rand() * 0.5, tone = 0.85 + rand() * 0.3;
    if (tropical && rand() < 0.75) { // a palm: a tall trunk and a crown of drooping leaves
      const h = 5.5 * s + 1.5, room = roomOf(t.x, t.z), a0 = rand() * 6;
      trunk(t.x, t.z, y, y + h, 0.19);
      for (let k = 0; k < 7; k++) {
        const a = a0 + k / 7 * Math.PI * 2, ux = Math.cos(a), uz = Math.sin(a), at = (r, w, yy) => P(t.x + ux * r - uz * w, y + h + yy, t.z + uz * r + ux * w);
        for (const q of [[at(0, -0.14, 0), at(0, 0.14, 0), at(1.3, 0.36, 0.38), at(1.3, -0.36, 0.38)], [at(1.3, -0.36, 0.38), at(1.3, 0.36, 0.38), at(2.7, 0.1, -0.55), at(2.7, -0.1, -0.55)]]) {
          for (const up of [1, -1]) emitSurface(facing(q, [0, up, 0]), 'leaf', [96, 142, 62].map((v) => v * tone * (up > 0 ? 1 : 0.6)), (p) => [p[0] / U / 2, p[2] / U / 2], { room });
        }
      }
    } else if ((cold || t.kind === 'forest') && rand() < 0.2) { // a conifer
      trunk(t.x, t.z, y, y + 1.4, 0.18);
      blob(t.x, y + s, t.z, 1.7 * s, 4.2 * s, [58, 92, 54].map((v) => v * tone));
      blob(t.x, y + 3.2 * s, t.z, 1.1 * s, 3.4 * s, [64, 100, 58].map((v) => v * tone));
    } else {
      const h = 2.3 * s + 0.6, g = rand() < 0.5 ? [98, 138, 62] : [82, 122, 58];
      trunk(t.x, t.z, y, y + h + 0.7, 0.2);
      blob(t.x, y + h, t.z, 1.9 * s, 3.1 * s, g.map((v) => v * tone));
    }
    solidBox(t.x, t.z, 0, 0.44, 0.44, y, y + 2.6);
    trees++;
  }
  // bushes to hide in (nothing stops you walking through them) and benches, in the parks
  for (const t of spread(treeAt.filter((q) => q.kind), 120, 6)) {
    const x = t.x + 2, z = t.z + 1.5;
    if (bushes + benches >= 40 || onVehicleRoad(x, z, 0.8) || nearRoadAt(x, z, 0.3) || !free(x, z, 0.9, 0.3)) continue;
    const y = meshH(x, z);
    if (rand() < 0.3) {
      const a = rand() * Math.PI;
      box(x, z, a, 1.8, 0.5, y + 0.38, y + 0.48, 'crate', [190, 170, 150], { rep: 1 });
      box(x, z, a, 1.5, 0.36, y - 0.1, y + 0.38, 'paint', [58, 60, 64]);
      solidBox(x, z, a, 1.8, 0.5, y, y + 0.5);
      benches++;
    } else { blob(x, y - 0.25, z, 1 + rand() * 0.4, 1.35, [86, 124, 60]); bushes++; }
  }
  log(`street: ${lamps.length} lamps, ${cars} vehicles, ${crates} crate stacks, ${barriers} barriers, ${planters} planters`);
  log(`green: ${trees} trees, ${bushes} bushes, ${benches} benches`);
  return { solids, lamps, roofs, solidNear, counts: { lamps: lamps.length, cars, crates, barriers, planters, trees, bushes, benches, roofs: roofs.length } };
}
