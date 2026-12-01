import * as THREE from "three";

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const mobile = window.matchMedia("(max-width: 760px)").matches;
const canvas = document.getElementById("world");

let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: "high-performance" });
} catch (e) {
  document.body.classList.add("no-webgl");
}
if (renderer) init(renderer);

function init(renderer) {
  const DPR = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75);
  renderer.setPixelRatio(DPR);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = !mobile;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(mobile ? 62 : 50, innerWidth / innerHeight, 0.5, 4000);
  const fog = new THREE.FogExp2(0xffc9a0, 0.0019);
  scene.fog = fog;

  // ---------- noise ----------
  let seed = 7;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, o = 5) { let v = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { v += a * noise(x * f, y * f); a *= 0.5; f *= 2.03; } return v; }
  function ridged(x, y) { let v = 0, a = 0.5, f = 1; for (let i = 0; i < 4; i++) { v += a * (1 - Math.abs(noise(x * f, y * f) * 2 - 1)); a *= 0.5; f *= 2.1; } return v; }
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- terrain ----------
  const PEAK = { x: 0, z: -400 };
  const LAKE = { x: -150, z: 150, r: 85 };
  const WATER = 4;
  const peaks = [
    { x: 0, z: -400, h: 340, rx: 250, rz: 270 },
    { x: -430, z: -250, h: 210, rx: 200, rz: 180 },
    { x: 420, z: -300, h: 240, rx: 220, rz: 200 },
    { x: -260, z: -720, h: 160, rx: 260, rz: 220 },
    { x: 330, z: -760, h: 170, rx: 280, rz: 240 },
    { x: 0, z: -1150, h: 190, rx: 480, rz: 260 },
    { x: -700, z: 60, h: 190, rx: 220, rz: 300 },
    { x: 720, z: 20, h: 210, rx: 240, rz: 300 },
  ];
  function H(x, z) {
    let h = (fbm(x * 0.0035, z * 0.0035) - 0.45) * 26;
    let mask = 0;
    for (const p of peaks) {
      const dx = (x - p.x) / p.rx, dz = (z - p.z) / p.rz;
      const m = Math.exp(-(dx * dx + dz * dz) * 1.6);
      h += p.h * m * (0.75 + 0.45 * ridged(x * 0.006 + p.x, z * 0.006));
      mask = Math.max(mask, m);
    }
    const d = Math.hypot(x, z - 100);
    h += ss(800, 1400, d) * 150 * (0.55 + 0.6 * ridged(x * 0.003, z * 0.003));
    h += (fbm(x * 0.03, z * 0.03, 3) - 0.5) * (6 + 30 * mask);
    const ld = Math.hypot(x - LAKE.x, z - LAKE.z) / LAKE.r;
    h -= 22 * Math.exp(-ld * ld * 2.2);
    return h;
  }

  const SIZE = 3200, SEG = mobile ? 150 : 240;
  let tgeo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  tgeo.rotateX(-Math.PI / 2);
  tgeo.translate(0, 0, -300);
  {
    const pos = tgeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + (hash(i, 3) - 0.5) * 6, z = pos.getZ(i) + (hash(i, 9) - 0.5) * 6;
      pos.setXYZ(i, x, H(x, z), z);
    }
  }
  tgeo = tgeo.toNonIndexed();
  tgeo.computeVertexNormals();
  {
    const pos = tgeo.attributes.position, colors = new Float32Array(pos.count * 3);
    const pal = {
      grassA: new THREE.Color(0x6d8c35), grassB: new THREE.Color(0x4f7029), grassC: new THREE.Color(0x8a9c3f),
      dry: new THREE.Color(0xb39a5b), sand: new THREE.Color(0xcbb489),
      rockA: new THREE.Color(0x7a6a6c), rockB: new THREE.Color(0x5a5059), snow: new THREE.Color(0xf3eeea),
    };
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), col = new THREE.Color();
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
      n.subVectors(c, b).cross(a.clone().sub(b)).normalize();
      const h = (a.y + b.y + c.y) / 3, cx = (a.x + b.x + c.x) / 3, cz = (a.z + b.z + c.z) / 3;
      const slope = 1 - Math.abs(n.y), j = hash(cx * 0.1, cz * 0.1);
      const snowLine = 250 + fbm(cx * 0.01, cz * 0.01) * 50;
      if (h > snowLine && slope < 0.5) col.copy(pal.snow);
      else if (slope > 0.38 || h > snowLine - 70) col.lerpColors(pal.rockA, pal.rockB, j);
      else if (h < WATER + 5 && Math.hypot(cx - LAKE.x, cz - LAKE.z) < LAKE.r * 1.25) col.copy(pal.sand);
      else {
        const g = fbm(cx * 0.008, cz * 0.008);
        col.lerpColors(pal.grassB, pal.grassA, g);
        if (j > 0.7) col.lerp(pal.grassC, 0.6);
        if (h > 140) col.lerp(pal.dry, ss(140, 210, h) * 0.8);
      }
      col.offsetHSL(0, 0, (j - 0.5) * 0.05);
      for (let k = 0; k < 3; k++) { colors[(i + k) * 3] = col.r; colors[(i + k) * 3 + 1] = col.g; colors[(i + k) * 3 + 2] = col.b; }
    }
    tgeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  const terrain = new THREE.Mesh(tgeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  terrain.receiveShadow = true;
  scene.add(terrain);

  // ---------- water ----------
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(LAKE.r * 1.3, 48),
    new THREE.MeshPhongMaterial({ color: 0x2c4c66, specular: 0xffd2a0, shininess: 120, transparent: true, opacity: 0.92 })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(LAKE.x, WATER, LAKE.z);
  scene.add(water);

  // ---------- trail + camera path ----------
  const ctrl = [
    [0, 420], [30, 300], [-20, 200], [40, 90], [-40, -20], [50, -110], [-45, -190], [35, -260], [-25, -320], [10, -365], [0, -392],
  ];
  function eyeY(x, z) { let m = -1e9; for (let dx = -12; dx <= 12; dx += 12) for (let dz = -12; dz <= 12; dz += 12) m = Math.max(m, H(x + dx, z + dz)); return m; }
  const pathPts = ctrl.map(([x, z], i) => new THREE.Vector3(x, eyeY(x, z) + 6 + i * 1.6, z));
  const path = new THREE.CatmullRomCurve3(pathPts, false, "centripetal");

  // trail ribbon of stones
  {
    const g = new THREE.DodecahedronGeometry(1, 0);
    const m = new THREE.MeshLambertMaterial({ color: 0xd9c9a8, flatShading: true });
    const N = 700, inst = new THREE.InstancedMesh(g, m, N), o = new THREE.Object3D();
    for (let i = 0; i < N; i++) {
      const p = path.getPointAt(Math.min(0.995, i / N));
      const x = p.x + (rand() - 0.5) * 7, z = p.z + (rand() - 0.5) * 7;
      o.position.set(x, H(x, z) + 0.3, z);
      o.scale.set(0.25 + rand() * 0.35, 0.12 + rand() * 0.15, 0.25 + rand() * 0.35);
      o.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      o.updateMatrix(); inst.setMatrixAt(i, o.matrix);
    }
    scene.add(inst);
  }

  const pathSamples = Array.from({ length: 81 }, (_, i) => path.getPointAt(i / 80));
  function distToPath(x, z) {
    let d = 1e9;
    for (const p of pathSamples) d = Math.min(d, Math.hypot(p.x - x, p.z - z));
    return d;
  }

  // ---------- trees ----------
  {
    const N = mobile ? 1100 : 2600;
    const tiers = [
      new THREE.ConeGeometry(4.2, 7, 7).translate(0, 7, 0),
      new THREE.ConeGeometry(3.3, 6, 7).translate(0, 10.5, 0),
      new THREE.ConeGeometry(2.2, 5, 7).translate(0, 14, 0),
    ];
    const trunk = new THREE.CylinderGeometry(0.5, 0.7, 5, 5).translate(0, 2.5, 0);
    const leaf = new THREE.MeshLambertMaterial({ flatShading: true });
    const bark = new THREE.MeshLambertMaterial({ color: 0x4a3226, flatShading: true });
    const meshes = tiers.map((g) => new THREE.InstancedMesh(g, leaf, N)).concat([new THREE.InstancedMesh(trunk, bark, N)]);
    const o = new THREE.Object3D(), c = new THREE.Color();
    let n = 0, tries = 0;
    while (n < N && tries < N * 30) {
      tries++;
      const x = (rand() - 0.5) * 1900, z = 520 - rand() * 1300;
      const h = H(x, z);
      if (h < WATER + 3 || h > 175 + noise(x * 0.02, z * 0.02) * 40) continue;
      const s1 = H(x + 6, z) - h, s2 = H(x, z + 6) - h;
      if (Math.hypot(s1, s2) > 4.2) continue;
      if (fbm(x * 0.006, z * 0.006) < 0.43) continue;
      if (Math.abs(x) < 140 && z > -420 && distToPath(x, z) < 14) continue;
      const s = 0.7 + rand() * 0.9;
      o.position.set(x, h - 0.5, z);
      o.scale.set(s, s * (0.85 + rand() * 0.5), s);
      o.rotation.set(0, rand() * 6.28, 0);
      o.updateMatrix();
      c.setHSL(0.27 + rand() * 0.08, 0.45 + rand() * 0.2, 0.17 + rand() * 0.1);
      for (let k = 0; k < 3; k++) { meshes[k].setMatrixAt(n, o.matrix); meshes[k].setColorAt(n, c); }
      meshes[3].setMatrixAt(n, o.matrix);
      n++;
    }
    for (const m of meshes) { m.count = n; m.castShadow = true; m.receiveShadow = true; scene.add(m); }
  }

  // ---------- grass tufts and flowers near the trail ----------
  {
    const N = mobile ? 900 : 2400;
    const blade = new THREE.ConeGeometry(0.3, 1.0, 4).translate(0, 0.5, 0);
    const inst = new THREE.InstancedMesh(blade, new THREE.MeshLambertMaterial({ flatShading: true }), N);
    const o = new THREE.Object3D(), c = new THREE.Color();
    let n = 0;
    for (let i = 0; i < N * 4 && n < N; i++) {
      const p = pathSamples[Math.floor(rand() * 60)];
      const x = p.x + (rand() - 0.5) * 140, z = p.z + (rand() - 0.5) * 140;
      const h = H(x, z);
      if (h < WATER + 2 || h > 160 || distToPath(x, z) < 8) continue;
      o.position.set(x, h - 0.2, z);
      const s = 0.6 + rand() * 1.1;
      o.scale.set(s, s * (0.7 + rand()), s);
      o.rotation.set((rand() - 0.5) * 0.4, rand() * 6, (rand() - 0.5) * 0.4);
      o.updateMatrix(); inst.setMatrixAt(n, o.matrix);
      const f = rand();
      if (f > 0.93) c.setHSL([0.0, 0.08, 0.13, 0.78][Math.floor(rand() * 4)], 0.75, 0.6);
      else c.setHSL(0.2 + rand() * 0.08, 0.5, 0.25 + rand() * 0.15);
      inst.setColorAt(n, c); n++;
    }
    inst.count = n; inst.receiveShadow = true;
    scene.add(inst);
  }

  // ---------- rocks ----------
  {
    const N = mobile ? 160 : 380;
    const inst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0x8d8088, flatShading: true }), N);
    const o = new THREE.Object3D();
    for (let i = 0; i < N; i++) {
      const x = (rand() - 0.5) * 1400, z = 450 - rand() * 1000;
      o.position.set(x, H(x, z), z);
      const s = 1.5 + rand() * rand() * 9;
      o.scale.set(s, s * (0.5 + rand() * 0.5), s * (0.7 + rand() * 0.5));
      o.rotation.set(rand(), rand() * 6, rand());
      o.updateMatrix(); inst.setMatrixAt(i, o.matrix);
    }
    inst.castShadow = true; inst.receiveShadow = true;
    scene.add(inst);
  }

  // ---------- summit beacon ----------
  const summit = new THREE.Vector3(PEAK.x, H(PEAK.x, PEAK.z + 8), PEAK.z + 8);
  const beacon = new THREE.Group();
  {
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 0.9, 900, 8, 1, true).translate(0, 450, 0),
      new THREE.MeshBasicMaterial({ color: 0x00ff9d, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(6, 0.25, 6, 48),
      new THREE.MeshBasicMaterial({ color: 0x7dffd0, transparent: true, opacity: 0.9, fog: false })
    );
    ring.rotation.x = Math.PI / 2; ring.position.y = 1.5;
    const cairn = new THREE.Mesh(new THREE.OctahedronGeometry(2.2, 0), new THREE.MeshBasicMaterial({ color: 0x00ff9d, fog: false }));
    cairn.position.y = 5;
    beacon.add(beam, ring, cairn);
    beacon.userData = { beam, ring, cairn };
    beacon.position.copy(summit);
    scene.add(beacon);
  }

  // ---------- clouds ----------
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, emissive: 0x332233, emissiveIntensity: 1 });
  const puff = new THREE.IcosahedronGeometry(1, 1);
  const clouds = [];
  function makeCloud(x, y, z, s) {
    const g = new THREE.Group();
    const n = 5 + Math.floor(rand() * 5);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(puff, cloudMat);
      const r = (1 - Math.abs(i / (n - 1) - 0.5)) * (10 + rand() * 8);
      m.position.set((i - n / 2) * 11 + (rand() - 0.5) * 6, (rand() - 0.2) * 5, (rand() - 0.5) * 12);
      m.scale.set(r * 1.3, r * 0.8, r);
      g.add(m);
    }
    g.position.set(x, y, z); g.scale.setScalar(s);
    g.userData.speed = 1.5 + rand() * 3;
    scene.add(g); clouds.push(g);
  }
  for (let i = 0; i < (mobile ? 22 : 40); i++) {
    const a = rand() * Math.PI * 2, r = 250 + rand() * 900;
    makeCloud(Math.cos(a) * r, 380 + rand() * 260, -300 + Math.sin(a) * r, 1 + rand() * 1.6);
  }
  // cloud sea below the summit
  for (let i = 0; i < (mobile ? 36 : 70); i++) {
    const a = rand() * Math.PI * 2, r = 140 + rand() * 900;
    const cx = Math.cos(a) * r, cz = -420 + Math.sin(a) * r * 0.9;
    if (distToPath(cx, cz) < 130 || Math.hypot(cx, cz + 330) < 160) continue;
    makeCloud(Math.cos(a) * r, 175 + rand() * 30, -420 + Math.sin(a) * r * 0.9, 1.2 + rand() * 1.4);
  }

  // ---------- sky ----------
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(3000, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, low: { value: new THREE.Color() },
        sunDir: { value: new THREE.Vector3() }, sunCol: { value: new THREE.Color() }, stars: { value: 0 },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
      fragmentShader: `
        uniform vec3 top, mid, low, sunCol, sunDir; uniform float stars; varying vec3 vDir;
        float h3(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
        void main(){
          vec3 d = normalize(vDir);
          float y = d.y;
          vec3 c = mix(low, mid, smoothstep(-0.02, 0.18, y));
          c = mix(c, top, smoothstep(0.15, 0.75, y));
          float s = max(dot(d, normalize(sunDir)), 0.0);
          c += sunCol * (pow(s, 6.0) * 0.35 + pow(s, 64.0) * 0.6);
          c = mix(c, vec3(1.0,0.97,0.9), smoothstep(0.9993, 0.9996, s));
          vec3 q = floor(d * 380.0);
          float st = step(0.9965, h3(q)) * smoothstep(0.05, 0.4, y) * stars;
          c += vec3(st);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
  );
  scene.add(sky);

  // ---------- lights ----------
  const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x4a3a2a, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffc48a, 3.2);
  sun.castShadow = !mobile;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -260, right: 260, top: 260, bottom: -260, near: 10, far: 1400 });
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight(0xff7aa8, 0.6);
  scene.add(rim);

  // ---------- pollen ----------
  const pollen = (() => {
    const N = mobile ? 250 : 600, arr = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { arr[i * 3] = (rand() - 0.5) * 140; arr[i * 3 + 1] = rand() * 22; arr[i * 3 + 2] = -10 - rand() * 120; }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffd9a0, size: 0.16, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    scene.add(p); return p;
  })();

  // ---------- sky keyframes ----------
  const K = [
    { t: 0.0, top: 0x3a6db4, mid: 0x9cc0de, low: 0xffd9b0, sun: 0xffd6a0, elev: 0.30, fog: 0xf2d2b4, dens: 0.0017, exp: 1.0 },
    { t: 0.35, top: 0x434f9c, mid: 0xd59392, low: 0xffc07c, sun: 0xffb070, elev: 0.17, fog: 0xf0b08c, dens: 0.0015, exp: 1.02 },
    { t: 0.7, top: 0x2a2b66, mid: 0xc0607e, low: 0xff9548, sun: 0xff8a40, elev: 0.07, fog: 0xd58276, dens: 0.0011, exp: 1.05 },
    { t: 1.0, top: 0x0f1236, mid: 0x5d3a78, low: 0xff7a38, sun: 0xff6a2a, elev: 0.015, fog: 0x7b4a6c, dens: 0.0007, exp: 1.1 },
  ];
  const cA = new THREE.Color(), cB = new THREE.Color();
  function key(t) {
    let i = 0; while (i < K.length - 2 && t > K[i + 1].t) i++;
    const a = K[i], b = K[i + 1], f = ss(a.t, b.t, t);
    const mix = (p) => cA.set(a[p]).lerp(cB.set(b[p]), f).clone();
    return { top: mix("top"), mid: mix("mid"), low: mix("low"), sun: mix("sun"), fog: mix("fog"), elev: lerp(a.elev, b.elev, f), dens: lerp(a.dens, b.dens, f), exp: lerp(a.exp, b.exp, f) };
  }

  // ---------- HUD + DOM ----------
  const root = document.documentElement;
  const hud = document.getElementById("hud"), glasses = document.getElementById("glasses");
  const altEl = document.getElementById("hud-alt"), railAlt = document.getElementById("rail-alt"), railFill = document.getElementById("rail-fill");
  const chapterEl = document.getElementById("hud-chapter"), fpsEl = document.getElementById("hud-fps"), sunEl = document.getElementById("hud-sun");
  const ladder = document.getElementById("hud-ladder"), compass = document.getElementById("hud-compass"), tagsEl = document.getElementById("hud-tags");
  const lens = document.getElementById("lens"), catalog = document.querySelector(".catalog");
  const chapters = Array.from(document.querySelectorAll("[data-chapter]"));
  {
    const dirs = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };
    let html = "";
    for (let r = 0; r < 3; r++) for (let a = 0; a < 360; a += 15) html += `<span>${dirs[a] || (a % 45 ? "|" : a)}</span>`;
    compass.innerHTML = html;
  }
  const tagDefs = [
    { label: "SUMMIT", sub: "3,240 M", pos: summit.clone().add(new THREE.Vector3(0, 14, 0)) },
    { label: "BASE CAMP", sub: "2,180 M", pos: path.getPointAt(0.55).add(new THREE.Vector3(0, 4, 0)) },
    { label: "ALPINE LAKE", sub: "1,120 M", pos: new THREE.Vector3(LAKE.x, WATER + 6, LAKE.z) },
    { label: "WEST RIDGE", sub: "2,410 M", pos: new THREE.Vector3(-430, H(-430, -250) + 10, -250) },
    { label: "EAST RIDGE", sub: "2,530 M", pos: new THREE.Vector3(420, H(420, -300) + 10, -300) },
  ];
  const tagEls = tagDefs.map((d) => {
    const el = document.createElement("div");
    el.className = "hud-tag";
    el.innerHTML = `<span>${d.label}<small>${d.sub}</small></span>`;
    tagsEl.appendChild(el); return el;
  });

  let story = 0, target = 0, gDrop = 0, gWear = 0, hudAmt = 0;
  function readScroll() {
    const y = scrollY, vh = innerHeight;
    const end = catalog.offsetTop - vh * 0.4;
    target = Math.min(1, Math.max(0, y / end));
    const lp = (y + vh * 0.5 - lens.offsetTop) / lens.offsetHeight;
    gDrop = ss(0.0, 0.42, lp);
    gWear = ss(0.48, 0.85, lp);
    hudAmt = ss(0.7, 0.95, lp) * (1 - ss(end - vh * 0.1, end + vh * 0.5, y));
    root.style.setProperty("--g-drop", gDrop.toFixed(3));
    root.style.setProperty("--g-wear", gWear.toFixed(3));
    root.style.setProperty("--hud", hudAmt.toFixed(3));
    glasses.classList.toggle("on", gDrop > 0.001 && gWear < 0.999);
    hud.classList.toggle("on", hudAmt > 0.01);
    document.body.classList.toggle("hud-on", hudAmt > 0.3);
    let name = chapters[0].dataset.chapter;
    for (const c of chapters) if (c.getBoundingClientRect().top < vh * 0.5) name = c.dataset.chapter;
    chapterEl.textContent = name;
    if (reduced) story = target;
  }
  addEventListener("scroll", readScroll, { passive: true });

  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener("pointermove", (e) => { mouse.x = e.clientX / innerWidth - 0.5; mouse.y = e.clientY / innerHeight - 0.5; }, { passive: true });

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = innerWidth / innerHeight < 0.8 ? 66 : 50;
    camera.updateProjectionMatrix();
    readScroll();
  }
  addEventListener("resize", resize);
  resize();
  story = target;

  const sunDir = new THREE.Vector3(), look = new THREE.Vector3(), tmp = new THREE.Vector3(), fwd = new THREE.Vector3();
  const clock = new THREE.Clock();
  let fpsAcc = 0, fpsN = 0;

  function frame() {
    const dt = Math.min(clock.getDelta(), 0.05), time = clock.elapsedTime;
    story += (target - story) * (reduced ? 1 : 1 - Math.exp(-dt * 4));
    const t = story;

    // camera on the trail; last 15% opens up the view over the cloud sea
    const u = Math.min(0.999, t / 0.9);
    const pos = path.getPointAt(u);
    const groundMin = eyeY(pos.x, pos.z) + 4;
    pos.y = Math.max(pos.y, groundMin);
    const ahead = path.getPointAt(Math.min(1, u + 0.06));
    look.copy(ahead); look.y += 2 + (1 - t) * 6;
    // look toward the mountain early, toward the horizon at the summit
    const vista = ss(0.48, 0.9, t);
    tmp.set(pos.x - 700, pos.y - 150, pos.z + 260);
    look.lerp(tmp, vista);
    const climb = ss(0.3, 0.9, t);
    pos.y += climb * 34 + ss(0.85, 1, t) * 20;
    const top = ss(0.72, 0.92, t);
    pos.z += climb * 90;
    pos.y += climb * 30;
    tmp.set(summit.x - 4, summit.y + 40, summit.z + 10);
    pos.lerp(tmp, top);
    mouse.sx += (mouse.x - mouse.sx) * 0.05; mouse.sy += (mouse.y - mouse.sy) * 0.05;
    camera.position.copy(pos);
    camera.position.x += Math.sin(time * 0.6) * 0.15;
    camera.position.y += Math.sin(time * 0.9) * 0.12;
    look.x += mouse.sx * 30; look.y -= mouse.sy * 18;
    camera.lookAt(look);
    camera.rotation.z += Math.sin(time * 0.4) * 0.004;

    // sky + light
    const k = key(t);
    const az = -0.95 + t * 0.35;
    sunDir.set(Math.sin(az), k.elev, -Math.cos(az)).normalize();
    const su = sky.material.uniforms;
    su.top.value.copy(k.top); su.mid.value.copy(k.mid); su.low.value.copy(k.low);
    su.sunCol.value.copy(k.sun); su.sunDir.value.copy(sunDir); su.stars.value = ss(0.75, 1, t);
    sky.position.copy(camera.position);
    fog.color.copy(k.fog); fog.density = k.dens;
    renderer.toneMappingExposure = k.exp;
    sun.color.copy(k.sun); sun.intensity = lerp(3.2, 2.4, t);
    hemi.color.copy(k.top).lerp(new THREE.Color(0xffffff), 0.4); hemi.groundColor.copy(k.fog).multiplyScalar(0.35);
    hemi.intensity = lerp(1.15, 0.75, t);
    camera.getWorldDirection(fwd);
    sun.target.position.copy(camera.position).addScaledVector(fwd, 150);
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 600);
    rim.position.copy(sun.target.position).addScaledVector(sunDir, -400).setY(300);
    rim.target = sun.target;
    cloudMat.color.copy(k.low).lerp(new THREE.Color(0xffffff), 0.55);
    cloudMat.emissive.copy(k.mid).multiplyScalar(0.35);
    water.material.color.copy(k.mid).multiplyScalar(0.35);

    for (const c of clouds) { c.position.x += c.userData.speed * dt; if (c.position.x > 1300) c.position.x = -1300; }
    pollen.position.set(camera.position.x, camera.position.y - 8, camera.position.z);
    pollen.rotation.y = Math.atan2(-fwd.x, -fwd.z);
    pollen.material.opacity = 0.8 * (1 - ss(0.4, 0.7, t));
    const bu = beacon.userData;
    bu.ring.scale.setScalar(1 + (time % 2.5) * 0.6); bu.ring.material.opacity = 0.9 * (1 - (time % 2.5) / 2.5);
    bu.cairn.rotation.y = time; bu.beam.material.opacity = 0.18 + 0.12 * Math.sin(time * 2) + hudAmt * 0.2;

    renderer.render(scene, camera);

    // HUD
    const alt = Math.round(1100 + camera.position.y * 6.2);
    if (railAlt) railAlt.textContent = alt.toLocaleString("en-US") + " M";
    if (railFill) railFill.style.height = (t * 100).toFixed(1) + "%";
    if (hudAmt > 0.01) {
      altEl.textContent = String(alt).padStart(4, "0");
      ladder.style.bottom = (t * 100).toFixed(1) + "%";
      const heading = ((Math.atan2(fwd.x, -fwd.z) * 180) / Math.PI + 360) % 360;
      compass.style.transform = `translateX(${-(heading / 15) * 40 - 24 * 40 - 20}px)`;
      const mins = Math.round(lerp(18 * 60 + 12, 19 * 60 + 26, t));
      sunEl.textContent = `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, "0")}`;
      fpsAcc += dt; fpsN++;
      if (fpsAcc > 0.5) { fpsEl.textContent = Math.min(90, Math.round(fpsN / fpsAcc)); fpsAcc = 0; fpsN = 0; }
      tagDefs.forEach((d, i) => {
        tmp.copy(d.pos).project(camera);
        const dist = camera.position.distanceTo(d.pos);
        const on = tmp.z < 1 && Math.abs(tmp.x) < 0.85 && Math.abs(tmp.y) < 0.8 && dist > 40;
        const el = tagEls[i];
        el.style.opacity = on ? 1 : 0;
        if (on) el.style.transform = `translate(${((tmp.x + 1) / 2) * innerWidth}px, ${((1 - tmp.y) / 2) * innerHeight}px)`;
      });
    }
    requestAnimationFrame(frame);
  }
  readScroll();
  requestAnimationFrame(frame);
}
