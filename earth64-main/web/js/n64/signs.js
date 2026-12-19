// Signs in the level, in the right language and script for the place (docs/knowledge/engineering/signs.md):
//   - shop fascias over the ground floor at each real POI (OSM / Overture names, scene.pois), on the street wall
//     nearest the POI; generic fill-ins from the culture's shopNames / vocab where OSM has few, by shops.density
//   - projecting blade signs (vertical CJK text in Japan, Korea, China, Taiwan, Hong Kong; a small hanging board
//     elsewhere) where the culture uses them (shops.blade), lit signs where it uses neon / light boxes (shops.neon)
//   - street-name plates at junctions, on the corner building's wall or on a pole (culture streetSign: colours, mount)
//   - house numbers (scene.addresses) and STOP signs in the local language (traffic.stop)
// Text: text.js (HarfBuzz + Noto subsets, CJK packs); languages: culture.js. Every sign is a textured quad (CI4,
// 4096 texels max, inside TMEM with its palette), lifted off its wall, drawn only nearby (chunk class 'sg' / 'sn').
// No collision on sign boards (thin boards would snag Mario); sign poles get thin walls like lamp posts.
//
//   const S = await prepareSigns(scene, { log })                       (async: culture file + fonts; never throws)
//   const plan = planSigns(S, { scene, blds, P, G, light, log })        (before buildBuildings: sets b.realSigns ...)
//   ctx.signEdge / ctx.signEmit = signHooks(plan)                       (buildings.js calls them per wall / building)
//   streetSigns(plan, {...})                                            (poles: street names, STOP)
//   lintSigns(plan) -> [problems]                                       (placement checks, also run by the tests)
import { loadTextEngine, scriptsIn, mainScript, CJK } from './text.js';
import { toIndic, TRANSLIT_SCRIPTS } from './translit.js';
import { loadCulture, resolveLanguages, cultureForRegion, localDigits, hanFor, scriptsNeeded, vocabFor, signKeyOf, streetSignMount, hexColor, scriptMatches } from './culture.js';
import { placeOf } from './worldregion.js';
import { registerPlaceholder } from './texlib.js';
import { pointInPolygon } from './geom.js';

const hash32 = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return h >>> 0; };
const rnd = (s) => hash32(s) / 4294967296;
const CJK_SIGN_COUNTRIES = new Set(['JP', 'KR', 'KP', 'CN', 'TW', 'HK', 'MO']);
// default shop sign colours when the culture has none
const DEFAULT_COLORS = ['#b3261e', '#1f4e9c', '#1b6e3a', '#f2c230', '#222222', '#ffffff', '#d9531e', '#6a2c91'];

// ---- preparation (async) ---------------------------------------------------------------------------------------------
/** Culture + languages + the fonts the place needs. null when the text engine cannot load (signs are then left out). */
export async function prepareSigns(scene, { log = () => {}, loadAsset, stubs } = {}) {
  const t0 = Date.now();
  try {
    const place = placeOf(scene);
    const C0 = await loadCulture(place.iso, { ...(loadAsset ? { loadAsset: (r) => loadAsset(r) } : {}), ...(stubs != null ? { stubs } : {}) });
    // the scripts of the real names around (POIs + streets)
    const nameScripts = new Map();
    const count = (s) => { for (const [k, v] of scriptsIn(s)) nameScripts.set(k, (nameScripts.get(k) || 0) + v); };
    for (const p of scene.pois || []) if (p.name) count(p.name);
    for (const r of scene.roads || []) if (r.name) count(r.name);
    const L = resolveLanguages(C0, place, nameScripts);
    const C = cultureForRegion(C0, L.regionData);
    const han = hanFor(place.iso, nameScripts, L.langs);
    const scripts = scriptsNeeded(L, nameScripts, C);
    const T = await loadTextEngine({ scripts, han, log, ...(loadAsset ? { loadAsset } : {}) });
    const S = { T, C, L, place, iso: place.iso, han, nameScripts, prepMs: Date.now() - t0 };
    log(`signs: ${place.iso || '??'} culture ${C ? (C.stub ? 'stub' : 'file') : 'none'}, languages ${L.langs.map((l) => l.code + ':' + l.script).join(' ')}${L.region ? ' (' + L.region + ')' : ''}, bilingual ${L.bilingual}, fonts ${T.keys.join(',')} (${(T.loadedBytes / 1024).toFixed(0)} KB, ${S.prepMs} ms)`);
    return S;
  } catch (e) {
    log(`signs: off (${e.message})`);
    return null;
  }
}

// ---- texts ---------------------------------------------------------------------------------------------------------
// a name that already holds two languages ("亞皆老街 Argyle Street", "שוק הכרמל Carmel Market"): its two parts, split
// where the script changes at a space (each part with at least 2 letters of its own script), else null
export function splitBilingual(name) {
  const words = String(name || '').split(' ').filter(Boolean);
  if (words.length < 2) return null;
  const sc = (w) => mainScript(w);
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const sa = sc(a), sb = sc(b);
    if (!sa || !sb || sa === sb) continue;
    const cjk = (x) => /^(Hani|Hira|Kana|Hang)$/.test(x);
    if (cjk(sa) && cjk(sb)) continue;
    // every word of each part in its part's script (or neutral)
    if (words.slice(0, i).every((w) => !sc(w) || sc(w) === sa || (cjk(sa) && cjk(sc(w)))) && words.slice(i).every((w) => !sc(w) || sc(w) === sb || (cjk(sb) && cjk(sc(w))))) {
      const n = (t, s0) => { let k = 0; for (const [s1, v] of scriptsIn(t)) if (s1 === s0 || (cjk(s0) && cjk(s1))) k += v; return k; };
      if (n(a, sa) >= 2 && n(b, sb) >= 2) return [a, b];
    }
  }
  return null;
}

// the texts of a POI's sign: [{ text, lang }] lines in sign order (null: nothing we can draw)
function poiLines(S, poi) {
  const { T, L, C } = S;
  const lines = [];
  const ok = (t) => t && T.covers(t);
  const parts = L.bilingual !== 'none' ? splitBilingual(poi.name) : null;
  if (parts && parts.every(ok)) {
    for (const t of parts) lines.push({ text: t, lang: langOfText(L, t) });
  } else if (ok(poi.name)) {
    lines.push({ text: poi.name, lang: langOfText(L, poi.name) });
    if (L.bilingual !== 'none' && L.langs.length > 1 && poi.names) {
      for (const l of L.langs) {
        const alt = poi.names[l.code] || (l.code === 'zh' ? poi.names['zh-Hant'] || poi.names['zh-Hans'] : null);
        if (alt && alt !== poi.name && !poi.name.includes(alt) && ok(alt) && !scriptMatches(l.script, mainScript(poi.name) || '')) { lines.push({ text: alt, lang: l.code }); break; }
      }
    }
  } else if (ok(poi.latin)) lines.push({ text: poi.latin, lang: 'en' });
  if (!lines.length) {
    const w = vocabFor(C, signKeyOf(poi), L).filter((x) => ok(x.text));
    if (w.length) { lines.push({ text: w[0].text, lang: w[0].lang }); if (L.bilingual !== 'none' && w[1]) lines.push({ text: w[1].text, lang: w[1].lang }); }
  }
  // the order of the place's languages (a bilingual sign shows the primary language on top / first)
  const rank = (ln) => { const sc = mainScript(ln.text); const i = L.langs.findIndex((l) => sc && scriptMatches(l.script, sc)); return i < 0 ? 99 : i; };
  lines.sort((a, b) => rank(a) - rank(b));
  return lines.length ? lines : null;
}
function langOfText(L, t) { const sc = mainScript(t); const l = L.langs.find((x) => sc && scriptMatches(x.script, sc)); return l ? l.code : null; }
// a generic fill-in sign: a plausible local business name, else a shop-type word
const FILL_KEYS = ['restaurant', 'cafe', 'pharmacy', 'convenience', 'bakery', 'hairdresser', 'clothes', 'phone_shop', 'bank', 'bar', 'laundry', 'shoes', 'butcher', 'fast_food', 'hotel'];
export function fillLines(S, seed) {
  const { C, L, T } = S;
  if (!C) return null;
  // a region with its own sign language (Maharashtra: Marathi first): the country's shop names are in another
  // language of the same script (Hindi), so only their Latin ones stay; the local line comes from the vocab, stacked
  // with its second language as the region wants
  const region = L.regionData;
  const regional = !!(region && !region.shopNames && region.languages?.length && C.languages?.[0] && region.languages[0] !== C.languages[0].code);
  let names = (C.shopNames || []).filter((n) => typeof n === 'string' && T.covers(n));
  if (regional) names = names.filter((n) => mainScript(n) === 'Latn');
  if (names.length && rnd(seed + 'n') < (regional ? 0.3 : 0.65)) { const t = names[hash32(seed) % names.length]; return [{ text: t, lang: langOfText(L, t) }]; }
  const keys = regional ? [...Object.keys(region.vocab || {}).filter((k) => FILL_KEYS.includes(k)), ...FILL_KEYS] : FILL_KEYS;
  for (let k = 0; k < 4; k++) {
    const key = regional && k === 0 && keys.length > FILL_KEYS.length && rnd(seed + 'rk') < 0.5 ? keys[0] : keys[hash32(seed + 'k' + k) % keys.length];
    const w = vocabFor(C, key, L).filter((x) => T.covers(x.text));
    if (w.length) return Object.assign(L.bilingual !== 'none' && w[1] ? [{ text: w[0].text, lang: w[0].lang }, { text: w[1].text, lang: w[1].lang }] : [{ text: w[0].text, lang: w[0].lang }], { key });
  }
  return names.length ? [{ text: names[hash32(seed) % names.length] }] : null;
}

