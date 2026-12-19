// Procedural placeholder textures for the building library (facades, roofs), painted directly at N64
// resolution (64 x 64 CI4: crisp texels, 16 colours, 2 KB each). Used under the manifest's names until
// the art library (web/assets/textures/manifest.json, docs/LOOK.md) provides the real ones.
//
// Conventions: a facade "upper" texture is one window bay wide and one storey tall (t = 0 at the top of
// the storey, the floor line at the bottom); "ground" textures are one bay x the ground storey. Light
// comes from the top left (recesses shaded at their top / left, ledges lit on top with a shadow below).
// Facade painters take the wall colour as a parameter: the compiler asks for "<name>#rrggbb" to get the
// same design in another colour (white trims stay white), see texlib.js.

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export class Pix {
  constructor(w, h, seed = 1) { this.w = w; this.h = h; this.d = new Float32Array(w * h * 4); this.r = rng(seed); }
  set(x, y, c, a = 255) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = a;
  }
  // wrapping in x (facade bays tile horizontally)
  setw(x, y, c) { this.set(((Math.round(x) % this.w) + this.w) % this.w, y, c); }
  get(x, y) { x = ((x % this.w) + this.w) % this.w; y = Math.max(0, Math.min(this.h - 1, y)); const i = (y * this.w + x) * 4; return [this.d[i], this.d[i + 1], this.d[i + 2]]; }
  fill(c) { for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.set(x, y, c); return this; }
  rect(x0, y0, x1, y1, c) { for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) this.set(x, y, typeof c === 'function' ? c(x, y) : c); return this; }
  shade(x0, y0, x1, y1, k) {
    for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) {
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
      const i = (y * this.w + x) * 4; for (let c = 0; c < 3; c++) this.d[i + c] *= k;
    }
    return this;
  }
  noise(amt, x0 = 0, y0 = 0, x1 = this.w, y1 = this.h) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const n = (this.r() - 0.5) * amt; const i = (y * this.w + x) * 4; for (let c = 0; c < 3; c++) this.d[i + c] += n; }
    return this;
  }
  // tileable low-frequency variation
  blotch(amt, cell = 16) {
    const gw = Math.ceil(this.w / cell), gh = Math.ceil(this.h / cell);
    const g = []; for (let i = 0; i < gw * gh; i++) g.push((this.r() - 0.5) * amt);
    const at = (i, j) => g[(((j % gh) + gh) % gh) * gw + (((i % gw) + gw) % gw)];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const fx = x / cell, fy = y / cell, i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
      const v = (at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - ty) + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * ty;
      const k = (y * this.w + x) * 4; for (let c = 0; c < 3; c++) this.d[k + c] += v;
    }
    return this;
  }
  hline(x0, x1, y, c) { for (let x = Math.round(x0); x < Math.round(x1); x++) this.set(x, y, c); return this; }
  vline(x, y0, y1, c) { for (let y = Math.round(y0); y < Math.round(y1); y++) this.set(x, y, c); return this; }
  done(fmt = 'ci4') {
    const n = this.w * this.h;
    const rgb = new Float32Array(n * 3), alpha = new Uint8Array(n);
    for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.max(0, Math.min(255, this.d[i * 4 + c])); alpha[i] = this.d[i * 4 + 3] >= 128 ? 255 : 0; }
    return { w: this.w, h: this.h, rgb, alpha, fmt };
  }
}

const K = (c, k) => c.map((v) => v * k);
const MIXc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const WHITE = [246, 243, 234];

// ---- components ----------------------------------------------------------------------------------

