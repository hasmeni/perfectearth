// Browser platform helpers injected into web/js/geo: fetch (with a small in-memory cache for
// Overpass answers) and image decoding through createImageBitmap + a canvas.

const memCache = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let canvas = null, ctx = null;
function getCtx(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') {
    if (!canvas || !(canvas instanceof OffscreenCanvas)) canvas = new OffscreenCanvas(w, h);
  } else if (!canvas) canvas = document.createElement('canvas');
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  ctx = canvas.getContext('2d', { willReadFrequently: true });
  return ctx;
}

export function browserPlatform({ log = () => {} } = {}) {
  return {
    name: 'browser',
    log,
    async fetchBytes(url, opts = {}) {
      const key = opts.method === 'POST' ? url + '\n' + (opts.body || '') : null;
      if (key && memCache.has(key)) return memCache.get(key);
      const retries = opts.retries ?? 2;
      let lastErr;
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          const ctl = new AbortController();
          if (opts.signal) { if (opts.signal.aborted) throw new Error('aborted'); opts.signal.addEventListener('abort', () => ctl.abort(), { once: true }); }
          const timer = setTimeout(() => ctl.abort(), opts.timeoutMs || 90000);
          const res = await fetch(url, { method: opts.method || 'GET', body: opts.body, headers: opts.headers, signal: ctl.signal, mode: 'cors' });
          clearTimeout(timer);
          if (!res.ok) {
            const e = new Error(`HTTP ${res.status} for ${url}`); e.status = res.status;
            if (res.status === 404 || res.status === 400) throw e;
            lastErr = e; if (attempt < retries) await sleep(1500 * (attempt + 1) * (res.status === 429 ? 4 : 1)); continue;
          }
          const buf = new Uint8Array(await res.arrayBuffer());
          if (key) memCache.set(key, buf);
          return buf;
        } catch (e) {
          if (e.status === 404 || e.status === 400 || (opts.signal && opts.signal.aborted)) throw e;
          lastErr = e; if (attempt < retries) await sleep(1000 * (attempt + 1));
        }
      }
      throw lastErr;
    },
    async decodeImage(bytes) {
      const type = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg';
      const bmp = await createImageBitmap(new Blob([bytes], { type }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const c = getCtx(bmp.width, bmp.height);
      c.clearRect(0, 0, bmp.width, bmp.height);
      c.drawImage(bmp, 0, 0);
      const id = c.getImageData(0, 0, bmp.width, bmp.height);
      bmp.close && bmp.close();
      return { width: id.width, height: id.height, data: id.data };
    },
  };
}

/** Encode an RGBA image to a PNG Blob (browser only, for downloads / previews). */
export async function imageToBlob(img, type = 'image/png') {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(img.width, img.height) : Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
  const g = c.getContext('2d');
  g.putImageData(new ImageData(new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.length), img.width, img.height), 0, 0);
  return c.convertToBlob ? c.convertToBlob({ type }) : new Promise((r) => c.toBlob(r, type));
}