// ---- colours ---------------------------------------------------------------------------------------------------------
const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
const dark = (c, k) => c.map((v) => Math.round(v * k));
function shopStyle(S, seed, lit) {
  const cols = ((S.C?.shops?.colors || []).map(hexColor).filter(Boolean));
  const pal = cols.length >= 2 ? cols : DEFAULT_COLORS.map(hexColor);
  const a = pal[hash32(seed + 'c') % pal.length];
  let b = pal[hash32(seed + 'd') % pal.length];
  // a light board with coloured letters, or a coloured board with white / black letters
  if (lum(a) > 200 && lum(b) > 170) b = [30, 30, 34];
  const inverse = rnd(seed + 'i') < 0.3 && lum(b) < 150;
  const bg = inverse ? [245, 243, 236] : a;
  let fg = inverse ? b : (lum(a) > 150 ? [24, 24, 28] : [250, 250, 246]);
  if (Math.abs(lum(fg) - lum(bg)) < 90) fg = lum(bg) > 128 ? [20, 20, 24] : [252, 252, 250];
  return { bg, fg, halo: lit ? dark(bg, 0.55) : null, border: { color: lum(bg) > 128 ? dark(bg, 0.6) : [Math.min(255, bg[0] + 50), Math.min(255, bg[1] + 50), Math.min(255, bg[2] + 50)], px: 1 }, gradient: lit ? 0.35 : 0 };
}

// ---- texture registry --------------------------------------------------------------------------------------------------
function signTexture(plan, spec, kind, out = null) {
  const key = JSON.stringify([spec.w, spec.h, spec.bg, spec.fg, spec.halo, spec.border, spec.shape, spec.vertical, spec.gradient, spec.lines.map((l) => l.text)]);
  if (plan.tex.has(key)) return plan.tex.get(key);
  const t0 = Date.now();
  const img = plan.S.T.paint(spec);
  plan.stats.paintMs += Date.now() - t0;
  let name = null;
  if (out) out.fit = img ? img.fit : null;
  if (img) {
    name = `sg/${kind}${hash32(key).toString(36)}`;
    const alpha = !!(spec.shape && spec.shape !== 'rect');
    registerPlaceholder(name, { file: null, n64: { format: 'ci4', w: spec.w, h: spec.h }, wrap: 'clamp', meters: [1, 1], tint: false, alpha, placeholder: true }, () => img);
    plan.texInk.set(name, { box: img.inkBox, w: spec.w, h: spec.h });
    plan.stats.textures++;
  } else plan.stats.unfit++;
  plan.tex.set(key, name);
  return name;
}

// ---- planning --------------------------------------------------------------------------------------------------------
/**
 * Before buildBuildings: POIs to their buildings, the junctions' street names, what each building may carry.
 * blds: prepared buildings (outer in units). G: the semantic ground (roads, junctions in metres) or null.
 */
export function planSigns(S, { scene, blds, P, G = null, log = () => {}, maxSigns = 320 } = {}) {
  const U = P.U;
  const plan = { S, P, U, blds, G, placed: [], tex: new Map(), texInk: new Map(), wallBoxes: [], bands: [], wallTargets: [], stats: { fascia: 0, blade: 0, fill: 0, poi: 0, plates: 0, poles: 0, stops: 0, numbers: 0, textures: 0, unfit: 0, paintMs: 0, poiNoWall: 0 }, maxSigns, count: 0 };
  const C = S.C;
  plan.density = C?.shops?.density ?? 0;
  plan.blade = C?.shops?.blade ?? (CJK_SIGN_COUNTRIES.has(S.iso) ? 0.35 : 0);
  plan.neon = C?.shops?.neon ?? (CJK_SIGN_COUNTRIES.has(S.iso) ? 0.25 : 0);
  plan.cjkBlades = CJK_SIGN_COUNTRIES.has(S.iso) || S.L.langs[0] && /^(Jpan|Kore|Hans|Hant)$/.test(S.L.langs[0].script);
  // every building: the engine owns the signs (fdetail / worlddetail leave out their letterless boards)
  for (const b of blds) { b.realSigns = true; b._signEdges = []; b.signPois = []; }
  // POIs -> the building they are in, or the nearest one within 6 m (POIs are often mapped at the door)
  const grid = new Map(), GS = 3000;
  blds.forEach((b, i) => { for (let gx = Math.floor(b.x0 / GS); gx <= Math.floor(b.x1 / GS); gx++) for (let gz = Math.floor(b.z0 / GS); gz <= Math.floor(b.z1 / GS); gz++) { const k = gx + ',' + gz; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); } });
  const near = (x, z) => { const out = new Set(); for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const i of grid.get(`${Math.floor(x / GS) + dx},${Math.floor(z / GS) + dz}`) || []) out.add(i); return [...out].map((i) => blds[i]); };
  plan.near = near;
  plan.inBuilding = (x, z, pad = 0, except = null) => near(x, z).some((b) => b !== except && x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad && pointInPolygon(x, z, b.outer, b.holes));
  for (const poi of scene.pois || []) {
    const x = poi.x * U, z = poi.z * U;
    let best = null, bd = 6 * U;
    for (const b of near(x, z)) {
      if (b.lm) continue;
      if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && pointInPolygon(x, z, b.outer, b.holes)) { best = b; bd = 0; break; }
      const d = distRing(x, z, b.outer);
      if (d < bd) { bd = d; best = b; }
    }
    if (best) best.signPois.push({ poi, x, z });
  }
  // busy streets (fill-in signs at full density): near real POIs or along main roads; quiet ones (housing estates,
  // back lanes) get a quarter of it
  const busyGrid = new Map(), BG = 20 * U;
  const mark = (x, z, w) => { const k = `${Math.floor(x / BG)},${Math.floor(z / BG)}`; busyGrid.set(k, (busyGrid.get(k) || 0) + w); };
  for (const p of scene.pois || []) mark(p.x * U, p.z * U, 1);
  for (const ri of G?.roads || []) {
    if (!ri.drivable || !/^(trunk|primary|secondary|tertiary)/.test(ri.kind)) continue;
    for (let k = 0; k + 1 < ri.pts.length; k++) {
      const a = ri.pts[k], c = ri.pts[k + 1], n = Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / 8);
      for (let j = 0; j <= n; j++) mark((a[0] + ((c[0] - a[0]) * j) / n) * U, (a[1] + ((c[1] - a[1]) * j) / n) * U, 2);
    }
  }
  plan.busy = (x, z) => {
    let n = 0;
    const i0 = Math.floor(x / BG), j0 = Math.floor(z / BG);
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) n += busyGrid.get(`${i0 + di},${j0 + dj}`) || 0;
    return n >= 3;
  };
  // street names at junctions (G: the semantic ground)
  if (G && G.junctions) {
    const mount = streetSignMount(C, defaultMount(S));
    plan.mount = mount;
    const seenName = new Map();
    let n = 0;
    for (const J of G.junctions) {
      if (n >= 60) break;
      for (const idx of J.roads || []) {
        const ri = G.roads[idx];
        if (!ri || !ri.drivable || /service|motorway|trunk/.test(ri.kind)) continue;
        let name = ri.r?.name, names = ri.r?.names || null;
        if (!name && C?.streetNames?.length && !/link/.test(ri.kind)) { name = C.streetNames[hash32(`sn${idx}`) % C.streetNames.length]; names = null; }
        if (!name) continue;
        // not the same name on every junction of a long street: every second one at most, 40 m apart
        const prev = seenName.get(name) || [];
        if (prev.some((q) => Math.hypot(q[0] - J.x, q[1] - J.z) < 40)) continue;
        const dir = roadDirAt(ri, J.x, J.z);
        if (!dir) continue;
        prev.push([J.x, J.z]); seenName.set(name, prev);
        const half = Math.max(...ri.L, ...ri.R, 3);
        for (const sgn of [1, -1]) {
          // the corner ahead of the junction on one side: along the road out of the junction, across its kerb
          const along = (J.r || half) + 2.5;
          const ox = J.x + dir[0] * along * sgn, oz = J.z + dir[1] * along * sgn;
          const side = hash32(`${idx}:${J.x | 0}`) & 1 ? 1 : -1;
          const nx = -dir[1] * side, nz = dir[0] * side;
          plan.wallTargets.push({ name, names, ri, J, dir: [dir[0] * sgn, dir[1] * sgn], at: [ox * U, oz * U], side: [nx, nz], half, x: (ox + nx * (half + 1.2)) * U, z: (oz + nz * (half + 1.2)) * U, placed: false });
          n++;
          break;
        }
      }
    }
  }
  log(`signs: plan: ${blds.reduce((a, b) => a + b.signPois.length, 0)} POIs on buildings of ${(scene.pois || []).length}, ${plan.wallTargets.length} street-name signs (${plan.mount || 'no ground'}), density ${plan.density}, blade ${plan.blade}, neon ${plan.neon}`);
  return plan;
}
function defaultMount(S) { return /^(FR|BE|LU|MC|AT|CH|DE|IT|ES|PT|NL|CZ|SK|HU|PL|HR|SI|GB|IE|JP)$/.test(S.iso || '') ? 'wall' : 'pole'; }
function distRing(x, z, r) {
  let d = Infinity;
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length], dx = q[0] - p[0], dz = q[1] - p[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / L2));
    d = Math.min(d, Math.hypot(p[0] + dx * t - x, p[1] + dz * t - z));
  }
  return d;
}
function roadDirAt(ri, x, z) {
  let best = null, bd = Infinity;
  for (let s = 0; s + 1 < ri.pts.length; s++) {
    const p = ri.pts[s], q = ri.pts[s + 1], dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz);
    if (len < 0.5) continue;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (len * len)));
    const d = Math.hypot(p[0] + dx * t - x, p[1] + dz * t - z);
    if (d < bd) { bd = d; best = [dx / len, dz / len]; }
  }
  return bd < 15 ? best : null;
}

