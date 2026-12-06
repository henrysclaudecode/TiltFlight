// Plan a flyable line through a list of waypoints, threading between trees and buildings:
// one heading-aware A* over (position, heading, height level, next waypoint). Turns are no tighter
// than about 70 m radius, and the line keeps ROOM clear (trees need ROOM * 0.6, as in the hit test).
// Flying low is cheaper (HIGH = extra cost per m above LOW per step), so it threads the trees
// rather than hopping over them.
// Usage: HIGH=1 node tools/plan-route.mjs '[[lon, lat, agl], ...]' [room = 7] [low = 13]
// Prints course points ([lon, lat, agl]) for paris-courses.js; then run course-check.
// The Canopy Run: HIGH=1 node tools/plan-route.mjs '[[2.28960,48.86144,36],[2.29210,48.85985,25],[2.29448,48.85826,30],
//   [2.29720,48.85745,13],[2.29930,48.85700,13],[2.30692,48.85409,16],[2.30954,48.85395,20],[2.31220,48.85398,20]]' 13
import { readFileSync } from 'node:fs';
import { loadParis, makeParisHitTest, terrainAt } from '../public/paris.js';
import { toGame, toLonLat } from '../public/paris-courses.js';

const paris = await loadParis(async (n) => { const b = readFileSync(new URL(`../public/paris/${n}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); });
const hits = makeParisHitTest(paris, 3.2, 8);
const g = (x, z) => terrainAt(paris.terrain, x, z);
const wps = JSON.parse(process.argv[2]).map(([lon, lat, agl]) => { const [x, z] = toGame(paris.meta, lon, lat); return { x, z, agl }; });
const ROOM = Number(process.argv[3] || 7);
const LOW = Number(process.argv[4] || 13);
const HIGH = Number(process.env.HIGH || 1);
const LEVELS = [10, 13, 16, 20, 25, 30, 36, 42];
const H = 32; const L = 14; const CELL = 6; const REACH = 20; const W = 1.5;
const dirs = [...Array(H)].map((_, h) => ({ x: Math.sin((h / H) * 2 * Math.PI), z: -Math.cos((h / H) * 2 * Math.PI) }));
const lv = (agl) => LEVELS.reduce((b, v, i) => (Math.abs(v - agl) < Math.abs(LEVELS[b] - agl) ? i : b), 0);
const rest = wps.map((_, i) => { let s = 0; for (let j = i; j + 1 < wps.length; j++) s += Math.hypot(wps[j + 1].x - wps[j].x, wps[j + 1].z - wps[j].z); return s; });
const hEst = (x, z, w) => Math.hypot(wps[w].x - x, wps[w].z - z) + rest[w];
const clear = (ax, az, aa, bx, bz, ba) => { for (let k = 1; k <= 4; k++) { const x = ax + (bx - ax) * k / 4; const z = az + (bz - az) * k / 4; if (hits({ x, y: g(x, z) + aa + (ba - aa) * k / 4, z }, ROOM)) return false; } return true; };

const open = [];
const push = (n) => { open.push(n); let i = open.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (open[p].f <= open[i].f) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
const pop = () => { const top = open[0]; const last = open.pop(); if (open.length) { open[0] = last; let i = 0; for (;;) { const l = 2 * i + 1; const r = l + 1; let m = i; if (l < open.length && open[l].f < open[m].f) m = l; if (r < open.length && open[r].f < open[m].f) m = r; if (m === i) break; [open[m], open[i]] = [open[i], open[m]]; i = m; } } return top; };
const seen = new Map();
const key = (x, z, h, a, w) => `${Math.round(x / CELL)},${Math.round(z / CELL)},${h},${a},${w}`;
for (let h = 0; h < H; h++) push({ x: wps[0].x, z: wps[0].z, h, a: lv(wps[0].agl), w: 1, gc: 0, f: hEst(wps[0].x, wps[0].z, 1), prev: null });
let it = 0; let end = null;
while (open.length && it++ < 4000000) {
  const n = pop();
  if (Math.hypot(wps[n.w].x - n.x, wps[n.w].z - n.z) < REACH) {
    if (n.w === wps.length - 1) { if (n.a === lv(wps[n.w].agl)) { end = n; break; } } else n.w++;
  }
  for (const dh of [-1, 0, 1]) for (const da of [-1, 0, 1]) {
    const a = n.a + da; if (a < 0 || a >= LEVELS.length) continue;
    if (da && n.climbed) continue; // a height change at most every other step (~12 deg): rivals can follow it
    const h = (n.h + dh + H) % H; const x = n.x + dirs[h].x * L; const z = n.z + dirs[h].z * L;
    const k = key(x, z, h, a, n.w); const gc = n.gc + L + (dh ? 1.5 : 0) + (da ? 3 : 0) + Math.max(0, LEVELS[a] - LOW) * HIGH;
    if ((seen.get(k) ?? Infinity) <= gc) continue;
    if (!clear(n.x, n.z, LEVELS[n.a], x, z, LEVELS[a])) continue;
    seen.set(k, gc);
    push({ x, z, h, a, w: n.w, climbed: !!da, gc, f: gc + W * hEst(x, z, n.w), prev: n });
  }
}
if (!end) { console.error(`no way found (searched ${it} steps)`); process.exit(1); }
const nodes = []; for (let m = end; m; m = m.prev) nodes.push(m); nodes.reverse();
console.log(JSON.stringify(nodes.map((n) => { const [lon, lat] = toLonLat(paris.meta, n.x, n.z); return [+lon.toFixed(5), +lat.toFixed(5), LEVELS[n.a]]; })));
