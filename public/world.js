// Shared world data: the city layout and the time-trial courses.
// No Three.js in here, so the same code can be checked from Node.

export const CITY_HALF = 2400;     // city spans -2400..2400 m (4.8 km square)

export const RING_RADIUS = 7;      // 14 m rings
export const RING_HIT_RADIUS = 9;  // generous: passing near the edge still counts
export const GATE_RADIUS = 10;     // gold finish gate
export const GATE_HIT_RADIUS = 12.5;


export function seededRandom(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}


// ---------------------------------------------------------------------------
// Courses: closed loops of corner points [x, z, altitude], corners rounded with
// `radius`. The city is built around them: no building comes within `clear`
// metres of a course's flight path, so each course is a winding gap through
// otherwise packed buildings. Points on a straight line just change altitude.
// ---------------------------------------------------------------------------
export const COURSES = [
  {
    id: 'downtown',
    name: 'Downtown Loop',
    difficulty: 'Easy',
    radius: 120,
    clear: 16,       // wide streets
    ringCount: 25,
    points: [ // city centre
      [-600, 500, 70], [-680, 50, 70], [-600, -400, 70], [-300, -480, 70], [0, -400, 70], [0, -100, 70],
      [250, -180, 70], [500, -100, 70], [580, 200, 70], [500, 500, 70], [200, 580, 70], [-200, 520, 70],
    ],
  },
  {
    id: 'alley',
    name: 'Alley Run',
    difficulty: 'Medium',
    radius: 90,
    clear: 16,       // Easy width between squeezes
    canyon: true,    // walls next to it are always tall
    squeezes: { tight: 9 },
    ringCount: 25,
    points: [ // canyon district, south-west; square to the city so squeezes line up
      [-1900, 1700, 38], [-1900, 1250, 38], [-1500, 1250, 38], [-1500, 1550, 38], [-1200, 1550, 38],
      [-1200, 1950, 38], [-1600, 1950, 38], [-1600, 1700, 38],
    ],
  },
  {
    id: 'towers',
    name: 'Tower Gates',
    difficulty: 'Hard',
    radius: 70,      // tighter turns than Alley Run
    clear: 16,       // Easy width between squeezes
    squeezes: { tight: 7, needle: 6 }, // these are its tower gates
    ringCount: 25,
    points: [ // skyscraper district, north-east: 14 tight turns, a climb or dive on every leg
      [1300, -1100, 70], [1300, -1400, 140], [1000, -1400, 45], [1000, -1750, 130], [1350, -1750, 35],
      [1350, -2050, 120], [1050, -2050, 50], [1050, -2300, 120], [1700, -2300, 40], [1700, -1950, 150],
      [2000, -1950, 60], [2000, -1600, 135], [1700, -1600, 40], [1700, -1100, 110],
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
// City: no grid. Buildings of every size and height are scattered (all square
// to the city, but at any position) and
// packed in a seeded (fixed) layout, leaving only the course paths open.
// A building is { x, z, w, d, h, rot, y0 }: a box w (local x) by d (local z),
// rotated by `rot` around the vertical, from height y0 (0, or the top of the
// tier below it) up to h.
// ---------------------------------------------------------------------------
const CELL = 50;                   // spatial hash cell size

// World offset -> the building's own axes (matches a Three.js rotation.y of rot).
function toLocal(b, x, z) {
  const dx = x - b.x;
  const dz = z - b.z;
  const c = Math.cos(b.rot || 0);
  const s = Math.sin(b.rot || 0);
  return [dx * c - dz * s, dx * s + dz * c];
}

// Horizontal distance from a point to the box's footprint (0 inside).
export function footprintDistance(b, x, z) {
  const [lx, lz] = toLocal(b, x, z);
  const dx = Math.max(Math.abs(lx) - b.w / 2, 0);
  const dz = Math.max(Math.abs(lz) - b.d / 2, 0);
  return Math.hypot(dx, dz);
}

// 3D distance from a point to a building (0 inside).
export function buildingDistance(b, p) {
  const h = footprintDistance(b, p.x, p.z);
  const y0 = b.y0 || 0;
  const dy = p.y > b.h ? p.y - b.h : (p.y < y0 ? y0 - p.y : 0);
  return Math.hypot(h, dy);
}

// Do two footprints, each grown by its margin, overlap? (2D separating axes)
function corners(b, grow) {
  const c = Math.cos(b.rot || 0);
  const s = Math.sin(b.rot || 0);
  const hw = b.w / 2 + grow;
  const hd = b.d / 2 + grow;
  // local x axis in world = (c, -s), local z axis = (s, c)
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => [b.x + u * c + v * s, b.z - u * s + v * c]);
}
function overlaps(a, pa, b, pb) {
  for (const box of [a, b]) {
    const c = Math.cos(box.rot || 0);
    const s = Math.sin(box.rot || 0);
    for (const [ax, az] of [[c, -s], [s, c]]) {
      let minA = Infinity; let maxA = -Infinity; let minB = Infinity; let maxB = -Infinity;
      for (const [x, z] of pa) { const d = x * ax + z * az; minA = Math.min(minA, d); maxA = Math.max(maxA, d); }
      for (const [x, z] of pb) { const d = x * ax + z * az; minB = Math.min(minB, d); maxB = Math.max(maxB, d); }
      if (maxA < minB || maxB < minA) return false;
    }
  }
  return true;
}

function makeHash() {
  const cells = new Map();
  const key = (i, j) => `${i},${j}`;
  return {
    add(item, x, z, r) {
      for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
        for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
          const k = key(i, j);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(item);
        }
      }
    },
    near(x, z, r) {
      const out = new Set();
      for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
        for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
          const list = cells.get(key(i, j));
          if (list) list.forEach((it) => out.add(it));
        }
      }
      return out;
    },
  };
}

