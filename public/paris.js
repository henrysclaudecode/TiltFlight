// Paris, baked from OpenStreetMap (tools/paris/*.py -> public/paris/*.bin).
// Shared by the screen, the tile worker and Node tools: no Three.js here.
//
// Files (little endian):
//   city.bin    buildings by 1 km tile   ground.bin  water/parks/roads for the ground textures
//   trees.bin   trees by tile            terrain.bin heights on a 40 m grid     meta.json
// Coordinates are game metres (2.25 x real size), stored as int16 in 0.5 m units.

import { landmarkParts, landmarkSolids } from './landmarks.js';
import { bridgeParts } from './bridges.js';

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

// Trees: { x, z, h, crown } (crown = radius).
export function forEachTree(trees, tileIndex, fn) {
  const { dv } = trees;
  const list = tileIndex == null ? trees.tiles : [trees.tiles[tileIndex]];
  for (const t of list) {
    for (let k = 0, at = t.off; k < t.n; k++, at += 6) {
      fn({ x: dv.getInt16(at, true) * Q, z: dv.getInt16(at + 2, true) * Q, h: dv.getUint8(at + 4), crown: dv.getUint8(at + 5) / 4 });
    }
  }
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

// Ground height (game metres) at a point, bilinear.
export function terrainAt(t, x, z) {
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
  const [cityBuf, groundBuf, treesBuf, terrainBuf, metaBuf, bridgesBuf] = await Promise.all(
    ['city.bin', 'ground.bin', 'trees.bin', 'terrain.bin', 'meta.json', 'bridges.json'].map((n) => read(n)),
  );
  return {
    city: parseTiled(cityBuf),
    ground: parseTiled(groundBuf),
    trees: parseTiled(treesBuf),
    terrain: parseTerrain(terrainBuf),
    meta: JSON.parse(new TextDecoder().decode(metaBuf)),
    bridges: JSON.parse(new TextDecoder().decode(bridgesBuf)),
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

export function makeParisHitTest(paris, radius) {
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
  const parts = [...landmarkParts(paris.meta, (x, z) => terrainAt(paris.terrain, x, z)), ...bridgeParts(paris)];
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
    // the crown (a ball around 62% of the height); trunks are thin enough to ignore
    const r = Math.max(2, cr * 0.75);
    solids.push({ tree: true, x: t.x, z: t.z, y: y + th * 0.62, r, minX: t.x - r, maxX: t.x + r, minZ: t.z - r, maxZ: t.z + r });
  });
  const grid = new Map();
  solids.forEach((s, idx) => {
    for (let i = Math.floor((s.minX - radius) / CELL); i <= Math.floor((s.maxX + radius) / CELL); i++) {
      for (let j = Math.floor((s.minZ - radius) / CELL); j <= Math.floor((s.maxZ + radius) / CELL); j++) {
        const key = i * 100000 + j;
        let list = grid.get(key);
        if (!list) grid.set(key, (list = []));
        list.push(idx);
      }
    }
  });
  const test = (p) => {
    if (p.y < terrainAt(paris.terrain, p.x, p.z) + 1.6) return true; // the ground
    const list = grid.get(Math.floor(p.x / CELL) * 100000 + Math.floor(p.z / CELL));
    if (!list) return false;
    for (const idx of list) {
      const s = solids[idx];
      if (p.x < s.minX - radius || p.x > s.maxX + radius || p.z < s.minZ - radius || p.z > s.maxZ + radius) continue;
      if (s.tree) {
        if (Math.hypot(p.x - s.x, (p.y - s.y) * 1.4, p.z - s.z) < s.r + radius * 0.5) return true;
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
          if (s.tree) d = Math.hypot(p.x - s.x, (p.y - s.y) * 1.4, p.z - s.z) - s.r;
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
  return test;
}
