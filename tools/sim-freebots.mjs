// Free Flight bots without the screen: a stand-in player circles the city while the bots fly.
// Usage: node tools/sim-freebots.mjs [minutes = 5] [--still]  (--still: the player sits on the strip)
// Prints what the bots did (crashes into the city by personality, landings, takeoffs, attacks) and the cost.
import { readFileSync } from 'node:fs';
import { PLANES, MAX_PLANE_RADIUS, PLANE_RADIUS } from '../public/race.js';
import { loadParis, makeParisHitTest, terrainAt } from '../public/paris.js';
import { makeRunway } from '../public/runway.js';
import { toGame } from '../public/paris-courses.js';
import { createFreeBots, stepFreeBots } from '../public/freebots.js';

const paris = await loadParis(async (n) => { const b = readFileSync(new URL(`../public/paris/${n}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); });
const hits = makeParisHitTest(paris, PLANE_RADIUS, MAX_PLANE_RADIUS);
const g = (x, z) => terrainAt(paris.terrain, x, z);
const runway = makeRunway(paris.meta, g);
const minutes = Number(process.argv[2] || 5);
const still = process.argv.includes('--still');
const fb = createFreeBots({ hits, ceiling: paris.meta.ceiling, runway, meta: paris.meta, terrainAt: g, seed: 7 });
const [cx, cz] = toGame(paris.meta, 2.3300, 48.8600);
const you = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0, speed: 60, plane: PLANES.classic, boosting: false, top: false, ground: still ? 'landed' : null, alive: true, landGuide: false, landed: false };
const tally = {}; const add = (k) => { tally[k] = (tally[k] || 0) + 1; };
const dt = 1 / 30; let ms = 0; let steps = 0;
for (let t = 0; t < minutes * 60; t += dt) {
  if (still) { const s = runway.at(900); you.pos.x = s.x; you.pos.z = s.z; you.pos.y = g(s.x, s.z) + 2; you.vel.x = you.vel.z = 0; }
  else { // a big slow circle over the middle of Paris, 80 m up
    const a = t * 0.02; you.pos.x = cx + Math.cos(a) * 2600; you.pos.z = cz + Math.sin(a) * 2600; you.pos.y = g(you.pos.x, you.pos.z) + 160;
    you.vel.x = -Math.sin(a) * 52; you.vel.z = Math.cos(a) * 52; you.yaw = Math.atan2(-you.vel.x, -you.vel.z);
  }
  const t0 = performance.now(); stepFreeBots(fb, dt, you); ms += performance.now() - t0; steps++;
  for (const e of fb.events) {
    if (e.type === 'crash') add(`crash ${e.byYou ? 'by you' : e.bot.kind}${e.byYou ? '' : ''}`);
    else if (e.type === 'youCrash') add(`you crashed by ${e.bot.kind}`);
    else add(e.type + (e.bot ? ' ' + e.bot.kind : ''));
  }
  fb.events.length = 0;
}
const modes = {}; fb.bots.forEach((b) => { modes[b.mode] = (modes[b.mode] || 0) + 1; });
console.log(Object.entries(tally).sort().map(([k, v]) => `${k}: ${v}`).join('\n'));
console.log('modes now:', JSON.stringify(modes), ' takedowns', fb.takedowns);
console.log(`step ${(ms / steps).toFixed(3)} ms avg`);
