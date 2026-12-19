// The culture prop kit: what makes a street read as *that* country. The place's culture file
// (data/culture/<ISO2>.json: `props` and `lively`, each with id, desc, where, per100m, colors, size, priority) is turned
// into a list of wanted objects (a model family from propmodels.js + a shape variant + the culture's colours and
// sizes), and those are put on the right spots at the culture's density: along the kerbs and the house fronts of the
// streets, at corners, on plazas, in courtyards, across narrow streets (bunting, lanterns, laundry, cable tangles),
// on flat roof edges (satellite dishes, loudspeakers), on the trees (whitewashed trunks) and in front of houses in
// the suburbs (kerb mailboxes, basketball hoops). Every spot is checked against the buildings, the carriageways,
// the water, the level border, the ground's slope and everything already standing there; a prop never narrows a
// pavement below what Mario needs to pass, and the lint (lintPropKit) checks the result again independently.
//
//   const K = await preparePropKit(scene)                      (async: loads the culture file; null without one)
//   const plan = planPropKit(K, ctx)                           (metres; ctx from level.js)
//   const st = buildPropKit(plan, { P, light, meshY, emit(layer, tier, tri, item), collide(tri, kind) })
//   lintPropKit(plan, ctx) -> [{ fam, x, z, why }]
//   propKitTextures(plan) -> Map(label -> texture)
import { MAT } from './ground.js';
import { placeOf } from './worldregion.js';
import { loadCulture } from './culture.js';
import { makePropAtlas, hexRGB, kerbPaintTexture } from './propatlas.js';
import { makeMesher, BUILD, buildSpan } from './propmodels.js';
import { pointInPolygon } from './geom.js';

