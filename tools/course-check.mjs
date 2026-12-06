// Check (and optionally fit) the Paris courses against the real city.
// Usage: node tools/course-check.mjs [courseId] [--fit [--climb]] [--svg out.svg]
//   prints length, room along every leg (narrowest street width, lowest clearance, crashes)
//   --fit nudges each corner sideways (up to 40 m) to give the most room, and prints new points
//   --svg draws the course over the building footprints (open it in a browser)
import { readFileSync, writeFileSync } from 'node:fs';
import { loadParis, makeParisHitTest, forEachBuilding, forEachTree, terrainAt } from '../public/paris.js';
import { PARIS_COURSES, buildParisCourses, toGame, toLonLat } from '../public/paris-courses.js';
import { PLANES } from '../public/race.js';

const args = process.argv.slice(2);
const only = args.find((a, i) => !a.startsWith('--') && !a.endsWith('.svg') && args[i - 1] !== '--plane');
const fit = args.includes('--fit');
const climb = args.includes('--climb'); // --fit also changes each corner's height
const svgOut = args.includes('--svg') ? args[args.indexOf('--svg') + 1] : null;

const paris = await loadParis(async (n) => { const b = readFileSync(new URL(`../public/paris/${n}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); });
// --plane <id>: check with that plane's collision sphere (default the Classic)
const planeId = args.includes('--plane') ? args[args.indexOf('--plane') + 1] : 'classic';
const PLANE_RADIUS = PLANES[planeId].radius;
const hits = makeParisHitTest(paris, PLANE_RADIUS);

function survey(course) {
  const P = course.path;
  const rows = [];
  for (let s = 0; s < P.length; s += 4) {
    const p = P.pointAt(s);
    const t = P.tangentAt(s);
    const f = Math.hypot(t.x, t.z) || 1;
    const nx = -t.z / f; const nz = t.x / f;
    const reach = (sg) => { for (let d = 0; d <= 60; d += 1) if (hits({ x: p.x + nx * d * sg, y: p.y, z: p.z + nz * d * sg })) return d; return 60; };
    rows.push({ s, p, clear: hits.clearance(p, 40), width: reach(1) + reach(-1) + 2 * PLANE_RADIUS, agl: p.y - terrainAt(paris.terrain, p.x, p.z) });
  }
  return rows;
}

function legOf(course, s) {
  // which corner-to-corner leg a distance along the path belongs to
  const vs = course.path.verts.map((v) => {
    let best = 0; let bd = Infinity;
    course.path.samples.forEach((q) => { const d = Math.hypot(q.x - v.p.x, q.z - v.p.z); if (d < bd) { bd = d; best = q.s; } });
    return best;
  });
  let k = 0;
  for (let i = 0; i < vs.length; i++) if (vs[i] <= s) k = i;
  return k;
}

function report(course) {
  const rows = survey(course);
  const legs = new Map();
  rows.forEach((r) => {
    const k = legOf(course, r.s);
    const L = legs.get(k) || { minClear: Infinity, minWidth: Infinity, crash: 0, minAgl: Infinity };
    L.minClear = Math.min(L.minClear, r.clear); L.minWidth = Math.min(L.minWidth, r.width);
    L.minAgl = Math.min(L.minAgl, r.agl);
    if (r.clear < PLANE_RADIUS) L.crash++;
    legs.set(k, L);
  });
  console.log(`\n${course.id} (${course.difficulty}): ${course.path.length.toFixed(0)} m, ${(course.path.length / 50).toFixed(0)} s at cruise`);
  const ov = overlaps(course);
  if (ov.length) console.log(`  CORNERS TOO CLOSE after point(s) ${ov.join(', ')}`);
  [...legs.entries()].sort((a, b) => a[0] - b[0]).forEach(([k, L]) => {
    console.log(`  leg ${k}->${(k + 1) % course.points.length}: room ${L.minClear.toFixed(1)} m, narrowest ${L.minWidth.toFixed(0)} m wide, lowest ${L.minAgl.toFixed(0)} m up${L.crash ? `  CRASH x${L.crash}` : ''}`);
  });
  return rows;
}

// Corners whose rounded turns run into each other (a plane can't fly that).
function overlaps(c) {
  const v = c.path.verts; const bad = [];
  for (let i = 0; i < v.length; i++) {
    const a = v[i]; const b = v[(i + 1) % v.length];
    const ta = a.turn ? Math.hypot(a.t2.x - a.p.x, a.t2.z - a.p.z) : 0;
    const tb = b.turn ? Math.hypot(b.t1.x - b.p.x, b.t1.z - b.p.z) : 0;
    if (ta + tb > Math.hypot(b.p.x - a.p.x, b.p.z - a.p.z) - 5) bad.push(i);
  }
  return bad;
}

function score(def) {
  const c = buildParisCourses(paris, [def])[0];
  if (overlaps(c).length) return -1000;
  let worst = Infinity; let sum = 0; let n = 0;
  for (let s = 0; s < c.path.length; s += 6) {
    const d = hits.clearance(c.path.pointAt(s), 30);
    worst = Math.min(worst, d); sum += Math.min(d, 15); n++;
  }
  // prefer staying low (a street squeeze beats flying over the roofs)
  return worst * 10 + sum / n - 0.04 * def.points.reduce((a, q) => a + q[2], 0) / def.points.length;
}

function fitCourse(def) {
  const d = structuredClone(def);
  const k = 1 / (Math.cos((paris.meta.lat0 * Math.PI) / 180) * 111320 * paris.meta.scale);
  const kz = 1 / (110540 * paris.meta.scale);
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < d.points.length; i++) {
      const base = d.points[i].slice();
      let best = score(d); let bestP = base;
      for (const r of [8, 16, 24, 32, 40]) {
        for (let a = 0; a < 8; a++) {
          const dx = Math.cos((a * Math.PI) / 4) * r; const dz = Math.sin((a * Math.PI) / 4) * r;
          d.points[i] = [base[0] + dx * k, base[1] - dz * kz, base[2], base[3]];
          const sc = score(d);
          if (sc > best + 0.01) { best = sc; bestP = d.points[i].slice(); }
        }
      }
      d.points[i] = bestP;
      if (climb) { // then try flying this corner higher or lower
        const b2 = d.points[i].slice();
        for (const dy of [-16, -8, 8, 16, 24, 32]) {
          const agl = b2[2] + dy; if (agl < 18 || agl > 110) continue;
          d.points[i] = [b2[0], b2[1], agl, b2[3]];
          const sc = score(d);
          if (sc > best + 0.01) { best = sc; bestP = d.points[i].slice(); }
        }
        d.points[i] = bestP;
      }
    }
  }
  console.log(`  fitted points for ${d.id}:\n      ` + d.points.map((p) => `[${p[0].toFixed(5)}, ${p[1].toFixed(5)}, ${p[2]}${p[3] ? `, ${p[3]}` : ''}]`).join(', '));
  return d;
}

let defs = PARIS_COURSES.filter((d) => !only || d.id === only);
if (fit) defs = defs.map(fitCourse);
const courses = buildParisCourses(paris, defs);
const surveys = courses.map(report);

if (svgOut) {
  const c = courses[0]; const rows = surveys[0];
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
  c.path.samples.forEach((p) => { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); });
  const m = 150; minX -= m; maxX += m; minZ -= m; maxZ += m;
  const parts = [];
  const tiles = new Set();
  const { tx, gx, gz } = paris.city; const T = paris.meta.tile;
  for (let x = minX; x <= maxX + T; x += T / 2) for (let z = minZ; z <= maxZ + T; z += T / 2) {
    const i = Math.floor((Math.min(x, maxX) - gx) / T); const j = Math.floor((Math.min(z, maxZ) - gz) / T);
    tiles.add(j * tx + i);
  }
  for (const t of tiles) {
    forEachBuilding(paris.city, t, (b) => {
      const r = b.rings[0];
      if (r[0] < minX - 100 || r[0] > maxX + 100 || r[1] < minZ - 100 || r[1] > maxZ + 100) return;
      const d = b.rings.map((ring) => 'M' + Array.from({ length: ring.length / 2 }, (_, q) => `${ring[q * 2].toFixed(1)},${ring[q * 2 + 1].toFixed(1)}`).join('L') + 'Z').join('');
      parts.push(`<path d="${d}" fill="#c9c1b3" fill-rule="evenodd" stroke="#8c867c" stroke-width="0.6"/>`);
    });
    forEachTree(paris.trees, t, (tr) => {
      if (tr.x < minX || tr.x > maxX || tr.z < minZ || tr.z > maxZ) return;
      parts.push(`<circle cx="${tr.x.toFixed(1)}" cy="${tr.z.toFixed(1)}" r="${(tr.crown * 0.75).toFixed(1)}" fill="#7fa060" opacity="0.7"/>`);
    });
  }
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1]; const b = rows[i];
    const col = b.clear < PLANE_RADIUS ? '#e02020' : (b.clear < 8 ? '#ff9a1f' : '#1f6fe0');
    parts.push(`<line x1="${a.p.x.toFixed(1)}" y1="${a.p.z.toFixed(1)}" x2="${b.p.x.toFixed(1)}" y2="${b.p.z.toFixed(1)}" stroke="${col}" stroke-width="5"/>`);
  }
  c.rings.forEach((r) => parts.push(`<circle cx="${r.pos.x.toFixed(1)}" cy="${r.pos.z.toFixed(1)}" r="7" fill="none" stroke="${r.gate ? '#ff9a1f' : '#e0b800'}" stroke-width="3"/>`));
  c.points.forEach((p, i) => parts.push(`<text x="${p[0].toFixed(1)}" y="${p[1].toFixed(1)}" font-size="28" font-weight="bold" fill="#111" stroke="#fff" stroke-width="1">${i}</text>`));
  const w = maxX - minX; const h = maxZ - minZ;
  writeFileSync(svgOut, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minZ} ${w} ${h}" width="${Math.round(1400 * Math.min(1, w / h))}" height="${Math.round(1400 * Math.min(1, h / w))}"><rect x="${minX}" y="${minZ}" width="${w}" height="${h}" fill="#a9a49c"/>${parts.join('')}</svg>`);
  console.log('map written to', svgOut);
}
void toGame; void toLonLat;
