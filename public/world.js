// Shared world data: the city layout and the time-trial courses.
// No Three.js in here, so the same code can be checked from Node.

export const CITY_HALF = 1400;     // city spans -1400..1400 m (2.8 km square)
export const BLOCK = 100;          // block pitch: street centrelines on every multiple of 100 m
export const LOT = 72;             // buildable square inside a block (28 m streets)
export const BLOCKS = (CITY_HALF * 2) / BLOCK;

export const RING_RADIUS = 7;      // 14 m rings
export const RING_HIT_RADIUS = 9;  // generous: passing near the edge still counts
export const GATE_RADIUS = 10;     // gold finish gate
export const GATE_HIT_RADIUS = 12.5;

const GATE_TOWER_GAP = 22;         // clear gap between the towers of a Tower Gates gate
const GATE_TOWER_SIZE = 14;
const GATE_TOWER_HEIGHT = 200;
const ALLEY_GAP = 26;              // alleys used by Alley Run

export function seededRandom(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const blockCenter = (i) => -CITY_HALF + BLOCK / 2 + i * BLOCK;
const blockIndex = (c) => Math.round((c + CITY_HALF - BLOCK / 2) / BLOCK);

// ---------------------------------------------------------------------------
// Courses: closed loops of corner points [x, z, altitude]. Street routes use
// multiples of 100 (street centrelines); Alley Run uses block centrelines.
// Corners are rounded with `radius`; the block inside every corner is a park
// so the turn fits. Points on a straight line just change altitude.
// ---------------------------------------------------------------------------
export const COURSES = [
  {
    id: 'downtown',
    name: 'Downtown Loop',
    difficulty: 'Easy',
    radius: 120,
    ringCount: 25,
    points: [ // city centre
      [-600, 500, 70], [-600, -400, 70], [0, -400, 70], [0, -100, 70], [500, -100, 70], [500, 500, 70],
    ],
  },
  {
    id: 'alley',
    name: 'Alley Run',
    difficulty: 'Medium',
    radius: 90,
    ringCount: 25,
    alleys: true,
    points: [ // canyon district, south-west corner
      [-1250, 1250, 38], [-1250, 550, 38], [-750, 550, 38], [-750, 950, 38], [-450, 950, 38], [-450, 1250, 38],
    ],
  },
  {
    id: 'towers',
    name: 'Tower Gates',
    difficulty: 'Hard',
    radius: 90,
    ringCount: 25,
    gateEvery: 2, // a pair of tall towers around every 2nd ring
    points: [ // skyscraper district, north-east corner
      [800, 200, 45], [800, -400, 140], [800, -800, 35], [300, -800, 130], [300, -1200, 30],
      [750, -1200, 145], [1200, -1200, 55], [1200, -600, 150], [1200, 200, 45],
    ],
  },
];

// Turn a course's corner points into a smooth, sampled 3D path.
function buildPath(course) {
  const pts = course.points.map(([x, z, y]) => ({ x, z, y }));
  const n = pts.length;
  const R = course.radius;
  const norm = (dx, dz) => { const l = Math.hypot(dx, dz) || 1; return { x: dx / l, z: dz / l }; };

  // Work out each vertex's fillet (rounded corner).
  const verts = pts.map((p, i) => {
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    const din = norm(p.x - prev.x, p.z - prev.z);
    const dout = norm(next.x - p.x, next.z - p.z);
    const cross = din.x * dout.z - din.z * dout.x;
    const dot = din.x * dout.x + din.z * dout.z;
    const turn = Math.atan2(cross, dot); // signed turn angle
    if (Math.abs(turn) < 1e-3) return { p, din, dout, turn: 0 };
    const t = R * Math.tan(Math.abs(turn) / 2);
    const t1 = { x: p.x - din.x * t, z: p.z - din.z * t };
    const t2 = { x: p.x + dout.x * t, z: p.z + dout.z * t };
    const side = Math.sign(cross); // +1: centre to the left of travel (in x/z)
    const centre = { x: t1.x + -din.z * side * R, z: t1.z + din.x * side * R };
    return { p, din, dout, turn, t1, t2, centre };
  });

  // Walk the loop starting at the end of vertex 0's corner.
  const samples = [];
  const vertexAt = []; // sample index nearest each vertex (for altitude)
  const STEP = 2;
  const startOf = (v) => (v.turn ? v.t2 : v.p);
  const pushLine = (a, b) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.round(len / STEP));
    for (let k = 0; k < steps; k++) samples.push({ x: a.x + (b.x - a.x) * k / steps, z: a.z + (b.z - a.z) * k / steps });
  };
  for (let k = 0; k < n; k++) {
    const v = verts[k];
    const w = verts[(k + 1) % n];
    pushLine(startOf(v), w.turn ? w.t1 : w.p);
    if (w.turn) {
      const a0 = Math.atan2(w.t1.z - w.centre.z, w.t1.x - w.centre.x);
      const steps = Math.max(2, Math.round((R * Math.abs(w.turn)) / STEP));
      for (let s = 0; s < steps; s++) {
        const a = a0 + w.turn * (s / steps);
        if (s === Math.floor(steps / 2)) vertexAt[(k + 1) % n] = samples.length;
        samples.push({ x: w.centre.x + Math.cos(a) * R, z: w.centre.z + Math.sin(a) * R });
      }
    } else {
      vertexAt[(k + 1) % n] = samples.length;
    }
  }

  // Arc length and altitude (linear between vertices along the path).
  let s = 0;
  samples.forEach((p, i) => {
    if (i > 0) s += Math.hypot(p.x - samples[i - 1].x, p.z - samples[i - 1].z);
    p.s = s;
  });
  const last = samples[samples.length - 1];
  const length = s + Math.hypot(samples[0].x - last.x, samples[0].z - last.z);
  const vs = pts.map((p, i) => ({ s: samples[vertexAt[i]].s, y: p.y })).sort((a, b) => a.s - b.s);
  const altitudeAt = (sv) => {
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i];
      const b = vs[(i + 1) % vs.length];
      const bs = i + 1 < vs.length ? b.s : b.s + length;
      const ss = sv < a.s ? sv + length : sv;
      if (ss >= a.s && ss <= bs) return a.y + (b.y - a.y) * ((ss - a.s) / (bs - a.s || 1));
    }
    return vs[0].y;
  };
  samples.forEach((p) => { p.y = altitudeAt(p.s); });

  const pointAt = (sv) => {
    sv = ((sv % length) + length) % length;
    let lo = 0;
    let hi = samples.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (samples[mid].s <= sv) lo = mid; else hi = mid - 1; }
    const a = samples[lo];
    const b = samples[(lo + 1) % samples.length];
    const bs = lo + 1 < samples.length ? b.s : length;
    const f = (sv - a.s) / (bs - a.s || 1);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
  };
  const tangentAt = (sv) => {
    const a = pointAt(sv - 3);
    const b = pointAt(sv + 3);
    const l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1;
    return { x: (b.x - a.x) / l, y: (b.y - a.y) / l, z: (b.z - a.z) / l };
  };
  return { verts, samples, length, pointAt, tangentAt };
}

