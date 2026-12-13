// Tilt Flight: big-screen game.
// Free flight over Paris (OpenStreetMap), steered by tilting a phone.
// Free Flight, Rings and Race all happen in Paris (courses in paris-courses.js).
import * as THREE from 'three';
import { createParis } from './paris-scene.js';
import { RING_RADIUS, RING_HIT_RADIUS, GATE_RADIUS, GATE_HIT_RADIUS } from './world.js';
import { buildParisCourses } from './paris-courses.js';
import { createAudio } from './audio.js';
import { createHorizon, HAZE } from './horizon.js';
import {
  draftSpeed, CRUISE_SPEED, MAX_BANK, MAX_PITCH, PLANE_RADIUS, RESPAWN_WAIT, CRASH_SHOW, PROTECT_TIME, RIVALS, RIVAL_SKILLS, SKILL_ORDER,
  stepPlane, wrapAngle, createRace, stepRace, trackPlayer, resetPlayerProgress, standings, gridSpot, prepareCourse,
  PLANES, PLANE_ORDER, MAX_PLANE_RADIUS, bounce, RACE_LIMIT,
} from './race.js';
import { makeRunway, STRIP_FROM, STRIP_TO, STRIP_HALF } from './runway.js';
import { createFreeBots, stepFreeBots, botVisible, PERSONALITIES } from './freebots.js';

// ---------------------------------------------------------------------------
// Tuning (from the PRD; adjust after playtesting)
// ---------------------------------------------------------------------------
const TILT_GAIN = 1.5;            // pitch: phone degrees -> plane degrees
const DEADZONE = 3;               // phone degrees ignored around level

// v1.1 turning
const LEVEL_ASSIST_ZONE = 8;      // phone within 8 degrees of centered = wings level
// Phone rotation (degrees past the dead zone) that gives a full 60 degree bank.
const SENSITIVITY = {
  low: { label: 'Low', fullTurn: 85 },
  medium: { label: 'Medium', fullTurn: 70 },
  high: { label: 'High', fullTurn: 55 },
};
const SENSITIVITY_ORDER = ['low', 'medium', 'high'];
const SENSITIVITY_KEY = 'tiltflight.sensitivity.v1';
const RECORDS_KEY = 'tiltflight.records.v7';
const GHOST_SETTING_KEY = 'tiltflight.ghost-on.v1';
const GHOST_SAMPLE = 0.1;         // s between recorded ghost frames
const RIVAL_SKILL_KEY = 'tiltflight.rival-skill.v1';
const PLANE_KEY = 'tiltflight.plane.v1';
const BOTS_KEY = 'tiltflight.bots.v1'; // Free Flight bots on/off
// Saved-data version per course: Alley Run and Tower Gates changed in v4.
const COURSE_VER = { seine: 3, marais: 1, canopy: 1, tower: 2 };

// Planes, takeoff and landing: every score starts again (once).
try {
  if (!localStorage.getItem('tiltflight.reset.v7')) {
    Object.keys(localStorage).filter((k) => /^tiltflight\.(records|trial|ghost|race|racelist)\./.test(k)).forEach((k) => localStorage.removeItem(k));
    localStorage.setItem('tiltflight.reset.v7', '1');
  }
} catch (_) { /* storage blocked */ }

// The game moved to Paris: clear times, ghosts and race results saved for the old city.
try {
  Object.keys(localStorage)
    .filter((k) => /^tiltflight\.records\.v[1-5]$/.test(k)
      || /^tiltflight\.(trial|ghost|race)\.(downtown|alley|towers|vendome|montmartre|honore)\./.test(k))
    .forEach((k) => localStorage.removeItem(k));
} catch (_) { /* storage blocked */ }

const DEG = Math.PI / 180;
const ordinal = (n) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const $ = (id) => document.getElementById(id);

// Sound (big screen). Volumes are changed with the phone's sliders and saved here.
const VOLUME_KEY = 'tiltflight.volume.v1';
const audio = createAudio();
try { const v = JSON.parse(localStorage.getItem(VOLUME_KEY) || 'null'); if (v) audio.setVolumes(v); } catch (_) { /* storage blocked */ }
function setVolumes(v) {
  if (!v || typeof v !== 'object') return;
  audio.setVolumes(v);
  try { localStorage.setItem(VOLUME_KEY, JSON.stringify(audio.volumes)); } catch (_) { /* storage blocked */ }
}

// ---------------------------------------------------------------------------
// Renderer, scene, lights
// ---------------------------------------------------------------------------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const SKY = HAZE.clone(); // the fog fades into the hazy horizon (horizon.js draws the sky)
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 500, 2600);

let camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.5, 5000); // player 1's (split screen swaps in player 2's: use())
camera.position.set(0, 300, 1900);

// Late-morning sun from the south-east, soft blue sky light, warm light bounced off the stone.
scene.add(new THREE.HemisphereLight(0xd6e6f7, 0x8a7f70, 1.15));
const SUN_DIR = new THREE.Vector3(0.45, 0.82, 0.38).normalize();
const sun = new THREE.DirectionalLight(0xfff0dc, 2.1);
sun.position.copy(SUN_DIR);
scene.add(sun, sun.target);
// Shadows (Graphics: High) come from a box round the camera that follows it.
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -700; sun.shadow.camera.right = 700;
sun.shadow.camera.top = 700; sun.shadow.camera.bottom = -700;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 4000;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 1.2;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const shadowAt = new THREE.Vector3();
function updateSun() {
  if (!sun.castShadow) return;
  camera.getWorldDirection(shadowAt);
  shadowAt.y = 0;
  shadowAt.normalize().multiplyScalar(350).add(camera.position);
  // snap to shadow-map texels so the shadows don't shimmer as the camera moves
  const step = 1400 / 2048;
  shadowAt.set(Math.round(shadowAt.x / step) * step, Math.round(shadowAt.y / step) * step, Math.round(shadowAt.z / step) * step);
  sun.target.position.copy(shadowAt);
  sun.position.copy(SUN_DIR).multiplyScalar(2000).add(shadowAt);
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  try { layoutViews(true); } catch (_) { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); } // before the split-screen setup has run
});

// Paris: streamed in tiles around the camera (paris-scene.js).
const parisWorld = await createParis(scene, renderer, { radius: PLANE_RADIUS, maxRadius: MAX_PLANE_RADIUS });
const PARIS = parisWorld.meta;
const horizon = createHorizon(scene, PARIS, SUN_DIR);
// Imperial units on screen. The city is built 2.25x real size, so game metres are scaled back first.
const MPH = 2.23694 / PARIS.scale; // game m/s -> mph
const FEET = 3.28084 / PARIS.scale; // game m -> ft
const PARIS_CEILING = PARIS.ceiling;          // above the Eiffel Tower's tip
const PARIS_BOUNDARY = PARIS.band;            // where the buildings beyond the Peripherique end, the plane turns back
const PARIS_SPAWN = (() => {
  const [fx, fz] = PARIS.spawn.from; const [tx, tz] = PARIS.spawn.to;
  return { x: fx, y: parisWorld.terrainAt(fx, fz) + PARIS.spawn.y, z: fz, yaw: Math.atan2(-(tx - fx), -(tz - fz)) };
})();
const PARIS_VIEW = parisWorld.paris.meta.centre;
camera.far = 9000;

// Graphics: always the full look (sun shadows, close-up detail, far view).
const GRAPHICS = { shadows: true, pixelRatio: 2, view: 5800, trees: 2600, detail: 1100, fog: [1300, 5600] };
function applyGraphics() {
  const g = GRAPHICS;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, g.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (renderer.shadowMap.enabled !== g.shadows) {
    renderer.shadowMap.enabled = g.shadows;
    sun.castShadow = g.shadows;
    scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
  }
  scene.fog.near = g.fog[0];
  scene.fog.far = g.fog[1];
  parisWorld.setView(g.view, g.trees, g.detail);
  camera.updateProjectionMatrix();
}
applyGraphics();
const hits = parisWorld.hits; // crash test (buildings, trees, ground), shared with the rivals
const SMASH = { smash: true };
const runway = makeRunway(PARIS, parisWorld.terrainAt);
// Fatso (yours or a rival's) knocking a tree down: it vanishes in a burst of leaves until the run ends.
const LEAVES = [0x4f7a32, 0x6a9440, 0x3d6326, 0x8a6a45];
hits.onSmash = (t) => {
  parisWorld.knockTree(t.tile, t.k);
  explode(new THREE.Vector3(t.x, t.y, t.z), new THREE.Vector3(0, 6, 0), LEAVES, false);
  audio.thud();
};
const courses = buildParisCourses(parisWorld.paris);
courses.forEach((c) => prepareCourse(c, hits)); // room either side of each route, for the rivals
await parisWorld.preload(new THREE.Vector3(PARIS_VIEW[0], 0, PARIS_VIEW[1]));
await parisWorld.preload(new THREE.Vector3(PARIS_SPAWN.x, 0, PARIS_SPAWN.z));

// ---------------------------------------------------------------------------
// The plane: orange body, blue wings, built from simple shapes. Faces -Z.
// ---------------------------------------------------------------------------
const ORANGE = 0xff7a1a;
const BLUE = 0x2f6fe0;

// Landing gear: a strut and a wheel at each [x, z], the wheels' bottoms at height `bottom`.
function buildGear(spots, bottom, mat) {
  const g = new THREE.Group();
  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.22, 12).rotateZ(Math.PI / 2);
  spots.forEach(([x, z]) => {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.12, -bottom - 0.3, 0.16), mat);
    strut.position.set(x, (bottom + 0.34) / 2, z);
    const wheel = new THREE.Mesh(wheelGeo, mat);
    wheel.position.set(x, bottom + 0.34, z);
    g.add(strut, wheel);
  });
  return g;
}

function buildPlane(bodyColor = ORANGE, wingColor = BLUE) {
  const group = new THREE.Group();
  const orange = new THREE.MeshLambertMaterial({ color: bodyColor });
  const blue = new THREE.MeshLambertMaterial({ color: wingColor });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1d2330 });
  const add = (geo, mat, x, y, z) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  add(new THREE.BoxGeometry(1.7, 1.6, 8.5), orange, 0, 0, 0);               // body
  const nose = add(new THREE.CylinderGeometry(0.5, 0.85, 1.4, 12), orange, 0, 0, -4.9);
  nose.rotation.x = Math.PI / 2;
  add(new THREE.BoxGeometry(1.15, 0.65, 1.8), dark, 0, 1.05, -1.3);          // cockpit
  add(new THREE.BoxGeometry(11.5, 0.28, 2.3), blue, 0, -0.1, -0.6);          // main wing
  add(new THREE.BoxGeometry(4.2, 0.22, 1.25), blue, 0, 0.1, 3.75);           // tailplane
  add(new THREE.BoxGeometry(0.24, 2.0, 1.5), orange, 0, 1.1, 3.8);           // fin
  const prop = add(new THREE.BoxGeometry(3.2, 0.26, 0.12), dark, 0, 0, -5.7); // propeller
  group.userData.prop = prop;
  group.add(buildGear([[-1.3, -0.95], [1.3, -0.95], [0, -3.4]], -1.85, dark)); // fixed wheels, like a light plane
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}

// Stealth: a flying wing (about 10 m span), charcoal with white wingtip stripes. Faces -Z, no propeller.
function buildStealth(stripeColor = 0xffffff) {
  const group = new THREE.Group();
  const skin = new THREE.MeshLambertMaterial({ color: 0x2b2e33 });
  const under = new THREE.MeshLambertMaterial({ color: 0x23262a });
  const stripe = new THREE.MeshLambertMaterial({ color: stripeColor });
  const glass = new THREE.MeshLambertMaterial({ color: 0x10141c });
  // Top view (x = right, y = forward): pointed nose, straight swept leading edges, a W-shaped trailing edge.
  const pts = [[0, 4.2], [5.1, -0.9], [4.9, -1.5], [3.2, -0.6], [1.9, -1.9], [0, -0.9]];
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  pts.slice(1).forEach(([x, y]) => shape.lineTo(x, y));
  pts.slice(1, -1).reverse().forEach(([x, y]) => shape.lineTo(-x, y));
  shape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.28, bevelSegments: 2 });
  wingGeo.rotateX(-Math.PI / 2); // shape y -> -z (forward), depth -> up
  wingGeo.translate(0, -0.25, 0);
  const wing = new THREE.Mesh(wingGeo, [skin, under]);
  group.add(wing);
  // Raised centre body with the cockpit windows and two engine humps.
  const hump = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), skin);
  hump.scale.set(1.2, 0.6, 2.4); hump.position.set(0, 0.05, -0.7);
  group.add(hump);
  const win = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), glass);
  win.scale.set(0.7, 0.3, 0.72); win.position.set(0, 0.4, -2.0);
  group.add(win);
  [-1.25, 1.25].forEach((x) => {
    const eng = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), skin);
    eng.scale.set(0.5, 0.33, 1.5); eng.position.set(x, 0.1, -0.15);
    group.add(eng);
  });
  // White stripes across each wingtip (on the upper skin).
  [-1, 1].forEach((side) => {
    [[4.25, 0.42, 0.9], [3.75, 0.2, 1.1]].forEach(([x, w, len]) => { // a wide and a thin band across the chord
      const st = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, len), stripe);
      st.position.set(side * x, 0.13, 0.12 + (4.25 - x) * 0.25);
      group.add(st);
    });
  });
  group.userData.prop = new THREE.Object3D(); // nothing spins
  group.userData.gear = buildGear([[-1.6, 0.3], [1.6, 0.3], [0, -2.6]], -1.85, glass); // folds away in flight
  group.add(group.userData.gear);
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}

// Camouflage skin for Fatso: olive with brown, tan and black blotches (same pattern every time).
let camoTexture = null;
function camo() {
  if (camoTexture) return camoTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#5b6236';
  g.fillRect(0, 0, 256, 256);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  [['#6b4a2b', 16], ['#b09a6a', 12], ['#1f201b', 9]].forEach(([col, n]) => {
    g.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const x = rnd() * 256; const y = rnd() * 256; const r = 14 + rnd() * 22;
      for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) { // wraps round the tile
        g.beginPath();
        g.ellipse(x + dx, y + dy, r * (1 + rnd() * 0.8), r * (0.55 + rnd() * 0.4), rnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
  camoTexture = new THREE.CanvasTexture(c);
  camoTexture.colorSpace = THREE.SRGBColorSpace;
  camoTexture.wrapS = camoTexture.wrapT = THREE.RepeatWrapping;
  return camoTexture;
}

// Fatso: a fat barrel body with a ducted propeller at the front, short wings, small tail, bubble cockpit.
function buildFatso(ringColor = 0x2a2c24) {
  const group = new THREE.Group();
  const tex = camo();
  const skin = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
  const wingTex = tex.clone(); wingTex.repeat.set(2, 0.6); wingTex.needsUpdate = true;
  const wingSkin = new THREE.MeshLambertMaterial({ map: wingTex });
  const ring = new THREE.MeshLambertMaterial({ color: ringColor });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1d2330 });
  const glass = new THREE.MeshLambertMaterial({ color: 0x31475c, transparent: true, opacity: 0.85 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); group.add(m); return m; };
  // Barrel: an open tube, a little fatter in the middle, tapering to the tail.
  const prof = [[1.55, -3.4], [1.75, -2.2], [1.8, -0.6], [1.65, 1.2], [1.2, 2.8], [0.75, 3.6]].map(([r, z]) => new THREE.Vector2(r, z));
  const body = add(new THREE.LatheGeometry(prof, 24), skin, 0, 0, 0);
  body.rotation.x = Math.PI / 2; // lathe axis (y) -> z
  body.rotation.y = Math.PI;
  const lip = add(new THREE.TorusGeometry(1.55, 0.22, 10, 28), ring, 0, 0, -3.4); // duct lip
  lip.rotation.y = 0;
  add(new THREE.SphereGeometry(0.76, 14, 8), skin, 0, 0, 3.55).scale.z = 0.7; // tail cap
  const hub = add(new THREE.SphereGeometry(0.42, 12, 8), dark, 0, 0, -2.75);
  hub.scale.z = 1.4;
  const prop = new THREE.Group();
  prop.position.set(0, 0, -2.8);
  [0, Math.PI / 2].forEach((a) => { const b = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.3, 0.1), dark); b.rotation.z = a; prop.add(b); });
  group.add(prop);
  add(new THREE.BoxGeometry(7.6, 0.32, 1.9), wingSkin, 0, -0.55, -0.4);       // short wings
  add(new THREE.BoxGeometry(3.4, 0.22, 1.0), wingSkin, 0, 0.15, 3.2);         // small tailplane
  add(new THREE.BoxGeometry(0.22, 1.6, 1.1), wingSkin, 0, 1.45, 3.15);        // fin
  const bubble = add(new THREE.SphereGeometry(0.82, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass, 0, 1.55, -0.6); // bubble cockpit
  bubble.scale.z = 1.35;
  group.userData.prop = prop;
  group.userData.gear = buildGear([[-1.5, -0.6], [1.5, -0.6], [0, 2.4]], -2.25, dark); // folds away in flight
  group.add(group.userData.gear);
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}

