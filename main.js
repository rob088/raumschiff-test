import * as THREE from 'three';

// ---------- Hilfen ----------
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const LITE = params.get('lite') === '1' || (params.get('lite') !== '0' && !!navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
const IS_TOUCH = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || matchMedia('(pointer: coarse)').matches || params.get('joy') === '1';

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function latLon(lat, lon) { return new THREE.Vector3(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)); }
function northTangent(p) {
  const n = new THREE.Vector3(0, 1, 0).addScaledVector(p, -p.y);
  if (n.lengthSq() < 1e-6) n.set(1, 0, 0).addScaledVector(p, -p.x);
  return n.normalize();
}
// Bewegung entlang des Großkreises (Paralleltransport)
const _ax = new THREE.Vector3();
function moveOnSphere(st, angle) {
  _ax.crossVectors(st.pos, st.fwd).normalize();
  st.pos.applyAxisAngle(_ax, angle).normalize();
  st.fwd.applyAxisAngle(_ax, angle);
  st.fwd.addScaledVector(st.pos, -st.fwd.dot(st.pos)).normalize();
}
function turn(st, a) { st.fwd.applyAxisAngle(st.pos, a); st.fwd.addScaledVector(st.pos, -st.fwd.dot(st.pos)).normalize(); }
function placeOnSphere(obj, st, R, lift = 0) {
  obj.position.copy(st.pos).multiplyScalar(R + lift);
  const x = new THREE.Vector3().crossVectors(st.pos, st.fwd);
  obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, st.pos, st.fwd));
}

// ---------- Stil: Toon-Material mit kleiner Verlaufskarte + warmes Randlicht ----------
const GRAD = (() => {
  const t = new THREE.DataTexture(new Uint8Array([78, 150, 214, 255]), 4, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t;
})();
function toon(color, o = {}) {
  const m = new THREE.MeshToonMaterial({ color, gradientMap: GRAD, ...o });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
      'float rimF = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 2.6);\n' +
      'outgoingLight += vec3(1.0, 0.60, 0.28) * rimF * 0.5;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'toonrim1';
  return m;
}
const mat = (color, o = {}) => toon(color, o);
const glowMat = (color, o = {}) => toon(color, { emissive: color, emissiveIntensity: 0.95, ...o });
const VC = toon('#ffffff', { vertexColors: true });      // geteiltes Material für zusammengefasste Handmal-Formen
function mesh(geo, m, x = 0, y = 0, z = 0) { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = !LITE; return me; }

// Formen zu einer Geometrie mit Vertexfarben zusammenfassen (wenig Draw-Calls, "handgemalter" Verlauf von unten nach oben)
const _m4 = new THREE.Matrix4(), _nm = new THREE.Matrix3(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _c = new THREE.Color();
function merge(parts) {
  const pos = [], nor = [], col = [];
  parts.forEach(({ g, c, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0], grad = 0.4 }) => {
    const geo = g.index ? g.toNonIndexed() : g;
    geo.computeBoundingBox(); const bb = geo.boundingBox; const h = (bb.max.y - bb.min.y) || 1;
    _m4.compose(_p.set(p[0], p[1], p[2]), _q.setFromEuler(_e.set(r[0], r[1], r[2])), _s.set(s[0], s[1], s[2]));
    _nm.getNormalMatrix(_m4);
    const pa = geo.attributes.position, na = geo.attributes.normal; const base = new THREE.Color(c);
    for (let i = 0; i < pa.count; i++) {
      const t = (pa.getY(i) - bb.min.y) / h; const k = 1 - grad / 2 + grad * t;
      _p.set(pa.getX(i), pa.getY(i), pa.getZ(i)).applyMatrix4(_m4); pos.push(_p.x, _p.y, _p.z);
      _p.set(na.getX(i), na.getY(i), na.getZ(i)).applyMatrix3(_nm).normalize(); nor.push(_p.x, _p.y, _p.z);
      _c.copy(base).multiplyScalar(k); col.push(_c.r, _c.g, _c.b);
    }
    geo.dispose();
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}
function vcMesh(parts, shadow = true) { const m = new THREE.Mesh(merge(parts), VC); m.castShadow = shadow && !LITE; return m; }

// Glow-Sprites / Funken (additiv, nicht im Lite-Modus)
let _glowTex = null;
function glowTex() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  _glowTex = new THREE.CanvasTexture(c); _glowTex.colorSpace = THREE.SRGBColorSpace; return _glowTex;
}
function glowSprite(color, size, opacity = 1) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, opacity, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  sp.scale.setScalar(size); return sp;
}
function runeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.translate(128, 128); x.strokeStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
  x.lineWidth = 6; x.beginPath(); x.arc(0, 0, 120, 0, 7); x.stroke();
  x.lineWidth = 3; x.beginPath(); x.arc(0, 0, 76, 0, 7); x.stroke();
  const r = rng(11); x.lineWidth = 6;
  for (let i = 0; i < 12; i++) {
    x.save(); x.rotate((i / 12) * Math.PI * 2); x.beginPath();
    let px = -9, py = -112;
    x.moveTo(px, py);
    for (let k = 0; k < 4; k++) { px = -9 + r() * 18; py = -112 + (k + 1) * 9 + r() * 4; x.lineTo(px, py); }
    x.stroke(); x.restore();
  }
  x.lineWidth = 4; x.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; x.lineTo(Math.cos(a) * 50, Math.sin(a) * 50); } x.closePath(); x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function skyTexture() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256);
  [[0, '#140d45'], [0.3, '#31208a'], [0.55, '#8a3f9e'], [0.75, '#e0607a'], [0.9, '#ff9a60'], [1, '#ffd08a']].forEach(([o, col]) => g.addColorStop(o, col));
  x.fillStyle = g; x.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function vnoise(x, y, z) { // einfaches 3D-Value-Noise (nur zum Einfärben des Planeten)
  const h = (i, j, k) => { let n = (i * 374761393 + j * 668265263 + k * 2147483647) | 0; n = (n ^ (n >>> 13)) * 1274126177 | 0; return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); const fx = x - xi, fy = y - yi, fz = z - zi;
  const s = (t) => t * t * (3 - 2 * t); const u = s(fx), v = s(fy), w = s(fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v), l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
}

