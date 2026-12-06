// The Paris courses: real streets and the Seine. loop: false = point to point (start at the
// first point, the gold gate at the last); otherwise a closed loop.
// Points are [longitude, latitude, height above the ground (game m), corner radius?];
// buildParisCourses() turns them into game coordinates on the terrain.
import { buildCourse } from './world.js';
import { terrainAt } from './paris.js';

export const PARIS_COURSES = [
  {
    id: 'marais',
    name: 'Marais Needle',
    difficulty: 'Easy',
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
    id: 'seine',
    name: 'Seine Islands',
    difficulty: 'Medium',
    radius: 90,
    ringCount: 25,
    // rings under the arches of the Pont Marie, Pont de Sully, Pont de la Tournelle and Pont Saint-Louis
    pins: [[2.35722, 48.85264], [2.35814, 48.84983], [2.35552, 48.85069], [2.35273, 48.85276]],
    points: [ // round the Ile Saint-Louis, low over the water, under four bridges
      [2.35457, 48.85398, 30], [2.35722, 48.85264, 8], [2.35900, 48.85210, 9], [2.36040, 48.85140, 24], [2.36058, 48.85020, 30], [2.36075, 48.84918, 12, 55], [2.35839, 48.84946, 8, 80],
      [2.35814, 48.84983, 8], [2.35784, 48.85027, 8, 80], [2.35552, 48.85069, 8], [2.35300, 48.85120, 12], [2.35273, 48.85276, 8], [2.35248, 48.85381, 20],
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
      // Montparnasse (the 4th value is the lap radius), a dive down onto the narrow Rue du
      // Montparnasse, then side streets: Rue Huysmans, Duguay-Trouin, d'Assas, Madame, Fleurus, Jean Bart
      [2.32780, 48.84168, 22], [2.32747, 48.84165, 22], [2.32707, 48.84157, 22], [2.32663, 48.84151, 22],
      [2.32619, 48.84145, 22], [2.32577, 48.84140, 22], [2.32516, 48.84133, 22], [2.32486, 48.84124, 22],
      [2.32449, 48.84141, 22], [2.32412, 48.84155, 22], [2.32374, 48.84169, 22], [2.32337, 48.84182, 22],
      [2.32299, 48.84196, 27], [2.32261, 48.84228, 50, 105], [2.32223, 48.84253, 60, 105], [2.32171, 48.84253, 70, 105],
      [2.32133, 48.84228, 80, 105], [2.32133, 48.84194, 90, 105], [2.32171, 48.84169, 100, 105], [2.32223, 48.84169, 110, 105],
      [2.32261, 48.84194, 120, 105], [2.32261, 48.84228, 130, 105], [2.32223, 48.84253, 140, 105], [2.32171, 48.84253, 150, 105],
      [2.32133, 48.84228, 160, 105], [2.32133, 48.84194, 170, 105], [2.32171, 48.84169, 180, 105], [2.32223, 48.84169, 190, 105],
      [2.32643, 48.84311, 59], [2.32666, 48.84338, 42], [2.32688, 48.84364, 25], [2.32711, 48.84391, 22],
      [2.32733, 48.84417, 22], [2.32756, 48.84444, 22], [2.32778, 48.84470, 22], [2.32801, 48.84497, 22],
      [2.32823, 48.84524, 22], [2.32846, 48.84550, 22], [2.32864, 48.84559, 22], [2.32899, 48.84577, 22],
      [2.32933, 48.84594, 22], [2.32967, 48.84612, 22], [2.33005, 48.84627, 22], [2.33119, 48.84627, 75],
      [2.33161, 48.84718, 75], [2.33172, 48.84880, 30], [2.33180, 48.85027, 22], [2.33206, 48.85137, 22],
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
    pins: (def.pins || []).map(([lon, lat]) => toGame(paris.meta, lon, lat)),
    points: def.points.map(([lon, lat, agl, r]) => {
      const [x, z] = toGame(paris.meta, lon, lat);
      return [x, z, terrainAt(paris.terrain, x, z) + agl, r];
    }),
  }));
}
