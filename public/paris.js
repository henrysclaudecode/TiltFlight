// Paris, baked from OpenStreetMap (tools/paris/*.py -> public/paris/*.bin).
// Shared by the screen, the tile worker and Node tools: no Three.js here.
//
// Files (little endian):
//   city.bin    buildings by 1 km tile   ground.bin  water/parks/roads for the ground textures
//   trees.bin   trees by tile            terrain.bin heights on a 40 m grid     meta.json
// Coordinates are game metres (2.25 x real size), stored as int16 in 0.5 m units.

import { TREE_CLEAR } from './tree-clear.js';
import { landmarkParts, landmarkSolids } from './landmarks.js';
import { bridgeParts } from './bridges.js';
import { boatParts } from './boats.js';

export const SHAPE = { FLAT: 0, MANSARD: 1, DOME: 2, PYRAMID: 3 };
const Q = 0.5;

// Tiled file: magic, count, tilesX, tilesZ, originX, originZ, then (offset, count) per tile.
export function parseTiled(buf) {
  const dv = new DataView(buf);
  const tx = dv.getUint16(8, true);
  const tz = dv.getUint16(10, true);
  const gx = dv.getFloat32(12, true);
  const gz = dv.getFloat32(16, true);
  const body = 20 + tx * tz * 8;
  const tiles = [];
  for (let k = 0; k < tx * tz; k++) {
    tiles.push({ off: body + dv.getUint32(20 + k * 8, true), n: dv.getUint32(24 + k * 8, true) });
  }
  return { dv, count: dv.getUint32(4, true), tx, tz, gx, gz, tiles };
}

function readRings(dv, at, nRings) {
  const rings = [];
  for (let r = 0; r < nRings; r++) {
    const n = dv.getUint16(at, true); at += 2;
    const ring = new Float32Array(n * 2);
    for (let i = 0; i < n * 2; i++) { ring[i] = dv.getInt16(at, true) * Q; at += 2; }
    rings.push(ring);
  }
  return { rings, at };
}

// Calls fn(building) for every building of a tile (or all tiles).
// building: { base, top, min, roofH, shape, windows, wall:[r,g,b], roof:[r,g,b], rings:[Float32Array x,z,...] }
// base: ground height; top/min: wall top and bottom above base; roofH: roof above the wall top.
export function forEachBuilding(city, tileIndex, fn) {
  const { dv } = city;
  const list = tileIndex == null ? city.tiles : [city.tiles[tileIndex]];
  for (const t of list) {
    let at = t.off;
    for (let k = 0; k < t.n; k++) {
      const b = {
        base: dv.getInt16(at, true) / 10,
        top: dv.getUint16(at + 2, true) / 10,
        min: dv.getUint16(at + 4, true) / 10,
        roofH: dv.getUint16(at + 6, true) / 10,
        shape: dv.getUint8(at + 8),
        windows: dv.getUint8(at + 9) & 3, // 0 plain, 1 Haussmann windows, 2 modern glass bands
        wall: [dv.getUint8(at + 10), dv.getUint8(at + 11), dv.getUint8(at + 12)],
        roof: [dv.getUint8(at + 13), dv.getUint8(at + 14), dv.getUint8(at + 15)],
      };
      const r = readRings(dv, at + 17, dv.getUint8(at + 16));
      b.rings = r.rings;
      at = r.at;
      fn(b);
    }
  }
}

// Ground features: { line, code, width, rings }. Codes: 1 water, 2 park, 3 pitch, 4 cemetery,
// 5 railway land, 6 square, 7 parking, 8 bridge, 9 wood, 10 running track,
// 20 main road, 21 street, 22 footpath, 23 railway line.
export function forEachGround(ground, tileIndex, fn) {
  const { dv } = ground;
  const t = ground.tiles[tileIndex];
  let at = t.off;
  for (let k = 0; k < t.n; k++) {
    const line = dv.getUint8(at) === 1;
    const code = dv.getUint8(at + 1);
    const width = dv.getUint8(at + 2) * Q;
    const r = readRings(dv, at + 4, dv.getUint8(at + 3));
    at = r.at;
    fn({ line, code, width, rings: r.rings });
  }
}

