// Dicyanin Labs v2 scene. One scroll-driven walk: headset, windows gallery, volume, hands, portal, immersive space.
import * as THREE from "three";
import { GLTFLoader } from "../vendor/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "../vendor/jsm/RoomEnvironment.js";
import { MeshoptDecoder } from "../vendor/jsm/meshopt_decoder.module.js";

const qs = new URLSearchParams(location.search);
const SHOT = qs.has("shot");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const mobile = matchMedia("(max-width: 760px)").matches;
const canvas = document.getElementById("world");

let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: "high-performance" });
  if (!renderer.capabilities.isWebGL2) throw new Error("webgl2 missing");
} catch (e) {
  renderer = null;
  document.body.classList.add("no-webgl");
}
if (renderer) {
  try { init(); } catch (e) { console.error(e); document.body.classList.add("no-webgl"); }
}

function init() {
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;
  let seed = 11;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 1500);
  if (qs.has("debug")) window.__cam = camera;
  const glow = new THREE.Group(); // everything the floor reflects
  scene.add(glow);

  const U = {
    uTime: { value: 0 }, uCam: { value: new THREE.Vector3() },
    uFront: { value: 0 }, uOn: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
  };

  const NOISE = `
    float hash21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x), mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x), f.y); }
    float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<4;i++){ v+=a*vnoise(p); p*=2.03; a*=.5; } return v; }
  `;
  const VERT = `
    attribute vec3 bary;
    varying vec3 vB; varying vec3 vW; varying vec3 vN; varying vec2 vUv;
    void main(){
      vB = bary; vUv = uv;
      vec4 w = modelMatrix * vec4(position, 1.);
      vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;

  function withBary(g) {
    const t = g.index ? g.toNonIndexed() : g;
    const n = t.attributes.position.count, b = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) b[i * 3 + (i % 3)] = 1;
    t.setAttribute("bary", new THREE.BufferAttribute(b, 3));
    return t;
  }

  // ---------- architecture (scanned room mesh) ----------
  const NL = 12;
  const lights = [
    { p: [0, 2.2, -7], c: [0.4, 1.5, 0.95], always: 1 },
    { p: [0, 5, 3], c: [0.3, 0.36, 0.33], always: 1 },
    { p: [0, 3.6, -20], c: [0.3, 1.6, 0.9] },
    { p: [-5, 3, -30], c: [1.5, 2.1, 1.8] },
    { p: [5, 3, -42], c: [1.5, 2.1, 1.8] },
    { p: [-5, 3, -52], c: [1.5, 2.1, 1.8] },
    { p: [0, 6.5, -78], c: [3.2, 4.0, 3.6] },
    { p: [0, 1.2, -78], c: [0.2, 1.6, 0.9] },
    { p: [0, 3.2, -113], c: [0.6, 2.8, 1.6] },
    { p: [0, 2.7, -134.2], c: [0.7, 2.4, 1.5] },
    { p: [0, 3.6, -60], c: [0.3, 1.6, 0.9] },
    { p: [0, 3.6, -96], c: [0.3, 1.6, 0.9] },
  ];
  const uLP = lights.map((l) => new THREE.Vector3(...l.p));
  const uLC = lights.map(() => new THREE.Vector3());

  const scanFrag = `
    uniform float uTime, uFront, uOn, uFloor;
    uniform vec3 uCam; uniform vec3 uLP[NL]; uniform vec3 uLC[NL];
    uniform sampler2D uRefl; uniform vec2 uRes;
    varying vec3 vB; varying vec3 vW; varying vec3 vN;
    ${NOISE}
    void main(){
      vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
      vec3 V = uCam - vW; float dist = length(V); V /= dist;
      vec3 lit = vec3(0.);
      for(int i=0;i<NL;i++){
        vec3 L = uLP[i] - vW; float d2 = dot(L,L); L *= inversesqrt(d2);
        lit += uLC[i] * (max(dot(n,L),0.)*.85+.15) / (1. + d2*.11);
      }
      vec3 base = vec3(.034,.04,.037)*lit + vec3(.0008,.0016,.0012);
      float d = vW.z - uFront;
      float rev = smoothstep(0.,5.,d)*uOn;
      float band = exp(-abs(d)*.8)*uOn;
      vec3 fw = fwidth(vB);
      vec3 a3 = smoothstep(vec3(0.), fw*1.25, vB);
      float wire = (1.-min(min(a3.x,a3.y),a3.z)) * smoothstep(.75,.2,max(fw.x,max(fw.y,fw.z)));
      float pre = smoothstep(-16.,0.,d)*step(d,0.)*uOn;
      float flick = hash21(floor(vW.xz*1.5+vW.y)+floor(uTime*9.));
      vec3 G = vec3(0.,1.,.55);
      vec3 col = base*(.5+.5*rev);
      col += wire*G*(.05*rev*(.35+.65*exp(-dist*.05)) + band*2.6 + pre*.35*step(.55,flick));
      col += band*G*.1;
      float pr = mod(uTime*8., 52.);
      float pulse = exp(-abs(dist-pr)*1.3)*rev*(1.-pr/52.);
      col += wire*G*pulse*1.1;
      if(uFloor>.5){
        vec2 suv = gl_FragCoord.xy/uRes;
        float fr = pow(1.-max(dot(n,V),0.),2.);
        vec2 px = 1.5/uRes;
        vec3 r = texture2D(uRefl,suv).rgb*.34
          + texture2D(uRefl,suv+vec2(px.x*2.,px.y*5.)).rgb*.22 + texture2D(uRefl,suv-vec2(px.x*2.,px.y*5.)).rgb*.22
          + texture2D(uRefl,suv+vec2(-px.x*3.,px.y*11.)).rgb*.11 + texture2D(uRefl,suv+vec2(px.x*3.,-px.y*11.)).rgb*.11;
        col += r*(.14+.86*fr)*.5*(1.-wire*.5);
      }
      col *= exp(-dist*.014);
      gl_FragColor = vec4(col,1.);
    }`;
  const dummyTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  dummyTex.needsUpdate = true;
  const scanMat = (floor) => new THREE.ShaderMaterial({
    defines: { NL }, side: THREE.DoubleSide, vertexShader: VERT, fragmentShader: scanFrag,
    uniforms: { ...U, uFloor: { value: floor ? 1 : 0 }, uLP: { value: uLP }, uLC: { value: uLC }, uRefl: { value: dummyTex } },
  });

  const archParts = [], floorParts = [];
  const SEG = mobile ? 1.7 : 1.35;
  function plane(w, h) {
    const sx = Math.max(1, Math.round(w / SEG)), sy = Math.max(1, Math.round(h / SEG));
    const g = new THREE.PlaneGeometry(w, h, sx, sy), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const ix = i % (sx + 1), iy = Math.floor(i / (sx + 1));
      if (ix > 0 && ix < sx) p.setX(i, p.getX(i) + (rand() - 0.5) * (w / sx) * 0.55);
      if (iy > 0 && iy < sy) p.setY(i, p.getY(i) + (rand() - 0.5) * (h / sy) * 0.55);
    }
    return g;
  }
  const wallX = (x, z0, z1, h) => { const g = plane(Math.abs(z1 - z0), h); g.rotateY(Math.PI / 2); g.translate(x, h / 2, (z0 + z1) / 2); archParts.push(g); };
  const wallZ = (z, x0, x1, y0, y1) => { const g = plane(x1 - x0, y1 - y0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, z); archParts.push(g); };
  const slab = (y, hw, z0, z1, list) => { const g = plane(hw * 2, Math.abs(z1 - z0)); g.rotateX(-Math.PI / 2); g.translate(0, y, (z0 + z1) / 2); list.push(g); };
  const room = (z0, z1, hw, h) => { wallX(-hw, z0, z1, h); wallX(hw, z0, z1, h); slab(0, hw, z0, z1, floorParts); slab(h, hw, z0, z1, archParts); };
  const DOOR_W = 1.8, DOOR_H = 4.0;
  const partition = (z, hw, h) => { wallZ(z, -hw, -DOOR_W, 0, h); wallZ(z, DOOR_W, hw, 0, h); wallZ(z, -DOOR_W, DOOR_W, DOOR_H, h); };

  room(14, -20, 4.8, 5.8);
  wallZ(14, -4.8, 4.8, 0, 5.8);
  room(-20, -60, 8, 7);
  room(-60, -96, 9, 8);
  room(-96, -136, 6, 7.5);
  partition(-20, 8, 7); partition(-60, 9, 8); partition(-96, 9, 8);
  const PORTAL = new THREE.Vector3(0, 2.7, -136), PORTAL_R = 2.5;
  {
    const s = new THREE.Shape();
    s.moveTo(-6, 0); s.lineTo(6, 0); s.lineTo(6, 7.5); s.lineTo(-6, 7.5); s.closePath();
    const hole = new THREE.Path(); hole.absarc(PORTAL.x, PORTAL.y, PORTAL_R, 0, Math.PI * 2, true);
    s.holes.push(hole);
    const g = new THREE.ShapeGeometry(s, 40); g.translate(0, 0, PORTAL.z);
    archParts.push(g);
  }
  function merge(list) {
    let n = 0;
    const arrs = list.map((g) => { const t = g.index ? g.toNonIndexed() : g; n += t.attributes.position.count; return t.attributes.position.array; });
    const pos = new Float32Array(n * 3), bar = new Float32Array(n * 3);
    let o = 0; for (const a of arrs) { pos.set(a, o); o += a.length; }
    for (let i = 0; i < n; i++) bar[i * 3 + (i % 3)] = 1;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("bary", new THREE.BufferAttribute(bar, 3));
    g.computeVertexNormals();
    return g;
  }
  const archGeo = merge(archParts);
  const arch = new THREE.Mesh(archGeo, scanMat(false)); arch.frustumCulled = false; scene.add(arch);
  const floorMat = scanMat(true);
  const floor = new THREE.Mesh(merge(floorParts), floorMat); floor.frustumCulled = false; scene.add(floor);
  const occ = new THREE.Mesh(archGeo, new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide }));
  occ.frustumCulled = false; occ.layers.set(2); glow.add(occ);

  // door frames
  const hdr = (r, g, b) => new THREE.Color().setRGB(r, g, b);
  const stripMat = new THREE.MeshBasicMaterial({ color: hdr(0.05, 1.5, 0.8) });
  for (const z of [-20, -60, -96]) {
    const mk = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), stripMat); m.position.set(x, y, z + 0.05); glow.add(m); };
    mk(0.05, DOOR_H, -DOOR_W, DOOR_H / 2); mk(0.05, DOOR_H, DOOR_W, DOOR_H / 2); mk(DOOR_W * 2, 0.05, 0, DOOR_H);
  }

  // ---------- shared holo material ----------
  const holoFrag = `
    uniform vec3 uCam; uniform float uHi, uA;
    varying vec3 vB; varying vec3 vW; varying vec3 vN;
    void main(){
      vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
      vec3 V = normalize(uCam - vW);
      float f = pow(1.-max(dot(n,V),0.),2.2);
      vec3 fw = fwidth(vB);
      vec3 a3 = smoothstep(vec3(0.), fw*1.2, vB);
      float wire = (1.-min(min(a3.x,a3.y),a3.z)) * smoothstep(.8,.25,max(fw.x,max(fw.y,fw.z)));
      vec3 G = vec3(0.,1.,.55), W = vec3(.8,1.,.9);
      vec3 col = vec3(.004,.01,.008) + f*G*.9 + wire*G*.6;
      col = mix(col, (f*1.5 + wire*1.6 + .1)*W*1.5, uHi);
      gl_FragColor = vec4(col*uA,1.);
    }`;
  const holoMat = () => new THREE.ShaderMaterial({
    side: THREE.DoubleSide, vertexShader: VERT, fragmentShader: holoFrag,
    uniforms: { uCam: U.uCam, uHi: { value: 0 }, uA: { value: 1 } },
  });

  // ---------- headset ----------
  const HEAD = new THREE.Vector3(0, 2.0, -7);
  const headset = new THREE.Group(); headset.position.copy(HEAD); headset.scale.setScalar(2.2); glow.add(headset);
  let visorMat;
  {
    const WRAP = 1.15, R = 1 / WRAP;
    const sup = (a, n) => { const c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.pow(Math.abs(c), 2 / n), Math.sign(s) * Math.pow(Math.abs(s), 2 / n)]; };
    const vp = (r, a, depth) => {
      const [su, sv] = sup(a, 3.2), u = su * r, v = sv * r;
      let y = v * 0.5;
      if (v < 0) y += Math.exp(-Math.pow(u / 0.2, 2)) * -v * 0.5 * 0.42;
      y *= 1 - 0.2 * Math.pow(Math.abs(u), 2.5);
      const th = u * WRAP, off = (depth ? -depth : 0.1 * (1 - r * r));
      return [(R + off) * Math.sin(th), y, (R + off) * Math.cos(th) - R];
    };
    const NR = 12, NA = 84, pos = [], idx = [];
    pos.push(...vp(0, 0));
    for (let r = 1; r <= NR; r++) for (let a = 0; a < NA; a++) pos.push(...vp(r / NR, (a / NA) * Math.PI * 2));
    for (let a = 0; a < NA; a++) idx.push(0, 1 + a, 1 + ((a + 1) % NA));
    for (let r = 1; r < NR; r++) for (let a = 0; a < NA; a++) {
      const i0 = 1 + (r - 1) * NA + a, i1 = 1 + (r - 1) * NA + ((a + 1) % NA), i2 = i0 + NA, i3 = i1 + NA;
      idx.push(i0, i2, i3, i0, i3, i1);
    }
    const glassGeo = new THREE.BufferGeometry();
    glassGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    glassGeo.setIndex(idx); glassGeo.computeVertexNormals();
    visorMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: true, vertexShader: VERT,
      uniforms: { uCam: U.uCam, uTime: U.uTime, uFade: { value: 1 } },
      fragmentShader: `
        uniform vec3 uCam; uniform float uTime, uFade;
        varying vec3 vW; varying vec3 vN;
        ${NOISE}
        void main(){
          vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
          vec3 V = normalize(uCam - vW);
          float f = pow(1.-max(dot(n,V),0.),2.);
          vec3 R = reflect(-V,n);
          float st = smoothstep(.78,1.,sin(R.y*9.+R.x*4.+uTime*.35)*.5+.5)*.5;
          float st2 = smoothstep(.35,.9,vnoise(vec2(R.x*3.+uTime*.08,R.y*11.)))*.22;
          vec3 col = vec3(.002,.004,.0035) + pow(f,1.6)*vec3(.12,1.3,.75)*.8 + (st+st2)*vec3(.2,.8,.52)*(.12+f*.6);
          gl_FragColor = vec4(col, uFade*(.97+.03*f));
        }`,
    });
    headset.add(new THREE.Mesh(glassGeo, visorMat));

    const fp = [], fi = [];
    for (let k = 0; k < 3; k++) for (let a = 0; a < NA; a++) fp.push(...vp(1, (a / NA) * Math.PI * 2, [0, 0.12, 0.26][k] || 0.0001));
    for (let k = 0; k < 2; k++) for (let a = 0; a < NA; a++) {
      const i0 = k * NA + a, i1 = k * NA + ((a + 1) % NA), i2 = i0 + NA, i3 = i1 + NA;
      fi.push(i0, i2, i3, i0, i3, i1);
    }
    const frameGeo = new THREE.BufferGeometry();
    frameGeo.setAttribute("position", new THREE.Float32BufferAttribute(fp, 3));
    frameGeo.setIndex(fi); frameGeo.computeVertexNormals();
    const frameMat = holoMat();
    headset.add(new THREE.Mesh(withBary(frameGeo), frameMat));

    const bp = [], bi = [], NB = 46;
    for (let i = 0; i <= NB; i++) {
      const ph = (i / NB) * Math.PI, x = 0.8 * Math.cos(ph), z = -0.62 - 0.98 * Math.sin(ph), y = 0.02 + 0.13 * Math.sin(ph);
      const hw = 0.085 + 0.03 * Math.sin(ph);
      bp.push(x, y + hw, z, x, y - hw, z);
      if (i < NB) { const a = i * 2; bi.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    }
    const bandGeo = new THREE.BufferGeometry();
    bandGeo.setAttribute("position", new THREE.Float32BufferAttribute(bp, 3));
    bandGeo.setIndex(bi); bandGeo.computeVertexNormals();
    headset.add(new THREE.Mesh(withBary(bandGeo), frameMat));
  }
  const rings = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(new THREE.RingGeometry(1, 1.02, 128), new THREE.MeshBasicMaterial({ color: hdr(0.1, 2.2, 1.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.set(HEAD.x, 0.02, HEAD.z); glow.add(m); rings.push(m);
  }

  // ---------- gallery windows ----------
  const APPS = [
    { name: "Crayon.AR", tag: "SharePlay", img: "assets/img/apps/crayon-ar.png" },
    { name: "Vision3D", tag: "Productivity", img: "assets/img/apps/vision3d.png" },
    { name: "CyberZombies", tag: "Games", img: "assets/img/apps/cyberzombies.jpg" },
    { name: "Reality Builder 3D", tag: "Design / iPhone + Vision Pro", img: "assets/img/apps/reality-builder-3d.jpg" },
    { name: "Spatial Boxing", tag: "Fitness / Hand tracking", img: "assets/img/apps/spatial-boxing.png" },
    { name: "ShutterLab", tag: "Education / Photography", img: "assets/img/apps/shutterlab.jpg" },
    { name: "Safari House", tag: "Scene reconstruction", img: "assets/img/apps/safari-house.jpg" },
    { name: "Earth Eyes Pro", tag: "Education", img: "assets/img/apps/earth-eyes.png" },
  ];
  const winFrag = `
    uniform sampler2D map; uniform float uRev, uTime, uSeed;
    varying vec2 vUv;
    float sdRR(vec2 p, vec2 b, float r){ vec2 q = abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
    void main(){
      vec2 p = (vUv-.5)*vec2(3.,2.);
      float d = sdRR(p, vec2(1.5,1.), .2);
      float aa = fwidth(d);
      float inside = 1.-smoothstep(-aa,aa,d);
      if(inside < .01) discard;
      vec3 col = texture2D(map,vUv).rgb;
      float rim = smoothstep(-.05,0.,d);
      col += rim*vec3(.45,1.5,1.)*1.1;
      float sweep = smoothstep(.97,1.,sin((vUv.x+vUv.y)*2.4-uTime*.45+uSeed)*.5+.5);
      col += sweep*.07;
      float line = uRev*1.12 - vUv.y;
      float vis = smoothstep(0.,.015,line);
      float edge = exp(-abs(line)*46.)*step(uRev,.999)*step(.001,uRev);
      col += edge*vec3(.3,2.6,1.5);
      gl_FragColor = vec4(col, inside*max(vis*.95, edge));
    }`;
  const wins = [];
  function wrap(ctx, text, max) {
    const words = text.split(" "), out = []; let cur = "";
    for (const w of words) { const t = cur ? cur + " " + w : w; if (ctx.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t; }
    if (cur) out.push(cur); return out;
  }
  function drawWin(w) {
    const ctx = w.ctx, a = w.app, im = w.im, CW = 900, CH = 600;
    ctx.fillStyle = "#07100c"; ctx.fillRect(0, 0, CW, CH);
    const g = ctx.createLinearGradient(0, 0, CW, CH);
    g.addColorStop(0, "rgba(255,255,255,.11)"); g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, CW, CH);
    if ("fontStretch" in ctx) ctx.fontStretch = "expanded";
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    let tx = 60, ty = 300, tw = 780;
    if (a.shot) {
      if (im) {
        ctx.save(); ctx.beginPath(); ctx.roundRect(44, 44, 812, 330, 34); ctx.clip();
        const s = Math.max(812 / im.width, 330 / im.height), dw = im.width * s, dh = im.height * s;
        ctx.drawImage(im, 44 + (812 - dw) / 2, 44 + (330 - dh) / 2, dw, dh); ctx.restore();
      }
      ty = 452;
    } else {
      if (im) { ctx.save(); ctx.beginPath(); ctx.arc(196, 250, 136, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(im, 60, 114, 272, 272); ctx.restore(); }
      ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(196, 250, 137, 0, Math.PI * 2); ctx.stroke();
      tx = 384; tw = 470; ty = 222;
    }
    ctx.fillStyle = "#eef6f0"; ctx.textBaseline = "alphabetic";
    const fs = a.shot ? 58 : 60;
    ctx.font = `800 ${fs}px Archivo, "Arial Black", sans-serif`;
    const linesT = wrap(ctx, a.name.toUpperCase(), tw);
    if (!a.shot) ty -= (linesT.length - 1) * fs * 0.5;
    linesT.forEach((t, i) => ctx.fillText(t, tx, ty + i * fs * 0.98));
    ctx.fillStyle = "#00ff9d"; ctx.font = `500 23px "JetBrains Mono", monospace`;
    if ("fontStretch" in ctx) ctx.fontStretch = "normal";
    if ("letterSpacing" in ctx) ctx.letterSpacing = "4px";
    ctx.fillText(a.tag.toUpperCase(), tx + 2, ty + (linesT.length - 1) * fs * 0.98 + 46);
    ctx.fillStyle = "rgba(238,246,240,.45)";
    ctx.fillText(String(w.i + 1).padStart(2, "0"), 60, 548);
    const s2 = a.shot ? "TESTFLIGHT" : "APP STORE"; ctx.fillText(s2, CW - 60 - ctx.measureText(s2).width, 548);
    w.tex.needsUpdate = true;
  }
  APPS.forEach((app, i) => {
    const side = i % 2 ? 1 : -1;
    const cv = document.createElement("canvas"); cv.width = 900; cv.height = 600;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mat = new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: false, vertexShader: VERT, fragmentShader: winFrag,
      uniforms: { map: { value: tex }, uRev: { value: 0 }, uTime: U.uTime, uSeed: { value: i * 1.7 } },
    });
    const grp = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3, 2), mat); grp.add(mesh);
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.045), new THREE.MeshBasicMaterial({ color: hdr(1.3, 1.5, 1.4), transparent: true, opacity: 0, depthWrite: false }));
    bar.position.y = -1.14; grp.add(bar);
    const base = new THREE.Vector3(side * (3.5 + (i % 3) * 0.75), 2.15 + ((i * 7) % 3) * 0.42, -27 - i * 3.75);
    grp.position.copy(base); grp.rotation.y = -side * 0.62;
    glow.add(grp);
    const w = { i, app, grp, mat, bar, base, ctx: cv.getContext("2d"), tex, im: null, side };
    wins.push(w); drawWin(w);
    const im = new Image(); im.onload = () => { w.im = im; drawWin(w); }; im.src = app.img;
  });
  if (document.fonts && document.fonts.ready) {
    Promise.all([document.fonts.load('800 60px "Archivo"'), document.fonts.load('500 23px "JetBrains Mono"')])
      .catch(() => {}).then(() => document.fonts.ready).then(() => wins.forEach(drawWin));
  }

  // ---------- volume: exploded assembly ----------
  const VOL = new THREE.Vector3(0, 0, -78);
  const TS = 2.6, TOP = 0.742 * TS, PS = 0.5, KP = 4.5; // table scale, table top, part scale, prop scale
  const parts = [];
  const PART_NAMES = ["BASE FLANGE", "BEARING RING", "ROTOR DISK", "MAIN SHAFT", "COMPRESSOR", "CASING", "LOCK RING", "NOSE CONE"];
  {
    const add = (geo, yc, ye, spin, extra) => {
      const mat = holoMat(), g = new THREE.Group();
      g.add(new THREE.Mesh(withBary(geo), mat));
      if (extra) extra(g, mat);
      g.position.set(VOL.x, yc, VOL.z); glow.add(g);
      parts.push({ g, mat, yc, ye, spin });
    };
    const torus = (R, r) => { const t = new THREE.TorusGeometry(R, r, 10, 56); t.rotateX(Math.PI / 2); return t; };
    add(new THREE.CylinderGeometry(1.15, 1.28, 0.18, 40), 1.0, 1.0, 0.08);
    add(torus(0.96, 0.09), 1.2, 1.75, -0.25);
    add(new THREE.CylinderGeometry(0.5, 0.5, 0.14, 28), 1.42, 2.5, 0.6, (g, mat) => {
      const blade = withBary(new THREE.BoxGeometry(0.52, 0.025, 0.2));
      for (let k = 0; k < 14; k++) {
        const m = new THREE.Mesh(blade, mat), a = (k / 14) * Math.PI * 2;
        m.position.set(Math.cos(a) * 0.74, 0, Math.sin(a) * 0.74); m.rotation.set(0.5, -a, 0, "YXZ"); g.add(m);
      }
    });
    add(new THREE.CylinderGeometry(0.1, 0.1, 1.5, 14, 4), 2.0, 3.55, 0.9);
    add(new THREE.CylinderGeometry(0.28, 0.82, 0.72, 36, 3, true), 1.9, 4.65, -0.4);
    add(new THREE.CylinderGeometry(0.92, 0.92, 0.5, 44, 2, true), 1.8, 5.45, 0.2);
    add(torus(0.62, 0.06), 2.3, 6.05, -0.7);
    add(new THREE.ConeGeometry(0.36, 0.62, 28, 3), 2.6, 6.65, 1.1);

    const plinth = new THREE.Mesh(withBary(new THREE.CylinderGeometry(1.75, 1.95, 0.5, 6, 1)), holoMat());
    plinth.visible = false;

    const hx = 1.7, y0 = 0.62, y1 = 7.25, L = 0.42, v = [];
    for (const sx of [-1, 1]) for (const sy of [0, 1]) for (const sz of [-1, 1]) {
      const x = sx * hx, y = sy ? y1 : y0, z = sz * hx;
      v.push(x, y, z, x - sx * L, y, z, x, y, z, x, y + (sy ? -L : L), z, x, y, z, x, y, z - sz * L);
    }
    const bg = new THREE.BufferGeometry(); bg.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    const bounds = new THREE.LineSegments(bg, new THREE.LineBasicMaterial({ color: hdr(0.9, 1.5, 1.2) }));
    bounds.position.set(VOL.x, TOP - 0.62 * 0.45, VOL.z); bounds.scale.set(1, 0.45, 2.55); glow.add(bounds);
  }

  // ---------- hands ----------
  const HANDS_Z = -113;
  const FING = [
    { b: [0.3, 0.95, 0], l: [0.44, 0.27, 0.22], s: 0.1 },
    { b: [0.09, 1.0, 0], l: [0.48, 0.31, 0.24], s: 0.03 },
    { b: [-0.12, 0.96, 0], l: [0.44, 0.29, 0.23], s: -0.04 },
    { b: [-0.31, 0.86, 0], l: [0.34, 0.21, 0.19], s: -0.12 },
  ];
  const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [0, 9], [0, 13], [0, 17], [5, 9], [9, 13], [13, 17]];
  for (let f = 0; f < 4; f++) { const b = 5 + f * 4; BONES.push([b, b + 1], [b + 1, b + 2], [b + 2, b + 3]); }
  const NJ = 21, NB = BONES.length;
  function handJoints(out, curl, pinch) {
    out[0].set(0, 0, 0);
    for (let f = 0; f < 4; f++) {
      const F = FING[f], base = 5 + f * 4, c = curl * (0.22 + f * 0.07) + (f === 0 ? pinch * 0.62 : pinch * 0.1 * f);
      let x = F.b[0], y = F.b[1], z = F.b[2], ang = 0;
      out[base].set(x, y, z);
      for (let s = 0; s < 3; s++) {
        ang += c; const L = F.l[s];
        x += Math.sin(F.s) * L * Math.cos(ang); y += Math.cos(F.s) * L * Math.cos(ang); z += L * Math.sin(ang);
        out[base + s + 1].set(x, y, z);
      }
    }
    const T0 = [0.34, 0.28, 0.06], open = [[0.62, 0.5, 0.14], [0.8, 0.7, 0.2], [0.92, 0.9, 0.24]], tip = out[8];
    out[1].set(T0[0], T0[1], T0[2]);
    for (let s = 0; s < 3; s++) {
      const w = (s + 1) / 3, bulge = Math.sin(w * Math.PI);
      const px = T0[0] + (tip.x - T0[0]) * w + 0.1 * bulge, py = T0[1] + (tip.y - T0[1]) * w - 0.04 * bulge, pz = T0[2] + (tip.z - T0[2]) * w + 0.12 * bulge;
      out[2 + s].set(lerp(open[s][0], px, pinch), lerp(open[s][1], py, pinch), lerp(open[s][2], pz, pinch));
    }
  }
  // solid hand rig: joint spheres, finger capsules, palm ellipsoids, dissolving forearm
  const SKIN_VERT = `
    varying vec3 vW; varying vec3 vN;
    void main(){
      mat4 m = modelMatrix * instanceMatrix;
      vec4 w = m * vec4(position, 1.);
      vW = w.xyz; vN = normalize(mat3(m) * normal);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;
  const SKIN_FRAG = `
    uniform vec3 uCam, uKey, uWrist, uArm; uniform float uA, uTime, uGlow;
    varying vec3 vW; varying vec3 vN;
    ${NOISE}
    void main(){
      vec3 n = normalize(vN); vec3 V = normalize(uCam - vW);
      if(dot(n,V) < 0.) n = -n;
      float arm = dot(vW - uWrist, uArm);
      float fade = smoothstep(.9, .2, arm);
      float h = hash21(floor(vW.xy*42.) + floor(vW.z*42.)*7.1);
      if(arm > 0. && h > fade) discard;
      vec3 L = uKey - vW; float d2 = dot(L,L); L *= inversesqrt(d2);
      float ndl = dot(n, L);
      vec3 skin = vec3(.66,.45,.36);
      float wrap = max((ndl + .5) / 1.5, 0.);
      vec3 col = skin * wrap * (.32 + 1.6 / (1. + d2 * .15));
      col += vec3(.75,.18,.1) * pow(1. - abs(ndl), 4.) * .22;
      vec3 Hh = normalize(L + V); col += pow(max(dot(n, Hh), 0.), 36.) * .18;
      col += skin * .05;
      float fr = pow(1. - max(dot(n, V), 0.), 3.);
      col += fr * vec3(.15, 1.3, .75) * (.45 + uGlow);
      float edge = arm > 0. ? smoothstep(.1, 0., abs(h - fade)) * step(.03, fade) : 0.;
      col += edge * vec3(.3, 2.6, 1.5);
      gl_FragColor = vec4(col * uA, 1.);
    }`;
  const SPH_GEO = new THREE.SphereGeometry(1, 18, 12), CYL_GEO = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true);
  const JR = [0.17, 0.11, 0.092, 0.08, 0.068];
  for (let f = 0; f < 4; f++) { const k = f === 3 ? 0.84 : f === 2 ? 0.96 : 1; JR.push(0.088 * k, 0.078 * k, 0.07 * k, 0.062 * k); }
  const FBONES = [[0, 1], [1, 2], [2, 3], [3, 4]];
  for (let f = 0; f < 4; f++) { const b = 5 + f * 4; FBONES.push([b, b + 1], [b + 1, b + 2], [b + 2, b + 3]); }
  const PALM = [
    { p: [0, 0.52, 0.0], s: [0.4, 0.5, 0.12] },
    { p: [0, 0.04, 0], s: [0.27, 0.17, 0.14] },
    { p: [0.22, 0.3, 0.05], s: [0.15, 0.24, 0.13] },
    { p: [-0.21, 0.5, 0.0], s: [0.13, 0.4, 0.11] },
  ];
  const _lj = Array.from({ length: 21 }, () => new THREE.Vector3());
  const _hm = new THREE.Matrix4(), _hq = new THREE.Quaternion(), _hs = new THREE.Vector3(), _hv = new THREE.Vector3(), _hv2 = new THREE.Vector3(), _hu = new THREE.Vector3(0, 1, 0);
  function makeHand(key) {
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, vertexShader: SKIN_VERT, fragmentShader: SKIN_FRAG,
      uniforms: { uCam: U.uCam, uTime: U.uTime, uKey: { value: key }, uWrist: { value: new THREE.Vector3() }, uArm: { value: new THREE.Vector3() }, uA: { value: 1 }, uGlow: { value: 0 } },
    });
    const sph = new THREE.InstancedMesh(SPH_GEO, mat, 21 + PALM.length), cyl = new THREE.InstancedMesh(CYL_GEO, mat, FBONES.length + 1);
    sph.frustumCulled = cyl.frustumCulled = false; glow.add(sph, cyl);
    return { sph, cyl, mat, J: Array.from({ length: 21 }, () => new THREE.Vector3()), M: new THREE.Matrix4(), s: 1, set vis(v) { sph.visible = cyl.visible = v; } };
  }
  // M: world matrix of the hand (scale s, may mirror). Fills h.J with world joints and writes instances.
  function poseHand(h, curl, pinch) {
    handJoints(_lj, curl, pinch);
    const M = h.M, s = h.s;
    for (let j = 0; j < 21; j++) {
      h.J[j].copy(_lj[j]).applyMatrix4(M);
      _hm.compose(h.J[j], _hq.identity(), _hs.setScalar(JR[j] * s)); h.sph.setMatrixAt(j, _hm);
    }
    PALM.forEach((pp, i) => {
      _hm.makeScale(pp.s[0], pp.s[1], pp.s[2]); _hm.setPosition(pp.p[0], pp.p[1], pp.p[2]);
      _hm.premultiply(M); h.sph.setMatrixAt(21 + i, _hm);
    });
    FBONES.forEach(([a, b], i) => {
      const A = h.J[a], B = h.J[b]; _hv.subVectors(B, A); const len = _hv.length();
      _hq.setFromUnitVectors(_hu, _hv.divideScalar(Math.max(len, 1e-5)));
      const r = (JR[a] + JR[b]) * 0.5 * s * 0.97;
      _hm.compose(_hv2.addVectors(A, B).multiplyScalar(0.5), _hq, _hs.set(r, len, r)); h.cyl.setMatrixAt(i, _hm);
    });
    const A = h.J[0]; _hv.set(0, -2.6, 0).applyMatrix4(M); const B = _hv;
    _hv2.subVectors(B, A); const len = _hv2.length(); _hv2.divideScalar(Math.max(len, 1e-5));
    h.mat.uniforms.uWrist.value.copy(A); h.mat.uniforms.uArm.value.copy(_hv2).divideScalar(len);
    _hq.setFromUnitVectors(_hu, _hv2);
    _hm.compose(_hv.addVectors(A, B).multiplyScalar(0.5), _hq, _hs.set(0.24 * s, len, 0.24 * s)); h.cyl.setMatrixAt(FBONES.length, _hm);
    h.sph.instanceMatrix.needsUpdate = true; h.cyl.instanceMatrix.needsUpdate = true;
  }
  const handDefs = [
    { pos: new THREE.Vector3(2.5, 1.0, HANDS_Z), rot: new THREE.Euler(0.08, -0.75, -0.12), mx: 1, phase: 0 },
    { pos: new THREE.Vector3(-2.5, 1.0, HANDS_Z - 1.5), rot: new THREE.Euler(0.08, 0.75, 0.12), mx: -1, phase: 2.1 },
  ];
  const handJ = [0, 1].map(() => Array.from({ length: NJ }, () => new THREE.Vector3()));
  const handKey = new THREE.Vector3(0, 4.2, HANDS_Z + 3);
  const rigs = [makeHand(handKey), makeHand(handKey)];
  // fingertip light trails
  const TRAIL_N = 40;
  const trails = rigs.map(() => {
    const g = new THREE.BufferGeometry(), arr = new Float32Array(TRAIL_N * 3), al = new Float32Array(TRAIL_N);
    for (let i = 0; i < TRAIL_N; i++) al[i] = 1 - i / (TRAIL_N - 1);
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3)); g.setAttribute("a", new THREE.BufferAttribute(al, 1));
    const m = new THREE.Line(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uA: { value: 0 } },
      vertexShader: `attribute float a; varying float vA; void main(){ vA = a; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float uA; varying float vA; void main(){ gl_FragColor = vec4(vec3(.35,2.4,1.4)*vA*vA, vA*uA); }`,
    }));
    m.frustumCulled = false; glow.add(m); return { m, arr, init: false };
  });
  const pinchPts = [new THREE.Vector3(), new THREE.Vector3()], pinchAmt = [0, 0];
  const cube = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.9, 0.9, 0.9)), new THREE.LineBasicMaterial({ color: hdr(1.2, 2.4, 1.8) }));
  const cubeHome = new THREE.Vector3(0, 3.9, HANDS_Z - 0.6); cube.position.copy(cubeHome); glow.add(cube);
  const cubeCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), new THREE.MeshBasicMaterial({ color: hdr(0.6, 2.4, 1.5) })); cube.add(cubeCore);
  const rayGeo = new THREE.BufferGeometry(); rayGeo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(12), 3));
  const rayMat = new THREE.LineBasicMaterial({ color: hdr(0.4, 2.0, 1.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const rays = new THREE.LineSegments(rayGeo, rayMat); rays.frustumCulled = false; glow.add(rays);
  const pinchRings = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color: hdr(0.6, 2.6, 1.6), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    glow.add(m); return m;
  });

  // ---------- volume: table, RealityHD props, hand assembly sim ----------
  const tableGrp = new THREE.Group(); tableGrp.position.set(VOL.x, 0, VOL.z); tableGrp.scale.y = 0.0001; glow.add(tableGrp);
  const keyLight = new THREE.PointLight(0xe4fff2, 18, 0, 2); keyLight.position.set(1.6, TOP + 3.2, VOL.z + 0.8);
  const rimLight = new THREE.PointLight(0x2bff9c, 10, 0, 2); rimLight.position.set(-2.4, TOP + 1.2, VOL.z - 1.5);
  const fillLight = new THREE.AmbientLight(0x9fffd8, 0.12);
  glow.add(keyLight, rimLight, fillLight);
  {
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.28;
    pm.dispose();
  }
  const PROPS = [
    { id: "conference-table", s: TS, p: [0, 0, 0], ry: Math.PI / 2 },
    { id: "coffee-mug", s: KP, p: [0.95, TOP, -3.5], ry: 2.2 },
    { id: "scalpel", s: KP, p: [-0.85, TOP, -3.55], ry: 1.95 },
    { id: "hemostat", s: KP, p: [-0.1, TOP, -3.6], ry: 1.2 },
    { id: "tissue-forceps", s: KP, p: [-0.7, TOP, 3.55], ry: 1.35 },
  ];
  const propsReady = new Promise((res) => setTimeout(res, 600));
  propsReady.then(() => {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    PROPS.forEach((pr) => loader.load(`assets/models/${pr.id}.glb`, (gl) => {
      const o = gl.scene; o.scale.setScalar(pr.s); o.position.set(...pr.p); o.rotation.y = pr.ry;
      o.traverse((c) => { if (c.isMesh) { c.frustumCulled = false; if (c.material) c.material.envMapIntensity = 1; } });
      tableGrp.add(o);
    }, undefined, () => {}));
  });

  // turbine parts: scattered on the table, picked up and stacked by the hand
  const PHALF = [0.09, 0.09, 0.07, 0.75, 0.36, 0.25, 0.06, 0.31];
  const PGRIP = [[0, 0.09], [-0.96, 0.09], [-0.95, 0.06], [0, 0.75], [-0.3, 0.36], [-0.92, 0.25], [-0.62, 0.06], [0, 0.31]];
  const PSCAT = [[0, 0], [-0.75, 1.55], [0.78, 1.75], [-0.6, -1.4], [0.8, -1.45], [-0.75, -2.55], [0.62, -2.65], [0.15, 2.75]];
  const partStack = (i, out) => out.set(VOL.x, TOP + (parts[i].yc - 0.91) * PS, VOL.z);
  const partScat = (i, out) => i === 3 ? out.set(PSCAT[i][0], TOP + 0.1 * PS, VOL.z + PSCAT[i][1]) : out.set(PSCAT[i][0], TOP + PHALF[i] * PS, VOL.z + PSCAT[i][1]);
  const gripOff = (i, upright, out) => i === 3 ? out.set(0, lerp(0.1, 0.75, upright) * PS, 0) : out.set(PGRIP[i][0] * PS, PGRIP[i][1] * PS, 0);
  const volKey = keyLight.position;
  const vh = makeHand(volKey); vh.s = 0.45;
  const VH_REST = new THREE.Vector3(-1.25, TOP + 1.15, VOL.z + 0.6);
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _P = new THREE.Vector3(), _SH = new THREE.Vector3();
  const _f = new THREE.Vector3(), _n = new THREE.Vector3(), _x = new THREE.Vector3(), _lp = new THREE.Vector3();
  const _g = new THREE.Vector3();
  function gripAt(i, stacked, out) { (stacked ? partStack : partScat)(i, out); return out.add(gripOff(i, stacked ? 1 : 0, _g)); }
  // deterministic in scroll: returns hand target, pinch, curl; places parts
  let lastPlaced = -1;
  function assembly(ex) {
    const n = parts.length - 1, seg = Math.min(n - 1e-4, Math.max(0, ex * n)), k = Math.floor(seg), f = ex <= 0 ? 0 : seg - k, i = k + 1;
    for (let j = 1; j < parts.length; j++) {
      if (j === i) continue;
      const placed = j < i || (ex >= 1);
      (placed ? partStack : partScat)(j, parts[j].g.position);
      parts[j].g.rotation.z = j === 3 && !placed ? Math.PI / 2 : 0;
    }
    partStack(0, parts[0].g.position);
    let pinch = 0, curl = 0.28;
    if (ex <= 0) { _P.copy(VH_REST); partScat(i, parts[i].g.position); parts[i].g.rotation.z = i === 3 ? Math.PI / 2 : 0; return { pinch, curl, i, f: 0 }; }
    if (i > 1) gripAt(i - 1, true, _a).y += 0.55; else _a.copy(VH_REST);
    gripAt(i, false, _b); gripAt(i, true, _c);
    const mv = ss(0, 0.2, f), dn = ss(0.16, 0.28, f), carry = ss(0.4, 0.8, f), up = ss(0.9, 1, f);
    if (f < 0.38) { _P.copy(_a).lerp(_lp.copy(_b).setY(_b.y + 0.5), mv); _P.y -= 0.5 * dn; }
    else if (f < 0.86) { _P.copy(_b).lerp(_c, carry); _P.y += Math.sin(carry * Math.PI) * (0.75 + PHALF[i] * PS); }
    else { _P.copy(_c); _P.y += 0.55 * up; }
    pinch = ss(0.28, 0.38, f) - ss(0.84, 0.92, f);
    curl = 0.28 + 0.2 * pinch;
    const held = f >= 0.38 && f < 0.86, upright = i === 3 ? (held ? carry : f >= 0.86 ? 1 : 0) : 1;
    if (held) { parts[i].g.position.copy(_P).sub(gripOff(i, upright, _lp)); parts[i].g.rotation.z = i === 3 ? (1 - upright) * Math.PI / 2 : 0; }
    else if (f >= 0.86) { partStack(i, parts[i].g.position); parts[i].g.rotation.z = 0; }
    else { partScat(i, parts[i].g.position); parts[i].g.rotation.z = i === 3 ? Math.PI / 2 : 0; }
    return { pinch, curl, i, f };
  }
  function aimHand(h, P, pinch, curl) {
    _SH.set(-3.4, TOP + 2.6, VOL.z + (P.z - VOL.z) * 0.35);
    _f.subVectors(P, _SH).normalize(); _f.y -= 0.55; _f.normalize();
    _n.set(0, -1, 0).addScaledVector(_f, _f.y); _n.normalize();
    _x.crossVectors(_f, _n).normalize();
    h.M.makeBasis(_x, _f, _n).scale(_hs.setScalar(h.s));
    handJoints(_lj, curl, pinch);
    _lp.addVectors(_lj[4], _lj[8]).multiplyScalar(0.5).applyMatrix4(h.M);
    h.M.setPosition(P.x - _lp.x, P.y - _lp.y, P.z - _lp.z);
    poseHand(h, curl, pinch);
  }

  // hex nuts with simple rigid-sphere physics on the table
  const NUTS = 12, NUT_R = 0.05;
  const nutMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 0.55, 6), new THREE.MeshStandardMaterial({ color: 0xb9c2c0, metalness: 0.95, roughness: 0.32 }), NUTS);
  nutMesh.frustumCulled = false; glow.add(nutMesh);
  const nuts = Array.from({ length: NUTS }, (_, k) => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), ry: 0, rx: 0, w: 0, k }));
  function resetNuts() {
    nuts.forEach((nt) => {
      const a = (nt.k / NUTS) * Math.PI * 2 + 0.3, r = 0.82 + (nt.k % 3) * 0.07;
      nt.p.set(VOL.x + Math.cos(a) * r * 0.9, TOP + NUT_R * 0.55, VOL.z + Math.sin(a) * r); nt.v.set(0, 0, 0); nt.ry = a * 3; nt.rx = 0; nt.w = 0;
    });
  }
  resetNuts();
  const tipIdx = [4, 8, 12, 16, 20], prevTips = tipIdx.map(() => new THREE.Vector3()), tipVel = new THREE.Vector3();
  function stepNuts(dt, run, kick) {
    const g = 14, sub = 2, h = dt / sub;
    for (let s = 0; s < sub; s++) for (const nt of nuts) {
      nt.v.y -= g * h; nt.p.addScaledVector(nt.v, h);
      const onTable = Math.abs(nt.p.x - VOL.x) < 1.56 && Math.abs(nt.p.z - VOL.z) < 4.16;
      const floorY = (onTable ? TOP : 0) + NUT_R * 0.55;
      if (nt.p.y < floorY && (onTable ? nt.p.y > TOP - 0.15 : true)) {
        nt.p.y = floorY; if (nt.v.y < 0) nt.v.y *= -0.32;
        nt.v.x *= 0.9; nt.v.z *= 0.9; nt.rx *= 0.8; nt.w *= 0.92;
        if (run > 0 && Math.hypot(nt.p.x - VOL.x, nt.p.z - VOL.z) < 1.1) { nt.v.x += (Math.random() - 0.5) * run * 0.5; nt.v.z += (Math.random() - 0.5) * run * 0.5; if (Math.random() < run * 0.02) nt.v.y += 0.6; }
      } else { nt.rx += nt.w * h; }
      // keep out of the turbine stack footprint
      const dx = nt.p.x - VOL.x, dz = nt.p.z - VOL.z, dr = Math.hypot(dx, dz), minR = 0.66;
      if (dr < minR && nt.p.y < TOP + 0.2) { nt.p.x = VOL.x + (dx / (dr || 1)) * minR; nt.p.z = VOL.z + (dz / (dr || 1)) * minR; nt.v.x += (dx / (dr || 1)) * 0.3; nt.v.z += (dz / (dr || 1)) * 0.3; }
    }
    if (kick) nuts.forEach((nt) => {
      const d = Math.hypot(nt.p.x - kick.x, nt.p.z - kick.z);
      if (d < 1.3) { const k = 1 - d / 1.3; nt.v.y += 1.6 * k; nt.v.x += ((nt.p.x - kick.x) / (d || 1)) * 1.1 * k; nt.v.z += ((nt.p.z - kick.z) / (d || 1)) * 1.1 * k; nt.w = 14 * k; }
    });
    // fingertips push nuts
    tipIdx.forEach((ti, q) => {
      const T = vh.J[ti];
      tipVel.subVectors(T, prevTips[q]).divideScalar(Math.max(dt, 1e-3)); prevTips[q].copy(T);
      for (const nt of nuts) {
        _a.subVectors(nt.p, T); const d = _a.length(), m = NUT_R + 0.04;
        if (d < m && d > 1e-5) { nt.p.addScaledVector(_a, (m - d) / d); nt.v.addScaledVector(_a.normalize(), 1.2).addScaledVector(tipVel, 0.5); nt.w = 9; }
      }
    });
    for (let a = 0; a < NUTS; a++) for (let b = a + 1; b < NUTS; b++) {
      _a.subVectors(nuts[a].p, nuts[b].p); const d = _a.length(), m = NUT_R * 2;
      if (d < m && d > 1e-5) { _a.multiplyScalar((m - d) / d * 0.5); nuts[a].p.add(_a); nuts[b].p.sub(_a); }
    }
    nuts.forEach((nt, k) => {
      nt.ry += nt.w * dt * 0.4;
      _hm.compose(nt.p, _hq.setFromEuler(new THREE.Euler(nt.rx, nt.ry, 0)), _hs.set(NUT_R, NUT_R, NUT_R));
      nutMesh.setMatrixAt(k, _hm);
    });
    nutMesh.instanceMatrix.needsUpdate = true;
  }

  // steam over the mug
  const STEAM = 60;
  const steam = (() => {
    const g = new THREE.BufferGeometry(), arr = new Float32Array(STEAM * 3);
    for (let i = 0; i < STEAM; i++) { arr[i * 3] = rand(); arr[i * 3 + 1] = rand(); arr[i * 3 + 2] = rand(); }
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: U.uTime, uO: { value: new THREE.Vector3(VOL.x + 0.95, TOP + 0.4, VOL.z - 3.5) }, uA: { value: 0 }, uPx: { value: 1 } },
      vertexShader: `
        uniform float uTime, uPx; uniform vec3 uO; varying float vA;
        void main(){
          float k = fract(position.y + uTime*.12);
          vec3 p = uO + vec3((position.x-.5)*.16 + sin(uTime*1.3+position.z*9.+k*5.)*.07*k, k*1.1, (position.z-.5)*.16 + cos(uTime*1.1+position.x*7.)*.06*k);
          vec4 mv = viewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv;
          gl_PointSize = clamp(uPx*(16.+46.*k)/-mv.z, 1., 28.); vA = sin(k*3.1416)*.35;
        }`,
      fragmentShader: `uniform float uA; varying float vA; void main(){ float r = length(gl_PointCoord-.5); if(r>.5) discard; gl_FragColor = vec4(vec3(.55,1.,.8), smoothstep(.5,0.,r)*vA*uA*.22); }`,
    }));
    m.frustumCulled = false; glow.add(m); return m;
  })();

  // ---------- hands room lab: RealityHD engine test, exploded sedan, relay satellite ----------
  const lab = new THREE.Group(); lab.visible = false; glow.add(lab);
  const labKey = new THREE.PointLight(0xe8fff4, 0, 0, 2); labKey.position.set(0.5, 6.2, -112);
  const flameLight = new THREE.PointLight(0xff8a3a, 0, 0, 2); flameLight.position.set(-0.9, 1.0, -117);
  const labRim = new THREE.PointLight(0x2bff9c, 0, 0, 2); labRim.position.set(1.5, 2.5, -106);
  lab.add(labKey, flameLight, labRim);
  const engine = new THREE.Group(); engine.position.set(-0.9, 2.06, -117); lab.add(engine);
  const carRig = new THREE.Group(); carRig.position.set(-3.5, 0.12, -112); lab.add(carRig);
  const sat = new THREE.Group(); sat.position.set(0.8, 5.4, -122); lab.add(sat);
  const carParts = [];
  {
    // turntable + engine gantry in the holo style
    const tt = new THREE.Mesh(withBary(new THREE.CylinderGeometry(2.45, 2.55, 0.12, 64, 1)), holoMat()); tt.position.y = -0.06; carRig.add(tt);
    const gm = holoMat();
    for (const sx of [-1, 1]) { const p = new THREE.Mesh(withBary(new THREE.BoxGeometry(0.14, 5.2, 0.14)), gm); p.position.set(-0.9 + sx * 1.25, 2.6, -117); lab.add(p); }
    const beam = new THREE.Mesh(withBary(new THREE.BoxGeometry(2.64, 0.16, 0.16)), gm); beam.position.set(-0.9, 5.2, -117); lab.add(beam);
    const mount = new THREE.Mesh(withBary(new THREE.CylinderGeometry(0.5, 0.6, 0.5, 24)), gm); mount.position.set(-0.9, 4.95, -117); lab.add(mount);
  }
  setTimeout(() => {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const fix = (o) => o.traverse((c) => { if (c.isMesh) c.frustumCulled = false; });
    loader.load("assets/models/engine-liquid-small.glb", (gl) => { fix(gl.scene); gl.scene.scale.setScalar(1.4); engine.add(gl.scene); }, undefined, () => {});
    loader.load("assets/models/lunar-relay-satellite.glb", (gl) => { fix(gl.scene); gl.scene.scale.setScalar(0.72); gl.scene.position.y = -0.8; sat.add(gl.scene); }, undefined, () => {});
    loader.load("assets/models/sedan-car.glb", (gl) => {
      fix(gl.scene); const car = gl.scene; car.scale.setScalar(0.9); carRig.add(car);
      const c = new THREE.Vector3(0, 0.65, 0), bb = new THREE.Box3();
      car.traverse((m) => {
        if (!m.isMesh) return;
        bb.setFromBufferAttribute(m.geometry.attributes.position); const ctr = bb.getCenter(new THREE.Vector3());
        const dir = ctr.clone().sub(c); dir.y = Math.max(dir.y, 0) + 0.25; dir.normalize();
        const k = carParts.length;
        carParts.push({ m, dir, lift: 0.15 + (k % 4) * 0.15, spin: (k % 2 ? 1 : -1) * 0.35 });
      });
    }, undefined, () => {});
  }, 900);

  // rocket plume: layered additive cones with scrolling noise and shock diamonds
  const plumeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: U.uTime, uT: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      uniform float uTime, uT; varying vec2 vUv;
      ${NOISE}
      void main(){
        float y = 1. - vUv.y;                        // 0 at nozzle, 1 at tail
        float len = mix(.25, 1., uT);
        if(y > len) discard;
        float yy = y / len;
        float n = fbm(vec2(vUv.x*6.28*1.5, y*7. - uTime*9.));
        float core = pow(1. - yy, 1.6);
        float diamonds = pow(max(sin(yy*28. - uTime*2.)*.5+.5, 0.), 6.) * (1. - yy) * .9;
        vec3 hot = vec3(.75,.85,1.6), mid = vec3(2.2,1.,.35), tail = vec3(.9,.25,.06);
        vec3 col = mix(hot, mid, smoothstep(.0,.35,yy)); col = mix(col, tail, smoothstep(.35,1.,yy));
        float a = (core*.9 + diamonds) * (.55 + .7*n) * uT * smoothstep(1.,.75,yy);
        gl_FragColor = vec4(col*a*.75, a);
      }`,
  });
  const plume = new THREE.Group(); plume.position.set(-0.9, 2.06, -117); lab.add(plume);
  for (const [r, l] of [[0.16, 1.8], [0.26, 2.6], [0.36, 3.1]]) {
    const g = new THREE.CylinderGeometry(r * 1.6, r, l, 40, 24, true); g.translate(0, -l / 2, 0);
    plume.add(new THREE.Mesh(g, plumeMat));
  }
  const SPARKS = 500;
  const sparks = (() => {
    const g = new THREE.BufferGeometry(), arr = new Float32Array(SPARKS * 3);
    for (let i = 0; i < SPARKS; i++) { arr[i * 3] = rand(); arr[i * 3 + 1] = rand(); arr[i * 3 + 2] = rand(); }
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: U.uTime, uT: { value: 0 }, uO: { value: new THREE.Vector3(-0.9, 0.02, -117) }, uPx: { value: 1 } },
      vertexShader: `
        uniform float uTime, uT, uPx; uniform vec3 uO; varying float vA;
        void main(){
          float k = fract(position.x + uTime*(.6 + position.z*.5));
          float a = position.y*6.2832, sp = (.6 + position.z*2.4)*k*uT;
          vec3 p = uO + vec3(cos(a)*sp*2., (1.-k)*k*1.4*position.z + .02, sin(a)*sp*2.);
          vec4 mv = viewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv;
          gl_PointSize = clamp(uPx*14./-mv.z, 1., 4.); vA = (1.-k)*uT;
        }`,
      fragmentShader: `varying float vA; void main(){ float r = length(gl_PointCoord-.5); if(r>.5) discard; gl_FragColor = vec4(vec3(2.4,1.1,.4)*vA, vA); }`,
    }));
    m.frustumCulled = false; lab.add(m); return m;
  })();
  // inspection scan ring that sweeps the satellite
  const scanRing = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.012, 6, 160), new THREE.MeshBasicMaterial({ color: hdr(0.5, 3.0, 1.8) }));
  scanRing.rotation.x = Math.PI / 2; sat.add(scanRing);

  // ---------- portal ----------
  const portalRing = new THREE.Mesh(new THREE.TorusGeometry(PORTAL_R, 0.05, 10, 120), new THREE.MeshBasicMaterial({ color: hdr(1.2, 4.0, 2.6) }));
  portalRing.position.copy(PORTAL).z += 0.06; glow.add(portalRing);
  const filmMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: VERT,
    uniforms: { uTime: U.uTime, uOpen: { value: 0 }, uA: { value: 1 } },
    fragmentShader: `
      uniform float uTime, uOpen, uA; varying vec2 vUv;
      ${NOISE}
      void main(){
        vec2 p = vUv*2.-1.; float r = length(p), a = atan(p.y,p.x);
        float n = fbm(vec2(cos(a)*2.+uTime*.2, sin(a)*2.+r*3.-uTime*.5));
        float sw = sin(a*5.+r*13.-uTime*1.8+n*6.)*.5+.5;
        vec3 col = mix(vec3(0.,.03,.018), vec3(.1,.95,.56), pow(sw,4.))*(.25+.75*r);
        float o = uOpen*1.25;
        float mask = smoothstep(o-.22,o,r);
        col += exp(-abs(r-o)*26.)*vec3(.4,2.2,1.4)*step(.002,uOpen);
        gl_FragColor = vec4(col*uA, mask*(1.-smoothstep(.985,1.,r)));
      }`,
  });
  const film = new THREE.Mesh(new THREE.CircleGeometry(PORTAL_R, 72), filmMat); film.position.copy(PORTAL); glow.add(film);
  const VORTEX = mobile ? 900 : 2200;
  const vortex = (() => {
    const g = new THREE.BufferGeometry(), arr = new Float32Array(VORTEX * 3);
    for (let i = 0; i < VORTEX; i++) { arr[i * 3] = rand(); arr[i * 3 + 1] = rand() * Math.PI * 2; arr[i * 3 + 2] = rand(); }
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: U.uTime, uC: { value: PORTAL }, uA: { value: 0 }, uPull: { value: 0 }, uPx: { value: 1 } },
      vertexShader: `
        uniform float uTime, uA, uPull, uPx; uniform vec3 uC; varying float vA;
        void main(){
          float k = fract(position.x - uTime*(.06 + uPull*.25));
          float r = mix(.35, 6.5, k*k);
          float a = position.y + uTime*(.25 + uPull*1.2) + 3.5/(r+.3);
          vec3 p = uC + vec3(cos(a)*r, sin(a)*r*.8, (position.z - .5)*.6 + k*k*5.5 - uPull*(1.-k)*2.);
          vec4 mv = viewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv;
          gl_PointSize = clamp(uPx*(22.+20.*uPull)/-mv.z, 1., 5.);
          vA = smoothstep(1.,.6,k)*smoothstep(0.,.1,k)*uA;
        }`,
      fragmentShader: `varying float vA; void main(){ float r = length(gl_PointCoord-.5); if(r>.5) discard; gl_FragColor = vec4(vec3(.4,2.2,1.3), smoothstep(.5,.1,r)*vA); }`,
    }));
    m.frustumCulled = false; glow.add(m); return m;
  })();

  // ---------- immersive space ----------
  const OC = { x: 115, z0: -139, z1: -470, step: mobile ? 1.35 : 0.88 };
  {
    const nx = Math.floor((OC.x * 2) / OC.step), nz = Math.floor((OC.z0 - OC.z1) / OC.step), arr = new Float32Array(nx * nz * 3);
    let k = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      arr[k++] = -OC.x + i * OC.step + (j % 2) * OC.step * 0.5; arr[k++] = 0; arr[k++] = OC.z0 - j * OC.step;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: U.uTime, uPx: { value: 1 } },
      vertexShader: `
        uniform float uTime, uPx; varying float vH; varying float vF;
        ${NOISE}
        void main(){
          vec3 p = position;
          float y = sin(p.x*.11+uTime*.5)*.55 + sin(p.z*.09-uTime*.7)*.6 + sin((p.x+p.z)*.23+uTime*1.1)*.22;
          float side = smoothstep(10.,78.,abs(p.x));
          float m = side*side*(30.*fbm(p.xz*.022)+7.*vnoise(p.xz*.12));
          float crest = clamp(y*.5+.5,0.,1.)*(1.-side) + clamp(m/30.,0.,1.);
          p.y = y + m - 1.4;
          vec4 mv = viewMatrix*vec4(p,1.);
          gl_Position = projectionMatrix*mv;
          float d = -mv.z;
          gl_PointSize = clamp(uPx*(34.+26.*crest)/d, 1., 6.);
          vH = crest; vF = exp(-d*.013);
        }`,
      fragmentShader: `
        varying float vH; varying float vF;
        void main(){
          float r = length(gl_PointCoord-.5); if(r>.5) discard;
          vec3 col = mix(vec3(0.,.07,.04), vec3(.35,1.5,.95), vH*vH);
          gl_FragColor = vec4(col, smoothstep(.5,.1,r)*vF*.62);
        }`,
    }));
    m.frustumCulled = false; scene.add(m); OC.mat = m.material;
  }
  const SUN = new THREE.Vector3(0, 0.17, -1).normalize();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uTime: U.uTime, uSun: { value: SUN } },
    vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uSun; varying vec3 vD;
      ${NOISE}
      void main(){
        vec3 d = normalize(vD); float h = d.y;
        vec3 col = mix(vec3(0.,.012,.008), vec3(0.), smoothstep(-.02,.4,h));
        col += exp(-abs(h)*42.)*vec3(.008,.09,.052);
        vec2 sp = vec2(atan(d.x,-d.z), asin(clamp(h,-1.,1.)))*110.;
        vec2 id = floor(sp), f = fract(sp)-.5; float hs = hash21(id);
        col += step(.982,hs)*smoothstep(.16,0.,length(f))*(.5+.5*sin(uTime*2.+hs*90.))*vec3(.8,1.,.9)*1.3*smoothstep(0.,.12,h);
        float c = dot(d,uSun), ang = acos(clamp(c,-1.,1.)), R = .125;
        vec3 rel = d-uSun*c; float pa = atan(rel.y,rel.x);
        float raysN = .55+.45*vnoise(vec2(pa*7.,uTime*.25))+.3*vnoise(vec2(pa*23.,-uTime*.4));
        float out1 = max(ang-R,0.);
        float corona = exp(-out1*52.)*1.1 + exp(-out1*11.)*.045;
        float disc = smoothstep(R,R-.004,ang);
        col += corona*raysN*vec3(.25,1.6,.95)*(1.-disc);
        col *= 1.-disc;
        col += exp(-abs(ang-R)*420.)*vec3(1.2,3.,2.2);
        float au = fbm(vec2(d.x*3.2+uTime*.03, h*5.));
        col += smoothstep(.06,.4,h)*smoothstep(.95,.35,h)*pow(au,3.)*step(d.z,.2)*vec3(.02,.4,.21);
        gl_FragColor = vec4(col,1.);
      }`,
  }));
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

  const GATES = [-162, -183, -204, -225], GATE_NAMES = ["RECON", "PROTOTYPE", "WEEKLY BUILDS", "LAUNCH"];
  const gates = GATES.map((z) => {
    const mat = new THREE.MeshBasicMaterial({ color: hdr(0, 0.6, 0.33) }), g = new THREE.Group(), W = 15, H = 9.5, T = 0.1;
    const mk = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, T), mat); m.position.set(x, y, 0); g.add(m); };
    mk(T, H, -W / 2, 0); mk(T, H, W / 2, 0); mk(W, T, 0, H / 2); mk(W, T, 0, -H / 2);
    g.position.set(0, 5, z); scene.add(g);
    return { z, mat, g };
  });
  {
    const mat = new THREE.MeshBasicMaterial({ color: hdr(0, 0.75, 0.42) });
    for (const x of [-7.5, 7.5]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 330), mat); m.position.set(x, 0.25, -139 - 165); scene.add(m);
    }
  }

  // dust that follows the camera
  const DUST = { n: mobile ? 500 : 1400, box: new THREE.Vector3(26, 10, 44) };
  {
    const arr = new Float32Array(DUST.n * 3);
    for (let i = 0; i < DUST.n; i++) { arr[i * 3] = rand() * DUST.box.x; arr[i * 3 + 1] = rand() * DUST.box.y; arr[i * 3 + 2] = rand() * DUST.box.z; }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: U.uTime, uCam: U.uCam, uBox: { value: DUST.box }, uPx: { value: 1 } },
      vertexShader: `
        uniform float uTime, uPx; uniform vec3 uCam, uBox; varying float vA;
        void main(){
          vec3 p = position + vec3(sin(uTime*.2+position.y)*.4, uTime*.06, 0.);
          p = mod(p - uCam + uBox*.5, uBox) - uBox*.5 + uCam;
          vec4 mv = viewMatrix*vec4(p,1.);
          gl_Position = projectionMatrix*mv;
          float d = -mv.z;
          gl_PointSize = clamp(uPx*9./d, 1., 4.);
          vA = smoothstep(22.,6.,d)*smoothstep(.2,1.5,d)*(.4+.6*fract(position.x*7.3));
        }`,
      fragmentShader: `varying float vA; void main(){ float r=length(gl_PointCoord-.5); if(r>.5) discard; gl_FragColor=vec4(vec3(.25,1.,.62)*.9, vA*smoothstep(.5,.15,r)); }`,
    }));
    m.frustumCulled = false; scene.add(m); DUST.mat = m.material;
  }

  // ---------- camera path ----------
  const path = new THREE.CatmullRomCurve3([
    [0, 1.9, 7], [0, 1.9, 0], [0, 1.95, -7], [0, 1.85, -20], [-1.7, 1.9, -31], [1.7, 1.9, -45], [0, 1.85, -60],
    [3.3, 2.7, -69], [4.3, 3.5, -78], [2.7, 2.7, -88], [0, 1.85, -96], [0, 1.95, -113], [0, 2.3, -128], [0, 2.7, -136],
    [0, 3.6, -148], [0, 5, -162], [0, 5, -204], [0, 5.2, -226], [0, 7.6, -240],
  ].map((p) => new THREE.Vector3(...p)), false, "centripetal");
  const LEN = path.getLength(), NS = 1600, zs = new Float32Array(NS + 1), tmpV = new THREE.Vector3();
  for (let i = 0; i <= NS; i++) zs[i] = path.getPointAt(i / NS, tmpV).z;
  function uAtZ(z) {
    if (z >= zs[0]) return 0; if (z <= zs[NS]) return 1;
    let lo = 0, hi = NS;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (zs[mid] > z) lo = mid; else hi = mid; }
    return (lo + (zs[lo] - z) / Math.max(1e-6, zs[lo] - zs[hi])) / NS;
  }

  // ---------- scroll mapping ----------
  let knots = [];
  function measure() {
    knots = [];
    document.querySelectorAll("[data-z]").forEach((el) => {
      const r = el.getBoundingClientRect(), top = r.top + scrollY, v = el.dataset.z.split(",").map(Number);
      knots.push([top, v[0]], [top + r.height, v.length > 1 ? v[1] : v[0]]);
    });
    knots.sort((a, b) => a[0] - b[0]);
  }
  function zAt(y) {
    if (!knots.length) return 0;
    if (y <= knots[0][0]) return knots[0][1];
    for (let i = 1; i < knots.length; i++) if (y <= knots[i][0]) {
      const a = knots[i - 1], b = knots[i];
      return a[1] + (b[1] - a[1]) * ((y - a[0]) / Math.max(1, b[0] - a[0]));
    }
    return knots[knots.length - 1][1];
  }

  // ---------- projected tags ----------
  const tagsEl = document.getElementById("tags"), tags = [];
  function addTag(pos, title, sub, zNear, zFar) {
    const el = document.createElement("div"); el.className = "tag";
    el.innerHTML = `<b></b><span></span>`; el.firstChild.textContent = title; el.lastChild.textContent = sub;
    tagsEl.appendChild(el);
    const t = { el, pos, zNear, zFar, b: el.firstChild, s: el.lastChild, on: false, sub };
    tags.push(t); return t;
  }
  const tagStep = addTag(new THREE.Vector3(0.9, TOP + 1.2, -78), "STEP 01 / 08", PART_NAMES[0], -63, -91);
  const tagPinch = addTag(new THREE.Vector3(-0.9 + 0.9, 1.4, -117), "ENGINE TEST", "THRUST 000%", -100, -116);
  const tagCar = addTag(new THREE.Vector3(-3.5, 2.6, -112), "SEDAN", "ASSEMBLED", -97, -109);
  const tagSat = addTag(new THREE.Vector3(1.4, 6.8, -122), "RELAY SATELLITE", "ORBIT 0.0", -106, -124);
  GATES.forEach((z, i) => addTag(new THREE.Vector3(-7.5, 9.75, z), GATE_NAMES[i], "", z + 34, z + 3));
  const xyzEl = document.getElementById("xyz");

  // ---------- post ----------
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null); quad.frustumCulled = false;
  const QV = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }`;
  const rtOpts = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  const rtMain = new THREE.WebGLRenderTarget(4, 4, { ...rtOpts, depthBuffer: true });
  const rtRefl = new THREE.WebGLRenderTarget(4, 4, { ...rtOpts, depthBuffer: true });
  const LEVELS = mobile ? 4 : 5;
  const rtDown = [], rtUp = [];
  for (let i = 0; i < LEVELS; i++) { rtDown.push(new THREE.WebGLRenderTarget(4, 4, rtOpts)); rtUp.push(new THREE.WebGLRenderTarget(4, 4, rtOpts)); }
  floorMat.uniforms.uRefl.value = rtRefl.texture;
  const pmat = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: QV, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
  const downMat = pmat(`
    uniform sampler2D t; uniform vec2 px; uniform float uThr; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(t,vUv).rgb*4.;
      c += texture2D(t,vUv+px).rgb + texture2D(t,vUv-px).rgb + texture2D(t,vUv+vec2(px.x,-px.y)).rgb + texture2D(t,vUv+vec2(-px.x,px.y)).rgb;
      c *= .125;
      if(uThr>0.){ float l = max(c.r,max(c.g,c.b)); c *= smoothstep(uThr,uThr+.7,l); }
      gl_FragColor = vec4(min(c,vec3(40.)),1.);
    }`, { t: { value: null }, px: { value: new THREE.Vector2() }, uThr: { value: 0 } });
  const upMat = pmat(`
    uniform sampler2D t, tAdd; uniform vec2 px; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(t,vUv+vec2(-px.x*2.,0.)).rgb + texture2D(t,vUv+vec2(px.x*2.,0.)).rgb
             + texture2D(t,vUv+vec2(0.,px.y*2.)).rgb + texture2D(t,vUv+vec2(0.,-px.y*2.)).rgb;
      c += (texture2D(t,vUv+px).rgb + texture2D(t,vUv-px).rgb + texture2D(t,vUv+vec2(px.x,-px.y)).rgb + texture2D(t,vUv+vec2(-px.x,px.y)).rgb)*2.;
      gl_FragColor = vec4(c/12. + texture2D(tAdd,vUv).rgb, 1.);
    }`, { t: { value: null }, tAdd: { value: null }, px: { value: new THREE.Vector2() } });
  const finalMat = pmat(`
    uniform sampler2D tMain, tBloom; uniform float uTime, uCA, uWarp, uFlash, uBloom, uFade;
    varying vec2 vUv;
    float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
    void main(){
      vec2 c = vUv-.5; float r2 = dot(c,c);
      float ca = uCA*(.35+r2*5.)*.0045;
      vec3 col = vec3(0.);
      for(int i=0;i<4;i++){
        float k = float(i)/3.;
        vec2 uv = .5 + c*(1.-uWarp*(.16*k + r2*.35));
        col.r += texture2D(tMain,uv+c*ca).r; col.g += texture2D(tMain,uv).g; col.b += texture2D(tMain,uv-c*ca).b;
      }
      col *= .25;
      vec3 bl = vec3(texture2D(tBloom,vUv+c*ca*2.).r, texture2D(tBloom,vUv).g, texture2D(tBloom,vUv-c*ca*2.).b);
      col += bl*uBloom;
      col += uFlash*vec3(.45,1.,.75);
      col *= 1.-smoothstep(.12,.62,r2)*.72;
      col = aces(col*1.08);
      col = pow(col, vec3(1./2.2));
      col += (hash(gl_FragCoord.xy+fract(uTime)*91.7)-.5)*.05;
      col *= .985+.015*sin(gl_FragCoord.y*1.6);
      gl_FragColor = vec4(col*uFade,1.);
    }`, { tMain: { value: rtMain.texture }, tBloom: { value: null }, uTime: U.uTime, uCA: { value: 1 }, uWarp: { value: 0 }, uFlash: { value: 0 }, uBloom: { value: 0.9 }, uFade: { value: 1 } });
  function pass(mat, target) { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quad, quadCam); }

  // ---------- sizing ----------
  let quality = 1, W = 1, H = 1;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.6) * quality;
    W = Math.max(2, Math.floor(innerWidth * dpr)); H = Math.max(2, Math.floor(innerHeight * dpr));
    renderer.setSize(W, H, false);
    rtMain.setSize(W, H); rtRefl.setSize(W >> 1, H >> 1);
    let w = W, h = H;
    for (let i = 0; i < LEVELS; i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); rtDown[i].setSize(w, h); rtUp[i].setSize(w, h); }
    U.uRes.value.set(W, H);
    camera.aspect = innerWidth / innerHeight;
    baseFov = camera.aspect < 0.8 ? 74 : 58;
    OC.mat.uniforms.uPx.value = H / 900; DUST.mat.uniforms.uPx.value = H / 900; sparks.material.uniforms.uPx.value = H / 900; vortex.material.uniforms.uPx.value = H / 900; steam.material.uniforms.uPx.value = H / 900;
    measure();
  }
  let baseFov = 58;
  addEventListener("resize", resize);
  addEventListener("load", measure);
  if (window.ResizeObserver) new ResizeObserver(measure).observe(document.getElementById("main"));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);

  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener("pointermove", (e) => { mouse.x = e.clientX / innerWidth - 0.5; mouse.y = e.clientY / innerHeight - 0.5; }, { passive: true });

  resize();
  let camZ = zAt(scrollY + innerHeight * 0.5), speed = 0, lead = 0, time = SHOT ? 7.3 : 0, last = performance.now();
  let acc = 0, accN = 0, hidden = false, started = false;
  document.addEventListener("visibilitychange", () => { hidden = document.hidden; last = performance.now(); });

  const pos = new THREE.Vector3(), tan = new THREE.Vector3(), look = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), ndc = new THREE.Vector3();
  const colA = hdr(0, 0.6, 0.33), colB = hdr(0.45, 1.9, 1.25);

  const gaze = new THREE.Vector3(0, 0, -1); let gazeInit = false;
  function frame(now) {
    requestAnimationFrame(frame);
    if (hidden) return;
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    time += dt; U.uTime.value = time;

    // camera
    const instant = SHOT || reduced || !started;
    const zT = zAt(scrollY + innerHeight * 0.5), prevZ = camZ;
    camZ += (zT - camZ) * (instant ? 1 : 1 - Math.exp(-dt * 3.4));
    speed += (Math.abs(camZ - prevZ) / Math.max(dt, 1e-3) - speed) * 0.12;
    if (instant) speed = 0;
    const u = uAtZ(camZ);
    path.getPointAt(u, pos); path.getTangentAt(u, tan);
    const end = ss(-224, -238, camZ);
    tan.lerp(SUN, end * 0.85).normalize();
    look.copy(pos).addScaledVector(tan, 6);
    right.crossVectors(tan, up).normalize();
    let wVol = 0.7 * ss(-61, -68, camZ) * (1 - ss(-70, -80, camZ));
    if (wVol > 0) {
      v1.set(VOL.x, TOP + 0.55, VOL.z);
      v2.subVectors(v1, pos); v2.y = 0;
      const fwd = v2.length() > 1e-3 ? v2.normalize().dot(tmpV.set(tan.x, 0, tan.z).normalize()) : 0;
      wVol *= ss(-0.1, 0.6, fwd); // never turn to look at the table once it is beside or behind the camera
      if (!mobile) v1.addScaledVector(v2.subVectors(v1, pos).cross(up).normalize(), -1.9);
      look.lerp(v1, wVol);
    }
    mouse.sx += (mouse.x - mouse.sx) * 0.05; mouse.sy += (mouse.y - mouse.sy) * 0.05;
    if (!mobile) look.addScaledVector(right, -2.9 * ss(-3.4, 0.2, camZ));
    look.addScaledVector(right, mouse.sx * 1.6); look.y -= mouse.sy * 1.0;
    // low-pass the gaze so path bends and look-target hand-offs never snap the view
    v2.subVectors(look, pos).normalize();
    if (instant || !gazeInit) { gaze.copy(v2); gazeInit = true; } else { gaze.lerp(v2, 1 - Math.exp(-dt * 3)).normalize(); }
    look.copy(pos).addScaledVector(gaze, 6);
    camera.position.copy(pos);
    camera.position.y += Math.sin(time * 0.9) * 0.025; camera.position.x += Math.sin(time * 0.6) * 0.02;
    camera.up.set(0, 1, 0); camera.lookAt(look);
    camera.rotation.z += -tan.x * 0.25 + Math.sin(time * 0.4) * 0.004;
    const fov = baseFov + Math.min(9, speed * 0.35);
    if (Math.abs(fov - camera.fov) > 0.01) camera.fov = fov;
    camera.updateProjectionMatrix();
    U.uCam.value.copy(camera.position);

    // scan front
    const on = ss(-5.2, -8.6, camZ);
    lead = 3 + 25 * ss(-6, -19, camZ);
    const front = camZ - lead;
    U.uOn.value = on; U.uFront.value = front;
    const revAt = (z, span) => Math.min(1, Math.max(0, (z - front) / (span || 5))) * on;
    for (let i = 0; i < NL; i++) {
      const l = lights[i], k = l.always ? 1 : revAt(l.p[2], 4);
      uLC[i].set(l.c[0] * k, l.c[1] * k, l.c[2] * k);
    }
    uLC[0].multiplyScalar(0.85 + 0.15 * Math.sin(time * 1.7));

    // headset
    const dHead = pos.distanceTo(HEAD);
    headset.rotation.y = 0.55 * ss(-4.5, 1.5, camZ) + Math.sin(time * 0.5) * 0.04;
    headset.rotation.x = Math.sin(time * 0.37) * 0.03;
    headset.position.y = HEAD.y + Math.sin(time * 0.8) * 0.05;
    visorMat.uniforms.uFade.value = ss(1.4, 4.2, dHead);
    rings.forEach((r, i) => {
      const k = (time * 0.22 + i / 3) % 1;
      r.scale.setScalar(0.6 + k * 4.2); r.material.opacity = (1 - k) * 0.9 * (1 - on * 0.6);
    });

    // windows
    for (const w of wins) {
      const r = revAt(w.base.z, 6);
      w.mat.uniforms.uRev.value = r;
      w.grp.visible = r > 0.001;
      w.grp.position.y = w.base.y + Math.sin(time * 0.7 + w.i * 1.3) * 0.06;
      w.grp.position.x = w.base.x - w.side * (1 - r) * 0.8;
      w.bar.material.opacity = r * 0.75;
    }

    // assembly: table grows in, hand picks parts and stacks them, turbine runs when done
    const ex = ss(-64, -84, camZ), aVol = revAt(VOL.z + 4, 6);
    tableGrp.scale.y = Math.max(0.0001, ss(0.05, 0.9, aVol));
    const live = aVol > 0.01 && camZ < -50 && camZ > -100;
    tableGrp.visible = nutMesh.visible = steam.visible = live; vh.vis = live;
    keyLight.intensity = 18 * aVol; rimLight.intensity = 10 * aVol;
    if (camZ > -56) { resetNuts(); lastPlaced = -1; }
    const run = ss(0.97, 1, ex);
    let act = 0;
    if (live) {
      const st = assembly(ex);
      act = ex >= 1 ? parts.length - 1 : st.f >= 0.86 ? st.i : st.i - 1 + (st.f > 0.3 ? 1 : 0);
      act = Math.max(0, Math.min(parts.length - 1, act));
      aimHand(vh, _P, st.pinch, st.curl);
      vh.mat.uniforms.uA.value = ss(0.2, 1, aVol); vh.mat.uniforms.uGlow.value = st.pinch * 0.8;
      const placedNow = ex >= 1 ? parts.length - 1 : st.f >= 0.86 ? st.i : st.i - 1;
      let kick = null;
      if (placedNow > lastPlaced && lastPlaced >= 0) kick = _b.set(VOL.x, 0, VOL.z);
      lastPlaced = placedNow;
      stepNuts(dt, run, kick);
      steam.material.uniforms.uA.value = aVol;
    }
    parts.forEach((p, i) => {
      p.g.scale.setScalar(PS);
      const spinning = i === 2 || i === 4 ? run * 14 : i === 3 ? run * 9 : 0;
      p.g.rotation.y = (p.g.rotation.y + dt * (spinning + 0.05)) % (Math.PI * 2);
      p.mat.uniforms.uHi.value += ((i === act && ex > 0.02 && run < 0.5 ? 1 : run * 0.6) - p.mat.uniforms.uHi.value) * 0.12;
      p.mat.uniforms.uA.value = aVol;
    });
    const stepTxt = run > 0.5 ? "RUNNING" : `STEP 0${act + 1} / 08`;
    if (tagStep.b.textContent !== stepTxt) { tagStep.b.textContent = stepTxt; tagStep.s.textContent = run > 0.5 ? "ASSEMBLY VERIFIED" : PART_NAMES[act]; }
    tagStep.pos.copy(parts[act].g.position); tagStep.pos.y += 0.45; tagStep.pos.x += 0.4;

    // hands room lab
    const aHands = revAt(HANDS_Z + 8, 6);
    rigs.forEach((r) => (r.vis = false));
    cube.scale.setScalar(0.0001); rayMat.opacity = 0; pinchRings.forEach((p) => (p.material.opacity = 0)); trails.forEach((t) => (t.m.material.uniforms.uA.value = 0));
    const labOn = aHands > 0.01 && camZ < -88 && camZ > -140;
    lab.visible = labOn;
    if (labOn) {
      const grow = ss(0.05, 1, aHands);
      labKey.intensity = 40 * grow; labRim.intensity = 12 * grow;
      // engine: ignition as the camera reaches it, gimbal wobble, throttle on scroll speed
      const ign = ss(-101, -107, camZ) * (1 - ss(-120, -126, camZ));
      const thr = ign * (0.82 + 0.18 * Math.sin(time * 23) * Math.sin(time * 7.3) + Math.min(0.3, speed * 0.02));
      plumeMat.uniforms.uT.value = thr; sparks.material.uniforms.uT.value = thr;
      flameLight.intensity = thr * (55 + 15 * Math.sin(time * 31));
      engine.rotation.z = Math.sin(time * 1.7) * 0.07 * ign + mouse.sx * 0.15; engine.rotation.x = Math.cos(time * 1.3) * 0.07 * ign;
      plume.rotation.copy(engine.rotation);
      engine.position.x = -0.9 + (Math.random() - 0.5) * 0.012 * thr;
      tagPinch.s.textContent = "THRUST " + String(Math.round(thr * 100)).padStart(3, "0") + "%";
      // car: turntable spin with mouse, exploded view by material on scroll
      const xp = ss(-100, -105, camZ) * (1 - ss(-108.5, -111, camZ));
      carRig.rotation.y = time * 0.25 + mouse.sx * 1.4 + xp * 0.6;
      carParts.forEach((p, k) => {
        p.m.position.copy(p.dir).multiplyScalar(xp * 0.7); p.m.position.y += xp * p.lift;
        p.m.rotation.y = xp * p.spin;
      });
      tagCar.s.textContent = xp > 0.5 ? `EXPLODED ${carParts.length} PARTS` : "ASSEMBLED";
      // satellite: orbit and pitch with scroll, scan ring sweeps it
      const so = ss(-106, -124, camZ);
      sat.rotation.y = so * Math.PI * 1.3 + time * 0.08 + mouse.sx * 0.5;
      sat.rotation.z = Math.sin(time * 0.4) * 0.06 - mouse.sy * 0.2;
      sat.position.y = 5.4 + Math.sin(time * 0.6) * 0.12;
      sat.scale.setScalar(grow);
      const sweep = (time * 0.35) % 1;
      scanRing.position.y = -0.9 + sweep * 2.6; scanRing.material.color.copy(colB).multiplyScalar(1.6 * Math.sin(sweep * Math.PI));
      tagSat.s.textContent = "ORBIT " + (so * 360).toFixed(1) + "°";
      engine.scale.setScalar(grow); carRig.scale.setScalar(grow);
    }

    // portal
    const aPortal = revAt(PORTAL.z + 8, 6);
    filmMat.uniforms.uOpen.value = ss(-119, -133.5, camZ);
    filmMat.uniforms.uA.value = aPortal;
    portalRing.visible = aPortal > 0.01;
    vortex.visible = aPortal > 0.01 && camZ > -150;
    vortex.material.uniforms.uA.value = aPortal * 0.8;
    vortex.material.uniforms.uPull.value = ss(-118, -135, camZ);
    portalRing.scale.setScalar(1 + Math.sin(time * 2) * 0.004);

    // gates
    for (const g of gates) {
      const k = ss(g.z + 26, g.z + 4, camZ) * (1 - ss(g.z - 1, g.z - 8, camZ));
      g.mat.color.copy(colA).lerp(colB, k);
      g.g.scale.setScalar(1 + k * 0.02);
    }
    sky.position.copy(camera.position);

    // post drivers
    const crossHead = Math.exp(-Math.pow((camZ + 7) / 1.5, 2)), crossPortal = Math.exp(-Math.pow((camZ + 136.5) / 3.2, 2));
    const fu = finalMat.uniforms;
    fu.uCA.value = 1 + Math.min(4, speed * 0.16) + (crossHead + crossPortal) * 5;
    fu.uWarp.value = Math.min(1, crossHead * 0.9 + crossPortal * 0.8 + Math.min(0.35, speed * 0.012));
    fu.uFlash.value = crossHead * 0.45 + crossPortal * 0.16;
    fu.uBloom.value = 0.3 + crossPortal * 0.25;

    // render: floor reflection, scene, bloom, composite
    if (camZ > -146) {
      camera.layers.enable(2);
      glow.scale.y = -1; glow.updateMatrixWorld(true);
      renderer.setRenderTarget(rtRefl); renderer.clear(); renderer.render(glow, camera);
      glow.scale.y = 1; glow.updateMatrixWorld(true);
      camera.layers.disable(2);
    }
    renderer.setRenderTarget(rtMain); renderer.render(scene, camera);
    let src = rtMain;
    for (let i = 0; i < LEVELS; i++) {
      downMat.uniforms.t.value = src.texture; downMat.uniforms.px.value.set(1 / src.width, 1 / src.height);
      downMat.uniforms.uThr.value = i === 0 ? 1.0 : 0;
      pass(downMat, rtDown[i]); src = rtDown[i];
    }
    let upSrc = rtDown[LEVELS - 1];
    for (let i = LEVELS - 2; i >= 0; i--) {
      upMat.uniforms.t.value = upSrc.texture; upMat.uniforms.tAdd.value = rtDown[i].texture;
      upMat.uniforms.px.value.set(0.5 / upSrc.width, 0.5 / upSrc.height);
      pass(upMat, rtUp[i]); upSrc = rtUp[i];
    }
    fu.tBloom.value = upSrc.texture;
    pass(finalMat, null);

    // tags + readout
    const hw = innerWidth / 2, hh = innerHeight / 2;
    for (const t of tags) {
      let vis = camZ <= t.zNear && camZ >= t.zFar;
      if (vis) {
        ndc.copy(t.pos).project(camera);
        vis = ndc.z < 1 && Math.abs(ndc.x) < 0.96 && Math.abs(ndc.y) < 0.9;
        if (vis) t.el.style.transform = `translate3d(${(ndc.x * hw + hw).toFixed(1)}px,${(-ndc.y * hh + hh).toFixed(1)}px,0)`;
      }
      if (vis !== t.on) { t.on = vis; t.el.classList.toggle("on", vis); }
    }
    const f2 = (v, n) => (v < 0 ? "-" : "+") + Math.abs(v).toFixed(2).padStart(n, "0");
    xyzEl.textContent = `X ${f2(pos.x, 4)}  Y ${f2(pos.y, 4)}  Z ${f2(pos.z, 6)}`;

    if (!started) { started = true; document.body.classList.add("ready"); }

    // drop resolution when frames run long
    if (!SHOT) {
      acc += dt; accN++;
      if (accN >= 90) {
        const avg = acc / accN; acc = 0; accN = 0;
        if (avg > 0.03 && quality > 0.55) { quality *= 0.82; resize(); }
      }
    }
  }
  requestAnimationFrame((t) => { last = t; frame(t); });
}