// A plane model by id; rivals pass their colours (Stealth stripes, Fatso duct ring).
function buildModel(id, body, wing) {
  if (id === 'stealth') return buildStealth(body ?? 0xffffff);
  if (id === 'fatso') return buildFatso(body ?? 0x2a2c24);
  return buildPlane(body, wing);
}
// A plane holder whose model can be swapped; the holder carries the position and rotation.
function planeHolder() {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  g.userData.models = {};
  scene.add(g);
  return g;
}
function setModel(holder, id, make) {
  if (holder.userData.id === id) return;
  holder.userData.id = id;
  if (!holder.userData.models[id]) holder.userData.models[id] = make();
  holder.clear();
  holder.add(holder.userData.models[id]);
  holder.userData.prop = holder.userData.models[id].userData.prop;
  holder.userData.gear = holder.userData.models[id].userData.gear || null;
  holder.userData.seeThrough = undefined;
}

let plane = planeHolder();
setModel(plane, 'classic', () => buildModel('classic'));

// See-through: a respawned plane can't bump or be bumped for a moment.
function setSeeThrough(group, on) {
  if (group.userData.seeThrough === on) return;
  group.userData.seeThrough = on;
  group.traverse((o) => {
    if (!o.isMesh) return;
    o.material.transparent = on;
    o.material.opacity = on ? 0.38 : 1;
    o.material.depthWrite = !on;
  });
}

// Race rivals: their own colours, on the plane each one flies this race.
const rivalPlanes = RIVALS.map(() => {
  const g = planeHolder();
  g.visible = false;
  return g;
});

// ---------------------------------------------------------------------------
// Crash debris
// ---------------------------------------------------------------------------
const debris = [];
const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
const debrisMats = [ORANGE, BLUE, 0x1d2330, 0xffc04d].map((c) => new THREE.MeshLambertMaterial({ color: c }));

const debrisMatCache = new Map();
function explode(position, velocity, colors = null, flash = true) {
  const mats = colors ? colors.map((c) => {
    if (!debrisMatCache.has(c)) debrisMatCache.set(c, new THREE.MeshLambertMaterial({ color: c }));
    return debrisMatCache.get(c);
  }) : debrisMats;
  for (let i = 0; i < 34; i++) {
    const mesh = new THREE.Mesh(debrisGeo, mats[i % mats.length]);
    const s = 0.4 + Math.random() * 1.1;
    mesh.scale.set(s, s, s);
    mesh.position.copy(position);
    const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5)
      .normalize().multiplyScalar(10 + Math.random() * 22).addScaledVector(velocity, 0.15);
    debris.push({ mesh, v, spin: new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(8), life: 2.4 });
    scene.add(mesh);
  }
  if (!flash) return;
  const fl = $('flash');
  fl.style.transition = 'none';
  fl.style.opacity = '0.85';
  requestAnimationFrame(() => {
    fl.style.transition = 'opacity 0.6s ease-out';
    fl.style.opacity = '0';
  });
}

function updateDebris(dt) {
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.life -= dt;
    d.v.y -= 25 * dt;
    d.mesh.position.addScaledVector(d.v, dt);
    const gy = parisWorld.terrainAt(d.mesh.position.x, d.mesh.position.z) + 0.3;
    if (d.mesh.position.y < gy) {
      d.mesh.position.y = gy;
      d.v.multiplyScalar(0.4);
      d.v.y = Math.abs(d.v.y) * 0.3;
    }
    d.mesh.rotation.x += d.spin.x * dt;
    d.mesh.rotation.y += d.spin.y * dt;
    if (d.life <= 0) {
      scene.remove(d.mesh);
      debris.splice(i, 1);
    }
  }
}

function clearDebris() {
  debris.forEach((d) => scene.remove(d.mesh));
  debris.length = 0;
}

// ---------------------------------------------------------------------------
// Flight state
// ---------------------------------------------------------------------------
let flight = {
  pos: new THREE.Vector3(),
  vel: new THREE.Vector3(),
  push: new THREE.Vector3(),   // shove from a bump (race)
  yaw: 0, pitch: 0, roll: 0, // radians; roll > 0 = right bank
  speed: CRUISE_SPEED,
  plane: PLANES.classic,
  ground: null, // Free Flight: 'roll' (taking off) or 'landed' (braking after touchdown)
  landed: false,
  trick: null, // Stealth stunt in Free Flight: { kind: 'loop' | 'roll', dir, t, dur, ... }
  boost: 1,
  boostLocked: false,
  boosting: false,
  time: 0,
  notice: null,
};

let input = { roll: 0, pitch: 0, boost: false, throttle: 0, look: false };
// Split screen (2 players, Race and Free Flight): see the 'Split screen' section. cur = the player the
// globals above (flight, input, plane, camera, hud...) belong to right now.
let twoP = false;
let cur = null;
// Free Flight throttle (phone slider): from the plane's cruise to 1.9x it (Classic 50-95 m/s);
// boost stays the plane's boost ratio above it (Classic 70%, Stealth 85%, Fatso 55%).
const THROTTLE_TOP = 1.9;
const freeCruise = (P = flight.plane) => P.cruise * (1 + (THROTTLE_TOP - 1) * input.throttle);

// The plane you fly (main menu), remembered in this browser.
let planeId = (() => { try { const v = localStorage.getItem(PLANE_KEY); return PLANES[v] ? v : 'classic'; } catch (_) { return 'classic'; } })();
function changePlane(step) {
  const i = PLANE_ORDER.indexOf(planeId);
  planeId = PLANE_ORDER[(i + step + PLANE_ORDER.length) % PLANE_ORDER.length];
  try { localStorage.setItem(PLANE_KEY, planeId); } catch (_) { /* storage blocked */ }
  usePlane();
  renderMenu();
}
function usePlane() {
  flight.plane = PLANES[planeId];
  setModel(plane, planeId, () => buildModel(planeId));
  sendPlane();
}
const planeName = (id) => (PLANES[id] || PLANES.classic).name;
let prevPos = new THREE.Vector3();

function resetFlight(spawn = PARIS_SPAWN) {
  flight.pos.set(spawn.x, spawn.y, spawn.z);
  flight.yaw = spawn.yaw;
  flight.pitch = 0;
  flight.roll = 0;
  flight.trick = null;
  flight.ground = null;
  flight.landed = false;
  flight.landFail = null;
  flight.speed = gameMode === 'free' ? freeCruise() : flight.plane.cruise;
  flight.boost = 1;
  flight.boostLocked = false;
  flight.boosting = false;
  flight.time = 0;
  flight.topCruise = 0;
  flight.push.set(0, 0, 0);
  flight.vel.set(0, 0, 0);
  input.roll = input.pitch = 0;
  input.boost = false;
  plane.visible = true;
  if (!twoP) clearDebris(); // split screen: the other player's crash may still be falling
  syncPlane();
  placeChaseCamera(true);
}

function applyDeadzone(v) {
  if (Math.abs(v) <= DEADZONE) return 0;
  return v - Math.sign(v) * DEADZONE;
}

function forwardVector(yaw, pitch, out = new THREE.Vector3()) {
  return out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
}

// Smooth response curve: fine control near centre, a soft approach to full
// bank (no hard wall), so every degree of phone rotation still matters.
function turnCurve(x) {
  const a = Math.min(Math.abs(x), 1);
  const smooth = a * a * (3 - 2 * a);
  return Math.sign(x) * (0.4 * a + 0.6 * smooth);
}

function stepFlight(dt) {
  const fullTurn = SENSITIVITY[sensitivity].fullTurn;
  const levelAssist = Math.abs(input.roll) < LEVEL_ASSIST_ZONE;
  let rollTarget = levelAssist ? 0 : turnCurve(applyDeadzone(input.roll) / fullTurn) * MAX_BANK * DEG;
  let rollAssisted = levelAssist;
  const pitchTarget = clamp(applyDeadzone(input.pitch) * TILT_GAIN, -MAX_PITCH, MAX_PITCH) * DEG;
  flight.notice = null;
  if (race && RACE_LIMIT - race.t < 60) flight.notice = { text: `${Math.ceil(RACE_LIMIT - race.t)} s left`, info: false };
  if (flight.ground) { stepGround(dt, pitchTarget); return; }

  // Boundary: steer back toward the city centre.
  if (parisWorld.outside(flight.pos.x, flight.pos.z) > PARIS_BOUNDARY) {
    const towardCentre = Math.atan2(flight.pos.x - PARIS_VIEW[0], flight.pos.z - PARIS_VIEW[1]);
    const diff = wrapAngle(towardCentre - flight.yaw);
    rollTarget = clamp(-diff / DEG * 1.5, -MAX_BANK, MAX_BANK) * DEG;
    rollAssisted = false;
    flight.notice = { text: 'Turning back', info: true };
  }

  // Ceiling (above the Eiffel Tower's tip) is handled in stepPlane.
  const ceiling = PARIS_CEILING;
  if (flight.pos.y >= ceiling - 4) flight.notice = { text: 'Max altitude', info: false };

  prevPos.copy(flight.pos);
  const P = flight.plane;
  const free = gameMode === 'free';
  const cruise = free ? freeCruise() : P.cruise;
  if (free) flight.topCruise = Math.max(flight.topCruise || 0, cruise);
  // Fatso's slipstream behind a faster rival or bot (race.js draftSpeed)
  flight.draft = !P.draft ? 0 : draftSpeed(flight, race ? race.bots.map((b) => b.status === 'race' && b.p)
    : (freeBots ? freeBots.bots.map((b) => b.near && botVisible(b) && b.p) : []));
  if (flight.trick) stepTrick(dt, ceiling);
  else stepPlane(flight, { roll: rollTarget, pitch: pitchTarget, assisted: rollAssisted, boost: input.boost, cruise: free ? cruise : 0, boostSpeed: free ? cruise * (P.boost / P.cruise) : 0 }, dt, ceiling);
  if (onCourse()) checkRing(prevPos, flight.pos);
  if (state !== 'flight' || (cur && cur.finished)) return; // finished through the gate

  flight.time += dt;

  // Free Flight: touching the Champ de Mars strip slow, boost off, gently and wings level is a landing.
  if (free && touchdown()) return;

  // Crash checks. Fatso can't crash: it bounces off (race.js bounce) and smashes through trees.
  if (hits(flight.pos, P.radius, P.smash ? SMASH : null)) {
    if (P.invincible) {
      flight.trick = null;
      bounce(flight, prevPos, hits);
      if (performance.now() - (stepFlight.lastThud || 0) > 350) { stepFlight.lastThud = performance.now(); audio.thud(); }
    } else crash();
  }
}

// ---------------------------------------------------------------------------
// Takeoff and landing (Free Flight, the Champ de Mars strip: runway.js)
// ---------------------------------------------------------------------------
const ROLL_ACCEL = 9;          // m/s^2 on the ground with boost held (Classic; Fatso is slower: its startAccel)
const ROLL_DRAG = 4;           // m/s^2 slowing down without boost
const BRAKE = 12;              // m/s^2 after touchdown
const LIFT_OFF = 0.85;         // of cruise: below this the plane can't leave the ground
const TOUCH_SINK = 7;          // m/s: coming down faster than this is a crash, not a landing
const TOUCH_BANK = 15 * DEG;
const gearY = (P = flight.plane) => 1.6 * (P.radius / 3.2) + 0.25; // wheels on the lawn, clear of the crash test's ground
const liftSpeed = (P = flight.plane) => P.cruise * LIFT_OFF;

function runwayStart(d = 0) { // d: metres across the strip (split screen: the players side by side)
  const sp = runway.spawn;
  const q = runway.local(sp.x, sp.z); const at = runway.at(q.s, q.d + d);
  return { x: at.x, y: parisWorld.terrainAt(at.x, at.z) + gearY(), z: at.z, yaw: sp.yaw };
}

function stepGround(dt, pitchTarget) {
  const P = flight.plane;
  prevPos.copy(flight.pos);
  // gentle steering with the phone's tilt
  const steer = Math.abs(input.roll) < LEVEL_ASSIST_ZONE ? 0 : turnCurve(applyDeadzone(input.roll) / SENSITIVITY[sensitivity].fullTurn);
  flight.yaw = wrapAngle(flight.yaw - steer * 0.45 * Math.min(1, flight.speed / 15) * dt);
  flight.roll += (steer * 4 * DEG - flight.roll) * Math.min(1, dt * 6);
  if (flight.ground === 'roll') {
    // Boost rolls you down the strip (the meter doesn't drain on the ground); let go and you slow down.
    flight.boosting = input.boost;
    if (input.boost) flight.speed = Math.min(P.boost, flight.speed + ROLL_ACCEL * ((P.startAccel || P.accel) / 1.2) * dt);
    else flight.speed = Math.max(0, flight.speed - ROLL_DRAG * dt);
    const ready = flight.speed >= liftSpeed();
    flight.notice = ready ? { text: 'Tilt back to lift off', info: true } : { text: 'Hold BOOST to take off', info: true };
    flight.pitch = ready && pitchTarget > 0 ? Math.min(pitchTarget, 8 * DEG) * 0.5 : 0;
    if (ready && pitchTarget > 3 * DEG) { // airborne
      flight.ground = null;
      flight.pitch = 6 * DEG;
      flight.boost = 1;
      flight.boostLocked = false;
      flight.pos.y += 0.6;
      audio.ui('select');
      sendPlane();
      return;
    }
  } else {
    flight.boosting = false;
    flight.speed = Math.max(0, flight.speed - BRAKE * dt);
    flight.pitch = 0;
    flight.notice = { text: 'Landed!', info: true };
  }
  forwardVector(flight.yaw, 0, flight.vel).multiplyScalar(flight.speed);
  flight.pos.addScaledVector(flight.vel, dt);
  flight.pos.y = parisWorld.terrainAt(flight.pos.x, flight.pos.z) + gearY();
  if (hits(flight.pos, P.radius, P.smash ? SMASH : null)) {
    if (P.invincible) { bounce(flight, prevPos, hits); flight.pos.y = parisWorld.terrainAt(flight.pos.x, flight.pos.z) + gearY(); flight.push.set(0, 0, 0); audio.thud(); } else { crash(); return; }
  }
  if (flight.ground === 'landed' && flight.speed < 0.5 && twoP) { // split screen: no end; boost to go again
    if (!flight.landed) { flight.landed = true; landGuide = false; audio.finish(); }
    flight.notice = { text: 'Landed! Hold BOOST to take off again', info: true };
    if (input.boost) { flight.ground = 'roll'; flight.landed = false; }
    return;
  }
  if (flight.ground === 'landed' && flight.speed < 0.5) { // stopped: the flight counts
    flight.landed = true;
    landGuide = false;
    audio.finish();
    endRun(false);
    setState('over');
  }
}

// In the air over the strip and low: land if everything is right, else note why it wasn't a landing.
function touchdown() {
  const P = flight.plane;
  const agl = flight.pos.y - parisWorld.terrainAt(flight.pos.x, flight.pos.z);
  if (agl > gearY() + 0.6 || flight.vel.y > 0.5 || !runway.onStrip(flight.pos.x, flight.pos.z)) return false;
  let why = null;
  if (flight.boosting) why = 'Boost was on';
  else if (input.throttle > 0.02 || flight.speed > P.cruise * 1.06) why = 'Too fast: slider all the way down';
  else if (flight.vel.y < -TOUCH_SINK) why = 'Came down too hard';
  else if (Math.abs(flight.roll) > TOUCH_BANK) why = 'Wings weren\'t level';
  if (why) { flight.landFail = why; return false; }
  flight.ground = 'landed';
  flight.pos.y = parisWorld.terrainAt(flight.pos.x, flight.pos.z) + gearY();
  flight.pitch = 0; flight.roll = 0;
  flight.push.set(0, 0, 0);
  audio.thud();
  return true;
}