// Rings: the spawn is at the start of the path, the gold gate 70 m along it,
// ring 1 at 150 m, and the rest spread evenly round the loop. The gate is
// flown through last, after coming all the way round.
function buildRings(course, path) {
  const normal = course.ringCount - 1;
  const first = 150;
  const lastS = path.length - 90;
  const rings = [];
  for (let k = 0; k < normal; k++) {
    const s = first + (lastS - first) * (k / (normal - 1));
    rings.push({ s, pos: path.pointAt(s), normal: path.tangentAt(s), gate: false });
  }
  const gs = 70;
  rings.push({ s: gs, pos: path.pointAt(gs), normal: path.tangentAt(gs), gate: true });
  return rings;
}

export function buildCourses() {
  return COURSES.map((c) => {
    const path = buildPath(c);
    const rings = buildRings(c, path);
    const spawn = path.pointAt(0);
    const dir = path.tangentAt(0);
    return {
      ...c,
      path,
      rings,
      spawn: { x: spawn.x, y: spawn.y, z: spawn.z, yaw: Math.atan2(-dir.x, -dir.z) },
    };
  });
}

// ---------------------------------------------------------------------------
// City
// ---------------------------------------------------------------------------
function courseOverrides(courses) {
  const overrides = new Map(); // "i,j" -> { kind: 'park' } | { kind: 'alley', along: 'x'|'z' }
  const extras = [];           // extra buildings (gate towers)
  for (const c of courses) {
    // Park inside every corner.
    for (const v of c.path.verts) {
      if (!v.turn) continue;
      // Street courses turn at an intersection, so the park is the block on the
      // inside of the turn; alley courses turn inside the corner block itself.
      const ix = c.alleys ? v.p.x : v.p.x + (-v.din.x + v.dout.x) * 50;
      const iz = c.alleys ? v.p.z : v.p.z + (-v.din.z + v.dout.z) * 50;
      overrides.set(`${blockIndex(ix)},${blockIndex(iz)}`, { kind: 'park' });
    }
    // Alleys along block centrelines.
    if (c.alleys) {
      const pts = c.points;
      for (let k = 0; k < pts.length; k++) {
        const [ax, az] = pts[k];
        const [bx, bz] = pts[(k + 1) % pts.length];
        const along = ax === bx ? 'z' : 'x';
        const steps = Math.round(Math.hypot(bx - ax, bz - az) / BLOCK);
        for (let s = 1; s < steps; s++) {
          const x = ax + (bx - ax) * (s / steps);
          const z = az + (bz - az) * (s / steps);
          const key = `${blockIndex(x)},${blockIndex(z)}`;
          if (!overrides.has(key)) overrides.set(key, { kind: 'alley', along });
        }
      }
    }
    // Tower gates around rings.
    if (c.gateEvery) {
      c.rings.forEach((r, idx) => {
        if (r.gate || idx % c.gateEvery !== 1) return;
        const side = { x: -r.normal.z, z: r.normal.x };
        const l = Math.hypot(side.x, side.z) || 1;
        const off = GATE_TOWER_GAP / 2 + GATE_TOWER_SIZE / 2;
        for (const sgn of [-1, 1]) {
          extras.push({
            x: r.pos.x + (side.x / l) * off * sgn,
            z: r.pos.z + (side.z / l) * off * sgn,
            w: GATE_TOWER_SIZE, d: GATE_TOWER_SIZE, h: GATE_TOWER_HEIGHT, gateTower: true,
          });
        }
      });
    }
  }
  // Courses share one city: drop any gate tower that would stand in (or too
  // close to) any course's flight path, including on its own corners.
  const keep = extras.filter((t) => courses.every((c) => {
    for (let sv = 0; sv < c.path.length; sv += 4) {
      const p = c.path.pointAt(sv);
      const dx = Math.max(Math.abs(p.x - t.x) - t.w / 2, 0);
      const dz = Math.max(Math.abs(p.z - t.z) - t.d / 2, 0);
      if (Math.hypot(dx, dz) < 9 && p.y < t.h) return false;
    }
    return true;
  }));
  // Blocks next to a course keep their exact grid place (no stagger), so the
  // course streets stay as wide as designed.
  const fixed = new Set();
  for (const c of courses) {
    for (let sv = 0; sv < c.path.length; sv += 10) {
      const p = c.path.pointAt(sv);
      for (let i = 0; i < BLOCKS; i++) {
        for (let j = 0; j < BLOCKS; j++) {
          const dx = Math.max(Math.abs(p.x - blockCenter(i)) - LOT / 2, 0);
          const dz = Math.max(Math.abs(p.z - blockCenter(j)) - LOT / 2, 0);
          if (dx < 25 && dz < 25) fixed.add(`${i},${j}`);
        }
      }
    }
  }
  return { overrides, extras: keep, fixed };
}