const H = (x, z, s = 0) => { let h = Math.imul(Math.round(x * 10) | 0, 73856093) ^ Math.imul(Math.round(z * 10) | 0, 19349663) ^ Math.imul(s + 1, 83492791); h ^= h >>> 13; h = Math.imul(h, 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const ROADM = new Set([MAT.ASPHALT, MAT.MANHOLE, MAT.MARK, MAT.MARK_Y, MAT.RAIL, MAT.KERB, MAT.WATER]);
const WALKM = new Set([MAT.SIDEWALK, MAT.PLAZA, MAT.COBBLE, MAT.TACTILE, MAT.QUAY]);
const SOFTM = new Set([MAT.GRASS, MAT.LAWN, MAT.DIRT, MAT.SOIL, MAT.GRAVEL, MAT.SAND, MAT.DRYGRASS, MAT.SCRUB, MAT.PHOTO]);
const SLAB_STYLES = new Set(['jp_mansion', 'kr_apartment', 'cn_residential', 'tropical_concrete', 'modern_white', 'soviet_panel', 'hk_tenement', 'gulf_modern']);

// ---- culture -> wanted objects ------------------------------------------------------------------------------
/** The place's culture (region overrides by bbox merged in: a region's `props` / `lively` replace the country's of the same id). */
export async function preparePropKit(scene, { loadAsset, log = () => {} } = {}) {
  try {
    const place = placeOf(scene);
    const C0 = await loadCulture(place.iso, loadAsset ? { loadAsset } : {});
    if (!C0) { log(`propkit: no culture file for ${place.iso || '??'}`); return { place, iso: place.iso, C: null }; }
    let C = C0;
    const inBox = (bb) => Array.isArray(bb) && bb.length === 4 && place.lon >= bb[0] && place.lat >= bb[1] && place.lon <= bb[2] && place.lat <= bb[3];
    for (const r of (C0.regions || []).filter((r) => inBox(r.bbox))) {
      C = { ...C };
      for (const k of ['props', 'lively']) if (Array.isArray(r[k])) { const ids = new Set(r[k].map((p) => p.id)); C[k] = [...(C[k] || []).filter((p) => !ids.has(p.id)), ...r[k]]; }
      for (const k of ['palette', 'flag', 'vehicles']) if (r[k]) C[k] = r[k];
    }
    return { place, iso: place.iso, C };
  } catch (e) { log(`propkit: off (${e.message})`); return null; }
}

const WHITE_ = [238, 238, 232];
const cols = (p, d = []) => { const c = (p.colors || []).map(hexRGB).filter(Boolean); return c.length ? c : d; };
const has = (s, re) => re.test(String(s || '').toLowerCase());
// family, variant, slot, tier for a culture prop / lively entry; null = not ours (buildings, vegetation, signs ...)
function classify(p, iso, kind) {
  const id = p.id, d = String(p.desc || '').toLowerCase();
  const R = (fam, v, slot, extra = {}) => ({ fam, v, slot, ...extra });
  switch (id) {
    case 'post_box': case 'letterbox_post': case 'community_mailbox': {
      if (iso === 'US' || iso === 'PR' || iso === 'GU') return R('postbox', 'usbox', 'corner');
      // the form the description names first wins ("a post box on a post ... older pillar boxes" is a post box)
      const at = (re) => { const m = re.exec(d); return m ? m.index : 1e9; };
      const forms = [['pillar', at(/pillar|cylindr|round red/)], ['wall', at(/wall-mounted|on walls|in walls|wall box|on a wall|facade/)], ['pedestal', at(/pedestal|on a stand|free-standing|column/)], ['post', at(/on a (black |metal |short |steel |grey |green )?(post|pole)|on posts|lamp box/)]].sort((a, b) => a[1] - b[1]);
      if (forms[0][1] < 1e9) return R('postbox', forms[0][0], forms[0][0] === 'wall' ? 'wall' : 'corner');
      return R('postbox', 'post', 'corner');
    }
    case 'mailbox_kerb': return R('postbox', 'rural', 'lot');
    case 'phone_box': case 'payphone': return R('phonebox', has(d, /k6|k2|red cast|kiosk:|booth with dome/) || iso === 'GB' ? 'k6' : has(d, /hood|wall|post|shell|bubble/) ? 'hood' : 'booth', has(d, /hood|wall/) ? 'kerb' : 'kerb');
    case 'flag_pole': case 'royal_banner': case 'chicha_flag':
      if (has(d, /bracket|facade|houses|house front|window|balcon|on homes|from homes|every house|shopfront/)) return R('flagpole', 'bracket', 'wall', { y0: 3.1 });
      return R('flagpole', 'free', 'plaza');
    case 'kiosk': case 'kiosk_cluster': case 'betel_stall': case 'betel_nut_kiosk': case 'lottery_booth': case 'borlette_booth': case 'qat_stall': case 'sari_sari_store': case 'spaza_shop': case 'colmado': case 'warung': case 'water_kiosk':
      if (has(d, /hexagon|morris|domed roof|octagon/) && iso !== 'RU') return R('kiosk', 'hex', 'kerb');
      if (has(d, /container/)) return R('kiosk', 'container', 'kerb');
      if (has(d, /pavilion|glazed kiosk|tabak/) || ['RU', 'BY', 'UA', 'KZ', 'PL', 'CZ', 'SK', 'HU', 'RS', 'BG', 'RO', 'GE', 'AM', 'AZ', 'KG', 'UZ', 'TJ', 'MD', 'LT', 'LV', 'EE'].includes(iso)) return R('kiosk', 'pavilion', 'kerb');
      if (has(d, /tiny|booth|paan|seated vendor|hatch/)) return R('kiosk', 'booth', 'kerb');
      if (has(d, /shack|wooden|tin|painted/) || id === 'colmado' || id === 'sari_sari_store' || id === 'spaza_shop' || id === 'warung') return R('kiosk', 'shack', 'kerb');
      return R('kiosk', 'box', 'kerb');
    case 'mobile_money_kiosk': case 'phone_credit_kiosk': case 'minutos_seller': return R('kiosk', 'money', 'kerb');
    case 'container_shop': return R('kiosk', 'container', 'kerb');
    case 'rum_shop': return R('kiosk', 'shack', 'kerb');
    case 'security_booth': case 'guard_booth': case 'police_box': case 'pos_ronda': case 'barangay_post': case 'traffic_platform':
      if (id === 'police_box' && iso === 'JP') return R('policebox', 'koban', 'corner');
      return R('kiosk', 'booth', 'kerb');
    case 'bench': return R('bench', has(d, /concrete|stone/) ? 'concrete' : has(d, /no back|backless|plank/) ? 'plain' : 'back', has(d, /entrance|door|stoop|by apartment/) ? 'wall' : 'kerb');
    case 'charpai': return R('bench', 'charpai', 'wall');
    case 'tapchan': return R('bench', 'platform', 'open');
    case 'bin': case 'clothing_bin':
      if (has(d, /wheelie|wheeled bin|240/)) return R('bin', 'wheelie', 'wall');
      if (has(d, /hoop/)) return R('bin', 'hoop', 'kerb');
      if (has(d, /lamp|post|pole|hanging/)) return R('bin', 'post', 'kerb');
      return R('bin', 'round', 'kerb');
    case 'recycling_container': return R('recycling', has(d, /igloo|bell|round/) ? 'igloo' : 'box', 'kerb');
    case 'dumpster': return R('dumpster', '', 'kerb');
    case 'bollard': case 'corner_post':
      if (has(d, /ball|ring|potelet|amsterdammertje|knob/)) return R('bollard', 'ball', 'kerbrow');
      if (has(d, /cannon|cast-iron|cast iron/)) return R('bollard', 'cannon', 'kerbrow');
      return R('bollard', 'plain', 'kerbrow');
    case 'parking_meter': return R('bollard', 'meter', 'kerb');
    case 'fire_hydrant': return R('hydrant', has(d, /sign|underground|lid/) ? 'sign' : 'post', 'kerb');
    case 'newspaper_box': return R('newsbox', '', 'corner');
    case 'pharmacy_sign': return R('pharmacy', '', 'wall', { y0: 2.75 });
    case 'satellite_dish': return R('dish', '', 'roof');
    case 'shrine': case 'spirit_house': case 'jizo': case 'wayside_cross': case 'temple_gate': case 'torii': case 'chorten': case 'church_cross': case 'ovoo': case 'penjor': case 'joss_paper_burner': {
      const v = id === 'spirit_house' || has(d, /spirit house|san phra|spirit-house/) ? 'spirit' : id === 'jizo' || has(d, /jiz/) ? 'jizo' : has(d, /hokora|shinto|shimenawa/) ? 'hokora'
        : id === 'torii' ? 'torii' : id === 'chorten' || has(d, /stupa|chorten|pagoda/) ? 'stupa' : has(d, /earth god|tudigong|tho dia|doorstep|incense|joss/) || id === 'joss_paper_burner' ? 'earthgod'
        : has(d, /legba|vodou|vodun|fetish|mound|clay/) ? 'mound' : has(d, /icon|kiot|orthodox|troiţă|troita|roadside cross with roof|krajputa/) && !has(d, /hindu/) ? 'orthodox'
        : has(d, /hindu|vermilion|shiva|ganesh|hanuman|niche with a|deity|shikhara|temple/) ? 'hindu' : has(d, /chapel|niche|grotto|marian|madonna|virgin|bildstock|kapelle|santo/) ? 'niche'
        : has(d, /roof|gable/) ? 'roofcross' : 'cross';
      if (id === 'temple_gate' && v !== 'hindu' && v !== 'stupa') return null;
      return R('shrine', v, v === 'earthgod' || v === 'jizo' || v === 'spirit' || v === 'hokora' ? 'wall' : v === 'stupa' || v === 'mound' || v === 'torii' ? 'open' : 'corner');
    }
    case 'minaret_speaker': case 'village_loudspeaker': return R('speaker', '', 'roof');
    case 'whitewashed_trunk': case 'tree_whitewash': return R('trunkpaint', has(d, /red/) ? 'red' : '', 'tree');
    case 'umbrella_stall': case 'water_sachet_seller': case 'fuel_bottle_stand': case 'money_changer_table': case 'shoe_shine_stand':
      return R('umbrella', id === 'water_sachet_seller' ? 'water' : has(d, /phone|credit|airtime/) ? 'phone' : '', 'kerb');
    case 'market_stall': case 'market_tarp': case 'textile_stall':
      return R('stall', id === 'textile_stall' || has(d, /cloth|textile|clothes|fabric|carpet/) ? 'cloth' : has(d, /pottery|ceramic|tagine/) ? 'pottery' : has(d, /stripe/) ? 'striped' : has(d, /vegetable|greens/) ? 'veg' : '', 'market');
    case 'food_stall': case 'tea_stall': case 'jerk_pan': case 'doubles_cart': case 'comal_grill':
      return R('foodstall', has(d, /chai|tea|attaya|karak|çay|cay/) || id === 'tea_stall' ? 'chai' : has(d, /wood/) ? 'wood' : '', 'kerb');
    case 'street_vendor_cart': return R('cart', has(d, /umbrella|parasol/) ? 'umbrella' : has(d, /glass|simit|display case|vitrine/) ? 'glass' : '', 'kerb');
    case 'plastic_chairs': return R('chairs', has(d, /stool/) ? 'stools' : '', 'wall');
    case 'parked_motorbikes': case 'motorbike_taxi_stand': case 'boda_stage': return R('moto', '', 'kerb', { row: true });
    case 'bike_rack': case 'bike_share_dock': case 'shared_bikes': case 'bicycle_parked':
      return R('bikes', has(d, /rack|stand|hoop|dock/) ? 'rack' : '', 'wall', { row: true });
    case 'generator': return R('generator', '', 'wall');
    case 'speed_bump': return R('speedbump', '', 'road');
    case 'rain_tank': case 'water_drum': case 'water_vat': return R('watertank', '', 'wallside');
    case 'drinking_fountain': case 'hand_pump': case 'water_pump':
      if (id === 'hand_pump' || has(d, /hand pump|handpump/)) return R('fountain', 'pump', 'open');
      if (has(d, /wallace|caryatid/)) return R('fountain', 'wallace', 'kerb');
      if (has(d, /nasone|cast-iron cylinder/)) return R('fountain', 'nasone', 'kerb');
      if (has(d, /sabil|wall fountain|niche|zellige|tiled|çeşme|cesme|wall/)) return R('fountain', 'sabil', 'wall');
      return R('fountain', 'tap', 'kerb');
    case 'advertising_column': return R('column', '', 'kerb');
    case 'bandstand': return R('bandstand', '', 'bigplaza');
    case 'convex_mirror': return R('mirror', '', 'corner');
    case 'vending_machine': return R('vending', iso === 'JP' || iso === 'KR' || iso === 'TW' || has(d, /cluster|rows?|pairs?|2-5|in twos/) ? 'row' : '', 'wall', { row: true });
    case 'gas_pipe': case 'heating_pipe': case 'utility_pipe': return R('gaspipe', '', 'wall');
    case 'wire_tangle': case 'cable_bundle': return R('cables', '', 'span');
    case 'laundry_line': return R('laundry', '', 'span', { across: has(d, /across|alley|between|lane|street|courtyard/) });
    case 'lantern_string': case 'flag_bunting': case 'prayer_flags': case 'banner_string': case 'parol': case 'jhandi_flags':
      return R('string', id === 'prayer_flags' || id === 'jhandi_flags' ? 'prayer' : id === 'flag_bunting' || has(d, /bunting|triangular|banderitas|flags/) ? 'bunting' : has(d, /lantern|chochin|fanous/) || id === 'parol' ? 'lantern' : 'lights', 'span');
    case 'planter': case 'tyre_planter': return R('pots', '', 'wall');
    case 'playground': return R('playground', '', 'open');
    case 'carpet_rack': return R('carpetrack', '', 'open');
    case 'shade_sail': case 'shade_canopy': return R('shadesail', '', 'plaza');
    case 'belisha_beacon': return R('belisha', '', 'corner');
    case 'memorial': case 'war_memorial': case 'monument': return R('memorial', has(d, /cross/) ? 'cross' : '', 'bigplaza');
    case 'basketball_hoop': return R('hoop', '', 'lot');
    case 'chochin': return R('lanterns', '', 'wall');
    case 'barber_pole': return R('barberpole', '', 'wall', { y0: 1.6 });
    case 'pedestrian_railing': case 'fence_railing': case 'guard_rail': case 'child_zone_fence':
      if (id === 'fence_railing' && has(d, /terrace|front garden|basement|spear/)) return null; // (front railings: a building detail)
      if (id === 'guard_rail') return ['JP', 'KR', 'TW', 'CN', 'HK', 'MO'].includes(iso) ? R('railing', '', 'kerbrail') : null; // (elsewhere: highway W-beams)
      return R('railing', has(d, /spear/) ? 'spear' : '', 'kerbrail');
    case 'gas_cylinders': case 'gas_cylinder_stack': return R('goods', 'cylinders', 'wall');
    case 'water_jug_stack': return R('goods', 'jugs', 'wall');
    case 'jerrycan_stack': case 'charcoal_sacks': return R('goods', 'sacks', 'wall');
    // ---- families of the 2026-11-30 art pass (propmodels2.js)
    case 'ac_unit': case 'aircon_unit': return R('acunit', '', 'wall', { y0: 2.7 });
    case 'rooftop_water_tank': case 'water_tank': case 'water_tank_roof': case 'water_tower':
      if (id === 'water_tower' && !has(d, /rooftop|wooden/)) return null;
      return R('rooftank', id === 'water_tower' || has(d, /wooden/) ? 'nyc' : has(d, /blue|steel stand|on a stand|white/) && !has(d, /black/) ? 'blue' : '', 'roof');
    case 'solar_heater': return R('rooftank', 'solar', 'roof');
    case 'nobori': return R('nobori', '', 'kerb', { row: true });
    case 'noren': return R('noren', '', 'wall');
    case 'tabac_sign': return R('tabac', iso === 'IT' || has(d, /square|white serif/) ? 'it' : '', 'wall', { y0: 2.9 });
    case 'bus_stop_pole': return R('busstop', has(d, /\bh\b|'h'|round|disc/) ? 'h' : '', 'kerb');
    case 'milestone': return R('milestone', '', 'kerb');
    case 'steam_stack': return R('steamstack', '', 'road');
    case 'stone_lantern': return R('stonelantern', '', 'corner');
    case 'meter_box': case 'electric_meter': case 'gas_meter': return R('meterbox', '', 'wall');
    case 'manhole_cover': return has(d, /art|colou?red|mascot|flower/) ? R('manhole', '', 'road') : null;
    case 'tree_guard': return R('treeguard', '', 'tree');
    case 'street_lamp': return has(d, /catenary|on wires|hung on wires|hung across|across streets/) ? R('string', 'catenary', 'span') : null;
    case 'fountain': return R('fountain', has(d, /trough|wooden|village|alpine|brunnen/) || ['CH', 'AT', 'LI', 'DE'].includes(iso) ? 'trough' : 'basin', 'bigplaza');
    case 'water_jar': case 'kimchi_jars': return R('pots', 'jars', 'wall');
    default: break;
  }
  if (kind === 'lively') {
    if (/^(street_dog|dog)$/.test(id)) return R('animal', 'dog', 'any');
    if (/^(cat)$/.test(id)) return R('animal', 'cat', 'any');
    if (/^(chicken)$/.test(id)) return R('animal', 'chicken', 'any');
    if (/^(goats?)$/.test(id)) return R('animal', 'goat', 'any');
    if (/^(cow)$/.test(id)) return R('animal', 'cow', 'any');
    if (/^(pigeon|crow)$/.test(id)) return R('animal', id, 'plaza'); // (a flock: a single 30 cm bird is a speck)
    if (id === 'monkey') return R('animal', 'monkey', 'any');
    if (id === 'posters') return R('posters', '', 'wall');
    if (id === 'nimbu_mirchi' || (id === 'garlands' && has(d, /door|shop|marigold/) && !has(d, /spirit/))) return R('garland', '', 'wall');
    if (/^(pig)$/.test(id)) return R('animal', 'pig', 'any');
    if (/^(iguana)$/.test(id)) return R('animal', 'iguana', 'any');
    if (/^(donkey)$/.test(id)) return R('animal', 'donkey', 'any');
    if (id === 'street_animals') {
      const v = has(d, /\bcats?\b/) ? 'cat' : has(d, /\bdogs?\b/) ? 'dog' : has(d, /goat/) ? 'goat' : has(d, /sheep/) ? 'sheep' : has(d, /donkey/) ? 'donkey' : has(d, /\bcows?\b|cattle|zebu/) ? 'cow' : has(d, /chicken|hen/) ? 'chicken' : 'dog';
      return R('animal', v, 'any');
    }
    if (id === 'cafe_tables') return R('cafe', ['FR', 'BE', 'MC', 'LU'].includes(iso) ? 'bistro' : ['IT', 'ES', 'PT', 'GR', 'HR', 'TR', 'CY', 'MT', 'MA', 'TN', 'AL', 'ME', 'SI', 'IL', 'LB'].includes(iso) ? 'terrace' : '', 'wall');
    if (id === 'plastic_chairs' || id === 'dominoes' || id === 'shisha_corner' || id === 'beer_crate_stools' || id === 'street_food_crowd' || id === 'mahjong_table') return R('chairs', id === 'shisha_corner' ? 'shisha' : id === 'beer_crate_stools' || has(d, /beer crate/) ? 'crates' : id === 'street_food_crowd' || has(d, /stool/) ? 'stools' : '', 'wall');
    if (id === 'laundry_line' || id === 'balcony_life') return R('laundry', '', 'span', { across: has(d, /across|alley|between|lane|street|courtyard/) });
    if (id === 'potted_plants' || id === 'flower_boxes' || id === 'garlands') return R('pots', '', 'wall');
    if (id === 'kimchi_jars') return R('pots', 'jars', 'wall');
    if (/^(parked_scooters|parked_motorbikes|delivery_riders)$/.test(id)) return R('moto', '', 'kerb', { row: true });
    if (/^(parked_bikes|parked_bicycles)$/.test(id)) return R('bikes', '', 'wall', { row: true });
    if (/^(shop_display|goods_on_steps|street_vendors|fruit_seller|banana_bunches|hawkers)$/.test(id)) return R('goods', has(d, /cloth|garment|rack/) ? 'rack' : '', 'wall');
    if (/^(market_crowd|market|market_women|night_market)$/.test(id)) return R('stall', '', 'market', { boost: true });
    if (id === 'bunting' || id === 'flags') return R('string', 'bunting', 'span');
    if (id === 'lantern_string' || id === 'wet_market_lamps') return R('string', 'lantern', 'span');
    if (id === 'papel_picado') return R('string', 'picado', 'span');
    if (id === 'prayer_flags') return R('string', 'prayer', 'span');
    if (id === 'marigold_garland') return R('string', 'garland', 'span');
    if (id === 'hanging_carpets') return R('carpets', '', 'wall');
    if (id === 'benches_babushka') return R('bench', 'plain', 'wall');
    if (id === 'kiosk_cluster') return R('kiosk', 'pavilion', 'kerb');
  }
  return null;
}

// colours when the culture gives none (or gives only an outline colour)
const DEF = {
  animal: { dog: [[176, 140, 96], [60, 50, 44], [220, 210, 190]], cat: [[200, 140, 70], [80, 76, 72], [230, 226, 216], [40, 38, 36]], goat: [[230, 226, 214], [120, 86, 60], [50, 46, 44]], sheep: [[226, 220, 200]], cow: [[236, 232, 222], [200, 196, 186]], donkey: [[130, 120, 110]], pig: [[230, 180, 170]], chicken: [[200, 120, 60], [236, 232, 220], [120, 70, 40]], pigeon: [[130, 134, 144], [90, 94, 104]] },
  chairs: [[236, 236, 232], [200, 40, 40], [40, 110, 200], [60, 160, 80]],
  moto: [[200, 30, 30], [30, 30, 34], [40, 80, 170], [230, 230, 226], [160, 164, 170], [220, 120, 30]],
  bikes: [[40, 40, 44], [140, 30, 30], [30, 60, 120], [200, 200, 196], [60, 100, 60]],
  pots: [[176, 96, 60], [160, 84, 54], [200, 120, 80]],
  string: [[220, 40, 40], [250, 250, 250], [40, 90, 200], [250, 200, 40], [40, 160, 70]],
};

// how many of a family make sense per 100 m at most (the data's dense numbers are for the densest streets),
// the spacing between two of them along a street, the footprint (half extents a, c in m) and whether it is solid
const FAM = {
  postbox: { cap: 6, gap: 40, foot: [0.32, 0.32], tier: 'n', solid: true },
  phonebox: { cap: 3, gap: 60, foot: [0.5, 0.5], tier: 'm', solid: true },
  flagpole: { cap: 30, gap: 12, foot: [0.2, 0.2], tier: 'm' },
  kiosk: { cap: 6, gap: 35, foot: [1.2, 0.9], tier: 'm', solid: true },
  policebox: { cap: 1, gap: 200, foot: [1.9, 1.9], tier: 'm', solid: true },
  bench: { cap: 10, gap: 20, foot: [0.95, 0.3], tier: 'n', solid: true },
  bin: { cap: 14, gap: 18, foot: [0.32, 0.32], tier: 'n' },
  recycling: { cap: 3, gap: 80, foot: [2.0, 0.75], tier: 'm', solid: true },
  dumpster: { cap: 6, gap: 40, foot: [1.0, 0.65], tier: 'm', solid: true },
  bollard: { cap: 60, gap: 1.6, foot: [0.12, 0.12], tier: 'n', solid: true },
  hydrant: { cap: 8, gap: 35, foot: [0.25, 0.25], tier: 'n' },
  newsbox: { cap: 4, gap: 50, foot: [1.0, 0.3], tier: 'n' },
  pharmacy: { cap: 4, gap: 60, foot: [0.35, 0.6], tier: 'm', high: true },
  dish: { cap: 25, gap: 7, foot: [0.4, 0.4], tier: 'm' },
  shrine: { cap: 6, gap: 30, foot: [0.6, 0.55], tier: 'm', solid: true },
  speaker: { cap: 3, gap: 60, foot: [0.6, 0.6], tier: 'm' },
  trunkpaint: { cap: 200, gap: 0, foot: [0.3, 0.3], tier: 'n' },
  umbrella: { cap: 16, gap: 8, foot: [0.95, 0.95], tier: 'm', solid: true },
  stall: { cap: 24, gap: 4, foot: [1.5, 1.0], tier: 'm', solid: true },
  foodstall: { cap: 10, gap: 14, foot: [0.95, 0.9], tier: 'm', solid: true },
  cart: { cap: 8, gap: 16, foot: [1.2, 0.55], tier: 'm' },
  chairs: { cap: 16, gap: 7, foot: [0.95, 0.95], tier: 'n' },
  cafe: { cap: 18, gap: 3, foot: [0.95, 0.75], tier: 'n' },
  moto: { cap: 20, gap: 6, foot: [1.0, 1.0], tier: 'n' },
  bikes: { cap: 36, gap: 4, foot: [1.0, 0.95], tier: 'n' },
  generator: { cap: 8, gap: 15, foot: [0.65, 0.42], tier: 'n', solid: true },
  speedbump: { cap: 6, gap: 60, foot: [3, 0.45], tier: 'n', road: true },
  watertank: { cap: 10, gap: 15, foot: [1.0, 1.0], tier: 'm', solid: true },
  fountain: { cap: 3, gap: 80, foot: [0.6, 0.6], tier: 'm', solid: true },
  column: { cap: 3, gap: 80, foot: [0.75, 0.75], tier: 'm', solid: true },
  bandstand: { cap: 1, gap: 200, foot: [4.0, 4.0], tier: 'm', solid: true },
  mirror: { cap: 8, gap: 25, foot: [0.4, 0.4], tier: 'n' },
  vending: { cap: 10, gap: 20, foot: [0.5, 0.4], tier: 'n', solid: true },
  gaspipe: { cap: 12, gap: 20, foot: [3, 0.15], tier: 'n' },
  cables: { cap: 24, gap: 14, tier: 'm' },
  laundry: { cap: 20, gap: 9, tier: 'm' },
  string: { cap: 14, gap: 12, tier: 'm' },
  pots: { cap: 30, gap: 6, foot: [0.75, 0.3], tier: 'n' },
  goods: { cap: 16, gap: 8, foot: [0.8, 0.35], tier: 'n' },
  carpets: { cap: 8, gap: 15, foot: [1.3, 0.1], tier: 'n' },
  playground: { cap: 2, gap: 60, foot: [2.5, 1.5], tier: 'm', solid: true },
  carpetrack: { cap: 3, gap: 40, foot: [1.3, 0.2], tier: 'n' },
  animal: { cap: 12, gap: 14, foot: [0.5, 0.6], tier: 'n' },
  shadesail: { cap: 4, gap: 30, foot: [3, 2.3], tier: 'm' },
  belisha: { cap: 4, gap: 30, foot: [0.2, 0.2], tier: 'n' },
  memorial: { cap: 1, gap: 200, foot: [1.0, 1.0], tier: 'm', solid: true },
  hoop: { cap: 8, gap: 25, foot: [0.6, 0.7], tier: 'm' },
  lanterns: { cap: 10, gap: 12, foot: [1.1, 0.5], tier: 'n', high: true },
  barberpole: { cap: 2, gap: 60, foot: [0.15, 0.35], tier: 'n', high: true },
  railing: { cap: 80, gap: 0, tier: 'n' },
  flowers: { cap: 6, gap: 10, foot: [0.85, 0.4], tier: 'n' },
  // (2026-11-30)
  acunit: { cap: 24, gap: 8, foot: [0.55, 0.2], tier: 'm', high: true },
  rooftank: { cap: 30, gap: 6, foot: [0.8, 0.8], tier: 'm' },
  nobori: { cap: 12, gap: 18, foot: [1.0, 0.2], tier: 'm' },
  noren: { cap: 14, gap: 10, foot: [0.85, 0.12], tier: 'n', high: true },
  tabac: { cap: 3, gap: 80, foot: [0.2, 0.3], tier: 'm', high: true },
  busstop: { cap: 6, gap: 60, foot: [0.3, 0.15], tier: 'n' },
  milestone: { cap: 4, gap: 60, foot: [0.27, 0.12], tier: 'n', solid: true },
  steamstack: { cap: 3, gap: 60, foot: [0.45, 0.45], tier: 'n', road: true },
  stonelantern: { cap: 4, gap: 40, foot: [0.35, 0.35], tier: 'n', solid: true },
  meterbox: { cap: 12, gap: 16, foot: [0.6, 0.12], tier: 'n', high: true },
  garland: { cap: 14, gap: 10, foot: [0.8, 0.15], tier: 'n', high: true },
  posters: { cap: 20, gap: 10, foot: [0.9, 0.03], tier: 'n', high: true },
  manhole: { cap: 10, gap: 20, foot: [0.35, 0.35], tier: 'n', road: true },
  treeguard: { cap: 200, gap: 0, foot: [0.9, 0.9], tier: 'n' },
};
const FOOT = { kiosk: { hex: [1.3, 1.3], container: [3.05, 1.5], pavilion: [1.7, 1.3], booth: [0.75, 0.75], shack: [1.6, 1.3], money: [0.85, 0.75] }, bench: { platform: [1.15, 1.15], charpai: [1.0, 0.5] },
  animal: { cat: [0.15, 0.3], chicken: [0.7, 0.7], pigeon: [0.7, 0.7], cow: [0.45, 1.1], donkey: [0.35, 0.8], goat: [0.25, 0.6] }, postbox: { wall: [0.3, 0.3], rural: [0.2, 0.4] },
  fountain: { sabil: [0.75, 0.6], pump: [0.65, 0.75], basin: [1.4, 1.4], trough: [1.4, 0.5] }, vending: { row: [1.4, 0.45] }, cafe: { bistro: [0.7, 0.72] }, phonebox: { hood: [0.45, 0.3] }, bin: { wheelie: [1.0, 0.4] }, goods: { rack: [0.8, 0.2] } };
// sharing a chunk's budget (propkit.js allocate): the street life that makes a place (café runs, vending rows, bike
// rows, stalls; weight < 1) is built first, rows of filler (bollards, railings, pots, bins; weight > 1) last, the
// rest in between; the weight also scales an item's count in the round-robin inside its group
const SHARE = { flowers: 0.4, cafe: 0.4, vending: 0.4, bikes: 0.5, stall: 0.5, kiosk: 0.5, foodstall: 0.6, umbrella: 0.6, chairs: 0.6, moto: 0.8, bollard: 1.6, railing: 1.6, pots: 1.2, bin: 1.3, acunit: 1.2, manhole: 1.3, posters: 1.2 };
// the height band (m over the pavement) a wall item takes on the facade (the wall occupancy in planPropKit)
function wallSpan(fam, v, y0, n) {
  switch (fam) {
    case 'noren': return [1.3, 2.3];
    case 'lanterns': return [1.65, 2.5];
    case 'acunit': { const b = y0 || 2.7; return [b - 0.1, b + 0.7 + ((n || 1) > 1 ? 1.0 : 0)]; }
    case 'tabac': { const b = y0 || 2.9; return [b - 0.6, b + 0.65]; }
    case 'pharmacy': { const b = y0 || 2.75; return [b - 0.25, b + 0.5]; }
    case 'barberpole': return [1.45, 2.55];
    case 'garland': return [1.75, 2.5];
    case 'posters': return [1.1, 2.1];
    case 'meterbox': return [1.15, 1.95];
    case 'flagpole': { const b = y0 || 3.1; return [b - 0.1, b + 1.2]; }
    case 'carpets': return [0.85, 3.0];
    case 'postbox': return v === 'wall' ? [0.9, 1.6] : [0, 1.6];
    case 'shrine': return [0, v === 'spirit' ? 2.7 : 1.4];
    case 'fountain': return [0, 2.8];
    case 'vending': return [0, 1.95];
    default: return [0, 1.0];
  }
}
const footOf = (fam, v) => (FOOT[fam] && FOOT[fam][v]) || (FAM[fam] && FAM[fam].foot) || [0.5, 0.5];

export function kitOf(K) {
  if (!K || !K.C) return [];
  const { C, iso } = K;
  const out = [];
  for (const [kind, list] of [['props', C.props || []], ['lively', C.lively || []]]) {
    for (const p of list) {
      const s = classify(p, iso, kind);
      if (!s) continue;
      let c = cols(p);
      if (s.fam === 'animal') c = (c.length >= 2 ? c : DEF.animal[s.v]) || c || [];
      if (!c.length && DEF[s.fam]) c = DEF[s.fam];
      if (s.fam === 'string' && (s.v === 'bunting') && C.flag) c = C.flag.map(hexRGB).filter(Boolean);
      if (s.fam === 'string' && s.v === 'prayer') c = [[40, 90, 200], [250, 250, 250], [220, 40, 40], [40, 160, 70], [250, 210, 40]];
      if (s.fam === 'string' && s.v === 'lantern' && (!p.colors || !p.colors.length)) c = [[220, 40, 40]];
      if (s.fam === 'string' && s.v === 'lights') c = c.length > 1 && /flag|bunting|pennant/.test(p.desc || '') ? c : [[255, 236, 180]];
      if (s.fam === 'chairs' && c.length < 2) c = [...c, ...DEF.chairs];
      if (s.fam === 'bikes') s.style = ['NL', 'DK', 'BE'].includes(iso) ? 'dutch' : ['JP', 'CN', 'TW'].includes(iso) ? 'mamachari' : '';
      if (s.fam === 'animal' && (s.v === 'pigeon' || s.v === 'crow') && !cols(p).length) c = s.v === 'crow' ? [[34, 34, 40]] : [[130, 134, 146], [112, 116, 128], [150, 150, 156]];
      if (s.fam === 'animal' && s.v === 'monkey') c = [[150, 120, 90]];
      if (s.fam === 'cafe' && s.v === 'bistro' && c.length < 3) c = [c[0] || [200, 40, 40], c[1] || WHITE_, null].filter(Boolean);
      // laundry: the clothes in mixed everyday colours whatever the data says
      if (s.fam === 'laundry') c = [[236, 236, 230], [90, 120, 190], [210, 70, 70], [240, 200, 80], [120, 170, 120], [200, 140, 180], [60, 60, 70]];
      if (!Array.isArray(c)) c = [];
      out.push({ id: p.id, kind, ...s, per100m: Number.isFinite(p.per100m) ? p.per100m : 0.3, priority: p.priority || (kind === 'lively' ? 2 : 2), cols: c, sz: Array.isArray(p.size) ? p.size : null, desc: p.desc || '' });
    }
  }
  // the same family + variant listed twice (props and lively): keep one, with the larger density
  const seen = new Map();
  for (const w of out) { const k = `${w.fam}:${w.v}:${w.slot}`; const o = seen.get(k); if (!o || o.per100m < w.per100m) seen.set(k, w); }
  return [...seen.values()].sort((a, b) => a.priority - b.priority || b.per100m - a.per100m);
}

/** Painted kerbs (kerb_paint / painted_kerb): { share of kerb runs, colours a, b } or null. */
export function kerbPaintOf(K) {
  const p = K?.C?.props?.find((q) => q.id === 'kerb_paint' || q.id === 'painted_kerb');
  if (!p || !(p.per100m > 0)) return null;
  const c = cols(p, [[250, 250, 250], [30, 30, 30]]);
  const a = c[0], b = c.find((x, i) => i > 0 && Math.abs(x[0] - a[0]) + Math.abs(x[1] - a[1]) + Math.abs(x[2] - a[2]) > 120) || (a[0] + a[1] + a[2] > 500 ? [30, 30, 30] : [250, 250, 250]);
  return { share: Math.max(0.15, Math.min(0.85, p.per100m / 12)), a, b, tex: kerbPaintTexture(a, b) };
}

// the points the lint checks under a prop's footprint (metres): centre + corners at 95 %
function lintPts(x, z, ha, hc, f, wall) {
  const rx = -f[1], rz = f[0], out = [];
  for (const [sa, sc] of [[0, 0], [-0.95, -0.95], [0.95, -0.95], [0.95, 0.95], [-0.95, 0.95]]) { const c = wall ? (sc + 1) * hc + 0.05 : sc * hc; out.push([x + rx * sa * ha + f[0] * c, z + rz * sa * ha + f[1] * c]); }
  return out;
}

// ---- a spatial index over the buildings (units) -------------------------------------------------------------
function buildingIndex(blds, cell = 1200) {
  const grid = new Map();
  for (const b of blds) for (let i = Math.floor(b.x0 / cell); i <= Math.floor(b.x1 / cell); i++) for (let j = Math.floor(b.z0 / cell); j <= Math.floor(b.z1 / cell); j++) { const k = i * 65536 + j; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b); }
  const at = (x, z) => grid.get(Math.floor(x / cell) * 65536 + Math.floor(z / cell)) || [];
  const inside = (x, z) => { for (const b of at(x, z)) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && pointInPolygon(x, z, b.outer, b.holes)) return b; return null; };
  // the nearest edge of building b to (x, z): { d, nx, nz (outward), px, pz }
  const edgeOf = (b, x, z) => {
    let best = null;
    for (const r of [b.outer, ...b.holes]) for (let k = 0; k < r.length; k++) {
      const p = r[k], q = r[(k + 1) % r.length], dx = q[0] - p[0], dz = q[1] - p[1], l2 = dx * dx + dz * dz;
      if (l2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / l2)), px = p[0] + dx * t, pz = p[1] + dz * t, d = Math.hypot(x - px, z - pz);
      const l = Math.sqrt(l2);
      if (!best || d < best.d) best = { d, px, pz, nx: dz / l, nz: -dx / l, len: l, t, ex: dx / l, ez: dz / l };
    }
    // (outlines are CCW seen from above with z down: the outward normal of a -> b is (-dz, dx)... check the side)
    if (best) { const ox = best.px + best.nx * 30, oz = best.pz + best.nz * 30; if (pointInPolygon(ox, oz, b.outer, b.holes)) { best.nx = -best.nx; best.nz = -best.nz; } }
    return best;
  };
  return { inside, edgeOf };
}