// a window opening: recess shadow, glass with a sky reflection, frame, glazing bars
function opening(p, x0, y0, x1, y1, o = {}) {
  const frame = o.frame || WHITE;
  const top = o.glassTop || [150, 172, 192], bot = o.glassBot || [34, 42, 56];
  const bars = o.bars ?? 'cross';
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const t = (y - y0) / Math.max(1, y1 - y0 - 1);
    let c = MIXc(top, bot, Math.min(1, Math.pow(t, 0.7) * 1.1));
    // a diagonal sky reflection
    const d = (x - x0) * 0.8 + (y - y0) * 0.5;
    if (d % 22 < 4) c = MIXc(c, top, 0.6);
    p.set(x, y, c);
  }
  if (o.curtain) p.rect(x0 + 2, y0 + 2, x1 - 2, y0 + Math.round((y1 - y0) * 0.22), o.curtain);
  const fw = o.frameW ?? 2;
  if (fw > 0) {
    p.rect(x0, y0, x1, y0 + fw, frame); p.rect(x0, y1 - fw, x1, y1, frame);
    p.rect(x0, y0, x0 + fw, y1, frame); p.rect(x1 - fw, y0, x1, y1, frame);
  }
  const mx = Math.round((x0 + x1) / 2);
  if (bars === 'cross' || bars === 'vertical' || bars === 'french') p.rect(mx - 1, y0, mx + 1, y1, frame);
  if (bars === 'cross') p.rect(x0, y0 + Math.round((y1 - y0) * 0.3), x1, y0 + Math.round((y1 - y0) * 0.3) + 2, frame);
  if (bars === 'french') for (let k = 1; k < 4; k++) p.hline(x0, x1, y0 + Math.round(((y1 - y0) * k) / 4), frame);
  if (bars === 'grid') { for (let x = x0 + 8; x < x1 - 2; x += 8) p.vline(x, y0, y1, frame); for (let y = y0 + 8; y < y1 - 2; y += 8) p.hline(x0, x1, y, frame); }
  // the reveal: the wall's thickness, in shadow at the top and left
  if (o.wall && o.reveal !== false) {
    p.rect(x0 - 2, y0 - 2, x1 + 2, y0, K(o.wall, 0.58));
    p.rect(x0 - 2, y0, x0, y1, K(o.wall, 0.7));
  }
}
// a ledge (sill / cornice line): lit top, shadow below
function ledge(p, x0, x1, y, c, wall, h = 2) {
  p.rect(x0, y, x1, y + h, c); p.hline(x0, x1, y, K(c, 1.06));
  if (wall) p.rect(x0 + 1, y + h, x1 + 1, y + h + 2, K(wall, 0.66));
}
function surround(p, x0, y0, x1, y1, c, w = 3) {
  p.rect(x0 - w, y0 - w, x1 + w, y0, c); p.rect(x0 - w, y0, x0, y1, c); p.rect(x1, y0, x1 + w, y1, c);
  p.vline(x1 + w, y0 - w + 1, y1 + 1, K(c, 0.72)); // its shadow edge
}
function pediment(p, cx, half, yb, h, c, wall) {
  for (let k = 0; k < h; k++) { const hw = half * (1 - k / h); p.hline(cx - hw, cx + hw, yb - k, k === h - 1 ? K(c, 1.04) : c); }
  p.hline(cx - half, cx + half, yb + 1, K(wall, 0.62)); p.hline(cx - half, cx + half, yb + 2, K(wall, 0.8));
}
function segmentHood(p, cx, half, yb, h, c, wall) {
  for (let x = Math.round(cx - half); x < cx + half; x++) {
    const u = (x + 0.5 - cx) / half, yy = Math.round(yb - h * Math.sqrt(Math.max(0, 1 - u * u)));
    for (let y = yy; y <= yb; y++) p.set(x, y, y === yy ? K(c, 1.05) : c);
    p.set(x, yb + 1, K(wall, 0.62));
  }
}
function rail(p, x0, x1, y0, y1, c = [38, 38, 42]) {
  p.hline(x0, x1, y0, c); p.hline(x0, x1, y0 + 1, c); p.hline(x0, x1, y1 - 1, c);
  for (let x = x0; x < x1; x += 3) p.vline(x, y0, y1, c);
}
function shutters(p, x0, y0, x1, y1, c) {
  const sw = Math.round((x1 - x0) / 2);
  for (const [a, b] of [[x0 - sw, x0], [x1, x1 + sw]]) {
    p.rect(a, y0, b, y1, c);
    for (let y = y0 + 2; y < y1 - 1; y += 3) p.hline(a + 1, b - 1, y, K(c, 0.7));
    p.vline(b - 1, y0, y1, K(c, 0.6));
  }
}
function wallFill(p, c, rough = 1) { p.fill(c).blotch(10 * rough, 16).noise(5 * rough); return p; }
function bricks(p, base, { course = 4, len = 12, mortar = [150, 138, 124], vary = 0.16 } = {}) {
  for (let y = 0; y < p.h; y++) {
    const row = Math.floor(y / course), off = (row % 2) * (len / 2);
    for (let x = 0; x < p.w; x++) {
      if (y % course === course - 1 || ((x + off) % len) === 0) { p.set(x, y, mortar); continue; }
      const bi = Math.floor((x + off) / len) + row * 31;
      const k = 1 + ((((bi * 2654435761) >>> 0) % 1000) / 1000 - 0.5) * vary * 2;
      p.set(x, y, K(base, k * (y % course === 0 ? 1.06 : 1)));
    }
  }
}
function ashlar(p, base, { course = 10, len = 22, joint = 0.78 } = {}) {
  for (let y = 0; y < p.h; y++) {
    const row = Math.floor(y / course), off = (row % 2) * Math.round(len / 2);
    for (let x = 0; x < p.w; x++) {
      const bi = Math.floor((x + off) / len) + row * 17;
      const k = 1 + ((((bi * 2654435761) >>> 0) % 1000) / 1000 - 0.5) * 0.1;
      let c = K(base, k);
      if (y % course === course - 1 || (x + off) % len === 0) c = K(base, joint);
      else if (y % course === 0) c = K(base, k * 1.05);
      p.set(x, y, c);
    }
  }
}
function rustic(p, base, { course = 8 } = {}) {
  // banded rustication: deep horizontal grooves
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const r = y % course;
    p.set(x, y, r === course - 1 ? K(base, 0.6) : r === course - 2 ? K(base, 0.84) : r === 0 ? K(base, 1.06) : base);
  }
}
// a shop front: dark glass with a reflection, a fascia (sign band) and a door
function shopfront(p, x0, y0, x1, y1, o = {}) {
  const fascia = o.fascia || [92, 38, 34];
  p.rect(x0, y0, x1, y0 + 6, fascia); p.hline(x0, x1, y0, K(fascia, 1.25)); p.hline(x0, x1, y0 + 6, K(fascia, 0.5));
  opening(p, x0, y0 + 7, x1, y1, { frame: o.frame || [60, 56, 52], glassTop: o.glassTop || [170, 180, 186], glassBot: o.glassBot || [52, 58, 64], bars: o.bars || 'vertical', wall: o.wall });
  if (o.awning) {
    for (let y = y0 + 7; y < y0 + 13; y++) for (let x = x0 - 1; x < x1 + 1; x++) p.set(x, y, ((x >> 2) & 1) ? o.awning : K(o.awning, 0.55 + 0.45 * 1.6));
    p.hline(x0 - 1, x1 + 1, y0 + 13, K(o.awning, 0.5));
  }
}

