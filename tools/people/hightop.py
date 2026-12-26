"""python3 -I tools/hightop.py <base.json> <site/data>   models a pair of canvas high-top sneakers and fits them to the MakeHuman foot.
base.json: the body at rest, dumped from the page: { b: positions, mh: vertex map, I: triangles, j, w: skin }. Original work, CC0 like the rest."""
import base64, json, struct, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
base, OUT = sys.argv[1], sys.argv[2]
D = json.load(open(base)); B = np.array(D['b']).reshape(-1, 3); mh = np.array(D['mh']); I = mh[np.array(D['I']).reshape(-1, 3)]
J = np.zeros((len(B), 4), int); W = np.zeros((len(B), 4)); J[mh] = np.array(D['j']).reshape(-1, 4); W[mh] = np.array(D['w']).reshape(-1, 4) / 255

# stations from the toe, back over the instep and up the ankle: top (y, z), bottom (y, z), half width, centre
ST = np.array([[.036, .2195, .033, .2198, .0015, .173], [.044, .2120, .024, .2190, .0255, .1750], [.0525, .197, .024, .206, .0370, .180], [.0575, .172, .024, .176, .0445, .1865], [.0650, .142, .024, .142, .0465, .1890],
               [.0810, .112, .024, .104, .0455, .1905], [.1010, .089, .024, .062, .0405, .1895], [.1210, .0745, .024, .016, .0365, .1885], [.1360, .068, .022, -.0335, .0350, .1870], [.1500, .0645, .058, -.0390, .0335, .1860],
               [.1660, .062, .102, -.0355, .0335, .1845], [.1810, .0615, .142, -.0345, .0345, .1830], [.1930, .063, .172, -.0365, .0355, .1815]])
N = len(ST) - 1
def spline(x):                                                       # Catmull-Rom through the stations
    x = np.clip(x, 0, N - 1e-6); i = int(x); t = x - i; p = [ST[min(max(i + k, 0), N)] for k in (-1, 0, 1, 2)]
    return .5 * (2 * p[1] + (p[2] - p[0]) * t + (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3]) * t * t + (3 * p[1] - p[0] - 3 * p[2] + p[3]) * t ** 3)
def surf(s, q, side, off=0):
    """A place on the upper: s along the stations, q from the lacing (0) round to the sole or heel (1), side +1 outer, -1 inner."""
    a = spline(s); k = np.clip((s - 5.2) / 3.2, 0, 1); k = k * k * (3 - 2 * k)
    f = (1 - (1 - q) ** 2.6) ** .62; e = max(0, 1 - abs(2 * q - 1) ** 2.5) ** .42; w = a[4] * (f * (1 - k) + e * k) * (1 - .10 * (1 - k) * np.clip((q - .78) / .22, 0, 1))
    p = np.array([a[5] + side * w, a[0] + (a[2] - a[0]) * q, a[1] + (a[3] - a[1]) * q])
    if off:
        d = 1e-3; g = lambda s2, q2: surf(s2, min(max(q2, 0), 1), side)
        u = g(s + .02, q) - g(s - .02, q); v = g(s, q + d) - g(s, q - d); n = np.cross(v, u) * side; n /= np.linalg.norm(n) + 1e-12; p = p + n * off
    return p
V, UV, F = [], [], []
def grid(P, uv, close=False, flip=False):
    """P: rows of points. Adds the sheet of quads between them."""
    o = len(V); r, c = len(P), len(P[0]); V.extend(np.asarray(P, float).reshape(-1, 3)); UV.extend(np.asarray(uv, float).reshape(-1, 2))
    for i in range(r - 1):
        for j in range(c - (0 if close else 1)):
            a, b, d, e = o + i * c + j, o + i * c + (j + 1) % c, o + (i + 1) * c + j, o + (i + 1) * c + (j + 1) % c
            F.extend([(a, d, b), (b, d, e)] if not flip else [(a, b, d), (b, e, d)])
