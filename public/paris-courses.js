// The Paris courses: closed loops through real streets and over the Seine.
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
    id: 'vendome',
    name: 'Opera & Vendome',
    difficulty: 'Medium',
    radius: 70,
    ringCount: 25,
    points: [ // Avenue de l'Opera, a hairpin in front of the Opera, Rue de la Paix,
      // Place Vendome, Rue de Castiglione, Rue de Rivoli, Place du Palais-Royal
      [2.33380, 48.86705, 26], [2.33267, 48.87005, 85], [2.33215, 48.87050, 85], [2.33117, 48.86917, 30],
      [2.32965, 48.86756, 26], [2.32719, 48.86529, 30], [2.33697, 48.86185, 65], [2.33532, 48.86369, 55, 220],
    ],
  },
  {
    id: 'montmartre',
    name: 'Montmartre Climb',
    difficulty: 'Hard',
    radius: 66,
    ringCount: 25,
    points: [ // Boulevard de Rochechouart, Rue de Steinkerque, up the hill to the Sacre-Coeur,
      // Place du Tertre, a dive over the roofs, down the Rue des Martyrs
      [2.33962, 48.88192, 46], [2.34400, 48.88260, 30], [2.34331, 48.88432, 30], [2.34327, 48.88627, 40],
      [2.34117, 48.88666, 45], [2.33969, 48.88702, 70], [2.33975, 48.88418, 55], [2.33970, 48.88340, 26],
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