// ---- facades (64 x 64: one bay x one storey) -----------------------------------------------------
const P = {};

// Paris: limestone ashlar, tall French windows with wrought-iron balcony rails
P['facade/haussmann_upper_a'] = (W = [226, 212, 184]) => {
  const p = new Pix(64, 64, 11);
  ashlar(p, W, { course: 9, len: 64, joint: 0.86 }); p.blotch(6, 16).noise(4);
  opening(p, 20, 12, 44, 56, { wall: W, frame: [222, 216, 204], bars: 'french', curtain: [214, 206, 190] });
  ledge(p, 16, 48, 8, K(W, 1.08), W, 3);            // the hood
  p.rect(17, 5, 47, 8, K(W, 1.04));
  rail(p, 18, 47, 47, 56);                            // balcony rail
  ledge(p, 16, 48, 56, K(W, 1.06), W, 2);
  ledge(p, 0, 64, 61, K(W, 1.08), W, 2);              // string course
  return p.done();
};
P['facade/haussmann_upper_b'] = (W = [230, 216, 190]) => {
  const p = new Pix(64, 64, 12);
  ashlar(p, W, { course: 9, len: 64, joint: 0.86 }); p.blotch(6, 16).noise(4);
  opening(p, 21, 14, 43, 54, { wall: W, frame: [222, 216, 204], bars: 'french' });
  surround(p, 21, 14, 43, 54, K(W, 1.07), 3);
  pediment(p, 32, 16, 9, 5, K(W, 1.08), W);
  p.rect(14, 54, 50, 56, [44, 44, 48]); rail(p, 15, 49, 50, 56, [44, 44, 48]);
  return p.done();
};
P['facade/haussmann_ground_a'] = (W = [214, 200, 172]) => {
  const p = new Pix(64, 64, 13);
  rustic(p, W, { course: 8 }); p.noise(4);
  for (let y = 10; y < 60; y++) for (let x = 8; x < 56; x++) {
    if (y >= 22 || Math.hypot(x + 0.5 - 32, (y - 22) * 2) < 24) p.set(x, y, y < 22 ? [96, 110, 122] : MIXc([150, 160, 166], [46, 50, 56], (y - 22) / 38));
  }
  p.rect(8, 34, 56, 36, [70, 64, 58]); p.vline(31, 22, 60, [70, 64, 58]); p.vline(32, 22, 60, [70, 64, 58]);
  p.rect(8, 22, 56, 28, [40, 70, 64]); // dark green sign
  p.rect(0, 60, 64, 64, K(W, 0.75));
  return p.done();
};

