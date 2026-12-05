// Hand-made Paris landmarks (the OpenStreetMap versions are left out of the bake).
// Plain data, no Three.js: each landmark is a list of prisms in real metres round its centre,
// turned to its bearing and scaled like the rest of the city. paris-scene draws them
// (landmarks-scene.js), paris.js collides with them.
//
// A prism: { bot: [[a, b, y?]...], top: [[a, b, y?]...], y0, y1, mat, faces?, capTop?, capBot? }
// a = along the landmark's bearing, b = to its right; a corner's own y (3rd value) overrides
// y0 / y1, which gives sloped and curved parts (round arches, flying buttresses, lean-to roofs).
// faces: a material per side (side i runs from corner i to corner i+1); null = mat.

const rect = (a0, a1, b0, b1) => [[a0, b0], [a1, b0], [a1, b1], [a0, b1]];
// box faces in side order: -b, +a, +b, -a
const box = (a0, a1, b0, b1, y0, y1, mat, extra) => ({ bot: rect(a0, a1, b0, b1), top: rect(a0, a1, b0, b1), y0, y1, mat, ...extra });
const F = ({ nb = null, pa = null, pb = null, na = null }) => [nb, pa, pb, na];
const taper = (ca, cb, w0, d0, w1, d1, y0, y1, mat, extra) => ({
  bot: rect(ca - w0 / 2, ca + w0 / 2, cb - d0 / 2, cb + d0 / 2), top: rect(ca - w1 / 2, ca + w1 / 2, cb - d1 / 2, cb + d1 / 2), y0, y1, mat, ...extra,
});
const ngon = (ca, cb, r0, r1, y0, y1, mat, n = 16, extra) => {
  const ring = (r) => Array.from({ length: n }, (_, i) => [ca + r * Math.cos(((i + 0.5) / n) * 2 * Math.PI), cb + r * Math.sin(((i + 0.5) / n) * 2 * Math.PI)]);
  return { bot: ring(r0), top: ring(r1), y0, y1, mat, ...extra };
};
// a dome; stretch > 1 makes it taller than a half sphere (Sacre-Coeur's egg shape)
const dome = (ca, cb, r, y0, mat, bands = 6, stretch = 1, n = 16) => {
  const out = [];
  for (let k = 0; k < bands; k++) {
    const t0 = (k / bands) * Math.PI / 2; const t1 = ((k + 1) / bands) * Math.PI / 2;
    out.push(ngon(ca, cb, r * Math.cos(t0), Math.max(0.12, r * Math.cos(t1)), y0 + r * stretch * Math.sin(t0), y0 + r * stretch * Math.sin(t1), mat, n));
  }
  return out;
};
// pitched roofs: ridge along a / along b
const gableA = (a0, a1, b0, b1, y0, y1, mat, extra) => {
  const m = (b0 + b1) / 2;
  return { bot: rect(a0, a1, b0, b1), top: [[a0, m], [a1, m], [a1, m], [a0, m]], y0, y1, mat, ...extra };
};
const gableB = (a0, a1, b0, b1, y0, y1, mat, extra) => {
  const m = (a0 + a1) / 2;
  return { bot: rect(a0, a1, b0, b1), top: [[m, b0], [m, b0], [m, b1], [m, b1]], y0, y1, mat, ...extra };
};
// Slices under a curve: s runs s0..s1 (along a, or along b if alongB), t0..t1 across;
// each slice goes from bottom(s) up to top(s).
function curveFill(s0, s1, t0, t1, bottom, top, mat, n = 14, alongB = false, extra) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const u0 = s0 + ((s1 - s0) * k) / n; const u1 = s0 + ((s1 - s0) * (k + 1)) / n;
    const P = (s, t, y) => (alongB ? [t, s, y] : [s, t, y]);
    out.push({
      bot: [P(u0, t0, bottom(u0)), P(u1, t0, bottom(u1)), P(u1, t1, bottom(u1)), P(u0, t1, bottom(u0))],
      top: [P(u0, t0, top(u0)), P(u1, t0, top(u1)), P(u1, t1, top(u1)), P(u0, t1, top(u0))],
      y0: 0, y1: 0, mat, ...extra,
    });
  }
  return out;
}
// the masonry over a round arch (springing at ys) up to yTop
const roundArch = (s0, s1, t0, t1, ys, yTop, mat, n = 14, alongB = false, extra) => {
  const c = (s0 + s1) / 2; const r = (s1 - s0) / 2;
  return curveFill(s0, s1, t0, t1, (s) => ys + Math.sqrt(Math.max(0, r * r - (s - c) * (s - c))), () => yTop, mat, n, alongB, extra);
};

// moving parts round (a reflection flips the corner order, so faces are re-indexed)
function xf(parts, fn, flip = false) {
  return parts.map((p) => {
    const m = p.bot.length;
    let bot = p.bot.map(fn); let top = p.top.map(fn); let faces = p.faces;
    if (flip) { bot = bot.reverse(); top = top.reverse(); if (faces) faces = faces.map((_, i) => p.faces[(2 * m - 2 - i) % m]); }
    return { ...p, bot, top, faces };
  });
}
const mirrorA = (parts) => [...parts, ...xf(parts, ([a, b, ...r]) => [-a, b, ...r], true)];
const mirrorB = (parts) => [...parts, ...xf(parts, ([a, b, ...r]) => [a, -b, ...r], true)];
const swapAB = (parts) => xf(parts, ([a, b, ...r]) => [b, a, ...r], true);
const turn = (parts, deg, ca = 0, cb = 0) => {
  const c = Math.cos((deg * Math.PI) / 180); const s = Math.sin((deg * Math.PI) / 180);
  return xf(parts, ([a, b, ...r]) => [ca + a * c - b * s, cb + a * s + b * c, ...r]);
};
const lerpTable = (tab) => (y) => {
  if (y <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) if (y <= tab[i][0]) { const [y0, v0] = tab[i - 1]; const [y1, v1] = tab[i]; return v0 + ((v1 - v0) * (y - y0)) / (y1 - y0); }
  return tab[tab.length - 1][1];
};

