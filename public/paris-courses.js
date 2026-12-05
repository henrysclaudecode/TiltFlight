// The Paris courses: real streets and the Seine. loop: false = point to point (start at the
// first point, the gold gate at the last); otherwise a closed loop.
// Points are [longitude, latitude, height above the ground (game m), corner radius?];
// buildParisCourses() turns them into game coordinates on the terrain.
import { buildCourse } from './world.js';
import { terrainAt } from './paris.js';

export const PARIS_COURSES = [
  {
    id: 'seine',
    name: 'Seine Islands',
    difficulty: 'Easy',
    radius: 90,
    ringCount: 25,
    points: [ // round the Ile Saint-Louis, low over the water
      [2.35457, 48.85398, 30], [2.35740, 48.85261, 30], [2.36220, 48.85106, 40], [2.35900, 48.84960, 32],
      [2.35526, 48.85019, 30], [2.35300, 48.85120, 34], [2.35248, 48.85381, 34],
    ],
  },
  {
    id: 'marais',
    name: 'Marais Needle',
    difficulty: 'Medium',
    radius: 66,
    ringCount: 25,
    loop: false,
    points: [ // the narrow Rue Vieille du Temple through the Marais, a hop over the roofs,
      // then down the Rue Oberkampf (all at street level but the hop)
      [2.35660, 48.85628, 22], [2.35689, 48.85673, 22], [2.35714, 48.85702, 22], [2.35738, 48.85731, 22],
      [2.35762, 48.85761, 22], [2.35786, 48.85790, 22], [2.35816, 48.85819, 22], [2.35868, 48.85863, 22],
      [2.35901, 48.85885, 22], [2.35935, 48.85907, 22], [2.35968, 48.85929, 22], [2.36001, 48.85951, 22],
      [2.36034, 48.85971, 22], [2.36067, 48.85991, 22], [2.36087, 48.85999, 22], [2.36133, 48.86026, 22],
      [2.36180, 48.86053, 22], [2.36216, 48.86072, 22], [2.36253, 48.86091, 22], [2.36290, 48.86110, 22],
      [2.36326, 48.86129, 22], [2.36363, 48.86149, 22], [2.36400, 48.86168, 29], [2.36444, 48.86190, 49],
      [2.36459, 48.86192, 55], [2.36574, 48.86219, 75], [2.36689, 48.86246, 55], [2.36739, 48.86268, 33],
      [2.36776, 48.86283, 22], [2.36813, 48.86297, 22], [2.36849, 48.86312, 22], [2.36886, 48.86326, 22],
      [2.36923, 48.86341, 22], [2.36960, 48.86355, 22], [2.36997, 48.86370, 22], [2.37035, 48.86386, 22],
      [2.37074, 48.86402, 22], [2.37112, 48.86418, 22], [2.37148, 48.86435, 22], [2.37185, 48.86451, 22],
      [2.37232, 48.86463, 22], [2.37280, 48.86472, 22], [2.37327, 48.86480, 22], [2.37375, 48.86489, 22],
      [2.37423, 48.86497, 22], [2.37470, 48.86506, 22], [2.37518, 48.86515, 22],
    ],
  },
  {
    id: 'tower',
    name: 'Montparnasse Spiral',
    difficulty: 'Hard',
    radius: 66,
    ringCount: 25,
    loop: false,
    points: [ // narrow Rue Delambre, Boulevard Edgar Quinet, two climbing laps round the Tour
      // Montparnasse (the 4th value is the lap radius), a dive down onto the Rue de Rennes, then
      // the winding streets round the Rue de Sevres (found by a street search, corners fitted)
      [2.32780, 48.84168, 22], [2.32747, 48.84165, 22], [2.32707, 48.84157, 22], [2.32663, 48.84151, 22],
      [2.32619, 48.84145, 22], [2.32577, 48.84140, 22], [2.32516, 48.84133, 22], [2.32486, 48.84124, 22],
      [2.32449, 48.84141, 22], [2.32412, 48.84155, 22], [2.32374, 48.84169, 22], [2.32337, 48.84182, 22],
      [2.32299, 48.84196, 23], [2.32273, 48.84232, 45, 125], [2.32228, 48.84261, 62, 125], [2.32166, 48.84261, 79, 125],
      [2.32121, 48.84232, 95, 125], [2.32121, 48.84190, 112, 125], [2.32166, 48.84161, 129, 125], [2.32228, 48.84161, 146, 125],
      [2.32273, 48.84190, 163, 125], [2.32273, 48.84232, 179, 125], [2.32228, 48.84261, 196, 125], [2.32166, 48.84261, 213, 125],
      [2.32121, 48.84232, 230, 125], [2.32121, 48.84190, 246, 125], [2.32166, 48.84161, 263, 125], [2.32228, 48.84161, 280, 125],
      [2.32560, 48.84565, 30], [2.32587, 48.84592, 22], [2.32613, 48.84619, 22], [2.32639, 48.84646, 22],
      [2.32666, 48.84673, 22], [2.32692, 48.84700, 22], [2.32718, 48.84727, 22], [2.32874, 48.84898, 22],
      [2.32767, 48.85039, 28], [2.32713, 48.85068, 32], [2.32664, 48.85246, 22],
    ],
  },
];

export function toGame(meta, lon, lat) {
  const S = meta.scale;
  return [(lon - meta.lon0) * Math.cos((meta.lat0 * Math.PI) / 180) * 111320 * S, -(lat - meta.lat0) * 110540 * S];
}
export function toLonLat(meta, x, z) {
  const S = meta.scale;
  return [x / (Math.cos((meta.lat0 * Math.PI) / 180) * 111320 * S) + meta.lon0, meta.lat0 - z / (110540 * S)];
}

export function buildParisCourses(paris, defs = PARIS_COURSES) {
  return defs.map((def) => buildCourse({
    ...def,
    points: def.points.map(([lon, lat, agl, r]) => {
      const [x, z] = toGame(paris.meta, lon, lat);
      return [x, z, terrainAt(paris.terrain, x, z) + agl, r];
    }),
  }));
}