// LAND (phone): directions to the strip. First to a point lined up 500 m out, then down onto the strip.
let landGuide = false;
function landTarget() {
  const q = runway.local(flight.pos.x, flight.pos.z);
  const fromTower = Math.abs(q.s - (STRIP_FROM - 500)) + Math.abs(q.d) < Math.abs(q.s - (STRIP_TO + 500)) + Math.abs(q.d);
  const dir = fromTower ? 1 : -1; // which way you'll roll along the strip
  const sApp = fromTower ? STRIP_FROM - 500 : STRIP_TO + 500;
  const sTouch = fromTower ? STRIP_FROM + 120 : STRIP_TO - 120;
  // lined up: on the centre line, between the approach point and the strip, heading along it
  const lined = (q.s - sApp) * dir > -60 && (q.s - sTouch) * dir < 0 && Math.abs(q.d) < 60;
  const s = lined ? sTouch : sApp;
  const p = runway.at(s);
  const g = parisWorld.terrainAt(p.x, p.z);
  return { x: p.x, y: g + (lined ? 2 : 45), z: p.z, final: lined };
}
const landMarker = new THREE.Mesh(new THREE.SphereGeometry(5, 16, 10), new THREE.MeshBasicMaterial({ color: 0xff9a1f, transparent: true, opacity: 0.75, fog: false }));
landMarker.visible = false;
scene.add(landMarker);

// The painted strip on the lawn: white edges, a dashed centre line and threshold bars at both ends.
(function buildStrip() {
  const len = STRIP_TO - STRIP_FROM; const W = STRIP_HALF * 2;
  const c = document.createElement('canvas'); c.width = 128; c.height = 1024;
  const g = c.getContext('2d');
  const px = (m) => (m / W) * c.width; const pz = (m) => (m / len) * c.height;
  g.fillStyle = 'rgba(70, 92, 52, 0.35)'; g.fillRect(0, 0, c.width, c.height); // mown darker
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.fillRect(0, 0, px(1.5), c.height); g.fillRect(c.width - px(1.5), 0, px(1.5), c.height);
  for (let z = 40; z < len - 40; z += 30) g.fillRect(c.width / 2 - px(0.6), pz(z), px(1.2), pz(15));
  for (const z0 of [6, len - 24]) for (let k = 0; k < 8; k++) g.fillRect(px(4 + k * 6.6), pz(z0), px(3.6), pz(18));
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const segs = Math.ceil(len / 10); const across = [-STRIP_HALF, 0, STRIP_HALF];
  const pos = []; const uv = []; const idx = [];
  for (let i = 0; i <= segs; i++) {
    const sAlong = STRIP_FROM + (len * i) / segs;
    across.forEach((d, j) => {
      const p = runway.at(sAlong, d);
      pos.push(p.x, parisWorld.terrainAt(p.x, p.z) + 0.3, p.z);
      uv.push(j / 2, 1 - i / segs);
    });
    if (i < segs) for (let j = 0; j < 2; j++) { const a = i * 3 + j; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  scene.add(mesh);
})();

// Stealth stunts (Free Flight only, from a swipe on the phone): the game flies them.
// Loop: a tight circle pitching up, always LOOP_RADIUS whatever the speed (so it's quicker when fast),
// watched from a fixed point just behind and beside where it starts (no further back than the chase camera).
// Dodge roll: a full roll towards the swipe's side that slides the plane DODGE_SIDE m sideways in DODGE_TIME,
// keeping its heading and speed (to get out of the way of something it can't turn round); DODGE_COOL s before the next.
const LOOP_RADIUS = 12;
const DODGE_SIDE = 30;
const DODGE_TIME = 0.8;
const DODGE_COOL = 1;
function startTrick(kind, dir = 1) {
  if (state !== 'flight' || gameMode !== 'free' || !flight.plane.tricks || flight.trick || flight.ground) return;
  if (twoP && !cur.flying()) return;
  if (kind === 'roll' && flight.time < (flight.dodgeReady || 0)) return;
  const fwd = forwardVector(flight.yaw, 0, new THREE.Vector3());
  const side = new THREE.Vector3(-fwd.z, 0, fwd.x); // to the right
  const speed = Math.max(flight.speed, 20);
  flight.trick = {
    kind, dir, t: 0, dur: kind === 'loop' ? (2 * Math.PI * LOOP_RADIUS) / speed : DODGE_TIME,
    pitch0: flight.pitch, roll0: flight.roll, speed: flight.speed, side, slid: 0,
    // the loop's watch point: the chase camera's distance behind, a little to the side, level with the loop's middle
    cam: kind === 'loop' ? flight.pos.clone().addScaledVector(fwd, -24).addScaledVector(side, -8).setY(flight.pos.y + LOOP_RADIUS) : null,
  };
  audio.ui('select');
}
function stepTrick(dt, ceiling) {
  const k = flight.trick;
  k.t = Math.min(k.t + dt, k.dur);
  const u = k.t / k.dur;
  const e = u - Math.sin(2 * Math.PI * u) / (2 * Math.PI); // eases in and out
  if (k.kind === 'loop') {
    flight.pitch = k.pitch0 + 2 * Math.PI * u; // steady: a round loop of LOOP_RADIUS
    flight.roll = k.roll0 * Math.max(0, 1 - u * 5); // wings level first
  } else {
    flight.roll = k.roll0 + 2 * Math.PI * e * k.dir;
  }
  forwardVector(flight.yaw, k.kind === 'loop' ? flight.pitch : k.pitch0, flight.vel).multiplyScalar(k.speed);
  flight.pos.addScaledVector(flight.vel, dt);
  if (k.kind === 'roll') { // slide sideways, eased
    const want = DODGE_SIDE * e * k.dir;
    flight.pos.addScaledVector(k.side, want - k.slid);
    // the camera trails the slide (e^2 lags e) so you see the plane move across while it spins,
    // but lands exactly on the new line when the roll ends: no catching up afterwards
    camCarry.addScaledVector(k.side, want - k.slid); // the camera follows the slide exactly: nothing moves after the roll
    k.slid = want;
  }
  flight.pos.y = Math.min(flight.pos.y, ceiling);
  flight.speed = k.speed;
  flight.boosting = false;
  if (k.t >= k.dur) {
    flight.pitch = k.pitch0; flight.roll = k.roll0; flight.trick = null;
    if (k.kind === 'roll') flight.dodgeReady = flight.time + DODGE_COOL;
  }
}

function syncPlane() {
  plane.position.copy(flight.pos);
  plane.rotation.set(flight.pitch, flight.yaw, -flight.roll);
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------
const camTarget = new THREE.Vector3();
let camLook = new THREE.Vector3();
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
let camCarry = new THREE.Vector3(); // sideways dodge-roll slide, applied to the camera 1:1

function placeChaseCamera(snap, dt = 0.016) {
  const k = flight.trick;
  if (k && k.cam) { // loop: hold the camera and watch the plane go round
    camera.position.lerp(k.cam, 1 - Math.exp(-4 * dt));
    camLook.lerp(flight.pos, 1 - Math.exp(-10 * dt));
    camera.up.set(0, 1, 0);
    camera.lookAt(camLook);
    return;
  }
  // LOOK BACK held on the phone: the camera sits ahead of the plane looking back past it (switches at once)
  const lookBack = input.look && RUN_VIEW_STATES.includes(state);
  if (lookBack !== placeChaseCamera.lookBack) { placeChaseCamera.lookBack = lookBack; snap = true; }
  const flip = lookBack ? -1 : 1;
  const back = forwardVector(flight.yaw, flight.pitch * 0.5, tmp);
  camTarget.copy(flight.pos).addScaledVector(back, -24 * flip);
  camTarget.y += 7.5;
  const ahead = forwardVector(flight.yaw, flight.pitch, new THREE.Vector3());
  const look = flight.pos.clone().addScaledVector(ahead, 25 * flip);
  // looking back the camera is ahead of the plane: carry it along with the plane so the chase lag
  // (≈ speed / 5 m) can't drop it behind the plane at boost speed
  const moved = placeChaseCamera.prev ? tmp2.subVectors(flight.pos, placeChaseCamera.prev) : null;
  placeChaseCamera.prev = (placeChaseCamera.prev || new THREE.Vector3()).copy(flight.pos);
  if (lookBack && moved && !snap) { camera.position.add(moved); camLook.add(moved); }
  if (!snap) { camera.position.add(camCarry); camLook.add(camCarry); }
  camCarry.set(0, 0, 0);
  if (snap) {
    camera.position.copy(camTarget);
    camLook.copy(look);
  } else {
    camera.position.lerp(camTarget, 1 - Math.exp(-5 * dt));
    camLook.lerp(look, 1 - Math.exp(-8 * dt));
  }
  const floor = parisWorld.terrainAt(camera.position.x, camera.position.z) + 2;
  if (camera.position.y < floor) camera.position.y = floor;
  camera.up.set(k ? 0 : Math.sin(flight.roll) * 0.18, 1, 0).normalize();
  camera.lookAt(camLook);
}

let orbitAngle = 0;
let camHold = null; // test hook: a fixed camera instead of the orbit
function orbitCamera(dt) {
  if (camHold) { camera.position.copy(camHold[0]); camera.up.set(0, 1, 0); camera.lookAt(camHold[1]); return; }
  orbitAngle += dt * 0.05;
  camera.up.set(0, 1, 0);
  const [cx, cz] = PARIS_VIEW;
  camera.position.set(cx + Math.sin(orbitAngle) * 2600, 720, cz + Math.cos(orbitAngle) * 2600);
  camera.lookAt(cx, 60, cz);
}

// ---------------------------------------------------------------------------
// Time trial rings
// ---------------------------------------------------------------------------
const RING_COLOR = 0xffe03a; // yellow rings
const GATE_COLOR = 0xff9a1f; // deeper gold finish gate, so it stands out from the rings
const ringGroups = new Map(); // course id -> { group, meshes }
(function buildRings() {
  const ringGeo = new THREE.TorusGeometry(RING_RADIUS, 0.75, 10, 48);
  const gateGeo = new THREE.TorusGeometry(GATE_RADIUS, 1.3, 12, 56);
  courses.forEach((c) => {
    const group = new THREE.Group();
    group.visible = false;
    const meshes = c.rings.map((r) => {
      const mat = new THREE.MeshBasicMaterial({ color: r.gate ? GATE_COLOR : RING_COLOR, transparent: true, fog: false });
      const mesh = new THREE.Mesh(r.gate ? gateGeo : ringGeo, mat);
      mesh.position.set(r.pos.x, r.pos.y, r.pos.z);
      mesh.lookAt(r.pos.x + r.normal.x, r.pos.y + r.normal.y, r.pos.z + r.normal.z);
      group.add(mesh);
      return mesh;
    });
    scene.add(group);
    ringGroups.set(c.id, { group, meshes });
  });
})();

// ---------------------------------------------------------------------------
// Ghost: a see-through replay of your best run on the course
// ---------------------------------------------------------------------------
// Your own best in the plane you're flying, drawn as that plane.
const ghostPlane = planeHolder();
const ghostMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false });
const ghostModel = (id) => () => { const m = buildModel(id); m.traverse((o) => { if (o.isMesh) o.material = ghostMat; }); return m; };
setModel(ghostPlane, 'classic', ghostModel('classic'));
ghostPlane.visible = false;

// Classic ghosts keep the old key (saved before there were other planes).
const ghostKey = (id, pid = planeId) => (pid === 'classic' ? `tiltflight.ghost.${id}.v${COURSE_VER[id]}` : `tiltflight.ghost.${id}.${pid}.v${COURSE_VER[id]}`);
let ghostOn = (() => { try { return localStorage.getItem(GHOST_SETTING_KEY) !== 'off'; } catch (_) { return true; } })();
let ghost = null; // { t, f: [x,y,z,yaw,pitch,roll, ...] every GHOST_SAMPLE s, rings: [time at each ring] }
let rec = null;   // the run being recorded, same shape

// The ghost you race: your fastest run on this course in any plane (ghost.plane says which model to draw).
function loadBestGhost(id) {
  let best = null;
  for (const pid of Object.keys(PLANES)) {
    const g = loadGhost(id, pid);
    if (g && (!best || g.t < best.t)) best = Object.assign(g, { plane: pid });
  }
  return best;
}
function loadGhost(id, pid = planeId) {
  try {
    const g = JSON.parse(localStorage.getItem(ghostKey(id, pid)) || 'null');
    return g && typeof g.t === 'number' && Array.isArray(g.f) && Array.isArray(g.rings) ? g : null;
  } catch (_) {
    return null;
  }
}
function saveGhost(id, g) {
  try { localStorage.setItem(ghostKey(id), JSON.stringify(g)); } catch (_) { /* storage full or blocked */ }
}
function toggleGhost() {
  ghostOn = !ghostOn;
  try { localStorage.setItem(GHOST_SETTING_KEY, ghostOn ? 'on' : 'off'); } catch (_) { /* storage blocked */ }
  renderCourses();
}
const racingGhost = () => gameMode === 'trial' && ghostOn && !!ghost;

function recordFrame() {
  while (rec && flight.time >= rec.f.length / 6 * GHOST_SAMPLE) {
    const r1 = (v) => Math.round(v * 10) / 10;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    rec.f.push(r1(flight.pos.x), r1(flight.pos.y), r1(flight.pos.z), r3(flight.yaw), r3(flight.pitch), r3(flight.roll));
  }
}

// Place the ghost where it was at time t of its run.
function updateGhost() {
  const show = racingGhost() && ['center', 'countdown', 'flight', 'rewinding', 'crashing', 'paused'].includes(state)
    && flight.time <= ghost.t;
  ghostPlane.visible = show;
  if (!show) return;
  const frames = ghost.f.length / 6;
  const u = flight.time / GHOST_SAMPLE;
  const k = Math.min(Math.floor(u), frames - 1);
  const k2 = Math.min(k + 1, frames - 1);
  let f = Math.min(u - k, 1);
  const a = ghost.f.slice(k * 6, k * 6 + 6);
  const b = ghost.f.slice(k2 * 6, k2 * 6 + 6);
  // A rewind in the ghost's run is a jump: don't slide across it.
  if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > 30) f = f < 0.5 ? 0 : 1;
  const lerp = (i) => a[i] + (b[i] - a[i]) * f;
  ghostPlane.position.set(lerp(0), lerp(1), lerp(2));
  const yaw = a[3] + wrapAngle(b[3] - a[3]) * f;
  ghostPlane.rotation.set(lerp(4), yaw, -lerp(5));
  ghostPlane.userData.prop.rotation.z += 0.6;
}

let gameMode = 'free';   // 'free' | 'trial' | 'race'
let course = null;       // the course being flown in a trial
let ringIndex = 0;       // the ring that counts next
let rewinds = 0;
let race = null;         // the race in progress (race.js), or null
const onCourse = () => gameMode === 'trial' || gameMode === 'race';

function showRings() {
  ringGroups.forEach(({ group, meshes }, id) => {
    group.visible = onCourse() && course && course.id === id;
    if (!group.visible) return;
    meshes.forEach((m, i) => {
      m.visible = i >= ringIndex;
      m.material.opacity = i === ringIndex ? 1 : (i === ringIndex + 1 ? 0.5 : 0.16);
      m.scale.setScalar(1);
    });
  });
}

// Passing = crossing the ring's plane, forwards, close enough to its centre.
const crossPoint = new THREE.Vector3();
function checkRing(a, b) {
  const r = course.rings[ringIndex];
  if (!r) return;
  const n = r.normal;
  const d0 = (a.x - r.pos.x) * n.x + (a.y - r.pos.y) * n.y + (a.z - r.pos.z) * n.z;
  const d1 = (b.x - r.pos.x) * n.x + (b.y - r.pos.y) * n.y + (b.z - r.pos.z) * n.z;
  if (!(d0 < 0 && d1 >= 0)) return;
  crossPoint.copy(a).lerp(b, d0 / (d0 - d1));
  const dist = Math.hypot(crossPoint.x - r.pos.x, crossPoint.y - r.pos.y, crossPoint.z - r.pos.z);
  if (dist > (r.gate ? GATE_HIT_RADIUS : RING_HIT_RADIUS)) return;
  ringIndex++;
  if (rec) rec.rings.push(Math.round(flight.time * 1000) / 1000);
  if (racingGhost() && typeof ghost.rings[ringIndex - 1] === 'number') showGap(flight.time - ghost.rings[ringIndex - 1]);
  if (r.gate) {
    if (gameMode === 'race') finishRace(); else finishTrial();
    return;
  }
  audio.ring();
  showRings();
  pulseCounter();
}