// ---------- WebGL / Renderer ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: !LITE, powerPreference: 'high-performance' });
} catch (e) {
  $('nogl').style.display = 'flex';
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LITE ? 1 : 2));
renderer.shadowMap.enabled = !LITE;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 400);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LITE ? 1 : 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.fov = w / h < 0.8 ? 68 : 60; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));
if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
resize();
// App-Gefühl: kein Zoomen, Scrollen, Pull-to-Refresh, Textauswahl, Kontextmenü
['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault()));
document.addEventListener('touchmove', (e) => { if (!(e.target.closest && e.target.closest('#ship'))) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('dragstart', (e) => e.preventDefault());
document.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });

// ---------- Daten ----------
let AGES = [];
async function loadAges() {
  const res = await fetch('./ages.json', { cache: 'no-store' });
  const data = await res.json();
  AGES = (data.eras || []).slice().sort((a, b) => a.order - b.order);
}

// ---------- Zustand ----------
let world = null;          // aktuelle Welt
let currentEra = null;
const player = { pos: new THREE.Vector3(0, 0, 1), fwd: new THREE.Vector3(0, 1, 0), mode: 'walk', phase: 0, moving: false };
const keys = new Set();
const joy = { x: 0, y: 0, id: null };
let overlayOpen = false;
const camState = { pos: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), init: false };
const camCtl = { yaw: 0, pitch: 0, idle: 0 };   // Kamera per Ziehen drehen (rechte Bildschirmhälfte)

// ---------- Figur (übertriebene Proportionen: großer Kopf, große Hände, Schulterpanzer, Umhang) ----------
function buildHero(c) {
  const g = new THREE.Group();
  const skin = mat(c.skin), cloth = mat(c.cloth), acc = mat(c.accent), dark = mat('#3a2418');
  const capeMat = mat('#3a56d0', { side: THREE.DoubleSide }), trimMat = mat('#f2c14e', { side: THREE.DoubleSide });
  const gem = glowMat('#5ef2e0');
  const body = new THREE.Group(); g.add(body);
  // Rumpf + Gürtel
  body.add(mesh(new THREE.CylinderGeometry(0.52, 0.4, 1.0, 9), cloth, 0, 1.75, 0));
  const belt = mesh(new THREE.TorusGeometry(0.43, 0.08, 6, 12), acc, 0, 1.3, 0); belt.rotation.x = Math.PI / 2; body.add(belt);
  const buckle = mesh(new THREE.OctahedronGeometry(0.14), gem, 0, 1.3, 0.44); body.add(buckle);
  // Fellkragen
  const collar = mesh(new THREE.TorusGeometry(0.4, 0.14, 6, 10), mat('#f3e3c0'), 0, 2.25, 0); collar.rotation.x = Math.PI / 2; body.add(collar);
  // Kopf (groß), Haar, Stirnband, Augen
  body.add(mesh(new THREE.SphereGeometry(0.56, 14, 10), skin, 0, 2.95, 0.02));
  const hair = mesh(new THREE.SphereGeometry(0.6, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), mat('#2a1a3a'), 0, 3.0, -0.06); body.add(hair);
  const tail = mesh(new THREE.ConeGeometry(0.2, 0.9, 6), mat('#2a1a3a'), 0, 2.95, -0.7); tail.rotation.x = -2.2; body.add(tail);
  const band = mesh(new THREE.TorusGeometry(0.57, 0.06, 6, 14), acc, 0, 3.12, 0.0); band.rotation.x = Math.PI / 2 - 0.12; body.add(band);
  [-1, 1].forEach((s) => {
    const eye = mesh(new THREE.SphereGeometry(0.09, 8, 6), mat('#1a1030'), s * 0.2, 2.95, 0.52); eye.scale.set(1, 1.35, 0.6); body.add(eye);
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffffff' })); hl.position.set(s * 0.2 + 0.03, 2.99, 0.56); body.add(hl);
    // Schulterpanzer
    const pad = mesh(new THREE.SphereGeometry(0.42, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), acc, s * 0.68, 2.2, 0); pad.scale.set(1, 0.9, 1.1); pad.rotation.z = -s * 0.35; body.add(pad);
    const spike = mesh(new THREE.ConeGeometry(0.11, 0.38, 6), trimMat, s * 0.84, 2.58, 0); spike.rotation.z = -s * 0.5; body.add(spike);
  });
  body.add(mesh(new THREE.BoxGeometry(0.12, 0.1, 0.1), skin, 0, 2.88, 0.58));
  // Arme (Pivot an der Schulter) + große Handschuh-Hände
  function arm(s) {
    const p = new THREE.Group(); p.position.set(s * 0.62, 2.05, 0); body.add(p);
    p.add(mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.85, 8), cloth, 0, -0.42, 0));
    p.add(mesh(new THREE.SphereGeometry(0.27, 10, 8), acc, 0, -0.95, 0));
    return p;
  }
  const armL = arm(-1), armR = arm(1);
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), new THREE.MeshBasicMaterial({ color: '#8ffff0' })); orb.position.set(0, -1.32, 0.2); armR.add(orb);
  if (!LITE) { const gs = glowSprite('#5ef2e0', 1.5, 0.9); gs.position.copy(orb.position); armR.add(gs); }
  function leg(s) {
    const p = new THREE.Group(); p.position.set(s * 0.22, 1.25, 0); body.add(p);
    p.add(mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.75, 8), dark, 0, -0.38, 0));
    const boot = mesh(new THREE.BoxGeometry(0.4, 0.32, 0.6), mat('#5a3a22'), 0, -0.88, 0.07); p.add(boot);
    p.add(mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.12, 8), trimMat, 0, -0.72, 0));
    return p;
  }
  const legL = leg(-1), legR = leg(1);
  // Umhang in zwei Segmenten (Schwingen beim Laufen)
  const capeU = new THREE.Group(); capeU.position.set(0, 2.25, -0.34); body.add(capeU);
  capeU.add(mesh(new THREE.BoxGeometry(1.15, 0.85, 0.07), capeMat, 0, -0.42, 0));
  capeU.add(mesh(new THREE.BoxGeometry(1.2, 0.08, 0.1), trimMat, 0, 0, 0));
  const capeL = new THREE.Group(); capeL.position.set(0, -0.85, 0); capeU.add(capeL);
  capeL.add(mesh(new THREE.BoxGeometry(1.0, 0.85, 0.07), capeMat, 0, -0.42, 0));
  capeL.add(mesh(new THREE.BoxGeometry(1.0, 0.07, 0.1), trimMat, 0, -0.85, 0));
  g.userData = { body, armL, armR, legL, legR, capeU, capeL, orb };
  return g;
}
function animateHero(h, phase, amt, t) {
  const u = h.userData, s = Math.sin(phase) * 0.9 * amt;
  u.legL.rotation.x = s; u.legR.rotation.x = -s;
  u.armL.rotation.x = -s * 0.8; u.armR.rotation.x = s * 0.8;
  u.body.position.y = Math.abs(Math.cos(phase)) * 0.09 * amt;
  u.capeU.rotation.x = 0.12 + amt * 0.38 + Math.sin(t * 1.8) * 0.03;
  u.capeL.rotation.x = amt * 0.25 * (1 + Math.sin(phase * 1.0 + 1)) + Math.sin(t * 2.3) * 0.05;
  u.orb.position.y = -1.32 + Math.sin(t * 3) * 0.05;
}