// Vienna: smooth stucco in a pastel, white trims: surrounds, pediments, sills, string course
P['facade/vienna_upper_a'] = (W = [236, 214, 160]) => {
  const p = new Pix(64, 64, 21);
  wallFill(p, W, 0.8);
  const T = WHITE;
  opening(p, 22, 16, 42, 52, { wall: W, frame: T, curtain: [232, 228, 218] });
  surround(p, 22, 16, 42, 52, T, 3);
  pediment(p, 32, 15, 10, 6, T, W);
  ledge(p, 17, 47, 52, T, W, 3);
  p.rect(22, 56, 42, 60, K(W, 1.06)); // apron panel
  ledge(p, 0, 64, 61, T, null, 3);
  return p.done();
};
P['facade/vienna_upper_b'] = (W = [226, 200, 186]) => {
  const p = new Pix(64, 64, 22);
  wallFill(p, W, 0.8);
  const T = WHITE;
  opening(p, 22, 15, 42, 51, { wall: W, frame: T });
  surround(p, 22, 15, 42, 51, T, 2);
  segmentHood(p, 32, 14, 10, 4, T, W);
  ledge(p, 18, 46, 51, T, W, 3);
  for (let k = 0; k < 3; k++) p.rect(24 + k * 6, 56, 28 + k * 6, 59, K(T, 0.94)); // balusters
  // pilasters at the bay edges
  p.rect(0, 0, 4, 64, K(W, 1.05)); p.rect(60, 0, 64, 64, K(W, 1.05)); p.vline(4, 0, 64, K(W, 0.8));
  ledge(p, 0, 64, 61, T, null, 3);
  return p.done();
};
P['facade/vienna_ground_a'] = (W = [222, 206, 170]) => {
  const p = new Pix(64, 64, 23);
  rustic(p, MIXc(W, [226, 222, 214], 0.5), { course: 7 });
  shopfront(p, 8, 10, 56, 60, { wall: W, fascia: [70, 30, 28], frame: [52, 44, 38], awning: [150, 40, 36] });
  p.rect(0, 60, 64, 64, [140, 136, 128]);
  return p.done();
};

// Rome: rough plaster in ochre / terracotta, green shutters, travertine frames
P['facade/mediterranean_upper_a'] = (W = [214, 150, 88]) => {
  const p = new Pix(64, 64, 31);
  wallFill(p, W, 2.2);
  const T = [232, 220, 196];
  opening(p, 24, 16, 40, 52, { wall: W, frame: T, bars: 'vertical' });
  shutters(p, 24, 16, 40, 52, [62, 96, 66]);
  ledge(p, 14, 50, 52, T, W, 3);
  p.rect(14, 12, 50, 16, T);
  return p.done();
};
P['facade/mediterranean_upper_b'] = (W = [200, 120, 80]) => {
  const p = new Pix(64, 64, 32);
  wallFill(p, W, 2.2);
  const T = [236, 226, 206];
  opening(p, 23, 17, 41, 51, { wall: W, frame: T });
  surround(p, 23, 17, 41, 51, T, 4);
  ledge(p, 17, 47, 51, T, W, 3);
  p.rect(18, 8, 46, 12, T); p.hline(18, 46, 12, K(W, 0.6));
  return p.done();
};
P['facade/mediterranean_ground_a'] = (W = [204, 146, 88]) => {
  const p = new Pix(64, 64, 33);
  wallFill(p, W, 2);
  for (let y = 14; y < 62; y++) for (let x = 16; x < 48; x++) {
    if (y >= 28 || Math.hypot(x + 0.5 - 32, (y - 28) * 1.1) < 16) p.set(x, y, K([82, 56, 38], (x % 6 === 0 ? 0.8 : 1)));
  }
  for (let x = 15; x < 49; x++) { const u = (x + 0.5 - 32) / 17; const yy = Math.round(28 - 15 * Math.sqrt(Math.max(0, 1 - u * u))); p.set(x, yy - 1, [230, 220, 200]); p.set(x, yy - 2, [230, 220, 200]); }
  p.rect(0, 58, 64, 64, [176, 168, 154]);
  return p.done();
};

// Hamburg / North Germany: red brick, segmental arched windows, white frames
P['facade/brick_warehouse_upper_a'] = (W = [150, 64, 46]) => {
  const p = new Pix(64, 64, 41);
  bricks(p, W, { course: 4, len: 12, mortar: K(W, 0.62).map((v, i) => v + [40, 34, 30][i]) });
  for (let y = 10; y < 54; y++) for (let x = 20; x < 44; x++) if (y >= 18 || Math.hypot(x + 0.5 - 32, (y - 20) * 1.6) < 13) p.set(x, y, [40, 52, 54]);
  segmentHood(p, 32, 14, 14, 6, K(W, 0.8), W);
  opening(p, 22, 18, 42, 53, { frame: [230, 228, 214], glassTop: [120, 140, 146], glassBot: [26, 36, 38], bars: 'grid', reveal: false });
  ledge(p, 18, 46, 53, [196, 186, 168], W, 3);
  p.rect(0, 0, 3, 64, K(W, 0.86)); // a lesene
  return p.done();
};
P['facade/brick_warehouse_ground_a'] = (W = [140, 60, 44]) => {
  const p = new Pix(64, 64, 42);
  bricks(p, W, { course: 4, len: 12, mortar: K(W, 0.62).map((v, i) => v + [40, 34, 30][i]) });
  for (let y = 12; y < 64; y++) for (let x = 12; x < 52; x++) if (y >= 26 || Math.hypot(x + 0.5 - 32, (y - 26) * 1.3) < 20) p.set(x, y, K([62, 76, 70], (x % 5) ? 1 : 0.8));
  opening(p, 16, 26, 48, 60, { frame: [210, 206, 194], glassTop: [130, 146, 150], glassBot: [30, 40, 42], bars: 'grid', reveal: false });
  p.rect(0, 58, 64, 64, [100, 96, 92]);
  return p.done();
};

