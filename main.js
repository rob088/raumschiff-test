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
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, metalness: 0, ...o });
function mesh(geo, m, x = 0, y = 0, z = 0) { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = !LITE; return me; }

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
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));
if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
resize();
['gesturestart', 'gesturechange'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault()));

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

// ---------- Figur ----------
function buildHero(c) {
  const g = new THREE.Group();
  const skin = mat(c.skin), cloth = mat(c.cloth), acc = mat(c.accent);
  const body = new THREE.Group(); g.add(body);
  const torso = mesh(new THREE.BoxGeometry(0.8, 0.95, 0.45), cloth, 0, 1.55, 0); body.add(torso);
  const belt = mesh(new THREE.BoxGeometry(0.84, 0.14, 0.49), acc, 0, 1.18, 0); body.add(belt);
  const head = mesh(new THREE.IcosahedronGeometry(0.34, 1), skin, 0, 2.3, 0); body.add(head);
  const hair = mesh(new THREE.SphereGeometry(0.36, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55), mat('#3b2a1c'), 0, 2.33, -0.03); body.add(hair);
  const nose = mesh(new THREE.BoxGeometry(0.08, 0.08, 0.1), skin, 0, 2.28, 0.34); body.add(nose);
  function limb(w, h, color, x, y) { const p = new THREE.Group(); p.position.set(x, y, 0); const m = mesh(new THREE.BoxGeometry(w, h, w), color, 0, -h / 2, 0); p.add(m); body.add(p); return p; }
  const armL = limb(0.24, 0.85, skin, -0.54, 1.95), armR = limb(0.24, 0.85, skin, 0.54, 1.95);
  const legL = limb(0.3, 0.95, cloth, -0.2, 1.05), legR = limb(0.3, 0.95, cloth, 0.2, 1.05);
  g.userData = { body, armL, armR, legL, legR };
  return g;
}
function animateHero(h, phase, amt) {
  const u = h.userData, s = Math.sin(phase) * 0.9 * amt;
  u.legL.rotation.x = s; u.legR.rotation.x = -s;
  u.armL.rotation.x = -s * 0.8; u.armR.rotation.x = s * 0.8;
  u.body.position.y = Math.abs(Math.cos(phase)) * 0.07 * amt;
}

// ---------- Dekor ----------
function buildTree(r) {
  const g = new THREE.Group(); const s = 0.8 + r() * 0.8;
  g.add(mesh(new THREE.CylinderGeometry(0.22, 0.32, 2.2, 6), mat('#6b4a2b'), 0, 1.1, 0));
  const leaf = mat(new THREE.Color().setHSL(0.27 + r() * 0.06, 0.45, 0.28 + r() * 0.08));
  g.add(mesh(new THREE.ConeGeometry(1.5, 2.6, 7), leaf, 0, 3.3, 0));
  g.add(mesh(new THREE.ConeGeometry(1.1, 2.0, 7), leaf, 0, 4.5, 0));
  g.scale.setScalar(s); return g;
}
function buildRock(r) {
  const s = 0.5 + r() * 1.1;
  const m = mesh(new THREE.DodecahedronGeometry(1, 0), mat(new THREE.Color().setHSL(0.08, 0.05, 0.4 + r() * 0.15)), 0, 0.3 * s, 0);
  m.scale.set(s * (1 + r() * 0.5), s * 0.7, s * (1 + r() * 0.4)); m.rotation.y = r() * 6; return m;
}
function buildHut(r) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(1.6, 1.8, 1.6, 8), mat('#a8824f'), 0, 0.8, 0));
  g.add(mesh(new THREE.ConeGeometry(2.3, 1.9, 8), mat('#7a5a30'), 0, 2.5, 0));
  const door = mesh(new THREE.BoxGeometry(0.7, 1.1, 0.2), mat('#2a1c10'), 0, 0.55, 1.72); g.add(door);
  g.scale.setScalar(0.9 + r() * 0.3); return g;
}
function buildCampfire() {
  const g = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const st = mesh(new THREE.DodecahedronGeometry(0.28, 0), mat('#777'), Math.cos(a) * 0.9, 0.15, Math.sin(a) * 0.9); g.add(st);
  }
  for (let i = 0; i < 3; i++) { const l = mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.3, 5), mat('#5a3a1e'), 0, 0.25, 0); l.rotation.set(Math.PI / 2 - 0.3, i * 2.1, 0); g.add(l); }
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffb02e' });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.4, 6), flameMat); flame.position.y = 0.95; g.add(flame);
  const light = new THREE.PointLight('#ff9a3c', 25, 22, 1.6); light.position.y = 1.4; g.add(light);
  g.userData = { flame, light };
  return g;
}
function buildStation(accent) {
  const g = new THREE.Group();
  const emis = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.75 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.15, 8, 24), emis); ring.rotation.x = Math.PI / 2; ring.position.y = 0.2; g.add(ring);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.9, 6, 12, 1, true), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.y = 3; g.add(beam);
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), emis); gem.position.y = 1.8; g.add(gem);
  g.userData = { ring, gem, emis, beam };
  return g;
}
function glowSprite(color, size) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sp.scale.setScalar(size); return sp;
}