// ---- occupancy (metres): circles ----------------------------------------------------------------------------
function occupancy(cell = 4) {
  const grid = new Map();
  const key = (i, j) => i * 65536 + j;
  return {
    add(x, z, r, tag = '') { const it = [x, z, r, tag]; for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++) for (let j = Math.floor((z - r) / cell); j <= Math.floor((z + r) / cell); j++) { const k = key(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(it); } },
    hit(x, z, r, tag = null, gap = 0) {
      for (let i = Math.floor((x - r - gap) / cell); i <= Math.floor((x + r + gap) / cell); i++) for (let j = Math.floor((z - r - gap) / cell); j <= Math.floor((z + r + gap) / cell); j++) {
        for (const [ox, oz, or, ot] of grid.get(key(i, j)) || []) {
          const d = Math.hypot(ox - x, oz - z);
          if (d < or + r) return true;
          if (tag && ot === tag && d < gap) return true;
        }
      }
      return false;
    },
  };
}

// ---- the plan -----------------------------------------------------------------------------------------------
/**
 * ctx: { G (ground.js), P, blds, scene, meshY(xU, zU), lakeAt(xU, zU) -> bool, street (street.js output), lamps (props.js spots),
 *        signs (signs.js placed list), trees (built trees: { x, z (m), rU }), avoid [[x, z, r] m], log, maxItems }
 */