// Rewind target: the last ring passed (or the start), pointing along the course.
function rewindPoint() {
  if (ringIndex === 0) return race ? gridSpot(course, me().slot) : course.spawn;
  const r = course.rings[ringIndex - 1];
  const t = course.path.tangentAt(r.s);
  return { x: r.pos.x, y: r.pos.y, z: r.pos.z, yaw: Math.atan2(-t.x, -t.z) };
}

// ---------------------------------------------------------------------------
// Records (saved in this browser)
// ---------------------------------------------------------------------------
const trialKey = (id) => `tiltflight.trial.${id}.v${COURSE_VER[id]}`;
const raceKey = (id, skill) => `tiltflight.race.${id}.${skill}.v1`;

// Race: best place and best time per course and rival skill.
function loadRaceBest(id, skill) {
  try {
    const r = JSON.parse(localStorage.getItem(raceKey(id, skill)) || 'null');
    return r && typeof r.place === 'number' && typeof r.t === 'number' ? r : null;
  } catch (_) {
    return null;
  }
}
const raceListKey = (id, skill) => `tiltflight.racelist.${id}.${skill}.v1`;
function loadRaceList(id, skill) {
  const list = loadList(raceListKey(id, skill)).filter((r) => typeof r.place === 'number');
  if (!list.length) { const old = loadRaceBest(id, skill); if (old) list.push(old); } // results saved before the list existed
  return list;
}
function saveRaceResult(id, skill, place, t) {
  const list = loadRaceList(id, skill);
  list.push({ place, t, date: new Date().toISOString(), plane: planeId });
  list.sort((a, b) => a.place - b.place || a.t - b.t);
  try { localStorage.setItem(raceListKey(id, skill), JSON.stringify(list.slice(0, 10))); } catch (_) { /* storage blocked */ }
  const old = loadRaceBest(id, skill);
  const best = { place: old ? Math.min(old.place, place) : place, t: old ? Math.min(old.t, t) : t, date: new Date().toISOString() };
  try { localStorage.setItem(raceKey(id, skill), JSON.stringify(best)); } catch (_) { /* storage blocked */ }
  return { place: !old || place < old.place, time: !old || t < old.t };
}

function loadRivalSkill() {
  try {
    const v = localStorage.getItem(RIVAL_SKILL_KEY);
    if (v && RIVAL_SKILLS[v]) return v;
  } catch (_) { /* storage blocked */ }
  return 'pro';
}
let rivalSkill = loadRivalSkill();
function changeRivalSkill(step) {
  const i = SKILL_ORDER.indexOf(rivalSkill);
  rivalSkill = SKILL_ORDER[(i + step + SKILL_ORDER.length) % SKILL_ORDER.length];
  try { localStorage.setItem(RIVAL_SKILL_KEY, rivalSkill); } catch (_) { /* storage blocked */ }
  renderCourses();
}

function loadList(key) {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(list) ? list.filter((r) => typeof r.t === 'number') : [];
  } catch (_) {
    return [];
  }
}
const loadRecords = () => loadList(RECORDS_KEY);
const loadTrial = (id) => loadList(trialKey(id));

// Free flight: longest first. Time trial: fastest first. Top 10 kept.
function saveTo(key, t, longestFirst, extra = {}) {
  const list = loadList(key);
  const isBest = !list.length || (longestFirst ? t > list[0].t : t < list[0].t);
  list.push({ t, date: new Date().toISOString(), ...extra });
  list.sort((a, b) => (longestFirst ? b.t - a.t : a.t - b.t));
  try {
    localStorage.setItem(key, JSON.stringify(list.slice(0, 10)));
  } catch (_) { /* storage blocked: the run still shows */ }
  return isBest;
}

function loadSensitivity() {
  try {
    const v = localStorage.getItem(SENSITIVITY_KEY);
    if (v && SENSITIVITY[v]) return v;
  } catch (_) { /* storage blocked */ }
  return 'medium';
}
let sensitivity = loadSensitivity();

function changeSensitivity(step) {
  const i = SENSITIVITY_ORDER.indexOf(sensitivity);
  sensitivity = SENSITIVITY_ORDER[(i + step + SENSITIVITY_ORDER.length) % SENSITIVITY_ORDER.length];
  try { localStorage.setItem(SENSITIVITY_KEY, sensitivity); } catch (_) { /* storage blocked */ }
  renderMenu();
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

// ---------------------------------------------------------------------------
// Screens / state machine
// ---------------------------------------------------------------------------
// title -> menu -> (courses ->) center -> countdown -> flight -> over
// flight -> rewinding -> flight (time trial) ; menu -> records -> menu
// any run state -> paused on disconnect
let state = 'boot';
let controllerConnected = false;
let resumeAfterCenter = false;  // reconnect mid-run: center again, then continue
let pausedFrom = null;
let menuIndex = 0;
let courseIndex = 0;
let overIndex = 0;
let countdownTimer = null;
let crashTimer = null;

const panels = ['ui-title', 'ui-menu', 'ui-twop', 'ui-free', 'ui-courses', 'ui-records', 'ui-center', 'ui-over', 'ui-paused'];
const RUN_VIEW_STATES = ['countdown', 'flight', 'crashing', 'rewinding'];

function controllerMode(s) {
  switch (s) {
    case 'menu': case 'twop': case 'free': case 'courses': case 'records': case 'over': return 'menu';
    case 'center': return twoP && P1.centered ? 'wait' : 'center';
    case 'center': return 'center';
    case 'countdown': case 'crashing': case 'rewinding': return 'wait';
    case 'flight': return onCourse() ? 'trial' : 'flight'; // races use the trial controls (Rewind)
    default: return null;
  }
}

function setState(next) {
  if (next === 'menu' && twoP) next = 'twop'; // split screen: its lobby is the main menu
  state = next;
  if (next === 'center' && twoP) { P1.centered = false; P2.centered = false; }
  if (next === 'center') sendPlane();
  const visible = {
    title: 'ui-title', menu: 'ui-menu', twop: 'ui-twop', free: 'ui-free', courses: 'ui-courses', records: 'ui-records',
    center: 'ui-center', over: 'ui-over', paused: 'ui-paused',
  }[next];
  panels.forEach((id) => $(id).classList.toggle('hidden', id !== visible));
  const hudOn = RUN_VIEW_STATES.includes(next) || (next === 'paused' && resumeAfterCenter);
  $('hud').classList.toggle('hidden', !hudOn);
  $('hud').classList.toggle('trial', onCourse());
  $('hud').classList.toggle('free', gameMode === 'free'); // Free Flight: the radar
  $('hud').classList.toggle('race', gameMode === 'race');
  hud2Root.className = `${$('hud').className} hud2`;
  if (next !== 'countdown' && next !== 'rewinding') $('ui-countdown').classList.add('hidden');

  audio.music(['title', 'menu', 'twop', 'free', 'courses', 'records', 'over', 'center'].includes(next) && !(next === 'center' && resumeAfterCenter));
  audio.pause(next === 'paused');
  if (next === 'menu') renderMenu();
  if (next === 'twop') renderTwoP();
  if (next === 'courses') renderCourses();
  if (next === 'free') renderFree();
  if (next === 'records') renderRecords();
  if (next === 'over') renderOver();
  if (next === 'center') {
    $('center-course').textContent = gameMode === 'race' ? `Race · ${course.name} · ${RIVAL_SKILLS[rivalSkill].label} rivals`
      : (gameMode === 'trial' ? `${course.name} · ${course.difficulty}` : 'Free Flight');
    $('center-resume-note').textContent = resumeAfterCenter ? 'Your run is paused and will continue after the countdown.' : '';
    if (twoP) centerNote2P();
  }
  if (['menu', 'twop', 'free', 'records', 'title'].includes(next) || (next === 'courses' && !coursesForRace)) {
    gameMode = 'free';
    course = null;
    endRace();
    showRings();
  }
  if (next === 'courses' && coursesForRace) { course = null; endRace(); showRings(); }
  sendMode();
}

function sendMode() {
  const mode = controllerMode(state);
  if (controllerConnected && mode) socket.emit('mode', mode);
  sendMode2();
}
// The phone needs the plane for its throttle label (mph) and, for Stealth, the trick pad (Free Flight only).
function sendPlane() {
  if (controllerConnected) socket.emit('plane', { cruise: Math.round(P1.flight.plane.cruise * MPH), top: THROTTLE_TOP, tricks: !!P1.flight.plane.tricks && gameMode === 'free' });
  sendPlane2();
}

function bestTrial(id) {
  const r = loadTrial(id);
  return r.length ? formatTime(r[0].t) : '—';
}

function medal(place) {
  const cls = place === 1 ? 'gold' : place === 2 ? 'silver' : place === 3 ? 'bronze' : 'plain';
  return `<span class="medal ${cls}">${ordinal(place)}</span>`;
}

function renderMenu() {
  $('menu-sensitivity').textContent = SENSITIVITY[sensitivity].label;
  $('menu-plane').textContent = planeName(planeId);
  highlight('menu-options', menuIndex);
}

// The course list is shared by Time Trial and Race.
let coursesForRace = false;
function renderCourses() {
  $('courses-title').textContent = coursesForRace ? 'Race' : 'Time Trial';
  $('courses-help').textContent = coursesForRace
    ? (twoP ? 'Race each other and 3 rivals through every ring to the gold gate. One lap. Bumping is allowed.'
      : 'Beat 3 rivals through every ring to the gold gate. One lap. Bumping is allowed.')
    : 'Fly through every ring in order, then the gold gate. One lap.';
  const list = $('course-options');
  list.innerHTML = '';
  courses.forEach((c) => {
    const li = document.createElement('li');
    li.className = 'course';
    let best = bestTrial(c.id);
    if (coursesForRace) {
      const r = loadRaceBest(c.id, rivalSkill);
      best = r ? `${medal(r.place)} ${formatTime(r.t)}` : '—';
    }
    li.innerHTML = `<span class="course-name">${c.name}</span>`
      + `<span class="difficulty ${c.difficulty.toLowerCase()}">${c.difficulty}</span>`
      + `<span class="course-best">${best}</span>`;
    list.appendChild(li);
  });
  const g = document.createElement('li');
  g.className = 'setting';
  g.innerHTML = coursesForRace
    ? `Rival skill <span class="setting-value"><span class="arrow">&#9664;</span><span id="skill-setting">${RIVAL_SKILLS[rivalSkill].label}</span><span class="arrow">&#9654;</span></span>`
    : `Ghost <span class="setting-value"><span class="arrow">&#9664;</span><span id="ghost-setting">${ghostOn ? 'On' : 'Off'}</span><span class="arrow">&#9654;</span></span>`;
  list.appendChild(g);
  const back = document.createElement('li');
  back.textContent = 'Back';
  list.appendChild(back);
  highlight('course-options', courseIndex);
}

// Records: pick Free Flight or a course, then Time Trial or Race, then the rival skill; top 3 below.
const rec3 = { course: 0, mode: 0, skill: 1 }; // course 0 = Free Flight; mode 0 = Time Trial, 1 = Race
let recRow = 0;
function recordRows() {
  const rows = ['course'];
  if (rec3.course > 0) rows.push('mode');
  if (rec3.course > 0 && rec3.mode === 1) rows.push('skill');
  rows.push('back');
  return rows;
}
function changeRecord(row, step) {
  if (row === 'course') rec3.course = (rec3.course + step + courses.length + 1) % (courses.length + 1);
  if (row === 'mode') rec3.mode = 1 - rec3.mode;
  if (row === 'skill') rec3.skill = (rec3.skill + step + SKILL_ORDER.length) % SKILL_ORDER.length;
  recRow = Math.min(recRow, recordRows().length - 1);
}
function renderRecords() {
  const rows = recordRows();
  const c = rec3.course > 0 ? courses[rec3.course - 1] : null;
  const skill = SKILL_ORDER[rec3.skill];
  const arrows = (label, value) => `${label} <span class="setting-value"><span class="arrow">&#9664;</span><span>${value}</span><span class="arrow">&#9654;</span></span>`;
  $('records-options').innerHTML = rows.map((r) => {
    if (r === 'course') return `<li class="setting">${arrows('Course', c ? c.name : 'Free Flight')}</li>`;
    if (r === 'mode') return `<li class="setting">${arrows('Mode', rec3.mode ? 'Race' : 'Time Trial')}</li>`;
    if (r === 'skill') return `<li class="setting">${arrows('Difficulty', RIVAL_SKILLS[skill].label)}</li>`;
    return '<li>Back</li>';
  }).join('');
  highlight('records-options', recRow);
  const race = c && rec3.mode === 1;
  const list = race ? loadRaceList(c.id, skill) : (c ? loadTrial(c.id) : loadRecords());
  const tag = (r) => { const id = PLANES[r.plane] ? r.plane : 'classic'; return `<span class="plane-tag ${id}"><i></i>${planeName(id)}</span>`; }; // older records: Classic
  const when = (r) => { const d = new Date(r.date); return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`; };
  $('records-list').innerHTML = [0, 1, 2].map((i) => {
    const r = list[i];
    if (!r) return `<li class="${race ? 'race-row ' : ''}missing"><span class="rank">${i + 1}.</span>${race ? '<span class="time">—</span>' : ''}<span class="time">—</span><span class="plane-tag"></span><span class="date">—</span></li>`;
    if (race) return `<li class="race-row${i === 0 ? ' top' : ''}"><span class="rank">${i + 1}.</span>${medal(r.place)}<span class="time">${formatTime(r.t)}</span>${tag(r)}<span class="date">${when(r)}</span></li>`;
    return `<li class="${i === 0 ? 'top' : ''}"><span class="rank">${i + 1}.</span><span class="time">${formatTime(r.t)}</span>${tag(r)}`
      + `<span class="date">${r.top ? `top ${Math.round((r.top / 3.6) * MPH)} mph · ` : ''}${when(r)}</span></li>`;
  }).join('');
  $('records-caption').textContent = c ? (race ? `${c.name} · Race · ${RIVAL_SKILLS[skill].label} rivals · best place first` : `${c.name} · Time Trial · fastest first`) : 'Free Flight · longest flights first';
}

let lastRun = { time: 0, crashed: false, finished: false, best: false, rewinds: 0 };
function renderOver() {
  if (gameMode === 'race') { renderRaceOver(); return; }
  if (lastRun.twoP) { renderFreeOver2P(); return; }
  const trial = gameMode === 'trial';
  let title = lastRun.crashed ? 'Crashed!' : 'Run ended';
  if (lastRun.finished) title = trial ? 'Finished!' : 'Landed!';
  $('over-title').textContent = title;
  $('over-course').textContent = trial ? course.name : '';
  $('over-time').textContent = formatTime(lastRun.time);
  $('over-time').classList.toggle('void', trial && !lastRun.finished);
  $('over-note').textContent = trial && !lastRun.finished ? 'No time saved'
    : (!trial && !lastRun.landed ? `No time saved: land on the Champ de Mars to save it${lastRun.landFail && lastRun.crashed ? ` (${lastRun.landFail})` : ''}` : '');
  $('over-time').classList.toggle('void', !lastRun.finished);
  $('over-best').textContent = 'New best!';
  $('over-best').classList.toggle('hidden', !lastRun.best);
  $('over-rewinds').textContent = trial && lastRun.finished ? `Rewinds: ${lastRun.rewinds}`
    : (lastRun.takedowns != null ? `Takedowns: ${lastRun.takedowns}` : '');
  const board = $('over-board');
  board.innerHTML = '';
  board.classList.remove('race');
  if (trial && lastRun.finished && lastRun.ghostTime != null) {
    const diff = lastRun.time - lastRun.ghostTime;
    const rows = [
      { who: 'You', t: lastRun.time, gap: `${diff <= 0 ? '−' : '+'}${Math.abs(diff).toFixed(1)} s`, you: true },
      { who: lastRun.ghostPlane && lastRun.ghostPlane !== planeId && PLANES[lastRun.ghostPlane] ? `Ghost (${PLANES[lastRun.ghostPlane].name || lastRun.ghostPlane})` : 'Ghost', t: lastRun.ghostTime, gap: '' },
    ].sort((x, y) => x.t - y.t);
    board.innerHTML = rows.map((r, i) => `<li class="${r.you ? 'you' : 'ghost'}"><span class="rank">${i + 1}.</span>`
      + `<span class="who">${r.who}</span><span class="time">${formatTime(r.t)}</span>`
      + `<span class="gap ${diff <= 0 ? 'ahead' : 'behind'}">${r.gap}</span></li>`).join('');
  }
  board.classList.toggle('hidden', !board.children.length);
  const options = trial
    ? [['retry', 'Retry'], ['courses', 'Choose course'], ['menu', 'Main menu']]
    : [['again', 'Respawn / Fly again'], ['menu', 'Main menu']];
  $('over-options').innerHTML = options.map(([a, t]) => `<li data-action="${a}">${t}</li>`).join('');
  highlight('over-options', overIndex);
}

// Race results: everyone's place and time. Rivals still flying keep racing in
// the background, and their times fill in here as they finish.
function raceBoardRows() {
  return standings(race).map((e, i) => {
    const p = e.p.plane;
    const name = `${e.isPlayer ? (twoP ? `Player ${e.n}` : 'You') : e.ps.name}${p && p.id !== 'classic' ? ` <small>· ${p.name}</small>` : ''}`;
    const color = e.isPlayer ? (e.n === 2 ? P2_COLOR_CSS : '#ff7a1a') : `#${e.ps.body.toString(16).padStart(6, '0')}`;
    let time = e.finish != null ? formatTime(e.finish) : (race.timeUp ? 'DNF' : 'racing…');
    if (e.isPlayer && e.finish == null) time = 'DNF';
    return `<li class="${e.isPlayer ? 'you' : 'rival'}"><span class="rank">${i + 1}.</span>`
      + `<span class="who"><span class="swatch" style="background:${color}"></span>${name}</span>`
      + `<span class="time">${time}</span></li>`;
  }).join('');
}
function renderRaceOver() {
  if (lastRun.twoP) { renderRaceOver2P(); return; }
  const done = lastRun.finished;
  $('over-title').textContent = done ? `${ordinal(lastRun.place)} place!` : (lastRun.timeUp ? 'Time\'s up!' : 'Race ended');
  $('over-course').textContent = `${course.name} · ${RIVAL_SKILLS[race.skillId].label} rivals`;
  $('over-time').textContent = formatTime(lastRun.time);
  $('over-time').classList.toggle('void', !done);
  $('over-note').textContent = done ? '' : (lastRun.timeUp ? 'Races end after 10 minutes. No result saved' : 'No result saved');
  const newBest = done && lastRun.best.time;
  $('over-best').textContent = 'New best time!';
  $('over-best').classList.toggle('hidden', !newBest);
  $('over-rewinds').textContent = '';
  const board = $('over-board');
  const rows = raceBoardRows();
  board.innerHTML = rows;
  board.dataset.rows = rows;
  board.classList.add('race');
  board.classList.remove('hidden');
  const options = [['retry', 'Race again'], ['courses', 'Choose course'], ['menu', 'Main menu']];
  $('over-options').innerHTML = options.map(([a, t]) => `<li data-action="${a}">${t}</li>`).join('');
  highlight('over-options', overIndex);
}