X0, X1 = .01, .70                                                    # the upper's share of the picture; inner side left, outer right
def uvU(s, q, side): return ((X0 + X1) / 2 + side * q * (X1 - X0) / 2, .02 + .96 * s / N)
qs = np.concatenate([-np.linspace(1, 0, 15) ** 1.0, np.linspace(0, 1, 15)[1:]]); ss = np.linspace(0, N, 40)
grid([[surf(s, abs(q), 1 if q >= 0 else -1) for q in qs] for s in ss], [[uvU(s, abs(q), 1 if q >= 0 else -1) for q in qs] for s in ss])
# the collar turns in, and a sock comes out of it
ring = [surf(N, abs(q), 1 if q >= 0 else -1) for q in qs]; mid = np.mean(ring, 0)
inn = [p + (mid - p) * .10 + np.array([0, .0015, 0]) for p in ring]; low = [p + (mid - p) * .13 - np.array([0, .03, 0]) for p in ring]
grid([ring, inn, low], [[uvU(N - .05, abs(q), 1 if q >= 0 else -1) for q in qs]] * 2 + [[(.965, .97)] * len(qs)])
rows = []
for y, rx, rz, cx, cz in [(.150, .0270, .0370, .1835, .0145), (.185, .0280, .0400, .1815, .0140), (.200, .0290, .0410, .1805, .0125), (.206, .0292, .0412, .1800, .0120), (.2075, .0260, .0380, .1800, .0120)]:
    rows.append([(cx + rx * np.sin(a), y, cz + rz * np.cos(a)) for a in np.linspace(0, 2 * np.pi, 19)])
grid(rows, [[(.74 + .10 * j / 18, .72 + .05 * i) for j in range(19)] for i in range(5)], flip=False)
# tongue: stands up behind the laces
grid([[surf(min(s, N), abs(q), np.sign(q) or 1, .0022) + np.array([0, max(0, s - N) * .0125, max(0, s - N) * .0020]) for q in np.linspace(-.17, .17, 9)] for s in np.linspace(4.4, N + 1.6, 16)],
     [[(.86 + .12 * j / 8, .05 + .5 * i / 15) for j in range(9)] for i in range(16)])
