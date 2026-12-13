// Shared flight physics and Race mode: computer rivals and plane-to-plane bumps.
// No Three.js in here, so races can be simulated from Node (tools/sim-race.mjs).
import { RING_HIT_RADIUS, GATE_HIT_RADIUS, seededRandom } from './world.js';

// ---------------------------------------------------------------------------
// Flight tuning (from the PRD; the player and the rivals use the same plane)
// ---------------------------------------------------------------------------
export const CRUISE_SPEED = 50;          // m/s
export const BOOST_SPEED = 85;           // m/s
export const BOOST_DURATION = 8;         // s of boost from a full meter
export const BOOST_REFILL = 5;           // s to refill from empty
export const BOOST_UNLOCK = 0.3;         // after running dry, usable again at 30%
export const MAX_BANK = 60;              // degrees
export const MAX_PITCH = 45;             // degrees
export const MAX_TURN_RATE = 45;         // degrees/s at full bank
export const ATTITUDE_RESPONSE = 2.4;    // how quickly the plane follows the controls (1/s)
export const ROLL_IN_RESPONSE = 2.4;     // rolling into a bank (1/s): smooth
export const ROLL_OUT_RESPONSE = 5.0;    // rolling out of a bank (1/s): about twice as fast
export const LEVEL_ASSIST_RESPONSE = 6.0;// how firmly the wings snap level (1/s)
export const PLANE_RADIUS = 3.2;         // collision radius against buildings, m

// The planes. Classic is the original (the numbers above). Turn rate is degrees/s at full bank;
// accel / boostAccel: how quickly speed closes on its target (1/s); radius: collision sphere (m).
export const PLANES = {
  classic: { id: 'classic', name: 'Classic', tag: 'Balanced', cruise: CRUISE_SPEED, boost: BOOST_SPEED, boostTime: BOOST_DURATION, refill: BOOST_REFILL,
    turn: MAX_TURN_RATE, radius: PLANE_RADIUS, accel: 1.2, boostAccel: 2.5, mass: 1 },
  // a flying wing: 20% faster, boost 85% above cruise, turns 5% sharper (but still wider at its speed), loops and rolls in Free Flight
  stealth: { id: 'stealth', name: 'Stealth', tag: 'Fast · tricks in Free Flight', cruise: 60, boost: 111, boostTime: 8, refill: 10,
    turn: MAX_TURN_RATE * 1.05, radius: 3.6, accel: 1.2, boostAccel: 2.5, mass: 1, tricks: true },
  // the barrel: Classic speed, boost 55% above cruise; it can't crash (race.js bounce), smashes through trees and
  // steals speed when it rams a rival (more from faster ones). From a standstill (a head-on bounce) it takes ~3 s to
  // get going (startAccel). Turns ~8% wider than the Classic. Slipstream (draft): right behind a faster plane it's
  // pulled along up to 15% faster than that plane, so it can catch a Stealth and ram it.
  fatso: { id: 'fatso', name: 'Fatso', tag: 'Can\'t crash · smashes trees · rams', cruise: CRUISE_SPEED, boost: CRUISE_SPEED * 1.55, boostTime: 6, refill: 6,
    turn: MAX_TURN_RATE / 1.08, radius: 4, accel: 1.2, boostAccel: 2.5, startAccel: 1.0, mass: 5, invincible: true, smash: true, draft: true },
};
export const PLANE_ORDER = ['classic', 'stealth', 'fatso'];
export const MAX_PLANE_RADIUS = Math.max(...PLANE_ORDER.map((k) => PLANES[k].radius));
const planeOf = (p) => p.plane || PLANES.classic;

// Race rules
export const RESPAWN_WAIT = 3;           // s countdown after a crash or rewind (same as rewinding)
export const CRASH_SHOW = 1.2;           // s the crash is shown before the respawn
export const PROTECT_TIME = 2;           // s see-through after the countdown: no bumps
const BUMP_DIST = 8;                     // planes closer than this (centre to centre) bump
const PUSH_DECAY = 3;                    // how fast a shove dies away (1/s)

const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