// ---------------------------------------------------------------------------
// Eiffel Tower: four curved lattice legs, the big arches, three floors, the mast.
function eiffel() {
  const P = [];
  // outer half-width and leg thickness by height (the tower's curve)
  const W = lerpTable([[0, 62.5], [20, 53], [40, 44], [57, 37], [85, 28.5], [116, 21], [150, 16.2], [200, 12], [240, 10], [276, 8.5]]);
  const T = lerpTable([[0, 25], [57, 15.5], [116, 10]]);
  const leg = [];
  const post = (cx, cz, ex, ez, c, y) => ({ x0: Math.min(cx - ex * c, cx + ex * 0.25), x1: Math.max(cx - ex * c, cx + ex * 0.25), z0: Math.min(cz - ez * c, cz + ez * 0.25), z1: Math.max(cz - ez * c, cz + ez * 0.25), y });
  const legSegs = [[-3, 8, 18, 28, 38, 48, 57], [64, 76, 88, 100, 110, 116]];
  for (const ys of legSegs) {
    for (let k = 0; k < ys.length - 1; k++) {
      const y0 = Math.max(0, ys[k]); const y1 = ys[k + 1];
      const sq = (y) => { const w = W(y); const t = T(y); return { i: w - t, o: w }; };
      const A = sq(y0); const B = sq(y1);
      leg.push({ bot: rect(A.i, A.o, A.i, A.o), top: rect(B.i, B.o, B.i, B.o), y0: ys[k], y1, mat: 'iron' });
      // the four corner girders of the leg
      const c0 = 2.4 - y0 / 60; const c1 = 2.4 - y1 / 60;
      for (const [fx, fz] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const ex = fx ? 1 : -1; const ez = fz ? 1 : -1;
        const p0 = post(fx ? A.o : A.i, fz ? A.o : A.i, ex, ez, c0); const p1 = post(fx ? B.o : B.i, fz ? B.o : B.i, ex, ez, c1);
        leg.push({ bot: rect(p0.x0, p0.x1, p0.z0, p0.z1), top: rect(p1.x0, p1.x1, p1.z0, p1.z1), y0: ys[k], y1, mat: 'ironsolid' });
      }
    }
  }
  // stone feet
  leg.push(box(W(0) - T(0) - 1.2, W(0) + 1.2, W(0) - T(0) - 1.2, W(0) + 1.2, -3, 5, 'stone'));
  P.push(...mirrorA(mirrorB(leg)));

  // The arches between the legs (decorative, in each face): a rib touching the legs, lattice
  // above it up to the first-floor girder.
  const yc = 4; const R = 35; const span = 33.6;
  const arc = (a) => yc + Math.sqrt(Math.max(0, R * R - a * a));
  const face = [
    ...curveFill(-span, span, 36.4, 39, arc, (a) => arc(a) + 1.8, 'ironsolid', 22),
    ...curveFill(-span, span, 36.9, 38.5, (a) => arc(a) + 1.8, () => 50, 'iron', 22),
    box(-36, 36, 36.2, 39.2, 50, 57, 'iron'), // first-floor girder
    box(-36, 36, 36, 39.4, 50, 51, 'ironsolid'),
    box(-36, 36, 36, 39.4, 56, 57, 'ironsolid'),
  ];
  const faces2 = mirrorB(face);
  P.push(...faces2, ...swapAB(faces2));

  // first floor: deck, the gallery round it, two glass pavilions
  P.push(box(-36.5, 36.5, -36.5, 36.5, 57, 58.2, 'deck'));
  const gal = [box(-36.5, 36.5, 35.4, 36.6, 58.2, 64, 'frieze'), box(-36.5, 36.5, 36.6, 37.2, 63.2, 64.4, 'ironsolid')];
  P.push(...mirrorB(gal), ...swapAB(mirrorB(gal)));
  P.push(...mirrorA([box(12, 28, 20, 31, 58.2, 63, 'cabin')]));
  // second floor
  P.push(box(-21.8, 21.8, -21.8, 21.8, 115.7, 116.8, 'deck'));
  const gal2 = [box(-21.8, 21.8, 20.8, 21.8, 116.8, 120.5, 'frieze'), box(-22, 22, 21.8, 22.3, 120, 121, 'ironsolid')];
  P.push(...mirrorB(gal2), ...swapAB(mirrorB(gal2)));
  P.push(box(-12, 12, -12, 12, 116.8, 123, 'cabin'));

  // the top: one shaft, square, curving in
  const shaft = [116, 135, 155, 175, 195, 215, 235, 255, 276];
  for (let k = 0; k < shaft.length - 1; k++) {
    const y0 = shaft[k]; const y1 = shaft[k + 1]; const w0 = W(y0); const w1 = W(y1);
    P.push({ bot: rect(-w0, w0, -w0, w0), top: rect(-w1, w1, -w1, w1), y0, y1, mat: 'iron' });
    const c0 = 2.6 - y0 / 200; const c1 = 2.6 - y1 / 200;
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const r = (w, c) => rect(Math.min(sx * w, sx * (w - c)), Math.max(sx * w, sx * (w - c)), Math.min(sz * w, sz * (w - c)), Math.max(sz * w, sz * (w - c)));
      P.push({ bot: r(w0 + 0.25, c0 + 0.25), top: r(w1 + 0.25, c1 + 0.25), y0, y1, mat: 'ironsolid' });
    }
    if (k % 2 === 1) P.push(box(-w1 - 0.4, w1 + 0.4, -w1 - 0.4, w1 + 0.4, y1 - 0.8, y1, 'ironsolid')); // belts
  }
  // third floor, lantern and mast
  P.push(box(-8.6, 8.6, -8.6, 8.6, 276, 283, 'cabin'));
  P.push(box(-9.4, 9.4, -9.4, 9.4, 283, 284.6, 'deck'));
  P.push(taper(0, 0, 9, 9, 6, 6, 284.6, 295, 'iron'));
  P.push(taper(0, 0, 6.6, 6.6, 3.4, 3.4, 295, 300, 'deck'));
  P.push(ngon(0, 0, 1.1, 0.6, 300, 318, 'antenna', 8));
  P.push(ngon(0, 0, 0.45, 0.15, 318, 330, 'antenna', 6));
  return P;
}