// Manhattan brownstone: chocolate sandstone, heavy lintels, stoop-level door
P['facade/brownstone_upper_a'] = (W = [122, 82, 62]) => {
  const p = new Pix(64, 64, 51);
  wallFill(p, W, 1.4);
  opening(p, 21, 16, 43, 54, { wall: W, frame: [226, 220, 204], bars: 'vertical' });
  p.rect(17, 9, 47, 15, K(W, 1.22)); p.hline(17, 47, 9, K(W, 1.35)); p.hline(17, 47, 15, K(W, 0.55));
  ledge(p, 18, 46, 54, K(W, 1.25), W, 3);
  return p.done();
};
P['facade/brownstone_ground_a'] = (W = [114, 78, 58]) => {
  const p = new Pix(64, 64, 52);
  rustic(p, W, { course: 8 });
  opening(p, 18, 14, 46, 60, { wall: W, frame: [70, 48, 36], glassTop: [120, 108, 96], glassBot: [36, 28, 24], bars: 'none' });
  p.rect(14, 8, 50, 14, K(W, 1.25)); p.hline(14, 50, 14, K(W, 0.5));
  return p.done();
};

// art-deco stone (Rockefeller Center): vertical limestone piers, recessed windows, dark spandrels
P['facade/artdeco_stone_upper_a'] = (W = [214, 202, 178]) => {
  const p = new Pix(64, 64, 61);
  wallFill(p, W, 0.6);
  p.rect(0, 0, 9, 64, K(W, 1.06)); p.vline(9, 0, 64, K(W, 0.66)); p.vline(10, 0, 64, K(W, 0.82));
  p.rect(56, 0, 64, 64, K(W, 1.06)); p.vline(55, 0, 64, K(W, 1.12));
  opening(p, 14, 4, 52, 44, { wall: W, frame: [82, 80, 76], glassTop: [150, 168, 184], glassBot: [40, 50, 64], bars: 'vertical' });
  p.rect(14, 46, 52, 60, [88, 82, 72]); // spandrel
  for (let x = 16; x < 52; x += 6) { p.vline(x, 48, 58, [118, 108, 90]); p.vline(x + 1, 48, 58, [60, 56, 50]); }
  return p.done();
};
P['facade/artdeco_stone_ground_a'] = (W = [200, 190, 166]) => {
  const p = new Pix(64, 64, 62);
  wallFill(p, W, 0.5);
  opening(p, 6, 14, 58, 62, { wall: W, frame: [128, 106, 62], glassTop: [168, 176, 182], glassBot: [40, 44, 50], bars: 'vertical' });
  p.rect(4, 4, 60, 12, [140, 116, 66]); p.hline(4, 60, 4, [190, 162, 98]); p.hline(4, 60, 12, [70, 58, 34]);
  return p.done();
};

// glass towers: curtain walls
P['facade/glass_tower_upper_a'] = (W = [92, 124, 152]) => {
  const p = new Pix(64, 64, 71);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const t = y / 63, ref = ((x * 0.7 + y) % 40) < 9 ? 1.2 : 1;
    p.set(x, y, K(MIXc(K(W, 1.35), K(W, 0.75), t), ref));
  }
  for (const x of [0, 31, 32]) p.vline(x, 0, 64, [186, 192, 198]);
  p.rect(0, 0, 64, 3, [176, 184, 192]); p.rect(0, 52, 64, 56, K(W, 0.6));
  return p.done();
};
P['facade/glass_tower_upper_b'] = (W = [76, 128, 128]) => {
  const p = new Pix(64, 64, 72);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const t = y / 63, ref = ((x + y * 0.4) % 36) < 7 ? 1.18 : 1;
    p.set(x, y, K(MIXc(K(W, 1.3), K(W, 0.8), t), ref));
  }
  p.rect(0, 46, 64, 64, [200, 204, 206]); p.hline(0, 64, 46, [232, 236, 238]); p.hline(0, 64, 63, [150, 156, 160]);
  for (const x of [0, 16, 32, 48]) p.vline(x, 0, 46, [190, 196, 200]);
  return p.done();
};
P['facade/glass_tower_ground_a'] = (W = [64, 70, 78]) => {
  const p = new Pix(64, 64, 73);
  p.fill(W);
  opening(p, 2, 8, 62, 63, { frame: [158, 164, 170], glassTop: [170, 186, 198], glassBot: [40, 50, 60], bars: 'vertical', reveal: false });
  p.rect(0, 0, 64, 7, [196, 200, 204]);
  return p.done();
};