// ---------------------------------------------------------------------------
// Physics shared by every plane. p: { pos, vel, push, yaw, pitch, roll, speed,
// boost, boostLocked, boosting }. c: { roll, pitch (targets, radians), assisted, boost,
// cruise?, boostSpeed? (Free Flight throttle; default CRUISE_SPEED / BOOST_SPEED) }.
// ---------------------------------------------------------------------------
export function stepPlane(p, c, dt, ceiling) {
  let pitchTarget = c.pitch;
  const atCeiling = p.pos.y >= ceiling - 0.5;
  if (atCeiling && pitchTarget > 0) pitchTarget = 0;

  const k = 1 - Math.exp(-ATTITUDE_RESPONSE * dt);
  const unwinding = Math.abs(c.roll) < Math.abs(p.roll) || Math.sign(c.roll) !== Math.sign(p.roll);
  const rollRate = c.assisted ? LEVEL_ASSIST_RESPONSE : (unwinding ? ROLL_OUT_RESPONSE : ROLL_IN_RESPONSE);
  p.roll += (c.roll - p.roll) * (1 - Math.exp(-rollRate * dt));
  p.pitch += (pitchTarget - p.pitch) * (atCeiling && p.pitch > 0 ? Math.max(k, 0.25) : k);

  // Bank turns the plane.
  const P = planeOf(p);
  p.yaw = wrapAngle(p.yaw - (p.roll / (MAX_BANK * DEG)) * P.turn * DEG * dt);

  // Boost meter.
  const wantsBoost = c.boost && !p.boostLocked && p.boost > 0;
  p.boosting = wantsBoost;
  if (wantsBoost) {
    p.boost = Math.max(0, p.boost - dt / P.boostTime);
    if (p.boost === 0) p.boostLocked = true;
  } else {
    p.boost = Math.min(1, p.boost + dt / P.refill);
    if (p.boostLocked && p.boost >= BOOST_UNLOCK) p.boostLocked = false;
  }
  // p.draft: a slipstream pulling it along (set by the caller from draftSpeed())
  const targetSpeed = Math.max(wantsBoost ? (c.boostSpeed || P.boost) : (c.cruise || P.cruise), p.draft || 0);
  // after a dead stop a heavy plane gets going slowly (startAccel) until it's nearly back to speed
  if (p.fromStop && (!P.startAccel || p.speed >= P.cruise * 0.9)) p.fromStop = false;
  const rate = p.fromStop ? P.startAccel : (wantsBoost ? P.boostAccel : P.accel);
  p.speed += (targetSpeed - p.speed) * (1 - Math.exp(-rate * dt));

  // Move: forward at speed, plus whatever shove a bump gave.
  const cp = Math.cos(p.pitch);
  p.vel.x = -Math.sin(p.yaw) * cp * p.speed + p.push.x;
  p.vel.y = Math.sin(p.pitch) * p.speed + p.push.y;
  p.vel.z = -Math.cos(p.yaw) * cp * p.speed + p.push.z;
  p.pos.x += p.vel.x * dt;
  p.pos.y += p.vel.y * dt;
  p.pos.z += p.vel.z * dt;
  const decay = Math.exp(-PUSH_DECAY * dt);
  p.push.x *= decay; p.push.y *= decay; p.push.z *= decay;
  if (p.pos.y > ceiling) p.pos.y = ceiling;
}

// Ring passing: crossing the ring's plane forwards. Returns 'pass', 'miss' or null.
// Slipstream (planes with P.draft: Fatso): flying close behind a faster plane pulls you along.
// Returns the speed it pulls you up to (0 if none): 15% faster than the plane ahead.
export const DRAFT_RANGE = 40; // m behind it
export function draftSpeed(p, others) {
  if (!planeOf(p).draft) return 0;
  const fx = -Math.sin(p.yaw); const fz = -Math.cos(p.yaw);
  let best = 0;
  for (const o of others) {
    if (!o || o === p) continue;
    const dx = o.pos.x - p.pos.x; const dy = o.pos.y - p.pos.y; const dz = o.pos.z - p.pos.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1 || d > DRAFT_RANGE || Math.abs(dy) > 15) continue;
    if ((fx * dx + fz * dz) / d < 0.85) continue; // it has to be ahead of you
    if (o.speed <= p.speed * 0.95) continue;       // and faster
    best = Math.max(best, o.speed * 1.15);
  }
  return best;
}

export function ringCross(r, a, b) {
  const n = r.normal;
  const d0 = (a.x - r.pos.x) * n.x + (a.y - r.pos.y) * n.y + (a.z - r.pos.z) * n.z;
  const d1 = (b.x - r.pos.x) * n.x + (b.y - r.pos.y) * n.y + (b.z - r.pos.z) * n.z;
  if (!(d0 < 0 && d1 >= 0)) return null;
  const f = d0 / (d0 - d1);
  const dist = Math.hypot(a.x + (b.x - a.x) * f - r.pos.x, a.y + (b.y - a.y) * f - r.pos.y, a.z + (b.z - a.z) * f - r.pos.z);
  if (dist <= (r.gate ? GATE_HIT_RADIUS : RING_HIT_RADIUS)) return 'pass';
  return dist < 40 ? 'miss' : null;
}

// ---------------------------------------------------------------------------
// Course data the rivals read: how much room there is either side of the route
// (sampled every 4 m), the route's heading, and how far along each ring is.
// ---------------------------------------------------------------------------
const STEP = 4;
const LAT_MAX = 12; // furthest a rival strays from the route's centre line (m)
export function prepareCourse(course, hits) {
  if (course.race) return course.race;
  const L = course.path.length;
  const n = Math.ceil(L / STEP);
  const plus = new Float32Array(n);   // room on the +normal side (metres the plane's centre can move)
  const minus = new Float32Array(n);
  const yaw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = i * STEP;
    const p = course.path.pointAt(s);
    const t = course.path.tangentAt(s);
    const f = Math.hypot(t.x, t.z) || 1;
    const nx = -t.z / f;
    const nz = t.x / f;
    const reach = (sg) => {
      for (let d = 0; d <= 34; d += 1) if (hits({ x: p.x + nx * d * sg, y: p.y, z: p.z + nz * d * sg })) return d;
      return 34;
    };
    plus[i] = reach(1);
    minus[i] = reach(-1);
    yaw[i] = Math.atan2(-t.x, -t.z);
  }
  const ringU = course.rings.map((r) => (r.gate && !course.path.open ? L + r.s : r.s));
  course.race = { L, n, plus, minus, yaw, ringU, open: course.path.open };
  return course.race;
}

