// Free Flight bots (main menu "Bots: On"): about 50 planes flying round Paris like people do.
// They pick somewhere to go (a landmark, a boulevard, the river), fly there, pick the next; some
// land on the Champ de Mars strip and take off again. Personalities:
//   sightseer (20) any plane, unhurried, low over the sights, lands now and then
//   speedster (12) Classic or Stealth, fast, boosts on the straights
//   showoff    (6) Stealth, loops and rolls
//   bully      (6) Fatso: chases you and rams
//   hunter     (6) Classic or Stealth, fast and high, boosts a lot, tries to hit you
// Attacks: hunters and bullies go for you whenever you're within 800 m; the others only within
// 200 m and in front of them (they give up past 400 m). Nobody attacks within 800 m of the strip.
// Collisions: head-on, the bot crashes and you get a bump. Otherwise the plane whose nose hits the
// other survives (bumped) and the one hit crashes; bot against bot the same. A Fatso (yours or a
// bully) only crashes when the one hitting it is boosting or flat out; otherwise it bounces.
// Crashed bots come back ~5 s later, taking off from the strip (one at a time). Bots stay off the
// strip while you're on the ground, and while LAND is on; bots you take down while LAND is on stay
// down until LAND is off, you land, or 5 minutes pass.
// No Three.js in here (tools can run it in Node). Distances in the comments are real metres.
import { PLANES, stepPlane, bounce, wrapAngle, MAX_BANK, MAX_PITCH } from './race.js';
import { toGame } from './paris-courses.js';
import { STRIP_FROM, STRIP_TO } from './runway.js';
import { seededRandom } from './world.js';

export const BOT_COUNT = 50;
const DEG = Math.PI / 180;
const THROTTLE_TOP = 1.9;
export const YOUR_REACH = 10; // m: how close your nose has to get to a bot to hit it (normal plane-to-plane is ~7 m) // as the player's Free Flight throttle: top cruise = 1.9x the plane's cruise

export const PERSONALITIES = {
  sightseer: { label: 'Sightseer', n: 20, planes: ['classic', 'classic', 'classic', 'stealth', 'fatso'], speed: [1.0, 1.25], agl: [35, 90], boost: 0.02, land: 0.18, attack: 'near' },
  speedster: { label: 'Speedster', n: 12, planes: ['classic', 'stealth'], speed: [1.6, 1.9], agl: [60, 140], boost: 0.35, land: 0.05, attack: 'near' },
  showoff: { label: 'Show-off', n: 6, planes: ['stealth'], speed: [1.2, 1.45], agl: [70, 130], boost: 0.1, land: 0.04, attack: 'near', tricks: true },
  bully: { label: 'Bully', n: 6, planes: ['fatso'], speed: [1.3, 1.6], agl: [50, 110], boost: 0.15, land: 0.03, attack: 'always' },
  hunter: { label: 'Hunter', n: 6, planes: ['classic', 'stealth'], speed: [1.75, 1.9], agl: [150, 260], boost: 0.5, land: 0.02, attack: 'always' },
};
export const PERSONALITY_ORDER = ['sightseer', 'speedster', 'showoff', 'bully', 'hunter'];

// Liveries: never the player's orange/blue or the race rivals' red/green/purple.
export const LIVERIES = [
  [0xf2c230, 0x222428], [0xf1f1ec, 0x3a3d42], [0x222428, 0xf2c230], [0xb9bec4, 0x222428], [0xe86aa8, 0xf1f1ec],
  [0x8a5a3b, 0xe8dcb5], [0xe8dcb5, 0x8a5a3b], [0xd6a640, 0x222428], [0x3a3d42, 0xe86aa8], [0xd8c08a, 0x3a3d42],
  [0xf1f1ec, 0xd6a640], [0x5b4636, 0xf2c230], [0xc9c9c2, 0x8a5a3b], [0xfff3c4, 0x3a3d42], [0x2c2a29, 0xd8c08a],
];

