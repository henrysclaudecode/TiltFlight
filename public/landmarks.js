// Hand-made Paris landmarks (the OpenStreetMap versions are left out of the bake).
// Plain data, no Three.js: each landmark is a list of prisms (a bottom and a top outline,
// convex, same number of corners) in real metres round its centre, turned to its bearing
// and scaled like the rest of the city. paris-scene draws them, paris.js collides with them.

// Local frame: a = along the landmark's bearing, b = to its right, y = up from the ground.
const box = (a0, a1, b0, b1, y0, y1, mat) => {
  const r = [[a0, b0], [a1, b0], [a1, b1], [a0, b1]];
  return { bot: r, top: r, y0, y1, mat };
};
// a rectangle tapering from w0 x d0 to w1 x d1, its top centre shifted by (sa, sb)
const taper = (ca, cb, w0, d0, w1, d1, y0, y1, mat, sa = 0, sb = 0) => {
  const r = (w, d, oa, ob) => [[oa - w / 2, ob - d / 2], [oa + w / 2, ob - d / 2], [oa + w / 2, ob + d / 2], [oa - w / 2, ob + d / 2]];
  return { bot: r(w0, d0, ca, cb), top: r(w1, d1, ca + sa, cb + sb), y0, y1, mat };
};
const ngon = (ca, cb, r0, r1, y0, y1, mat, n = 16) => {
  const ring = (r) => Array.from({ length: n }, (_, i) => [ca + r * Math.cos((i / n) * 2 * Math.PI), cb + r * Math.sin((i / n) * 2 * Math.PI)]);
  return { bot: ring(r0), top: ring(r1), y0, y1, mat };
};
const dome = (ca, cb, r, y0, mat, bands = 5, stretch = 1) => {
  const out = [];
  for (let k = 0; k < bands; k++) {
    const t0 = (k / bands) * Math.PI / 2; const t1 = ((k + 1) / bands) * Math.PI / 2;
    out.push(ngon(ca, cb, r * Math.cos(t0), Math.max(0.15, r * Math.cos(t1)), y0 + r * stretch * Math.sin(t0), y0 + r * stretch * Math.sin(t1), mat));
  }
  return out;
};
// a pitched roof along a (ridge in the middle of b)
const gableA = (a0, a1, b0, b1, y0, y1, mat) => {
  const m = (b0 + b1) / 2;
  return { bot: [[a0, b0], [a1, b0], [a1, b1], [a0, b1]], top: [[a0, m], [a1, m], [a1, m], [a0, m]], y0, y1, mat };
};
const gableB = (a0, a1, b0, b1, y0, y1, mat) => {
  const m = (a0 + a1) / 2;
  return { bot: [[a0, b0], [a1, b0], [a1, b1], [a0, b1]], top: [[m, b0], [m, b0], [m, b1], [m, b1]], y0, y1, mat };
};
const mirrorB = (parts) => parts.flatMap((p) => [p, { ...p, bot: p.bot.map(([a, b]) => [a, -b]).reverse(), top: p.top.map(([a, b]) => [a, -b]).reverse() }]);
const mirrorA = (parts) => parts.flatMap((p) => [p, { ...p, bot: p.bot.map(([a, b]) => [-a, b]).reverse(), top: p.top.map(([a, b]) => [-a, b]).reverse() }]);

function eiffel() {
  const P = [];
  // four legs leaning in to the first platform, then on to the second
  const legs = [];
  const leg = (c0, c1, w0, w1, y0, y1) => taper(c0, c0, w0, w0, w1, w1, y0, y1, 'iron', c1 - c0, c1 - c0);
  legs.push(leg(49, 36, 25, 17, -3, 57)); // ground to the first platform (its inner edges make the big arch)
  legs.push(leg(34, 17, 15, 10, 64, 116));
  mirrorA(mirrorB(legs)).forEach((p) => P.push(p));
  // the arches under the first platform: a lattice band dipping from the legs to the middle
  for (const s of [-1, 1]) {
    for (const [a0, a1, y0] of [[-30, -14, 44], [-14, 14, 50], [14, 30, 44]]) {
      P.push(box(a0, a1, s * 36.5 - 1, s * 36.5 + 1, y0, 57, 'iron'));
      P.push(box(s * 36.5 - 1, s * 36.5 + 1, a0, a1, y0, 57, 'iron'));
    }
  }
  P.push(box(-35, 35, -35, 35, 57, 64, 'deck'));
  P.push(box(-21, 21, -21, 21, 115.7, 120, 'deck'));
  P.push(taper(0, 0, 26, 26, 17, 17, 120, 200, 'iron'));
  P.push(taper(0, 0, 17, 17, 11, 11, 200, 276, 'iron'));
  P.push(box(-8.5, 8.5, -8.5, 8.5, 276, 282, 'deck'));
  P.push(taper(0, 0, 8, 8, 4, 4, 282, 300, 'iron'));
  P.push(ngon(0, 0, 1.2, 0.4, 300, 324, 'iron', 6));
  return P;
}

