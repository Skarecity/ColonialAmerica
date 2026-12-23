"""The Barbados sugar works about 1680: builds the model from curation/scenes/barbados_sugar_works.json.

Run with a Python that has the bpy module (Blender 5):
    python blender/scenes/barbados_sugar_works.py build     geometry and paint, writes the .blend
    python blender/scenes/barbados_sugar_works.py bake      works out the light, writes it into the .blend
    python blender/scenes/barbados_sugar_works.py glb       writes atlas/public/scenes/barbados_sugar_works.glb
    python blender/scenes/barbados_sugar_works.py poster    writes atlas/public/scenes/barbados_sugar_works.webp
    python blender/scenes/barbados_sugar_works.py look DIR  test pictures from several sides, into DIR
Every step begins from the file the step before it wrote. The same script always makes the same scene.

Units are metres. x runs east, y north, z up; the slab is centred on 0, 0. Every mesh is named after an `object`
of the sheet; a second thing of the same kind ends in _2, _3 and so on and shares the mesh of the first.
There are two kinds of surface: "painted" (one colour at each corner) and "printed" (a place in a picture).
"""
import json
import math
import struct
import sys
import zlib
from io import BytesIO
from pathlib import Path

import bpy
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SHEET = ROOT / "curation/scenes/barbados_sugar_works.json"
BLEND = ROOT / "blender/scenes/barbados_sugar_works.blend"
OUT = ROOT / "atlas/public/scenes"
THREADS = 3

W, D = 260.0, 200.0          # the slab, east to west and north to south
FLOOR = -9.0                 # the underside of the slab
SUN = (-0.80, -0.34, 0.50)   # where the lamp stands: low, to the left, a little towards the viewer


# ---------------------------------------------------------------- small helpers

def seed(name):
    return np.random.default_rng(zlib.crc32(name.encode()))


def lin(c):
    """A colour written #rrggbb, or 0 to 1 screen values, as linear light."""
    if isinstance(c, str):
        c = [int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def screen(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    """From colour a to colour b; t is one number, or one for each point of a picture."""
    t = np.asarray(t, float)
    if t.ndim:
        t = t[..., None]
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def noise(x, y, size, r, octaves=3):
    """Soft noise, about -1 to 1, with lumps `size` across."""
    out = np.zeros(np.broadcast(x, y).shape)
    amp = 1.0
    for _ in range(octaves):
        g = r.uniform(-1, 1, (64, 64))
        u, v = np.asarray(x) / size + r.uniform(0, 64), np.asarray(y) / size + r.uniform(0, 64)
        i, j = np.floor(u).astype(int), np.floor(v).astype(int)
        fu, fv = u - i, v - j
        fu, fv = fu * fu * (3 - 2 * fu), fv * fv * (3 - 2 * fv)
        a, b = g[i % 64, j % 64], g[(i + 1) % 64, j % 64]
        c, d = g[i % 64, (j + 1) % 64], g[(i + 1) % 64, (j + 1) % 64]
        out += amp * ((a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv)
        amp *= 0.5
        size *= 0.5
    return out


def unit(v):
    v = np.asarray(v, float)
    return v / (np.linalg.norm(v) or 1)


def place(x=0, y=0, z=0, turn=0, scale=1.0):
    """A matrix: size, then a turn about the upright in degrees, then a move."""
    a = math.radians(turn)
    m = np.eye(4)
    m[:3, :3] = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]]) * scale
    m[:3, 3] = (x, y, z)
    return m


def along(a, b, up=(0, 0, 1)):
    """Two directions square to the line from a to b."""
    d = unit(np.subtract(b, a))
    up = np.asarray(up, float)
    if abs(d @ unit(up)) > 0.97:
        up = np.array([1.0, 0, 0])
    side = unit(np.cross(d, up))
    return d, side, np.cross(side, d)


# ---------------------------------------------------------------- shapes

