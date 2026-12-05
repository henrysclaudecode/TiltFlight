// Tilt Flight: big-screen game.
// Free flight through a grey block city, steered by tilting a phone.
import * as THREE from 'three';
import {
  buildCourses, cityFromRows, buildingDistance, seededRandom, RING_RADIUS, RING_HIT_RADIUS, GATE_RADIUS, GATE_HIT_RADIUS,
} from './world.js';

// ---------------------------------------------------------------------------
// Tuning (from the PRD; adjust after playtesting)
// ---------------------------------------------------------------------------
const CRUISE_SPEED = 50;          // m/s
const BOOST_SPEED = 85;           // m/s
const BOOST_DURATION = 8;         // s of boost from a full meter
const BOOST_REFILL = 5;           // s to refill from empty
const BOOST_UNLOCK = 0.3;         // after running dry, usable again at 30%
const MAX_BANK = 60;              // degrees
const MAX_PITCH = 45;             // degrees
const MAX_TURN_RATE = 45;         // degrees/s at full bank
const TILT_GAIN = 1.5;            // pitch: phone degrees -> plane degrees
const DEADZONE = 3;               // phone degrees ignored around level
const ATTITUDE_RESPONSE = 2.4;    // how quickly the plane follows the phone (1/s)

// v1.1 turning
const ROLL_IN_RESPONSE = 2.4;     // rolling into a bank (1/s): smooth
const ROLL_OUT_RESPONSE = 5.0;    // rolling out of a bank (1/s): about twice as fast
const LEVEL_ASSIST_ZONE = 8;      // phone within 8 degrees of centered = wings level
const LEVEL_ASSIST_RESPONSE = 6.0;// how firmly the wings snap level (1/s)
// Phone rotation (degrees past the dead zone) that gives a full 60 degree bank.
const SENSITIVITY = {
  low: { label: 'Low', fullTurn: 85 },
  medium: { label: 'Medium', fullTurn: 70 },
  high: { label: 'High', fullTurn: 55 },
};
const SENSITIVITY_ORDER = ['low', 'medium', 'high'];
const SENSITIVITY_KEY = 'tiltflight.sensitivity.v1';
const BOUNDARY = 2470;            // past this the plane is steered back
const PLANE_RADIUS = 3.2;         // collision radius, m
const SPAWN = { x: 0, y: 95, z: 2560, yaw: 0 };
const RECORDS_KEY = 'tiltflight.records.v5';
const GHOST_SETTING_KEY = 'tiltflight.ghost-on.v1';
const GHOST_SAMPLE = 0.1;         // s between recorded ghost frames

// The city and courses changed: clear times and ghosts saved by older versions.
try {
  Object.keys(localStorage)
    .filter((k) => /^tiltflight\.(records|trial\.[a-z]+|ghost\.[a-z]+)\.v[1-4]$/.test(k))
    .forEach((k) => localStorage.removeItem(k));
} catch (_) { /* storage blocked */ }

const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Renderer, scene, lights
// ---------------------------------------------------------------------------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const SKY = new THREE.Color(0xb9d3ea);
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 500, 2600);

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.5, 5000);
camera.position.set(0, 300, 1900);

scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x6f6a62, 1.35));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-0.6, 1, 0.35).normalize();
scene.add(sun);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------------------
// Ground: a subtle checker so speed and height are easy to feel
// ---------------------------------------------------------------------------
function makeGroundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8c9096';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#858990';
  g.fillRect(0, 0, 128, 128);
  g.fillRect(128, 128, 128, 128);
  g.strokeStyle = '#7b7f86';
  g.lineWidth = 2;
  g.strokeRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(100, 100); // 10000 m / 100 = 100 m per tile
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(10000, 10000),
  new THREE.MeshLambertMaterial({ map: makeGroundTexture() }),
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// ---------------------------------------------------------------------------
// City and courses: built from world.js (seeded, identical every run)
// ---------------------------------------------------------------------------
const courses = buildCourses();
// The city is generated ahead of time (tools/build-city.mjs) and loaded here.
const buildings = cityFromRows(await (await fetch('/city.json')).json());
const TALLEST = Math.max(...buildings.filter((b) => !b.gateTower).map((b) => b.h));
const CEILING = TALLEST * 0.8;
const rand99 = seededRandom(99);