function arc() {
  // a = across the arch (45 m), b = through it along the Champs-Elysees (22 m)
  const half = [
    box(-22.5, -7.3, -11, -4.2, -3, 29.2, 'stone'), // pier, front of the side arch
    box(-22.5, -7.3, 4.2, 11, -3, 29.2, 'stone'), // pier, behind the side arch
    box(-22.5, -7.3, -4.2, 4.2, 18.7, 29.2, 'stone'), // over the side arch
    box(-22.5, -7.3, -4.2, -2.8, 16.2, 18.7, 'stone'), // its rounded top, roughly
    box(-22.5, -7.3, 2.8, 4.2, 16.2, 18.7, 'stone'),
    box(-7.3, -5.2, -11, 11, 23.5, 29.2, 'stone'), // the main arch's rounded top
    box(-5.2, -3.0, -11, 11, 27, 29.2, 'stone'),
  ];
  return [...mirrorA(half), box(-22.5, 22.5, -11, 11, 29.2, 47, 'stone'), box(-23.3, 23.3, -11.8, 11.8, 47, 50, 'stone')];
}

function notreDame() {
  // a = along the nave towards the apse (east), b = across
  return [
    box(-50, 44, -20, 20, -3, 20, 'stone'), // aisles
    box(-50, 44, -7, 7, 20, 33, 'stone'), // nave walls
    gableA(-50, 44, -7.5, 7.5, 33, 43, 'roof'),
    box(-2, 12, -24, 24, -3, 33, 'stone'), // transept
    gableB(-2, 12, -24, 24, 33, 43, 'roof'),
    ngon(44, 0, 20, 20, -3, 20, 'stone', 12), // apse
    ngon(44, 0, 7, 7, 20, 33, 'stone', 12),
    ngon(44, 0, 7.5, 0.3, 33, 43, 'roof', 12),
    box(-64, -50, -20, 20, -3, 45, 'stone'), // west front
    box(-64, -50, -20, -5, 45, 69, 'stone'), // the two towers
    box(-64, -50, 5, 20, 45, 69, 'stone'),
    box(-64.8, -49.2, -20.8, -4.2, 66, 69, 'stone'),
    box(-64.8, -49.2, 4.2, 20.8, 66, 69, 'stone'),
    ngon(5, 0, 3.5, 3, 43, 56, 'roof', 8), // the spire
    ngon(5, 0, 3, 0.15, 56, 96, 'roof', 8),
  ];
}

function sacreCoeur() {
  // a = north (the entrance faces south, down the hill)
  const P = [
    box(-35, 30, -20, 20, -12, 28, 'white'),
    box(-45, -35, -12, 12, -12, 20, 'white'), // portico
    gableB(-45, -35, -12.5, 12.5, 20, 25, 'white'),
    ngon(-5, 0, 14, 14, 28, 52, 'white'), // drum
    ...dome(-5, 0, 16, 52, 'white', 5, 1.05),
    ngon(-5, 0, 3, 3, 68, 77, 'white', 8), // lantern
    ngon(-5, 0, 3.2, 0.3, 77, 84, 'white', 8),
    box(33, 45, -6, 6, -12, 60, 'white'), // campanile
    ngon(39, 0, 5, 5, 60, 64, 'white', 12),
    ...dome(39, 0, 5, 64, 'white', 3, 1.2),
    ngon(39, 0, 1.5, 0.2, 70, 78, 'white', 6),
  ];
  for (const [a, b] of [[-30, -15], [-30, 15], [20, -15], [20, 15]]) {
    P.push(ngon(a, b, 5, 5, 28, 36, 'white', 12));
    P.push(...dome(a, b, 5.5, 36, 'white', 3, 1.3));
  }
  return P;
}