class Paint:
    """Faces with a colour at each corner."""

    def __init__(self, rng=None):
        self.v, self.f, self.c, self.soft, self.leaf = [], [], [], [], []
        self.r = rng

    def tone(self, c, by=0.08):
        """The colour, a little lighter or darker each time, as no two boards are alike."""
        c = lin(c) if isinstance(c, str) else np.asarray(c, float)
        k = 1 + self.r.uniform(-by, by)
        return c * k * (1 + self.r.uniform(-by, by, 3) * 0.25)

    def add(self, pts, faces, cols, soft=False, leaf=False):
        n = len(self.v)
        self.v.extend(np.asarray(p, float) for p in pts)
        one = isinstance(cols, np.ndarray) and cols.ndim == 1
        for i, f in enumerate(faces):
            c = cols if one else cols[i]
            self.f.append([n + j for j in f])
            self.c.append(np.broadcast_to(np.asarray(c, float), (len(f), 3)))
            self.soft.append(soft)
            self.leaf.append(leaf)

    def put(self, other, m=None):
        n = len(self.v)
        m = np.eye(4) if m is None else m
        self.v.extend(m[:3, :3] @ p + m[:3, 3] for p in other.v)
        flip = np.linalg.det(m[:3, :3]) < 0
        for f, c in zip(other.f, other.c):
            f = [n + j for j in f]
            self.f.append(f[::-1] if flip else f)
            self.c.append(c[::-1] if flip else c)
        self.soft += other.soft
        self.leaf += other.leaf

    def beam(self, a, b, w, h, c, up=(0, 0, 1), by=0.10, ends=True):
        """A squared timber from a to b, w wide and h deep."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        _, s, u = along(a, b, up)
        s, u = s * w / 2, u * h / 2
        p = [a - s - u, a + s - u, a + s + u, a - s + u, b - s - u, b + s - u, b + s + u, b - s + u]
        f = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        if ends:
            f += [(3, 2, 1, 0), (4, 5, 6, 7)]
        self.add(p, f, self.tone(c, by))

    def box(self, lo, hi, c, by=0.06, skip=()):
        (x0, y0, z0), (x1, y1, z1) = lo, hi
        p = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        f = {"s": (0, 1, 5, 4), "e": (1, 2, 6, 5), "n": (2, 3, 7, 6), "w": (3, 0, 4, 7), "t": (4, 5, 6, 7), "b": (3, 2, 1, 0)}
        self.add(p, [q for k, q in f.items() if k not in skip], self.tone(c, by))

    def tube(self, path, radii, n, c, caps=(True, True), by=0.05, soft=True, flat=1.0):
        """A round body along a path; radii one for each point. c is one colour, or one for each point."""
        path = [np.asarray(p, float) for p in path]
        k = len(path)
        cols = [self.tone(c, by)] * k if isinstance(c, (str, np.ndarray)) else [self.tone(x, by) for x in c]
        pts = []
        side = None
        for i, p in enumerate(path):
            d = path[min(i + 1, k - 1)] - path[max(i - 1, 0)]
            if side is None:
                _, side, _ = along(p, p + d)
            side = unit(side - unit(d) * (side @ unit(d)))
            up = np.cross(side, unit(d))
            for j in range(n):
                t = 2 * math.pi * j / n
                pts.append(p + (side * math.cos(t) + up * math.sin(t) * flat) * radii[i])
        faces, fc = [], []
        for i in range(k - 1):
            for j in range(n):
                q = (i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j)
                faces.append(q[::-1])
                fc.append([cols[i + 1], cols[i + 1], cols[i], cols[i]])
        self.add(pts, faces, fc, soft=soft)
        if caps[0]:
            self.add(pts[:n], [tuple(range(n))], cols[0])
        if caps[1]:
            self.add(pts[-n:], [tuple(range(n))[::-1]], cols[-1])

    def lathe(self, prof, n, at, c, soft=True, inner=False, by=0.03):
        """A turned shape about an upright line; prof is a list of (radius, height)."""
        at = np.asarray(at, float)
        c = [self.tone(c, by)] * len(prof) if isinstance(c, str) else [lin(x) if isinstance(x, str) else x for x in c]
        pts = [at + (r * math.cos(2 * math.pi * j / n), r * math.sin(2 * math.pi * j / n), z) for r, z in prof for j in range(n)]
        faces, fc = [], []
        for i in range(len(prof) - 1):
            for j in range(n):
                q = (i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j)
                k = (c[i], c[i], c[i + 1], c[i + 1])
                faces.append(q[::-1] if inner else q)
                fc.append(k[::-1] if inner else k)
        self.add(pts, faces, fc, soft=soft)

    def blade(self, a, direction, length, width, droop, c0, c1, side=None):
        """One leaf: broad in the middle, pointed, bending over."""
        a, d = np.asarray(a, float), unit(direction)
        s = unit(np.cross(d, (0, 0, 1))) if side is None else side
        mid = a + d * length * 0.55 + np.array([0, 0, -droop * 0.18 * length])
        tip = a + d * length * 0.96 + np.array([0, 0, -droop * length * 0.8])
        self.add([a, mid + s * width / 2, mid - s * width / 2, tip], [(0, 1, 2), (1, 3, 2)],
                 [[c0, mix(c0, c1, 0.6), mix(c0, c1, 0.6)], [mix(c0, c1, 0.6), c1, mix(c0, c1, 0.6)]], soft=True, leaf=True)


class Print:
    """Faces that show a piece of the works picture. Each panel books its own place there."""

    def __init__(self):
        self.v, self.f, self.uv = [], [], []

    def sheet(self, pts, faces, uv, kind, dense=1.0):
        """uv: metres across and up the panel for every point."""
        n = len(self.v)
        self.v.extend(np.asarray(p, float) for p in pts)
        uv = np.asarray(uv, float)
        lo, hi = uv.min(0), uv.max(0)
        BOOKED.append({"kind": kind, "w": hi[0] - lo[0], "h": hi[1] - lo[1], "dense": dense})
        k = len(BOOKED) - 1
        for f in faces:
            self.f.append([n + j for j in f])
            self.uv.append((k, [tuple(uv[j] - lo) for j in f]))

    def panel(self, o, u, v, poly, kind, dense=1.0):
        """A flat panel: a corner o, the directions u and v, and the outline in metres."""
        o, u, v = np.asarray(o, float), unit(u), unit(v)
        self.sheet([o + u * a + v * b for a, b in poly], [tuple(range(len(poly)))], poly, kind, dense)


BOOKED = []   # panels that need a place in the works picture
THINGS = []   # (object name, mesh key, shape, matrix)


def thing(name, shape, m=None, share=None):
    """Put a shape in the scene under a name from the sheet. Things with the same `share` use one mesh."""
    THINGS.append((name, share or f"{name}#{len(THINGS)}", shape, np.eye(4) if m is None else m))


def wall(P, J, a, b, h, thick, holes, out, inside, gable=0.0, stone="#b9ac95", z=0.0, dense=1.0):
    """A wall from a to b, seen from outside with a on the left. holes: (left, bottom, right, top)."""
    a, b = np.array([*a, z], float), np.array([*b, z], float)
    length = np.linalg.norm(b - a)
    u = (b - a) / length
    n = np.cross(u, (0, 0, 1))          # points outwards
    xs = sorted({0.0, length, *(q for g in holes for q in (g[0], g[2]))})
    zs = sorted({0.0, h, *(q for g in holes for q in (g[1], g[3]))})
    pts2 = [(x, y) for y in zs for x in xs]
    k = len(xs)
    cells = []
    for i in range(len(zs) - 1):
        for j in range(k - 1):
            cx, cz = (xs[j] + xs[j + 1]) / 2, (zs[i] + zs[i + 1]) / 2
            if not any(g[0] < cx < g[2] and g[1] < cz < g[3] for g in holes):
                cells.append((i * k + j, i * k + j + 1, (i + 1) * k + j + 1, (i + 1) * k + j))
    if gable:
        pts2.append((length / 2, h + gable))
        top = (len(zs) - 1) * k
        cells.append(tuple(range(top, top + k)) + (len(pts2) - 1,))
    up = np.array([0, 0, 1.0])
    P.sheet([a + u * x + up * y for x, y in pts2], cells, pts2, out, dense)
    P.sheet([a - n * thick + u * x + up * y for x, y in pts2], [c[::-1] for c in cells], [(length - x, y) for x, y in pts2], inside, dense * 0.8)
    for x0, z0, x1, z1 in holes:
        q = [a + u * x + up * y for x, y in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))]
        for i in range(4):
            if i == 0 and z0 <= 0.01:
                continue
            p0, p1 = q[i], q[(i + 1) % 4]
            J.add([p0, p1, p1 - n * thick, p0 - n * thick], [(3, 2, 1, 0)], J.tone(stone, 0.05))
    if not gable:
        J.add([a + up * h, b + up * h, b - n * thick + up * h, a - n * thick + up * h], [(0, 1, 2, 3)], J.tone(stone, 0.05))
    else:
        t = a + u * length / 2 + up * (h + gable)
        for p, q in ((a + up * h, t), (t, b + up * h)):
            J.add([p, q, q - n * thick, p - n * thick], [(0, 1, 2, 3)], J.tone(stone, 0.05))
    for e, s in ((a, 1), (b, -1)):
        J.add([e, e - n * thick, e - n * thick + up * h, e + up * h], [(0, 1, 2, 3)[::s]], J.tone(stone, 0.05))


def gable_roof(P, J, x0, x1, half, eave, ridge, kind, over=0.5, thick=0.16, bare=(), step=1.2, timber="#6b5442", end_over=0.35, lath=0.42):
    """A roof with its ridge along x. `bare` lists (from, to, side): stretches left open so the rooms show,
    side being -1 for the south slope, 1 for the north, 0 for both. The rafters run on across them."""
    slope = unit([half, eave - ridge])                    # down the slope
    run = math.hypot(half, ridge - eave)
    for side in (-1, 1):
        d = np.array([0, side * slope[0], slope[1]])
        n = np.array([0, -side * slope[1], slope[0]])
        full = run + over
        cuts = sorted((a, b) for a, b, s in bare if s in (0, side))
        spans, at = [], x0 - end_over
        for a, b in cuts:
            if a > at:
                spans.append((at, a))
            at = b
        if at < x1 + end_over:
            spans.append((at, x1 + end_over))
        for a, b in spans:
            top = np.array([0, 0, ridge]) + n * thick
            u = np.array([-side, 0, 0.0])
            o = top + d * full + np.array([b if side > 0 else a, 0, 0])
            P.panel(o, u, -d, [(0, 0), (b - a, 0), (b - a, full), (0, full)], kind)
            lo = o - n * thick
            q = [lo, lo + u * (b - a), lo + u * (b - a) - d * full, lo - d * full]
            J.add(q, [(3, 2, 1, 0)], J.tone("#4a3a2e", 0.04))
            hi = [p + n * thick for p in q]
            edge = {"thatch": "#8a7348", "shingle": "#6d6458"}.get(kind, "#6d6458")
            for i in (0, 1, 3):
                j = (i + 1) % 4
                J.add([q[i], q[j], hi[j], hi[i]], [(0, 1, 2, 3)], J.tone(edge, 0.06))
        count = max(2, round((x1 - x0) / step))
        for i in range(count + 1):
            x = x0 + (x1 - x0) * i / count
            a = np.array([x, 0, ridge - 0.06])
            J.beam(a - n * 0.07, a - n * 0.07 + d * (run + over - 0.08), 0.11, 0.14, timber, up=n, ends=False)
        for a, b in cuts:
            k = int(run / lath)
            for i in range(1, k + 1):
                p = np.array([0, 0, ridge]) + d * (i * run / k) + n * 0.03
                J.beam(p + [a - 0.1, 0, 0], p + [b + 0.1, 0, 0], 0.06, 0.035, "#8d7255", up=n, ends=False)
    J.beam((x0 - end_over, 0, ridge), (x1 + end_over, 0, ridge), 0.12, 0.2, timber)


def shaggy(J, x0, x1, half, eave, ridge, over=0.5, c="#a98d58", end_over=0.35, n=6):
    """The loose lower edge and the ridge roll of a thatched roof."""
    slope = unit([half, eave - ridge])
    run = math.hypot(half, ridge - eave) + over
    for side in (-1, 1):
        d = np.array([0, side * slope[0], slope[1]])
        o = np.array([0, 0, ridge + 0.05]) + d * run
        for x in np.arange(x0 - end_over, x1 + end_over, 1 / n):
            w = 1 / n * 1.2
            l = J.r.uniform(0.12, 0.34)
            J.add([o + [x, 0, 0.08], o + [x + w, 0, 0.08], o + [x + w / 2, 0, 0] + d * l * 0.6 + [0, 0, -l * 0.5]], [(0, 1, 2) if side < 0 else (2, 1, 0)], J.tone(c, 0.2))
    J.tube([(x0 - end_over - 0.05, 0, ridge + 0.17), ((x0 + x1) / 2, 0, ridge + 0.12), (x1 + end_over + 0.05, 0, ridge + 0.17)], [0.17, 0.16, 0.17], 6, "#93794a")


# ---------------------------------------------------------------- the lie of the land (sheet: land_slope)

EAST, WEST, SOUTH, NORTH = 75.0, -95.0, -75.0, 55.0
MILL = (30.0, 24.0)                     # the windmill
POND = (-52.0, -8.0)
ROAD = [(-95, 20), (-78, 18.5), (-60, 16.5), (-42, 15), (-30, 14.5), (-20, 13.8), (-10, 12.5), (0, 11), (10, 10), (14, 4), (13.5, -4), (11, -12), (10, -22), (14, -31), (18, -42), (18, -56)]
PATHS = [
    [(-8, 11.8), (-9.8, 7.2)], [(13, -8), (4, -11.2), (-6, -11.3), (-10, -8)], [(-10, -8), (-10.5, -14)],
    [(-22, 13.5), (-23, 6), (-23.5, -8), (-32, -12), (-41, -10)], [(-41, -10), (-42, 2), (-48, 15)],
    [(13, 2), (20, 11), (27, 18)], [(13, 0), (19, -3), (22, -5)], [(11, 9.5), (24, 13), (40, 26), (52, 40)],
    [(10, -22), (18, -19)], [(-23.5, -8), (-32, -22), (-34, -37)], [(-32, -22), (-31, -33), (-18, -38)], [(20, 9), (32, 8), (39, 4)],
    [(-60, 16.5), (-59, 26), (-62, 38), (-58, 47)], [(-59, 26), (-50, 30), (-47, 42)], [(-62, 32), (-73, 36)],
    [(-48, 15), (-45, 24), (-38, 36)], [(-72, 18), (-74, 8)],
]
GULLY = [(-97, -34), (-84, -42), (-74, -53), (-62, -61), (-50, -69), (-40, -77)]


def far(x, y, line):
    """Distance from points to a bent line, and which side of its middle they lie on."""
    best = np.full(np.broadcast(x, y).shape, 1e9)
    for (ax, ay), (bx, by) in zip(line, line[1:]):
        dx, dy = bx - ax, by - ay
        t = np.clip(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1)
        best = np.minimum(best, np.hypot(x - ax - t * dx, y - ay - t * dy))
    return best


def bend(line, n=8):
    """The same line with soft corners."""
    p = np.array([line[0], *line, line[-1]], float)
    out = []
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, n, endpoint=False):
            a, b, c, d = p[i - 1:i + 3]
            out.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)))
    return out + [tuple(p[-1])]


ROAD, PATHS, GULLY = bend(ROAD), [bend(p) for p in PATHS], bend(GULLY)


def pad(h, x, y, x0, x1, y0, y1, z, soft):
    d = np.hypot(np.maximum(np.maximum(x0 - x, x - x1), 0), np.maximum(np.maximum(y0 - y, y - y1), 0))
    return mix1(h, z, smooth(soft, 0, d))


def mix1(a, b, t):
    return a * (1 - t) + b * t


def pond_edge(x, y):
    """Below 1 inside the pond."""
    dx, dy = np.asarray(x) - POND[0], np.asarray(y) - POND[1]
    a = np.arctan2(dy, dx)
    r = 1 + 0.10 * np.sin(2 * a + 0.6) + 0.07 * np.sin(3 * a + 2.0) + 0.04 * np.sin(5 * a)
    return np.hypot(dx / 9.0, dy / 6.0) / r


def height(x, y):
    x, y = np.asarray(x, float), np.asarray(y, float)
    r = seed("land")
    near = np.exp(-((y - 1) / 13) ** 2)
    span = 15 * near + 34 * (1 - near)
    h = 0.9 * smooth(5, 75, x) - 3.7 * smooth(0, 1, (-5 - x) / span) - 1.5 * smooth(-22, -50, x) + 0.6 * smooth(-60, -95, x)
    h = h + 0.35 * noise(x, y, 26, r, 2) * smooth(6, 26, np.hypot(x + 6, y + 4))
    h = h + 2.6 * np.exp(-((x - MILL[0]) ** 2 + (y - MILL[1]) ** 2) / 15 ** 2)
    h = h + 1.6 * np.exp(-((x - 64) ** 2 + (y - 44) ** 2) / 18 ** 2)
    h = h + 1.5 * np.exp(-(((x + 60) / 26) ** 2 + ((y - 36) / 17) ** 2))
    h = h - 2.4 * np.exp(-(far(x, y, GULLY) / 5.5) ** 2)
    h = pad(h, x, y, -30.5, 2.5, -28.5, -13.5, -1.5, 9)          # curing house
    h = pad(h, x, y, -24, -15.0, -9.5, 13, -3.74, 5)             # fire room yard
    h = pad(h, x, y, -14.4, -6.6, -11, 11.5, -1.47, 2.5)         # doors of the boiling house
    h = pad(h, x, y, -6.2, 9.5, -11.0, 9.5, -0.02, 3.0)          # mill and cane platform
    h = np.where((x < -14.8) & (x > -19) & (np.abs(y) < 6.9), np.minimum(h, -3.74), h)
    h = pad(h, x, y, -21.8, -16.4, 6.2, 10.2, -4.02, 1.6)        # still house
    d = np.hypot(x - MILL[0], y - MILL[1])
    h = mix1(h, 3.0, smooth(9, 4.5, d))
    h = pad(h, x, y, 56, 69, 36, 48, 2.5, 6)                     # planter's house
    e = pond_edge(x, y)
    h = mix1(h, -6.1, smooth(1.55, 1.05, e))
    h = np.where(e < 1.12, -6.1 - 1.0 * smooth(1.12, 0.6, e), h)
    road = far(x, y, ROAD)
    return h - 0.10 * smooth(2.0, 1.0, road)


def ground(x, y):
    return float(height(np.array([x]), np.array([y]))[0])


def slope_at(x, y, m):
    """Lean a thing with the land."""
    e = 1.5
    gx = (ground(x + e, y) - ground(x - e, y)) / (2 * e)
    gy = (ground(x, y + e) - ground(x, y - e)) / (2 * e)
    n = unit([-gx, -gy, 1])
    t = unit([1, 0, gx])
    lean = np.eye(4)
    lean[:3, :3] = np.column_stack([t, np.cross(n, t), n])
    m = lean @ m
    m[:3, 3] = (x, y, ground(x, y))
    return m


FIELDS = {   # name: x0, x1, y0, y1
    "cane_ripe": (25, 65, -55, -25), "cane_ripe_2": (-17, 9.5, -69, -41), "cane_half_grown": (-51, -19, -65, -39),
    "cane_young": (40, 70, -7, 17), "cane_cut": (11, 25, -55, -25), "provision": (-87.5, -62.5, -7.5, 7.5),
}
PEN = (22, 38, -12, 0)
HOUSES = [  # x, y, turn, build
    (-71, 24.5, 8, 0), (-66.0, 29.5, 78, 1), (-72.5, 31.5, -14, 2), (-79, 28, 62, 3), (-78.5, 37, 18, 0), (-71.5, 40.5, 96, 1),
    (-65.5, 43.5, -9, 2), (-73, 47, 12, 3), (-55.0, 23.5, -6, 1), (-49, 21.5, 14, 0), (-53.5, 34.5, 70, 2), (-48.5, 36.0, -18, 3),
    (-54, 41.5, 4, 0), (-51, 48, -10, 1), (-63, 49.8, 7, 3), (-66.0, 22.0, -4, 2),
]
BEDS = [(-60.5, 31.5, 4.5, 3.6), (-84.5, 33, 5, 5.5), (-84, 41.5, 5, 5), (-78.3, 43.6, 4.2, 4.6), (-59.0, 44.5, 4.2, 5), (-46.5, 47.6, 4.6, 4.2),
        (-43.6, 29.0, 4.2, 5), (-55.0, 28.7, 5.5, 3.6), (-43.2, 20.6, 4.6, 4.2), (-80.5, 22.6, 4.6, 4.4)]


def within(x, y, box, soft=0.6, r=None):
    """1 inside a field, fading over its ragged edge."""
    x0, x1, y0, y1 = box
    d = np.maximum(np.maximum(x0 - x, x - x1), np.maximum(y0 - y, y - y1))
    if r is not None:
        d = d + 0.35 * noise(x, y, 2.2, r, 2)
    return smooth(soft, -soft, d)


# ---------------------------------------------------------------- the ground picture

GROUND_PX = 2400


def paint_ground():
    w = GROUND_PX
    h = round(w * (NORTH - SOUTH) / (EAST - WEST))
    x, y = np.meshgrid(np.linspace(WEST, EAST, w), np.linspace(NORTH, SOUTH, h))
    r = seed("ground")
    big, mid, fine = noise(x, y, 22, r, 3), noise(x, y, 5, r, 3), noise(x, y, 0.7, r, 3)
    grain = r.normal(0, 1, x.shape)
    dry, lush = lin("#98895a"), lin("#66703c")
    c = mix(lush, dry, np.clip(0.42 + 0.34 * big + 0.24 * mid, 0, 1))
    c = mix(c, lin("#a8976a"), np.clip(0.30 * fine + 0.05, 0, 0.5))
    wet = smooth(9, 2, far(x, y, GULLY)) * 0.7 + smooth(2.4, 1.1, pond_edge(x, y)) * 0.6
    c = mix(c, lin("#4d5a30"), np.clip(wet + 0.15 * mid, 0, 0.85))

    earth, pale = lin("#8a6a4a"), lin("#b89f78")
    yard = np.maximum.reduce([
        smooth(9, 2, np.hypot(np.maximum(np.abs(x + 1) - 9, 0), np.maximum(np.abs(y + 1.5) - 9, 0))),
        smooth(6, 1, np.hypot(np.maximum(np.abs(x + 19.5) - 5, 0), np.maximum(np.abs(y - 1.5) - 9, 0))),
        smooth(4, 0.5, np.hypot(np.maximum(np.abs(x + 14) - 16, 0), np.maximum(np.abs(y + 21) - 7, 0))),
        smooth(7, 3.6, np.hypot(x - MILL[0], y - MILL[1])),
        smooth(5, 1, np.hypot(np.maximum(np.abs(x - 61) - 7, 0), np.maximum(np.abs(y - 42) - 5, 0))) * 0.8,
        smooth(7, 2, np.hypot(x - 22, y + 18)) * 0.8,
    ])
    yard = np.clip(yard + 0.22 * mid * (yard > 0.02) + 0.10 * fine * (yard > 0.02), 0, 1)
    c = mix(c, mix(pale, earth, np.clip(0.45 + 0.35 * mid + 0.2 * fine, 0, 1)), yard * 0.92)
    for hx, hy, _, _ in HOUSES:
        d = np.hypot(x - hx, y - hy)
        c = mix(c, mix(pale, earth, np.clip(0.5 + 0.4 * mid, 0, 1)), np.clip(smooth(4.8, 2.0, d + 0.9 * mid) * 0.85, 0, 1))
    for line in PATHS:
        d = far(x, y, line) + 0.22 * mid + 0.10 * fine
        c = mix(c, mix(pale, earth, np.clip(0.3 + 0.3 * fine, 0, 1)), smooth(1.0, 0.35, d) * 0.88)
    d = far(x, y, ROAD)
    edge = d + 0.25 * mid + 0.12 * fine
    c = mix(c, mix(pale, earth, np.clip(0.35 + 0.35 * mid, 0, 1)), smooth(2.0, 1.2, edge) * 0.95)
    c = c * (1 - 0.34 * np.exp(-((d - 0.72) / 0.17) ** 2) * (0.75 + 0.25 * fine))[..., None]
    c = mix(c, lin("#7f7a4b"), 0.40 * np.exp(-(d / 0.26) ** 2) * np.clip(0.6 + 0.9 * mid, 0, 1) * (y < 60))

    # the ring track, trodden dark and hollow, and the mill floor
    rr = np.hypot(x, y)
    inside = (np.abs(x) < 6.3) & (np.abs(y) < 6.3)
    c = np.where(inside[..., None], mix(c, lin("#a08763"), 0.7), c)
    c = mix(c, lin("#5d4632"), np.where(inside, smooth(0.62, 0.25, np.abs(rr - 5.77) + 0.08 * fine) * 0.85, 0))

    # soil of the fields
    soil = mix(lin("#6e4d33"), lin("#8a6545"), np.clip(0.5 + 0.35 * mid + 0.25 * fine, 0, 1))
    for name, across in (("cane_ripe", False), ("cane_ripe_2", False), ("cane_half_grown", False), ("cane_young", False), ("cane_cut", False)):
        m = within(x, y, FIELDS[name], 0.5, r)
        t = np.cos(2 * math.pi * (x - FIELDS[name][0]) / 0.6)
        s = soil * (1 + (0.24 if name == "cane_young" else 0.12) * t)[..., None]
        if name == "cane_cut":
            s = mix(s, lin("#c0a868"), np.clip(0.42 + 0.35 * mid + 0.45 * fine, 0, 0.85))
        elif name != "cane_young":
            s = mix(s * 0.8, lin("#9a8450"), np.clip(0.18 + 0.3 * fine, 0, 0.5))
        c = mix(c, s, m)
    m = within(x, y, FIELDS["provision"], 0.6, r)
    hill = np.maximum(0, np.cos(2 * math.pi * x / 1.25) * np.cos(2 * math.pi * y / 1.25))
    c = mix(c, soil * (0.85 + 0.4 * hill)[..., None], m * 0.95)
    for bx, by, bw, bh in BEDS:
        m = within(x, y, (bx - bw / 2, bx + bw / 2, by - bh / 2, by + bh / 2), 0.4, r)
        c = mix(c, soil * (0.9 + 0.25 * np.cos(2 * math.pi * x / 0.8))[..., None], m * 0.95)
    m = within(x, y, PEN, 0.5, r)
    c = mix(c, mix(lin("#5f4833"), lin("#806446"), np.clip(0.5 + 0.5 * mid, 0, 1)), m * 0.95)
    e = pond_edge(x, y) + 0.05 * mid
    c = mix(c, lin("#8f7d5a"), smooth(1.42, 1.12, e) * 0.85)
    c = mix(c, lin("#5b4f38"), smooth(1.16, 1.02, e))
    ash = np.zeros_like(x)
    for fx, fy in FIRES:
        ash = np.maximum(ash, smooth(1.1, 0.3, np.hypot(x - fx, y - fy) + 0.2 * fine))
    c = mix(c, lin("#57504a"), ash * 0.8)
    c = c * (1 + 0.045 * grain + 0.10 * fine)[..., None]
    return np.clip(c, 0.004, 0.9)


FIRES = [(-68.6, 27.2), (-51.7, 24.8), (-56.6, 38.3)]


# ---------------------------------------------------------------- the works picture: walls, roofs, floors

SHEET_W = 2048
PER_M = {"rock": 11, "shingle": 27, "thatch": 32, "daub": 30, "floor": 16, "flags": 18, "brick": 34, "limewash": 22, "coral": 28, "smoke": 24}
PAD = 4


def laid(x, y, r, row, width, by=0.35):
    """Courses of blocks: a random tone for each block, the distance to its sides, and to the edge of its course."""
    ys, xs = y[:, 0], x[0]
    top = ys.max() + 1
    edges = np.cumsum(np.concatenate([[ys.min() - row * r.uniform(0.1, 0.9)], row * r.uniform(1 - by, 1 + by, int((top - ys.min()) / row / (1 - by)) + 4)]))
    at = np.searchsorted(edges, ys) - 1
    tone, side = np.zeros(x.shape), np.zeros(x.shape)
    for k in np.unique(at):
        n = int((xs.max() - xs.min()) / width / (1 - by)) + 6
        cut = np.cumsum(np.concatenate([[xs.min() - width * r.uniform(0.2, 1)], width * r.uniform(1 - by, 1 + by, n)]))
        j = np.searchsorted(cut, xs) - 1
        rows = at == k
        tone[rows] = r.uniform(-1, 1, len(cut))[j]
        side[rows] = np.minimum(xs - cut[j], cut[j + 1] - xs)
    return tone, side, np.broadcast_to((ys - edges[at])[:, None], x.shape), np.broadcast_to((edges[at + 1] - ys)[:, None], x.shape)


def paint_panel(kind, x, y, r):
    """The colour of one panel; x across and y up, in metres."""
    fine, mid = noise(x, y, 0.16, r, 3), noise(x, y, 1.3, r, 3)
    top, w = y.max(), x.max()
    if kind in ("coral", "smoke", "limewash"):
        t, side, lo, hi = laid(x, y, r, 0.27, 0.46)
        c = mix(lin("#b5a78d"), lin("#d3c7ae"), np.clip(0.5 + 0.42 * t + 0.2 * fine, 0, 1))
        c = mix(c, lin("#8d7f6a"), smooth(0.035, 0.008, np.minimum(np.minimum(side, lo), hi)) * 0.75)
        c = mix(c, lin("#9b8a70"), np.clip(0.35 * mid + 0.1, 0, 0.5))
        if kind == "limewash":
            worn = smooth(0.15, 0.55, mid + 0.4 * fine + 0.55 * smooth(0.9, 0.0, y) - 0.2)
            c = mix(lin("#ddd2ba") * (1 + 0.05 * fine)[..., None], c, worn)
        c = mix(c, lin("#75664f"), smooth(0.9, 0.0, y + 0.3 * mid) * 0.45)
        streak = np.clip(noise(x, y * 0.06, 0.28, r, 2) - 0.15, 0, 1) * smooth(2.4, 0.0, top - y)
        c = mix(c, lin("#6b6152"), streak * 0.55)
        if kind == "smoke":
            c = mix(c * 0.55, lin("#2b2320"), np.clip(0.35 + 0.42 * smooth(0.2, 3.0, y) + 0.25 * mid + 0.1 * fine, 0, 0.92))
    elif kind == "shingle":
        t, side, lo, hi = laid(x, y, r, 0.17, 0.14, 0.12)
        c = mix(lin("#6a5f52"), lin("#a29582"), np.clip(0.45 + 0.42 * t + 0.12 * fine, 0, 1))
        c = mix(c, lin("#7e6248"), np.clip(0.25 * (r.normal(0, 1, x.shape) * 0.2 + t) + 0.22 * mid, 0, 0.5))
        c = c * (1 - 0.55 * smooth(0.035, 0.0, hi) - 0.35 * smooth(0.018, 0.0, side))[..., None]
        c = c * (1 + 0.20 * smooth(0.05, 0.0, lo))[..., None]
        c = mix(c, lin("#4d4a3c"), np.clip(0.5 * noise(x, y * 0.25, 1.1, r, 2) - 0.1, 0, 0.5))
    elif kind == "thatch":
        reed = noise(x, y * 0.05, 0.035, r, 2)
        band = (y + 0.05 * noise(x, y, 0.3, r, 2)) % 0.42
        c = mix(lin("#7d683f"), lin("#b89c62"), np.clip(0.5 + 0.55 * reed + 0.2 * mid, 0, 1))
        c = c * (1 - 0.45 * smooth(0.10, 0.0, band) + 0.12 * smooth(0.25, 0.42, band))[..., None]
        c = mix(c, lin("#6c6348"), np.clip(0.4 * mid + 0.15, 0, 0.6))
    elif kind == "daub":
        c = mix(lin("#8c6a4b"), lin("#ab8a66"), np.clip(0.5 + 0.35 * mid + 0.35 * fine, 0, 1))
        rods = smooth(0.03, 0.0, np.abs((x + 0.02 * mid) % 0.42 - 0.21)) * smooth(0.05, 0.5, mid + 0.3 * fine)
        c = mix(c, lin("#54402e"), rods * 0.8)
        crack = smooth(0.05, 0.0, np.abs(noise(x, y, 0.5, r, 2)))
        c = c * (1 - 0.25 * crack)[..., None]
        c = mix(c, lin("#64492f"), smooth(0.5, 0.0, y) * 0.5)
    elif kind == "brick":
        t, side, lo, hi = laid(x, y, r, 0.085, 0.2, 0.08)
        c = mix(lin("#8f6a45"), lin("#b9925f"), np.clip(0.5 + 0.45 * t, 0, 1))
        c = mix(c, lin("#b3a78f"), smooth(0.014, 0.004, np.minimum(np.minimum(side, lo), hi)) * 0.7)
        c = mix(c, lin("#4a3a2f"), np.clip(0.35 + 0.4 * mid + 0.2 * fine, 0, 0.75))
    elif kind == "flags":
        t, side, lo, hi = laid(x, y, r, 0.6, 0.8, 0.25)
        c = mix(lin("#7f715c"), lin("#a59679"), np.clip(0.5 + 0.4 * t + 0.25 * fine, 0, 1))
        c = mix(c, lin("#4c4032"), smooth(0.04, 0.01, np.minimum(np.minimum(side, lo), hi)) * 0.8)
        c = mix(c, lin("#4f4334"), np.clip(0.35 * mid + 0.2, 0, 0.6))
    elif kind == "floor":
        c = mix(lin("#79603f"), lin("#a08762"), np.clip(0.5 + 0.35 * mid + 0.3 * fine, 0, 1))
    elif kind.startswith("rock"):
        where = {"s": lambda t: (WEST + t, np.full_like(t, SOUTH)), "n": lambda t: (EAST - t, np.full_like(t, NORTH)),
                 "e": lambda t: (np.full_like(t, EAST), SOUTH + t), "w": lambda t: (np.full_like(t, WEST), NORTH - t)}[kind[-1]]
        deep = height(*where(x[0]))[None, :] - FLOOR - y
        wave = 0.35 * noise(x, y * 0, 9, r, 3) + 0.10 * noise(x, y, 0.8, r, 2)
        layer = noise(x * 0.08, y * 1.6 + 0.1 * mid, 0.9, r, 3)
        c = mix(lin("#a89673"), lin("#d6c8a6"), np.clip(0.55 + 0.45 * layer + 0.15 * fine, 0, 1))
        hole = np.clip(noise(x, y * 1.5, 0.75, r, 3) - 0.55, 0, 1)
        c = mix(c, lin("#6f5d44"), np.clip(hole * 3.0, 0, 0.8))
        c = mix(lin("#8d6a48") * (1 + 0.2 * fine)[..., None], c, smooth(0.9, 1.5, deep + wave))
        c = mix(lin("#54392a") * (1 + 0.25 * fine)[..., None], c, smooth(0.45, 0.75, deep + wave))
        c = mix(lin("#5a5a30"), c, smooth(0.05, 0.14, deep + 0.05 * fine))
    else:
        raise ValueError(kind)
    c = c * (1 + 0.03 * r.normal(0, 1, x.shape))[..., None]
    return np.clip(c, 0.004, 0.9)


def pack():
    """Finds a place in the works picture for every booked panel; returns its height in pixels."""
    order = sorted(range(len(BOOKED)), key=lambda k: -BOOKED[k]["h"] * scale_of(BOOKED[k]))
    x = y = PAD
    row = 0
    for k in order:
        b = BOOKED[k]
        s = scale_of(b)
        s = min(s, (SHEET_W - 2 * PAD - 2) / b["w"])
        w, h = max(2, math.ceil(b["w"] * s / 2) * 2), max(2, math.ceil(b["h"] * s / 2) * 2)
        if x + w + PAD > SHEET_W:
            x, y, row = PAD, y + row + PAD, 0
        b.update(x=x, y=y, pw=w, ph=h)
        x += w + PAD
        row = max(row, h)
    return math.ceil((y + row + PAD) / 4) * 4


def scale_of(b):
    return PER_M[b["kind"].split(":")[0]] * b["dense"]


def paint_works(high):
    im = np.full((high, SHEET_W, 3), 0.2)
    for k, b in enumerate(BOOKED):
        w, h = b["pw"], b["ph"]
        x, y = np.meshgrid((np.arange(-2, w + 2) + 0.5) / w * b["w"], (h - np.arange(-2, h + 2) - 0.5) / h * b["h"])
        im[b["y"] - 2:b["y"] + h + 2, b["x"] - 2:b["x"] + w + 2] = paint_panel(b["kind"], x, y, seed(f"panel{k}{b['kind']}"))
    return im


# ---------------------------------------------------------------- trees, beasts, people, tools: the shared pieces

def canopy(J, at, size, c0, c1, n, leaf=0.55, core=True):
    """A clump of leaves: many small faces on a lumpy ball, dark inside."""
    r = J.r
    at, size = np.asarray(at, float), np.asarray(size, float)
    c0, c1 = lin(c0), lin(c1)
    if core:
        J.lathe([(0.01, at[2] - size[2] * 0.72), (0.70 * size[0], at[2] - size[2] * 0.36), (0.78 * size[0], at[2] + 0.1 * size[2]), (0.5 * size[0], at[2] + 0.6 * size[2]), (0.01, at[2] + 0.80 * size[2])], 7,
                (at[0], at[1], 0), [(c0 * 0.8)] * 5)
    for i in range(n):
        z = 1 - 2 * (i + 0.5) / n
        a = i * 2.39996 + r.uniform(-0.3, 0.3)
        d = np.array([math.sqrt(max(0, 1 - z * z)) * math.cos(a), math.sqrt(max(0, 1 - z * z)) * math.sin(a), z])
        p = at + d * size * r.uniform(0.80, 1.05)
        out = unit(d + r.normal(0, 0.35, 3) + [0, 0, 0.25])
        s = unit(np.cross(out, r.normal(0, 1, 3)))
        t = np.cross(out, s)
        l = leaf * r.uniform(0.7, 1.35)
        c = mix(c0, c1, np.clip(0.45 + 0.4 * d[2] + r.uniform(-0.25, 0.25), 0, 1))
        J.add([p - s * l, p - t * l * 0.55 + out * 0.10 * l, p + s * l, p + t * l * 0.55 - out * 0.05 * l], [(0, 1, 2, 3)], c, leaf=True)


def tree(r, high, spread, stem, c0, c1, clumps=6, leaves=70, bare=0.45):
    J = Paint(r)
    lean = r.uniform(-0.04, 0.04, 2) * high
    fork = high * bare
    J.tube([(0, 0, -0.3), (0, 0, 0.5), (lean[0] * 0.5, lean[1] * 0.5, fork * 0.6), (lean[0], lean[1], fork)], [stem * 0.75, stem * 0.52, stem * 0.42, stem * 0.36], 7, "#7a6a55")
    for i in range(clumps):
        a = 2 * math.pi * i / clumps + r.uniform(-0.4, 0.4)
        k = 0 if i == 0 else r.uniform(0.45, 0.68)
        at = np.array([lean[0] + math.cos(a) * spread * k, lean[1] + math.sin(a) * spread * k, high * (0.86 if i == 0 else r.uniform(0.60, 0.76))])
        J.tube([(lean[0], lean[1], fork * 0.92), (np.array([lean[0], lean[1], fork]) + at) / 2 + [0, 0, -0.2], at], [stem * 0.3, stem * 0.2, stem * 0.08], 5, "#75654f", caps=(False, False))
        q = spread * r.uniform(0.42, 0.55)
        canopy(J, at, (q, q, q * 0.66), c0, c1, leaves, leaf=spread * 0.145)
    return J


def plantain(r, high):
    """A plantain: a fat soft stem and long torn leaves that arch over."""
    J = Paint(r)
    J.tube([(0, 0, -0.2), (0, 0, high * 0.3), (0.05, 0, high * 0.62)], [0.17, 0.14, 0.08], 6, ["#6f6a3a", "#8b8a4a", "#8fa050"])
    top = np.array([0.05, 0, high * 0.60])
    n = 8
    for i in range(n):
        a = i * 2.4 + r.uniform(-0.3, 0.3)
        rise = r.uniform(0.25, 0.95)
        d = np.array([math.cos(a), math.sin(a), 0])
        l = high * r.uniform(0.50, 0.66)
        side = np.cross(d, (0, 0, 1))
        w = l * 0.15
        pts = [top + d * l * t + np.array([0, 0, l * (rise * 1.25 * t - (0.75 + rise * 0.6) * t * t)]) for t in (0.0, 0.3, 0.62, 1.0)]
        wide = [0.03, 1.0, 1.0, 0.12]
        c = mix(lin("#59742f"), lin("#93a64a"), r.uniform(0, 1))
        for k in range(3):
            fold = np.array([0, 0, 0.35 * w])
            a0, b0, a1, b1 = pts[k] - side * w * wide[k] - fold * wide[k], pts[k] + side * w * wide[k] - fold * wide[k], pts[k + 1] - side * w * wide[k + 1] - fold * wide[k + 1], pts[k + 1] + side * w * wide[k + 1] - fold * wide[k + 1]
            cc = c * r.uniform(0.85, 1.12)
            J.add([a0, pts[k], pts[k + 1], a1], [(0, 1, 2, 3)], cc, leaf=True)
            J.add([pts[k], b0, b1, pts[k + 1]], [(0, 1, 2, 3)], cc * 0.92, leaf=True)
    if r.uniform() < 0.6:
        J.tube([top + [0.1, 0, 0.1], top + [0.45, 0, -0.1], top + [0.5, 0, -0.6]], [0.04, 0.12, 0.05], 5, "#8c9a48")
    return J


def beast(r, kind="ox", colour="#8a5a3a", step=0.0, graze=False):
    """An ox or an ass, facing along x, standing on 0."""
    J = Paint(r)
    ox = kind == "ox"
    h = 1.30 if ox else 1.10                      # at the shoulder
    k = h / 1.30
    fat = 1.0 if ox else 0.80
    long = 1.0 if ox else 0.92
    body = [(-0.86, 0.98, 0.10, 0.14), (-0.78, 0.96, 0.25, 0.27), (-0.45, 0.93, 0.30, 0.33), (0.0, 0.90, 0.33, 0.36), (0.42, 0.96, 0.29, 0.36), (0.66, 1.03, 0.21, 0.29), (0.80, 1.06, 0.13, 0.18)]
    n = 8
    col = J.tone(colour, 0.02)
    pts, faces, fc = [], [], []
    for x, z, w, d in body:
        for j in range(n):
            t = 2 * math.pi * (j + 0.5) / n
            pts.append((x * k * long, math.cos(t) * w * k * fat, (z + math.sin(t) * d) * k))
    for i in range(len(body) - 1):
        for j in range(n):
            faces.append((i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j)[::-1])
            under = 0.72 if 4 <= j < 8 else 1.0
            fc.append(col * under)
    J.add(pts, faces, fc, soft=True)
    J.add(pts[:n], [tuple(range(n))], col)
    # neck and head
    drop = -0.62 if graze else 0.0
    up = 0.0 if ox else 0.18
    a = np.array([0.62, 0, 1.08]) * k
    b = np.array([1.02, 0, 1.20 + up + drop]) * k
    e = np.array([1.36, 0, 0.98 + up + drop]) * k
    J.tube([a, (a + b) / 2 + [0, 0, 0.03], b], [0.21 * k * fat, 0.17 * k * fat, 0.13 * k], 7, (col), flat=1.25)
    J.tube([b + [-0.05, 0, 0.03], b + (e - b) * 0.45, e], [0.125 * k, 0.11 * k, 0.07 * k], 6, [(col), (col * 0.95), (col * 0.6)], flat=1.1)
    for s in (-1, 1):
        if ox:
            J.tube([b + [0.02, s * 0.08, 0.09], b + [0.05, s * 0.26, 0.15], b + [0.12, s * 0.34, 0.32]], [0.03, 0.024, 0.006], 4, "#d8ccb0", caps=(False, False))
            J.add([b + [0, s * 0.10, 0.04], b + [-0.06, s * 0.27, 0.0], b + [0.05, s * 0.24, -0.03]], [(0, 1, 2)], col * 0.8, leaf=True)
        else:
            J.add([b + [0.0, s * 0.03, 0.08], b + [-0.07, s * 0.10, 0.34], b + [0.05, s * 0.10, 0.10]], [(0, 1, 2)], col * 0.85, leaf=True)
    # legs, the off pair a little ahead when walking
    for x, phase in ((-0.62, 1), (0.52, -1)):
        for s in (-1, 1):
            q = step * phase * s
            leg = [(x, s * 0.17 * fat, 0.80), (x - 0.02 + q * 0.4, s * 0.17 * fat, 0.42), (x + q, s * 0.17 * fat, 0.05 + (0.06 if q < 0 else 0)), (x + q + 0.02, s * 0.17 * fat, 0.0 + (0.05 if q < 0 else 0))]
            J.tube([np.array(p) * k for p in leg], [0.12 * k * fat, 0.062 * k, 0.055 * k, 0.07 * k], 5, [(col), (col * 0.9), (col * 0.6), "#3b3029"], caps=(False, True))
    t = np.array([-0.86, 0, 1.12]) * k
    J.tube([t, t + [-0.09, 0, -0.25], t + [-0.07, 0.03, -0.62]], [0.03, 0.02, 0.045], 4, (col * 0.7))
    return J


PEOPLE = "#6e4434"      # one matt colour, like carved wood, for every person


def person(r, tall=1.65, hands=((0.35, 0.2, 1.0), (0.35, -0.2, 1.0)), feet=(0.0, 0.0), stoop=0.0, skirt=False, hat=False):
    """A plain standing figure without a face, looking along x. hands: left and right, in metres for a 1.65 m figure."""
    J = Paint(r)
    c = lin(PEOPLE)
    k = tall / 1.65
    J.c0 = c
    hip = np.array([0, 0, 0.86])
    lean = np.array([math.sin(stoop), 0, math.cos(stoop)])
    if stoop > 0.5:
        hip = hip + [-0.12, 0, -0.06]
    neck = hip + lean * 0.56
    head = neck + unit(lean + [0.12 * (stoop > 0.3), 0, 0.15]) * 0.21
    s = lambda q: np.asarray(q, float) * k
    J.tube([s(hip + [0, 0, -0.06]), s(hip + lean * 0.18), s(hip + lean * 0.42), s(neck)], [0.155 * k, 0.135 * k, 0.175 * k, 0.07 * k], 8, (c), flat=0.72, by=0)
    for i, q in enumerate((1, -1)):
        foot = np.array([feet[i], q * 0.10, 0.0])
        knee = (hip + foot) / 2 + [0.05 + 0.05 * abs(feet[i]) + 0.08 * (stoop > 0.5), q * 0.02, 0.0]
        J.tube([s(hip + [0, q * 0.085, -0.02]), s(knee), s(foot + [0, 0, 0.06])], [0.092 * k, 0.068 * k, 0.045 * k], 6, (c * (0.9 if not skirt else 0.8)), by=0)
        J.tube([s(foot + [-0.06, 0, 0.035]), s(foot + [0.17, 0, 0.03])], [0.045 * k, 0.035 * k], 5, (c * 0.8), by=0)
        sh = neck + np.array([0, q * 0.185, 0]) - lean * 0.05
        hand = np.array(hands[i], float)
        el = (sh + hand) / 2 + np.array([-0.06, q * 0.07, -0.08])
        J.tube([s(sh), s(el), s(hand)], [0.058 * k, 0.046 * k, 0.034 * k], 6, (c), by=0)
        J.tube([s(hand), s(hand + unit(hand - el) * 0.09)], [0.042 * k, 0.03 * k], 5, (c * 0.95), by=0)
    if skirt:
        J.lathe([(0.27, 0.24), (0.235, 0.5), (0.175, 0.84), (0.14, 0.98)], 10, (hip[0] * k, 0, 0), [(c * 0.88)] * 4)
    prof = [(0.012, -0.115), (0.062, -0.09), (0.088, -0.02), (0.090, 0.04), (0.062, 0.095), (0.01, 0.12)]
    J.lathe([(a * k, b * k) for a, b in prof], 8, s(head), [(c * 1.05)] * 6)
    if hat:
        J.lathe([(0.20 * k, 0.03 * k), (0.10 * k, 0.055 * k), (0.085 * k, 0.13 * k), (0.01, 0.15 * k)], 9, s(head), [(c * 0.75)] * 4)
    else:
        J.lathe([(0.094 * k, 0.015 * k), (0.098 * k, 0.05 * k), (0.068 * k, 0.11 * k), (0.01, 0.135 * k)], 8, s(head), [(c * 0.8)] * 4)
    return J


def bundle(J, a, b, thick, c="#93a04b", ends="#cdbd7e", n=6, ties=True):
    """Cut stalks tied together."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    J.tube([a, (a + b) / 2, b], [thick * 0.95, thick, thick * 0.9], n, [ends, c, c], by=0.12)
    d, s, u = along(a, b)
    for i in range(5):
        t = J.r.uniform(0, 2 * math.pi)
        o = (s * math.cos(t) + u * math.sin(t)) * thick * 0.92
        J.beam(a + o - d * 0.05, b + o + d * J.r.uniform(0.0, 0.18), 0.035, 0.035, J.r.choice(["#a9ad55", "#7f9141", "#c2b066"]), by=0.15)
    if ties:
        for t in (0.25, 0.75):
            p = a + (b - a) * t
            J.tube([p - d * 0.03, p + d * 0.03], [thick * 1.1] * 2, n, "#7d6a3e", caps=(False, False))