// ---------------------------------------------------------------------------
// Arc de Triomphe: a = across (45 m), b = through it, along the Champs-Elysees (22 m)
function arc() {
  const ys = 29.19 - 7.31; // the main arch springs here
  const ss = 18.68 - 4.22; // the side arches
  const pier = [
    box(-22.5, -7.31, -11, -4.22, -3, 29.19, 'stone'),
    box(-22.5, -7.31, 4.22, 11, -3, 29.19, 'stone'),
    ...roundArch(-4.22, 4.22, -22.5, -7.31, ss, 29.19, 'stone', 10, true, { capBot: 'coffer' }), // side arch
    box(-23, -6.95, -11.5, 11.5, -3, 1.6, 'stone'), // plinth
    box(-22.85, -6.95, -11.35, -4.22, ys, ys + 0.8, 'stone'), // imposts of the main arch
    box(-22.85, -6.95, 4.22, 11.35, ys, ys + 0.8, 'stone'),
    box(-22.75, -7.31, -11.25, -4.22, ss - 0.6, ss, 'stone'), // imposts of the side arch
    box(-22.75, -7.31, 4.22, 11.25, ss - 0.6, ss, 'stone'),
  ];
  // the four sculpture groups on the main faces, on pedestals, and the reliefs above them
  const groups = [
    box(-20, -9.8, 11, 13.2, -3, 2.4, 'stone'),
    box(-19.4, -10.4, 11, 12.6, 2.4, 14.8, 'stone', { faces: F({ pb: 'arcRelief' }) }),
    box(-20.2, -9.6, 11, 11.35, 18.2, 26, 'stone', { faces: F({ pb: 'arcPanel' }) }),
  ];
  const sides = [box(-22.85, -22.5, -8.2, 8.2, 19.6, 26.4, 'stone', { faces: F({ na: 'arcPanel' }) })];
  const half = [...pier, ...mirrorB(groups), ...sides];
  return [
    ...mirrorA(half),
    ...roundArch(-7.31, 7.31, -11, 11, ys, 29.19, 'stone', 16, false, { capBot: 'coffer' }), // main arch
    box(-22.5, 22.5, -11, 11, 29.19, 31, 'stone'), // architrave
    box(-22.6, 22.6, -11.1, 11.1, 31, 35.5, 'stone', { faces: F({ nb: 'arcFrieze', pa: 'arcFrieze', pb: 'arcFrieze', na: 'arcFrieze' }) }),
    box(-23.4, 23.4, -11.9, 11.9, 35.5, 37.4, 'stone'), // cornice
    box(-22.7, 22.7, -11.2, 11.2, 37.4, 46.4, 'stone', { faces: F({ nb: 'arcAttic', pa: 'arcAttic', pb: 'arcAttic', na: 'arcAttic' }) }),
    box(-23.2, 23.2, -11.7, 11.7, 46.4, 48.3, 'stone'),
    box(-22.3, 22.3, -10.8, 10.8, 48.3, 50, 'stone'),
  ];
}