const idx = (cr, u) => (cr.open ? Math.max(0, Math.min(cr.n - 1, Math.round(u / STEP))) : ((Math.round(u / STEP) % cr.n) + cr.n) % cr.n);
const yawAt = (cr, u) => cr.yaw[idx(cr, u)];
function frameAt(course, u) {
  const p = course.path.pointAt(u);
  const t = course.path.tangentAt(u);
  const f = Math.hypot(t.x, t.z) || 1;
  return { p, nx: -t.z / f, nz: t.x / f };
}
// Least room on each side between u and u + dist.
function roomAhead(cr, u, dist) {
  let plus = Infinity;
  let minus = Infinity;
  for (let d = 0; d <= dist; d += STEP) {
    const i = idx(cr, u + d);
    plus = Math.min(plus, cr.plus[i]);
    minus = Math.min(minus, cr.minus[i]);
  }
  return { plus, minus };
}
// Biggest heading change from u within dist (radians).
function turnWithin(cr, u, dist) {
  const y0 = yawAt(cr, u);
  let m = 0;
  for (let d = 8; d <= dist; d += 8) m = Math.max(m, Math.abs(wrapAngle(yawAt(cr, u + d) - y0)));
  return m;
}
// Tightest curve (radians per metre) between u and u + dist.
function sharpestWithin(cr, u, dist) {
  let m = 0;
  for (let d = 0; d <= dist; d += 8) m = Math.max(m, Math.abs(wrapAngle(yawAt(cr, u + d + 8) - yawAt(cr, u + d - 8))) / 16);
  return m;
}
// Which way the next turn goes: +1 toward +normal, -1 toward -normal, 0 none.
function nextTurnSide(cr, u, dist) {
  const y0 = yawAt(cr, u);
  for (let d = 8; d <= dist; d += 8) {
    const dy = wrapAngle(yawAt(cr, u + d) - y0);
    // yaw increasing = turning left (counter-clockwise seen from above); normal (-t.z, t.x) points right of travel
    if (Math.abs(dy) > 0.25) return dy > 0 ? -1 : 1;
  }
  return 0;
}

// Where along the route a plane is (u keeps counting past the end, so it ranks
// the race), and how far it is from the centre line (lat, along the normal).
function track(course, cr, e, prevRingU, nextRingU) {
  const pos = e.p.pos;
  let best = e.u;
  let bestD = Infinity;
  const scan = (from, to, step) => {
    for (let u = from; u <= to; u += step) {
      const q = course.path.pointAt(u);
      const d = (q.x - pos.x) ** 2 + (q.z - pos.z) ** 2 + ((q.y - pos.y) * 0.5) ** 2;
      if (d < bestD) { bestD = d; best = u; }
    }
  };
  scan(e.u - 16, e.u + 64, 2);
  if (bestD > 45 * 45 && nextRingU > prevRingU) scan(prevRingU - 20, nextRingU + 20, 4); // lost: search between the rings
  e.u = best;
  const f = frameAt(course, best);
  e.lat = (pos.x - f.p.x) * f.nx + (pos.z - f.p.z) * f.nz;
}

// ---------------------------------------------------------------------------
// Rivals: three personalities, three skills
// ---------------------------------------------------------------------------
export const RIVALS = [
  // line: -1 hugs the inside of turns, +1 swings wide. ram: how keen on bumping.
  { id: 'red', name: 'Red', body: 0xe5483f, wing: 0x2a2f3a, line: -0.75, vert: -3, ram: 1.35, boost: 'eager', slip: 1.2 },
  { id: 'green', name: 'Green', body: 0x2fb565, wing: 0xf2f2ee, line: 0.55, vert: 4, ram: 0.6, boost: 'saver', slip: 0.8 },
  { id: 'purple', name: 'Purple', body: 0x9b5cf0, wing: 0xffcf3a, line: 0, vert: 0, ram: 1.0, boost: 'late', slip: 1.0 },
];

export const RIVAL_SKILLS = {
  // reaction: s between decisions. mistakeEvery: s between slips (on average).
  // lineUse: how much of the room it uses for its line. brake: s of straight it
  // needs ahead before boosting. margin: m it keeps from walls. ram: base keenness.
  rookie: { label: 'Rookie', reaction: 0.2, mistakeEvery: 14, lineUse: 0.35, brake: 3.4, margin: 5, ram: 0.05, boostMin: 0.95 },
  pro: { label: 'Pro', reaction: 0.11, mistakeEvery: 28, lineUse: 0.7, brake: 2.6, margin: 3.6, ram: 0.55, boostMin: 0.5 },
  ace: { label: 'Ace', reaction: 0.05, mistakeEvery: 60, lineUse: 0.9, brake: 2.15, margin: 2.8, ram: 0.95, boostMin: 0.25 },
};
export const SKILL_ORDER = ['rookie', 'pro', 'ace'];

const GRID = [{ u: 0, lat: -7 }, { u: 0, lat: 7 }, { u: -22, lat: -7 }, { u: -22, lat: 7 }, { u: -44, lat: 0 }]; // slot 4: split screen's 5th plane
const GRID_FILE = [{ u: 0, lat: 0 }, { u: -20, lat: 0 }, { u: -40, lat: 0 }, { u: -60, lat: 0 }, { u: -80, lat: 0 }];
// Start spots: two by two, or in single file where the street is too narrow for that.
function gridOf(course, slot) {
  const cr = course.race;
  if (cr) {
    for (let u = -24; u <= 4; u += 4) { const i = Math.max(0, Math.round(u / STEP)); if (Math.min(cr.plus[i], cr.minus[i]) < 11) return GRID_FILE[slot]; }
  }
  return GRID[slot];
}

function newPlane(plane = PLANES.classic) {
  return {
    plane, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, push: { x: 0, y: 0, z: 0 },
    yaw: 0, pitch: 0, roll: 0, speed: plane.cruise, boost: 1, boostLocked: false, boosting: false,
  };
}

function placeAt(p, course, u, lat) {
  const f = frameAt(course, u);
  const t = course.path.tangentAt(u);
  p.pos.x = f.p.x + f.nx * lat;
  p.pos.y = f.p.y;
  p.pos.z = f.p.z + f.nz * lat;
  p.yaw = Math.atan2(-t.x, -t.z);
  p.pitch = 0;
  p.roll = 0;
  p.speed = planeOf(p).cruise;
  p.push.x = p.push.y = p.push.z = 0;
  p.vel.x = p.vel.y = p.vel.z = 0;
}