def wheel(J, at, radius, axis=(0, 1, 0), spokes=8, c="#7c6248"):
    at, ax = np.asarray(at, float), unit(axis)
    u = unit(np.cross(ax, (0, 0, 1)))
    v = np.cross(u, ax)
    n = 16
    ring = lambda r, o: [at + ax * o + (u * math.cos(2 * math.pi * i / n) + v * math.sin(2 * math.pi * i / n)) * r for i in range(n)]
    A, B, C, E = ring(radius, 0.04), ring(radius, -0.04), ring(radius - 0.10, 0.04), ring(radius - 0.10, -0.04)
    p = A + B + C + E
    f = []
    for i in range(n):
        j = (i + 1) % n
        f += [(i, j, n + j, n + i), (2 * n + i, 2 * n + j, j, i), (n + i, n + j, 3 * n + j, 3 * n + i), (3 * n + i, 3 * n + j, 2 * n + j, 2 * n + i)]
    J.add(p, f, J.tone(c, 0.05))
    J.tube([at - ax * 0.12, at + ax * 0.12], [0.10, 0.10], 8, c)
    for i in range(spokes):
        t = 2 * math.pi * i / spokes
        d = u * math.cos(t) + v * math.sin(t)
        J.beam(at + d * 0.06, at + d * (radius - 0.08), 0.05, 0.06, c, up=ax, ends=False)


def rails(J, line, z, posts=2.0, high=1.15, bars=(0.35, 0.72, 1.05), c="#8b7559", closed=False):
    """A fence of posts and rails along a line on the ground; z gives the ground at x, y."""
    pts = []
    line = list(line) + ([line[0]] if closed else [])
    for (ax, ay), (bx, by) in zip(line, line[1:]):
        n = max(1, round(math.hypot(bx - ax, by - ay) / posts))
        pts += [(ax + (bx - ax) * i / n, ay + (by - ay) * i / n) for i in range(n)]
    pts.append(line[-1])
    pts = [np.array([x, y, z(x, y)]) for x, y in pts]
    for i, p in enumerate(pts):
        if closed and i == len(pts) - 1:
            break
        t = J.r.uniform(-0.04, 0.04, 2)
        J.beam(p + [0, 0, -0.2], p + [t[0], t[1], high + J.r.uniform(0, 0.12)], 0.12, 0.12, c, by=0.15)
    for p, q in zip(pts, pts[1:]):
        for b in bars:
            e = J.r.uniform(-0.04, 0.04, 2)
            d = unit(q - p) * 0.12
            J.beam(p - d + [0, 0, b + e[0]], q + d + [0, 0, b + e[1]], 0.05, 0.10, c, by=0.18)


# ---------------------------------------------------------------- the works

TIMBER, OLD, PALE = "#6f5843", "#5b4838", "#a58a66"
LOW, FIRE, STILL, CURE = -1.37, -3.66, -3.95, -1.40      # floors
PANS = [(-2.1, 0.90), (-0.6, 1.10), (0.9, 1.30), (2.9, 1.40), (4.8, 1.60)]


def rot(m, p):
    return m[:3, :3] @ np.asarray(p, float) + m[:3, 3]


def cattle_mill():
    r = seed("mill")
    P, J = Print(), Paint(r)
    e = 6.25
    at = (-6.1, -3.05, 0.0, 3.05, 6.1)
    for a, b in (((-6.5, -e, 0.12), (e + 0.3, -e, 0.12)), ((-6.5, e, 0.12), (e + 0.3, e, 0.12)), ((e, -e - 0.3, 0.14), (e, e + 0.3, 0.14))):
        J.beam(a, b, 0.42, 0.34, OLD)
    for y in (-e, e):
        J.beam((-6.7, y, 6.62), (e + 0.35, y, 6.62), 0.32, 0.30, TIMBER)
        for x in at:
            J.beam((x, y, 0.25), (x, y, 6.5), 0.36, 0.36, TIMBER)
    for y in at[1:-1]:
        J.beam((e, y, 0.25), (e, y, 6.5), 0.36, 0.36, TIMBER)
        J.beam((-6.35, y, 3.2), (-6.35, y, 6.5), 0.30, 0.30, TIMBER)
    J.beam((e, -e, 6.6), (e, e, 6.6), 0.30, 0.30, TIMBER)
    J.beam((-6.35, -e, 6.6), (-6.35, e, 6.6), 0.30, 0.30, TIMBER)
    for x in at:                                            # the frames, as in Ligon's section
        deep = 0.60 if x == 0 else 0.34
        J.beam((x, -e - 0.2, 6.45), (x, e + 0.2, 6.45), 0.40 if x == 0 else 0.26, deep, TIMBER)
        for s in (-1, 1):
            J.beam((x, s * 3.1, 6.7), (x, s * 3.1, 9.55), 0.18, 0.20, TIMBER)
            J.beam((x, s * 2.6, 6.7), (x, s * 1.1, 9.45), 0.14, 0.16, TIMBER)
            J.beam((x, s * 0.5, 9.5), (x, s * 1.5, 11.0), 0.13, 0.15, TIMBER)
            J.beam((x, s * (e - 0.1), 3.2), (x, s * 3.1, 6.3), 0.18, 0.22, TIMBER)
        J.beam((x, -3.3, 9.5), (x, 3.3, 9.5), 0.18, 0.20, TIMBER)
    for x in at:                                            # outside props
        for s in (-1, 1):
            if s < 0 and abs(x) < 5:
                continue                                    # the cane platform stands here
            J.beam((x, s * (e + 2.1), 0.0), (x, s * (e + 0.1), 2.5), 0.17, 0.20, TIMBER)
    for y in at[1:-1]:
        J.beam((e + 2.1, y, 0.0), (e + 0.1, y, 2.5), 0.17, 0.20, TIMBER)
    gable_roof(P, J, -6.55, 6.55, 6.35, 6.82, 12.45, "shingle", over=1.12, bare=[(-5.6, 5.6, -1)], step=1.64, timber=TIMBER, lath=99)
    for z, y in ((8.6, -4.35), (10.5, -2.2)):               # purlins across the open side
        J.beam((-6.8, y, z - 0.05), (6.8, y, z - 0.05), 0.14, 0.16, TIMBER)
    thing("cattle_mill", P)
    thing("cattle_mill", J)


def sweeps():
    J = Paint(seed("sweeps"))
    J.tube([(0, 0, 2.0), (0, 0, 2.6), (0, 0, 6.15)], [0.17, 0.20, 0.13], 8, "#66503d")
    for i in range(8):
        a = math.radians(i * 45)
        d = np.array([math.cos(a), math.sin(a), 0])
        J.beam(d * 0.10 + [0, 0, 5.75 - 0.55 * (i % 3)], d * 5.55 + [0, 0, 1.30], 0.13, 0.15, "#8a6d50")
    thing("sweeps", J)


def rollers():
    J = Paint(seed("rollers"))
    w = "#6a5340"
    for x in (-1.0, 1.0):
        for y in (-1.75, 1.75):
            J.beam((x, y, 0), (x, y, 2.2), 0.28, 0.28, w)
        J.beam((x, -1.9, 2.08), (x, 1.9, 2.08), 0.26, 0.24, w)
        J.beam((x, -1.75, 0.86), (x, 1.75, 0.86), 0.24, 0.24, w)
        for y in (-1, 1):
            J.beam((x, y * 2.75, 0.03), (x, y * 1.85, 0.95), 0.14, 0.14, w)
    for y in (-1.75, 1.75):
        J.beam((-1.0, y, 2.08), (1.0, y, 2.08), 0.24, 0.24, w)
        for x in (-1, 1):
            J.beam((x * 1.95, y, 0.03), (x * 1.1, y, 0.95), 0.14, 0.14, w)
    J.box((-0.42, -1.7, 0.82), (0.42, 1.7, 0.96), "#7d654c")
    J.box((-0.32, -1.7, 1.99), (0.32, 1.7, 2.16), w)
    J.beam((0, 0, 0), (0, 0, 0.85), 0.3, 0.3, w)
    iron, bright = "#4c4a4b", "#7a7674"
    for y, rad in ((-0.41, 0.19), (0.0, 0.215), (0.41, 0.19)):
        J.lathe([(rad, 1.0), (rad, 1.13), (rad + 0.012, 1.13), (rad + 0.012, 1.22), (rad, 1.22), (rad, 1.74), (rad + 0.012, 1.74), (rad + 0.012, 1.83), (rad, 1.83), (rad, 1.97)], 12, (0, y, 0),
                [bright, bright, iron, iron, bright, bright, iron, iron, bright, bright], soft=False)
        for z in (1.05, 1.90):
            for i in range(10):
                a = 2 * math.pi * (i + 0.5) / 10
                d = np.array([math.cos(a), math.sin(a), 0])
                J.beam(np.array([0, y, z]) + d * (rad - 0.02), np.array([0, y, z]) + d * (rad + 0.035), 0.05, 0.08, "#3d3a3a", up=(0, 0, 1))
    J.box((-0.55, -0.8, 0.955), (0.55, 0.8, 0.985), "#8c8a86")
    for i in range(5):                                       # canes going in
        y = -0.21 + 0.02 * i
        J.beam((0.12, y, 1.42 + 0.05 * i), (1.25, y - 0.05 + 0.03 * i, 1.30 + 0.05 * i), 0.035, 0.035, "#a3ab52", by=0.2)
    thing("rollers", J)


