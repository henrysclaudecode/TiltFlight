// Draws the hand-made landmarks (landmarks.js): one mesh per material, flat shaded.
import * as THREE from 'three';
import { landmarkParts } from './landmarks.js';

function canvasTexture(size, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function materials(S) {
  // wrought iron lattice: a frame with a cross in every panel, see-through between
  const lattice = canvasTexture(128, (g, n) => {
    g.clearRect(0, 0, n, n);
    g.strokeStyle = '#fff';
    g.lineWidth = 22; g.strokeRect(0, 0, n, n);
    g.lineWidth = 12; g.beginPath(); g.moveTo(0, 0); g.lineTo(n, n); g.moveTo(n, 0); g.lineTo(0, n); g.stroke();
  });
  // stone: courses of blocks
  const stone = canvasTexture(128, (g, n) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, n, n);
    g.fillStyle = 'rgba(0,0,0,0.10)';
    for (let r = 0; r < 4; r++) {
      g.fillRect(0, r * (n / 4), n, 2);
      for (let k = 0; k < 3; k++) g.fillRect(((k + (r % 2) * 0.5) * n) / 3, r * (n / 4), 2, n / 4);
    }
  });
  // the tower's dark glass: floors and window mullions
  const tower = canvasTexture(64, (g, n) => {
    g.fillStyle = '#3e464e'; g.fillRect(0, 0, n, n);
    g.fillStyle = '#56626d'; g.fillRect(0, 0, n, n * 0.62);
    g.fillStyle = '#2c3237'; g.fillRect(0, n * 0.62, n, n * 0.38);
    g.fillStyle = '#58636c'; g.fillRect(0, 0, 3, n);
  });
  return {
    iron: { mat: new THREE.MeshLambertMaterial({ color: 0x8a7158, map: lattice, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide }), tile: 7 * S },
    deck: { mat: new THREE.MeshLambertMaterial({ color: 0x7a6552 }), tile: 0 },
    stone: { mat: new THREE.MeshLambertMaterial({ color: 0xd6ccb4, map: stone }), tile: 6 * S },
    roof: { mat: new THREE.MeshLambertMaterial({ color: 0x6d757b }), tile: 0 },
    white: { mat: new THREE.MeshLambertMaterial({ color: 0xf1eee6, map: stone }), tile: 6 * S },
    glass: { mat: new THREE.MeshPhongMaterial({ color: 0xa9c0c8, specular: 0xffffff, shininess: 90, transparent: true, opacity: 0.55, map: lattice, side: THREE.DoubleSide, depthWrite: false }), tile: 2.9 * S },
    tower: { mat: new THREE.MeshPhongMaterial({ color: 0xffffff, map: tower, specular: 0x8899aa, shininess: 60 }), tile: 3.9 * S },
  };
}

export function createLandmarks(paris, groundAt) {
  const S = paris.meta.scale;
  const mats = materials(S);
  const buf = {};
  const parts = landmarkParts(paris.meta, groundAt);
  const a = new THREE.Vector3(); const b = new THREE.Vector3(); const c = new THREE.Vector3(); const n = new THREE.Vector3();
  const tri = (key, p0, p1, p2, uv0, uv1, uv2, centre) => {
    a.subVectors(p1, p0); b.subVectors(p2, p0); n.crossVectors(a, b);
    if (n.lengthSq() < 1e-6) return;
    n.normalize();
    c.set((p0.x + p1.x + p2.x) / 3 - centre.x, (p0.y + p1.y + p2.y) / 3 - centre.y, (p0.z + p1.z + p2.z) / 3 - centre.z);
    if (n.dot(c) < 0) { [p1, p2] = [p2, p1]; [uv1, uv2] = [uv2, uv1]; n.negate(); }
    const B = buf[key] || (buf[key] = { pos: [], nor: [], uv: [] });
    for (const [p, uv] of [[p0, uv0], [p1, uv1], [p2, uv2]]) { B.pos.push(p.x, p.y, p.z); B.nor.push(n.x, n.y, n.z); B.uv.push(uv[0], uv[1]); }
  };
  for (const p of parts) {
    const tile = mats[p.mat].tile || 1;
    const m = p.bot.length;
    const V = (q, y) => new THREE.Vector3(q[0], y, q[1]);
    const centre = new THREE.Vector3();
    p.bot.concat(p.top).forEach(([x, z]) => centre.add(new THREE.Vector3(x, 0, z)));
    centre.multiplyScalar(1 / (2 * m)); centre.y = (p.y0 + p.y1) / 2;
    let u = 0;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const b0 = V(p.bot[i], p.y0); const b1 = V(p.bot[j], p.y0); const t0 = V(p.top[i], p.y1); const t1 = V(p.top[j], p.y1);
      const len = Math.hypot(p.bot[j][0] - p.bot[i][0], p.bot[j][1] - p.bot[i][1]) || Math.hypot(p.top[j][0] - p.top[i][0], p.top[j][1] - p.top[i][1]);
      const u0 = u / tile; const u1 = (u + len) / tile; const v0 = p.y0 / tile; const v1 = p.y1 / tile;
      tri(p.mat, b0, b1, t1, [u0, v0], [u1, v0], [u1, v1], centre);
      tri(p.mat, b0, t1, t0, [u0, v0], [u1, v1], [u0, v1], centre);
      u += len;
    }
    const cap = (ring, y, up) => {
      const c0 = V(ring[0], y); const cc = new THREE.Vector3(centre.x, y - (up ? 1 : -1), centre.z);
      for (let i = 1; i < m - 1; i++) tri(p.mat, c0, V(ring[i], y), V(ring[i + 1], y), [ring[0][0] / tile, ring[0][1] / tile], [ring[i][0] / tile, ring[i][1] / tile], [ring[i + 1][0] / tile, ring[i + 1][1] / tile], cc);
    };
    cap(p.top, p.y1, true);
    if (!p.ground) cap(p.bot, p.y0, false);
  }
  const group = new THREE.Group();
  for (const [key, B] of Object.entries(buf)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mats[key].mat);
    mesh.castShadow = key !== 'glass';
    mesh.receiveShadow = true;
    mesh.name = 'landmark-' + key;
    group.add(mesh);
  }
  return group;
}
