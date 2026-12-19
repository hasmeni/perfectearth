// Procedural textures for landmarks and facade / roof details (painted at N64 resolution, CI4, like
// facadetex.js), registered with texlib.js under stable names (an art manifest entry of the same name wins):
//   lm/belfry        church tower belfry storey: lancet opening with louvres, one bay x 6 m
//   lm/belfry_round  baroque / romanesque belfry: round-arched opening with louvres
//   lm/spire         gothic openwork stone spire: courses with small trefoil openings
//   lm/tracery       gothic gallery parapet (pierced quatrefoils)
//   lm/arena         Roman amphitheatre storey: arch between half-columns (travertine), one bay x one storey
//   lm/arena_attic   the attic storey: pilasters, small square windows
//   lm/deco_crown    art-deco setback crown: vertical piers with chevrons
//   lm/water_tower   wooden staves (NYC water tanks)
//   d/firewall_plaster, d/firewall_brick   blank party walls
//   d/dormer         a dormer front (window in a frame)
//   d/chimney        brick chimney
//   d/awning_*       striped shop awning cloth (one stripe repeat)
//   d/balcony_rail   wrought-iron railing (alpha cut-out)
//   d/sign_*         shop signs (no brand names: generic words / pictograms)
import { Pix, paint } from './facadetex.js';
import { registerPlaceholder } from './texlib.js';

const { opening, ledge, ashlar, bricks, K, MIXc } = paint;
const STONE = [158, 142, 120];
const entry = (w, h, meters, extra = {}) => ({ file: null, n64: { format: 'ci4', w, h }, wrap: 'repeat', meters, tint: false, alpha: false, placeholder: true, ...extra });
const reg = (name, e, fn) => registerPlaceholder(name, e, () => fn().done());

// a pointed (lancet) or round arch mask: inside when below the arch curve
function archInside(x, y, x0, x1, ySpring, pointed) {
  const cx = (x0 + x1) / 2, half = (x1 - x0) / 2;
  if (x < x0 || x >= x1) return false;
  if (y >= ySpring) return true;
  if (pointed) {
    // two circles of radius 2*half centred on the opposite springing points
    const r = half * 1.6;
    return Math.hypot(x + 0.5 - (x1 - r), y - ySpring) < r && Math.hypot(x + 0.5 - (x0 + r), y - ySpring) < r;
  }
  return Math.hypot(x + 0.5 - cx, (y - ySpring)) < half;
}

function louvres(p, x0, y0, x1, y1, ySpring, pointed) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (!archInside(x, y, x0, x1, ySpring, pointed)) continue;
    const r = (y - y0) % 4;
    p.set(x, y, r === 0 ? [58, 50, 44] : r === 1 ? [30, 26, 24] : [18, 16, 16]);
  }
}
function archFrame(p, x0, y0, x1, ySpring, pointed, c) {
  // a moulding just outside the opening
  for (let y = y0 - 3; y < 64; y++) for (let x = x0 - 3; x < x1 + 3; x++) {
    if (archInside(x, y, x0 - 2, x1 + 2, ySpring, pointed) && !archInside(x, y, x0, x1, ySpring, pointed)) p.set(x, y, x < (x0 + x1) / 2 ? K(c, 1.12) : K(c, 0.86));
  }
}

