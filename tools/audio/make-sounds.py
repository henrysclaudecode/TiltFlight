# Builds public/audio/: seamless loops from CC0 recordings (Freesound previews) and the
# café music (a musette waltz composed and rendered here, so it loops exactly).
# Needs ffmpeg and numpy.  python3 tools/audio/make-sounds.py
import os, subprocess, urllib.request
import numpy as np
from scipy.signal import lfilter, butter

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'audio')
CACHE = os.path.join(HERE, 'cache')
os.makedirs(OUT, exist_ok=True); os.makedirs(CACHE, exist_ok=True)

# (file, Freesound preview, author, title) - all Creative Commons 0
SOURCES = {
    'prop': ('440163_8708205', 'Mozfoo', 'Prop Plane'),
    'jet': ('437888_2524442', 'craigsmith', 'G08-25_4-E Jet Constant Noise'),
    'roar': ('146770_71257', 'qubodup', 'Rocket Boost Engine Loop'),
    'crash': ('237375_1502374', 'squareal', 'Car Crash'),
    'city': ('512142_2286319', 'lupalenzuela', 'Paris_traffic'),
}

def fetch(key):
    f = SOURCES[key][0]; path = os.path.join(CACHE, f + '.mp3')
    if not os.path.exists(path):
        url = f'https://cdn.freesound.org/previews/{f[:3]}/{f}-hq.mp3'
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        open(path, 'wb').write(urllib.request.urlopen(req, timeout=60).read())
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()

