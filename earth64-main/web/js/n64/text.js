// The sign text engine: any text -> N64 sign textures, at generation time, in the browser and in Node, with no
// system fonts. docs/knowledge/engineering/text-engine.md has the design, the font choices and the measurements.
//
//   const T = await loadTextEngine({ scripts: ['Latn', 'Jpan'], loadAsset })    // lazy: only these fonts load
//   T.covers('西新宿ラーメン')         -> true when every character has a glyph (else the caller drops the text)
//   T.measure(text, { vertical })     -> { w, h, ink: [top, bottom], missing } in em units
//   T.paint(spec)                     -> { w, h, rgb: Float32Array (0..255), alpha: Uint8Array } (texlib's placeholder format)
//
// Pieces: Unicode script detection and itemisation (scriptOf, itemize), a small bidi (right-to-left runs, numbers and
// Latin inside them read left-to-right), HarfBuzz (web/vendor/harfbuzzjs, wasm) shaping every non-CJK run with a subset
// Noto font (web/assets/fonts/<key>.ttf), compact CJK glyph packs (web/assets/fonts/<key>.e64g: no shaping needed, the
// `vert` forms stored) for Han / kana / Hangul, and an exact-area anti-aliasing rasteriser (signed area accumulation,
// like font-rs), so 8-pixel text is still clean without supersampling.