// Squeezes: pairs of skyscrapers, 50 m long, either side of a straight part of
// a Medium/Hard route. Tight 20-25 m apart, needle 15-19 m.
const SQUEEZE_LENGTH = 50;
const SQUEEZE_WIDTH = { tight: [20, 25], needle: [15, 19] };
export function buildSqueezes(courses, rand) {
  const out = [];
  for (const c of courses) {
    if (!c.squeezes) continue;
    const kinds = [];
    for (const [kind, n] of Object.entries(c.squeezes)) for (let k = 0; k < n; k++) kinds.push(kind);
    for (let k = kinds.length - 1; k > 0; k--) { const m = Math.floor(rand() * (k + 1)); [kinds[k], kinds[m]] = [kinds[m], kinds[k]]; }
    // Spots where the route runs straight (and square) for the whole squeeze.
    const ok = [];
    for (let sv = 140; sv < c.path.length - 40; sv += 2) {
      const t0 = c.path.tangentAt(sv - SQUEEZE_LENGTH / 2 - 40); // 40 m of straight to line up first
      const t1 = c.path.tangentAt(sv + SQUEEZE_LENGTH / 2 + 15);
      const t = c.path.tangentAt(sv);
      const flat = (v) => Math.hypot(v.x, v.z);
      const same = (a) => (a.x * t.x + a.z * t.z) / (flat(a) * flat(t)) > 0.99999;
      const square = Math.abs(t.x) < 1e-3 || Math.abs(t.z) < 1e-3;
      if (same(t0) && same(t1) && square) ok.push(sv);
    }
    // Pack as many spots as fit (earliest first), then spread the squeezes over them.
    const packed = [];
    for (const sv of ok) if (!packed.length || sv - packed[packed.length - 1] >= SQUEEZE_LENGTH + 45) packed.push(sv);
    kinds.forEach((kind, k) => {
      if (k >= packed.length) return;
      const best = packed[kinds.length > 1 ? Math.round((k * (packed.length - 1)) / (kinds.length - 1)) : 0];
      const p = c.path.pointAt(best);
      const t = c.path.tangentAt(best);
      const [lo, hi] = SQUEEZE_WIDTH[kind];
      const gapW = lo + rand() * (hi - lo);
      const thick = 22 + rand() * 12;
      const alongX = Math.abs(t.x) > Math.abs(t.z);
      for (const sgn of [-1, 1]) {
        const off = sgn * (gapW / 2 + thick / 2);
        out.push({
          x: alongX ? p.x : p.x + off,
          z: alongX ? p.z + off : p.z,
          w: alongX ? SQUEEZE_LENGTH : thick,
          d: alongX ? thick : SQUEEZE_LENGTH,
          h: 195 + rand() * 25, rot: 0, y0: 0,
          gateTower: true, squeeze: kind, gapW, course: c.id,
        });
      }
    });
  }
  // Never let a squeeze wall stand in another course's route.
  return out.filter((b) => courses.every((c) => {
    if (c.id === b.course) return true;
    for (let sv = 0; sv < c.path.length; sv += 4) {
      const p = c.path.pointAt(sv);
      if (footprintDistance(b, p.x, p.z) < c.clear) return false;
    }
    return true;
  }));
}