// Trees: { x, z, h, crown, tile, k } (crown = radius; k = index among the tile's drawn trees).
// Trees listed in tree-clear.js (in front of rings, on the Champ de Mars strip) are left out everywhere.
const clearKey = (x, z) => `${Math.round(x)},${Math.round(z)}`;
const CLEARED = new Set(TREE_CLEAR.map(([x, z]) => clearKey(x, z)));
export function forEachTree(trees, tileIndex, fn, { all = false } = {}) {
  const { dv } = trees;
  const first = tileIndex == null ? 0 : tileIndex;
  const list = tileIndex == null ? trees.tiles : [trees.tiles[tileIndex]];
  list.forEach((t, ti) => {
    let k = 0;
    for (let n = 0, at = t.off; n < t.n; n++, at += 6) {
      const x = dv.getInt16(at, true) * Q; const z = dv.getInt16(at + 2, true) * Q;
      if (!all && CLEARED.has(clearKey(x, z))) continue;
      fn({ x, z, h: dv.getUint8(at + 4), crown: dv.getUint8(at + 5) / 4, tile: first + ti, k: k++ });
    }
  });
}

export function parseTerrain(buf) {
  const dv = new DataView(buf);
  const nx = dv.getUint16(4, true);
  const nz = dv.getUint16(6, true);
  const x0 = dv.getFloat32(8, true);
  const z0 = dv.getFloat32(12, true);
  const ts = dv.getFloat32(16, true);
  const h = new Int16Array(buf.slice(20, 20 + nx * nz * 2));
  return { nx, nz, x0, z0, ts, h };
}

// Ground height (game metres) at a point. With the water mask (loadParis attaches it), the river
// edge is a sharp drop at the quay: land points ignore the river's grid corners and water points
// sit at the water level, instead of a 40 m slope from the quay down to the water.
export function terrainAt(t, x, z) {
  const w = t.water;
  if (!w) return gridAt(t, x, z);
  const m = w.at(x, z);
  if (m < 0) return gridAt(t, x, z);
  const i = Math.min(t.nx - 2, Math.max(0, Math.floor((x - t.x0) / t.ts)));
  const j = Math.min(t.nz - 2, Math.max(0, Math.floor((z - t.z0) / t.ts)));
  const u = Math.min(1, Math.max(0, (x - t.x0) / t.ts - i)); const v = Math.min(1, Math.max(0, (z - t.z0) / t.ts - j));
  let wl = Infinity; let sum = 0; let acc = 0; let hi = -Infinity;
  for (let c = 0; c < 4; c++) {
    const ci = i + (c & 1); const cj = j + (c >> 1);
    const h = t.h[cj * t.nx + ci] / 10;
    const wet = w.at(t.x0 + ci * t.ts, t.z0 + cj * t.ts) === 1;
    if (wet) { wl = Math.min(wl, h); continue; }
    const wt = ((c & 1) ? u : 1 - u) * ((c >> 1) ? v : 1 - v);
    sum += wt; acc += wt * h; hi = Math.max(hi, h);
  }
  if (m === 1) {
    if (wl < Infinity) return wl;
    // water narrower than the grid: take the level of the nearest wet corners round about
    for (let r = 1; r <= 3 && wl === Infinity; r++) {
      for (let cj = j - r; cj <= j + 1 + r; cj++) for (let ci = i - r; ci <= i + 1 + r; ci++) {
        if (ci < 0 || cj < 0 || ci >= t.nx || cj >= t.nz) continue;
        if (w.at(t.x0 + ci * t.ts, t.z0 + cj * t.ts) === 1) wl = Math.min(wl, t.h[cj * t.nx + ci] / 10);
      }
    }
    return wl < Infinity ? wl : gridAt(t, x, z);
  }
  if (sum > 1e-6) return acc / sum;
  return hi > -Infinity ? hi : gridAt(t, x, z);
}