reg('lm/belfry', entry(64, 64, [3.2, 6.0]), () => {
  const p = new Pix(64, 64, 501);
  ashlar(p, STONE, { course: 6, len: 18 }); p.blotch(10, 16).noise(5);
  archFrame(p, 18, 6, 46, 24, true, STONE);
  louvres(p, 18, 6, 46, 58, 24, true);
  p.rect(31, 10, 33, 58, K(STONE, 0.9)); // the mullion
  ledge(p, 12, 52, 58, K(STONE, 1.1), STONE, 3);
  return p;
});
reg('lm/belfry_round', entry(64, 64, [3.2, 5.0]), () => {
  const p = new Pix(64, 64, 502);
  ashlar(p, [206, 196, 176], { course: 8, len: 64, joint: 0.9 }); p.blotch(6, 16).noise(3);
  archFrame(p, 20, 10, 44, 24, false, [214, 204, 186]);
  louvres(p, 20, 10, 44, 56, 24, false);
  ledge(p, 14, 50, 56, [224, 216, 200], [206, 196, 176], 3);
  ledge(p, 0, 64, 2, [224, 216, 200], [206, 196, 176], 2);
  return p;
});
reg('lm/spire', entry(64, 64, [2.4, 2.4]), () => {
  const p = new Pix(64, 64, 503);
  ashlar(p, K(STONE, 1.02), { course: 8, len: 16, joint: 0.72 }); p.blotch(12, 16).noise(6);
  // staggered small trefoil openings (openwork)
  for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) {
    const cx = 16 + i * 32 + (j % 2) * 16, cy = 8 + j * 16;
    for (let y = -5; y <= 5; y++) for (let x = -4; x <= 4; x++) {
      const lobe = Math.hypot(x, y + 2) < 3 || Math.hypot(x - 2.2, y + 0.5) < 2.6 || Math.hypot(x + 2.2, y + 0.5) < 2.6 || (Math.abs(x) < 2 && y >= 0 && y < 5);
      if (lobe) p.setw(cx + x, cy + y, y < 0 ? [26, 24, 24] : [42, 38, 36]);
    }
  }
  return p;
});
reg('lm/tracery', entry(64, 16, [2.0, 1.2]), () => {
  const p = new Pix(64, 16, 504);
  p.fill(K(STONE, 1.05)).noise(5);
  for (let i = 0; i < 4; i++) {
    const cx = 8 + i * 16, cy = 8;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dx = x - 8 + 0.5, dy = y - 8 + 0.5;
      const q = Math.hypot(dx - 2.5, dy) < 2.8 || Math.hypot(dx + 2.5, dy) < 2.8 || Math.hypot(dx, dy - 2.5) < 2.8 || Math.hypot(dx, dy + 2.5) < 2.8;
      if (q && Math.hypot(dx, dy) < 5.5) p.set(cx - 8 + x, cy - 8 + y, [34, 30, 30]);
    }
  }
  p.hline(0, 64, 0, K(STONE, 1.2)); p.hline(0, 64, 15, K(STONE, 0.7));
  return p;
});
const TRAV = [212, 196, 164];
reg('lm/arena', entry(64, 64, [6.2, 10.5]), () => {
  const p = new Pix(64, 64, 505);
  ashlar(p, TRAV, { course: 6, len: 26, joint: 0.82 }); p.blotch(16, 16).noise(9);
  // the arch opening (deep shadow, a glimpse of the vault)
  for (let y = 14; y < 58; y++) for (let x = 14; x < 50; x++) {
    if (!archInside(x, y, 14, 50, 32, false)) continue;
    const t = (y - 14) / 44;
    p.set(x, y, MIXc([30, 26, 24], [70, 60, 50], Math.max(0, t - 0.5) * 1.4));
  }
  // voussoirs
  for (let a = 0; a < 15; a++) {
    const th = Math.PI * (a / 14);
    for (let r = 18; r < 22; r++) p.set(32 - Math.cos(th) * r, 32 - Math.sin(th) * r, a % 2 ? K(TRAV, 1.08) : K(TRAV, 0.9));
  }
  // half-columns between the arches (at the tile edges) + entablature
  for (let y = 10; y < 58; y++) { for (let x = 0; x < 6; x++) p.set(x, y, K(TRAV, 0.84 + x * 0.05)); for (let x = 58; x < 64; x++) p.set(x, y, K(TRAV, 1.1 - (x - 58) * 0.05)); }
  ledge(p, 0, 64, 4, K(TRAV, 1.1), TRAV, 4);
  ledge(p, 0, 64, 58, K(TRAV, 1.06), TRAV, 3);
  return p;
});
reg('lm/arena_attic', entry(64, 64, [6.2, 10.5]), () => {
  const p = new Pix(64, 64, 506);
  ashlar(p, TRAV, { course: 6, len: 30, joint: 0.84 }); p.blotch(16, 16).noise(9);
  for (let y = 6; y < 60; y++) { for (let x = 0; x < 5; x++) p.set(x, y, K(TRAV, 0.88 + x * 0.04)); for (let x = 59; x < 64; x++) p.set(x, y, K(TRAV, 1.08 - (x - 59) * 0.04)); }
  p.rect(26, 26, 38, 38, [36, 30, 28]); p.hline(26, 38, 26, [20, 18, 18]);
  ledge(p, 0, 64, 2, K(TRAV, 1.1), TRAV, 3);
  for (let x = 6; x < 58; x += 13) p.rect(x, 4, x + 3, 7, K(TRAV, 0.8)); // corbels
  return p;
});
reg('lm/deco_crown', entry(64, 64, [3.0, 4.0]), () => {
  const W = [222, 210, 186];
  const p = new Pix(64, 64, 507);
  p.fill(W).blotch(8, 16).noise(4);
  for (let x = 0; x < 64; x += 16) { p.rect(x, 0, x + 4, 64, K(W, 1.08)); p.vline(x + 4, 0, 64, K(W, 0.7)); }
  for (let x = 4; x < 64; x += 16) {
    p.rect(x + 1, 8, x + 11, 56, [40, 46, 56]);
    for (let k = 0; k < 6; k++) { const y = 14 + k * 7; for (let d = 0; d < 5; d++) { p.set(x + 1 + d, y + d, [176, 150, 96]); p.set(x + 10 - d, y + d, [176, 150, 96]); } }
  }
  ledge(p, 0, 64, 0, K(W, 1.1), W, 3); ledge(p, 0, 64, 58, K(W, 1.05), W, 3);
  return p;
});
reg('lm/water_tower', entry(32, 32, [1.0, 1.6]), () => {
  const p = new Pix(32, 32, 508);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) p.set(x, y, K([128, 96, 70], (x % 4 === 0 ? 0.72 : 1) * (1 + (((x >> 2) * 37) % 9 - 4) * 0.025)));
  for (const y of [5, 17, 28]) { p.hline(0, 32, y, [60, 58, 58]); p.hline(0, 32, y + 1, [90, 88, 86]); }
  p.blotch(14, 16);
  return p;
});
reg('d/firewall_plaster', entry(64, 64, [4.0, 4.0]), () => {
  const p = new Pix(64, 64, 509);
  p.fill([206, 200, 188]).blotch(18, 16).blotch(10, 8).noise(6);
  // patches of old plaster and a faint stain line
  for (let k = 0; k < 6; k++) { const x = (k * 23) % 64, y = (k * 41) % 64; p.shade(x, y, x + 9, y + 5, 0.93); }
  return p;
});
reg('d/firewall_brick', entry(64, 64, [3.0, 3.0]), () => {
  const p = new Pix(64, 64, 510);
  bricks(p, [148, 76, 56], { course: 4, len: 12, mortar: [132, 118, 104], vary: 0.18 }); p.blotch(12, 16);
  return p;
});
reg('d/dormer', entry(32, 32, [1.6, 1.6]), () => {
  const W = [226, 220, 206];
  const p = new Pix(32, 32, 511);
  p.fill(W).noise(4);
  opening(p, 8, 6, 24, 30, { frame: [236, 232, 222], bars: 'cross', wall: W });
  return p;
});
reg('d/chimney', entry(32, 32, [1.0, 1.0]), () => {
  const p = new Pix(32, 32, 512);
  bricks(p, [150, 82, 62], { course: 4, len: 8, mortar: [140, 126, 112], vary: 0.2 });
  return p;
});
reg('d/chimney_plaster', entry(32, 32, [1.0, 1.0]), () => {
  const p = new Pix(32, 32, 513);
  p.fill([200, 192, 178]).blotch(14, 8).noise(6);
  p.rect(0, 0, 32, 3, [130, 124, 118]);
  return p;
});
const AWN = { red: [176, 46, 40], green: [44, 110, 66], blue: [40, 70, 130], amber: [196, 140, 44], bordeaux: [120, 30, 44], teal: [36, 120, 118] };
for (const [k, c] of Object.entries(AWN)) {
  reg(`d/awning_${k}`, entry(32, 32, [1.0, 1.4]), () => {
    const p = new Pix(32, 32, 520 + k.length);
    const stripes = k === 'bordeaux' || k === 'teal' || k === 'green';
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      let col = stripes && (x >> 3) & 1 ? [236, 230, 214] : c;
      col = K(col, 0.9 + 0.12 * (y / 32));
      if (y >= 26) col = K(col, (x % 8) < 4 ? 0.92 : 0.7); // the valance
      p.set(x, y, col);
    }
    return p;
  });
}
// wrought-iron railing: alpha cut-out (1 m long, 1 m high)
reg('d/balcony_rail', entry(32, 32, [1.0, 1.0], { alpha: true, n64: { format: 'ci4', w: 32, h: 32 } }), () => {
  const p = new Pix(32, 32, 530);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) p.set(x, y, [0, 0, 0], 0);
  const iron = [36, 36, 40], hi = [70, 70, 76];
  for (let x = 0; x < 32; x++) { p.set(x, 0, hi); p.set(x, 1, iron); p.set(x, 2, iron); p.set(x, 30, iron); p.set(x, 31, iron); }
  for (let x = 0; x < 32; x += 4) for (let y = 3; y < 30; y++) p.set(x, y, iron);
  // scrolls
  for (let k = 0; k < 2; k++) {
    const cx = 8 + k * 16, cy = 16;
    for (let a = 0; a < 40; a++) { const t = a / 40 * Math.PI * 2; p.set(cx + Math.cos(t) * 6, cy + Math.sin(t) * 9, iron); }
    for (let a = 0; a < 24; a++) { const t = a / 24 * Math.PI * 2; p.set(cx + Math.cos(t) * 3, cy + Math.sin(t) * 4, iron); }
  }
  return p;
});
// shop signs: a coloured board with light "lettering" blocks (no real words or brands)
const SIGNS = { cafe: [[40, 34, 30], [226, 196, 120]], bakery: [[120, 60, 40], [246, 226, 180]], green: [[30, 80, 52], [230, 230, 210]], blue: [[30, 50, 96], [236, 236, 236]], red: [[150, 30, 34], [250, 236, 210]], black: [[24, 24, 26], [214, 186, 110]] };
for (const [k, [bg, fg]] of Object.entries(SIGNS)) {
  reg(`d/sign_${k}`, entry(64, 16, [3.0, 0.75]), () => {
    const p = new Pix(64, 16, 540 + k.length * 3);
    p.fill(bg).noise(4);
    p.hline(0, 64, 0, K(bg, 1.4)); p.hline(0, 64, 15, K(bg, 0.5));
    // "letters": a seeded row of glyph-like blocks
    let x = 10; let s = k.length * 7 + 3;
    while (x < 54) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const w = 2 + (s % 3);
      const kind = (s >> 4) % 4;
      for (let y = 5; y < 11; y++) for (let xx = 0; xx < w; xx++) {
        const edge = xx === 0 || xx === w - 1 || y === 5 || y === 10 || (kind === 1 && y === 8) || (kind === 2 && xx === 1);
        if (edge) p.set(x + xx, y, fg);
      }
      x += w + 1 + ((s >> 8) % 3 === 0 ? 2 : 0);
    }
    return p;
  });
}
// a flat roof's skylight (glass in a frame) and a roof terrace deck
reg('d/skylight', entry(32, 32, [2.0, 2.0]), () => {
  const p = new Pix(32, 32, 550);
  p.fill([180, 184, 186]);
  for (let y = 3; y < 29; y++) for (let x = 3; x < 29; x++) p.set(x, y, (x % 9 === 2 || y % 13 === 2) ? [190, 194, 196] : MIXc([150, 176, 196], [60, 76, 92], y / 32));
  return p;
});
reg('d/deck', entry(32, 32, [2.0, 2.0]), () => {
  const p = new Pix(32, 32, 551);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) p.set(x, y, K([150, 110, 76], (x % 4 === 3 ? 0.66 : 1) * (1 + ((((x >> 2) * 13 + (y >> 4) * 7) % 9) - 4) * 0.03)));
  return p;
});
reg('d/metal', entry(32, 32, [1.5, 1.5]), () => {
  const p = new Pix(32, 32, 552);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) p.set(x, y, K([170, 174, 176], x % 8 === 0 ? 0.7 : x % 8 === 1 ? 1.1 : 1));
  p.blotch(10, 8);
  return p;
});
// glazed tile roofs (a cathedral's zigzag pattern when the photo is not sharp enough)
reg('lm/roof_glazed', entry(64, 64, [4.0, 4.0]), () => {
  const p = new Pix(64, 64, 553);
  const cols = [[196, 160, 60], [40, 96, 70], [44, 40, 40], [214, 206, 184]];
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const band = Math.floor((y + Math.abs(((x % 32) - 16))) / 8) % 4;
    const k = (y % 4 === 3 ? 0.7 : 1) * ((x + (Math.floor(y / 4) % 2) * 2) % 4 === 0 ? 0.82 : 1);
    p.set(x, y, K(cols[band], k));
  }
  return p;
});
export const AWNINGS = Object.keys(AWN).map((k) => `d/awning_${k}`);
export const SIGN_NAMES = Object.keys(SIGNS).map((k) => `d/sign_${k}`);
