// Where on Earth a scene is: country (offline lookup, data/countries.js from Natural Earth), its architectural
// culture, dominant religion (for landmark forms), climate (latitude + the photo: green / sand / snow), and
// geographic overlays that cut across borders (the Alps, the North-Sea brick belt, the Sahara, the Andes).
// Used by archfamily.js / bstyle.js for building styles; anyone may use it (pure functions, no state).
import { RES, NX, NY, CODES, DATA } from './data/countries.js';

let rows = null;
function decode() {
  const bin = typeof atob === 'function' ? atob(DATA) : Buffer.from(DATA, 'base64').toString('binary');
  const out = [];
  let p = 0;
  for (let j = 0; j < NY; j++) {
    const row = [];
    let i = 0;
    while (i < NX) {
      const c = bin.charCodeAt(p++);
      let n = 0, sh = 0, b;
      do { b = bin.charCodeAt(p++); n |= (b & 127) << sh; sh += 7; } while (b & 128);
      row.push(i, c); // (start, code)
      i += n;
    }
    out.push(row);
  }
  return out;
}
function cellCode(i, j) {
  if (!rows) rows = decode();
  if (j < 0 || j >= NY) return 0;
  i = ((i % NX) + NX) % NX;
  const r = rows[j];
  let c = 0;
  for (let k = 0; k < r.length && r[k] <= i; k += 2) c = r[k + 1];
  return c;
}

// ISO 3166 alpha-2 code of the country at (lat, lon); at sea the nearest land within ~maxKm, else null
export function countryAt(lat, lon, maxKm = 400) {
  const i0 = Math.floor((lon + 180) / RES), j0 = Math.floor((90 - lat) / RES);
  const c0 = cellCode(i0, j0);
  if (c0) return CODES[c0];
  const maxR = Math.ceil(maxKm / (RES * 111));
  for (let r = 1; r <= maxR; r++) {
    const votes = new Map();
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const c = cellCode(i0 + di, j0 + dj);
      if (c) votes.set(c, (votes.get(c) || 0) + 1);
    }
    if (votes.size) return CODES[[...votes].sort((a, b) => b[1] - a[1])[0][0]];
  }
  return null;
}

// ---- cultures: architectural traditions (what ordinary buildings look like) -------------------------------
const CULT = {
  jp: 'JP', kr: 'KR KP', cn: 'CN TW MN', hk: 'HK MO',
  sea: 'TH VN LA KH MM MY SG ID PH BN TL',
  sa: 'IN PK BD LK NP BT MV AF',
  mena: 'EG SA YE IQ SY JO LB PS IL IR LY SD KW',
  gulf: 'AE QA BH OM',
  maghreb: 'MA DZ TN MR EH',
  tr: 'TR AZ',
  africa: 'NG GH CI SN ML BF NE TD CM CF CG CD GA GQ BJ TG LR SL GN GW GM KE TZ UG RW BI ET ER DJ SO SS AO ZM ZW MW MZ MG KM SC MU CV ST',
  southafrica: 'ZA NA BW LS SZ',
  latam: 'MX GT BZ HN SV NI CR PA CU DO HT JM PR TT BS BB CO VE EC PE BO PY UY AR CL BR GY SR GF',
  us: 'US', ca: 'CA',
  anz: 'AU NZ',
  pacific: 'FJ PG SB VU NC PF WS TO KI FM MH PW',
  ru: 'RU BY UA KZ UZ TM KG TJ MD AM GE',
  cee: 'PL CZ SK HU RO BG RS HR SI BA ME MK AL XK LT LV EE',
  central: 'DE AT CH LI',
  fr: 'FR BE LU MC',
  nl: 'NL',
  uk: 'GB IE IM JE GG',
  nordic: 'NO SE FI DK IS GL FO AX SJ',
  med: 'IT ES PT GR MT CY SM VA AD GI',
};
const CULTURE_OF = new Map();
for (const [k, list] of Object.entries(CULT)) for (const c of list.split(' ')) CULTURE_OF.set(c, k);
// dominant religion's building tradition (for places of worship)
const REL = {
  islam: 'EG SA YE IQ SY JO LB PS IR LY SD KW AE QA BH OM MA DZ TN MR EH TR AZ PK BD AF MV ID MY BN SN ML NE ' +
    'GM GN SO DJ KM TM UZ KG TJ KZ AL XK BA',
  buddhist: 'TH LA KH MM LK BT MN',
  eastasian: 'JP KR CN TW HK MO VN SG KP',
  hindu: 'IN NP',
  orthodox: 'RU BY UA MD RO BG RS ME MK GR CY GE AM ET',
};
const RELIGION_OF = new Map();
for (const [k, list] of Object.entries(REL)) for (const c of list.split(' ')) RELIGION_OF.set(c, k);
const LEFT_TRAFFIC = new Set('GB IE JP AU NZ IN PK BD LK NP BT TH MY SG ID BN HK MO KE TZ UG ZA NA BW ZW ZM MW MZ LS SZ JM BS BB TT GY SR MT CY MU SC FJ PG SB WS TO MV TL'.split(' '));