// Water mask: 1 water, 0 land, -1 no water in that tile. 2.5 m cells, built per tile on first use.
export function makeWater(ground) {
  const TILE = 1000; const CELL = 2.5; const G = TILE / CELL;
  const cache = new Map();
  const rings = (tile) => { const out = []; forEachGround(ground, tile, (f) => { if (!f.line && f.code === 1) out.push(f.rings); }); return out; };
  function mask(tile) {
    let m = cache.get(tile);
    if (m !== undefined) return m;
    const feats = rings(tile);
    if (!feats.length) { cache.set(tile, null); return null; }
    const ox = ground.gx + (tile % ground.tx) * TILE; const oz = ground.gz + Math.floor(tile / ground.tx) * TILE;
    m = new Uint8Array(G * G);
    const xs = [];
    for (const rs of feats) {
      for (let j = 0; j < G; j++) {
        const z = oz + (j + 0.5) * CELL; xs.length = 0;
        for (const r of rs) {
          for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) {
            const za = r[a + 1]; const zb = r[b + 1];
            if ((za > z) !== (zb > z)) xs.push(r[a] + ((r[b] - r[a]) * (z - za)) / (zb - za));
          }
        }
        if (xs.length < 2) continue;
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const i0 = Math.max(0, Math.ceil((xs[k] - ox) / CELL - 0.5)); const i1 = Math.min(G - 1, Math.floor((xs[k + 1] - ox) / CELL - 0.5));
          for (let i = i0; i <= i1; i++) m[j * G + i] = 1;
        }
      }
    }
    let wetCells = 0; for (let q = 0; q < m.length; q++) wetCells += m[q];
    if (!wetCells) m = null; // the water's outline only passes near this tile
    else m.wet = wetCells;
    cache.set(tile, m);
    return m;
  }
  const tileOf = (x, z) => {
    const ti = Math.floor((x - ground.gx) / TILE); const tj = Math.floor((z - ground.gz) / TILE);
    return ti < 0 || tj < 0 || ti >= ground.tx || tj >= ground.tz ? -1 : tj * ground.tx + ti;
  };
  // the river's edges near a point, for snapping the terrain mesh and building the quay walls
  const segCache = new Map();
  function segments(tile) {
    let s = segCache.get(tile);
    if (s) return s;
    s = [];
    for (const rs of rings(tile)) for (const r of rs) for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) s.push(r[b], r[b + 1], r[a], r[a + 1]);
    segCache.set(tile, s);
    return s;
  }
  return {
    at(x, z) {
      const tile = tileOf(x, z); if (tile < 0) return -1;
      const m = mask(tile); if (!m) return -1;
      const ox = ground.gx + (tile % ground.tx) * TILE; const oz = ground.gz + Math.floor(tile / ground.tx) * TILE;
      const i = Math.min(G - 1, Math.floor((x - ox) / CELL)); const j = Math.min(G - 1, Math.floor((z - oz) / CELL));
      return m[j * G + i];
    },
    hasWater: (tile) => !!mask(tile),
    // river or canal water (not a fountain or a pond): the tiles that get quays and a fine ground mesh
    hasRiver(tile) {
      const m = mask(tile); if (!m || m.wet < 1500) return false;
      let big = false;
      for (const rs of rings(tile)) {
        const r = rs[0]; let x0 = Infinity; let x1 = -Infinity; let z0 = Infinity; let z1 = -Infinity;
        for (let a = 0; a < r.length; a += 2) { x0 = Math.min(x0, r[a]); x1 = Math.max(x1, r[a]); z0 = Math.min(z0, r[a + 1]); z1 = Math.max(z1, r[a + 1]); }
        if (Math.hypot(x1 - x0, z1 - z0) > 400) { big = true; break; }
      }
      return big;
    },
    segments,
    nearestEdge(x, z, maxD) {
      const tile = tileOf(x, z); if (tile < 0 || !mask(tile)) return null;
      const s = segments(tile); let best = null; let bd = maxD;
      for (let k = 0; k < s.length; k += 4) {
        const ax = s[k]; const az = s[k + 1]; const dx = s[k + 2] - ax; const dz = s[k + 3] - az;
        if (Math.min(ax, ax + dx) > x + bd || Math.max(ax, ax + dx) < x - bd || Math.min(az, az + dz) > z + bd || Math.max(az, az + dz) < z - bd) continue;
        const L2 = dx * dx + dz * dz || 1; const tt = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        const px = ax + dx * tt; const pz = az + dz * tt; const d = Math.hypot(px - x, pz - z);
        if (d < bd) { bd = d; best = { x: px, z: pz, d }; }
      }
      return best;
    },
  };
}