// ---- Unicode scripts (ISO 15924), by block -------------------------------------------------------------------------
// Zyyy = common (digits, punctuation, spaces), Zinh = inherited (combining marks), Zcjk = common characters that CJK
// fonts draw (CJK punctuation, full-width forms)
const RANGES = [
  [0x0000, 0x0040, 'Zyyy'], [0x0041, 0x005A, 'Latn'], [0x005B, 0x0060, 'Zyyy'], [0x0061, 0x007A, 'Latn'], [0x007B, 0x00BF, 'Zyyy'],
  [0x00C0, 0x00D6, 'Latn'], [0x00D7, 0x00D7, 'Zyyy'], [0x00D8, 0x00F6, 'Latn'], [0x00F7, 0x00F7, 'Zyyy'], [0x00F8, 0x02AF, 'Latn'],
  [0x02B0, 0x02FF, 'Zyyy'], [0x0300, 0x036F, 'Zinh'], [0x0370, 0x03FF, 'Grek'], [0x0400, 0x052F, 'Cyrl'], [0x0530, 0x058F, 'Armn'],
  [0x0590, 0x05FF, 'Hebr'], [0x0600, 0x06FF, 'Arab'], [0x0700, 0x074F, 'Syrc'], [0x0750, 0x077F, 'Arab'], [0x0780, 0x07BF, 'Thaa'],
  [0x07C0, 0x07FF, 'Nkoo'], [0x0870, 0x08FF, 'Arab'], [0x0900, 0x0963, 'Deva'], [0x0964, 0x0965, 'Zyyy'], [0x0966, 0x097F, 'Deva'],
  [0x0980, 0x09FF, 'Beng'], [0x0A00, 0x0A7F, 'Guru'], [0x0A80, 0x0AFF, 'Gujr'], [0x0B00, 0x0B7F, 'Orya'], [0x0B80, 0x0BFF, 'Taml'],
  [0x0C00, 0x0C7F, 'Telu'], [0x0C80, 0x0CFF, 'Knda'], [0x0D00, 0x0D7F, 'Mlym'], [0x0D80, 0x0DFF, 'Sinh'], [0x0E00, 0x0E7F, 'Thai'],
  [0x0E80, 0x0EFF, 'Laoo'], [0x0F00, 0x0FFF, 'Tibt'], [0x1000, 0x109F, 'Mymr'], [0x10A0, 0x10FF, 'Geor'], [0x1100, 0x11FF, 'Hang'],
  [0x1200, 0x139F, 'Ethi'], [0x13A0, 0x13FF, 'Cher'], [0x1400, 0x167F, 'Cans'], [0x1680, 0x169F, 'Ogam'], [0x16A0, 0x16FF, 'Runr'],
  [0x1780, 0x17FF, 'Khmr'], [0x1800, 0x18AF, 'Mong'], [0x18B0, 0x18FF, 'Cans'], [0x19E0, 0x19FF, 'Khmr'], [0x1AB0, 0x1AFF, 'Zinh'], [0x1B00, 0x1B7F, 'Bali'], [0x1B80, 0x1BBF, 'Sund'],
  [0x1C80, 0x1C8F, 'Cyrl'], [0x1C90, 0x1CBF, 'Geor'], [0x1CC0, 0x1CCF, 'Sund'], [0x1CD0, 0x1CFF, 'Zinh'], [0x1D00, 0x1DBF, 'Latn'], [0x1DC0, 0x1DFF, 'Zinh'],
  [0x1E00, 0x1EFF, 'Latn'], [0x1F00, 0x1FFF, 'Grek'], [0x2000, 0x200B, 'Zyyy'], [0x200C, 0x200D, 'Zinh'], [0x200E, 0x206F, 'Zyyy'],
  [0x2070, 0x209F, 'Zyyy'], [0x20A0, 0x20CF, 'Zyyy'], [0x20D0, 0x20FF, 'Zinh'], [0x2100, 0x2BFF, 'Zyyy'], [0x2C60, 0x2C7F, 'Latn'],
  [0x2D00, 0x2D2F, 'Geor'], [0x2D30, 0x2D7F, 'Tfng'], [0x2D80, 0x2DDF, 'Ethi'], [0x2DE0, 0x2DFF, 'Cyrl'], [0x2E00, 0x2E7F, 'Zyyy'],
  [0x2E80, 0x2FDF, 'Hani'], [0x3000, 0x3004, 'Zcjk'], [0x3005, 0x3005, 'Hani'], [0x3006, 0x3006, 'Zcjk'], [0x3007, 0x3007, 'Hani'],
  [0x3008, 0x303F, 'Zcjk'], [0x3040, 0x309F, 'Hira'], [0x30A0, 0x30FA, 'Kana'], [0x30FB, 0x30FC, 'Zcjk'], [0x30FD, 0x30FF, 'Kana'],
  [0x3100, 0x312F, 'Bopo'], [0x3130, 0x318F, 'Hang'], [0x31A0, 0x31BF, 'Bopo'], [0x31F0, 0x31FF, 'Kana'], [0x3200, 0x33FF, 'Zcjk'],
  [0x3400, 0x4DBF, 'Hani'], [0x4E00, 0x9FFF, 'Hani'], [0xA640, 0xA69F, 'Cyrl'], [0xA720, 0xA7FF, 'Latn'], [0xA8E0, 0xA8FF, 'Deva'],
  [0xA960, 0xA97F, 'Hang'], [0xA980, 0xA9DF, 'Java'], [0xA9E0, 0xA9FF, 'Mymr'], [0xAA60, 0xAA7F, 'Mymr'], [0xAB00, 0xAB2F, 'Ethi'], [0xAB30, 0xAB6F, 'Latn'],
  [0xAAE0, 0xAAFF, 'Mtei'], [0xAB70, 0xABBF, 'Cher'], [0xABC0, 0xABFF, 'Mtei'], [0xAC00, 0xD7FF, 'Hang'], [0xF900, 0xFAFF, 'Hani'], [0xFB00, 0xFB06, 'Latn'], [0xFB13, 0xFB17, 'Armn'],
  [0xFB1D, 0xFB4F, 'Hebr'], [0xFB50, 0xFDFF, 'Arab'], [0xFE00, 0xFE0F, 'Zinh'], [0xFE20, 0xFE2F, 'Zinh'], [0xFE30, 0xFE4F, 'Zcjk'],
  [0xFE70, 0xFEFF, 'Arab'], [0xFF01, 0xFF60, 'Zcjk'], [0xFF61, 0xFF64, 'Zcjk'], [0xFF65, 0xFF9F, 'Kana'], [0xFFA0, 0xFFDC, 'Hang'],
  [0xFFE0, 0xFFEE, 'Zcjk'], [0x111E0, 0x111FF, 'Sinh'], [0x11660, 0x1167F, 'Mong'], [0x11AB0, 0x11ABF, 'Cans'], [0x20000, 0x3FFFF, 'Hani'],
];
RANGES.sort((a, b) => a[0] - b[0]); // (binary search below)
export function scriptOf(cp) {
  let lo = 0, hi = RANGES.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1, r = RANGES[m];
    if (cp < r[0]) hi = m - 1; else if (cp > r[1]) lo = m + 1; else return r[2];
  }
  return 'Zzzz';
}
export const RTL = new Set(['Arab', 'Hebr', 'Thaa', 'Syrc', 'Nkoo']);
export const CJK = new Set(['Hani', 'Hira', 'Kana', 'Hang', 'Bopo', 'Zcjk']);
const COMMON = new Set(['Zyyy', 'Zinh', 'Zzzz']);
/** The strong scripts of a string with their character counts. */
export function scriptsIn(s) {
  const m = new Map();
  for (const ch of String(s || '')) { const sc = scriptOf(ch.codePointAt(0)); if (!COMMON.has(sc) && sc !== 'Zcjk') m.set(sc, (m.get(sc) || 0) + 1); }
  return m;
}
/** The script most characters of s are in (null for digits / punctuation only). */
export function mainScript(s) { let best = null, n = 0; for (const [k, v] of scriptsIn(s)) if (v > n) { n = v; best = k; } return best; }
export const isRTLText = (s) => { for (const ch of String(s)) { const sc = scriptOf(ch.codePointAt(0)); if (RTL.has(sc)) return true; if (!COMMON.has(sc)) return false; } return false; };