// ---------- Dekor (rundlich, bunt, handgemalt) ----------
function buildTree(r) {
  const s = 0.8 + r() * 0.8;
  const blossom = r() < 0.18;
  const hue = blossom ? 0.9 + r() * 0.06 : 0.28 + r() * 0.16;
  const col = (l) => new THREE.Color().setHSL(hue % 1, 0.62, l);
  const lean = (r() - 0.5) * 0.08;
  const geoCan = (rad) => new THREE.IcosahedronGeometry(rad, 1);
  const m = vcMesh([
    { g: new THREE.CylinderGeometry(0.22, 0.42, 2.4, 7), c: '#8a5230', p: [0, 1.2, 0], r: [0, 0, lean], grad: 0.5 },
    { g: new THREE.CylinderGeometry(0.1, 0.2, 1.1, 6), c: '#8a5230', p: [0.35, 2.3, 0], r: [0, 0, -0.9] },
    { g: geoCan(1.45), c: col(0.34), p: [0, 3.4, 0], s: [1, 0.9, 1], grad: 0.55 },
    { g: geoCan(1.1), c: col(0.42), p: [0.95, 3.7, 0.3], grad: 0.5 },
    { g: geoCan(1.0), c: col(0.38), p: [-0.9, 3.6, -0.4], grad: 0.5 },
    { g: geoCan(0.95), c: col(0.5), p: [0.1, 4.45, 0.1], grad: 0.5 },
  ]);
  m.scale.setScalar(s);
  return m;
}
function buildRock(r) {
  const s = 0.5 + r() * 1.1;
  const hue = 0.66 + r() * 0.08;
  const parts = [{ g: new THREE.DodecahedronGeometry(1, 0), c: new THREE.Color().setHSL(hue, 0.2, 0.42 + r() * 0.12), s: [1 + r() * 0.5, 0.75, 1 + r() * 0.4], r: [0, r() * 6, 0], grad: 0.6 }];
  if (r() < 0.6) parts.push({ g: new THREE.IcosahedronGeometry(0.75, 0), c: new THREE.Color().setHSL(0.3, 0.7, 0.42), p: [0, 0.55, 0], s: [1.1, 0.35, 1.1], r: [0, r() * 6, 0], grad: 0.2 });
  const m = vcMesh(parts); m.position.y = 0.3 * s; m.scale.setScalar(s);
  const g = new THREE.Group(); g.add(m); return g;
}
function buildHut(r) {
  const g = new THREE.Group();
  const m = vcMesh([
    { g: new THREE.CylinderGeometry(1.6, 1.9, 1.6, 9), c: '#d6a26a', p: [0, 0.8, 0], grad: 0.5 },
    { g: new THREE.ConeGeometry(2.5, 2.1, 9), c: '#f0b84a', p: [0, 2.6, 0], grad: 0.6 },
    { g: new THREE.TorusGeometry(2.05, 0.14, 5, 18), c: '#a86a2a', p: [0, 1.62, 0], r: [Math.PI / 2, 0, 0] },
    { g: new THREE.ConeGeometry(0.12, 0.9, 5), c: '#fff2c9', p: [0, 4.0, 0] },
    { g: new THREE.BoxGeometry(0.2, 0.2, 0.2), c: '#4a2a58', p: [1.55, 1.1, 1.0], r: [0.3, 0.6, 0.2] },
  ]);
  g.add(m);
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.1, 0.2), new THREE.MeshBasicMaterial({ color: '#ffb347' })));
  g.children[1].position.set(0, 0.6, 1.72);
  g.scale.setScalar(0.9 + r() * 0.3); return g;
}
function buildCrystals(r, withGlow) {
  const g = new THREE.Group();
  const hue = r() < 0.5 ? '#5ef2e0' : '#ff7ad9';
  const mm = glowMat(hue, { emissiveIntensity: 0.8 });
  for (let i = 0; i < 4; i++) {
    const h = 0.8 + r() * 1.5; const c = new THREE.Mesh(new THREE.ConeGeometry(0.28 + r() * 0.15, h, 5), mm);
    const a = (i / 4) * 6.28 + r(); c.position.set(Math.cos(a) * 0.35, h / 2, Math.sin(a) * 0.35); c.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35); g.add(c);
  }
  if (withGlow) { const s = glowSprite(hue, 3.2, 0.7); s.position.y = 0.9; g.add(s); }
  return g;
}
function buildCampfire() {
  const g = new THREE.Group();
  const stones = []; for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; stones.push({ g: new THREE.DodecahedronGeometry(0.3, 0), c: '#7a7fa0', p: [Math.cos(a) * 0.95, 0.15, Math.sin(a) * 0.95], r: [a, a * 2, 0] }); }
  for (let i = 0; i < 3; i++) stones.push({ g: new THREE.CylinderGeometry(0.11, 0.11, 1.3, 5), c: '#6a3f22', p: [0, 0.25, 0], r: [Math.PI / 2 - 0.3, i * 2.1, 0] });
  g.add(vcMesh(stones));
  const flame = new THREE.Group();
  const f1 = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.5, 7), new THREE.MeshBasicMaterial({ color: '#ff8a1e' })); f1.position.y = 0.95;
  const f2 = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.0, 7), new THREE.MeshBasicMaterial({ color: '#ffd24a' })); f2.position.y = 0.8;
  flame.add(f1, f2); g.add(flame);
  const light = new THREE.PointLight('#ff9a3c', 25, 22, 1.6); light.position.y = 1.4; g.add(light);
  let glow = null; if (!LITE) { glow = glowSprite('#ff9a3c', 5.5, 0.85); glow.position.y = 1.3; g.add(glow); }
  g.userData = { flame, light, glow };
  return g;
}
function buildStation(accent) {
  const g = new THREE.Group();
  g.add(vcMesh([
    { g: new THREE.CylinderGeometry(1.9, 2.2, 0.35, 10), c: '#6a6fa8', p: [0, 0.17, 0], grad: 0.5 },
    { g: new THREE.CylinderGeometry(1.5, 1.8, 0.3, 10), c: '#8388c4', p: [0, 0.5, 0], grad: 0.4 },
    ...[0, 1, 2, 3, 4].map((i) => ({ g: new THREE.BoxGeometry(0.4, 1.3 + (i % 2) * 0.4, 0.4), c: '#8a8fcc', p: [Math.cos(i * 1.2566) * 1.75, 0.9, Math.sin(i * 1.2566) * 1.75], r: [0, i, 0.08], grad: 0.5 })),
  ]));
  const tints = [];
  const runeMat = new THREE.MeshBasicMaterial({ map: runeTexture(), color: accent, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const runes = new THREE.Mesh(new THREE.CircleGeometry(1.45, 24), runeMat); runes.rotation.x = -Math.PI / 2; runes.position.y = 0.68; g.add(runes); tints.push(runeMat);
  const ringMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.8 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.1, 8, 28), ringMat); ring.rotation.x = Math.PI / 2; ring.position.y = 0.7; g.add(ring); tints.push(ringMat);
  const beamMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.2, 6.5, 14, 1, true), beamMat); beam.position.y = 3.6; g.add(beam); tints.push(beamMat);
  const gemMat = new THREE.MeshBasicMaterial({ color: accent });
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.65), gemMat); gem.scale.y = 1.4; gem.position.y = 2.2; g.add(gem); tints.push(gemMat);
  let spark = null, sprite = null;
  if (!LITE) {
    sprite = glowSprite(accent, 5.2, 0.9); sprite.position.y = 2.2; g.add(sprite); tints.push(sprite.material);
    const N = 18, arr = new Float32Array(N * 3);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const pm = new THREE.PointsMaterial({ map: glowTex(), color: accent, size: 0.3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    spark = new THREE.Points(geo, pm); spark.frustumCulled = false; g.add(spark); tints.push(pm);
  }
  g.userData = { runes, ring, gem, beam, tints, spark, sprite };
  return g;
}
function tintStation(u, hex) { u.tints.forEach((m) => m.color.set(hex)); }

// ---------- Mammut ----------
function buildMammoth() {
  const g = new THREE.Group();
  const fur = mat('#a0623c'), dark = mat('#6a3f5a'), ivory = mat('#fff2c9'), rune = new THREE.MeshBasicMaterial({ color: '#5ef2e0' });
  const body = mesh(new THREE.IcosahedronGeometry(1, 1), fur, 0, 2.3, 0); body.scale.set(1.25, 1.2, 1.9); g.add(body);
  const hump = mesh(new THREE.IcosahedronGeometry(0.9, 1), dark, 0, 3.3, 0.5); g.add(hump);
  const head = mesh(new THREE.IcosahedronGeometry(0.95, 1), fur, 0, 2.7, 2.1); head.scale.set(1, 1.1, 1); g.add(head);
  const trunk = mesh(new THREE.CylinderGeometry(0.34, 0.18, 2.2, 8), dark, 0, 1.7, 2.95); trunk.rotation.x = -0.25; g.add(trunk);
  [-1, 1].forEach((s) => {
    const tusk = mesh(new THREE.ConeGeometry(0.17, 2.1, 6), ivory, s * 0.7, 2.05, 2.7); tusk.rotation.set(-1.1, 0, s * 0.35); g.add(tusk);
    const ear = mesh(new THREE.CylinderGeometry(0.65, 0.65, 0.1, 8), dark, s * 1.0, 2.9, 1.8); ear.rotation.z = Math.PI / 2; ear.rotation.y = s * 0.3; g.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 5), new THREE.MeshBasicMaterial({ color: '#8ffff0' })); eye.position.set(s * 0.5, 3.0, 2.95); g.add(eye);
    // leuchtende Rune am Flankenstreifen
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.25, 1.2), rune); stripe.position.set(s * 1.5, 2.6, 0.2); stripe.rotation.z = s * 0.15; g.add(stripe);
    const stripe2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.25, 0.6), rune); stripe2.position.set(s * 1.45, 2.1, -0.6); g.add(stripe2);
  });
  const legs = [];
  [[-0.75, -1.1], [0.75, -1.1], [-0.75, 1.1], [0.75, 1.1]].forEach(([x, z]) => {
    const p = new THREE.Group(); p.position.set(x, 1.7, z);
    p.add(mesh(new THREE.CylinderGeometry(0.46, 0.4, 1.7, 8), dark, 0, -0.85, 0)); g.add(p); legs.push(p);
  });
  g.userData = { legs };
  g.scale.setScalar(0.95);
  return g;
}

