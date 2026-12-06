// The Champ de Mars landing strip (Free Flight starts here, and you can land here any time).
// It lies on the lawn's axis between the Eiffel Tower and the Ecole Militaire, in game metres.
import { toGame } from './paris-courses.js';

export const STRIP_FROM = 320;   // along the axis from the tower's centre (game m)
export const STRIP_TO = 1000;
export const STRIP_HALF = 30;    // half width of the painted strip
export const LAND_HALF = 36;     // touching down this far from the centre line still counts

export function makeRunway(meta, ground) {
  const A = toGame(meta, 2.2945, 48.8584); // Eiffel Tower
  const B = toGame(meta, 2.3058, 48.8530); // Ecole Militaire
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const ux = (B[0] - A[0]) / L; const uz = (B[1] - A[1]) / L; // tower -> Ecole Militaire
  const at = (s, d = 0) => ({ x: A[0] + ux * s - uz * d, z: A[1] + uz * s + ux * d });
  // s along the axis and d across it, for any point
  const local = (x, z) => ({ s: (x - A[0]) * ux + (z - A[1]) * uz, d: -(x - A[0]) * uz + (z - A[1]) * ux });
  const onStrip = (x, z, half = LAND_HALF) => { const q = local(x, z); return q.s >= STRIP_FROM && q.s <= STRIP_TO && Math.abs(q.d) <= half; };
  const start = at(STRIP_TO - 30);
  return {
    ux, uz, at, local, onStrip,
    // the start: the Ecole Militaire end, facing the tower
    spawn: { x: start.x, z: start.z, yaw: Math.atan2(ux, uz) },
    groundAt: (x, z) => ground(x, z),
  };
}
