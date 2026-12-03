// Tilt Flight: big-screen game.
// Free flight through a grey block city, steered by tilting a phone.
import * as THREE from 'three';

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
const CITY_HALF = 700;            // city spans -700..700 m (1.4 km square)
const BOUNDARY = 770;             // past this the plane is steered back
const PLANE_RADIUS = 3.2;         // collision radius, m
const SPAWN = { x: 0, y: 95, z: 860, yaw: 0 };
const RECORDS_KEY = 'tiltflight.records.v1';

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
scene.fog = new THREE.Fog(SKY, 350, 1700);

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.5, 4000);
camera.position.set(0, 140, 1050);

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
  tex.repeat.set(60, 60); // 6000 m / 60 = 100 m per tile
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(6000, 6000),
  new THREE.MeshLambertMaterial({ map: makeGroundTexture() }),
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// ---------------------------------------------------------------------------
// City: a fixed layout (seeded, so it is identical every run)
// ---------------------------------------------------------------------------
function seededRandom(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildCityLayout() {
  const rand = seededRandom(20261202);
  const buildings = [];
  const BLOCK = 100;          // block pitch (streets on every multiple of 100 m)
  const LOT = 72;             // buildable square inside a block (28 m streets)
  const blocks = (CITY_HALF * 2) / BLOCK;

  // Plazas: open blocks with a pair of tall towers and a gap to fly through.
  const plazas = new Map([
    ['3,3', 'x'], ['10,4', 'z'], ['6,9', 'x'], ['2,11', 'z'], ['11,11', 'x'], ['7,1', 'z'], ['12,7', 'z'],
  ]);

  const tallHeight = () => 180 + rand() * 20;           // too tall to fly over
  const shortHeight = () => 40 + rand() * 110;          // can be cleared near the ceiling
  const height = () => (rand() < 0.45 ? tallHeight() : shortHeight());

  for (let i = 0; i < blocks; i++) {
    for (let j = 0; j < blocks; j++) {
      const cx = -CITY_HALF + BLOCK / 2 + i * BLOCK;
      const cz = -CITY_HALF + BLOCK / 2 + j * BLOCK;
      const plaza = plazas.get(`${i},${j}`);

      if (plaza) {
        // Two slender 220 m towers, 20 m apart.
        const off = 17;
        const a = plaza === 'x' ? [cx - off, cz] : [cx, cz - off];
        const b = plaza === 'x' ? [cx + off, cz] : [cx, cz + off];
        buildings.push({ x: a[0], z: a[1], w: 14, d: 14, h: 220 });
        buildings.push({ x: b[0], z: b[1], w: 14, d: 14, h: 220 });
        continue;
      }

      const style = rand();
      if (style < 0.3) {
        // One big building filling most of the lot.
        const w = 46 + rand() * 24;
        const d = 46 + rand() * 24;
        buildings.push({ x: cx, z: cz, w, d, h: height() });
      } else if (style < 0.62) {
        // Two buildings with a narrow alley (14-20 m) between them.
        const gap = 14 + rand() * 6;
        const half = (LOT - gap) / 2;
        const alongX = rand() < 0.5;
        for (const side of [-1, 1]) {
          const o = side * (gap / 2 + half / 2);
          buildings.push(alongX
            ? { x: cx + o, z: cz, w: half, d: LOT - rand() * 10, h: height() }
            : { x: cx, z: cz + o, w: LOT - rand() * 10, d: half, h: height() });
        }
      } else if (style < 0.9) {
        // Four buildings around a cross of narrow alleys.
        const gap = 15 + rand() * 5;
        const q = (LOT - gap) / 2;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            if (rand() < 0.12) continue; // occasional open corner
            buildings.push({
              x: cx + sx * (gap / 2 + q / 2),
              z: cz + sz * (gap / 2 + q / 2),
              w: q - rand() * 6,
              d: q - rand() * 6,
              h: height(),
            });
          }
        }
      } else {
        // A low wide block: a breather.
        buildings.push({ x: cx, z: cz, w: 60, d: 60, h: 20 + rand() * 25 });
      }
    }
  }
  return buildings;
}

const buildings = buildCityLayout();
const TALLEST = Math.max(...buildings.map((b) => b.h));
const CEILING = TALLEST * 0.8;