// ---------- Welt bauen ----------
function disposeWorld() {
  if (!world) return;
  scene.remove(world.group);
  world.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m !== VC) { if (m.map && m.map !== _glowTex) m.map.dispose(); m.dispose(); } }); } });
  world = null;
}
function storageKey(era) { return 'raumschiff.stationen.' + era.id; }
function loadDone(era) { try { const a = JSON.parse(localStorage.getItem(storageKey(era)) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
function saveDone(era, a) { try { localStorage.setItem(storageKey(era), JSON.stringify(a)); } catch { /* ignorieren */ } }

let skyTex = null;
function buildWorld(era) {
  disposeWorld();
  const R = era.planetRadius || 28;
  const group = new THREE.Group(); scene.add(group);
  if (!skyTex) skyTex = skyTexture();
  scene.background = skyTex; scene.fog = new THREE.Fog('#9a5aa8', 38, 125);

  // Licht: warmes Hauptlicht, kühles Füll-Licht, Himmel/Boden-Verlauf
  group.add(new THREE.HemisphereLight('#a89cff', '#2f7a58', 1.5));
  const sun = new THREE.DirectionalLight('#ffd7a0', 2.6); group.add(sun); group.add(sun.target);
  const fill = new THREE.DirectionalLight('#6f86ff', 0.7); group.add(fill); group.add(fill.target);
  if (!LITE) {
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera; sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 120;
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.05;
  }

  // Planet: Vertexfarben mit Farbflecken (Grün/Türkis/Limette), Lichtungen
  const geo = new THREE.IcosahedronGeometry(R, LITE ? 6 : 12);
  const spawnPos = latLon(era.spawn.lat, era.spawn.lon);
  const stationPos = era.stations.map((s) => latLon(s.lat, s.lon));
  const firePos = era.decor && era.decor.campfire ? latLon(era.decor.campfire.lat, era.decor.campfire.lon) : null;
  const cGreen = new THREE.Color('#3fbf5c'), cTeal = new THREE.Color('#1fa88a'), cLime = new THREE.Color('#b4dd4a'), cDirt = new THREE.Color('#d39a55'), cMagic = new THREE.Color('#9a86e8');
  const pr = rng(7); const p = geo.attributes.position; const cols = []; const tmp = new THREE.Color(); const cen = new THREE.Vector3(); const nrm = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    cen.set(0, 0, 0); for (let k = 0; k < 3; k++) cen.add(_p.set(p.getX(i + k), p.getY(i + k), p.getZ(i + k))); cen.multiplyScalar(1 / 3);
    const n1 = vnoise(cen.x * 0.16, cen.y * 0.16, cen.z * 0.16), n2 = vnoise(cen.x * 0.45 + 9, cen.y * 0.45, cen.z * 0.45);
    tmp.copy(cTeal).lerp(cGreen, Math.min(1, n1 * 1.5)).lerp(cLime, Math.max(0, (n2 - 0.62) * 1.6));
    nrm.copy(cen).normalize();
    if (firePos) tmp.lerp(cDirt, Math.max(0, 1 - nrm.angleTo(firePos) / 0.13) * 0.85);
    stationPos.forEach((q) => tmp.lerp(cMagic, Math.max(0, 1 - nrm.angleTo(q) / 0.1) * 0.8));
    tmp.multiplyScalar(0.9 + pr() * 0.2);
    for (let k = 0; k < 3; k++) cols.push(tmp.r, tmp.g, tmp.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const planet = new THREE.Mesh(geo, VC);
  planet.receiveShadow = !LITE; group.add(planet);

  // Sterne (zwei Farben, im Lite-Modus weniger)
  const sr = rng(3), sp = [], sc2 = [];
  for (let i = 0; i < (LITE ? 90 : 260); i++) {
    const v = new THREE.Vector3(sr() - 0.5, sr() - 0.5, sr() - 0.5).normalize().multiplyScalar(180); sp.push(v.x, v.y, v.z);
    const warm = sr() < 0.4; sc2.push(warm ? 1 : 0.8, warm ? 0.92 : 0.9, warm ? 0.7 : 1);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.Float32BufferAttribute(sc2, 3));
  group.add(new THREE.Points(sg, new THREE.PointsMaterial({ vertexColors: true, size: LITE ? 1.6 : 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.9 })));

  const keepOut = [spawnPos, ...stationPos];
  const k = LITE ? 0.4 : 1;
  const r = rng(42);
  const decorPlace = (obj, minGap = 0.14) => {
    for (let tries = 0; tries < 20; tries++) {
      const d = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
      if (keepOut.some((q) => q.angleTo(d) < minGap)) continue;
      const st = { pos: d, fwd: northTangent(d) }; turn(st, r() * 6.28);
      placeOnSphere(obj, st, R); group.add(obj); return;
    }
  };
  const dc = era.decor || {};
  for (let i = 0; i < Math.round((dc.trees || 0) * k); i++) decorPlace(buildTree(r), 0.1);
  for (let i = 0; i < Math.round((dc.rocks || 0) * k); i++) decorPlace(buildRock(r), 0.08);
  for (let i = 0; i < Math.round((dc.huts || 0) * (LITE ? 0.6 : 1)); i++) decorPlace(buildHut(r), 0.22);
  for (let i = 0; i < (LITE ? 4 : 10); i++) decorPlace(buildCrystals(r, !LITE), 0.1);
  let fire = null;
  if (dc.campfire) {
    fire = buildCampfire();
    placeOnSphere(fire, { pos: firePos, fwd: northTangent(firePos) }, R); group.add(fire);
  }

  // Stationen
  const done = loadDone(era);
  const stations = era.stations.map((s, i) => {
    const m = buildStation(era.colors.accent); const pos = stationPos[i];
    placeOnSphere(m, { pos, fwd: northTangent(pos) }, R); group.add(m);
    const o = { mesh: m, pos, done: done.includes(i), i };
    if (o.done) tintStation(m.userData, '#7dff9a');
    return o;
  });

  // Figur
  const hero = buildHero(era.heroColors); group.add(hero);
  player.pos.copy(spawnPos); player.fwd.copy(northTangent(spawnPos)); player.phase = 0;
  camCtl.yaw = camCtl.pitch = 0; camState.init = false;

  // Begegnungen
  const mammoths = [];
  (era.encounters || []).filter((e) => e.type === 'mammoth').forEach((e) => {
    const sp = stationPos[e.nearStation || 0] || stationPos[0];
    const st = { pos: sp.clone(), fwd: northTangent(sp) };
    moveOnSphere(st, 0.12);
    const obj = buildMammoth(); group.add(obj);
    mammoths.push({ st, obj, anchor: sp, radius: e.radius || 0.3, text: e.text, t: 0, turnDir: 0, phase: 0 });
  });
  const spirits = (era.spirits || []).map((s) => {
    const pos = latLon(s.lat, s.lon);
    const g = new THREE.Group();
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(LITE ? 0.5 : 0.38, 1), new THREE.MeshBasicMaterial({ color: '#e8fbff' })); g.add(core);
    if (!LITE) { g.add(glowSprite('#9fe8ff', 4.4)); g.add(glowSprite('#ff9ae6', 7, 0.35)); }
    else g.add(new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), new THREE.MeshBasicMaterial({ color: '#9fe8ff', transparent: true, opacity: 0.3, depthWrite: false })));
    const hit = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.userData.spirit = true; g.add(hit);
    group.add(g);
    return { pos, obj: g, hit, text: s.text, phase: Math.random() * 6 };
  });

  // Glühwürmchen / magische Funken rund um die Figur (nicht im Lite-Modus)
  let flies = null;
  if (!LITE) {
    const N = 70, arr = new Float32Array(N * 3), colArr = new Float32Array(N * 3), st = [];
    const pal = [new THREE.Color('#ffd877'), new THREE.Color('#7ff5e6'), new THREE.Color('#ff9ae6')];
    for (let i = 0; i < N; i++) { const c = pal[i % 3]; colArr.set([c.r, c.g, c.b], i * 3); st.push({ v: new THREE.Vector3(), ph: Math.random() * 6, h: 0.8 + Math.random() * 5 }); }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(arr, 3)); fg.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    const pts = new THREE.Points(fg, new THREE.PointsMaterial({ map: glowTex(), vertexColors: true, size: 0.32, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    pts.frustumCulled = false; group.add(pts); flies = { pts, st, arr, N, seeded: false };
  }

  world = { group, R, sun, fill, planet, hero, fire, stations, mammoths, spirits, flies, era, done };
  currentEra = era;
  $('hudEra').textContent = era.name;
  updateStationHud();
}

// ---------- HUD ----------
const bubble = $('bubble');
let bubbleUntil = 0;
function updateStationHud() {
  const n = world.stations.filter((s) => s.done).length;
  $('hudStations').textContent = 'Stationen ' + n + '/3';
  $('hudUnlock').hidden = n < (world.era.unlockRule?.count || 3);
  document.querySelectorAll('#pips i').forEach((el, i) => el.classList.toggle('on', i < n));
}
function baseHint() {
  return IS_TOUCH ? 'Joystick laufen · rechts ziehen = Kamera · Lichtkugel = Schiff' : 'WASD / Pfeiltasten laufen · Maus ziehen = Kamera · E ansprechen · B / Esc = Schiff';
}
$('hudHint').textContent = baseHint();

const _v = new THREE.Vector3();
function showBubbleAt(obj3d, text, yOff) {
  obj3d.getWorldPosition(_v);
  const up = _v.clone().normalize(); _v.addScaledVector(up, yOff);
  _v.project(camera);
  if (_v.z > 1 || _v.z < -1) { bubble.style.display = 'none'; return; }
  const x = (_v.x * 0.5 + 0.5) * window.innerWidth, y = (-_v.y * 0.5 + 0.5) * window.innerHeight;
  bubble.textContent = text; bubble.style.display = 'block';
  bubble.style.left = Math.max(130, Math.min(window.innerWidth - 130, x)) + 'px';
  bubble.style.top = Math.max(60, y) + 'px';
}

// ---------- Eingabe ----------
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyB') { if (!e.repeat) { toggleShip(); } e.preventDefault(); return; }
  if (overlayOpen) return;
  if (e.code === 'KeyE' && !e.repeat) { talkSpirit(); return; }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) { keys.add(e.code); e.preventDefault(); }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

const joyEl = $('joy'), knob = $('joyKnob');
if (IS_TOUCH) joyEl.classList.add('on');
function joyMove(e) {
  const r = joyEl.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2);
  const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
  joy.x = Math.abs(dx) < 0.12 ? 0 : dx; joy.y = Math.abs(dy) < 0.12 ? 0 : -dy;
  knob.style.transform = `translate(${dx * r.width * 0.3}px, ${dy * r.height * 0.3}px)`;
}
function joyEnd(e) { if (e.pointerId !== joy.id) return; joy.id = null; joy.x = joy.y = 0; knob.style.transform = ''; e.preventDefault(); }
joyEl.addEventListener('pointerdown', (e) => { e.preventDefault(); joy.id = e.pointerId; try { joyEl.setPointerCapture(e.pointerId); } catch { /* */ } joyMove(e); });
joyEl.addEventListener('pointermove', (e) => { if (e.pointerId === joy.id) { e.preventDefault(); joyMove(e); } });
joyEl.addEventListener('pointerup', joyEnd); joyEl.addEventListener('pointercancel', joyEnd);
['touchstart', 'touchmove'].forEach((t) => joyEl.addEventListener(t, (e) => e.preventDefault(), { passive: false }));

// Kamera ziehen (rechte Bildschirmhälfte bzw. Maus) + Tippen auf den Spirit
const ray = new THREE.Raycaster(); const ptr = new THREE.Vector2();
const drag = { id: null, x: 0, y: 0, sx: 0, sy: 0, moved: 0 };
function tapAt(x, y) {
  if (overlayOpen || !world) return;
  ptr.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hits = ray.intersectObjects(world.spirits.map((s) => s.hit), false);
  if (hits.length) talkSpirit();
}
const gameEl = $('game');
gameEl.addEventListener('pointerdown', (e) => {
  if (overlayOpen || !world) return;
  const allowed = e.pointerType === 'mouse' || e.clientX > window.innerWidth * 0.5;
  drag.sx = e.clientX; drag.sy = e.clientY; drag.moved = 0;
  if (allowed && drag.id === null) { drag.id = e.pointerId; drag.x = e.clientX; drag.y = e.clientY; try { gameEl.setPointerCapture(e.pointerId); } catch { /* */ } }
  else if (!allowed) tapAt(e.clientX, e.clientY);
});
gameEl.addEventListener('pointermove', (e) => {
  if (e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
  camCtl.yaw -= dx * 0.0065; camCtl.pitch = Math.max(-0.3, Math.min(0.9, camCtl.pitch + dy * 0.004)); camCtl.idle = 0;
});
function dragEnd(e) {
  if (e.pointerId !== drag.id) return;
  drag.id = null; camCtl.idle = 0;
  if (e.type === 'pointerup' && drag.moved < 10) tapAt(e.clientX, e.clientY);
}
gameEl.addEventListener('pointerup', dragEnd); gameEl.addEventListener('pointercancel', dragEnd);
gameEl.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
$('talk').addEventListener('click', () => talkSpirit());

function nearestSpirit(maxDist) {
  if (!world) return null; let best = null, bd = maxDist;
  const pw = player.pos.clone().multiplyScalar(world.R);
  world.spirits.forEach((s) => { const d = s.obj.position.distanceTo(pw); if (d < bd) { bd = d; best = s; } });
  return best;
}
function talkSpirit() {
  const s = nearestSpirit(9); if (!s || overlayOpen) return;
  s.talk = performance.now() + 6000;
}

// Vollbild (wo der Browser es erlaubt; iPhone-Safari nicht -> Knopf bleibt versteckt)
const fsBtn = $('fs');
const fsEl = document.documentElement;
const canFs = !!(fsEl.requestFullscreen || fsEl.webkitRequestFullscreen);
const standalone = matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || window.navigator.standalone === true;
if (canFs && !standalone) {
  fsBtn.hidden = false;
  fsBtn.addEventListener('click', () => {
    const on = document.fullscreenElement || document.webkitFullscreenElement;
    try { if (on) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } else { const p = (fsEl.requestFullscreen || fsEl.webkitRequestFullscreen).call(fsEl); if (p && p.catch) p.catch(() => {}); } } catch { /* */ }
  });
  const upd = () => { const on = !!(document.fullscreenElement || document.webkitFullscreenElement); fsBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); fsBtn.setAttribute('aria-label', on ? 'Vollbild beenden' : 'Vollbild'); setTimeout(resize, 150); };
  document.addEventListener('fullscreenchange', upd); document.addEventListener('webkitfullscreenchange', upd);
}