def boiling_house():
    r = seed("boil")
    P, J = Print(), Paint(r)
    x0, x1, y0, y1, t = -14.9, -6.5, -6.9, 6.9, 0.6
    b = -3.9                                                 # the walls go down to the level of the fires
    lift = LOW - b
    top = LOW + 3.5 - b
    sill = LOW + 0.95 - b
    # south and north ends, each with a door and a window
    ridge = 7.0 - 1.37 - 0.12 + 1.37 - 1.37
    g = ridge - (LOW + 3.5)
    wall(P, J, (x0, y0), (x1, y0), top, t, [(3.4, lift, 4.8, lift + 2.2), (6.1, lift + 1.2, 7.0, lift + 2.3)], "coral", "smoke", gable=g, z=b)
    wall(P, J, (x1, y1), (x0, y1), top, t, [(3.6, lift, 5.0, lift + 2.2), (1.4, lift + 1.2, 2.3, lift + 2.3)], "coral", "smoke", gable=g, z=b)
    # the west wall is cut down to a sill so that the coppers can be seen; both corners stand full height
    wall(P, J, (x0, y0 + 2.7), (x0, y0), top, t, [(0.9, lift + 1.2, 1.8, lift + 2.4)], "coral", "smoke", z=b)
    wall(P, J, (x0, y1), (x0, y1 - 0.9), top, t, [], "coral", "smoke", z=b)
    mouths = [(y1 - 0.9 - y - 0.35, 0.35, y1 - 0.9 - y + 0.35, 1.05) for y, _ in reversed(PANS)]
    wall(P, J, (x0, y1 - 0.9), (x0, y0 + 2.7), sill, t, mouths, "coral", "smoke", z=b)
    # the wall shared with the mill
    wall(P, J, (x1, y0), (x1, y1), 3.05 - b, t, [(6.9 + 3.55, 3.9, 6.9 + 4.75, 3.9 + 2.0)], "coral", "smoke", z=b)
    P.panel((x0 + t, y0 + t, LOW), (1, 0, 0), (0, 1, 0), [(0, 0), (x1 - x0 - 2 * t, 0), (x1 - x0 - 2 * t, y1 - y0 - 2 * t), (0, y1 - y0 - 2 * t)], "flags")
    # nine steps down from the mill
    for i in range(9):
        z = -1.37 * (i + 1) / 9.0
        x = x1 - t - 0.29 * i
        J.box((x - 0.29, 3.6, LOW), (x, 4.7, min(-0.02, z + 0.13)), "#a4967e")
    J.box((x1 - t, 3.6, LOW), (x1, 4.7, -0.01), "#a4967e")
    # posts and plate that carry the open side of the roof
    M = place((x0 + x1) / 2, 0, LOW + 3.5, 90)
    R, Q = Paint(r), Print()
    half = (x1 - x0) / 2
    gable_roof(Q, R, y0 + 0.05, y1 - 0.05, half, 0.0, g, "shingle", over=0.35, bare=[(y0 + 1.5, y1 - 1.0, 1)], step=1.7, timber=OLD, lath=99, end_over=0.30)
    move(P, Q, M)
    J.put(R, M)
    J.beam((x0 + 0.3, y0, LOW + 3.42), (x0 + 0.3, y1, LOW + 3.42), 0.22, 0.24, OLD)
    for y in (-1.35, 1.9):
        J.beam((x0 + 0.3, y, sill + b), (x0 + 0.3, y, LOW + 3.35), 0.22, 0.22, OLD)
    for y in (-3.4, 0.2, 3.8):
        J.beam((x0 + 0.3, y, LOW + 3.6), (x1 - 0.3, y, LOW + 3.6), 0.18, 0.22, OLD)
    # the raised vent along the ridge
    xm, z = (x0 + x1) / 2, LOW + 3.5 + g
    V, U = Paint(r), Print()
    gable_roof(U, V, -3.6, 4.6, 0.62, 0.62, 1.12, "shingle", over=0.25, thick=0.08, step=2.0, timber=OLD, lath=99, end_over=0.2)
    m = place(xm, 0, z + 0.05, 90)
    move(P, U, m)
    J.put(V, m)
    for y in np.linspace(-3.5, 4.5, 6):
        for s in (-1, 1):
            J.beam((xm + s * 0.58, y, z - 0.45), (xm + s * 0.58, y, z + 0.68), 0.10, 0.10, OLD)
    for s in (-1, 1):
        for q in (0.12, 0.32, 0.52):
            J.beam((xm + s * 0.62, -3.6, z + q), (xm + s * 0.62, 4.6, z + q), 0.03, 0.13, "#4c3c30", up=(s * 0.8, 0, 0.6))
    # doors standing open
    J.box((-11.55, -7.75, LOW + 0.02), (-11.47, -6.95, LOW + 2.1), "#6b4f39")
    J.box((-11.55, 6.95, LOW + 0.02), (-11.47, 7.75, LOW + 2.1), "#6b4f39")
    thing("boiling_house", P)
    thing("boiling_house", J)


def move(P, Q, m):
    """Take the printed faces of Q into P, moved."""
    n = len(P.v)
    P.v.extend(rot(m, p) for p in Q.v)
    P.f += [[n + j for j in f] for f in Q.f]
    P.uv += Q.uv


def coppers():
    r = seed("coppers")
    P, J = Print(), Paint(r)
    x0, x1, y0, y1, z = -14.3, -12.2, -3.0, 6.0, LOW + 0.46
    P.panel((x1, y0, LOW), (0, 1, 0), (0, 0, 1), [(0, 0), (y1 - y0, 0), (y1 - y0, 0.46), (0, 0.46)], "brick")
    P.panel((x0, y0, LOW), (1, 0, 0), (0, 0, 1), [(0, 0), (x1 - x0, 0), (x1 - x0, 0.46), (0, 0.46)], "brick")
    P.panel((x1, y1, LOW), (-1, 0, 0), (0, 0, 1), [(0, 0), (x1 - x0, 0), (x1 - x0, 0.46), (0, 0.46)], "brick")
    P.panel((x0, y0, z), (1, 0, 0), (0, 1, 0), [(0, 0), (x1 - x0, 0), (x1 - x0, y1 - y0), (0, y1 - y0)], "brick")
    syrup = ["#3a1c0e", "#54290f", "#7a4216", "#9c6424", "#b4893f"]
    for (y, wide), c in zip(PANS, syrup):
        a = wide / 2
        at = (-13.35, y, z)
        J.lathe([(a + 0.13, 0.0), (a + 0.12, 0.09), (a + 0.02, 0.10), (a - 0.03, 0.055)], 20, at, ["#a35f38", "#d98a55", "#e0965f", "#8a4a2a"], soft=False)
        J.lathe([(a - 0.02, 0.055), (a * 0.6, 0.058), (0.01, 0.062)], 20, at, [c, mix(lin(c), lin("#e2c890"), 0.10), mix(lin(c), lin("#e2c890"), 0.22)])
        for i in range(5):                                   # froth
            t, q = r.uniform(0, 2 * math.pi), r.uniform(0.2, 0.75) * a
            s = r.uniform(0.05, 0.13)
            p = np.array(at) + [q * math.cos(t), q * math.sin(t), 0.068]
            J.add([p + [s * math.cos(w), s * 0.7 * math.sin(w), 0] for w in np.linspace(0, 2 * math.pi, 6, endpoint=False)], [tuple(range(6))], mix(lin(c), lin("#e8d6a8"), 0.55))
    J.box((x1 - 0.22, y0 + 0.3, z), (x1 - 0.17, y1 - 0.1, z + 0.05), "#6f5a45")
    J.box((x1 - 0.07, y0 + 0.3, z), (x1 - 0.02, y1 - 0.1, z + 0.05), "#6f5a45")
    for y, _ in PANS[:3]:
        J.box((-12.9 + 0.1, y - 0.04, z + 0.005), (x1 - 0.2, y + 0.04, z + 0.03), "#6f5a45")
    J.beam((-7.9, 6.15, LOW + 0.98), (-13.0, 6.15, LOW + 0.80), 0.16, 0.09, "#8f8d88")   # gutter from the cistern
    thing("coppers", P)
    thing("coppers", J)


def tub(J, lo, hi, z, high, rim, inside, fill):
    """An open box: four thick sides and what it holds."""
    (x0, y0), (x1, y1) = lo, hi
    w = 0.09
    for a, b in (((x0, y0), (x1, y0 + w)), ((x0, y1 - w), (x1, y1)), ((x0, y0 + w), (x0 + w, y1 - w)), ((x1 - w, y0 + w), (x1, y1 - w))):
        J.box((*a, z), (*b, z + high), rim)
    J.add([(x0 + w, y0 + w, z + fill), (x1 - w, y0 + w, z + fill), (x1 - w, y1 - w, z + fill), (x0 + w, y1 - w, z + fill)], [(0, 1, 2, 3)], lin(inside))


def cisterns():
    J = Paint(seed("cistern"))
    tub(J, (-8.6, 4.85), (-7.15, 6.25), LOW, 0.76, "#8b8a86", "#8d9358", 0.60)
    J.tube([(-7.12, 5.5, LOW + 1.2), (-7.35, 5.5, LOW + 1.18), (-7.45, 5.5, LOW + 0.85)], [0.06, 0.06, 0.06], 7, "#77767a")
    thing("juice_pipe", J)
    J = Paint(seed("cooling"))
    tub(J, (-14.25, -5.32), (-12.2, -4.05), LOW, 0.60, "#86725a", "#4a2712", 0.42)
    thing("cooling_cistern", J)


def pot(J, x, y, z, fill, by=0.06, wide=0.41, deep=0.76, inner=True):
    """A pot of board: square at the top, pointed below. z is the level of its top."""
    a, b = wide / 2, 0.035
    c = J.tone("#c3a273", by)
    p = [(x - a, y - a, z), (x + a, y - a, z), (x + a, y + a, z), (x - a, y + a, z), (x - b, y - b, z - deep), (x + b, y - b, z - deep), (x + b, y + b, z - deep), (x - b, y + b, z - deep)]
    J.add(p, [(4, 5, 1, 0), (5, 6, 2, 1), (6, 7, 3, 2), (7, 4, 0, 3)], [[c * 0.75, c * 0.75, c, c]] * 4)
    e = a - 0.03
    J.add([(x - a, y - a, z), (x + a, y - a, z), (x + a, y + a, z), (x - a, y + a, z), (x - e, y - e, z), (x + e, y - e, z), (x + e, y + e, z), (x - e, y + e, z)],
          [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], c * 1.05)
    if inner:
        J.add([(x - e, y - e, z - 0.05), (x + e, y - e, z - 0.05), (x + e, y + e, z - 0.05), (x - e, y + e, z - 0.05)], [(0, 1, 2, 3)], lin(fill) * J.r.uniform(0.85, 1.15))


def filling_room():
    r = seed("filling")
    J = Paint(r)
    x0, x1, y0, y1, z = -10.0, -7.12, -6.2, 2.5, LOW + 1.2
    spots = [(x1 - 0.25, y) for y in np.arange(y0 + 0.25, y1 - 0.1, 0.44)] + [(x0 + 0.25, y) for y in np.arange(y0 + 0.25, y1 - 0.8, 0.44)]
    spots += [(x, y0 + 0.25) for x in np.arange(x0 + 0.69, x1 - 0.6, 0.44)] + [(x, y1 - 0.25) for x in np.arange(x0 + 1.2, x1 - 0.6, 0.44)]
    for x, y in spots:
        pot(J, x, y, z, r.choice(["#8a5a2c", "#a87a42", "#6f4420"]))
    for a, b in ((x0 + 0.02, x0 + 0.48), (x1 - 0.48, x1 - 0.02)):
        for x in (a, b):
            J.beam((x, y0, z - 0.16), (x, y1, z - 0.16), 0.05, 0.10, PALE)
        for y in np.arange(y0 + 0.05, y1, 1.7):
            for x in (a, b):
                J.beam((x, y, LOW), (x, y, z - 0.1), 0.08, 0.08, PALE)
    for a, b in ((y0 + 0.02, y0 + 0.48), (y1 - 0.48, y1 - 0.02)):
        for y in (a, b):
            J.beam((x0, y, z - 0.16), (x1, y, z - 0.16), 0.05, 0.10, PALE)
    J.beam((x0 - 0.1, y0, LOW + 0.45), (x0 - 0.1, y1, LOW + 0.45), 0.05, 0.9, "#7a634b")
    thing("filling_room", J)


def fire_room():
    r = seed("fire")
    P, J = Print(), Paint(r)
    x0, x1, y0, y1 = -18.1, -14.9, -6.9, 6.9
    P.panel((x0 - 0.5, y0, FIRE), (1, 0, 0), (0, 1, 0), [(0, 0), (x1 - x0 + 0.5, 0), (x1 - x0 + 0.5, y1 - y0), (0, y1 - y0)], "floor")
    for y, _ in PANS:                                       # five arched mouths in worked stone
        n = 8
        arc = [(-0.35, 0.02)] + [(-0.35 * math.cos(math.pi * i / n), 0.40 + 0.33 * math.sin(math.pi * i / n)) for i in range(n + 1)] + [(0.35, 0.02)]
        out = [(a * 1.62, b * 1.32 if b > 0.1 else b) for a, b in arc]
        X = x1 - 0.13
        p = [(X, y + a, FIRE + b) for a, b in arc] + [(X, y + a, FIRE + b) for a, b in out] + [(x1 + 0.55, y + a, FIRE + b) for a, b in arc] + [(x1 + 0.02, y + a, FIRE + b) for a, b in out]
        k = len(arc)
        for i in range(k - 1):
            c = J.tone("#a99c88", 0.12)
            J.add([p[i], p[i + 1], p[k + i + 1], p[k + i]], [(3, 2, 1, 0)], c)
            J.add([p[k + i], p[k + i + 1], p[3 * k + i + 1], p[3 * k + i]], [(3, 2, 1, 0)], c * 0.9)
            J.add([p[i], p[i + 1], p[2 * k + i + 1], p[2 * k + i]], [(0, 1, 2, 3)], [[lin("#4a3a30"), lin("#4a3a30"), lin("#1c1310"), lin("#1c1310")]])
        J.add(p[2 * k:3 * k], [tuple(range(k))[::-1]], [[lin("#d8622a") if 0 < i < k - 1 and (i < 3 or i > k - 4) else lin("#4a1d10") for i in range(k)][::-1]])
        J.add([(x1 + 0.45, y - 0.33, FIRE + 0.05), (X, y - 0.33, FIRE + 0.05), (X, y + 0.33, FIRE + 0.05), (x1 + 0.45, y + 0.33, FIRE + 0.05)], [(0, 1, 2, 3)], [[lin("#e8803a"), lin("#6d4a38"), lin("#6d4a38"), lin("#e8803a")]])
        J.add([(x1 + 0.2, y - 0.33, FIRE + 0.055), (X - 0.5, y - 0.4, FIRE + 0.012), (X - 0.5, y + 0.4, FIRE + 0.012), (x1 + 0.2, y + 0.33, FIRE + 0.055)], [(0, 1, 2, 3)], lin("#5c5049"))
    # a lean-to of shingles on posts, open to the west, left open over the two southern mouths
    hi, lo = np.array([x1 - 0.02, 0, -0.62]), np.array([x0 - 0.35, 0, -1.42])
    d, n = unit(lo - hi), unit(np.cross(lo - hi, (0, -1, 0)))
    n = n if n[2] > 0 else -n
    long = np.linalg.norm(lo - hi)
    ya, yb = 1.95, y1 + 0.1
    P.panel(lo + n * 0.10 + [0, yb, 0], (0, -1, 0), -d, [(0, 0), (yb - ya, 0), (yb - ya, long), (0, long)], "shingle")
    J.add([hi + [0, ya, 0], hi + [0, yb, 0], lo + [0, yb, 0], lo + [0, ya, 0]], [(3, 2, 1, 0) if n[2] < 0 else (0, 1, 2, 3)][::1], lin("#4a3a2e"))
    J.add([lo + [0, ya, 0], lo + [0, yb, 0], lo + n * 0.1 + [0, yb, 0], lo + n * 0.1 + [0, ya, 0]], [(3, 2, 1, 0)], lin("#6d6458"))
    J.add([lo + [0, ya, 0], hi + [0, ya, 0], hi + n * 0.1 + [0, ya, 0], lo + n * 0.1 + [0, ya, 0]], [(0, 1, 2, 3)], lin("#6d6458"))
    for y in np.arange(-3.3, yb, 1.05):
        J.beam(hi + [0, y, -0.05], lo + [0, y, -0.05], 0.09, 0.12, TIMBER)
    J.beam((x0 - 0.05, -3.5, -1.50), (x0 - 0.05, y1, -1.50), 0.16, 0.18, TIMBER)
    for y in (-3.4, 0.0, 3.4, 6.8):
        J.beam((x0 - 0.05, y, FIRE - 0.1), (x0 - 0.05, y, -1.55), 0.18, 0.18, TIMBER)
    # the stair down at the south-west corner
    for i in range(12):
        z = LOW + (FIRE + 0.55 - LOW) * (i + 1) / 12
        x = -14.95 - 0.235 * i
        J.box((x - 0.24, -6.55, FIRE - 0.2), (x, -5.35, z + 0.05), "#a4967e")
    J.box((-18.35, -6.55, FIRE - 0.2), (-17.75, -5.35, FIRE + 0.55), "#a4967e")
    for i in range(4):
        J.box((-18.35, -5.35 + 0.27 * i, FIRE - 0.2), (-17.0, -5.08 + 0.27 * i, FIRE + 0.55 - 0.137 * (i + 1)), "#a4967e")
    # the chimney at the north end
    base = FIRE - 0.2
    J.box((-16.1, 6.95, base), (-14.75, 8.25, base + 2.4), "#b9ac95")
    J.box((-15.95, 7.08, base + 2.4), (-14.9, 8.12, FIRE + 6.7), "#b3a68e")
    J.box((-16.05, 6.98, FIRE + 6.7), (-14.8, 8.22, FIRE + 7.0), "#a0937c")
    J.add([(-15.7, 7.3, FIRE + 7.01), (-15.15, 7.3, FIRE + 7.01), (-15.15, 7.9, FIRE + 7.01), (-15.7, 7.9, FIRE + 7.01)], [(0, 1, 2, 3)], lin("#1a1513"))
    thing("fire_room", P)
    thing("fire_room", J)


def wood_pile():
    r = seed("wood")
    J = Paint(r)
    for x in np.arange(-0.52, 0.6, 0.35):
        J.beam((x, -2.5, 0.05), (x, 2.5, 0.05), 0.12, 0.1, OLD)
    row = 0
    z = 0.2
    while z < 1.45:
        for y in np.arange(-2.45 + 0.12 * (row % 2) + 0.10 * row * 0.4, 2.5 - 0.04 * row, 0.24):
            a = r.uniform(0.10, 0.135)
            c = r.choice(["#8a6a4c", "#7b5d44", "#9b7b58"])
            e = r.uniform(-0.09, 0.09)
            n = int(r.choice([3, 4, 5]))
            p, q = np.array([-0.6 + e, y, z]), np.array([0.6 + e, y, z])
            J.tube([p, q], [a, a * r.uniform(0.9, 1.05)], n, c, by=0.15, soft=False)
            for s, w in ((p, -1), (q, 1)):
                pass
        z += 0.205
        row += 1
    for k, y in enumerate((-3, 3)):
        thing("wood_pile", J, place(-23, y, ground(-23, y) - 0.02), share="wood_pile")


def still_house():
    r = seed("still")
    P, J = Print(), Paint(r)
    lx, ly, t = 4.9, 3.3, 0.45
    # built about its own middle; long side east to west
    a, b = lx / 2, ly / 2
    d = 0.5
    wall(P, J, (-a, -b), (a, -b), 2.6 + d, t, [(0.55, d, 3.7, d + 2.15)], "coral", "smoke", z=-d)
    wall(P, J, (a, -b), (a, b), 2.6 + d, t, [], "coral", "smoke", gable=1.65, z=-d)
    wall(P, J, (a, b), (-a, b), 2.6 + d, t, [(1.2, d + 1.0, 2.0, d + 1.9)], "coral", "smoke", z=-d)
    wall(P, J, (-a, b), (-a, -b), 2.6 + d, t, [(1.1, d + 1.0, 2.2, d + 1.9)], "coral", "smoke", gable=1.65, z=-d)
    gable_roof(P, J, -a + 0.05, a - 0.05, b, 2.6, 4.25, "shingle", over=0.35, bare=[(-2.2, 0.9, -1)], step=1.2, timber=OLD, lath=99, end_over=0.25)
    P.panel((-a + t, -b + t, 0.02), (1, 0, 0), (0, 1, 0), [(0, 0), (lx - 2 * t, 0), (lx - 2 * t, ly - 2 * t), (0, ly - 2 * t)], "flags")
    for x, wide in ((-1.05, 1.4), (0.42, 1.1)):             # two stills on their hearths, with bent necks
        q = wide / 2
        J.lathe([(q + 0.12, 0.0), (q + 0.12, 0.55), (q - 0.05, 0.60)], 12, (x, 0.28, 0), ["#8a6f55", "#7c624b", "#6b5440"], soft=False)
        J.lathe([(q * 0.98, 0.55), (q, 0.85), (q * 0.80, 1.12), (q * 0.36, 1.28), (q * 0.30, 1.50), (q * 0.36, 1.62), (0.02, 1.72)], 14, (x, 0.28, 0), ["#8a4a2c", "#c97a48", "#d98a55", "#b0683c", "#c97a48", "#d98a55", "#c97a48"])
        J.tube([(x, 0.28, 1.6), (x + 0.28, 0.24, 1.68), (x + 0.62, 0.12, 1.35), (x + 0.75, 0.0, 0.85)], [0.10, 0.085, 0.065, 0.045], 8, "#c97a48")
    tub(J, (1.15, -1.0), (1.98, 1.0), 0, 0.7, "#86725a", "#5a3a1e", 0.55)
    J.box((1.3, 1.3, 2.4), (1.95, 1.95, 5.1), "#b3a68e")
    J.box((1.24, 1.24, 5.1), (2.01, 2.01, 5.28), "#a0937c")
    m = place(-19.0, 8.6, STILL)
    Q, K = Print(), Paint(r)
    move(Q, P, m)
    K.put(J, m)
    thing("still_house", Q)
    thing("still_house", K)


CUT = (-29.25 + 0.9, -18.2)                                # where the curing house is opened


