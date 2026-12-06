// Builds Paris tiles off the main thread: building meshes, the ground texture
// and tree positions for one 1 km tile at a time.
import { ShapeUtils, Vector2 } from '/vendor/three.module.js';
import { makeRunway, STRIP_FROM, STRIP_TO } from '/runway.js';
import { loadParis, forEachBuilding, forEachGround, forEachTree, terrainAt, outsidePeri, SHAPE } from '/paris.js';

let paris = null;
const ready = loadParis().then((p) => { paris = p; });

// --- growing typed arrays -------------------------------------------------
class Buf {
  constructor(Type, n = 1 << 16) { this.Type = Type; this.a = new Type(n); this.n = 0; }
  push(...v) {
    if (this.n + v.length > this.a.length) { const b = new this.Type(this.a.length * 2); b.set(this.a); this.a = b; }
    for (let i = 0; i < v.length; i++) this.a[this.n++] = v[i];
  }
  out() { return this.a.slice(0, this.n); }
}

function signedArea(r) {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += r[j] * r[i + 1] - r[i] * r[j + 1];
  return s / 2;
}
function insideRing(r, x, z) {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i]; const zi = r[i + 1]; const xj = r[j]; const zj = r[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

// Outward (away from the solid) unit normal of each edge i -> i+1.
function edgeNormals(r, outer) {
  const n = r.length / 2;
  const s = (signedArea(r) > 0 ? 1 : -1) * (outer ? 1 : -1);
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = r[j * 2] - r[i * 2]; const dz = r[j * 2 + 1] - r[i * 2 + 1];
    const l = Math.hypot(dx, dz) || 1;
    out[i * 2] = (s * dz) / l; out[i * 2 + 1] = (-s * dx) / l;
  }
  return out;
}

// Move a ring into the solid by d (mitred corners, capped on sharp ones).
function insetRing(r, nrm, d) {
  const n = r.length / 2;
  const out = new Float32Array(r.length);
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n;
    const ax = nrm[p * 2]; const az = nrm[p * 2 + 1]; const bx = nrm[i * 2]; const bz = nrm[i * 2 + 1];
    const dot = ax * bx + az * bz;
    let mx = (ax + bx) / Math.max(0.15, 1 + dot); let mz = (az + bz) / Math.max(0.15, 1 + dot);
    const ml = Math.hypot(mx, mz);
    if (ml > 2.5) { mx *= 2.5 / ml; mz *= 2.5 / ml; }
    out[i * 2] = r[i * 2] - mx * d; out[i * 2 + 1] = r[i * 2 + 1] - mz * d;
  }
  return out;
}
function insetOk(orig, ins, outer) {
  const a0 = signedArea(orig); const a1 = signedArea(ins);
  if (Math.sign(a0) !== Math.sign(a1)) return false;
  if (outer && Math.abs(a1) < Math.abs(a0) * 0.2) return false;
  for (let i = 0; i < ins.length; i += 2) {
    if (insideRing(orig, ins[i], ins[i + 1]) !== outer) return false;
  }
  return true;
}

function triangulate(rings) {
  const toV = (r) => { const v = []; for (let i = 0; i < r.length; i += 2) v.push(new Vector2(r[i], r[i + 1])); return v; };
  const contour = toV(rings[0]);
  const holes = rings.slice(1).map(toV);
  try { return { faces: ShapeUtils.triangulateShape(contour, holes), pts: contour.concat(...holes) }; } catch (_) { return null; }
}

