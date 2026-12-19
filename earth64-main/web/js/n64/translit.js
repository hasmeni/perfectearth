// Latin -> Brahmic script for street-name plates (signs.js plateLines): Indian street names in OSM are mostly only in
// their romanised form ("Somnath Marg", "Dr Homi Bhaba Road"), while the real plates stack the region's script over
// the English (Maharashtra: Marathi over English). Indian romanisations are themselves a phonetic spelling of Indic
// words, so a reverse Hunterian pass gives the usual spelling for most names; the street words and common English
// loan words come from a small dictionary (as written on Mumbai / Delhi plates). Devanagari is built first and moved
// to the other Indic blocks by their parallel layout (ISCII order: same offset within each 128-code block).
//   toIndic('Somnath Marg', 'Deva') -> 'सोमनाथ मार्ग';  toIndic(..., 'Taml') -> Tamil letters (or null)
// Returns null when the text has nothing to transliterate or a letter has no counterpart in the target script.

const BLOCK = { Deva: 0x900, Beng: 0x980, Guru: 0xA00, Gujr: 0xA80, Orya: 0xB00, Taml: 0xB80, Telu: 0xC00, Knda: 0xC80, Mlym: 0xD00 };

// whole words (lower case) as written on plates in Devanagari
const WORDS = {
  marg: 'मार्ग', road: 'रोड', rd: 'रोड', lane: 'लेन', street: 'स्ट्रीट', st: 'स्ट्रीट', path: 'पथ', chowk: 'चौक', nagar: 'नगर',
  gali: 'गली', cross: 'क्रॉस', main: 'मेन', colony: 'कॉलनी', park: 'पार्क', garden: 'गार्डन', hill: 'हिल', station: 'स्टेशन',
  market: 'मार्केट', bazar: 'बाजार', bazaar: 'बाजार', circle: 'सर्कल', square: 'स्क्वेअर', avenue: 'एव्हेन्यू', bridge: 'ब्रिज',
  flyover: 'फ्लायओव्हर', highway: 'हायवे', east: 'पूर्व', west: 'पश्चिम', north: 'उत्तर', south: 'दक्षिण', new: 'न्यू', old: 'ओल्ड',
  dr: 'डॉ.', doctor: 'डॉक्टर', captain: 'कॅप्टन', capt: 'कॅप्टन', col: 'कर्नल', colonel: 'कर्नल', general: 'जनरल', gen: 'जनरल',
  sir: 'सर', shri: 'श्री', shree: 'श्री', sri: 'श्री', smt: 'श्रीमती', saint: 'सेंट', justice: 'न्यायमूर्ती', lokmanya: 'लोकमान्य',
  maharshi: 'महर्षी', mahatma: 'महात्मा', gandhi: 'गांधी', nehru: 'नेहरू', ambedkar: 'आंबेडकर', tilak: 'टिळक', shivaji: 'शिवाजी',
  netaji: 'नेताजी', subhash: 'सुभाष', bose: 'बोस', veer: 'वीर', savarkar: 'सावरकर', pandit: 'पंडित', babasaheb: 'बाबासाहेब',
  rajiv: 'राजीव', indira: 'इंदिरा', mumbai: 'मुंबई', bombay: 'मुंबई', delhi: 'दिल्ली', colaba: 'कुलाबा', causeway: 'कॉजवे',
  homi: 'होमी', bhabha: 'भाभा', bhaba: 'भाभा', jehangir: 'जहांगीर', wadia: 'वाडिया', tata: 'टाटा', ganesh: 'गणेश',
  hanuman: 'हनुमान', mandir: 'मंदिर', masjid: 'मशीद', church: 'चर्च', bakery: 'बेकरी', hospital: 'हॉस्पिटल', school: 'स्कूल',
  college: 'कॉलेज', office: 'ऑफिस', post: 'पोस्ट', police: 'पोलीस', fort: 'फोर्ट', gate: 'गेट', bunder: 'बंदर', bandar: 'बंदर',
  wadi: 'वाडी', pada: 'पाडा', peth: 'पेठ', building: 'बिल्डिंग', apartments: 'अपार्टमेंट्स', tower: 'टॉवर', mall: 'मॉल',
  and: 'आणि', of: 'ऑफ', the: 'द', mg: 'एम. जी.', mahakavi: 'महाकवी', kavi: 'कवी', marine: 'मरीन', drive: 'ड्राइव्ह',
  nariman: 'नरिमन', point: 'पॉइंट', cuffe: 'कफ', parade: 'परेड', navy: 'नेव्ही', naval: 'नेव्हल', nagari: 'नगरी',
};