# rubber sole
OL = np.array([[-.0405, 0], [-.0390, .014], [-.034, .0235], [-.022, .0315], [-.004, .0360], [.03, .0378], [.065, .0398], [.10, .0452], [.135, .0508], [.165, .0508], [.190, .0455], [.208, .0365], [.221, .0245], [.2275, .0135], [.2300, 0]])
def outline(n=52):
    z = np.linspace(0, 1, n // 2 + 1); L = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(OL, axis=0).T))]); L /= L[-1]
    zz, ww = np.interp(z, L, OL[:, 0]), np.interp(z, L, OL[:, 1]); cx = np.interp(zz, [-.04, .03, .10, .15, .20, .23], [.1870, .1885, .1900, .1890, .1810, .1735])
    a = [(cx[i] + ww[i], zz[i]) for i in range(len(z))] + [(cx[i] - ww[i], zz[i]) for i in range(len(z) - 2, 0, -1)]; P = np.array(a)
    for _ in range(2): P = (np.roll(P, 1, 0) + 2 * P + np.roll(P, -1, 0)) / 4
    return P
P = outline(); c = P.mean(0); n = len(P); front = np.clip((P[:, 1] - .15) / .06, 0, 1)
def lay(y, k): Q = P + (c - P) / np.linalg.norm(P - c, axis=1)[:, None] * k; return np.column_stack([Q[:, 0], np.broadcast_to(y, n), Q[:, 1]])
top = .0285 + front * .0105; LV = [lay(.0008, .004), lay(.0035, .0008), lay(top * .5, 0), lay(top * .92, .0006), lay(top, .0028), lay(top - .001, .012)]
LV = [np.vstack([l, l[:1]]) for l in LV]
grid(LV, [[(.01 + .98 * j / n, 0) for j in range(n + 1)] for _ in LV]); k = (n + 1) * len(LV); vv = [.0, .12, .5, .92, 1, 1]
for r in range(len(LV)):
    for j in range(n + 1): UV[-k + r * (n + 1) + j] = (.72 + .27 * j / n, .60 + .08 * vv[r])
o = len(V); V.append(np.array([c[0], .0008, c[1]])); UV.append((.73, .602)); st = o - k; F.extend([(o, st + j, st + j + 1) for j in range(n)])
# toe cap: a rubber shell over the front
capq = np.linspace(-1, 1, 23)
def edge(q): return 2.75 - .75 * abs(q) ** 2.2
cap = [[surf(max(.0, edge(q) * t), abs(q) * .985, 1 if q >= 0 else -1, .0030 * (1 if t < .9 else .9 if t < 1 else .08) * (1 - .75 * abs(q) ** 5)) for q in capq] for t in [0, .12, .28, .46, .64, .82, .95, 1]]
grid(cap, [[(.73 + .10 * (j / 22), .90 + .06 * i / 7) for j in range(23)] for i in range(8)])
# laces and eyelets
def tube(path, r, uv, flat=.55, m=6):
    path = np.array(path); T = np.gradient(path, axis=0); T /= np.linalg.norm(T, axis=1)[:, None]; up = path - np.array([.187, .05, .03]); rows = []
    for p, t, u in zip(path, T, up):
        a = np.cross(t, u); a /= np.linalg.norm(a) + 1e-9; b = np.cross(a, t); rows.append([p + a * r * np.cos(h) + b * r * flat * np.sin(h) for h in np.linspace(0, 2 * np.pi, m + 1)])
    grid(rows, [[uv] * (m + 1)] * len(rows), flip=True)
EY = np.linspace(4.75, 11.45, 7); QE = .205; LACE, METAL = (.92, .85), (.92, .78)
over = lambda s, x, h: surf(min(s, N), abs(x) * QE, 1 if x >= 0 else -1, h)
for i, s in enumerate(EY):
    for side in (1, -1):
        pc = surf(s, QE, side, .0012); a = surf(s + .15, QE, side, .0012) - pc; b = surf(s, QE + .02, side, .0012) - pc; a /= np.linalg.norm(a); b -= a * (a @ b); b /= np.linalg.norm(b)
        nrm = np.cross(a, b) * (1 if (np.cross(a, b) @ (pc - np.array([.187, .05, .03]))) > 0 else -1)
        R = [[pc + (a * np.cos(h) + b * np.sin(h)) * r + nrm * z for h in np.linspace(0, 2 * np.pi, 9)] for r, z in ((.0036, 0), (.0030, .0011), (.0014, .0004))]; grid(R, [[METAL] * 9] * 3, flip=(np.cross(a, b) @ nrm) > 0)
    if i < 6:
        for d in (1, -1): tube([over(s + (EY[i + 1] - s) * (.5 + .5 * x * d), x, .0042 + (.0018 if d > 0 else 0) * (1 - abs(x)) + .001 * (1 - x * x)) for x in np.linspace(-1, 1, 7)], .0030, LACE)
tube([over(EY[0] - .05, x, .0040) for x in np.linspace(-1, 1, 7)], .0030, LACE)
K = over(EY[-1], 0, .0075); tube([K + np.array([x * .006, 0, 0]) for x in (-1, -.4, .4, 1)], .0042, LACE, .9)
for d in (1, -1):                                                    # the bow, hanging as bows do
    tube([K + np.array([d * x, y, z]) for x, y, z in [(0, 0, .001), (.012, .004, .004), (.026, 0, .003), (.034, -.012, -.002), (.030, -.022, -.004), (.018, -.016, .002), (.004, -.002, .003)]], .0026, LACE)
    tube([K + np.array([d * x, y, z]) for x, y, z in [(0, 0, .002), (.007, -.010, .005), (.013, -.024, .008), (.015, -.036, .012)]], .0025, LACE)

V = np.array(V); UV = np.array(UV); F = np.array(F)
# both feet, the right one mirrored (its picture too, so that the patch is on the inside of both)
n = len(V); V2 = V * [-1, 1, 1]; V = np.vstack([V, V2]); UV = np.vstack([UV, UV]); F = np.vstack([F, F[:, ::-1] + n])
# hold on to the nearest triangle of the body, and bend with it
C = B[I]; cen = C.mean(1); near = (cen[:, 1] < .30); I2 = I[near]; C = C[near]; cen = cen[near]
def bary(p, a, b, c):
    v0, v1, v2 = b - a, c - a, p - a; d00, d01, d11, d20, d21 = (v0 * v0).sum(-1), (v0 * v1).sum(-1), (v1 * v1).sum(-1), (v2 * v0).sum(-1), (v2 * v1).sum(-1); q = d00 * d11 - d01 * d01 + 1e-18
    v = (d11 * d20 - d01 * d21) / q; w = (d00 * d21 - d01 * d20) / q; r = np.clip(np.stack([1 - v - w, v, w], -1), 0, 1); return r / r.sum(-1, keepdims=True)
REF, RW, JJ, WW = [], [], [], []
for p in V:
    side = (cen[:, 0] > 0) == (p[0] > 0); cand = np.argsort(((cen - p) ** 2).sum(1) + (~side) * 9)[:24]; r = bary(p, C[cand, 0], C[cand, 1], C[cand, 2]); q = (C[cand] * r[..., None]).sum(1); k = ((q - p) ** 2).sum(1).argmin()
    REF.append(I2[cand[k]]); RW.append(r[k]); acc = {}
    for v, w in zip(I2[cand[k]], r[k]):
        for j, x in zip(J[v], W[v]): acc[j] = acc.get(j, 0) + w * x
    top4 = sorted(acc.items(), key=lambda t: -t[1])[:4] + [(0, 0)] * 4; JJ.append([t[0] for t in top4[:4]]); w4 = np.array([t[1] for t in top4[:4]]); WW.append(w4 / w4.sum())
REF, RW = np.array(REF), np.array(RW); OFF = V - (B[REF] * RW[..., None]).sum(1)
arrs = [('POSITION', V, 'f4', 'VEC3', 5126), ('TEXCOORD_0', UV, 'f4', 'VEC2', 5126), ('_REFS', REF, 'u2', 'VEC3', 5123), ('_REFW', RW, 'f4', 'VEC3', 5126), ('_OFFS', OFF, 'f4', 'VEC3', 5126), ('_JOINTS', JJ, 'u1', 'VEC4', 5121), ('_WEIGHTS', WW, 'f4', 'VEC4', 5126)]
bin_, views, accs, at = b'', [], [], {}
def put(a, ty, kind, code):
    global bin_
    d = np.ascontiguousarray(np.array(a), dtype=ty).tobytes(); bin_ += b'\0' * (-len(bin_) % 4); views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(d)}); bin_ += d; accs.append({'bufferView': len(views) - 1, 'componentType': code, 'count': len(a), 'type': kind}); return len(accs) - 1