// --- building meshes -------------------------------------------------------
function buildBuildings(tile) {
  const P = new Buf(Float32Array); const N = new Buf(Float32Array); const C = new Buf(Uint8Array); const I = new Buf(Float32Array);
  let vcount = 0;
  const idx = new Buf(Uint32Array);
  let wallTop = 0;
  const vert = (x, y, z, nx, ny, nz, c, base, win) => { P.push(x, y, z); N.push(nx, ny, nz); C.push(c[0], c[1], c[2]); I.push(base, win, wallTop); return vcount++; };
  // A triangle facing along n (flips the winding when needed).
  const tri = (a, b, c, n) => {
    const pa = a * 3; const pb = b * 3; const pc = c * 3; const p = P.a;
    const ux = p[pb] - p[pa]; const uy = p[pb + 1] - p[pa + 1]; const uz = p[pb + 2] - p[pa + 2];
    const vx = p[pc] - p[pa]; const vy = p[pc + 1] - p[pa + 1]; const vz = p[pc + 2] - p[pa + 2];
    const cx = uy * vz - uz * vy; const cy = uz * vx - ux * vz; const cz = ux * vy - uy * vx;
    if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) idx.push(a, b, c); else idx.push(a, c, b);
  };
  const quad = (ax, az, bx, bz, y0a, y0b, y1a, y1b, n, col, base, win) => {
    const a0 = vert(ax, y0a, az, n[0], n[1], n[2], col, base, win);
    const b0 = vert(bx, y0b, bz, n[0], n[1], n[2], col, base, win);
    const b1 = vert(bx, y1b, bz, n[0], n[1], n[2], col, base, win);
    const a1 = vert(ax, y1a, az, n[0], n[1], n[2], col, base, win);
    tri(a0, b0, b1, n); tri(a0, b1, a1, n);
  };
  const cap = (rings, y, up, col, base) => {
    const t = triangulate(rings);
    if (!t) return;
    const n = up ? [0, 1, 0] : [0, -1, 0];
    const first = vcount;
    for (const v of t.pts) vert(v.x, y, v.y, n[0], n[1], n[2], col, base, 0);
    for (const f of t.faces) tri(first + f[0], first + f[1], first + f[2], n);
  };
  // A sloped band from ring r (at y0) to ring s (at y1), facing outwards.
  const band = (r, s, nrm, y0, y1, col, base) => {
    const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = r[i * 2]; const az = r[i * 2 + 1]; const bx = r[j * 2]; const bz = r[j * 2 + 1];
      const cx = s[j * 2]; const cz = s[j * 2 + 1]; const dx = s[i * 2]; const dz = s[i * 2 + 1];
      // face normal from the edge direction and the slope
      const ex = bx - ax; const ez = bz - az;
      const ux = dx - ax; const uy = y1 - y0; const uz = dz - az;
      let nx = ez * uy; let ny = ex * uz - ez * ux; let nz = -ex * uy;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      if (nx * nrm[i * 2] + nz * nrm[i * 2 + 1] < 0) { nx = -nx; ny = -ny; nz = -nz; }
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const nn = [nx, ny, nz];
      const a = vert(ax, y0, az, nx, ny, nz, col, base, 0);
      const b = vert(bx, y0, bz, nx, ny, nz, col, base, 0);
      const c = vert(cx, y1, cz, nx, ny, nz, col, base, 0);
      const d = vert(dx, y1, dz, nx, ny, nz, col, base, 0);
      tri(a, b, c, nn); tri(a, c, d, nn);
    }
  };
  const dome = (r0, y, h, col, base) => {
    let cx = 0; let cz = 0;
    const n = r0.length / 2;
    for (let i = 0; i < r0.length; i += 2) { cx += r0[i]; cz += r0[i + 1]; }
    cx /= n; cz /= n;
    const rad = Math.sqrt(Math.abs(signedArea(r0)) / Math.PI) * 0.98;
    const SEG = 18; const RINGS = 7;
    const first = vcount;
    for (let k = 0; k <= RINGS; k++) {
      const phi = (k / RINGS) * (Math.PI / 2);
      for (let s = 0; s <= SEG; s++) {
        const th = (s / SEG) * Math.PI * 2;
        const ex = Math.cos(phi) * Math.cos(th); const ez = Math.cos(phi) * Math.sin(th); const ey = Math.sin(phi);
        let nx = ex / rad; let ny = ey / Math.max(1, h); let nz = ez / rad;
        const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
        vert(cx + ex * rad, y + ey * h, cz + ez * rad, nx, ny, nz, col, base, 0);
      }
    }
    for (let k = 0; k < RINGS; k++) {
      for (let s = 0; s < SEG; s++) {
        const a = first + k * (SEG + 1) + s; const b = a + 1; const c = a + SEG + 1; const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
  };

  forEachBuilding(paris.city, tile, (b) => {
    const wallCol = b.wall; const roofCol = b.roof;
    const yb = b.min > 0 ? b.base + b.min : b.base - 2;
    const yt = b.base + b.top;
    const rings = b.rings;
    wallTop = yt;
    const normals = rings.map((r, k) => edgeNormals(r, k === 0));
    // walls
    rings.forEach((r, k) => {
      const nrm = normals[k];
      const n = r.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        quad(r[i * 2], r[i * 2 + 1], r[j * 2], r[j * 2 + 1], yb, yb, yt, yt, [nrm[i * 2], 0, nrm[i * 2 + 1]], wallCol, b.base, b.windows);
      }
    });
    if (b.min > 0) cap(rings, yb, false, wallCol, b.base);
    // roof
    if (b.shape === SHAPE.MANSARD && b.roofH > 0) {
      const area = Math.abs(signedArea(rings[0]));
      const full = Math.min(b.roofH * 0.55, Math.sqrt(area) * 0.2);
      for (const f of [1, 0.5]) {
        const inset = rings.map((r, k) => insetRing(r, normals[k], full * f));
        if (!inset.every((c, k) => insetOk(rings[k], c, k === 0))) continue;
        const top = yt + b.roofH * f; // a narrower inset keeps the same slope
        rings.forEach((r, k) => band(r, inset[k], normals[k], yt, top, roofCol, b.base));
        cap(inset, top, true, roofCol.map((c) => Math.min(255, c * 1.08)), b.base);
        return;
      }
      cap(rings, yt, true, roofCol, b.base);
    } else if (b.shape === SHAPE.PYRAMID && b.roofH > 0) {
      const r = rings[0]; const n = r.length / 2;
      let cx = 0; let cz = 0;
      for (let i = 0; i < r.length; i += 2) { cx += r[i]; cz += r[i + 1]; }
      const apex = new Float32Array(r.length);
      for (let i = 0; i < n; i++) { apex[i * 2] = cx / n; apex[i * 2 + 1] = cz / n; }
      band(r, apex, normals[0], yt, yt + b.roofH, roofCol, b.base);
    } else if (b.shape === SHAPE.DOME && b.roofH > 0) {
      cap(rings, yt, true, roofCol, b.base);
      dome(rings[0], yt, b.roofH, roofCol, b.base);
    } else {
      cap(rings, yt, true, roofCol, b.base);
    }
  });
  // Quay walls: dressed stone along the river where the bank stands above the water, topped by a parapet.
  const W = paris.terrain.water;
  if (W && W.hasRiver(tile)) {
    const S = paris.meta.scale; const TILE = paris.meta.tile; const { tx, gx, gz } = paris.ground;
    const ox = gx + (tile % tx) * TILE; const oz = gz + Math.floor(tile / tx) * TILE;
    const segs = W.segments(tile); const QUAY = [196, 186, 162]; const TOP = [206, 198, 178];
    const T = paris.terrain; const par = 1.0 * S; const th = 0.5 * S;
    for (let k = 0; k < segs.length; k += 4) {
      const ax = segs[k]; const az = segs[k + 1]; const bx = segs[k + 2]; const bz = segs[k + 3];
      const mx = (ax + bx) / 2; const mz = (az + bz) / 2;
      if (mx < ox || mx >= ox + TILE || mz < oz || mz >= oz + TILE) continue;
      const len = Math.hypot(bx - ax, bz - az); if (len < 0.5) continue;
      if (outsidePeri(paris.meta, mx, mz) > paris.meta.band + 150) continue; // where the map's edge cut the river
      let nx = -(bz - az) / len; let nz = (bx - ax) / len;
      // n points to the land
      if (W.at(mx + nx * 1.5, mz + nz * 1.5) === 1) { nx = -nx; nz = -nz; }
      const land = (x, z) => terrainAt(T, x + nx * 2, z + nz * 2);
      const water = (x, z) => terrainAt(T, x - nx * 2, z - nz * 2);
      const la = land(ax, az); const lb = land(bx, bz); const wa = water(ax, az); const wb = water(bx, bz);
      if (Math.min(la - wa, lb - wb) < 2) continue; // a natural shore (lakes)
      const off = 0.3; const A = [ax - nx * off, az - nz * off]; const B = [bx - nx * off, bz - nz * off];
      const Ai = [ax + nx * th, az + nz * th]; const Bi = [bx + nx * th, bz + nz * th];
      wallTop = Math.max(la, lb) + par;
      quad(A[0], A[1], B[0], B[1], wa - 1, wb - 1, la + par, lb + par, [-nx, 0, -nz], QUAY, wa - 1, 0);
      quad(Ai[0], Ai[1], Bi[0], Bi[1], la - 0.3, lb - 0.3, la + par, lb + par, [nx, 0, nz], TOP, wa - 1, 0);
      // parapet top as one slab
      const t0 = vert(A[0], la + par, A[1], 0, 1, 0, TOP, wa, 0); const t1 = vert(B[0], lb + par, B[1], 0, 1, 0, TOP, wa, 0);
      const t2 = vert(Bi[0], lb + par, Bi[1], 0, 1, 0, TOP, wa, 0); const t3 = vert(Ai[0], la + par, Ai[1], 0, 1, 0, TOP, wa, 0);
      tri(t0, t1, t2, [0, 1, 0]); tri(t0, t2, t3, [0, 1, 0]);
    }
  }
  return { position: P.out(), normal: N.out(), color: C.out(), info: I.out(), index: idx.out() };
}

