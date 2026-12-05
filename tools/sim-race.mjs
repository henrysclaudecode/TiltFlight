// Simulate races between the three rivals (no player) to check and tune them.
// Usage: node tools/sim-race.mjs [races per course/skill, default 3]
import { readFileSync } from 'node:fs';
import { buildCourses, cityFromRows } from '../public/world.js';
import { createRace, stepRace, makeHitTest, standings, SKILL_ORDER } from '../public/race.js';

const buildings = cityFromRows(JSON.parse(readFileSync(new URL('../public/city.json', import.meta.url))));
const tallest = Math.max(...buildings.filter((b) => !b.gateTower).map((b) => b.h));
const hits = makeHitTest(buildings);
const courses = buildCourses();
const runs = Number(process.argv[2]) || 3;
const only = process.argv[3];

for (const course of courses) {
  if (only && course.id !== only) continue;
  for (const skill of SKILL_ORDER) {
    const rows = [];
    for (let k = 0; k < runs; k++) {
      const race = createRace(course, skill, { hits, ceiling: tallest * 0.8, seed: 1000 + k * 77, playerSlot: 3 });
      const dt = 1 / 60;
      while (race.t < 400 && race.bots.some((b) => b.finish == null)) stepRace(race, dt);
      race.bots.forEach((b) => rows.push({ who: b.ps.name, t: b.finish, crashes: b.crashes, rewinds: b.rewinds, bumps: b.bumps }));
    }
    const fin = rows.filter((r) => r.t != null).map((r) => r.t);
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
    console.log(`${course.id.padEnd(9)} ${skill.padEnd(6)} finished ${fin.length}/${rows.length}  time avg ${avg(fin).toFixed(1)} min ${Math.min(...fin).toFixed(1)} max ${Math.max(...fin).toFixed(1)}  `
      + `crashes ${avg(rows.map((r) => r.crashes)).toFixed(2)}  rewinds ${avg(rows.map((r) => r.rewinds)).toFixed(2)}  bumps ${avg(rows.map((r) => r.bumps)).toFixed(2)}  (cruise-only ${(course.path.length / 50).toFixed(0)} s)`);
  }
}