// modern offices: ribbon windows + concrete / stone spandrels
P['facade/modern_office_upper_a'] = (W = [214, 212, 204]) => {
  const p = new Pix(64, 64, 81);
  wallFill(p, W, 0.5);
  opening(p, 0, 10, 64, 46, { frame: [112, 116, 122], glassTop: [140, 164, 186], glassBot: [44, 56, 72], bars: 'vertical', reveal: false });
  p.vline(0, 10, 46, [150, 154, 160]); p.vline(63, 10, 46, [150, 154, 160]);
  p.hline(0, 64, 46, K(W, 1.08)); p.hline(0, 64, 47, K(W, 0.7)); p.hline(0, 64, 9, K(W, 0.6));
  return p.done();
};
P['facade/modern_office_ground_a'] = (W = [196, 194, 188]) => {
  const p = new Pix(64, 64, 82);
  wallFill(p, W, 0.5);
  opening(p, 2, 6, 62, 63, { frame: [92, 96, 100], glassTop: [160, 176, 190], glassBot: [36, 44, 54], bars: 'vertical', reveal: false });
  return p.done();
};

// post-war concrete residential
P['facade/concrete_residential_upper_a'] = (W = [208, 202, 190]) => {
  const p = new Pix(64, 64, 91);
  wallFill(p, W, 1);
  p.hline(0, 64, 0, K(W, 0.75)); p.vline(0, 0, 64, K(W, 0.8));
  opening(p, 14, 14, 50, 46, { wall: W, frame: [238, 238, 234], bars: 'vertical' });
  ledge(p, 12, 52, 46, [176, 176, 172], W, 2);
  return p.done();
};
P['facade/concrete_residential_ground_a'] = (W = [190, 184, 172]) => {
  const p = new Pix(64, 64, 92);
  wallFill(p, W, 1);
  opening(p, 16, 16, 48, 50, { wall: W, frame: [232, 232, 228] });
  p.rect(0, 58, 64, 64, K(W, 0.78));
  return p.done();
};

// generic plaster (tintable near white)
P['facade/plaster_generic_upper_a'] = (W = [232, 226, 212]) => {
  const p = new Pix(64, 64, 101);
  wallFill(p, W, 1);
  opening(p, 22, 15, 42, 50, { wall: W, frame: WHITE });
  ledge(p, 19, 45, 50, WHITE, W, 3);
  p.rect(20, 11, 44, 13, K(W, 1.06));
  return p.done();
};
P['facade/plaster_generic_upper_b'] = (W = [228, 222, 210]) => {
  const p = new Pix(64, 64, 102);
  wallFill(p, W, 1);
  opening(p, 23, 17, 41, 50, { wall: W, frame: WHITE });
  shutters(p, 23, 17, 41, 50, [96, 110, 96]);
  ledge(p, 13, 51, 50, WHITE, W, 2);
  return p.done();
};
P['facade/plaster_generic_ground_a'] = (W = [222, 216, 204]) => {
  const p = new Pix(64, 64, 103);
  wallFill(p, W, 1);
  shopfront(p, 10, 12, 54, 60, { wall: W, fascia: [56, 70, 92], frame: [70, 70, 74] });
  p.rect(0, 60, 64, 64, [156, 152, 144]);
  return p.done();
};

// alpine: dark larch planks with flower boxes over a white plaster ground floor
P['facade/alpine_chalet_upper_a'] = (W = [124, 80, 50]) => {
  const p = new Pix(64, 64, 111);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, K(W, (y % 8 === 7 ? 0.62 : y % 8 === 0 ? 1.1 : 1) * (1 + Math.sin(x * 0.35 + Math.floor(y / 8) * 2.1) * 0.05)));
  opening(p, 23, 16, 41, 44, { wall: W, frame: [236, 230, 214] });
  shutters(p, 23, 16, 41, 44, [70, 96, 58]);
  p.rect(18, 46, 46, 51, [108, 70, 42]); p.hline(18, 46, 51, K(W, 0.5));
  for (let x = 19; x < 45; x += 3) { p.set(x, 45, [214, 40, 52]); p.set(x + 1, 44, [220, 60, 70]); p.set(x + 1, 45, [62, 120, 46]); }
  return p.done();
};
P['facade/alpine_chalet_ground_a'] = (W = [238, 234, 224]) => {
  const p = new Pix(64, 64, 112);
  wallFill(p, W, 1);
  opening(p, 23, 18, 41, 46, { wall: W, frame: WHITE });
  shutters(p, 23, 18, 41, 46, [70, 96, 58]);
  ledge(p, 19, 45, 46, [200, 196, 186], W, 2);
  p.rect(0, 56, 64, 64, [148, 144, 136]); p.hline(0, 64, 56, [170, 166, 158]);
  return p.done();
};