// consonants, longest first (Indian romanisation)
const CONS = [
  ['chh', 'छ'], ['ksh', 'क्ष'], ['gny', 'ज्ञ'], ['shr', 'श्र'], ['kh', 'ख'], ['gh', 'घ'], ['ch', 'च'], ['jh', 'झ'], ['th', 'थ'], ['dh', 'ध'],
  ['ph', 'फ'], ['bh', 'भ'], ['sh', 'श'], ['ng', 'ं'], ['k', 'क'], ['g', 'ग'], ['c', 'क'], ['j', 'ज'], ['t', 'त'], ['d', 'द'], ['n', 'न'],
  ['p', 'प'], ['b', 'ब'], ['m', 'म'], ['y', 'य'], ['r', 'र'], ['l', 'ल'], ['v', 'व'], ['w', 'व'], ['s', 'स'], ['h', 'ह'], ['z', 'झ'],
  ['f', 'फ'], ['q', 'क'], ['x', 'क्स'],
];
// vowels: [latin, independent, sign]
const VOW = [
  ['aa', 'आ', 'ा'], ['ao', 'आव', 'ाव'], ['ai', 'ऐ', 'ै'], ['au', 'औ', 'ौ'], ['ee', 'ई', 'ी'], ['ii', 'ई', 'ी'], ['oo', 'ऊ', 'ू'], ['uu', 'ऊ', 'ू'],
  ['a', 'अ', ''], ['i', 'इ', 'ि'], ['u', 'उ', 'ु'], ['e', 'ए', 'े'], ['o', 'ओ', 'ो'],
];
const VIRAMA = '्';
// name endings whose 'a' is long (Somnath, Prakash, Sitaram, Mohandas, Hiralal, Hansraj, Pathan)
const LONG_END = ['nath', 'kash', 'ram', 'das', 'lal', 'raj', 'shah', 'than', 'wala', 'bad'];
const match = (list, w, i) => list.find(([l]) => w.startsWith(l, i));

function wordToDeva(w) {
  const low = w.toLowerCase();
  if (WORDS[low]) return WORDS[low];
  if (!/^[a-z]+$/.test(low)) return null;
  let out = '', i = 0, prevCons = false;
  while (i < low.length) {
    const c = match(CONS, low, i);
    if (c) {
      if (c[1] === 'ं') { // 'ng': anusvara before a consonant or at the end, else n + g
        const nxt = low[i + 2];
        if (prevCons || (nxt && /[aeiou]/.test(nxt))) { if (prevCons) out += VIRAMA; out += 'न' + VIRAMA + 'ग'; prevCons = true; i += 2; continue; }
        out += 'ं'; prevCons = false; i += 2; continue;
      }
      if (prevCons) out += VIRAMA;
      // 'n' before a stop, 'm' before a labial: the anusvara ("Mandir" -> मंदिर, "Ambedkar" -> आंबेडकर)
      const next = low.slice(i + c[0].length);
      if (!prevCons && out && ((c[0] === 'n' && /^[kgcjtdb]/.test(next)) || (c[0] === 'm' && /^[pb]/.test(next))) && !/^(nh|ng)/.test(low.slice(i))) {
        out += 'ं'; i += 1; prevCons = false; continue;
      }
      out += c[1]; prevCons = true; i += c[0].length; continue;
    }
    const v = match(VOW, low, i);
    if (!v) return null;
    const end = i + v[0].length >= low.length;
    if (prevCons) {
      // Indian names: a final 'a' / 'i' / 'u' / 'ai' is long (Colaba, Shivaji, Nehru, Bhai); an 'a' before one final
      // consonant too (Prakash, Somnath, Ram); any other 'a' is the inherent vowel
      const rest = low.slice(i + v[0].length);
      const longEnd = v[0] === 'a' && LONG_END.some((e) => low.endsWith(e) && i === low.length - e.length + e.indexOf('a'));
      if (end && v[0] === 'a') out += 'ा';
      else if (end && v[0] === 'i') out += 'ी';
      else if (end && v[0] === 'u') out += 'ू';
      else if (end && v[0] === 'ai') out += 'ाई';
      else if (longEnd) out += 'ा';
      else out += v[2];
    } else out += v[1];
    prevCons = false; i += v[0].length;
  }
  return out;
}