// ---- the building hooks ----------------------------------------------------------------------------------------------
export function signHooks(plan) {
  return {
    // worlddetail.js asks before hanging an AC box: no box within 1 m of a blade sign of an earlier building
    signNear(edge, d, w, y0, y1) {
      const wb = { p: edge.p, q: edge.q, d, w, y0, y1, dep: 0.36 * plan.U };
      for (const s of plan.placed) if (s.kind === 'blade' && !bladeClear([wb], s.corners[0], s.corners[1], s.corners[0][1], s.corners[3][1], 1.0 * plan.U)) return true;
      return false;
    },
    signEdge(b, edge, f) { if (b._signEdges) b._signEdges.push({ edge, f }); },
    signEmit(b, E) { const t0 = Date.now(); try { return emitBuilding(plan, b, E); } catch (e) { plan.stats.errors = (plan.stats.errors || 0) + 1; plan.lastError = e.stack; return 0; } finally { b._signEdges = []; plan.stats.emitMs = (plan.stats.emitMs || 0) + Date.now() - t0; } },
  };
}

const LEDGE_STYLES = /vienna_stucco|haussmann|mediterranean|plaster_generic|latin_colonial|colonial_arcade|sea_shophouse|british_terrace|us_commercial|brick_warehouse|brownstone|church_stone|artdeco_stone|orthodox|mosque_stone|dutch_canal/;
const FILL_ROLES = new Set(['urban', 'narrow', 'tower', 'slab', 'tiny']);

function emitBuilding(plan, b, E) {
  const edges = b._signEdges || [];
  for (const wb of b._wallBoxes || []) plan.wallBoxes.push(wb);
  for (const bd of b._bands || []) plan.bands.push(bd);
  if (!edges.length || b.lm || b.worship) return 0;
  const { U, S, P } = plan;
  let tris = 0;
  // the slots: boards along each street wall's ground floor
  const slots = [];
  for (const { edge, f } of edges) {
    const { p, q, len, out } = edge;
    const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
    // the highest ground in front of the wall (up to 3 m out: a slope or terrace rising there would hide a board)
    let ground = -Infinity;
    for (const t of [0.1, 0.5, 0.9]) for (const o of [0.5, 1, 2, 3]) ground = Math.max(ground, P.height(p[0] + (q[0] - p[0]) * t + out[0] * o * U, p[1] + (q[1] - p[1]) * t + out[2] * o * U));
    const ledge = LEDGE_STYLES.test(b.style || '') && f.nUp > 0;
    // (a one-storey building: under its eave, clear of the cornice / parapet trim drawn there)
    const top = f.nUp > 0 ? Math.min(f.yGF, f.top) - (ledge ? 0.38 * U : 0.14 * U) : Math.min(f.top, b.eave ?? f.top) - 0.65 * U;
    const margin = (f.corner0 || f.corner1 ? 0.75 : 0.4) * U;
    const usable = len - 2 * margin;
    if (usable < 1.2 * U) continue;
    if (f.awnings && f.nUp > 0) {
      // above the awnings (fdetail.js): the boards where its letterless signs were
      const y0 = f.yGF - 0.47 * U, y1 = y0 + 0.5 * U;
      if (y0 < ground + 2.0 * U || y1 > f.top) continue;
      for (const { k, d } of bayCentresOf(edge, Math.min(edge.bayLen * 0.41, 1.5 * U) + 0.3 * U)) {
        if (k % 4) continue;
        const w = Math.min(edge.bayLen * 0.74, 2.6 * U);
        // (with a string course at the top of the ground floor the board stands proud of it: 0.24 m deep)
        slots.push({ edge, f, d, w, y0, y1, dx, dz, ground, street: f.street, awn: true, lift: (ledge ? 0.3 : 0.06) * U });
      }
      continue;
    }
    const room = top - (ground + 2.35 * U);
    if (room < 0.4 * U) continue;
    const bh = Math.min(0.75 * U, room);
    const n = Math.max(1, Math.round(usable / (5.5 * U)));
    const seg = usable / n;
    for (let k = 0; k < n; k++) slots.push({ edge, f, d: margin + seg * (k + 0.5), w: Math.min(seg * 0.84, 4.2 * U), y0: top - bh, y1: top, dx, dz, ground, street: f.street });
  }
  // street-name plates for the junctions near this building (before the boards: they take the corner)
  for (const T of plan.wallTargets) {
    if (T.placed || plan.mount !== 'wall') continue;
    if (Math.abs(T.x - b.cx) > 40 * U + (b.x1 - b.x0) || Math.abs(T.z - b.cz) > 40 * U + (b.z1 - b.z0)) continue;
    tris += wallPlate(plan, b, E, edges, T);
  }
  // house numbers
  // (a small plate per address on this building's nearest wall: below the boards, beside the door height)
  tris += houseNumbers(plan, b, E, edges);
  if (!slots.length) return tris;
  // POIs: each to the nearest free slot (street walls first)
  const used = new Set();
  const pois = b.signPois.slice(0, 8);
  for (const { poi, x, z } of pois) {
    if (plan.count >= plan.maxSigns) break;
    let best = null, bd = Infinity;
    for (const s of slots) {
      if (used.has(s)) continue;
      const cx = s.edge.p[0] + s.dx * s.d, cz = s.edge.p[1] + s.dz * s.d;
      const d = Math.hypot(cx - x, cz - z) + (s.street ? 0 : 12 * U);
      if (d < bd) { bd = d; best = s; }
    }
    if (!best || bd > 30 * U) { plan.stats.poiNoWall++; continue; }
    const lines = poiLines(S, poi);
    if (!lines) continue;
    best.key = signKeyOf(poi);
    const r = fascia(plan, b, E, best, lines, `${poi.name || poi.type}:${b.id}`);
    if (r) { used.add(best); tris += r; plan.stats.poi++; }
  }
  // fill-ins on the remaining street slots (busy streets: the culture's shop density)
  if (plan.density > 0 && FILL_ROLES.has(b.role || 'urban') && b.signPois.length < 3) {
    for (const s of slots) {
      if (used.has(s) || !s.street || plan.count >= plan.maxSigns) continue;
      const seed = `${b.id}:${s.edge.a0 | 0}:${s.d | 0}`;
      const P0 = at(s, s.d, 3 * plan.U, 0);
      if (rnd(seed) > plan.density * (plan.busy(P0[0], P0[2]) ? 0.75 : 0.18)) continue;
      const lines = fillLines(S, seed);
      if (!lines) break;
      s.key = lines.key || null;
      const r = fascia(plan, b, E, s, lines, seed);
      if (r) { used.add(s); tris += r; plan.stats.fill++; }
    }
  }
  // blade signs beside some boards
  if (plan.blade > 0) {
    let nb = 0;
    for (const s of used) {
      if (nb >= 2 || !s.street || s.awn) continue;
      const seed = `${b.id}:bl:${s.d | 0}`;
      if (rnd(seed) > plan.blade) continue;
      const r = blade(plan, b, E, s, s.lines, seed);
      if (r) { tris += r; nb++; }
    }
  }
  return tris;
}