function pyramid() {
  const h = 17.7;
  const pt = [[0, 0], [0, 0], [0, 0], [0, 0]];
  return [{ bot: [[-h, -h], [h, -h], [h, h], [-h, h]], top: pt, y0: 0, y1: 21.6, mat: 'glass' }];
}

function montparnasse() {
  // a lens: flat ends, gently bowed long sides (61.6 x 39 m)
  const n = 9; const L = 30.8; const W = 19.5;
  const side = Array.from({ length: n }, (_, i) => { const t = -1 + (2 * i) / (n - 1); return [t * L, W * Math.sqrt(1 - 0.62 * t * t)]; });
  const ring = [...side.map(([a, b]) => [a, -b]), ...side.slice().reverse()];
  return [{ bot: ring, top: ring, y0: -3, y1: 210, mat: 'tower' }, { bot: ring.map(([a, b]) => [a * 0.9, b * 0.85]), top: ring.map(([a, b]) => [a * 0.9, b * 0.85]), y0: 210, y1: 214, mat: 'deck' }];
}

export const LANDMARKS = [
  { id: 'eiffel', name: 'Eiffel Tower', lon: 2.29448, lat: 48.85826, bearing: 44, build: eiffel },
  { id: 'arc', name: 'Arc de Triomphe', lon: 2.29504, lat: 48.87378, bearing: 25, build: arc },
  { id: 'notredame', name: 'Notre-Dame', lon: 2.34991, lat: 48.85297, bearing: 116, build: notreDame },
  { id: 'sacrecoeur', name: 'Sacre-Coeur', lon: 2.34302, lat: 48.88677, bearing: 356, build: sacreCoeur },
  { id: 'pyramid', name: 'Louvre Pyramid', lon: 2.33585, lat: 48.86101, bearing: 111, build: pyramid },
  { id: 'montparnasse', name: 'Tour Montparnasse', lon: 2.32198, lat: 48.84211, bearing: 39, build: montparnasse },
];

// Every landmark's prisms in game coordinates: { mat, y0, y1, bot: [[x, z]...], top: [[x, z]...] }.
export function landmarkParts(meta, groundAt) {
  const S = meta.scale; const k = Math.cos((meta.lat0 * Math.PI) / 180) * 111320 * S;
  const out = [];
  for (const L of LANDMARKS) {
    const cx = (L.lon - meta.lon0) * k; const cz = -(L.lat - meta.lat0) * 110540 * S;
    const th = (L.bearing * Math.PI) / 180; const sa = Math.sin(th); const ca = Math.cos(th);
    const g = groundAt(cx, cz);
    const xz = ([a, b]) => [cx + S * (a * sa + b * ca), cz + S * (-a * ca + b * sa)];
    for (const p of L.build()) {
      out.push({ id: L.id, mat: p.mat, y0: g + p.y0 * S, y1: g + p.y1 * S, ground: p.y0 <= 0, bot: p.bot.map(xz), top: p.top.map(xz) });
    }
  }
  return out;
}

// Collision slabs for the hit test: each prism cut into bands, each band the convex hull of
// its outline at the band's bottom and top (so leaning and tapering parts stay covered).
export function landmarkSolids(parts, band = 14) {
  const out = [];
  for (const p of parts) {
    const same = p.bot.every(([x, z], i) => Math.abs(x - p.top[i][0]) < 0.01 && Math.abs(z - p.top[i][1]) < 0.01);
    const n = same ? 1 : Math.max(1, Math.ceil((p.y1 - p.y0) / band));
    const at = (t) => p.bot.map(([x, z], i) => [x + (p.top[i][0] - x) * t, z + (p.top[i][1] - z) * t]);
    for (let k = 0; k < n; k++) {
      const hull = convexHull([...at(k / n), ...at((k + 1) / n)]);
      const y0 = p.y0 + ((p.y1 - p.y0) * k) / n; const y1 = p.y0 + ((p.y1 - p.y0) * (k + 1)) / n;
      out.push({ ring: hull.flat(), bottom: k === 0 && p.ground ? -1e9 : y0, top: y1 });
    }
  }
  return out;
}

function convexHull(pts) {
  const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = []; const hi = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 1e-9) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 1e-9) hi.pop(); hi.push(p); }
  const h = lo.slice(0, -1).concat(hi.slice(0, -1));
  return h.length >= 3 ? h : [P[0], P[P.length - 1], [P[0][0] + 0.1, P[0][1] + 0.1]];
}