def curing_house():
    r = seed("cure")
    P, J = Print(), Paint(r)
    x0, x1, y0, y1, t = -29.25, 1.25, -27.1, -14.9, 0.6
    b = CURE - 1.6
    lift, top, g = 1.6, 6.6, 4.5
    south = [(x - x0, lift + 2.0, x - x0 + 0.75, lift + 3.1) for x in (-15.0, -10.6, -6.2, -1.8)]
    # the south wall is cut down over the open end
    wall(P, J, (x0, y0), (CUT[0], y0), top, t, [], "coral", "coral", z=b)
    wall(P, J, (CUT[0], y0), (CUT[1], y0), lift + 0.35, t, [], "coral", "coral", z=b)
    wall(P, J, (CUT[1], y0), (x1, y0), top, t, [(a - (CUT[1] - x0), z0, c - (CUT[1] - x0), z1) for a, z0, c, z1 in south], "coral", "coral", z=b)
    wall(P, J, (x1, y0), (x1, y1), top, t, [(5.2, lift, 6.9, lift + 2.5), (5.7, lift + 5.6, 6.4, lift + 6.5)], "coral", "coral", gable=g, z=b)
    wall(P, J, (x1, y1), (x0, y1), top, t, [(15.6, lift, 17.2, lift + 2.4)] + [(x, lift + 2.0, x + 0.75, lift + 3.1) for x in (3.6, 8.0, 12.4, 21.0, 25.4)], "coral", "coral", z=b)
    wall(P, J, (x0, y1), (x0, y0), top, t, [(5.6, lift + 1.8, 6.4, lift + 2.9), (5.7, lift + 5.6, 6.4, lift + 6.5)], "coral", "coral", gable=g, z=b)
    M = place(0, (y0 + y1) / 2, CURE + 5.0)
    R, Q = Paint(r), Print()
    gable_roof(Q, R, x0 + 0.05, x1 - 0.05, 6.1, 0.0, 4.45, "shingle", over=0.45, bare=[(CUT[0] - 0.35, CUT[1] + 0.35, -1)], step=1.53, timber=TIMBER, lath=99, end_over=0.30)
    move(P, Q, M)
    J.put(R, M)
    for z in (1.5, 3.0):
        y = y0 + 6.1 * z / 4.45 + 0.1
        J.beam((x0 + 0.2, y, CURE + 5.0 + z), (CUT[1] + 0.8, y, CURE + 5.0 + z), 0.14, 0.16, TIMBER)
    P.panel((x0 + t, y0 + t, CURE), (1, 0, 0), (0, 1, 0), [(0, 0), (x1 - x0 - 2 * t, 0), (x1 - x0 - 2 * t, y1 - y0 - 2 * t), (0, y1 - y0 - 2 * t)], "flags")
    # tie beams, and the wall plate over the open end
    for x in np.arange(x0 + 1.6, CUT[1] + 1, 3.06):
        J.beam((x, y0 + 0.2, CURE + 5.0), (x, y1 - 0.2, CURE + 5.0), 0.20, 0.24, TIMBER)
        J.beam((x, (y0 + y1) / 2, CURE + 5.0), (x, (y0 + y1) / 2, CURE + 9.3), 0.16, 0.16, TIMBER)
    J.beam((CUT[0] - 0.2, y0 + 0.3, CURE + 4.9), (CUT[1] + 0.2, y0 + 0.3, CURE + 4.9), 0.24, 0.22, TIMBER)
    for x in (CUT[0] + 3.4, CUT[0] + 6.8):
        J.beam((x, y0 + 0.3, CURE + 0.3), (x, y0 + 0.3, CURE + 4.8), 0.24, 0.24, TIMBER)
    # a partition closes off the part that is not shown
    P.panel((CUT[1] + 0.3, y1 - t, CURE), (0, -1, 0), (0, 0, 1), [(0, 0), (y1 - y0 - 2 * t, 0), (y1 - y0 - 2 * t, 5.0), ((y1 - y0) / 2 - t, 9.2), (0, 5.0)], "daub", 0.7)
    # gutters and a cistern in the corner
    tub(J, (x0 + 0.65, y0 + 0.75), (x0 + 2.0, y0 + 2.5), CURE, 0.35, "#8b7a63", "#24130b", 0.24)
    for y in np.arange(y0 + 1.6, y1 - 1.2, 2.2):
        J.box((x0 + 2.2, y - 0.09, CURE + 0.02), (CUT[1], y + 0.09, CURE + 0.09), "#4a3424")
    thing("curing_house", P)
    thing("curing_house", J)


def sugar_pots():
    """Two storeys of pots in rails, at the open end only."""
    r = seed("pots")
    J = Paint(r)
    x0, y0, y1 = CUT[0] + 0.9, -26.1, -16.0
    lanes = [y0 + 0.35 + 2.2 * i for i in range(5)]
    xs = np.arange(x0 + 0.2, CUT[1] - 0.25, 0.47)
    for story, z in enumerate((CURE + 1.35, CURE + 3.65)):
        for i, y in enumerate(lanes):
            for dy in (0.0, 0.47):
                if dy and (i > 2 or story == 0 and i > 0):
                    continue
                for x in xs[4 if i == 0 and story == 0 else 0:]:
                    pot(J, x, y + dy, z, r.choice(["#b98d55", "#caa26a", "#9b6d3a", "#d6b684"]))
            w = 0.94 if not (i > 2 or story == 0 and i > 0) else 0.47
            for q in (-0.235, w - 0.235):
                J.beam((x0 - 0.15, y + q, z - 0.14), (CUT[1] + 0.1, y + q, z - 0.14), 0.06, 0.12, PALE)
            for x in np.arange(x0 - 0.1, CUT[1], 3.2):
                for q in (-0.235, w - 0.235):
                    J.beam((x, y + q, CURE if story == 0 else z - 1.15), (x, y + q, z - 0.1), 0.09, 0.09, PALE)
            if story:
                for x in np.arange(x0 - 0.1, CUT[1], 1.6):
                    J.beam((x, y - 0.4, z - 1.2), (x, y + w, z - 1.2), 0.10, 0.12, PALE)
    for q in (0.55, 0.75, 0.95, 1.15):                       # a walk of planks on the upper floor
        J.beam((x0 - 0.2, lanes[0] + q + 0.45, CURE + 2.52), (CUT[1] + 0.1, lanes[0] + q + 0.45, CURE + 2.52), 0.18, 0.04, "#9a7e5c")
    thing("sugar_pots", J)


def cane_platform():
    r = seed("platform")
    J = Paint(r)
    x0, x1, y0, y1, z = -4.55, 4.55, -10.1, -7.1, 0.55
    for x in np.linspace(x0 + 0.15, x1 - 0.15, 6):
        for y in (y0 + 0.15, y1 - 0.15):
            J.beam((x, y, -0.2), (x, y, z), 0.16, 0.16, OLD)
        J.beam((x, y0, z - 0.02), (x, y1, z - 0.02), 0.14, 0.14, OLD)
    for y in np.arange(y0 + 0.14, y1, 0.275):
        J.beam((x0, y, z + 0.08), (x1, y, z + 0.08), 0.25, 0.05, "#927556", by=0.16)
    posts = [(x, y0) for x in np.linspace(x0, x1, 7) if abs(x) > 1.0] + [(x0, y1), (x1, y1), (x0, (y0 + y1) / 2), (x1, (y0 + y1) / 2)]
    for x, y in posts:
        J.beam((x, y, z), (x, y, z + 1.05), 0.10, 0.10, PALE)
    for q in (0.55, 0.98):                                   # the double rail, with a gap where the animals stop
        J.beam((x0, y0, z + q), (-1.5, y0, z + q), 0.06, 0.09, PALE)
        J.beam((1.5, y0, z + q), (x1, y0, z + q), 0.06, 0.09, PALE)
        for x in (x0, x1):
            J.beam((x, y0, z + q), (x, y1, z + q), 0.06, 0.09, PALE)
    for i in range(150):                                     # the heap of cut cane
        x = r.uniform(-3.6, 3.6)
        layer = r.uniform(0, 1) ** 1.3
        y = (y0 + y1) / 2 + 0.2 + r.normal(0, 0.62 * (1.15 - layer))
        zz = z + 0.16 + layer * 1.0
        a, t = r.normal(0, 0.16), r.normal(0, 0.05)
        l = r.uniform(0.7, 0.95)
        d = np.array([math.cos(a), math.sin(a), t]) * l
        x = np.clip(x, x0 + 1.05, x1 - 1.05)
        J.beam(np.array([x, y, zz]) - d, np.array([x, y, zz]) + d, 0.055, 0.055, r.choice(["#8f9a45", "#a6a852", "#7a8a3c", "#b9ab62"]), by=0.15)
    J.box((-3.5, y0 + 0.75, z + 0.1), (3.5, y1 - 0.55, z + 0.62), "#5f6a30", skip=("b",))
    thing("cane_platform", J)


def trash_heap():
    r = seed("trash")
    J = Paint(r)
    n, rings = 22, 7
    pts = []
    for i in range(rings + 1):
        q = i / rings
        for j in range(n):
            a = 2 * math.pi * j / n
            rr = 4.0 * q * (1 + 0.10 * math.sin(3 * a + 1) + 0.05 * math.sin(5 * a)) * r.uniform(0.96, 1.04)
            x, y = rr * math.cos(a), rr * math.sin(a)
            pts.append((x, y, ground(22 + x, -18 + y) - 0.05 + 2.5 * (0.5 + 0.5 * math.cos(math.pi * q)) * r.uniform(0.94, 1.05)))
    f = [(i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n) for i in range(rings) for j in range(n)]
    J.add(pts, f, [J.tone("#a08a57", 0.12) for _ in f], soft=True)
    for _ in range(900):                                     # crushed stalks, every way
        a, q = r.uniform(0, 2 * math.pi), math.sqrt(r.uniform(0, 1.08))
        x, y = 4.1 * q * math.cos(a), 4.1 * q * math.sin(a)
        z = ground(22 + x, -18 + y) + 2.5 * (0.5 + 0.5 * math.cos(math.pi * min(q, 1))) + 0.03
        d = unit([r.normal(), r.normal(), r.normal(0, 0.25) - 0.0]) * r.uniform(0.25, 0.55)
        s = unit(np.cross(d, (0, 0, 1))) * r.uniform(0.03, 0.06)
        p = np.array([x, y, z])
        J.add([p - d - s, p - d + s, p + d + [0, 0, 0.1]], [(0, 1, 2)], J.tone(r.choice(["#c9b479", "#b8a064", "#ddcb93", "#98834f"]), 0.1), leaf=True)
    thing("trash_heap", J, place(22, -18, 0))