// Where people fly to: [lon, lat, how low (multiplies the personality's height)].
const SIGHTS = [
  [2.29448, 48.85826, 1.6], [2.29504, 48.87378, 1], [2.34991, 48.85297, 0.9], [2.34302, 48.88677, 1.3], [2.33585, 48.86101, 0.8],
  [2.32198, 48.84211, 2.4], [2.31254, 48.85503, 1], [2.34610, 48.84620, 1], [2.33172, 48.87202, 1], [2.31238, 48.86616, 1],
  [2.35244, 48.86053, 1], [2.31354, 48.86365, 0.6], [2.32136, 48.86560, 0.8], [2.37010, 48.85320, 1], [2.29200, 48.86200, 1],
];
const BOULEVARDS = [ // a point on each, flown low along the street
  [2.30750, 48.86980, 0.7], [2.33000, 48.87350, 0.8], [2.33300, 48.85300, 0.8], [2.35000, 48.86400, 0.8], [2.34200, 48.84800, 0.8],
  [2.37800, 48.85900, 0.8], [2.32500, 48.83800, 0.8], [2.36500, 48.86800, 0.8], [2.30000, 48.84500, 0.8], [2.35800, 48.87800, 0.8],
];
const RIVER = [ // the Seine, low over the water
  [2.27800, 48.85000, 0.5], [2.28700, 48.85600, 0.5], [2.29600, 48.86200, 0.5], [2.30600, 48.86400, 0.5], [2.31500, 48.86380, 0.5],
  [2.32500, 48.86120, 0.5], [2.33600, 48.85800, 0.5], [2.34400, 48.85700, 0.5], [2.35400, 48.85150, 0.5], [2.36400, 48.84650, 0.5], [2.37400, 48.84000, 0.5],
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createFreeBots({ hits, ceiling, runway, meta, terrainAt, seed = Date.now() }) {
  const rand = seededRandom(seed | 0);
  const S = meta.scale; // game m per real m
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const toXZ = ([lon, lat, k]) => { const [x, z] = toGame(meta, lon, lat); return { x, z, k }; };
  const places = { sights: SIGHTS.map(toXZ), streets: BOULEVARDS.map(toXZ), river: RIVER.map(toXZ) };
  const all = [...places.sights, ...places.streets, ...places.river];
  const stripMid = runway.at((STRIP_FROM + STRIP_TO) / 2);
  const towardTower = Math.atan2(runway.ux, runway.uz); // yaw facing the tower along the strip
  const fb = {
    bots: [], events: [], t: 0, takedowns: 0, threat: null, queue: [], lastTakeoff: -99, stripUser: null,
    near: 1500 * S, // beyond this from you a bot is simplified: no collisions
    hits, ceiling, runway, terrainAt, rand, S, places, all, stripMid, towardTower,
  };
  let n = 0;
  for (const kind of PERSONALITY_ORDER) {
    const K = PERSONALITIES[kind];
    for (let i = 0; i < K.n; i++) {
      const planeId = pick(K.planes);
      const [body, wing] = LIVERIES[n % LIVERIES.length];
      const bot = {
        id: n++, kind, K, planeId, body, wing,
        speedMul: K.speed[0] + rand() * (K.speed[1] - K.speed[0]),
        p: newPlane(PLANES[planeId]),
        mode: 'fly', target: null, timer: 0, lock: false, near: false, feel: 0, avoid: null, trick: null, trickIn: 4 + rand() * 10,
        held: 0, crashedAt: 0, by: null,
      };
      // start in the air somewhere over the city, well away from the strip
      for (let k = 0; k < 30; k++) {
        const q = pick(all); const x = q.x + (rand() - 0.5) * 1400; const z = q.z + (rand() - 0.5) * 1400;
        if (Math.hypot(x - stripMid.x, z - stripMid.z) < 900 * S) continue;
        const y = terrainAt(x, z) + K.agl[0] + rand() * (K.agl[1] - K.agl[0]);
        if (hits({ x, y, z }, 6)) continue;
        bot.p.pos.x = x; bot.p.pos.y = Math.min(y, ceiling - 10); bot.p.pos.z = z; break;
      }
      bot.p.yaw = rand() * 2 * Math.PI;
      bot.p.speed = bot.p.plane.cruise * bot.speedMul;
      newDestination(fb, bot);
      fb.bots.push(bot);
    }
  }
  return fb;
}

function newPlane(plane) {
  return {
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, push: { x: 0, y: 0, z: 0 },
    yaw: 0, pitch: 0, roll: 0, speed: plane.cruise, boost: 1, boostLocked: false, boosting: false, plane,
  };
}

// Choose where to go next (or to land, now and then).
function newDestination(fb, bot) {
  const { rand } = fb;
  const p = bot.p; const fromStrip = Math.hypot(p.pos.x - fb.stripMid.x, p.pos.z - fb.stripMid.z);
  if (fromStrip < 3000 * fb.S && rand() < bot.K.land * 1.5 && !fb.youOnGround && !fb.landGuide
      && fb.bots.filter((b) => b.mode === 'approach' || b.mode === 'final').length < 2) {
    bot.mode = 'approach'; bot.leg = 0; fb.events.push({ type: 'approach', bot }); return;
  }
  const r = rand();
  const list = r < 0.5 ? fb.places.sights : (r < 0.78 ? fb.places.streets : fb.places.river);
  const q = list[Math.floor(rand() * list.length)];
  const jitter = list === fb.places.sights ? 120 : 60;
  const x = q.x + (rand() - 0.5) * jitter; const z = q.z + (rand() - 0.5) * jitter;
  const agl = (bot.K.agl[0] + rand() * (bot.K.agl[1] - bot.K.agl[0])) * (bot.kind === 'hunter' ? 1 : q.k);
  bot.target = { x, z, agl: Math.max(30, agl) };
  bot.mode = 'fly';
  bot.cruiseMul = bot.speedMul * (0.92 + rand() * 0.12);
}

// Can a bot use the strip now? Not while you're on the ground, nor while another bot is on it.
function stripFree(fb) {
  if (fb.youOnGround) return false;
  return !fb.bots.some((b) => b.mode === 'rollout' || b.mode === 'parked' || b.mode === 'takeoff');
}

const forward = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
function nose(p) { // unit direction of travel
  const cp = Math.cos(p.pitch);
  return { x: -Math.sin(p.yaw) * cp, y: Math.sin(p.pitch), z: -Math.cos(p.yaw) * cp };
}

// Steer a bot at a point: bank towards it, climb or dive to its height; feelers keep it off
// buildings and the ground (near you only).
function steer(fb, bot, tx, ty, tz, dt) {
  const p = bot.p; const P = p.plane;
  let desired = Math.atan2(-(tx - p.pos.x), -(tz - p.pos.z));
  let wantY = ty;
  const g = fb.terrainAt(p.pos.x, p.pos.z);
  const look = clamp(p.speed * 1.8, 50, 170);
  const f = forward(p.yaw);
  const gAhead = fb.terrainAt(p.pos.x + f.x * look, p.pos.z + f.z * look);
  const floor = Math.max(g, gAhead) + (bot.lock ? 12 : 25);
  if (bot.near) {
    bot.feel -= dt;
    if (bot.feel <= 0) { // feel ahead a few times a second
      bot.feel = 0.12 + fb.rand() * 0.06;
      const R = P.radius + 5;
      const at = (yaw, d, dy = 0) => { const q = forward(yaw); return fb.hits({ x: p.pos.x + q.x * d, y: p.pos.y + dy, z: p.pos.z + q.z * d }, R); };
      if (at(p.yaw, look) || at(p.yaw, look * 0.5) || at(p.yaw, look * 0.25) || at(p.yaw - p.roll * 0.5, look * 0.6)) {
        const l = at(p.yaw + 40 * DEG, look * 0.8); const r = at(p.yaw - 40 * DEG, look * 0.8); const up = at(p.yaw, look * 0.7, 45);
        bot.avoid = { t: 1.2, yaw: !l && (r || fb.rand() < 0.5) ? p.yaw + 70 * DEG : (!r ? p.yaw - 70 * DEG : p.yaw), climb: 1, hard: (l && r) || up };
      }
    }
  }
  if (bot.avoid) {
    bot.avoid.t -= dt;
    desired = bot.avoid.yaw;
    wantY = Math.max(wantY, p.pos.y + (bot.avoid.climb || bot.avoid.hard ? 60 : 0));
    if (bot.avoid.t <= 0) bot.avoid = null;
  }
  wantY = clamp(Math.max(wantY, floor), floor, fb.ceiling - 6);
  const diff = wrapAngle(desired - p.yaw);
  return {
    roll: clamp(-diff * 2.2, -1, 1) * MAX_BANK * DEG,
    pitch: clamp((wantY - p.pos.y) * 0.035, -0.55, 1) * MAX_PITCH * DEG,
    assisted: Math.abs(diff) < 0.05,
  };
}

// Advance the bots by dt. you: { pos, vel, yaw, pitch, speed, plane, boosting, top, ground, alive, landGuide, landed }.
// Events in fb.events: { type: 'crash', bot, pos, vel, byYou }, { type: 'youCrash', bot }, { type: 'youBump', bot, push },
// { type: 'lock', bot } (a hunter or bully started chasing you), { type: 'bounce', bot }, { type: 'takeoff', bot }.
// Split screen: `more` = the other players (same shape). Each bot deals with the nearest player
// (attacks, distance); "near" = near any player; the strip is closed while any player is on the ground.
export function stepFreeBots(fb, dt, you, more = []) {
  fb.t += dt;
  const players = [you, ...more];
  fb.youOnGround = players.some((y) => !!y.ground);
  fb.landGuide = players.some((y) => !!y.landGuide);
  const S = fb.S;
  const nearStrip = players.map((y) => Math.hypot(y.pos.x - fb.stripMid.x, y.pos.z - fb.stripMid.z) < 800 * S + (STRIP_TO - STRIP_FROM) / 2);
  const threats = players.map(() => null); const threatDs = players.map(() => Infinity);
  let threat = null; let threatD = Infinity;
  const allLanded = players.some((y) => y.landed);

  for (const bot of fb.bots) {
    const p = bot.p;
    let k = 0; let best = Infinity;
    players.forEach((y, i) => { const d = Math.hypot(y.pos.x - p.pos.x, y.pos.y - p.pos.y, y.pos.z - p.pos.z) + (y.alive ? 0 : 1e6); if (d < best) { best = d; k = i; } });
    you = players[k];
    const youNearStrip = nearStrip[k];
    const dx = you.pos.x - p.pos.x; const dy = you.pos.y - p.pos.y; const dz = you.pos.z - p.pos.z;
    const dYou = Math.hypot(dx, dy, dz);
    const wasNear = bot.near;
    bot.near = players.some((y) => Math.hypot(y.pos.x - p.pos.x, y.pos.y - p.pos.y, y.pos.z - p.pos.z) < fb.near);
    if (bot.near && !wasNear && airborne(bot)) { // coming into range: never inside something
      for (let k = 0; k < 40 && fb.hits(p.pos, p.plane.radius + 2); k++) p.pos.y += 5;
    }

    if (bot.mode === 'crashed') {
      if (fb.t - bot.crashedAt >= 5) {
        if (bot.held && !(fb.landGuide === false || allLanded || fb.t - bot.crashedAt > 300)) continue; // taken down on your way to land
        bot.held = 0; bot.mode = 'queued'; fb.queue.push(bot);
      }
      continue;
    }
    if (bot.mode === 'queued') continue;

    // Attacking you
    const prevLock = bot.lock;
    if (!you.alive || youNearStrip || !airborne(bot) || you.ground) bot.lock = false;
    else if (bot.K.attack === 'always') {
      if (dYou < 800 * S) bot.lock = true; else if (dYou > 1100 * S) bot.lock = false;
    } else {
      const f = nose(p); const inFront = (f.x * dx + f.y * dy + f.z * dz) / (dYou || 1) > 0.5;
      if (dYou < 200 * S && inFront) bot.lock = true; else if (dYou > 400 * S) bot.lock = false;
    }
    if (bot.lock && !prevLock && bot.K.attack === 'always') fb.events.push({ type: 'lock', bot });
    if (bot.lock && bot.K.attack === 'always' && dYou < threatDs[k]) { threats[k] = bot; threatDs[k] = dYou; }
    if (bot.lock && bot.K.attack === 'always' && k === 0 && dYou < threatD) { threat = bot; threatD = dYou; }
    if (bot.lock && bot.lockOn !== k) bot.passing = false;
    bot.lockOn = bot.lock ? k : -1;
    if (bot.lock && (bot.mode === 'approach' || bot.mode === 'final')) bot.mode = 'fly';

    const P = p.plane;
    let c; let cruise = P.cruise * (bot.cruiseMul || bot.speedMul); let boost = false;
    const topCruise = P.cruise * THROTTLE_TOP;
    if (bot.trick) { stepBotTrick(fb, bot, dt); }
    else if (bot.lock && fb.t < (bot.peel || 0)) { // just made a pass: carry on and come round again
      c = steer(fb, bot, p.pos.x + forward(p.yaw).x * 200, Math.max(p.pos.y, you.pos.y + 20), p.pos.z + forward(p.yaw).z * 200, dt);
    } else if (bot.lock) {
      const lead = clamp(dYou / Math.max(20, p.speed), 0, 1.6);
      const miss = bot.kind === 'hunter' ? 7 : 11; // m: how far off their aim wanders
      const w = fb.t * 0.7 + bot.id;
      c = steer(fb, bot, you.pos.x + you.vel.x * lead + Math.sin(w) * miss, you.pos.y + you.vel.y * lead + Math.sin(w * 1.3) * miss * 0.6, you.pos.z + you.vel.z * lead + Math.cos(w * 0.9) * miss, dt);
      if (dYou < 30) bot.passing = true;
      else if (bot.passing && dYou > 45) { bot.passing = false; bot.peel = fb.t + 4 + fb.rand() * 4; }
      cruise = Math.min(topCruise, P.cruise * Math.max(bot.speedMul, 1.5));
      boost = bot.kind === 'hunter' ? dYou > 60 : (bot.kind === 'bully' ? dYou < 300 * S : dYou < 120 * S);
    } else if (bot.mode === 'fly') {
      const T = bot.target;
      const d = Math.hypot(T.x - p.pos.x, T.z - p.pos.z);
      if (d < Math.max(90, p.speed * 2)) newDestination(fb, bot); // there (fast planes can't turn tight enough to hit a small circle)
      const agl = d > 450 ? Math.max(T.agl, 85) : T.agl; // over the roofs between places, down near the place
      c = steer(fb, bot, T.x, fb.terrainAt(p.pos.x, p.pos.z) * 0.5 + fb.terrainAt(T.x, T.z) * 0.5 + agl, T.z, dt);
      boost = d > 600 && fb.rand() < bot.K.boost * dt * 3 ? true : (p.boosting && p.boost > 0.25 && d > 300);
      if (bot.K.tricks && bot.near && !bot.avoid) {
        bot.trickIn -= dt;
        if (bot.trickIn <= 0) { bot.trickIn = 6 + fb.rand() * 10; startBotTrick(fb, bot); }
      }
    } else if (bot.mode === 'climb') { // after takeoff: up and away to one side of the tower
      const G = bot.gate;
      c = steer(fb, bot, G.x, fb.terrainAt(G.x, G.z) + 90, G.z, dt);
      c.pitch = Math.max(c.pitch, 10 * DEG);
      cruise = P.cruise * Math.max(1, bot.speedMul * 0.9);
      if (Math.hypot(G.x - p.pos.x, G.z - p.pos.z) < 120) newDestination(fb, bot);
    } else if (bot.mode === 'approach' || bot.mode === 'final') {
      if (fb.youOnGround || fb.landGuide) { newDestination(fb, bot); if (bot.mode !== 'fly') bot.mode = 'fly'; }
      else { if (!stripFree(fb) && bot.mode === 'approach') bot.leg = 0; c = stepApproach(fb, bot, dt); } // strip busy: hold at the first gate
      cruise = P.cruise;
    }
    if (bot.mode === 'rollout' || bot.mode === 'parked' || bot.mode === 'takeoff') { stepGroundBot(fb, bot, dt, you); continue; }
    if (!c && !bot.trick) c = steer(fb, bot, p.pos.x + forward(p.yaw).x * 100, p.pos.y, p.pos.z + forward(p.yaw).z * 100, dt);

    if (!bot.trick) {
      const prev = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
      stepPlane(p, { ...c, boost, cruise, boostSpeed: cruise * (P.boost / P.cruise) }, dt, fb.ceiling);
      bot.top = p.boosting || cruise >= topCruise * 0.97;
      if (bot.mode === 'final' && p.pos.y <= fb.terrainAt(p.pos.x, p.pos.z) + gearY(P) + 0.6) { touchDown(fb, bot); continue; }
      if (bot.near && bot.mode !== 'final' && fb.hits(p.pos, P.radius, P.smash ? SMASH : null)) {
        if (P.invincible) {
          const how = bounce(p, prev, fb.hits);
          if (how !== 'ground') bot.avoid = { t: 1.6, yaw: p.yaw + (fb.rand() < 0.5 ? -1 : 1) * 110 * DEG, climb: 1 };
          fb.events.push({ type: 'bounce', bot });
        } else crashBot(fb, bot, false);
      }
    }
  }
  fb.threat = threat;     // after player 1
  fb.threats = threats;   // after each player
  you = players[0];

  collide(fb, players);
  runQueue(fb, you);
}

const SMASH = { smash: true };
const gearY = (P) => 1.6 * (P.radius / 3.2) + 0.25;
const airborne = (bot) => bot.mode === 'fly' || bot.mode === 'climb' || bot.mode === 'approach' || bot.mode === 'final';
export const botVisible = (bot) => bot.mode !== 'crashed' && bot.mode !== 'queued';

function crashBot(fb, bot, byYou, who = 0) {
  const p = bot.p;
  fb.events.push({ type: 'crash', bot, pos: { ...p.pos }, vel: { ...p.vel }, byYou, who });
  if (byYou) { fb.takedowns++; fb.takedownsBy = fb.takedownsBy || [0, 0]; fb.takedownsBy[who] = (fb.takedownsBy[who] || 0) + 1; }
  bot.mode = 'crashed'; bot.crashedAt = fb.t; bot.lock = false; bot.trick = null; bot.avoid = null;
  bot.held = byYou && fb.landGuide ? 1 : 0;
}

// Landing: over the Champ de Mars from the Ecole Militaire side, down onto the strip facing the tower.
function stepApproach(fb, bot, dt) {
  const p = bot.p; const rw = fb.runway;
  const q = rw.local(p.pos.x, p.pos.z);
  const TD = STRIP_TO - 60; // touchdown point (s)
  if (bot.mode === 'approach') {
    const gates = [{ s: 1900, agl: 70 }, { s: 1450, agl: 45 }];
    const G = gates[bot.leg]; const at = rw.at(G.s, 0);
    // past the first gate one at a time, and only onto a free strip
    const ahead = fb.bots.some((b) => b !== bot && (b.mode === 'final' || (b.mode === 'approach' && b.leg > 0)));
    if (Math.hypot(at.x - p.pos.x, at.z - p.pos.z) < 90 && (bot.leg > 0 || (stripFree(fb) && !ahead))) { bot.leg++; if (bot.leg >= gates.length) bot.mode = 'final'; }
    return steer(fb, bot, at.x, fb.terrainAt(at.x, at.z) + G.agl, at.z, dt);
  }
  // final: follow the centre line (aim a little ahead on it) and glide down to the touchdown point
  const aim = rw.at(Math.min(q.s, TD + 400) - 140, 0);
  const g = fb.terrainAt(p.pos.x, p.pos.z);
  const f = clamp((q.s - TD) / (1450 - TD), 0, 1);
  const wantY = g + gearY(p.plane) + 45 * f - 1;
  const desired = Math.atan2(-(aim.x - p.pos.x), -(aim.z - p.pos.z));
  const diff = wrapAngle(desired - p.yaw);
  if (q.s < STRIP_FROM + 200 || Math.abs(q.d) > 80) { bot.mode = 'fly'; newDestination(fb, bot); fb.events.push({ type: 'goaround', bot }); } // missed it: go round
  return { roll: clamp(-diff * 2.5, -0.5, 0.5) * MAX_BANK * DEG, pitch: clamp((wantY - p.pos.y) * 0.06, -0.3, 0.3) * MAX_PITCH * DEG, assisted: Math.abs(diff) < 0.05 };
}

function touchDown(fb, bot) {
  const p = bot.p;
  bot.mode = 'rollout';
  fb.events.push({ type: 'land', bot });
  p.pitch = 0; p.roll = 0; p.boosting = false;
  p.pos.y = fb.terrainAt(p.pos.x, p.pos.z) + gearY(p.plane);
}

// On the strip: braking after touchdown, parked a while, then the takeoff roll.
function stepGroundBot(fb, bot, dt, you) {
  const p = bot.p; const P = p.plane;
  if (bot.mode === 'rollout') {
    p.speed = Math.max(0, p.speed - 12 * dt);
    if (p.speed === 0) { bot.mode = 'parked'; bot.timer = 6 + fb.rand() * 10; }
  } else if (bot.mode === 'parked') {
    bot.timer -= dt;
    if ((bot.timer <= 0 || fb.landGuide) && !fb.queue.includes(bot)) fb.queue.push(bot);
  } else if (bot.mode === 'takeoff') {
    p.speed = Math.min(P.boost, p.speed + 9 * ((P.startAccel || P.accel) / 1.2) * dt);
    if (p.speed >= P.cruise * 0.9) {
      bot.mode = 'climb';
      p.pitch = 8 * DEG;
      const side = fb.rand() < 0.5 ? -1 : 1;
      bot.gate = fb.runway.at(STRIP_FROM - 60, side * 520);
      return;
    }
  }
  p.yaw = fb.towardTower; p.pitch = 0; p.roll = 0;
  const f = forward(p.yaw);
  p.vel.x = f.x * p.speed; p.vel.y = 0; p.vel.z = f.z * p.speed;
  p.pos.x += p.vel.x * dt; p.pos.z += p.vel.z * dt;
  p.pos.y = fb.terrainAt(p.pos.x, p.pos.z) + gearY(P);
}

// Takeoffs, one at a time: crashed bots come back from the strip, parked ones leave.
// Usually well spaced; down to 5 s apart when several are waiting.
function runQueue(fb, you) {
  if (!fb.queue.length) return;
  if (fb.youOnGround) return;
  const head = fb.queue.find((b) => b.mode === 'parked') || fb.queue[0]; // a plane parked on the strip leaves first
  const parkedHead = head.mode === 'parked';
  if (fb.landGuide && !parkedHead) return; // LAND on: no takeoffs onto your strip (parked bots still clear off)
  // landing planes go first (on final or past the first gate)
  if (fb.bots.some((b) => b !== head && (b.mode === 'rollout' || b.mode === 'takeoff' || b.mode === 'final' || (b.mode === 'approach' && b.leg > 0) || (b.mode === 'parked' && !parkedHead)))) return;
  const spacing = fb.queue.length >= 3 ? 5 : 14;
  if (fb.t - fb.lastTakeoff < spacing) return;
  fb.queue.splice(fb.queue.indexOf(head), 1);
  fb.lastTakeoff = fb.t;
  const p = head.p;
  if (!parkedHead) { // a fresh plane at the Ecole Militaire end
    const s = fb.runway.at(STRIP_TO - 30, 0);
    p.pos.x = s.x; p.pos.z = s.z; p.pos.y = fb.terrainAt(s.x, s.z) + gearY(p.plane);
    p.speed = 0; p.boost = 1; p.boostLocked = false; p.push.x = p.push.y = p.push.z = 0;
    p.yaw = fb.towardTower; p.pitch = 0; p.roll = 0;
  }
  head.mode = 'takeoff';
  fb.events.push({ type: 'takeoff', bot: head });
}

// Show-offs: a tight loop or a roll now and then (high enough, nothing close).
function startBotTrick(fb, bot) {
  const p = bot.p;
  if (p.pos.y - fb.terrainAt(p.pos.x, p.pos.z) < 60) return;
  const loop = fb.rand() < 0.5;
  if (loop && fb.hits({ x: p.pos.x, y: p.pos.y + 24, z: p.pos.z }, 16)) return;
  bot.trick = { loop, t: 0, dur: loop ? (2 * Math.PI * 12) / Math.max(p.speed, 20) : 1, dir: fb.rand() < 0.5 ? -1 : 1, pitch0: p.pitch, roll0: p.roll };
}
function stepBotTrick(fb, bot, dt) {
  const p = bot.p; const k = bot.trick;
  k.t = Math.min(k.t + dt, k.dur);
  const u = k.t / k.dur;
  if (k.loop) p.pitch = k.pitch0 + 2 * Math.PI * u;
  else p.roll = k.roll0 + 2 * Math.PI * (u - Math.sin(2 * Math.PI * u) / (2 * Math.PI)) * k.dir;
  const n = nose(p);
  p.vel.x = n.x * p.speed; p.vel.y = n.y * p.speed; p.vel.z = n.z * p.speed;
  p.pos.x += p.vel.x * dt; p.pos.y += p.vel.y * dt; p.pos.z += p.vel.z * dt;
  if (k.t >= k.dur) { p.pitch = k.pitch0; p.roll = k.roll0; bot.trick = null; }
}

// Plane against plane (near you only). See the header for who crashes.
function collide(fb, players) {
  const list = fb.bots.filter((b) => b.near && b.mode !== 'crashed' && b.mode !== 'queued');
  const ents = list.map((b) => ({ bot: b, p: b.p, plane: b.p.plane, top: b.top, ground: !airborne(b) }));
  // players: `you` is 1, 2... (which player); in split screen the players can hit each other too
  players.forEach((y, i) => { if (y.alive) ents.push({ you: i + 1, p: y, plane: y.plane, top: y.top || y.boosting, ground: !!y.ground }); });
  fb.pairCool = fb.pairCool || new Map();
  for (let i = 0; i < ents.length; i++) {
    for (let j = i + 1; j < ents.length; j++) {
      const A = ents[i]; const B = ents[j];
      if (A.ground && B.ground) continue;
      const dx = B.p.pos.x - A.p.pos.x; const dy = B.p.pos.y - A.p.pos.y; const dz = B.p.pos.z - A.p.pos.z;
      const reach = (A.plane.radius + B.plane.radius) * 1.15;
      // your hits are forgiving: your nose counts from YOUR_REACH away (bots hitting you still need the normal reach)
      const far = A.you || B.you ? Math.max(reach, YOUR_REACH) : reach;
      if (Math.abs(dx) > far || Math.abs(dz) > far || Math.abs(dy) > far) continue;
      const d = Math.hypot(dx, dy, dz);
      if (d > far) continue;
      const key = `${A.you ? 'y' + A.you : A.bot.id}-${B.you ? 'y' + B.you : B.bot.id}`;
      if ((fb.pairCool.get(key) || 0) > fb.t) continue;
      const ux = dx / (d || 1); const uy = dy / (d || 1); const uz = dz / (d || 1);
      const fA = nose(A.p); const fB = nose(B.p);
      const nA = fA.x * ux + fA.y * uy + fA.z * uz;    // A's nose towards B
      const nB = -(fB.x * ux + fB.y * uy + fB.z * uz); // B's nose towards A
      const headOn = nA > 0.5 && nB > 0.5 && fA.x * fB.x + fA.y * fB.y + fA.z * fB.z < -0.3;
      if (d > reach) { // only in your forgiving reach: counts if it's head-on or your nose is the one hitting
        const youNose = A.you ? nA : nB; const botNose = A.you ? nB : nA;
        if (!headOn && !(youNose > 0.5 && youNose >= botNose)) continue;
      }
      fb.pairCool.set(key, fb.t + 1);
      const canCrash = (victim, hitter) => !victim.plane.invincible || hitter.top;
      const bump = (E, sx, sy, sz) => {
        const k = 9;
        if (E.you) fb.events.push({ type: 'youBump', who: E.you - 1, bot: (E === A ? B : A).bot, push: { x: sx * k, y: sy * k + 2, z: sz * k } });
        else { E.p.push.x += sx * k; E.p.push.y += sy * k + 2; E.p.push.z += sz * k; E.p.speed *= 0.85; }
      };
      const crash = (V, H) => {
        if (V.you) fb.events.push({ type: 'youCrash', who: V.you - 1, bot: H.bot, by: H.you ? H.you - 1 : -1 });
        else crashBot(fb, V.bot, !!H.you, H.you ? H.you - 1 : -1);
      };
      if (headOn) {
        for (const [V, H, s] of [[A, B, -1], [B, A, 1]]) {
          if (V.you) bump(V, ux * s, uy * s, uz * s); // head-on: you're only bumped
          else if (canCrash(V, H)) crash(V, H);
          else bump(V, ux * s, uy * s, uz * s);
        }
        continue;
      }
      const [H, V, s] = nA >= nB ? [A, B, 1] : [B, A, -1]; // H's nose hit V
      if (canCrash(V, H)) crash(V, H); else bump(V, ux * s, uy * s, uz * s);
      bump(H, -ux * s, -uy * s, -uz * s);
    }
  }
}
