// 3D preview of a SCENE (three.js, vendored): textured terrain, extruded buildings, trees, water,
// spawn and car markers. Units are metres. Shows what part C will turn into the level.

import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';

export class Preview {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.scene3 = new THREE.Scene();
    this.scene3.background = new THREE.Color(0x9ec9f0);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 20000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.scene3.add(new THREE.HemisphereLight(0xdfefff, 0x6b5a40, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-0.5, 1, 0.35);
    this.scene3.add(sun);
    this.group = new THREE.Group();
    this.scene3.add(this.group);
    this._resize = () => this.resize();
    window.addEventListener('resize', this._resize);
    this.running = true;
    const loop = () => { if (!this.running) return; this.controls.update(); this.renderer.render(this.scene3, this.camera); requestAnimationFrame(loop); };
    this.resize();
    loop();
  }
  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  dispose() {
    this.running = false;
    window.removeEventListener('resize', this._resize);
    this.group.traverse((o) => { o.geometry && o.geometry.dispose(); o.material && (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map && m.map.dispose(); m.dispose(); }); });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  show(scene) {
    this.group.clear();
    const W = scene.sizeMeters.w, H = scene.sizeMeters.h;
    const { gw, gh, heights, image } = scene.ground;
    // ---- terrain
    const pos = new Float32Array((gw + 1) * (gh + 1) * 3), uv = new Float32Array((gw + 1) * (gh + 1) * 2);
    for (let r = 0; r <= gh; r++) for (let c = 0; c <= gw; c++) {
      const i = r * (gw + 1) + c;
      pos[i * 3] = -W / 2 + c * W / gw; pos[i * 3 + 1] = heights[i]; pos[i * 3 + 2] = -H / 2 + r * H / gh;
      uv[i * 2] = c / gw; uv[i * 2 + 1] = r / gh;
    }
    const idx = [];
    for (let r = 0; r < gh; r++) for (let c = 0; c < gw; c++) {
      const a = r * (gw + 1) + c, b = a + 1, d = a + gw + 2, e = a + gw + 1;
      idx.push(a, d, b, a, e, d); // diagonal a-d (north-west to south-east), CCW from above
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    tg.setIndex(idx); tg.computeVertexNormals();
    const cv = document.createElement('canvas'); cv.width = image.width; cv.height = image.height;
    cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, image.data.length), image.width, image.height), 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    this.group.add(new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ map: tex })));

    // ---- buildings (one merged geometry, vertex colours: roof caps / walls)
    const P = [], C = [];
    const col = (rgb, k = 1) => [rgb[0] / 255 * k, rgb[1] / 255 * k, rgb[2] / 255 * k].map((v) => Math.pow(Math.min(1, v), 2.2));
    for (const b of scene.buildings) {
      const shape = new THREE.Shape(b.outline.map(([x, z]) => new THREE.Vector2(x, -z)));
      for (const h of b.holes || []) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
      const bottom = b.base + (b.minHeight || 0);
      const depth = Math.max(0.5, b.base + b.height - bottom);
      let g;
      try { g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1 }); } catch { continue; }
      g.rotateX(-Math.PI / 2); g.translate(0, bottom, 0);
      const ng = g.toNonIndexed();
      const p = ng.getAttribute('position').array;
      const roof = col(b.roofColor || [150, 150, 150]), wall = col(b.wallColor || [190, 180, 170], 0.95);
      const groups = ng.groups.length ? ng.groups : [{ start: 0, count: p.length / 3, materialIndex: 1 }];
      for (const gr of groups) for (let v = gr.start; v < gr.start + gr.count; v++) {
        P.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
        const cc = gr.materialIndex === 0 ? roof : wall; C.push(cc[0], cc[1], cc[2]);
      }
      g.dispose(); ng.dispose();
    }
    if (P.length) {
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      bg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      bg.computeVertexNormals();
      this.group.add(new THREE.Mesh(bg, new THREE.MeshLambertMaterial({ vertexColors: true })));
    }
    // ---- water
    for (const w of scene.water) {
      const s = new THREE.Shape(w.outline.map(([x, z]) => new THREE.Vector2(x, -z)));
      for (const h of w.holes || []) s.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
      const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2); g.translate(0, w.level, 0);
      this.group.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x2f6fb0, transparent: true, opacity: 0.75 })));
    }
    // ---- trees
    const sample = (x, z) => {
      const fc = Math.max(0, Math.min(gw, (x + W / 2) / (W / gw))), fr = Math.max(0, Math.min(gh, (z + H / 2) / (H / gh)));
      return heights[Math.round(fr) * (gw + 1) + Math.round(fc)];
    };
    if (scene.trees.length) {
      const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), new THREE.MeshLambertMaterial({ color: 0x3c7a35 }), scene.trees.length);
      const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.2, 1, 5), new THREE.MeshLambertMaterial({ color: 0x6b4a2b }), scene.trees.length);
      const m = new THREE.Matrix4();
      scene.trees.forEach((t, i) => {
        const y = sample(t.x, t.z);
        m.makeScale(t.radius, t.height * 0.75, t.radius).setPosition(t.x, y + t.height * 0.25 + t.height * 0.375, t.z); crown.setMatrixAt(i, m);
        m.makeScale(1, t.height * 0.3, 1).setPosition(t.x, y + t.height * 0.15, t.z); trunk.setMatrixAt(i, m);
      });
      this.group.add(crown, trunk);
    }
    // ---- spawn + cars
    const mario = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.6, 10), new THREE.MeshLambertMaterial({ color: 0xe52521, emissive: 0x400000 }));
    mario.position.set(scene.spawn.x, sample(scene.spawn.x, scene.spawn.z) + 0.8, scene.spawn.z);
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 60, 6), new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.5 }));
    beacon.position.set(scene.spawn.x, mario.position.y + 30, scene.spawn.z);
    this.group.add(mario, beacon);
    for (const c of scene.carSpots) {
      const car = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 4.2), new THREE.MeshLambertMaterial({ color: 0x1e88e5 }));
      car.position.set(c.x, sample(c.x, c.z) + 0.7, c.z); car.rotation.y = c.yaw;
      this.group.add(car);
    }
    // ---- camera
    const R = Math.max(W, H);
    this.controls.target.set(scene.spawn.x * 0.3, 0, scene.spawn.z * 0.3);
    this.camera.position.set(-R * 0.45, R * 0.7, R * 0.95);
    this.camera.far = R * 10; this.camera.near = Math.max(0.3, R / 4000); this.camera.updateProjectionMatrix();
    this.scene3.fog = new THREE.Fog(0x9ec9f0, R * 1.5, R * 4);
    this.resize();
  }
}