function highlight(listId, index) {
  [...$(listId).children].forEach((li, i) => li.classList.toggle('selected', i === index));
}

// ---------------------------------------------------------------------------
// Free Flight bots (freebots.js): ~50 planes round Paris, main menu "Bots: On/Off"
// ---------------------------------------------------------------------------
let botsOn = (() => { try { return localStorage.getItem(BOTS_KEY) === 'on'; } catch (_) { return false; } })();
function toggleBots() {
  botsOn = !botsOn;
  try { localStorage.setItem(BOTS_KEY, botsOn ? 'on' : 'off'); } catch (_) { /* storage blocked */ }
  renderFree();
}
// The Free Flight settings screen (main menu > Free Flight): Start, Bots, Back.
let freeIndex = 0;
function renderFree() {
  $('free-bots').textContent = botsOn ? 'On' : 'Off';
  $('free-bots-help').textContent = botsOn ? 'About 50 other planes fly round Paris. Hunters and Bullies will come after you.' : 'Just you and the city.';
  highlight('free-options', freeIndex);
}
let freeBots = null;
const botHolders = []; // one model holder per bot, made the first time it comes near
function hideBots() { botHolders.forEach((g) => { if (g) g.visible = false; }); }
function youForBots() {
  return {
    pos: flight.pos, vel: flight.vel, yaw: flight.yaw, pitch: flight.pitch, speed: flight.speed, plane: flight.plane,
    boosting: flight.boosting, top: flight.boosting || input.throttle >= 0.98, ground: flight.ground,
    alive: state === 'flight' && plane.visible && (!twoP || cur.flying()), landGuide, landed: flight.landed,
  };
}
function runFreeBots(dt) {
  if (twoP) { use(P2); const y2 = youForBots(); use(P1); stepFreeBots(freeBots, dt, youForBots(), [y2]); } else stepFreeBots(freeBots, dt, youForBots());
  for (const e of freeBots.events) {
    if (twoP && (e.type === 'youCrash' || e.type === 'youBump')) { // whose plane it was
      use(e.who === 1 ? P2 : P1);
      try { if (e.type === 'youCrash') { flight.notice = null; crash(); } else { flight.push.x += e.push.x; flight.push.y += e.push.y; flight.push.z += e.push.z; flight.speed *= 0.85; audio.thud(); } } finally { use(P1); }
      continue;
    }
    const near = (q) => camera.position.distanceTo(tmp.set(q.x, q.y, q.z)) < 1200;
    if (e.type === 'crash' && near(e.pos)) {
      explode(new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z), new THREE.Vector3(e.vel.x, e.vel.y, e.vel.z), [e.bot.body, e.bot.wing, 0x1d2330], false);
      if (camera.position.distanceTo(tmp.set(e.pos.x, e.pos.y, e.pos.z)) < 400) audio.thud();
    } else if (e.type === 'youCrash' && state === 'flight') {
      flight.notice = null;
      crash();
    } else if (e.type === 'youBump' && state === 'flight') {
      flight.push.x += e.push.x; flight.push.y += e.push.y; flight.push.z += e.push.z;
      flight.speed *= 0.85;
      audio.thud();
    }
  }
  freeBots.events.length = 0;
}
function syncFreeBots(dt) {
  if (!freeBots) return;
  for (const b of freeBots.bots) {
    const p = b.p;
    const show = botVisible(b) && camera.position.distanceTo(tmp.set(p.pos.x, p.pos.y, p.pos.z)) < freeBots.near;
    let g = botHolders[b.id];
    if (!show) { if (g) g.visible = false; continue; }
    if (!g) { g = botHolders[b.id] = planeHolder(); }
    setModel(g, `${b.planeId}-${b.id}`, () => buildModel(b.planeId, b.body, b.wing));
    g.visible = true;
    g.position.set(p.pos.x, p.pos.y, p.pos.z);
    g.rotation.set(p.pitch, p.yaw, -p.roll);
    if (g.userData.prop && state !== 'paused') g.userData.prop.rotation.z += dt * (p.boosting ? 60 : 38);
    const onGround = b.mode === 'rollout' || b.mode === 'parked' || b.mode === 'takeoff' || b.mode === 'final';
    if (g.userData.gear && b.planeId !== 'classic') g.userData.gear.visible = onGround || b.mode === 'climb';
  }
}

function startCentering(resume) {
  if (twoP && !p2Connected && !resume) { setState('twop'); return; } // player 2 has to be there
  resumeAfterCenter = resume;
  if (!resume) {
    ringIndex = 0;
    rewinds = 0;
    ghost = gameMode === 'trial' ? loadBestGhost(course.id) : null;
    const gp = ghost ? ghost.plane : planeId;
    setModel(ghostPlane, gp, ghostModel(gp));
    rec = gameMode === 'trial' ? { t: 0, f: [], rings: [] } : null;
    endRace();
    if (gameMode === 'race') {
      const slot = twoP ? 0 : Math.floor(Math.random() * 4); // random grid spot (split screen: the front row, side by side)
      resetFlight(gridSpot(course, slot));
      race = createRace(course, rivalSkill, { hits, ceiling: PARIS_CEILING, seed: (Math.random() * 1e9) | 0, playerSlot: slot, player: flight,
        player2: twoP ? P2.flight : null, playerSlot2: 1 });
      race.bots.forEach((b, i) => { const id = b.p.plane.id; setModel(rivalPlanes[i], id, () => buildModel(id, RIVALS[i].body, RIVALS[i].wing)); });
      syncRivals();
    } else if (gameMode === 'trial') {
      resetFlight(course.spawn);
    } else {
      resetFlight(runwayStart(twoP ? -12 : 0)); // Free Flight starts on the ground at the Champ de Mars
      flight.ground = 'roll';
      flight.speed = 0;
      landGuide = false;
      if (botsOn) freeBots = createFreeBots({ hits, ceiling: PARIS_CEILING, runway, meta: PARIS, terrainAt: parisWorld.terrainAt, seed: (Math.random() * 1e9) | 0 });
    }
    setup2P();
    showRings();
    parisWorld.preload(new THREE.Vector3(flight.pos.x, 0, flight.pos.z)); // stream the start area in first
  }
  setState('center');
}

function startFree() {
  gameMode = 'free';
  course = null;
  startCentering(false);
}

function startTrial(c) {
  gameMode = 'trial';
  course = c;
  startCentering(false);
}

function startRace(c) {
  gameMode = 'race';
  course = c;
  startCentering(false);
}

function endRace() {
  race = null;
  freeBots = null;
  hideBots();
  parisWorld.resetTrees(); // trees Fatso knocked down stand again
  rivalPlanes.forEach((g) => { g.visible = false; });
  setSeeThrough(P1.plane, false);
  setSeeThrough(P2.plane, false);
}

// 3-2-1-GO. `kind` is 'countdown' (start / resume) or 'rewinding'.
function startCountdown(kind = 'countdown') {
  clearTimeout(countdownTimer);
  setState(kind);
  const el = $('ui-countdown');
  const steps = ['3', '2', '1', 'GO!'];
  let i = 0;
  const tick = () => {
    el.textContent = steps[i];
    audio.beep(steps[i] === 'GO!');
    el.classList.remove('hidden', 'pop');
    void el.offsetWidth;
    el.classList.add('pop');
    if (steps[i] === 'GO!') {
      resumeAfterCenter = false;
      if (race) {
        for (const e of race.players) {
          e.active = true;
          if (race.t > 0) e.protUntil = race.t + PROTECT_TIME; // see-through after a respawn
        }
      }
      setState('flight');
      el.classList.remove('hidden');
      countdownTimer = setTimeout(() => el.classList.add('hidden'), 700);
      return;
    }
    i++;
    countdownTimer = setTimeout(tick, 1000);
  };
  tick();
}

// Back to the last ring passed. The clock keeps running; boost is unchanged.
function rewind() {
  if (twoP) { audio.rewind(); respawn2P(cur); return; }
  const p = rewindPoint();
  const boost = flight.boost;
  const locked = flight.boostLocked;
  const time = flight.time;
  resetFlight(p);
  flight.boost = boost;
  flight.boostLocked = locked;
  flight.time = time;
  rewinds++;
  audio.rewind();
  if (race) { race.you.active = false; resetPlayerProgress(race, ringIndex); }
  showRings();
  startCountdown('rewinding');
}

function endRun(crashed) {
  if (twoP) { // split screen: nothing is saved
    lastRun = { twoP: true, time: P1.flight.time, crashed, finished: !!(race && race.players.some((e) => e.finish != null)),
      takedowns: freeBots ? [0, 1].map((i) => (freeBots.takedownsBy || [])[i] || 0) : null };
    overIndex = 0;
    return;
  }
  if (gameMode === 'race') {
    lastRun = { time: flight.time, crashed, finished: false, best: null, place: 0 };
  } else if (gameMode === 'trial') {
    lastRun = { time: flight.time, crashed, finished: false, best: false, rewinds };
  } else {
    // Free Flight: the time only counts if you landed on the Champ de Mars.
    const landed = flight.landed;
    lastRun = { time: flight.time, crashed, finished: landed, landed, landFail: flight.landFail, rewinds: 0, takedowns: freeBots ? freeBots.takedowns : null,
      best: landed && saveTo(RECORDS_KEY, flight.time, true, { top: Math.round((flight.topCruise || CRUISE_SPEED) * 3.6), plane: planeId }) };
    if (lastRun.best) audio.newRecord();
  }
  overIndex = 0;
}

function finishTrial() {
  audio.finish();
  const best = saveTo(trialKey(course.id), flight.time, false, { plane: planeId });
  const mine = loadGhost(course.id);
  if (rec && (!mine || flight.time < mine.t)) { // the ghost is your best in this plane
    recordFrame();
    rec.t = flight.time;
    saveGhost(course.id, rec);
  }
  if (best) audio.newRecord();
  lastRun = { time: flight.time, crashed: false, finished: true, best, rewinds, ghostTime: racingGhost() ? ghost.t : null, ghostPlane: racingGhost() ? ghost.plane : null };
  overIndex = 0;
  setState('over');
}

function finishRace() {
  audio.finish();
  if (twoP) { me().finish = race.t; cur.finished = true; plane.visible = false; return; } // the race ends when both are in
  race.you.finish = race.t;
  const place = standings(race).indexOf(race.you) + 1;
  const best = saveRaceResult(course.id, race.skillId, place, flight.time);
  if (best.place || best.time) audio.newRecord();
  lastRun = { time: flight.time, crashed: false, finished: true, best, place };
  overIndex = 0;
  setState('over');
}

function crash() {
  if (state !== 'flight') return;
  explode(flight.pos.clone(), flight.vel.clone(), flight.plane.id === 'stealth' ? [0x2b2e33, 0x23262a, 0xffffff, 0xffc04d] : null);
  plane.visible = false;
  audio.crash();
  if (twoP) { // split screen: only this player is out, for a moment
    if (race) me().active = false;
    flight.trick = null;
    cur.down = race ? CRASH_SHOW : 2;
    return;
  }
  if (gameMode === 'race') {
    // Races go on: back to the last ring after a short look at the crash.
    race.you.active = false;
    setState('crashing');
    crashTimer = setTimeout(() => { plane.visible = true; rewind(); }, CRASH_SHOW * 1000);
    return;
  }
  endRun(true);
  setState('crashing');
  crashTimer = setTimeout(() => setState('over'), 1600);
}

function moveIndex(name, index, count) {
  if (name === 'up' || name === 'left') return (index + count - 1) % count;
  if (name === 'down' || name === 'right') return (index + 1) % count;
  return index;
}

