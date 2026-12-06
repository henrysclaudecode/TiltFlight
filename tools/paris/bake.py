# Step 2 of the Paris bake: turn the extract (extract.py) and elevation tiles
# into the game's data files in public/paris/.
# Usage: python3 tools/paris/bake.py <paris.pickle> <terrarium dir>
# Terrain tiles: https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/{x}/{y}.png
from shapely.ops import unary_union
import sys, os, re, math, json, pickle, struct, zlib
from collections import defaultdict
import numpy as np
from PIL import Image
from shapely.geometry import Polygon, MultiPolygon, LineString, Point, box
from shapely.validation import make_valid
from shapely import contains_xy
from shapely.strtree import STRtree
from scipy.ndimage import gaussian_filter, grey_opening, distance_transform_edt

S = 2.25                       # game metres per real metre
LON0, LAT0 = 2.3375, 48.859    # map centre
KX = math.cos(math.radians(LAT0)) * 111320 * S
KZ = 110540 * S
Q = 0.5                        # stored coordinate unit (game m)
TILE = 1000                    # tile size (game m)
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'paris')

def proj(lon, lat):
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)

def hrand(*k):                 # stable 0..1 random from ids
    return (zlib.crc32(repr(k).encode()) % 100000) / 100000

data = pickle.load(open(sys.argv[1], 'rb'))
TERR = sys.argv[2]
os.makedirs(OUT, exist_ok=True)

# --- Boulevard Peripherique: radius around the centre for each degree --------
CX, CZ = proj(2.3488, 48.8566)
buckets = [[] for _ in range(360)]
PERI = [pts for t, pts in data['lines'] if t.get('highway') == 'trunk' and (t.get('name') or '').startswith('Boulevard P') and 'riph' in t['name']]
for way in PERI:
    for lon, lat in way:
        x, z = proj(lon, lat)
        a = int(math.degrees(math.atan2(z - CZ, x - CX)) % 360)
        buckets[a].append(math.hypot(x - CX, z - CZ))
rad = [float(np.median(b)) if b else None for b in buckets]
known = [i for i, r in enumerate(rad) if r]
for i in range(360):
    if rad[i] is None:
        lo = max([k for k in known if k < i], default=known[-1] - 360)
        hi = min([k for k in known if k > i], default=known[0] + 360)
        rl, rh = rad[lo % 360], rad[hi % 360]
        rad[i] = rl + (rh - rl) * (i - lo) / (hi - lo)
rad = [float(np.mean([rad[(i + d) % 360] for d in (-2, -1, 0, 1, 2)])) for i in range(360)]
print('peripherique radius', round(min(rad)), round(max(rad)), 'ways', len(PERI))

def peri_r(x, z):
    a = math.degrees(math.atan2(z - CZ, x - CX)) % 360
    i = int(a); f = a - i
    return rad[i] * (1 - f) + rad[(i + 1) % 360] * f

def outside_by(x, z):           # how far outside the Peripherique (negative inside)
    return math.hypot(x - CX, z - CZ) - peri_r(x, z)

BAND = 600 * S                  # the plane turns back this far outside the Peripherique
EDGE = BAND + 200               # everything (buildings, ground, roads, trees, bridges) stops at this one line
EDGE_AREA = Polygon([(CX + (r + EDGE) * math.cos(math.radians(a)), CZ + (r + EDGE) * math.sin(math.radians(a))) for a, r in enumerate(rad)]).buffer(0)

# map extent and tile grid
xs = [CX + (r + BAND + 400) * math.cos(math.radians(a)) for a, r in enumerate(rad)]
zs = [CZ + (r + BAND + 400) * math.sin(math.radians(a)) for a, r in enumerate(rad)]
GX0, GZ0 = math.floor(min(xs) / TILE) * TILE, math.floor(min(zs) / TILE) * TILE
TX, TZ = math.ceil((max(xs) - GX0) / TILE), math.ceil((max(zs) - GZ0) / TILE)
print('tiles', TX, TZ, 'extent', round(min(xs)), round(max(xs)), round(min(zs)), round(max(zs)))

