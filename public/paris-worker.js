// Builds Paris tiles off the main thread: building meshes, the ground texture
// and tree positions for one 1 km tile at a time.
import { ShapeUtils, Vector2 } from '/vendor/three.module.js';
import { loadParis, forEachBuilding, forEachGround, forEachTree, terrainAt, SHAPE } from '/paris.js';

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
  const vert = (x, y, z, nx, ny, nz, c, base, win) => { P.push(x, y, z); N.push(nx, ny, nz); C.push(c[0], c[1], c[2]); I.push(base, win); return vcount++; };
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
      for (const c of [21, 20, 22, 23]) {
        g.strokeStyle = LINE[c];
        for (const f of feats) {
          if (!f.line || f.code !== c) continue;
          g.lineWidth = Math.max(1, f.width * k);
          path(f.rings, false); g.stroke();
        }
      }
    }
  }
  return cv.transferToImageBitmap();
}

// --- trees ---------------------------------------------------------------------
function buildTrees(tile) {
  const out = new Buf(Float32Array);
  forEachTree(paris.trees, tile, (t) => out.push(t.x, terrainAt(paris.terrain, t.x, t.z), t.z, t.h, t.crown));
  return out.out();
}

self.onmessage = async (e) => {
  await ready;
  const { tile, texSize, full } = e.data;
  const tex = buildGround(tile, texSize);
  if (!full) { self.postMessage({ tile, texSize, tex }, [tex]); return; }
  const b = buildBuildings(tile);
  const trees = buildTrees(tile);
  self.postMessage({ tile, texSize, b, tex, trees },
    [b.position.buffer, b.normal.buffer, b.color.buffer, b.info.buffer, b.index.buffer, tex, trees.buffer]);
};