function onButton(name) {
  if (['menu', 'free', 'courses', 'records', 'over', 'center'].includes(state)) audio.ui(name === 'ok' ? 'select' : 'move');
  switch (state) {
    case 'menu': {
      const items = $('menu-options').children;
      const current = items[menuIndex].dataset.action;
      if (current === 'sensitivity' && (name === 'left' || name === 'right')) {
        changeSensitivity(name === 'left' ? -1 : 1);
        return;
      }
      if (current === 'plane' && (name === 'left' || name === 'right')) {
        changePlane(name === 'left' ? -1 : 1);
        return;
      }
      if (name === 'ok') {
        if (current === 'free') { freeIndex = 0; setState('free'); }
        if (current === 'trial') { coursesForRace = false; courseIndex = 0; setState('courses'); }
        if (current === 'race') { coursesForRace = true; courseIndex = 0; setState('courses'); }
        if (current === 'records') { recRow = 0; setState('records'); }
        if (current === 'twop') { twoP = true; twopIndex = 0; setState('twop'); }
        if (current === 'sensitivity') changeSensitivity(1);
        if (current === 'plane') changePlane(1);
        return;
      }
      menuIndex = moveIndex(name, menuIndex, items.length);
      renderMenu();
      break;
    }
    case 'free': { // Free Flight settings: Start, Bots, Back
      const action = $('free-options').children[freeIndex].dataset.action;
      if (action === 'bots' && (name === 'left' || name === 'right' || name === 'ok')) { toggleBots(); return; }
      if (name === 'ok') { if (action === 'start') startFree(); else setState('menu'); return; }
      if (name === 'up' || name === 'down') freeIndex = moveIndex(name, freeIndex, 3);
      highlight('free-options', freeIndex);
      break;
    }
    case 'courses': {
      const count = courses.length + 2; // courses, Ghost / Rival skill row, Back
      const onSettingRow = courseIndex === courses.length;
      if (onSettingRow && (name === 'left' || name === 'right' || name === 'ok')) {
        if (coursesForRace) changeRivalSkill(name === 'left' ? -1 : 1);
        else toggleGhost();
        return;
      }
      if (name === 'ok') {
        if (courseIndex < courses.length) (coursesForRace ? startRace : startTrial)(courses[courseIndex]);
        else setState('menu');
        return;
      }
      if (name === 'up' || name === 'down') courseIndex = moveIndex(name, courseIndex, count);
      highlight('course-options', courseIndex);
      break;
    }
    case 'records': {
      const rows = recordRows(); const row = rows[recRow];
      if (row === 'back' && name === 'ok') { setState('menu'); return; }
      if (name === 'left' || name === 'right' || name === 'ok') changeRecord(row, name === 'left' ? -1 : 1);
      if (name === 'up' || name === 'down') recRow = moveIndex(name, recRow, rows.length);
      renderRecords();
      break;
    }
    case 'twop': onLobbyButton(name); break;
    case 'center':
      if (name === 'ok' && twoP) { P1.centered = true; tryStart2P(); break; }
      if (name === 'ok') startCountdown();
      break;
    case 'flight':
      if (name === 'endrun') {
        endRun(false);
        setState('over');
      }
      if (name === 'rewind' && onCourse() && (!twoP || P1.flying())) rewind();
      if (name === 'land' && gameMode === 'free' && !flight.ground) { landGuide = !landGuide; audio.ui('select'); }
      if (name === 'trick-loop') startTrick('loop');
      if (name === 'trick-left' || name === 'trick-right') startTrick('roll', name === 'trick-left' ? -1 : 1);
      break;
    case 'over': {
      const items = $('over-options').children;
      if (name === 'ok') {
        const action = items[overIndex].dataset.action;
        if (action === 'again') startFree();
        if (action === 'retry') (gameMode === 'race' ? startRace : startTrial)(course);
        if (action === 'courses') { coursesForRace = gameMode === 'race'; courseIndex = Math.max(0, courses.indexOf(course)); setState('courses'); }
        if (action === 'menu') { menuIndex = 0; setState('menu'); }
        return;
      }
      overIndex = moveIndex(name, overIndex, items.length);
      highlight('over-options', overIndex);
      break;
    }
    default:
      break;
  }
}

function onControllerStatus(connected) {
  const wasConnected = controllerConnected;
  controllerConnected = connected;
  if (connected) { socket.emit('volume', audio.volumes); sendPlane(); } // the phone's sliders start where you left them
  if (connected && !wasConnected) {
    if (state === 'paused') {
      if (pausedFrom === 'run') startCentering(true);
      else setState(pausedFrom || 'menu');
      pausedFrom = null;
    } else if (state === 'title' || state === 'boot') {
      menuIndex = 0;
      setState('menu');
    } else {
      sendMode();
    }
  } else if (!connected && wasConnected) {
    clearTimeout(countdownTimer);
    if (['flight', 'countdown', 'rewinding'].includes(state) || (state === 'center' && resumeAfterCenter)) {
      pausedFrom = 'run';
      resumeAfterCenter = true;
      setState('paused');
    } else if (state === 'crashing' && gameMode === 'race') {
      clearTimeout(crashTimer);
      plane.visible = true;
      const keep = { time: flight.time, boost: flight.boost, locked: flight.boostLocked };
      resetFlight(rewindPoint());
      flight.time = keep.time; flight.boost = keep.boost; flight.boostLocked = keep.locked;
      resetPlayerProgress(race, ringIndex);
      pausedFrom = 'run';
      resumeAfterCenter = true;
      setState('paused');
    } else if (state === 'crashing') {
      clearTimeout(crashTimer);
      pausedFrom = 'over';
      setState('paused');
    } else {
      pausedFrom = state === 'center' ? (onCourse() ? 'courses' : 'menu') : state;
      setState('paused');
    }
  }
}

// ---------------------------------------------------------------------------
// HUD: time, speed, altitude, boost; in a trial also rings, arrow and minimap
// ---------------------------------------------------------------------------
let hud = {
  root: $('hud'), time: $('hud-time'), speed: $('hud-speed'), alt: $('hud-alt'), boost: $('boost-fill'), notice: $('hud-notice'),
  rings: $('hud-rings'), ringsBox: $('hud-rings-box'), arrow: $('ring-arrow'), map: $('minimap'),
  place: $('hud-place'), placeBox: $('hud-place-box'),
};
let mapCtx = hud.map.getContext('2d');

let gapTimer = null;
function showGap(diff) {
  const el = $('hud-gap');
  el.textContent = `${diff <= 0 ? '−' : '+'}${Math.abs(diff).toFixed(1)} s`;
  el.className = `hud-gap ${diff <= 0 ? 'ahead' : 'behind'}`;
  clearTimeout(gapTimer);
  gapTimer = setTimeout(() => el.classList.add('hidden'), 2000);
}

function pulseCounter() {
  hud.ringsBox.classList.remove('bump');
  void hud.ringsBox.offsetWidth;
  hud.ringsBox.classList.add('bump');
}

function updateHud() {
  hud.time.textContent = formatTime(flight.time);
  hud.speed.textContent = Math.round(flight.speed * MPH);
  // altitude above the ground under the plane
  hud.alt.textContent = Math.max(0, Math.round((flight.pos.y - parisWorld.terrainAt(flight.pos.x, flight.pos.z)) * FEET));
  hud.boost.style.transform = `scaleX(${flight.boost.toFixed(3)})`;
  hud.boost.classList.toggle('locked', flight.boostLocked);
  hud.boost.classList.toggle('active', flight.boosting);
  const n = state === 'flight' ? flight.notice : null;
  hud.notice.classList.toggle('hidden', !n);
  if (n) {
    hud.notice.textContent = n.text;
    hud.notice.classList.toggle('info', !!n.info);
  }
  if (race) {
    const place = standings(race).indexOf(me()) + 1;
    if (hud.place.dataset.place !== String(place)) {
      hud.place.dataset.place = String(place);
      hud.place.textContent = ordinal(place);
      hud.placeBox.classList.remove('bump');
      void hud.placeBox.offsetWidth;
      hud.placeBox.classList.add('bump');
    }
  }
  // LAND directions: the arrow, the marker and a checklist for touching down.
  const guiding = landGuide && gameMode === 'free' && state === 'flight' && !flight.ground;
  landMarker.visible = guiding;
  if (guiding) {
    const T = landTarget();
    landMarker.position.set(T.x, T.y, T.z);
    landMarker.visible = !T.final;
    const dist = Math.hypot(T.x - flight.pos.x, T.z - flight.pos.z) / PARIS.scale; // real metres
    const ok = (b) => (b ? '✓' : '✗');
    const slow = input.throttle <= 0.02 && flight.speed <= flight.plane.cruise * 1.06;
    hud.notice.classList.remove('hidden');
    hud.notice.classList.add('info');
    hud.notice.textContent = T.final
      ? `Land on the strip · Slowest ${ok(slow)} · Boost off ${ok(!flight.boosting)} · Wings level ${ok(Math.abs(flight.roll) < TOUCH_BANK)}`
      : `Landing strip ${(dist * 0.000621371).toFixed(1)} mi · fly to the orange marker`;
    pointArrow(T);
  } else if (botThreat() && state === 'flight') { // a hunter or bully is after you
    const b = botThreat();
    hud.notice.classList.remove('hidden', 'info');
    hud.notice.textContent = `${PERSONALITIES[b.kind].label} on your tail!`;
    pointArrow(b.p.pos);
  } else if (!onCourse()) hud.arrow.classList.add('hidden');
  if (input.look && state === 'flight' && hud.notice.classList.contains('hidden')) {
    hud.notice.classList.remove('hidden'); hud.notice.classList.add('info'); hud.notice.textContent = 'Looking back';
  }
  hud.arrow.classList.toggle('threat', !guiding && !!botThreat());
  if (onCourse() && course) {
    const total = course.rings.length;
    hud.rings.textContent = `${Math.min(ringIndex + 1, total)} / ${total}`;
    updateArrow();
    drawMinimap();
  } else if (gameMode === 'free') drawRadar();
}

// Arrow at the screen edge when the next ring is out of view.
const projected = new THREE.Vector3();
function updateArrow() {
  const r = course.rings[ringIndex];
  if (!r || state !== 'flight') { hud.arrow.classList.add('hidden'); return; }
  pointArrow(r.pos);
}
function pointArrow(target) {
  projected.set(target.x, target.y, target.z).project(camera);
  let { x, y } = projected;
  const behind = projected.z > 1;
  if (behind) { x = -x; y = -Math.abs(y) - 1; } // behind you: point from the bottom edge
  if (!behind && Math.abs(x) < 0.92 && Math.abs(y) < 0.88) { hud.arrow.classList.add('hidden'); return; }
  hud.arrow.classList.remove('hidden');
  const ang = Math.atan2(y, x);
  // Push the point out to an ellipse just inside the screen edge.
  const ex = Math.cos(ang) * 0.86;
  const ey = Math.sin(ang) * 0.8;
  const sx = (ex * 0.5 + 0.5) * (hud.root.clientWidth || window.innerWidth); // split screen: this player's half
  const sy = (-ey * 0.5 + 0.5) * (hud.root.clientHeight || window.innerHeight);
  hud.arrow.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%) rotate(${-ang}rad)`;
}

// Heading-up minimap centred on the plane.
const MAP_RANGE = 420; // metres from the plane to the map edge
function drawMinimap() {
  const c = hud.map;
  const size = c.clientWidth;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (c.width !== Math.round(size * dpr)) { c.width = c.height = Math.round(size * dpr); }
  const g = mapCtx;
  const R = size / 2;
  const k = R / MAP_RANGE;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, size, size);
  g.save();
  g.beginPath();
  g.arc(R, R, R - 1, 0, Math.PI * 2);
  g.fillStyle = 'rgba(20, 24, 31, 0.72)';
  g.fill();
  g.clip();
  // World -> map: translate to the plane, rotate so forward (yaw) points up.
  g.translate(R, R);
  g.rotate(flight.yaw);
  g.scale(k, k);
  g.translate(-flight.pos.x, -flight.pos.z);
  const samples = course.path.samples;
  g.beginPath();
  for (let i = 0; i < samples.length; i += 6) {
    const p = samples[i];
    if (i === 0) g.moveTo(p.x, p.z); else g.lineTo(p.x, p.z);
  }
  if (!course.path.open) g.closePath();
  g.lineWidth = 7 / k;
  g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  g.stroke();
  course.rings.forEach((r, i) => {
    if (i < ringIndex) return;
    g.beginPath();
    g.arc(r.pos.x, r.pos.z, (i === ringIndex ? 7 : 4) / k, 0, Math.PI * 2);
    g.fillStyle = r.gate ? '#ff9a1f' : (i === ringIndex ? '#ffe03a' : 'rgba(255, 224, 58, 0.45)');
    g.fill();
  });
  if (race) {
    race.bots.forEach((b, i) => {
      if (b.status === 'crashed') return;
      g.beginPath();
      g.arc(b.p.pos.x, b.p.pos.z, 6.5 / k, 0, Math.PI * 2);
      g.fillStyle = `#${RIVALS[i].body.toString(16).padStart(6, '0')}`;
      g.globalAlpha = b.status === 'wait' || race.t < b.protUntil ? 0.45 : 1;
      g.fill();
      g.globalAlpha = 1;
    });
  }
  if (ghostPlane.visible) {
    g.beginPath();
    g.arc(ghostPlane.position.x, ghostPlane.position.z, 6 / k, 0, Math.PI * 2);
    g.fillStyle = '#ffffff';
    g.fill();
  }
  g.restore();
  // The plane: always in the middle, pointing up.
  g.beginPath();
  g.moveTo(R, R - 9);
  g.lineTo(R + 6, R + 7);
  g.lineTo(R, R + 3);
  g.lineTo(R - 6, R + 7);
  g.closePath();
  g.fillStyle = cur === P2 ? P2_COLOR_CSS : '#ff7a1a';
  g.fill();
}

// Free Flight radar (same spot as the course map): heading-up, RADAR_RANGE round you. Bots are dots
// (red = after you), the other player in split screen is their colour, the landing strip is drawn
// (or a pip on the rim points to it when it's out of range). A sweep goes round, like a real one.
const RADAR_RANGE = 1400; // game m from the plane to the edge (~620 m real)
function drawRadar() {
  const c = hud.map;
  const size = c.clientWidth;
  if (!size) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (c.width !== Math.round(size * dpr)) { c.width = c.height = Math.round(size * dpr); }
  const g = mapCtx;
  const R = size / 2;
  const k = R / RADAR_RANGE;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, size, size);
  // the screen: dark green-black disc, range rings, cross hairs
  g.beginPath();
  g.arc(R, R, R - 1, 0, Math.PI * 2);
  g.fillStyle = 'rgba(8, 22, 16, 0.78)';
  g.fill();
  g.strokeStyle = 'rgba(110, 231, 160, 0.22)';
  g.lineWidth = 1;
  for (const f of [1 / 3, 2 / 3]) { g.beginPath(); g.arc(R, R, R * f, 0, Math.PI * 2); g.stroke(); }
  g.beginPath(); g.moveTo(R, 2); g.lineTo(R, size - 2); g.moveTo(2, R); g.lineTo(size - 2, R); g.stroke();
  g.beginPath(); g.arc(R, R, R - 1.5, 0, Math.PI * 2); g.strokeStyle = 'rgba(110, 231, 160, 0.5)'; g.lineWidth = 2; g.stroke();
  // the sweep
  const a = (performance.now() / 1000) * 2.2;
  g.save();
  g.beginPath(); g.arc(R, R, R - 2, 0, Math.PI * 2); g.clip();
  for (let i = 0; i < 6; i++) {
    g.beginPath(); g.moveTo(R, R); g.arc(R, R, R, a - (i + 1) * 0.09, a - i * 0.09); g.closePath();
    g.fillStyle = `rgba(110, 231, 160, ${0.16 * (1 - i / 6)})`; g.fill();
  }
  g.restore();
  // world -> radar: relative to the plane, turned so its heading points up
  const cy = Math.cos(flight.yaw); const sy = Math.sin(flight.yaw);
  const toMap = (x, z) => {
    const dx = x - flight.pos.x; const dz = z - flight.pos.z;
    return { x: R + (dx * cy - dz * sy) * k, y: R + (dx * sy + dz * cy) * k, d: Math.hypot(dx, dz) };
  };
  const rim = (m, inset = 6) => { // a point out of range, pulled in onto the rim
    const ang = Math.atan2(m.y - R, m.x - R);
    return { x: R + Math.cos(ang) * (R - inset), y: R + Math.sin(ang) * (R - inset) };
  };
  // the landing strip (Champ de Mars)
  const corners = [[STRIP_FROM, -STRIP_HALF], [STRIP_TO, -STRIP_HALF], [STRIP_TO, STRIP_HALF], [STRIP_FROM, STRIP_HALF]].map(([sAlong, d]) => { const w = runway.at(sAlong, d); return toMap(w.x, w.z); });
  const mid = runway.at((STRIP_FROM + STRIP_TO) / 2, 0); const mm = toMap(mid.x, mid.z);
  if (mm.d < RADAR_RANGE + (STRIP_TO - STRIP_FROM) / 2) {
    g.save();
    g.beginPath(); g.arc(R, R, R - 2, 0, Math.PI * 2); g.clip();
    g.beginPath(); corners.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.closePath();
    g.fillStyle = 'rgba(255, 154, 31, 0.28)'; g.fill();
    g.strokeStyle = landGuide ? '#ff9a1f' : 'rgba(255, 154, 31, 0.8)'; g.lineWidth = landGuide ? 2.5 : 1.5; g.stroke();
    g.restore();
  } else {
    const q = rim(mm, 7);
    g.beginPath(); g.rect(q.x - 4.5, q.y - 4.5, 9, 9);
    g.fillStyle = landGuide ? '#ff9a1f' : 'rgba(255, 154, 31, 0.75)'; g.fill();
  }
  // bots
  if (freeBots) {
    for (const b of freeBots.bots) {
      if (!botVisible(b)) continue;
      const m = toMap(b.p.pos.x, b.p.pos.z);
      const after = b.lock && b.lockOn === cur.n - 1; // chasing you
      if (m.d > RADAR_RANGE) {
        if (!after) continue;
        const q = rim(m, 5); // a hunter coming for you from out of range: a red pip on the rim
        g.beginPath(); g.arc(q.x, q.y, 3.5, 0, Math.PI * 2); g.fillStyle = '#ff4d4f'; g.fill();
        continue;
      }
      const dy = b.p.pos.y - flight.pos.y; // higher = brighter, lower = dimmer
      g.globalAlpha = dy > 40 ? 1 : (dy < -40 ? 0.5 : 0.8);
      g.beginPath(); g.arc(m.x, m.y, after ? 4.2 : 3, 0, Math.PI * 2);
      g.fillStyle = after ? '#ff4d4f' : '#d8ffe8';
      g.fill();
      g.globalAlpha = 1;
    }
  }
  // the other player (split screen): their colour, pointing their way
  if (twoP) {
    const o = cur === P1 ? P2 : P1;
    if (o.plane.visible) {
      let m = toMap(o.flight.pos.x, o.flight.pos.z);
      const out = m.d > RADAR_RANGE;
      if (out) m = { ...m, ...rim(m, 8) };
      g.save();
      g.translate(m.x, m.y);
      g.rotate(flight.yaw - o.flight.yaw);
      g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 5); g.lineTo(0, 2.5); g.lineTo(-5, 5); g.closePath();
      g.fillStyle = o === P2 ? P2_COLOR_CSS : '#ff7a1a';
      g.globalAlpha = out ? 0.7 : 1;
      g.fill();
      g.restore();
      g.globalAlpha = 1;
    }
  }
  // you: in the middle, pointing up
  g.beginPath();
  g.moveTo(R, R - 9); g.lineTo(R + 6, R + 7); g.lineTo(R, R + 3); g.lineTo(R - 6, R + 7); g.closePath();
  g.fillStyle = cur === P2 ? P2_COLOR_CSS : '#ff7a1a';
  g.fill();
  g.strokeStyle = 'rgba(0, 0, 0, 0.5)'; g.lineWidth = 1; g.stroke();
}