export function planPropKit(K, ctx) {
  const t0 = Date.now();
  const { G, P, blds, scene, meshY, lakeAt = () => false, street = null, lamps = [], signs = [], trees = [], avoid = [], log = () => {} } = ctx;
  const U = P.U;
  const plan = { items: [], spans: [], stats: { wanted: 0, placed: {}, dropped: {}, ms: 0 }, K, iso: K?.iso || null, U };
  const kit = kitOf(K);
  plan.kit = kit;
  if (!kit.length || !G) { plan.stats.ms = Date.now() - t0; return plan; }
  const BI = buildingIndex(blds);
  plan.BI = BI;
  const inB = (xm, zm) => !!BI.inside(xm * U, zm * U);
  const W2 = P.W / 2 / U - 1.2, H2 = P.H / 2 / U - 1.2; // metres from the centre to the usable border
  const inLevel = (x, z) => Math.abs(x) < W2 && Math.abs(z) < H2;
  const mAt = (x, z) => G.materialAt(x, z);
  const gY = (x, z) => meshY(x * U, z * U) / U; // metres
  const occ = occupancy(4);
  // what stands there already: street.js, props.js lamps, sign poles, trees, the spawn / car spots
  if (street) {
    for (const p of street.poles || []) occ.add(p.x, p.z, 0.45);
    for (const p of street.lights || []) occ.add(p.x, p.z, 0.55);
    for (const p of street.bollards || []) occ.add(p.x, p.z, 0.35);
    for (const p of street.vending || []) occ.add(p.x, p.z, 0.6);
    for (const p of street.shelters || []) occ.add(p.x, p.z, 2.3);
    for (const p of street.planters || []) occ.add(p.x, p.z, 1.0);
    for (const p of street.bushes || []) occ.add(p.x, p.z, p.r || 0.8);
    for (const c of street.cars || []) occ.add(c.x, c.z, (c.L || 4.6) / 2 + 0.3);
    if (street.fountain) occ.add(street.fountain.x, street.fountain.z, street.fountain.r + 1.5);
  }
  for (const l of lamps) occ.add(l.x, l.z, l.type === 'bench' ? 1.0 : 0.45);
  for (const t of G.trees || []) occ.add(t.x, t.z, 0.7);
  for (const [x, z, r] of avoid) occ.add(x, z, r);
  const signBoxes = [];
  for (const s of signs || []) {
    if (s.pole) occ.add(s.pole[0] / U, s.pole[1] / U, 0.4);
    const c = s.corners || [];
    if (!c.length) continue;
    const xs = c.map((v) => v[0] / U), ys = c.map((v) => v[1] / U), zs = c.map((v) => v[2] / U);
    signBoxes.push([Math.min(...xs) - 0.3, Math.min(...ys) - 0.3, Math.min(...zs) - 0.3, Math.max(...xs) + 0.3, Math.max(...ys) + 0.3, Math.max(...zs) + 0.3]);
  }
  const hitsSign = (x, z, y0, y1, r) => signBoxes.some((b) => x + r > b[0] && x - r < b[3] && z + r > b[2] && z - r < b[5] && y1 > b[1] && y0 < b[4]);

  // ---- slots (metres)
  const pools = { kerb: [], wall: [], corner: [], plaza: [], bigplaza: [], open: [], span: [], roof: [], lot: [], road: [], market: [], wallside: [] };
  const roads = G.roads.filter((ri) => ri.pts.length >= 2 && !/motorway|trunk|steps|track|bridleway|path|cycleway/.test(ri.kind));
  let streetLen = 0;
  const marketish = new Set();
  const pois = (scene.pois || []).filter((p) => /market|marketplace|bazaar|souk/.test(String(p.type || '') + ' ' + String(p.name || '').toLowerCase()));
  for (const [ri, road] of roads.entries()) {
    const pts = road.pts;
    const drivable = road.drivable;
    const pedestrian = /pedestrian|living_street/.test(road.kind);
    if (!drivable && !pedestrian && !/footway|service/.test(road.kind)) continue;
    let along = 0, next = 0;
    const step = 2;
    const isMarket = pois.some((p) => pts.some((q) => Math.hypot(q[0] - p.x, q[1] - p.z) < 35)) || (pedestrian && (road.r.width || 6) < 14);
    if (isMarket) marketish.add(ri);
    for (let s = 0; s + 1 < pts.length; s++) {
      const a = pts[s], b = pts[s + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) continue;
      const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      while (next <= along + len) {
        const t = (next - along) / len, px = a[0] + (b[0] - a[0]) * t, pz = a[1] + (b[1] - a[1]) * t;
        if (inLevel(px, pz)) {
          streetLen += step / (drivable || pedestrian ? 1 : 2);
          const sides = { };
          for (const side of [1, -1]) {
            const nx = -uz * side, nz = ux * side;
            const e = drivable ? (side > 0 ? road.L[s] + (road.L[s + 1] - road.L[s]) * t : road.R[s] + (road.R[s + 1] - road.R[s]) * t) : Math.max(pedestrian ? 3 : 0.8, (road.r.width || (pedestrian ? 6 : 2)) / 2);
            // the house front on this side
            let wd = Infinity;
            for (let dd = e + 0.2; dd <= e + 14; dd += 0.25) { const qx = px + nx * dd, qz = pz + nz * dd; if (!inLevel(qx, qz)) break; if (inB(qx, qz)) { wd = dd; break; } }
            sides[side] = { e, wd, nx, nz };
            const sw = Number.isFinite(wd) ? wd - e : (drivable ? (road.SW[s] || 0) : 0);
            const key = `${ri}:${side}`;
            // kerb slot: the pavement just behind the kerb (or the edge of a pedestrian street)
            if (drivable && sw >= 1.6) {
              const d = e + 0.62, x = px + nx * d, z = pz + nz * d;
              if (WALKM.has(mAt(x, z)) || SOFTM.has(mAt(x, z))) (isMarket ? pools.market : pools.kerb).push({ x, z, f: [nx, nz], n: [-nx, -nz], u: [ux, uz], sw, room: sw - 0.62, key, along: next, ri, side, drivable, kerb: true });
            } else if (pedestrian) {
              const d = Math.min(e - 0.8, Number.isFinite(wd) ? wd - 2.2 : e - 0.8), x = px + nx * d, z = pz + nz * d;
              if (d > 0.5 && WALKM.has(mAt(x, z))) (isMarket ? pools.market : pools.kerb).push({ x, z, f: [-nx, -nz], n: [nx, nz], u: [ux, uz], sw: e * 2, room: Number.isFinite(wd) ? wd - d : 3, key, along: next, ri, side, drivable: false });
            }
            // wall slot: at the house front, facing the street
            if (Number.isFinite(wd) && wd - e >= (drivable ? 1.7 : 1.2)) {
              const x = px + nx * (wd - 0.05), z = pz + nz * (wd - 0.05);
              const bb = BI.inside((x + nx * 0.4) * U, (z + nz * 0.4) * U);
              if (bb) {
                const E = BI.edgeOf(bb, x * U, z * U);
                if (E && E.d < 0.6 * U && Math.abs(E.nx * -nx + E.nz * -nz) > 0.7) {
                  const wx = E.px / U, wz = E.pz / U;
                  pools.wall.push({ x: wx, z: wz, f: [E.nx, E.nz], u: [E.ex, E.ez], sw: wd - e, room: wd - e - 0.6, key, along: next, ri, side, b: bb, edgeLen: E.len / U, edgeT: E.t, drivable, wd, e });
                }
              }
            }
          }
          // spans across narrow streets: house fronts on both sides, tall enough
          if (next % 6 < step && Number.isFinite(sides[1].wd) && Number.isFinite(sides[-1].wd)) {
            const w = sides[1].wd + sides[-1].wd;
            if (w >= 3 && w <= 17) {
              const A = [px + sides[1].nx * (sides[1].wd + 0.05), pz + sides[1].nz * (sides[1].wd + 0.05)], B = [px + sides[-1].nx * (sides[-1].wd + 0.05), pz + sides[-1].nz * (sides[-1].wd + 0.05)];
              const bA = BI.inside(A[0] * U, A[1] * U), bB = BI.inside(B[0] * U, B[1] * U);
              if (bA && bB && bA !== bB) {
                const eave = (b) => (b.top - (((b.src && b.src.roofHeight) || 0) * U)) / U;
                const g = gY(px, pz);
                const top = Math.min(eave(bA), eave(bB)) - g;
                if (top > 4.6) pools.span.push({ A: [A[0] - sides[1].nx * 0.05, A[1] - sides[1].nz * 0.05], B: [B[0] - sides[-1].nx * 0.05, B[1] - sides[-1].nz * 0.05], x: px, z: pz, w, top, ri, along: next, drivable, bA, bB, slabs: SLAB_STYLES.has(bA.style) || SLAB_STYLES.has(bB.style) });
              }
            }
          }
          // the carriageway itself (speed bumps): mid-block on residential streets
          if (drivable && /residential|unclassified|living|service|tertiary/.test(road.kind) && next % 10 < step) pools.road.push({ x: px, z: pz, f: [ux, uz], len: (road.L[s] + road.R[s]) * 0.98, ri, along: next });
        }
        next += step;
      }
      along += len;
    }
  }
  streetLen = Math.max(50, streetLen);
  // junction corners
  for (const J of G.junctions || []) {
    for (let k = 0; k < 12; k++) {
      const an = (k / 12) * Math.PI * 2 + 0.13;
      for (const d of [J.r + 2.2, J.r + 3.5]) {
        const x = J.x + Math.cos(an) * d, z = J.z + Math.sin(an) * d;
        if (!inLevel(x, z) || !WALKM.has(mAt(x, z))) continue;
        // room to the house front behind the corner
        let room = 6;
        for (let dd = 0.3; dd < 6; dd += 0.3) if (inB((x + Math.cos(an) * dd), (z + Math.sin(an) * dd))) { room = dd; break; }
        pools.corner.push({ x, z, f: [-Math.cos(an), -Math.sin(an)], room, sw: room + 1, corner: true });
        break;
      }
    }
  }
  // plazas and open ground: grid samples with their free radius
  {
    const W = G.nx * G.res, Hh = G.nz * G.res;
    for (let z = G.Z0 + 3; z < G.Z0 + Hh - 3; z += 3) for (let x = G.X0 + 3; x < G.X0 + W - 3; x += 3) {
      const jx = x + (H(x, z, 71) - 0.5) * 1.5, jz = z + (H(x, z, 72) - 0.5) * 1.5;
      if (!inLevel(jx, jz)) continue;
      const m = mAt(jx, jz);
      const walk = m === MAT.PLAZA || m === MAT.COBBLE, soft = SOFTM.has(m) && m !== MAT.PHOTO;
      if (!walk && !soft) continue;
      if (soft && (x - G.X0) % 6 > 3) continue; // (coarser on open ground)
      if (inB(jx, jz) || (G.forest && G.forest.at(jx, jz) > 0.3)) continue;
      let r = 0;
      for (let rr = 1; rr <= 10; rr += 1) {
        let ok = true;
        for (let k = 0; k < 10 && ok; k++) { const a = (k / 10) * Math.PI * 2, qx = jx + Math.cos(a) * rr, qz = jz + Math.sin(a) * rr; const q = mAt(qx, qz); if (ROADM.has(q) || !inLevel(qx, qz) || inB(qx, qz)) ok = false; }
        if (!ok) break;
        r = rr;
      }
      if (r < 2) continue;
      // near buildings (courtyards, yards; not the middle of a park or a field)
      let nearB = false;
      for (let k = 0; k < 8 && !nearB; k++) { const a = (k / 8) * Math.PI * 2; for (const d of [6, 12, 20]) if (inB(jx + Math.cos(a) * d, jz + Math.sin(a) * d)) { nearB = true; break; } }
      const sp = { x: jx, z: jz, r, f: [Math.cos(H(jx, jz, 73) * 6.28), Math.sin(H(jx, jz, 73) * 6.28)], room: r, sw: r * 2 };
      if (walk) { pools.plaza.push(sp); if (r >= 7) pools.bigplaza.push(sp); }
      else if (nearB) pools.open.push(sp);
    }
    pools.bigplaza.sort((a, b) => b.r - a.r);
  }
  // flat roof edges that face a street (dishes, loudspeakers)
  for (const b of blds) {
    const src = b.src || {};
    if ((src.roofHeight || 0) > 0.3 || (src.roofShape && src.roofShape !== 'flat')) continue;
    const top = b.top / U, gmax = b.gmax / U;
    if (top - gmax < 5 || top - gmax > 60) continue;
    const r = b.outer;
    for (let k = 0; k < r.length; k++) {
      const p = r[k], q = r[(k + 1) % r.length], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz);
      if (l < 5 * U) continue;
      const E = BI.edgeOf(b, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      if (!E) continue;
      const mx = (p[0] + q[0]) / 2 / U, mz = (p[1] + q[1]) / 2 / U;
      if (inB(mx + E.nx * 4, mz + E.nz * 4)) continue; // another building right in front
      for (let t = 0.25; t < 1; t += 0.5) {
        const x = (p[0] + dx * t) / U - E.nx * 0.7, z = (p[1] + dz * t) / U - E.nz * 0.7;
        if (!inLevel(x, z) || BI.inside(x * U, z * U) !== b) continue;
        pools.roof.push({ x, z, f: [E.nx, E.nz], y: top, b, roof: true, room: 9, sw: 9 });
      }
    }
  }
  // suburban lots: the strip between a house and its street (kerb mailboxes, basketball hoops)
  if (K.place && (K.place.urban === 'suburban' || K.place.urban === 'rural' || K.place.urban === 'urban')) {
    for (const k of pools.kerb) {
      if (!k.drivable || k.sw < 3) continue;
      // a house within 14 m behind this kerb spot, small
      let hit = null;
      for (let d = 1; d < 16 && !hit; d += 0.5) { const bb = BI.inside((k.x - k.n[0] * d) * U, (k.z - k.n[1] * d) * U); if (bb) hit = { bb, d }; }
      if (!hit || hit.bb.areaU / (U * U) > 450) continue;
      pools.lot.push({ ...k, house: hit.bb, toHouse: hit.d });
    }
  }
  pools.wallside = pools.wall.filter((w) => w.room > 2.6);
  pools.any = [...pools.kerb, ...pools.plaza, ...pools.open, ...pools.wall.filter((w) => w.room > 1.8).map((w) => ({ ...w, x: w.x + w.f[0] * 1.0, z: w.z + w.f[1] * 1.0 }))];

  // ---- placing
  const order = (list, salt) => list.map((s, i) => [H(s.x, s.z, salt) + (s.r ? -s.r * 0.01 : 0), i]).sort((a, b) => a[0] - b[0]).map(([, i]) => list[i]);
  const placedBy = new Map();
  const solids = [];
  const isFree = (x, z, ha, hc, f, { wall = false, road = false, slope = 0.3 } = {}) => {
    const rx = -f[1], rz = f[0];
    const pts = [];
    // (a margin of 8 cm: the ground raster is 15 cm)
    const ha2 = ha + 0.08, hc2 = hc + 0.04;
    for (const sa of [-1, -0.5, 0, 0.5, 1]) for (const sc of [-1, 0, 1]) pts.push([sa * ha2, (wall ? (sc + 1) * hc2 + 0.03 : sc * (hc2 + 0.04))]);
    let lo = Infinity, hi = -Infinity;
    const all = [...pts.map(([a, c]) => [x + rx * a + f[0] * c, z + rz * a + f[1] * c]), ...lintPts(x, z, ha, hc, f, wall)];
    for (const [px, pz] of all) {
      if (!inLevel(px, pz) || inB(px, pz) || lakeAt(px * U, pz * U)) return false;
      const m = mAt(px, pz);
      if (!road && ROADM.has(m)) return false;
      if (m === MAT.WATER) return false;
      const g = gY(px, pz);
      lo = Math.min(lo, g); hi = Math.max(hi, g);
    }
    return hi - lo <= slope ? { lo, hi } : false;
  };
  const counts = {};
  const wallOcc = new Map();
  const wallNear = (x, z) => { const out = [], i0 = Math.floor(x / 8), j0 = Math.floor(z / 8); for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) { const l = wallOcc.get(i * 65536 + j); if (l) out.push(...l); } return out; };
  const place = (w, sp, extra = {}) => {
    const fam = w.fam, F = FAM[fam] || {};
    const [ha, hc] = extra.foot || footOf(fam, w.v);
    const f = extra.f || sp.f;
    let x = sp.x, z = sp.z;
    const wall = w.slot === 'wall' && !extra.notWall;
    // kerb items: their back edge just behind the kerb stone (deep ones move into the pavement)
    if (sp.kerb && !wall && hc > 0.2) { x += f[0] * (hc - 0.2); z += f[1] * (hc - 0.2); }
    const high = F.high || extra.high;
    const r = Math.max(ha, hc);
    // the room left on the pavement for Mario (and pedestrians) to pass
    if (!high && !extra.noRoom && sp.room !== undefined && sp.room - (wall ? 2 * hc : r * 2) < (F.solid ? 1.25 : 0.9) && !sp.roof) return false;
    const cx = wall ? x + f[0] * hc : x, cz = wall ? z + f[1] * hc : z;
    // the footprint as circles: one for a compact item, a row along its length for a long one (a row of vending
    // machines is 4 m long and 0.8 m deep: one circle of 2 m would block everything round it)
    const rx = -f[1], rz = f[0];
    const circles = [];
    if (ha > hc * 1.6) { const rr = hc + 0.05, n = Math.max(2, Math.ceil((2 * ha - 2 * rr) / (rr * 1.4)) + 1); for (let i = 0; i < n; i++) { const o = -ha + rr + (2 * ha - 2 * rr) * i / (n - 1); circles.push([cx + rx * o, cz + rz * o, rr]); } }
    else circles.push([cx, cz, r]);
    if (!high && !sp.roof && (circles.some(([qx, qz, qr]) => occ.hit(qx, qz, qr * 0.92)) || occ.hit(cx, cz, 0.01, fam, F.gap * 0.5 * (extra.gapK ?? 1)))) return false;
    if (high && occ.hit(cx, cz, 0.05, fam, F.gap * 0.5)) return false;
    let gr = null;
    if (!sp.roof) {
      gr = isFree(x, z, ha, hc, f, { wall, road: !!F.road, slope: F.solid ? 0.22 : 0.35 });
      if (!gr) return false;
    }
    const y0 = (extra.y0 ?? w.y0 ?? 0), y1 = y0 + (high ? 2.0 : 2.5);
    if (high && hitsSign(cx, cz, (gr ? gr.lo : 0) + y0 - 0.5, (gr ? gr.hi : 0) + y1, r)) return false;
    // the house front's own occupancy: wall items (noren, lanterns, AC units, signs, posters ...) never overlap each
    // other along the wall where their heights overlap, and never a shop sign
    let wv = null;
    if (wall && sp.u) {
      const [vy0, vy1] = wallSpan(fam, w.v, extra.y0 ?? w.y0, extra.n);
      wv = { x, z, u: sp.u, n: f, ha, y0: vy0, y1: vy1, onWall: vy0 >= 0.85 };
      for (const o of wallNear(x, z)) {
        if (!o.onWall && !wv.onWall) continue; // (two things standing on the pavement: the circles above judge them)
        const dx = x - o.x, dz = z - o.z;
        if (Math.abs(dx * o.n[0] + dz * o.n[1]) > 0.8 || o.n[0] * f[0] + o.n[1] * f[1] < 0.5) continue;
        if (Math.abs(dx * o.u[0] + dz * o.u[1]) < ha + o.ha + 0.12 && vy1 > o.y0 && vy0 < o.y1) return false;
      }
      if (vy1 > 1.6 && hitsSign(cx, cz, (gr ? gr.lo : 0) + Math.max(vy0, 1.4), (gr ? gr.hi : 0) + vy1, Math.max(0.2, hc))) return false;
    }
    if (w.slot === 'wall' && high && sp.b && (SLAB_STYLES.has(sp.b.style))) return false;
    const it = { fam, v: w.v, id: w.id, style: w.style, x, z, f, cols: w.cols, sz: w.sz, seed: H(x, z, 91), tier: F.tier || 'n', foot: [ha, hc], wall, solid: !!F.solid, roof: !!sp.roof, y: sp.y, road: !!F.road, ...extra };
    delete it.notWall; delete it.noRoom; delete it.gapK; delete it.high;
    plan.items.push(it);
    if (high) occ.add(cx, cz, 0.3, fam); else for (const [qx, qz, qr] of circles) occ.add(qx, qz, qr, fam);
    if (wv) { const k = Math.floor(x / 8) * 65536 + Math.floor(z / 8); if (!wallOcc.has(k)) wallOcc.set(k, []); wallOcc.get(k).push(wv); }
    it.pri = w.priority || 2;
    counts[fam] = (counts[fam] || 0) + 1;
    if (it.solid) solids.push(it);
    return it;
  };

  const maxItems = ctx.maxItems ?? 900;
  for (const w of kit) {
    if (plan.items.length >= maxItems) break;
    const F = FAM[w.fam];
    if (!F && w.fam !== 'trunkpaint') continue;
    plan.stats.wanted++;
    const per = Math.max(0, w.per100m);
    // the data's densities are for ordinary town streets: street furniture thins out in suburbs and the countryside
    const D = K.place?.density || {};
    let urb = K.place?.urban || 'urban';
    if (urb === 'urban' && (D.cover ?? 1) < 0.25 && (D.medianH ?? 99) < 12) urb = 'suburban'; // (low-rise detached houses)
    const townOnly = /^(bollard|kiosk|newsbox|foodstall|cart|umbrella|stall|column|phonebox|pharmacy|cafe|chairs|goods|carpets|lanterns|railing|vending|bin|bench|string|cables|laundry|generator|recycling|dumpster|postbox)$/.test(w.fam) && !(w.fam === 'postbox' && w.v === 'rural');
    const dens = !townOnly ? 1 : urb === 'rural' ? 0.15 : urb === 'suburban' ? 0.45 : 1;
    let want = per * streetLen / 100 * dens * (w.v === 'meter' && urb !== 'dense' ? 0.35 : 1);
    const capN = (F?.cap ?? 10) * Math.max(1, streetLen / 1000);
    want = Math.min(want, capN);
    const key = `${w.fam}:${w.v}`;
    let n = 0;
    const done = () => { placedBy.set(key, (placedBy.get(key) || 0) + n); plan.stats.placed[w.id] = (plan.stats.placed[w.id] || 0) + n; };
    // ---- special families
    if (w.fam === 'treeguard') {
      // cast-iron grates round the street trees on the pavement (not in parks: only on walkable paving)
      for (const t of trees) if (H(t.x, t.z, 103) < 0.85 && !ROADM.has(mAt(t.x, t.z)) && [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => WALKM.has(mAt(t.x + dx * 1.3, t.z + dz * 1.3))).length >= 3 && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => !ROADM.has(mAt(t.x + dx * 0.95, t.z + dz * 0.95)))) { plan.items.push({ fam: 'treeguard', v: '', id: w.id, x: t.x, z: t.z, rU: t.rU, f: [1, 0], cols: w.cols, tier: 'n', foot: [0.9, 0.9], seed: H(t.x, t.z, 104), tree: true }); n++; }
      done(); continue;
    }
    if (w.fam === 'trunkpaint') {
      const share = Math.min(0.9, 0.3 + per * 0.15);
      for (const t of trees) if (H(t.x, t.z, 101) < share && !ROADM.has(mAt(t.x, t.z))) { plan.items.push({ fam: 'trunkpaint', v: w.v, id: w.id, x: t.x, z: t.z, rU: t.rU, f: [1, 0], cols: w.cols, tier: 'n', foot: [0.3, 0.3], seed: H(t.x, t.z, 102), tree: true }); n++; }
      done(); continue;
    }
    if (w.fam === 'bandstand' || w.fam === 'memorial') {
      for (const sp of pools.bigplaza) { if (n >= 1) break; const r = w.fam === 'bandstand' ? Math.min(4.2, sp.r * 0.45) : 1; if (sp.r < (w.fam === 'bandstand' ? 8 : 5)) continue; if (place(w, sp, { foot: [r + 0.9, r + 0.9], r, f: [1, 0] })) n++; }
      done(); continue;
    }
    if (w.slot === 'span') {
      const target = Math.max(per > 0 ? 1 : 0, Math.round(want));
      const gap = F.gap;
      const taken = plan.spans;
      for (const sp of order(pools.span, 111 + w.id.length)) {
        if (n >= target) break;
        if (w.fam === 'laundry' && (sp.w > 9 || !w.across)) continue;
        if (w.fam === 'cables' && sp.w > 16) continue;
        if (w.fam === 'string' && sp.w < 4) continue;
        if (taken.some((o) => Math.hypot(o.x - sp.x, o.z - sp.z) < (o.fam === w.fam ? gap : 4))) continue;
        const ymin = Math.max(4.6, Math.min(sp.top - 0.8, w.fam === 'cables' ? 5.8 : w.fam === 'laundry' ? 5.0 + H(sp.x, sp.z, 5) * 3 : 5.2));
        if (ymin > sp.top - 0.6) continue;
        if (sp.slabs && w.fam !== 'cables') continue;
        // the ends must not hit a sign; the lowest point stays above 3.6 m (trucks, the car camera)
        if (hitsSign(sp.A[0], sp.A[1], ymin - 1, ymin + 0.5, 0.5) || hitsSign(sp.B[0], sp.B[1], ymin - 1, ymin + 0.5, 0.5)) continue;
        const kind = w.fam === 'string' ? w.v : w.fam;
        const yA = gY(sp.A[0], sp.A[1]) + ymin + 0.4 * (H(sp.x, sp.z, 7) - 0.5), yB = gY(sp.B[0], sp.B[1]) + ymin + 0.4 * (H(sp.x, sp.z, 8) - 0.5);
        const minY = Math.min(yA, yB) - Math.min(1.2, 0.05 * sp.w + 0.2) - (kind === 'laundry' ? 0.8 : kind === 'lantern' ? 0.55 : 0.45);
        // everything hanging stays 3 m over the street along the whole span
        let low = false;
        for (let t = 0; t <= 1 && !low; t += 0.125) if (minY - gY(sp.A[0] + (sp.B[0] - sp.A[0]) * t, sp.A[1] + (sp.B[1] - sp.A[1]) * t) < 3.05) low = true;
        if (low) continue;
        taken.push({ fam: w.fam, id: w.id, kind, x: sp.x, z: sp.z, A: [sp.A[0], yA, sp.A[1]], B: [sp.B[0], yB, sp.B[1]], cols: w.cols, seed: Math.floor(H(sp.x, sp.z, 9) * 10), n: w.fam === 'cables' ? 3 + Math.floor(H(sp.x, sp.z, 10) * 4) : 0, tier: 'm', minY });
        n++;
      }
      // laundry where no narrow street is: a line along the facade on brackets (upper floor)
      if (w.fam === 'laundry' && n < target) {
        for (const sp of order(pools.wall, 131)) {
          if (n >= target) break;
          if (!sp.b || SLAB_STYLES.has(sp.b.style) || sp.edgeLen < 5) continue;
          const eave = (sp.b.top - (((sp.b.src && sp.b.src.roofHeight) || 0) * U)) / U - gY(sp.x, sp.z);
          if (eave < 6.5) continue;
          if (taken.some((o) => Math.hypot(o.x - sp.x, o.z - sp.z) < 10)) continue;
          const y = gY(sp.x, sp.z) + Math.min(eave - 1.2, 4.6 + Math.floor(H(sp.x, sp.z, 3) * 2) * 2.8);
          const L = Math.min(3.5, sp.edgeLen * 0.4), ox = sp.f[0] * 0.85, oz = sp.f[1] * 0.85;
          const A = [sp.x - sp.u[0] * L / 2 + ox, y, sp.z - sp.u[1] * L / 2 + oz], B = [sp.x + sp.u[0] * L / 2 + ox, y, sp.z + sp.u[1] * L / 2 + oz];
          if (!inLevel(A[0], A[2]) || !inLevel(B[0], B[2]) || inB(A[0], A[2]) || inB(B[0], B[2])) continue;
          if (hitsSign(sp.x, sp.z, y - 1, y + 0.5, 2)) continue;
          let low = false;
          for (let t = 0; t <= 1 && !low; t += 0.25) if (y - 1.0 - gY(A[0] + (B[0] - A[0]) * t, A[2] + (B[2] - A[2]) * t) < 3.05) low = true;
          if (low) continue;
          taken.push({ fam: 'laundry', id: w.id, kind: 'laundry', x: sp.x, z: sp.z, A, B, cols: w.cols, seed: Math.floor(H(sp.x, sp.z, 9) * 10), tier: 'm', wallLine: true, f: sp.f, minY: y - 0.2 - 0.8 });
          n++;
        }
      }
      done(); continue;
    }
    // ---- ordinary families: from the slot pool(s), spread along the streets
    let pool = w.slot === 'any' ? pools.any : w.slot === 'kerbrow' || w.slot === 'kerbrail' ? pools.kerb : pools[w.slot] || pools.kerb;
    if (w.slot === 'market') pool = [...pools.market, ...pools.plaza.filter((p) => p.r >= 3), ...(per > 0.5 || w.boost ? pools.kerb : [])];
    if (w.slot === 'corner') pool = [...pools.corner, ...pools.kerb.filter((_, i) => i % 3 === 0)];
    if (w.slot === 'plaza') pool = [...pools.plaza, ...pools.corner, ...pools.kerb.filter((k) => k.sw > 4)];
    if (w.fam === 'kiosk' || w.fam === 'column' || w.fam === 'phonebox') pool = [...pools.corner, ...pools.plaza, ...pools.kerb.filter((k) => k.sw > 3.6)];
    if (w.fam === 'animal' && (w.v === 'goat' || w.v === 'chicken' || w.v === 'cow' || w.v === 'sheep' || w.v === 'donkey' || w.v === 'pig')) pool = [...pools.open, ...pools.kerb];
    if (w.fam === 'shrine' && w.slot === 'open' && !pools.open.length) pool = [...pools.plaza, ...pools.corner];
    let target = Math.round(want + (H(streetLen, per, 17) - 0.5));
    if (per > 0 && target === 0 && (w.priority <= 1 || H(streetLen, per, 18) < per * streetLen / 100 * 2)) target = 1;
    if (w.slot === 'market' && pools.market.length) target = Math.max(target, Math.min(F.cap, Math.round(pools.market.length / 4)));
    if (per === 0 && w.slot !== 'market') target = 0;
    // rows: bollards along a kerb, railings, parked scooters and bikes in groups
    if (w.slot === 'kerbrow' || w.slot === 'kerbrail') {
      const runs = new Map();
      for (const k of pools.kerb) { if (!runs.has(k.key)) runs.set(k.key, []); runs.get(k.key).push(k); }
      const byRun = [...runs.values()].sort((a, b) => H(a[0].x, a[0].z, 121) - H(b[0].x, b[0].z, 121));
      const rail = w.slot === 'kerbrail';
      let budget = rail ? Math.min(F.cap, Math.round(per * streetLen / 100 / 2.4)) : target;
      for (const run of byRun) {
        if (budget <= 0) break;
        if (!rail && H(run[0].x, run[0].z, 122) > 0.6) continue;
        let last = -1e9;
        for (const k of run) {
          if (budget <= 0) break;
          const gap = rail ? 2.4 : Math.max(1.6, 100 / Math.max(1, per) * 0.6);
          if (k.along - last < gap) continue;
          if ((G.junctions || []).some((J) => Math.hypot(J.x - k.x, J.z - k.z) < J.r + (rail ? 4 : 2))) { last = k.along - gap + 2; continue; }
          const sp = { ...k, x: k.x - k.n[0] * -0.05, z: k.z - k.n[1] * -0.05 };
          const it = rail ? place(w, sp, { foot: [1.2, 0.05], f: k.f, len: 2.4, gapK: 0 }) : place(w, sp, { gapK: 0 });
          if (it) { n++; budget--; last = k.along; } else last = k.along - gap + 1;
        }
      }
      done(); continue;
    }
    const famGap = Math.max(F.gap, per > 0 ? Math.min(60, 35 / per) : F.gap);
    for (let sp of order(pool, 200 + key.length * 7 + (w.v || '').length)) {
      if (n >= target || plan.items.length >= maxItems) break;
      let extra = {};
      if (w.fam === 'moto' || w.fam === 'bikes') extra.n = 2 + Math.floor(H(sp.x, sp.z, 131) * (w.fam === 'moto' ? 5 : 6));
      if (w.fam === 'moto' || w.fam === 'bikes') extra.foot = [(extra.n * (w.fam === 'moto' ? 0.85 : 0.55)) / 2 + 0.1, w.fam === 'moto' ? 1.0 : 0.95];
      if (w.fam === 'carpets') extra.n = 2 + Math.floor(H(sp.x, sp.z, 132) * 2);
      if (w.fam === 'pots') extra.n = 1 + Math.floor(H(sp.x, sp.z, 133) * 3);
      if (w.fam === 'manhole') { extra.noRoom = true; extra.foot = [0.35, 0.35]; }
      if (w.fam === 'speedbump') { extra = { len: sp.len, foot: [sp.len / 2, 0.45], noRoom: true }; if ((G.junctions || []).some((J) => Math.hypot(J.x - sp.x, J.z - sp.z) < J.r + 12)) continue; }
      if (w.fam === 'dish' || w.fam === 'speaker') {
        // dishes look at the equator (south in the north); their bracket on the roof edge
        if (w.fam === 'dish') extra.f = [0, (K.place?.lat ?? 40) >= 0 ? 1 : -1];
        extra.noRoom = true;
      }
      if (w.fam === 'gaspipe') { if (!sp.edgeLen || sp.edgeLen < 6) continue; extra.len = Math.min(sp.edgeLen - 1, 12); extra.foot = [extra.len / 2, 0.08]; extra.noRoom = true; }
      if (w.fam === 'postbox' && w.v === 'rural' || w.fam === 'hoop') { if (!sp.house) continue; extra.f = w.fam === 'hoop' ? sp.n : sp.f; }
      if (w.fam === 'watertank') { if (!sp.b) continue; extra = { notWall: true, f: sp.f }; sp = { ...sp, x: sp.x + sp.f[0] * 1.15, z: sp.z + sp.f[1] * 1.15, room: sp.room - 2.2 }; }
      if (w.fam === 'flagpole' && w.v === 'bracket') { if (!sp.b) continue; const eave = (sp.b.top - (((sp.b.src && sp.b.src.roofHeight) || 0) * U)) / U - gY(sp.x, sp.z); if (eave < 5.2) continue; extra.wind = [1, 0]; extra.noRoom = true; extra.high = true; extra.y0 = 3.1; }
      if (w.fam === 'flagpole' && w.v !== 'bracket') extra.wind = [0.8, 0.6];
      if (w.fam === 'pharmacy' || w.fam === 'barberpole' || w.fam === 'lanterns') { if (!sp.b) continue; extra.noRoom = true; }
      if (w.fam === 'policebox' && sp.room < 4.5 && !sp.r) continue;
      if (w.fam === 'acunit' || w.fam === 'tabac' || w.fam === 'garland' || w.fam === 'noren' || w.fam === 'meterbox' || w.fam === 'posters') {
        if (!sp.b) continue;
        const eave = (sp.b.top - (((sp.b.src && sp.b.src.roofHeight) || 0) * U)) / U - gY(sp.x, sp.z);
        if (w.fam === 'acunit') { const y0 = 2.6 + Math.floor(H(sp.x, sp.z, 141) * 2) * 3.0; if (eave < y0 + 1.4) continue; extra.y0 = y0; extra.n = 1 + Math.floor(H(sp.x, sp.z, 142) * 2.4); }
        else if (eave < 3.2) continue;
        extra.noRoom = true;
      }
      if (w.fam === 'rooftank') {
        // a tank stands inside the roof, clear of its edges (its whole footprint on the same building)
        const r = 1.0 + (w.v === 'nyc' ? 0.6 : 0), ix = sp.x - sp.f[0] * (r + 0.4), iz = sp.z - sp.f[1] * (r + 0.4);
        if (!sp.b || [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dz]) => BI.inside((ix + dx) * U, (iz + dz) * U) !== sp.b)) continue;
        if (w.v === 'nyc' && (sp.y - gY(sp.x, sp.z)) < 15) continue;
        sp = { ...sp, x: ix, z: iz };
        extra.noRoom = true; extra.f = [sp.f[0], sp.f[1]];
      }
      if (w.fam === 'nobori') { extra.n = 2 + Math.floor(H(sp.x, sp.z, 143) * 3); extra.foot = [extra.n * 0.375 + 0.15, 0.2]; }
      if (w.fam === 'vending') { if (sp.room !== undefined && sp.room >= 1.3) extra.noRoom = true; extra.n = w.v === 'row' ? 2 + Math.floor(H(sp.x, sp.z, 144) * 3) : 1; extra.foot = [(extra.n * 0.98) / 2 + (w.v === 'row' ? 0.55 : 0.05), 0.42]; }
      if (w.fam === 'manhole' && (G.junctions || []).some((J) => Math.hypot(J.x - sp.x, J.z - sp.z) < J.r + 4)) continue;
      if (w.fam === 'steamstack') { if ((G.junctions || []).some((J) => Math.hypot(J.x - sp.x, J.z - sp.z) < J.r + 8)) continue; extra.foot = [0.45, 0.45]; extra.noRoom = true; sp = { ...sp, x: sp.x + sp.f[1] * 1.2, z: sp.z - sp.f[0] * 1.2 }; }
      if (w.slot === 'wall' && !sp.b && w.fam !== 'animal') continue;
      // spread: the same family not too close to itself
      const others = counts[w.fam] ? plan.items.filter((o) => o.fam === w.fam) : [];
      if (others.some((o) => Math.hypot(o.x - sp.x, o.z - sp.z) < famGap)) continue;
      const first = place(w, sp, extra);
      if (!first) continue;
      n++;
      // groups along the house front: café terraces in a run of tables, nobori in a row, pots by the doors
      const CL = { cafe: w.v === 'terrace' ? [1, 2, 2.6] : [1, 3, 1.55], chairs: [0, 2, 2.2], goods: [0, 2, 1.9], stall: [1, 3, 3.2] }[w.fam];
      if (CL && sp.u && n < target + CL[1]) {
        const k = CL[0] + Math.floor(H(sp.x, sp.z, 151) * (CL[1] - CL[0] + 1));
        let got = 0;
        for (const dir of [1, -1]) for (let j = 1; j <= k && got < k; j++) {
          const sp2 = { ...sp, x: sp.x + sp.u[0] * dir * j * CL[2], z: sp.z + sp.u[1] * dir * j * CL[2] };
          if (sp.b && !BI.inside((sp2.x + sp2.f[0] * -0.3) * U, (sp2.z + sp2.f[1] * -0.3) * U) && w.slot === 'wall') break; // (the house front ends)
          if (!place(w, sp2, { ...extra, gapK: 0 })) break;
          n++; got++;
        }
      }
    }
    done();
  }
  // ---- the shops themselves: a florist's buckets in front of every florist, crates of produce in front of a
  // greengrocer (the scene's POIs; in every country, the culture data does not list them)
  for (const poi of scene.pois || []) {
    const t = String(poi.type || '');
    const fam = t === 'florist' ? 'flowers' : t === 'greengrocer' ? 'goods' : null;
    if (!fam || plan.items.length >= maxItems) continue;
    let best = null, bd = 12;
    for (const sp of pools.wall) { const d = Math.hypot(sp.x - poi.x, sp.z - poi.z); if (d < bd) { bd = d; best = sp; } }
    if (!best) continue;
    const w = { fam, v: '', id: 'poi_' + t, slot: 'wall', cols: [], priority: 1, per100m: 0 };
    if (place(w, best)) counts[fam] = counts[fam] || 1;
  }
  plan.stats.ms = Date.now() - t0;
  plan.stats.streetLen = Math.round(streetLen);
  plan.stats.pools = Object.fromEntries(Object.entries(pools).map(([k, v]) => [k, v.length]));
  plan.atlas = makePropAtlas(K.C, K.iso);
  plan.isFree = isFree; plan.mAt = mAt;
  log(`propkit: ${K.iso} ${kit.length} kinds wanted, ${plan.items.length} props + ${plan.spans.length} spans over ${Math.round(streetLen)} m of street (${plan.stats.ms} ms)`);
  return plan;
}