// ---------- Schiff-Overlay ----------
const ship = $('ship'), orb = $('orb');
function renderEras() {
  const ul = $('eras'); ul.innerHTML = '';
  AGES.forEach((a) => {
    const li = document.createElement('li'); const b = document.createElement('button'); b.type = 'button';
    const play = a.status === 'spielbar';
    b.innerHTML = '<span></span><span class="st"></span>';
    b.firstChild.textContent = a.order + '. ' + a.name; b.lastChild.textContent = a.status;
    if (play) b.classList.add('play'); else { b.disabled = true; b.setAttribute('aria-disabled', 'true'); }
    if (currentEra && currentEra.id === a.id) { b.classList.add('current'); li.classList.add('cur'); }
    if (play) b.addEventListener('click', () => { if (!currentEra || currentEra.id !== a.id) buildWorld(a); closeShip(); });
    li.appendChild(b); ul.appendChild(li);
  });
}
function openShip() { overlayOpen = true; keys.clear(); joy.x = joy.y = 0; drag.id = null; renderEras(); ship.classList.add('open'); bubble.style.display = 'none'; const f = ship.querySelector('button:not(:disabled)'); (f || $('closeShip')).focus(); }
function closeShip() { overlayOpen = false; ship.classList.remove('open'); orb.focus({ preventScroll: true }); }
function toggleShip() { overlayOpen ? closeShip() : openShip(); }
orb.addEventListener('click', openShip);
$('closeShip').addEventListener('click', closeShip);
ship.addEventListener('keydown', (e) => { // Fokus im Overlay halten
  if (e.key !== 'Tab') return;
  const f = [...ship.querySelectorAll('button:not(:disabled)')]; if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

// ---------- Update-Schleife ----------
const clock = new THREE.Clock();
const WALK_SPEED = 6.5, TURN_SPEED = 2.2;
let flickerT = 0;

function updatePlayer(dt, t) {
  let fwdIn = 0, turnIn = 0;
  if (!overlayOpen) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) fwdIn += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) fwdIn -= 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) turnIn += 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) turnIn -= 1;
    fwdIn += joy.y; turnIn -= joy.x;
  }
  fwdIn = Math.max(-1, Math.min(1, fwdIn)); turnIn = Math.max(-1, Math.min(1, turnIn));
  if (player.mode === 'walk') {
    if (turnIn) turn(player, turnIn * TURN_SPEED * dt);
    if (fwdIn) moveOnSphere(player, (fwdIn * WALK_SPEED * (fwdIn < 0 ? 0.5 : 1) * dt) / world.R);
  } // 'ride' und 'fly': noch nicht umgesetzt
  player.moving = fwdIn !== 0;
  player.phase += dt * 9 * Math.abs(fwdIn);
  animateHero(world.hero, player.phase, Math.abs(fwdIn), t);
  placeOnSphere(world.hero, player, world.R);
}