def tile_of(x, z):
    return min(TX - 1, max(0, int((x - GX0) // TILE))), min(TZ - 1, max(0, int((z - GZ0) // TILE)))

def polys(rings):
    """OSM rings (lon/lat) -> valid shapely polygons in game metres."""
    out = []
    for outer, inners in rings:
        if len(outer) < 4:
            continue
        p = Polygon([proj(*c) for c in outer], [[proj(*c) for c in r] for r in inners if len(r) >= 4])
        if not p.is_valid:
            p = make_valid(p)
        for g in getattr(p, 'geoms', [p]):
            if isinstance(g, Polygon) and not g.is_empty:
                out.append(g)
            elif isinstance(g, MultiPolygon):
                out.extend(g.geoms)
    return out

# --- Terrain -----------------------------------------------------------------
TS = 40.0
NX, NZ = int((TX * TILE) / TS) + 1, int((TZ * TILE) / TS) + 1
z14 = 14
tiles = {}
for f in os.listdir(TERR):
    m = re.match(r'14_(\d+)_(\d+)\.png', f)
    if m:
        a = np.asarray(Image.open(os.path.join(TERR, f)).convert('RGB')).astype(np.float64)
        tiles[(int(m.group(1)), int(m.group(2)))] = a[:, :, 0] * 256 + a[:, :, 1] + a[:, :, 2] / 256 - 32768
tx0 = min(k[0] for k in tiles); ty0 = min(k[1] for k in tiles)
tx1 = max(k[0] for k in tiles); ty1 = max(k[1] for k in tiles)
mosaic = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
for (x, y), a in tiles.items():
    mosaic[(y - ty0) * 256:(y - ty0 + 1) * 256, (x - tx0) * 256:(x - tx0 + 1) * 256] = a
gx = GX0 + np.arange(NX) * TS
gz = GZ0 + np.arange(NZ) * TS
LON = gx[None, :] / KX + LON0 + 0 * gz[:, None]
LAT = LAT0 - gz[:, None] / KZ + 0 * gx[None, :]
n = 2 ** z14 * 256
PX = (LON + 180) / 360 * n - tx0 * 256
PY = (1 - np.arcsinh(np.tan(np.radians(LAT))) / math.pi) / 2 * n - ty0 * 256
x0 = np.clip(np.floor(PX).astype(int), 0, mosaic.shape[1] - 2); y0 = np.clip(np.floor(PY).astype(int), 0, mosaic.shape[0] - 2)
fx = PX - x0; fy = PY - y0
H = (mosaic[y0, x0] * (1 - fx) * (1 - fy) + mosaic[y0, x0 + 1] * fx * (1 - fy)
     + mosaic[y0 + 1, x0] * (1 - fx) * fy + mosaic[y0 + 1, x0 + 1] * fx * fy)
# the elevation tiles include big buildings (Montparnasse, the Front de Seine towers): an opening
# removes bumps narrower than ~200 m (real) and keeps the hills (Montmartre, Belleville)
# Water counts as high ground for the opening, otherwise the islands and quays (narrow land between
# river arms) are opened down to the water's level and the bridges lose their banks.
wet = np.zeros(H.shape, bool); seine = np.zeros(H.shape, bool)
for kind, oid, fw, t, rings in data['areas']:
    if kind == 'g' and (t.get('natural') == 'water' or t.get('waterway') in ('riverbank', 'dock', 'canal') or t.get('landuse') in ('basin', 'reservoir')):
        for p in polys(rings):
            if p.area < 4000:
                continue
            bx0, bz0, bx1, bz1 = p.bounds
            i0, i1 = max(0, int((bx0 - GX0) / TS)), min(NX - 1, int((bx1 - GX0) / TS) + 1)
            j0, j1 = max(0, int((bz0 - GZ0) / TS)), min(NZ - 1, int((bz1 - GZ0) / TS) + 1)
            II, JJ = np.meshgrid(np.arange(i0, i1 + 1), np.arange(j0, j1 + 1))
            m = contains_xy(p, GX0 + II * TS, GZ0 + JJ * TS)
            wet[JJ[m], II[m]] = True
            if p.area > 200000:
                seine[JJ[m], II[m]] = True
H = np.where(wet, H, np.minimum(H, grey_opening(np.where(wet, 1e4, H), size=(11, 11))))
H = gaussian_filter(H, 2.5)
inside = np.array([[outside_by(x, z) < 0 for x in gx] for z in gz])
river = float(np.percentile(H[inside], 2))
print('terrain: river level', round(river, 1), 'max', round(float(H[inside].max()), 1))
H = np.maximum(H - river, 0) * S
# the elevation tiles can't tell the quays from the water once the roofs are gone: the Seine's
# quays and islands stand at least ~4.4 m (real) above the water, fading out over ~150 m inland
QUAY = 10.0
near = np.clip((distance_transform_edt(~seine) * TS / S - 70) / 80, 0, 1)
H = np.where(seine, H, np.maximum(H, QUAY * (1 - near)))

# water flattens the terrain to the river level
RIVER = 0.0
water_polys = []
for kind, oid, fw, t, rings in data['areas']:
    if kind == 'g' and (t.get('natural') == 'water' or t.get('waterway') in ('riverbank', 'dock', 'canal') or t.get('landuse') in ('basin', 'reservoir')):
        water_polys.extend(polys(rings))
from shapely import contains_xy
# beyond the edge the land stays plain
water_polys = [g for p in water_polys if p.intersects(EDGE_AREA) for g in getattr(p.intersection(EDGE_AREA), 'geoms', [p.intersection(EDGE_AREA)]) if isinstance(g, Polygon)]
for p in water_polys:
    if p.area < 4000:
        continue
    bx0, bz0, bx1, bz1 = p.bounds
    i0, i1 = max(0, int((bx0 - GX0) / TS)), min(NX - 1, int((bx1 - GX0) / TS) + 1)
    j0, j1 = max(0, int((bz0 - GZ0) / TS)), min(NZ - 1, int((bz1 - GZ0) / TS) + 1)
    II, JJ = np.meshgrid(np.arange(i0, i1 + 1), np.arange(j0, j1 + 1))
    m = contains_xy(p, GX0 + II * TS, GZ0 + JJ * TS)
    lvl = RIVER if p.area > 200000 else None
    if lvl is None:  # lakes and canals keep their own level
        lvl = float(np.min(H[JJ[m], II[m]])) if m.any() else 0
    H[JJ[m], II[m]] = lvl - 1.0

def terrain_at(x, z):
    fi = (x - GX0) / TS; fj = (z - GZ0) / TS
    i = min(NX - 2, max(0, int(fi))); j = min(NZ - 2, max(0, int(fj)))
    u = min(1, max(0, fi - i)); v = min(1, max(0, fj - j))
    return (H[j, i] * (1 - u) * (1 - v) + H[j, i + 1] * u * (1 - v) + H[j + 1, i] * (1 - u) * v + H[j + 1, i + 1] * u * v)

with open(os.path.join(OUT, 'terrain.bin'), 'wb') as f:
    f.write(b'PRH1' + struct.pack('<HHfff', NX, NZ, GX0, GZ0, TS))
    f.write(np.round(H * 10).astype('<i2').tobytes())

# --- Buildings ----------------------------------------------------------------
def num(v):
    m = re.match(r'\s*(-?\d+(?:[.,]\d+)?)', v or '')
    return float(m.group(1).replace(',', '.')) if m else None

NAMED = {'white': '#f2efe8', 'beige': '#dccfb4', 'cream': '#ece2c8', 'ivory': '#efe9d8', 'grey': '#9a9a9a', 'gray': '#9a9a9a',
         'lightgrey': '#c4c4c2', 'lightgray': '#c4c4c2', 'darkgrey': '#5f6166', 'darkgray': '#5f6166', 'silver': '#b8bcc0',
         'black': '#3a3b3e', 'brown': '#8a6a52', 'red': '#a85a48', 'darkred': '#7d4136', 'maroon': '#7d4136', 'orange': '#cf8b55',
         'yellow': '#dcc884', 'tan': '#cdb48e', 'pink': '#d9a9a0', 'green': '#6d9a7f', 'darkgreen': '#4d6b55',
         'lightgreen': '#94b89a', 'blue': '#6f8db0', 'lightblue': '#a7c0d2', 'darkblue': '#46607e', 'gold': '#c8a446',
         'sandybrown': '#d0a26e', 'wheat': '#e2d3b0', 'khaki': '#cfc18e', 'navy': '#46607e', 'teal': '#5e8f8a'}

def colour(v):
    if not v:
        return None
    v = v.strip().lower().replace(' ', '').replace('_', '')
    if v in NAMED:
        v = NAMED[v]
    if re.fullmatch(r'#?[0-9a-f]{6}', v):
        v = v.lstrip('#')
        return tuple(int(v[i:i + 2], 16) for i in (0, 2, 4))
    if re.fullmatch(r'#?[0-9a-f]{3}', v):
        v = v.lstrip('#')
        return tuple(int(c * 2, 16) for c in v)
    return None

def hexc(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))

def mix(a, b, f):
    return tuple(int(round(a[i] * (1 - f) + b[i] * f)) for i in range(3))

LIMESTONE = [hexc(h) for h in ('#d8cdbf', '#ddd3c6', '#d2c6b6', '#e2d9cc', '#cdc1af', '#d6cab8')]
PLASTER = [hexc(h) for h in ('#e4e0d8', '#dedad1', '#e8e2d6')]
BRICK = [hexc(h) for h in ('#b4785f', '#a86d55', '#bf8468', '#9f6a55')]
CONCRETE = [hexc(h) for h in ('#bdb8ae', '#c7c2b8', '#b3afa8')]
GLASS = [hexc(h) for h in ('#a9b9c6', '#9fb0bd', '#b5c2c9')]
STONE = hexc('#cfc8b8')
ZINC = [hexc(h) for h in ('#a4a6aa', '#aeafb2', '#9a9ca1', '#b5b5b6')]
SLATE = hexc('#72767c')
FLATROOF = [hexc(h) for h in ('#aaa69f', '#b3afa7', '#a19e99', '#b8b2a8')]
LEAD = hexc('#7f8791')
MATERIAL_ROOF = {'slate': SLATE, 'zinc': hexc('#8a8e96'), 'metal': hexc('#8d9198'), 'metal_sheet': hexc('#8d9198'),
                 'copper': hexc('#6fa38b'), 'roof_tiles': hexc('#a5634b'), 'tile': hexc('#a5634b'), 'tiles': hexc('#a5634b'),
                 'clay': hexc('#a5634b'), 'glass': hexc('#93a6ae'), 'gold': hexc('#c8a446'), 'concrete': hexc('#9c9a95'),
                 'gravel': hexc('#8f8d8a'), 'tar_paper': hexc('#77777a'), 'asphalt': hexc('#77777a'), 'grass': hexc('#7e9a5e'),
                 'plants': hexc('#7e9a5e'), 'lead': LEAD, 'stone': hexc('#b9b2a4')}
MATERIAL_WALL = {'brick': BRICK, 'glass': GLASS, 'concrete': CONCRETE, 'stone': LIMESTONE, 'limestone': LIMESTONE,
                 'plaster': PLASTER, 'metal': [hexc('#a7abb0')], 'wood': [hexc('#a58a6a')], 'sandstone': [hexc('#d6c3a0')]}
RELIGIOUS = {'church', 'cathedral', 'chapel', 'basilica', 'mosque', 'synagogue', 'temple', 'religious'}
LOWTYPES = {'garage', 'garages', 'shed', 'kiosk', 'hut', 'carport', 'roof', 'toilets', 'cabin', 'bunker', 'container', 'greenhouse'}
INDUSTRIAL = {'industrial', 'warehouse', 'retail', 'train_station', 'transportation', 'parking', 'service', 'hangar',
              'sports_hall', 'stadium', 'supermarket', 'manufacture', 'storage_tank', 'construction'}
MODERN = {'retail', 'train_station', 'transportation', 'parking', 'sports_hall', 'stadium', 'supermarket', 'service', 'commercial', 'office'}
MANSARD_TYPES = {'yes', 'apartments', 'residential', 'hotel', 'dormitory', 'terrace', 'school', 'university', 'public',
                 'civic', 'government', 'college', 'townhall', 'house', 'office', 'commercial', 'mixed_use', 'hospital'}
FLAT, MANSARD, DOME, PYRAMID = 0, 1, 2, 3
EIFFEL = proj(2.29448, 48.85826)

# Landmarks are hand-made in public/landmarks.js: leave out everything inside their OSM outlines
# (Arc de Triomphe, Notre-Dame, Sacre-Coeur, Louvre pyramids, Tour Montparnasse; the Eiffel Tower by distance).
LANDMARK_IDS = {226413508, 201611261, 23762981, 375076234, 16406633, 53815259, 53815260, 53815261,
                112452790, 16407465, 54667456, 56185523, 3344870, 20326709, 284089, 55503397}
landmark_areas = [p.buffer(1.5 * S) for kind, oid, fw, t, rings in data['areas'] if oid in LANDMARK_IDS and kind == 'b' for p in polys(rings)]
print('landmark outlines', len(landmark_areas))

parts, outlines = [], []
for kind, oid, fw, t, rings in data['areas']:
    if kind not in ('b', 'p'):
        continue
    if t.get('location') in ('underground', 'underwater') or (num(t.get('layer')) or 0) < 0 and t.get('building') in ('no', None):
        continue
    for p in polys(rings):
        c = p.representative_point()
        if outside_by(c.x, c.y) > EDGE or math.hypot(c.x - EIFFEL[0], c.y - EIFFEL[1]) < 80 * S:
            continue
        if any(a.contains(c) for a in landmark_areas):
            continue
        p = p.simplify(0.25 * S, preserve_topology=True)
        if p.is_empty or p.area < 4 * S * S or not isinstance(p, Polygon):
            continue
        (parts if kind == 'p' else outlines).append((oid, t, p))
print('outlines', len(outlines), 'parts', len(parts))

# Buildings drawn as parts (Simple 3D Buildings) skip their outline.
tree = STRtree([p for _, _, p in parts])
keep = []
for oid, t, p in outlines:
    cover = 0.0
    for i in tree.query(p):
        q = parts[i][2]
        if p.contains(q.representative_point()):
            cover += q.intersection(p).area
    if cover < 0.4 * p.area:
        keep.append((oid, t, p, False))
keep += [(oid, t, p, True) for oid, t, p in parts]
print('drawn volumes', len(keep))

records = defaultdict(list)
stats = defaultdict(int)
# Landmarks whose OSM height is missing or far off (real metres to the roof top)
HEIGHT_FIX = {3262297: 27.0}  # Palais du Louvre (tagged 3 levels; the wings are ~21 m to the cornice)
vols = []
for oid, t, p, is_part in keep:
    b = t.get('building') if t.get('building') not in (None, 'no') else (t.get('building:part') or 'yes')
    area_real = p.area / (S * S)
    rs = (t.get('roof:shape') or '').lower()
    lv = num(t.get('building:levels'))
    rl = num(t.get('roof:levels'))
    h = HEIGHT_FIX.get(oid, num(t.get('height')))
    minh = num(t.get('min_height'))
    if minh is None and num(t.get('building:min_level')) is not None:
        minh = num(t.get('building:min_level')) * 3.1
    minh = max(0.0, minh or 0.0)
    rh = num(t.get('roof:height'))
    if rh is None and rl:
        rh = rl * 2.8
    # roof shape
    if rs in ('dome', 'onion'):
        shape = DOME
    elif rs in ('pyramidal', 'cone'):
        shape = PYRAMID
    elif rs == 'flat':
        shape = FLAT
    elif rs:
        shape = MANSARD
    elif b in RELIGIOUS and area_real > 150:
        shape = MANSARD
        rh = rh or 7.0
    elif b in MANSARD_TYPES and area_real > 60 and not (b in ('office', 'commercial') and (lv or 0) > 9):
        shape = MANSARD
    else:
        shape = FLAT
    # heights (real metres)
    if shape == DOME and rh is None:
        mrr = p.minimum_rotated_rectangle
        xy = list(mrr.exterior.coords)
        rh = 0.5 * min(math.dist(xy[0], xy[1]), math.dist(xy[1], xy[2])) / S
    if shape == PYRAMID and rh is None:
        rh = min(12.0, math.sqrt(area_real) * 0.5)
    if shape == MANSARD and rh is None:
        rh = 4.0
    if shape == FLAT:
        rh = 0.0
    if h is not None:
        wall = h - rh
        if wall < 2:
            rh = max(0.0, h * 0.4) if shape != FLAT else 0.0
            wall = h - rh
    elif lv is not None:
        wall = lv * 3.1 + 1.0
    elif b in LOWTYPES or area_real < 25:
        wall = 3.5 if b != 'roof' else 4.5
    elif b in INDUSTRIAL:
        wall = 9 + hrand(oid) * 4
    elif b in RELIGIOUS:
        wall = 18 + hrand(oid) * 6
    elif b == 'house':
        wall = 7 + hrand(oid) * 3
    else:
        wall = 15 + hrand(oid) * 6
    if b == 'roof' and minh == 0:
        minh = max(0.0, wall - 1.2)
    if minh >= wall:
        minh = max(0.0, wall - 1.0)
    if shape == MANSARD and wall < 7 and b not in RELIGIOUS:
        shape, rh = FLAT, 0.0
    stats[shape] += 1
    # colours
    per = outside_by(*p.representative_point().coords[0])
    wc = colour(t.get('building:colour') or t.get('colour'))
    mat = (t.get('building:material') or '').lower()
    r = hrand(oid, 'w')
    if b in RELIGIOUS:
        base = STONE
    elif mat in MATERIAL_WALL:
        pal = MATERIAL_WALL[mat]; base = pal[int(r * len(pal))]
    elif (b in ('office', 'commercial') and (h or wall) > 35) or (lv or 0) > 12:
        base = (GLASS + CONCRETE)[int(r * 6)]
    elif b in INDUSTRIAL or b in LOWTYPES:
        base = CONCRETE[int(r * 3)]
    elif b == 'house':
        base = PLASTER[int(r * 3)]
    elif -1300 * S < per < 0 and 5 <= (lv or 0) <= 9 and hrand(oid, 'hbm') < 0.45:
        base = BRICK[int(r * 4)]          # the red-brick HBM belt along the outer boulevards
    elif r < 0.12:
        base = PLASTER[int(r * 25) % 3]
    else:
        base = LIMESTONE[int(r * 100) % 6]
    if wc:
        g = sum(wc) / 3
        wc = tuple(int(g + (c - g) * 0.6) for c in wc)
    wall_rgb = mix(base, wc, 0.6) if wc else base
    tint = 0.95 + hrand(oid, 't') * 0.08
    wall_rgb = tuple(min(255, int(c * tint)) for c in wall_rgb)
    rc = colour(t.get('roof:colour'))
    rmat = (t.get('roof:material') or '').lower()
    rr = hrand(oid, 'r')
    if rmat in MATERIAL_ROOF:
        rbase = MATERIAL_ROOF[rmat]
    elif shape == DOME:
        rbase = LEAD
    elif b in RELIGIOUS:
        rbase = SLATE
    elif shape in (MANSARD, PYRAMID):
        rbase = SLATE if rr < 0.15 else ZINC[int(rr * 100) % 4]
    else:
        rbase = FLATROOF[int(rr * 4)]
    if rc:
        g = sum(rc) / 3
        keep = 0.85 if (rc[1] > rc[0] and rc[1] >= rc[2]) or rmat in ('copper', 'gold') else 0.45  # copper greens stay green
        rc = tuple(int(g + (c - g) * keep) for c in rc)
    roof_rgb = mix(rbase, rc, 0.8) if rc else rbase
    flags = 0 if (b in RELIGIOUS or b in INDUSTRIAL or b in LOWTYPES or shape == DOME and is_part and wall < 6) else 1
    if flags == 0 and b in MODERN and wall >= 8:
        flags = 2  # big stations, shops, halls: glass bands instead of Haussmann windows
    vols.append(dict(oid=oid, b=b, p=p, part=is_part, wall=wall, minh=minh, rh=rh, shape=shape, flags=flags,
                     wall_rgb=wall_rgb, roof_rgb=roof_rgb))

# The Jardin Atlantique: a 3.4 ha garden on a concrete slab 17 m above the street, held up
# by 12 pillars over the tracks of the Gare Montparnasse (OSM: building=roof, layer 4).
SLAB_IDS = {400154236}
for v in [v for v in vols if v['oid'] in SLAB_IDS]:
    v['wall'], v['minh'], v['fixed'] = 17.0, 15.6, True
    v['roof_rgb'] = hexc('#6f8a52')  # lawns
    mrr = v['p'].minimum_rotated_rectangle
    q = list(mrr.exterior.coords)[:4]
    others = [w['p'] for w in vols if w is not v and w['p'].intersects(v['p'])]
    k = 0
    for a in (0.15, 0.38, 0.62, 0.85):
        for b in (0.2, 0.5, 0.8):
            x = q[0][0] + (q[1][0] - q[0][0]) * a + (q[3][0] - q[0][0]) * b
            z = q[0][1] + (q[1][1] - q[0][1]) * a + (q[3][1] - q[0][1]) * b
            pt = Point(x, z)
            if not v['p'].contains(pt) or any(o.contains(pt) for o in others):
                continue
            col = box(x - 1.2 * S, z - 1.2 * S, x + 1.2 * S, z + 1.2 * S)
            vols.append(dict(oid=-1000 - k, b='pillar', p=col, part=False, wall=15.6, minh=0.0, rh=0.0, shape=FLAT, flags=0,
                             wall_rgb=hexc('#a8a49c'), roof_rgb=hexc('#a8a49c'), fixed=True))
            k += 1
    print('Jardin Atlantique slab at 17 m on', k, 'pillars')
# The Tribunal de Paris (Renzo Piano): glass, in stacked blocks with tree terraces
GLASS_IDS = {481196425}
glassy = [p for kind, oid, fw, t, rings in data['areas'] if oid in GLASS_IDS for p in polys(rings)]
for v in vols:
    if any(g.contains(v['p'].representative_point()) for g in glassy):
        v['flags'], v['wall_rgb'], v['shape'], v['rh'] = 2, hexc('#c9ced2'), FLAT, 0.0

# Every volume stands on something: parts share their building's ground level,
# and a part that starts above the ground (a dome on its drum, an upper storey)
# reaches down to the top of whatever is under it, or to the ground.
def ground_of(p):
    pts = list(p.exterior.coords)[:-1]
    return min(terrain_at(x, z) for x, z in pts[:: max(1, len(pts) // 12)]) - 0.5
otree = STRtree([p for _, _, p in outlines])
for v in vols:
    p = v['p']
    v['base'] = None
    if v['part']:
        c = p.representative_point()
        hosts = [outlines[i][2] for i in otree.query(c) if outlines[i][2].contains(c)]
        if hosts:
            v['base'] = ground_of(max(hosts, key=lambda h: h.area))
    if v['base'] is None:
        v['base'] = ground_of(p)
vtree = STRtree([v['p'] for v in vols])
lifted = dropped = 0
for k, v in enumerate(vols):
    if v['minh'] <= 0 or v['b'] == 'roof' or v.get('fixed'):
        continue
    p = v['p']
    support = 0.0
    for i in vtree.query(p):
        if i == k:
            continue
        w = vols[i]
        top = w['wall'] + (w['rh'] if w['shape'] == FLAT else 0) + (w['base'] - v['base']) / S
        if top > v['minh'] + 1.0 or top <= support:
            continue
        if w['p'].intersection(p).area >= 0.25 * p.area:
            support = top
    if support < v['minh'] - 0.3:
        if support > 0:
            lifted += 1
        else:
            dropped += 1
        v['minh'] = max(0.0, support - 0.3)
print('floating parts fixed:', lifted, 'reach down to what is under them,', dropped, 'reach the ground')
# A free-standing roof (building=roof: a glass courtyard roof, a canopy) that touches
# walls sits on top of them, flush with the highest one it touches.
moved = 0
for k, v in enumerate(vols):
    if v['b'] != 'roof' or v.get('fixed'):
        continue
    p = v['p']; ring = p.buffer(1.5 * S)
    best = None; near = []
    for i in vtree.query(ring):
        w = vols[i]
        if i == k or w['b'] == 'roof' or not w['p'].intersects(ring):
            continue
        near.append(w['p'])
        top = w['wall'] + (w['base'] - v['base']) / S
        best = top if best is None else max(best, top)
    if best is not None and best > v['wall']:  # only raise a roof that walls enclose (a courtyard)
        edge = p.exterior.buffer(1.5 * S)
        if unary_union(near).intersection(edge).area < 0.5 * edge.area:
            best = None
    if best is not None and abs(best - v['wall']) > 0.5:
        th = v['wall'] - v['minh']
        v['wall'] = max(1.0, best); v['minh'] = max(0.0, v['wall'] - th)
        moved += 1
print('free-standing roofs moved onto their walls:', moved)

for v in vols:
    p = v['p']
    pts = list(p.exterior.coords)[:-1]
    rings = [pts] + [list(r.coords)[:-1] for r in p.interiors if len(r.coords) >= 4]
    u16 = lambda x: max(0, min(65535, int(round(x * S * 10))))
    rec = struct.pack('<hHHHBB3B3BB', int(round(v['base'] * 10)), u16(max(1.0, v['wall'])), u16(v['minh']), u16(max(0.0, v['rh'])),
                      v['shape'], v['flags'], *v['wall_rgb'], *v['roof_rgb'], len(rings))
    for ring in rings:
        rec += struct.pack('<H', len(ring)) + b''.join(struct.pack('<hh', int(round(x / Q)), int(round(z / Q))) for x, z in ring)
    c = p.representative_point()
    records[tile_of(c.x, c.y)].append(rec)
print('roof shapes (flat, mansard, dome, pyramid)', [stats[i] for i in range(4)])

def write_tiled(path, magic, recs, extra=b''):
    table, body, off = [], [], 0
    for j in range(TZ):
        for i in range(TX):
            lst = recs.get((i, j), [])
            blob = b''.join(lst)
            table.append(struct.pack('<II', off, len(lst)))
            body.append(blob)
            off += len(blob)
    with open(path, 'wb') as f:
        f.write(magic + struct.pack('<IHHff', sum(len(v) for v in recs.values()), TX, TZ, GX0, GZ0) + extra)
        f.write(b''.join(table))
        f.write(b''.join(body))
    print(path, round(os.path.getsize(path) / 1e6, 2), 'MB')

write_tiled(os.path.join(OUT, 'city.bin'), b'PRB1', records)

# --- Ground: water, parks, squares, roads, railways (for the ground textures) --
GREENS = {'park': 2, 'garden': 2, 'grass': 2, 'recreation_ground': 2, 'meadow': 2, 'village_green': 2, 'common': 2,
          'flowerbed': 2, 'allotments': 2, 'dog_park': 2, 'playground': 6, 'pitch': 3, 'golf_course': 3, 'track': 10,
          'cemetery': 4, 'wood': 9, 'forest': 9, 'scrub': 9, 'grassland': 2, 'heath': 2, 'nature_reserve': 9, 'railway': 5}
def ground_code(t):
    if t.get('natural') == 'water' or t.get('waterway') in ('riverbank', 'dock', 'canal') or t.get('landuse') in ('basin', 'reservoir'):
        return 1
    if t.get('man_made') == 'bridge':
        return 8
    for k in ('leisure', 'landuse', 'natural'):
        if t.get(k) in GREENS:
            return GREENS[t[k]]
    if t.get('amenity') == 'parking':
        return 7
    if t.get('highway') in ('pedestrian', 'footway') or t.get('place') == 'square':
        return 6
    return None

ground = defaultdict(list)
feat_tiles = []
def add_feature(blob, geom_bounds):
    bx0, bz0, bx1, bz1 = geom_bounds
    i0, j0 = tile_of(bx0, bz0); i1, j1 = tile_of(bx1, bz1)
    for j in range(j0, j1 + 1):
        for i in range(i0, i1 + 1):
            ground[(i, j)].append(blob)

def ring_bytes(coords):
    return struct.pack('<H', len(coords)) + b''.join(struct.pack('<hh', int(round(x / Q)), int(round(z / Q))) for x, z in coords)

limit = EDGE
# the one edge where the city stops (beyond it: plain ground)
MAPBOX = box(GX0 + 1, GZ0 + 1, GX0 + TX * TILE - 1, GZ0 + TZ * TILE - 1)
EDGEPOLY = EDGE_AREA.intersection(MAPBOX)
greens = []                     # for extra trees in parks and woods
waters = []                     # for the 3D bridges
nground = 0
for kind, oid, fw, t, rings in data['areas']:
    if kind != 'g':
        continue
    code = ground_code(t)
    if code is None:
        continue
    pieces = []
    for p in polys(rings):
        c = p.representative_point()
        if not EDGEPOLY.intersects(p):
            continue
        p = p.simplify(0.8 * S, preserve_topology=True)
        if not EDGEPOLY.contains(p):
            p = p.intersection(EDGEPOLY)
        pieces += [g for g in getattr(p, 'geoms', [p]) if isinstance(g, Polygon)]
    for p in pieces:
        if p.is_empty or p.area < 20 * S * S:
            continue
        rs = [list(p.exterior.coords)[:-1]] + [list(r.coords)[:-1] for r in p.interiors if len(r.coords) >= 4]
        blob = struct.pack('<BBBB', 0, code, 0, len(rs)) + b''.join(ring_bytes(r) for r in rs)
        add_feature(blob, p.bounds); nground += 1
        if code in (2, 9, 4):
            greens.append((code, p))
        if code == 1:
            waters.append(p)

WIDTH = {'motorway': 24, 'trunk': 20, 'primary': 17, 'secondary': 14, 'tertiary': 11, 'motorway_link': 8, 'trunk_link': 8,
         'primary_link': 8, 'secondary_link': 8, 'tertiary_link': 8, 'residential': 8, 'unclassified': 7, 'living_street': 6,
         'pedestrian': 8, 'service': 4.5, 'footway': 2.5, 'path': 2.5, 'cycleway': 2.5, 'track': 3}
for t, pts in data['lines']:
    if t.get('tunnel') in ('yes', 'building_passage', 'culvert') or t.get('covered') == 'yes':
        continue
    if (num(t.get('layer')) or 0) < 0 and t.get('bridge') != 'yes':
        continue
    hw, rw = t.get('highway'), t.get('railway')
    if rw:
        if rw == 'tram':
            continue
        code, w = 23, 5.0
    else:
        w = WIDTH.get(hw)
        if w is None:
            continue
        code = 22 if hw in ('pedestrian', 'footway', 'path', 'cycleway', 'track') else (20 if w >= 11 else 21)
    xy = [proj(*c) for c in pts]
    if all(outside_by(x, z) > limit for x, z in xy[:: max(1, len(xy) // 5)]):
        continue
    line = LineString(xy).simplify(0.5 * S)
    if not EDGEPOLY.contains(line):
        line = line.intersection(EDGEPOLY)
    for g in getattr(line, 'geoms', [line]):
        if not isinstance(g, LineString) or len(g.coords) < 2:
            continue
        blob = struct.pack('<BBBB', 1, code, min(255, int(round(w * S / Q))), 1) + ring_bytes(list(g.coords))
        add_feature(blob, g.bounds); nground += 1
print('ground features', nground)

# --- Bridges over water: drawn in 3D and solid (public/bridges.js builds them) ---
wtree = STRtree(waters)
bridges = []
for t, pts in data['lines']:
    if t.get('bridge') not in ('yes', 'viaduct') or not (t.get('highway') or t.get('railway')):
        continue
    hw, rw = t.get('highway'), t.get('railway')
    w = 8.0 if rw else WIDTH.get(hw)
    if w is None:
        continue
    xy = [proj(*c) for c in pts]
    line = LineString(xy)
    if line.length < 15 * S or outside_by(*xy[0]) > limit:
        continue
    wet = [waters[i] for i in wtree.query(line)]
    over = sum(line.intersection(p).length for p in wet if p.intersects(line))
    if over < 8 * S:
        continue
    line = line.simplify(0.5 * S)
    bridges.append({'name': t.get('name', ''), 'w': round(max(w, 6 if hw in ('footway', 'path', 'cycleway') else w) * S, 1),
                    'rail': bool(rw), 'foot': hw in ('footway', 'path', 'cycleway', 'pedestrian'),
                    'pts': [round(v, 1) for c in line.coords for v in c]})
json.dump(bridges, open(os.path.join(OUT, 'bridges.json'), 'w'))

# --- Boats moored along the Seine's quays (public/boats.js draws them): barges, tour boats, houseboats
BOAT = {0: (38.5, 5.1), 1: (50.0, 9.0), 2: (22.0, 4.6)}  # barge, tour boat, houseboat: length, beam (real m)
blines = [LineString([(b['pts'][i], b['pts'][i + 1]) for i in range(0, len(b['pts']), 2)]) for b in bridges]
btree = STRtree(blines)
boats, placed = [], []
# keep the low stretch of the Seine Islands course clear (under the Pont Marie and on to the Pont de Sully)
BOAT_CLEAR = [proj(2.35642, 48.85343), proj(2.35829, 48.85217), proj(2.35904, 48.85190), proj(2.35976, 48.85160)]
for p in waters:
    if p.area < 200000:
        continue
    inner = p.buffer(-0.6 * S)
    for ring in [p.exterior] + list(p.interiors):
        L = ring.length; d = 0.0
        while d < L:
            d += 62 * S
            h = hrand(round(d), round(L), 'boat')
            if h > 0.5:
                continue
            kind = 0 if h < 0.25 else (1 if h < 0.37 else 2)
            bl, bb = BOAT[kind]
            a0 = ring.interpolate(d); a1 = ring.interpolate(min(L, d + 2 * S))
            tx_, tz_ = a1.x - a0.x, a1.y - a0.y; tl = math.hypot(tx_, tz_) or 1; tx_, tz_ = tx_ / tl, tz_ / tl
            nx_, nz_ = -tz_, tx_
            if not p.contains(Point(a0.x + nx_ * 3 * S, a0.y + nz_ * 3 * S)):
                nx_, nz_ = -nx_, -nz_
            off = (bb / 2 + 0.8) * S
            cx_, cz_ = a0.x + nx_ * off, a0.y + nz_ * off
            hl, hw = bl / 2 * S, bb / 2 * S
            rect = Polygon([(cx_ + tx_ * u * hl + nx_ * v * hw, cz_ + tz_ * u * hl + nz_ * v * hw) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
            if not inner.contains(rect):
                continue
            if any(blines[i].distance(rect) < 14 * S for i in btree.query(rect.buffer(14 * S))):
                continue
            if any(q.distance(rect) < 2 * S for q in placed) or any(math.hypot(cx_ - qx, cz_ - qz) < 40 * S for qx, qz in BOAT_CLEAR):
                continue
            placed.append(rect)
            boats.append([round(cx_, 1), round(cz_, 1), round(math.atan2(tz_, tx_), 3), kind])
json.dump(boats, open(os.path.join(OUT, 'boats.json'), 'w'))
print('boats moored', len(boats))
print('bridges over water', len(bridges))
write_tiled(os.path.join(OUT, 'ground.bin'), b'PRG1', ground)

# --- Trees: the city's street trees, plus extra trees in parks and woods -----
trees = defaultdict(list)
occupied = set()
def add_tree(x, z, hgt, crown, seed):
    trees[tile_of(x, z)].append(struct.pack('<hhBB', int(round(x / Q)), int(round(z / Q)), int(min(255, hgt)), int(min(255, crown * 4))))
    occupied.add((int(x // (6 * S)), int(z // (6 * S))))
nt = 0
for lon, lat, th, tc in data['trees']:
    x, z = proj(lon, lat)
    if outside_by(x, z) > limit:
        continue
    th = num(th)
    if th is not None and th > 35:  # Paris trees stay under ~35 m: taller tags are terrace heights (Tribunal de Paris)
        th = None
    hgt = (th or (10 + hrand(lon, lat) * 10)) * S
    crown = (num(tc) or hgt / S * 0.45) * S / 2
    add_tree(x, z, hgt, min(crown, 12 * S), nt); nt += 1
rng = np.random.default_rng(7)
extra = 0
for code, p in greens:
    spacing = {9: 9.0, 2: 15.0, 4: 13.0}[code] * S
    count = int(p.area / (spacing * spacing))
    if count == 0:
        continue
    bx0, bz0, bx1, bz1 = p.bounds
    cand = np.column_stack([rng.uniform(bx0, bx1, count * 2), rng.uniform(bz0, bz1, count * 2)])
    ok = contains_xy(p, cand[:, 0], cand[:, 1])
    for x, z in cand[ok][:count]:
        if (int(x // (6 * S)), int(z // (6 * S))) in occupied or outside_by(x, z) > limit:
            continue
        if code == 2 and rng.random() < 0.55:      # lawns stay open in places
            continue
        hgt = (9 + rng.random() * 12) * S
        add_tree(x, z, hgt, hgt * 0.42 / 2, extra); extra += 1
print('trees', nt, 'street/park trees +', extra, 'extra')
write_tiled(os.path.join(OUT, 'trees.bin'), b'PRT1', trees)

# --- Meta ----------------------------------------------------------------------
def sp(lon, lat):
    x, z = proj(lon, lat); return [round(x, 1), round(z, 1)]
meta = {
    'scale': S, 'lon0': LON0, 'lat0': LAT0, 'q': Q, 'tile': TILE, 'tiles': [TX, TZ], 'origin': [GX0, GZ0],
    'centre': [round(CX, 1), round(CZ, 1)], 'periR': [round(r, 1) for r in rad], 'band': BAND,
    'ceiling': 820,
    'spawn': {'from': sp(2.3080, 48.8635), 'to': sp(2.3300, 48.8600), 'y': 140},
    'credit': '© OpenStreetMap contributors',
}
json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w'))
print('done')