for name, a, ty, kind, code in arrs: at[name] = put(a, ty, kind, code)
idx = put(F.reshape(-1), 'u2', 'SCALAR', 5123); bin_ += b'\0' * (-len(bin_) % 4)
js = json.dumps({'asset': {'version': '2.0', 'generator': 'hightop.py'}, 'buffers': [{'byteLength': len(bin_)}], 'bufferViews': views, 'accessors': accs, 'meshes': [{'primitives': [{'attributes': at, 'indices': idx}]}]}).encode(); js += b' ' * (-len(js) % 4)
glb = struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(bin_)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bin_), 0x004E4942) + bin_
json.dump({'encoding': 'base64', 'data': base64.b64encode(glb).decode()}, open(OUT + '/proxies/clothes-shoes07.json', 'w'))

# ---- the picture: canvas, stitching, a patch, rubber -------------------------------------------
Z = 1024; rng = np.random.default_rng(3); yy, xx = np.mgrid[0:Z, 0:Z]
weave = 150 + 12 * np.sin(xx * np.pi / 2) * np.where((yy // 2) % 2, 1, -1) + 8 * np.sin(yy * np.pi / 2) + rng.normal(0, 7, (Z, Z)); big = np.array(Image.fromarray(rng.integers(0, 255, (20, 20), 'uint8').astype('uint8')).resize((Z, Z), 3)).astype(float); weave += (big - 128) * .10
col = np.repeat(weave[..., None], 3, 2); im = Image.fromarray(col.clip(0, 255).astype('uint8')); dr = ImageDraw.Draw(im); mk = Image.new('L', (Z, Z), 255); dm = ImageDraw.Draw(mk)
px = lambda s, q, side: tuple(v * Z for v in uvU(s, q, side))
def stitch(pts, gap=0):                                                # a dashed line of pale thread, and the shade of the seam beside it
    pts = np.array(pts); dr.line([tuple(p) for p in pts], fill=(92, 92, 92), width=5); L = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]); at_ = lambda d: (np.interp(d, L, pts[:, 0]), np.interp(d, L, pts[:, 1])); x = 0
    while x < L[-1] - 5: a, b = at_(x), at_(x + 5); [q.line([a, b], fill=f, width=2) for q, f in ((dr, (222, 218, 206)), (dm, 0))]; x += 9