export function propKitTextures(plan) {
  const m = new Map();
  if (plan && plan.atlas) { m.set('pk_atlas', plan.atlas.opaque); m.set('pk_atlas_a', plan.atlas.alpha); m.set('pk_atlas_w', plan.atlas.wheels); m.set('pk_atlas_p', plan.atlas.detail); }
  return m;
}

// wall items whose model starts at the wall (c = 0) instead of being centred on its footprint
const anchored = (it) => it.fam === 'pharmacy' || it.fam === 'acunit' || it.fam === 'tabac' || it.fam === 'noren' || it.fam === 'garland' || it.fam === 'meterbox' || it.fam === 'posters' || it.fam === 'lanterns' || it.fam === 'barberpole' || it.fam === 'carpets' || it.fam === 'gaspipe' || it.fam === 'flagpole' ||
  (it.fam === 'postbox' && it.v === 'wall') || (it.fam === 'shrine' && it.v === 'earthgod') || (it.fam === 'fountain' && it.v === 'sabil');

// ---- building ------------------------------------------------------------------------------------------------
// caps: triangles per chunk and tier; emit(layer 'o' | 'a', tier 'n' | 'm', tri, item) where the caller picks the chunk
// from the item's position; chunkOf(xU, zU) -> name (for the caps)
export function buildPropKit(plan, { P, light, meshY, emit, collide, chunkOf, caps = { n: 600, m: 420, a: 280, s: 240 } }) {
  const t0 = Date.now();
  const U = P.U;
  const st = { tris: 0, items: 0, dropped: 0, byFam: {}, ms: 0 };
  if (!plan || !plan.atlas) return st;
  const used = new Map();
  let buf = [], cbuf = [];
  const M = makeMesher({ U, light, atlas: plan.atlas, emit: (layer, tri, _it, fine) => buf.push([layer, tri, fine]), collide: (tri, kind) => cbuf.push([tri, kind]) });
  // a triangle's slot: opaque (both atlases) of the item's tier, or of the near tier when it is a fine detail
  // (M.fine), the cut-outs, the ground decals ('d'), the contact shadows ('s')
  const slotOf = (b, tier) => (b[0] === 'a' || b[0] === 'w' ? 'a' : b[0] === 's' ? 's' : b[0] === 'd' ? 'd' : b[2] ? 'n' : tier);
  const commit = (it, tier, ck) => {
    const need = {};
    for (const b of buf) { const k = slotOf(b, tier); need[k] = (need[k] || 0) + 1; }
    for (const [k, n] of Object.entries(need)) if ((used.get(`${ck}:${k}`) || 0) + n > (caps[k === 'd' ? 's' : k] ?? 400)) { st.dropped++; it.dropped = true; st.dropSlot = st.dropSlot || {}; st.dropSlot[`${it.fam}:${k}`] = (st.dropSlot[`${it.fam}:${k}`] || 0) + 1; buf = []; cbuf = []; return false; }
    for (const [k, n] of Object.entries(need)) used.set(`${ck}:${k}`, (used.get(`${ck}:${k}`) || 0) + n);
    for (const b of buf) { const k = slotOf(b, tier); emit(b[0], k === 'a' || k === 's' || k === 'd' ? tier : k, b[1], it, ck); }
    for (const [tri, kind] of cbuf) collide(tri, kind);
    st.tris += buf.length; st.items++;
    st.byFam[it.fam] = (st.byFam[it.fam] || 0) + buf.length;
    buf = []; cbuf = [];
    return true;
  };
  // items are built first (stage), then each chunk's budget is shared out family by family (allocate)
  const staged = [];
  const stage = (it, tier, ck) => { staged.push({ it, tier, ck, buf, cbuf }); buf = []; cbuf = []; };
  // the contact shadow: a soft dark blob on the ground under the item (the shadow block of the cut-out atlas,
  // bilinear-filtered into a rounded gradient; drawn translucent by level.js), each corner on the drawn ground
  const [sx0, sy0] = (() => { const r = plan.atlas.rect('shadow'); return [r[0] - 0.5, r[1] - 0.5]; })();
  const shadowOf = (it, X, Z, rect) => {
    const [a0, a1, c0_, c1_, dark = 1] = rect;
    const e = 0.28, fx = it.f[0], fz = it.f[1], rx = -fz, rz = fx;
    // an octagon over the rectangle (the corners cut by 30 %: the blob reads round, not as a square), a fan
    const A0 = a0 - e, A1 = a1 + e, C0 = c0_ - e, C1 = c1_ + e, ka = (A1 - A0) * 0.3, kc = (C1 - C0) * 0.3;
    const uvA = (a) => 2.5 + 3 * (a - A0) / (A1 - A0), uvC = (c) => 5.5 - 3 * (c - C0) / (C1 - C0);
    const P4 = [[(A0 + A1) / 2, (C0 + C1) / 2], [A0 + ka, C0], [A1 - ka, C0], [A1, C0 + kc], [A1, C1 - kc], [A1 - ka, C1], [A0 + ka, C1], [A0, C1 - kc], [A0, C0 + kc]].map(([a, c]) => [a, c, uvA(a), uvC(c)]).map(([a, c, ss, tt]) => {
      const x = X + (rx * a + fx * c) * U, z = Z + (rz * a + fz * c) * U;
      const k = Math.max(0.25, Math.min(1, dark));
      const col = [Math.round(18 + (1 - k) * 110), Math.round(20 + (1 - k) * 110), Math.round(30 + (1 - k) * 105)];
      return { x: Math.round(x), y: Math.round(meshY(x, z) + 2), z: Math.round(z), s: sx0 + ss, t: sy0 + tt, r: col[0], g: col[1], b: col[2], a: 255 };
    });
    for (const t of P4.slice(1).map((p, i, r) => [P4[0], p, r[(i + 1) % r.length]])) {
      const n = [(t[1].y - t[0].y) * (t[2].z - t[0].z) - (t[1].z - t[0].z) * (t[2].y - t[0].y), (t[1].z - t[0].z) * (t[2].x - t[0].x) - (t[1].x - t[0].x) * (t[2].z - t[0].z), 0];
      buf.push(['s', n[1] >= 0 ? t : [t[0], t[2], t[1]], false]);
    }
  };
  // spans first (they are what makes a street feel lived in from a distance), then the big props, then clutter
  for (const sp of plan.spans) {
    const A = [sp.A[0] * U, sp.A[1] * U, sp.A[2] * U], B = [sp.B[0] * U, sp.B[1] * U, sp.B[2] * U];
    const it = { fam: sp.fam, span: true };
    M.begin(it, A[0], A[2], A[1], [0, 1]);
    buildSpan(M, { A, B, kind: sp.kind, cols: sp.cols, seed: sp.seed, n: sp.n });
    // (the posts for a line along a facade: two short brackets back to the wall)
    if (sp.wallLine) for (const E of [sp.A, sp.B]) { const e = [E[0] * U, E[1] * U, E[2] * U]; const l = [-(e[0] - A[0]) / U, (e[1] - A[1]) / U, (e[2] - A[2]) / U]; M.box(l[0] - 0.02, l[0] + 0.02, l[1] - 0.04, l[1], l[2] - 0.02, l[2] + 0.02, [90, 90, 90], { skip: '' }); M.face([[l[0], l[1] - 0.02, l[2]], [l[0] + sp.f[0] * 0.85, l[1] - 0.02, l[2] - sp.f[1] * 0.85], [l[0] + sp.f[0] * 0.85, l[1] + 0.02, l[2] - sp.f[1] * 0.85], [l[0], l[1] + 0.02, l[2]]].map(([a, y, c]) => [a, y, c]), [0, 0, 1], [90, 90, 90], null, { dbl: true, ao: false }); }
    commit(sp, 'm', chunkOf((A[0] + B[0]) / 2, (A[2] + B[2]) / 2));
  }
  // mid tier first; within a tier round-robin over the families (every family's first item, then every second
  // ...), so that when a chunk's cap is reached it is not one numerous family (rows of bollards) that took it all
  const rank = new Map(), seen = {};
  for (const it of plan.items) { seen[it.fam] = (seen[it.fam] || 0) + 1; rank.set(it, seen[it.fam]); }
  // (and the culture's priority first: Tokyo's vending machines and bike racks (priority 1) before its AC units)
  const items = plan.items.slice().sort((a, b) => (a.tier !== b.tier ? (a.tier === 'm' ? -1 : 1) : (a.pri || 2) - (b.pri || 2) || rank.get(a) - rank.get(b)));
  for (const it of items) {
    let X = it.x * U, Z = it.z * U;
    // wall items whose model is centred: move it off the wall by its half depth
    if (it.wall && !anchored(it)) { const hc = (it.foot || [0, 0.4])[1] + 0.03; X += it.f[0] * hc * U; Z += it.f[1] * hc * U; }
    if (it.fam === 'treeguard') {
      // a cast-iron grate flush with the paving round the trunk (cut-out, on the ground)
      const r = 0.9, R = plan.atlas.rect('grate');
      const P4 = [[-r, -r, R[0], R[3]], [r, -r, R[2], R[3]], [r, r, R[2], R[1]], [-r, r, R[0], R[1]]].map(([dx, dz, ss, tt]) => ({ x: Math.round(X + dx * U), y: Math.round(meshY(X + dx * U, Z + dz * U) + 1.5), z: Math.round(Z + dz * U), s: ss, t: tt, r: 70, g: 72, b: 74, a: 255 }));
      buf.push(['a', [P4[0], P4[2], P4[1]], false], ['a', [P4[0], P4[3], P4[2]], false]);
      stage(it, 'n', chunkOf(X, Z));
      continue;
    }
    if (it.fam === 'trunkpaint') {
      const g = meshY(X, Z), r = Math.max(14, (it.rU || 300) * 0.095) + 3, h = 1.15 * U;
      M.begin(it, X, Z, g, [1, 0]);
      const rm = r / U, red = it.v === 'red';
      M.cyl(0, 0, -0.06, red ? h / U - 0.25 : h / U, rm, rm, 4, [240, 238, 232], { top: false, rot: 0.4 });
      if (red) M.cyl(0, 0, h / U - 0.25, h / U, rm, rm, 4, [200, 30, 30], { top: false, rot: 0.4 });
      stage(it, 'n', chunkOf(X, Z));
      continue;
    }
    const build = BUILD[it.fam];
    if (!build) continue;
    // the ground under the footprint: the item stands on the lowest point, its base reaches down to it
    let g, gmin;
    if (it.roof) { g = it.y * U; gmin = g; }
    else {
      const [ha, hc] = it.foot || [0.4, 0.4];
      const rx = -it.f[1], rz = it.f[0];
      const off = it.wall && anchored(it), cx = off ? X + it.f[0] * hc * U : X, cz = off ? Z + it.f[1] * hc * U : Z;
      const hs = [];
      for (const [a, c] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]]) hs.push(meshY(cx + (rx * a * ha + it.f[0] * c * hc) * U, cz + (rz * a * ha + it.f[1] * c * hc) * U));
      g = it.road ? Math.max(...hs) : hs[0]; gmin = Math.min(...hs);
      if (!it.road && !it.wall) g = Math.max(...hs) - Math.min(8, (Math.max(...hs) - gmin) * 0.5);
      if (it.wall) g = Math.min(meshY(X + it.f[0] * 0.15 * U, Z + it.f[1] * 0.15 * U), hs[0]);
      it.g = g; it.gmin = gmin;
    }
    M.begin(it, X, Z, g, it.f, gmin);
    build(M, it);
    // the manhole art is a ground decal
    if (it.fam === 'manhole') for (const b of buf) if (b[0] === 'p') b[0] = 'd';
    if (!it.roof && M.shadowRect !== null && !(it.wall && anchored(it))) {
      const [ha, hc] = it.foot || [0.4, 0.4];
      shadowOf(it, X, Z, M.shadowRect || [-ha, ha, -hc, hc, 1]);
    }
    stage(it, it.tier, chunkOf(X, Z));
  }
  // the budget of each chunk, shared out round-robin: the family that has placed the fewest items in the chunk so
  // far places its next one (the culture's priority-1 families count theirs at 60 %), so a
  // numerous cheap family (Paris' bollards, Tokyo's AC units) never starves the others (cafés, vending machines)
  const byChunk = new Map();
  for (const r of staged) { if (!byChunk.has(r.ck)) byChunk.set(r.ck, []); byChunk.get(r.ck).push(r); }
  for (const list of byChunk.values()) {
    const q = new Map();
    for (const r of list) { const k = r.it.fam; if (!q.has(k)) q.set(k, []); q.get(k).push(r); }
    const usedF = new Map();
    while (q.size) {
      let best = null, bv = Infinity;
      // (three groups: the street life first, then the rest, the rows of filler last; round-robin inside a group)
      for (const [k, rs] of q) { const sh = SHARE[k] || 1, grp = sh < 1 ? 0 : sh > 1 ? 2 : 1; const v = grp * 1e6 + (usedF.get(k) || 0) * sh * ((rs[0].it.pri || 2) <= 1 ? 0.7 : 1); if (v < bv) { bv = v; best = k; } }
      const r = q.get(best).shift();
      if (!q.get(best).length) q.delete(best);
      buf = r.buf; cbuf = r.cbuf;
      const n = buf.length;
      if (commit(r.it, r.tier, r.ck)) usedF.set(best, (usedF.get(best) || 0) + 1);
      void n;
    }
  }
  st.ms = Date.now() - t0;
  return st;
}