// ---------------------------------------------------------------------------
// Race: move the rival planes, show crashes, buzz the phone on bumps
// ---------------------------------------------------------------------------
function syncRivals() {
  if (!race) return;
  race.bots.forEach((b, i) => {
    const g = rivalPlanes[i];
    // on a point-to-point course a finished rival flies on past the end, out of sight
    g.visible = b.status !== 'crashed' && !(course.path.open && b.finish != null && race.t > b.finish + 1.5);
    g.position.set(b.p.pos.x, b.p.pos.y, b.p.pos.z);
    g.rotation.set(b.p.pitch, b.p.yaw, -b.p.roll);
    setSeeThrough(g, b.status === 'wait' || race.t < b.protUntil);
  });
  for (const p of players()) {
    const e = raceEntry(p);
    setSeeThrough(p.plane, (p === P1 && state === 'rewinding') || p.wait > 0 || (e.active && race.t < e.protUntil));
  }
}

function runRace(dt) {
  stepRace(race, dt);
  for (const e of race.events) {
    if (e.type === 'crash') {
      explode(new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z), new THREE.Vector3(e.vel.x, e.vel.y, e.vel.z), [e.bot.ps.body, e.bot.ps.wing, 0x1d2330], false);
    }
  }
  race.events.length = 0;
  // Results on screen: rivals still racing re-order live, and fill in their times as they finish.
  if (state === 'over') {
    const rows = raceBoardRows();
    const board = $('over-board');
    if (board.dataset.rows !== rows) { board.dataset.rows = rows; board.innerHTML = rows; }
  }
}


// ---------------------------------------------------------------------------
// Split screen: two phones, the screen cut down the middle (Race and Free Flight).
// Each player has its own flight state, controls, plane, camera and HUD; use(p) swaps them into the
// globals (flight, input, plane, camera, hud, ringIndex...) so all the one-player code runs for either.
// The game state (menus, center, countdown, flight, over) is shared; a crash, respawn or finish is
// per player (p.down / p.wait / p.finished). Player 1's phone runs the menus. Nothing is saved.
// ---------------------------------------------------------------------------
const P2_COLOR = 0x1fb5c8; // player 2's plane (player 1 keeps the orange one)
const P2_COLOR_CSS = '#1fb5c8';
const P2_PLANE_KEY = 'tiltflight.plane2.v1';
const SPLIT_STATES = ['center', 'countdown', 'flight', 'crashing', 'rewinding', 'paused'];
const SPLIT_VIEW = { view: 3400, trees: 2000, detail: GRAPHICS.detail, fog: [900, 3200] }; // shorter view, same close-up detail
let p2Connected = false;
let twopIndex = 0;
let p2PlaneId = (() => { try { const v = localStorage.getItem(P2_PLANE_KEY); return PLANES[v] ? v : 'stealth'; } catch (_) { return 'stealth'; } })();

function makePlayer(n, f) {
  return {
    n, ...f, ringIndex: 0, landGuide: false, rewinds: 0, lookBack: undefined, prevCam: undefined,
    down: null, wait: 0, finished: false, centered: false, lost: false,
    flying() { return this.down == null && !(this.wait > 0) && !this.finished && !this.lost; },
  };
}
// Player 2's HUD: a copy of player 1's (the copy comes after it, so $('hud-...') still finds player 1's)
const hud2Root = $('hud').cloneNode(true);
hud2Root.classList.add('hud2');
$('hud').after(hud2Root);
const h2 = (id) => hud2Root.querySelector(`#${id}`);
[$('hud'), hud2Root].forEach((root, i) => {
  const tag = document.createElement('div');
  tag.className = `hud-player p${i + 1}`;
  tag.textContent = `Player ${i + 1}`;
  root.appendChild(tag);
});
const P1 = makePlayer(1, { flight, input, plane, camera, camLook, camCarry, prevPos, hud, mapCtx });
const P2 = (() => {
  const f = {
    flight: {
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), push: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0,
      speed: CRUISE_SPEED, plane: PLANES[p2PlaneId], ground: null, landed: false, trick: null,
      boost: 1, boostLocked: false, boosting: false, time: 0, notice: null,
    },
    input: { roll: 0, pitch: 0, boost: false, throttle: 0, look: false },
    plane: planeHolder(),
    camera: new THREE.PerspectiveCamera(65, window.innerWidth / 2 / window.innerHeight, 0.5, 9000),
    camLook: new THREE.Vector3(), camCarry: new THREE.Vector3(), prevPos: new THREE.Vector3(),
    hud: {
      root: hud2Root, time: h2('hud-time'), speed: h2('hud-speed'), alt: h2('hud-alt'), boost: h2('boost-fill'), notice: h2('hud-notice'),
      rings: h2('hud-rings'), ringsBox: h2('hud-rings-box'), arrow: h2('ring-arrow'), map: h2('minimap'),
      place: h2('hud-place'), placeBox: h2('hud-place-box'),
    },
  };
  f.mapCtx = f.hud.map.getContext('2d');
  return makePlayer(2, f);
})();
P2.plane.visible = false;
cur = P1;
const p2Model = (id) => () => buildModel(id, P2_COLOR, 0xf2f2ee);
setModel(P2.plane, p2PlaneId, p2Model(p2PlaneId));
const players = () => (twoP ? [P1, P2] : [P1]);
const raceEntry = (p) => (race ? (p === P2 ? race.players[1] : race.you) : null);
const me = () => raceEntry(cur);
const botThreat = () => (!freeBots ? null : (twoP ? (freeBots.threats || [])[cur.n - 1] : freeBots.threat));

// Swap a player's state into the globals the game code uses.
function use(p) {
  if (cur === p) return;
  cur.ringIndex = ringIndex; cur.landGuide = landGuide; cur.rewinds = rewinds;
  cur.lookBack = placeChaseCamera.lookBack; cur.prevCam = placeChaseCamera.prev;
  cur = p;
  ({ flight, input, plane, camera, camLook, camCarry, prevPos, hud, mapCtx } = p);
  ringIndex = p.ringIndex; landGuide = p.landGuide; rewinds = p.rewinds;
  placeChaseCamera.lookBack = p.lookBack; placeChaseCamera.prev = p.prevCam;
}

function changePlane2(step) {
  const i = PLANE_ORDER.indexOf(p2PlaneId);
  p2PlaneId = PLANE_ORDER[(i + step + PLANE_ORDER.length) % PLANE_ORDER.length];
  try { localStorage.setItem(P2_PLANE_KEY, p2PlaneId); } catch (_) { /* storage blocked */ }
  P2.flight.plane = PLANES[p2PlaneId];
  setModel(P2.plane, p2PlaneId, p2Model(p2PlaneId));
  sendPlane2();
}

// The lobby (main menu > 2 Players): player 2's QR code, both planes, then Free Flight or Race.
function renderTwoP() {
  $('twop-plane1').textContent = planeName(planeId);
  $('twop-plane2').textContent = planeName(p2PlaneId);
  $('twop-status').textContent = p2Connected ? 'Player 2 is connected' : 'Waiting for Player 2 to scan the code…';
  $('twop-status').classList.toggle('ok', p2Connected);
  $('twop-qr-row').classList.toggle('joined', p2Connected);
  [...$('twop-options').children].forEach((li) => li.classList.toggle('disabled', !p2Connected && (li.dataset.action === 'free' || li.dataset.action === 'race')));
  highlight('twop-options', twopIndex);
}
function onLobbyButton(name) {
  const items = $('twop-options').children;
  const action = items[twopIndex].dataset.action;
  if ((action === 'plane1' || action === 'plane2') && (name === 'left' || name === 'right' || name === 'ok')) {
    const step = name === 'left' ? -1 : 1;
    if (action === 'plane1') changePlane(step); else changePlane2(step);
    renderTwoP();
    return;
  }
  if (name === 'ok') {
    if (action === 'back') { twoP = false; P2.plane.visible = false; menuIndex = 0; setState('menu'); return; }
    if (!p2Connected) { $('twop-status').textContent = 'Player 2 has to scan the code first'; return; }
    if (action === 'free') { freeIndex = 0; setState('free'); }
    if (action === 'race') { coursesForRace = true; courseIndex = 0; setState('courses'); }
    return;
  }
  twopIndex = moveIndex(name, twopIndex, items.length);
  renderTwoP();
}

// Player 2's phone: flying screens in a split-screen run, a waiting screen otherwise.
function controllerMode2(s) {
  if (!twoP) return 'idle';
  if (s === 'center') return P2.centered ? 'wait' : 'center';
  if (s === 'countdown' || s === 'crashing' || s === 'rewinding') return 'wait';
  if (s === 'flight') return onCourse() ? 'trial' : 'flight';
  return 'idle';
}
function sendMode2() { if (p2Connected) socket.emit('mode2', controllerMode2(state)); }
function sendPlane2() {
  if (p2Connected) socket.emit('plane2', { cruise: Math.round(P2.flight.plane.cruise * MPH), top: THROTTLE_TOP, tricks: !!P2.flight.plane.tricks && gameMode === 'free' });
}
function onP2Status(connected) {
  if (connected === p2Connected) return;
  p2Connected = connected;
  if (connected) { sendMode2(); sendPlane2(); }
  if (state === 'twop') renderTwoP();
  if (state === 'center' && twoP) centerNote2P();
}
function onButton2(name) {
  if (!twoP) return;
  if (state === 'center' && name === 'ok') { P2.centered = true; audio.ui('select'); tryStart2P(); return; }
  if (state !== 'flight') return;
  if (name === 'endrun') { endRun(false); setState('over'); return; }
  use(P2);
  try {
    if (name === 'rewind' && onCourse() && P2.flying()) rewind();
    if (name === 'land' && gameMode === 'free' && !flight.ground) { landGuide = !landGuide; audio.ui('select'); }
    if (name === 'trick-loop') startTrick('loop');
    if (name === 'trick-left' || name === 'trick-right') startTrick('roll', name === 'trick-left' ? -1 : 1);
  } finally { use(P1); }
}

// Center: both phones press OK, then the countdown.
function centerNote2P() {
  const mark = (p) => (p.centered ? 'ready' : (p === P2 && !p2Connected ? 'not connected' : 'press OK'));
  $('center-resume-note').textContent = `Player 1: ${mark(P1)} · Player 2: ${mark(P2)}`;
}
function tryStart2P() {
  centerNote2P();
  sendMode();
  if (P1.centered && P2.centered) startCountdown();
}

// A new run: player 2 next to player 1 (startCentering has set player 1 up).
function setup2P() {
  P2.plane.visible = twoP;
  if (!twoP) return;
  for (const p of [P1, P2]) Object.assign(p, { down: null, wait: 0, finished: false, lost: false, orbit: 0 });
  P2.flight.plane = PLANES[p2PlaneId];
  setModel(P2.plane, p2PlaneId, p2Model(p2PlaneId));
  use(P2);
  try {
    ringIndex = 0; rewinds = 0; landGuide = false;
    if (gameMode === 'race') resetFlight(gridSpot(course, 1));
    else { resetFlight(runwayStart(12)); flight.ground = 'roll'; flight.speed = 0; }
  } finally { use(P1); }
}

// Back in after a crash or a rewind: the last ring (race) or the strip (Free Flight).
function respawn2P(p) {
  plane.visible = true;
  const keep = { time: flight.time, boost: flight.boost, locked: flight.boostLocked };
  if (race) {
    resetFlight(rewindPoint());
    me().active = false;
    resetPlayerProgress(race, ringIndex, me());
    p.wait = RESPAWN_WAIT;
  } else {
    resetFlight(runwayStart(p === P1 ? -12 : 12));
    flight.ground = 'roll';
    flight.speed = 0;
    landGuide = false;
  }
  flight.time = keep.time; flight.boost = keep.boost; flight.boostLocked = keep.locked;
}

// One player's frame while flying (the globals are this player's).
function stepPlayer2P(p, dt) {
  const e = me();
  if (p.finished) { // in: this half circles the finish gate until the other player is in too
    p.orbit = (p.orbit || 0) + dt * 0.25;
    const g = course.rings[course.rings.length - 1].pos;
    camera.position.set(g.x + Math.sin(p.orbit) * 90, g.y + 35, g.z + Math.cos(p.orbit) * 90);
    camera.up.set(0, 1, 0);
    camera.lookAt(g.x, g.y, g.z);
    flight.notice = { text: `Finished ${ordinal(standings(race).indexOf(e) + 1)} · ${formatTime(e.finish)}`, info: true };
    return;
  }
  if (p === P2 && !p2Connected) { // player 2's phone dropped out: wait for it (frozen)
    if (e) e.active = false;
    p.lost = true;
    flight.notice = { text: 'Player 2: reconnect your phone', info: false };
    syncPlane();
    placeChaseCamera(false, dt);
    return;
  }
  if (p.lost) { p.lost = false; p.wait = RESPAWN_WAIT; } // back: a countdown, then on
  if (p.down != null) { // crashed: a moment to see it, then back in
    p.down -= dt;
    if (race) flight.time += dt; // in a race a crash costs time
    placeChaseCamera(false, dt);
    if (p.down <= 0) { p.down = null; respawn2P(p); }
    return;
  }
  if (p.wait > 0) { // respawn countdown (race)
    p.wait -= dt;
    if (race) flight.time += dt;
    flight.notice = { text: p.wait > 0 ? `Go in ${Math.ceil(p.wait)}` : 'GO!', info: true };
    syncPlane();
    placeChaseCamera(false, dt);
    if (p.wait <= 0 && e) { e.active = true; e.protUntil = race.t + PROTECT_TIME; }
    return;
  }
  stepFlight(dt);
  syncPlane();
  placeChaseCamera(false, dt);
  if (race && !p.finished) trackPlayer(race, ringIndex, e);
}

function frame2P(dt) {
  const running = state === 'flight';
  for (const p of [P1, P2]) {
    use(p);
    try {
      if (running) stepPlayer2P(p, dt);
      else if (!p.finished) { syncPlane(); placeChaseCamera(state === 'center' && !resumeAfterCenter, dt); }
    } finally { use(P1); }
  }
  if (running && race) {
    runRace(dt);
    const done = race.players.every((e) => e.finish != null);
    if (done || race.timeUp) { endRun(false); lastRun.timeUp = !!race.timeUp && !done; setState('over'); }
  }
}

// Split view on/off: two half-width cameras, a shorter view distance, both HUDs.
let splitOn = false;
function layoutViews(force = false) {
  const split = twoP && SPLIT_STATES.includes(state);
  if (split === splitOn && !force) return;
  splitOn = split;
  document.body.classList.toggle('split', split);
  const w = window.innerWidth; const h = window.innerHeight;
  P1.camera.aspect = split ? w / 2 / h : w / h;
  P2.camera.aspect = w / 2 / h;
  P1.camera.updateProjectionMatrix();
  P2.camera.updateProjectionMatrix();
  const g = split ? SPLIT_VIEW : GRAPHICS;
  parisWorld.setView(g.view, g.trees, g.detail);
  scene.fog.near = g.fog[0];
  scene.fog.far = g.fog[1];
}

