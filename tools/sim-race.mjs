// Simulate races between the three rivals (no player) to check and tune them.
// Usage: node tools/sim-race.mjs [races per course/skill, default 3]
import { readFileSync } from 'node:fs';
import { createRace, stepRace, prepareCourse, standings, SKILL_ORDER, PLANE_RADIUS } from '../public/race.js';
import { loadParis, makeParisHitTest } from '../public/paris.js';
import { buildParisCourses } from '../public/paris-courses.js';

const paris = await loadParis(async (n) => { const b = readFileSync(new URL(`../public/paris/${n}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); });
const hits = makeParisHitTest(paris, PLANE_RADIUS);
const courses = buildParisCourses(paris);
courses.forEach((c) => prepareCourse(c, hits));
const ceiling = paris.meta.ceiling;
const runs = Number(process.argv[2]) || 3;
const only = process.argv[3];

for (const course of courses) {
  if (only && course.id !== only) continue;
  for (const skill of SKILL_ORDER) {
    const rows = [];
    for (let k = 0; k < runs; k++) {
      const race = createRace(course, skill, { hits, ceiling, seed: 1000 + k * 77, playerSlot: 3 });
      const dt = 1 / 60;
      while (race.t < 400 && race.bots.some((b) => b.finish == null)) stepRace(race, dt);
      race.bots.forEach((b) => rows.push({ who: b.ps.name, t: b.finish, crashes: b.crashes, rewinds: b.rewinds, bumps: b.bumps }));
    }
    const fin = rows.filter((r) => r.t != null).map((r) => r.t);
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
    console.log(`${course.id.padEnd(10)} ${skill.padEnd(6)} finished ${fin.length}/${rows.length}  time avg ${avg(fin).toFixed(1)} min ${Math.min(...fin).toFixed(1)} max ${Math.max(...fin).toFixed(1)}  `
      + `crashes ${avg(rows.map((r) => r.crashes)).toFixed(2)}  rewinds ${avg(rows.map((r) => r.rewinds)).toFixed(2)}  bumps ${avg(rows.map((r) => r.bumps)).toFixed(2)}  (cruise-only ${(course.path.length / 50).toFixed(0)} s)`);
  }
}