// Grid spot (on the route) for a plane: { x, y, z, yaw }.
export function gridSpot(course, slot) {
  const p = newPlane();
  placeAt(p, course, gridOf(course, slot).u, gridOf(course, slot).lat);
  return { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw };
}

// player: the player's plane state (same shape as newPlane), or null. Split screen: player2 + playerSlot2
// (race.players = both; race.you stays player 1).
export function createRace(course, skillId, { hits, ceiling, seed = Date.now(), playerSlot = 0, player = null, planes = null, player2 = null, playerSlot2 = 4 }) {
  if (hits.resetSmashed) hits.resetSmashed(); // trees Fatso knocked down in an earlier run stand again
  const cr = prepareCourse(course, hits);
  const rand = seededRandom(seed | 0);
  const skill = RIVAL_SKILLS[skillId] || RIVAL_SKILLS.pro;
  const slots = [0, 1, 2, 3, 4].filter((s) => s !== playerSlot && (!player2 || s !== playerSlot2));
  const lineup = planes || rivalPlanes(course.id, skillId);
  const bots = RIVALS.map((ps, k) => {
    const p = newPlane(PLANES[lineup[k]] || PLANES.classic);
    const slot = slots[k];
    placeAt(p, course, gridOf(course, slot).u, gridOf(course, slot).lat);
    const r = seededRandom((seed | 0) + 1013 * (k + 1));
    return {
      isPlayer: false, ps, sk: skill, p, rand: r, slot,
      u: gridOf(course, slot).u, lat: gridOf(course, slot).lat, ri: 0, status: 'race', timer: 0, protUntil: 0,
      finish: null, crashes: 0, rewinds: 0, bumps: 0,
      thinkIn: 0, ctl: { roll: 0, pitch: 0, assisted: false, boost: false },
      pick: ps.line, pickV: ps.vert, nextPick: 120 + r() * 100, lastTurn: 1,
      latCur: gridOf(course, slot).lat, vertCur: 0, mistake: null, ram: null, ramCool: 3 + r() * 4,
    };
  });
  const mk = (p, slot, n) => ({
    isPlayer: true, n, p: p || newPlane(), slot, u: gridOf(course, slot).u, lat: gridOf(course, slot).lat,
    ri: 0, active: !!p, status: 'race', protUntil: 0, finish: null,
  });
  const you = mk(player, playerSlot, 1);
  const players = player2 ? [you, mk(player2, playerSlot2, 2)] : [you];
  return { course, cr, skill, skillId, hits, ceiling, rand, t: 0, bots, you, players, events: [], lastBump: new Map() };
}

function rewindSpot(race, e) {
  if (e.ri === 0) return gridOf(race.course, e.slot);
  return { u: race.cr.ringU[e.ri - 1], lat: 0 };
}

// Put a plane back at its last ring (or grid spot), waiting out the countdown.
function respawnBot(race, bot) {
  const s = rewindSpot(race, bot);
  const boost = bot.p.boost;
  const locked = bot.p.boostLocked;
  placeAt(bot.p, race.course, s.u, s.lat);
  if (bot.ri > 0) {
    const r = race.course.rings[bot.ri - 1];
    bot.p.pos.x = r.pos.x; bot.p.pos.y = r.pos.y; bot.p.pos.z = r.pos.z;
  }
  bot.p.boost = boost;
  bot.p.boostLocked = locked;
  bot.u = s.u;
  bot.lat = s.lat;
  bot.latCur = s.lat;
  bot.vertCur = 0;
  bot.ram = null;
  bot.mistake = null;
  // Start already banked for the route's curve (a ring can sit in a corner).
  const cr = race.cr;
  const P = planeOf(bot.p);
  const yawRate = (wrapAngle(yawAt(cr, s.u + 8) - yawAt(cr, s.u - 8)) / 16) * P.cruise;
  bot.p.roll = clamp((-yawRate / (P.turn * DEG)) * MAX_BANK * DEG, -MAX_BANK * DEG, MAX_BANK * DEG);
  bot.ctl = { roll: bot.p.roll, pitch: 0, assisted: false, boost: false };
  bot.status = 'wait';
  bot.timer = RESPAWN_WAIT;
}

function botCrash(race, bot) {
  bot.crashes++;
  bot.careful = bot.ri; // takes it easy until the next ring
  bot.status = 'crashed';
  bot.timer = CRASH_SHOW;
  race.events.push({ type: 'crash', bot, pos: { ...bot.p.pos }, vel: { ...bot.p.vel } });
}