// churches: ashlar, a tall lancet window with tracery
P['facade/church_stone_upper_a'] = (W = [196, 184, 162]) => {
  const p = new Pix(64, 64, 121);
  ashlar(p, W, { course: 8, len: 20 }); p.blotch(10, 16);
  for (let y = 4; y < 64; y++) for (let x = 22; x < 42; x++) {
    const inside = y >= 16 || (Math.hypot(x + 0.5 - 22, y - 16) < 20 && Math.hypot(x + 0.5 - 42, y - 16) < 20);
    if (inside) p.set(x, y, ((x + y) % 7 === 0) ? [150, 120, 70] : ((x * 3 + y) % 11 === 0) ? [120, 50, 50] : [46 + (y % 9) * 3, 56, 92]);
  }
  p.vline(31, 12, 64, [150, 140, 120]); p.vline(32, 12, 64, [120, 110, 94]);
  for (let y = 26; y < 64; y += 13) p.hline(22, 42, y, [150, 140, 120]);
  return p.done();
};
P['facade/church_stone_ground_a'] = (W = [188, 176, 154]) => {
  const p = new Pix(64, 64, 122);
  ashlar(p, W, { course: 8, len: 20 });
  for (let y = 8; y < 64; y++) for (let x = 14; x < 50; x++) if (y >= 26 || Math.hypot(x + 0.5 - 32, (y - 26) * 1.05) < 18) p.set(x, y, K([84, 58, 40], (y % 6 === 0) ? 0.7 : 1));
  for (let x = 12; x < 52; x++) { const u = (x + 0.5 - 32) / 20; const yy = Math.round(26 - 19 * Math.sqrt(Math.max(0, 1 - u * u))); p.set(x, yy - 1, K(W, 1.1)); p.set(x, yy - 2, K(W, 0.8)); }
  return p.done();
};

// industrial: ribbed cladding, strip windows; roller door
P['facade/industrial_upper_a'] = (W = [186, 190, 186]) => {
  const p = new Pix(64, 64, 131);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, K(W, x % 8 === 0 ? 0.74 : x % 8 === 1 ? 1.08 : 1));
  opening(p, 0, 8, 64, 20, { frame: [140, 144, 142], glassTop: [150, 170, 182], glassBot: [80, 96, 108], bars: 'grid', reveal: false });
  return p.done();
};
P['facade/industrial_ground_a'] = (W = [180, 184, 180]) => {
  const p = new Pix(64, 64, 132);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, K(W, x % 8 === 0 ? 0.76 : 1));
  for (let y = 12; y < 64; y++) for (let x = 8; x < 56; x++) p.set(x, y, K([150, 154, 152], y % 3 ? 1 : 0.8));
  p.rect(8, 10, 56, 12, [80, 82, 82]);
  return p.done();
};

// suburban: clapboard siding, shuttered windows
P['facade/suburban_house_upper_a'] = (W = [232, 228, 214]) => {
  const p = new Pix(64, 64, 141);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, K(W, y % 5 === 4 ? 0.8 : y % 5 === 0 ? 1.04 : 1));
  opening(p, 23, 16, 41, 46, { wall: W, frame: WHITE, reveal: false });
  shutters(p, 23, 16, 41, 46, [64, 76, 92]);
  return p.done();
};
P['facade/suburban_house_ground_a'] = P['facade/suburban_house_upper_a'];

// shared: plinth (rusticated grey granite), cornice moulding (t: top..bottom of the band)
P['facade/plinth_stone'] = (W = [148, 144, 136]) => {
  const p = new Pix(64, 64, 151);
  ashlar(p, W, { course: 16, len: 32, joint: 0.62 });
  p.blotch(10, 16).noise(6);
  return p.done();
};
P['facade/cornice_stone'] = (W = [230, 224, 210]) => {
  const p = new Pix(64, 16, 152);
  const prof = [1.12, 1.16, 0.7, 0.96, 1.06, 0.9, 0.62, 1.1, 1.02, 0.94, 0.86, 0.64, 0.9, 1.0, 0.96, 0.58];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 64; x++) {
    let k = prof[y];
    if (y >= 11 && y <= 13 && x % 6 < 3) k *= 0.66; // dentils
    if (y >= 3 && y <= 5 && x % 16 < 2) k *= 0.8;  // modillions
    p.set(x, y, K(W, k));
  }
  return p.done();
};