def save(name, x, q=5):
    x = np.asarray(x, dtype=np.float32)
    ch = 1 if x.ndim == 1 else x.shape[1]
    path = os.path.join(OUT, name + '.ogg')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-i', '-',
                    '-c:a', 'libvorbis', '-q:a', str(q), path], input=x.tobytes(), check=True)
    print(name, f'{len(x) / SR:.2f}s', os.path.getsize(path) // 1024, 'KB')

def loop(x, start, length, fade):
    # take [start, start+length+fade) and crossfade the tail into the head (equal power)
    a = int(start * SR); n = int(length * SR); f = int(fade * SR)
    seg = x[a:a + n + f].astype(np.float64)
    t = np.linspace(0, np.pi / 2, f)
    head = seg[:f] * np.sin(t) + seg[n:n + f] * np.cos(t)
    out = np.concatenate([head, seg[f:n]])
    return out / (np.max(np.abs(out)) + 1e-9) * 0.9

def norm(x, peak=0.9): return x / (np.max(np.abs(x)) + 1e-9) * peak

# --- recordings --------------------------------------------------------------
prop = fetch('prop')
# the steadiest stretch (least change in loudness)
w = SR // 2; rms = np.sqrt(np.convolve(prop ** 2, np.ones(w) / w, 'valid'))[::w]
L = 16; best = min(range(4, len(rms) - L - 4), key=lambda i: np.std(rms[i:i + L]) / np.mean(rms[i:i + L]))
save('prop', loop(prop, best * 0.5, 7.0, 0.8))
save('jet', loop(fetch('jet'), 8.0, 6.0, 0.8))
save('roar', loop(fetch('roar'), 0.3, 3.6, 0.6))
c = fetch('crash'); i0 = int(np.argmax(np.abs(c) > 0.05)); c = c[max(0, i0 - 200):]; c = c[:int(3.8 * SR)]
c[-int(0.6 * SR):] *= np.linspace(1, 0, int(0.6 * SR)); save('crash', norm(c))
save('city', loop(fetch('city'), 2.0, 44.0, 2.5), q=3)

# --- music: a musette waltz (accordion with three reeds, guitar, double bass) -------
BPM = 168; BEAT = 60 / BPM; BAR = 3 * BEAT
NOTE = {'c': 0, 'c#': 1, 'db': 1, 'd': 2, 'd#': 3, 'eb': 3, 'e': 4, 'f': 5, 'f#': 6, 'g': 7, 'g#': 8, 'ab': 8, 'a': 9, 'a#': 10, 'bb': 10, 'b': 11}
def midi(n):
    name = n[:-1]; octv = int(n[-1]); return 12 * (octv + 1) + NOTE[name]
def hz(m): return 440 * 2 ** ((m - 69) / 12)
CH = {'Am': ['a', 'c', 'e'], 'E7': ['e', 'g#', 'b', 'd'], 'A7': ['a', 'c#', 'e', 'g'], 'Dm': ['d', 'f', 'a'],
      'C': ['c', 'e', 'g'], 'G7': ['g', 'b', 'd', 'f'], 'C7': ['c', 'e', 'g', 'bb'], 'F': ['f', 'a', 'c']}
SONG = [  # chord, melody (note:beats, r = rest)
    ('Am', 'e5:1 a5:1 c6:1'), ('Am', 'b5:1 a5:1 e5:1'), ('E7', 'g#5:1 b5:1 d6:1'), ('E7', 'c6:1 b5:1 g#5:1'),
    ('E7', 'b5:.5 c6:.5 b5:.5 a5:.5 g#5:1'), ('E7', 'e5:3'), ('Am', 'e5:1 a5:1 c6:1'), ('Am', 'e6:2 d6:1'),
    ('Am', 'c6:.5 d6:.5 c6:.5 b5:.5 a5:1'), ('A7', 'g5:1 a5:1 c#6:1'), ('Dm', 'd6:2 f6:1'), ('Dm', 'e6:.5 d6:.5 c6:.5 b5:.5 a5:1'),
    ('Am', 'c6:1 a5:1 e5:1'), ('E7', 'd6:1 b5:1 g#5:1'), ('Am', 'a5:3'), ('Am', 'a5:1 r:1 e5:1'),
    ('C', 'e5:1 g5:1 c6:1'), ('C', 'e6:2 d6:1'), ('G7', 'd6:1 b5:1 g5:1'), ('G7', 'f6:2 e6:1'),
    ('G7', 'd6:.5 e6:.5 d6:.5 c6:.5 b5:1'), ('G7', 'g5:3'), ('C', 'e5:1 g5:1 c6:1'), ('C', 'g6:2 e6:1'),
    ('C', 'e6:.5 f6:.5 e6:.5 d6:.5 c6:1'), ('C7', 'bb5:1 c6:1 e6:1'), ('F', 'f6:2 c6:1'), ('Dm', 'd6:1 f6:1 a5:1'),
    ('C', 'g5:1 c6:1 e6:1'), ('G7', 'd6:1 f6:1 b5:1'), ('C', 'c6:3'), ('E7', 'b5:1 g#5:1 e5:1'),
]
N = len(SONG) * BAR; total = int(N * SR)
rng = np.random.default_rng(3)
mixL = np.zeros(total * 2); mixR = np.zeros(total * 2)  # two passes: the second is the steady loop

def add(buf, x, t, gain):
    i = int(t * SR) % total
    for k in range(2):  # place in both passes, wrapping round the end
        j = i + k * total; e = min(len(buf), j + len(x)); buf[j:e] += x[:e - j] * gain
        if j + len(x) > len(buf):
            rest = x[len(buf) - j:]; buf[:len(rest)] += rest * gain

def accordion(f, dur):
    n = int((dur + 0.08) * SR); t = np.arange(n) / SR
    s = np.zeros(n)
    for det, g in ((0, 1.0), (14, 0.8), (-12, 0.8)):  # musette: three reeds, the outer two tuned apart
        ff = f * 2 ** (det / 1200)
        ph = 2 * np.pi * ff * t + rng.uniform(0, 6)
        s += g * (np.sin(ph) + 0.5 * np.sin(2 * ph) + 0.33 * np.sin(3 * ph) + 0.22 * np.sin(4 * ph) + 0.12 * np.sin(5 * ph) + 0.07 * np.sin(6 * ph))
    env = np.minimum(1, t / 0.025) * np.clip((dur + 0.08 - t) / 0.08, 0, 1) * (1 + 0.04 * np.sin(2 * np.pi * 5.5 * t))
    return s * env

def pluck(f, dur, damp=0.996, bright=0.5):
    # Karplus-Strong string
    n = int(dur * SR); p = max(2, int(SR / f))
    k = 3 if bright > 0.5 else 6  # a soft pick: low-passed noise, no click
    buf = np.convolve(rng.uniform(-1, 1, p + 2 * k), np.ones(k) / k, 'same')[k:k + p]; buf /= np.max(np.abs(buf)) + 1e-9
    out = np.zeros(n)
    for i in range(n):
        out[i] = buf[i % p]
        buf[i % p] = damp * (bright * buf[i % p] + (1 - bright) * buf[(i + 1) % p])
    out *= np.clip((dur - np.arange(n) / SR) / 0.05, 0, 1)
    return out

t0 = 0.0
for bar, (ch, mel) in enumerate(SONG):
    tones = CH[ch]
    # bass on beat 1 (root, the fifth every other bar), guitar chops on 2 and 3
    root = midi(tones[0] + '2'); 
    if root > midi('e2'): root -= 12
    bn = root if bar % 2 == 0 else root + 7
    b = pluck(hz(bn), BEAT * 0.95, 0.997, 0.55); add(mixL, b, t0, 0.55); add(mixR, b, t0, 0.55)
    for beat in (1, 2):
        for k, nm in enumerate(tones[:4]):
            m = midi(nm + '4'); m = m - 12 if m > midi('g4') else m
            g = pluck(hz(m), BEAT * 0.55, 0.985, 0.5)
            add(mixL, g, t0 + beat * BEAT + k * 0.008, 0.12); add(mixR, g, t0 + beat * BEAT + k * 0.008, 0.06)
    tt = t0
    for tok in mel.split():
        nm, d = tok.split(':'); d = float(d) * BEAT
        if nm != 'r':
            a = accordion(hz(midi(nm) - 12), d * 0.92)
            add(mixL, a, tt, 0.07); add(mixR, a, tt, 0.11)
        tt += d
    t0 += BAR

# a little room: feedback combs + allpass per side (Schroeder), over both passes
def reverb(x, delays):
    y = np.zeros_like(x)
    for d, g in delays:
        dd = int(d * SR); a = np.zeros(dd + 1); a[0] = 1; a[dd] = -g
        y += lfilter([1.0], a, x)
    return y / len(delays)
L2 = mixL + 0.22 * reverb(mixL, [(0.0297, 0.72), (0.0371, 0.7), (0.0411, 0.68), (0.0437, 0.66)])
R2 = mixR + 0.22 * reverb(mixR, [(0.0311, 0.72), (0.0359, 0.7), (0.0423, 0.68), (0.0449, 0.66)])
song = np.stack([L2[total:], R2[total:]], axis=1)
bl, al = butter(2, 6500 / (SR / 2))
song = lfilter(bl, al, song, axis=0)  # a gentle top end, like a room
song = song / (np.max(np.abs(song)) + 1e-9) * 0.85
save('music', song, q=5)
with open(os.path.join(OUT, 'CREDITS.txt'), 'w') as f:
    f.write('Sounds (all Creative Commons 0, from freesound.org):\n')
    for k, (fid, who, title) in SOURCES.items(): f.write(f'  {k}.ogg  "{title}" by {who}  https://freesound.org/s/{fid.split("_")[0]}/\n')
    f.write('music.ogg: musette waltz composed and rendered by tools/audio/make-sounds.py\n')
