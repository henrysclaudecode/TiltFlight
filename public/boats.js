// Boats moored along the Seine (paris/boats.json from the bake: [x, z, heading, kind]).
// Same prism format as landmarks.js and bridges.js: drawn by the landmark renderer and solid.
// Kinds: 0 a barge (peniche: black hull, long hold, wheelhouse at the stern),
// 1 a tour boat (white hull, long glass cabin), 2 a houseboat (painted hull, wooden cabin).
import { terrainAt } from './paris.js';

const SIZE = { 0: [38.5, 5.1], 1: [50, 9], 2: [22, 4.6] }; // real metres
const HULLS = ['hullDark', 'hullWhite', 'hullBlue'];

export function boatParts(paris) {
  const S = paris.meta.scale; const out = [];
  for (const [x, z, yaw, kind] of paris.boats || []) {
    const [len, beam] = SIZE[kind]; const hl = (len / 2) * S; const hw = (beam / 2) * S;
    const cx = Math.cos(yaw); const cz = Math.sin(yaw); // along the boat
    const P = (u, v) => [x + cx * u - cz * v, z + cz * u + cx * v];
    const wl = terrainAt(paris.terrain, x, z) + 0.2; // the water line
    const prism = (pts, y0, y1, mat, capTop, ground = false) => out.push({
      id: 'boat', mat, capTop, ground, y0, y1, bot: pts.map((p) => [...p, y0]), top: pts.map((p) => [...p, y1]),
    });
    const box = (u0, u1, v, y0, y1, mat, capTop) => prism([P(u0, -v), P(u1, -v), P(u1, v), P(u0, v)], y0, y1, mat, capTop);
    // the hull, pointed at the bow
    const bow = Math.min(hl * 0.35, 6 * S);
    const hull = [P(-hl, -hw * 0.9), P(-hl + 1.2 * S, -hw), P(hl - bow, -hw), P(hl, 0), P(hl - bow, hw), P(-hl + 1.2 * S, hw), P(-hl, hw * 0.9)];
    const free = (kind === 1 ? 1.6 : 1.2) * S;
    prism(hull, wl - 2 * S, wl + free, HULLS[kind], kind === 1 ? 'deckGrey' : 'deckWood', true);
    const deck = wl + free;
    if (kind === 0) {
      // the hold under its covers, a wheelhouse and a little car at the stern
      box(-hl + 7 * S, hl - bow - 1 * S, hw - 0.6 * S, deck, deck + 1.1 * S, 'holdRed', 'holdRed');
      box(-hl + 0.8 * S, -hl + 4.2 * S, hw - 0.5 * S, deck, deck + 2.3 * S, 'cabinWhite', 'roofDark');
      box(-hl + 1.5 * S, -hl + 3.6 * S, hw * 0.45, deck + 2.3 * S, deck + 3.4 * S, 'cabinWhite', 'roofDark');
    } else if (kind === 1) {
      // a long glazed saloon with a flat roof
      box(-hl + 4 * S, hl - bow - 1.5 * S, hw - 0.7 * S, deck, deck + 2.6 * S, 'boatGlass', 'cabinWhite');
      box(-hl + 1 * S, -hl + 4 * S, hw - 1.4 * S, deck, deck + 1.2 * S, 'cabinWhite', 'deckGrey');
    } else {
      box(-hl + 3 * S, hl - bow - 0.5 * S, hw - 0.5 * S, deck, deck + 2.3 * S, 'boatWood', 'roofDark');
    }
  }
  return out;
}