// ---------------------------------------------------------------------------
// A rival's brain: runs every `reaction` seconds and sets its controls.
// ---------------------------------------------------------------------------
function think(race, bot, dtThink) {
  const { course, cr, t } = race;
  const sk = bot.sk;
  const ps = bot.ps;
  const p = bot.p;
  const spd = Math.max(p.speed, 20);
  const rand = bot.rand;
  const P = planeOf(p);
  const R = P.radius;
  const hit = (q) => race.hits(q, R);

  // Slips: every so often a rival turns in late, drifts off line or boosts into a turn.
  if (bot.mistake && t > bot.mistake.until) bot.mistake = null;
  if (!bot.mistake && rand() < dtThink / (sk.mistakeEvery / ps.slip)) {
    const kinds = ['late', 'drift', 'boost'];
    const kind = kinds[Math.floor(rand() * kinds.length)];
    bot.mistake = { kind, until: t + 0.7 + rand() * 0.9, side: rand() < 0.5 ? -1 : 1 };
  }

  // Its own line: re-picked every 120-240 m around its personality.
  if (bot.u > bot.nextPick) {
    bot.pick = clamp(ps.line + (rand() * 2 - 1) * 0.6, -1, 1);
    bot.pickV = ps.vert + (rand() * 2 - 1) * 4;
    bot.nextPick = bot.u + 120 + rand() * 120;
  }

  // Plan with the room over the next ~1.6 s of flying (squeezes included).
  const span = Math.max(40, spd * 1.6);
  const side = nextTurnSide(cr, bot.u, 220) || bot.lastTurn;
  bot.lastTurn = side;
  const room = roomAhead(cr, bot.u, span);
  const careful = bot.careful === bot.ri;
  const margin = sk.margin + (careful ? 2 : 0) + (R - PLANE_RADIUS); // the course's room was measured for the Classic
  const maxPlus = Math.max(0, room.plus - margin);
  const maxMinus = Math.max(0, room.minus - margin);
  const clampLat = (v) => clamp(v, -Math.min(maxMinus, LAT_MAX), Math.min(maxPlus, LAT_MAX)); // open air: stay near the line

  // pick < 0 = inside of the coming turn
  const wantSide = -bot.pick * side;
  let lat = wantSide * sk.lineUse * (careful ? 0.3 : 1) * (wantSide > 0 ? maxPlus : maxMinus);
  let vert = bot.pickV;

  // Other planes: overtake round the open side, or line up a ram.
  const others = [...race.players, ...race.bots].filter((o) => o !== bot && o.status === 'race' && (o.isPlayer ? o.active : true) && o.finish == null);
  if (bot.ram && (t > bot.ram.until || bot.ram.target.status !== 'race')) { bot.ram = null; bot.ramCool = 3 + rand() * 4; }
  bot.ramCool -= dtThink;
  let overtaking = false;
  for (const o of others) {
    const dLong = o.u - bot.u;
    const dLat = o.lat - bot.lat;
    if (Math.abs(dLong) > 40 || t < o.protUntil || t < bot.protUntil) continue;
    // Ram: alongside, and a shove would pay off. Pros and Aces weigh it up.
    if (!bot.ram && bot.ramCool <= 0 && Math.abs(dLong) < 12 && Math.abs(dLat) > 2 && Math.abs(dLat) < 20) {
      const dir = Math.sign(dLat) || 1;                 // which way they'd be shoved
      const oRoom = roomAhead(cr, o.u, 30);
      const theirRoom = (dir > 0 ? oRoom.plus : oRoom.minus) - dir * o.lat; // room left on that side
      const myRoom = (dir > 0 ? oRoom.minus : oRoom.plus) + dir * bot.lat;  // where my bounce goes
      const ringNear = cr.ringU[o.ri] != null && cr.ringU[o.ri] - o.u < 70;
      let gain = theirRoom < 10 ? 1.0 : (theirRoom < 16 ? 0.55 : 0.2);  // into a wall is the big prize
      if (ringNear) gain += 0.25;
      if (o.isPlayer) gain *= 1.3;
      const risk = myRoom < 7 ? 1 : (myRoom < 12 ? 0.4 : 0);
      const careful = sk.ram > 0.3 ? 1 : 0.3;            // Rookies barely think about it
      const score = gain - risk * careful;
      if (score > 0.35 && rand() < sk.ram * ps.ram * score * (dtThink / 0.5)) {
        bot.ram = { target: o, until: t + 1.6 };
      }
    }
    // Overtake: someone just ahead in my way.
    if (dLong > 2 && dLong < 34 && Math.abs(dLat) < 10 && (!bot.ram || bot.ram.target !== o) && spd >= o.p.speed - 3) {
      const a = clampLat(o.lat + 11);
      const b = clampLat(o.lat - 11);
      const fitA = Math.abs(a - o.lat) >= 8;
      const fitB = Math.abs(b - o.lat) >= 8;
      if (fitA || fitB) {
        lat = fitA && (!fitB || Math.abs(a - bot.lat) < Math.abs(b - bot.lat)) ? a : b;
        overtaking = true;
      }
    }
  }
  if (bot.ram) {
    const tl = bot.ram.target.lat;
    const mine = tl > bot.lat ? maxMinus + bot.lat : maxPlus - bot.lat; // room behind me for the bounce
    if (careful || mine < 4) { bot.ram = null; bot.ramCool = 2; } else lat = tl;
  }
  if (bot.mistake && bot.mistake.kind === 'drift') lat += bot.mistake.side * 7;

  // Rings: line up on the middle of the next ring well before it.
  const ringU = cr.ringU[bot.ri];
  if (ringU != null && ringU - bot.u < spd * (spd > 60 ? 3.2 : 2.2) + 25 && ringU - bot.u > -10) {
    const tight = bot.mistake && bot.mistake.kind === 'drift' ? 6 : 2;
    lat = clamp(lat, -tight, tight);
    vert = clamp(vert, -tight, tight);
  }
  lat = clampLat(lat);
  vert = clamp(vert, -6, 6);
  // Ease toward the chosen line.
  bot.latCur += clamp(lat - bot.latCur, -14 * dtThink, 14 * dtThink);
  bot.vertCur += clamp(vert - bot.vertCur, -8 * dtThink, 8 * dtThink);

  // Steer: follow the route's heading, angled to close the gap to the chosen
  // line, plus a feed-forward bank for the route's own curve.
  const latVel = (() => { const f0 = frameAt(course, bot.u); return p.vel.x * f0.nx + p.vel.z * f0.nz; })();
  const latErr = bot.latCur - bot.lat;
  const wantLatVel = Math.sign(latErr) * Math.min(Math.abs(latErr) * 0.9, Math.sqrt(2 * 7 * Math.abs(latErr)), 14);
  const theta = Math.asin(clamp((wantLatVel * 0.7 + (wantLatVel - latVel) * 0.3) / spd, -0.45, 0.45));
  const lead = bot.u + spd * 0.3;
  const yawPath = yawAt(cr, lead);
  const yawDes = yawPath - theta; // toward +normal (right) = turning right = yaw going down
  const yawErr = wrapAngle(yawDes - p.yaw);
  const yawRate = (wrapAngle(yawAt(cr, lead + 8) - yawAt(cr, lead - 8)) / 16) * spd;
  const ff = bot.mistake && bot.mistake.kind === 'late' ? 0.2 : 1;
  let roll = (-yawRate / (P.turn * DEG)) * MAX_BANK * DEG * ff - yawErr * 2.5;
  // Pitch: the route's climb a little ahead (the plane takes time to pitch),
  // plus a correction toward the chosen height.
  const yAt = (u) => course.path.pointAt(u).y;
  const uv = bot.u + spd * 0.45;
  const slope = Math.atan2(yAt(uv + 10) - yAt(uv - 10), 20);
  const yHere = yAt(bot.u);
  const ty = Math.max(Math.min(14, yHere), yHere + bot.vertCur); // low only where the route is (under a bridge)
  let pitch = clamp(slope + clamp((ty - p.pos.y) * 0.09, -0.4, 0.4), -40 * DEG, 40 * DEG);

  // Feelers: a wall straight ahead beats every plan.
  const probe = (yaw, d) => {
    const cp = Math.cos(p.pitch);
    return hit({ x: p.pos.x - Math.sin(yaw) * cp * d, y: p.pos.y + Math.sin(p.pitch) * d, z: p.pos.z - Math.cos(yaw) * cp * d });
  };
  const turnNow = -(p.roll / (MAX_BANK * DEG)) * P.turn * DEG; // rad/s
  const ahead = (d) => probe(p.yaw + turnNow * (d / spd) * 0.5, d);
  if (ahead(14) || ahead(28)) {
    const left = !probe(p.yaw + 0.45, 24);
    const right = !probe(p.yaw - 0.45, 24);
    if (left && !right) roll = -MAX_BANK * DEG;
    else if (right && !left) roll = MAX_BANK * DEG;
    else roll = yawErr > 0 ? -MAX_BANK * DEG : MAX_BANK * DEG;
    if (probe(p.yaw, 20) && p.pos.y < 30) {
      // climb away, unless the route itself goes through a gap there (under a bridge): then hold its height
      const routeClear = !hit(course.path.pointAt(bot.u + 20));
      pitch = routeClear ? clamp(slope + (ty - p.pos.y) * 0.2, -0.6, 0.6) : 30 * DEG;
    }
  }
  if (p.pos.y < Math.min(9, yHere - 6)) pitch = Math.max(pitch, 20 * DEG);

  // Boost: on straights it can see the end of, in its own style.
  const horizon = Math.max(spd, 60) * sk.brake;
  // Pros and Aces also boost through bends wide enough to take at full boost
  // (long sweeping corners); tight 90-degree corners never are.
  const turnAhead = turnWithin(cr, bot.u, horizon);
  const boostable = sk.margin < 4 && turnAhead < 50 * DEG && sharpestWithin(cr, bot.u, horizon) * P.boost <= 0.92 * P.turn * DEG;
  const straight = turnAhead < 12 * DEG || boostable;
  let boost = false;
  if (straight) {
    const roomy = sk.margin < 4 || Math.min(...Object.values(roomAhead(cr, bot.u, horizon))) > 9; // Rookies don't boost into squeezes
    if (roomy) {
      if (ps.boost === 'eager') boost = p.boosting || p.boost >= sk.boostMin * 0.6;
      else if (ps.boost === 'saver') boost = p.boosting || p.boost >= Math.max(0.7, sk.boostMin);
      else boost = p.boosting ? p.boost > 0.1 : (p.boost >= Math.max(0.9, sk.boostMin) || overtaking || !!bot.ram);
    }
  }
  if (bot.ram && sk.ram > 0.3 && p.boost > 0.15 && spd < bot.ram.target.p.speed + 15) boost = true;
  if (bot.mistake && bot.mistake.kind === 'boost') boost = true;
  // Never boost at a squeeze it isn't lined up for, or while taking it easy.
  const far = roomAhead(cr, bot.u, horizon);
  if (bot.lat > far.plus - 3 || -bot.lat > far.minus - 3 || careful) boost = false;
  if (sk.margin >= 5 && straight === false) boost = false;

  bot.ctl.roll = clamp(roll, -MAX_BANK * DEG, MAX_BANK * DEG);
  bot.ctl.pitch = clamp(pitch, -MAX_PITCH * DEG, MAX_PITCH * DEG);
  bot.ctl.assisted = false;
  bot.ctl.boost = boost;
}

