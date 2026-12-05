// Paris on screen: streams 1 km tiles around the camera (built by paris-worker.js),
// draws the terrain with its ground texture, buildings with window rows, and trees.
import * as THREE from 'three';
import { loadParis, makeParisHitTest, terrainAt, outsidePeri } from './paris.js';
import { createLandmarks } from './landmarks-scene.js';

let VIEW = 5800;            // tiles closer than this are shown (fog hides the edge); setView() changes it
const NEAR_TEX = 1700;      // closer tiles get the sharp ground texture
let TREE_VIEW = 2600;       // trees are drawn this far
const MAX_JOBS = 3;

export async function createParis(scene, renderer, { radius }) {
  const paris = await loadParis();
  const { meta, terrain } = paris;
  const S = meta.scale;
  const TILE = meta.tile;
  const [TX, TZ] = meta.tiles;
  const [GX, GZ] = meta.origin;
  const hits = makeParisHitTest(paris, radius);

  const group = new THREE.Group();
  group.visible = true;
  scene.add(group);

  // Beyond the map: plain ground, a little below the city.
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(90000, 90000), new THREE.MeshLambertMaterial({ color: 0x9a978f }));
  outer.rotation.x = -Math.PI / 2;
  outer.position.set(GX + (TX * TILE) / 2, -3, GZ + (TZ * TILE) / 2);
  group.add(outer);

  // The hand-made landmarks (always there: they are seen from far away).
  const landmarks = createLandmarks(paris, (x, z) => terrainAt(terrain, x, z));
  group.add(landmarks);

  // Walls: window rows from the shader (one floor every 3.1 m, bays every 3 m, real size).
  const wallMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  wallMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 info;\nvarying vec2 vInfo;\nvarying vec3 vW;\nvarying vec3 vNw;\nvarying float vDist;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = info;\nvW = (modelMatrix * vec4(position, 1.0)).xyz;\nvNw = normal;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvDist = -mvPosition.z;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vInfo;\nvarying vec3 vW;\nvarying vec3 vNw;\nvarying float vDist;')
      .replace('#include <color_fragment>', `diffuseColor.rgb *= pow(vColor, vec3(2.2)); // stored as sRGB bytes
        if (vInfo.y > 0.5 && abs(vNw.y) < 0.3) {
          float F = ${(3.1 * S).toFixed(3)};
          float rel = vW.y - vInfo.x;
          float along = -vW.x * vNw.z + vW.z * vNw.x;
          float fx = fract(along / ${(3.0 * S).toFixed(3)});
          float fy = fract(rel / F);
          float fade = 1.0 - smoothstep(1400.0, 3200.0, vDist);
          vec3 glass = vec3(0.21, 0.25, 0.30);
          if (rel < F * 1.25) {
            // shopfronts on the ground floor
            if (rel > F * 0.12 && rel < F * 1.0 && fx > 0.12 && fx < 0.88) diffuseColor.rgb = mix(diffuseColor.rgb, glass, 0.62 * fade);
          } else {
            if (fy > 0.3 && fy < 0.8 && fx > 0.3 && fx < 0.7) diffuseColor.rgb = mix(diffuseColor.rgb, glass, 0.78 * fade);
            else if (fy > 0.28 && fy < 0.32 && fx > 0.24 && fx < 0.76) diffuseColor.rgb *= 1.0 - 0.25 * fade; // balcony line
          }
          if (fy < 0.04) diffuseColor.rgb *= 1.0 - 0.08 * fade;
        }`);
  };

  // Trees: a trunk and a rounded crown (unit size, scaled per tree).
  const treeGeo = (() => {
    const trunk = new THREE.CylinderGeometry(0.06, 0.08, 0.45, 5).translate(0, 0.225, 0).toNonIndexed();
    const crown = new THREE.IcosahedronGeometry(1, 0).scale(1, 0.45, 1).translate(0, 0.6, 0).toNonIndexed();
    const paint = (g, c) => {
      const col = new THREE.Color(c);
      const a = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return g;
    };
    const parts = [paint(trunk, '#6b5a48'), paint(crown, '#ffffff')];
    const merged = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) {
      const arrs = parts.map((g) => g.attributes[name].array);
      const out = new Float32Array(arrs.reduce((n, a) => n + a.length, 0));
      let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
      merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
    }
    return merged;
  })();
  const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const GREENS = ['#5d7d43', '#668849', '#55753e', '#6f8f4e', '#4f6e3a'].map((c) => new THREE.Color(c));

  // Terrain patch for a tile (the height grid lines up with the tiles).
  function terrainGeo(i, j) {
    const n = Math.round(TILE / terrain.ts);
    const pos = new Float32Array((n + 1) * (n + 1) * 3);
    const uv = new Float32Array((n + 1) * (n + 1) * 2);
    const ox = GX + i * TILE; const oz = GZ + j * TILE;
    for (let b = 0; b <= n; b++) {
      for (let a = 0; a <= n; a++) {
        const k = b * (n + 1) + a;
        const x = ox + a * terrain.ts; const z = oz + b * terrain.ts;
        pos[k * 3] = x; pos[k * 3 + 1] = terrainAt(terrain, x, z); pos[k * 3 + 2] = z;
        uv[k * 2] = a / n; uv[k * 2 + 1] = b / n;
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
    const { tile, texSize, b, tex, trees } = e.data;
    jobs--;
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
      g.setAttribute('info', new THREE.BufferAttribute(b.info, 2));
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

  function update(pos) {
    const wanted = want(pos);
    const keep = new Set(wanted.map((w) => w.tile));
    for (const [k, t] of tiles) {
      if (keep.has(k)) continue;
      t.dropped = true;
      for (const o of [t.ground, t.buildings, t.trees]) if (o) { group.remove(o); o.geometry !== treeGeo && o.geometry.dispose(); }
      if (t.ground) t.ground.material.dispose();
      if (t.trees) t.trees.dispose();
      if (t.tex) t.tex.dispose();
      tiles.delete(k);
    }
    for (const w of wanted) {
      let t = tiles.get(w.tile);
      const texSize = w.d < NEAR_TEX ? 512 : 128;
      if (!t) { t = { i: w.i, j: w.j }; tiles.set(w.tile, t); }
      if (t.trees) t.trees.visible = w.d < TREE_VIEW;
      if (t.pending || jobs >= MAX_JOBS) continue;
      if (!t.ground || (t.texSize !== texSize && (texSize > t.texSize || w.d > NEAR_TEX + 600))) {
        t.pending = true; jobs++;
        worker.postMessage({ tile: w.tile, texSize, full: !t.ground });
      }
    }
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
    paris, meta, group, landmarks, hits, preload, update,
    setView: (view, treeView) => { VIEW = view; TREE_VIEW = treeView; },
    terrainAt: (x, z) => terrainAt(terrain, x, z),
    outside: (x, z) => outsidePeri(meta, x, z),
    stats: () => ({ tiles: tiles.size, ready: [...tiles.values()].filter((t) => t.ground).length, jobs }),
  };
}
