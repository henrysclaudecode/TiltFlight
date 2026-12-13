// Paris on screen: streams 1 km tiles around the camera (built by paris-worker.js),
// draws the terrain with its ground texture, buildings with window rows, and trees.
import * as THREE from 'three';
import { loadParis, makeParisHitTest, terrainAt, outsidePeri } from './paris.js';
import { createLandmarks } from './landmarks-scene.js';

let VIEW = 5800;            // tiles closer than this are shown (fog hides the edge); setView() changes it
const NEAR_TEX = 1700;      // closer tiles get the sharp ground texture
let TREE_VIEW = 2600;       // trees are drawn this far
let DETAIL = 1100;          // dormers, chimneys, awnings, lamps and cars this close (0 = off, Low graphics)
const TREE_NEAR = 800;      // trees this close get the detailed model
const MAX_JOBS = 3;

export async function createParis(scene, renderer, { radius, maxRadius = radius }) {
  const paris = await loadParis();
  const { meta, terrain } = paris;
  const S = meta.scale;
  const TILE = meta.tile;
  const [TX, TZ] = meta.tiles;
  const [GX, GZ] = meta.origin;
  const hits = makeParisHitTest(paris, radius, maxRadius);

  const group = new THREE.Group();
  group.visible = true;
  scene.add(group);

  // Beyond the map: plain ground, a little below the city. It frames the map instead of
  // lying under it (under it, it fought the river for the same pixels far away).
  const outerMat = new THREE.MeshLambertMaterial({ color: 0x9a978f });
  const W = 45000; const x0 = GX; const x1 = GX + TX * TILE; const z0 = GZ; const z1 = GZ + TZ * TILE;
  for (const [ax, az, bx, bz] of [[x0 - W, z0 - W, x1 + W, z0], [x0 - W, z1, x1 + W, z1 + W], [x0 - W, z0, x0, z1], [x1, z0, x1 + W, z1]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(bx - ax, bz - az), outerMat);
    m.rotation.x = -Math.PI / 2; m.position.set((ax + bx) / 2, -3, (az + bz) / 2);
    group.add(m);
  }
  // and fills the gaps under the map while tiles load, well below the river (no flicker)
  const under = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), outerMat);
  under.rotation.x = -Math.PI / 2; under.position.set((x0 + x1) / 2, -45, (z0 + z1) / 2);
  group.add(under);

  // The hand-made landmarks (always there: they are seen from far away).
  const landmarks = createLandmarks(paris, (x, z) => terrainAt(terrain, x, z));
  group.add(landmarks);

  // Walls: window rows from the shader (one floor every 3.1 m, bays every 3 m, real size).
  const wallMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  wallMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 info;\nvarying vec3 vInfo;\nvarying vec3 vW;\nvarying vec3 vNw;\nvarying float vDist;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = info;\nvW = (modelMatrix * vec4(position, 1.0)).xyz;\nvNw = normal;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvDist = -mvPosition.z;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vInfo;\nvarying vec3 vW;\nvarying vec3 vNw;\nvarying float vDist;\nfloat h11(float n) { return fract(sin(n * 12.9898) * 43758.5453); }')
      .replace('#include <color_fragment>', `diffuseColor.rgb *= pow(vColor, vec3(2.2)); // stored as sRGB bytes
        if (vInfo.y > 1.5 && abs(vNw.y) < 0.3) {
          // stations, shops and halls: ribbons of glass between concrete bands
          float S = ${S.toFixed(3)};
          float rel = vW.y - vInfo.x;
          float fromTop = vInfo.z - vW.y;
          float along = -vW.x * vNw.z + vW.z * vNw.x;
          float fy = fract(rel / (4.2 * S));
          float fade = 1.0 - smoothstep(1400.0, 3200.0, vDist);
          vec3 base = diffuseColor.rgb; vec3 c = base;
          if (fy > 0.3 && fy < 0.88) c = abs(fract(along / (1.6 * S)) - 0.5) > 0.46 ? base * 0.75 : vec3(0.12, 0.15, 0.18);
          if (rel < 4.2 * S && fy > 0.12 && fy < 0.88) c = vec3(0.1, 0.12, 0.14);
          if (fromTop < 0.6 * S) c = base * 1.12;
          diffuseColor.rgb = mix(base, c, fade);
        } else if (vInfo.y > 0.5 && abs(vNw.y) < 0.3) {
          // a Haussmann front: rusticated shops, tall windows in stone surrounds,
          // iron balconies on the 2nd and top floors, the cornice under the roof
          float S = ${S.toFixed(3)};
          // each building its own proportions: 7 variants from its base and wall top
          // (the same formula as paris-worker.js bayOf, so the dormers line up)
          float vk = mod(floor(vInfo.x * 4.0 + 0.5) * 3.0 + floor(vInfo.z * 4.0 + 0.5) * 5.0, 7.0);
          float bw = vk < 0.5 ? 2.8 : vk < 1.5 ? 3.2 : vk < 2.5 ? 2.9 : vk < 3.5 ? 3.4 : vk < 4.5 ? 3.0 : vk < 5.5 ? 3.1 : 2.7;
          float F0 = 3.1 * S;
          float F = F0 * (0.92 + 0.04 * mod(vk * 3.0, 5.0));
          float ww = 0.19 + 0.02 * mod(vk * 2.0, 4.0); // half width of a window, in bays
          float style = mod(vk, 3.0);
          float rel = vW.y - vInfo.x;
          float fromTop = vInfo.z - vW.y;
          float along = -vW.x * vNw.z + vW.z * vNw.x;
          float bay = along / (bw * S);
          float fx = fract(bay);
          float fade = 1.0 - smoothstep(1400.0, 3200.0, vDist);
          float near = 1.0 - smoothstep(500.0, 1100.0, vDist);
          vec3 base = diffuseColor.rgb * (0.95 + 0.017 * vk);
          vec3 c = base;
          vec3 glass = vec3(0.17, 0.2, 0.24);
          vec3 iron = vec3(0.07, 0.075, 0.08);
          float G = F0 * 1.25;
          if (rel < G) {
            c *= 1.0 - 0.13 * step(fract(rel / (0.55 * S)), 0.09) * near; // rustication
            float hb = h11(floor(bay) + floor(vInfo.x * 7.0) + floor(vNw.x * 3.0 + vNw.z * 5.0));
            bool shop = rel > F0 * 0.1 && rel < F0 * 0.86 && fx > 0.1 && fx < 0.9;
            vec3 front = hb < 0.3 ? vec3(0.16, 0.18, 0.16) : hb < 0.5 ? vec3(0.32, 0.12, 0.1) : hb < 0.7 ? vec3(0.1, 0.13, 0.22) : vec3(0.55, 0.5, 0.42);
            if (shop) c = mix(c, glass, 0.7);
            else if (rel > F0 * 0.06 && rel < F0 * 0.9 && fx > 0.07 && fx < 0.93) c = mix(c, front, 0.6); // painted shop fronts
            if (hb < 0.5 && rel > F0 * 0.86 && rel < F0 * 1.02 && fx > 0.05 && fx < 0.95) {
              vec3 aw = hb < 0.14 ? vec3(0.55, 0.1, 0.1) : hb < 0.26 ? vec3(0.12, 0.3, 0.2) : hb < 0.38 ? vec3(0.12, 0.16, 0.32) : vec3(0.42, 0.12, 0.16);
              if (hb < 0.2 && fract(along / (0.5 * S)) < 0.5) aw = mix(aw, vec3(0.85, 0.82, 0.75), 0.7);
              c = aw;
            }
            if (rel > G - 0.35 * S) c = base * 1.12; // string course
          } else {
            float r2 = rel - G;
            float k = floor(r2 / F);
            float fy = fract(r2 / F);
            float floors = floor((vInfo.z - vInfo.x - G) / F);
            bool balcony = floors >= 4.0 && (k == 1.0 || (style < 1.5 && k == floors - 1.0) || (style > 1.5 && k == 4.0));
            float tall = k == 0.0 || k == 1.0 ? 0.88 : 0.82;
            if (abs(fx - 0.5) < ww + 0.05 && fy > 0.06 && fy < tall + 0.04) c = base * (1.0 + 0.1 * near); // stone surround
            if (style > 0.5 && fy > 0.97) c = base * 1.08; // string courses between the floors
            if (abs(fx - 0.5) < ww && fy > 0.1 && fy < tall) {
              c = glass;
              if (abs(fx - 0.5) < 0.012 || abs(fy - 0.62) < 0.012) c = base * 0.9; // the frame of the casement
            }
            if (balcony) {
              if (fy < 0.035) c = base * 1.15; // the slab
              else if (fy < 0.2) c = mix(c, iron, step(0.45, fract(along / (0.16 * S))) * 0.85 + 0.1);
            } else if (abs(fx - 0.5) < ww && fy > 0.1 && fy < 0.22) {
              c = mix(c, iron, step(0.5, fract(along / (0.13 * S))) * 0.85 * near + 0.2); // window railings
            }
            if (fy > 0.95 && (k == 0.0 && floors >= 4.0 || k == floors - 2.0 && floors >= 4.0)) c *= 0.82; // shadow under a balcony
          }
          if (fromTop < 0.55 * S) c = base * 1.16; // cornice
          else if (fromTop < 0.85 * S) c = base * 0.72;
          diffuseColor.rgb = mix(base, c, fade);
        }`);
  };

  // Trees: a trunk and a rounded crown (unit size, scaled per tree).
  const treeGeo = (() => {
    const trunk = new THREE.CylinderGeometry(0.06, 0.08, 0.45, 5).translate(0, 0.225, 0).toNonIndexed();
    const crown = new THREE.IcosahedronGeometry(1, 0).scale(1.08, 0.48, 1.08).translate(0, 0.6, 0).toNonIndexed(); // the wide, rounded crown of a plane tree
    const paint = (g, c) => {
      const col = new THREE.Color(c);
      const a = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return g;
    };
    const parts = [paint(trunk, '#b3a888'), paint(crown, '#ffffff')];
    const merged = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) {
      const arrs = parts.map((g) => g.attributes[name].array);
      const out = new Float32Array(arrs.reduce((n, a) => n + a.length, 0));
      let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
      merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
    }
    return merged;
  })();
  // Close up: a real trunk with a fork and a lumpy crown of several blobs.
  const treeGeoHi = (() => {
    const parts = [];
    const add = (g, c) => {
      g = g.toNonIndexed(); const col = new THREE.Color(c); const a = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); parts.push(g);
    };
    add(new THREE.CylinderGeometry(0.045, 0.075, 0.5, 7).translate(0, 0.25, 0), '#b3a888');
    add(new THREE.CylinderGeometry(0.02, 0.035, 0.28, 5).rotateZ(0.6).translate(-0.08, 0.55, 0), '#9c9478');
    add(new THREE.CylinderGeometry(0.02, 0.035, 0.28, 5).rotateZ(-0.55).translate(0.08, 0.56, 0.02), '#9c9478');
    for (const [x, y, z, r, c] of [[0, 0.66, 0, 0.72, '#ffffff'], [-0.42, 0.6, 0.18, 0.5, '#f2f2f2'], [0.4, 0.62, -0.2, 0.52, '#e8e8e8'], [0.1, 0.62, 0.45, 0.46, '#f6f6f6'], [-0.1, 0.84, -0.3, 0.45, '#ececec']]) {
      add(new THREE.IcosahedronGeometry(r, 1).scale(1, 0.62, 1).translate(x, y, z), c);
    }
    const merged = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) {
      const arrs = parts.map((g) => g.attributes[name].array);
      const out = new Float32Array(arrs.reduce((n, a) => n + a.length, 0));
      let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
      merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
    }
    return merged;
  })();
  // Paris street trees are mostly London planes: pale, mottled trunks and light, wide crowns.
  // The per-tree green tints only the crowns (painted grey); trunks keep their own bark colour.
  const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  treeMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      #ifdef USE_COLOR
      if (color.r - color.b > 0.05) {
        vColor = color * (0.82 + 0.3 * fract(sin(dot(position.xy * 37.0 + position.z * 11.0, vec2(12.9898, 78.233))) * 43758.5453));
      }
      #endif`);
  };
  // the close-up detail: colours are sRGB bytes like the buildings'
  const detailMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  detailMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb *= pow(vColor, vec3(2.2));'); };
  const GREENS = ['#6b8b46', '#74944d', '#5f7f41', '#7d9b53', '#678746', '#59783d', '#82a058'].map((c) => new THREE.Color(c));

  // Terrain patch for a tile (the height grid lines up with the tiles).
  // Tiles with water get a fine mesh whose vertices next to the river's edge are snapped onto
  // it (the water side at the water level, the land side at the quay): a sheer quay wall.
  function terrainGeo(i, j) {
    const W = terrain.water; const wet = W && W.hasRiver(j * TX + i);
    const step = wet ? 10 : terrain.ts;
    const n = Math.round(TILE / step);
    const pos = new Float32Array((n + 1) * (n + 1) * 3);
    const uv = new Float32Array((n + 1) * (n + 1) * 2);
    const ox = GX + i * TILE; const oz = GZ + j * TILE;
    // water mask at the vertices, with a one-vertex margin so neighbouring tiles agree on their shared edge
    const M1 = n + 3; const m = wet ? new Int8Array(M1 * M1) : null;
    if (wet) for (let b = -1; b <= n + 1; b++) for (let a = -1; a <= n + 1; a++) m[(b + 1) * M1 + a + 1] = W.at(ox + a * step, oz + b * step) === 1 ? 1 : 0;
    for (let b = 0; b <= n; b++) {
      for (let a = 0; a <= n; a++) {
        const k = b * (n + 1) + a;
        let x = ox + a * step; let z = oz + b * step;
        const y = terrainAt(terrain, x, z);
        if (wet) {
          const me = m[(b + 1) * M1 + a + 1]; let edge = false; // next to the other kind (diagonals too: the cells are split on one)
          for (let db = 0; db <= 2; db++) for (let da = 0; da <= 2; da++) if (m[(b + db) * M1 + a + da] !== me) edge = true;
          if (edge) {
            // onto the edge, then into the quay wall's body (0.3 m out to 1.1 m in): water vertices 0.2 m and
            // land ones 0.9 m inland, so the step from the water up to the quay is hidden inside the wall
            const e = W.nearestEdge(x, z, step * 1.5);
            if (e && e.d > 1e-3) {
              const ux = (e.x - x) / e.d; const uz = (e.z - z) / e.d; // towards the edge
              if (me === 1) { x = e.x + ux * 0.2; z = e.z + uz * 0.2; } else { const q = Math.min(0.9, e.d); x = e.x - ux * q; z = e.z - uz * q; }
            }
          }
        }
        pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
        uv[k * 2] = (x - ox) / TILE; uv[k * 2 + 1] = (z - oz) / TILE;
      }
    }
    const index = [];
    for (let b = 0; b < n; b++) {
      for (let a = 0; a < n; a++) {
        const k = b * (n + 1) + a;
        index.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }

  const worker = new Worker('/paris-worker.js', { type: 'module' });
  const tiles = new Map(); // tile index -> { i, j, obj, pending, texSize, tex, ground, trees }
  let jobs = 0;
  const waiters = [];

  worker.onmessage = (e) => {
    const { tile, texSize, b, tex, trees, detail } = e.data;
    jobs--;
    if (detail) {
      const t = tiles.get(tile);
      if (t) t.detailPending = false;
      if (t && !t.dropped && !t.detail && detail.position.length && DETAIL > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(detail.position, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(detail.normal, 3));
        g.setAttribute('color', new THREE.BufferAttribute(detail.color, 3, true));
        g.computeBoundingSphere();
        t.detail = new THREE.Mesh(g, detailMat);
        t.detail.castShadow = t.detail.receiveShadow = true;
        group.add(t.detail);
      }
      if (jobs === 0) waiters.splice(0).forEach((f) => f());
      return;
    }
    const t = tiles.get(tile);
    if (!t || t.dropped) { tex.close && tex.close(); return; }
    t.pending = false;
    // ground texture (always), buildings and trees (first time only)
    const texture = new THREE.Texture(tex);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    texture.flipY = false;
    texture.needsUpdate = true;
    if (t.tex) t.tex.dispose();
    t.tex = texture; t.texSize = texSize;
    if (!t.ground) {
      t.ground = new THREE.Mesh(terrainGeo(t.i, t.j), new THREE.MeshLambertMaterial({ map: texture }));
      t.ground.receiveShadow = true;
      group.add(t.ground);
    } else {
      t.ground.material.map = texture; t.ground.material.needsUpdate = true;
    }
    if (b && b.position.length && !t.buildings) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(b.position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(b.normal, 3));
      g.setAttribute('color', new THREE.BufferAttribute(b.color, 3, true));
      g.setAttribute('info', new THREE.BufferAttribute(b.info, 3));
      g.setIndex(new THREE.BufferAttribute(b.index, 1));
      g.computeBoundingSphere();
      t.buildings = new THREE.Mesh(g, wallMat);
      t.buildings.castShadow = t.buildings.receiveShadow = true;
      group.add(t.buildings);
    }
    if (trees && trees.length && !t.trees) {
      const n = trees.length / 5;
      const mesh = new THREE.InstancedMesh(treeGeo, treeMat, n);
      mesh.castShadow = mesh.receiveShadow = true;
      const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const p = new THREE.Vector3(); const s = new THREE.Vector3();
      const up = new THREE.Vector3(0, 1, 0);
      for (let k = 0; k < n; k++) {
        const x = trees[k * 5]; const y = trees[k * 5 + 1]; const z = trees[k * 5 + 2]; const h = trees[k * 5 + 3]; const c = trees[k * 5 + 4];
        q.setFromAxisAngle(up, (x * 13.7 + z * 7.1) % 6.283);
        m.compose(p.set(x, y, z), q, s.set(c, h, c));
        mesh.setMatrixAt(k, m);
        mesh.setColorAt(k, GREENS[Math.abs(Math.floor(x * 3 + z * 7)) % GREENS.length]);
      }
      mesh.computeBoundingSphere();
      t.trees = mesh;
      group.add(mesh);
      (knocked.get(tile) || []).forEach((k) => hideTree(mesh, k));
    }
    if (jobs === 0) waiters.splice(0).forEach((f) => f());
  };

  function want(pos) {
    const out = [];
    const ci = (pos.x - GX) / TILE; const cj = (pos.z - GZ) / TILE;
    const r = Math.ceil(VIEW / TILE);
    for (let j = Math.floor(cj) - r; j <= Math.floor(cj) + r; j++) {
      for (let i = Math.floor(ci) - r; i <= Math.floor(ci) + r; i++) {
        if (i < 0 || j < 0 || i >= TX || j >= TZ) continue;
        const dx = Math.max(0, Math.abs(i + 0.5 - ci) - 0.5) * TILE;
        const dz = Math.max(0, Math.abs(j + 0.5 - cj) - 0.5) * TILE;
        const d = Math.hypot(dx, dz);
        if (d < VIEW) out.push({ tile: j * TX + i, i, j, d });
      }
    }
    return out.sort((a, b) => a.d - b.d);
  }

  // pos: one point, or several (split screen: both cameras); a tile counts by its nearest point.
  function update(pos) {
    let wanted;
    if (Array.isArray(pos)) {
      const best = new Map();
      for (const q of pos) for (const w of want(q)) { const b = best.get(w.tile); if (!b || w.d < b.d) best.set(w.tile, w); }
      wanted = [...best.values()].sort((a, b) => a.d - b.d);
    } else wanted = want(pos);
    const keep = new Set(wanted.map((w) => w.tile));
    for (const [k, t] of tiles) {
      if (keep.has(k)) continue;
      t.dropped = true;
      for (const o of [t.ground, t.buildings, t.trees, t.detail]) if (o) { group.remove(o); o.geometry !== treeGeo && o.geometry !== treeGeoHi && o.geometry.dispose(); }
      if (t.ground) t.ground.material.dispose();
      if (t.trees) t.trees.dispose();
      if (t.tex) t.tex.dispose();
      tiles.delete(k);
    }
    for (const w of wanted) {
      let t = tiles.get(w.tile);
      const texSize = w.d < 600 ? 2048 : w.d < NEAR_TEX ? 1024 : 128; // sharp ground (kerbs, markings) close by
      if (!t) { t = { i: w.i, j: w.j }; tiles.set(w.tile, t); }
      if (t.trees) { t.trees.visible = w.d < TREE_VIEW; t.trees.geometry = DETAIL > 0 && w.d < TREE_NEAR ? treeGeoHi : treeGeo; }
      if (t.detail && w.d > DETAIL + 500) { group.remove(t.detail); t.detail.geometry.dispose(); t.detail = null; }
      if (t.pending || jobs >= MAX_JOBS) continue;
      if (t.ground && !t.detail && !t.detailPending && w.d < DETAIL) { t.detailPending = true; jobs++; worker.postMessage({ tile: w.tile, detail: true }); continue; }
      if (!t.ground || (t.texSize !== texSize && (texSize > t.texSize || w.d > (t.texSize === 2048 ? 1100 : NEAR_TEX + 600)))) {
        t.pending = true; jobs++;
        worker.postMessage({ tile: w.tile, texSize, full: !t.ground });
      }
    }
  }

  // Trees Fatso knocked down (tile -> Set of tree indices): hidden until resetTrees().
  const knocked = new Map();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  function hideTree(mesh, k) {
    if (k >= mesh.count) return;
    if (!mesh.userData.orig) mesh.userData.orig = new Map();
    if (!mesh.userData.orig.has(k)) { const m = new THREE.Matrix4(); mesh.getMatrixAt(k, m); mesh.userData.orig.set(k, m); }
    mesh.setMatrixAt(k, hidden);
    mesh.instanceMatrix.needsUpdate = true;
  }
  function knockTree(tile, k) {
    if (!knocked.has(tile)) knocked.set(tile, new Set());
    knocked.get(tile).add(k);
    const t = tiles.get(tile);
    if (t && t.trees) hideTree(t.trees, k);
  }
  function resetTrees() {
    for (const tile of knocked.keys()) {
      const t = tiles.get(tile);
      const orig = t && t.trees && t.trees.userData.orig;
      if (!orig) continue;
      orig.forEach((m, k) => t.trees.setMatrixAt(k, m));
      orig.clear();
      t.trees.instanceMatrix.needsUpdate = true;
    }
    knocked.clear();
    hits.resetSmashed();
  }

  // Load everything near a point (before showing the city).
  function preload(pos) {
    return new Promise((resolve) => {
      const tick = () => {
        update(pos);
        const near = want(pos).filter((w) => w.d < 2500);
        if (near.every((w) => tiles.get(w.tile) && tiles.get(w.tile).ground)) resolve();
        else setTimeout(tick, 50);
      };
      tick();
    });
  }

  return {
    paris, meta, group, landmarks, hits, preload, update, knockTree, resetTrees,
    setView: (view, treeView, detail = 0) => {
      VIEW = view; TREE_VIEW = treeView; DETAIL = detail;
      if (!detail) for (const t of tiles.values()) if (t.detail) { group.remove(t.detail); t.detail.geometry.dispose(); t.detail = null; }
    },
    terrainAt: (x, z) => terrainAt(terrain, x, z),
    outside: (x, z) => outsidePeri(meta, x, z),
    stats: () => ({ tiles: tiles.size, ready: [...tiles.values()].filter((t) => t.ground).length, jobs }),
  };
}