// ---------- Mammut ----------
function buildMammoth() {
  const g = new THREE.Group();
  const fur = mat('#6b4a32'), dark = mat('#4a3322'), ivory = mat('#f2ead2');
  const body = mesh(new THREE.IcosahedronGeometry(1, 1), fur, 0, 2.3, 0); body.scale.set(1.25, 1.2, 1.9); g.add(body);
  const hump = mesh(new THREE.IcosahedronGeometry(0.9, 1), dark, 0, 3.3, 0.5); g.add(hump);
  const head = mesh(new THREE.IcosahedronGeometry(0.95, 1), fur, 0, 2.7, 2.1); head.scale.set(1, 1.1, 1); g.add(head);
  const trunk = mesh(new THREE.CylinderGeometry(0.3, 0.16, 2.2, 6), dark, 0, 1.7, 2.95); trunk.rotation.x = -0.25; g.add(trunk);
  [-1, 1].forEach((s) => {
    const tusk = mesh(new THREE.ConeGeometry(0.14, 2.0, 5), ivory, s * 0.7, 2.05, 2.7); tusk.rotation.set(-1.1, 0, s * 0.35); g.add(tusk);
    const ear = mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.1, 6), dark, s * 1.0, 2.9, 1.8); ear.rotation.z = Math.PI / 2; ear.rotation.y = s * 0.3; g.add(ear);
    const eye = mesh(new THREE.SphereGeometry(0.08, 5, 4), mat('#111'), s * 0.5, 3.0, 2.95); g.add(eye);
  });
  const legs = [];
  [[-0.75, -1.1], [0.75, -1.1], [-0.75, 1.1], [0.75, 1.1]].forEach(([x, z]) => {
    const p = new THREE.Group(); p.position.set(x, 1.7, z);
    p.add(mesh(new THREE.CylinderGeometry(0.4, 0.34, 1.7, 6), dark, 0, -0.85, 0)); g.add(p); legs.push(p);
  });
  g.userData = { legs };
  g.scale.setScalar(0.95);
  return g;
}

// ---------- Welt bauen ----------
function disposeWorld() {
  if (!world) return;
  scene.remove(world.group);
  world.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); } });
  world = null;
}
function storageKey(era) { return 'raumschiff.stationen.' + era.id; }
function loadDone(era) { try { const a = JSON.parse(localStorage.getItem(storageKey(era)) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
function saveDone(era, a) { try { localStorage.setItem(storageKey(era), JSON.stringify(a)); } catch { /* ignorieren */ } }

function buildWorld(era) {
  disposeWorld();
  const R = era.planetRadius || 28;
  const group = new THREE.Group(); scene.add(group);
  const sky = new THREE.Color(era.colors.sky);
  scene.background = sky; scene.fog = new THREE.Fog(sky, 40, 120);

  // Licht
  group.add(new THREE.HemisphereLight(0xffffff, new THREE.Color(era.colors.ground).multiplyScalar(0.5), 1.1));
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.0); group.add(sun); group.add(sun.target);
  if (!LITE) {
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera; sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 120;
    sun.shadow.bias = -0.0005;
  }

  // Planet (Flat-Shading + Vertexfarben, ohne Verschiebung -> Figur steht exakt auf der Oberfläche)
  const geo = new THREE.IcosahedronGeometry(R, LITE ? 4 : 5);
  const cols = []; const base = new THREE.Color(era.colors.ground); const pr = rng(7); const p = geo.attributes.position; const tmp = new THREE.Color();
  const faceTint = [];
  for (let i = 0; i < p.count; i += 3) { const t = 0.85 + pr() * 0.3; faceTint.push(t); }
  for (let i = 0; i < p.count; i++) { const t = faceTint[Math.floor(i / 3)]; tmp.copy(base).multiplyScalar(t); cols.push(tmp.r, tmp.g, tmp.b); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const planet = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
  planet.receiveShadow = !LITE; group.add(planet);

  // Sterne
  const sr = rng(3), sp = [];
  for (let i = 0; i < (LITE ? 80 : 200); i++) { const v = new THREE.Vector3(sr() - 0.5, sr() - 0.5, sr() - 0.5).normalize().multiplyScalar(180); sp.push(v.x, v.y, v.z); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  group.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.7 })));

  const spawnPos = latLon(era.spawn.lat, era.spawn.lon);
  const stationPos = era.stations.map((s) => latLon(s.lat, s.lon));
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
  let fire = null;
  if (dc.campfire) {
    fire = buildCampfire(); const fp = latLon(dc.campfire.lat, dc.campfire.lon);
    placeOnSphere(fire, { pos: fp, fwd: northTangent(fp) }, R); group.add(fire);
  }

  // Stationen
  const done = loadDone(era);
  const stations = era.stations.map((s, i) => {
    const m = buildStation(era.colors.accent); const pos = stationPos[i];
    placeOnSphere(m, { pos, fwd: northTangent(pos) }, R); group.add(m);
    const o = { mesh: m, pos, done: done.includes(i), i };
    if (o.done) m.userData.emis.color.set('#7dff9a');
    return o;
  });

  // Figur
  const hero = buildHero(era.heroColors); group.add(hero);
  player.pos.copy(spawnPos); player.fwd.copy(northTangent(spawnPos)); player.phase = 0;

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
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 1), new THREE.MeshBasicMaterial({ color: '#e8fbff' })); g.add(core);
    g.add(glowSprite('#aee8ff', 3.2));
    const hit = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.userData.spirit = true; g.add(hit);
    group.add(g);
    return { pos, obj: g, hit, text: s.text, phase: Math.random() * 6 };
  });

  world = { group, R, sun, planet, hero, fire, stations, mammoths, spirits, era, done };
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
}
function baseHint() {
  return IS_TOUCH ? 'Joystick links zum Laufen · Lichtkugel unten = Schiff' : 'WASD / Pfeiltasten laufen · E ansprechen · B / Esc = Schiff';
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

// Tippen auf den Spirit
const ray = new THREE.Raycaster(); const ptr = new THREE.Vector2();
$('game').addEventListener('pointerdown', (e) => {
  if (overlayOpen || !world) return;
  ptr.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hits = ray.intersectObjects(world.spirits.map((s) => s.hit), false);
  if (hits.length) talkSpirit();
});
$('game').addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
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
    if (currentEra && currentEra.id === a.id) b.classList.add('current');
    if (play) b.addEventListener('click', () => { if (!currentEra || currentEra.id !== a.id) buildWorld(a); closeShip(); });
    li.appendChild(b); ul.appendChild(li);
  });
}
function openShip() { overlayOpen = true; keys.clear(); joy.x = joy.y = 0; renderEras(); ship.classList.add('open'); bubble.style.display = 'none'; const f = ship.querySelector('button:not(:disabled)'); (f || $('closeShip')).focus(); }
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