(function addBuildings() {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const mesh = new THREE.InstancedMesh(geo, mat, buildings.length);
  const m = new THREE.Matrix4();
  const color = new THREE.Color();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const place = (b) => {
    pos.set(b.x, b.y0 || 0, b.z);
    quat.setFromAxisAngle(up, b.rot || 0);
    scl.set(b.w, b.h - (b.y0 || 0), b.d);
    return m.compose(pos, quat, scl);
  };
  buildings.forEach((b, i) => {
    mesh.setMatrixAt(i, place(b));
    const shade = 0.62 + rand99() * 0.16;
    color.setRGB(shade, shade, shade * 1.02);
    mesh.setColorAt(i, color);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);

  // Thin dark outlines on the edges make grey-on-grey readable.
  const edges = new THREE.EdgesGeometry(geo);
  const lineMat = new THREE.LineBasicMaterial({ color: 0x4a4f57, transparent: true, opacity: 0.55 });
  const positions = [];
  const edgeArr = edges.attributes.position.array;
  const v = new THREE.Vector3();
  buildings.forEach((b) => {
    place(b);
    for (let k = 0; k < edgeArr.length; k += 3) {
      v.set(edgeArr[k], edgeArr[k + 1], edgeArr[k + 2]).applyMatrix4(m);
      positions.push(v.x, v.y, v.z);
    }
  });
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  scene.add(new THREE.LineSegments(lineGeo, lineMat));
})();

// ---------------------------------------------------------------------------
// The plane: orange body, blue wings, built from simple shapes. Faces -Z.
// ---------------------------------------------------------------------------
const ORANGE = 0xff7a1a;
const BLUE = 0x2f6fe0;

function buildPlane() {
  const group = new THREE.Group();
  const orange = new THREE.MeshLambertMaterial({ color: ORANGE });
  const blue = new THREE.MeshLambertMaterial({ color: BLUE });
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
  return group;
}

const plane = buildPlane();
plane.rotation.order = 'YXZ';
scene.add(plane);

// ---------------------------------------------------------------------------
// Crash debris
// ---------------------------------------------------------------------------
const debris = [];
const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
const debrisMats = [ORANGE, BLUE, 0x1d2330, 0xffc04d].map((c) => new THREE.MeshLambertMaterial({ color: c }));

function explode(position, velocity) {
  for (let i = 0; i < 34; i++) {
    const mesh = new THREE.Mesh(debrisGeo, debrisMats[i % debrisMats.length]);
    const s = 0.4 + Math.random() * 1.1;
    mesh.scale.set(s, s, s);
    mesh.position.copy(position);
    const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5)
      .normalize().multiplyScalar(10 + Math.random() * 22).addScaledVector(velocity, 0.15);
    debris.push({ mesh, v, spin: new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(8), life: 2.4 });
    scene.add(mesh);
  }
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
    if (d.mesh.position.y < 0.3) {
      d.mesh.position.y = 0.3;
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
const flight = {
  pos: new THREE.Vector3(),
  vel: new THREE.Vector3(),
  yaw: 0, pitch: 0, roll: 0, // radians; roll > 0 = right bank
  speed: CRUISE_SPEED,
  boost: 1,
  boostLocked: false,
  boosting: false,
  time: 0,
  notice: null,
};

const input = { roll: 0, pitch: 0, boost: false };
const prevPos = new THREE.Vector3();

function resetFlight(spawn = SPAWN) {
  flight.pos.set(spawn.x, spawn.y, spawn.z);
  flight.yaw = spawn.yaw;
  flight.pitch = 0;
  flight.roll = 0;
  flight.speed = CRUISE_SPEED;
  flight.boost = 1;
  flight.boostLocked = false;
  flight.boosting = false;
  flight.time = 0;
  input.roll = input.pitch = 0;
  input.boost = false;
  plane.visible = true;
  clearDebris();
  syncPlane();
  placeChaseCamera(true);
}

function applyDeadzone(v) {
  if (Math.abs(v) <= DEADZONE) return 0;
  return v - Math.sign(v) * DEADZONE;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

function forwardVector(yaw, pitch, out = new THREE.Vector3()) {
  return out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
}

// Buildings bucketed in 50 m cells, so a crash check only looks at neighbours.
const HIT_CELL = 50;
const hitGrid = new Map();
buildings.forEach((b) => {
  const r = Math.hypot(b.w, b.d) / 2 + PLANE_RADIUS;
  for (let i = Math.floor((b.x - r) / HIT_CELL); i <= Math.floor((b.x + r) / HIT_CELL); i++) {
    for (let j = Math.floor((b.z - r) / HIT_CELL); j <= Math.floor((b.z + r) / HIT_CELL); j++) {
      const k = `${i},${j}`;
      if (!hitGrid.has(k)) hitGrid.set(k, []);
      hitGrid.get(k).push(b);
    }
  }
});

function hitsBuilding(p) {
  const list = hitGrid.get(`${Math.floor(p.x / HIT_CELL)},${Math.floor(p.z / HIT_CELL)}`);
  if (!list) return false;
  for (const b of list) {
    if (p.y - PLANE_RADIUS > b.h) continue;
    if (buildingDistance(b, p) < PLANE_RADIUS) return true;
  }
  return false;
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
  let pitchTarget = clamp(applyDeadzone(input.pitch) * TILT_GAIN, -MAX_PITCH, MAX_PITCH) * DEG;
  flight.notice = null;

  // Boundary: steer back toward the city centre.
  const outside = Math.abs(flight.pos.x) > BOUNDARY || Math.abs(flight.pos.z) > BOUNDARY;
  if (outside && !(gameMode === 'free' && flight.time < 6 && flight.pos.z > 0 && Math.abs(flight.yaw) < 0.4)) {
    const towardCentre = Math.atan2(flight.pos.x, flight.pos.z);
    const diff = wrapAngle(towardCentre - flight.yaw);
    rollTarget = clamp(-diff / DEG * 1.5, -MAX_BANK, MAX_BANK) * DEG;
    rollAssisted = false;
    flight.notice = { text: 'Turning back', info: true };
  }

  // Ceiling: no climbing above 80% of the tallest building.
  const atCeiling = flight.pos.y >= CEILING - 0.5;
  if (atCeiling && pitchTarget > 0) pitchTarget = 0;
  if (flight.pos.y >= CEILING - 4) flight.notice = { text: 'Max altitude', info: false };

  // Ease the attitude toward what the phone asks for.
  const k = 1 - Math.exp(-ATTITUDE_RESPONSE * dt);
  const unwinding = Math.abs(rollTarget) < Math.abs(flight.roll) || Math.sign(rollTarget) !== Math.sign(flight.roll);
  const rollRate = rollAssisted ? LEVEL_ASSIST_RESPONSE : (unwinding ? ROLL_OUT_RESPONSE : ROLL_IN_RESPONSE);
  flight.roll += (rollTarget - flight.roll) * (1 - Math.exp(-rollRate * dt));
  flight.pitch += (pitchTarget - flight.pitch) * (atCeiling && flight.pitch > 0 ? Math.max(k, 0.25) : k);

  // Bank turns the plane.
  flight.yaw -= (flight.roll / (MAX_BANK * DEG)) * MAX_TURN_RATE * DEG * dt;
  flight.yaw = wrapAngle(flight.yaw);

  // Boost meter.
  const wantsBoost = input.boost && !flight.boostLocked && flight.boost > 0;
  flight.boosting = wantsBoost;
  if (wantsBoost) {
    flight.boost = Math.max(0, flight.boost - dt / BOOST_DURATION);
    if (flight.boost === 0) flight.boostLocked = true;
  } else {
    flight.boost = Math.min(1, flight.boost + dt / BOOST_REFILL);
    if (flight.boostLocked && flight.boost >= BOOST_UNLOCK) flight.boostLocked = false;
  }
  const targetSpeed = wantsBoost ? BOOST_SPEED : CRUISE_SPEED;
  flight.speed += (targetSpeed - flight.speed) * (1 - Math.exp(-(wantsBoost ? 2.5 : 1.2) * dt));

  // Move.
  prevPos.copy(flight.pos);
  forwardVector(flight.yaw, flight.pitch, flight.vel).multiplyScalar(flight.speed);
  flight.pos.addScaledVector(flight.vel, dt);
  if (flight.pos.y > CEILING) flight.pos.y = CEILING;
  if (gameMode === 'trial') checkRing(prevPos, flight.pos);
  if (state !== 'flight') return; // finished through the gate

  flight.time += dt;

  // Crash checks.
  if (flight.pos.y < 1.6 || hitsBuilding(flight.pos)) {
    crash();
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
const camLook = new THREE.Vector3();
const tmp = new THREE.Vector3();

function placeChaseCamera(snap, dt = 0.016) {
  const back = forwardVector(flight.yaw, flight.pitch * 0.5, tmp);
  camTarget.copy(flight.pos).addScaledVector(back, -24);
  camTarget.y += 7.5;
  const ahead = forwardVector(flight.yaw, flight.pitch, new THREE.Vector3());
  const look = flight.pos.clone().addScaledVector(ahead, 25);
  if (snap) {
    camera.position.copy(camTarget);
    camLook.copy(look);
  } else {
    camera.position.lerp(camTarget, 1 - Math.exp(-5 * dt));
    camLook.lerp(look, 1 - Math.exp(-8 * dt));
  }
  if (camera.position.y < 2) camera.position.y = 2;
  camera.up.set(Math.sin(flight.roll) * 0.18, 1, 0).normalize();
  camera.lookAt(camLook);
}

let orbitAngle = 0;
function orbitCamera(dt) {
  orbitAngle += dt * 0.05;
  const r = 1900;
  camera.position.set(Math.sin(orbitAngle) * r, 480, Math.cos(orbitAngle) * r);
  camera.up.set(0, 1, 0);
  camera.lookAt(0, 40, 0);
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
const ghostPlane = buildPlane();
ghostPlane.rotation.order = 'YXZ';
const ghostMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false });
ghostPlane.traverse((o) => { if (o.isMesh) o.material = ghostMat; });
ghostPlane.visible = false;
scene.add(ghostPlane);

const ghostKey = (id) => `tiltflight.ghost.${id}.v5`;
let ghostOn = (() => { try { return localStorage.getItem(GHOST_SETTING_KEY) !== 'off'; } catch (_) { return true; } })();
let ghost = null; // { t, f: [x,y,z,yaw,pitch,roll, ...] every GHOST_SAMPLE s, rings: [time at each ring] }
let rec = null;   // the run being recorded, same shape

function loadGhost(id) {
  try {
    const g = JSON.parse(localStorage.getItem(ghostKey(id)) || 'null');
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

let gameMode = 'free';   // 'free' | 'trial'
let course = null;       // the course being flown in a trial
let ringIndex = 0;       // the ring that counts next
let rewinds = 0;

function showRings() {
  ringGroups.forEach(({ group, meshes }, id) => {
    group.visible = gameMode === 'trial' && course && course.id === id;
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
    finishTrial();
    return;
  }
  socket.emit('vibrate', [35]);
  showRings();
  pulseCounter();
}

// Rewind target: the last ring passed (or the start), pointing along the course.
function rewindPoint() {
  if (ringIndex === 0) return course.spawn;
  const r = course.rings[ringIndex - 1];
  const t = course.path.tangentAt(r.s);
  return { x: r.pos.x, y: r.pos.y, z: r.pos.z, yaw: Math.atan2(-t.x, -t.z) };
}

// ---------------------------------------------------------------------------
// Records (saved in this browser)
// ---------------------------------------------------------------------------
const trialKey = (id) => `tiltflight.trial.${id}.v5`;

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
function saveTo(key, t, longestFirst) {
  const list = loadList(key);
  const isBest = !list.length || (longestFirst ? t > list[0].t : t < list[0].t);
  list.push({ t, date: new Date().toISOString() });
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
let recordsTab = 0;
let overIndex = 0;
let countdownTimer = null;
let crashTimer = null;

const panels = ['ui-title', 'ui-menu', 'ui-courses', 'ui-records', 'ui-center', 'ui-over', 'ui-paused'];
const RUN_VIEW_STATES = ['countdown', 'flight', 'crashing', 'rewinding'];

function controllerMode(s) {
  switch (s) {
    case 'menu': case 'courses': case 'records': case 'over': return 'menu';
    case 'center': return 'center';
    case 'countdown': case 'crashing': case 'rewinding': return 'wait';
    case 'flight': return gameMode === 'trial' ? 'trial' : 'flight';
    default: return null;
  }
}

function setState(next) {
  state = next;
  const visible = {
    title: 'ui-title', menu: 'ui-menu', courses: 'ui-courses', records: 'ui-records',
    center: 'ui-center', over: 'ui-over', paused: 'ui-paused',
  }[next];
  panels.forEach((id) => $(id).classList.toggle('hidden', id !== visible));
  const hudOn = RUN_VIEW_STATES.includes(next) || (next === 'paused' && resumeAfterCenter);
  $('hud').classList.toggle('hidden', !hudOn);
  $('hud').classList.toggle('trial', gameMode === 'trial');
  if (next !== 'countdown' && next !== 'rewinding') $('ui-countdown').classList.add('hidden');

  if (next === 'menu') renderMenu();
  if (next === 'courses') renderCourses();
  if (next === 'records') renderRecords();
  if (next === 'over') renderOver();
  if (next === 'center') {
    $('center-course').textContent = gameMode === 'trial' ? `${course.name} · ${course.difficulty}` : 'Free Flight';
    $('center-resume-note').textContent = resumeAfterCenter ? 'Your run is paused and will continue after the countdown.' : '';
  }
  if (['menu', 'courses', 'records', 'title'].includes(next)) {
    gameMode = 'free';
    course = null;
    showRings();
  }
  sendMode();
}

function sendMode() {
  const mode = controllerMode(state);
  if (controllerConnected && mode) socket.emit('mode', mode);
}

function bestFree() {
  const r = loadRecords();
  return r.length ? formatTime(r[0].t) : '—';
}
function bestTrial(id) {
  const r = loadTrial(id);
  return r.length ? formatTime(r[0].t) : '—';
}

function renderMenu() {
  const grid = $('best-grid');
  grid.innerHTML = '';
  const items = [['Free Flight', bestFree()], ...courses.map((c) => [c.name, bestTrial(c.id)])];
  items.forEach(([label, value]) => {
    const div = document.createElement('div');
    div.className = 'best-item';
    div.innerHTML = `<div class="best-label">${label}</div><div class="best-value">${value}</div>`;
    grid.appendChild(div);
  });
  $('menu-sensitivity').textContent = SENSITIVITY[sensitivity].label;
  highlight('menu-options', menuIndex);
}

function renderCourses() {
  const list = $('course-options');
  list.innerHTML = '';
  courses.forEach((c) => {
    const li = document.createElement('li');
    li.className = 'course';
    li.innerHTML = `<span class="course-name">${c.name}</span>`
      + `<span class="difficulty ${c.difficulty.toLowerCase()}">${c.difficulty}</span>`
      + `<span class="course-best">${bestTrial(c.id)}</span>`;
    list.appendChild(li);
  });
  const g = document.createElement('li');
  g.className = 'setting';
  g.innerHTML = `Ghost <span class="setting-value"><span class="arrow">&#9664;</span><span id="ghost-setting">${ghostOn ? 'On' : 'Off'}</span><span class="arrow">&#9654;</span></span>`;
  list.appendChild(g);
  const back = document.createElement('li');
  back.textContent = 'Back';
  list.appendChild(back);
  highlight('course-options', courseIndex);
}

const recordTabs = () => [{ id: 'free', name: 'Free Flight' }, ...courses.map((c) => ({ id: c.id, name: c.name }))];

function renderRecords() {
  const tabs = recordTabs();
  const tabRow = $('records-tabs');
  tabRow.innerHTML = '';
  tabs.forEach((t, i) => {
    const span = document.createElement('span');
    span.className = `tab${i === recordsTab ? ' active' : ''}`;
    span.textContent = t.name;
    tabRow.appendChild(span);
  });
  const tab = tabs[recordsTab];
  const records = tab.id === 'free' ? loadRecords() : loadTrial(tab.id);
  const list = $('records-list');
  list.innerHTML = '';
  if (!records.length) {
    list.innerHTML = `<li class="empty">${tab.id === 'free' ? 'No runs yet. Go fly!' : 'No finished runs yet.'}</li>`;
    return;
  }
  records.forEach((r, i) => {
    const li = document.createElement('li');
    if (i === 0) li.className = 'top';
    const date = new Date(r.date);
    li.innerHTML = `<span class="rank">${i + 1}.</span><span class="time">${formatTime(r.t)}</span>`
      + `<span class="date">${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>`;
    list.appendChild(li);
  });
}

let lastRun = { time: 0, crashed: false, finished: false, best: false, rewinds: 0 };
function renderOver() {
  const trial = gameMode === 'trial';
  let title = lastRun.crashed ? 'Crashed!' : 'Run ended';
  if (lastRun.finished) title = 'Finished!';
  $('over-title').textContent = title;
  $('over-course').textContent = trial ? course.name : '';
  $('over-time').textContent = formatTime(lastRun.time);
  $('over-time').classList.toggle('void', trial && !lastRun.finished);
  $('over-note').textContent = trial && !lastRun.finished ? 'No time saved' : '';
  $('over-best').classList.toggle('hidden', !lastRun.best);
  $('over-rewinds').textContent = trial && lastRun.finished ? `Rewinds: ${lastRun.rewinds}` : '';
  const board = $('over-board');
  board.innerHTML = '';
  if (trial && lastRun.finished && lastRun.ghostTime != null) {
    const diff = lastRun.time - lastRun.ghostTime;
    const rows = [
      { who: 'You', t: lastRun.time, gap: `${diff <= 0 ? '−' : '+'}${Math.abs(diff).toFixed(1)} s`, you: true },
      { who: 'Ghost', t: lastRun.ghostTime, gap: '' },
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

function highlight(listId, index) {
  [...$(listId).children].forEach((li, i) => li.classList.toggle('selected', i === index));
}

function startCentering(resume) {
  resumeAfterCenter = resume;
  if (!resume) {
    ringIndex = 0;
    rewinds = 0;
    ghost = gameMode === 'trial' ? loadGhost(course.id) : null;
    rec = gameMode === 'trial' ? { t: 0, f: [], rings: [] } : null;
    resetFlight(gameMode === 'trial' ? course.spawn : SPAWN);
    showRings();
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

// 3-2-1-GO. `kind` is 'countdown' (start / resume) or 'rewinding'.
function startCountdown(kind = 'countdown') {
  clearTimeout(countdownTimer);
  setState(kind);
  const el = $('ui-countdown');
  const steps = ['3', '2', '1', 'GO!'];
  let i = 0;
  const tick = () => {
    el.textContent = steps[i];
    el.classList.remove('hidden', 'pop');
    void el.offsetWidth;
    el.classList.add('pop');
    if (steps[i] === 'GO!') {
      resumeAfterCenter = false;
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
  const p = rewindPoint();
  const boost = flight.boost;
  const locked = flight.boostLocked;
  const time = flight.time;
  resetFlight(p);
  flight.boost = boost;
  flight.boostLocked = locked;
  flight.time = time;
  rewinds++;
  showRings();
  startCountdown('rewinding');
}

function endRun(crashed) {
  if (gameMode === 'trial') {
    lastRun = { time: flight.time, crashed, finished: false, best: false, rewinds };
  } else {
    lastRun = { time: flight.time, crashed, finished: false, best: saveTo(RECORDS_KEY, flight.time, true), rewinds: 0 };
  }
  overIndex = 0;
}

function finishTrial() {
  socket.emit('vibrate', [80, 60, 80, 60, 200]);
  const best = saveTo(trialKey(course.id), flight.time, false);
  if (best && rec) {
    recordFrame();
    rec.t = flight.time;
    saveGhost(course.id, rec);
  }
  lastRun = { time: flight.time, crashed: false, finished: true, best, rewinds, ghostTime: racingGhost() ? ghost.t : null };
  overIndex = 0;
  setState('over');
}

function crash() {
  if (state !== 'flight') return;
  explode(flight.pos.clone(), flight.vel.clone());
  plane.visible = false;
  socket.emit('vibrate', [220, 80, 220]);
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
  switch (state) {
    case 'menu': {
      const items = $('menu-options').children;
      const current = items[menuIndex].dataset.action;
      if (current === 'sensitivity' && (name === 'left' || name === 'right')) {
        changeSensitivity(name === 'left' ? -1 : 1);
        return;
      }
      if (name === 'ok') {
        if (current === 'free') startFree();
        if (current === 'trial') { courseIndex = 0; setState('courses'); }
        if (current === 'records') { recordsTab = 0; setState('records'); }
        if (current === 'sensitivity') changeSensitivity(1);
        return;
      }
      menuIndex = moveIndex(name, menuIndex, items.length);
      highlight('menu-options', menuIndex);
      break;
    }
    case 'courses': {
      const count = courses.length + 2; // courses, Ghost row, Back
      const onGhostRow = courseIndex === courses.length;
      if (onGhostRow && (name === 'left' || name === 'right' || name === 'ok')) {
        toggleGhost();
        return;
      }
      if (name === 'ok') {
        if (courseIndex < courses.length) startTrial(courses[courseIndex]);
        else setState('menu');
        return;
      }
      if (name === 'up' || name === 'down') courseIndex = moveIndex(name, courseIndex, count);
      highlight('course-options', courseIndex);
      break;
    }
    case 'records': {
      const count = recordTabs().length;
      if (name === 'left') recordsTab = (recordsTab + count - 1) % count;
      if (name === 'right') recordsTab = (recordsTab + 1) % count;
      if (name === 'ok') { setState('menu'); return; }
      renderRecords();
      break;
    }
    case 'center':
      if (name === 'ok') startCountdown();
      break;
    case 'flight':
      if (name === 'endrun') {
        endRun(false);
        setState('over');
      }
      if (name === 'rewind' && gameMode === 'trial') rewind();
      break;
    case 'over': {
      const items = $('over-options').children;
      if (name === 'ok') {
        const action = items[overIndex].dataset.action;
        if (action === 'again') startFree();
        if (action === 'retry') startTrial(course);
        if (action === 'courses') { courseIndex = Math.max(0, courses.indexOf(course)); setState('courses'); }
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
    } else if (state === 'crashing') {
      clearTimeout(crashTimer);
      pausedFrom = 'over';
      setState('paused');
    } else {
      pausedFrom = state === 'center' ? (gameMode === 'trial' ? 'courses' : 'menu') : state;
      setState('paused');
    }
  }
}

// ---------------------------------------------------------------------------
// HUD: time, speed, altitude, boost; in a trial also rings, arrow and minimap
// ---------------------------------------------------------------------------
const hud = {
  time: $('hud-time'), speed: $('hud-speed'), alt: $('hud-alt'), boost: $('boost-fill'), notice: $('hud-notice'),
  rings: $('hud-rings'), ringsBox: $('hud-rings-box'), arrow: $('ring-arrow'), map: $('minimap'),
};
const mapCtx = hud.map.getContext('2d');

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
  hud.speed.textContent = Math.round(flight.speed * 3.6);
  hud.alt.textContent = Math.round(flight.pos.y);
  hud.boost.style.transform = `scaleX(${flight.boost.toFixed(3)})`;
  hud.boost.classList.toggle('locked', flight.boostLocked);
  hud.boost.classList.toggle('active', flight.boosting);
  const n = state === 'flight' ? flight.notice : null;
  hud.notice.classList.toggle('hidden', !n);
  if (n) {
    hud.notice.textContent = n.text;
    hud.notice.classList.toggle('info', !!n.info);
  }
  if (gameMode === 'trial' && course) {
    const total = course.rings.length;
    hud.rings.textContent = `${Math.min(ringIndex + 1, total)} / ${total}`;
    updateArrow();
    drawMinimap();
  }
}

// Arrow at the screen edge when the next ring is out of view.
const projected = new THREE.Vector3();
function updateArrow() {
  const r = course.rings[ringIndex];
  if (!r || state !== 'flight') { hud.arrow.classList.add('hidden'); return; }
  projected.set(r.pos.x, r.pos.y, r.pos.z).project(camera);
  let { x, y } = projected;
  const behind = projected.z > 1;
  if (behind) { x = -x; y = -Math.abs(y) - 1; } // behind you: point from the bottom edge
  if (!behind && Math.abs(x) < 0.92 && Math.abs(y) < 0.88) { hud.arrow.classList.add('hidden'); return; }
  hud.arrow.classList.remove('hidden');
  const ang = Math.atan2(y, x);
  // Push the point out to an ellipse just inside the screen edge.
  const ex = Math.cos(ang) * 0.86;
  const ey = Math.sin(ang) * 0.8;
  const sx = (ex * 0.5 + 0.5) * window.innerWidth;
  const sy = (-ey * 0.5 + 0.5) * window.innerHeight;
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
  g.closePath();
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
  g.fillStyle = '#ff7a1a';
  g.fill();
}

// ---------------------------------------------------------------------------
// Networking
// ---------------------------------------------------------------------------
const socket = io({ query: { role: 'screen' }, transports: ['websocket'] });
socket.on('controller-status', ({ connected }) => onControllerStatus(connected));
socket.on('btn', onButton);
socket.on('input', (data) => {
  if (!Array.isArray(data)) return;
  input.roll = Number(data[0]) || 0;
  input.pitch = Number(data[1]) || 0;
  input.boost = !!data[2];
});
socket.on('disconnect', () => onControllerStatus(false));

fetch('/api/info')
  .then((r) => r.json())
  .then((info) => {
    $('qr').src = info.qr;
    $('qr-paused').src = info.qr;
    $('controller-url').textContent = info.controllerUrl;
  })
  .catch(() => { $('controller-url').textContent = 'Could not load the controller address.'; });

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
resetFlight();
setState('title');

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);

  if (state === 'flight') {
    stepFlight(dt);
    syncPlane();
    placeChaseCamera(false, dt);
  } else if (state === 'rewinding') {
    flight.time += dt; // the clock keeps running while rewinding
    syncPlane();
    placeChaseCamera(true);
  } else if (state === 'countdown' || state === 'crashing' || (state === 'paused' && resumeAfterCenter)
             || (state === 'center' && resumeAfterCenter)) {
    syncPlane();
    placeChaseCamera(false, dt);
  } else if (state === 'center') {
    syncPlane();
    placeChaseCamera(true);
  } else if (state === 'over') {
    orbitCamera(dt * 0.6);
  } else {
    orbitCamera(dt);
  }

  if (gameMode === 'trial' && (state === 'flight' || state === 'rewinding')) recordFrame();
  updateGhost();
  if (!RUN_VIEW_STATES.includes(state)) $('hud-gap').classList.add('hidden');

  // The next ring gently pulses.
  if (gameMode === 'trial' && course && course.rings[ringIndex]) {
    const m = ringGroups.get(course.id).meshes[ringIndex];
    m.scale.setScalar(1 + Math.sin(performance.now() / 180) * 0.06);
  }

  if (plane.visible && state !== 'paused') plane.userData.prop.rotation.z += dt * (flight.boosting ? 60 : 38);
  updateDebris(dt);
  if (RUN_VIEW_STATES.includes(state)) updateHud();
  if (state !== 'flight') hud.arrow.classList.add('hidden');

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Small hook for automated checks.
window.__tiltFlight = {
  get state() { return state; },
  get flight() { return { x: flight.pos.x, y: flight.pos.y, z: flight.pos.z, yaw: flight.yaw, pitch: flight.pitch, roll: flight.roll, speed: flight.speed, boost: flight.boost, time: flight.time }; },
  ceiling: CEILING,
  get sensitivity() { return sensitivity; },
  get input() { return { ...input }; },
  buildingCount: buildings.length,
  get trial() { return { mode: gameMode, course: course && course.id, ringIndex, rewinds, total: course ? course.rings.length : 0 }; },
  get ghost() { return { on: ghostOn, has: !!ghost, visible: ghostPlane.visible, t: ghost && ghost.t, x: ghostPlane.position.x, z: ghostPlane.position.z, frames: rec ? rec.f.length / 6 : 0 }; },
  courses: courses.map((c) => ({ id: c.id, rings: c.rings.map((r) => ({ pos: r.pos, normal: r.normal, gate: r.gate })) })),
  // Test only: place the plane (used to check ring detection without flying).
  teleport(x, y, z, yaw) { flight.pos.set(x, y, z); flight.yaw = yaw; flight.pitch = 0; flight.roll = 0; },
};
