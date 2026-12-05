// Shared course geometry: rings and the smoothed 3D path of a course.
// No Three.js in here, so the same code can be checked from Node.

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


// Turn a course's corner points into a smooth, sampled 3D path.
export function buildPath(course) {
  const pts = course.points.map(([x, z, y, r]) => ({ x, z, y, r: r || course.radius }));
  const n = pts.length;
  const open = course.loop === false; // a point-to-point course: start at the first point, finish at the last
  const norm = (dx, dz) => { const l = Math.hypot(dx, dz) || 1; return { x: dx / l, z: dz / l }; };

  // Corners closer together than their rounded turns need share the straight between them:
  // shrink both so the turns meet instead of overlapping (which would make the path jump back).
  const rScale = pts.map(() => 1);
  {
    const tanLen = (i) => {
      if (open && (i === 0 || i === n - 1)) return 0;
      const p = pts[i]; const a = pts[(i - 1 + n) % n]; const c = pts[(i + 1) % n];
      const t = Math.abs(Math.atan2((p.x - a.x) * (c.z - p.z) - (p.z - a.z) * (c.x - p.x), (p.x - a.x) * (c.x - p.x) + (p.z - a.z) * (c.z - p.z)));
      return p.r * Math.tan(t / 2);
    };
    const tl = pts.map((_, i) => tanLen(i));
    for (let i = 0; i < (open ? n - 1 : n); i++) {
      const j = (i + 1) % n; const L = Math.hypot(pts[j].x - pts[i].x, pts[j].z - pts[i].z);
      const need = tl[i] * rScale[i] + tl[j] * rScale[j];
      if (need > L * 0.98) { const f = (L * 0.98) / need; rScale[i] *= f; rScale[j] *= f; }
    }
  }

  // Work out each vertex's fillet (rounded corner).
  const verts = pts.map((p, i) => {
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    let din = norm(p.x - prev.x, p.z - prev.z);
    let dout = norm(next.x - p.x, next.z - p.z);
    if (open && i === 0) din = dout;
    if (open && i === n - 1) dout = din;
    const cross = din.x * dout.z - din.z * dout.x;
    const dot = din.x * dout.x + din.z * dout.z;
    const turn = Math.atan2(cross, dot); // signed turn angle
    if (Math.abs(turn) < 1e-3) return { p, din, dout, turn: 0 };
    const R = p.r * (rScale[i] || 1);
    const t = R * Math.tan(Math.abs(turn) / 2);
    const t1 = { x: p.x - din.x * t, z: p.z - din.z * t };
    const t2 = { x: p.x + dout.x * t, z: p.z + dout.z * t };
    const side = Math.sign(cross); // +1: centre to the left of travel (in x/z)
    const centre = { x: t1.x + -din.z * side * R, z: t1.z + din.x * side * R };
    return { p, din, dout, turn, t1, t2, centre, R };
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
  for (let k = 0; k < (open ? n - 1 : n); k++) {
    const v = verts[k];
    const w = verts[(k + 1) % n];
    pushLine(startOf(v), w.turn ? w.t1 : w.p);
    if (w.turn) {
      const a0 = Math.atan2(w.t1.z - w.centre.z, w.t1.x - w.centre.x);
      const steps = Math.max(2, Math.round((w.R * Math.abs(w.turn)) / STEP));
      for (let s = 0; s < steps; s++) {
        const a = a0 + w.turn * (s / steps);
        if (s === Math.floor(steps / 2)) vertexAt[(k + 1) % n] = samples.length;
        samples.push({ x: w.centre.x + Math.cos(a) * w.R, z: w.centre.z + Math.sin(a) * w.R });
      }
    } else {
      vertexAt[(k + 1) % n] = k + 1 < n ? samples.length : 0; // a straight vertex 0 is sample 0
    }
  }

  if (open) { vertexAt[0] = 0; vertexAt[n - 1] = samples.length; samples.push({ x: pts[n - 1].x, z: pts[n - 1].z }); }

  // Arc length and altitude (linear between vertices along the path).
  let s = 0;
  samples.forEach((p, i) => {
    if (i > 0) s += Math.hypot(p.x - samples[i - 1].x, p.z - samples[i - 1].z);
    p.s = s;
  });
  const last = samples[samples.length - 1];
  const length = open ? s : s + Math.hypot(samples[0].x - last.x, samples[0].z - last.z);
  const vs = pts.map((p, i) => ({ s: samples[vertexAt[i]].s, y: p.y })).sort((a, b) => a.s - b.s);
  const altitudeAt = (sv) => {
    if (open) {
      for (let i = 0; i + 1 < vs.length; i++) {
        const a = vs[i]; const b = vs[i + 1];
        if (sv <= b.s) return a.y + (b.y - a.y) * ((sv - a.s) / (b.s - a.s || 1));
      }
      return vs[vs.length - 1].y;
    }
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

  const ends = open && (() => {
    const a = samples[0]; const a2 = samples[Math.min(3, samples.length - 1)];
    const b = samples[samples.length - 1]; const b2 = samples[Math.max(0, samples.length - 4)];
    const la = Math.hypot(a2.x - a.x, a2.z - a.z) || 1; const lb = Math.hypot(b.x - b2.x, b.z - b2.z) || 1;
    return { a, b, ax: (a2.x - a.x) / la, az: (a2.z - a.z) / la, bx: (b.x - b2.x) / lb, bz: (b.z - b2.z) / lb };
  })();
  const pointAt = (sv) => {
    if (open) { // straight on beyond either end (grid spots behind the start, flying on after the finish)
      if (sv <= 0) return { x: ends.a.x + ends.ax * sv, y: ends.a.y, z: ends.a.z + ends.az * sv };
      if (sv >= length) return { x: ends.b.x + ends.bx * (sv - length), y: ends.b.y, z: ends.b.z + ends.bz * (sv - length) };
    }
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
  return { verts, samples, length, open, pointAt, tangentAt };
}

// Rings: the spawn is at the start of the path, the gold gate 70 m along it,
// ring 1 at 150 m, and the rest spread evenly round the loop. The gate is
// flown through last, after coming all the way round.
// On a point-to-point course the gold gate is the finish, at the far end.
export function buildRings(course, path) {
  const normal = course.ringCount - 1;
  const first = 150;
  const lastS = path.length - (path.open ? 150 : 90);
  const rings = [];
  for (let k = 0; k < normal; k++) {
    const s = first + (lastS - first) * (k / (normal - 1));
    rings.push({ s, pos: path.pointAt(s), normal: path.tangentAt(s), gate: false });
  }
  // pinned rings (course.pins: [x, z]) take the place of the nearest evenly spaced one
  for (const [px, pz] of course.pins || []) {
    let best = 0; let bd = Infinity;
    for (const q of path.samples) { const d = Math.hypot(q.x - px, q.z - pz); if (d < bd) { bd = d; best = q.s; } }
    let k = 0; rings.forEach((r, i) => { if (Math.abs(r.s - best) < Math.abs(rings[k].s - best)) k = i; });
    rings[k] = { s: best, pos: path.pointAt(best), normal: path.tangentAt(best), gate: false };
  }
  const gs = path.open ? path.length - 30 : 70;
  rings.push({ s: gs, pos: path.pointAt(gs), normal: path.tangentAt(gs), gate: true });
  return rings;
}

// A course from its definition: { points: [[x, z, y, cornerRadius?], ...], radius, ringCount, ... }.
export function buildCourse(def) {
  const path = buildPath(def);
  const rings = buildRings(def, path);
  const spawn = path.pointAt(0);
  const dir = path.tangentAt(0);
  return { ...def, path, rings, spawn: { x: spawn.x, y: spawn.y, z: spawn.z, yaw: Math.atan2(-dir.x, -dir.z) } };
}