// ---------------------------------------------------------------------------
// Notre-Dame: a = along the nave towards the apse (east), b = across
function notreDame() {
  const P = [
    // west front: buttressed, portals, gallery of kings, rose, the two towers
    box(-64, -52, -20, 20, -3, 43, 'stone', { faces: F({ na: 'ndFront' }) }),
    ...[[-20, -17.6], [-6.4, -4.6], [4.6, 6.4], [17.6, 20]].map(([b0, b1]) => box(-65.3, -64, b0, b1, -3, 41, 'stone')),
    box(-64, -52, -20, -5, 43, 66, 'ndTower'),
    box(-64, -52, 5, 20, 43, 66, 'ndTower'),
    box(-64.5, -51.5, -20.5, -4.5, 66, 68.6, 'stone', { faces: F({ nb: 'ndParapet', pa: 'ndParapet', pb: 'ndParapet', na: 'ndParapet' }) }),
    box(-64.5, -51.5, 4.5, 20.5, 66, 68.6, 'stone', { faces: F({ nb: 'ndParapet', pa: 'ndParapet', pb: 'ndParapet', na: 'ndParapet' }) }),
    box(-64, -60, -5, 5, 43, 47, 'stone'),
    // nave and choir, aisles with lean-to roofs, the steep lead roof
    box(-52, 44, -7.5, 7.5, -3, 33, 'ndSide'),
    box(-52, 44, 7.5, 20, -3, 20, 'ndAisle'),
    box(-52, 44, -20, -7.5, -3, 20, 'ndAisle'),
    { bot: [[-52, 7.5, 20], [44, 7.5, 20], [44, 20.4, 20], [-52, 20.4, 20]], top: [[-52, 7.5, 25], [44, 7.5, 25], [44, 20.4, 20.6], [-52, 20.4, 20.6]], y0: 20, y1: 25, mat: 'roof' },
    { bot: [[-52, -20.4, 20], [44, -20.4, 20], [44, -7.5, 20], [-52, -7.5, 20]], top: [[-52, -20.4, 20.6], [44, -20.4, 20.6], [44, -7.5, 25], [-52, -7.5, 25]], y0: 20, y1: 25, mat: 'roof' },
    gableA(-52, 44, -7.9, 7.9, 33, 43.5, 'roof'),
    // transept with its rose windows
    box(-1, 13, -24, 24, -3, 33, 'ndSide', { faces: F({ nb: 'ndRose', pb: 'ndRose' }) }),
    gableB(-1, 13, -24.3, 24.3, 33, 43.5, 'roof', { faces: F({ nb: 'stone', pb: 'stone' }) }),
    // apse
    ngon(44, 0, 20, 20, -3, 20, 'ndAisle', 14),
    ngon(44, 0, 20.4, 7.6, 20, 25, 'roof', 14),
    ngon(44, 0, 7.5, 7.5, 20, 33, 'ndSide', 14),
    ngon(44, 0, 7.9, 0.3, 33, 43.5, 'roof', 14),
    // the spire at the crossing
    ngon(6, 0, 4.8, 4.8, 43, 48, 'roof', 8),
    ngon(6, 0, 3.8, 3.6, 48, 58, 'spire', 8),
    ngon(6, 0, 3.6, 0.12, 58, 93, 'roof', 8),
    ngon(6, 0, 0.5, 0.05, 93, 96, 'roof', 4),
  ];
  for (const [a, b] of [[2, 4], [10, 4], [2, -4], [10, -4]]) P.push(ngon(a, b, 0.9, 0.05, 43, 55, 'roof', 4));
  // flying buttresses: a pier with a pinnacle, a sloping strut up to the nave wall
  const flyer = (from, to) => [
    box(from, from + 3.4, -1.3, 1.3, -3, 27, 'stone'),
    ngon(from + 1.7, 0, 1.6, 0.08, 27, 34, 'stone', 4),
    ...curveFill(from, to, -0.6, 0.6, (s) => 24 + ((s - from) / (to - from)) * 5.2 - Math.sin(((s - from) / (to - from)) * Math.PI) * 1.4, (s) => 26 + ((s - from) / (to - from)) * 5.5, 'stone', 4),
  ];
  const along = flyer(20, 7.5); // built along +a (pier at 20, strut in to the wall at 7.5), then turned into place
  for (const a of [-46, -37, -28, -19, 18, 26, 34]) {
    P.push(...turn(along, 90, a, 0)); // pointing to +b
    P.push(...turn(along, -90, a, 0));
  }
  for (const ang of [-60, -30, 0, 30, 60]) P.push(...turn(along, ang, 44, 0));
  // pinnacles along the aisle walls
  for (let a = -48; a <= 40; a += 9.5) for (const s of [-1, 1]) P.push(ngon(a, s * 20.2, 0.6, 0.05, 20, 24, 'stone', 4));
  return P;
}

// ---------------------------------------------------------------------------
// Sacre-Coeur: a = north (the entrance faces south, down the hill), white travertine
function sacreCoeur() {
  const P = [
    box(-50, 46, -25, 25, -14, 1, 'white'), // terrace
    box(-36, 18, -16, 16, -2, 26, 'scWall'), // nave
    box(-16, 2, -22, 22, -2, 24, 'scWall'), // transept
    ngon(18, 0, 16, 16, -2, 24, 'scWall', 18),
    ...dome(18, 0, 16, 24, 'white', 4, 0.45, 18), // apse half-dome
    box(-14, 0, -10, 10, 24, 33, 'scWall'), // under the dome
    // the main dome: drum with its colonnade, egg-shaped dome, lantern
    ngon(-7, 0, 11, 11, 33, 50, 'scDrum', 24),
    ngon(-7, 0, 12, 12, 50, 51.6, 'white', 24),
    ...dome(-7, 0, 11.6, 51.6, 'white', 8, 1.6, 24),
    ngon(-7, 0, 3, 3, 69, 75, 'scLantern', 12),
    ngon(-7, 0, 3.4, 3.4, 75, 75.8, 'white', 12),
    ...dome(-7, 0, 3.2, 75.8, 'white', 4, 1.4, 12),
    ngon(-7, 0, 0.5, 0.08, 80, 84, 'white', 6),
    // the campanile at the back
    box(33, 45, -6, 6, -2, 58, 'scBell'),
    box(32.4, 45.6, -6.6, 6.6, 58, 59.6, 'white'),
    ngon(39, 0, 4.8, 4.8, 59.6, 64, 'scLanternS', 16),
    ...dome(39, 0, 5, 64, 'white', 5, 1.5, 16),
    ngon(39, 0, 1, 1, 71.5, 74, 'white', 8),
    ngon(39, 0, 0.6, 0.06, 74, 80, 'white', 6),
    // portico: three arches, attic, the two bronze riders on top
    box(-46, -36, -13, -10.5, -2, 10, 'white'),
    box(-46, -36, -5.5, -3, -2, 10, 'white'),
    box(-46, -36, 3, 5.5, -2, 10, 'white'),
    box(-46, -36, 10.5, 13, -2, 10, 'white'),
    ...roundArch(-10.5, -5.5, -46, -36, 10, 18, 'white', 8, true),
    ...roundArch(-3, 3, -46, -36, 10, 18, 'white', 8, true),
    ...roundArch(5.5, 10.5, -46, -36, 10, 18, 'white', 8, true),
    box(-46.4, -35.6, -13.4, 13.4, 18, 19.8, 'white'),
    box(-46, -36, -13, 13, 19.8, 23, 'white'),
    gableB(-46.2, -35.8, -6, 6, 23, 26.5, 'white'),
    box(-47, -43, -13, -9, 23, 25, 'white'), box(-47, -43, 9, 13, 23, 25, 'white'),
    box(-46.4, -43.6, -12, -10, 25, 30, 'bronze'), box(-46.4, -43.6, 10, 12, 25, 30, 'bronze'),
  ];
  // radiating chapels round the apse
  for (const ang of [-70, -25, 25, 70]) {
    const c = (ang * Math.PI) / 180; const a = 18 + 16 * Math.cos(c); const b = 16 * Math.sin(c);
    P.push(ngon(a, b, 5, 5, -2, 19, 'scWall', 12), ...dome(a, b, 5, 19, 'white', 3, 0.8, 12));
  }
  // four small domes round the big one
  for (const [a, b] of [[-24, -13], [-24, 13], [10, -13], [10, 13]]) {
    P.push(ngon(a, b, 3.6, 3.6, 26, 33, 'scLanternS', 12));
    P.push(...dome(a, b, 3.9, 33, 'white', 5, 1.6, 12));
    P.push(ngon(a, b, 0.9, 0.9, 39.2, 41.2, 'white', 8), ngon(a, b, 0.4, 0.05, 41.2, 44, 'white', 6));
  }
  return P;
}

