// Culture data (web/js/n64/data/culture/<ISO2>.json, schema v1 in docs/knowledge/README.md) and the sign-language
// resolution: which languages and scripts a place's signs use, in which order, and how bilingual signs are laid out.
//
//   const C = await loadCulture('JP', { loadAsset })          // null when the country has no file yet
//   const L = resolveLanguages(C, { lat, lon, iso }, nameScripts)
//     L.langs     [{ code, script, dir }]   sign order (primary first)
//     L.bilingual 'none' | 'stacked' | 'side' | 'alternating' | 'separate-signs'
//     L.region    the culture region that matched (bbox), or null
//   vocabFor(C, key, L) -> [{ text, lang, script }]   the generic sign words for a shop type, in sign order
//   signKeyOf(poi) -> vocab key ('pharmacy', 'cafe' ...) or null
import { scriptsIn, mainScript } from './text.js';

// language -> script, for languages a culture file names without a script (regions list codes only)
export const LANG_SCRIPT = {
  ar: 'Arab', fa: 'Arab', ur: 'Arab', ps: 'Arab', ckb: 'Arab', ug: 'Arab', sd: 'Arab', ks: 'Arab', he: 'Hebr', yi: 'Hebr',
  hi: 'Deva', mr: 'Deva', ne: 'Deva', sa: 'Deva', kok: 'Deva', mai: 'Deva', bn: 'Beng', as: 'Beng', pa: 'Guru', gu: 'Gujr', or: 'Orya',
  ta: 'Taml', te: 'Telu', kn: 'Knda', ml: 'Mlym', si: 'Sinh', th: 'Thai', lo: 'Laoo', km: 'Khmr', my: 'Mymr', ka: 'Geor', hy: 'Armn',
  am: 'Ethi', ti: 'Ethi', dv: 'Thaa', zgh: 'Tfng', ber: 'Tfng', tzm: 'Tfng', bo: 'Tibt', iu: 'Cans', cr: 'Cans', chr: 'Cher',
  ja: 'Jpan', ko: 'Kore', zh: 'Hans', 'zh-Hans': 'Hans', 'zh-Hant': 'Hant', yue: 'Hant', mn: 'Cyrl', 'mn-Mong': 'Mong',
  ru: 'Cyrl', uk: 'Cyrl', be: 'Cyrl', bg: 'Cyrl', mk: 'Cyrl', sr: 'Cyrl', kk: 'Cyrl', ky: 'Cyrl', tg: 'Cyrl', el: 'Grek',
};
const RTL_SCRIPTS = new Set(['Arab', 'Hebr', 'Thaa', 'Syrc', 'Nkoo']);
// the scripts a sign script name matches in text (Jpan = Han + kana, Kore = Hangul (+ Han))
const SCRIPT_SET = { Jpan: ['Hani', 'Hira', 'Kana'], Kore: ['Hang'], Hans: ['Hani'], Hant: ['Hani'], Latn: ['Latn'] };
export const scriptMatches = (langScript, textScript) => (SCRIPT_SET[langScript] || [langScript]).includes(textScript);

const isNode = typeof process !== 'undefined' && !!process.versions?.node && typeof window === 'undefined';
async function defaultLoadAsset(rel) {
  const url = new URL(rel, import.meta.url);
  if (isNode) {
    const fs = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const p = fileURLToPath(url);
    return fs.existsSync(p) ? new Uint8Array(fs.readFileSync(p)) : null;
  }
  try { const r = await fetch(url); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } catch { return null; }
}

/**
 * The country's culture file, or null. dirs: relative paths (from web/js/n64/) tried in order; the stubs for tests
 * (tests/n64/culture_stubs, `"stub": true`) only when asked for (E64_CULTURE_STUBS=1 in Node, or opts.stubs).
 */