// ---- fonts -----------------------------------------------------------------------------------------------------------
// script -> font key (fonts.json); Han goes to the regional CJK pack (opts.han: 'jpan' | 'hans' | 'hant' | 'kore')
const FONT_OF = {
  Latn: 'latn', Grek: 'latn', Cyrl: 'latn', Zyyy: 'latn', Arab: 'arab', Hebr: 'hebr', Deva: 'deva', Beng: 'beng', Guru: 'guru', Gujr: 'gujr',
  Orya: 'orya', Taml: 'taml', Telu: 'telu', Knda: 'knda', Mlym: 'mlym', Sinh: 'sinh', Thai: 'thai', Laoo: 'laoo', Khmr: 'khmr', Mymr: 'mymr',
  Geor: 'geor', Armn: 'armn', Ethi: 'ethi', Thaa: 'thaa', Tfng: 'tfng', Mong: 'mong', Tibt: 'tibt', Cans: 'cans', Cher: 'cher', Nkoo: 'nkoo', Mtei: 'mtei', Bali: 'bali', Java: 'java', Sund: 'sund',
  Hira: 'jpan', Kana: 'jpan', Hang: 'kore',
};
const HB_SCRIPT = { Latn: 'Latn', Grek: 'Grek', Cyrl: 'Cyrl', Zyyy: 'Latn' };
/** The font keys a set of scripts needs (+ 'latn', which every sign uses for digits). */
export function fontKeysFor(scripts, han = 'hans') {
  const keys = new Set(['latn']);
  for (const s of scripts) {
    if (s === 'Hani' || s === 'Zcjk' || s === 'Bopo') keys.add(han);
    else if (s === 'Jpan') keys.add('jpan');
    else if (s === 'Kore') { keys.add('kore'); }
    else if (s === 'Hans') keys.add('hans');
    else if (s === 'Hant') keys.add('hant');
    else if (FONT_OF[s]) keys.add(FONT_OF[s]);
  }
  return keys;
}

async function inflate(bytes) {
  const ds = new DecompressionStream('deflate');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
}

// a CJK glyph pack (tools/fonts/build_fonts.py documents the format)
class Pack {
  constructor(raw) {
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    if (String.fromCharCode(raw[0], raw[1], raw[2], raw[3]) !== 'E64G') throw new Error('not a glyph pack');
    this.em = raw[5]; this.asc = raw[6] / this.em; this.desc = raw[7] / this.em;
    const n = dv.getUint32(8);
    this.index = new Map();
    const base = 12 + n * 8;
    for (let i = 0; i < n; i++) this.index.set(dv.getUint32(12 + i * 8), base + dv.getUint32(16 + i * 8));
    this.raw = raw; this.cache = new Map();
  }
  has(cp) { return this.index.has(cp); }
  glyph(cp) {
    if (this.cache.has(cp)) return this.cache.get(cp);
    const o = this.index.get(cp);
    if (o == null) return null;
    const b = this.raw, em = this.em;
    let p = o;
    const adv = b[p++] / em, nc = b[p++];
    const cmds = [];
    let x = 0, y = 0;
    const rd = () => { const v = b[p++]; if (v >= 0xFE) { const d = (b[p] << 8 | b[p + 1]) << 16 >> 16; p += 2; return [d, v & 1]; } return [(v >> 1) - 63, v & 1]; };
    for (let c = 0; c < nc; c++) {
      const np = b[p] << 8 | b[p + 1]; p += 2;
      const pts = [];
      for (let k = 0; k < np; k++) { const [dx, on] = rd(); const [dy] = rd(); x += dx; y += dy; pts.push([x / em, y / em - this.desc, on]); }
      quadContour(pts, cmds);
    }
    const g = { adv, cmds };
    this.cache.set(cp, g);
    return g;
  }
}
// TrueType-style contour (on / off points, implied on-points between two offs) -> M / L / Q / Z commands
function quadContour(pts, cmds) {
  const n = pts.length;
  if (n < 2) return;
  let s = pts.findIndex((q) => q[2]);
  let start;
  if (s < 0) { start = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2]; s = 0; } else start = pts[s];
  cmds.push(['M', start[0], start[1]]);
  let ctrl = null;
  for (let k = 1; k <= n; k++) {
    const q = pts[(s + k) % n];
    if (q[2]) { if (ctrl) { cmds.push(['Q', ctrl[0], ctrl[1], q[0], q[1]]); ctrl = null; } else cmds.push(['L', q[0], q[1]]); }
    else if (ctrl) { const m = [(ctrl[0] + q[0]) / 2, (ctrl[1] + q[1]) / 2]; cmds.push(['Q', ctrl[0], ctrl[1], m[0], m[1]]); ctrl = q; }
    else ctrl = q;
  }
  if (ctrl) cmds.push(['Q', ctrl[0], ctrl[1], start[0], start[1]]);
  cmds.push(['Z']);
}

// ---- the engine ----------------------------------------------------------------------------------------------------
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

let hbModule = null;
async function harfbuzz() {
  if (!hbModule) hbModule = await import('../../vendor/harfbuzzjs/index.mjs');
  return hbModule;
}

/**
 * Load the engine with the fonts for `scripts` (ISO 15924; 'Jpan' 'Hans' 'Hant' 'Kore' pick a CJK pack, Hani uses
 * opts.han). loadAsset(relative path from web/js/n64/) -> bytes | null. Never throws for a missing font: its script
 * is then simply not covered.
 */