function bayCentresOf(edge, margin) {
  const out = [];
  if (!(edge.bayLen > 0)) return out;
  const k0 = Math.ceil(edge.a0 / edge.bayLen - 0.5), k1 = Math.floor((edge.a0 + edge.len) / edge.bayLen - 0.5);
  for (let k = k0; k <= k1; k++) { const d = (k + 0.5) * edge.bayLen - edge.a0; if (d > margin && d < edge.len - margin) out.push({ k, d }); }
  return out;
}

// a point on the wall plane: d along the edge, o out of it, height y
const at = (s, d, o, y) => [s.edge.p[0] + s.dx * d + s.edge.out[0] * o, y, s.edge.p[1] + s.dz * d + s.edge.out[2] * o];

// a textured quad facing `nrm`: L (viewer's left) and R corners at bottom y0 / top y1. The viewer's right, seen from the
// front, is (-nrm) x up = (nz, 0, -nx); s runs left -> right, t top -> bottom (so text is never mirrored; lintSigns checks it)
function board(plan, b, E, tex, Lp, Rp, y0, y1, nrm, lit, kind, extra) {
  const t = E.tex(tex);
  if (!t) return 0;
  const mat = E.mat(tex, { cms: 2, cmt: 2, alpha: !!extra?.alpha });
  const A = [Lp[0], y0, Lp[1]], B = [Rp[0], y0, Rp[1]], Cc = [Rp[0], y1, Rp[1]], D = [Lp[0], y1, Lp[1]];
  const col = (P3) => (lit ? [255, 255, 255] : E.col(nrm, P3[0], P3[1], P3[2], 1.05, [1, 1, 1]));
  const w = t.w, h = t.h;
  E.detail('sign');
  const n = E.quad(b, mat, E.V(...A, 0.5, h - 0.5, col(A)), E.V(...B, w - 0.5, h - 0.5, col(B)), E.V(...Cc, w - 0.5, 0.5, col(Cc)), E.V(...D, 0.5, 0.5, col(D)), nrm);
  E.detail(false);
  if (n) {
    // the open view in front of the board's middle (m, up to 4): for the close-up shots and the lint
    const mx = (A[0] + B[0]) / 2, mz = (A[2] + B[2]) / 2;
    let clear = 4, view = 4;
    for (let o = 0.25; o <= 4; o += 0.25) if (plan.inBuilding(mx + nrm[0] * o * plan.U, mz + nrm[2] * o * plan.U, 0, kind === 'blade' ? null : b)) { clear = o - 0.25; break; }
    // (for the close-up shots: street trees in front hide a sign from a camera, not from the street)
    for (let o = 0.25; o <= clear; o += 0.25) { const X = (mx + nrm[0] * o * plan.U) / plan.U, Z = (mz + nrm[2] * o * plan.U) / plan.U; if ((plan.G?.trees || []).some((t) => Math.hypot(t.x - X, t.z - Z) < (t.radius || 2))) { view = o - 0.25; break; } view = o; }
    plan.placed.push({ kind, b: b.id, corners: [A, B, Cc, D], nrm, s: [0, w, w, 0], tex, clear, view: Math.min(view, clear), ...extra });
  }
  return n;
}

// the highest ground within 3 m in front of a point of a wall (a board must clear it, or the slope hides it)
function groundFront(plan, edge, dx, dz, d) {
  let g = -Infinity;
  for (const o of [0.5, 1, 2, 3]) g = Math.max(g, plan.P.height(edge.p[0] + dx * d + edge.out[0] * o * plan.U, edge.p[1] + dz * d + edge.out[2] * o * plan.U));
  return g;
}
// the centre (x, z) of a facade detail box
function boxCentre(wb) {
  const len = Math.hypot(wb.q[0] - wb.p[0], wb.q[1] - wb.p[1]) || 1, dx = (wb.q[0] - wb.p[0]) / len, dz = (wb.q[1] - wb.p[1]) / len;
  return [wb.p[0] + dx * wb.d + dz * wb.dep / 2, wb.p[1] + dz * wb.d - dx * wb.dep / 2];
}
// a projecting blade is seen along the wall: no detail box within `R` of it (any wall of the building) at its height
function bladeClear(boxes, P0, P1, y0, y1, R) {
  for (const wb of boxes) {
    if (!(y0 < wb.y1 + R * 0.3 && y1 > wb.y0 - R * 0.3)) continue;
    const [cx, cz] = boxCentre(wb);
    const ex = P1[0] - P0[0], ez = P1[2] - P0[2], L2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((cx - P0[0]) * ex + (cz - P0[2]) * ez) / L2));
    if (Math.hypot(P0[0] + ex * t - cx, P0[2] + ez * t - cz) < R + wb.w / 2) return false;
  }
  return true;
}
// facade details on the wall (worlddetail.js air-conditioner boxes): a board may not cut into one
function clearOfDetails(b, s, d0, d1, y0, y1, U) {
  for (const wb of b._wallBoxes || []) {
    if (wb.p !== s.edge.p || wb.q !== s.edge.q) continue;
    if (d0 < wb.d + wb.w / 2 + 0.05 * U && d1 > wb.d - wb.w / 2 - 0.05 * U && y0 < wb.y1 + 0.05 * U && y1 > wb.y0 - 0.05 * U) return false;
  }
  return true;
}

// the street in front of a board: open ground (not another building) in front of its ends and middle, 1 m out
// (out to 1.3 m: the lint wants 1 m of view from the lifted board, whose face stands up to 0.3 m off the wall: Bergen)
function openFront(plan, b, s, d, w) {
  for (const dd of [d - w / 2, d, d + w / 2]) for (const o of [0.02, 0.3, 0.6, 1.0, 1.3]) { const P3 = at(s, dd, o * plan.U, 0); if (plan.inBuilding(P3[0], P3[2], 0, b)) return false; }
  return true;
}

