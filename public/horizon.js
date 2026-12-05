// The sky and what lies beyond the map: a blue sky fading to a warm haze at the horizon, a few
// fair-weather clouds, the hills round Paris and the towers of La Defense as hazy silhouettes.
// Everything here is drawn first, behind the city (no depth), and follows the camera, so far-off
// things keep their true direction and size on screen however far the camera can see.
import * as THREE from 'three';

export const HAZE = new THREE.Color(0xdfe4e3);   // the horizon (and the fog)
const ZENITH = new THREE.Color(0x77a3d6);
const R = 7000; // the backdrop's radius round the camera (inside camera.far)

// hills round Paris: [lon, lat, height above the Seine (real m), half width (real m)]
const HILLS = [
  [2.2133, 48.8710, 136, 2200], // Mont Valerien
  [2.2150, 48.8350, 120, 3500], // Saint-Cloud
  [2.2300, 48.8050, 128, 3500], // Meudon
  [2.2700, 48.7930, 140, 3000], // Plateau de Chatillon
  [2.3600, 48.7880, 92, 5000],  // Villejuif
  [2.4450, 48.8800, 98, 3000],  // Romainville
  [2.5100, 48.8770, 88, 2500],  // Plateau d'Avron
  [2.2500, 48.9750, 140, 3000], // Sannois
  [2.3200, 49.0150, 165, 7000], // Montmorency forest
];
// La Defense: [lon, lat, height (real m), width, depth (real m)]
const TOWERS = [
  [2.2404, 48.8888, 231, 45, 30], // Tour First
  [2.2392, 48.8902, 220, 40, 34], // Hekla
  [2.2465, 48.8910, 194, 50, 32], // Majunga
  [2.2416, 48.8930, 187, 46, 46], // Total Coupole
  [2.2425, 48.8937, 179, 50, 30], // CB21
  [2.2396, 48.8960, 178, 40, 40], // Saint-Gobain
  [2.2420, 48.8915, 167, 38, 30], // Trinity
  [2.2395, 48.8916, 165, 40, 32], // EDF
  [2.2440, 48.8880, 150, 45, 28], // Areva
  [2.2470, 48.8935, 140, 40, 30], // Granite
  [2.2480, 48.8880, 120, 50, 30],
  [2.2370, 48.8880, 115, 45, 30],
];

