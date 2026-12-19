// The texture library (docs/LOOK.md "Texture library contract"): web/assets/textures/manifest.json +
// PNGs, converted to N64 textures on demand. Names missing from the manifest (or no manifest at all)
// fall back to procedural placeholders under the same names (facadetex.js; other modules may register
// more with registerPlaceholder), so the compiler never depends on the art being there.
//
//   const lib = await loadTextureLibrary({ loadAsset, decodeImage })   // async (index.js does this)
//   const lib = makeLibrary()                                            // placeholders only (sync)
//   lib.texture(name) -> { fmt, w, h, bytes, palette?, meters: [sx, sy], wrap, mean: [r, g, b] } | null
//   lib.manifest -> the manifest (or null): facades / roofs / ground / sprites / sky sections
import { packTexels, quantize, u16be } from './texture.js';
import { paintPlaceholder, placeholderEntry } from './facadetex.js';

const extraPlaceholders = new Map(); // name -> { entry, paint: () => { w, h, rgb: Float32Array, alpha? } }
export function registerPlaceholder(name, entry, paint) { extraPlaceholders.set(name, { entry, paint }); }

const pow2 = (v) => 1 << Math.round(Math.log2(Math.max(1, v)));

// fits a texture size into TMEM for the format the compiler uses (ci8: <= 2048 texels with the
// palette; rgba16: <= 2048 texels)
function fitSize(w, h, fmt) {
  w = Math.min(256, pow2(w)); h = Math.min(256, pow2(h));
  const max = fmt === 'ci4' ? 4096 : 2048;
  while (w * h > max) { if (w >= h) w >>= 1; else h >>= 1; }
  return [w, h];
}
const FMTS = { ci4: 'ci4', ci8: 'ci8', rgba16: 'rgba16' };

// RGBA8 image -> w x h (box filter), as the packer's inputs
function resample(img, w, h) {
  const rgb = new Float32Array(w * h * 3), alpha = new Uint8Array(w * h);
  const fx = img.width / w, fy = img.height / h;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x0 = Math.floor(i * fx), x1 = Math.max(x0 + 1, Math.floor((i + 1) * fx));
    const y0 = Math.floor(j * fy), y1 = Math.max(y0 + 1, Math.floor((j + 1) * fy));
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const o = (y * img.width + x) * 4;
      const al = img.data[o + 3];
      r += img.data[o] * al; g += img.data[o + 1] * al; b += img.data[o + 2] * al; a += al; n++;
    }
    const k = (j * w + i) * 3;
    if (a > 0) { rgb[k] = r / a; rgb[k + 1] = g / a; rgb[k + 2] = b / a; }
    alpha[j * w + i] = a / n >= 128 ? 255 : 0;
  }
  return { w, h, rgb, alpha };
}

function pack(src, fmt, entry) {
  const n = src.w * src.h;
  let rgb = src.rgb;
  const useAlpha = !!entry.alpha;
  const mean = [0, 0, 0];
  let cnt = 0;
  for (let i = 0; i < n; i++) if (!useAlpha || !src.alpha || src.alpha[i]) { mean[0] += rgb[i * 3]; mean[1] += rgb[i * 3 + 1]; mean[2] += rgb[i * 3 + 2]; cnt++; }
  for (let k = 0; k < 3; k++) mean[k] /= Math.max(1, cnt);
  let t;
  if (useAlpha && (fmt === 'ci4' || fmt === 'ci8')) {
    // cut-outs as CI: the opaque texels in colours - 1 entries, the last entry transparent (0x0000)
    const ncol = fmt === 'ci4' ? 16 : 256;
    const op = [], idx = [];
    for (let i = 0; i < n; i++) if (!src.alpha || src.alpha[i]) { op.push(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]); idx.push(i); }
    const q = quantize(new Float32Array(op), idx.length, ncol - 1);
    const index = new Uint8Array(n).fill(ncol - 1);
    idx.forEach((i, k) => { index[i] = q.index[k]; });
    const pal = q.palette.slice(0, ncol); pal[ncol - 1] = 0;
    const bytes = fmt === 'ci4' ? new Uint8Array((n + 1) >> 1) : index;
    if (fmt === 'ci4') for (let i = 0; i < n; i++) bytes[i >> 1] |= (index[i] & 15) << ((i & 1) ? 0 : 4);
    t = { fmt, w: src.w, h: src.h, bytes, palette: u16be(pal) };
  } else if (useAlpha) {
    // cut-outs: RGBA16 with 1-bit alpha (texture.js packs opaque; patch the alpha bit)
    t = packTexels(rgb, src.w, src.h, 'rgba16');
    for (let i = 0; i < n; i++) if (src.alpha && !src.alpha[i]) t.bytes[i * 2 + 1] &= 0xFE;
  } else {
    if (rgb.length !== n * 3) rgb = rgb.slice(0, n * 3);
    t = packTexels(rgb, src.w, src.h, FMTS[fmt] || 'ci8');
  }
  return { ...t, mean };
}

