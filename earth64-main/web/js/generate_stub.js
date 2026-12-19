// Stand-in for part C's level compiler (web/js/n64/index.js), used only while that module does not
// exist yet. It returns the user's ROM unchanged and an empty patch, marked stats.stub = true, so the
// whole page flow can be tested. app.js loads the real module automatically when it is present.

export async function generateRom(scene, romBytes, opts = {}, onProgress = () => {}) {
  const steps = ['Textures', 'Display lists', 'Collision', 'Objects', 'ROM + checksum'];
  for (let i = 0; i < steps.length; i++) {
    onProgress({ step: 'n64', fraction: i / steps.length, message: steps[i] + ' (stub)' });
    await new Promise((r) => setTimeout(r, 120));
  }
  onProgress({ step: 'n64', fraction: 1, message: 'done (stub)' });
  return { rom: new Uint8Array(romBytes), bps: new Uint8Array(0), stats: { stub: true, buildings: scene.buildings.length } };
}

/** Load part C's generator if present, else this stub. */
export async function loadGenerator() {
  const forceStub = typeof location !== 'undefined' && /[?&]stub=1/.test(location.search);
  if (!forceStub) try {
    const m = await import('./n64/index.js');
    if (typeof m.generateRom === 'function') return { generateRom: m.generateRom, stub: false, module: m };
  } catch (e) {
    console.info('Earth 64: level compiler not available, using the stub:', e.message);
  }
  return { generateRom, stub: true };
}
