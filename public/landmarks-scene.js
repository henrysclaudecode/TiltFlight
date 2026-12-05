// Draws the hand-made landmarks (landmarks.js): one mesh per material, flat shaded, with
// painted canvas textures for the small details (portals, rose windows, sculpture, lattice).
import * as THREE from 'three';
import { landmarkParts } from './landmarks.js';
import { bridgeParts } from './bridges.js';
import { boatParts } from './boats.js';

const STONE = '#d9cfb7';
const WHITE = '#f2eee6';

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  draw(g, w, h, rnd);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
// arch shapes: x centre, y bottom, w wide, h high (to the top)
function pointedPath(g, x, y, w, h) {
  g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x - w / 2, y - h + w * 0.75);
  g.quadraticCurveTo(x - w / 2, y - h + w * 0.12, x, y - h);
  g.quadraticCurveTo(x + w / 2, y - h + w * 0.12, x + w / 2, y - h + w * 0.75);
  g.lineTo(x + w / 2, y); g.closePath();
}
function roundPath(g, x, y, w, h) {
  g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x - w / 2, y - h + w / 2);
  g.arc(x, y - h + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w / 2, y); g.closePath();
}
function fillPath(g, path, args, color) { path(g, ...args); g.fillStyle = color; g.fill(); }
function band(g, w, y, h, color) { g.fillStyle = color; g.fillRect(0, y, w, h); }
function blocks(g, w, h, rows, cols, color = 'rgba(70,55,35,0.13)') {
  g.fillStyle = color;
  for (let r = 0; r < rows; r++) {
    const y = (r * h) / rows; g.fillRect(0, y, w, 1.5);
    for (let k = 0; k < cols; k++) g.fillRect(((k + (r % 2) * 0.5) * w) / cols, y, 1.5, h / rows);
  }
}
function rose(g, x, y, r) {
  g.fillStyle = '#2f3440'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.strokeStyle = STONE; g.lineWidth = r * 0.07;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(x, y, r * 0.55, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(x, y, r * 0.2, 0, Math.PI * 2); g.stroke();
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2; g.lineWidth = r * (k % 2 ? 0.035 : 0.06);
    g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.2, y + Math.sin(a) * r * 0.2); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke();
  }
  // glints of coloured glass
  for (let k = 0; k < 24; k++) {
    const a = ((k + 0.5) / 24) * Math.PI * 2; g.fillStyle = ['#5a4a8a', '#8a3a3a', '#3a5a8a'][k % 3];
    g.beginPath(); g.arc(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78, r * 0.08, 0, Math.PI * 2); g.fill();
  }
}
function figures(g, x0, x1, y, h, rnd, light, dark) { // a row of carved figures
  for (let x = x0; x < x1; x += h * 0.32) {
    const ox = x + rnd() * h * 0.08; const hh = h * (0.8 + rnd() * 0.2);
    g.fillStyle = dark; g.beginPath(); g.ellipse(ox + 1.5, y - hh * 0.38 + 1.5, h * 0.1, hh * 0.38, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = light; g.beginPath(); g.ellipse(ox, y - hh * 0.38, h * 0.1, hh * 0.38, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(ox, y - hh * 0.86, h * 0.065, 0, Math.PI * 2); g.fill();
  }
}

function textures() {
  return {
    // wrought-iron lattice: frame, a big cross, a fine diagonal mesh
    lattice: canvasTexture(256, 256, (g, n) => {
      g.clearRect(0, 0, n, n); g.strokeStyle = '#fff';
      g.lineWidth = 20; g.strokeRect(0, 0, n, n);
      g.lineWidth = 11; g.beginPath(); g.moveTo(0, 0); g.lineTo(n, n); g.moveTo(n, 0); g.lineTo(0, n); g.stroke();
      g.lineWidth = 3.5; g.beginPath();
      for (let k = -n; k <= n; k += n / 4) { g.moveTo(k, 0); g.lineTo(k + n, n); g.moveTo(k + n, 0); g.lineTo(k, n); }
      g.stroke();
      g.lineWidth = 7; g.beginPath(); g.moveTo(0, n / 2); g.lineTo(n, n / 2); g.stroke();
    }),
    // the first-floor gallery: arcaded lattice
    frieze: canvasTexture(128, 192, (g, w, h) => {
      g.clearRect(0, 0, w, h); g.fillStyle = '#fff';
      g.fillRect(0, 0, w, 16); g.fillRect(0, h - 22, w, 22); g.fillRect(0, 0, 10, h);
      g.globalCompositeOperation = 'source-over';
      g.lineWidth = 8; g.strokeStyle = '#fff'; g.beginPath(); g.arc(w / 2, 80, w / 2 - 10, Math.PI, 0); g.stroke();
      g.lineWidth = 4; g.beginPath(); g.moveTo(0, 16); g.lineTo(w, h - 22); g.moveTo(w, 16); g.lineTo(0, h - 22); g.stroke();
    }),
    cabin: canvasTexture(64, 128, (g, w, h) => {
      g.fillStyle = '#6b5a48'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#4b5a66'; g.fillRect(6, 18, w - 12, h - 40);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(6, 18, (w - 12) / 2, h - 40);
    }),
    antenna: canvasTexture(16, 64, (g, w, h) => { g.fillStyle = '#f3f1ec'; g.fillRect(0, 0, w, h); g.fillStyle = '#c8392e'; g.fillRect(0, 0, w, h / 2); }),
    stone: canvasTexture(256, 256, (g, w, h) => { g.fillStyle = STONE; g.fillRect(0, 0, w, h); blocks(g, w, h, 8, 4); }),
    bstone: canvasTexture(256, 256, (g, w, h) => { g.fillStyle = '#c9bfa6'; g.fillRect(0, 0, w, h); blocks(g, w, h, 6, 3, 'rgba(60,50,35,0.16)'); }),
    railing: canvasTexture(64, 64, (g, n) => {
      g.clearRect(0, 0, n, n); g.fillStyle = '#fff';
      g.fillRect(0, 0, n, 7); g.fillRect(0, n - 7, n, 7);
      for (let x = 2; x < n; x += 10) g.fillRect(x, 0, 3, n);
    }),
    white: canvasTexture(256, 256, (g, w, h) => { g.fillStyle = WHITE; g.fillRect(0, 0, w, h); blocks(g, w, h, 8, 4, 'rgba(90,85,70,0.08)'); }),
    // Arc de Triomphe: coffered vaults, the frieze, the attic's shields, the sculpture
    coffer: canvasTexture(128, 128, (g, n) => {
      g.fillStyle = '#c9bea4'; g.fillRect(0, 0, n, n);
      g.fillStyle = '#a99d84'; g.fillRect(14, 14, n - 28, n - 28);
      g.fillStyle = '#8f846d'; g.fillRect(28, 28, n - 56, n - 56);
      g.fillStyle = '#d8ccb0'; g.beginPath(); g.arc(n / 2, n / 2, 14, 0, Math.PI * 2); g.fill();
    }),
    arcFrieze: canvasTexture(256, 96, (g, w, h, rnd) => {
      g.fillStyle = '#cfc4aa'; g.fillRect(0, 0, w, h);
      band(g, w, 0, 8, '#e2d8c0'); band(g, w, h - 8, 8, '#b8ad94');
      figures(g, 6, w, h - 10, h - 22, rnd, '#e6dcc4', '#9c917a');
    }),
    arcAttic: canvasTexture(128, 256, (g, w, h) => {
      g.fillStyle = STONE; g.fillRect(0, 0, w, h); blocks(g, w, h, 6, 2);
      band(g, w, h - 26, 26, '#c9bfa6'); band(g, w, 0, 14, '#c9bfa6');
      g.fillStyle = '#b5aa90'; g.fillRect(0, 14, 10, h - 40);
      g.fillStyle = '#c4b99e'; g.beginPath(); g.ellipse(w / 2 + 5, h / 2, 30, 38, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#9d927a'; g.lineWidth = 5; g.stroke();
      g.fillStyle = '#9d927a'; g.fillRect(w / 2 - 8, h / 2 + 46, 26, 6);
    }),
    arcRelief: canvasTexture(256, 320, (g, w, h, rnd) => {
      const grd = g.createLinearGradient(0, 0, w, h); grd.addColorStop(0, '#d6cbb1'); grd.addColorStop(1, '#bdb299');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#a69b82'; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
      // a winged figure above, a crowd of warriors below
      g.fillStyle = '#e6dcc4';
      g.beginPath(); g.ellipse(w * 0.32, h * 0.2, w * 0.24, h * 0.06, -0.5, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(w * 0.68, h * 0.2, w * 0.24, h * 0.06, 0.5, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(w * 0.5, h * 0.28, w * 0.07, h * 0.12, 0, 0, Math.PI * 2); g.fill();
      for (let k = 0; k < 9; k++) {
        const x = w * (0.15 + 0.7 * rnd()); const y = h * (0.55 + 0.35 * rnd()); const s = 0.8 + rnd() * 0.5;
        g.fillStyle = '#9f947c'; g.beginPath(); g.ellipse(x + 4, y + 4, 16 * s, 46 * s, rnd() - 0.5, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#e3d9c1'; g.beginPath(); g.ellipse(x, y, 16 * s, 46 * s, rnd() - 0.5, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(x, y - 52 * s, 9 * s, 0, Math.PI * 2); g.fill();
      }
    }),
    arcPanel: canvasTexture(320, 192, (g, w, h, rnd) => {
      g.fillStyle = '#cfc4aa'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#a69b82'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
      figures(g, 22, w - 20, h - 18, h - 40, rnd, '#e6dcc4', '#9c917a');
    }),
    // Notre-Dame: the west front, the towers, nave bays, the transept roses
    ndFront: canvasTexture(512, 552, (g, w, h, rnd) => {
      g.fillStyle = STONE; g.fillRect(0, 0, w, h); blocks(g, w, h, 30, 12, 'rgba(70,55,35,0.08)');
      const y = (f) => h * (1 - f); // f = height fraction
      // three portals with their archivolts
      for (const [cx, pw] of [[0.19, 0.17], [0.5, 0.21], [0.81, 0.17]]) {
        for (let k = 0; k < 5; k++) fillPath(g, pointedPath, [w * cx, y(0), w * pw * (1 - k * 0.12), h * (0.33 - k * 0.025)], k % 2 ? '#b9ae95' : '#a49980');
        fillPath(g, pointedPath, [w * cx, y(0.14), w * pw * 0.4, h * 0.13], '#cbbfa5');
        g.fillStyle = '#3a332c'; g.fillRect(w * (cx - pw * 0.2), y(0.14), w * pw * 0.4, h * 0.14);
        g.fillStyle = '#b3a88f'; g.fillRect(w * (cx - pw * 0.21), y(0.15), w * pw * 0.42, h * 0.012);
      }
      band(g, w, y(0.355), h * 0.015, '#c4b99f');
      // the gallery of kings
      band(g, w, y(0.43), h * 0.075, '#bdb298');
      for (let k = 0; k < 28; k++) {
        const x = w * (0.02 + (k + 0.5) * 0.96 / 28);
        fillPath(g, pointedPath, [x, y(0.36), w * 0.024, h * 0.065], '#4a4239');
        g.fillStyle = '#d2c7ad'; g.beginPath(); g.ellipse(x, y(0.39), w * 0.007, h * 0.022, 0, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(x, y(0.42), w * 0.005, 0, Math.PI * 2); g.fill();
      }
      band(g, w, y(0.445), h * 0.015, '#c4b99f');
      // the rose and the paired lancets
      g.fillStyle = '#c5ba9f'; g.fillRect(w * 0.31, y(0.79), w * 0.38, h * 0.34);
      rose(g, w * 0.5, y(0.62), w * 0.15);
      for (const cx of [0.19, 0.81]) for (const d of [-0.045, 0.045]) {
        fillPath(g, pointedPath, [w * (cx + d), y(0.5), w * 0.07, h * 0.25], '#b6ab92');
        fillPath(g, pointedPath, [w * (cx + d), y(0.52), w * 0.05, h * 0.21], '#353a44');
      }
      band(g, w, y(0.82), h * 0.02, '#c4b99f');
      // the open arcade gallery at the top
      band(g, w, y(0.97), h * 0.13, '#3c3730');
      for (let k = 0; k <= 40; k++) { g.fillStyle = STONE; g.fillRect(w * (k / 40) - 3, y(0.97), 6, h * 0.13); }
      for (let k = 0; k < 40; k++) fillPath(g, pointedPath, [w * ((k + 0.5) / 40), y(0.93), w / 40 + 1, h * 0.012], STONE);
      band(g, w, y(1), h * 0.035, '#c9bea4');
    }),
    ndTower: canvasTexture(256, 400, (g, w, h) => {
      g.fillStyle = STONE; g.fillRect(0, 0, w, h); blocks(g, w, h, 22, 5, 'rgba(70,55,35,0.08)');
      for (const cx of [0.3, 0.7]) {
        fillPath(g, pointedPath, [w * cx, h * 0.93, w * 0.3, h * 0.82], '#b6ab92');
        fillPath(g, pointedPath, [w * cx, h * 0.92, w * 0.22, h * 0.76], '#2e2a26');
        g.fillStyle = 'rgba(160,150,130,0.55)';
        for (let k = 0; k < 14; k++) g.fillRect(w * (cx - 0.11), h * (0.3 + k * 0.045), w * 0.22, 3);
        g.fillStyle = STONE; g.fillRect(w * cx - 3, h * 0.25, 6, h * 0.67);
      }
      g.fillStyle = '#bdb298'; g.fillRect(0, 0, 12, h); g.fillRect(w - 12, 0, 12, h);
    }),
    ndParapet: canvasTexture(256, 32, (g, w, h) => {
      g.fillStyle = STONE; g.fillRect(0, 0, w, h);
      g.fillStyle = '#4a4239';
      for (let x = 8; x < w; x += 16) { g.beginPath(); g.arc(x, h * 0.55, 5, 0, Math.PI * 2); g.fill(); }
      band(g, w, 0, 5, '#c4b99f');
    }),
    ndSide: canvasTexture(128, 448, (g, w, h) => { // a 10 m bay, ground to the nave cornice
      g.fillStyle = STONE; g.fillRect(0, 0, w, h); blocks(g, w, h, 24, 2, 'rgba(70,55,35,0.08)');
      const y = (m) => h * (1 - (m + 3) / 36);
      fillPath(g, pointedPath, [w * 0.55, y(21.5), w * 0.56, y(21.5) - y(31.5)], '#b9ae95');
      fillPath(g, pointedPath, [w * 0.55, y(22), w * 0.44, y(22) - y(31)], '#343a46');
      g.fillStyle = STONE; g.fillRect(w * 0.55 - 2, y(31) + 14, 4, y(22) - y(31) - 14);
      g.beginPath(); g.arc(w * 0.55, y(29.5), w * 0.08, 0, Math.PI * 2); g.fill();
      for (const cx of [0.4, 0.55, 0.7]) fillPath(g, pointedPath, [w * cx, y(18), w * 0.1, y(18) - y(20.5)], '#4a4239');
      fillPath(g, pointedPath, [w * 0.55, y(3), w * 0.4, y(3) - y(14)], '#343a46');
      g.fillStyle = '#c4b99f'; g.fillRect(0, y(33), w, 6); g.fillRect(0, y(21.2), w, 4);
      g.fillStyle = '#bcb197'; g.fillRect(0, 0, w * 0.14, h);
    }),
    ndAisle: canvasTexture(128, 288, (g, w, h) => {
      g.fillStyle = STONE; g.fillRect(0, 0, w, h); blocks(g, w, h, 16, 2, 'rgba(70,55,35,0.08)');
      const y = (m) => h * (1 - (m + 3) / 23);
      fillPath(g, pointedPath, [w * 0.55, y(4.5), w * 0.52, y(4.5) - y(16.5)], '#b9ae95');
      fillPath(g, pointedPath, [w * 0.55, y(5), w * 0.4, y(5) - y(16)], '#343a46');
      g.fillStyle = STONE; g.fillRect(w * 0.55 - 2, y(14), 4, y(5) - y(14));
      g.fillStyle = '#c4b99f'; g.fillRect(0, 0, w, 10);
      g.fillStyle = '#bcb197'; g.fillRect(0, 0, w * 0.16, h);
    }),
    ndRose: canvasTexture(512, 384, (g, w, h) => {
      g.fillStyle = STONE; g.fillRect(0, 0, w, h); blocks(g, w, h, 20, 10, 'rgba(70,55,35,0.08)');
      const y = (m) => h * (1 - (m + 3) / 36);
      g.fillStyle = '#c5ba9f'; g.fillRect(w * 0.33, y(30), w * 0.34, y(14) - y(30));
      rose(g, w * 0.5, y(22), w * 0.14);
      for (let k = 0; k < 9; k++) fillPath(g, pointedPath, [w * (0.37 + k * 0.0325), y(10), w * 0.022, y(10) - y(14)], '#343a46');
      for (let k = 0; k < 4; k++) fillPath(g, pointedPath, [w * 0.5, y(0), w * (0.2 - k * 0.03), y(0) - y(9 - k * 0.6)], k % 2 ? '#b9ae95' : '#a49980');
      g.fillStyle = '#3a332c'; g.fillRect(w * 0.46, y(4.5), w * 0.08, y(0) - y(4.5));
      g.fillStyle = '#bcb197'; g.fillRect(w * 0.06, 0, w * 0.05, h); g.fillRect(w * 0.89, 0, w * 0.05, h);
    }),
    // Sacre-Coeur: round-arched bays, the drum's colonnade, the belfry
    scWall: canvasTexture(128, 448, (g, w, h) => {
      g.fillStyle = WHITE; g.fillRect(0, 0, w, h); blocks(g, w, h, 28, 2, 'rgba(90,85,70,0.07)');
      const y = (m) => h * (1 - (m + 2) / 28);
      fillPath(g, roundPath, [w * 0.55, y(10), w * 0.4, y(10) - y(20.5)], '#d9d4c8');
      fillPath(g, roundPath, [w * 0.55, y(10.5), w * 0.3, y(10.5) - y(20)], '#4b5058');
      for (const cx of [0.4, 0.7]) fillPath(g, roundPath, [w * cx, y(2.5), w * 0.12, y(2.5) - y(6.5)], '#5a5f66');
      g.fillStyle = '#ddd8cc'; g.fillRect(0, y(26), w, y(24.2) - y(26)); g.fillRect(0, y(1.5), w, 5);
      g.fillStyle = '#e4dfd4'; for (let x = 0; x < w; x += 12) g.fillRect(x, y(24.2), 6, 6);
      g.fillStyle = '#e1dcd1'; g.fillRect(0, 0, w * 0.14, h);
    }),
    scDrum: canvasTexture(64, 256, (g, w, h) => {
      g.fillStyle = WHITE; g.fillRect(0, 0, w, h);
      fillPath(g, roundPath, [w * 0.55, h * 0.8, w * 0.62, h * 0.58], '#565b63');
      g.fillStyle = '#f7f4ee'; g.fillRect(0, h * 0.18, w * 0.18, h * 0.66);
      g.fillStyle = '#dcd7cb'; g.fillRect(0, h * 0.06, w, h * 0.08); g.fillRect(0, h * 0.84, w, h * 0.06);
    }),
    scBell: canvasTexture(128, 640, (g, w, h) => {
      g.fillStyle = WHITE; g.fillRect(0, 0, w, h); blocks(g, w, h, 36, 2, 'rgba(90,85,70,0.07)');
      for (const cx of [0.25, 0.5, 0.75]) fillPath(g, roundPath, [w * cx, h * 0.25, w * 0.18, h * 0.17], '#4b5058');
      fillPath(g, roundPath, [w * 0.5, h * 0.55, w * 0.16, h * 0.08], '#5a5f66');
      fillPath(g, roundPath, [w * 0.5, h * 0.78, w * 0.16, h * 0.08], '#5a5f66');
      g.fillStyle = '#dcd7cb'; g.fillRect(0, h * 0.04, w, h * 0.02); g.fillRect(0, h * 0.27, w, h * 0.015);
      g.fillStyle = '#e4dfd4'; g.fillRect(0, 0, w * 0.1, h); g.fillRect(w * 0.9, 0, w * 0.1, h);
    }),
    // classical stone: tall windows between pilasters, a cornice line (one 6 m bay x 30 m)
    classicWall: canvasTexture(128, 512, (g, w, h) => {
      g.fillStyle = STONE; g.fillRect(0, 0, w, h); blocks(g, w, h, 40, 2, 'rgba(70,55,35,0.08)');
      const y = (m) => h * (1 - m / 30);
      for (const [y0, y1] of [[1.5, 6], [8, 14.5], [17, 22]]) { fillPath(g, roundPath, [w * 0.5, y(y0), w * 0.36, y(y0) - y(y1)], '#5b5d60'); g.fillStyle = '#ece5d2'; g.fillRect(w * 0.29, y(y0), w * 0.42, 4); }
      g.fillStyle = '#e8e0cb'; g.fillRect(0, 0, w * 0.1, h); g.fillRect(w * 0.9, 0, w * 0.1, h);
      band(g, w, y(26.5), y(25) - y(26.5), '#c9bea5'); band(g, w, y(7.3), 5, '#c9bea5'); band(g, w, y(1), h - y(1), '#c8bda4');
    }),
    blindWall: canvasTexture(128, 256, (g, w, h) => {
      g.fillStyle = STONE; g.fillRect(0, 0, w, h); blocks(g, w, h, 20, 2, 'rgba(70,55,35,0.09)');
      band(g, w, h * 0.06, h * 0.05, '#c9bea5'); band(g, w, h * 0.55, 6, '#d2c8b0'); band(g, w, h * 0.92, h * 0.08, '#c8bda4');
      g.fillStyle = '#c9bfa6'; g.fillRect(w * 0.42, h * 0.62, w * 0.16, h * 0.2);
    }),
    pediment: canvasTexture(256, 64, (g, w, h, rnd) => {
      g.fillStyle = STONE; g.fillRect(0, 0, w, h);
      figures(g, w * 0.2, w * 0.8, h * 0.95, h * 0.55, rnd, '#e9e1cc', '#a99c80');
      g.fillStyle = '#c9bea5'; g.fillRect(0, h - 5, w, 5);
    }),
    column: canvasTexture(64, 64, (g, w, h) => {
      const grd = g.createLinearGradient(0, 0, w, 0); grd.addColorStop(0, '#cfc5ab'); grd.addColorStop(0.5, '#ece4cf'); grd.addColorStop(1, '#cfc5ab');
      g.fillStyle = grd; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(80,65,45,0.18)'; for (let x = 0; x < w; x += 8) g.fillRect(x, 0, 2, h);
    }),
    drumWall: canvasTexture(64, 256, (g, w, h) => {
      g.fillStyle = STONE; g.fillRect(0, 0, w, h);
      fillPath(g, roundPath, [w * 0.5, h * 0.85, w * 0.5, h * 0.6], '#4f5357');
      g.fillStyle = '#c9bea5'; g.fillRect(0, h * 0.06, w, h * 0.06); g.fillRect(0, h * 0.88, w, h * 0.04);
    }),
    gilt: canvasTexture(64, 256, (g, w, h) => { // the Invalides dome: dark lead with gilded ribs and trophies
      g.fillStyle = '#3e4347'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#d6aa45'; g.fillRect(0, 0, w * 0.18, h);
      for (let y = h * 0.15; y < h; y += h * 0.22) { g.beginPath(); g.ellipse(w * 0.58, y, w * 0.16, h * 0.06, 0, 0, Math.PI * 2); g.fill(); }
    }),
    copper: canvasTexture(64, 64, (g, w, h, rnd) => { g.fillStyle = '#6fa58f'; g.fillRect(0, 0, w, h); for (let i = 0; i < 90; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(40,90,75,0.25)' : 'rgba(170,210,190,0.25)'; g.fillRect(rnd() * w, rnd() * h, 3, 3); } g.fillStyle = 'rgba(40,80,65,0.35)'; g.fillRect(0, 0, 2, h); }),
    operaFront: canvasTexture(512, 256, (g, w, h, rnd) => { // Garnier's loggia: arches below, paired columns, gilded busts and attic
      g.fillStyle = '#d8cdb0'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 7; k++) { const x = w * (0.1 + k * 0.1333); fillPath(g, roundPath, [x, h * 0.97, w * 0.075, h * 0.25], '#3c3b3a'); }
      g.fillStyle = '#c3b694'; g.fillRect(0, h * 0.68, w, h * 0.04);
      for (let k = 0; k < 8; k++) { const x = w * (0.033 + k * 0.1333); g.fillStyle = '#8a8f7c'; g.fillRect(x - 6, h * 0.24, 5, h * 0.44); g.fillRect(x + 2, h * 0.24, 5, h * 0.44); }
      for (let k = 0; k < 7; k++) { const x = w * (0.1 + k * 0.1333); fillPath(g, roundPath, [x, h * 0.66, w * 0.07, h * 0.36], '#2f3236'); g.fillStyle = '#d9b04a'; g.beginPath(); g.arc(x, h * 0.2, 5, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#c3b694'; g.fillRect(0, h * 0.13, w, h * 0.05);
      g.fillStyle = '#d9b04a'; g.fillRect(0, h * 0.02, w, h * 0.05);
      for (const x of [0.01, 0.99]) { g.fillStyle = '#e6dcc0'; g.fillRect(w * x - 22, h * 0.3, 44, h * 0.4); figures(g, w * x - 20, w * x + 20, h * 0.7, h * 0.4, rnd, '#f0e9d6', '#9a8d70'); }
    }),
    glassVault: canvasTexture(128, 128, (g, n) => {
      g.fillStyle = 'rgba(160,190,200,0.55)'; g.fillRect(0, 0, n, n);
      g.strokeStyle = '#4f6b6a'; g.lineWidth = 2; g.beginPath();
      for (let i = 0; i <= 8; i++) { g.moveTo((i * n) / 8, 0); g.lineTo((i * n) / 8, n); g.moveTo(0, (i * n) / 8); g.lineTo(n, (i * n) / 8); }
      g.stroke(); g.lineWidth = 5; g.strokeRect(0, 0, n, n);
    }),
    colonnadeWall: canvasTexture(64, 256, (g, w, h) => {
      g.fillStyle = '#3b3a38'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#585857'; g.fillRect(w * 0.25, h * 0.2, w * 0.5, h * 0.75);
      const grd = g.createLinearGradient(0, 0, w * 0.22, 0); grd.addColorStop(0, '#cfc5ab'); grd.addColorStop(0.5, '#efe7d2'); grd.addColorStop(1, '#cfc5ab');
      g.fillStyle = grd; g.fillRect(0, h * 0.08, w * 0.22, h * 0.88);
      g.fillStyle = STONE; g.fillRect(0, 0, w, h * 0.09); g.fillRect(0, h * 0.96, w, h * 0.04);
    }),
    chapelWall: canvasTexture(64, 512, (g, w, h, rnd) => { // stained glass from sill to vault
      g.fillStyle = '#d8ccb0'; g.fillRect(0, 0, w, h);
      pointedPath(g, w * 0.5, h * 0.88, w * 0.8, h * 0.8); g.fillStyle = '#2b2d4a'; g.fill();
      for (let i = 0; i < 260; i++) { g.fillStyle = ['#3d4c9a', '#8e2f37', '#355d8c', '#6b3a7c', '#b08a3a'][Math.floor(rnd() * 5)]; g.fillRect(w * 0.12 + rnd() * w * 0.76, h * 0.14 + rnd() * h * 0.72, 3, 3); }
      g.fillStyle = '#d8ccb0'; g.fillRect(w * 0.49, h * 0.12, 2, h * 0.76); for (let y = h * 0.2; y < h * 0.86; y += h * 0.07) g.fillRect(w * 0.1, y, w * 0.8, 1.5);
    }),
    chapelFront: canvasTexture(256, 512, (g, w, h) => {
      g.fillStyle = '#d8ccb0'; g.fillRect(0, 0, w, h); blocks(g, w, h, 30, 4, 'rgba(70,55,35,0.08)');
      fillPath(g, pointedPath, [w * 0.5, h, w * 0.5, h * 0.26], '#4a4038');
      fillPath(g, pointedPath, [w * 0.5, h * 0.72, w * 0.84, h * 0.06], '#ccbf9f');
      rose(g, w * 0.5, h * 0.42, w * 0.3);
    }),
    gothicPanel: canvasTexture(128, 512, (g, w, h) => {
      g.fillStyle = '#d3c8ad'; g.fillRect(0, 0, w, h); blocks(g, w, h, 40, 2, 'rgba(70,55,35,0.09)');
      for (const [y0, hh] of [[0.98, 0.3], [0.62, 0.3], [0.28, 0.24]]) { fillPath(g, pointedPath, [w * 0.3, h * y0, w * 0.26, h * hh], '#615a52'); fillPath(g, pointedPath, [w * 0.7, h * y0, w * 0.26, h * hh], '#615a52'); }
      fillPath(g, pointedPath, [w * 0.5, h * 0.33, w * 0.2, h * 0.27], '#2d2f33');
      g.fillStyle = '#bfb393'; g.fillRect(0, h * 0.33, w, 4); g.fillRect(0, h * 0.67, w, 4);
    }),
    renWall: canvasTexture(128, 384, (g, w, h) => { // Hotel de Ville: three storeys of tall windows with niches
      g.fillStyle = '#ddd2b8'; g.fillRect(0, 0, w, h); blocks(g, w, h, 32, 2, 'rgba(70,55,35,0.08)');
      const y = (m) => h * (1 - m / 24);
      for (const [y0, y1] of [[1.5, 5.5], [8, 13.5], [15.5, 20]]) { g.fillStyle = '#4f5257'; g.fillRect(w * 0.32, y(y1), w * 0.36, y(y0) - y(y1)); g.fillStyle = '#e8dfc8'; g.fillRect(w * 0.49, y(y1), 3, y(y0) - y(y1)); g.fillRect(w * 0.32, y((y0 + y1) / 2 + 0.8), w * 0.36, 3); }
      g.fillStyle = '#cfc3a6'; g.fillRect(w * 0.02, y(16), w * 0.12, y(10) - y(16)); g.fillRect(w * 0.86, y(16), w * 0.12, y(10) - y(16));
      band(g, w, y(7.2), 5, '#c8bc9f'); band(g, w, y(14.6), 5, '#c8bc9f'); band(g, w, 0, y(21.5), '#c8bc9f');
    }),
    slate: canvasTexture(64, 64, (g, w, h) => { g.fillStyle = '#4c5359'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(25,30,34,0.35)'; for (let y = 0; y < h; y += 6) g.fillRect(0, y, w, 1); g.fillStyle = 'rgba(120,130,138,0.2)'; g.fillRect(0, 0, 2, h); }),
    clock: canvasTexture(64, 64, (g, w, h) => { g.fillStyle = STONE; g.fillRect(0, 0, w, h); g.fillStyle = '#f4f1e8'; g.beginPath(); g.arc(w / 2, h * 0.45, w * 0.3, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#1e1e1e'; g.lineWidth = 2; g.stroke(); g.beginPath(); g.moveTo(w / 2, h * 0.45); g.lineTo(w / 2, h * 0.25); g.moveTo(w / 2, h * 0.45); g.lineTo(w * 0.63, h * 0.5); g.stroke(); g.fillStyle = '#d6aa45'; g.fillRect(0, h * 0.85, w, h * 0.06); }),
    pompidou: canvasTexture(128, 128, (g, w, h) => { // glass floors behind the cage, cross-braces
      g.fillStyle = '#5e6a72'; g.fillRect(0, 0, w, h); g.fillStyle = '#7d8a92'; g.fillRect(0, 0, w, h * 0.35);
      g.fillStyle = '#e7e8e6'; g.fillRect(0, 0, w, 4); g.fillRect(0, 0, 4, h);
      g.strokeStyle = '#d9dad8'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke();
    }),
    // the pyramid's glass: a diamond grid of steel
    pyr: canvasTexture(512, 512, (g, n) => {
      g.fillStyle = 'rgba(175,200,210,0.32)'; g.fillRect(0, 0, n, n);
      g.strokeStyle = 'rgba(70,78,84,1)'; g.lineWidth = 2.2; g.beginPath();
      const k = 18;
      for (let i = -k; i <= k * 2; i++) { const x = (i * n) / k; g.moveTo(x, n); g.lineTo(x + n / 2, 0); g.moveTo(x, n); g.lineTo(x - n / 2, 0); }
      g.stroke();
      g.lineWidth = 6; g.strokeRect(0, 0, n, n);
    }),
    // Tour Montparnasse: bronze-tinted glass between thin mullions, one floor per tile
    tower: canvasTexture(64, 64, (g, w, h) => {
      const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, '#4d5761'); grd.addColorStop(1, '#3a434c');
      g.fillStyle = grd; g.fillRect(0, 0, w, h * 0.7);
      g.fillStyle = '#2a2f34'; g.fillRect(0, h * 0.7, w, h * 0.3);
      g.fillStyle = '#727b83'; g.fillRect(0, 0, 3, h); g.fillRect(w / 2, 0, 2, h);
    }),
    towerTop: canvasTexture(64, 64, (g, w, h) => {
      g.fillStyle = '#2f363d'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#596269'; g.fillRect(0, 0, w, 3); g.fillRect(0, 0, 2, h);
    }),
  };
}

// Each material: how its texture is laid on. tile: repeats every `u` metres (from the ground);
// rel: repeats every u across, v up from the part's bottom; fit: one copy per face.
function materials(S) {
  const T = textures();
  const L = (o) => new THREE.MeshLambertMaterial(o);
  const iron = 0x8a7158;
  const M = {
    iron: { mat: L({ color: iron, map: T.lattice, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide }), mode: 'tile', u: 7 },
    ironsolid: { mat: L({ color: 0x7b6450 }), mode: 'tile', u: 7 },
    frieze: { mat: L({ color: iron, map: T.frieze, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide }), mode: 'rel', u: 4, v: 6 },
    deck: { mat: L({ color: 0x75604d }), mode: 'tile', u: 7 },
    cabin: { mat: L({ map: T.cabin }), mode: 'rel', u: 2.4, v: 6 },
    antenna: { mat: L({ map: T.antenna }), mode: 'rel', u: 4, v: 6 },
    stone: { mat: L({ map: T.stone }), mode: 'tile', u: 8 },
    white: { mat: L({ map: T.white }), mode: 'tile', u: 8 },
    roof: { mat: L({ color: 0x6f777d }), mode: 'tile', u: 8 },
    spire: { mat: L({ color: 0x5f676d, map: T.lattice, alphaTest: 0.35, side: THREE.DoubleSide }), mode: 'tile', u: 3 },
    bronze: { mat: L({ color: 0x4d5a4c }), mode: 'tile', u: 8 },
    steel: { mat: L({ color: 0x55595d }), mode: 'tile', u: 8 },
    coffer: { mat: L({ map: T.coffer }), mode: 'tile', u: 2.6 },
    arcFrieze: { mat: L({ map: T.arcFrieze }), mode: 'rel', u: 6, v: 4.5 },
    arcAttic: { mat: L({ map: T.arcAttic }), mode: 'rel', u: 3.6, v: 9 },
    arcRelief: { mat: L({ map: T.arcRelief }), mode: 'fit' },
    arcPanel: { mat: L({ map: T.arcPanel }), mode: 'fit' },
    ndFront: { mat: L({ map: T.ndFront }), mode: 'fit' },
    ndTower: { mat: L({ map: T.ndTower }), mode: 'fit' },
    ndParapet: { mat: L({ map: T.ndParapet }), mode: 'rel', u: 6, v: 2.6 },
    ndSide: { mat: L({ map: T.ndSide }), mode: 'rel', u: 10, v: 36 },
    ndAisle: { mat: L({ map: T.ndAisle }), mode: 'rel', u: 10, v: 23 },
    ndRose: { mat: L({ map: T.ndRose }), mode: 'fit' },
    scWall: { mat: L({ map: T.scWall }), mode: 'rel', u: 7, v: 28 },
    scDrum: { mat: L({ map: T.scDrum }), mode: 'rel', u: 4.6, v: 17 },
    scLantern: { mat: L({ map: T.scDrum }), mode: 'rel', u: 1.6, v: 6 },
    scLanternS: { mat: L({ map: T.scDrum }), mode: 'rel', u: 2.2, v: 7 },
    scBell: { mat: L({ map: T.scBell }), mode: 'fit' },
    pyr: { mat: new THREE.MeshPhongMaterial({ map: T.pyr, specular: 0xffffff, shininess: 100, transparent: true, side: THREE.DoubleSide, depthWrite: false }), mode: 'fit', noShadow: true },
    pyrSmall: { mat: null, mode: 'fit', noShadow: true },
    bstone: { mat: L({ map: T.bstone }), mode: 'tile', u: 6 },
    hullDark: { mat: L({ color: 0x23252a }), mode: 'tile', u: 8 },
    hullWhite: { mat: L({ color: 0xe9e8e2 }), mode: 'tile', u: 8 },
    hullBlue: { mat: L({ color: 0x2d4b62 }), mode: 'tile', u: 8 },
    deckWood: { mat: L({ color: 0x7c6248 }), mode: 'tile', u: 8 },
    deckGrey: { mat: L({ color: 0x9a9b98 }), mode: 'tile', u: 8 },
    holdRed: { mat: L({ color: 0x6e2f28 }), mode: 'tile', u: 8 },
    cabinWhite: { mat: L({ color: 0xf1f0ea }), mode: 'tile', u: 8 },
    roofDark: { mat: L({ color: 0x3a3d40 }), mode: 'tile', u: 8 },
    boatGlass: { mat: L({ color: 0x3b5163 }), mode: 'tile', u: 8 },
    boatWood: { mat: L({ color: 0x9b7a55 }), mode: 'tile', u: 8 },
    asphalt: { mat: L({ color: 0x5d5c5e }), mode: 'tile', u: 8 },
    planks: { mat: L({ color: 0x8a7558 }), mode: 'tile', u: 8 },
    ballast: { mat: L({ color: 0x6d655c }), mode: 'tile', u: 8 },
    railing: { mat: L({ color: 0x3f4447, map: T.railing, alphaTest: 0.4, side: THREE.DoubleSide }), mode: 'tile', u: 1.6 },
    classicWall: { mat: L({ map: T.classicWall }), mode: 'rel', u: 6, v: 30 },
    blindWall: { mat: L({ map: T.blindWall }), mode: 'rel', u: 8, v: 26 },
    pediment: { mat: L({ map: T.pediment }), mode: 'fit' },
    column: { mat: L({ map: T.column }), mode: 'tile', u: 4 },
    drumWall: { mat: L({ map: T.drumWall }), mode: 'rel', u: 5, v: 14 },
    gilt: { mat: new THREE.MeshPhongMaterial({ map: T.gilt, specular: 0x887755, shininess: 40 }), mode: 'rel', u: 5.5, v: 23 },
    gold: { mat: new THREE.MeshPhongMaterial({ color: 0xd9ab45, specular: 0xffe0a0, shininess: 70 }), mode: 'tile', u: 8 },
    copper: { mat: L({ map: T.copper }), mode: 'tile', u: 6 },
    operaFront: { mat: L({ map: T.operaFront }), mode: 'fit' },
    glassVault: { mat: new THREE.MeshPhongMaterial({ map: T.glassVault, specular: 0xffffff, shininess: 90, transparent: true, side: THREE.DoubleSide, depthWrite: false }), mode: 'tile', u: 6, noShadow: true },
    colonnadeWall: { mat: L({ map: T.colonnadeWall }), mode: 'rel', u: 5, v: 22 },
    chapelWall: { mat: L({ map: T.chapelWall }), mode: 'rel', u: 4.5, v: 37 },
    chapelFront: { mat: L({ map: T.chapelFront }), mode: 'fit' },
    gothicPanel: { mat: L({ map: T.gothicPanel }), mode: 'rel', u: 5.5, v: 51 },
    renWall: { mat: L({ map: T.renWall }), mode: 'rel', u: 6, v: 24 },
    slate: { mat: L({ map: T.slate }), mode: 'tile', u: 3 },
    clock: { mat: L({ map: T.clock }), mode: 'fit' },
    pompidou: { mat: L({ map: T.pompidou }), mode: 'rel', u: 12.75, v: 7 },
    whiteSteel: { mat: L({ color: 0xeceeec }), mode: 'tile', u: 8 },
    pipeBlue: { mat: L({ color: 0x2f62b5 }), mode: 'tile', u: 8 },
    pipeGreen: { mat: L({ color: 0x3f9a4c }), mode: 'tile', u: 8 },
    pipeYellow: { mat: L({ color: 0xe7c43a }), mode: 'tile', u: 8 },
    pipeRed: { mat: L({ color: 0xc8352c }), mode: 'tile', u: 8 },
    tube: { mat: new THREE.MeshPhongMaterial({ color: 0x9fb4bd, specular: 0xffffff, shininess: 80, transparent: true, opacity: 0.55, depthWrite: false }), mode: 'tile', u: 8, noShadow: true },
    tower: { mat: new THREE.MeshPhongMaterial({ map: T.tower, specular: 0x8899aa, shininess: 60 }), mode: 'rel', u: 3, v: 3.6 },
    towerTop: { mat: new THREE.MeshPhongMaterial({ map: T.towerTop, specular: 0x8899aa, shininess: 60 }), mode: 'rel', u: 3, v: 4.3 },
  };
  // the small pyramids: the same glass, a coarser grid (fewer diamonds on a smaller face)
  const small = T.pyr.clone(); small.repeat.set(0.42, 0.42); small.needsUpdate = true;
  M.pyrSmall.mat = M.pyr.mat.clone(); M.pyrSmall.mat.map = small;
  return M;
}

export function createLandmarks(paris, groundAt) {
  const S = paris.meta.scale;
  const mats = materials(S);
  const buf = {};
  const a = new THREE.Vector3(); const b = new THREE.Vector3(); const c = new THREE.Vector3(); const n = new THREE.Vector3();
  const tri = (key, p0, p1, p2, uv0, uv1, uv2, centre, out) => {
    a.subVectors(p1, p0); b.subVectors(p2, p0); n.crossVectors(a, b);
    if (n.lengthSq() < 1e-6) return;
    n.normalize();
    if (out) c.copy(out); else c.set((p0.x + p1.x + p2.x) / 3 - centre.x, (p0.y + p1.y + p2.y) / 3 - centre.y, (p0.z + p1.z + p2.z) / 3 - centre.z);
    if (n.dot(c) < 0) { [p1, p2] = [p2, p1]; [uv1, uv2] = [uv2, uv1]; n.negate(); }
    const B = buf[key] || (buf[key] = { pos: [], nor: [], uv: [] });
    for (const [p, uv] of [[p0, uv0], [p1, uv1], [p2, uv2]]) { B.pos.push(p.x, p.y, p.z); B.nor.push(n.x, n.y, n.z); B.uv.push(uv[0], uv[1]); }
  };
  const V = (q) => new THREE.Vector3(q[0], q[2], q[1]);
  for (const p of [...landmarkParts(paris.meta, groundAt), ...bridgeParts(paris), ...boatParts(paris)]) {
    const m = p.bot.length;
    const centre = new THREE.Vector3();
    p.bot.concat(p.top).forEach((q) => centre.add(V(q)));
    centre.multiplyScalar(1 / (2 * m));
    const H = Math.max(0.01, p.y1 - p.y0);
    let run = 0;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const key = (p.faces && p.faces[i]) || p.mat; const M = mats[key];
      const bl = Math.hypot(p.bot[j][0] - p.bot[i][0], p.bot[j][1] - p.bot[i][1]);
      const tl = Math.hypot(p.top[j][0] - p.top[i][0], p.top[j][1] - p.top[i][1]);
      const len = bl || tl;
      let uv;
      if (M.mode === 'fit') {
        const k = bl > 0.01 ? tl / bl : 1; const tk = bl > 0.01 ? k : 1;
        uv = (q, top, end) => [top ? 0.5 + (end - 0.5) * tk : end, (q[2] - p.y0) / H];
      } else {
        const U = M.u * S; const Vv = (M.v || M.u) * S; const base = M.mode === 'rel' ? p.y0 : 0;
        uv = (q, top, end) => [(run + end * len) / U, (q[2] - base) / Vv];
      }
      const b0 = p.bot[i]; const b1 = p.bot[j]; const t0 = p.top[i]; const t1 = p.top[j];
      tri(key, V(b0), V(b1), V(t1), uv(b0, false, 0), uv(b1, false, 1), uv(t1, true, 1), centre);
      tri(key, V(b0), V(t1), V(t0), uv(b0, false, 0), uv(t1, true, 1), uv(t0, true, 0), centre);
      run += len;
    }
    const cap = (ring, up, key) => {
      const M = mats[key]; const U = (M.mode === 'fit' ? 10 : M.u) * S;
      const t = (q) => [q[0] / U, q[1] / U];
      const out = new THREE.Vector3(0, up ? 1 : -1, 0);
      for (let i = 1; i < m - 1; i++) tri(key, V(ring[0]), V(ring[i]), V(ring[i + 1]), t(ring[0]), t(ring[i]), t(ring[i + 1]), centre, out);
    };
    cap(p.top, true, p.capTop || (mats[p.mat].mode === 'fit' ? 'stone' : p.mat));
    if (!p.ground) cap(p.bot, false, p.capBot || (mats[p.mat].mode === 'fit' ? 'stone' : p.mat));
  }
  const group = new THREE.Group();
  for (const [key, B] of Object.entries(buf)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mats[key].mat);
    mesh.castShadow = !mats[key].noShadow;
    mesh.receiveShadow = true;
    mesh.name = 'landmark-' + key;
    group.add(mesh);
  }
  return group;
}
