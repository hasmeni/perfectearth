// The texture library (web/assets/textures/manifest.json, docs/LOOK.md): loaded once, asynchronously,
// before the (synchronous) level compiler runs; the compiler asks it for decoded images by name.
//
//   const lib = await loadLibrary();          // null when there is no library
//   lib.manifest
//   lib.image(texName) -> { width, height, data: RGBA } | null      (the PNG as stored)
//   lib.entry(texName) -> the manifest's texture entry
//   lib.ground(material) -> { w, h, rgb: Float32Array, meters } | null   (materials.js)
//   lib.groundDetail(material) -> { w, h, grey: Float32Array (0..1), meters } | null
//   lib.sky(light, name?) -> 256 x 256 RGB panorama (sky.js format), rotated so its sun is where the
//                            light's sun is | null;  lib.skyInfo(name?) -> manifest sky entry
// Works in Node (files + the pure-JS PNG decoder) and in the browser (fetch + canvas).

const isNode = typeof process !== 'undefined' && !!process.versions?.node && typeof window === 'undefined';

export async function loadLibrary({ base = null, log = () => {} } = {}) {
  const root = base || (isNode && process.env.E64_TEXLIB ? `file://${process.env.E64_TEXLIB.replace(/\/?$/, '/')}` : new URL('../../assets/textures/', import.meta.url).href);
  let readBytes, decode;
  if (isNode) {
    const fs = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const { decodeImageBytes } = await import('../platform_node.js');
    readBytes = async (rel) => { const p = fileURLToPath(new URL(rel, root)); return fs.existsSync(p) ? new Uint8Array(fs.readFileSync(p)) : null; };
    decode = async (b) => decodeImageBytes(b);
  } else {
    const { browserPlatform } = await import('../platform.js');
    const pf = browserPlatform();
    readBytes = async (rel) => { try { const r = await fetch(new URL(rel, root)); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } catch { return null; } };
    decode = (b) => pf.decodeImage(b);
  }
  const mb = await readBytes('manifest.json');
  if (!mb) return null;
  let manifest;
  try { manifest = JSON.parse(new TextDecoder().decode(mb)); } catch { return null; }
  const images = new Map();
  await Promise.all(Object.entries(manifest.textures || {}).map(async ([name, e]) => {
    if (!e || !e.file) return;
    try { const b = await readBytes(e.file); if (b) images.set(name, await decode(b)); } catch (err) { log(`texture library: ${name} not readable (${err.message})`); }
  }));
  // sky images listed only under "sky"
  for (const [name, e] of Object.entries(manifest.sky || {})) {
    if (images.has(`sky:${name}`) || !e.file) continue;
    try { const b = await readBytes(e.file); if (b) images.set(`sky:${name}`, await decode(b)); } catch { /* none */ }
  }
  log(`texture library: ${images.size} images`);
  return makeLibrary(manifest, images);
}

export function makeLibrary(manifest, images) {
  const cache = new Map();
  const image = (n) => images.get(n) || null;
  const entry = (n) => (manifest.textures || {})[n] || null;
  const rgbOf = (img) => {
    const n = img.width * img.height, rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { rgb[i * 3] = img.data[i * 4]; rgb[i * 3 + 1] = img.data[i * 4 + 1]; rgb[i * 3 + 2] = img.data[i * 4 + 2]; }
    return rgb;
  };
  const lib = {
    manifest, image, entry,
    ground(material) {
      const k = `g:${material}`;
      if (cache.has(k)) return cache.get(k);
      const g = (manifest.ground || {})[material];
      const img = g && image(g.tex), e = g && entry(g.tex);
      const out = img && e ? { w: img.width, h: img.height, rgb: rgbOf(img), meters: e.meters || [2, 2] } : null;
      cache.set(k, out);
      return out;
    },
    groundDetail(material) {
      const g = (manifest.ground || {})[material];
      const img = g && g.detail && image(g.detail), e = g && g.detail && entry(g.detail);
      if (!img || !e) return null;
      const n = img.width * img.height, grey = new Float32Array(n);
      for (let i = 0; i < n; i++) grey[i] = (img.data[i * 4] + img.data[i * 4 + 1] + img.data[i * 4 + 2]) / 765;
      return { w: img.width, h: img.height, grey, meters: e.meters || [0.5, 0.5] };
    },
    skyInfo(name = null) {
      const sky = manifest.sky || {};
      const n = name && sky[name] ? name : sky.golden_hour ? 'golden_hour' : Object.keys(sky)[0];
      return n ? { name: n, ...sky[n] } : null;
    },
    // the manifest sky (a cylinder: u = azimuth from north clockwise, v 0 = +70 degrees .. 1 = -5 degrees)
    // as a sky.js panorama (x = azimuth / 360 * 256, row 128 = horizon, 0.9375 degrees per row)
    sky(light, name = null) {
      const info = lib.skyInfo(name);
      if (!info) return null;
      const img = image(`sky:${info.name}`) || (info.tex && image(info.tex));
      if (!img) return null;
      const top = info.topDeg ?? 70, bottom = info.bottomDeg ?? -5;
      // rotate so the image's sun stands at the light's azimuth
      // (the sun found in the image: the brightest stretch of the lower sky, smoothed)
      let rot = 0;
      if (light) {
        const colL = new Float32Array(img.width);
        for (let x = 0; x < img.width; x++) for (let y = Math.floor(img.height * 0.4); y < img.height; y++) { const o = (y * img.width + x) * 4; colL[x] += img.data[o] + img.data[o + 1] + img.data[o + 2]; }
        let best = 0, bv = -1;
        const r = Math.max(1, Math.round(img.width / 32));
        for (let x = 0; x < img.width; x++) { let s = 0; for (let d = -r; d <= r; d++) s += colL[(x + d + img.width) % img.width]; if (s > bv) { bv = s; best = x; } }
        const az = ((best + 0.5) / img.width) * 360;
        rot = (((light.azimuth - az) % 360) + 360) % 360;
      }
      const W = 256, H = 256, out = new Float32Array(W * H * 3);
      const px = (x, y) => { const xx = ((x % img.width) + img.width) % img.width, yy = Math.max(0, Math.min(img.height - 1, y)); const o = (yy * img.width + xx) * 4; return [img.data[o], img.data[o + 1], img.data[o + 2]]; };
      const fog = info.fog || px(0, img.height - 1);
      for (let y = 0; y < H; y++) {
        const el = (128 - y) * 0.9375;
        const v = ((top - el) / (top - bottom)) * img.height - 0.5;
        for (let x = 0; x < W; x++) {
          const az = (x / W) * 360 - rot;
          const u = (az / 360) * img.width - 0.5;
          const x0 = Math.floor(u), fx = u - x0, y0 = Math.floor(v), fy = Math.max(0, Math.min(1, v - y0));
          const a = px(x0, y0), b = px(x0 + 1, y0), c = px(x0, y0 + 1), d = px(x0 + 1, y0 + 1);
          let col = [0, 1, 2].map((k) => (a[k] * (1 - fx) + b[k] * fx) * (1 - fy) + (c[k] * (1 - fx) + d[k] * fx) * fy);
          if (el < bottom) { const t = Math.min(1, (bottom - el) / 20); col = col.map((q, k) => q + (fog[k] * 0.85 - q) * t); }
          out.set(col, (y * W + x) * 3);
        }
      }
      return { image: out, fog: info.fog || null, zenith: info.zenith || null };
    },
  };
  return lib;
}