function updatePlayer(dt) {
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
  animateHero(world.hero, player.phase, Math.abs(fwdIn));
  placeOnSphere(world.hero, player, world.R);
}

function updateCamera(dt, snap) {
  const R = world.R; const p = player.pos;
  const heroPos = p.clone().multiplyScalar(R);
  const want = heroPos.clone().addScaledVector(p, 5.2).addScaledVector(player.fwd, -9);
  const k = snap ? 1 : 1 - Math.exp(-dt * 5);
  if (!camState.init || snap) { camState.pos.copy(want); camState.up.copy(p); camState.init = true; }
  camState.pos.lerp(want, k); camState.up.lerp(p, k).normalize();
  camera.position.copy(camState.pos); camera.up.copy(camState.up);
  camera.lookAt(heroPos.clone().addScaledVector(p, 1.4).addScaledVector(player.fwd, 3));
}

function updateLights(t) {
  const w = world; const hp = player.pos.clone().multiplyScalar(w.R);
  w.sun.position.copy(hp).add(new THREE.Vector3(25, 40, 20)); w.sun.target.position.copy(hp);
  if (w.fire) {
    const u = w.fire.userData; flickerT += 0.016;
    const f = 0.75 + Math.sin(t * 17) * 0.12 + Math.sin(t * 29.3) * 0.08 + Math.random() * 0.08;
    u.light.intensity = 25 * f; u.flame.scale.set(1, 0.8 + f * 0.4, 1); u.flame.rotation.y = t * 2;
  }
}

function updateStations(t) {
  const hp = player.pos.clone().multiplyScalar(world.R);
  world.stations.forEach((s) => {
    const u = s.mesh.userData; u.gem.rotation.y = t * 1.5; u.gem.position.y = 1.8 + Math.sin(t * 2 + s.i) * 0.15; u.ring.scale.setScalar(1 + Math.sin(t * 3 + s.i) * 0.05);
    if (!s.done) {
      const d = s.mesh.position.distanceTo(hp);
      if (d < 3.6) {
        s.done = true; u.emis.color.set('#7dff9a'); world.done = world.stations.filter((x) => x.done).map((x) => x.i);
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
  if (talk && !overlayOpen) $('hudHint').textContent = IS_TOUCH ? 'Geist in der Nähe: „Ansprechen“ tippen' : 'Geist in der Nähe: E drücken oder anklicken';
  else if (!talk && !$('hudHint').textContent.startsWith('Station')) $('hudHint').textContent = baseHint();
  if (showText && !overlayOpen) showBubbleAt(showObj, showText, yOff); else bubble.style.display = 'none';
}

let first = true;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05); const t = clock.elapsedTime;
  if (!world) return;
  updatePlayer(dt); updateCamera(dt, first); first = false;
  updateLights(t); updateStations(t); updateEncounters(dt, t);
  renderer.render(scene, camera);
}

loadAges().then(() => {
  const start = AGES.find((a) => a.status === 'spielbar');
  if (!start) throw new Error('Kein spielbares Zeitalter');
  buildWorld(start); frame();
}).catch((e) => { console.error(e); $('hudHint').textContent = 'Fehler beim Laden der Daten.'; });