// --- ground texture -----------------------------------------------------------
const FILL = {
  1: '#4b7fae', 2: '#7f9d5f', 3: '#79a25c', 4: '#8d9779', 5: '#8e877d', 6: '#bab4a9', 7: '#7b7a7c', 8: '#a39e96',
  9: '#68864f', 10: '#b06c58',
};
const ORDER = [5, 4, 9, 2, 3, 10, 6, 7, 1, 8];
const LINE = { 21: '#6f6e70', 20: '#666567', 22: '#c9c0b0', 23: '#7d7368' };
const BASE = '#a9a49c';

function buildGround(tile, size) {
  const { tx, gx, gz } = paris.ground;
  const TILE = paris.meta.tile;
  const ox = gx + (tile % tx) * TILE; const oz = gz + Math.floor(tile / tx) * TILE;
  const k = size / TILE;
  const cv = new OffscreenCanvas(size, size);
  const g = cv.getContext('2d');
  g.fillStyle = BASE;
  g.fillRect(0, 0, size, size);
  const feats = [];
  forEachGround(paris.ground, tile, (f) => feats.push(f));
  const path = (rings, close) => {
    g.beginPath();
    for (const r of rings) {
      for (let i = 0; i < r.length; i += 2) {
        const x = (r[i] - ox) * k; const y = (r[i + 1] - oz) * k;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      if (close) g.closePath();
    }
  };
  for (const code of ORDER) {
    g.fillStyle = FILL[code];
    for (const f of feats) if (!f.line && f.code === code) { path(f.rings, true); g.fill('evenodd'); }
    if (code === 1) {
      // roads: streets, then main roads, then paths and railways (bridges cross the water)
      g.lineCap = 'round'; g.lineJoin = 'round';
      const S = paris.meta.scale;
      // kerbs: a pale stone edge under every street
      if (k > 0.9) {
        g.strokeStyle = '#cfc9bc';
        for (const f of feats) { if (!f.line || (f.code !== 20 && f.code !== 21)) continue; g.lineWidth = (f.width + 0.7 * S) * k; path(f.rings, false); g.stroke(); }
      }
      for (const c of [21, 20, 22, 23]) {
        g.strokeStyle = LINE[c];
        for (const f of feats) {
          if (!f.line || f.code !== c) continue;
          g.lineWidth = Math.max(1, f.width * k);
          path(f.rings, false); g.stroke();
        }
      }
      if (k > 0.9) {
        // dashed centre lines on the main roads
        g.strokeStyle = 'rgba(236,234,226,0.85)'; g.lineWidth = Math.max(1, 0.22 * S * k); g.setLineDash([3 * S * k, 5 * S * k]); g.lineCap = 'butt';
        for (const f of feats) { if (f.line && f.code === 20) { path(f.rings, false); g.stroke(); } }
        g.setLineDash([]);
        // zebra crossings where the streets meet (the ends of OSM ways are junctions)
        g.fillStyle = 'rgba(238,236,230,0.9)';
        for (const f of feats) {
          if (!f.line || (f.code !== 20 && f.code !== 21)) continue;
          for (const r of f.rings) {
            const n = r.length / 2; if (n < 2) continue;
            let L = 0; for (let i = 1; i < n; i++) L += Math.hypot(r[i * 2] - r[i * 2 - 2], r[i * 2 + 1] - r[i * 2 - 1]);
            if (L < 30 * S) continue;
            for (const [i0, i1] of [[0, 1], [n - 1, n - 2]]) {
              const ax = r[i0 * 2]; const az = r[i0 * 2 + 1]; const dx = r[i1 * 2] - ax; const dz = r[i1 * 2 + 1] - az; const l = Math.hypot(dx, dz);
              if (l < 12 * S) continue;
              const ux = dx / l; const uz = dz / l; const at = Math.min(9 * S, l * 0.4);
              g.save(); g.translate((ax + ux * at - ox) * k, (az + uz * at - oz) * k); g.rotate(Math.atan2(uz, ux));
              const half = f.width / 2 - 0.6 * S;
              for (let v = -half; v < half - 0.4 * S; v += 1.1 * S) g.fillRect(-1.5 * S * k, v * k, 3 * S * k, 0.55 * S * k);
              g.restore();
            }
          }
        }
        g.lineCap = 'round';
      }
    }
  }
  return cv.transferToImageBitmap();
}

// --- trees ---------------------------------------------------------------------
function buildTrees(tile) {
  const out = new Buf(Float32Array);
  const TILE = paris.meta.tile; const { tx, gx, gz } = paris.ground;
  const ox = gx + (tile % tx) * TILE; const oz = gz + Math.floor(tile / tx) * TILE;
  const { occ, CELL, G } = footprints(tile, ox, oz);
  forEachTree(paris.trees, tile, (t) => {
    const i = Math.floor((t.x - ox) / CELL); const j = Math.floor((t.z - oz) / CELL);
    const roof = i >= 0 && j >= 0 && i < G && j < G ? occ[j * G + i] : -1e9;
    const g = terrainAt(paris.terrain, t.x, t.z);
    // roof-garden trees grow in planters: small
    if (roof > g + 3) out.push(t.x, roof, t.z, Math.min(t.h, 7 * paris.meta.scale), Math.min(t.crown, 2.6 * paris.meta.scale));
    else out.push(t.x, g, t.z, t.h, t.crown);
  });
  return out.out();
}

// Building tops on a 2 m grid for one tile (-1e9 = no building): street furniture keeps off
// the buildings, and trees inside a footprint stand on its roof (the Jardin Atlantique).
function footprints(tile, ox, oz) {
  const TILE = paris.meta.tile; const CELL = 2; const G = TILE / CELL;
  const occ = new Float32Array(G * G).fill(-1e9);
  const blds = [];
  forEachBuilding(paris.city, tile, (b) => {
    blds.push(b);
    const top = b.base + b.top;
    let z0 = Infinity; let z1 = -Infinity;
    const r0 = b.rings[0];
    for (let i = 1; i < r0.length; i += 2) { z0 = Math.min(z0, r0[i]); z1 = Math.max(z1, r0[i]); }
    const j0 = Math.max(0, Math.floor((z0 - oz) / CELL)); const j1 = Math.min(G - 1, Math.floor((z1 - oz) / CELL));
    for (let j = j0; j <= j1; j++) {
      const z = oz + (j + 0.5) * CELL;
      const xs = [];
      for (const r of b.rings) {
        for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
          const zi = r[i + 1]; const zk = r[k + 1];
          if ((zi > z) !== (zk > z)) xs.push(r[i] + ((r[k] - r[i]) * (z - zi)) / (zk - zi));
        }
      }
      xs.sort((p, q) => p - q);
      for (let m = 0; m + 1 < xs.length; m += 2) {
        const i0 = Math.max(0, Math.ceil((xs[m] - ox) / CELL - 0.5)); const i1 = Math.min(G - 1, Math.floor((xs[m + 1] - ox) / CELL - 0.5));
        for (let i = i0; i <= i1; i++) occ[j * G + i] = Math.max(occ[j * G + i], top);
      }
    }
  });
  return { occ, blds, CELL, G };
}