const devaCache = new Map();
/** Latin street name -> Devanagari (null if any word cannot be written). Digits and punctuation stay. */
export function toDeva(text) {
  if (devaCache.has(text)) return devaCache.get(text);
  const parts = String(text || '').split(/(\s+|[-/,.()]+)/);
  let any = false, out = '';
  for (const p of parts) {
    if (!p) continue;
    if (/^[A-Za-z]+$/.test(p)) { const d = wordToDeva(p); if (!d) { devaCache.set(text, null); return null; } out += d; any = true; } else if (/^[\s\-/,.()0-9]+$/.test(p)) out += p === '.' ? '' : p;
    else { devaCache.set(text, null); return null; }
  }
  const r = any ? out.replace(/\s+/g, ' ').trim() : null;
  devaCache.set(text, r);
  return r;
}

// Devanagari letters with no counterpart in a target block (Tamil has no aspirates / voiced stops: the plain letter)
const TAMIL_FOLD = { 'ख': 'क', 'ग': 'क', 'घ': 'क', 'छ': 'च', 'ज': 'ज', 'झ': 'ज', 'ठ': 'ट', 'ड': 'ट', 'ढ': 'ट', 'थ': 'त', 'द': 'त', 'ध': 'त', 'फ': 'प', 'ब': 'प', 'भ': 'प', 'ं': 'म्', 'ॅ': '', 'ॉ': 'ो', 'ऑ': 'ओ', 'श': 'ष' };
const OTHER_FOLD = { 'ॅ': 'े', 'ॉ': 'ो', 'ऑ': 'ओ' };
const BENG_FOLD = { ...OTHER_FOLD, 'व': 'ব' };
// code points that exist in each block (Unicode tables: an unassigned slot would print tofu)
const HAS = {
  Taml: new Set([0x82, 0x83, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8A, 0x8E, 0x8F, 0x90, 0x92, 0x93, 0x94, 0x95, 0x99, 0x9A, 0x9C, 0x9E, 0x9F, 0xA3, 0xA4, 0xA8, 0xA9, 0xAA, 0xAE, 0xAF, 0xB0, 0xB1, 0xB2, 0xB3, 0xB4, 0xB5, 0xB6, 0xB7, 0xB8, 0xB9, 0xBE, 0xBF, 0xC0, 0xC1, 0xC2, 0xC6, 0xC7, 0xC8, 0xCA, 0xCB, 0xCC, 0xCD].map((v) => v - 0x80)),
};

/** Latin street name -> the Brahmic script `sc` (Deva, Beng, Guru, Gujr, Orya, Taml, Telu, Knda, Mlym), or null. */
export function toIndic(text, sc) {
  const base = BLOCK[sc];
  if (base == null) return null;
  let d = toDeva(text);
  if (!d || sc === 'Deva') return d;
  // the southern scripts write a final consonant with its virama (no silent inherent vowel): மார்க், not மார்க
  if (/^(Taml|Mlym|Telu|Knda)$/.test(sc)) d = d.replace(/([\u0915-\u0939])(?=[\s,]|$)/g, '$1\u094D');
  let s = '';
  for (const ch of d) {
    let c = ch;
    if (sc === 'Taml' && TAMIL_FOLD[c] != null) c = TAMIL_FOLD[c];
    else if (sc === 'Beng' && BENG_FOLD[c] != null) c = BENG_FOLD[c];
    else if (OTHER_FOLD[c] != null) c = OTHER_FOLD[c];
    for (const cc of c) {
      const cp = cc.codePointAt(0);
      if (cp < 0x900 || cp > 0x97F) { s += cc; continue; }
      const off = cp - 0x900;
      if (HAS[sc] && !HAS[sc].has(off)) return null;
      s += String.fromCodePoint(base + off);
    }
  }
  return s;
}

export const TRANSLIT_SCRIPTS = new Set(Object.keys(BLOCK));