def windmill():
    r = seed("windmill")
    P, J = Print(), Paint(r)
    n, r0, r1, high = 28, 3.5, 2.5, 8.0
    door = {n * 3 // 4 - 1, n * 3 // 4}                      # facing south
    zs = [-0.6, 0.0, 2.1, 5.0, 5.7, high]
    window = {n * 3 // 4 - 1}
    ang = lambda j: 2 * math.pi * j / n
    rad = lambda z: r0 + (r1 - r0) * max(z, 0) / high
    pts, uv, faces, inner = [], [], [], []
    for z in zs:
        for j in range(n + 1):
            pts.append((rad(z) * math.cos(ang(j)), rad(z) * math.sin(ang(j)), z))
            uv.append((3.0 * ang(j), z + 0.6))
    k = n + 1
    for i in range(len(zs) - 1):
        for j in range(n):
            if i == 1 and j in door or i == 3 and j in window:
                for a, b, c, d in ((i * k + j, i * k + j + 1, (i + 1) * k + j + 1, (i + 1) * k + j),):
                    q = [np.array(pts[w]) for w in (a, b, c, d)]
                    back = [p * [0.80, 0.80, 1] for p in q]
                    J.add(back, [(0, 1, 2, 3)], lin("#1d1613"))
                    for u, v in ((0, 1), (1, 2), (2, 3), (3, 0)):
                        if i == 1 and (u == 1 and j == min(door) or u == 3 and j == max(door)):
                            continue
                        J.add([q[u], q[v], back[v], back[u]], [(0, 1, 2, 3)], J.tone("#9c8f79", 0.05))
                continue
            faces.append((i * k + j, i * k + j + 1, (i + 1) * k + j + 1, (i + 1) * k + j))
    P.sheet(pts, faces, uv, "limewash", 1.0)
    # an arch of worked stone over the door
    for i in range(9):
        a0, a1 = math.pi * i / 9, math.pi * (i + 1) / 9
        c = J.tone("#a4967e", 0.10)
        q = [(s * math.cos(a), -rad(2.0) - 0.07, 1.85 + s * math.sin(a) * 0.9) for s, a in ((0.80, a0), (1.12, a0), (1.12, a1), (0.80, a1))]
        J.add(q, [(0, 1, 2, 3)], c)
        J.add([q[1], (q[1][0], q[1][1] + 0.35, q[1][2]), (q[2][0], q[2][1] + 0.35, q[2][2]), q[2]], [(3, 2, 1, 0)], c * 0.9)
    J.lathe([(r1 + 0.02, high - 0.02), (r1 + 0.16, high), (r1 + 0.16, high + 0.16), (r1 - 0.2, high + 0.18)], n, (0, 0, 0), ["#6b5545"] * 4, soft=False)
    # the cap: boat-shaped, its ridge along the wind, clad in shingles
    a, b = 3.0, 2.55                                          # half length and half width
    ribs = []
    for i in range(9):
        t = -1 + 2 * i / 8
        w = b * math.sqrt(max(0.0, 1 - (abs(t) * 0.93) ** 2.6))
        ridge = 2.15 + 0.30 * t                              # higher at the sails
        ribs.append([(t * a, w * math.cos(math.radians(g)), high + 0.17 + ridge * (math.sin(math.radians(g)) ** 0.85 if g not in (0, 180) else 0) * (0.62 + 0.38 * (1 - abs(t) ** 3))) for g in (0, 30, 60, 90, 120, 150, 180)])
    pts = [p for q in ribs for p in q]
    uv = [(i * 0.75, j * 0.62) for i in range(9) for j in range(7)]
    f = [(i * 7 + j, i * 7 + j + 1, (i + 1) * 7 + j + 1, (i + 1) * 7 + j)[::-1] for i in range(8) for j in range(6)]
    P.sheet(pts, [q[::-1] for q in f], uv, "shingle", 1.0)
    J.add(ribs[0], [tuple(range(7))], lin("#6f5c49"))
    J.add(ribs[8], [tuple(range(7))[::-1]], lin("#6f5c49"))
    # the shaft and four lattice sails, facing east into the trade wind
    hub = np.array([3.75, 0, high + 1.35])
    ax = unit([1, 0, 0.10])
    J.tube([hub - ax * 1.6, hub + ax * 0.25], [0.24, 0.24], 10, "#5b4838")
    J.box(hub - [0.22, 0.3, 0.3], hub + [0.16, 0.3, 0.3], "#4c3c30")
    u0, v0 = np.array([0, 1.0, 0]), np.cross(ax, (0, 1.0, 0))
    v0 = v0 if v0[2] > 0 else -v0
    for i in range(4):
        g = math.radians(90 * i + 28)
        d, s = u0 * math.cos(g) + v0 * math.sin(g), -u0 * math.sin(g) + v0 * math.cos(g)
        o = hub + ax * (0.10 if i % 2 else -0.06)
        tw = lambda q: s * math.cos(q) + ax * math.sin(q)
        J.beam(o, o + d * 7.0, 0.16, 0.20, "#7d654c", up=ax)
        e = 1.75
        for q in np.linspace(1.3, 6.9, 12):
            w = tw(0.36 - 0.045 * q)
            J.beam(o + d * q - w * 0.35, o + d * q + w * e, 0.05, 0.05, "#8c7357", up=ax, ends=False)
        for w in (0.55, 1.15, e):
            J.beam(o + d * 1.3 + tw(0.36 - 0.045 * 1.3) * w, o + d * 6.9 + tw(0.36 - 0.045 * 6.9) * w, 0.05, 0.05, "#8c7357", up=ax, ends=False)
        cloth = [o + d * q + tw(0.36 - 0.045 * q) * w - ax * (0.05 - 0.10 * math.sin(math.pi * (w - 0.1) / 1.65)) for q in np.linspace(1.35, 6.8, 5) for w in (0.12, 0.65, 1.2, 1.72)]
        f = [(k * 4 + j, k * 4 + j + 1, k * 4 + j + 5, k * 4 + j + 4) for k in range(4) for j in range(3)]
        J.add(cloth, f, [J.tone("#d9ccb0", 0.03) for _ in f], leaf=True)
    # the tail pole that turns the cap, with its props, and a wheel on the ground
    foot = np.array([-9.2, 0, 0.62])
    J.beam((-1.6, 0, high + 0.75), foot + [-0.4, 0, -0.05], 0.22, 0.24, "#6b5545")
    for s in (-1, 1):
        J.beam((0.2, s * 2.45, high + 0.25), foot + [0.9, s * 0.1, 0.45], 0.13, 0.14, "#75604c")
    wheel(J, foot + [0.05, 0.32, 0], 0.62, spokes=6)
    J.beam(foot + [0.05, -0.15, 0], foot + [0.05, 0.45, 0], 0.10, 0.10, "#5b4838")
    m = place(MILL[0], MILL[1], 3.0)
    Q, K = Print(), Paint(r)
    move(Q, P, m)
    K.put(J, m)
    thing("windmill", Q)
    thing("windmill", K)


# ---------------------------------------------------------------- the fields

def cane_tile(r, size, high, blades, body, c_low, c_high, dry=0.1):
    """A square of tall cane: a dark mass with many small arching blades above it."""
    J = Paint(r)
    n = 5
    g = np.linspace(-size / 2, size / 2, n + 1)
    z = {(i, j): body * r.uniform(0.84, 1.12) for i in range(n + 1) for j in range(n + 1)}
    pts = [(g[i], g[j], z[i % n, j % n]) for i in range(n + 1) for j in range(n + 1)]
    f = [(i * (n + 1) + j, (i + 1) * (n + 1) + j, (i + 1) * (n + 1) + j + 1, i * (n + 1) + j + 1) for i in range(n) for j in range(n)]
    J.add(pts, f, [J.tone("#4b5524", 0.12) for _ in f])
    c0, c1 = lin(c_low), lin(c_high)
    rows = np.arange(-size / 2 + 0.3, size / 2, 0.6)
    for i in range(blades):
        x = rows[i % len(rows)] + r.normal(0, 0.10)
        y = r.uniform(-size / 2, size / 2)
        a = r.uniform(0, 2 * math.pi)
        lift = r.uniform(0.7, 1.9)
        d = [math.cos(a), math.sin(a), lift]
        k = r.uniform(0, 1)
        lo, hi = c0 * r.uniform(0.8, 1.15), mix(c0, c1, 0.4 + 0.6 * k)
        if r.uniform() < dry:
            lo, hi = lin("#8d7a45"), lin("#c2ad6c")
        J.blade((x, y, body * r.uniform(0.85, 1.05)), d, r.uniform(0.9, 1.45) * high / 2.4, r.uniform(0.09, 0.16), r.uniform(0.4, 1.1), lo, hi)
    return J


def cane_edge(r, size, high, body):
    """The side of a field of ripe cane, facing south: the stalks can be seen."""
    J = Paint(r)
    J.add([(-size / 2, 0.42, 0), (size / 2, 0.42, 0), (size / 2, 0.30, body), (-size / 2, 0.30, body)], [(0, 1, 2, 3)], [[lin("#241c10"), lin("#241c10"), lin("#414a20"), lin("#414a20")]])
    for i in range(int(size * 7)):
        x, y = r.uniform(-size / 2, size / 2), r.uniform(-0.12, 0.34)
        lean = r.normal(0, 0.10, 2)
        h = r.uniform(1.4, 1.85) * high / 2.4
        c = lin(r.choice(["#a5a24a", "#b7ad58", "#8f9a45", "#a8894a"]))
        w = 0.035
        J.add([(x - w, y, 0), (x + w, y, 0), (x + lean[0] + w * 0.8, y + lean[1], h), (x + lean[0] - w * 0.8, y + lean[1], h)], [(0, 1, 2, 3)], [[c * 0.7, c * 0.7, c, c]], leaf=True)
    for i in range(int(size * 9)):
        x, y, z = r.uniform(-size / 2, size / 2), r.uniform(-0.2, 0.3), r.uniform(0.5, 1.0) * body
        a = r.uniform(math.pi * 1.05, math.pi * 1.95)
        old = r.uniform() < 0.45 * (1.35 - z / body)
        c0, c1 = (lin("#8a7440"), lin("#bfa566")) if old else (lin("#66782f"), lin("#a9b554"))
        J.blade((x, y, z), (math.cos(a) * 0.8, math.sin(a) * 0.8, r.uniform(0.1, 1.4)), r.uniform(0.7, 1.25) * high / 2.4, r.uniform(0.08, 0.14), r.uniform(0.7, 1.4), c0 * r.uniform(0.8, 1.1), c1)
    return J


def lay(name, box, size, make, kinds, high, sides=True):
    """Cover a field with squares of the same few meshes, and stand edges round it."""
    x0, x1, y0, y1 = box
    nx, ny = round((x1 - x0) / size), round((y1 - y0) / size)
    sx, sy = (x1 - x0) / nx, (y1 - y0) / ny
    r = seed(name + "lay" + str(box))
    obj = name
    shapes = {}
    for i in range(nx):
        for j in range(ny):
            edge = ("w" if i == 0 else "e" if i == nx - 1 else "") + ("s" if j == 0 else "n" if j == ny - 1 else "")
            k = int(r.integers(kinds)) if not edge else 0
            key = f"{name}_{k}_{edge}"
            if key not in shapes:
                shapes[key] = make(seed(key))
            x, y = x0 + (i + 0.5) * sx, y0 + (j + 0.5) * sy
            m = slope_at(x, y, place(scale=1) @ np.diag([sx / size, sy / size, 1, 1]))
            thing(obj, shapes[key], m, share=key)
    if not sides:
        return
    for side, turn in (("s", 0), ("e", 90), ("n", 180), ("w", 270)):
        n, s = (nx, sx) if side in "sn" else (ny, sy)
        for i in range(n):
            key = f"{name}_edge{i % 2}_{side}"
            if key not in shapes:
                shapes[key] = cane_edge(seed(key), size, high, high * 0.70)
            t = (i + 0.5) * s
            x, y = {"s": (x0 + t, y0), "e": (x1, y0 + t), "n": (x0 + t, y1), "w": (x0, y0 + t)}[side]
            thing(obj, shapes[key], slope_at(x, y, place(turn=turn) @ np.diag([s / size, 1, 1, 1])), share=key)


def fields():
    ripe = lambda r: cane_tile(r, 5.0, 2.4, 300, 1.68, "#5c7029", "#b2b957", 0.10)
    lay("cane_ripe", FIELDS["cane_ripe"], 5.0, ripe, 4, 2.4)
    lay("cane_ripe", FIELDS["cane_ripe_2"], 5.0, ripe, 4, 2.4)

    def half(r):
        J = Paint(r)
        for x in np.arange(-2.4, 2.5, 0.6):
            for y in np.arange(-2.5, 2.5, 0.72):
                p = np.array([x + r.normal(0, 0.04), y + r.normal(0, 0.08), 0])
                for i in range(4):
                    a = r.uniform(0, 2 * math.pi)
                    c = lin("#6b8a30") * r.uniform(0.8, 1.15)
                    J.blade(p, (math.cos(a) * 0.75, math.sin(a) * 0.45, r.uniform(1.1, 2.6)), r.uniform(0.85, 1.3), r.uniform(0.08, 0.13), r.uniform(0.3, 0.9), c * 0.6, mix(c, lin("#c0cc62"), 0.6))
        return J
    lay("cane_half_grown", FIELDS["cane_half_grown"], 5.0, half, 3, 1.2, sides=False)

    def young(r):
        J = Paint(r)
        for x in np.arange(-2.4, 2.5, 0.6):
            for y in np.arange(-2.5, 2.5, 0.46):
                if r.uniform() < 0.07:
                    continue
                p = np.array([x + r.normal(0, 0.025), y + r.normal(0, 0.06), -0.02])
                for i in range(3):
                    a = r.uniform(0, 2 * math.pi)
                    d = np.array([math.cos(a) * 0.55, math.sin(a) * 0.55, 1]) * r.uniform(0.22, 0.38)
                    s = np.array([-math.sin(a), math.cos(a), 0]) * 0.035
                    J.add([p - s, p + s, p + d], [(0, 1, 2)], [[lin("#5f7a2c"), lin("#5f7a2c"), lin("#a9bf55")]], leaf=True)
        return J
    lay("cane_young", FIELDS["cane_young"], 5.0, young, 3, 0.3, sides=False)

    def cut(r):
        J = Paint(r)
        for x in np.arange(-2.4, 2.5, 0.6):
            for y in np.arange(-2.5, 2.5, 0.42):
                p = np.array([x + r.normal(0, 0.03), y + r.normal(0, 0.07), 0])
                c = J.tone("#c9bd82", 0.15)
                for q in ((0.05, 0), (-0.03, 0.05)):
                    b = p + [q[0], q[1], 0]
                    J.add([b + [-0.035, -0.02, -0.02], b + [0.035, -0.02, -0.02], b + [0.0, 0.0, 0.16]], [(0, 1, 2)], c, leaf=True)
        for _ in range(110):                                 # stripped leaves on the ground
            a = r.uniform(0, 2 * math.pi)
            p = np.array([r.uniform(-2.5, 2.5), r.uniform(-2.5, 2.5), 0.03])
            d = np.array([math.cos(a), math.sin(a), 0.08]) * r.uniform(0.35, 0.7)
            s = np.array([-math.sin(a), math.cos(a), 0]) * 0.045
            J.add([p - s, p + s, p + d], [(0, 1, 2)], J.tone(r.choice(["#c8b270", "#b09a5a", "#9aa050"]), 0.12), leaf=True)
        return J
    lay("cane_cut", FIELDS["cane_cut"], 5.0, cut, 3, 0.15, sides=False)
    r = seed("bundles")
    for k in range(3):
        J = Paint(r)
        for i in range(3):
            bundle(J, (-0.8, -0.3 + 0.3 * i, 0.13 + 0.17 * (i == 1)), (0.8, -0.3 + 0.3 * i + r.normal(0, 0.05), 0.13 + 0.17 * (i == 1)), 0.13)
        for i in range(5):
            x, y = 13.6 + 3.7 * k + r.normal(0, 0.3), -51.5 + 5.2 * i + r.normal(0, 0.5)
            if far(np.array([x]), np.array([y]), ROAD)[0] > 1.9:
                thing("cane_cut", J, slope_at(x, y, np.eye(4)), share=f"bundle{k}")


def provision():
    r = seed("provision")
    n = 0

    def mounds(J, w, h, crop):
        for x in np.arange(-w / 2 + 0.5, w / 2 - 0.2, 1.0):
            for y in np.arange(-h / 2 + 0.5, h / 2 - 0.2, 1.0):
                if r.uniform() < 0.10:
                    continue
                p = np.array([x + r.normal(0, 0.10), y + r.normal(0, 0.10), 0])
                kind = crop if crop != "mixed" else r.choice(["maize", "cassava", "vine", "yam", "vine"])
                if kind != "maize":
                    J.lathe([(0.42, -0.05), (0.24, 0.16), (0.02, 0.22)], 5, p, ["#6e4d33", "#7c5a3c", "#87643f"])
                if kind == "maize":
                    for _ in range(1):
                        q = p + [r.normal(0, 0.14), r.normal(0, 0.14), 0]
                        t = r.uniform(1.45, 1.85)
                        J.beam(q, q + [0, 0, t], 0.045, 0.045, "#93a04a", ends=False)
                        for i in range(5):
                            a = i * 2.6 + r.uniform(-0.4, 0.4)
                            J.blade(q + [0, 0, t * (0.22 + 0.12 * i)], (math.cos(a), math.sin(a), 0.9), 0.66, 0.11, 1.0, lin("#5f7a2e"), lin("#a6b456"))
                        J.add([q + [-0.05, 0, t], q + [0.05, 0, t], q + [0.02, 0.02, t + 0.26]], [(0, 1, 2)], lin("#cdb26c"), leaf=True)
                elif kind == "cassava":
                    t = r.uniform(0.7, 1.1)
                    J.beam(p, p + [0.05, 0, t], 0.035, 0.035, "#8a6d50", ends=False)
                    for i in range(6):
                        a = i * 2.4
                        J.blade(p + [0.04, 0, t * r.uniform(0.7, 1)], (math.cos(a), math.sin(a), 0.35), 0.45, 0.17, 0.5, lin("#4f6b2c"), lin("#84994a"))
                elif kind == "yam":
                    J.beam(p, p + [0, 0, 1.5], 0.04, 0.04, "#9a8260", ends=False)
                    for i in range(7):
                        a, z = i * 2.4, 0.2 + 0.17 * i
                        J.blade(p + [0, 0, z], (math.cos(a), math.sin(a), 0.2), 0.27, 0.20, 0.5, lin("#547030"), lin("#8aa24c"))
                else:
                    for i in range(6):
                        a = i * 2.4 + r.uniform(-0.3, 0.3)
                        J.blade(p + [0, 0, 0.16], (math.cos(a), math.sin(a), 0.12), r.uniform(0.35, 0.55), 0.22, 0.45, lin("#4e6a2e"), lin("#93a552"))
    for k, crop in enumerate(("mixed", "mixed", "maize")):
        J = Paint(r)
        mounds(J, 4.5, 4.4, crop)
        for x, y, w, h in BEDS[k::3]:
            thing("provision_ground", J, slope_at(x, y, np.diag([w / 4.5, h / 4.4, 1, 1])), share=f"bed{k}")
    crops = {}
    for i in range(5):
        for j in range(3):
            crop = ("vine", "maize", "cassava", "yam", "vine", "cassava", "maize", "vine")[(i * 2 + j * 3) % 8]
            if crop not in crops:
                crops[crop] = Paint(r)
                mounds(crops[crop], 5, 5, crop)
            thing("provision_ground", crops[crop], slope_at(-85 + 5 * i, -5 + 5 * j, np.eye(4)), share=f"plot_{crop}")


# ---------------------------------------------------------------- where people lived

def small_house(r, k):
    """Sticks and earth under a thatch of leaves, about 3.6 by 2.4 m."""
    P, J = Print(), Paint(r)
    lx, ly = (3.6, 2.4) if k != 3 else (3.9, 2.5)
    a, b, h, d, t = lx / 2, ly / 2, 1.6, 0.35, 0.14
    door = 1.25 if k % 2 == 0 else 1.75
    holes = [(door, d, door + 0.75, d + 1.45)]
    if k != 1:
        holes.append((lx - 0.95 if k % 2 == 0 else 0.45, d + 0.75, lx - 0.5 if k % 2 == 0 else 0.9, d + 1.15))
    wall(P, J, (-a, -b), (a, -b), h + d, t, holes, "daub", "daub", stone="#7d6046", z=-d)
    wall(P, J, (a, -b), (a, b), h + d, t, [], "daub", "daub", gable=1.05, stone="#7d6046", z=-d)
    wall(P, J, (a, b), (-a, b), h + d, t, [(1.3, d + 0.75, 1.75, d + 1.15)], "daub", "daub", stone="#7d6046", z=-d)
    wall(P, J, (-a, b), (-a, -b), h + d, t, [], "daub", "daub", gable=1.05, stone="#7d6046", z=-d)
    gable_roof(P, J, -a + 0.05, a - 0.05, b, h, 2.72, "thatch", over=0.5, thick=0.15, step=1.2, timber=OLD, lath=99, end_over=0.38)
    shaggy(J, -a + 0.05, a - 0.05, b, h, 2.72, over=0.5, end_over=0.38, n=5)
    for x in (-a, a):
        for y in (-b, b):
            J.beam((x, y, -d), (x * 1.0, y, h + 0.05), 0.12, 0.12, "#6b543f")
    x = -a + door
    J.box((x - 0.05, -b - 0.03, 0), (x + 0.02, -b + 0.1, 1.5), "#5f4a37")
    J.box((x + 0.73, -b - 0.03, 0), (x + 0.80, -b + 0.1, 1.5), "#5f4a37")
    J.beam((x + 0.02, -b - 0.02, 0.72), (x - 0.42, -b - 0.55, 0.72), 0.04, 1.36, "#8a6f52")
    if k == 0:                                               # a bench by the door
        J.box((x + 1.0, -b - 0.42, 0.34), (x + 1.95, -b - 0.12, 0.40), "#92755a")
        for q in (1.1, 1.85):
            J.box((x + q, -b - 0.36, 0), (x + q + 0.07, -b - 0.18, 0.34), "#7d6249")
    if k == 1:                                               # a water jar
        J.lathe([(0.08, 0), (0.19, 0.16), (0.20, 0.30), (0.10, 0.42), (0.13, 0.47)], 9, (x + 1.15, -b - 0.35, 0), ["#8a4e33", "#9c5a3a", "#a86644", "#9c5a3a", "#b0704c"])
    if k == 2:                                               # poles leaning on the wall
        for q in range(4):
            J.beam((a + 0.45, -0.7 + 0.16 * q, 0), (a + 0.05, -0.5 + 0.17 * q, 1.5), 0.04, 0.04, "#8f7a58")
    return P, J


def quarters():
    made = {}
    for x, y, turn, k in HOUSES:
        way = round(turn / 45)
        if (k, way) not in made:
            made[k, way] = small_house(seed(f"house{k}"), k)
        P, J = made[k, way]
        m = place(x, y, ground(x, y) + 0.03, turn)
        thing("quarters", P, m, share=f"house{k}_{way}_print")
        thing("quarters", J, m, share=f"house{k}_{way}_paint")
    r = seed("fires")
    J = Paint(r)                                             # a cooking place: three stones, a pot, ashes
    for i in range(3):
        a = 2.1 * i + 0.4
        p = np.array([0.24 * math.cos(a), 0.24 * math.sin(a), 0])
        J.lathe([(0.12, -0.03), (0.13, 0.08), (0.06, 0.16), (0.01, 0.17)], 6, p, ["#7d7468"] * 4)
    J.lathe([(0.05, 0.15), (0.17, 0.22), (0.19, 0.34), (0.14, 0.42), (0.16, 0.45)], 10, (0, 0, 0), ["#3c302b", "#4a3a33", "#4f3f37", "#4a3a33", "#57463d"])
    J.lathe([(0.14, 0.40), (0.01, 0.41)], 10, (0, 0, 0), ["#a98d58", "#b89c62"])
    for i in range(5):
        a = 1.26 * i
        J.beam((0.12 * math.cos(a), 0.12 * math.sin(a), 0.05), (0.52 * math.cos(a), 0.52 * math.sin(a), 0.04), 0.05, 0.05, "#5b4636", by=0.2)
    for x, y in FIRES:
        thing("quarters", J, place(x, y, ground(x, y)), share="cooking_place")


def plantains():
    r = seed("grove")
    kinds = [plantain(seed(f"plantain{k}"), 3.5) for k in range(4)]
    spots = []
    while len(spots) < 40:
        x, y = r.uniform(-41.5, -18.5), r.uniform(33.5, 46.5)
        if all(math.hypot(x - a, y - b) > 2.2 for a, b in spots) or r.uniform() < 0.02:
            spots.append((x, y))
    for i, (x, y) in enumerate(spots):
        thing("plantain_grove", kinds[i % 4], place(x, y, ground(x, y), 0, r.uniform(0.86, 1.14)), share=f"plantain{i % 4}")


def trees():
    kinds = [tree(seed("treeA"), 15.5, 5.6, 1.05, "#3f5526", "#8a9a48", 7, 46, 0.55), tree(seed("treeB"), 11.5, 5.2, 0.8, "#48602a", "#9aa650", 7, 42, 0.42),
             tree(seed("treeC"), 9.5, 4.0, 0.6, "#4b5c2c", "#a0a056", 6, 40, 0.40)]
    spots = [(-90.5, -44, 0, 1), (-84, -50, 1, 1.05), (-88, -56.5, 0, 0.93), (-79, -57.5, 2, 1.1), (-73, -63.5, 0, 1.03), (-81, -65, 1, 1), (-66, -57, 1, 0.92), (-64, -67.5, 0, 0.9), (-73, -47.5, 2, 1),
             (-90, -67, 2, 1.12), (-57, -70, 2, 1.05), (-76, -71, 0, 0.85), (-90.5, -33, 2, 0.95), (-68, -72, 1, 0.8), (-55, -62.5, 2, 0.85), (-83, -38.5, 2, 0.8),
             (70.5, 50.5, 1, 1), (53.0, 50.0, 2, 1.05), (70.6, 34.5, 2, 1.0), (-59.0, 30.8 + 9.4, 1, 0.88), (-46.5, 26.0, 2, 1.0)]
    for x, y, k, s in spots:
        thing("trees", kinds[k], place(x, y, ground(x, y), 0, s), share=f"tree{k}")


def planter_house():
    r = seed("planter")
    P, J = Print(), Paint(r)
    # drawn with its front to -y, then turned to face west
    lx, ly, h, d = 12.0, 8.0, 5.5, 0.8
    a, b, t = lx / 2, ly / 2, 0.55
    front = [(x, d + z, x + 1.0, d + z + 1.35) for x in (1.3, 3.5, 7.5, 9.7) for z in (0.95, 3.6)] + [(5.4, d, 6.6, d + 2.25), (5.5, d + 3.6, 6.5, d + 4.95)]
    side = [(x, d + z, x + 0.95, d + z + 1.3) for x in (1.8, 5.2) for z in (0.95, 3.6)]
    back = [(x, d + z, x + 1.0, d + z + 1.35) for x in (1.5, 5.5, 9.5) for z in (0.95, 3.6)]
    wall(P, J, (-a, -b), (a, -b), h + d, t, front, "limewash", "smoke", z=-d)
    wall(P, J, (a, -b), (a, b), h + d, t, side, "limewash", "smoke", gable=4.3, z=-d)
    wall(P, J, (a, b), (-a, b), h + d, t, back, "limewash", "smoke", z=-d)
    wall(P, J, (-a, b), (-a, -b), h + d, t, side, "limewash", "smoke", gable=4.3, z=-d)
    P.panel((-a + 0.5, -b + 0.5, 0.05), (1, 0, 0), (0, 1, 0), [(0, 0), (lx - 1, 0), (lx - 1, ly - 1), (0, ly - 1)], "flags", 0.5)
    J.box((-a + 0.5, -b + 0.5, 2.95), (a - 0.5, b - 0.5, 3.1), "#5f4a38")
    gable_roof(P, J, -a - 0.0, a + 0.0, b, h, 9.75, "shingle", over=0.45, step=1.5, timber=OLD, lath=99, end_over=0.2)
    for n, at, u, holes in (((0, -1), (-a, -b), (1, 0), front), ((1, 0), (a, -b), (0, 1), side), ((0, 1), (a, b), (-1, 0), back), ((-1, 0), (-a, b), (0, -1), side)):
        for x0, z0, x1, z1 in holes:
            if z0 <= d:
                continue
            for s, x in ((-1, x0), (1, x1)):                 # shutters folded back
                w = (x1 - x0) / 2
                p = np.array([at[0] + u[0] * (x + s * w / 2) + n[0] * 0.05, at[1] + u[1] * (x + s * w / 2) + n[1] * 0.05, 0])
                J.beam(p + [0, 0, z0 - d], p + [0, 0, z1 - d], w * 0.94, 0.05, "#6f5a45", up=(n[0], n[1], 0))
            p = np.array([at[0] + u[0] * (x0 + x1) / 2 + n[0] * 0.05, at[1] + u[1] * (x0 + x1) / 2 + n[1] * 0.05, z0 - d - 0.07])
            q = np.array([u[0], u[1], 0]) * ((x1 - x0) / 2 + 0.1)
            J.beam(p - q, p + q, 0.2, 0.13, "#b5a88f")
    for x in (-0.6, 0.6):
        J.box((x - 0.12, -b - 0.07, 0), (x + 0.12, -b + 0.05, 2.4), "#b5a88f")
    J.box((-0.72, -b - 0.10, 2.28), (0.72, -b + 0.05, 2.5), "#b5a88f")
    J.box((-0.58, -b + 0.38, 0.0), (0.58, -b + 0.44, 2.25), "#5c4433")
    J.box((-1.1, -b - 0.9, -d), (1.1, -b, -0.02), "#a99c86")
    J.box((-1.1, -b - 1.3, -d), (1.1, -b - 0.9, -0.2), "#a99c86")
    J.box((a - 1.7, -0.6, 7.0), (a - 0.5, 0.6, 11.2), "#b3a68e")
    J.box((a - 1.8, -0.7, 11.2), (a - 0.4, 0.7, 11.45), "#a0937c")
    for s in (-1,):                                          # the gutter that catches rain, and its butt
        y = s * (b + 0.52)
        J.beam((-a - 0.2, y, h - 0.35), (a + 0.2, y, h - 0.45), 0.16, 0.12, "#6d5846")
        J.beam((a - 0.2, y, h - 0.45), (a - 0.2, -b - 0.12, 1.2), 0.09, 0.09, "#6d5846")
        J.lathe([(0.36, -0.3), (0.45, 0.45), (0.38, 1.05), (0.33, 1.05), (0.33, 0.95), (0.01, 0.95)], 12, (a - 0.2, -b - 0.55, 0), ["#7b6048", "#8b6e53", "#7b6048", "#5b4838", "#3f4a42", "#46534a"])
    # a low walled yard in front
    y0 = -b - 4.0
    for p, q in (((-a - 0.5, -b), (-a - 0.5, y0)), ((a + 0.5, y0), (a + 0.5, -b)), ((-a - 0.5, y0), (-1.1, y0)), ((1.1, y0), (a + 0.5, y0))):
        p, q = np.array([*p, 0.0]), np.array([*q, 0.0])
        n = max(1, round(np.linalg.norm(q - p) / 1.6))
        for i in range(n):
            u, v = p + (q - p) * i / n, p + (q - p) * (i + 1) / n
            J.beam(u + [0, 0, 0.0], v + [0, 0, 0.0], 0.38, 1.9, "#b5a88f", by=0.06, up=(0, 0, 1))
    for x in (-1.1, 1.1):
        J.box((x - 0.25, y0 - 0.25, -0.9), (x + 0.25, y0 + 0.25, 1.35), "#b9ac95")
    m = place(62, 42, 2.55, -90)
    Q, K = Print(), Paint(r)
    move(Q, P, m)
    K.put(J, m)
    thing("planter_house", Q)
    thing("planter_house", K)


def pond():
    r = seed("pond")
    J = Paint(r)
    n = 40
    ring = lambda q: [(POND[0] + q * 9 * k * math.cos(a), POND[1] + q * 6 * k * math.sin(a), -6.28) for a in np.linspace(0, 2 * math.pi, n, endpoint=False)
                      for k in [1 + 0.10 * math.sin(2 * math.atan2(6 * math.sin(a), 9 * math.cos(a)) + 0.6) + 0.07 * math.sin(3 * math.atan2(6 * math.sin(a), 9 * math.cos(a)) + 2.0) + 0.04 * math.sin(5 * math.atan2(6 * math.sin(a), 9 * math.cos(a)))]]
    pts = ring(1.10) + ring(0.8) + ring(0.4) + [(POND[0], POND[1], -6.28)]
    c = [lin("#6f7552"), lin("#5a6b5c"), lin("#4c6159"), lin("#475c57")]
    f, fc = [], []
    for i in range(2):
        for j in range(n):
            f.append((i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j))
            fc.append([c[i], c[i], c[i + 1], c[i + 1]])
    for j in range(n):
        f.append((2 * n + j, 2 * n + (j + 1) % n, 3 * n))
        fc.append([c[2], c[2], c[3]])
    J.add(pts, f, fc, soft=True)
    thing("pond", J)
    J = Paint(r)
    line = [(-46.5, -14.5), (-41.8, -12.5), (-40.5, -8.0), (-42.0, -3.5), (-46.8, -1.6)]
    rails(J, line, lambda x, y: ground(x, y), posts=1.9)
    for _ in range(70):                                      # paving where the cattle drink
        x, y = r.uniform(-45.6, -41.6), r.uniform(-12.0, -4.2)
        e = float(pond_edge(np.array([x]), np.array([y]))[0])
        if 0.94 < e < 1.42:
            z = ground(x, y)
            s = r.uniform(0.28, 0.5)
            a0 = r.uniform(0, 1)
            p = [(x + s * math.cos(a0 + w), y + s * 0.8 * math.sin(a0 + w), max(z, -6.34) + 0.07) for w in np.linspace(0, 2 * math.pi, 6, endpoint=False)]
            J.add(p, [tuple(range(6))], J.tone("#a89c84", 0.12))
    thing("pond", J)


def cattle_pen():
    r = seed("pen")
    J = Paint(r)
    x0, x1, y0, y1 = PEN
    rails(J, [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0 + 7.0)], ground, posts=2.0, high=1.35, bars=(0.40, 0.80, 1.20))
    rails(J, [(x0, y0), (x0, y0 + 4.0)], ground, posts=2.0, high=1.35, bars=(0.40, 0.80, 1.20))
    n = 12                                                   # the dung heap
    at = (x1 - 2.6, y0 + 2.4)
    pts = []
    for q, z in ((1.0, 0.0), (0.8, 0.5), (0.45, 0.95), (0.05, 1.1)):
        for j in range(n):
            a = 2 * math.pi * j / n
            k = 1.9 * q * r.uniform(0.9, 1.1)
            x, y = at[0] + k * math.cos(a), at[1] + k * 0.85 * math.sin(a)
            pts.append((x, y, ground(x, y) - 0.03 + z * r.uniform(0.9, 1.1)))
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(3) for j in range(n)]
    J.add(pts, f, [J.tone("#5a432f", 0.15) for _ in f], soft=True)
    J.lathe([(0.3, 0), (0.32, 0.45), (0.27, 0.45), (0.27, 0.3), (0.01, 0.3)], 4, (24.0, -1.2, ground(24, -1.2)), ["#7b6048"] * 5, soft=False)
    thing("cattle_pen", J)


