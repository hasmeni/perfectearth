// Procedural wall textures. One picture = one bay (BAY m wide) by one storey (STOREY m high), v = 0 at the top.
// Each is drawn at any size n (32 for the N64 .bin, 128 for the PC .png). Light colours are tinted per building
// through the vertex colour; glass styles are drawn darker so a tint does not wash them out.

const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
const hash = (x, y, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };

function paint(n, fn) {
  const px = new Uint8Array(n * n * 3);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const c = fn((x + 0.5) / n, (y + 0.5) / n, hash(x, y) - 0.5, hash(x >> 1, y >> 1, 7) - 0.5);
    px[(y * n + x) * 3] = clamp(c[0]); px[(y * n + x) * 3 + 1] = clamp(c[1]); px[(y * n + x) * 3 + 2] = clamp(c[2]);
  }
  return px;
}
const glass = (u, v, k = 1) => { const g = 0.75 + 0.35 * (1 - v) + 0.12 * Math.sin(u * 9 + v * 4); return [62 * g * k, 80 * g * k, 100 * g * k]; };
const box = (u, v, x0, y0, x1, y1) => u > x0 && u < x1 && v > y0 && v < y1;

export const STYLES = {
  // old-town stone: tall window with frame, sill and lintel
  classic: (n) => paint(n, (u, v, r, r2) => {
    if (box(u, v, 0.27, 0.2, 0.73, 0.8)) return Math.abs(u - 0.5) < 0.025 || Math.abs(v - 0.42) < 0.02 ? [210, 206, 196] : glass(u, v);
    if (box(u, v, 0.21, 0.13, 0.79, 0.2) || box(u, v, 0.21, 0.8, 0.79, 0.86)) return [236, 232, 222];
    if (box(u, v, 0.23, 0.18, 0.77, 0.82)) return [226, 222, 212];
    const band = v > 0.93 ? -14 : 0;
    return [204 + r * 16 + band, 198 + r * 16 + band, 186 + r * 16 + band];
  }),
  // brick terrace: running bond, smaller window
  brick: (n) => paint(n, (u, v, r, r2) => {
    if (box(u, v, 0.3, 0.26, 0.7, 0.76)) return Math.abs(u - 0.5) < 0.03 ? [220, 220, 214] : glass(u, v, 0.9);
    if (box(u, v, 0.26, 0.76, 0.74, 0.82)) return [210, 205, 195];
    const row = Math.floor(v * 12), off = row % 2 ? 0.5 / 6 : 0;
    const mortar = (v * 12) % 1 < 0.14 || ((u + off) * 6) % 1 < 0.06;
    if (mortar) return [190, 184, 172];
    const b = hash(Math.floor((u + off) * 6), row, 3) * 30 - 15;
    return [168 + b + r * 10, 92 + b * 0.6 + r * 6, 72 + b * 0.4 + r * 6];
  }),
  // glass curtain wall: panels and mullions, drawn dark (left untinted)
  glass: (n) => paint(n, (u, v, r) => {
    if ((u % 0.5) < 0.04 || v < 0.05) return [150, 156, 162];
    const g = 0.8 + 0.5 * (1 - v) + 0.2 * ((u * 2) % 1);
    return [70 * g + r * 6, 96 * g + r * 6, 120 * g + r * 6];
  }),
  // office: concrete band under a ribbon of windows
  office: (n) => paint(n, (u, v, r) => {
    if (v > 0.12 && v < 0.66) return (u % 0.25) < 0.03 ? [176, 178, 180] : glass(u, v, 1.05);
    return [200 + r * 14, 200 + r * 14, 196 + r * 14];
  }),
  // plain render, small square windows (housing blocks, sheds)
  plain: (n) => paint(n, (u, v, r, r2) => {
    if (box(u, v, 0.34, 0.3, 0.66, 0.66)) return glass(u, v, 0.95);
    if (box(u, v, 0.31, 0.27, 0.69, 0.7)) return [230, 228, 222];
    return [214 + r * 18 + r2 * 10, 210 + r * 18 + r2 * 10, 200 + r * 18 + r2 * 10];
  }),
  // ground floor: shop window with a fascia and a stall riser
  shop: (n) => paint(n, (u, v, r) => {
    if (v < 0.16) return [64 + r * 10, 58 + r * 10, 52 + r * 10];            // fascia (signboard)
    if (v > 0.88) return [150 + r * 12, 146 + r * 12, 140 + r * 12];         // stall riser
    if (u < 0.06 || u > 0.94) return [180 + r * 10, 176 + r * 10, 168 + r * 10]; // pier
    if (box(u, v, 0.38, 0.2, 0.62, 0.88)) return v > 0.5 && Math.abs(u - 0.5) < 0.01 ? [40, 40, 40] : [96, 82, 64]; // door
    return glass(u, v, 1.25);
  }),

  // ---- not facades: the other surfaces of a level (fixed colours, world-space repeat)
  // map edge: concrete hoarding with a red and white band along the top
  barrier: (n) => paint(n, (u, v, r) => {
    if (v < 0.16) return ((u * 4 + v * 4) % 1) < 0.5 ? [196, 40, 36] : [236, 234, 228];
    if (v < 0.19) return [90, 90, 88];
    if ((u * 2) % 1 < 0.025) return [120, 120, 116];                           // panel seam
    return [168 + r * 18, 166 + r * 18, 160 + r * 18];
  }),
  // stone blocks: building plinths on slopes, quay walls and canal parapets
  plinth: (n) => paint(n, (u, v, r, r2) => {
    const row = Math.floor(v * 4), off = row % 2 ? 0.25 : 0;
    if ((v * 4) % 1 < 0.08 || ((u + off) * 2) % 1 < 0.04) return [88, 84, 78];
    const b = hash(Math.floor((u + off) * 2), row, 5) * 24 - 12;
    return [138 + b + r * 14, 130 + b + r * 14, 118 + b + r * 12];
  }),
  // interior floor: large stone tiles
  floor: (n) => paint(n, (u, v, r) => {
    if ((u * 2) % 1 < 0.03 || (v * 2) % 1 < 0.03) return [92, 86, 78];
    const k = (Math.floor(u * 2) + Math.floor(v * 2)) % 2 ? 0 : 14;
    return [176 + k + r * 10, 164 + k + r * 10, 146 + k + r * 10];
  }),
  // interior wall: plaster with a skirting board (v = 1 is the floor)
  plaster: (n) => paint(n, (u, v, r, r2) => {
    if (v > 0.93) return [92, 72, 56];
    if (v > 0.915) return [70, 54, 42];
    return [214 + r * 8 + r2 * 6, 206 + r * 8 + r2 * 6, 192 + r * 8 + r2 * 6];
  }),
  // ceiling: light panels in a grid
  ceiling: (n) => paint(n, (u, v, r) => {
    if ((u % 0.5) < 0.04 || (v % 0.5) < 0.04) return [150, 150, 148];
    const lit = box(u % 0.5, v % 0.5, 0.14, 0.14, 0.36, 0.36);
    return lit ? [250, 250, 236] : [212 + r * 6, 212 + r * 6, 206 + r * 6];
  }),
  // water: blue-green with soft ripples
  water: (n) => paint(n, (u, v, r, r2) => {
    const w = 0.5 + 0.25 * Math.sin((u * 2 + v) * Math.PI * 4) + 0.25 * Math.sin((u - v * 2) * Math.PI * 6);
    return [40 + w * 30 + r2 * 10, 78 + w * 38 + r2 * 10, 92 + w * 44 + r2 * 10];
  }),
};
// surfaces that are not building faces (never picked by styleFor)
export const SURFACES = ['barrier', 'plinth', 'floor', 'plaster', 'ceiling', 'water'];