function gridAt(t, x, z) {
  const fi = (x - t.x0) / t.ts;
  const fj = (z - t.z0) / t.ts;
  const i = Math.min(t.nx - 2, Math.max(0, Math.floor(fi)));
  const j = Math.min(t.nz - 2, Math.max(0, Math.floor(fj)));
  const u = Math.min(1, Math.max(0, fi - i));
  const v = Math.min(1, Math.max(0, fj - j));
  const k = j * t.nx + i;
  const h = t.h;
  return ((h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + t.nx] * (1 - u) + h[k + t.nx + 1] * u) * v) / 10;
}

// How far a point is outside the Boulevard Peripherique (negative inside).
export function outsidePeri(meta, x, z) {
  const [cx, cz] = meta.centre;
  let a = (Math.atan2(z - cz, x - cx) * 180) / Math.PI;
  a = ((a % 360) + 360) % 360;
  const i = Math.floor(a);
  const f = a - i;
  const r = meta.periR[i] * (1 - f) + meta.periR[(i + 1) % 360] * f;
  return Math.hypot(x - cx, z - cz) - r;
}

// Load everything (browser: fetch; Node: pass a reader returning ArrayBuffers).
export async function loadParis(read = async (name) => (await fetch(`/paris/${name}`)).arrayBuffer()) {
  const [cityBuf, groundBuf, treesBuf, terrainBuf, metaBuf, bridgesBuf, boatsBuf] = await Promise.all(
    ['city.bin', 'ground.bin', 'trees.bin', 'terrain.bin', 'meta.json', 'bridges.json', 'boats.json'].map((n) => read(n).catch(() => null)),
  );
  const ground = parseTiled(groundBuf);
  const terrain = parseTerrain(terrainBuf);
  terrain.water = makeWater(ground);
  return {
    city: parseTiled(cityBuf),
    ground,
    trees: parseTiled(treesBuf),
    terrain,
    meta: JSON.parse(new TextDecoder().decode(metaBuf)),
    bridges: JSON.parse(new TextDecoder().decode(bridgesBuf)),
    boats: boatsBuf ? JSON.parse(new TextDecoder().decode(boatsBuf)) : [],
  };
}

// ---------------------------------------------------------------------------
// Crash test: the ground, every building outline (with courtyards) and tree crowns.
// ---------------------------------------------------------------------------
const CELL = 50;

function insideRing(r, x, z) {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i]; const zi = r[i + 1]; const xj = r[j]; const zj = r[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function ringDistance(r, x, z) {
  let best = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const ax = r[j]; const az = r[j + 1];
    const dx = r[i] - ax; const dz = r[i + 1] - az;
    const len = dx * dx + dz * dz;
    const t = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len)) : 0;
    const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
    if (d < best) best = d;
  }
  return best;
}
// Horizontal distance from a point to a footprint (0 inside, courtyards are open).
export function footprintDistanceRings(rings, x, z) {
  if (insideRing(rings[0], x, z)) {
    for (let k = 1; k < rings.length; k++) {
      if (insideRing(rings[k], x, z)) return ringDistance(rings[k], x, z);
    }
    return 0;
  }
  let d = ringDistance(rings[0], x, z);
  for (let k = 1; k < rings.length; k++) d = Math.min(d, ringDistance(rings[k], x, z));
  return d;
}

// Distance from a point to a tree (crown ellipsoid or trunk), 0 inside.
export function treeSolid(t, y, th, cr) {
  const a = Math.max(1.5, cr * 1.08 * 0.92); const b = Math.max(1.2, th * 0.48 * 0.92);
  return { tree: true, tile: t.tile, k: t.k, x: t.x, z: t.z, y: y + th * 0.6, a, b, base: y, ttop: y + th * 0.45, tr: Math.max(0.25, cr * 0.08),
    minX: t.x - a, maxX: t.x + a, minZ: t.z - a, maxZ: t.z + a };
}
export function treeDist(s, p) {
  const dh = Math.hypot(p.x - s.x, p.z - s.z); const dy = p.y - s.y;
  const q = Math.hypot(dh / s.a, dy / s.b);
  const crown = q <= 1 ? 0 : Math.hypot(dh, dy) * (1 - 1 / q);
  const ty = p.y < s.base ? s.base - p.y : (p.y > s.ttop ? p.y - s.ttop : 0);
  const trunk = Math.hypot(Math.max(0, dh - s.tr), ty);
  return Math.min(crown, trunk);
}