// Shoves between planes that touch. The faster plane gives the bigger shove and
// loses only a little speed; nobody crashes from the bump itself.
function resolveBumps(race) {
  const t = race.t;
  const ents = [...race.players, ...race.bots].filter((e) => e.status === 'race' && (e.isPlayer ? e.active : true)
    && e.finish == null && t >= e.protUntil);
  for (let i = 0; i < ents.length; i++) {
    for (let j = i + 1; j < ents.length; j++) {
      const a = ents[i];
      const b = ents[j];
      const dx = b.p.pos.x - a.p.pos.x;
      const dy = b.p.pos.y - a.p.pos.y;
      const dz = b.p.pos.z - a.p.pos.z;
      const d = Math.hypot(dx, dy * 1.6, dz); // planes are flat: less room up and down
      if (d >= BUMP_DIST) continue;
      const key = `${a.isPlayer ? 'you' + a.n : a.ps.id}-${b.isPlayer ? 'you' + b.n : b.ps.id}`;
      if (t - (race.lastBump.get(key) ?? -9) < 0.35) continue;
      race.lastBump.set(key, t);
      const h = Math.hypot(dx, dz) || 1;
      const n = { x: dx / h, z: dz / h };
      const closing = Math.max(0, (a.p.vel.x - b.p.vel.x) * n.x + (a.p.vel.z - b.p.vel.z) * n.z);
      const sa = a.p.speed ** 2 * planeOf(a.p).mass; // heavier and faster planes shove harder
      const sb = b.p.speed ** 2 * planeOf(b.p).mass;
      const toB = sa + sb > 1e-6 ? sa / (sa + sb) : 0.5; // two stopped planes: an even shove
      const toA = 1 - toB;
      const J = 9 + closing * 1.8;
      b.p.push.x += n.x * J * 2 * toB; b.p.push.z += n.z * J * 2 * toB;
      a.p.push.x -= n.x * J * 2 * toA; a.p.push.z -= n.z * J * 2 * toA;
      const loss = 2 + closing * 0.35;
      b.p.speed = Math.max(Math.min(32, b.p.speed), b.p.speed - loss * 2 * toB);
      a.p.speed = Math.max(Math.min(32, a.p.speed), a.p.speed - loss * 2 * toA);
      // Fatso ramming a lighter plane steals its speed, the more the faster it was going:
      // a fifth at Classic cruise, up to 40% from a boosting Stealth; Fatso surges.
      const fa = planeOf(a.p).smash; const fb = planeOf(b.p).smash;
      if (fa !== fb) {
        const [heavy, light] = fa ? [a.p, b.p] : [b.p, a.p];
        const frac = Math.max(0.2, Math.min(0.4, 0.2 + ((light.speed - CRUISE_SPEED) / 61) * 0.2));
        const stolen = Math.min(light.speed * frac, 40);
        light.speed -= stolen;
        heavy.speed += stolen * 0.8;
      }
      // Pull them apart so they don't stick.
      const sep = (BUMP_DIST - d) / 2 + 0.2;
      a.p.pos.x -= n.x * sep; a.p.pos.z -= n.z * sep;
      b.p.pos.x += n.x * sep; b.p.pos.z += n.z * sep;
      for (const e of [a, b]) {
        if (!e.isPlayer) { e.bumps++; if (e.ram) { e.ram = null; e.ramCool = 3 + e.rand() * 4; } }
      }
      race.events.push({ type: 'bump', a, b, strength: J, closing });
    }
  }
}