// ---- roofs (64 x 64 CI4; t runs down the slope) --------------------------------------------------
const hashI = (i) => ((((i * 2654435761) >>> 0) % 1000) / 1000 - 0.5);
P['roof/terracotta'] = () => {
  const p = new Pix(64, 64, 201);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const row = Math.floor(y / 8), off = (row % 2) * 8;
    const u = ((x + off) % 16) / 16, v = (y % 8) / 8;
    const curve = 0.74 + 0.36 * Math.sin(u * Math.PI);
    const k = curve * (v > 0.8 ? 0.62 : v < 0.12 ? 1.08 : 1) * (1 + hashI(Math.floor((x + off) / 16) + row * 7) * 0.22);
    p.set(x, y, [186 * k, 92 * k, 60 * k]);
  }
  return p.done();
};
P['roof/slate'] = () => {
  const p = new Pix(64, 64, 202);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const row = Math.floor(y / 8), off = (row % 2) * 6;
    const k = (y % 8 === 7 ? 0.62 : y % 8 === 0 ? 1.1 : 1) * ((x + off) % 12 === 0 ? 0.76 : 1) * (1 + hashI(Math.floor((x + off) / 12) + row * 5) * 0.24);
    p.set(x, y, [84 * k, 90 * k, 104 * k]);
  }
  return p.done();
};
P['roof/zinc'] = () => {
  const p = new Pix(64, 64, 203);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, K([146, 156, 166], x % 16 === 0 ? 1.24 : x % 16 === 1 ? 0.74 : 1));
  p.blotch(10, 16);
  return p.done();
};
P['roof/copper'] = () => {
  const p = new Pix(64, 64, 204);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, K([96, 166, 142], x % 16 === 0 ? 1.18 : x % 16 === 1 ? 0.78 : 1));
  p.blotch(26, 16).noise(6);
  return p.done();
};
P['roof/gravel_flat'] = () => {
  const p = new Pix(64, 64, 205);
  p.fill([170, 166, 158]).blotch(16, 16).noise(40);
  return p.done();
};
P['roof/tar_flat'] = () => {
  const p = new Pix(64, 64, 206);
  p.fill([100, 100, 104]).blotch(14, 16).noise(14);
  for (let y = 0; y < 64; y += 21) p.hline(0, 64, y, [80, 80, 84]);
  return p.done();
};
P['roof/wood_shingle'] = () => {
  const p = new Pix(64, 64, 207);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const row = Math.floor(y / 8), off = (row % 2) * 5;
    const k = (y % 8 === 7 ? 0.6 : 1) * ((x + off) % 10 === 0 ? 0.72 : 1) * (1 + hashI(Math.floor((x + off) / 10) + row * 3) * 0.3);
    p.set(x, y, [118 * k, 90 * k, 68 * k]);
  }
  return p.done();
};
P['roof/glass'] = () => {
  const p = new Pix(64, 64, 208);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) p.set(x, y, x % 32 < 2 || y % 32 < 2 ? [186, 190, 194] : [110 + y, 134 + y, 156 + y * 0.5]);
  return p.done();
};

// rooftop details: louvred housings
P['detail/hvac'] = () => {
  const p = new Pix(32, 32, 301);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) p.set(x, y, K([188, 190, 190], y % 4 === 0 ? 0.66 : y % 4 === 1 ? 1.08 : 1));
  p.rect(0, 0, 2, 32, [150, 152, 152]);
  return p.done();
};

export const PLACEHOLDER_PAINTERS = P;

// sizes / repeats of the placeholders (manifest-like entries)
export function placeholderEntry(name) {
  const base = name.split('#')[0];
  if (!P[base]) return null;
  const isRoof = base.startsWith('roof/');
  const meters = base === 'facade/cornice_stone' ? [3.0, 0.6] : base === 'facade/plinth_stone' ? [3.0, 3.0] : isRoof ? [3.2, 3.2] : base === 'detail/hvac' ? [1.5, 1.5] : [3.0, 3.2];
  return { file: null, n64: { format: 'ci4' }, wrap: 'repeat', meters, tint: true, alpha: false, placeholder: true, recolor: base.startsWith('facade/') };
}

// name "facade/x#rrggbb": the design with another wall colour
export function paintPlaceholder(name) {
  const [base, hex] = name.split('#');
  const f = P[base];
  if (!f) return null;
  if (hex && /^[0-9a-f]{6}$/i.test(hex)) return f([0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  return f();
}

export const hexColor = (c) => c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

// (the painting helpers, for other texture modules: ltex.js)
export const paint = { opening, ledge, surround, pediment, segmentHood, rail, shutters, wallFill, bricks, ashlar, rustic, shopfront, K, MIXc, WHITE };