// radius: the default collision sphere; gridRadius: the largest radius test() will be asked about.
export function makeParisHitTest(paris, radius, gridRadius = radius) {
  const solids = []; // { rings, bottom, top, minX, maxX, minZ, maxZ } or a tree { x, z, y, r }
  forEachBuilding(paris.city, null, (b) => {
    const r0 = b.rings[0];
    let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
    for (let i = 0; i < r0.length; i += 2) {
      minX = Math.min(minX, r0[i]); maxX = Math.max(maxX, r0[i]);
      minZ = Math.min(minZ, r0[i + 1]); maxZ = Math.max(maxZ, r0[i + 1]);
    }
    const roof = b.shape === SHAPE.FLAT ? 0 : b.roofH * (b.shape === SHAPE.MANSARD ? 0.7 : 0.85);
    solids.push({ rings: b.rings, bottom: b.min > 0 ? b.base + b.min : -1e9, top: b.base + b.top + roof, wallTop: b.base + b.top, minX, maxX, minZ, maxZ });
  });
  // the hand-made landmarks (landmarks.js)
  const parts = [...landmarkParts(paris.meta, (x, z) => terrainAt(paris.terrain, x, z)), ...bridgeParts(paris), ...boatParts(paris)];
  for (const s of landmarkSolids(parts)) {
    let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
    for (let i = 0; i < s.ring.length; i += 2) {
      minX = Math.min(minX, s.ring[i]); maxX = Math.max(maxX, s.ring[i]);
      minZ = Math.min(minZ, s.ring[i + 1]); maxZ = Math.max(maxZ, s.ring[i + 1]);
    }
    solids.push({ rings: [s.ring], bottom: s.bottom, top: s.top, minX, maxX, minZ, maxZ });
  }
  // trees inside a footprint stand on the roof (as paris-worker.js draws them)
  const nBuild = solids.length; const bgrid = new Map();
  for (let idx = 0; idx < nBuild; idx++) {
    const s = solids[idx]; if (s.wallTop === undefined) continue;
    for (let i = Math.floor(s.minX / CELL); i <= Math.floor(s.maxX / CELL); i++) {
      for (let j = Math.floor(s.minZ / CELL); j <= Math.floor(s.maxZ / CELL); j++) { const k = i * 100000 + j; let l = bgrid.get(k); if (!l) bgrid.set(k, (l = [])); l.push(idx); }
    }
  }
  const roofAt = (x, z) => {
    let top = -1e9;
    for (const idx of bgrid.get(Math.floor(x / CELL) * 100000 + Math.floor(z / CELL)) || []) {
      const s = solids[idx];
      if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ || !insideRing(s.rings[0], x, z)) continue;
      if (s.rings.slice(1).some((r) => insideRing(r, x, z))) continue;
      top = Math.max(top, s.wallTop);
    }
    return top;
  };
  forEachTree(paris.trees, null, (t) => {
    const g = terrainAt(paris.terrain, t.x, t.z); const roof = roofAt(t.x, t.z);
    const onRoof = roof > g + 3; const S = paris.meta.scale; // roof-garden trees are small (as paris-worker.js draws them)
    const y = onRoof ? roof : g; const th = onRoof ? Math.min(t.h, 7 * S) : t.h; const cr = onRoof ? Math.min(t.crown, 2.6 * S) : t.crown;
    // As drawn (paris-scene.js treeGeo): a wide, flat crown (1.08 x crown across, 0.48 x height up and down,
    // centred at 60% of the height; 0.92 for the facets) and a trunk (0.08 x crown thick, 45% of the height).
    solids.push(treeSolid(t, y, th, cr));
  });
  const defaultRadius = radius;
  const grid = new Map();
  solids.forEach((s, idx) => {
    for (let i = Math.floor((s.minX - gridRadius) / CELL); i <= Math.floor((s.maxX + gridRadius) / CELL); i++) {
      for (let j = Math.floor((s.minZ - gridRadius) / CELL); j <= Math.floor((s.maxZ + gridRadius) / CELL); j++) {
        const key = i * 100000 + j;
        let list = grid.get(key);
        if (!list) grid.set(key, (list = []));
        list.push(idx);
      }
    }
  });
  // Fatso smashes through trees: test(p, r, { smash: true }) knocks them down instead of hitting them.
  // A smashed tree is gone for everyone until resetSmashed() (end of the run / race).
  const smashed = new Set();
  const test = (p, radius = defaultRadius, opts = null) => {
    if (p.y < terrainAt(paris.terrain, p.x, p.z) + 1.6 * (radius / 3.2)) return true; // the ground
    // the quay walls: the ground a wingspan away (the river edge is a sheer drop)
    const r = radius * 0.8;
    if (p.y < Math.max(terrainAt(paris.terrain, p.x + r, p.z), terrainAt(paris.terrain, p.x - r, p.z), terrainAt(paris.terrain, p.x, p.z + r), terrainAt(paris.terrain, p.x, p.z - r)) + 0.5) return true;
    const list = grid.get(Math.floor(p.x / CELL) * 100000 + Math.floor(p.z / CELL));
    if (!list) return false;
    for (const idx of list) {
      const s = solids[idx];
      if (p.x < s.minX - radius || p.x > s.maxX + radius || p.z < s.minZ - radius || p.z > s.maxZ + radius) continue;
      if (s.tree) {
        if (smashed.has(idx)) continue;
        if (treeDist(s, p) < radius * 0.6) {
          if (!(opts && opts.smash)) return true;
          smashed.add(idx);
          test.onSmash && test.onSmash(s);
        }
        continue;
      }
      if (p.y - radius > s.top || p.y + radius < s.bottom) continue;
      const dh = footprintDistanceRings(s.rings, p.x, p.z);
      const dy = p.y > s.top ? p.y - s.top : (p.y < s.bottom ? s.bottom - p.y : 0);
      if (Math.hypot(dh, dy) < radius) return true;
    }
    return false;
  };
  // Room around a point: distance to the nearest solid or the ground (capped at maxR).
  test.clearance = (p, maxR = 40) => {
    let best = Math.min(maxR, p.y - terrainAt(paris.terrain, p.x, p.z));
    const seen = new Set();
    for (let i = Math.floor((p.x - maxR) / CELL); i <= Math.floor((p.x + maxR) / CELL); i++) {
      for (let j = Math.floor((p.z - maxR) / CELL); j <= Math.floor((p.z + maxR) / CELL); j++) {
        const list = grid.get(i * 100000 + j);
        if (!list) continue;
        for (const idx of list) {
          if (seen.has(idx)) continue;
          seen.add(idx);
          const s = solids[idx];
          if (p.x < s.minX - best || p.x > s.maxX + best || p.z < s.minZ - best || p.z > s.maxZ + best) continue;
          let d;
          if (s.tree && smashed.has(idx)) continue;
          if (s.tree) d = treeDist(s, p);
          else {
            const dh = footprintDistanceRings(s.rings, p.x, p.z);
            const dy = p.y > s.top ? p.y - s.top : (p.y < s.bottom ? s.bottom - p.y : 0);
            d = Math.hypot(dh, dy);
          }
          if (d < best) best = Math.max(0, d);
        }
      }
    }
    return best;
  };
  test.count = solids.length;
  // What a sphere at p touches first: 'ground', a tree solid or a building solid (tools).
  test.which = (p, radius = defaultRadius) => {
    if (p.y < terrainAt(paris.terrain, p.x, p.z) + 1.6 * (radius / 3.2)) return 'ground';
    for (const idx of grid.get(Math.floor(p.x / CELL) * 100000 + Math.floor(p.z / CELL)) || []) {
      const s = solids[idx];
      if (s.tree ? treeDist(s, p) < radius * 0.6 : (p.y - radius <= s.top && p.y + radius >= s.bottom && Math.hypot(footprintDistanceRings(s.rings, p.x, p.z), p.y > s.top ? p.y - s.top : (p.y < s.bottom ? s.bottom - p.y : 0)) < radius)) return s;
    }
    return null;
  };
  test.resetSmashed = () => { const had = smashed.size; smashed.clear(); return had; };
  return test;
}
