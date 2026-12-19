// The prop kit's two shared textures (propkit.js): one opaque and one cut-out 64x32 RGBA16 atlas per level, painted
// procedurally from the place's culture (national flag, palette, shop / awning colours). Every prop model maps its
// faces onto regions of these two, so a whole chunk of props is one texture load and one material per layer
// (plain faces sample the white block: the vertex colour carries the paint and the light).
//
//   const A = makePropAtlas(culture, iso)
//   A.opaque / A.alpha  -> { fmt: 'rgba16', w: 64, h: 32, bytes }
//   A.rect(name) -> [s0, t0, s1, t1] texel rectangle (inset half a texel; bilinear stays inside)
//   A.white -> [s, t] centre of the plain white block
import { rgba5551, u16be } from './texture.js';

const W = 64, H = 32;
// regions in 8x8 blocks: [atlas ('o' | 'a'), bx, by, bw, bh]
export const REGIONS = {
  white: ['o', 0, 0, 1, 1], poster: ['o', 0, 1, 1, 1], vend: ['o', 1, 0, 1, 2], panes: ['o', 2, 0, 1, 1], mags: ['o', 2, 1, 1, 1],
  fruit: ['o', 3, 0, 2, 1], goods: ['o', 3, 1, 2, 1], stripe: ['o', 5, 0, 1, 1], grille: ['o', 5, 1, 1, 1], shutter: ['o', 6, 0, 1, 1],
  wood: ['o', 6, 1, 1, 1], tiles: ['o', 7, 0, 1, 1], veg: ['o', 7, 1, 1, 1], carpet1: ['o', 0, 2, 1, 1], carpet2: ['o', 1, 2, 1, 1],
  ribs: ['o', 2, 2, 1, 1], hazard: ['o', 3, 2, 1, 1], band: ['o', 4, 2, 1, 1], barber: ['o', 5, 2, 1, 1], cans: ['o', 6, 2, 1, 1],
  koban: ['o', 7, 2, 1, 1], niche: ['o', 0, 3, 1, 1], crate: ['o', 1, 3, 1, 1], corrugated: ['o', 2, 3, 1, 1], books: ['o', 3, 3, 1, 1],
  awning2: ['o', 4, 3, 1, 1], icon: ['o', 5, 3, 1, 1], sheet: ['o', 6, 3, 2, 1],
  // cut-outs (1-bit alpha)
  flag: ['a', 0, 0, 3, 2], pennant: ['a', 3, 0, 1, 1], picado: ['a', 4, 0, 1, 1], shirt: ['a', 5, 0, 1, 1], trousers: ['a', 6, 0, 1, 1],
  towel: ['a', 7, 0, 1, 1], railing: ['a', 3, 1, 1, 1], foliage: ['a', 4, 1, 1, 1], flowers: ['a', 5, 1, 1, 1], prayer: ['a', 6, 1, 1, 1],
  lattice: ['a', 7, 1, 1, 1], palmleaf: ['a', 4, 2, 1, 1], garland: ['a', 5, 2, 1, 1],
  steam: ['a', 6, 2, 1, 1], awhite: ['a', 7, 2, 1, 1], mesh: ['a', 0, 3, 1, 1], fence: ['a', 1, 3, 2, 1], dress: ['a', 3, 3, 1, 1],
  tassel: ['a', 4, 3, 1, 1], cloth: ['a', 5, 3, 1, 1], cactus: ['a', 6, 3, 1, 1],
  // the third texture (cut-outs at twice the resolution): two-wheelers' side views, chair and table legs
  shadow: ['a', 0, 2, 1, 1], bulb: ['a', 1, 2, 1, 1], leaves: ['a', 2, 2, 1, 1], grate: ['a', 3, 2, 1, 1],
  // the detail atlas (opaque, 64x32, 16x16 blocks as 2x2 of 8): painted fronts that carry a prop's character
  vend2: ['p', 0, 0, 2, 4], acfan: ['p', 2, 0, 2, 2], posters: ['p', 2, 2, 2, 2], manhole: ['p', 4, 0, 2, 2], nobori: ['p', 4, 2, 2, 2],
  kioskwin: ['p', 6, 0, 2, 2], kilim: ['p', 6, 2, 2, 2],
  wheel: ['w', 0, 0, 2, 2], tyre: ['w', 2, 0, 2, 2], glass: ['w', 4, 0, 2, 2], glass2: ['w', 6, 0, 2, 2], legs: ['w', 0, 2, 2, 2], tlegs: ['w', 2, 2, 2, 2], wwhite: ['w', 7, 3, 1, 1], wheelpair: ['w', 4, 2, 3, 2],
};

export const hexRGB = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim()); if (!m) return null; const v = parseInt(m[1], 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };

// ---- national flags (24 x 16 texels): a small paint program per country over the culture's `flag` colours ------
// ops: ['h', idx[], weights?] horizontal bands top->bottom; ['v', idx[], weights?] vertical bands hoist->fly;
// ['cross', c, x, w, inner?, wi?] Nordic cross; ['plus', c, cx, cy, len, w]; ['disc', c, cx, cy, r]; ['ring', c, cx, cy, r, w];
// ['tri', c, depth] hoist triangle; ['rect', c, x0, y0, x1, y1]; ['star', c, cx, cy, r]; ['crescent', c, cx, cy, r];
// ['diag', c, w] lower-hoist -> upper-fly band; ['saltire', c, w]; ['diamond', c]; ['union', x0, y0, x1, y1]; ['us']
// colours: an index into the culture's flag list, or a '#rrggbb' literal
const UNION = [['union', 0, 0, 0.5, 0.5]];
const FLAGS = {
  AD: [['v', [0, 1, 2]]], AE: [['h', [1, 2, 3]], ['rect', 0, 0, 0, 0.26, 1]], AL: [['h', [0]], ['disc', 1, 0.5, 0.5, 0.26]],
  AM: [['h', [0, 1, 2]]], AO: [['h', [0, 1]], ['disc', 2, 0.5, 0.5, 0.16]], AR: [['h', [0, 1, 0]], ['disc', 2, 0.5, 0.5, 0.1]],
  AT: [['h', [0, 1, 0]]], AU: [['h', [0]], ...UNION, ['star', 1, 0.25, 0.75, 0.12], ['star', 1, 0.75, 0.3, 0.07], ['star', 1, 0.8, 0.7, 0.07]],
  AZ: [['h', [0, 1, 2]], ['crescent', '#ffffff', 0.47, 0.5, 0.13]], BA: [['h', [0]], ['tri', 1, 0.0], ['rect', 1, 0.28, 0, 0.6, 1], ['diag', 2, 0.04]],
  BD: [['h', [0]], ['disc', 1, 0.45, 0.5, 0.3]], BE: [['v', [0, 1, 2]]], BF: [['h', [0, 1]], ['star', 2, 0.5, 0.5, 0.17]],
  BG: [['h', [0, 1, 2]]], BH: [['h', [0]], ['rect', 1, 0, 0, 0.3, 1]], BJ: [['h', [1, 2]], ['rect', 0, 0, 0, 0.4, 1]],
  BO: [['h', [0, 1, 2]]], BR: [['h', [0]], ['diamond', 1], ['disc', 2, 0.5, 0.5, 0.22]], BY: [['h', [0, 0, 1]], ['rect', 2, 0, 0, 0.1, 1]],
  BW: [['h', [0, 2, 1, 2, 0], [9, 1, 4, 1, 9]]], BZ: [['h', [1, 0, 0, 0, 0, 0, 0, 1], [1, 1, 1, 1, 1, 1, 1, 1]], ['disc', 2, 0.5, 0.5, 0.25]],
  CA: [['v', [0, 1, 0], [1, 2, 1]], ['disc', 0, 0.5, 0.52, 0.18]], CD: [['h', [0]], ['diag', 2, 0.32], ['diag', 1, 0.2], ['star', 2, 0.18, 0.25, 0.12]],
  CH: [['h', [0]], ['plus', 1, 0.5, 0.5, 0.5, 0.15]], CI: [['v', [0, 1, 2]]], CL: [['h', [1, 2]], ['rect', 0, 0, 0, 0.33, 0.5], ['star', 1, 0.165, 0.25, 0.12]],
  CM: [['v', [0, 1, 2]], ['star', 2, 0.5, 0.5, 0.12]], CN: [['h', [0]], ['star', 1, 0.17, 0.27, 0.14], ['star', 1, 0.33, 0.12, 0.04], ['star', 1, 0.38, 0.22, 0.04], ['star', 1, 0.38, 0.36, 0.04], ['star', 1, 0.33, 0.46, 0.04]],
  CO: [['h', [0, 1, 2], [2, 1, 1]]], CR: [['h', [0, 1, 2, 1, 0], [1, 1, 2, 1, 1]]], CU: [['h', [0, 1, 0, 1, 0]], ['tri', 2, 0.43], ['star', 1, 0.14, 0.5, 0.1]],
  CZ: [['h', [0, 1]], ['tri', 2, 0.5]], DE: [['h', [0, 1, 2]]], DK: [['h', [0]], ['cross', 1, 0.37, 0.13]],
  DO: [['h', [0]], ['rect', 1, 0.5, 0, 1, 0.5], ['rect', 1, 0, 0.5, 0.5, 1], ['plus', 2, 0.5, 0.5, 1, 0.12]], DZ: [['v', [0, 1]], ['crescent', 2, 0.5, 0.5, 0.25]],
  EC: [['h', [0, 1, 2], [2, 1, 1]]], EE: [['h', [0, 1, 2]]], EG: [['h', [0, 1, 2]], ['disc', 3, 0.5, 0.5, 0.1]], ES: [['h', [0, 1, 0], [1, 2, 1]], ['disc', 0, 0.33, 0.5, 0.1]],
  ET: [['h', [0, 1, 2]], ['disc', 3, 0.5, 0.5, 0.17]], FI: [['h', [0]], ['cross', 1, 0.36, 0.2]], FR: [['v', [0, 1, 2]]], GA: [['h', [0, 1, 2]]],
  GB: [['union', 0, 0, 1, 1]], GR: [['h', [0, 1, 0, 1, 0, 1, 0, 1, 0]], ['rect', 0, 0, 0, 0.375, 0.556], ['plus', 1, 0.1875, 0.278, 0.6, 0.11]],
  GH: [['h', [0, 1, 2]], ['star', 3, 0.5, 0.5, 0.13]], GE: [['h', [0]], ['plus', 1, 0.5, 0.5, 1, 0.16], ['disc', 1, 0.25, 0.25, 0.06], ['disc', 1, 0.75, 0.25, 0.06], ['disc', 1, 0.25, 0.75, 0.06], ['disc', 1, 0.75, 0.75, 0.06]],
  GN: [['v', [0, 1, 2]]], GR_: null, GT: [['v', [0, 1, 0]]], HK: [['h', [0]], ['disc', 1, 0.5, 0.5, 0.22], ['disc', 0, 0.5, 0.5, 0.08]], HN: [['h', [0, 1, 0]]],
  HR: [['h', [0, 1, 2]], ['rect', 0, 0.42, 0.3, 0.58, 0.62]], HT: [['h', [0, 1]], ['rect', 2, 0.4, 0.38, 0.6, 0.62]], HU: [['h', [0, 1, 2]]], ID: [['h', [0, 1]]],
  IE: [['v', [0, 1, 2]]], IL: [['h', [1, 0, 1, 0, 1], [1, 1, 4, 1, 1]], ['ring', 0, 0.5, 0.5, 0.16, 0.05]], IN: [['h', [0, 1, 2]], ['ring', 3, 0.5, 0.5, 0.11, 0.05]],
  IQ: [['h', [0, 1, 2]], ['rect', 3, 0.35, 0.45, 0.65, 0.55]], IR: [['h', [0, 1, 2]], ['disc', 2, 0.5, 0.5, 0.07]], IS: [['h', [0]], ['cross', 1, 0.36, 0.24], ['cross', 2, 0.36, 0.12]],
  IT: [['v', [0, 1, 2]]], JM: [['h', [2]], ['saltire', 1, 0.14], ['tri', 0, 0], ['rect', 0, 0.3, 0, 0.7, 0.15], ['rect', 0, 0.3, 0.85, 0.7, 1]],
  JO: [['h', [0, 1, 2]], ['tri', 3, 0.5], ['star', 1, 0.16, 0.5, 0.06]], JP: [['h', [0]], ['disc', 1, 0.5, 0.5, 0.3]],
  KE: [['h', [0, 3, 1, 3, 2], [5, 1, 5, 1, 5]], ['disc', 1, 0.5, 0.5, 0.18], ['rect', 0, 0.47, 0.3, 0.53, 0.7]], KG: [['h', [0]], ['disc', 1, 0.5, 0.5, 0.26], ['ring', 0, 0.5, 0.5, 0.14, 0.04]],
  KH: [['h', [0, 1, 0], [1, 2, 1]], ['rect', 2, 0.38, 0.38, 0.62, 0.62]], KP: [['h', [0, 1, 2, 1, 0], [3, 1, 12, 1, 3]], ['disc', 1, 0.33, 0.5, 0.17], ['star', 2, 0.33, 0.5, 0.14]],
  KR: [['h', [0]], ['disc', 1, 0.5, 0.5, 0.25], ['rect', 0, 0.25, 0.5, 0.75, 0.75], ['disc', 2, 0.5, 0.6, 0.2], ['disc', 1, 0.5, 0.42, 0.1]],
  KW: [['h', [0, 1, 2]], ['tri', 3, 0.28]], KZ: [['h', [0]], ['disc', 1, 0.5, 0.45, 0.18], ['rect', 1, 0.06, 0, 0.1, 1]], LA: [['h', [0, 1, 0], [1, 2, 1]], ['disc', 2, 0.5, 0.5, 0.2]],
  LB: [['h', [0, 1, 0], [1, 2, 1]], ['disc', 2, 0.5, 0.5, 0.18]], LK: [['h', [1]], ['rect', 0, 0.3, 0.06, 0.95, 0.94], ['rect', 2, 0.06, 0.06, 0.15, 0.94], ['rect', 3, 0.16, 0.06, 0.26, 0.94]],
  LT: [['h', [0, 1, 2]]], LU: [['h', [0, 1, 2]]], LV: [['h', [0, 1, 0], [2, 1, 2]]], LY: [['h', [0, 1, 2], [1, 2, 1]], ['crescent', 3, 0.48, 0.5, 0.14]],
  MA: [['h', [0]], ['star', 1, 0.5, 0.5, 0.2], ['star', 0, 0.5, 0.5, 0.11]], MC: [['h', [0, 1]]], MD: [['v', [0, 1, 2]]], ME: [['h', [0]], ['disc', 1, 0.5, 0.5, 0.25]],
  MG: [['h', [1, 2]], ['rect', 0, 0, 0, 0.33, 1]], MK: [['h', [0]], ['disc', 1, 0.5, 0.5, 0.15], ['diag', 1, 0.07], ['saltire', 1, 0.07]], ML: [['v', [0, 1, 2]]],
  MM: [['h', [0, 1, 2]], ['star', 3, 0.5, 0.52, 0.3]], MN: [['v', [0, 1, 0]], ['rect', 2, 0.1, 0.25, 0.22, 0.75]], MR: [['h', [2, 0, 0, 0, 2], [1, 3, 3, 3, 1]], ['crescent', 1, 0.5, 0.5, 0.2]],
  MT: [['v', [0, 1]], ['rect', '#a0a0a0', 0.06, 0.08, 0.16, 0.24]], MU: [['h', [0, 1, 2, 3]]], MW: [['h', [0, 1, 2]], ['disc', 1, 0.5, 0.2, 0.12]],
  MX: [['v', [0, 1, 2]], ['disc', '#8a5a2b', 0.5, 0.5, 0.12]], MY: [['h', [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1]], ['rect', 2, 0, 0, 0.5, 0.57], ['crescent', 3, 0.2, 0.28, 0.17], ['star', 3, 0.36, 0.28, 0.1]],
  MZ: [['h', [0, 4, 1, 4, 2], [5, 1, 5, 1, 5]], ['tri', 3, 0.45]], NA: [['h', [0]], ['rect', 2, 0.5, 0.4, 1, 1], ['diag', 4, 0.36], ['diag', 1, 0.26], ['star', 3, 0.18, 0.25, 0.1]],
  NE: [['h', [0, 1, 2]], ['disc', 0, 0.5, 0.5, 0.11]], NG: [['v', [0, 1, 2]]], NI: [['h', [0, 1, 0]]], NL: [['h', [0, 1, 2]]],
  NO: [['h', [0]], ['cross', 1, 0.36, 0.24], ['cross', 2, 0.36, 0.12]], NP: [['h', [0]], ['rect', 2, 0.2, 0.2, 0.4, 0.35], ['rect', 2, 0.2, 0.6, 0.4, 0.75]],
  NZ: [['h', [0]], ...UNION, ['star', 2, 0.75, 0.25, 0.07], ['star', 2, 0.68, 0.5, 0.07], ['star', 2, 0.85, 0.45, 0.06], ['star', 2, 0.75, 0.78, 0.08]],
  OM: [['h', [1, 0, 2]], ['rect', 0, 0, 0, 0.3, 1]], PA: [['h', [1, 0]], ['rect', 2, 0, 0.5, 0.5, 1], ['rect', 1, 0.5, 0.5, 1, 1], ['star', 2, 0.25, 0.25, 0.1], ['star', 0, 0.75, 0.75, 0.1]],
  PE: [['v', [0, 1, 0]]], PH: [['h', [0, 1]], ['tri', 2, 0.45], ['disc', 3, 0.16, 0.5, 0.09]], PK: [['h', [0]], ['rect', 1, 0, 0, 0.25, 1], ['crescent', 1, 0.62, 0.5, 0.24]],
  PL: [['h', [0, 1]]], PR: [['h', [0, 1, 0, 1, 0]], ['tri', 2, 0.45], ['star', 1, 0.15, 0.5, 0.1]], PS: [['h', [0, 1, 2]], ['tri', 3, 0.35]],
  PT: [['v', [0, 1], [2, 3]], ['disc', 2, 0.4, 0.5, 0.17]], PY: [['h', [0, 1, 2]]], QA: [['h', [0]], ['rect', 1, 0, 0, 0.3, 1]], RO: [['v', [0, 1, 2]]],
  RS: [['h', [0, 1, 2]], ['rect', 0, 0.25, 0.25, 0.4, 0.7]], RU: [['h', [0, 1, 2]]], RW: [['h', [0, 1, 2], [2, 1, 1]], ['disc', 1, 0.82, 0.25, 0.1]],
  SA: [['h', [0]], ['rect', 1, 0.25, 0.32, 0.75, 0.42], ['rect', 1, 0.25, 0.62, 0.75, 0.66]], SE: [['h', [0]], ['cross', 1, 0.37, 0.2]],
  SG: [['h', [0, 1]], ['crescent', 1, 0.18, 0.25, 0.17]], SI: [['h', [0, 1, 2]], ['rect', 1, 0.2, 0.18, 0.38, 0.52]], SK: [['h', [0, 1, 2]], ['rect', 2, 0.24, 0.24, 0.42, 0.74]],
  SN: [['v', [0, 1, 2]], ['star', 0, 0.5, 0.5, 0.12]], SO: [['h', [0]], ['star', 1, 0.5, 0.5, 0.22]], SV: [['h', [0, 1, 0]]], SY: [['h', [0, 1, 2]], ['star', 3, 0.3, 0.5, 0.08], ['star', 3, 0.5, 0.5, 0.08], ['star', 3, 0.7, 0.5, 0.08]],
  TH: [['h', [0, 1, 2, 1, 0], [1, 1, 2, 1, 1]]], TN: [['h', [0]], ['disc', 1, 0.5, 0.5, 0.25], ['crescent', 0, 0.5, 0.5, 0.17]],
  TR: [['h', [0]], ['crescent', 1, 0.36, 0.5, 0.26], ['star', 1, 0.6, 0.5, 0.1]], TW: [['h', [0]], ['rect', 1, 0, 0, 0.5, 0.5], ['disc', 2, 0.25, 0.25, 0.12]],
  TZ: [['h', [0]], ['rect', 3, 0.5, 0.5, 1, 1], ['diag', 1, 0.36], ['diag', 2, 0.26]], UA: [['h', [0, 1]]], UG: [['h', [0, 1, 2, 0, 1, 2]], ['disc', 3, 0.5, 0.5, 0.16]],
  US: [['us']], UY: [['h', [0, 1, 0, 1, 0, 1, 0, 1, 0]], ['rect', 0, 0, 0, 0.4, 0.56], ['disc', 2, 0.2, 0.28, 0.13]], UZ: [['h', [0, 1, 2], [1, 1, 1]], ['crescent', 1, 0.16, 0.18, 0.1]],
  VE: [['h', [0, 1, 2]]], VN: [['h', [0]], ['star', 1, 0.5, 0.5, 0.3]], YE: [['h', [0, 1, 2]]], ZA: [['h', [4, 3, 5], [2, 1, 2]], ['diag', 0, 0.2], ['tri', 2, 0.32]],
  ZM: [['h', [0]], ['rect', 1, 0.7, 0.4, 0.8, 1], ['rect', 2, 0.8, 0.4, 0.9, 1], ['rect', 3, 0.9, 0.4, 1, 1]], ZW: [['h', [0, 1, 2, 3, 2, 1, 0]], ['tri', 4, 0.4]],
  CY: [['h', [0]], ['rect', 1, 0.3, 0.3, 0.7, 0.55]], GL: [['h', [0, 1]], ['disc', 1, 0.36, 0.5, 0.26], ['rect', 0, 0.1, 0.5, 0.62, 1], ['disc', 0, 0.36, 0.5, 0.0]],
  FO: [['h', [0]], ['cross', 2, 0.36, 0.24], ['cross', 1, 0.36, 0.12]], VA: [['v', [0, 1]]], SM: [['h', [0, 1]]], MO: [['h', [0]], ['disc', 1, 0.5, 0.55, 0.16]],
  PF: [['h', [0, 1, 0], [1, 2, 1]]], PG: [['h', [0]], ['tri', 1, 1]], CV: [['h', [0, 1, 2, 1, 0, 0], [6, 1, 1, 1, 2, 2]]], LR: [['h', [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0]], ['rect', 2, 0, 0, 0.42, 0.45], ['star', 1, 0.21, 0.22, 0.12]],
};