// ---------------------------------------------------------------------------
function pyramid() {
  const h = 17.71;
  const apex = [[0, 0], [0, 0], [0, 0], [0, 0]];
  return [
    box(-h - 0.4, h + 0.4, -h - 0.4, h + 0.4, -1, 0.35, 'steel'),
    { bot: rect(-h, h, -h, h), top: apex, y0: 0.35, y1: 21.64, mat: 'pyr' },
  ];
}

// the three little glass pyramids round it (7.9 m square, 5 m high)
function smallPyramid() {
  const h = 3.95;
  return [
    box(-h - 0.25, h + 0.25, -h - 0.25, h + 0.25, -1, 0.25, 'steel'),
    { bot: rect(-h, h, -h, h), top: [[0, 0], [0, 0], [0, 0], [0, 0]], y0: 0.25, y1: 5, mat: 'pyrSmall' },
  ];
}

// ---------------------------------------------------------------------------
function montparnasse() {
  // a lens: flat ends, gently bowed long sides (61.6 x 39 m)
  const n = 11; const L = 30.8; const Wd = 19.5;
  const side = Array.from({ length: n }, (_, i) => { const t = -1 + (2 * i) / (n - 1); return [t * L, Wd * Math.sqrt(1 - 0.62 * t * t)]; });
  const ring = [...side.map(([a, b]) => [a, -b]), ...side.slice().reverse()];
  const sc = (k, kb = k) => ring.map(([a, b]) => [a * k, b * kb]);
  return [
    { bot: ring, top: ring, y0: -3, y1: 197, mat: 'tower' },
    { bot: sc(1.004), top: sc(1.004), y0: 197, y1: 210, mat: 'towerTop' },
    { bot: sc(1.012), top: sc(1.012), y0: 209.2, y1: 210.4, mat: 'steel' },
    { bot: sc(0.86, 0.8), top: sc(0.86, 0.8), y0: 210.4, y1: 214, mat: 'towerTop' },
    box(-6, 6, -4, 4, 214, 218, 'steel'),
    ngon(0, 0, 0.9, 0.4, 218, 232, 'antenna', 8),
  ];
}

// ---------------------------------------------------------------------------
// Classical helpers: a row of columns, a hipped roof
const column = (a, b, r, y0, y1, mat = 'column') => [ngon(a, b, r * 1.25, r * 1.25, y0, y0 + 0.8, 'stone', 8), ngon(a, b, r, r * 0.88, y0 + 0.8, y1 - 1, mat, 10), box(a - r * 1.3, a + r * 1.3, b - r * 1.3, b + r * 1.3, y1 - 1, y1, 'stone')];
const colRow = (a0, a1, b, n, r, y0, y1, alongB = false) => Array.from({ length: n }, (_, i) => { const t = a0 + ((a1 - a0) * i) / (n - 1); return alongB ? column(b, t, r, y0, y1) : column(t, b, r, y0, y1); }).flat();
const hipped = (a0, a1, b0, b1, y0, y1, inset, mat, extra) => ({ bot: rect(a0, a1, b0, b1), top: rect(a0 + inset, a1 - inset, b0 + inset, b1 - inset), y0, y1, mat, ...extra });

// Les Invalides: the gilded dome church (a = north, the portico faces south)
function invalides() {
  const P = [
    box(-30, 30, -27, 27, -3, 28, 'classicWall'),
    box(-31, 31, -28, 28, 28, 30, 'stone'),
    box(-36, -30, -13, 13, -3, 1, 'stone'), // steps
    box(-34, -30, -11, 11, 1, 25, 'classicWall'),
    ...colRow(-11, 11, -35, 6, 0.75, 1, 25, true),
    box(-35.5, -30, -12, 12, 25, 27.5, 'stone'),
    gableA(-35.5, -30, -12.5, 12.5, 27.5, 33, 'stone', { faces: F({ na: 'pediment' }) }),
    ngon(0, 0, 17, 17, 28, 34, 'stone', 24),
    ngon(0, 0, 14.5, 14.5, 34, 47, 'drumWall', 24),
    ngon(0, 0, 15.6, 15.6, 47, 49.6, 'stone', 24),
    ...dome(0, 0, 14.2, 49.6, 'gilt', 8, 1.58, 24),
    ngon(0, 0, 3.2, 3.2, 72, 79, 'gold', 8),
    ngon(0, 0, 3.6, 3.6, 79, 80, 'gold', 8),
    ngon(0, 0, 3, 0.2, 80, 100, 'gold', 8),
    ngon(0, 0, 0.35, 0.2, 100, 107, 'gold', 6),
  ];
  for (let k = 0; k < 16; k++) { const t = ((k + 0.5) / 16) * Math.PI * 2; P.push(...column(16 * Math.cos(t), 16 * Math.sin(t), 0.55, 34, 47)); }
  for (const [a, b] of [[-20, -20], [-20, 20], [20, -20], [20, 20]]) P.push(ngon(a, b, 4.2, 4.2, 30, 33, 'stone', 12), ...dome(a, b, 4.2, 33, 'roof', 4, 1.1, 12));
  return P;
}