export async function loadCulture(iso, { loadAsset = defaultLoadAsset, stubs = isNode && process.env.E64_CULTURE_STUBS === '1' } = {}) {
  if (!iso || !/^[A-Z]{2}$/.test(iso)) return null;
  const dirs = ['data/culture/'];
  if (stubs) dirs.push('../../../tests/n64/culture_stubs/');
  for (const d of dirs) {
    try {
      const b = await loadAsset(`${d}${iso}.json`);
      if (b) { const c = JSON.parse(new TextDecoder().decode(b)); if (c && c.iso2 === iso) return c; }
    } catch { /* the next */ }
  }
  return null;
}

const inBox = (bb, lat, lon) => Array.isArray(bb) && bb.length === 4 && lon >= bb[0] && lat >= bb[1] && lon <= bb[2] && lat <= bb[3];

/**
 * The sign languages of a place. nameScripts: Map(script -> characters) over the real names around (OSM POIs and
 * streets): a language whose script is common there moves up (Arabic names in an Israeli Arab town, Tamil in
 * Chennai), a culture language nobody writes there is still kept for generic signs, in its place.
 */
export function resolveLanguages(C, { lat = 0, lon = 0, iso = null } = {}, nameScripts = new Map()) {
  const langs = [];
  const add = (code, script, role, dir) => {
    if (!code || langs.some((l) => l.code === code)) return;
    const sc = script || LANG_SCRIPT[code] || LANG_SCRIPT[code.split('-')[0]] || (/-([A-Z][a-z]{3})$/.exec(code) || [])[1] || 'Latn';
    langs.push({ code, script: sc, dir: dir || (RTL_SCRIPTS.has(sc) ? 'rtl' : 'ltr'), role: role || 'secondary' });
  };
  let bilingual = C?.bilingual || 'none', region = null;
  // a region by bbox (the most specific: the smallest box containing the place)
  const regs = (C?.regions || []).filter((r) => inBox(r.bbox, lat, lon)).sort((a, b) => (a.bbox[2] - a.bbox[0]) * (a.bbox[3] - a.bbox[1]) - (b.bbox[2] - b.bbox[0]) * (b.bbox[3] - b.bbox[1]));
  if (regs.length) {
    region = regs[0];
    for (const [i, code] of (region.languages || []).entries()) {
      const known = (C.languages || []).find((l) => l.code === code);
      // a language only the region names: its script from the region's `scripts` (same order) when listed
      const rs = !known && Array.isArray(region.scripts) && region.scripts.length === (region.languages || []).length ? region.scripts[i] : null;
      add(code, known?.script || rs, known?.role || 'primary', known?.dir);
    }
    if (region.bilingual) bilingual = region.bilingual;
  }
  for (const l of C?.languages || []) add(l.code, l.script, l.role, l.dir);
  // no culture file: the scripts of the names around decide (Latin last: it is everywhere on brands)
  if (!langs.length) {
    const sorted = [...nameScripts].sort((a, b) => b[1] - a[1]);
    for (const [sc] of sorted) {
      const code = Object.entries(LANG_SCRIPT).find(([, s]) => scriptMatches(s, sc))?.[0] || (sc === 'Latn' ? 'und-Latn' : 'und-' + sc);
      add(code, sc === 'Hani' ? 'Hans' : sc === 'Hang' ? 'Kore' : sc === 'Hira' || sc === 'Kana' ? 'Jpan' : sc, 'primary');
    }
    if (!langs.length) add('en', 'Latn', 'primary');
  }
  // the names' scripts reorder: score = role weight + the share of names in the language's script
  const total = [...nameScripts.values()].reduce((a, v) => a + v, 0) || 1;
  const share = (l) => { let n = 0; for (const [sc, v] of nameScripts) if (scriptMatches(l.script, sc)) n += v; return n / total; };
  const roleW = { primary: 1, 'co-official': 0.6, secondary: 0.3, tourist: 0.1 };
  const regionCodes = new Set(region?.languages || []);
  langs.forEach((l, i) => { l.share = share(l); l.score = (regionCodes.has(l.code) ? 1.2 : roleW[l.role] ?? 0.3) + 1.5 * l.share - i * 0.01; });
  // the primary is never displaced by Latin (brand names) or by a language under 30 % of the names
  const first = langs[0];
  const best = [...langs].sort((a, b) => b.score - a.score)[0];
  if (best !== first && best.share > 0.3 && best.script !== 'Latn' && best.share > first.share + 0.2) { langs.splice(langs.indexOf(best), 1); langs.unshift(best); }
  return { langs, bilingual, region: region ? region.name : null, regionData: region, iso };
}