// ---- the lint: every prop checked again against the world (independently of how it was placed) ---------------
export function lintPropKit(plan, { G, P, meshY, lakeAt = () => false, blds }) {
  const out = [];
  if (!plan || !plan.items) return out;
  const U = P.U, BI = plan.BI || buildingIndex(blds);
  const W2 = P.W / 2 / U - 0.6, H2 = P.H / 2 / U - 0.6;
  const solids = plan.items.filter((i) => i.solid && !i.dropped);
  for (const it of plan.items) {
    if (it.dropped || it.tree) continue;
    const bad = (why) => out.push({ fam: it.fam, v: it.v, x: Math.round(it.x * 10) / 10, z: Math.round(it.z * 10) / 10, why });
    const [ha, hc] = it.foot || [0.4, 0.4];
    const rx = -it.f[1], rz = it.f[0];
    const pts = lintPts(it.x, it.z, ha, hc, it.f, it.wall);
    if (it.roof) { if (!BI.inside(it.x * U, it.z * U)) bad('roof prop not on a roof'); continue; }
    for (const [x, z] of pts) {
      if (Math.abs(x) > W2 || Math.abs(z) > H2) { bad('outside the level border'); break; }
      if (BI.inside(x * U, z * U)) { bad('inside a building'); break; }
      if (lakeAt(x * U, z * U)) { bad('in water'); break; }
      const m = G.materialAt(x, z);
      if (!it.road && ROADM.has(m)) { bad(`on the carriageway (material ${m} at ${x.toFixed(2)}, ${z.toFixed(2)})`); break; }
    }
    // floating / buried: the model's base (g + base) must reach the lowest ground under it
    const hs = pts.map(([x, z]) => meshY(x * U, z * U));
    const lo = Math.min(...hs), hi = Math.max(...hs);
    if (it.g !== undefined) {
      const base = Math.min(it.g, it.gmin) - 4;
      if (base > lo + 2) bad(`floating ${((base - lo) / U).toFixed(2)} m`);
      if (!it.road && !it.wall && it.g < hi - 0.3 * U) bad(`sunk ${((hi - it.g) / U).toFixed(2)} m`);
    }
    if (hi - lo > (it.solid ? 0.3 : 0.45) * U && !it.road) bad(`slope ${((hi - lo) / U).toFixed(2)} m under it`);
    if (it.solid) for (const o of solids) { if (o === it) continue; const d = Math.hypot(o.x - it.x, o.z - it.z), ro = Math.max(...(o.foot || [0.3])); if (d < 0.5 * (Math.max(ha, hc) + ro)) { bad(`overlaps ${o.fam}`); break; } }
  }
  for (const sp of plan.spans || []) {
    if (sp.dropped) continue;
    const g = (x, z) => meshY(x * U, z * U) / U;
    for (let t = 0; t <= 1; t += 0.25) {
      const x = sp.A[0] + (sp.B[0] - sp.A[0]) * t, z = sp.A[2] + (sp.B[2] - sp.A[2]) * t;
      if (sp.minY - g(x, z) < 2.8) { out.push({ fam: sp.fam, x: Math.round(x), z: Math.round(z), why: `span too low (${(sp.minY - g(x, z)).toFixed(1)} m)` }); break; }
    }
    if (Math.abs(sp.A[0]) > W2 || Math.abs(sp.A[2]) > H2 || Math.abs(sp.B[0]) > W2 || Math.abs(sp.B[2]) > H2) out.push({ fam: sp.fam, x: Math.round(sp.x), z: Math.round(sp.z), why: 'span outside the border' });
  }
  return out;
}