// Pantheon: a Greek cross, the deep portico (facing west), the dome on its ring of columns
function pantheon() {
  const P = [
    box(-40, 48, -19, 19, -3, 24, 'blindWall'),
    box(-12, 28, -42, 42, -3, 24, 'blindWall'),
    box(-41, 49, -20, 20, 24, 26, 'stone'), box(-13, 29, -43, 43, 24, 26, 'stone'),
    box(-58, -40, -22, 22, -3, 1.5, 'stone'),
    ...colRow(-19, 19, -55, 6, 0.95, 1.5, 21),
    ...colRow(-19, 19, -50.5, 6, 0.95, 1.5, 21),
    ...colRow(-46, -42, -19, 2, 0.95, 1.5, 21, false), ...colRow(-46, -42, 19, 2, 0.95, 1.5, 21, false),
    box(-56.5, -40, -20.5, 20.5, 21, 24.5, 'stone'),
    gableA(-56.5, -40, -21, 21, 24.5, 31.5, 'stone', { faces: F({ na: 'pediment' }) }),
    box(-3, 21, -12, 12, 24, 35, 'blindWall'),
    ngon(9, 0, 14, 14, 35, 48, 'blindWall', 24),
    ngon(9, 0, 17.4, 17.4, 47, 49, 'stone', 32),
    ngon(9, 0, 15, 15, 49, 55, 'drumWall', 24),
    ...dome(9, 0, 14, 55, 'roof', 7, 1.05, 24),
    ngon(9, 0, 3, 3, 69.5, 77, 'scLantern', 12),
    ...dome(9, 0, 3.3, 77, 'roof', 3, 1, 12),
    ngon(9, 0, 0.4, 0.1, 80, 83, 'roof', 6),
  ];
  for (let k = 0; k < 28; k++) { const t = ((k + 0.5) / 28) * Math.PI * 2; P.push(...column(9 + 16.4 * Math.cos(t), 16.4 * Math.sin(t), 0.55, 35, 47)); }
  return P;
}

// Opera Garnier: the gilded front (facing south-south-east, +a), the green dome over the hall, the stage roof with Apollo
function opera() {
  const P = [
    box(50, 72, -34, 34, -3, 31, 'classicWall', { faces: F({ pa: 'operaFront' }) }),
    box(51, 71, -31, 31, 31, 36, 'stone'),
    box(72, 76, -34, 34, -3, 1, 'stone'),
    ...dome(61, -32, 4.5, 31, 'copper', 4, 1.2, 12), ...dome(61, 32, 4.5, 31, 'copper', 4, 1.2, 12),
    box(69, 72, -33, -29, 36, 41, 'gold'), box(69, 72, 29, 33, 36, 41, 'gold'),
    box(18, 50, -31, 31, -3, 33, 'classicWall'),
    hipped(18, 50, -31, 31, 33, 37, 4, 'copper'),
    ngon(4, 0, 27, 27, -3, 33, 'classicWall', 24),
    ...dome(4, 0, 25, 33, 'copper', 6, 0.42, 24),
    ngon(4, 0, 4, 2.5, 43.5, 47, 'gold', 12), ngon(4, 0, 2.2, 0.3, 47, 51, 'gold', 8),
    box(-36, -12, -30, 30, -3, 44, 'classicWall'),
    gableA(-36, -12, -30.5, 30.5, 44, 58, 'copper', { faces: F({ pa: 'stone', na: 'stone' }) }),
    box(-13.5, -11, -1.5, 1.5, 58, 65, 'gold'), // Apollo with his lyre
    box(-13, -10.5, -31, -28, 44, 50, 'gold'), box(-13, -10.5, 28, 31, 44, 50, 'gold'), // the Pegasi
    box(-74, -36, -38, 38, -3, 28, 'classicWall'),
    hipped(-74, -36, -38, 38, 28, 32, 3, 'roof'),
  ];
  for (const s of [-1, 1]) P.push(ngon(-2, s * 44, 11, 11, -3, 24, 'classicWall', 16), ...dome(-2, s * 44, 11, 24, 'copper', 4, 0.55, 16));
  return P;
}

// Grand Palais: the glass barrel vault over the nave (a = north), the glass dome, the colonnade facing east
function grandPalais() {
  const vault = (r, h) => (s) => 20 + h * Math.sqrt(Math.max(0, 1 - (s / r) * (s / r)));
  const vN = vault(30, 24); const vW = vault(25, 20);
  return [
    box(-102, 102, -31, 31, -3, 20, 'classicWall'),
    box(-110, 110, 31, 41, -3, 22, 'colonnadeWall'),
    box(-110, 110, 30, 42, 22, 24.5, 'stone'),
    box(-22, 22, 41, 49, -3, 30, 'classicWall'),
    box(-23, 23, 40, 50, 30, 32, 'stone'),
    box(-26, 26, -80, -31, -3, 20, 'classicWall'),
    ...curveFill(-30, 30, -102, 102, (s) => vN(s) - 0.9, vN, 'steel', 16, true, { capTop: 'glassVault', capBot: 'glassVault' }),
    ...curveFill(-25, 25, -80, -28, (s) => vW(s) - 0.9, vW, 'steel', 14, false, { capTop: 'glassVault', capBot: 'glassVault' }),
    ngon(0, 0, 21, 21, 20, 38, 'glassVault', 16),
    ...dome(0, 0, 21, 38, 'glassVault', 6, 0.75, 16),
    ngon(0, 0, 2.2, 2.2, 53.5, 57, 'steel', 8), ngon(0, 0, 0.3, 0.2, 57, 66, 'steel', 6),
    box(104, 110, 35, 40, 24.5, 32, 'bronze'), box(-110, -104, 35, 40, 24.5, 32, 'bronze'), // the quadrigas
  ];
}