// An unbreakable plane (Fatso) hitting something. Back to where it was, then:
//  - the ground or a roof: bounces up and keeps going (10% slower);
//  - a wall at a glancing angle (< 45 deg): mirrored off it like a ball, 10% slower;
//  - a wall head-on: shoved back the way it came, heading unchanged, stopped dead
//    (then it builds speed up again from nothing, slowly: P.startAccel).
// Returns 'ground', 'glance' or 'stop'.
const SMASH = { smash: true };
const GLANCE = Math.sin(45 * DEG);
export function bounce(p, prev, hits) {
  const R = planeOf(p).radius;
  const at = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
  p.pos.x = prev.x; p.pos.y = prev.y; p.pos.z = prev.z;
  for (let k = 0; k < 20 && hits(p.pos, R); k++) p.pos.y += 1.5; // already stuck (e.g. on the ground): climb out
  // feel round the point it hit: which sides are blocked (small probes just beyond the plane's radius)
  let nx = 0; let nz = 0; let blocked = 0;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * 2 * Math.PI; const dx = Math.cos(a); const dz = Math.sin(a);
    if (hits({ x: at.x + dx * (R + 1), y: at.y, z: at.z + dz * (R + 1) }, 1)) { nx -= dx; nz -= dz; blocked++; }
  }
  const below = hits({ x: at.x, y: at.y - R - 1, z: at.z }, 1);
  const nl = Math.hypot(nx, nz);
  if ((below && blocked < 3) || nl < 1e-6) { // the ground or a roof (or nothing to go by): up and on
    p.pitch = Math.max(Math.abs(p.pitch), 0.2);
    p.push.y = Math.max(p.push.y, 6 + p.speed * 0.1);
    p.speed *= 0.9;
    return 'ground';
  }
  nx /= nl; nz /= nl; // the wall's normal (pointing out of it)
  const fx = -Math.sin(p.yaw); const fz = -Math.cos(p.yaw);
  const into = -(fx * nx + fz * nz); // sine of the angle to the wall
  if (into < GLANCE) {
    const d = fx * nx + fz * nz;
    const rx = fx - 2 * d * nx; const rz = fz - 2 * d * nz;
    p.yaw = Math.atan2(-rx, -rz);
    p.push.x = nx * 3; p.push.z = nz * 3;
    p.speed *= 0.9;
    return 'glance';
  }
  const away = Math.min(14, 4 + p.speed * 0.25);
  p.push.x = -fx * away; p.push.y = 0; p.push.z = -fz * away;
  if (below) { p.push.y = 6; p.pitch = Math.max(p.pitch, 0.15); }
  p.speed = 0;
  p.fromStop = true;
  return 'stop';
}