function paintFlag(set, x0, y0, w, h, spec, cols) {
  const C = (c) => (typeof c === 'string' ? hexRGB(c) || [255, 255, 255] : cols[Math.min(cols.length - 1, Math.max(0, c | 0))] || [255, 255, 255]);
  const px = (fn) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = (x + 0.5) / w, v = (y + 0.5) / h; const c = fn(u, v); if (c) set(x0 + x, y0 + y, c); } };
  const star = (u, v, cx, cy, r) => {
    const dx = (u - cx) * (w / h), dy = v - cy, d = Math.hypot(dx, dy) / r;
    if (d > 1) return false;
    const a = Math.atan2(dx, -dy), k = ((a / (Math.PI * 2 / 5)) % 1 + 1) % 1, e = Math.abs(k - 0.5) * 2; // 0 at a valley .. 1 at a point
    return d < 0.42 + 0.58 * e * e;
  };
  for (const op of spec) {
    const [k] = op;
    if (k === 'h' || k === 'v') {
      const idx = op[1], wt = op[2] || idx.map(() => 1), tot = wt.reduce((a, b) => a + b, 0);
      px((u, v) => { let t = (k === 'h' ? v : u) * tot; for (let i = 0; i < idx.length; i++) { t -= wt[i]; if (t <= 0) return C(idx[i]); } return C(idx[idx.length - 1]); });
    } else if (k === 'cross') { const [, c, x, wd] = op; px((u, v) => (Math.abs(u - x) < wd * (h / w) / 2 || Math.abs(v - 0.5) < wd / 2 ? C(c) : null)); }
    else if (k === 'plus') { const [, c, cx, cy, len, wd] = op; px((u, v) => { const du = Math.abs(u - cx) * (w / h), dv = Math.abs(v - cy); return (du < wd / 2 && dv < len / 2) || (dv < wd / 2 && du < len / 2) ? C(c) : null; }); }
    else if (k === 'disc') { const [, c, cx, cy, r] = op; px((u, v) => (Math.hypot((u - cx) * (w / h), v - cy) < r ? C(c) : null)); }
    else if (k === 'ring') { const [, c, cx, cy, r, wd] = op; px((u, v) => { const d = Math.hypot((u - cx) * (w / h), v - cy); return d < r && d > r - wd ? C(c) : null; }); }
    else if (k === 'tri') { const [, c, dep] = op; px((u, v) => (u < dep * (1 - Math.abs(v - 0.5) * 2) ? C(c) : null)); }
    else if (k === 'rect') { const [, c, a0, b0, a1, b1] = op; px((u, v) => (u >= a0 && u < a1 && v >= b0 && v < b1 ? C(c) : null)); }
    else if (k === 'star') { const [, c, cx, cy, r] = op; px((u, v) => (star(u, v, cx, cy, r) ? C(c) : null)); }
    else if (k === 'crescent') { const [, c, cx, cy, r] = op; px((u, v) => { const dx = (u - cx) * (w / h), dy = v - cy; return Math.hypot(dx, dy) < r && Math.hypot(dx - r * 0.28, dy) > r * 0.8 ? C(c) : null; }); }
    else if (k === 'diag') { const [, c, wd] = op; px((u, v) => (Math.abs(u + v - 1) < wd ? C(c) : null)); }
    else if (k === 'saltire') { const [, c, wd] = op; px((u, v) => (Math.abs(u - v) < wd || Math.abs(u + v - 1) < wd ? C(c) : null)); }
    else if (k === 'diamond') { const [, c] = op; px((u, v) => (Math.abs(u - 0.5) / 0.45 + Math.abs(v - 0.5) / 0.4 < 1 ? C(c) : null)); }
    else if (k === 'union') {
      const [, a0, b0, a1, b1] = op, blue = [1, 33, 105], red = [200, 16, 46], wh = [255, 255, 255];
      px((u, v) => {
        if (u < a0 || u >= a1 || v < b0 || v >= b1) return null;
        const s = (u - a0) / (a1 - a0), t = (v - b0) / (b1 - b0);
        if (Math.abs(s - 0.5) < 0.07 || Math.abs(t - 0.5) < 0.12) return red;
        if (Math.abs(s - 0.5) < 0.12 || Math.abs(t - 0.5) < 0.2) return wh;
        const d1 = Math.abs(s - t), d2 = Math.abs(s + t - 1);
        if (Math.min(d1, d2) < 0.05) return red;
        if (Math.min(d1, d2) < 0.12) return wh;
        return blue;
      });
    } else if (k === 'us') {
      px((u, v) => {
        if (u < 0.42 && v < 0.54) return ((Math.floor(u * w) + Math.floor(v * h)) % 2 === 0 && u > 0.03 && v > 0.04) ? [240, 240, 240] : C(2);
        return Math.floor(v * 7) % 2 === 0 ? C(0) : C(1);
      });
    }
  }
}