// Sainte-Chapelle: a glass cage of tall windows, steep roof, slender spire (a = east)
function sainteChapelle() {
  const P = [
    box(-18, 12, -8.5, 8.5, -3, 34, 'chapelWall'),
    ngon(12, 0, 8.5, 8.5, -3, 34, 'chapelWall', 10),
    gableA(-18, 12, -9, 9, 34, 44, 'roof', { faces: F({ na: 'stone' }) }),
    ngon(12, 0, 9, 0.3, 34, 44, 'roof', 10),
    box(-21.5, -18, -8.5, 8.5, -3, 34, 'stone', { faces: F({ na: 'chapelFront' }) }),
    gableA(-21.5, -18, -8.5, 8.5, 34, 42, 'stone'),
    ngon(1, 0, 2.6, 2.4, 44, 52, 'spire', 8), ngon(1, 0, 2.4, 0.08, 52, 75, 'roof', 8),
  ];
  for (const s of [-1, 1]) P.push(ngon(-20, s * 8.6, 1.9, 1.9, -3, 38, 'stone', 8), ngon(-20, s * 8.6, 2, 0.1, 38, 46, 'stone', 8));
  for (let a = -16.5; a <= 10.5; a += 4.5) for (const s of [-1, 1]) P.push(box(a - 0.7, a + 0.7, s * 8.5 - (s < 0 ? 1.6 : 0), s * 8.5 + (s > 0 ? 1.6 : 0), -3, 32, 'stone'), ngon(a, s * 9.3, 0.8, 0.05, 32, 37, 'stone', 4));
  return P;
}

// Tour Saint-Jacques: a flamboyant Gothic bell tower with corner buttresses and St James on top
function tourSaintJacques() {
  const P = [box(-5.5, 5.5, -5.5, 5.5, -3, 48, 'gothicPanel'), box(-6, 6, -6, 6, 48, 50, 'stone', { faces: F({ nb: 'ndParapet', pa: 'ndParapet', pb: 'ndParapet', na: 'ndParapet' }) })];
  for (const [a, b] of [[-5.5, -5.5], [-5.5, 5.5], [5.5, -5.5], [5.5, 5.5]]) P.push(box(a - 1, a + 1, b - 1, b + 1, -3, 47, 'stone'), ngon(a, b, 1.1, 0.06, 47, 54, 'stone', 6));
  P.push(ngon(4.5, 4.5, 2, 2, 50, 54, 'stone', 8), box(3.8, 5.2, 3.8, 5.2, 54, 58.5, 'stone'));
  return P;
}

// Hotel de Ville: neo-Renaissance, tall slate roofs, corner pavilions, the central belfry (front faces west, -b)
function hotelDeVille() {
  const P = [
    box(-72, 72, -44, 44, -3, 21, 'renWall'),
    hipped(-72, 72, -44, 44, 21, 31, 8, 'slate'),
    box(-11, 11, -48, -36, -3, 26, 'renWall'),
    hipped(-11, 11, -48, -36, 26, 37, 4.5, 'slate'),
    box(-3.2, 3.2, -45.2, -38.8, 37, 43, 'clock'),
    ngon(0, -42, 3.6, 3.6, 43, 44.5, 'stone', 8),
    ...dome(0, -42, 3.4, 44.5, 'slate', 4, 1.5, 8),
    ngon(0, -42, 0.9, 0.9, 49.5, 52, 'gold', 6), ngon(0, -42, 0.5, 0.05, 52, 56, 'gold', 6),
  ];
  for (const [a, b] of [[-66, -38], [-66, 38], [66, -38], [66, 38]]) {
    P.push(box(a - 7, a + 7, b - 7, b + 7, -3, 24, 'renWall'), taper(a, b, 14, 14, 3, 3, 24, 40, 'slate'), ngon(a, b, 0.4, 0.05, 40, 45, 'gold', 6));
  }
  for (const a of [-38, 38]) P.push(box(a - 8, a + 8, -47, -40, -3, 23, 'renWall'), taper(a, -43.5, 16, 7, 6, 1, 23, 32, 'slate'));
  return P;
}

// Centre Pompidou: glass box in a white steel cage, coloured pipes on the east side, the red escalator tube on the west
function pompidou() {
  const P = [box(-83, 83, -29, 29, -3, 42, 'pompidou'), box(-84, 84, -30, 30, 42, 43.5, 'whiteSteel')];
  for (let a = -83; a <= 83.1; a += 12.75) for (const s of [-1, 1]) P.push(box(a - 0.6, a + 0.6, s * 29 - (s < 0 ? 3 : 0), s * 29 + (s > 0 ? 3 : 0), -3, 44, 'whiteSteel'));
  for (let y = 7; y <= 42; y += 7) for (const s of [-1, 1]) P.push(box(-83, 83, s * 29 - (s < 0 ? 3 : 0), s * 29 + (s > 0 ? 3 : 0), y - 0.6, y, 'whiteSteel'));
  const cols = ['pipeBlue', 'pipeGreen', 'pipeBlue', 'pipeYellow', 'pipeGreen', 'pipeRed', 'pipeBlue'];
  let k = 0;
  for (let a = -76; a <= 76; a += 9.5) { const m = cols[k++ % cols.length]; const r = m === 'pipeBlue' ? 1.8 : 1.1; P.push(ngon(a, 33.5 + r, r, r, -3, 47, m, 10)); }
  for (let a = -70; a <= 70; a += 35) P.push(box(a - 6, a + 6, -4, 4, 43.5, 47, 'pipeBlue'));
  // the escalator: tubes climbing across the west front, with galleries at the top
  let a0 = -72; let y0 = 3;
  for (let f = 0; f < 5; f++) {
    const a1 = a0 + 22; const y1 = y0 + 7.4;
    const tube = (lo, hi, mat) => ({ bot: [[a0, -36, y0 + lo], [a1, -36, y1 + lo], [a1, -32.5, y1 + lo], [a0, -32.5, y0 + lo]], top: [[a0, -36, y0 + hi], [a1, -36, y1 + hi], [a1, -32.5, y1 + hi], [a0, -32.5, y0 + hi]], y0: y0 + lo, y1: y1 + hi, mat });
    P.push(tube(0, 1, 'pipeRed'), tube(1, 3.6, 'tube'));
    P.push(box(a1, a1 + 4, -36, -32.5, y1, y1 + 1, 'pipeRed'), box(a1, a1 + 4, -36, -32.5, y1 + 1, y1 + 3.6, 'tube'));
    a0 = a1 + 4; y0 = y1;
  }
  return P;
}