(function addBuildings() {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const mesh = new THREE.InstancedMesh(geo, mat, buildings.length);
  const m = new THREE.Matrix4();
  const color = new THREE.Color();
  const rand = seededRandom(99);
  buildings.forEach((b, i) => {
    m.makeScale(b.w, b.h, b.d);
    m.setPosition(b.x, 0, b.z);
    mesh.setMatrixAt(i, m);
    const shade = 0.62 + rand() * 0.16;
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
    m.makeScale(b.w, b.h, b.d);
    m.setPosition(b.x, 0, b.z);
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

function resetFlight() {
  flight.pos.set(SPAWN.x, SPAWN.y, SPAWN.z);
  flight.yaw = SPAWN.yaw;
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

function hitsBuilding(p) {
  for (const b of buildings) {
    if (p.y - PLANE_RADIUS > b.h) continue;
    const dx = Math.max(Math.abs(p.x - b.x) - b.w / 2, 0);
    if (dx > PLANE_RADIUS) continue;
    const dz = Math.max(Math.abs(p.z - b.z) - b.d / 2, 0);
    if (dz > PLANE_RADIUS) continue;
    const dy = Math.max(p.y - b.h, 0);
    if (dx * dx + dy * dy + dz * dz < PLANE_RADIUS * PLANE_RADIUS) return true;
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
  if (outside && !(flight.time < 6 && flight.pos.z > 0 && Math.abs(flight.yaw) < 0.4)) {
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
  forwardVector(flight.yaw, flight.pitch, flight.vel).multiplyScalar(flight.speed);
  flight.pos.addScaledVector(flight.vel, dt);
  if (flight.pos.y > CEILING) flight.pos.y = CEILING;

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
  const r = 1050;
  camera.position.set(Math.sin(orbitAngle) * r, 260, Math.cos(orbitAngle) * r);
  camera.up.set(0, 1, 0);
  camera.lookAt(0, 40, 0);
}

// ---------------------------------------------------------------------------
// Records (saved in this browser)
// ---------------------------------------------------------------------------
function loadRecords() {
  try {
    const list = JSON.parse(localStorage.getItem(RECORDS_KEY) || '[]');
    return Array.isArray(list) ? list.filter((r) => typeof r.t === 'number') : [];
  } catch (_) {
    return [];
  }
}

function saveRun(t) {
  const list = loadRecords();
  const previousBest = list.length ? list[0].t : 0;
  list.push({ t, date: new Date().toISOString() });
  list.sort((a, b) => b.t - a.t);
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(list.slice(0, 10)));
  } catch (_) { /* storage blocked: the run still shows */ }
  return t > previousBest;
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
// title -> menu -> center -> countdown -> flight -> over -> (center | menu)
//                  menu -> records -> menu ; any flight state -> paused on disconnect
let state = 'boot';
let controllerConnected = false;
let resumeAfterCenter = false;  // reconnect mid-run: center again, then continue
let pausedFrom = null;
let menuIndex = 0;
let overIndex = 0;
let countdownTimer = null;
let crashTimer = null;

const panels = ['ui-title', 'ui-menu', 'ui-records', 'ui-center', 'ui-over', 'ui-paused'];

function controllerMode(s) {
  switch (s) {
    case 'menu': case 'records': case 'over': return 'menu';
    case 'center': return 'center';
    case 'countdown': case 'crashing': return 'wait';
    case 'flight': return 'flight';
    default: return null;
  }
}

function setState(next) {
  state = next;
  const visible = {
    title: 'ui-title', menu: 'ui-menu', records: 'ui-records', center: 'ui-center', over: 'ui-over', paused: 'ui-paused',
  }[next];
  panels.forEach((id) => $(id).classList.toggle('hidden', id !== visible));
  $('hud').classList.toggle('hidden', !['countdown', 'flight', 'crashing', 'paused'].includes(next) || (next === 'paused' && !resumeAfterCenter));
  if (next !== 'countdown') $('ui-countdown').classList.add('hidden');

  if (next === 'menu') renderMenu();
  if (next === 'records') renderRecords();
  if (next === 'over') renderOver();
  if (next === 'center') {
    $('center-resume-note').textContent = resumeAfterCenter ? 'Your run is paused and will continue after the countdown.' : '';
  }
  sendMode();
}

function sendMode() {
  const mode = controllerMode(state);
  if (controllerConnected && mode) socket.emit('mode', mode);
}

function renderMenu() {
  const records = loadRecords();
  $('menu-best').textContent = records.length ? formatTime(records[0].t) : 'No runs yet';
  $('menu-sensitivity').textContent = SENSITIVITY[sensitivity].label;
  highlight('menu-options', menuIndex);
}

function renderRecords() {
  const list = $('records-list');
  const records = loadRecords();
  list.innerHTML = '';
  if (!records.length) {
    list.innerHTML = '<li class="empty">No runs yet. Go fly!</li>';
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

let lastRun = { time: 0, crashed: false, best: false };
function renderOver() {
  $('over-title').textContent = lastRun.crashed ? 'Crashed!' : 'Run ended';
  $('over-time').textContent = formatTime(lastRun.time);
  $('over-best').classList.toggle('hidden', !lastRun.best);
  highlight('over-options', overIndex);
}

function highlight(listId, index) {
  [...$(listId).children].forEach((li, i) => li.classList.toggle('selected', i === index));
}

function startCentering(resume) {
  resumeAfterCenter = resume;
  if (!resume) resetFlight();
  setState('center');
}

function startCountdown() {
  setState('countdown');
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

function endRun(crashed) {
  lastRun = { time: flight.time, crashed, best: saveRun(flight.time) };
  overIndex = 0;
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

function onButton(name) {
  switch (state) {
    case 'menu': {
      const count = $('menu-options').children.length;
      const current = $('menu-options').children[menuIndex].dataset.action;
      if (current === 'sensitivity' && (name === 'left' || name === 'right')) {
        changeSensitivity(name === 'left' ? -1 : 1);
        return;
      }
      if (name === 'up' || name === 'left') menuIndex = (menuIndex + count - 1) % count;
      if (name === 'down' || name === 'right') menuIndex = (menuIndex + 1) % count;
      if (name === 'ok') {
        if (current === 'start') startCentering(false);
        if (current === 'records') setState('records');
        if (current === 'sensitivity') changeSensitivity(1);
        return;
      }
      highlight('menu-options', menuIndex);
      break;
    }
    case 'records':
      if (name === 'ok') setState('menu');
      break;
    case 'center':
      if (name === 'ok') startCountdown();
      break;
    case 'flight':
      if (name === 'endrun') {
        endRun(false);
        setState('over');
      }
      break;
    case 'over': {
      const count = $('over-options').children.length;
      if (name === 'up' || name === 'left') overIndex = (overIndex + count - 1) % count;
      if (name === 'down' || name === 'right') overIndex = (overIndex + 1) % count;
      if (name === 'ok') {
        const action = $('over-options').children[overIndex].dataset.action;
        if (action === 'again') startCentering(false);
        if (action === 'menu') { menuIndex = 0; setState('menu'); }
        return;
      }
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
    if (['flight', 'countdown'].includes(state) || (state === 'center' && resumeAfterCenter)) {
      pausedFrom = 'run';
      resumeAfterCenter = true;
      setState('paused');
    } else if (state === 'crashing') {
      clearTimeout(crashTimer);
      pausedFrom = 'over';
      setState('paused');
    } else {
      pausedFrom = state === 'center' ? 'menu' : state;
      setState('paused');
    }
  }
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
const hud = {
  time: $('hud-time'), speed: $('hud-speed'), alt: $('hud-alt'), boost: $('boost-fill'), notice: $('hud-notice'),
};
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
  } else if (state === 'countdown' || state === 'crashing' || (state === 'paused' && resumeAfterCenter)
             || (state === 'center' && resumeAfterCenter)) {
    syncPlane();
    placeChaseCamera(false, dt);
  } else if (state === 'center') {
    placeChaseCamera(false, dt);
  } else if (state === 'over') {
    orbitCamera(dt * 0.6);
  } else {
    orbitCamera(dt);
  }

  if (plane.visible && state !== 'paused') plane.userData.prop.rotation.z += dt * (flight.boosting ? 60 : 38);
  updateDebris(dt);
  if (state === 'flight' || state === 'countdown' || state === 'crashing') updateHud();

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
};
