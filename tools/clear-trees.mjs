// Pick the trees to leave out (public/tree-clear.js): trees in front of the Seine Islands rings,
// trees on every course's flight line, and trees on and round the Champ de Mars strip (runway.js). Run after changing those, then reload.
// Usage: node tools/clear-trees.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { loadParis, forEachTree, terrainAt, treeSolid, treeDist } from '../public/paris.js';
import { MAX_PLANE_RADIUS } from '../public/race.js';
import { buildParisCourses } from '../public/paris-courses.js';
import { RING_RADIUS } from '../public/world.js';
import { makeRunway, STRIP_FROM, STRIP_TO } from '../public/runway.js';

const paris = await loadParis(async (n) => { const b = readFileSync(new URL(`../public/paris/${n}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); });
const g = (x, z) => terrainAt(paris.terrain, x, z);
const trees = []; forEachTree(paris.trees, null, (t) => trees.push(t), { all: true });
const out = new Map(); const why = { rings: 0, strip: 0, routes: 0 };
const drop = (t, kind) => { const k = `${Math.round(t.x)},${Math.round(t.z)}`; if (!out.has(k)) { out.set(k, [Math.round(t.x * 10) / 10, Math.round(t.z * 10) / 10]); why[kind]++; } };

// Seine Islands: the 150 m flown into each ring (and just past it) must be clear of crowns,
// with room either side of the line (about 30 m: corners cut wide, a swinging chase camera) so no ring hides behind leaves.
const seine = buildParisCourses(paris).find((c) => c.id === 'seine');
for (const r of seine.rings) {
  for (let s = r.s - 150; s <= r.s + 15; s += 3) {
    const p = seine.path.pointAt(((s % seine.path.length) + seine.path.length) % seine.path.length);
    for (const t of trees) {
      if (Math.abs(t.x - p.x) > 60 || Math.abs(t.z - p.z) > 60) continue;
      const base = g(t.x, t.z); const top = base + t.h; const bottom = base + t.h * 0.3;
      if (Math.hypot(t.x - p.x, t.z - p.z) < t.crown + RING_RADIUS + 22 && top > p.y - RING_RADIUS - 6 && bottom < p.y + RING_RADIUS + 6) drop(t, 'rings');
    }
  }
}
// Every course: no tree within the biggest plane's radius + 2.5 m of the flight line (the courses were
// laid out before trees had their full drawn shape as a hitbox). Not the Canopy Run: its line was
// planned between the trees (tools/plan-route.mjs) and flying through them is the point.
for (const c of buildParisCourses(paris)) {
  if (c.id === 'canopy') continue;
  const P = c.path;
  for (let s = 0; s < P.length; s += 3) {
    const p = P.pointAt(s);
    for (const t of trees) {
      if (Math.abs(t.x - p.x) > 25 || Math.abs(t.z - p.z) > 25) continue;
      if (treeDist(treeSolid(t, g(t.x, t.z), t.h, t.crown), p) < MAX_PLANE_RADIUS + 2.5) drop(t, 'routes');
    }
  }
}
// The strip, plus room to climb away past each end.
const rw = makeRunway(paris.meta, g);
for (const t of trees) {
  const q = rw.local(t.x, t.z);
  if (q.s > STRIP_FROM - 220 && q.s < STRIP_TO + 320 && Math.abs(q.d) < 46 + t.crown) drop(t, 'strip');
}
writeFileSync(new URL('../public/tree-clear.js', import.meta.url), `// Trees left out of the city (made by tools/clear-trees.mjs): ${why.rings} in front of the Seine Islands rings,\n// ${why.routes} on the courses' flight lines, ${why.strip} on and round the Champ de Mars strip.\nexport const TREE_CLEAR = ${JSON.stringify([...out.values()])};\n`);
console.log(why, 'of', trees.length);