// Pont Alexandre III: the four pylons with their gilded winged horses (the deck is a normal bridge)
function pylon() {
  return [
    box(-4, 4, -4, 4, -2, 4, 'stone'),
    taper(0, 0, 5, 5, 4, 4, 4, 17, 'stone'),
    box(-2.8, 2.8, -2.8, 2.8, 17, 19, 'stone'),
    box(-1.4, 1.4, -1.8, 1.8, 19, 25, 'gold'),
    box(-0.4, 0.4, -3.2, -1.8, 21, 25.5, 'gold'), box(-0.4, 0.4, 1.8, 3.2, 21, 25.5, 'gold'),
  ];
}
const PA3 = { lon: 2.31354, lat: 48.86365 };
const pa3 = (a, b) => ({ lon: PA3.lon + b / 73230, lat: PA3.lat + a / 110540 });

export const LANDMARKS = [
  { id: 'eiffel', name: 'Eiffel Tower', lon: 2.29448, lat: 48.85826, bearing: 44, build: eiffel },
  { id: 'arc', name: 'Arc de Triomphe', lon: 2.29504, lat: 48.87378, bearing: 25, build: arc },
  { id: 'notredame', name: 'Notre-Dame', lon: 2.34991, lat: 48.85297, bearing: 116, build: notreDame },
  { id: 'sacrecoeur', name: 'Sacre-Coeur', lon: 2.34302, lat: 48.88677, bearing: 356, build: sacreCoeur },
  { id: 'pyramid', name: 'Louvre Pyramid', lon: 2.33585, lat: 48.86101, bearing: 111, build: pyramid },
  { id: 'pyramid-s', name: 'Louvre small pyramid', lon: 2.335639, lat: 48.860628, bearing: 111, build: smallPyramid },
  { id: 'pyramid-e', name: 'Louvre small pyramid', lon: 2.336442, lat: 48.860865, bearing: 111, build: smallPyramid },
  { id: 'pyramid-n', name: 'Louvre small pyramid', lon: 2.336078, lat: 48.861394, bearing: 111, build: smallPyramid },
  { id: 'montparnasse', name: 'Tour Montparnasse', lon: 2.32198, lat: 48.84211, bearing: 39, build: montparnasse },
  { id: 'invalides', name: 'Les Invalides', lon: 2.31254, lat: 48.85503, bearing: 0, build: invalides },
  { id: 'pantheon', name: 'Pantheon', lon: 2.34610, lat: 48.84620, bearing: 108, build: pantheon },
  { id: 'opera', name: 'Opera Garnier', lon: 2.33172, lat: 48.87202, bearing: 164, build: opera },
  { id: 'grandpalais', name: 'Grand Palais', lon: 2.31238, lat: 48.86616, bearing: 179, build: grandPalais },
  { id: 'saintechapelle', name: 'Sainte-Chapelle', lon: 2.34502, lat: 48.85539, bearing: 119, build: sainteChapelle },
  { id: 'saintjacques', name: 'Tour Saint-Jacques', lon: 2.34892, lat: 48.85800, bearing: 111, build: tourSaintJacques },
  { id: 'hoteldeville', name: 'Hotel de Ville', lon: 2.35254, lat: 48.85644, bearing: 20, build: hotelDeVille },
  { id: 'pompidou', name: 'Centre Pompidou', lon: 2.35244, lat: 48.86053, bearing: 20, build: pompidou },
  ...[[-82, -23], [-82, 23], [82, -23], [82, 23]].map(([a, b], i) => ({ id: 'pa3-' + i, name: 'Pont Alexandre III', ...pa3(a, b), bearing: 1, build: pylon })),
];

// Every landmark's prisms in game coordinates:
// { mat, faces, capTop, capBot, y0, y1, ground, bot: [[x, z, y]...], top: [[x, z, y]...] }
export function landmarkParts(meta, groundAt) {
  const S = meta.scale; const k = Math.cos((meta.lat0 * Math.PI) / 180) * 111320 * S;
  const out = [];
  for (const L of LANDMARKS) {
    const cx = (L.lon - meta.lon0) * k; const cz = -(L.lat - meta.lat0) * 110540 * S;
    const th = (L.bearing * Math.PI) / 180; const sa = Math.sin(th); const ca = Math.cos(th);
    const g = groundAt(cx, cz);
    const xz = (q, y) => [cx + S * (q[0] * sa + q[1] * ca), cz + S * (-q[0] * ca + q[1] * sa), g + S * (q.length > 2 ? q[2] : y)];
    for (const p of L.build()) {
      const bot = p.bot.map((q) => xz(q, p.y0)); const top = p.top.map((q) => xz(q, p.y1));
      const lowest = Math.min(...p.bot.map((q) => (q.length > 2 ? q[2] : p.y0)));
      out.push({
        id: L.id, mat: p.mat, faces: p.faces, capTop: p.capTop, capBot: p.capBot, ground: lowest <= 0,
        y0: Math.min(...bot.map((v) => v[2])), y1: Math.max(...top.map((v) => v[2])), bot, top,
      });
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
    const flat = p.bot.every((v) => Math.abs(v[2] - p.y0) < 0.01) && p.top.every((v) => Math.abs(v[2] - p.y1) < 0.01);
    const n = same || !flat ? 1 : Math.max(1, Math.ceil((p.y1 - p.y0) / band));
    const at = (t) => p.bot.map(([x, z], i) => [x + (p.top[i][0] - x) * t, z + (p.top[i][1] - z) * t]);
    for (let k = 0; k < n; k++) {
      const hull = convexHull(n === 1 ? [...at(0), ...at(1)] : [...at(k / n), ...at((k + 1) / n)]);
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