// Draw each half with its own camera (rings show that player's next ring).
function renderSplit() {
  const w = window.innerWidth; const h = window.innerHeight;
  parisWorld.update([P1.camera.position, P2.camera.position]);
  renderer.setScissorTest(true);
  for (const p of [P1, P2]) {
    use(p);
    try {
      const x = p === P1 ? 0 : Math.floor(w / 2);
      renderer.setViewport(x, 0, Math.ceil(w / 2), h);
      renderer.setScissor(x, 0, Math.ceil(w / 2), h);
      if (onCourse() && course) {
        showRings();
        const m = course.rings[ringIndex] && ringGroups.get(course.id).meshes[ringIndex];
        if (m) m.scale.setScalar(1 + Math.sin(performance.now() / 180) * 0.06);
      }
      updateSun();
      horizon.update(camera);
      renderer.render(scene, camera);
    } finally { use(P1); }
  }
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, w, h);
}

// Results
function renderRaceOver2P() {
  const [a, b] = race.players;
  const st = standings(race);
  const pa = st.indexOf(a) + 1; const pb = st.indexOf(b) + 1;
  const anyIn = a.finish != null || b.finish != null;
  const winner = !anyIn ? null : (pa < pb ? a : b);
  $('over-title').textContent = winner ? `Player ${winner.n} wins!` : (lastRun.timeUp ? 'Time\'s up!' : 'Race ended');
  $('over-course').textContent = `${course.name} · ${RIVAL_SKILLS[race.skillId].label} rivals · 2 players`;
  $('over-time').textContent = winner ? formatTime(winner.finish) : '—';
  $('over-time').classList.toggle('void', !winner);
  $('over-note').textContent = `Player 1: ${a.finish != null ? ordinal(pa) : 'DNF'} · Player 2: ${b.finish != null ? ordinal(pb) : 'DNF'} · split screen results aren't saved`;
  $('over-best').classList.add('hidden');
  $('over-rewinds').textContent = '';
  const board = $('over-board');
  const rows = raceBoardRows();
  board.innerHTML = rows;
  board.dataset.rows = rows;
  board.classList.add('race');
  board.classList.remove('hidden');
  const options = [['retry', 'Race again'], ['courses', 'Choose course'], ['menu', '2 Players menu']];
  $('over-options').innerHTML = options.map(([o, t]) => `<li data-action="${o}">${t}</li>`).join('');
  highlight('over-options', overIndex);
}
function renderFreeOver2P() {
  $('over-title').textContent = 'Free Flight';
  $('over-course').textContent = '2 players';
  $('over-time').textContent = formatTime(lastRun.time);
  $('over-time').classList.remove('void');
  $('over-note').textContent = 'Split screen times aren\'t saved';
  $('over-best').classList.add('hidden');
  $('over-rewinds').textContent = lastRun.takedowns ? `Takedowns · Player 1: ${lastRun.takedowns[0]} · Player 2: ${lastRun.takedowns[1]}` : '';
  const board = $('over-board');
  board.innerHTML = '';
  board.classList.add('hidden');
  const options = [['again', 'Fly again'], ['menu', '2 Players menu']];
  $('over-options').innerHTML = options.map(([o, t]) => `<li data-action="${o}">${t}</li>`).join('');
  highlight('over-options', overIndex);
}

// ---------------------------------------------------------------------------
// Networking
// ---------------------------------------------------------------------------
// Each big screen has its own room; the code is kept in this tab so a reload keeps the phone paired.
const ROOM_KEY = 'tiltflight.room';
const savedRoom = (() => { try { return sessionStorage.getItem(ROOM_KEY) || ''; } catch (_) { return ''; } })();
const socket = io({ query: { role: 'screen', room: savedRoom }, transports: ['websocket'] });
socket.on('room', (info) => {
  socket.io.opts.query = { role: 'screen', room: info.code }; // reconnects ask for the same room
  try { sessionStorage.setItem(ROOM_KEY, info.code); } catch (_) { /* storage blocked */ }
  if (info.qr) { $('qr').src = info.qr; $('qr-paused').src = info.qr; }
  if (info.qr2) $('qr2').src = info.qr2;
  $('url2').textContent = info.url2 || '';
  $('controller-url').textContent = info.url;
  // online there's no Wi-Fi or certificate step
  document.querySelectorAll('.local-only').forEach((el) => { el.hidden = !!info.hosted; });
});
socket.on('controller-status', ({ connected, connected2 }) => { onControllerStatus(connected); onP2Status(!!connected2); });
socket.on('btn', (name) => { use(P1); onButton(name); });
socket.on('btn2', onButton2); // split screen: player 2's phone
socket.on('volume', setVolumes);
function readInput(target, data) {
  if (!Array.isArray(data)) return;
  target.roll = Number(data[0]) || 0;
  target.pitch = Number(data[1]) || 0;
  target.boost = !!data[2];
  target.throttle = Math.min(1, Math.max(0, Number(data[3]) || 0));
  target.look = !!data[4];
}
socket.on('input', (data) => readInput(P1.input, data));
socket.on('input2', (data) => readInput(P2.input, data));
socket.on('disconnect', () => onControllerStatus(false));


// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
usePlane();
resetFlight();
setState('title');

// "Press to start": the click lets the browser play sound; then the QR code shows.
document.body.classList.add('gated');
$('gate-btn').addEventListener('click', () => {
  audio.unlock();
  document.body.classList.remove('gated');
});

// The three nearest bots get an engine sound (the same three voices the race rivals use).
function nearBotEngines() {
  if (!freeBots) return [];
  const near = freeBots.bots.filter((b) => botVisible(b) && botHolders[b.id] && botHolders[b.id].visible)
    .map((b) => ({ b, d: camera.position.distanceTo(tmp.set(b.p.pos.x, b.p.pos.y, b.p.pos.z)) }))
    .sort((a, b) => a.d - b.d).slice(0, 3);
  return [0, 1, 2].map((i) => (near[i] ? { pos: near[i].b.p.pos, speed: near[i].b.p.speed, on: true } : { pos: camera.position, speed: 0, on: false }));
}

const clock = new THREE.Clock();
const camDir = new THREE.Vector3();
function frame() {
  requestAnimationFrame(frame); // scheduled first, so an error below can never freeze the game
  const dt = Math.min(clock.getDelta(), 0.05);

  use(P1);
  layoutViews();
  if (freeBots && ['flight', 'crashing', 'countdown', 'center'].includes(state)) runFreeBots(dt);
  if (twoP && SPLIT_STATES.includes(state)) {
    frame2P(dt);
  } else if (state === 'flight') {
    stepFlight(dt);
    syncPlane();
    placeChaseCamera(false, dt);
    if (race && state === 'flight') { trackPlayer(race, ringIndex); runRace(dt); }
    if (race && race.timeUp && race.you.finish == null && state === 'flight') { endRun(false); lastRun.timeUp = true; setState('over'); }
  } else if (state === 'rewinding') {
    flight.time += dt; // the clock keeps running while rewinding
    if (race) runRace(dt);
    syncPlane();
    placeChaseCamera(true);
  } else if (state === 'crashing' && race) {
    flight.time += dt; // in a race the crash costs time, the others fly on
    runRace(dt);
    if (race.timeUp) { clearTimeout(crashTimer); plane.visible = true; endRun(false); lastRun.timeUp = true; setState('over'); }
    placeChaseCamera(false, dt);
  } else if (state === 'countdown' || state === 'crashing' || (state === 'paused' && resumeAfterCenter)
             || (state === 'center' && resumeAfterCenter)) {
    syncPlane();
    placeChaseCamera(false, dt);
  } else if (state === 'center') {
    syncPlane();
    placeChaseCamera(true);
  } else if (state === 'over') {
    // Rivals still racing finish in the background (their times fill in).
    if (race && race.bots.some((b) => b.finish == null) && !race.timeUp) runRace(dt);
    orbitCamera(dt * 0.6);
  } else {
    orbitCamera(dt);
  }

  if (gameMode === 'trial' && (state === 'flight' || state === 'rewinding')) recordFrame();
  updateGhost();
  if (!RUN_VIEW_STATES.includes(state)) $('hud-gap').classList.add('hidden');

  // The next ring gently pulses.
  if (race) syncRivals();
  syncFreeBots(dt);
  if (!splitOn && onCourse() && course && course.rings[ringIndex]) { // (split screen: per half, in renderSplit)
    const m = ringGroups.get(course.id).meshes[ringIndex];
    m.scale.setScalar(1 + Math.sin(performance.now() / 180) * 0.06);
  }

  for (const p of players()) { // propellers; retractable gear (Stealth, Fatso) down on the ground and low over the strip
    const f = p.flight; const g = p.plane;
    if (g.visible && state !== 'paused' && g.userData.prop) g.userData.prop.rotation.z += dt * (f.boosting || !f.ground ? (f.boosting ? 60 : 38) : 20);
    if (g.userData.gear && g.userData.id !== 'classic') g.userData.gear.visible = !!f.ground || (gameMode === 'free' && f.pos.y - parisWorld.terrainAt(f.pos.x, f.pos.z) < 30 && runway.onStrip(f.pos.x, f.pos.z, 120));
  }
  if (race && state !== 'paused') race.bots.forEach((b, i) => { rivalPlanes[i].userData.prop.rotation.z += dt * (b.p.boosting ? 60 : 38); });
  updateDebris(dt);
  for (const p of players()) {
    use(p);
    try {
      if (RUN_VIEW_STATES.includes(state)) updateHud();
      if (state !== 'flight') hud.arrow.classList.add('hidden');
    } finally { use(P1); }
  }

  const flyingNow = plane.visible && ['flight', 'countdown', 'rewinding'].includes(state) || (state === 'paused' && resumeAfterCenter);
  camera.getWorldDirection(camDir);
  try { audio.update({
    flying: flyingNow, speed: state === 'flight' ? flight.speed : (gameMode === 'free' ? freeCruise() : flight.plane.cruise), cruise: flight.plane.cruise, plane: flight.plane.id,
    boosting: state === 'flight' && flight.boosting, agl: flight.pos.y - parisWorld.terrainAt(flight.pos.x, flight.pos.z),
    listener: camera.position, forward: camDir,
    rivals: (race ? race.bots.map((b, i) => ({ pos: b.p.pos, speed: b.p.speed, on: rivalPlanes[i] && rivalPlanes[i].visible && b.finish == null })) : nearBotEngines())
      .concat(splitOn ? [{ pos: P2.flight.pos, speed: P2.flight.speed, on: P2.plane.visible }] : []), // split screen: hear player 2 (sound follows player 1)
  }, dt); } catch (e) { if (!frame.audioError) { frame.audioError = true; console.error('sound update failed', e); } } // sound never stops the game
  if (splitOn) { renderSplit(); return; }
  parisWorld.update(camera.position);
  updateSun();
  horizon.update(camera);
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// Small hook for automated checks.
window.__tiltFlight = {
  get state() { return state; },
  get camera() { return { x: camera.position.x, y: camera.position.y, z: camera.position.z}; },
  get flight() { return { x: flight.pos.x, y: flight.pos.y, z: flight.pos.z, yaw: flight.yaw, pitch: flight.pitch, roll: flight.roll, speed: flight.speed, boost: flight.boost, time: flight.time }; },
  get ceiling() { return PARIS_CEILING; },
  get world() { return 'paris'; },
  get render() { const r = renderer.info.render; return { triangles: r.triangles, calls: r.calls, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }; },
  get paris() { return { ...parisWorld.stats(), solids: parisWorld.hits.count, spawn: PARIS_SPAWN, ground: parisWorld.terrainAt(flight.pos.x, flight.pos.z), crash: parisWorld.hits(flight.pos) }; },
  view(x, y, z, lx, ly, lz) { camHold = x == null ? null : [new THREE.Vector3(x, y, z), new THREE.Vector3(lx, ly, lz)]; },
  preload(x, z) { return parisWorld.preload(new THREE.Vector3(x, 0, z)); },
  get sensitivity() { return sensitivity; },
  // Free Flight bots: a summary, and a way to put one somewhere (tests)
  get bots() { return freeBots && { on: botsOn, takedowns: freeBots.takedowns, threat: freeBots.threat && freeBots.threat.kind, shown: botHolders.filter((g) => g && g.visible).length,
    modes: freeBots.bots.reduce((m, b) => { m[b.mode] = (m[b.mode] || 0) + 1; return m; }, {}) }; },
  setBots(on) { if (on !== botsOn) toggleBots(); },
  get botsRaw() { return freeBots && freeBots.bots; },
  placeBot(i, x, y, z, yaw, mode = 'fly') { const b = freeBots.bots[i]; Object.assign(b.p.pos, { x, y, z }); b.p.yaw = yaw; b.p.pitch = 0; b.p.roll = 0; b.mode = mode; return b.kind; },
  get plane() { return { id: planeId, trick: flight.trick && flight.trick.kind, ground: flight.ground, landed: flight.landed, landFail: flight.landFail, guide: landGuide }; },
  get runway() { return { spawn: runway.spawn, at: (s, d) => runway.at(s, d), from: STRIP_FROM, to: STRIP_TO }; },
  stripPoint(s, d = 0) { return runway.at(s, d); },
  ground(x, z) { return parisWorld.terrainAt(x, z); },
  setPlane(id) { if (PLANES[id]) { planeId = id; usePlane(); renderMenu(); } },
  trick(kind, dir) { startTrick(kind, dir); },
  startTrial(id) { const c = courses.find((x) => x.id === id); if (c) startTrial(c); },
  showCourse(id) { ringGroups.forEach(({ group, meshes }, k) => { group.visible = k === id; meshes.forEach((m) => { m.visible = true; m.material.opacity = 1; }); }); }, // test: rings on view
  get phone() { return controllerConnected; },
  // split screen (tests)
  get split() { return { twoP, on: splitOn, p2: p2Connected, players: [P1, P2].map((p) => ({ x: Math.round(p.flight.pos.x), y: Math.round(p.flight.pos.y), z: Math.round(p.flight.pos.z), speed: Math.round(p.flight.speed), plane: p.flight.plane.id, down: p.down, wait: +(p.wait || 0).toFixed(1), finished: p.finished, visible: p.plane.visible, ground: p.flight.ground, ring: p === cur ? ringIndex : p.ringIndex, cam: Math.round(p.camera.position.distanceTo(p.flight.pos)) })) }; },
  crash2() { use(P2); try { crash(); } finally { use(P1); } },
  get audio() { return { running: audio.running, volumes: audio.volumes, loaded: audio.loaded }; },
  get graphics() { return 'high'; },
  get input() { return { ...input }; },
  buildingCount: hits.count,
  get trial() { return { mode: gameMode, course: course && course.id, ringIndex, rewinds, total: course ? course.rings.length : 0 }; },
  get race() {
    if (!race) return null;
    return {
      t: race.t, skill: race.skillId, place: standings(race).indexOf(race.you) + 1,
      you: { u: race.you.u, active: race.you.active, finish: race.you.finish, protected: race.t < race.you.protUntil, slot: race.you.slot },
      bots: race.bots.map((b) => ({ name: b.ps.name, status: b.status, u: b.u, ri: b.ri, finish: b.finish, crashes: b.crashes, bumps: b.bumps, x: b.p.pos.x, y: b.p.pos.y, z: b.p.pos.z })),
    };
  },
  get rivalSkill() { return rivalSkill; },
  setRaceTime(t) { if (race) race.t = t; }, // test: jump the race clock
  get ghost() { return { on: ghostOn, has: !!ghost, plane: ghost && ghost.plane, visible: ghostPlane.visible, t: ghost && ghost.t, x: ghostPlane.position.x, z: ghostPlane.position.z, frames: rec ? rec.f.length / 6 : 0 }; },
  courses: courses.map((c) => ({ id: c.id, rings: c.rings.map((r) => ({ pos: r.pos, normal: r.normal, gate: r.gate })) })),
  // Test only: place the plane (used to check ring detection without flying).
  teleport(x, y, z, yaw) { flight.pos.set(x, y, z); flight.yaw = yaw; flight.pitch = 0; flight.roll = 0; syncPlane(); },
};