function fascia(plan, b, E, s, lines, seed) {
  const U = plan.U;
  if (!openFront(plan, b, s, s.d, s.w) || !clearOfDetails(b, s, s.d - s.w / 2, s.d + s.w / 2, s.y0, s.y1, U)) return 0;
  // the ground in front of this board's own middle (the slot's was sampled at three points along the whole wall:
  // a slope rising in front of the board between them hid it -- Rocinha; the lint measures it the same way)
  {
    const lf = s.lift ?? 0.1 * U;
    const L0 = at(s, s.d + s.w / 2, lf, 0), R0 = at(s, s.d - s.w / 2, lf, 0), mx = (L0[0] + R0[0]) / 2, mz = (L0[2] + R0[2]) / 2, o3 = s.edge.out;
    let gf = -Infinity;
    for (const o of [0.5, 1, 2, 3]) gf = Math.max(gf, plan.P.height(mx + o3[0] * o * U, mz + o3[2] * o * U));
    if (s.y0 < gf + 2.0 * U) return 0;
    // nor over a street-name plate or house number already on this wall (a one-storey shop's board met the plate
    // at 2.6 m: Malé)
    const { p, q, len } = s.edge, ex = (q[0] - p[0]) / len, ez = (q[1] - p[1]) / len;
    const a0 = s.d - s.w / 2, a1 = s.d + s.w / 2;
    for (const o of plan.placed) {
      if (!o.edge || o.kind === 'blade' || o.edge.p !== p || o.edge.q !== q) continue;
      const v = o.corners.map((c) => (c[0] - p[0]) * ex + (c[2] - p[1]) * ez);
      const y0 = Math.min(o.corners[0][1], o.corners[3][1]), y1 = Math.max(o.corners[0][1], o.corners[3][1]);
      if (a0 < Math.max(...v) - 1 && Math.min(...v) < a1 - 1 && s.y0 < y1 - 1 && y0 < s.y1 - 1) return 0;
    }
  }
  const wM = s.w / U, hM = (s.y1 - s.y0) / U;
  const aspect = wM / hM;
  const texW = aspect >= 2.6 ? 128 : aspect >= 1.3 ? 64 : 32;
  const lit = rnd(seed + 'lit') < plan.neon;
  const st = shopStyle(plan.S, seed, lit);
  let use = lines;
  // a long single name on two lines when it would be small on one (texts are cached: trying costs little)
  if (use.length === 1 && use[0].text.includes(' ')) {
    const one = plan.S.T.paint({ w: texW, h: 32, ...st, lines: use, minPx: 1, condense: 0.6 });
    if (!one || one.fit[0].px < 11) {
      const w = use[0].text.split(' ');
      let best = null;
      for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' '), b = w.slice(i).join(' '); const d = Math.abs(a.length - b.length); if (!best || d < best.d) best = { d, a, b }; }
      if (best) use = [{ text: best.a, lang: use[0].lang }, { text: best.b, lang: use[0].lang }];
    }
  }
  let tex = signTexture(plan, { w: texW, h: 32, ...st, lines: use, minPx: use.length > 1 ? 5 : 7, condense: 0.6 }, 'f');
  if (!tex && use !== lines) { use = lines; tex = signTexture(plan, { w: texW, h: 32, ...st, lines: use, minPx: 6, condense: 0.6 }, 'f'); }
  if (!tex && use.length > 1) { use = [use[0]]; tex = signTexture(plan, { w: texW, h: 32, ...st, lines: use, minPx: 6, condense: 0.6 }, 'f'); }
  if (!tex) return 0;
  const lift = s.lift ?? 0.1 * U;
  const Lp = at(s, s.d + s.w / 2, lift, 0), Rp = at(s, s.d - s.w / 2, lift, 0);
  const n = board(plan, b, E, tex, [Lp[0], Lp[2]], [Rp[0], Rp[2]], s.y0, s.y1, s.edge.out, lit, 'fascia', { edge: edgeOf(s), ground: s.ground, wall: [s.f.bottom, s.f.top], lift });
  if (n) { plan.count++; plan.stats.fascia++; s.lines = use; }
  return n;
}
const edgeOf = (s) => ({ p: s.edge.p, q: s.edge.q, out: s.edge.out, len: s.edge.len });

function blade(plan, b, E, s, lines, seed) {
  const U = plan.U, f = s.f;
  if (!lines || !lines.length) return 0;
  const y0 = Math.max(s.y1 + 0.25 * U, s.ground + 3.0 * U);
  let yTop = Math.min(f.top - 0.3 * U, y0 + (plan.cjkBlades ? 3.4 : 0.6) * U);
  const d = s.d + s.w / 2 + 0.25 * U;
  if (d > s.edge.len - 0.4 * U) return 0;
  const o0 = 0.14 * U, o1 = (plan.cjkBlades ? 0.85 : 0.95) * U;
  // ledges, balcony slabs and balconies on this wall: the blade ends under the first one above it (none at its foot)
  for (const bd of b._bands || []) {
    if (bd.p !== s.edge.p || bd.q !== s.edge.q || d < bd.a0 - 0.15 * U || d > bd.a1 + 0.15 * U || bd.dep <= o0 * 0.5) continue;
    if (bd.y0 <= y0 + 0.05 * U && bd.y1 >= y0 - 0.05 * U) return 0;
    if (bd.y0 > y0) yTop = Math.min(yTop, bd.y0 - 0.06 * U);
  }
  const hh = yTop - y0;
  // the blade's tip must be in the open (not in a neighbour, not over the map's edge)
  const tip = at(s, d, o1 + 0.2 * U, 0);
  if (plan.inBuilding(tip[0], tip[2], 0) || Math.abs(tip[0]) > plan.P.W / 2 - 30 || Math.abs(tip[2]) > plan.P.H / 2 - 30) return 0;
  const lit = rnd(seed + 'lit') < Math.max(plan.neon, 0.3);
  const st = shopStyle(plan.S, seed, lit);
  if (!clearOfDetails(b, s, d - 0.15 * U, d + 0.15 * U, y0, yTop, U) || !bladeClear([...plan.wallBoxes, ...(b._wallBoxes || [])], at(s, d, o0, 0), at(s, d, o1, 0), y0, yTop, 1.5 * U)) return 0;
  // the text, never clipped: the whole name; a vertical one in two columns; a horizontal one on two lines; the
  // shop-type word; else no blade (paint refuses any text whose ink would leave the texture)
  const text = lines[0].text;
  const isCjk = (t) => [...t].every((ch) => { const sc = scriptsIn(ch); return !sc.size || [...sc.keys()].some((k) => CJK.has(k)) || /[0-9A-Za-z]/.test(ch); });
  const generic = s.key ? vocabFor(plan.S.C, s.key, plan.S.L).filter((w) => plan.S.T.covers(w.text)) : [];
  const vert = plan.cjkBlades && hh >= 1.6 * U;
  const tries = [];
  if (vert && isCjk(text) && [...text].length <= 6) tries.push({ v: true, lines: [{ text }] });
  if (vert && isCjk(text) && [...text].length > 6 && [...text].length <= 12) { const ch = [...text], h2 = Math.ceil(ch.length / 2); tries.push({ v: true, lines: [{ text: ch.slice(0, h2).join('') }, { text: ch.slice(h2).join('') }] }); }
  if (!vert || !isCjk(text)) {
    tries.push({ v: false, lines: [lines[0]] });
    const wds = text.split(' ');
    if (wds.length > 1) { const h2 = Math.ceil(wds.length / 2); tries.push({ v: false, lines: [{ text: wds.slice(0, h2).join(' '), lang: lines[0].lang }, { text: wds.slice(h2).join(' '), lang: lines[0].lang }] }); }
  }
  for (const g of generic.slice(0, 1)) tries.push(vert && isCjk(g.text) && [...g.text].length <= 6 ? { v: true, lines: [{ text: g.text }] } : { v: false, lines: [{ text: g.text, lang: g.lang }] });
  let tex = null, cjk = false;
  for (const t of tries) {
    if (t.v) tex = signTexture(plan, { w: 32, h: 128, ...st, lines: t.lines, vertical: true, minPx: t.lines.length > 1 ? 7 : 8 }, 'v');
    else if (hh >= 0.45 * U) tex = signTexture(plan, { w: 64, h: 32, ...st, lines: t.lines, minPx: t.lines.length > 1 ? 6 : 7, condense: 0.6 }, 'h');
    if (tex) { cjk = t.v; break; }
  }
  if (!tex) return 0;
  const yB = y0, yT = y0 + (cjk ? hh : Math.min(hh, 0.55 * U));
  let n = 0;
  for (const sg of [1, -1]) {
    const nrm = [s.dx * sg, 0, s.dz * sg];
    const th = 0.05 * U * sg;
    const P0 = at(s, d + th / U * U, o0, 0), P1 = at(s, d + th / U * U, o1, 0);
    // seen from the +d side the viewer's right is the wall's outward direction: left = the wall end
    const Lp = sg > 0 ? P0 : P1, Rp = sg > 0 ? P1 : P0;
    n += board(plan, b, E, tex, [Lp[0], Lp[2]], [Rp[0], Rp[2]], yB, yT, nrm, lit, 'blade', { edge: edgeOf(s), ground: s.ground, wall: [f.bottom, f.top], lift: o0 });
  }
  if (n) { plan.count++; plan.stats.blade++; }
  return n;
}