// A rival Fatso bouncing again and again (wedged in a tight gap like the Seine bridge arches, where every
// bounce mirrors it back into the stone): put it back on the course line, facing along it, a little ahead.
function unstick(race, bot) {
  bot.bounces = (bot.bounces || []).filter((t) => race.t - t < 2);
  bot.bounces.push(race.t);
  if (bot.bounces.length < 4) return;
  bot.bounces = [];
  const P = planeOf(bot.p); const path = race.course.path;
  for (const ahead of [6, 12, 20, 0]) {
    const q = path.pointAt(bot.u + ahead);
    if (ahead && race.hits(q, P.radius)) continue;
    const t = path.tangentAt(bot.u + ahead);
    bot.p.pos.x = q.x; bot.p.pos.y = q.y; bot.p.pos.z = q.z;
    bot.p.yaw = Math.atan2(-t.x, -t.z); bot.p.pitch = 0; bot.p.roll = 0;
    bot.p.push.x = bot.p.push.y = bot.p.push.z = 0;
    bot.p.speed = Math.max(bot.p.speed, P.cruise * 0.7); bot.p.fromStop = false;
    race.events.push({ type: 'unstick', bot });
    return;
  }
}

// Which plane each rival (red, green, purple) flies, per course and skill: the
// Stealth or Fatso where tools/sim-race.mjs showed it beats the Classic for them.
// Which plane each rival flies (rival order = RIVALS colours). sim-race --compare: Stealth is ~9 s faster for rivals
// on the Marais at every skill; on the Seine and the tower the Classic wins; Fatso wins the Canopy Run (it smashes
// through the trees the others have to thread).
export const RIVAL_PLANES = {
  marais: { rookie: ['stealth', 'classic', 'classic'], pro: ['stealth', 'stealth', 'classic'], ace: ['stealth', 'stealth', 'stealth'] },
  canopy: { rookie: ['fatso', 'classic', 'classic'], pro: ['fatso', 'fatso', 'classic'], ace: ['fatso', 'fatso', 'fatso'] },
  seine: { ace: ['stealth', 'fatso', 'classic'] }, // no plane wins the Seine: Hard is one of each
};
export function rivalPlanes(courseId, skillId) {
  return (RIVAL_PLANES[courseId] && RIVAL_PLANES[courseId][skillId]) || ['classic', 'classic', 'classic'];
}

// Advance the race by dt: rivals think, fly, pass rings, crash, respawn; bumps.
// The player's plane is flown by the caller; call trackPlayer() after it moves.
// Races end after 10 minutes: whoever hasn't finished by then is out (DNF).
export const RACE_LIMIT = 600;

export function stepRace(race, dt) {
  if (race.t >= RACE_LIMIT) { race.timeUp = true; return; }
  race.t += dt;
  const { course, cr } = race;
  const total = course.rings.length;
  for (const bot of race.bots) {
    if (bot.status === 'crashed') {
      bot.timer -= dt;
      if (bot.timer <= 0) respawnBot(race, bot);
      continue;
    }
    if (bot.status === 'wait') {
      bot.timer -= dt;
      if (bot.timer <= 0) { bot.status = 'race'; bot.protUntil = race.t + PROTECT_TIME; }
      continue;
    }
    bot.thinkIn -= dt;
    if (bot.thinkIn <= 0) {
      const dtThink = bot.sk.reaction;
      think(race, bot, dtThink);
      bot.thinkIn += dtThink;
    }
    const a = { ...bot.p.pos };
    bot.p.draft = draftSpeed(bot.p, [...race.players, ...race.bots].map((o) => o.status === 'race' && (o.isPlayer ? o.active : true) && o.p));
    stepPlane(bot.p, bot.ctl, dt, race.ceiling);
    const prevRing = bot.ri > 0 ? cr.ringU[bot.ri - 1] : -30;
    track(course, cr, bot, prevRing, cr.ringU[Math.min(bot.ri, total - 1)]);
    if (bot.finish != null) continue; // finished: just cruising round
    const r = course.rings[bot.ri];
    const res = ringCross(r, a, bot.p.pos);
    if (res === 'pass') {
      bot.ri++;
      bot.careful = null;
      if (r.gate) { bot.finish = race.t; race.events.push({ type: 'finish', bot }); continue; }
    } else if (res === 'miss' || bot.u > cr.ringU[bot.ri] + 30) {
      bot.rewinds++;
      respawnBot(race, bot); // missed a ring: rewinding beats turning round
      race.events.push({ type: 'rewind', bot });
      continue;
    }
    if (race.hits(bot.p.pos, planeOf(bot.p).radius, planeOf(bot.p).smash ? SMASH : null)) {
      if (planeOf(bot.p).invincible) {
        bounce(bot.p, a, race.hits);
        race.events.push({ type: 'bounce', bot });
        unstick(race, bot);
      } else botCrash(race, bot);
    }
  }
  resolveBumps(race);
}

export function trackPlayer(race, ringIndex, you = race.you) {
  const { course, cr } = race;
  you.ri = ringIndex;
  const prevRing = ringIndex > 0 ? cr.ringU[ringIndex - 1] : -30;
  track(course, cr, you, prevRing, cr.ringU[Math.min(ringIndex, course.rings.length - 1)]);
  if (ringIndex > 0) you.u = Math.max(you.u, prevRing - 5);
}

// The player went back to a ring (rewind or crash): keep their progress honest.
export function resetPlayerProgress(race, ringIndex, you = race.you) {
  const s = rewindSpot(race, { ri: ringIndex, slot: you.slot });
  you.u = s.u;
  you.lat = s.lat;
}

// Everyone in race order: finishers by time, then by distance along the course.
export function standings(race) {
  return [...race.players, ...race.bots].slice().sort((a, b) => {
    if (a.finish != null || b.finish != null) {
      if (a.finish == null) return 1;
      if (b.finish == null) return -1;
      return a.finish - b.finish;
    }
    return b.u - a.u;
  });
}