export async function loadTextEngine({ scripts = ['Latn'], han = 'hans', loadAsset = defaultLoadAsset, extraKeys = [], log = () => {} } = {}) {
  const t0 = Date.now();
  const manBytes = await loadAsset('../../assets/fonts/fonts.json');
  const manifest = manBytes ? JSON.parse(new TextDecoder().decode(manBytes)) : { fonts: {} };
  const keys = fontKeysFor(scripts, han);
  for (const k of extraKeys) keys.add(k);
  const fonts = new Map();
  let hb = null, bytes = 0;
  await Promise.all([...keys].map(async (k) => {
    const e = manifest.fonts[k];
    if (!e) return;
    const b = await loadAsset('../../assets/fonts/' + e.file);
    if (!b) { log(`text: font ${e.file} missing`); return; }
    bytes += b.length;
    if (e.pack) fonts.set(k, { key: k, pack: new Pack(await inflate(b)) });
    else {
      hb = hb || await harfbuzz();
      const blob = new hb.Blob(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      const face = new hb.Face(blob, 0);
      const font = new hb.Font(face);
      fonts.set(k, { key: k, hb: font, face, upem: face.upem, cache: new Map(), cmap: null });
    }
  }));
  const T = new TextEngine(fonts, hb, han, manifest);
  T.loadMs = Date.now() - t0; T.loadedBytes = bytes;
  log(`text: ${[...fonts.keys()].join(', ')} (${(bytes / 1024).toFixed(0)} KB) in ${T.loadMs} ms`);
  return T;
}

export class TextEngine {
  constructor(fonts, hb, han, manifest) {
    this.fonts = fonts; this.hbm = hb; this.han = han; this.manifest = manifest;
    this.buf = hb ? new hb.Buffer() : null;
    this.shapeCache = new Map();
    this.rast = new Raster();
  }
  get keys() { return [...this.fonts.keys()]; }
  // the CJK packs to try for a character, the regional one first
  cjkPacks() {
    const order = [this.han, 'jpan', 'hant', 'hans', 'kore'];
    return [...new Set(order)].map((k) => this.fonts.get(k)).filter((f) => f && f.pack);
  }
  // runs of one font and direction, in logical order: [{ text, key, rtl, script, cjk }]
  itemize(text) {
    const chars = [...String(text)];
    const runs = [];
    let prevStrong = null;
    const cps = chars.map((c) => c.codePointAt(0));
    const scs = cps.map(scriptOf);
    // the next strong script after i (for leading common characters)
    const nextStrong = (i) => { for (let k = i; k < scs.length; k++) if (!COMMON.has(scs[k])) return scs[k]; return null; };
    for (let i = 0; i < chars.length; i++) {
      const cp = cps[i];
      let sc = scs[i];
      let key, rtl = false, cjk = false;
      if (sc === 'Zinh') { // combining marks: with the run before
        if (runs.length) { runs[runs.length - 1].text += chars[i]; continue; }
        sc = 'Zyyy';
      }
      if (sc === 'Zcjk' || CJK.has(sc)) {
        cjk = true;
        key = this.packFor(cp);
        if (!key) key = sc === 'Hang' ? 'kore' : sc === 'Hira' || sc === 'Kana' ? 'jpan' : this.han;
      } else if (COMMON.has(sc)) {
        const ctx = prevStrong || nextStrong(i);
        const dig = (c) => (c >= 0x30 && c <= 0x39) || (c >= 0x660 && c <= 0x669) || (c >= 0x6F0 && c <= 0x6F9);
        // a number's separators between two digits belong to the number (24/7, 3.50, 10:30, 1-2: bidi CS / ES)
        const isDigit = dig(cp) || ('/.,:-+'.includes(chars[i]) && i > 0 && dig(cps[i - 1]) && i + 1 < cps.length && dig(cps[i + 1]));
        const prev = runs[runs.length - 1];
        // European numbers inside right-to-left text read left to right (their own run); other punctuation / spaces
        // stay with the text around them when its font has them (the Indic, Arabic ... fonts carry ASCII)
        if (ctx && RTL.has(ctx) && !isDigit) {
          // punctuation the right-to-left font lacks ('/' and ASCII ' in Hebrew): from the Latin font, still read
          // right to left in its place
          if (this.fonts.has(FONT_OF[ctx]) && !this.hasGlyph(FONT_OF[ctx], cp)) { runs.push({ text: chars[i], key: 'latn', rtl: true, script: 'Zyyy', cjk: false, neutral: true }); continue; }
          if (prev && prev.rtl && !prev.neutral) { prev.text += chars[i]; continue; }
          if (this.fonts.has(FONT_OF[ctx])) { runs.push({ text: chars[i], key: FONT_OF[ctx], rtl: true, script: ctx, cjk: false }); continue; }
        }
        if (ctx && !CJK.has(ctx) && !RTL.has(ctx) && FONT_OF[ctx] && FONT_OF[ctx] !== 'latn' && !isDigit && this.fonts.has(FONT_OF[ctx]) && this.hasGlyph(FONT_OF[ctx], cp)) key = FONT_OF[ctx];
        else if (isDigit && ctx && RTL.has(ctx) && cp >= 0x660 && this.fonts.has(FONT_OF[ctx])) { key = FONT_OF[ctx]; }
        else key = 'latn';
        sc = key === 'latn' ? 'Zyyy' : ctx;
      } else {
        key = FONT_OF[sc] || null;
        rtl = RTL.has(sc);
        prevStrong = sc;
      }
      const prev = runs[runs.length - 1];
      if (prev && !prev.neutral && prev.key === key && prev.rtl === rtl && (prev.script === sc || sc === 'Zyyy' || prev.script === 'Zyyy')) {
        prev.text += chars[i];
        if (prev.script === 'Zyyy') prev.script = sc;
      } else runs.push({ text: chars[i], key, rtl, script: sc, cjk });
    }
    return runs;
  }
  /**
   * The runs in visual (left -> right) order. bidi, simplified UBA: the paragraph direction from the first strong
   * character; levels: right-to-left runs 1, left-to-right runs 0 (2 inside a right-to-left paragraph); reversed from
   * the highest level down (L2). Inside a right-to-left run HarfBuzz returns the glyphs in visual order itself.
   */
  visualRuns(textOrRuns) {
    const runs = typeof textOrRuns === 'string' ? this.itemize(textOrRuns) : textOrRuns;
    const paraRTL = runs.find((r) => r.script && !COMMON.has(r.script) && r.script !== 'Zyyy')?.rtl || false;
    const lv = runs.map((r) => (paraRTL ? (r.rtl ? 1 : 2) : (r.rtl ? 1 : 0)));
    const order = runs.map((_, i) => i);
    for (let L = Math.max(0, ...lv); L >= 1; L--) {
      for (let i = 0; i < order.length;) {
        if (lv[order[i]] >= L) { let j = i; while (j < order.length && lv[order[j]] >= L) j++; order.splice(i, j - i, ...order.slice(i, j).reverse()); i = j; } else i++;
      }
    }
    return order.map((i) => runs[i]);
  }
  packFor(cp) { for (const f of this.cjkPacks()) if (f.pack.has(cp)) return f.key; return null; }
  hasGlyph(key, cp) {
    const f = this.fonts.get(key);
    if (!f) return false;
    if (f.pack) return f.pack.has(cp);
    if (!f.cmap) f.cmap = new Map();
    if (f.cmap.has(cp)) return f.cmap.get(cp);
    const g = this.shapeRaw(f, String.fromCodePoint(cp), false, 'Zyyy');
    const ok = g.length > 0 && g.every((x) => x.gid !== 0);
    f.cmap.set(cp, ok);
    return ok;
  }
  shapeRaw(f, text, rtl, script, lang = null) {
    const B = this.buf;
    B.clearContents();
    B.addText(text);
    B.setDirection(rtl ? 5 : 4);
    if (script && !COMMON.has(script)) B.setScript(HB_SCRIPT[script] || script);
    else B.guessSegmentProperties();
    if (lang) B.setLanguage(lang);
    this.hbm.shape(f.hb, B);
    const inf = B.getGlyphInfos(), pos = B.getGlyphPositions();
    const u = 1 / f.upem;
    return inf.map((g, i) => ({ gid: g.codepoint, cluster: g.cluster, ax: pos[i].xAdvance * u, dx: pos[i].xOffset * u, dy: pos[i].yOffset * u }));
  }
  outline(f, gid) {
    if (f.cache.has(gid)) return f.cache.get(gid);
    const u = 1 / f.upem;
    const cmds = f.hb.glyphToJson(gid).map((c) => [c.type, ...c.values.map((v) => v * u)]);
    f.cache.set(gid, cmds);
    return cmds;
  }
  /**
   * Lay out one line: glyphs [{ cmds, x, y }] (em units, y up from the baseline) in visual order, width, ink box,
   * missing = characters without a glyph. vertical: CJK top-to-bottom (other characters upright, centred).
   */
  layout(text, { vertical = false, lang = null } = {}) {
    text = String(text).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ''); // (explicit bidi marks: the layout orders runs itself)
    const ck = `${vertical ? 'v' : 'h'}|${lang || ''}|${text}`;
    if (this.shapeCache.has(ck)) return this.shapeCache.get(ck);
    const runs = this.itemize(text);
    let missing = 0;
    const glyphs = [];
    if (vertical) {
      let y = 0;
      for (const ch of [...String(text)]) {
        const cp = ch.codePointAt(0);
        if (cp === 0x20 || cp === 0x3000) { y -= 0.5; continue; }
        const sc = scriptOf(cp);
        if (sc === 'Zinh') continue;
        let placed = false;
        for (const f of this.cjkPacks()) {
          const g = f.pack.glyph(cp | 0x1000000) || f.pack.glyph(cp);
          if (g) { glyphs.push({ cmds: g.cmds, x: 0, y: y - (0.88) }); y -= g.adv || 1; placed = true; break; }
        }
        if (placed) continue;
        // a non-CJK character: upright, centred in a 1-em cell (digits and Latin letters on blade signs)
        const key = FONT_OF[sc] || 'latn';
        const f = this.fonts.get(key) || this.fonts.get('latn');
        if (!f || !f.hb) { missing++; continue; }
        const sh = this.shapeRaw(f, ch, false, sc);
        let w = 0;
        for (const g of sh) { if (g.gid === 0) missing++; w += g.ax; }
        let x = (1 - w) / 2;
        for (const g of sh) { glyphs.push({ cmds: this.outline(f, g.gid), x: x + g.dx, y: y - 0.8 + g.dy }); x += g.ax; }
        y -= 0.95;
      }
      const res = this.finish(glyphs, missing, 1, -y, true);
      this.shapeCache.set(ck, res);
      return res;
    }
    let x = 0;
    for (const r of this.visualRuns(runs)) {
      const f = this.fonts.get(r.key);
      if (!f) { missing += [...r.text].length; continue; }
      if (f.pack) {
        for (const ch of [...r.text]) {
          const cp = ch.codePointAt(0);
          let g = f.pack.glyph(cp);
          if (!g) { const alt = this.packFor(cp); g = alt ? this.fonts.get(alt).pack.glyph(cp) : null; }
          if (!g) { missing++; continue; }
          glyphs.push({ cmds: g.cmds, x, y: 0 });
          x += g.adv;
        }
        continue;
      }
      const sh = this.shapeRaw(f, r.text, r.rtl, r.script, lang);
      for (const g of sh) {
        if (g.gid === 0) { missing++; x += g.ax; continue; }
        glyphs.push({ cmds: this.outline(f, g.gid), x: x + g.dx, y: g.dy });
        x += g.ax;
      }
    }
    const res = this.finish(glyphs, missing, x, 0, false);
    this.shapeCache.set(ck, res);
    return res;
  }
  finish(glyphs, missing, w, h, vertical) {
    let top = -Infinity, bot = Infinity, left = Infinity, right = -Infinity;
    for (const g of glyphs) for (const c of g.cmds) for (let k = 1; k + 1 < c.length; k += 2) {
      const X = g.x + c[k], Y = g.y + c[k + 1];
      if (Y > top) top = Y; if (Y < bot) bot = Y; if (X < left) left = X; if (X > right) right = X;
    }
    if (!glyphs.length) { top = 0.7; bot = 0; left = 0; right = 0; }
    return { glyphs, missing, w, h, vertical, ink: { top, bot, left, right } };
  }
  /** true when every character of text can be drawn (no tofu) */
  covers(text, opts = {}) { const L = this.layout(text, opts); return L.missing === 0 && L.glyphs.length > 0; }
  measure(text, opts = {}) { return this.layout(text, opts); }

  /**
   * Paint a sign: spec = { w, h (texels), bg [r,g,b], fg, halo?: [r,g,b] (outline colour), border?: { color, px },
   *   lines: [{ text, lang?, weight?: share of the height }], vertical?, pad?: texels, shape?: 'rect' | 'octagon' |
   *   'triangle_down' | 'round', minPx?: smallest legible ink height, condense?: lowest x scale (0.6), gradient?: 0..1 }
   * -> { w, h, rgb, alpha, fit: [{ px, sx }] } or null when a line does not fit legibly or has missing glyphs.
   */
  paint(spec) {
    const { w, h } = spec;
    const pad = spec.pad ?? Math.max(1, Math.round(Math.min(w, h) * 0.1));
    const lines = (spec.lines || []).filter((l) => l && l.text);
    if (!lines.length) return compose(spec, new Float32Array(w * h)); // (a plain board: the back of a sign)
    const layouts = lines.map((l) => this.layout(l.text, { vertical: !!spec.vertical, lang: l.lang }));
    if (layouts.some((L) => L.missing || !L.glyphs.length)) return null;
    const cov = [];
    const fit = [];
    // the box of each line: stacked (horizontal) or side by side columns (vertical); weights share the space
    const tw = lines.reduce((a, l) => a + (l.weight || 1), 0);
    let off = 0;
    const gap = lines.length > 1 ? Math.max(1, Math.round((spec.vertical ? w : h) * 0.06)) : 0;
    // the text area: the whole board less the padding, or spec.box (fractions [x0, y0, x1, y1]: the wide top of a
    // triangle, the middle band of an octagon)
    const A = spec.box ? { x: Math.round(spec.box[0] * w), y: Math.round(spec.box[1] * h), w: Math.round((spec.box[2] - spec.box[0]) * w), h: Math.round((spec.box[3] - spec.box[1]) * h) }
      : { x: pad, y: pad, w: w - 2 * pad, h: h - 2 * pad };
    const avail = (spec.vertical ? A.w : A.h) - gap * (lines.length - 1);
    for (let i = 0; i < lines.length; i++) {
      const L = layouts[i], share = Math.floor((avail * (lines[i].weight || 1)) / tw);
      const inkW = L.ink.right - L.ink.left, inkH = L.ink.top - L.ink.bot;
      let box;
      if (!spec.vertical) box = { x0: A.x, y0: A.y + off, bw: A.w, bh: share };
      else box = { x0: A.x + A.w - off - share, y0: A.y, bw: share, bh: A.h }; // (columns from the right, like CJK)
      off += share + gap;
      if (!(inkW > 0 && inkH > 0)) return null;
      // scale: the ink fills the box height (horizontal) / width (vertical); squeeze x down to `condense`, then shrink
      let s = spec.vertical ? box.bw / Math.max(inkW, 1) : box.bh / inkH;
      const maxH = spec.vertical ? box.bh : box.bh;
      if (spec.vertical && inkH * s > box.bh) s = box.bh / inkH;
      let sx = 1;
      if (!spec.vertical && inkW * s > box.bw) { sx = Math.max(spec.condense ?? 0.62, box.bw / (inkW * s)); if (inkW * s * sx > box.bw) s = box.bw / (inkW * sx); }
      const px = inkH * s;
      void maxH;
      if (px < (spec.minPx ?? 6) || (spec.vertical && inkW * s < (spec.minPx ?? 6))) return null;
      fit.push({ px: Math.round(px * 10) / 10, sx: Math.round(sx * 100) / 100 });
      // placement: centred in the box
      const ox = box.x0 + (box.bw - inkW * s * sx) / 2 - L.ink.left * s * sx;
      const oy = box.y0 + (box.bh - inkH * s) / 2 + L.ink.top * s; // (raster y down: baseline = oy - 0)
      const c = this.rast.draw(L.glyphs, w, h, ox, oy, s * sx, s);
      cov.push(c);
    }
    // combine the lines' coverage
    const n = w * h, C = new Float32Array(n);
    for (const c of cov) for (let i = 0; i < n; i++) C[i] = Math.min(1, C[i] + c[i]);
    // the ink actually painted: never clipped -- ink on the texture's outermost texels means a glyph ran off it
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (C[y * w + x] > 0.04) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    if (x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1) return null;
    const img = compose(spec, C);
    img.fit = fit;
    img.inkBox = [x0, y0, x1 + 1, y1 + 1];
    return img;
  }
}