# ---------------------------------------------------------------- beasts, carts and people

HIDES = ["#8a5636", "#a87d52", "#6e4630", "#b7946a", "#7d5a40", "#94633f"]


def cattle():
    for i in range(5):                                       # on the ring, counter-clockwise from above
        a = math.radians(45 * i + 6)
        r = seed(f"ox{i}")
        J = beast(r, "ox", HIDES[i], step=(0.16, -0.14, 0.12, -0.17, 0.15)[i])
        J.beam((0.62, -0.42, 1.22), (0.62, 0.42, 1.22), 0.08, 0.09, "#7d654c")          # a yoke
        J.beam((0.55, 0.34, 1.18), (-0.98, 0.05, 1.05), 0.03, 0.03, "#b7a27a", ends=False)
        J.beam((0.55, -0.34, 1.18), (-0.98, -0.05, 1.05), 0.03, 0.03, "#b7a27a", ends=False)
        arm = math.radians(45 * i) - a
        J.beam((-0.98, 0, 1.05), (5.77 * math.sin(-arm) * -1.0, 0.0, 1.30), 0.04, 0.04, "#8a6d50")
        thing("mill_cattle", J, place(5.77 * math.cos(a + 0.16), 5.77 * math.sin(a + 0.16), 0.0, math.degrees(a + 0.16) + 90))
    spots = [(26.5, -4.2, 200, 0), (31.5, -3.0, 165, 1), (34.5, -7.0, 70, 0), (28.0, -8.8, 20, 1), (25.2, -9.6, 100, 0), (31.0, -9.4, 335, 0)]
    for i, (x, y, turn, graze) in enumerate(spots):
        thing("mill_cattle", beast(seed(f"pen{i}"), "ox", HIDES[(i * 2 + 1) % 6], step=0.02, graze=graze), slope_at(x, y, place(turn=turn)))


def cart():
    r = seed("cart")
    J = Paint(r)
    z = 0.86
    J.box((-1.2, -0.62, z), (1.2, 0.62, z + 0.07), "#8a6f52")
    for s in (-1, 1):
        J.beam((-1.35, s * 0.55, z - 0.05), (1.4, s * 0.55, z - 0.05), 0.09, 0.12, OLD)
        for x in np.linspace(-1.1, 1.1, 5):
            J.beam((x, s * 0.60, z), (x * 1.04, s * 0.74, z + 0.85), 0.05, 0.05, "#7b6048")
        for q in (0.35, 0.72):
            J.beam((-1.2, s * (0.60 + 0.16 * q), z + q), (1.2, s * (0.60 + 0.16 * q), z + q), 0.04, 0.06, "#7b6048")
        wheel(J, (-0.05, s * 0.86, 0.65), 0.65, spokes=10)
    J.beam((-0.05, -0.95, 0.65), (-0.05, 0.95, 0.65), 0.12, 0.12, OLD)
    J.beam((1.2, 0, z - 0.02), (3.9, 0, 1.12), 0.10, 0.12, OLD)
    J.beam((3.62, -0.95, 1.30), (3.62, 0.95, 1.30), 0.12, 0.12, "#7d654c")
    canopy(J, (0, 0, z + 0.55), (1.15, 0.66, 0.55), "#5c6f2c", "#a3ad54", 40, leaf=0.25)
    for i in range(190):                                     # cane tops, heaped loose
        x, y = r.uniform(-1.2, 1.2), r.uniform(-0.62, 0.62)
        zz = z + 0.55 + 0.55 * (1 - (x / 1.4) ** 2) * (1 - (y / 0.95) ** 2) * r.uniform(0.5, 1.1)
        a = r.uniform(0, 2 * math.pi)
        J.blade((x, y, zz), (math.cos(a), math.sin(a), r.uniform(-0.1, 0.5)), r.uniform(0.6, 1.0), 0.09, 0.8, lin("#5f7630"), lin("#b0b85c") * r.uniform(0.8, 1.1))
    for s, h in ((-1, 1), (1, 4)):
        J.put(beast(seed(f"draught{s}"), "ox", HIDES[h], step=0.12 * s), place(3.0, s * 0.58, 0))
    thing("cane_cart", J, slope_at(10.1, -20.5, place(turn=97)))


def asses():
    spots = [(15.6, -33.2, 118), (13.0, -28.2, 114), (10.6, -16.2, 100), (6.2, -11.9, 158)]
    for i, (x, y, turn) in enumerate(spots):
        r = seed(f"ass{i}")
        J = beast(r, "ass", ["#8b8078", "#7a6f66", "#968a7c", "#6f635b"][i], step=(0.12, -0.10, 0.11, 0.0)[i])
        J.box((-0.28, -0.20, 1.06), (0.28, 0.20, 1.14), "#7b5f45")
        for s in (-1, 1):
            for x1 in (-0.2, 0.2):
                J.tube([(x1, s * 0.18, 1.12), (x1, s * 0.36, 0.84), (x1, s * 0.52, 0.90), (x1, s * 0.56, 1.05)], [0.022] * 4, 4, "#6f5842")
            bundle(J, (-0.78, s * 0.40, 1.00), (0.80, s * 0.40, 1.02), 0.155)
        bundle(J, (-0.80, 0.0, 1.29), (0.80, 0.0, 1.30), 0.165)
        thing("pack_asses", J, slope_at(x, y, place(turn=turn)))


def people():
    def stand(name, J, x, y, z=None, turn=0.0):
        thing(name, J, place(x, y, ground(x, y) if z is None else z, turn))

    r = seed("people")
    # at the mill: one puts the cane in, one passes it back, one brings a bundle, a girl carries the pressed cane out
    J = person(r, hands=((0.44, 0.10, 1.12), (0.46, -0.08, 1.05)), feet=(0.12, -0.10), skirt=True)
    J.beam((0.48, 0.02, 1.10), (1.05, 0.05, 1.22), 0.05, 0.05, "#a3ab52")
    stand("people_mill", J, 1.95, -0.35, 0.0, 178)
    stand("people_mill", person(r, hands=((0.42, 0.14, 1.08), (0.42, -0.16, 1.12)), feet=(-0.10, 0.12)), -1.80, 0.32, 0.0, -4)
    J = person(r, hands=((0.36, 0.22, 1.02), (0.36, -0.22, 1.02)), feet=(0.22, -0.18), skirt=False, hat=True)
    bundle(J, (0.38, -0.78, 1.10), (0.38, 0.78, 1.10), 0.13)
    stand("people_mill", J, 2.3, -4.2, 0.0, 105)
    J = person(r, tall=1.35, hands=((0.30, 0.20, 1.12), (0.30, -0.20, 1.12)), feet=(0.18, -0.16), skirt=True)
    k = 1.35 / 1.65
    J.tube([(0.36 * k, -0.45, 1.10 * k), (0.40 * k, 0, 1.16 * k), (0.36 * k, 0.45, 1.10 * k)], [0.10, 0.19, 0.10], 7, "#cbb67c")
    stand("people_mill", J, 14.6, -14.2, None, -28)

    # at the coppers, on the open side of the bench
    for y, lean, lift in ((-0.45, 0.20, 0.05), (2.75, 0.10, 0.20), (4.65, 0.22, 0.05)):
        J = person(r, hands=((0.48, 0.10, 1.05 + lift), (0.28, -0.16, 0.92 + lift)), feet=(0.10, -0.10), stoop=lean, hat=y > 4)
        a, b = np.array([0.10, -0.26, 0.82 + lift]), np.array([1.55, 0.42, 0.62])
        J.tube([a, b], [0.022, 0.018], 5, "#9a8262")
        J.lathe([(0.05, -0.04), (0.13, 0.0), (0.12, 0.05), (0.03, 0.01)], 9, b + [0.05, 0.02, 0], ["#b0683c"] * 4)
        stand("people_coppers", J, -11.75, y, LOW, 180)
    # at the fires below: one with a log, one standing by with a rake
    J = person(r, hands=((0.38, 0.20, 0.98), (0.38, -0.20, 0.98)), feet=(0.18, -0.16), hat=True)
    J.tube([(0.42, -0.62, 1.05), (0.42, 0.62, 1.05)], [0.11, 0.10], 7, ["#c9a878", "#7b5d44"])
    stand("people_coppers", J, -20.6, -0.9, None, 12)
    J = person(r, hands=((0.40, 0.12, 1.10), (0.24, -0.16, 0.95)), feet=(0.10, -0.12))
    J.tube([(0.05, -0.26, 0.80), (1.60, 0.40, 1.45)], [0.022, 0.018], 5, "#8a7354")
    stand("people_coppers", J, -17.3, -0.9, FIRE, 58)

    # along the ripe cane: five cutting, three tying, two walking with a bundle on the head
    rows = [(-51.5, 0), (-49.2, 1), (-46.6, 0), (-44.3, 0), (-41.6, 1), (-39.0, 0), (-36.4, 1), (-34.0, 0)]
    for i, (y, tying) in enumerate(rows):
        x = 24.1 + r.normal(0, 0.18) - (1.7 if tying else 0)
        if not tying:
            J = person(r, hands=((0.62, 0.14, 0.82), (0.55, -0.18, 0.52)), feet=(0.24, -0.16), stoop=0.95, skirt=i % 4 == 2, hat=i % 3 == 0)
            J.beam((0.58, -0.18, 0.50), (0.80, -0.10, 0.32), 0.05, 0.012, "#8f8d88")
            J.beam((0.66, 0.14, 0.05), (0.70, 0.18, 1.75), 0.035, 0.035, "#a8a24c")
            stand("people_field", J, x, y, None, r.normal(0, 14))
        else:
            J = person(r, hands=((0.46, 0.16, 0.50), (0.46, -0.16, 0.50)), feet=(0.14, -0.10), stoop=0.85, skirt=i % 2 == 0)
            bundle(J, (0.50, -0.78, 0.30), (0.50, 0.78, 0.30), 0.15)
            stand("people_field", J, x, y, None, 90 + r.normal(0, 25))
    for x, y, turn, skirt in ((20.6, -31.0, 128, True), (18.9, -28.3, 122, False)):
        J = person(r, hands=((0.10, 0.34, 1.72), (0.10, -0.24, 0.80)), feet=(0.24, -0.22), skirt=skirt)
        bundle(J, (-0.75, 0, 1.84), (0.80, 0, 1.82), 0.14)
        stand("people_field", J, x, y, None, turn)

    # with the cattle
    a = math.radians(-22)
    J = person(r, hands=((0.36, 0.22, 1.02), (0.30, -0.24, 0.78)), feet=(0.22, -0.20), hat=True)
    J.tube([(0.24, -0.25, 0.86), (0.95, -0.30, 0.42)], [0.016, 0.010], 4, "#9a8262")
    stand("people_cattle", J, 5.77 * math.cos(a), 5.77 * math.sin(a), 0.0, math.degrees(a) + 90)
    J = person(r, hands=((0.30, 0.20, 0.95), (-0.18, -0.26, 0.92)), feet=(0.22, -0.20))
    J.tube([(-0.16, -0.27, 0.92), (-0.7, -0.24, 0.80), (-1.10, -0.2, 1.05)], [0.012] * 3, 4, "#b7a27a")
    stand("people_cattle", J, 15.9, 1.2, None, 170)
    for i, (x, y) in enumerate(((18.1, 0.4), (19.0, 1.9))):
        thing("mill_cattle", beast(seed(f"led{i}"), "ox", HIDES[(i + 2) % 6], step=0.13 - 0.25 * i), slope_at(x, y, place(turn=170 + 3 * i)))


# ---------------------------------------------------------------- the slab

def ground_lines(lo, hi, a, b, fine, coarse, extra=()):
    s = [np.linspace(lo, a, round((a - lo) / coarse), endpoint=False), np.linspace(a, b, round((b - a) / fine), endpoint=False), np.linspace(b, hi, round((hi - b) / coarse) + 1)]
    s = np.concatenate(s)
    s = s[[all(abs(q - e) > fine * 0.45 for e in extra) for q in s]]
    return np.sort(np.concatenate([s, extra]))


def slab():
    xs = ground_lines(WEST, EAST, -34, 12, 1.1, 2.7, (-14.98, -14.35, -6.8, -6.2, -29.0, 1.0))
    ys = ground_lines(SOUTH, NORTH, -31, 15, 1.1, 2.7, (-6.6, 6.6, -26.8, -15.2))
    X, Y = np.meshgrid(xs, ys)
    Z = height(X, Y)
    n = len(xs)
    G = Print()
    G.v = [np.array(p) for p in zip(X.ravel(), Y.ravel(), Z.ravel())]
    for j in range(len(ys) - 1):
        for i in range(n - 1):
            G.f.append([j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i])
            G.uv.append(("ground", [((G.v[k][0] - WEST) / (EAST - WEST), (G.v[k][1] - SOUTH) / (NORTH - SOUTH)) for k in G.f[-1]]))
    THINGS.append(("land_slope", "ground", G, np.eye(4)))
    P = Print()                                              # the cut sides: soil above, coral limestone below
    for kind, pts in (("s", [(x, SOUTH) for x in xs]), ("e", [(EAST, y) for y in ys]), ("n", [(x, NORTH) for x in xs[::-1]]), ("w", [(WEST, y) for y in ys[::-1]])):
        p, uv = [], []
        for x, y in pts:
            t = math.hypot(x - pts[0][0], y - pts[0][1])
            p += [(x, y, FLOOR), (x, y, ground(x, y))]
            uv += [(t, 0), (t, ground(x, y) - FLOOR)]
        P.sheet(p, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(len(pts) - 1)], uv, "rock:" + kind)
    thing("land_slope", P)


def grass():
    """Tufts and stones on the open land."""
    r = seed("grass")
    kinds = []
    for k in range(4):
        J = Paint(r)
        for i in range(16):
            a, q = r.uniform(0, 2 * math.pi), 1.7 * math.sqrt(r.uniform())
            p = np.array([q * math.cos(a), q * math.sin(a), -0.03])
            c = mix(lin("#6b743a"), lin("#a99a5e"), r.uniform())
            for _ in range(3):
                b = r.uniform(0, 2 * math.pi)
                d = np.array([math.cos(b) * 0.5, math.sin(b) * 0.5, 1]) * r.uniform(0.22, 0.52)
                s = np.array([-math.sin(b), math.cos(b), 0]) * 0.05
                J.add([p - s, p + s, p + d], [(0, 1, 2)], [[c * 0.7, c * 0.7, mix(c, lin("#c9bd80"), 0.4)]], leaf=True)
        kinds.append(J)
    boxes = [FIELDS[k] for k in FIELDS] + [PEN, (-31, 14, -29, 12), (-41, -18, 33, 47), (54, 70, 34, 50), (17, 27, -23, -13)]
    boxes += [(x - w / 2 - 1, x + w / 2 + 1, y - h / 2 - 1, y + h / 2 + 1) for x, y, w, h in BEDS] + [(x - 3, x + 3, y - 3, y + 3) for x, y, _, _ in HOUSES]
    n = tries = 0
    while n < 150 and tries < 6000:
        tries += 1
        x, y = r.uniform(WEST + 2, EAST - 2), r.uniform(SOUTH + 2, NORTH - 2)
        p, q = np.array([x]), np.array([y])
        if any(a - 1.2 < x < b + 1.2 and c - 1.2 < y < d + 1.2 for a, b, c, d in boxes) or far(p, q, ROAD)[0] < 3.2 or min(far(p, q, l)[0] for l in PATHS) < 2.2 or pond_edge(p, q)[0] < 1.45 or math.hypot(x - MILL[0], y - MILL[1]) < 6:
            continue
        thing("land_slope", kinds[n % 4], slope_at(x, y, np.eye(4) * np.array([1, 1, 1, 1])), share=f"grass{n % 4}")
        n += 1


def make_all():
    slab()
    for f in (cattle_mill, sweeps, rollers, boiling_house, coppers, cisterns, filling_room, fire_room, wood_pile, still_house, curing_house, sugar_pots,
              cane_platform, trash_heap, windmill, fields, provision, quarters, plantains, trees, planter_house, pond, cattle_pen, cattle, cart, asses, people, grass):
        f()


# ---------------------------------------------------------------- into Blender

def picture(name, a, colour=True):
    """A numpy picture, top row first, as a Blender image kept inside the file."""
    h, w = a.shape[:2]
    if name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[name])
    im = bpy.data.images.new(name, w, h, alpha=False, float_buffer=not colour)
    if not colour:
        im.colorspace_settings.name = "Non-Color"
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = a[::-1]
    im.pixels.foreach_set(px.ravel())
    im.update()
    im.pack()
    return im


def read(name):
    im = bpy.data.images[name]
    px = np.empty(im.size[0] * im.size[1] * 4, np.float32)
    im.pixels.foreach_get(px)
    return px.reshape(im.size[1], im.size[0], 4)[::-1, :, :3]