export function buildCity(courses, { plug = false, log = () => {} } = {}) {
  const rand = seededRandom(20261205);
  const EDGE = CITY_HALF - 15;

  // Course paths, hashed, so a candidate building can check them quickly.
  const pathHash = makeHash();
  for (const c of courses) {
    for (let sv = 0; sv < c.path.length; sv += 3) {
      const p = c.path.pointAt(sv);
      pathHash.add({ x: p.x, z: p.z, clear: c.clear, canyon: !!c.canyon }, p.x, p.z, 0);
    }
  }
  const maxClear = Math.max(...courses.map((c) => c.clear));

  const placed = [];          // base boxes (for spacing)
  const placedHash = makeHash();
  const add = (b, gap) => {
    b.gap = gap;
    b.cs = corners(b, gap);
    placed.push(b);
    placedHash.add(b, b.x, b.z, Math.hypot(b.w, b.d) / 2 + gap);
  };
  buildSqueezes(courses, rand).forEach((t) => { const { course, gapW, ...b } = t; add(b, 6); });

  // Heights: lots of towers too tall to fly over (the ceiling is 80% of 220 m),
  // the rest anything from low blocks to mid-rise.
  const height = () => {
    const r = rand();
    if (r < 0.6) return 180 + rand() * 40;   // tall: can't fly over
    return 80 + rand() * 95;                 // mid-rise (short ones come later)
  };

  const ATTEMPTS = 270000;
  for (let n = 0; n < ATTEMPTS; n++) {
    // Size: mostly medium, some slim towers, some big slabs.
    const r = rand();
    let w;
    let d;
    if (r < 0.2) { w = 14 + rand() * 14; d = 14 + rand() * 14; }         // slim tower
    else if (r < 0.75) { w = 26 + rand() * 36; d = 26 + rand() * 36; }   // medium
    else { w = 55 + rand() * 45; d = 22 + rand() * 30; }                 // long slab
    const b = {
      x: (rand() * 2 - 1) * EDGE,
      z: (rand() * 2 - 1) * EDGE,
      w, d,
      rot: 0, // square to the city, but placed anywhere (no grid)
      y0: 0,
      h: 0,
    };
    // Gaps between neighbours: 30-64 m, room to weave and turn.
    const gap = 15 + rand() * 17; // each side grows by this, so a gap is the sum of two
    const hRand = height();
    const tierRand = rand();
    const tierA = rand();
    const tierB = rand();
    const R = Math.hypot(w, d) / 2;

    // Stay inside the city.
    if (corners(b, 0).some(([x, z]) => Math.abs(x) > EDGE || Math.abs(z) > EDGE)) continue;
    // Keep the course paths open.
    let blocked = false;
    let nearCanyon = false;
    for (const p of pathHash.near(b.x, b.z, R + maxClear + 40)) {
      const dist = footprintDistance(b, p.x, p.z);
      if (dist < p.clear) { blocked = true; break; }
      if (p.canyon && dist < p.clear + 30) nearCanyon = true;
    }
    if (blocked) continue;
    // Keep clear of other buildings.
    let hit = false;
    const cs = corners(b, gap);
    for (const o of placedHash.near(b.x, b.z, R + gap + 60)) {
      if (overlaps(b, cs, o, o.cs)) { hit = true; break; }
    }
    if (hit) continue;

    b.h = nearCanyon ? 160 + hRand * 0.25 : hRand; // canyon walls are always tall
    add(b, gap);

    // Some big tall buildings step back: a narrower tower on a wide base.
    if (b.h > 120 && w > 28 && d > 28 && tierRand < 0.45) {
      const baseTop = b.h * (0.35 + tierA * 0.3);
      const f = 0.5 + tierB * 0.25;
      const top = { x: b.x, z: b.z, w: w * f, d: d * f, rot: b.rot, y0: baseTop, h: b.h };
      // nudge the upper tier toward one corner of the base
      const [ox, oz] = [(w - top.w) / 2 * (tierA * 2 - 1), (d - top.d) / 2 * (tierB * 2 - 1)];
      const c = Math.cos(b.rot);
      const s = Math.sin(b.rot);
      top.x += ox * c + oz * s;
      top.z += -ox * s + oz * c;
      b.h = baseTop;
      b.tierTop = top;
    }
  }

  if (plug) plugSightlines();
  addShortBuildings();

  // Short buildings (15-65 m) fill the space left between the others. They sit
  // below normal flying height, so they can be closer together.
  function addShortBuildings() {
    for (let n = 0; n < 240000; n++) {
      const w = 10 + rand() * 24;
      const d = 10 + rand() * 24;
      const b = { x: (rand() * 2 - 1) * EDGE, z: (rand() * 2 - 1) * EDGE, w, d, rot: 0, y0: 0, h: 12 + rand() * 50 };
      const gap = 5 + rand() * 2.5; // 10-15 m from anything
      const R = Math.hypot(w, d) / 2;
      if (corners(b, 0).some(([x, z]) => Math.abs(x) > EDGE || Math.abs(z) > EDGE)) continue;
      let bad = false;
      for (const p of pathHash.near(b.x, b.z, R + maxClear + 5)) {
        if (footprintDistance(b, p.x, p.z) < p.clear) { bad = true; break; }
      }
      if (bad) continue;
      const cs = corners(b, gap);
      for (const o of placedHash.near(b.x, b.z, R + gap + 60)) {
        if (overlaps(b, cs, o, corners(o, Math.min(o.gap, gap)))) { bad = true; break; }
      }
      if (!bad) add(b, gap);
    }
  }

  // Fill any long straight sightline: walk rays across the city at several
  // heights and drop an extra building wherever a ray runs too far unblocked.
  function plugSightlines() {
    // Longest allowed straight run at each height: short in the streets, longer
    // near the altitude ceiling where you're above most rooftops (never across the city).
    const MAX_RUNS = { 95: 480, 140: 650, 172: 900 };
    let MAX_RUN = 480;
    const solids = makeHash(); // everything that blocks a ray (bases and tiers)
    const addSolid = (b) => solids.add(b, b.x, b.z, Math.hypot(b.w, b.d) / 2);
    placed.forEach((b) => { addSolid(b); if (b.tierTop) { b.tierTop.isTier = true; addSolid(b.tierTop); } });
    const blocks = (x, y, z) => {
      for (const b of solids.near(x, z, 0)) {
        // a base with a tier on top blocks up to the tier's top
      const top = b.tierTop ? b.tierTop.h : b.h;
      if (y <= top && y >= (b.y0 || 0) && footprintDistance(b, x, z) === 0) return true;
      }
      return false;
    };
    const tryPlace = (x, z, alt) => {
      for (let k = 0; k < 14; k++) {
        const size = k < 7 ? 18 + rand() * 24 : 11 + rand() * 10;
        const b = {
          x: x + (rand() * 2 - 1) * 25, z: z + (rand() * 2 - 1) * 25,
          w: size, d: size * (0.7 + rand() * 0.6), rot: 0, y0: 0,
          h: alt < 60 ? alt + 12 + rand() * 50 : alt + 12 + rand() * Math.max(0, 220 - alt - 12),
        };
        const gap = 11; // plugged gaps stay at least 22 m wide
        const R = Math.hypot(b.w, b.d) / 2;
        if (corners(b, 0).some(([cx, cz]) => Math.abs(cx) > EDGE || Math.abs(cz) > EDGE)) continue;
        let bad = false;
        for (const p of pathHash.near(b.x, b.z, R + maxClear + 5)) {
          if (footprintDistance(b, p.x, p.z) < p.clear) { bad = true; break; }
        }
        if (bad) continue;
        const cs = corners(b, gap);
        for (const o of placedHash.near(b.x, b.z, R + gap + 60)) {
          if (overlaps(b, cs, o, corners(o, Math.min(o.gap, gap)))) { bad = true; break; }
        }
        if (bad) continue;
        add(b, gap);
        addSolid(b);
        return true;
      }
      return false;
    };
    // A long run that skims over a shorter building: make the one nearest the
    // middle of the run tall enough to block it.
    const raiseAlong = (x, z, dx, dz, alt, allowShort = false) => {
      let best = null;
      let bestScore = Infinity;
      for (let t = 0; t <= MAX_RUN; t += 6) {
        const px = x - dx * t;
        const pz = z - dz * t;
        for (const b of solids.near(px, pz, 0)) {
          if (b.isTier || b.h >= alt || (!allowShort && b.h < 75) || footprintDistance(b, px, pz) > 0) continue;
          const score = Math.abs(t - MAX_RUN / 2);
          if (score < bestScore) { bestScore = score; best = b; }
        }
      }
      if (!best) return false;
      // just enough, or taller (a short building only goes up just enough)
      const target = alt + 12 + rand() * (allowShort ? 25 : Math.max(0, 220 - alt - 12));
      if (best.tierTop) best.tierTop.h = target; else best.h = target;
      return true;
    };

    let plugs = 0;
    let longest = 0;
    const walk = (ox, oz, dx, dz, alt) => {
      let run = 0;
      for (let d = 0; d < 4000; d += 6) {
        const x = ox + dx * d;
        const z = oz + dz * d;
        if (Math.abs(x) > EDGE || Math.abs(z) > EDGE) break;
        if (blocks(x, alt, z)) { run = 0; continue; }
        run += 6;
        if (run > longest) longest = run;
        if (run > MAX_RUN) {
          if (raiseAlong(x, z, dx, dz, alt) || tryPlace(x - dx * MAX_RUN / 2, z - dz * MAX_RUN / 2, alt)
              || raiseAlong(x, z, dx, dz, alt, true)) plugs++;
          run = 0;
        }
      }
    };

    for (let round = 0; round < 10; round++) {
      plugs = 0;
      longest = 0;
      for (const alt of [95, 140, 172]) {
        MAX_RUN = MAX_RUNS[alt];
        // Buildings are square to the city, so lanes along x and z are the
        // likeliest long runs: scan every one, 7 m apart, both ways.
        for (let off = -EDGE + (round % 7); off <= EDGE; off += 7) {
          walk(-EDGE, off, 1, 0, alt);
          walk(EDGE, off, -1, 0, alt);
          walk(off, -EDGE, 0, 1, alt);
          walk(off, EDGE, 0, -1, alt);
        }
        for (let ox = -EDGE + 35 + round * 37; ox <= EDGE; ox += 100) {
          for (let oz = -EDGE + 35 + round * 53; oz <= EDGE; oz += 100) {
            for (let a = 0; a < 24; a++) {
              const ang = (a / 24) * Math.PI * 2 + round * 0.13;
              const dx = Math.sin(ang);
              const dz = Math.cos(ang);
              walk(ox, oz, dx, dz, alt);
            }
          }
        }
      }
      log(`plug round ${round}: ${plugs} buildings added, longest free run ${longest} m`);
      if (!plugs) break;
    }
  }

  const buildings = [];
  for (const b of placed) {
    const { gap, cs, tierTop, ...clean } = b;
    buildings.push(clean);
    if (tierTop) { delete tierTop.isTier; buildings.push(tierTop); }
  }
  return buildings;
}

// Distance from a point to the nearest building (for checks and tests).
export function clearanceAt(buildings, p) {
  let best = Infinity;
  for (const b of buildings) {
    const d = buildingDistance(b, p);
    if (d < best) best = d;
  }
  return best;
}

// city.json rows -> building objects.
export function cityFromRows(rows) {
  return rows.map(([x, z, w, d, h, rot, y0, gate]) => ({ x, z, w, d, h, rot, y0, ...(gate ? { gateTower: true } : {}) }));
}