const _fr = new THREE.Vector3();
function updateCamera(dt, snap) {
  const R = world.R; const p = player.pos;
  const heroPos = p.clone().multiplyScalar(R);
  // Kamera-Drehung kehrt nach kurzer Ruhe sanft hinter die Figur zurück
  if (drag.id === null) { camCtl.idle += dt; if (camCtl.idle > 2.5) { const d = Math.exp(-dt * 2.2); camCtl.yaw *= d; camCtl.pitch *= d; } }
  _fr.copy(player.fwd).applyAxisAngle(p, camCtl.yaw);
  const h = 6.6 + camCtl.pitch * 7, back = 11.5 - camCtl.pitch * 3;
  const want = heroPos.clone().addScaledVector(p, h).addScaledVector(_fr, -back);
  const k = snap ? 1 : 1 - Math.exp(-dt * 6);
  if (!camState.init || snap) { camState.pos.copy(want); camState.up.copy(p); camState.init = true; }
  camState.pos.lerp(want, k); camState.up.lerp(p, k).normalize();
  camera.position.copy(camState.pos); camera.up.copy(camState.up);
  camera.lookAt(heroPos.clone().addScaledVector(p, 1.6).addScaledVector(_fr, 3));
}

const _up = new THREE.Vector3(), _lf = new THREE.Vector3(), _hp = new THREE.Vector3();
function updateLights(t, dt) {
  const w = world; _hp.copy(player.pos).multiplyScalar(w.R);
  // Hauptlicht kommt von hinten-links-oben relativ zur Figur (immer gut sichtbar), Füll-Licht von vorn-rechts
  _up.copy(player.pos); _lf.crossVectors(_up, player.fwd);
  w.sun.position.copy(_hp).addScaledVector(_up, 38).addScaledVector(player.fwd, -16).addScaledVector(_lf, 14); w.sun.target.position.copy(_hp);
  w.fill.position.copy(_hp).addScaledVector(_up, 15).addScaledVector(player.fwd, 25).addScaledVector(_lf, -18); w.fill.target.position.copy(_hp);
  if (w.fire) {
    const u = w.fire.userData; flickerT += 0.016;
    const f = 0.75 + Math.sin(t * 17) * 0.12 + Math.sin(t * 29.3) * 0.08 + Math.random() * 0.08;
    u.light.intensity = 25 * f; u.flame.scale.set(1, 0.8 + f * 0.4, 1); u.flame.rotation.y = t * 2;
    if (u.glow) u.glow.scale.setScalar(5 + f * 1.6);
  }
  const fl = w.flies;
  if (fl) {
    const a = fl.arr;
    for (let i = 0; i < fl.N; i++) {
      const s = fl.st[i]; const o = i * 3;
      let dx = a[o] - _hp.x, dy = a[o + 1] - _hp.y, dz = a[o + 2] - _hp.z;
      if (!fl.seeded || dx * dx + dy * dy + dz * dz > 24 * 24) {
        // neu streuen: zufällige Tangentialrichtung um die Figur
        _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5); _v.addScaledVector(_up, -_v.dot(_up)).normalize().multiplyScalar(2 + Math.random() * 18);
        _v.add(_hp).normalize().multiplyScalar(w.R + s.h); a[o] = _v.x; a[o + 1] = _v.y; a[o + 2] = _v.z;
      } else {
        const ph = t * 0.7 + s.ph;
        a[o] += Math.cos(ph * 1.3) * 0.35 * dt; a[o + 1] += Math.sin(ph) * 0.35 * dt; a[o + 2] += Math.cos(ph * 0.8 + 1) * 0.35 * dt;
      }
    }
    fl.seeded = true; fl.pts.geometry.attributes.position.needsUpdate = true;
  }
}