for side in (1, -1):
    for q in (.115, .30, .325): stitch([px(s, q, side) for s in np.linspace(4.35, N - .1, 40)])
    dr.line([px(s, .10, side) for s in np.linspace(4.4, N, 30)], fill=(48, 48, 48), width=6)
    for q in (.93,): stitch([px(s, q, side) for s in np.linspace(7.9, N - .1, 30)])
    for ds in (0, .13): stitch([px(4.35 + ds + 3.4 * max(0, (q - .3)) ** 1.35, q, side) for q in np.linspace(.115, .97, 30)])
    for ds in (.12, .26): stitch([px(N - ds, q, side) for q in np.linspace(.12, .99, 30)])
# the patch, on the inside of the ankle
cx, cy = px(9.55, .56, -1); a = 0; rx, ry = 46, 43
def ell(r, f, m=None): dr.ellipse([cx - rx * r, cy - ry * r, cx + rx * r, cy + ry * r], fill=f); dm.ellipse([cx - rx * r, cy - ry * r, cx + rx * r, cy + ry * r], fill=0)
ell(1, (225, 221, 209)); ell(.93, (40, 40, 46)); ell(.87, (225, 221, 209)); dr.ellipse([cx - 25, cy - 24, cx + 23, cy + 24], fill=(150, 34, 40)); dr.ellipse([cx - 10, cy - 24, cx + 32, cy + 17], fill=(225, 221, 209))
def solid(box, c, noise=3):
    x0, y0, x1, y1 = [int(v * Z) for v in box]; a = np.clip(np.array(c) + rng.normal(0, noise, (y1 - y0, x1 - x0, 1)), 0, 255).astype('uint8'); im.paste(Image.fromarray(np.broadcast_to(a, (y1 - y0, x1 - x0, 3)).copy()), (x0, y0)); dm.rectangle([x0, y0, x1, y1], fill=0)
solid((.71, .58, 1, .70), (218, 213, 200)); x = lambda v: int((.60 + .08 * v) * Z); dr.rectangle([int(.71 * Z), x(.72), Z, x(.80)], fill=(30, 30, 34)); dr.rectangle([int(.71 * Z), x(.22), Z, x(.26)], fill=(176, 170, 156)); dr.rectangle([int(.71 * Z), int(.58 * Z), Z, x(.04)], fill=(128, 92, 62))
solid((.71, .71, .86, .885), (212, 210, 204), 5); [dr.line([(i, .71 * Z), (i, .885 * Z)], fill=(190, 188, 182), width=1) for i in range(int(.71 * Z), int(.86 * Z), 4)]
solid((.71, .89, .85, .975), (222, 217, 204)); solid((.88, .81, .955, .89), (232, 229, 219), 6); solid((.88, .74, .955, .81), (168, 170, 172)); solid((.955, .94, .999, .999), (34, 34, 36))
dr.rectangle([.855 * Z, .03 * Z, .99 * Z, .56 * Z], outline=(90, 90, 90), width=5)
im = im.filter(ImageFilter.GaussianBlur(.5)); im.save(OUT + '/textures/clothes-shoes07.webp', quality=88)
m = Image.merge('RGB', (mk, Image.new('L', (Z, Z)), Image.new('L', (Z, Z)))).resize((512, 512), 3); m.save(OUT + '/masks/shoes07.webp', quality=92)
man = json.load(open(OUT + '/manifest.json')); old = next(p for p in man['proxies'] if p['id'] == 'shoes05'); lum = float((((np.array(im)[: int(.9 * Z), : int(.7 * Z)] / 255.) ** 2.2) @ [.2126, .7152, .0722]).mean())
new = {**old, 'id': 'shoes07', 'file': 'proxies/clothes-shoes07.json', 'triangles': len(F), 'texture': 'textures/clothes-shoes07.webp', 'roughness': .8, 'regionMask': 'masks/shoes07.webp', 'regionLum': [round(lum, 4), 1], 'rings': [[[f * (len(V) // 2) + r * 29 + i for i in range(29)] for r in (29, 32, 35, 39)] for f in (0, 1)]}  # rings: up the ankle, for trousers to be drawn in by
man['proxies'] = [p for p in man['proxies'] if p['id'] != 'shoes07'] + [new]; json.dump(man, open(OUT + '/manifest.json', 'w'), separators=(',', ':'))
print(len(V), 'vertices', len(F), 'triangles', 'lum', round(lum, 3))