export function makeLibrary(manifest = null, images = new Map()) {
  const cache = new Map();
  // "name#rrggbb" = a recoloured placeholder; art textures ignore the colour (the compiler tints them)
  const baseOf = (name) => String(name).split('#')[0];
  const fromArt = (name) => !!(manifest?.textures?.[baseOf(name)] && images.has(baseOf(name)));
  const entry = (name) => manifest?.textures?.[baseOf(name)] || extraPlaceholders.get(baseOf(name))?.entry || placeholderEntry(name);
  const lib = {
    manifest,
    images,
    entry,
    has: (name) => !!entry(name),
    fromArt,
    // can this texture be repainted in another wall colour ("name#rrggbb")?
    recolorable: (name) => !fromArt(name) && !!placeholderEntry(baseOf(name))?.recolor,
    // the name to use: art textures by their own name, placeholders by name (+ colour when recolourable)
    resolve: (name) => (fromArt(name) ? baseOf(name) : name),
    texture(name) {
      name = fromArt(name) ? baseOf(name) : name;
      if (cache.has(name)) return cache.get(name);
      const e = entry(name);
      let out = null;
      if (e) {
        const fmt = FMTS[e.n64?.format] || 'ci8';
        let src = null;
        const img = images.get(baseOf(name));
        if (img) {
          const [w, h] = fitSize(e.n64?.w || img.width, e.n64?.h || img.height, fmt);
          src = resample(img, w, h);
        } else if (extraPlaceholders.has(name)) src = extraPlaceholders.get(name).paint();
        else src = paintPlaceholder(name);
        if (src) {
          out = pack(src, img ? fmt : (src.fmt || fmt), e);
          out.meters = e.meters || [3, 3];
          out.wrap = e.wrap || 'repeat';
          out.tint = e.tint !== false;
          out.name = name;
        }
      }
      cache.set(name, out);
      return out;
    },
  };
  return lib;
}

// loadAsset(relPathFromWebRoot) -> Uint8Array | null ; decodeImage(bytes) -> { width, height, data }
export async function loadTextureLibrary({ loadAsset, decodeImage, log = () => {} } = {}) {
  if (!loadAsset) return makeLibrary();
  let manifest = null;
  try {
    const bytes = await loadAsset('assets/textures/manifest.json');
    if (bytes) manifest = JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) { log(`texture library: manifest unreadable (${e.message}), using placeholders`); }
  const images = new Map();
  if (manifest?.textures && decodeImage) {
    await Promise.all(Object.entries(manifest.textures).map(async ([name, e]) => {
      if (!e.file) return;
      try {
        const b = await loadAsset(`assets/textures/${e.file}`);
        if (b) images.set(name, await decodeImage(b));
      } catch (err) { log(`texture library: ${e.file}: ${err.message}`); }
    }));
  }
  if (manifest) log(`texture library: ${images.size} of ${Object.keys(manifest.textures || {}).length} textures loaded`);
  return makeLibrary(manifest, images);
}

let defaultLib = null;
export function defaultLibrary() { return (defaultLib ||= makeLibrary()); }

// the shared library of library.js (lib.manifest, lib.image(name)) seen through this module's API, once
// per library object; null / undefined -> placeholders only
const wrapped = new WeakMap();
export function wrapLibrary(lib) {
  if (!lib) return defaultLibrary();
  if (typeof lib.texture === 'function') return lib;
  if (!wrapped.has(lib)) wrapped.set(lib, makeLibrary(lib.manifest || null, { get: (n) => lib.image(n), has: (n) => !!lib.image(n) }));
  return wrapped.get(lib);
}