/**
 * The culture as seen in the matched region: region-level `vocab` words come first for their keys, region-level
 * `streetSign` / `shops` / `traffic` fields override the country's (Quebec's French plates and ARRÊT, Kelantan's Jawi,
 * an Indian state's script). Returns C itself without a region.
 */
export function cultureForRegion(C, region) {
  if (!C || !region) return C;
  const out = { ...C };
  if (region.vocab) {
    out.vocab = { ...(C.vocab || {}) };
    for (const [k, v] of Object.entries(region.vocab)) if (Array.isArray(v)) out.vocab[k] = [...v, ...((C.vocab || {})[k] || []).filter((w) => !v.includes(w))];
  }
  for (const k of ['streetSign', 'shops', 'traffic']) if (region[k] && typeof region[k] === 'object') out[k] = { ...(C[k] || {}), ...region[k] };
  for (const k of ['shopNames', 'streetNames']) if (Array.isArray(region[k]) && region[k].length) out[k] = region[k];
  if (typeof region.stop === 'string' && region.stop) out.traffic = { ...(out.traffic || C.traffic || {}), stop: region.stop }; // (North Cyprus: DUR)
  return out;
}

/** Every word set of a culture for a vocab key: `vocab` plus the second-language sets (vocab_cy, vocabTifinagh ...). */
export function vocabWords(C, key) {
  const out = [];
  for (const [k, v] of Object.entries(C || {})) {
    if (!/^vocab/.test(k) || !v || typeof v !== 'object' || Array.isArray(v)) continue;
    const w = v[key];
    for (const x of Array.isArray(w) ? w : typeof w === 'string' ? [w] : []) if (typeof x === 'string' && x.trim() && !out.includes(x)) out.push(x);
  }
  return out;
}

// digits of a culture's numerals (house numbers): 'eastern-arabic', 'persian', 'bengali', 'devanagari', 'khmer', 'burmese';
// 'mixed' and 'western' keep 0-9 (mixed = eastern only on an Arabic line, a plate's number stays western)
const DIGIT0 = { 'eastern-arabic': 0x660, persian: 0x6F0, bengali: 0x9E6, devanagari: 0x966, khmer: 0x17E0, burmese: 0x1040 };
export function localDigits(C, text) {
  const z = DIGIT0[C?.numerals];
  return z ? String(text).replace(/[0-9]/g, (d) => String.fromCodePoint(z + Number(d))) : String(text);
}

/** The CJK pack for Han characters: by country, else by the names' scripts. */
export function hanFor(iso, nameScripts = new Map(), langs = []) {
  if (iso === 'JP') return 'jpan';
  if (iso === 'TW' || iso === 'HK' || iso === 'MO') return 'hant';
  if (iso === 'KR' || iso === 'KP') return 'hant';
  if (iso === 'CN' || iso === 'SG') return 'hans';
  if ((nameScripts.get('Hira') || 0) + (nameScripts.get('Kana') || 0) > 0) return 'jpan';
  if (langs.some((l) => l.script === 'Hant')) return 'hant';
  return 'hans';
}

/** The scripts the sign texts of a place need (for the text engine's lazy font loading). */
export function scriptsNeeded(L, nameScripts, C) {
  // the sign languages a sign can actually show (the first two in sign order, + the co-official ones): tourist
  // languages (Chinese and Korean on Tokyo station signs) do not pull in their fonts
  const s = new Set(['Latn']);
  L.langs.forEach((l, i) => { if (i < 2 || l.role === 'primary' || l.role === 'co-official') s.add(l.script); });
  for (const [sc, n] of nameScripts) if (n >= 3) s.add(sc === 'Hira' || sc === 'Kana' ? 'Jpan' : sc === 'Hang' ? 'Kore' : sc);
  const words = [...(C?.shopNames || []), ...(C?.streetNames || []), C?.traffic?.stop || ''];
  for (const w of words) for (const sc of scriptsIn(w).keys()) s.add(sc === 'Hira' || sc === 'Kana' ? 'Jpan' : sc === 'Hang' ? 'Kore' : sc);
  return [...s];
}