// ---- compositing -----------------------------------------------------------------------------------------------------
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function compose(spec, C) {
  const { w, h } = spec;
  const n = w * h;
  const rgb = new Float32Array(n * 3), alpha = new Uint8Array(n).fill(255);
  const bg = spec.bg || [255, 255, 255], fg = spec.fg || [0, 0, 0];
  // halo: the text grown by ~1 texel (max of the 3x3 neighbourhood, the diagonals weaker)
  let Hc = null;
  if (spec.halo) {
    Hc = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let m = C[y * w + x];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const v = C[Y * w + X] * (dx && dy ? 0.7 : 1);
        if (v > m) m = v;
      }
      Hc[y * w + x] = Math.min(1, m * 1.4);
    }
  }
  const mask = shapeMask(spec.shape || 'rect', w, h);
  const bw = spec.border ? spec.border.px ?? 1 : 0;
  const grad = spec.gradient || 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const m = mask[i];
    if (m <= 0) { alpha[i] = 0; continue; }
    // background (+ a soft vertical gradient: a lit lightbox is brighter in the middle)
    let c = grad ? bg.map((v) => Math.min(255, v * (1 + grad * (0.25 - Math.abs(y / (h - 1) - 0.5))))) : bg.slice();
    if (bw && (m < 1 || edgeDist(spec.shape || 'rect', x, y, w, h) < bw)) c = spec.border.color;
    if (Hc) c = mix(c, spec.halo, Hc[i]);
    c = mix(c, fg, C[i]);
    rgb[i * 3] = c[0]; rgb[i * 3 + 1] = c[1]; rgb[i * 3 + 2] = c[2];
  }
  return { w, h, rgb, alpha, fmt: 'ci4' };
}
function shapeMask(shape, w, h) {
  const m = new Float32Array(w * h).fill(1);
  if (shape === 'rect') return m;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w * 2 - 1, v = (y + 0.5) / h * 2 - 1;
    let inside;
    if (shape === 'octagon') inside = Math.abs(u) <= 0.98 && Math.abs(v) <= 0.98 && Math.abs(u) + Math.abs(v) <= 1.42;
    else if (shape === 'triangle_down') inside = v >= -0.92 && Math.abs(u) <= (1 - v) / 2 * 0.98 + 0.0;
    else if (shape === 'round') inside = u * u + v * v <= 0.96;
    else inside = true;
    m[y * w + x] = inside ? 1 : 0;
  }
  return m;
}
// distance (texels) from a texel to the shape's edge (for the border)
function edgeDist(shape, x, y, w, h) {
  if (shape === 'rect') return Math.min(x, y, w - 1 - x, h - 1 - y);
  const step = 1;
  for (let d = 0; d < 4; d++) {
    for (const [dx, dy] of [[d + step, 0], [-d - step, 0], [0, d + step], [0, -d - step], [d + step, d + step], [-d - step, d + step], [d + step, -d - step], [-d - step, -d - step]]) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= w || Y >= h || !inShape(shape, X, Y, w, h)) return d;
    }
  }
  return 4;
}
function inShape(shape, x, y, w, h) { const u = (x + 0.5) / w * 2 - 1, v = (y + 0.5) / h * 2 - 1; return shape === 'octagon' ? Math.abs(u) <= 0.98 && Math.abs(v) <= 0.98 && Math.abs(u) + Math.abs(v) <= 1.42 : shape === 'triangle_down' ? v >= -0.92 && Math.abs(u) <= (1 - v) / 2 * 0.98 : shape === 'round' ? u * u + v * v <= 0.96 : true; }