function updateStations(t) {
  const hp = player.pos.clone().multiplyScalar(world.R);
  world.stations.forEach((s) => {
    const u = s.mesh.userData; u.gem.rotation.y = t * 1.5; u.gem.position.y = 2.2 + Math.sin(t * 2 + s.i) * 0.18; u.ring.scale.setScalar(1 + Math.sin(t * 3 + s.i) * 0.04);
    u.runes.rotation.z = t * 0.25; u.runes.material.opacity = 0.75 + Math.sin(t * 2.4 + s.i) * 0.2;
    if (u.sprite) u.sprite.position.y = u.gem.position.y;
    if (u.spark) {
      const a = u.spark.geometry.attributes.position.array;
      for (let i = 0; i < 18; i++) { const ph = (t * 0.45 + i / 18) % 1; const ang = i * 2.4 + t * 0.6; const rr = 1.5 * (1 - ph * 0.7); a[i * 3] = Math.cos(ang) * rr; a[i * 3 + 1] = 0.7 + ph * 5; a[i * 3 + 2] = Math.sin(ang) * rr; }
      u.spark.geometry.attributes.position.needsUpdate = true;
    }
    if (!s.done) {
      const d = s.mesh.position.distanceTo(hp);
      if (d < 3.6) {
        s.done = true; tintStation(u, '#7dff9a'); world.done = world.stations.filter((x) => x.done).map((x) => x.i);
        saveDone(world.era, world.done); updateStationHud();
        $('hudHint').textContent = 'Station ' + (s.i + 1) + ' erreicht!';
        setTimeout(() => { $('hudHint').textContent = baseHint(); }, 3000);
      }
    }
  });
}