// --- close-up detail (High graphics, tiles near the camera) ----------------------
// Dormers in the mansards, chimney stacks with their pots on the party walls, café awnings,
// and the street furniture: lamp posts, parked cars, Morris columns, newspaper kiosks.
function hash(a, b) { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }
function buildDetail(tile) {
  const S = paris.meta.scale; const TILE = paris.meta.tile;
  const { tx, gx, gz } = paris.ground;
  const ox = gx + (tile % tx) * TILE; const oz = gz + Math.floor(tile / tx) * TILE;
  const P = new Buf(Float32Array); const N = new Buf(Float32Array); const C = new Buf(Uint8Array);
  // flat-shaded polygon (convex, any winding: turned to face n)
  const poly = (pts, n, col) => {
    const [a, b, c] = pts; const ux = b[0] - a[0]; const uy = b[1] - a[1]; const uz = b[2] - a[2]; const vx = c[0] - a[0]; const vy = c[1] - a[1]; const vz = c[2] - a[2];
    const flip = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const tri = flip ? [pts[0], pts[i + 1], pts[i]] : [pts[0], pts[i], pts[i + 1]];
      for (const p of tri) { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); C.push(col[0], col[1], col[2]); }
    }
  };
  // an oriented box: centre (x,z), axis (dx,dz) unit, half length hl along it, half width hw across; no bottom
  const box = (x, z, dx, dz, hl, hw, y0, y1, col, colTop = col) => {
    const ex = -dz; const ez = dx;
    const c = (sa, sb, y) => [x + dx * hl * sa + ex * hw * sb, y, z + dz * hl * sa + ez * hw * sb];
    poly([c(-1, -1, y0), c(1, -1, y0), c(1, -1, y1), c(-1, -1, y1)], [-ex, 0, -ez], col);
    poly([c(-1, 1, y0), c(1, 1, y0), c(1, 1, y1), c(-1, 1, y1)], [ex, 0, ez], col);
    poly([c(1, -1, y0), c(1, 1, y0), c(1, 1, y1), c(1, -1, y1)], [dx, 0, dz], col);
    poly([c(-1, -1, y0), c(-1, 1, y0), c(-1, 1, y1), c(-1, -1, y1)], [-dx, 0, -dz], col);
    poly([c(-1, -1, y1), c(1, -1, y1), c(1, 1, y1), c(-1, 1, y1)], [0, 1, 0], colTop);
  };
  const prism = (x, z, r0, r1, y0, y1, n, col, colTop = col) => {
    const pt = (k, r, y) => { const a = ((k + 0.5) / n) * Math.PI * 2; return [x + Math.cos(a) * r, y, z + Math.sin(a) * r]; };
    for (let k = 0; k < n; k++) {
      const a = ((k + 1) / n) * Math.PI * 2; const nx = Math.cos(a); const nz = Math.sin(a);
      const ny = (r0 - r1) / Math.max(0.01, y1 - y0); const l = Math.hypot(nx, ny, nz);
      poly([pt(k, r0, y0), pt(k + 1, r0, y0), pt(k + 1, r1, y1), pt(k, r1, y1)], [nx / l, ny / l, nz / l], col);
    }
    if (r1 > 0.01) poly(Array.from({ length: n }, (_, k) => pt(k, r1, y1)), [0, 1, 0], colTop);
  };

  // where the buildings stand (2 m cells), to tell party walls and pavements from courtyards
  const { occ, blds, CELL, G } = footprints(tile, ox, oz);
  const built = (x, z) => { const i = Math.floor((x - ox) / CELL); const j = Math.floor((z - oz) / CELL); return i >= 0 && j >= 0 && i < G && j < G && occ[j * G + i] > -1e8; };
  const inTile = (x, z) => x >= ox && x < ox + TILE && z >= oz && z < oz + TILE;
  const shade = (c, k) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));

  const F = 3.1 * S; const GF = F * 1.25;
  // the wall shader's bay width for a building (paris-scene.js: the same 7 variants)
  const bayOf = (b) => { const vk = (((Math.floor(b.base * 4 + 0.5) * 3 + Math.floor((b.base + b.top) * 4 + 0.5) * 5) % 7) + 7) % 7; /* like GLSL mod */ return [2.8, 3.2, 2.9, 3.4, 3.0, 3.1, 2.7][vk] * S; };
  const ZINC = [142, 150, 158]; const POT = [178, 98, 66]; const GLASS = [44, 52, 62];
  const AWN = [[150, 32, 30], [34, 82, 56], [36, 46, 88], [118, 34, 46]];
  for (const b of blds) {
    if (b.windows !== 1) continue;
    const yt = b.base + b.top; const BAY = bayOf(b);
    const rings = b.rings; const normals = rings.map((r, k) => edgeNormals(r, k === 0));
    // the mansard as the roof builder makes it
    let roofTop = yt; let full = 0; let f = 0;
    if (b.shape === SHAPE.MANSARD && b.roofH > 0) {
      const area = Math.abs(signedArea(rings[0]));
      full = Math.min(b.roofH * 0.55, Math.sqrt(area) * 0.2);
      for (const ff of [1, 0.5]) {
        const inset = rings.map((r, k) => insetRing(r, normals[k], full * ff));
        if (inset.every((c, k) => insetOk(rings[k], c, k === 0))) { f = ff; break; }
      }
      roofTop = yt + b.roofH * f;
    }
    const mH = b.roofH * f; const mD = full * f; // mansard height and depth
    rings.forEach((r, k) => {
      const nrm = normals[k]; const n = r.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = r[i * 2]; const az = r[i * 2 + 1]; const bx = r[j * 2]; const bz = r[j * 2 + 1];
        const len = Math.hypot(bx - ax, bz - az); if (len < 2.5 * S) continue;
        const dx = (bx - ax) / len; const dz = (bz - az) / len; const nx = nrm[i * 2]; const nz = nrm[i * 2 + 1];
        const mx = (ax + bx) / 2; const mz = (az + bz) / 2;
        const party = built(mx + nx * 3, mz + nz * 3);
        if (party) {
          // a chimney stack on the party wall, with its row of pots
          if (len > 4 * S && hash(mx, mz) < 0.8 && inTile(mx, mz)) {
            const hl = Math.min(len * 0.3, 2.2 * S); const hw = 0.38 * S;
            const cx = mx - nx * (hw + 0.1); const cz = mz - nz * (hw + 0.1);
            const y1 = roofTop + 1.3 * S;
            // it rises from the wall top (the mansard only reaches roofTop further in)
            box(cx, cz, dx, dz, hl, hw, yt - 0.5, y1, b.wall.map((v) => v * 0.92), [70, 66, 62]);
            const pots = Math.max(2, Math.round(hl / (0.45 * S)));
            for (let p = 0; p < pots; p++) { const t = -hl + ((p + 0.5) * 2 * hl) / pots; prism(cx + dx * t, cz + dz * t, 0.13 * S, 0.1 * S, y1, y1 + 0.55 * S, 5, POT, [40, 30, 26]); }
          }
          continue;
        }
        if (!inTile(mx, mz)) continue;
        // window bays line up with the wall shader's (along = position across the wall)
        const alA = -ax * nz + az * nx; const alB = -bx * nz + bz * nx;
        const lo = Math.min(alA, alB); const hi = Math.max(alA, alB);
        const at = (al) => { const t = (al - alA) / (alB - alA); return [ax + (bx - ax) * t, az + (bz - az) * t]; };
        // dormers in the mansard
        if (mH > 2.4 * S && mD > 0.6 * S) {
          for (let m = Math.ceil(lo / BAY + 0.5 - 0.01); (m - 0.5) * BAY <= hi - 1.2 * S; m++) {
            const al = (m - 0.5) * BAY; if (al < lo + 1.2 * S) continue;
            const [px, pz] = at(al);
            const d0 = mD * 0.22; const y0 = yt + mH * 0.12; const y1 = y0 + 1.5 * S; const yr = y1 + 0.6 * S;
            const hw = 0.62 * S; const dep = mD * 0.9 + 0.5 * S;
            const fx = px - nx * d0; const fz = pz - nz * d0; // the front face
            const bx2 = fx - nx * dep; const bz2 = fz - nz * dep;
            const L = (s, x, z, y) => [x + dx * hw * s, y, z + dz * hw * s];
            const front = shade(ZINC, 1.12); const side = shade(ZINC, 0.95);
            poly([L(-1, fx, fz, y0), L(1, fx, fz, y0), L(1, fx, fz, y1), [fx, yr, fz], L(-1, fx, fz, y1)], [nx, 0, nz], front);
            poly([L(-0.62, fx + nx * 0.03, fz + nz * 0.03, y0 + 0.15 * S), L(0.62, fx + nx * 0.03, fz + nz * 0.03, y0 + 0.15 * S), L(0.62, fx + nx * 0.03, fz + nz * 0.03, y1 - 0.12 * S), L(-0.62, fx + nx * 0.03, fz + nz * 0.03, y1 - 0.12 * S)], [nx, 0, nz], GLASS);
            for (const s of [-1, 1]) {
              poly([L(s, fx, fz, y0), L(s, bx2, bz2, y0), L(s, bx2, bz2, y1), L(s, fx, fz, y1)], [dx * s, 0, dz * s], side);
              const rl = Math.hypot(hw, yr - y1);
              poly([L(s, fx, fz, y1), L(s, bx2, bz2, y1), [bx2, yr, bz2], [fx, yr, fz]], [(dx * s * (yr - y1)) / rl, hw / rl, (dz * s * (yr - y1)) / rl], shade(ZINC, 0.85));
            }
          }
        }
        // a café awning along the ground floor
        if (k === 0 && len > 5 * S && hash(mx * 0.7, mz * 1.3) < 0.22 && !built(mx + nx * 6, mz + nz * 6)) {
          const col = AWN[Math.floor(hash(mz, mx) * AWN.length)];
          const inset = 0.6 * S; const out = 1.7 * S;
          const yA = b.base + GF * 0.82; const yB = yA - 0.55 * S; const yC = yB - 0.35 * S;
          const p0 = [ax + dx * inset, az + dz * inset]; const p1 = [bx - dx * inset, bz - dz * inset];
          const W = (p, o, y) => [p[0] + nx * o, y, p[1] + nz * o];
          const sl = Math.hypot(out, yA - yB);
          poly([W(p0, 0.05, yA), W(p1, 0.05, yA), W(p1, out, yB), W(p0, out, yB)], [(nx * (yA - yB)) / sl, out / sl, (nz * (yA - yB)) / sl], col);
          poly([W(p0, out, yB), W(p1, out, yB), W(p1, out, yC), W(p0, out, yC)], [nx, 0, nz], shade(col, 0.85));
        }
      }
    });
  }

  // street furniture along the roads, kept off the Champ de Mars strip (and a little past its ends)
  const rw = makeRunway(paris.meta, (x, z) => terrainAt(paris.terrain, x, z));
  const onStrip = (x, z) => { const q = rw.local(x, z); return q.s > STRIP_FROM - 120 && q.s < STRIP_TO + 120 && Math.abs(q.d) < 50; };
  const CARS = [[38, 40, 44], [190, 192, 194], [120, 124, 130], [230, 230, 228], [32, 52, 92], [128, 28, 30], [70, 74, 70], [24, 26, 28], [150, 140, 120]];
  const LAMP = [34, 40, 36]; const LANTERN = [236, 222, 170];
  // every carriageway near the tile, so a lamp on one street's pavement never stands in another street
  const segs = []; const HC = 40; const hgrid = new Map();
  forEachGround(paris.ground, tile, (fe) => {
    if (!fe.line || fe.code < 20 || fe.code > 23) return;
    for (const r of fe.rings) {
      for (let i = 0; i + 3 < r.length; i += 2) {
        const sg = { ax: r[i], az: r[i + 1], bx: r[i + 2], bz: r[i + 3], h: fe.width / 2 }; const id = segs.push(sg) - 1;
        const pad = sg.h + 4;
        for (let gx2 = Math.floor((Math.min(sg.ax, sg.bx) - pad) / HC); gx2 <= Math.floor((Math.max(sg.ax, sg.bx) + pad) / HC); gx2++) {
          for (let gz2 = Math.floor((Math.min(sg.az, sg.bz) - pad) / HC); gz2 <= Math.floor((Math.max(sg.az, sg.bz) + pad) / HC); gz2++) {
            const key = gx2 * 100003 + gz2; let l = hgrid.get(key); if (!l) hgrid.set(key, (l = [])); l.push(id);
          }
        }
      }
    }
  });
  const onRoad = (x, z, margin) => {
    const l = hgrid.get(Math.floor(x / HC) * 100003 + Math.floor(z / HC)); if (!l) return false;
    for (const id of l) {
      const g = segs[id]; const dx = g.bx - g.ax; const dz = g.bz - g.az; const L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - g.ax) * dx + (z - g.az) * dz) / L2));
      if (Math.hypot(x - g.ax - dx * t, z - g.az - dz * t) < g.h + margin) return true;
    }
    return false;
  };
  forEachGround(paris.ground, tile, (fe) => {
    if (!fe.line || (fe.code !== 20 && fe.code !== 21)) return;
    const main = fe.code === 20; const half = fe.width / 2;
    for (const r of fe.rings) {
      let run = 0;
      for (let i = 0; i + 3 < r.length; i += 2) {
        const ax = r[i]; const az = r[i + 1]; const bx = r[i + 2]; const bz = r[i + 3];
        const len = Math.hypot(bx - ax, bz - az); if (len < 0.5) continue;
        const dx = (bx - ax) / len; const dz = (bz - az) / len; const ex = -dz; const ez = dx;
        const spot = (t, side, off) => [ax + dx * t + ex * side * off, az + dz * t + ez * side * off];
        const ok = (p) => inTile(p[0], p[1]) && !built(p[0], p[1]) && terrainAt(paris.terrain, p[0], p[1]) > 0.5 && !onStrip(p[0], p[1]);
        // lamps on the pavement
        const lampStep = (main ? 24 : 30) * S;
        for (let t = (lampStep - (run % lampStep)) % lampStep; t < len; t += lampStep) {
          for (const side of main ? [-1, 1] : [((Math.floor((run + t) / lampStep)) % 2) * 2 - 1]) {
            const p = spot(t, side, half + 0.7 * S); if (!ok(p) || onRoad(p[0], p[1], 0.3 * S)) continue;
            const y = terrainAt(paris.terrain, p[0], p[1]);
            prism(p[0], p[1], 0.16 * S, 0.12 * S, y, y + 0.8 * S, 6, LAMP);
            prism(p[0], p[1], 0.06 * S, 0.05 * S, y + 0.8 * S, y + 4 * S, 5, LAMP);
            prism(p[0], p[1], 0.14 * S, 0.3 * S, y + 4 * S, y + 4.5 * S, 4, LANTERN);
            prism(p[0], p[1], 0.32 * S, 0.02, y + 4.5 * S, y + 4.8 * S, 4, LAMP);
          }
        }
        // a Morris column or a kiosk now and then on the boulevards
        if (main) {
          const st = 260 * S;
          if (hash(ax * 0.37, az * 0.61) < len / st) {
            const t = len * 0.5;
            const side = hash(ax, az) < 0.5 ? -1 : 1; const p = spot(t, side, half + 1.6 * S); if (!ok(p) || onRoad(p[0], p[1], 1.2 * S)) continue;
            const y = terrainAt(paris.terrain, p[0], p[1]);
            if (hash(p[0], p[1]) < 0.55) {
              prism(p[0], p[1], 0.75 * S, 0.75 * S, y, y + 0.5 * S, 10, [40, 70, 50]);
              prism(p[0], p[1], 0.62 * S, 0.62 * S, y + 0.5 * S, y + 3 * S, 10, [214, 196, 150]);
              prism(p[0], p[1], 0.72 * S, 0.68 * S, y + 3 * S, y + 3.3 * S, 10, [40, 70, 50]);
              prism(p[0], p[1], 0.68 * S, 0.05, y + 3.3 * S, y + 4 * S, 10, [40, 70, 50]);
            } else {
              box(p[0], p[1], dx, dz, 1.3 * S, 0.9 * S, y, y + 2.4 * S, [40, 70, 50]);
              box(p[0], p[1], dx, dz, 1.6 * S, 1.15 * S, y + 2.4 * S, y + 2.6 * S, [32, 56, 42]);
              box(p[0] + ex * side * -0.92 * S, p[1] + ez * side * -0.92 * S, dx, dz, 1.1 * S, 0.02, y + 0.9 * S, y + 2.1 * S, [200, 170, 90]);
            }
          }
        }
        // parked cars along the kerb (not near the corners)
        if (half > 3 * S) {
          const step = 5.6 * S;
          for (let t = 9 * S + ((step - (run % step)) % step); t < len - 9 * S; t += step) {
            for (const side of [-1, 1]) {
              const h = hash(ax + t * dx + side, az + t * dz); if (h < 0.3) continue;
              const p = spot(t, side, half - 1.15 * S); if (!ok(p)) continue;
              const y = terrainAt(paris.terrain, p[0], p[1]);
              const col = CARS[Math.floor(h * 97) % CARS.length];
              box(p[0], p[1], dx, dz, 2.05 * S, 0.86 * S, y + 0.25 * S, y + 1.0 * S, col);
              box(p[0] - dx * 0.2 * S, p[1] - dz * 0.2 * S, dx, dz, 1.15 * S, 0.76 * S, y + 1.0 * S, y + 1.48 * S, GLASS, col);
            }
          }
        }
        run += len;
      }
    }
  });
  return { position: P.out(), normal: N.out(), color: C.out() };
}

self.onmessage = async (e) => {
  await ready;
  const { tile, texSize, full, detail } = e.data;
  if (detail) { const d = buildDetail(tile); self.postMessage({ tile, detail: d }, [d.position.buffer, d.normal.buffer, d.color.buffer]); return; }
  const tex = buildGround(tile, texSize);
  if (!full) { self.postMessage({ tile, texSize, tex }, [tex]); return; }
  const b = buildBuildings(tile);
  const trees = buildTrees(tile);
  self.postMessage({ tile, texSize, b, tex, trees },
    [b.position.buffer, b.normal.buffer, b.color.buffer, b.info.buffer, b.index.buffer, tex, trees.buffer]);
};
