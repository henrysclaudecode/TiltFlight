// The bridges over the Seine and the canals in 3D (paris/bridges.json from the bake).
// Plain data, no Three.js, in the same prism format as landmarks.js, so the same renderer
// draws them and the same hit test collides with them. Decks sit at the height of the
// banks, with arches between stone piers in the river: you can fly under most of them.
import { terrainAt } from './paris.js';

const EPS = 0.01;

export function bridgeParts(paris) {
  const S = paris.meta.scale; const T = paris.terrain;
  const out = [];
  for (const br of paris.bridges || []) {
    const p = []; for (let i = 0; i < br.pts.length; i += 2) p.push([br.pts[i], br.pts[i + 1]]);
    const seg = []; let L = 0;
    for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (l > EPS) { seg.push({ a: p[i - 1], b: p[i], s0: L, l }); L += l; } }
    if (!seg.length) continue;
    const at = (s) => { for (const g of seg) if (s <= g.s0 + g.l + EPS) { const t = Math.max(0, Math.min(1, (s - g.s0) / g.l)); return { x: g.a[0] + (g.b[0] - g.a[0]) * t, z: g.a[1] + (g.b[1] - g.a[1]) * t, g }; } const g = seg[seg.length - 1]; return { x: g.b[0], z: g.b[1], g }; };
    // banks and water along the bridge
    const N = Math.max(2, Math.ceil(L / 4));
    const hs = Array.from({ length: N + 1 }, (_, k) => { const q = at((k / N) * L); return terrainAt(T, q.x, q.z); });
    // the quays: the bridge's ends often stop at the water's edge, so look a little beyond them
    const beyond = (q, d, dir) => { let m = -1e9; for (let e = 0; e <= 22 * S; e += 3) m = Math.max(m, terrainAt(T, q[0] + d[0] * e * dir, q[1] + d[1] * e * dir)); return m; };
    const g0 = seg[0]; const g1 = seg[seg.length - 1];
    const d0 = [(g0.b[0] - g0.a[0]) / g0.l, (g0.b[1] - g0.a[1]) / g0.l]; const d1 = [(g1.b[0] - g1.a[0]) / g1.l, (g1.b[1] - g1.a[1]) / g1.l];
    const bank = Math.min(beyond(g0.a, d0, -1), beyond(g1.b, d1, 1));
    const water = Math.min(...hs);
    if (bank - water < 3) continue;
    const low = bank - water < 9 * S; // canal footbridges: hump over the water
    const top = bank + (low ? 2.2 * S : 0.4 * S);
    const thick = (br.foot ? 0.9 : 1.6) * S;
    const wet = hs.map((h) => h < bank - 3);
    const k0 = wet.indexOf(true); const k1 = wet.lastIndexOf(true);
    if (k0 < 0) continue;
    const sa = Math.max(0, ((k0 - 0.5) / N) * L); const sb = Math.min(L, ((k1 + 0.5) / N) * L);
    // spans between piers (one long span for the iron bridges)
    const iron = /Alexandre III|Arts|Passerelle|Simone|Senghor|Bir-Hakeim|Solf/i.test(br.name) || br.foot;
    const spanMax = (iron ? 110 : 38) * S;
    const n = Math.max(1, Math.round((sb - sa) / spanMax));
    const span = (sb - sa) / n;
    const pierW = 3.6 * S;
    const under = (s) => {
      if (s < sa || s > sb) return Math.min(top - thick, terrainAt(T, at(s).x, at(s).z)) - 3; // abutments: solid down to the ground
      const u = (s - sa) / span; const k = Math.min(n - 1, Math.floor(u)); const f = u - k;
      const rise = Math.min(6 * S, span * (iron ? 0.08 : 0.16));
      return top - thick - rise * (1 - Math.sin(Math.PI * f));
    };
    const half = br.w / 2;
    const mat = br.rail ? 'steel' : (iron ? 'ironsolid' : 'bstone');
    // the deck, sliced along the bridge so arches can curve
    const cuts = new Set([0, L, sa, sb]);
    for (const g of seg) cuts.add(g.s0);
    for (let s = sa; s < sb; s += Math.min(6 * S, span / 6)) cuts.add(s);
    const cs = [...cuts].filter((s) => s >= 0 && s <= L).sort((x, y) => x - y);
    for (let i = 1; i < cs.length; i++) {
      const s0 = cs[i - 1]; const s1 = cs[i]; if (s1 - s0 < 0.2) continue;
      const q0 = at(s0 + 0.01); const g = q0.g; const dx = (g.b[0] - g.a[0]) / g.l; const dz = (g.b[1] - g.a[1]) / g.l;
      const A = at(s0); const B = at(s1);
      const nx = -dz * half; const nz = dx * half;
      const u0 = under(s0); const u1 = under(s1);
      const ring = (y0, y1) => [[A.x - nx, A.z - nz, y0], [B.x - nx, B.z - nz, y1], [B.x + nx, B.z + nz, y1], [A.x + nx, A.z + nz, y0]];
      out.push({ id: 'bridge', mat, capTop: br.rail ? 'ballast' : (br.foot ? 'planks' : 'asphalt'), bot: ring(u0, u1), top: ring(top, top), y0: Math.min(u0, u1), y1: top, ground: s0 < sa || s1 > sb });
    }
    // piers with pointed cutwaters
    for (let k = 1; k < n; k++) {
      const s = sa + k * span; const q = at(s); const g = q.g; const dx = (g.b[0] - g.a[0]) / g.l; const dz = (g.b[1] - g.a[1]) / g.l;
      const w = half + 2.5 * S; const h = pierW / 2; const tip = w + 3 * S;
      const P = (a, b) => [q.x + dx * a - dz * b, q.z + dz * a + dx * b];
      const ring = [P(-h, -w), P(0, -tip), P(h, -w), P(h, w), P(0, tip), P(-h, w)];
      const yTop = under(s) + 0.2;
      out.push({ id: 'bridge', mat: iron ? 'steel' : 'bstone', bot: ring.map((v) => [...v, water - 3]), top: ring.map((v) => [...v, yTop]), y0: water - 3, y1: yTop, ground: true });
    }
    // parapets / railings
    for (const g of seg) {
      const dx = (g.b[0] - g.a[0]) / g.l; const dz = (g.b[1] - g.a[1]) / g.l;
      for (const side of [-1, 1]) {
        const o = side * half; const t = 0.45 * S * side;
        const ring = [[g.a[0] - dz * o, g.a[1] + dx * o], [g.b[0] - dz * o, g.b[1] + dx * o], [g.b[0] - dz * (o - t), g.b[1] + dx * (o - t)], [g.a[0] - dz * (o - t), g.a[1] + dx * (o - t)]];
        const yb = top; const yt = top + 1.1 * S;
        out.push({ id: 'bridge', mat: iron || br.rail ? 'railing' : 'bstone', bot: ring.map((v) => [...v, yb]), top: ring.map((v) => [...v, yt]), y0: yb, y1: yt, ground: false });
      }
    }
  }
  return out;
}
