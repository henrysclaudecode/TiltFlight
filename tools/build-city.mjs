// Generates public/city.json: the fixed city layout around the courses.
// Run after changing courses or city rules:  node tools/build-city.mjs
import { writeFileSync } from 'node:fs';
import { buildCourses, buildCity } from '../public/world.js';

const t0 = Date.now();
const city = buildCity(buildCourses(), { plug: true, log: (m) => console.log(m) });
const r = (v) => Math.round(v * 100) / 100;
const rows = city.map((b) => [r(b.x), r(b.z), r(b.w), r(b.d), r(b.h), r(b.rot || 0), r(b.y0 || 0), b.gateTower ? 1 : 0]);
writeFileSync(new URL('../public/city.json', import.meta.url), JSON.stringify(rows));
console.log(`${city.length} buildings written in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