export function flagSpec(iso, n) {
  const s = FLAGS[iso];
  if (s) return s;
  return n >= 3 ? [['h', [0, 1, 2]]] : n === 2 ? [['h', [0, 1]]] : [['h', [0]]];
}

// ---- the atlases -------------------------------------------------------------------------------------------------
export function makePropAtlas(culture, iso) {
  const C = culture || {};
  const pal = (C.palette || []).map(hexRGB).filter(Boolean);
  const flag = (C.flag || []).map(hexRGB).filter(Boolean);
  let seed = 0; for (const ch of String(iso || 'XX')) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
  const op = new Float32Array(W * H * 4), al = new Float32Array(W * H * 4);
  const setO = (x, y, c, a = 255) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const o = (y * W + x) * 4; op[o] = c[0]; op[o + 1] = c[1]; op[o + 2] = c[2]; op[o + 3] = a; };
  const setA = (x, y, c, a = 255) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const o = (y * W + x) * 4; al[o] = c[0]; al[o + 1] = c[1]; al[o + 2] = c[2]; al[o + 3] = a; };
  const reg = (name) => { const [, bx, by, bw, bh] = REGIONS[name]; return [bx * 8, by * 8, bw * 8, bh * 8]; };
  const fill = (set, name, fn) => { const [x0, y0, w, h] = reg(name); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = fn(x, y, w, h); if (c) set(x0 + x, y0 + y, c, c[3] ?? 255); } };
  const K = (c, k) => c.map((v, i) => (i < 3 ? Math.max(0, Math.min(255, v * k)) : v));
  const pick = (list, fb) => (list.length ? list[Math.floor(rnd() * list.length)] : fb);
  const accent = pal.length > 2 ? pal[2] : flag[0] || [200, 60, 50];
  const accent2 = pal.length > 3 ? pal[3] : flag[1] || [240, 220, 160];

  // ---- opaque
  for (let i = 0; i < W * H; i++) { op[i * 4] = op[i * 4 + 1] = op[i * 4 + 2] = 255; op[i * 4 + 3] = 255; }
  fill(setO, 'white', () => [255, 255, 255]);
  // a poster on a column (one per face, tinted per face by the vertex colour: propmodels.js column): a glue gap, a dark
  // title band, a big calm picture block, a light line of type. Blocks of 2-3 texels, never 1-texel lines (they read
  // as stripes under bilinear filtering at ~15 cm per texel)
  fill(setO, 'poster', (x, y) => {
    if (x === 0) return [78, 80, 76];
    if (y < 2) return [72, 70, 84];
    if (y < 6) return x >= 2 && x <= 6 && y >= 3 ? [182, 172, 160] : [250, 248, 240];
    return y === 6 && x >= 2 && x <= 5 ? [196, 192, 184] : [250, 248, 240];
  });
  // vending machine front: lit rows of drinks over the dark dispenser
  fill(setO, 'vend', (x, y, w, h) => {
    if (x === 0 || x === w - 1) return [200, 200, 196];
    if (y < 10) { if (y % 3 === 2) return [250, 250, 244]; return [[220, 50, 40], [50, 120, 210], [240, 200, 40], [70, 170, 90], [250, 250, 250], [140, 90, 60]][(x + y * 2) % 6]; }
    if (y < 12) return [40, 44, 50];
    return y === 13 && x > 2 && x < 6 ? [20, 20, 22] : [70, 74, 80];
  });
  // small glass panes in a frame (phone boxes, kiosks): frame white (tinted by the vertex colour), glass dark
  fill(setO, 'panes', (x, y) => (x % 3 === 0 || y % 2 === 0 ? [255, 255, 255] : y < 3 ? [150, 180, 200] : [70, 90, 110]));
  // a press display: covers in two rows on a cream board (big calm blocks: they are seen blurred)
  fill(setO, 'mags', (x, y) => { if (y === 0 || y === 7 || y === 3 || y === 4) return [226, 220, 204]; const c = [[200, 70, 60], [70, 110, 170], [214, 180, 80], [120, 150, 110]][((x >> 2) + (y > 3 ? 1 : 0) * 2) % 4]; return (x & 3) === 3 ? [226, 220, 204] : c; });
  // fruit and vegetables in crates (tops of stalls and carts)
  fill(setO, 'fruit', (x, y) => { if (y % 4 === 0 || x % 8 === 0) return [126, 92, 58]; const box = Math.floor(x / 8) + Math.floor(y / 4) * 2; const c = [[226, 60, 40], [250, 160, 30], [240, 210, 50], [110, 170, 50], [180, 40, 60]][box % 5]; return K(c, ((x * 7 + y * 3) % 3) * 0.12 + 0.82); });
  fill(setO, 'veg', (x, y) => K([[80, 150, 60], [110, 180, 70], [60, 120, 50], [220, 90, 40]][(x * 3 + y * 5) % 4], 0.85 + ((x + y) % 2) * 0.15));
  fill(setO, 'goods', (x, y) => { if (y % 4 === 3) return [150, 150, 146]; return [[220, 70, 60], [250, 210, 70], [70, 130, 210], [250, 250, 246], [90, 180, 100], [240, 140, 50], [160, 90, 180]][(x + Math.floor(y / 4) * 3 + (x >> 2)) % 7]; });
  // awning stripes in the culture's colours (white + an accent)
  const s1 = flag[0] || accent, s2 = [248, 246, 238];
  fill(setO, 'stripe', (x) => (x % 4 < 2 ? s1 : s2));
  fill(setO, 'awning2', (x) => (x % 4 < 2 ? (pal[1] || [60, 110, 70]) : s2));
  fill(setO, 'grille', (x, y) => (y % 2 === 0 ? [90, 92, 96] : [190, 192, 196]));
  fill(setO, 'shutter', (x, y) => (y % 2 === 0 ? [170, 172, 174] : [214, 216, 218]));
  fill(setO, 'corrugated', (x) => (x % 2 === 0 ? [180, 182, 184] : [230, 232, 234]));
  fill(setO, 'ribs', (x, y) => (y % 3 === 0 ? [190, 190, 190] : [250, 250, 250]));
  fill(setO, 'wood', (x, y) => K([160, 112, 70], 0.86 + ((y * 5 + (x >> 1)) % 4) * 0.06));
  fill(setO, 'crate', (x, y) => (x % 4 === 0 || y === 0 || y === 7 ? [120, 84, 50] : [184, 140, 90]));
  // tiles (zellige / azulejo) in the palette colours
  const t1 = pal[0] || [40, 110, 160], t2 = pal[1] || [240, 236, 220];
  fill(setO, 'tiles', (x, y) => ((x + y) % 4 === 0 || (x - y + 8) % 4 === 0 ? t1 : x % 4 === 2 && y % 4 === 2 ? accent : t2));
  for (const [name, a, b] of [['carpet1', accent, [240, 220, 170]], ['carpet2', [40, 60, 110], accent2]]) fill(setO, name, (x, y) => {
    if (x === 0 || y === 0 || x === 7 || y === 7) return K(b, 0.8);
    const d = Math.abs(x - 3.5) + Math.abs(y - 3.5);
    return d < 1.6 ? b : d < 3 ? a : (x + y) % 2 ? K(a, 0.8) : b;
  });
  fill(setO, 'hazard', (x, y) => ((x + y) % 4 < 2 ? [250, 200, 20] : [30, 30, 30]));
  fill(setO, 'band', (x, y) => (Math.floor(y / 2) % 2 ? [250, 250, 250] : [30, 30, 30]));
  fill(setO, 'barber', (x, y) => [[214, 30, 40], [250, 250, 250], [40, 70, 160], [250, 250, 250]][((x + y) >> 1) % 4]);
  fill(setO, 'cans', (x, y) => (y % 4 === 0 ? [140, 140, 140] : [[220, 50, 40], [60, 110, 200], [250, 210, 60], [60, 160, 80]][(x >> 1) % 4]));
  fill(setO, 'koban', (x, y) => (y < 2 ? [215, 0, 15] : (x > 1 && x < 6 && y > 3) ? [60, 80, 100] : [255, 255, 255]));
  fill(setO, 'niche', (x, y) => { const d = Math.hypot(x - 3.5, Math.max(0, 3 - y)); return x > 0 && x < 7 && y > 0 && d < 3.2 ? (y > 5 ? [200, 120, 40] : [60, 46, 40]) : [255, 255, 255]; });
  fill(setO, 'books', (x, y) => (y % 4 === 3 ? [120, 90, 60] : [[200, 60, 50], [60, 90, 160], [230, 200, 80], [80, 140, 90]][(x + (y >> 2)) % 4]));
  fill(setO, 'icon', (x, y) => (x === 0 || x === 7 || y === 0 || y === 7 ? [210, 170, 60] : Math.hypot(x - 3.5, y - 3) < 2 ? [230, 190, 150] : [150, 40, 40]));
  fill(setO, 'sheet', (x, y) => (y % 2 === 0 ? [255, 255, 255] : [235, 235, 235]));

  // ---- cut-outs (alpha)
  const NONE = [0, 0, 0, 0];
  for (let i = 0; i < W * H; i++) al[i * 4 + 3] = 0;
  const fl = reg('flag');
  const flagCols = flag.length ? flag : [[255, 255, 255]];
  paintFlag((x, y, c) => setA(x, y, c), fl[0], fl[1], fl[2], fl[3], flagSpec(iso, flagCols.length), flagCols);
  fill(setA, 'pennant', (x, y) => (Math.abs(x - 3.5) < (8 - y) * 0.5 ? [255, 255, 255] : NONE));
  fill(setA, 'picado', (x, y) => { if (y === 7 && x % 2) return NONE; if ((x === 2 || x === 5) && (y === 2 || y === 5)) return NONE; if (x === 3 && y === 3 || x === 4 && y === 4) return NONE; return [255, 255, 255]; });
  fill(setA, 'shirt', (x, y) => ((y < 3 && x >= 0) || (x >= 2 && x <= 5) ? (y === 0 && x > 2 && x < 5 ? NONE : [255, 255, 255]) : NONE));
  fill(setA, 'trousers', (x, y) => (y < 3 ? (x >= 1 && x <= 6 ? [255, 255, 255] : NONE) : ((x >= 1 && x <= 3) || (x >= 4 && x <= 6) ? [255, 255, 255] : NONE)));
  fill(setA, 'towel', (x, y) => (x >= 1 && x <= 6 ? (y === 6 ? [200, 200, 200] : [255, 255, 255]) : NONE));
  fill(setA, 'dress', (x, y) => (Math.abs(x - 3.5) < 1.5 + y * 0.35 ? [255, 255, 255] : NONE));
  fill(setA, 'railing', (x, y) => (y === 0 || y === 1 || y === 6 || x % 3 === 0 ? [255, 255, 255] : NONE));
  fill(setA, 'fence', (x, y) => (y === 1 || y === 5 || x % 4 === 0 || (x % 4 === 1 && y < 1) ? [255, 255, 255] : NONE));
  fill(setA, 'mesh', (x, y) => ((x + y) % 3 === 0 || (x - y + 9) % 3 === 0 ? [255, 255, 255] : NONE));
  fill(setA, 'lattice', (x, y) => (x % 3 === 0 || y % 3 === 0 ? [255, 255, 255] : NONE));
  // foliage blob and geraniums: green/red speckles, transparent edge
  fill(setA, 'foliage', (x, y) => { const d = Math.hypot(x - 3.5, (y - 4) * 1.15); const n = ((x * 13 + y * 7) % 5) / 5; return d < 3.2 + n * 0.8 ? K([240, 255, 230], 0.62 + n * 0.5) : NONE; });
  // geraniums: a leafy mound (two greens) with blossoms as 2 x 2 clusters in its upper half (single speckled texels
  // read as a pink-and-green blotch when the card is magnified)
  fill(setA, 'flowers', (x, y) => { const k = (x * 7 + y * 13 + x * y) % 11; if (Math.hypot(x - 3.5, (y - 4.2) * 1.1) > 3.9 - (k % 3) * 0.25) return NONE; const bx = x >> 1, by = y >> 1; if (by <= 2 && (bx + by * 3) % 3 !== 1) return (bx + by) % 2 ? [236, 60, 70] : [250, 110, 140]; return k < 6 ? [86, 140, 64] : [64, 110, 50]; });
  fill(setA, 'palmleaf', (x, y) => (Math.abs(x - 3.5) < 0.6 || (Math.abs(x - 3.5) < (y * 0.45) && (x + y) % 2) ? [90, 160, 70] : NONE));
  fill(setA, 'cactus', (x, y) => (Math.abs(x - 3.5) < 1.2 || (y > 2 && y < 5 && (x < 2 || x > 5)) || (y <= 2 && (x === 0 || x === 7)) ? [90, 140, 80] : NONE));
  const pcols = [[40, 90, 200], [250, 250, 250], [220, 40, 40], [40, 160, 70], [250, 210, 40]];
  fill(setA, 'prayer', (x, y) => (x >= 1 && x <= 6 && y <= 5 ? [255, 255, 255] : NONE));
  fill(setA, 'garland', (x, y) => (x >= 2 && x <= 5 && (y % 2 === 0 || x === 3 || x === 4) ? (y % 4 < 2 ? [255, 150, 20] : [255, 210, 40]) : NONE));
  fill(setA, 'tassel', (x, y) => ((x === 3 || x === 4) || (y > 4 && Math.abs(x - 3.5) < y - 3.5) ? [255, 255, 255] : NONE));
  fill(setA, 'cloth', () => [255, 255, 255]);
  fill(setA, 'steam', (x, y) => { const d = Math.hypot(x - 3.5, y - 3.5); return d < 3.6 - ((x * 7 + y * 3) % 3) * 0.4 ? [255, 255, 255] : NONE; });
  fill(setA, 'awhite', () => [255, 255, 255]);
  // contact shadow: a 2x2 opaque core in a 4x4 window (texels 2..5): the quad maps s, t from texel centre 2.5 to 5.5,
  // so bilinear filtering turns the 1-bit alpha into a soft rounded blob (propkit.js shadows)
  fill(setA, 'shadow', (x, y) => (x >= 3 && x <= 4 && y >= 3 && y <= 4 ? [255, 255, 255] : NONE));
  // a festoon bulb (round, warm, a dark socket on top)
  fill(setA, 'bulb', (x, y) => { const d = Math.hypot(x - 3.5, y - 4.5); return y < 2 && x >= 3 && x <= 4 ? [60, 56, 50] : d < 2.6 ? [255, 240 - d * 14, 170 - d * 30] : NONE; });
  // a leafy spray (garlands, planter foliage seen from the side): leaves in two greens, a few flowers
  fill(setA, 'leaves', (x, y) => { const k = (x * 7 + y * 13 + x * y) % 11; if (Math.hypot(x - 3.5, y - 3.8) > 3.9 - (k % 3) * 0.3) return NONE; return k === 0 ? [250, 210, 230] : k < 5 ? [96, 150, 70] : [70, 118, 52]; });
  // a cast-iron tree grate (Paris): radial bars in a ring
  fill(setA, 'grate', (x, y) => { const d = Math.hypot(x - 3.5, y - 3.5), a = Math.atan2(y - 3.5, x - 3.5); return d > 1.3 && d < 4.2 && (d > 3.6 || Math.abs(((a / (Math.PI / 6)) % 1 + 1) % 1 - 0.5) > 0.25) ? [255, 255, 255] : NONE; });
  // ---- the two-wheelers / legs texture (cut-outs)
  const wt = new Float32Array(W * H * 4);
  const setW = (x, y, c, a = 255) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return; const o = (y * W + x) * 4; wt[o] = c[0]; wt[o + 1] = c[1]; wt[o + 2] = c[2]; wt[o + 3] = a; };
  const line = (x0, y0, x1, y1, c, th = 1, ox = 0, oy = 0) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2) + 1; for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; for (let dy = 0; dy < th; dy++) for (let dx = 0; dx < th; dx++) setW(ox + x + dx - (th - 1) / 2, oy + y + dy - (th - 1) / 2, c); } };
  const ring = (cx, cy, r0, r1, c, ox = 0, oy = 0) => { for (let y = Math.floor(cy - r1); y <= cy + r1; y++) for (let x = Math.floor(cx - r1); x <= cx + r1; x++) { const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy); if (d >= r0 && d <= r1) setW(ox + x, oy + y, c); } };
  { // a bicycle wheel (16x16): a dark tyre ring with a light rim inside, a hub; a scooter tyre: a solid dark disc + hub
    const T = [36, 36, 38], R = [176, 178, 182];
    ring(8, 8, 6.1, 7.9, T); ring(8, 8, 5.2, 6.1, R); ring(8, 8, 0, 1.6, R);
    ring(8, 8, 0, 7.9, T, 16); ring(8, 8, 0, 3.4, [130, 132, 136], 16); ring(8, 8, 0, 1.6, [200, 200, 204], 16);
  }
  { // a glazed panel (16x16) for booths: a 2-texel frame (white: the vertex colour paints it), clear glass (cut out) with
    // a mullion at 40 % height; glass2: the same with faint reflection streaks
    for (const ox of [32, 48]) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const frame = x < 2 || x > 13 || y < 2 || y > 13 || (y >= 9 && y <= 10);
      const streak = ox === 48 && !frame && Math.abs((x + y) - 12) < 1.2;
      if (frame) setW(ox + x, y, [255, 255, 255]); else if (streak) setW(ox + x, y, [220, 236, 244]);
    }
  }
  { // chair legs (16x16 at 0,16): two legs splayed out, a stretcher; table legs (16x16 at 16,16)
    const F = [255, 255, 255];
    line(3, 0, 1, 15, F, 1.6, 0, 16); line(12, 0, 14, 15, F, 1.6, 0, 16); line(2.5, 4, 12.5, 4, F, 1, 0, 16);
    line(7.5, 0, 7.5, 13, F, 2, 16, 16); line(3, 15, 12, 15, F, 1.5, 16, 16);
  }
  { // two spoked cart wheels (24x16 at 32,16)
    const T = [60, 46, 36], G2 = [150, 120, 90];
    for (const cx of [5.5, 18.5]) { ring(cx, 8, 4.2, 5.6, T, 32, 16); line(cx - 4.5, 8, cx + 4.5, 8, G2, 1, 32, 16); line(cx, 3.5, cx, 12.5, G2, 1, 32, 16); line(cx - 3, 5, cx + 3, 11, G2, 1, 32, 16); line(cx - 3, 11, cx + 3, 5, G2, 1, 32, 16); ring(cx, 8, 0, 1.2, T, 32, 16); }
  }
  for (let y = 24; y < 32; y++) for (let x = 56; x < 64; x++) setW(x, y, [255, 255, 255]);
  const dilate = (buf) => {
    for (let pass = 0; pass < 3; pass++) {
      const src = buf.slice();
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        if (src[o + 3] >= 128 || src[o + 3] === 1) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H || ((xx >> 3) !== (x >> 3) && false)) continue;
          const q = (yy * W + xx) * 4;
          if (src[q + 3] >= 128 || src[q + 3] === 1) { r += src[q]; g += src[q + 1]; b += src[q + 2]; n++; }
        }
        if (n) { buf[o] = r / n; buf[o + 1] = g / n; buf[o + 2] = b / n; buf[o + 3] = 1; } // (1: coloured, still transparent)
      }
    }
    return buf;
  };
  dilate(al); dilate(wt);
  // ---- the detail atlas (opaque): painted fronts, lit from the upper left, baked occlusion at the edges
  const dt = new Float32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { dt[i * 4] = dt[i * 4 + 1] = dt[i * 4 + 2] = 255; dt[i * 4 + 3] = 255; }
  const setD = (x, y, c) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const o = (y * W + x) * 4; dt[o] = c[0]; dt[o + 1] = c[1]; dt[o + 2] = c[2]; dt[o + 3] = 255; };
  const fillD = (name, fn) => { const [x0, y0, w, h] = reg(name); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = fn(x, y, w, h); if (c) setD(x0 + x, y0 + y, c); } };
  const HL = [[220, 50, 40], [40, 110, 200], [250, 200, 40], [60, 160, 80], [245, 245, 240], [150, 90, 50], [230, 120, 40], [120, 60, 160]];
  // a drinks vending machine's front (16 x 32): a lit display of three rows of cans and bottles with their price
  // buttons, the coin / note panel, the dark take-out flap, a kick plate. The cabinet colour is the vertex colour of
  // the other faces; this face is drawn white.
  fillD('vend2', (x, y) => {
    if (x === 0 || x === 15) return [200, 200, 198];
    if (y <= 1) return [236, 240, 244];
    if (y <= 19) {
      const row = Math.floor((y - 2) / 6), ry = (y - 2) % 6;
      if (ry === 5) return (x % 2 === 0 && x > 1 && x < 14) ? [60, 200, 90] : [210, 214, 218]; // buttons
      if (ry === 0) return [250, 250, 246];
      const slot = Math.floor((x - 1) / 2), col = HL[(slot * 3 + row * 5 + (row === 1 ? 2 : 0)) % HL.length];
      if ((x - 1) % 2 === 1) return [236, 240, 244];
      const bottle = (slot + row) % 3 === 0;
      if (bottle && ry === 1) return [240, 240, 236];
      return K(col, ry === 4 ? 0.82 : 1);
    }
    if (y <= 23) return x >= 10 && x <= 13 && y >= 20 && y <= 22 ? (y === 21 && x === 11 ? [30, 30, 32] : [90, 94, 100]) : x <= 7 && y === 21 ? [40, 44, 50] : [176, 180, 186];
    if (y <= 28) return y === 24 ? [120, 124, 130] : x >= 2 && x <= 13 ? (y === 25 ? [70, 74, 80] : [30, 32, 36]) : [176, 180, 186];
    return [96, 98, 102];
  });
  // an air conditioner's outdoor unit (16 x 16): off-white casing, a round fan grille (dark, with two light rings and
  // a hub), louvres on the right
  fillD('acfan', (x, y) => {
    const d = Math.hypot(x - 6.5, y - 8);
    if (x === 0 || y === 0) return [250, 250, 246];
    if (x === 15 || y === 15) return [170, 172, 170];
    // (the grille as horizontal bars two texels apart, a light hub: thin rings shimmered into diamonds)
    if (d < 5.6) { if (d < 1.5) return [196, 196, 192]; return y % 2 === 0 ? [92, 94, 96] : [46, 48, 50]; }
    if (d < 6.3) return [200, 200, 196];
    if (x >= 13) return y % 2 ? [190, 190, 186] : [226, 226, 222];
    return [236, 236, 230];
  });
  // posters pasted on a wall (16 x 16): four posters, big calm blocks (seen blurred), slightly torn corners
  const PC = [[230, 70, 50], [250, 210, 70], [60, 120, 200], [240, 240, 232], [40, 40, 44], [90, 170, 100]];
  fillD('posters', (x, y) => {
    const qx = x >> 3, qy = y >> 3, lx = x & 7, ly = y & 7, q = qx + qy * 2, a = PC[(q * 2 + 1) % 6], b = PC[(q * 3 + 3) % 6];
    if ((lx === 7 && ly === 0) || (lx === 0 && ly === 7 && q % 2)) return [196, 186, 170];
    if (ly < 2) return b;
    if (ly >= 5) return ly === 6 && lx >= 1 && lx <= 5 ? K(b, 0.85) : [236, 232, 220];
    return lx >= 1 && lx <= 6 ? a : [236, 232, 220];
  });
  // a manhole cover (16 x 16, mapped on a disc): Japan's municipal art (a flower on blue with a white rim), elsewhere
  // plain cast iron with a hatch pattern
  const jp = iso === 'JP';
  fillD('manhole', (x, y) => {
    const d = Math.hypot(x - 7.5, y - 7.5), a = Math.atan2(y - 7.5, x - 7.5);
    if (d > 7.2) return [70, 70, 72];
    if (d > 6.2) return jp ? [210, 206, 196] : [96, 96, 98];
    if (!jp) return ((x + y) % 4 < 2) !== ((x - y + 16) % 4 < 2) ? [84, 84, 86] : [112, 112, 114];
    const petal = d < 4.6 && d > 1.2 && Math.cos(a * 5) > 0.1 - (d - 1.2) * 0.1;
    return d < 1.3 ? [250, 210, 60] : petal ? [240, 150, 180] : [60, 110, 170];
  });
  // nobori banners (two of 8 x 16): a coloured stripe at the pole, blocks of "characters" down the middle
  fillD('nobori', (x, y) => {
    const b = x >> 3, lx = x & 7, inv = b === 1;
    const base = inv ? [214, 40, 36] : [248, 246, 238], ink = inv ? [252, 250, 240] : [30, 34, 60];
    if (lx === 0) return inv ? [250, 250, 245] : [214, 40, 36];
    if (y === 0 || y === 15) return K(base, 0.8);
    const gy = (y - 1) % 4;
    if (gy < 3 && lx >= 2 && lx <= 5 && ((lx + gy * 3 + y + b) % 3 !== 0)) return ink;
    return base;
  });
  // a kiosk's window (16 x 16): shelves of packets and bottles behind glass, a reflection streak
  // (calm: mostly pale packets and papers in 3-4 texel blocks with a few colour accents; seen through glass)
  const KW = [[236, 230, 214], [214, 200, 170], [200, 80, 60], [236, 230, 214], [90, 130, 180], [226, 214, 190], [230, 190, 70], [236, 230, 214], [120, 160, 110]];
  fillD('kioskwin', (x, y) => {
    if (y % 8 === 7) return [120, 112, 100];
    if (y % 8 === 0) return [70, 74, 80];
    if (x + y === 13 || x + y === 14) return [214, 228, 236];
    const c = KW[(Math.floor(x / 4) * 2 + Math.floor(y / 8) * 5 + (x >> 3)) % KW.length];
    return K(c, (x % 4) === 3 ? 0.8 : 1);
  });
  // a kilim / Berber rug (16 x 16): border, field, two stepped diamonds
  const ka = accent, kb = [40, 56, 110], kc = [236, 220, 180];
  fillD('kilim', (x, y) => {
    if (x === 0 || x === 15 || y === 0 || y === 15) return K(ka, 0.7);
    if (x === 1 || x === 14 || y === 1 || y === 14) return kc;
    const d = Math.abs(x - 7.5) + Math.abs((y % 8) - 3.5) * 1.6;
    return d < 2.2 ? kc : d < 4 ? kb : d < 5 ? kc : ka;
  });
  const enc = (buf) => { const v = new Uint16Array(W * H); for (let i = 0; i < W * H; i++) v[i] = rgba5551(buf[i * 4], buf[i * 4 + 1], buf[i * 4 + 2], buf[i * 4 + 3]); return { fmt: 'rgba16', w: W, h: H, bytes: u16be(v) }; };
  void pick; void pcols;
  const rect = (name) => { const [, bx, by, bw, bh] = REGIONS[name] || REGIONS.white; return [bx * 8 + 0.5, by * 8 + 0.5, (bx + bw) * 8 - 0.5, (by + bh) * 8 - 0.5]; };
  return { opaque: enc(op), alpha: enc(al), wheels: enc(wt), detail: enc(dt), rect, white: [4, 4], awhite: [7 * 8 + 4, 2 * 8 + 4], prayerCols: pcols, isAlpha: (name) => (REGIONS[name] || [])[0] !== 'o', atlasOf: (name) => (REGIONS[name] || ['o'])[0] };
}

// kerb paint: an 8x4 RGBA16 stripe texture (wraps along s): colour A then B, 4 texels each
export function kerbPaintTexture(a, b) {
  const v = new Uint16Array(32);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) { const c = x < 4 ? a : b; v[y * 8 + x] = rgba5551(c[0], c[1], c[2], 255); }
  return { fmt: 'rgba16', w: 8, h: 4, bytes: u16be(v) };
}