// a street-name plate on the wall of the corner building, near the junction
function wallPlate(plan, b, E, edges, T) {
  const U = plan.U;
  let best = null, bs = Infinity;
  for (const { edge, f } of edges) {
    if (!f.street) continue;
    const { p, q, len, out } = edge;
    if (len < 2.6 * U) continue;
    const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
    if (Math.abs(dx * T.dir[0] + dz * T.dir[1]) < 0.85) continue; // along the road
    // facing the road: the road's axis lies in front of the wall
    const ax = T.J.x * U - p[0], az = T.J.z * U - p[1];
    const dist = ax * out[0] + az * out[2]; // how far the junction centre lies in front of the wall
    if (dist < 2 * U || dist > T.half * U + 12 * U) continue;
    // the end of the edge nearest the junction
    const tJ = ax * dx + az * dz;
    const end = tJ < len / 2 ? 0 : len;
    const dCorner = Math.abs(tJ - end);
    if (dCorner > 14 * U) continue;
    const score = dCorner + Math.abs(dist - T.half * U) * 0.5;
    if (score < bs) { bs = score; best = { edge, f, dx, dz, end }; }
  }
  if (!best) return 0;
  const { edge, f, dx, dz, end } = best;
  const s = { edge, f, dx, dz };
  const sz = plateSize(plan);
  const w = sz[0] * U;
  const d = end === 0 ? 0.25 * U + w / 2 + 0.3 * U : edge.len - 0.25 * U - w / 2 - 0.3 * U;
  const ground = groundFront(plan, edge, dx, dz, d);
  const lines = plateLines(plan, T);
  if (!lines || !openFront(plan, b, s, d, w)) return 0;
  const px = edge.p[0] + dx * d, pz = edge.p[1] + dz * d;
  plan.plateSpots = plan.plateSpots || [];
  if (plan.plateSpots.some(([x, z]) => Math.hypot(x - px, z - pz) < 1.5 * U)) return 0;
  plan.plateSpots.push([px, pz]);
  const hP = (lines.length > 1 ? Math.max(sz[1], 0.45) : sz[1]) * U;
  let y0 = f.nUp > 0 ? f.yGF + 0.3 * U : ground + 2.6 * U;
  if (y0 + hP > f.top - 0.2 * U) y0 = f.top - 0.2 * U - hP;
  if (y0 < ground + 2.2 * U || !clearOfDetails(b, s, d - w / 2, d + w / 2, y0, y0 + hP, U)) return 0;
  const tex = plateTexture(plan, lines);
  if (!tex) return 0;
  const lift = 0.13 * U;
  const Lp = at(s, d + w / 2, lift, 0), Rp = at(s, d - w / 2, lift, 0);
  const n = board(plan, b, E, tex, [Lp[0], Lp[2]], [Rp[0], Rp[2]], y0, y0 + hP, edge.out, false, 'plate', { edge: edgeOf(s), ground, wall: [f.bottom, f.top], lift });
  if (n) { T.placed = true; plan.stats.plates++; }
  return n;
}
export function plateLines(plan, T) {
  const { S } = plan;
  const lines = [];
  const parts = S.L.bilingual !== 'none' ? splitBilingual(T.name) : null;
  if (parts && parts.every((t) => S.T.covers(t))) {
    const rank = (t) => { const sc = mainScript(t); const i = S.L.langs.findIndex((l) => sc && scriptMatches(l.script, sc)); return i < 0 ? 99 : i; };
    return parts.sort((a, b) => rank(a) - rank(b)).map((text) => ({ text }));
  }
  if (S.L.bilingual === 'none') { if (T.name && S.T.covers(T.name)) lines.push({ text: T.name }); return lines.length ? lines : null; }
  // bilingual: one line per sign language in sign order (Maharashtra: Marathi over English): the OSM name:<lang>,
  // else the name itself when it is in that language's script, else (Indic scripts) the romanised name transliterated
  // (OSM rarely has name:mr in Mumbai; translit.js). A name that already mixes two scripts stays one line.
  const sc0 = mainScript(T.name || '');
  const used = new Set();
  for (const l of S.L.langs) {
    if (lines.length >= 2) break;
    let t = T.names?.[l.code];
    if (!t && T.name && sc0 && scriptMatches(l.script, sc0) && !used.has(T.name)) t = T.name;
    if (!t && T.name && sc0 === 'Latn' && TRANSLIT_SCRIPTS.has(l.script)) t = toIndic(T.name, l.script);
    if (!t || used.has(t) || !S.T.covers(t) || [...used].some((u) => u.includes(t) || t.includes(u))) continue;
    used.add(t);
    lines.push({ text: t });
    if ([...scriptsIn(t).keys()].length > 1) break;
  }
  if (!lines.length && T.name && S.T.covers(T.name)) lines.push({ text: T.name });
  return lines.length ? lines.slice(0, 2) : null;
}
// the street-name plate's size in metres: the culture's streetSign.size [w, h] (clamped to sane values), else 0.95 x 0.32
function plateSize(plan) {
  const z = plan.S.C?.streetSign?.size;
  if (Array.isArray(z) && z.length === 2 && z.every((v) => Number.isFinite(v))) return [Math.max(0.5, Math.min(1.6, z[0])), Math.max(0.15, Math.min(0.6, z[1]))];
  return [0.95, 0.32];
}
function plateTexture(plan, lines) {
  const ss = plan.S.C?.streetSign || {};
  const bg = hexColor(ss.bg) || [28, 70, 150], fg = hexColor(ss.fg) || [250, 250, 250];
  const border = hexColor(ss.border);
  const w = 64, h = lines.length > 1 ? 32 : 16;
  return signTexture(plan, { w, h, bg, fg, border: border ? { color: border, px: 1 } : null, lines, minPx: lines.length > 1 ? 5 : 6, condense: 0.55, pad: 1 }, 'p');
}

function houseNumbers(plan, b, E, edges) {
  const addrs = plan.addrByB?.get(b) || null;
  if (!addrs || (plan.stats.numbers >= (plan.maxNumbers ?? 120))) return 0;
  const U = plan.U;
  const hn = plan.S.C?.streetSign?.houseNumber || {};
  const bg = hexColor(hn.bg) || [240, 240, 236], fg = hexColor(hn.fg) || [30, 30, 34];
  let n = 0;
  for (const a of addrs.slice(0, 2)) {
    let best = null, bd = 10 * U;
    for (const { edge, f } of edges) {
      if (f.awnings) continue; // (an awning hides a plate at door height)
      const { p, q, len, out } = edge;
      const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
      const t = Math.max(0.6 * U, Math.min(len - 0.6 * U, (a.x - p[0]) * dx + (a.z - p[1]) * dz));
      const d = Math.hypot(p[0] + dx * t - a.x, p[1] + dz * t - a.z);
      if (d < bd && len > 1.5 * U) { bd = d; best = { edge, f, dx, dz, d: t }; }
    }
    if (!best) continue;
    plan.numberSpots = plan.numberSpots || [];
    const nx = best.edge.p[0] + best.dx * best.d, nz = best.edge.p[1] + best.dz * best.d;
    if (plan.numberSpots.some(([x, z]) => Math.hypot(x - nx, z - nz) < 0.8 * U)) continue;
    plan.numberSpots.push([nx, nz]);
    const tex = signTexture(plan, { w: 32, h: 16, bg, fg, border: { color: dark(bg, 0.7), px: 1 }, lines: [{ text: localDigits(plan.S.C, a.n) }], minPx: 6, pad: 2, condense: 0.6 }, 'n');
    if (!tex) continue;
    const s = { edge: best.edge, f: best.f, dx: best.dx, dz: best.dz };
    if (!openFront(plan, b, s, best.d, 0.36 * U)) continue;
    const ground = groundFront(plan, best.edge, best.dx, best.dz, best.d);
    const y0 = ground + 2.0 * U, y1 = y0 + 0.2 * U;
    if (y1 > best.f.top - 0.1 * U || y0 < best.f.bottom || !clearOfDetails(b, s, best.d - 0.2 * U, best.d + 0.2 * U, y0, y1, U)) continue;
    const w = 0.36 * U;
    const Lp = at(s, best.d + w / 2, 0.04 * U, 0), Rp = at(s, best.d - w / 2, 0.04 * U, 0);
    const k = board(plan, b, E, tex, [Lp[0], Lp[2]], [Rp[0], Rp[2]], y0, y1, best.edge.out, false, 'number', { edge: edgeOf(s), ground, wall: [best.f.bottom, best.f.top], lift: 0.04 * U, small: true, awn: !!best.f.awnings });
    if (k) { n += k; plan.stats.numbers++; }
  }
  return n;
}

/** House numbers to buildings (call after planSigns, needs scene.addresses). */
export function planAddresses(plan, scene) {
  const U = plan.U;
  plan.addrByB = new Map();
  for (const a of scene.addresses || []) {
    const x = a.x * U, z = a.z * U;
    let best = null, bd = 8 * U;
    for (const b of plan.near(x, z)) { if (b.lm) continue; const d = pointInPolygon(x, z, b.outer, b.holes) ? 0 : distRing(x, z, b.outer); if (d < bd) { bd = d; best = b; } }
    if (!best) continue;
    if (!plan.addrByB.has(best)) plan.addrByB.set(best, []);
    const list = plan.addrByB.get(best);
    if (!list.some((o) => o.n === a.n)) list.push({ x, z, n: a.n });
  }
}