// ---- the rasteriser: exact signed-area coverage (font-rs style accumulation) ------------------------------------------
class Raster {
  constructor() { this.acc = new Float32Array(0); }
  // glyphs in em units (y up) -> coverage w x h; pixel = (ox + x * sx, oy - y * sy)
  draw(glyphs, w, h, ox, oy, sx, sy) {
    const W = w + 2;
    if (this.acc.length < W * (h + 1)) this.acc = new Float32Array(W * (h + 1));
    const a = this.acc;
    a.fill(0, 0, W * (h + 1));
    this.w = w; this.h = h; this.W = W;
    for (const g of glyphs) {
      let cx = 0, cy = 0, sx0 = 0, sy0 = 0;
      const P = (x, y) => [ox + (g.x + x) * sx, oy - (g.y + y) * sy];
      for (const c of g.cmds) {
        const op = c[0];
        if (op === 'M') { [cx, cy] = P(c[1], c[2]); sx0 = cx; sy0 = cy; }
        else if (op === 'L') { const [x, y] = P(c[1], c[2]); this.line(cx, cy, x, y); cx = x; cy = y; }
        else if (op === 'Q') {
          const [x1, y1] = P(c[1], c[2]), [x2, y2] = P(c[3], c[4]);
          const dd = Math.hypot(cx - 2 * x1 + x2, cy - 2 * y1 + y2);
          const ns = Math.max(1, Math.min(16, Math.ceil(Math.sqrt(dd / 0.6))));
          let px = cx, py = cy;
          for (let k = 1; k <= ns; k++) { const t = k / ns, u = 1 - t; const x = u * u * cx + 2 * u * t * x1 + t * t * x2, y = u * u * cy + 2 * u * t * y1 + t * t * y2; this.line(px, py, x, y); px = x; py = y; }
          cx = x2; cy = y2;
        } else if (op === 'C') {
          const [x1, y1] = P(c[1], c[2]), [x2, y2] = P(c[3], c[4]), [x3, y3] = P(c[5], c[6]);
          const dd = Math.max(Math.hypot(cx - 2 * x1 + x2, cy - 2 * y1 + y2), Math.hypot(x1 - 2 * x2 + x3, y1 - 2 * y2 + y3));
          const ns = Math.max(1, Math.min(24, Math.ceil(Math.sqrt(dd / 0.4))));
          let px = cx, py = cy;
          for (let k = 1; k <= ns; k++) { const t = k / ns, u = 1 - t; const x = u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, y = u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3; this.line(px, py, x, y); px = x; py = y; }
          cx = x3; cy = y3;
        } else if (op === 'Z') { if (cx !== sx0 || cy !== sy0) this.line(cx, cy, sx0, sy0); cx = sx0; cy = sy0; }
      }
      if (cx !== sx0 || cy !== sy0) this.line(cx, cy, sx0, sy0);
    }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let x = 0; x < w; x++) { s += a[y * W + x]; out[y * w + x] = Math.min(1, Math.abs(s)); }
    }
    return out;
  }
  line(x0, y0, x1, y1) {
    if (Math.abs(y0 - y1) < 1e-9) return;
    const W = this.W, h = this.h, a = this.acc, xmax = this.w;
    let dir = 1;
    if (y0 > y1) { dir = -1; [x0, x1] = [x1, x0]; [y0, y1] = [y1, y0]; }
    const dxdy = (x1 - x0) / (y1 - y0);
    let x = x0;
    if (y0 < 0) x -= y0 * dxdy;
    const yEnd = Math.min(h, Math.ceil(y1));
    for (let y = Math.max(0, Math.floor(y0)); y < yEnd; y++) {
      const ls = y * W;
      const dy = Math.min(y + 1, y1) - Math.max(y, y0);
      const xnext = x + dxdy * dy;
      const d = dy * dir;
      let xa = x < xnext ? x : xnext, xb = x < xnext ? xnext : x;
      // clamp into the row (coverage left of 0 is outside; right of w lands in the padding column)
      xa = Math.max(0, Math.min(xmax, xa)); xb = Math.max(0, Math.min(xmax, xb));
      const x0f = Math.floor(xa), x0i = x0f | 0, x1c = Math.ceil(xb), x1i = x1c | 0;
      if (x1i <= x0i + 1) {
        const xm = 0.5 * (Math.max(0, Math.min(xmax, x)) + Math.max(0, Math.min(xmax, xnext))) - x0f;
        a[ls + x0i] += d - d * xm;
        a[ls + x0i + 1] += d * xm;
      } else {
        const s = 1 / (xb - xa);
        const xf0 = xa - x0f;
        const a0 = 0.5 * s * (1 - xf0) * (1 - xf0);
        const xf1 = xb - x1c + 1;
        const am = 0.5 * s * xf1 * xf1;
        a[ls + x0i] += d * a0;
        if (x1i === x0i + 2) a[ls + x0i + 1] += d * (1 - a0 - am);
        else {
          const a1 = s * (1.5 - xf0);
          a[ls + x0i + 1] += d * (a1 - a0);
          for (let xi = x0i + 2; xi < x1i - 1; xi++) a[ls + xi] += d * s;
          const a2 = a1 + (x1i - x0i - 3) * s;
          a[ls + x1i - 1] += d * (1 - a2 - am);
        }
        a[ls + x1i] += d * am;
      }
      x = xnext;
    }
  }
}

/** A coverage-only render for tests: text -> { w, h, cov } at `px` ink height. */
export function renderCoverage(T, text, { px = 16, vertical = false } = {}) {
  const L = T.layout(text, { vertical });
  const inkW = L.ink.right - L.ink.left, inkH = L.ink.top - L.ink.bot;
  const s = px / (vertical ? Math.max(inkW, 1e-6) : inkH);
  const w = Math.max(1, Math.ceil(inkW * s) + 2), h = Math.max(1, Math.ceil(inkH * s) + 2);
  const cov = T.rast.draw(L.glyphs, w, h, 1 - L.ink.left * s, 1 + L.ink.top * s, s, s);
  return { w, h, cov, layout: L };
}