def material(name, image=None, leaf=False, bump=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out, sh = t.nodes.new("ShaderNodeOutputMaterial"), t.nodes.new("ShaderNodeBsdfDiffuse")
    if image:
        src = t.nodes.new("ShaderNodeTexImage")
        src.image = bpy.data.images[image]
        src.interpolation = "Cubic"
    else:
        src = t.nodes.new("ShaderNodeVertexColor")
        src.layer_name = "paint"
    t.links.new(src.outputs["Color"], sh.inputs["Color"])
    if bump:
        b = t.nodes.new("ShaderNodeBump")
        b.inputs["Strength"].default_value = 0.6
        b.inputs["Distance"].default_value = bump
        t.links.new(src.outputs["Color"], b.inputs["Height"])
        t.links.new(b.outputs["Normal"], sh.inputs["Normal"])
    last = sh
    if leaf:
        tr, mx = t.nodes.new("ShaderNodeBsdfTranslucent"), t.nodes.new("ShaderNodeMixShader")
        t.links.new(src.outputs["Color"], tr.inputs["Color"])
        mx.inputs[0].default_value = 0.35
        t.links.new(sh.outputs[0], mx.inputs[1])
        t.links.new(tr.outputs[0], mx.inputs[2])
        last = mx
    t.links.new(last.outputs[0], out.inputs["Surface"])
    return m


def to_mesh(key, shape, high):
    me = bpy.data.meshes.new(key)
    me.from_pydata([tuple(p) for p in shape.v], [], shape.f)
    if isinstance(shape, Paint):
        a = me.color_attributes.new("paint", "FLOAT_COLOR", "CORNER")
        c = np.concatenate(shape.c)
        a.data.foreach_set("color", np.column_stack([c, np.ones(len(c))]).astype(np.float32).ravel())
        me.polygons.foreach_set("use_smooth", shape.soft)
        me.materials.append(bpy.data.materials["paint"])
        me.materials.append(bpy.data.materials["leaf"])
        me.polygons.foreach_set("material_index", [int(q) for q in shape.leaf])
    else:
        uv = me.uv_layers.new(name="UVMap")
        co = []
        for k, q in shape.uv:
            if k == "ground":
                co += q
                continue
            b = BOOKED[k]
            sx, sy = b["pw"] / b["w"], b["ph"] / b["h"]
            co += [((b["x"] + u * sx) / SHEET_W, 1 - (b["y"] + b["ph"] - v * sy) / high) for u, v in q]
        uv.data.foreach_set("uv", np.array(co, np.float32).ravel())
        land = shape.uv[0][0] == "ground"
        me.materials.append(bpy.data.materials["ground" if land else "works"])
        me.polygons.foreach_set("use_smooth", [land] * len(shape.f))
    me.update()
    return me


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    make_all()
    names = {r["object"] for r in json.loads(SHEET.read_text())["rows"]}
    used = {t[0] for t in THINGS}
    if used - names:
        raise SystemExit(f"no row in the sheet for: {sorted(used - names)}")
    if names - used:
        print("rows with nothing in the scene:", sorted(names - used))
    high = pack()
    picture("ground_paint", screen(paint_ground()))
    picture("works_paint", screen(paint_works(high)))
    material("paint")
    material("leaf", leaf=True)
    material("ground", "ground_paint", bump=0.10)
    material("works", "works_paint", bump=0.03)
    scene = bpy.context.scene
    meshes, count, tris = {}, {}, {}
    for name, key, shape, m in THINGS:
        if key not in meshes:
            meshes[key] = to_mesh(key, shape, high)
        count[name] = count.get(name, 0) + 1
        o = bpy.data.objects.new(name if count[name] == 1 else f"{name}_{count[name]}", meshes[key])
        o.matrix_world = [list(q) for q in m]
        o["object"] = name
        scene.collection.objects.link(o)
        meshes[key].calc_loop_triangles()
        tris[name] = tris.get(name, 0) + len(meshes[key].loop_triangles)
    for k, v in sorted(tris.items(), key=lambda q: -q[1]):
        print(f"  {k:18s} {count[k]:4d} things {v:7d} triangles")
    print("  all", sum(tris.values()), "triangles; in the file once each:", sum(len(m.loop_triangles) for m in meshes.values()), "; works picture", SHEET_W, high)
    lights()
    save()


def lights():
    scene = bpy.context.scene
    d = bpy.data.lights.new("lamp", "SUN")
    d.energy, d.angle, d.color = 3.9, math.radians(2.6), (1.0, 0.79, 0.55)
    o = bpy.data.objects.new("lamp", d)
    from mathutils import Vector
    o.rotation_euler = Vector(SUN).to_track_quat("Z", "Y").to_euler()
    scene.collection.objects.link(o)
    w = bpy.data.worlds.new("room")
    scene.world = w
    w.use_nodes = True
    b = w.node_tree.nodes["Background"]
    b.inputs[0].default_value = (0.80, 0.86, 1.0, 1)
    b.inputs[1].default_value = 0.50
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.render.threads_mode = "FIXED"
    scene.render.threads = THREADS
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 3
    scene.cycles.seed = 1680
    scene.view_settings.view_transform = "Standard"


def save():
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND), compress=True)


# ---------------------------------------------------------------- light

def stand_in(name, objects, inset, side, mat):
    """A copy of many meshes laid a hair above them, unseen by the light itself, on which the light is measured.
    side is 1 for the front of each face and -1 for its back."""
    V, F, N, UV, smooth_uv = [], [], [], [], None
    n = 0
    for o in objects:
        me = o.data
        m = np.array(o.matrix_world)
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
        lv = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", lv)
        cn = np.empty(len(me.loops) * 3, np.float32)
        me.corner_normals.foreach_get("vector", cn)
        cn = cn.reshape(-1, 3) @ np.linalg.inv(m[:3, :3])
        cn /= np.linalg.norm(cn, axis=1, keepdims=True) + 1e-12
        start, total = np.empty(len(me.polygons), np.int32), np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get("loop_start", start)
        me.polygons.foreach_get("loop_total", total)
        p = co[lv]
        face = np.repeat(np.arange(len(total)), total)
        mid = np.stack([np.bincount(face, p[:, k], len(total)) / total for k in range(3)], 1)[face]
        if inset:
            d = mid - p
            l = np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
            p = p + d / l * np.minimum(l * 0.16, inset)
        p = p + cn * side * 0.004
        ring = np.arange(len(lv))
        if side < 0:                                         # turn each face over, keeping its first corner first
            ring = start[face] + (total[face] - (ring - start[face])) % total[face]
        V.append(p[ring])
        N.append(cn[ring] * side)
        F += [tuple(range(n + s, n + s + t)) for s, t in zip(start, total)]
        if me.uv_layers:
            uv = np.empty(len(lv) * 2, np.float32)
            me.uv_layers[0].uv.foreach_get("vector", uv)
            UV.append(uv.reshape(-1, 2)[ring])
        n += len(lv)
    me = bpy.data.meshes.new(name)
    me.from_pydata(np.concatenate(V).tolist(), [], F)
    if UV:
        me.uv_layers.new(name="UVMap").uv.foreach_set("vector", np.concatenate(UV).ravel())
    me.materials.append(mat)
    me.polygons.foreach_set("use_smooth", [True] * len(F))
    me.normals_split_custom_set(np.concatenate(N).tolist())
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    for k in ("camera", "diffuse", "glossy", "transmission", "shadow", "volume_scatter"):
        setattr(o, "visible_" + k, False)
    return o


def measure(o, samples, image=None):
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.bake.use_pass_color = False
    scene.render.bake.target = "IMAGE_TEXTURES" if image else "VERTEX_COLORS"
    scene.render.bake.margin = 6
    scene.render.bake.use_clear = True
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})


def white(image=None):
    m = bpy.data.materials.new("measure")
    m.use_nodes = True
    t = m.node_tree
    if image:
        n = t.nodes.new("ShaderNodeTexImage")
        n.image = image
        t.nodes.active = n
    return m


def firsts():
    """One object for each mesh: the one in the middle of its kind."""
    by = {}
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            by.setdefault(o.data.name, []).append(o)
    return [v[len(v) // 2] for _, v in sorted(by.items())]


def bake(which):
    import time
    bpy.ops.wm.open_mainfile(filepath=str(BLEND))
    bpy.context.scene.render.threads = THREADS
    reps = firsts()
    kind = lambda o: o.data.materials[0].name
    t = time.time()
    for name, paint, samples, sides in (("ground", "ground_paint", 160, (1,)), ("works", "works_paint", 110, (1, -1))):
        if which not in ("all", name):
            continue
        w, h = (q // 2 for q in bpy.data.images[paint].size)
        best = None
        for side in sides:
            im = bpy.data.images.new("measured", w, h, float_buffer=True, alpha=False)
            im.colorspace_settings.name = "Non-Color"
            o = stand_in("stand_in", [q for q in reps if kind(q) == name], 0, side, white(im))
            measure(o, samples, im)
            a = read(im.name)
            best = a if best is None else np.maximum(best, a)
            bpy.data.objects.remove(o)
            bpy.data.images.remove(im)
        picture(name + "_light", best, colour=False)
        print(name, "light", round(time.time() - t), "s; middle", np.median(best, (0, 1)).round(3), flush=True)
    if which in ("all", "paint"):
        group = [q for q in reps if kind(q) == "paint"]
        got = []
        for side in (1, -1):
            o = stand_in("stand_in", group, 0.10, side, white())
            a = o.data.color_attributes.new("light", "FLOAT_COLOR", "CORNER")
            o.data.color_attributes.active_color = a
            measure(o, 256)
            c = np.empty(len(o.data.loops) * 4, np.float32)
            o.data.color_attributes["light"].data.foreach_get("color", c)
            got.append(c.reshape(-1, 4)[:, :3])
            bpy.data.objects.remove(o)
        at = 0
        for q in group:
            me = q.data
            n = len(me.loops)
            start, total, m = (np.empty(len(me.polygons), np.int32) for _ in range(3))
            me.polygons.foreach_get("loop_start", start)
            me.polygons.foreach_get("loop_total", total)
            me.polygons.foreach_get("material_index", m)
            face = np.repeat(np.arange(len(total)), total)
            ring = np.arange(n)
            back = start[face] + (total[face] - (ring - start[face])) % total[face]
            f, b = got[0][at:at + n], got[1][at:at + n][back]
            hi, lo = np.maximum(f, b), np.minimum(f, b)
            light = np.where((m[face] == 1)[:, None], 0.72 * hi + 0.28 * lo, hi)
            most = np.zeros((len(total), 3))                 # a corner buried in a wall must not blacken the whole face
            np.maximum.at(most, face, light)
            light = np.maximum(light, most[face] * 0.35)
            if "light" in me.color_attributes:
                me.color_attributes.remove(me.color_attributes["light"])
            a = me.color_attributes.new("light", "FLOAT_COLOR", "CORNER")
            a.data.foreach_set("color", np.column_stack([light, np.ones(n)]).astype(np.float32).ravel())
            at += n
        print("paint light", round(time.time() - t), "s; middle", np.median(got[0], 0).round(3), flush=True)
    for q in list(bpy.data.materials):
        if q.name.startswith("measure"):
            bpy.data.materials.remove(q)
    for q in list(bpy.data.meshes):
        if q.name.startswith("stand_in"):
            bpy.data.meshes.remove(q)
    save()


def develop(c):
    """From light to what the screen shows: brightness, then a soft shoulder so that nothing burns out."""
    c = np.maximum(c * 1.02, 0)
    grey = c.mean(-1, keepdims=True)
    c = np.maximum(grey + (c - grey) * 1.06, 0)
    return np.clip(c / (1 + (c / 1.15) ** 2.2) ** (1 / 2.2), 0, 1)


# ---------------------------------------------------------------- the file for the browser

def webp(a, quality):
    b = BytesIO()
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(b, "WEBP", quality=quality, method=6)
    return b.getvalue()


def lit_picture(name):
    paint, light = read(name + "_paint"), read(name + "_light")
    h, w = paint.shape[:2]
    big = np.stack([np.asarray(Image.fromarray(light[..., k].astype(np.float32)).resize((w, h), Image.BICUBIC)) for k in range(3)], -1)
    return screen(develop(lin(paint) * np.maximum(big, 0)))


def glb():
    """Writes the scene with its light already in the colours, so that the browser needs no lamps.
    Positions are kept as 16-bit numbers (KHR_mesh_quantization), which three.js reads without a decoder."""
    bpy.ops.wm.open_mainfile(filepath=str(BLEND))
    blob = bytearray()
    views, access, meshes, nodes = [], [], [], []

    def view(data, target=None, stride=None):
        while len(blob) % 4:
            blob.append(0)
        v = {"buffer": 0, "byteOffset": len(blob), "byteLength": len(data)}
        if target:
            v["target"] = target
        if stride:
            v["byteStride"] = stride
        blob.extend(data)
        views.append(v)
        return len(views) - 1

    def accessor(**k):
        access.append(k)
        return len(access) - 1

    pictures = [webp(lit_picture("ground"), 80), webp(lit_picture("works"), 82)]
    print("pictures", [len(p) // 1000 for p in pictures], "KB")
    made, total, once = {}, 0, 0
    turn = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)           # z up to y up
    for o in sorted((q for q in bpy.context.scene.objects if q.type == "MESH"), key=lambda q: q.name):
        me = o.data
        if me.name not in made:
            me.calc_loop_triangles()
            tri = np.empty(len(me.loop_triangles) * 3, np.int32)
            me.loop_triangles.foreach_get("loops", tri)
            lv = np.empty(len(me.loops), np.int32)
            me.loops.foreach_get("vertex_index", lv)
            co = np.empty(len(me.vertices) * 3, np.float32)
            me.vertices.foreach_get("co", co)
            co = co.reshape(-1, 3).astype(float) @ turn.T
            mid, half = (co.max(0) + co.min(0)) / 2, float((co.max(0) - co.min(0)).max() / 2) or 1.0
            q = np.round((co - mid) / half * 32767).astype(np.int16)[lv]
            kind = me.materials[0].name
            if kind == "paint":
                c = []
                for k in ("paint", "light"):
                    a = np.empty(len(lv) * 4, np.float32)
                    me.color_attributes[k].data.foreach_get("color", a)
                    c.append(a.reshape(-1, 4)[:, :3])
                c = develop(c[0] * c[1])
                start = np.empty(len(me.polygons), np.int32)
                tot = np.empty(len(me.polygons), np.int32)
                soft = np.empty(len(me.polygons), bool)
                me.polygons.foreach_get("loop_start", start)
                me.polygons.foreach_get("loop_total", tot)
                me.polygons.foreach_get("use_smooth", soft)
                s = np.repeat(soft, tot)
                n = np.bincount(lv[s], minlength=len(co)) + 1e-9
                for k in range(3):                                      # one colour where soft faces meet
                    c[s, k] = (np.bincount(lv[s], c[s, k], len(co)) / n)[lv[s]]
                extra = np.round(c * 65535 / 64).astype(np.uint32) * 64
                extra = np.minimum(extra, 65535).astype(np.uint16)
            else:
                uv = np.empty(len(lv) * 2, np.float32)
                me.uv_layers[0].uv.foreach_get("vector", uv)
                uv = uv.reshape(-1, 2)
                extra = np.round(np.clip(np.column_stack([uv[:, 0], 1 - uv[:, 1]]), 0, 1) * 65535).astype(np.uint16)
            row = np.column_stack([q.view(np.uint16), extra])
            _, first, back = np.unique(row, axis=0, return_index=True, return_inverse=True)
            order = np.argsort(first)                                    # keep the order in which things were made
            rank = np.empty(len(order), np.int64)
            rank[order] = np.arange(len(order))
            first, idx = first[order], rank[back.ravel()][tri]
            q, extra = q[first], extra[first]
            n = len(q)
            attr = {"POSITION": accessor(bufferView=view(np.column_stack([q, np.zeros(n, np.int16)]).astype("<i2").tobytes(), 34962, 8), componentType=5122, normalized=True, count=n, type="VEC3",
                                         min=(np.maximum(q.min(0) / 32767, -1)).tolist(), max=(q.max(0) / 32767).tolist())}
            if kind == "paint":
                attr["COLOR_0"] = accessor(bufferView=view(np.column_stack([extra, np.zeros(n, np.uint16)]).astype("<u2").tobytes(), 34962, 8), componentType=5123, normalized=True, count=n, type="VEC3")
            else:
                attr["TEXCOORD_0"] = accessor(bufferView=view(extra.astype("<u2").tobytes(), 34962, 4), componentType=5123, normalized=True, count=n, type="VEC2")
            small = n < 65536
            ix = accessor(bufferView=view(idx.astype("<u2" if small else "<u4").tobytes(), 34963), componentType=5123 if small else 5125, count=len(idx), type="SCALAR")
            meshes.append({"name": o["object"], "primitives": [{"attributes": attr, "indices": ix, "material": {"ground": 0, "works": 1}.get(kind, 2)}]})
            made[me.name] = (len(meshes) - 1, mid, half, len(idx) // 3)
            once += len(idx) // 3
        k, mid, half, n = made[me.name]
        total += n
        m = np.array(o.matrix_world)
        m[:3, :3] = turn @ m[:3, :3] @ turn.T
        m[:3, 3] = turn @ m[:3, 3]
        m[:3, 3] += m[:3, :3] @ mid
        m[:3, :3] *= half
        nodes.append({"name": o.name, "mesh": k, "matrix": np.round(m.T.ravel(), 6).tolist()})
    images = [{"bufferView": view(p), "mimeType": "image/webp", "name": n} for p, n in zip(pictures, ("ground", "works"))]
    paint = lambda name, extra: {"name": name, "doubleSided": True, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 1, **extra}, "extensions": {"KHR_materials_unlit": {}}}
    doc = {
        "asset": {"version": "2.0", "generator": "blender/scenes/barbados_sugar_works.py"},
        "extensionsUsed": ["KHR_mesh_quantization", "KHR_materials_unlit", "EXT_texture_webp"], "extensionsRequired": ["KHR_mesh_quantization", "EXT_texture_webp"],
        "scene": 0, "scenes": [{"name": "barbados_sugar_works", "nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes,
        "materials": [paint("ground", {"baseColorTexture": {"index": 0}}), paint("works", {"baseColorTexture": {"index": 1}}), paint("paint", {})],
        "textures": [{"sampler": 0, "extensions": {"EXT_texture_webp": {"source": i}}} for i in range(2)],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
        "images": images, "accessors": access, "bufferViews": views, "buffers": [{"byteLength": len(blob)}],
    }
    while len(blob) % 4:
        blob.append(0)
    doc["buffers"][0]["byteLength"] = len(blob)
    head = json.dumps(doc, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    OUT.mkdir(parents=True, exist_ok=True)
    data = struct.pack("<III", 0x46546C67, 2, 28 + len(head) + len(blob)) + struct.pack("<II", len(head), 0x4E4F534A) + head + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob)
    (OUT / "barbados_sugar_works.glb").write_bytes(data)
    print(f"glb {len(data) / 1e6:.2f} MB, {len(nodes)} things, {len(meshes)} meshes, {total} triangles drawn, {once} stored")


# ---------------------------------------------------------------- pictures

VIEWS = {   # what is looked at, where from (degrees: 0 is east, 90 north), how high, how far, lens
    "poster": ((-12, -8, -2), 240, 33, 205, 50),
    "south": ((-10, -10, -2), 270, 36, 230, 50),
    "east": ((-10, -10, -2), 350, 34, 230, 50),
    "north": ((-10, -10, -2), 80, 34, 230, 50),
    "west": ((-10, -10, -2), 180, 32, 230, 50),
    "works": ((-10, -4, 0), 232, 34, 68, 50),
    "boiling": ((-12, 0, -1), 218, 40, 30, 50),
    "mill": ((0, 0, 3), 262, 22, 34, 50),
    "curing": ((-20, -21, 1), 238, 32, 40, 50),
    "quarters": ((-58, 33, -3), 232, 26, 62, 50),
    "windmill": ((30, 24, 7), 215, 14, 48, 50),
    "field": ((20, -40, 0), 200, 24, 42, 50),
}


def camera(view):
    at, az, el, away, lens = VIEWS[view]
    from mathutils import Vector
    a, e = math.radians(az), math.radians(el)
    d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
    c = bpy.data.cameras.new("camera")
    c.lens, c.clip_end = lens, 2000
    o = bpy.data.objects.new("camera", c)
    o.location = Vector(at) + d * away
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)
    bpy.context.scene.camera = o


def table():
    """The dark table the slab stands on; it is only in the pictures, not in the file for the browser."""
    me = bpy.data.meshes.new("table")
    s, z = 1500, FLOOR - 0.01
    me.from_pydata([(-s, -s, z), (s, -s, z), (s, s, z), (-s, s, z)], [], [(0, 1, 2, 3)])
    m = bpy.data.materials.new("table")
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out, sh = t.nodes.new("ShaderNodeOutputMaterial"), t.nodes.new("ShaderNodeBsdfDiffuse")
    geo, mp, nz, ramp = t.nodes.new("ShaderNodeNewGeometry"), t.nodes.new("ShaderNodeMapping"), t.nodes.new("ShaderNodeTexNoise"), t.nodes.new("ShaderNodeValToRGB")
    mp.inputs["Scale"].default_value = (0.006, 0.12, 1)
    nz.inputs["Detail"].default_value = 6
    wood = lin("#2a1a22")
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.25, 0.75
    ramp.color_ramp.elements[0].color = (*(wood * 0.80), 1)
    ramp.color_ramp.elements[1].color = (*(wood * 1.12), 1)
    t.links.new(geo.outputs["Position"], mp.inputs[0])
    t.links.new(mp.outputs[0], nz.inputs["Vector"])
    t.links.new(nz.outputs[0], ramp.inputs[0])
    t.links.new(ramp.outputs[0], sh.inputs[0])
    t.links.new(sh.outputs[0], out.inputs[0])
    me.materials.append(m)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("table", me))


def render(view, size, samples):
    scene = bpy.context.scene
    camera(view)
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.threads = THREADS
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    path = Path(bpy.app.tempdir) / f"{view}.exr"
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(str(path))
    im.colorspace_settings.name = "Non-Color"
    return screen(develop(read(im.name)))


def poster():
    bpy.ops.wm.open_mainfile(filepath=str(BLEND))
    table()
    a = render("poster", (1600, 900), 220)
    for q in (88, 84, 80, 76, 70, 64, 58):
        b = webp(a, q)
        if len(b) < 295_000:
            break
    (OUT / "barbados_sugar_works.webp").write_bytes(b)
    print("poster", len(b) // 1000, "KB at quality", q)


def look(folder, views, size=(960, 540), samples=24):
    bpy.ops.wm.open_mainfile(filepath=str(BLEND))
    table()
    for v in views or VIEWS:
        Image.fromarray((render(v, size, samples) * 255).astype(np.uint8)).save(Path(folder) / f"{v}.png")


if __name__ == "__main__":
    step, rest = (sys.argv[1] if len(sys.argv) > 1 else ""), sys.argv[2:]
    steps = {"build": build, "bake": lambda: bake(rest[0] if rest else "all"), "glb": glb, "poster": poster, "look": lambda: look(rest[0], rest[1:])}
    if step not in steps:
        raise SystemExit(__doc__)
    steps[step]()
