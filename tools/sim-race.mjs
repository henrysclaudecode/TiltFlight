// Simulate races between the three rivals (no player) to check and tune them.
// Usage: node tools/sim-race.mjs [races per course/skill, default 3] [course id]
//   --planes classic,stealth,fatso   fly these planes (red, green, purple) instead of the rivals' usual ones
//   --compare                        each plane on its own (all three rivals in it): which suits each course/skill
import { readFileSync } from 'node:fs';
import { createRace, stepRace, prepareCourse, SKILL_ORDER, PLANE_RADIUS, MAX_PLANE_RADIUS, PLANE_ORDER, rivalPlanes } from '../public/race.js';
import { loadParis, makeParisHitTest } from '../public/paris.js';
import { buildParisCourses } from '../public/paris-courses.js';

const paris = await loadParis(async (n) => { const b = readFileSync(new URL(`../public/paris/${n}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); });
const hits = makeParisHitTest(paris, PLANE_RADIUS, MAX_PLANE_RADIUS);
const courses = buildParisCourses(paris);
courses.forEach((c) => prepareCourse(c, hits));
const ceiling = paris.meta.ceiling;
const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const pos = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1] === '--planes'));
const runs = Number(pos[0]) || 3;
const only = pos[1];
const fixed = flag('--planes') ? flag('--planes').split(',') : null;
const compare = args.includes('--compare');
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);

function simulate(course, skill, planes) {
  const rows = [];
  for (let k = 0; k < runs; k++) {
    const race = createRace(course, skill, { hits, ceiling, seed: 1000 + k * 77, playerSlot: 3, planes });
    const dt = 1 / 60;
    while (race.t < 400 && race.bots.some((b) => b.finish == null)) stepRace(race, dt);
    race.bots.forEach((b) => rows.push({ who: b.ps.name, plane: b.p.plane.id, t: b.finish, crashes: b.crashes, rewinds: b.rewinds, bumps: b.bumps }));
  }
  return rows;
}

for (const course of courses) {
  if (only && course.id !== only) continue;
  for (const skill of SKILL_ORDER) {
    if (compare) {
      // a DNF counts as 400 s
      const score = PLANE_ORDER.map((id) => { const r = simulate(course, skill, [id, id, id]); return { id, t: avg(r.map((x) => x.t ?? 400)), fin: r.filter((x) => x.t != null).length, n: r.length }; });
      console.log(`${course.id.padEnd(10)} ${skill.padEnd(6)} ` + score.map((s) => `${s.id} ${s.t.toFixed(1)}s (${s.fin}/${s.n})`).join('   '));
      continue;
    }
    const planes = fixed || rivalPlanes(course.id, skill);
    const rows = simulate(course, skill, planes);
    const fin = rows.filter((r) => r.t != null).map((r) => r.t);
    console.log(`${course.id.padEnd(10)} ${skill.padEnd(6)} finished ${fin.length}/${rows.length}  time avg ${avg(fin).toFixed(1)} min ${Math.min(...fin).toFixed(1)} max ${Math.max(...fin).toFixed(1)}  `
      + `crashes ${avg(rows.map((r) => r.crashes)).toFixed(2)}  rewinds ${avg(rows.map((r) => r.rewinds)).toFixed(2)}  bumps ${avg(rows.map((r) => r.bumps)).toFixed(2)}  (cruise-only ${(course.path.length / 50).toFixed(0)} s)  [${planes.join(',')}]`);
  }
}