// geographic overlays [name, south, west, north, east] (cultures within them build differently)
const OVERLAYS = [
  ['alps', 45.7, 5.8, 47.9, 16.2],
  ['brickbelt', 51.6, 3.2, 56.0, 14.8],     // North-Sea / Baltic brick: Flanders, the Netherlands, north Germany, Denmark
  ['brickbelt', 53.5, 14.8, 55.2, 23.0],    // Baltic coast
  ['sahara', 15.5, -17, 32.0, 34.0],
  ['arabia', 12.5, 34.0, 32.0, 60.0],
  ['andes', -35, -76, 6, -64],
  ['himalaya', 26.8, 72, 36.5, 97],
  ['us_southwest', 31, -118, 38, -103],
  ['us_northeast', 38.5, -80.6, 47.5, -66.8],
  ['atacama', -30, -76, -3.5, -69.5],       // the coastal desert (Lima, Antofagasta)
];

// photo statistics of the scene's ground image: fractions of green, sand, snow-white, water-blue pixels
export function photoStats(scene) {
  const img = scene?.ground?.image;
  if (!img || !img.data) return { green: 0.2, sand: 0.1, snow: 0, n: 0 };
  const d = img.data, n = img.width * img.height;
  const step = Math.max(1, Math.floor(n / 40000));
  let g = 0, s = 0, w = 0, k = 0;
  for (let p = 0; p < n; p += step) {
    const r = d[p * 4], gg = d[p * 4 + 1], b = d[p * 4 + 2];
    k++;
    if (gg > r * 1.04 && gg > b * 1.08 && gg > 50) g++;
    else if (r > 150 && r > b * 1.25 && gg > b * 1.1 && r - b < 110 && r >= gg) s++;
    if (r > 215 && gg > 215 && b > 220) w++;
  }
  return { green: g / k, sand: s / k, snow: w / k, n: k };
}

// everything about the place at once
export function placeOf(scene) {
  const bb = scene?.bbox || { south: 0, west: 0, north: 0, east: 0 };
  const lat = (bb.south + bb.north) / 2, lon = (bb.west + bb.east) / 2;
  const iso = countryAt(lat, lon) || null;
  const culture = (iso && CULTURE_OF.get(iso)) || (Math.abs(lat) > 60 ? 'nordic' : 'world');
  const religion = (iso && RELIGION_OF.get(iso)) || 'christian';
  const overlays = OVERLAYS.filter(([, s, w, n, e]) => lat >= s && lat <= n && lon >= w && lon <= e).map((o) => o[0]);
  const ph = photoStats(scene);
  const alat = Math.abs(lat);
  // climate: latitude bands, made arid by a dry photo or a desert overlay, polar by high latitude
  let climate = alat < 23 ? 'tropical' : alat < 35 ? 'subtropical' : alat < 55 ? 'temperate' : alat < 66 ? 'boreal' : 'polar';
  const dryPhoto = ph.green < 0.06 && ph.sand > 0.12;
  if (overlays.includes('sahara') || overlays.includes('arabia') || overlays.includes('atacama') || overlays.includes('us_southwest') ||
    (dryPhoto && alat < 45)) climate = 'arid';
  if (overlays.includes('alps') || overlays.includes('himalaya')) climate = alat > 40 ? 'alpine' : climate;
  // the buildings' density: buildings per hectare and the share of the area they cover
  const W = scene?.sizeMeters?.w || 300, H = scene?.sizeMeters?.h || 300;
  let cover = 0, tall = 0, nB = 0;
  const hs = [];
  for (const b of scene?.buildings || []) {
    if (!b.outline || b.outline.length < 3) continue;
    let a = 0;
    for (let i = 0; i < b.outline.length; i++) { const p = b.outline[i], q = b.outline[(i + 1) % b.outline.length]; a += p[0] * q[1] - q[0] * p[1]; }
    a = Math.abs(a) / 2;
    cover += a; nB++; hs.push(b.height || 8);
    if ((b.height || 0) > 40) tall++;
  }
  hs.sort((a, b) => a - b);
  const density = { cover: cover / (W * H), perHa: nB / ((W * H) / 10000), medianH: hs.length ? hs[hs.length >> 1] : 0, towers: tall,
    meanArea: nB ? cover / nB : 0 };
  const urban = density.cover > 0.28 ? 'dense' : density.cover > 0.12 ? 'urban' : density.cover > 0.03 ? 'suburban' : 'rural';
  return { lat, lon, iso, culture, religion, overlays, climate, photo: ph, density, urban, leftTraffic: !!(iso && LEFT_TRAFFIC.has(iso)),
    hemisphere: lat < 0 ? 'south' : 'north' };
}

export const cultureOf = (iso) => CULTURE_OF.get(iso) || 'world';
export const religionOf = (iso) => RELIGION_OF.get(iso) || 'christian';