/** Pick a style for a building from its height, footprint and colour (stable per id). */
export function styleFor(b, id) {
  const h = hash(String(id).split('').reduce((s, c) => s * 31 + c.charCodeAt(0), 7) | 0, 1, 11);
  const [r, g, bl] = b.wall;
  const reddish = r > g + 22 && r > bl + 30;
  if (b.height > 45) return h < 0.6 ? 'glass' : 'office';
  if (b.height > 24) return h < 0.4 ? 'office' : h < 0.55 ? 'glass' : 'classic';
  if (reddish) return 'brick';
  if (b.height < 7) return h < 0.6 ? 'plain' : 'brick';
  return h < 0.62 ? 'classic' : h < 0.82 ? 'plain' : 'brick';
}
export const TINTED = { classic: true, brick: false, glass: false, office: true, plain: true, shop: false,
  barrier: false, plinth: false, floor: false, plaster: false, ceiling: false, water: false };

// ---- props: crates, vehicles, street furniture, trees
export const PROP_STYLES = {
  // wooden crate, one face: planks in a frame with a brace
  crate: (n) => paint(n, (u, v, r, r2) => {
    const edge = Math.min(u, v, 1 - u, 1 - v), k = r * 16 + r2 * 10;
    if (edge < 0.015) return [58, 40, 24];
    if (edge < 0.12 || Math.abs(u - v) < 0.07) return edge > 0.105 && edge < 0.12 ? [70, 48, 28] : [160 + k, 116 + k, 70 + k];
    if ((v * 5) % 1 < 0.08) return [64, 44, 26];
    return [134 + k, 96 + k, 58 + k];
  }),
  // plain light surface, coloured by the vertex: car bodies, lamp posts, rails
  paint: (n) => paint(n, (u, v, r) => [226 + r * 10, 226 + r * 10, 226 + r * 10]),
  // cast concrete with form marks: barriers, planters, stairs
  concrete: (n) => paint(n, (u, v, r, r2) => { const k = r * 16 + r2 * 14 - ((v % 0.5) < 0.03 ? 26 : 0); return [176 + k, 174 + k, 168 + k]; }),
  // leaves: light and dark clumps, coloured by the vertex
  leaf: (n) => paint(n, (u, v, r) => { const c = hash(Math.floor(u * 11), Math.floor(v * 11), 9) * 90 - 45 + r * 60; return [190 + c, 200 + c, 175 + c]; }),
  bark: (n) => paint(n, (u, v, r, r2) => { const k = Math.sin(u * 38 + r2 * 3) * 22 + r * 24; return [118 + k, 94 + k, 70 + k]; }),
  glow: (n) => paint(n, () => [255, 244, 214]),
};

/** The facades with their lights on: windows bright, the wall already as dark as `ambient` makes it. */
export function litStyles(ambient) {
  const out = {};
  for (const k of ['classic', 'brick', 'glass', 'office', 'plain', 'shop']) {
    out[k + 'Lit'] = (n) => {
      const px = STYLES[k](n), dim = k === 'glass' ? 0.62 : 1;
      for (let i = 0; i < px.length; i += 3) {
        const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
        if (b > r + 14 && b > g) { const w = dim * (0.72 + 0.4 * (g / 140)); px[i] = clamp(250 * w); px[i + 1] = clamp(206 * w); px[i + 2] = clamp(128 * w); }
        else for (let c = 0; c < 3; c++) px[i + c] = clamp(px[i + c] * ambient[c]);
      }
      return px;
    };
  }
  return out;
}