function updateEncounters(dt, t) {
  const hp = player.pos.clone().multiplyScalar(world.R);
  let showText = null, showObj = null, yOff = 0;
  world.mammoths.forEach((m) => {
    // Wandern: zufällige Kurven, Rückkehr in die Nähe der Station
    m.t -= dt; if (m.t <= 0) { m.t = 2 + Math.random() * 3; m.turnDir = (Math.random() - 0.5) * 1.2; }
    const away = m.st.pos.angleTo(m.anchor);
    if (away > m.radius) {
      const toA = m.anchor.clone().addScaledVector(m.st.pos, -m.anchor.dot(m.st.pos)).normalize();
      m.turnDir = new THREE.Vector3().crossVectors(m.st.fwd, toA).dot(m.st.pos) > 0 ? 0.8 : -0.8;
    }
    turn(m.st, m.turnDir * dt); moveOnSphere(m.st, (1.6 * dt) / world.R);
    m.phase += dt * 3.5;
    m.obj.userData.legs.forEach((l, i) => { l.rotation.x = Math.sin(m.phase + (i % 2 ? Math.PI : 0) + (i > 1 ? 1.2 : 0)) * 0.35; });
    placeOnSphere(m.obj, m.st, world.R);
    const d = m.obj.position.distanceTo(hp);
    if (d < 11 && !showText) { showText = m.text; showObj = m.obj; yOff = 7; }
  });
  let talk = false;
  world.spirits.forEach((s) => {
    const base = s.pos.clone().multiplyScalar(world.R + 2.4 + Math.sin(t * 1.6 + s.phase) * 0.4);
    s.obj.position.copy(base); s.obj.scale.setScalar(1 + Math.sin(t * 3 + s.phase) * 0.08);
    const d = base.distanceTo(hp);
    if (d < 9) talk = true;
    if (s.talk && performance.now() < s.talk && d < 14) { showText = s.text; showObj = s.obj; yOff = 1.8; }
  });
  $('talk').classList.toggle('on', talk && !overlayOpen);
  if (talk && !overlayOpen) $('hudHint').textContent = IS_TOUCH ? 'Geist in der Nähe: Knopf „E“ tippen' : 'Geist in der Nähe: E drücken oder anklicken';
  else if (!talk && !$('hudHint').textContent.startsWith('Station')) $('hudHint').textContent = baseHint();
  if (showText && !overlayOpen) showBubbleAt(showObj, showText, yOff); else bubble.style.display = 'none';
}

let first = true;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05); const t = clock.elapsedTime;
  if (!world) return;
  updatePlayer(dt, t); updateCamera(dt, first); first = false;
  updateLights(t, dt); updateStations(t); updateEncounters(dt, t);
  renderer.render(scene, camera);
}

// Lesender Testzugriff (nur lokal nützlich)
if (new URLSearchParams(location.search).has('test')) window.__raumschiff = {
  get ready() { return !!world; },
  get pos() { return player.pos.toArray(); },
  get fwd() { return player.fwd.toArray(); },
  get lite() { return LITE; },
  get stationsDone() { return world ? world.stations.filter((s) => s.done).length : 0; },
  get mode() { return player.mode; },
  get camYaw() { return camCtl.yaw; },
  teleportToStation(i) { const s = world.stations[i]; player.pos.copy(s.pos); player.fwd.copy(northTangent(s.pos)); },
  teleportNear(kind) { if (kind === 'spirit') { const s = world.spirits[0]; player.pos.copy(s.pos); player.fwd.copy(northTangent(s.pos)); moveOnSphere(player, -4 / world.R); } else { const m = world.mammoths[0]; player.pos.copy(m.st.pos); player.fwd.copy(m.st.fwd); moveOnSphere(player, -9 / world.R); } },
};

loadAges().then(() => {
  const start = AGES.find((a) => a.status === 'spielbar');
  if (!start) throw new Error('Kein spielbares Zeitalter');
  buildWorld(start); frame();
}).catch((e) => { console.error(e); $('hudHint').textContent = 'Fehler beim Laden der Daten.'; });

// Service Worker (nur über http/https, relativ zum Ordner der Seite)
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => { /* optional */ }); });
}