// ---- poles: street names (pole mount or no wall found) and STOP signs ------------------------------------------------
/**
 * opts: { P, G, light, meshY(x, z) units, free(xU, zU) (open pavement, not in a building), lights: [{x, z}] metres,
 *         emit(matKey, verts[3] {x,y,z,s,t,c}, normal, alpha), material(texName, alpha) -> key, plainMaterial() -> key,
 *         collide(tri, kind) }
 */
export function streetSigns(plan, o) {
  const { P, G } = o;
  const U = plan.U;
  if (!G) return 0;
  let tris = 0;
  const quad = (mk, A, B, Cc, D, nrm, uv, col, alpha) => {
    const v = (p, s, t) => ({ x: p[0], y: p[1], z: p[2], s, t, c: col(p) });
    o.emit(mk, [v(A, uv[0], uv[3]), v(B, uv[2], uv[3]), v(Cc, uv[2], uv[1])], nrm, alpha);
    o.emit(mk, [v(A, uv[0], uv[3]), v(Cc, uv[2], uv[1]), v(D, uv[0], uv[1])], nrm, alpha);
    tris += 2;
  };
  const shade = (nrm, k = 1) => () => { const c = o.light ? o.light.shade(nrm) : [1, 1, 1]; return c.map((v) => Math.min(255, v * 255 * k)); };
  const pole = (x, z, y0, y1, col = [150, 154, 158]) => {
    const r = 0.045 * U, pm = o.plainMaterial();
    for (const [ux, uz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const nx = ux, nz = uz, tx = -uz, tz = ux;
      const A = [x + nx * r - tx * r, y0, z + nz * r - tz * r], B = [x + nx * r + tx * r, y0, z + nz * r + tz * r];
      const nrm = [nx, 0, nz];
      const c = () => { const s = o.light ? o.light.shade(nrm) : [1, 1, 1]; return s.map((v, k) => Math.min(255, v * col[k])); };
      quad(pm, A, B, [B[0], y1, B[2]], [A[0], y1, A[2]], nrm, [0, 0, 1, 1], c, false);
      // collision: thin walls like a lamp post (Mario bumps into the pole, never into the boards)
      const R = 0.1 * U;
      const a = [Math.round(x + nx * R - tx * R), Math.round(y0), Math.round(z + nz * R - tz * R)], b = [Math.round(x + nx * R + tx * R), Math.round(y0), Math.round(z + nz * R + tz * R)];
      o.collide([a, b, [b[0], Math.round(y1), b[2]]], nrm, 'signpole'); o.collide([a, [b[0], Math.round(y1), b[2]], [a[0], Math.round(y1), a[2]]], nrm, 'signpole');
    }
  };
  const taken = [];
  const clear = (x, z, r) => !taken.some(([a, b, rr]) => Math.hypot(a - x, b - z) < r + rr) && !(o.lights || []).some((l) => Math.hypot(l.x * U - x, l.z * U - z) < r + 1.2 * U);
  // street names on poles
  for (const T of plan.wallTargets) {
    if (T.placed) continue;
    const lines = plateLines(plan, T);
    if (!lines) continue;
    const x = T.x, z = T.z;
    if (!o.free(x, z) || !clear(x, z, 1.5 * U)) continue;
    const tex = plateTexture(plan, lines);
    if (!tex) continue;
    const g = o.meshY(x, z);
    const sz = plateSize(plan);
    const hP = (lines.length > 1 ? Math.max(sz[1], 0.42) : Math.min(sz[1], 0.3)) * U, wP = sz[0] * U;
    const y0 = g + 2.55 * U, y1 = y0 + hP;
    pole(x, z, g - 10, y1 + 0.1 * U);
    // the plate along the road, readable from both sides (two faces, each left -> right)
    const ux = T.dir[0], uz = T.dir[1];
    for (const sg of [1, -1]) {
      const nrm = [-uz * sg, 0, ux * sg]; // facing one side of the road
      // the viewer's right (looking at the face, against its normal): (-n) x up = (nz, 0, -nx)
      const rx = nrm[2], rz = -nrm[0];
      const off = 0.06 * U;
      const cx = x + nrm[0] * off, cz = z + nrm[2] * off;
      const Lp = [cx - rx * wP / 2, cz - rz * wP / 2], Rp = [cx + rx * wP / 2, cz + rz * wP / 2];
      const mk = o.material(tex, false);
      const t = o.texInfo(tex);
      const A = [Lp[0], y0, Lp[1]], B = [Rp[0], y0, Rp[1]], Cc = [Rp[0], y1, Rp[1]], D = [Lp[0], y1, Lp[1]];
      quad(mk, A, B, Cc, D, nrm, [0.5, 0.5, t.w - 0.5, t.h - 0.5], shade(nrm, 1.05), false);
      plan.placed.push({ kind: 'poleplate', corners: [A, B, Cc, D], nrm, s: [0, 1, 1, 0], ground: g, pole: [x, z], tex });
    }
    taken.push([x, z, 1.5 * U]);
    T.placed = true;
    plan.stats.poles++;
  }
  // STOP signs: minor roads meeting a bigger one where there are no traffic lights, on the driving side of the approach
  const RANK = { motorway: 9, trunk: 8, primary: 7, secondary: 6, tertiary: 5, unclassified: 3, residential: 3, living_street: 2, service: 1, road: 3 };
  const rk = (ri) => RANK[String(ri.kind).replace(/_link$/, '')] ?? 3;
  const stopText = plan.S.C?.traffic?.stop || (plan.S.iso === 'JP' ? '止まれ' : 'STOP');
  const stopShape = plan.S.C?.traffic?.stopShape || (plan.S.iso === 'JP' ? 'triangle_down' : 'octagon');
  const stop2 = plan.S.C?.traffic?.stopSecond;
  const stopLines = stop2 && stop2 !== stopText && plan.S.T.covers(stop2) ? [{ text: stopText, weight: 1.4 }, { text: stop2 }] : [{ text: stopText }];
  const stopTex = stopText && plan.S.T.covers(stopText) ? signTexture(plan, { w: 64, h: 64, bg: [196, 22, 28], fg: [255, 255, 255], border: { color: [250, 250, 250], px: 2 }, shape: stopShape, lines: stopLines, minPx: 5, box: stopShape === 'triangle_down' ? [0.2, 0.1, 0.8, 0.42] : stopLines.length > 1 ? [0.14, 0.24, 0.86, 0.76] : [0.12, 0.3, 0.88, 0.7], condense: 0.7 }, 's') : null;
  const backTex = signTexture(plan, { w: 32, h: 32, bg: [150, 152, 156], fg: [150, 152, 156], shape: stopShape, lines: [] }, 'b');
  if (stopTex) {
    const left = !!G.region?.driveLeft;
    let stops = 0;
    for (const J of G.junctions) {
      if (stops >= 16) break;
      const roads = (J.roads || []).map((i) => G.roads[i]).filter((ri) => ri && ri.drivable);
      if (roads.length < 2) continue;
      if ((o.lights || []).some((l) => Math.hypot(l.x - J.x, l.z - J.z) < (J.r || 6) + 8)) continue;
      const top = Math.max(...roads.map(rk));
      for (const ri of roads) {
        if (rk(ri) >= top || rk(ri) < 2 || stops >= 16) continue;
        const dir = roadDirAt(ri, J.x, J.z);
        if (!dir) continue;
        // which way along the road leads away from the junction (the approach comes from there)
        for (const sgn of [1, -1]) {
          const ax = J.x + dir[0] * sgn * ((J.r || 5) + 2.5), az = J.z + dir[1] * sgn * ((J.r || 5) + 2.5);
          if (Math.hypot(ax - J.x, az - J.z) < 3) continue;
          // the traffic drives towards the junction: facing -sgn*dir; its kerb side: right (left in left-hand traffic)
          const fx = -dir[0] * sgn, fz = -dir[1] * sgn;
          const rx = left ? fz : -fz, rz = left ? -fx : fx;
          const half = Math.max(...ri.L, ...ri.R, 3);
          const x = (ax + rx * (half + 0.7)) * U, z = (az + rz * (half + 0.7)) * U;
          if (!o.free(x, z) || !clear(x, z, 1.2 * U)) continue;
          const g = o.meshY(x, z);
          const sz = 0.75 * U, y0 = g + 1.75 * U, y1 = y0 + sz;
          pole(x, z, g - 10, y1 - 0.05 * U);
          // the face looks at the approaching traffic: normal = -(travel direction)
          const nrm = [-fx, 0, -fz];
          const vx = nrm[2], vz = -nrm[0]; // viewer's right
          const off = 0.07 * U;
          const cx = x + nrm[0] * off, cz = z + nrm[2] * off;
          const Lp = [cx - vx * sz / 2, cz - vz * sz / 2], Rp = [cx + vx * sz / 2, cz + vz * sz / 2];
          const mk = o.material(stopTex, true), t = o.texInfo(stopTex);
          quad(mk, [Lp[0], y0, Lp[1]], [Rp[0], y0, Rp[1]], [Rp[0], y1, Rp[1]], [Lp[0], y1, Lp[1]], nrm, [0.5, 0.5, t.w - 0.5, t.h - 0.5], shade(nrm, 1.1), true);
          plan.placed.push({ kind: 'stop', corners: [[Lp[0], y0, Lp[1]], [Rp[0], y0, Rp[1]], [Rp[0], y1, Rp[1]], [Lp[0], y1, Lp[1]]], nrm, s: [0, 1, 1, 0], ground: g, pole: [x, z], tex: stopTex });
          if (backTex) {
            const bn = [fx, 0, fz], bx = bn[2], bz = -bn[0];
            const c2x = x + bn[0] * off * 0.6, c2z = z + bn[2] * off * 0.6;
            const L2 = [c2x - bx * sz / 2, c2z - bz * sz / 2], R2 = [c2x + bx * sz / 2, c2z + bz * sz / 2];
            const bm = o.material(backTex, true), tb = o.texInfo(backTex);
            quad(bm, [L2[0], y0, L2[1]], [R2[0], y0, R2[1]], [R2[0], y1, R2[1]], [L2[0], y1, L2[1]], bn, [0.5, 0.5, tb.w - 0.5, tb.h - 0.5], shade(bn, 0.9), true);
          }
          taken.push([x, z, 1.2 * U]);
          stops++; plan.stats.stops++;
          break;
        }
      }
    }
  }
  return tris;
}

// ---- lint: the placement rules, checked on what was placed -------------------------------------------------------------
/**
 * -> [{ kind, problem, at }] for: mirrored text (s must grow towards the viewer's right), boards not lifted off their
 * wall (z-fighting) or standing off it (floating), boards outside their wall, buried (below 2 m over the ground) or
 * above the wall, inside another building, overlapping boards on the same wall.
 */
export function lintSigns(plan) {
  const out = [];
  const U = plan.U;
  const bad = (s, problem) => out.push({ kind: s.kind, problem, at: s.corners[0].map((v) => Math.round(v)) });
  for (const s of plan.placed) {
    const [A, B, Cc, D] = s.corners;
    const n = s.nrm;
    // text direction: the viewer looks against the normal; his right ((-n) x up = (nz, 0, -nx), y up, x east, z south)
    // must point from the s = 0 side to the s = w side
    const rx = n[2], rz = -n[0];
    const sdir = (B[0] - A[0]) * rx + (B[2] - A[2]) * rz;
    if (!(sdir > 0) || !(s.s[1] > s.s[0])) bad(s, 'mirrored text');
    if (!(D[1] > A[1])) bad(s, 'upside down');
    if (s.edge) {
      const { p, q, out: o, len } = s.edge;
      const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
      for (const P3 of s.corners) {
        const ax = P3[0] - p[0], az = P3[2] - p[1];
        const off = ax * o[0] + az * o[2], along = ax * dx + az * dz;
        if (s.kind !== 'blade') {
          if (off < 0.025 * U) bad(s, 'not lifted off the wall (z-fighting)');
          if (off > 0.45 * U) bad(s, 'floating in front of the wall');
          if (along < -2 || along > len + 2) bad(s, 'past the end of its wall');
        } else {
          if (off < 0.05 * U || off > 1.3 * U) bad(s, 'blade not attached to the wall');
          if (along < -2 || along > len + 2) bad(s, 'blade past the end of its wall');
        }
      }
      const minClear = s.small ? 1.6 : 2.0;
      if (Math.min(A[1], B[1]) < s.ground + minClear * U - 2) bad(s, 'too low (buried / in the door)');
      if (Math.max(Cc[1], D[1]) > s.wall[1] + 2) bad(s, 'above its wall');
      if (Math.min(A[1], B[1]) < s.wall[0] - 2) bad(s, 'below its wall');
      // the board's outer corners must be in the open
      const mid = [(A[0] + B[0]) / 2 + n[0] * 2, (A[2] + B[2]) / 2 + n[2] * 2];
      if (s.kind !== 'blade' && plan.inBuilding(mid[0], mid[1], 0)) bad(s, 'inside another building');
    }
    // the text: painted ink entirely inside the texture (so inside the board: the board shows the whole texture)
    if (s.tex) {
      const ink = plan.texInk.get(s.tex);
      if (!ink || !ink.box || ink.box[0] < 1 || ink.box[1] < 1 || ink.box[2] > ink.w - 1 || ink.box[3] > ink.h - 1) bad(s, 'text clipped');
    }
    if (s.edge) {
      // never cutting into a facade detail (air-conditioner boxes) on the same wall
      const { p, q, len } = s.edge;
      const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
      const al = s.corners.map((c) => (c[0] - p[0]) * dx + (c[2] - p[1]) * dz);
      const a0 = Math.min(...al), a1 = Math.max(...al), y0 = Math.min(A[1], B[1]), y1 = Math.max(Cc[1], D[1]);
      for (const wb of plan.wallBoxes) if (wb.p === p && wb.q === q && a0 < wb.d + wb.w / 2 && a1 > wb.d - wb.w / 2 && y0 < wb.y1 && y1 > wb.y0) { bad(s, 'cuts into a facade detail'); break; }
      if (s.kind === 'blade' && !bladeClear(plan.wallBoxes, A, B, y0, y1, 0.9 * U)) bad(s, 'blade hidden by a facade detail');
      if (s.kind === 'blade') for (const bd of plan.bands) if (bd.p === p && bd.q === q && a1 > bd.a0 && a0 < bd.a1 && y0 < bd.y1 - 2 && y1 > bd.y0 + 2) { bad(s, 'blade crosses a ledge / balcony'); break; }
      if (s.kind === 'number' && s.awn) bad(s, 'house number under an awning');
      // nor buried by the terrain in front (a slope or terrace rising within 3 m), measured afresh
      if (s.kind !== 'blade') {
        const mx = (A[0] + B[0]) / 2, mz = (A[2] + B[2]) / 2;
        let gf = -Infinity;
        for (const o of [0.5, 1, 2, 3]) gf = Math.max(gf, plan.P.height(mx + n[0] * o * U, mz + n[2] * o * U));
        if (y0 < gf + (s.small ? 1.6 : 2.0) * U - 2) bad(s, 'hidden by the ground rising in front');
      }
      // a board needs a view: no other building within 1 m in front of it
      if (s.kind !== 'blade' && s.clear != null && s.clear < 1) bad(s, 'view blocked by a building in front');
    }
    if (s.pole) {
      if (plan.inBuilding(s.pole[0], s.pole[1], 0.2 * U)) bad(s, 'pole inside a building');
      if (Math.min(A[1], B[1]) < s.ground + 1.6 * U - 2) bad(s, 'pole sign too low');
    }
  }
  // overlaps on the same wall plane
  const walls = plan.placed.filter((s) => s.edge && s.kind !== 'blade');
  for (let i = 0; i < walls.length; i++) for (let j = i + 1; j < walls.length; j++) {
    const a = walls[i], b = walls[j];
    if (a.edge.p !== b.edge.p || a.edge.q !== b.edge.q) continue;
    const { p, q, len } = a.edge;
    const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
    const span = (s) => { const v = s.corners.map((c) => (c[0] - p[0]) * dx + (c[2] - p[1]) * dz); return [Math.min(...v), Math.max(...v)]; };
    const [a0, a1] = span(a), [b0, b1] = span(b);
    const ya = [a.corners[0][1], a.corners[3][1]], yb = [b.corners[0][1], b.corners[3][1]];
    if (a0 < b1 - 1 && b0 < a1 - 1 && ya[0] < yb[1] - 1 && yb[0] < ya[1] - 1) bad(b, 'overlaps another sign');
  }
  return out;
}