function cloudTexture() {
  const W = 1024; const H = 256;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); const img = g.createImageData(W, H);
  const rnd = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x, y, per) => { // tileable value noise
    const i = Math.floor(x); const j = Math.floor(y); const fx = x - i; const fy = y - j;
    const sx = fx * fx * (3 - 2 * fx); const sy = fy * fy * (3 - 2 * fy);
    const a = rnd(i % per, j); const b = rnd((i + 1) % per, j); const c = rnd(i % per, j + 1); const d = rnd((i + 1) % per, j + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let v = 0; let amp = 0.5; let f = 1;
      for (let o = 0; o < 5; o++) { v += amp * noise((x / W) * 12 * f, (y / H) * 3 * f, 12 * f); amp *= 0.5; f *= 2; }
      const c = Math.max(0, Math.min(1, (v - 0.52) * 4.5)); // scattered cumulus
      const k = (y * W + x) * 4;
      img.data[k] = 255; img.data[k + 1] = 255; img.data[k + 2] = 255; img.data[k + 3] = Math.round(c * 235);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; // no seam where the bearing wraps round
  return t;
}

export function createHorizon(scene, meta, sunDir) {
  const S = meta.scale;
  const toGame = (lon, lat) => [(lon - meta.lon0) * Math.cos((meta.lat0 * Math.PI) / 180) * 111320 * S, -(lat - meta.lat0) * 110540 * S];
  const group = new THREE.Group(); scene.add(group);

  // the sky dome: gradient, sun glow and clouds (u = bearing, v = height above the horizon)
  const sky = new THREE.Mesh(new THREE.SphereGeometry(R * 1.1, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: { clouds: { value: cloudTexture() }, haze: { value: HAZE.clone() }, zenith: { value: ZENITH.clone() }, sun: { value: sunDir.clone() } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D clouds; uniform vec3 haze; uniform vec3 zenith; uniform vec3 sun; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir); float h = max(d.y, 0.0);
        vec3 c = mix(haze, zenith, pow(h, 0.55));
        float s = max(dot(d, normalize(sun)), 0.0);
        c += vec3(1.0, 0.95, 0.85) * (pow(s, 64.0) * 0.6 + pow(s, 6.0) * 0.08);
        if (d.y > 0.0) {
          vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, d.y / (d.y + 0.25) * 1.25); // clouds flatten toward the horizon
          float a = texture2D(clouds, uv).a * smoothstep(0.02, 0.18, d.y);
          vec3 cc = mix(vec3(0.83, 0.85, 0.88), vec3(1.0), smoothstep(0.0, 0.7, s * 0.6 + 0.4));
          c = mix(c, mix(cc, haze, 1.0 - smoothstep(0.0, 0.25, d.y)), a);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -20; sky.frustumCulled = false;
  group.add(sky);

  // the hills: a ring of silhouette round the camera, raised by the hills' true angles
  const N = 240;
  const hillGeo = new THREE.BufferGeometry();
  const hp = new Float32Array((N + 1) * 2 * 3); hillGeo.setAttribute('position', new THREE.BufferAttribute(hp, 3));
  const idx = []; for (let k = 0; k < N; k++) { const a = k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } hillGeo.setIndex(idx);
  const hillMat = new THREE.MeshBasicMaterial({ color: HAZE.clone().lerp(new THREE.Color(0x8b9aa3), 0.42), depthWrite: false, depthTest: false, fog: false, side: THREE.DoubleSide });
  const hills = new THREE.Mesh(hillGeo, hillMat); hills.renderOrder = -19; hills.frustumCulled = false; group.add(hills);
  const hillPts = HILLS.map(([lon, lat, h, w]) => { const [x, z] = toGame(lon, lat); return { x, z, h: h * S, w: w * S }; });

  // La Defense: boxes lit from the sun's side, faded into the haze
  const towers = new THREE.Group(); group.add(towers);
  const lit = HAZE.clone().lerp(new THREE.Color(0xb7c0c6), 0.55); const shade = HAZE.clone().lerp(new THREE.Color(0x6f7d88), 0.5);
  const towerGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const cols = []; const nrm = towerGeo.attributes.normal;
  for (let i = 0; i < nrm.count; i++) { const d = nrm.getX(i) * sunDir.x + nrm.getY(i) * sunDir.y + nrm.getZ(i) * sunDir.z; const c = d > 0.2 ? lit : shade; cols.push(c.r, c.g, c.b); }
  towerGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const towerMat = new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, depthTest: false, fog: false });
  const towerList = TOWERS.map(([lon, lat, h, w, d]) => {
    const [x, z] = toGame(lon, lat);
    const m = new THREE.Mesh(towerGeo, towerMat); m.renderOrder = -18; m.frustumCulled = false; towers.add(m);
    return { m, x, z, h: h * S, w: w * S, d: d * S };
  });
  // the Grande Arche: a hollow cube
  const [ax, az] = toGame(2.2361, 48.8925);
  const arch = []; const A = 108 * S; const T = 18 * S;
  for (const [dx, dy, sx, sy] of [[0, A - T / 2, A, T], [0, T / 2, A, T], [-(A - T) / 2, A / 2, T, A], [(A - T) / 2, A / 2, T, A]]) {
    const m = new THREE.Mesh(towerGeo, towerMat); m.renderOrder = -18; m.frustumCulled = false; towers.add(m);
    arch.push({ m, dx, dy, sx, sy });
  }

  function update(cam) {
    sky.position.copy(cam.position);
    // hills
    const cy = cam.position.y;
    for (let k = 0; k <= N; k++) {
      const b = (k / N) * Math.PI * 2; const dx = Math.cos(b); const dz = Math.sin(b);
      let e = -0.04;
      for (const p of hillPts) {
        const vx = p.x - cam.position.x; const vz = p.z - cam.position.z; const D = Math.hypot(vx, vz);
        const diff = Math.atan2(Math.sin(b - Math.atan2(vz, vx)), Math.cos(b - Math.atan2(vz, vx)));
        const aw = Math.atan(p.w / D);
        const h = p.h * Math.exp(-((diff / aw) ** 2)) * (0.9 + 0.1 * Math.sin(b * 37));
        e = Math.max(e, Math.atan((h - cy) / D));
      }
      const o = k * 6;
      hp[o] = cam.position.x + dx * R; hp[o + 1] = cy + Math.tan(-0.08) * R; hp[o + 2] = cam.position.z + dz * R;
      hp[o + 3] = hp[o]; hp[o + 4] = cy + Math.tan(e) * R; hp[o + 5] = hp[o + 2];
    }
    hillGeo.attributes.position.needsUpdate = true;
    // towers: drawn at their true direction, shrunk onto the backdrop when farther than it
    const place = (m, x, z, y0, sx, sy, sz) => {
      const vx = x - cam.position.x; const vz = z - cam.position.z; const D = Math.hypot(vx, vz);
      const k = Math.min(1, R / D);
      m.position.set(cam.position.x + vx * k, cy + (y0 - cy) * k, cam.position.z + vz * k);
      m.scale.set(sx * k, sy * k, sz * k);
    };
    for (const t of towerList) place(t.m, t.x, t.z, 0, t.w, t.h, t.d);
    for (const a of arch) { place(a.m, ax + a.dx, az, a.dy - a.sy / 2, a.sx, a.sy, A); }
  }
  return { update };
}
