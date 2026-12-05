# Step 1 of the Paris bake: read an OpenStreetMap extract (.osm.pbf) and keep
# what the game needs inside a box around the Boulevard Peripherique.
# Usage: python3 tools/paris/extract.py <Paris.osm.pbf> <out.pickle>
# (the extract used: https://download.bbbike.org/osm/bbbike/Paris/Paris.osm.pbf)
import sys, pickle, osmium

W, S, E, N = 2.215, 48.808, 2.480, 48.910
KEEP = {'building', 'building:part', 'height', 'min_height', 'building:levels', 'building:min_level', 'roof:levels',
        'roof:shape', 'roof:height', 'roof:colour', 'roof:material', 'building:colour', 'building:material', 'colour',
        'amenity', 'name', 'man_made', 'location', 'layer', 'natural', 'waterway', 'water', 'landuse', 'leisure',
        'highway', 'place', 'area', 'tunnel', 'covered', 'bridge', 'railway', 'service', 'historic', 'tourism', 'height'}
GROUND = {
    'natural': {'water', 'wood', 'scrub', 'grassland', 'heath'},
    'waterway': {'riverbank', 'dock', 'canal'},
    'landuse': {'grass', 'forest', 'cemetery', 'railway', 'recreation_ground', 'meadow', 'village_green', 'basin', 'reservoir', 'flowerbed', 'allotments'},
    'leisure': {'park', 'garden', 'pitch', 'golf_course', 'playground', 'track', 'common', 'nature_reserve', 'dog_park'},
    'highway': {'pedestrian', 'footway'},
    'place': {'square'},
    'amenity': {'parking'},
    'man_made': {'bridge'},
}
ROADS = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link',
         'tertiary_link', 'residential', 'unclassified', 'living_street', 'pedestrian', 'service', 'footway', 'path', 'cycleway', 'track'}
RAIL = {'rail', 'light_rail', 'subway', 'narrow_gauge', 'tram'}

def inbox(lon, lat):
    return W <= lon <= E and S <= lat <= N

def tags(o):
    return {t.k: t.v for t in o.tags if t.k in KEEP}

class H(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.areas, self.lines, self.trees, self.peri = [], [], [], []

    def node(self, n):
        if n.tags.get('natural') == 'tree' and n.location.valid() and inbox(n.location.lon, n.location.lat):
            self.trees.append((n.location.lon, n.location.lat, n.tags.get('height'), n.tags.get('diameter_crown')))

    def way(self, w):
        t = w.tags
        hw, rw = t.get('highway'), t.get('railway')
        if hw is None and rw is None:
            return
        name = t.get('name', '')
        try:
            pts = [(n.lon, n.lat) for n in w.nodes]
        except osmium.InvalidLocationError:
            return
        if not pts or not any(inbox(*p) for p in pts):
            return
        if t.get('area') == 'yes':
            return
        if (hw in ROADS or rw in RAIL):
            self.lines.append((tags(w), pts))

    def area(self, a):
        t = a.tags
        kind = None
        if 'building' in t and t.get('building') != 'no':
            kind = 'b'
        elif 'building:part' in t and t.get('building:part') != 'no':
            kind = 'p'
        else:
            for k, vals in GROUND.items():
                if t.get(k) in vals:
                    kind = 'g'
                    break
            if kind == 'g' and t.get('highway') and t.get('area') != 'yes' and a.from_way():
                kind = None
        if kind is None:
            return
        try:
            rings = []
            for outer in a.outer_rings():
                o = [(n.lon, n.lat) for n in outer]
                inner = [[(n.lon, n.lat) for n in ir] for ir in a.inner_rings(outer)]
                rings.append((o, inner))
        except osmium.InvalidLocationError:
            return
        if not rings or not any(inbox(*p) for p in rings[0][0]):
            return
        self.areas.append((kind, a.orig_id(), a.from_way(), tags(a), rings))

h = H()
h.apply_file(sys.argv[1], locations=True, idx='flex_mem')
print('areas', len(h.areas), 'lines', len(h.lines), 'trees', len(h.trees), 'peri ways', len(h.peri))
from collections import Counter
print(Counter(k for k, *_ in h.areas))
with open(sys.argv[2], 'wb') as f:
    pickle.dump({'areas': h.areas, 'lines': h.lines, 'trees': h.trees, 'peri': h.peri}, f)