// Shift a block's buildings up to STAGGER m off the grid, keeping them inside
// LOT + 2 * STAGGER_EDGE so streets never drop below 28 - 2 * STAGGER_EDGE m.
const STAGGER = 8;
const STAGGER_EDGE = 4;
function stagger(group, cx, cz, r1, r2) {
  if (!group.length) return;
  const lim = LOT / 2 + STAGGER_EDGE;
  const minX = Math.min(...group.map((b) => b.x - b.w / 2)) - cx;
  const maxX = Math.max(...group.map((b) => b.x + b.w / 2)) - cx;
  const minZ = Math.min(...group.map((b) => b.z - b.d / 2)) - cz;
  const maxZ = Math.max(...group.map((b) => b.z + b.d / 2)) - cz;
  const pick = (r, lo, hi) => {
    const want = (r * 2 - 1) * STAGGER;
    return Math.max(Math.max(-STAGGER, -lim - lo), Math.min(Math.min(STAGGER, lim - hi), want));
  };
  const ox = pick(r1, minX, maxX);
  const oz = pick(r2, minZ, maxZ);
  group.forEach((b) => { b.x += ox; b.z += oz; });
}

export function buildCity(courses) {
  const rand = seededRandom(20261202);
  const { overrides, extras, fixed } = courseOverrides(courses);
  const buildings = [];

  // Plazas: open blocks with a pair of tall towers and a gap to fly through.
  const plazas = new Map();
  const prand = seededRandom(7331);
  while (plazas.size < 28) {
    plazas.set(`${Math.floor(prand() * BLOCKS)},${Math.floor(prand() * BLOCKS)}`, prand() < 0.5 ? 'x' : 'z');
  }

  for (let i = 0; i < BLOCKS; i++) {
    for (let j = 0; j < BLOCKS; j++) {
      const cx = blockCenter(i);
      const cz = blockCenter(j);
      const key = `${i},${j}`;
      // Draw the random numbers for every block, so the rest of the city stays
      // the same whatever the courses change.
      const style = rand();
      const r = Array.from({ length: 16 }, rand);
      let q = 0;
      const next = () => r[q++ % r.length];
      // 45% too tall to fly over, the rest can be cleared near the ceiling.
      const h = () => (next() < 0.45 ? 180 + next() * 20 : 40 + next() * 110);

      const ov = overrides.get(key);
      if (ov && ov.kind === 'park') continue;
      if (ov && ov.kind === 'alley') {
        const half = (LOT - ALLEY_GAP) / 2;
        for (const side of [-1, 1]) {
          const o = side * (ALLEY_GAP / 2 + half / 2);
          const height2 = 150 + next() * 50; // canyon walls
          buildings.push(ov.along === 'z'
            ? { x: cx + o, z: cz, w: half, d: LOT, h: height2 }
            : { x: cx, z: cz + o, w: LOT, d: half, h: height2 });
        }
        continue;
      }

      const plaza = plazas.get(key);
      if (plaza) {
        const off = 17;
        const a = plaza === 'x' ? [cx - off, cz] : [cx, cz - off];
        const b = plaza === 'x' ? [cx + off, cz] : [cx, cz + off];
        buildings.push({ x: a[0], z: a[1], w: 14, d: 14, h: 220 });
        buildings.push({ x: b[0], z: b[1], w: 14, d: 14, h: 220 });
        continue;
      }

      // Normal blocks: build them, then shift the whole block off the grid.
      const startIdx = buildings.length;
      if (style < 0.3) {
        buildings.push({ x: cx, z: cz, w: 46 + next() * 24, d: 46 + next() * 24, h: h() });
      } else if (style < 0.62) {
        const gap = 14 + next() * 6;
        const half = (LOT - gap) / 2;
        const alongX = next() < 0.5;
        for (const side of [-1, 1]) {
          const o = side * (gap / 2 + half / 2);
          buildings.push(alongX
            ? { x: cx + o, z: cz, w: half, d: LOT - next() * 10, h: h() }
            : { x: cx, z: cz + o, w: LOT - next() * 10, d: half, h: h() });
        }
      } else if (style < 0.9) {
        const gap = 15 + next() * 5;
        const qd = (LOT - gap) / 2;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            if (next() < 0.12) continue;
            buildings.push({
              x: cx + sx * (gap / 2 + qd / 2),
              z: cz + sz * (gap / 2 + qd / 2),
              w: qd - next() * 6,
              d: qd - next() * 6,
              h: h(),
            });
          }
        }
      } else {
        buildings.push({ x: cx, z: cz, w: 60, d: 60, h: 20 + next() * 25 });
      }
      const r1 = next();
      const r2 = next();
      if (!fixed.has(key)) stagger(buildings.slice(startIdx), cx, cz, r1, r2);
    }
  }
  return buildings.concat(extras);
}

// Distance from a point to the nearest building (for checks and tests).
export function clearanceAt(buildings, p) {
  let best = Infinity;
  for (const b of buildings) {
    const dx = Math.max(Math.abs(p.x - b.x) - b.w / 2, 0);
    const dz = Math.max(Math.abs(p.z - b.z) - b.d / 2, 0);
    const dy = Math.max(p.y - b.h, 0);
    const d = Math.hypot(dx, dy, dz);
    if (d < best) best = d;
  }
  return best;
}