/** The sign words for a vocab key in sign order: [{ text, lang, script }] (each language's first word). */
export function vocabFor(C, key, L) {
  const words = vocabWords(C, key);
  const out = [];
  for (const l of L.langs) {
    const w = words.find((x) => { const m = mainScript(x); return m ? scriptMatches(l.script, m) : false; });
    if (w && !out.some((o) => o.text === w)) out.push({ text: w, lang: l.code, script: l.script });
  }
  // words in a script no language of the place claims (should not happen; keep the first as is)
  if (!out.length && words.length) out.push({ text: words[0], lang: L.langs[0]?.code, script: mainScript(words[0]) });
  return out;
}

// POI type (OSM / OpenMapTiles subclass) -> vocab key
const KEY_OF = {
  pharmacy: 'pharmacy', chemist: 'pharmacy', bakery: 'bakery', pastry: 'bakery', confectionery: 'bakery', butcher: 'butcher',
  restaurant: 'restaurant', food_court: 'restaurant', cafe: 'cafe', coffee: 'cafe', tea: 'cafe', ice_cream: 'cafe', bar: 'bar', biergarten: 'bar', nightclub: 'bar',
  pub: 'pub', fast_food: 'fast_food', supermarket: 'supermarket', grocery: 'supermarket', greengrocer: 'market', convenience: 'convenience',
  alcohol: 'convenience', beverages: 'convenience', kiosk: 'kiosk', newsagent: 'kiosk', tobacco: 'kiosk', hotel: 'hotel', hostel: 'hotel',
  motel: 'hotel', guest_house: 'hotel', bank: 'bank', bureau_de_change: 'bank', money_transfer: 'bank', atm: 'atm', post_office: 'post',
  police: 'police', hospital: 'hospital', clinic: 'hospital', doctors: 'hospital', dentist: 'hospital', school: 'school', college: 'school',
  kindergarten: 'school', university: 'school', toilets: 'toilet', marketplace: 'market', market: 'market', barber: 'barber',
  hairdresser: 'hairdresser', beauty: 'hairdresser', clothes: 'clothes', fashion: 'clothes', boutique: 'clothes', tailor: 'clothes',
  shoes: 'shoes', laundry: 'laundry', dry_cleaning: 'laundry', mobile_phone: 'phone_shop', electronics: 'phone_shop', telecommunication: 'phone_shop',
  car_repair: 'car_repair', car: 'car_repair', tyres: 'car_repair', fuel: 'fuel', mosque: 'mosque', church: 'church', temple: 'temple',
  townhall: 'town_hall', town_hall: 'town_hall', museum: 'museum', parking: 'parking', taxi: 'taxi', bus_station: 'bus_stop', cinema: 'cinema',
};
export function signKeyOf(poi) {
  if (!poi) return null;
  if (poi.type === 'place_of_worship') return poi.religion === 'muslim' ? 'mosque' : poi.religion === 'christian' ? 'church' : poi.religion ? 'temple' : null;
  return KEY_OF[poi.type] || KEY_OF[poi.group] || null;
}

/** The mounting of street-name signs from the culture's (free text) streetSign.mount: 'wall' | 'pole'. */
export function streetSignMount(C, fallback = 'pole') {
  const m = String(C?.streetSign?.mount || '').toLowerCase();
  const w = m.search(/wall|facade|façade|building|corner/), p = m.search(/pole|post|mast|column|lamp/);
  if (w < 0 && p < 0) return fallback;
  if (w < 0) return 'pole';
  if (p < 0) return 'wall';
  return w < p ? 'wall' : 'pole';
}

/** '#rrggbb' -> [r, g, b] (null when not a colour) */
export function hexColor(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim());
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
