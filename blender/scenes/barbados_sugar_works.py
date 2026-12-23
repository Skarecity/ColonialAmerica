"""The Barbados sugar works about 1680: builds the model from curation/scenes/barbados_sugar_works.json.

Run with a Python that has the bpy module (Blender 5):
    python blender/scenes/barbados_sugar_works.py build     geometry and paint, writes the .blend
    python blender/scenes/barbados_sugar_works.py bake      measures the light in 3 rounds, writes it into the .blend
    python blender/scenes/barbados_sugar_works.py bake ground 1       or one part and one round at a time: ground, works, paint
    python blender/scenes/barbados_sugar_works.py glb       writes atlas/public/scenes/barbados_sugar_works.glb
    python blender/scenes/barbados_sugar_works.py poster    writes atlas/public/scenes/barbados_sugar_works.webp
    python blender/scenes/barbados_sugar_works.py look DIR  test pictures from several sides, into DIR
Every step begins from the file the step before it wrote. The same script always makes the same scene.

Units are metres. x runs east, y north, z up; the origin is the middle of the cattle mill's floor. Every mesh is named
after an `object` of the sheet; a second thing of the same kind ends in _2, _3 and so on and shares the mesh of the first.
There are two kinds of surface: "painted" (one colour at each corner) and "printed" (a place in a picture).
"""
import json
import math
import struct
import sys
import zlib
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from io import BytesIO
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SHEET = ROOT / "curation/scenes/barbados_sugar_works.json"
BLEND = ROOT / "blender/scenes/barbados_sugar_works.blend"
OUT = ROOT / "atlas/public/scenes"
THREADS = 3

FLOOR = -9.0                 # the underside of the slab
SUN = (-0.84, -0.20, 0.50)   # where the lamp stands: low, on the left of the first view, which is from the south-west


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
        t = r.uniform(0.4, 1.2)                              # turned, so that the lattice does not show
        u = (np.asarray(x) * math.cos(t) - np.asarray(y) * math.sin(t)) / size + r.uniform(0, 64)
        v = (np.asarray(x) * math.sin(t) + np.asarray(y) * math.cos(t)) / size + r.uniform(0, 64)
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
        self.least = DARK                                    # what it shines with by itself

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
    """Put a shape, or the parts of one, in the scene under a name from the sheet. Things with the same `share` use one mesh."""
    for k, part in enumerate(shape if isinstance(shape, tuple) else (shape,)):
        THINGS.append((name, f"{share}/{k}" if share else f"{name}#{len(THINGS)}", part, np.eye(4) if m is None else m))


def wall(P, J, a, b, h, thick, holes, out, inside, gable=0.0, stone="#b9ac95", z=0.0, dense=1.0, ends="cc"):
    """A wall from a to b, seen from outside with a on the left. holes: (left, bottom, right, top).
    ends: c where it meets another wall at a corner, j where it runs on in the same line, f where it stops free."""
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
    lo, hi = (thick if e == "c" else 0 for e in ends)
    P.sheet([a - n * thick + u * np.clip(x, lo, length - hi) + up * y for x, y in pts2], [c[::-1] for c in cells], [(length - x, y) for x, y in pts2], inside, dense * 0.8)
    for x0, z0, x1, z1 in holes:
        q = [a + u * x + up * y for x, y in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))]
        for i in range(4):
            if i == 0 and z0 <= 0.01:
                continue
            p0, p1 = q[i], q[(i + 1) % 4]
            J.add([p0, p1, p1 - n * thick, p0 - n * thick], [(3, 2, 1, 0)], J.tone(stone, 0.05))
    if not gable and out == "daub":
        J.add([a + up * h, b + up * h, b - n * thick + up * h, a - n * thick + up * h], [(0, 1, 2, 3)], J.tone(stone, 0.05))
    elif not gable:                                          # the top shows its stones too; a corner belongs to the wall that ends there
        P.panel(a + up * h, u, -n, [(lo, 0), (length, 0), (length, thick), (lo, thick)], out, dense)
    else:
        t = a + u * length / 2 + up * (h + gable)
        for p, q in ((a + up * h, t), (t, b + up * h)):
            J.add([p, q, q - n * thick, p - n * thick], [(0, 1, 2, 3)], J.tone(stone, 0.05))
    for e, way, kind in ((a, -1, ends[0]), (b, 1, ends[1])):
        if kind == "f":
            J.add([e, e - n * thick, e - n * thick + up * h, e + up * h], [(0, 1, 2, 3)[::way]], J.tone(stone, 0.05))


def gable_roof(P, J, x0, x1, half, eave, ridge, kind, over=0.5, thick=0.16, bare=(), step=1.2, timber="#6b5442", end_over=0.35, lath=0.42):
    """A roof with its ridge along x. `bare` lists (from, to, side): stretches left open so the rooms show,
    side being -1 for the south slope, 1 for the north, 0 for both. The rafters run on across them.
    `over` is how far the slopes reach past the eave: one length, or one for the south and one for the north."""
    slope = unit([half, eave - ridge])                    # down the slope
    run = math.hypot(half, ridge - eave)
    overs = over if isinstance(over, tuple) else (over, over)
    for side, over in zip((-1, 1), overs):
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
ROAD = [(-95, 10), (-78, 9.6), (-60, 10.2), (-44, 12.2), (-32, 13.9), (-20, 14), (-9, 13), (0, 12.2), (8, 12), (13, 8.5), (14, 1), (12.6, -7), (11, -14), (10, -22), (13, -31), (17.5, -42), (17, -51)]
PATHS = [
    [(-8, 12.4), (-9.8, 7.2)], [(12.6, -8), (4, -11.4), (-5, -11.6), (-9.5, -9.5), (-10, -7.4)],
    [(-22.5, 13.5), (-23.4, 9), (-20.8, 2), (-21.2, -8), (-32, -10.5), (-41, -9)], [(-41, -9), (-42, 2), (-47, 11)],
    [(13, 8), (20, 13), (28, 18.5)], [(13.8, -2), (18, -5), (22, -5.5)], [(20, 13), (32, 16), (44, 28), (53, 40.5)],
    [(10.4, -19), (17.5, -18.5)], [(-21.2, -8), (-32, -20), (-33, -36)], [(20, 13), (30, 7), (39.5, 6)],
    [(-60, 10.2), (-59, 26), (-62, 38), (-58, 47)], [(-59, 26), (-50, 30), (-45, 42)], [(-62, 32), (-73, 36)],
    [(-46, 12), (-42, 24), (-31, 38)], [(-72, 10), (-74, 7)], [(-10, -13), (-9.5, -9.5)],
]
GULLY = [(-97, -31), (-89.5, -42), (-83, -53), (-76, -65), (-70, -77)]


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
    """The height of the ground. A field of ripe cane lies on one even slope, so that its squares meet."""
    x, y = np.asarray(x, float), np.asarray(y, float)
    h = land(x, y)
    for name in ("cane_ripe", "cane_ripe_2"):
        x0, x1, y0, y1 = FIELDS[name]
        z, gx, gy = even(name)
        h = pad(h, x, y, x0, x1, y0, y1, z + gx * (x - (x0 + x1) / 2) + gy * (y - (y0 + y1) / 2), 6)
    return h


@lru_cache(None)
def even(name):
    """The middle height and the two slopes of a field, taken from the land as it was."""
    x0, x1, y0, y1 = FIELDS[name]
    x, y = np.meshgrid(np.linspace(x0, x1, 9), np.linspace(y0, y1, 9))
    h = land(x, y)
    dx, dy = x - x.mean(), y - y.mean()
    return h.mean(), (h * dx).sum() / (dx * dx).sum(), (h * dy).sum() / (dy * dy).sum()


def land(x, y):
    r = seed("land")
    near = np.exp(-((y - 1) / 13) ** 2)
    span = 15 * near + 34 * (1 - near)
    h = 0.9 * smooth(5, 75, x) - 3.7 * smooth(0, 1, (-5 - x) / span) - 1.5 * smooth(-22, -50, x) + 0.6 * smooth(-60, -95, x)
    h = h + 0.35 * noise(x, y, 26, r, 2) * smooth(6, 26, np.hypot(x + 6, y + 4))
    h = h + 2.6 * np.exp(-((x - MILL[0]) ** 2 + (y - MILL[1]) ** 2) / 15 ** 2)
    h = h + 1.6 * np.exp(-((x - 64) ** 2 + (y - 44) ** 2) / 18 ** 2)
    h = h + 1.5 * np.exp(-(((x + 60) / 26) ** 2 + ((y - 36) / 17) ** 2))
    h = h - 2.4 * np.exp(-(far(x, y, GULLY) / 5.5) ** 2)
    h = pad(h, x, y, -30.5, 2.5, -28.8, -12.6, -2.45, 6)         # curing house
    h = pad(h, x, y, -28, -15.0, -8.5, 12, -3.74, 5)             # fire room yard
    h = pad(h, x, y, -14.4, -6.6, -11, 11.5, -1.47, 2.5)         # doors of the boiling house
    h = pad(h, x, y, -6.2, 9.5, -11.0, 9.5, -0.02, 3.0)          # mill and cane platform
    h = np.where((x < -14.3) & (x > -19) & (np.abs(y) < 6.9), np.minimum(h, -3.74), h)
    h = np.where((x >= -14.3) & (x < -6.7) & (np.abs(y) < 6.7), -1.47, h)      # under the floor of the boiling house
    h = pad(h, x, y, -21.8, -16.4, 6.6, 10.4, -4.02, 1.6)        # still house
    d = np.hypot(x - MILL[0], y - MILL[1])
    h = mix1(h, 3.0, smooth(9, 4.5, d))
    h = pad(h, x, y, 53, 68, 34, 50, 2.5, 6)                     # planter's house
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
    "cane_ripe": (25, 65, -55, -25), "cane_ripe_2": (-27, 3, -67, -39), "cane_half_grown": (-66, -34, -63, -37),
    "cane_young": (40, 70, -7, 17), "cane_cut": (11, 25, -55, -25), "provision": (-87.5, -62.5, -7.5, 7.5),
}
PEN = (22, 38, -12, 0)
HOUSES = [  # x, y, turn, build
    (-70, 19.5, 8, 0), (-66.0, 27.5, 78, 1), (-72.5, 28.5, -14, 2), (-78.5, 23, 62, 3), (-78.5, 34, 18, 0), (-71.5, 39.5, 96, 1),
    (-65.5, 43.5, -9, 2), (-73, 47, 12, 3), (-54.5, 20.0, -6, 1), (-47.5, 18.0, 14, 0), (-53.5, 33.5, 70, 2), (-45.5, 34.5, -18, 3),
    (-52, 41.5, 4, 0), (-46, 47.6, -10, 1), (-60, 49.8, 7, 3), (-36.5, 28.5, 76, 2),
]
BEDS = [(-60.5, 31.5, 4.5, 3.6), (-84.5, 29, 5, 5.5), (-85, 39.5, 5, 5), (-78.6, 41.6, 4.2, 4.6), (-59.0, 43.5, 4.2, 5), (-39.5, 44.0, 4.6, 4.2),
        (-40.6, 21.5, 4.2, 5), (-54.5, 26.4, 5.5, 3.6), (-37.0, 34.8, 4.6, 4.2), (-79.0, 16.2, 4.6, 4.4)]
DRYING = (28, 38, -21, -15)              # pressed cane spread in the sun


def within(x, y, box, soft=0.6, r=None):
    """1 inside a field, fading over its ragged edge."""
    x0, x1, y0, y1 = box
    d = np.maximum(np.maximum(x0 - x, x - x1), np.maximum(y0 - y, y - y1))
    if r is not None:
        d = d + 0.35 * noise(x, y, 2.2, r, 2)
    return smooth(soft, -soft, d)


# ---------------------------------------------------------------- the ground picture

GROUND_PX = 3072


def paint_ground():
    w = GROUND_PX
    h = round(w * (NORTH - SOUTH) / (EAST - WEST))
    strips = np.array_split(np.linspace(NORTH, SOUTH, h, dtype=np.float32), THREADS * 2)
    with ThreadPoolExecutor(THREADS) as pool:
        return np.concatenate(list(pool.map(lambda ys: paint_land(*np.meshgrid(np.linspace(WEST, EAST, w, dtype=np.float32), ys)), strips)))


def paint_land(x, y):
    """The colour of the land at every point. Each strip begins from the same seed, so the strips fit together."""
    r = seed("ground")
    big, mid, fine = noise(x, y, 22, r, 3), noise(x, y, 5, r, 3), noise(x, y, 0.7, r, 3)
    grain = np.random.default_rng(int(1000 + y[0, 0])).normal(0, 1, x.shape)
    dry, lush = lin("#9c8c5c"), lin("#626d3a")
    c = mix(lush, dry, np.clip(0.46 + 0.42 * big + 0.26 * mid + 0.10 * fine, 0, 1))
    tall = noise(x, y, 2.4, r, 4)
    c = mix(c, lin("#4f5c30"), smooth(0.20, 1.05, tall + 0.4 * big) * 0.55)          # ranker clumps
    c = mix(c, lin("#b3a272"), smooth(0.35, 1.15, noise(x, y, 3.5, r, 4) - 0.3 * big) * 0.55)      # straw
    c = mix(c, lin("#8d6f4e"), smooth(0.75, 1.10, noise(x, y, 6.5, r, 4)) * 0.55)    # bare patches
    blades = noise(x, y, 0.20, r, 1) + 0.7 * noise(x, y, 0.45, r, 2)
    c = c * (1 + 0.20 * blades)[..., None]
    wet = smooth(9, 2, far(x, y, GULLY)) * 0.7 + smooth(2.4, 1.1, pond_edge(x, y)) * 0.6
    c = mix(c, lin("#4d5a30"), np.clip(wet + 0.15 * mid, 0, 0.85))

    earth, pale = lin("#8a6a4a"), lin("#b89f78")
    rag = 1.5 * mid + 0.4 * fine + 1.2 * big
    box = lambda x0, x1, y0, y1: np.hypot(np.maximum(np.maximum(x0 - x, x - x1), 0), np.maximum(np.maximum(y0 - y, y - y1), 0)) + rag
    yard = np.maximum.reduce([
        smooth(6, 1, box(-6, 11, -9, 9)), smooth(5, 1, box(-25, -15, -7, 9)), smooth(4.5, 0.5, box(-28, 0, -27, -13)), smooth(4, 1, box(-12, -8, -13, 12)),
        smooth(6.5, 3.6, np.hypot(x - MILL[0], y - MILL[1]) + 0.6 * rag), smooth(4, 0.5, box(54, 60, 37, 47)) * 0.85, smooth(4, 1, box(19, 26, -21, -15)) * 0.8,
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
        x0, x1 = FIELDS[name][:2]
        t = -np.cos(2 * math.pi * (x - x0) / ((x1 - x0) / round((x1 - x0) / 5) / 8))      # 1 on a row, -1 between two
        s = soil * (1 + (0.24 if name == "cane_young" else 0.12) * t)[..., None]
        if name == "cane_cut":
            s = mix(s, lin("#c0a868"), np.clip(0.42 + 0.35 * mid + 0.45 * fine, 0, 0.85))
        elif name == "cane_half_grown":                      # the lower leaves
            s = mix(s, mix(lin("#4f6a24"), lin("#8ba342"), np.clip(0.5 + 0.6 * blades, 0, 1)), smooth(-0.55, 0.35, t + 0.5 * blades) * 0.88)
        elif name == "cane_young":
            s = mix(s, lin("#7d9440"), smooth(0.55, 1.0, t + 0.35 * blades) * 0.55)
        else:
            s = mix(s * 0.8, lin("#9a8450"), np.clip(0.18 + 0.3 * fine, 0, 0.5))
        c = mix(c, s, m)
    m = within(x, y, FIELDS["provision"], 0.6, r)
    hill = np.maximum(0, np.cos(2 * math.pi * x / 1.25) * np.cos(2 * math.pi * y / 1.25))
    c = mix(c, soil * (0.85 + 0.4 * hill)[..., None], m * 0.95)
    for bx, by, bw, bh in BEDS:
        m = within(x, y, (bx - bw / 2, bx + bw / 2, by - bh / 2, by + bh / 2), 0.4, r)
        c = mix(c, soil * (0.9 + 0.25 * np.cos(2 * math.pi * x / 0.8))[..., None], m * 0.95)
    m = within(x, y, DRYING, 0.9, r)
    c = mix(c, mix(lin("#a89058"), lin("#d3bf86"), np.clip(0.5 + 0.7 * fine, 0, 1)), m * np.clip(0.75 + 0.5 * fine, 0, 1))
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


FIRES = [(-67.2, 21.6), (-51.2, 17.0), (-56.4, 38.0)]


# ---------------------------------------------------------------- the works picture: walls, roofs, floors

SHEET_W = 2048
PER_M = {"rock": 11, "shingle": 27, "thatch": 32, "daub": 30, "floor": 16, "flags": 18, "brick": 34, "limewash": 22, "coral": 28, "smoke": 24,
         "cane": 26, "hedge": 30, "crown": 13, "straw": 26, "stalks": 34, "ends": 34, "standing": 34}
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
        t, side, lo, hi = laid(x, y, r, 0.33, 0.60, 0.5)
        c = mix(lin("#ada087"), lin("#d0c4aa"), np.clip(0.5 + 0.34 * t + 0.24 * fine, 0, 1))
        c = mix(c, lin("#94866f"), smooth(0.045, 0.012, np.minimum(np.minimum(side, lo), hi) + 0.012 * fine) * 0.62)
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
        t, side, lo, hi = laid(x, y, r, 0.22, 0.17, 0.12)
        c = mix(lin("#746859"), lin("#9f917d"), np.clip(0.45 + 0.42 * t + 0.12 * fine, 0, 1))
        c = mix(c, lin("#7e6248"), np.clip(0.25 * (r.normal(0, 1, x.shape) * 0.2 + t) + 0.22 * mid, 0, 0.5))
        c = c * (1 - 0.62 * smooth(0.055, 0.0, hi) - 0.30 * smooth(0.018, 0.0, side))[..., None]
        c = c * (1 + 0.30 * smooth(0.07, 0.0, lo))[..., None]
        c = mix(c, lin("#4d4a3c"), np.clip(0.5 * noise(x, y * 0.25, 1.1, r, 2) - 0.1, 0, 0.5))
    elif kind == "thatch":
        reed = noise(x, y * 0.05, 0.035, r, 2)
        band = (y + 0.05 * noise(x, y, 0.3, r, 2)) % 0.42
        c = mix(lin("#7a694a"), lin("#b59f73"), np.clip(0.5 + 0.55 * reed + 0.2 * mid, 0, 1))
        c = c * (1 - 0.45 * smooth(0.10, 0.0, band) + 0.12 * smooth(0.25, 0.42, band))[..., None]
        c = mix(c, lin("#6c6348"), np.clip(0.4 * mid + 0.15, 0, 0.6))
    elif kind == "daub":
        c = mix(lin("#8b6f55"), lin("#ad9374"), np.clip(0.5 + 0.35 * mid + 0.35 * fine, 0, 1))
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
    elif kind in ("cane", "hedge", "hedge:dark", "straw", "crown"):                 # leaves or stalks lying every way
        deep, body, light, long, wide = {"cane": ("#36451c", "#647a30", "#adb85a", 0.55, 0.07), "hedge": ("#33441f", "#566a2f", "#8da04a", 0.16, 0.09), "hedge:dark": ("#1f2d16", "#3a5024", "#667d3b", 0.16, 0.09), "crown": ("#26361a", "#4b6129", "#8c9c48", 0.42, 0.24),
                                         "straw": ("#8d7848", "#a89158", "#d6c48c", 0.50, 0.045)}[kind]
        c = np.broadcast_to(lin(deep), x.shape + (3,)) * (1 + 0.2 * mid)[..., None]
        for k in range(7):
            t = r.uniform(0, math.pi)
            leaf = noise((x * math.cos(t) + y * math.sin(t)) / long, (y * math.cos(t) - x * math.sin(t)) / wide, 1.0, r, 2)
            c = mix(c, mix(lin(body), lin(light), np.clip(0.10 + 0.11 * k + 0.35 * fine, 0, 1)), smooth(0.30, 0.62, leaf) * 0.9)
            c = c * (1 - 0.35 * smooth(0.12, 0.28, leaf) * smooth(0.36, 0.28, leaf))[..., None]
    elif kind.startswith("stalks"):                          # cut cane laid one way, along x
        dark, light = {"green": ("#66752f", "#b3b45c"), "dry": ("#8a744a", "#d0be8c")}[kind.split(":")[1]]
        t, side, lo, hi = laid(x, y + 0.03 * mid, r, 0.055, 1.5, 0.3)
        c = mix(lin(dark), lin(light), np.clip(0.5 + 0.5 * t + 0.15 * fine, 0, 1))
        c = c * (1 - 0.55 * smooth(0.016, 0.0, np.minimum(lo, hi)) - 0.4 * smooth(0.02, 0.0, side))[..., None]
        c = mix(c, lin("#3d3a20"), np.clip(0.4 * mid - 0.05, 0, 0.4))
    elif kind == "standing":                                 # cane in the row, seen from the side: stalks below, leaves above
        t, side, lo, hi = (q.T for q in laid(y.T, x.T, r, 0.06, 2.5, 0.3))
        c = mix(lin("#6d6a34"), lin("#bdb163"), np.clip(0.45 + 0.5 * t + 0.15 * fine, 0, 1))
        c = c * (1 - 0.75 * smooth(0.022, 0.004, np.minimum(lo, hi)))[..., None]
        leaf = noise(x / 0.07, y / 0.45, 1.0, r, 2) + 0.5 * mid
        c = mix(c, mix(lin("#4a6124"), lin("#a5b253"), np.clip(0.5 + 0.6 * leaf, 0, 1)), smooth(-0.5, 0.3, leaf + 1.6 * (y / top - 0.62)))
        c = mix(c, lin("#33321a"), smooth(0.8, 0.0, y) * 0.6)
    elif kind.startswith("ends"):                            # and their cut ends
        t, side, lo, hi = laid(x, y, r, 0.07, 0.07, 0.25)
        c = mix(lin("#5d4c2e"), mix(lin("#a89360"), lin("#dccb98"), np.clip(0.5 + 0.5 * t, 0, 1)), smooth(0.004, 0.02, np.minimum(np.minimum(side, lo), hi)))
    elif kind == "floor":
        c = mix(lin("#79603f"), lin("#a08762"), np.clip(0.5 + 0.35 * mid + 0.3 * fine, 0, 1))
    elif kind.startswith("rock"):
        where = {"s": lambda t: (WEST + t, np.full_like(t, SOUTH)), "n": lambda t: (EAST - t, np.full_like(t, NORTH)),
                 "e": lambda t: (np.full_like(t, EAST), SOUTH + t), "w": lambda t: (np.full_like(t, WEST), NORTH - t)}[kind[-1]]
        deep = height(*where(x[0]))[None, :] - FLOOR - y
        wave = 0.35 * noise(x, y * 0, 9, r, 3) + 0.10 * noise(x, y, 0.8, r, 2)
        layer = noise(x * 0.08, y * 1.6 + 0.1 * mid, 0.9, r, 3)
        c = mix(lin("#a89673"), lin("#d6c8a6"), np.clip(0.55 + 0.45 * layer + 0.15 * fine, 0, 1))
        hole = np.clip(noise(x, y * 1.7, 1.1, r, 4) - 0.62, 0, 1)
        c = mix(c, lin("#8a7858"), np.clip(hole * 2.2, 0, 0.7))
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

    def one(k):
        b = BOOKED[k]
        w, h = b["pw"], b["ph"]
        x, y = np.meshgrid((np.arange(-2, w + 2) + 0.5) / w * b["w"], (h - np.arange(-2, h + 2) - 0.5) / h * b["h"])
        im[b["y"] - 2:b["y"] + h + 2, b["x"] - 2:b["x"] + w + 2] = paint_panel(b["kind"], x, y, seed(f"panel{k}{b['kind']}"))

    with ThreadPoolExecutor(THREADS) as pool:
        list(pool.map(one, range(len(BOOKED))))
    return im


# ---------------------------------------------------------------- trees, beasts, people, tools: the shared pieces

def canopy(P, J, at, size, c0, c1, n, leaf=0.55):
    """A clump of leaves: many small faces on a lumpy ball, dark inside."""
    r = J.r
    at, size = np.asarray(at, float), np.asarray(size, float)
    c0, c1 = lin(c0), lin(c1)
    m, rings = 9, [(0.05, -0.80), (0.68, -0.52), (0.90, 0.0), (0.68, 0.58), (0.05, 0.90)]
    lump = r.uniform(0.78, 1.06, (len(rings), m))
    pts = [at + size * [q * math.cos(2 * math.pi * k / m), q * math.sin(2 * math.pi * k / m), z] * lump[i, k % m] for i, (q, z) in enumerate(rings) for k in range(m + 1)]
    uv = [(5.0 * size[0] * k / m, 0.55 * size[0] * i) for i in range(5) for k in range(m + 1)]
    P.sheet(pts, [(i * (m + 1) + k, i * (m + 1) + k + 1, (i + 1) * (m + 1) + k + 1, (i + 1) * (m + 1) + k) for i in range(4) for k in range(m)], uv, "crown", 1.0)
    for i in range(n):
        z = 1 - 2 * (i + 0.5) / n
        a = i * 2.39996 + r.uniform(-0.3, 0.3)
        d = np.array([math.sqrt(max(0, 1 - z * z)) * math.cos(a), math.sqrt(max(0, 1 - z * z)) * math.sin(a), z])
        p = at + d * size * r.uniform(0.84, 1.17)
        out = unit(d + r.normal(0, 0.35, 3) + [0, 0, 0.25])
        s = unit(np.cross(out, r.normal(0, 1, 3)))
        t = np.cross(out, s)
        l = leaf * r.uniform(0.7, 1.35)
        c = mix(c0, c1, np.clip(0.45 + 0.4 * d[2] + r.uniform(-0.25, 0.25), 0, 1))
        J.add([p - s * l, p + s * l * 0.8 - t * l * 0.75, p + s * l * 0.7 + t * l * 0.8 + out * 0.1 * l], [(0, 1, 2)], c, leaf=True)


def tree(r, high, spread, stem, c0, c1, clumps=6, leaves=70, bare=0.45):
    P, J = Print(), Paint(r)
    lean = r.uniform(-0.04, 0.04, 2) * high
    fork = high * bare
    J.tube([(0, 0, -0.3), (0, 0, 0.5), (lean[0] * 0.5, lean[1] * 0.5, fork * 0.6), (lean[0], lean[1], fork)], [stem * 0.75, stem * 0.52, stem * 0.42, stem * 0.36], 7, "#7a6a55")
    for i in range(clumps):
        a = 2 * math.pi * i / clumps + r.uniform(-0.4, 0.4)
        k = 0 if i == 0 else r.uniform(0.45, 0.68)
        at = np.array([lean[0] + math.cos(a) * spread * k, lean[1] + math.sin(a) * spread * k, high * (0.86 if i == 0 else r.uniform(0.60, 0.76))])
        J.tube([(lean[0], lean[1], fork * 0.92), (np.array([lean[0], lean[1], fork]) + at) / 2 + [0, 0, -0.2], at], [stem * 0.3, stem * 0.2, stem * 0.08], 5, "#75654f", caps=(False, False))
        q = spread * r.uniform(0.42, 0.55)
        canopy(P, J, at, (q, q, q * 0.66), c0, c1, leaves, leaf=spread * 0.050)
    return P, J


def plantain(r, high):
    """A plantain: a fat soft stem and long torn leaves that arch over."""
    J = Paint(r)
    J.tube([(0, 0, -0.2), (0, 0, high * 0.3), (0.05, 0, high * 0.62)], [0.17, 0.14, 0.08], 6, ["#6f6a3a", "#8b8a4a", "#8fa050"])
    top = np.array([0.05, 0, high * 0.60])
    for i in range(8):
        a = i * 2.4 + r.uniform(-0.3, 0.3)
        rise = r.uniform(0.2, 0.95)
        d = np.array([math.cos(a), math.sin(a), 0])
        l = high * r.uniform(0.50, 0.68)
        side = np.cross(d, (0, 0, 1))
        w = l * 0.105
        at = lambda t: top + d * l * t + np.array([0, 0, l * (rise * 1.25 * t - (0.75 + rise * 0.6) * t * t)])
        c = mix(lin("#59742f"), lin("#93a64a"), r.uniform(0, 1))
        for q in (-1, 1):                                    # the rib is whole; each half is torn into pieces that droop by themselves
            for t0, t1, wide in ((0.10, 0.36, 0.95), (0.36, 0.62, 1.1), (0.62, 0.84, 0.85)):
                cut, sag = r.uniform(0.02, 0.07), r.uniform(0.25, 0.75) * w
                edge = lambda t: at(t) + side * q * w * wide - [0, 0, sag]
                p = [at(t0), edge(t0 + cut + 0.05), edge(t1 - 0.01), at(t1)]
                J.add(p, [(0, 1, 2, 3)], c * r.uniform(0.82, 1.14) * (1.0 if q < 0 else 0.92), leaf=True)
            J.add([at(0.84), at(0.86) + side * q * w * 0.6 - [0, 0, 0.2 * w], at(1.0)], [(0, 1, 2)], c * 0.9, leaf=True)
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


PEOPLE = "#66493a"      # one matt colour, like carved wood, for every person
LINEN = "#cbbd9f"       # and one pale colour, undyed cloth, for what they wear, so that it shows from far off too


def person(r, tall=1.65, hands=((0.35, 0.2, 1.0), (0.35, -0.2, 1.0)), feet=(0.0, 0.0), stoop=0.0, skirt=False):
    """A plain standing figure without a face, looking along x. hands: left and right, in metres for a 1.65 m figure."""
    J = Paint(r)
    c, cloth = lin(PEOPLE), J.tone(LINEN, 0.08)
    k = tall / 1.65
    J.skin, J.cloth = c, cloth
    hip = np.array([0, 0, 0.86])
    lean = np.array([math.sin(stoop), 0, math.cos(stoop)])
    if stoop > 0.5:
        hip = hip + [-0.12, 0, -0.06]
    neck = hip + lean * 0.56
    head = neck + unit(lean + [0.12 * (stoop > 0.3), 0, 0.15]) * 0.21
    s = lambda q: np.asarray(q, float) * k
    trunk, wide = [s(hip - lean * 0.10), s(hip + lean * 0.16), s(hip + lean * 0.40), s(hip + lean * 0.51), s(neck)], [0.135 * k, 0.130 * k, 0.172 * k, 0.150 * k, 0.055 * k]
    if skirt:                                                # a bodice, with the neck left free
        J.tube(trunk[:4], wide[:4], 9, cloth, caps=(False, False), flat=0.72, by=0)
        J.tube(trunk[3:], wide[3:], 9, c, caps=(False, False), flat=0.72, by=0)
    else:                                                    # the drawers close round the hips
        J.tube(trunk[1:], wide[1:], 9, c, caps=(False, False), flat=0.72, by=0)
        J.tube([s(hip - lean * 0.05), s(hip + lean * 0.04), s(hip + lean * 0.17)], [0.095 * k, 0.146 * k, 0.140 * k], 9, cloth * 0.96, flat=0.84, by=0)
    J.tube([s(neck - lean * 0.05), s(head - unit(head - neck) * 0.04)], [0.056 * k, 0.050 * k], 7, (c * 0.95), by=0)
    for i, q in enumerate((1, -1)):
        foot = np.array([feet[i], q * 0.10, 0.0])
        knee = (hip + foot) / 2 + [0.05 + 0.05 * abs(feet[i]) + 0.08 * (stoop > 0.5), q * 0.02, 0.0]
        J.tube([s(hip + [0, q * 0.066, 0.02]), s(knee), s(foot + [0, 0, 0.06])], [0.092 * k, 0.068 * k, 0.045 * k], 6, (c * (0.9 if not skirt else 0.8)), by=0)
        J.tube([s(foot + [-0.06, 0, 0.035]), s(foot + [0.17, 0, 0.03])], [0.045 * k, 0.035 * k], 5, (c * 0.8), by=0)
        if not skirt:                                        # loose drawers to the knee
            down = knee - hip
            J.tube([s(hip + lean * 0.13 + [0, q * 0.050, 0]), s(hip + [0, q * 0.062, 0]), s(hip + down * 0.86 + [0, q * 0.012, 0])], [0.098 * k, 0.118 * k, 0.112 * k], 8, cloth * 0.96, by=0)
        sh = neck + np.array([0, q * 0.185, 0]) - lean * 0.05
        hand = np.array(hands[i], float)
        el = (sh + hand) / 2 + np.array([-0.06, q * 0.07, -0.08])
        J.tube([s(neck - lean * 0.07 + [0, q * 0.08, 0]), s(sh), s(el), s(hand)], [0.050 * k, 0.062 * k, 0.046 * k, 0.034 * k], 6, (c), by=0)
        if skirt:                                            # short sleeves
            J.tube([s(neck - lean * 0.06 + [0, q * 0.10, 0]), s(sh), s(sh + (el - sh) * 0.62)], [0.052 * k, 0.074 * k, 0.066 * k], 6, cloth, caps=(False, False), by=0)
        J.tube([s(hand), s(hand + unit(hand - el) * 0.09)], [0.042 * k, 0.03 * k], 5, (c * 0.95), by=0)
    if skirt:
        mid = (feet[0] + feet[1]) / 2 + 0.03
        J.tube([s(hip + lean * 0.15), s(hip), s([hip[0] * 0.45 + mid * 0.6, 0, 0.46]), s([hip[0] * 0.3 + mid * 0.7, 0, 0.22])], [0.136 * k, 0.166 * k, 0.232 * k, 0.268 * k], 11, cloth * 0.94, by=0)
    prof = [(0.012, -0.115), (0.062, -0.09), (0.088, -0.02), (0.090, 0.04), (0.062, 0.095), (0.01, 0.12)]
    J.lathe([(a * k, b * k) for a, b in prof], 8, s(head), [(c * 1.05)] * 6)
    J.lathe([(0.094 * k, 0.015 * k), (0.100 * k, 0.05 * k), (0.072 * k, 0.11 * k), (0.01, 0.135 * k)], 8, s(head), [cloth] * 4)      # a cap
    return J


def stalk(J, a, b, wide, c, end):
    """One cane, four-sided, with its pale cut ends."""
    d, s, u = along(a, b)
    t = J.r.uniform(0, math.pi / 2)
    s, u = (s * math.cos(t) + u * math.sin(t)) * wide / 2, (u * math.cos(t) - s * math.sin(t)) * wide / 2
    p = [e + q for e in (np.asarray(a, float), np.asarray(b, float)) for q in (-s - u, s - u, s + u, u - s)]
    J.add(p, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (3, 2, 1, 0), (4, 5, 6, 7)], [J.tone(c, 0.15)] * 4 + [lin(end)] * 2)


def bundle(J, a, b, thick, colours=("#93a04b", "#a9ad55", "#7f9141", "#c2b066"), end="#cdbd7e"):
    """Cut canes of uneven length, tied together."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d, s, u = along(a, b)
    for i in range(11):
        t = 2 * math.pi * (i / 8 if i < 8 else (i - 8) / 3 + 0.1) + J.r.uniform(-0.12, 0.12)
        o = (s * math.cos(t) + u * math.sin(t)) * thick * (0.76 if i < 8 else 0.27)
        lo, hi = J.r.uniform(-0.09, 0.07), J.r.uniform(-0.10, 0.16)
        stalk(J, a + o * J.r.uniform(0.9, 1.15) + d * lo, b + o * J.r.uniform(0.9, 1.15) + d * hi, thick * J.r.uniform(0.42, 0.52), J.r.choice(colours), end)
    for t in (0.25, 0.75):
        p = a + (b - a) * t
        J.tube([p - d * 0.025, p + d * 0.025], [thick * 1.06] * 2, 7, "#7d6a3e", caps=(False, False))


def armful(J, at, wide, n):
    """Loose dried stalks carried across both arms, each lying a little its own way."""
    at = np.asarray(at, float)
    for _ in range(n):
        a, e = J.r.uniform(0, 2 * math.pi), math.sqrt(J.r.uniform(0, 1))
        o = at + [0.075 * e * math.cos(a), J.r.uniform(-0.10, 0.10), 0.095 * e * math.sin(a)]
        l = np.array([J.r.normal(0, 0.09), 1, J.r.normal(-0.02, 0.07)]) * wide * J.r.uniform(0.38, 0.54)
        stalk(J, o - l, o + l, J.r.uniform(0.028, 0.042), J.r.choice(["#c9b27a", "#d8c78f", "#b89d62", "#a98f58"]), "#e0d2a4")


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
LOW, FIRE, STILL, CURE = -1.37, -3.66, -3.95, -2.40      # floors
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
        J.beam((-6.72, y, 3.05), (-6.72, y, 6.5), 0.30, 0.30, TIMBER)      # on the wall shared with the boiling house
    J.beam((e, -e, 6.6), (e, e, 6.6), 0.30, 0.30, TIMBER)
    J.beam((-6.72, -e, 6.6), (-6.72, e, 6.6), 0.30, 0.30, TIMBER)
    for x in at:                                            # the frames, as in Ligon's section
        deep = 0.60 if x == 0 else 0.34
        J.beam((x, -e - 0.2, 6.45), (x, e + 0.2, 6.45), 0.40 if x == 0 else 0.26, deep, TIMBER)
        full = abs(x) != 3.05
        for s in (-1, 1):
            if full:
                J.beam((x, s * 3.1, 6.7), (x, s * 3.1, 9.55), 0.18, 0.20, TIMBER)
                J.beam((x, s * 2.6, 6.7), (x, s * 1.1, 9.45), 0.14, 0.16, TIMBER)
                J.beam((x, s * 0.5, 9.5), (x, s * 1.5, 11.0), 0.13, 0.15, TIMBER)
            if full or s > 0:
                J.beam((x, s * (e - 0.1), 3.2), (x, s * 3.1, 6.3), 0.18, 0.22, TIMBER)
        if full or x < 0:
            J.beam((x, -3.3, 9.5), (x, 3.3, 9.5), 0.18, 0.20, TIMBER)
    for x in at:                                            # outside props
        for s in (-1, 1):
            if s < 0 and abs(x) < 5:
                continue                                    # the cane platform stands here
            J.beam((x, s * (e + 2.1), 0.0), (x, s * (e + 0.1), 2.5), 0.17, 0.20, TIMBER)
    for y in at[1:-1]:
        J.beam((e + 2.1, y, 0.0), (e + 0.1, y, 2.5), 0.17, 0.20, TIMBER)
    gable_roof(P, J, -6.55, 6.55, 6.35, 6.82, 12.45, "shingle", over=1.12, bare=[(-5.4, 5.4, -1)], step=3.1, timber=TIMBER, lath=99)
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
    # south and north ends, each with two wide openings, as on the plan
    ridge = 7.0 - 1.37 - 0.12 + 1.37 - 1.37
    g = ridge - (LOW + 3.5)
    wall(P, J, (x0, y0), (x1, y0), top, t, [(2.6, lift, 4.4, lift + 2.3), (5.8, lift + 0.9, 7.2, lift + 2.2)], "coral", "smoke", gable=g, z=b)
    wall(P, J, (x1, y1), (x0, y1), top, t, [(4.2, lift, 6.2, lift + 2.3), (7.0, lift + 1.0, 8.0, lift + 2.2)], "coral", "smoke", gable=g, z=b)
    # the west wall is cut down to a sill so that the coppers can be seen; both corners stand full height
    wall(P, J, (x0, y0 + 2.7), (x0, y0), top, t, [(1.2, lift, 2.05, lift + 2.1)], "coral", "smoke", z=b, ends="fc")    # with the door to the stair
    wall(P, J, (x0, y1), (x0, y1 - 0.9), top, t, [], "coral", "smoke", z=b, ends="cf")
    mouths = [(y1 - 0.9 - y - 0.35, 0.24, y1 - 0.9 - y + 0.35, 1.05) for y, _ in reversed(PANS)]
    wall(P, J, (x0, y1 - 0.9), (x0, y0 + 2.7), sill, t, mouths, "coral", "smoke", z=b, ends="jj")
    # the wall shared with the mill
    wall(P, J, (x1, y0), (x1, y1), 3.05 - b, t, [(6.9 + 3.55, 3.9, 6.9 + 4.75, 3.9 + 2.0)], "coral", "smoke", z=b)
    P.panel((x0 + t, y0 + t, LOW), (1, 0, 0), (0, 1, 0), [(0, 0), (x1 - x0 - 2 * t, 0), (x1 - x0 - 2 * t, y1 - y0 - 2 * t), (0, y1 - y0 - 2 * t)], "flags")
    # nine steps down from the mill
    for i in range(9):
        z = -1.37 * (i + 1) / 9.0
        x = x1 - t - 0.29 * i
        J.box((x - 0.29, 3.6, LOW), (x, 4.7, min(-0.02, z + 0.13)), "#a4967e")
    J.box((x1 - t, 3.6, LOW), (x1, 4.7, -0.01), "#a4967e")
    q, up = t * g / ((x1 - x0) / 2), 3.05 - LOW - 3.5        # its two ends stand higher than the end walls that meet it there
    P.panel((x1 - t, y0, LOW + 3.5), (1, 0, 0), (0, 0, 1), [(0, q), (t, 0), (t, up), (0, up)], "coral")
    P.panel((x1, y1, LOW + 3.5), (-1, 0, 0), (0, 0, 1), [(0, 0), (t, q), (t, up), (0, up)], "coral")
    # posts and plate that carry the open side of the roof
    M = place((x0 + x1) / 2, 0, LOW + 3.5, 90)
    R, Q = Paint(r), Print()
    half = (x1 - x0) / 2
    down = math.hypot(half, g) / half                        # along the slope for each metre across; the east side stops at the wall
    gable_roof(Q, R, y0 + 0.05, y1 - 0.05, half, 0.0, g, "shingle", over=(-t * down, 0.35), bare=[(y0 + 1.5, y1 - 1.0, 1)], step=1.7, timber=OLD, lath=99, end_over=0.30)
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
    tub(J, (-9.62, 4.85), (-8.95, 6.0), LOW, 0.55, "#7d654c", "#c9c4b4", 0.42)          # lime water or lye
    thing("juice_pipe", J)
    J = Paint(seed("cooling"))
    tub(J, (-14.25, -4.95), (-12.2, -3.65), LOW, 0.60, "#86725a", "#4a2712", 0.42)
    thing("cooling_cistern", J)


def pot(J, x, y, z, fill, pan=None):
    """A cone of fired clay, point down, brown sugar at its top. z is the level of its rim."""
    n, turn = 7, J.r.uniform(0, 1)
    c = J.tone(J.r.choice(["#a85f3f", "#b56d49", "#9c5638"]), 0.10)
    ring = lambda q, h: [(x + q * math.cos(2 * math.pi * (i + turn) / n), y + q * math.sin(2 * math.pi * (i + turn) / n), z + h) for i in range(n)]
    out, rim, tip = ring(0.20, 0.0), ring(0.172, 0.0), (x, y, z - 0.70)
    J.add(out + [tip], [(i, n, (i + 1) % n) for i in range(n)], [[c, c * 0.7, c]] * n, soft=True)
    J.add(out + rim, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], c * 1.15)
    J.add(ring(0.174, -0.035), [tuple(range(n))], lin(fill) * J.r.uniform(0.85, 1.15))
    if pan is not None:
        J.lathe([(0.10, 0.0), (0.17, 0.11), (0.14, 0.10), (0.01, 0.06)], 7, (x, y, pan), ["#8f5236", "#a9623f", "#4a2515", "#3a1c10"])


def filling_room():
    r = seed("filling")
    J = Paint(r)
    x0, x1, y0, y1, z = -9.95, -7.12, -6.2, 3.3, LOW + 1.2
    a = 0.27
    spots = [(x1 - a, y) for y in np.arange(y0 + a, y1 - 0.1, 0.50)] + [(x0 + a, y) for y in np.arange(y0 + a, y1 - 0.9, 0.50)]
    spots += [(x, y0 + a) for x in np.arange(x0 + a + 0.50, x1 - 0.6, 0.50)] + [(x, y1 - a) for x in np.arange(x0 + 1.4, x1 - 0.6, 0.50)]
    for x, y in spots:
        pot(J, x, y, z, r.choice(["#7a4a24", "#94642f", "#5f3a1c"]))
    for p, q in ((x0 + 0.02, x0 + 0.52), (x1 - 0.52, x1 - 0.02)):
        for x in (p, q):
            J.beam((x, y0, z - 0.10), (x, y1, z - 0.10), 0.05, 0.10, PALE)
        for y in np.arange(y0 + 0.05, y1, 1.85):
            for x in (p, q):
                J.beam((x, y, LOW), (x, y, z - 0.1), 0.08, 0.08, PALE)
    for p, q in ((y0 + 0.02, y0 + 0.52), (y1 - 0.52, y1 - 0.02)):
        for y in (p, q):
            J.beam((x0, y, z - 0.10), (x1, y, z - 0.10), 0.05, 0.10, PALE)
    thing("filling_room", J)


def fire_room():
    r = seed("fire")
    P, J, E = Print(), Paint(r), Paint(r)
    E.least = 0.10                                           # embers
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
        E.add(p[2 * k:3 * k], [tuple(range(k))[::-1]], [[lin("#d8622a") if 0 < i < k - 1 and (i < 3 or i > k - 4) else lin("#2c120b") for i in range(k)][::-1]])
        E.add([(x1 + 0.45, y - 0.33, FIRE + 0.05), (X, y - 0.33, FIRE + 0.05), (X, y + 0.33, FIRE + 0.05), (x1 + 0.45, y + 0.33, FIRE + 0.05)], [(0, 1, 2, 3)], [[lin("#e8803a"), lin("#6d4a38"), lin("#6d4a38"), lin("#e8803a")]])
        J.add([(x1 + 0.2, y - 0.33, FIRE + 0.055), (X - 0.5, y - 0.4, FIRE + 0.012), (X - 0.5, y + 0.4, FIRE + 0.012), (x1 + 0.2, y + 0.33, FIRE + 0.055)], [(0, 1, 2, 3)], lin("#5c5049"))
    # a lean-to of shingles on posts, open to the west, left open over the two southern mouths
    hi, lo = np.array([x1 - 0.02, 0, -0.62]), np.array([x0 - 0.35, 0, -1.42])
    d, n = unit(lo - hi), unit(np.cross(lo - hi, (0, -1, 0)))
    n = n if n[2] > 0 else -n
    long = np.linalg.norm(lo - hi)
    ya, yb = 1.95, y1 - 0.45
    P.panel(lo + n * 0.10 + [0, yb, 0], (0, -1, 0), -d, [(0, 0), (yb - ya, 0), (yb - ya, long), (0, long)], "shingle")
    J.add([hi + [0, ya, 0], hi + [0, yb, 0], lo + [0, yb, 0], lo + [0, ya, 0]], [(3, 2, 1, 0) if n[2] < 0 else (0, 1, 2, 3)][::1], lin("#4a3a2e"))
    J.add([lo + [0, ya, 0], lo + [0, yb, 0], lo + n * 0.1 + [0, yb, 0], lo + n * 0.1 + [0, ya, 0]], [(3, 2, 1, 0)], lin("#6d6458"))
    J.add([lo + [0, ya, 0], hi + [0, ya, 0], hi + n * 0.1 + [0, ya, 0], lo + n * 0.1 + [0, ya, 0]], [(0, 1, 2, 3)], lin("#6d6458"))
    for y in np.arange(-3.3, yb, 1.05):
        J.beam(hi + [0, y, -0.05], lo + [0, y, -0.05], 0.09, 0.12, TIMBER)
    J.beam((x0 - 0.05, -3.5, -1.50), (x0 - 0.05, y1 - 0.45, -1.50), 0.16, 0.18, TIMBER)
    for y in (-3.4, 0.0, 3.2, 6.3):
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
    thing("fire_room", E)


def wood_pile():
    r = seed("wood")
    J = Paint(r)                                             # dried cane, long and low
    n = 7
    prof = [(-1.02, 0.0), (-1.04, 0.95), (-0.78, 1.28), (0.0, 1.45), (0.78, 1.28), (1.04, 0.95), (1.02, 0.0)]
    pts = [(x * (1 + r.uniform(-0.05, 0.05)), y, z * (1 + r.uniform(-0.05, 0.05))) for y in np.linspace(-2.9, 2.9, n) for x, z in prof]
    f = [(i * 7 + j, i * 7 + j + 1, (i + 1) * 7 + j + 1, (i + 1) * 7 + j) for i in range(n - 1) for j in range(6)]
    P = Print()
    P.sheet(pts, f, [(y, q) for y in np.linspace(0, 5.8, n) for q in (0, 0.95, 1.35, 2.15, 2.95, 3.35, 4.3)], "stalks:dry")
    P.sheet(pts[:7], [tuple(range(7))[::-1]], prof, "ends")
    P.sheet(pts[-7:], [tuple(range(7))], prof, "ends")
    for _ in range(280):
        k = r.uniform(0, 5.999)
        i = int(k)
        a, b = np.array(prof[i]), np.array(prof[i + 1])
        x, z = (a + (b - a) * (k - i)) * r.uniform(0.98, 1.05)
        y = r.uniform(-2.5, 2.5)
        l, t = r.uniform(0.35, 0.75), r.normal(0, 0.10)
        w = unit(np.append(b - a, 0)[[0, 2, 1]]) * 0.035
        c = J.tone(r.choice(["#b9a474", "#a18a5c", "#cbbb8c", "#8d7850"]), 0.1)
        p = np.array([x, y, z])
        d = np.array([t * w[0] * 8, l, t * w[2] * 8])
        J.add([p - d - w, p - d + w, p + d + w, p + d - w], [(0, 1, 2, 3)], c, leaf=True)
    for y in (-1.5, 0.2, 1.7):                               # weighted with poles
        for (x0, z0), (x1, z1) in zip(prof[1:-1], prof[2:-1]):
            J.beam((x0 * 1.04, y, z0 * 1.03), (x1 * 1.04, y, z1 * 1.03), 0.07, 0.05, OLD)
    for y in (-5, 1.6):
        thing("wood_pile", P, place(-24.6, y, ground(-24.6, y) - 0.02), share="dried_cane")
        thing("wood_pile", J, place(-24.6, y, ground(-24.6, y) - 0.02), share="dried_cane_loose")
    J = Paint(r)
    z, row = 0.12, 0
    while z < 1.15:
        for y in np.arange(-1.4 + 0.12 * (row % 2) + 0.03 * row, 1.5 - 0.03 * row, 0.24):
            a, e = r.uniform(0.10, 0.135), r.uniform(-0.08, 0.08)
            J.tube([(-0.6 + e, y, z), (0.6 + e, y, z)], [a, a * r.uniform(0.9, 1.05)], 6, r.choice(["#8a6a4c", "#7b5d44", "#9b7b58"]), by=0.15, soft=False)
            for q in (-0.605, 0.605):
                J.add([(q + e, y + a * 0.86 * math.cos(w), z + a * 0.86 * math.sin(w)) for w in np.linspace(0, 2 * math.pi, 6, endpoint=False)], [tuple(range(6))], J.tone("#c9a878", 0.1))
        z += 0.205
        row += 1
    thing("wood_pile", J, place(-23.6, 7.4, ground(-23.6, 7.4) - 0.02))


def still_house():
    r = seed("still")
    P, J = Print(), Paint(r)
    lx, ly, t = 4.9, 3.3, 0.45
    # built about its own middle; long side east to west
    a, b = lx / 2, ly / 2
    d = 0.5
    wall(P, J, (-a, -b), (a, -b), 2.6 + d, t, [(1.0, d, 4.35, d + 2.2)], "coral", "smoke", z=-d)
    wall(P, J, (a, -b), (a, b), 2.6 + d, t, [], "coral", "smoke", gable=1.65, z=-d)
    wall(P, J, (a, b), (-a, b), 2.6 + d, t, [(1.2, d + 1.0, 2.0, d + 1.9)], "coral", "smoke", z=-d)
    wall(P, J, (-a, b), (-a, -b), 2.6 + d, t, [(1.1, d + 1.0, 2.2, d + 1.9)], "coral", "smoke", gable=1.65, z=-d)
    gable_roof(P, J, -a + 0.05, a - 0.05, b, 2.6, 4.25, "shingle", over=0.35, bare=[(-1.5, 2.3, -1)], step=1.2, timber=OLD, lath=99, end_over=0.25)
    P.panel((-a + t, -b + t, 0.02), (1, 0, 0), (0, 1, 0), [(0, 0), (lx - 2 * t, 0), (lx - 2 * t, ly - 2 * t), (0, ly - 2 * t)], "flags")
    for x, wide, y in ((-0.72, 1.4, 0.18), (1.22, 1.1, 0.46)):             # two stills on their hearths, with bent necks
        q = wide / 2
        J.lathe([(q + 0.12, 0.0), (q + 0.12, 0.55), (q - 0.05, 0.60)], 12, (x, y, 0), ["#8a6f55", "#7c624b", "#6b5440"], soft=False)
        J.lathe([(q * 0.98, 0.55), (q, 0.85), (q * 0.80, 1.12), (q * 0.36, 1.28), (q * 0.30, 1.50), (q * 0.36, 1.62), (0.02, 1.72)], 14, (x, y, 0), ["#8a4a2c", "#c97a48", "#d98a55", "#b0683c", "#c97a48", "#d98a55", "#c97a48"])
        J.tube([(x, y, 1.6), (x - 0.10, y - 0.32, 1.70), (x - 0.12, y - 0.72, 1.40), (x - 0.12, y - 0.92, 0.80)], [0.10, 0.085, 0.065, 0.045], 8, "#c97a48")
    tub(J, (-0.10, -1.18), (1.98, -0.42), 0, 0.55, "#86725a", "#5a3a1e", 0.42)
    J.box((-2.2, 0.62, 0.0), (-1.5, 1.25, 5.1), "#b3a68e")
    J.box((-2.26, 0.56, 5.1), (-1.44, 1.31, 5.28), "#a0937c")
    m = place(-19.1, 8.5, STILL)
    Q, K = Print(), Paint(r)
    move(Q, P, m)
    K.put(J, m)
    thing("still_house", Q)
    thing("still_house", K)


CUT = (-9.6, 0.65)                                          # the end of the curing house that is opened
POTS = CURE + 2.54                                          # its pot floor


def curing_house():
    r = seed("cure")
    P, J = Print(), Paint(r)
    x0, x1, y0, y1, t = -29.25, 1.25, -27.1, -14.9, 0.6
    d = 0.6
    b = CURE - d
    top, g = 5.6 + d, 4.3
    # the south wall is cut down over the open end
    wall(P, J, (x0, y0), (CUT[0], y0), top, t, [(x, d + 3.3, x + 0.55, d + 4.3) for x in (5.0, 14.0)], "coral", "coral", z=b, ends="cf")
    wall(P, J, (CUT[0], y0), (CUT[1], y0), d + 0.55, t, [], "coral", "coral", z=b, ends="jj")
    wall(P, J, (CUT[1], y0), (x1, y0), top, t, [], "coral", "coral", z=b, ends="fc")
    wall(P, J, (x1, y0), (x1, y1), top, t, [], "coral", "coral", gable=g, z=b)
    wall(P, J, (x1, y1), (x0, y1), top, t, [(12.0, d + 2.54, 13.4, d + 4.8), (17.0, d, 18.4, d + 2.1)], "coral", "coral", z=b)
    wall(P, J, (x0, y1), (x0, y0), top, t, [(5.7, d + 6.3, 6.4, d + 7.3)], "coral", "coral", gable=g, z=b)
    M = place(0, (y0 + y1) / 2, CURE + 5.6)
    R, Q = Paint(r), Print()
    gable_roof(Q, R, x0 + 0.05, x1 - 0.05, 6.1, 0.0, 4.35, "shingle", over=0.45, bare=[(CUT[0] - 0.2, CUT[1] + 0.2, -1)], step=1.7, timber=TIMBER, lath=99, end_over=0.30)
    move(P, Q, M)
    J.put(R, M)
    for z in (1.5, 3.0):
        y = y0 + 6.1 * z / 4.35 + 0.1
        J.beam((CUT[0] - 0.8, y, CURE + 5.6 + z), (x1 + 0.1, y, CURE + 5.6 + z), 0.14, 0.16, TIMBER)
    inner = [(x0 + t, y0 + t), (x1 - t, y1 - t)]
    P.panel((x0 + t, y0 + t, CURE), (1, 0, 0), (0, 1, 0), [(0, 0), (x1 - x0 - 2 * t, 0), (x1 - x0 - 2 * t, y1 - y0 - 2 * t), (0, y1 - y0 - 2 * t)], "flags", 0.8)
    # tie beams, and the plate over the open end
    for x in (-8.6, -5.2, -1.8):
        J.beam((x, y0 + 0.2, CURE + 5.6), (x, y1 - 0.2, CURE + 5.6), 0.20, 0.24, TIMBER)
        J.beam((x, (y0 + y1) / 2, CURE + 5.6), (x, (y0 + y1) / 2, CURE + 9.8), 0.16, 0.16, TIMBER)
        J.beam((x, y0 + 0.32, b + d + 0.5), (x, y0 + 0.32, CURE + 5.5), 0.22, 0.22, TIMBER)
    J.beam((CUT[0] - 0.2, y0 + 0.3, CURE + 5.55), (CUT[1] + 0.2, y0 + 0.3, CURE + 5.55), 0.24, 0.22, TIMBER)
    # the raised floor on its posts, left open under the pots so that they drip into gutters
    for x in np.arange(CUT[0] + 0.3, CUT[1] + 0.2, 1.62):
        J.beam((x, y0 + t - 0.3, POTS - 0.16), (x, y1 - t, POTS - 0.16), 0.16, 0.24, OLD)
        for y in (-26.2, -22.6, -19.3, -15.9):
            J.beam((x, y, CURE), (x, y, POTS - 0.28), 0.16, 0.16, OLD)
    for y in np.arange(-22.15, -19.7, 0.30):                 # the passage down the middle
        J.beam((CUT[0] - 0.2, y, POTS - 0.01), (x1 - t, y, POTS - 0.01), 0.28, 0.05, "#967a59", by=0.14)
    # a partition closes off the part that is not shown
    w, h = y1 - y0 - 2 * t, 5.6
    P.panel((CUT[0] - 0.3, y0 + t, CURE), (0, 1, 0), (0, 0, 1), [(0, 0), (w, 0), (w, h), (w / 2, h + 4.2), (0, h)], "daub", 0.7)
    # gutters below, and the cisterns that take the molasses at the corners
    for lo, hi in (((-1.15, -26.4), (0.55, -24.6)), ((-1.15, -17.4), (0.55, -15.6))):
        tub(J, lo, hi, CURE, 0.45, "#8b7a63", "#24130b", 0.32)
    for y in (-25.5, -23.6, -18.4, -16.5):
        J.beam((CUT[0], y, CURE + 0.62), (-1.0, y, CURE + 0.48), 0.24, 0.08, "#5c4431")
    # an outside stair on the north side, up to the pot floor
    door = x1 - 12.7
    n = 11
    for i in range(n):
        z = CURE + 2.54 * (n - i) / n
        x = door - 0.9 - 0.30 * i
        J.box((x - 0.30, y1, b), (x, y1 + 1.25, z), "#a4967e", skip=("b",))
    J.box((door - 0.9, y1, b), (door + 0.9, y1 + 1.25, CURE + 2.54), "#a4967e", skip=("b",))
    thing("curing_house", P)
    thing("curing_house", J)


def sugar_pots():
    """Rows of clay cones in rails, at the open end only, on both sides of the passage."""
    r = seed("pots")
    J = Paint(r)
    z = POTS + 0.95
    xs = np.arange(CUT[0] + 0.25, CUT[1] - 0.30, 0.485)
    rows = [-26.15 + 0.83 * i for i in range(5)] + [-19.25 + 0.83 * i for i in range(5)]
    for k, y in enumerate(rows):
        for x in xs:
            pot(J, x, y, z, r.choice(["#8a5a2c", "#a87a42", "#6f4420", "#b98d55"]), pan=POTS - 0.03 if k < 2 else None)
        for q in (-0.21, 0.21):
            J.beam((CUT[0] - 0.1, y + q, z - 0.12), (CUT[1] + 0.1, y + q, z - 0.12), 0.06, 0.11, PALE)
            for x in np.arange(CUT[0] + 0.05, CUT[1] + 0.1, 3.3):
                J.beam((x, y + q, POTS - 0.05), (x, y + q, z - 0.1), 0.08, 0.08, PALE)
        J.beam((CUT[0] - 0.1, y, POTS - 0.03), (CUT[1] + 0.1, y, POTS - 0.03), 0.50, 0.05, "#8d7253", by=0.12)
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
        zz = z + 0.40 + layer * 0.72
        a, t = r.normal(0, 0.16), r.normal(0, 0.05)
        l = r.uniform(0.7, 0.95)
        d = np.array([math.cos(a), math.sin(a), t]) * l
        x = np.clip(x, x0 + 1.05, x1 - 1.05)
        J.beam(np.array([x, y, zz]) - d, np.array([x, y, zz]) + d, 0.055, 0.055, r.choice(["#8f9a45", "#a6a852", "#7a8a3c", "#b9ab62"]), by=0.15)
    P = Print()
    ym = (y0 + y1) / 2 + 0.15
    prof = [(-1.05, 0.10), (-0.92, 0.45), (-0.50, 0.80), (0.0, 0.92), (0.50, 0.80), (0.92, 0.45), (1.05, 0.10)]
    P.sheet([(x, ym + a, z + b * r.uniform(0.93, 1.04)) for a, b in prof for x in (-3.7, 0, 3.7)], [(3 * i + j, 3 * i + j + 1, 3 * i + j + 4, 3 * i + j + 3) for i in range(6) for j in (0, 1)],
            [(x, 0.45 * i) for i in range(7) for x in (0, 3.7, 7.4)], "stalks:green")
    P.sheet([(-3.7, ym + a, z + b) for a, b in prof], [tuple(range(7))], [(a, b) for a, b in prof], "ends")
    P.sheet([(3.7, ym + a, z + b) for a, b in prof], [tuple(range(7))[::-1]], [(a, b) for a, b in prof], "ends")
    thing("cane_platform", P)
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
    P = Print()
    P.sheet(pts, f, [q[:2] for q in pts], "straw")
    thing("trash_heap", P, place(22, -18, 0))
    for _ in range(900):                                     # crushed stalks, every way
        a, q = r.uniform(0, 2 * math.pi), math.sqrt(r.uniform(0, 1.08))
        x, y = 4.1 * q * math.cos(a), 4.1 * q * math.sin(a)
        z = ground(22 + x, -18 + y) + 2.5 * (0.5 + 0.5 * math.cos(math.pi * min(q, 1))) + 0.03
        d = unit([r.normal(), r.normal(), r.normal(0, 0.25) - 0.0]) * r.uniform(0.25, 0.55)
        s = unit(np.cross(d, (0, 0, 1))) * r.uniform(0.03, 0.06)
        p = np.array([x, y, z])
        J.add([p - d - s, p - d + s, p + d + [0, 0, 0.1]], [(0, 1, 2)], J.tone(r.choice(["#c9b479", "#b8a064", "#ddcb93", "#98834f"]), 0.1), leaf=True)
    for _ in range(420):                                     # and a thin layer spread to dry beside it
        x, y = r.uniform(DRYING[0] - 0.3, DRYING[1] + 0.3), r.uniform(DRYING[2] - 0.3, DRYING[3] + 0.3)
        a = r.uniform(0, math.pi)
        d, w = np.array([math.cos(a), math.sin(a), 0.03]) * r.uniform(0.3, 0.6), np.array([-math.sin(a), math.cos(a), 0]) * 0.04
        p = np.array([x - 22, y + 18, ground(x, y) + r.uniform(0.03, 0.12)])
        J.add([p - d - w, p - d + w, p + d], [(0, 1, 2)], J.tone(r.choice(["#c9b479", "#b8a064", "#ddcb93", "#98834f"]), 0.1), leaf=True)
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
    for rib, way in ((ribs[0], -1), (ribs[8], 1)):           # the two ends are closed with upright boards
        low = [(p[0], p[1], rib[0][2]) for p in rib]
        for k in range(6):
            q = [rib[k], rib[k + 1], low[k + 1], low[k]]
            q = [p for i, p in enumerate(q) if i < 2 or p[2] < q[3 - i][2] - 0.01]
            J.add(q, [tuple(range(len(q)))[::way]], J.tone("#86705a", 0.12))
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
        J.beam((-0.4, s * 2.95, high + 0.36), foot + [0.9, s * 0.1, 0.45], 0.13, 0.14, "#75604c")
    J.beam((-0.4, -3.1, high + 0.36), (-0.4, 3.1, high + 0.36), 0.18, 0.2, "#6b5545")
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
    """A square of tall cane: a mass of leaves with many small arching blades above it."""
    P, J = Print(), Paint(r)
    n = 5
    g = np.linspace(-size / 2, size / 2, n + 1)
    rim = seed("rim")                                        # all squares share one rim, so that no gap opens between them
    z = {(i, j): body * rim.uniform(0.92, 1.08) for i in range(n) for j in range(n) if i * j == 0}
    z |= {(i, j): body * r.uniform(0.84, 1.14) for i in range(1, n) for j in range(1, n)}
    pts = [(g[i], g[j], z[i % n, j % n]) for i in range(n + 1) for j in range(n + 1)]
    f = [(i * (n + 1) + j, (i + 1) * (n + 1) + j, (i + 1) * (n + 1) + j + 1, i * (n + 1) + j + 1) for i in range(n) for j in range(n)]
    P.sheet(pts, f, [q[:2] for q in pts], "cane")
    c0, c1 = lin(c_low), lin(c_high)
    rows = across(size)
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
        J.blade((x, y, body * r.uniform(0.85, 1.05)), d, r.uniform(1.0, 1.6) * high / 2.4, r.uniform(0.11, 0.19), r.uniform(0.4, 1.1), lo, hi)
    return P, J


def across(size):
    """Where the eight rows of a square of field stand."""
    return (np.arange(8) + 0.5) * size / 8 - size / 2


def cane_edge(r, size, high, body):
    """The side of a field of ripe cane, facing south: the stalks can be seen."""
    P, J = Print(), Paint(r)
    P.panel((-size / 2, 0.40, -0.1), (1, 0, 0), (0, -0.05, 1), [(0, 0), (size, 0), (size, body + 0.1), (0, body + 0.1)], "standing")
    for i in range(int(size * 6)):
        x, y = r.uniform(-size / 2, size / 2), r.uniform(-0.12, 0.34)
        lean = r.normal(0, 0.10, 2)
        h = r.uniform(1.4, 1.85) * high / 2.4
        c = lin(r.choice(["#a5a24a", "#b7ad58", "#8f9a45", "#a8894a"]))
        w = 0.035
        J.add([(x - w, y, 0), (x + w, y, 0), (x + lean[0] + w * 0.8, y + lean[1], h), (x + lean[0] - w * 0.8, y + lean[1], h)], [(0, 1, 2, 3)], [[c * 0.7, c * 0.7, c, c]], leaf=True)
    for i in range(int(size * 7)):
        x, y, z = r.uniform(-size / 2, size / 2), r.uniform(-0.2, 0.3), r.uniform(0.5, 1.0) * body
        a = r.uniform(math.pi * 1.05, math.pi * 1.95)
        old = r.uniform() < 0.45 * (1.35 - z / body)
        c0, c1 = (lin("#8a7440"), lin("#bfa566")) if old else (lin("#66782f"), lin("#a9b554"))
        J.blade((x, y, z), (math.cos(a) * 0.8, math.sin(a) * 0.8, r.uniform(0.1, 1.4)), r.uniform(0.7, 1.25) * high / 2.4, r.uniform(0.08, 0.14), r.uniform(0.7, 1.4), c0 * r.uniform(0.8, 1.1), c1)
    return P, J


def lay(field, size, make, kinds):
    """Cover a field with squares of the same few meshes."""
    x0, x1, y0, y1 = FIELDS[field]
    name = field.removesuffix("_2")
    nx, ny = round((x1 - x0) / size), round((y1 - y0) / size)
    sx, sy = (x1 - x0) / nx, (y1 - y0) / ny
    r = seed(field + "lay")
    shapes = {}
    for i in range(nx):
        for j in range(ny):
            k = f"{field}{int(r.integers(kinds))}"
            if k not in shapes:
                shapes[k] = make(seed(k))
            x, y = x0 + (i + 0.5) * sx, y0 + (j + 0.5) * sy
            thing(name, shapes[k], slope_at(x, y, np.diag([sx / size, sy / size, 1, 1])), share=k)


def lay_ripe(field, size=5.0, high=2.4, kinds=4):
    """Ripe cane: squares cut to the even slope of the field so that they meet, those at the rim with their own light, and
    the standing canes all round."""
    x0, x1, y0, y1 = FIELDS[field]
    nx, ny = round((x1 - x0) / size), round((y1 - y0) / size)
    sx, sy = (x1 - x0) / nx, (y1 - y0) / ny
    _, gx, gy = even(field)
    r = seed(field + "lay")
    shapes = {}

    def put(key, make, x, y, turn, wide, deep):
        a = math.radians(turn)
        along_x, along_y = gx * math.cos(a) + gy * math.sin(a), gy * math.cos(a) - gx * math.sin(a)
        if key not in shapes:
            shapes[key] = make(seed(key))
            for part in shapes[key]:
                part.v = [p * [wide, deep, 1] + [0, 0, along_x * p[0] * wide + along_y * p[1] * deep] for p in part.v]
        thing("cane_ripe", shapes[key], place(x, y, ground(x, y), turn), share=key)

    for i in range(nx):
        for j in range(ny):
            rim = ("w" if i == 0 else "e" if i == nx - 1 else "") + ("s" if j == 0 else "n" if j == ny - 1 else "")
            put(f"{field}_{rim or int(r.integers(kinds))}", lambda q: cane_tile(q, size, high, 165 if rim else 95, 1.75, "#667b2e", "#c3c862", 0.10), x0 + (i + 0.5) * sx, y0 + (j + 0.5) * sy, 0, sx / size, sy / size)
    for side, turn in (("s", 0), ("e", 90), ("n", 180), ("w", 270)):
        n, w = (nx, sx) if side in "sn" else (ny, sy)
        for i in range(n):
            t = (i + 0.5) * w
            x, y = {"s": (x0 + t, y0), "e": (x1, y0 + t), "n": (x0 + t, y1), "w": (x0, y0 + t)}[side]
            put(f"{field}_side{i % 2}{side}", lambda q: cane_edge(q, size, high, high * 0.77), x, y, turn, w / size, 1)


def fields():
    lay_ripe("cane_ripe")
    lay_ripe("cane_ripe_2")

    def half(r):
        J = Paint(r)
        for x in across(5.0):
            for y in np.arange(-2.5, 2.5, 0.80):
                p = np.array([x + r.normal(0, 0.04), y + r.normal(0, 0.08), 0])
                for i in range(4):
                    a = r.uniform(0, 2 * math.pi)
                    c = lin("#6b8a30") * r.uniform(0.8, 1.15)
                    J.blade(p, (math.cos(a) * 0.75, math.sin(a) * 0.45, r.uniform(1.1, 2.6)), r.uniform(0.85, 1.3), r.uniform(0.08, 0.13), r.uniform(0.3, 0.9), c * 0.6, mix(c, lin("#c0cc62"), 0.6))
        return J
    lay("cane_half_grown", 5.0, half, 3)

    def young(r):
        J = Paint(r)
        for x in across(5.0):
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
    lay("cane_young", 5.0, young, 3)

    def cut(r):
        J = Paint(r)
        for x in across(5.0):
            for y in np.arange(-2.5, 2.5, 0.50):
                p = np.array([x + r.normal(0, 0.03), y + r.normal(0, 0.07), 0])
                c = J.tone("#d9cc92", 0.12)
                for q in ((0.05, 0), (-0.03, 0.05)):
                    b, t = p + [q[0], q[1], 0], r.uniform(-0.6, 0.6)
                    w = np.array([math.sin(t), math.cos(t), 0]) * 0.038
                    J.add([b - w - [0, 0, 0.02], b + w - [0, 0, 0.02], b + [0.0, 0.0, 0.16]], [(0, 1, 2)], c, leaf=True)
        for _ in range(90):                                  # stripped leaves on the ground
            a = r.uniform(0, 2 * math.pi)
            p = np.array([r.uniform(-2.5, 2.5), r.uniform(-2.5, 2.5), 0.03])
            d = np.array([math.cos(a), math.sin(a), 0.08]) * r.uniform(0.35, 0.7)
            s = np.array([-math.sin(a), math.cos(a), 0]) * 0.045
            J.add([p - s, p + s, p + d], [(0, 1, 2)], J.tone(r.choice(["#c8b270", "#b09a5a", "#9aa050"]), 0.12), leaf=True)
        return J
    lay("cane_cut", 5.0, cut, 3)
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
    corn = []
    for k in range(2):                                       # Guinea corn, tall, with heavy heads
        J = Paint(r)
        for x in np.arange(-2.2, 2.4, 0.9):
            for y in np.arange(-2.3, 2.4, 0.76):
                q = np.array([x + r.normal(0, 0.08), y + r.normal(0, 0.08), 0])
                t = r.uniform(1.65, 2.0)
                J.beam(q, q + [0, 0, t], 0.045, 0.045, "#98a04e", ends=False)
                for i in range(4):
                    a = i * 2.6 + r.uniform(-0.4, 0.4)
                    J.blade(q + [0, 0, t * (0.28 + 0.17 * i)], (math.cos(a), math.sin(a), 0.9), 0.72, 0.13, 1.0, lin("#5f7a2e"), lin("#a6b456"))
                J.add([q + [-0.07, 0, t], q + [0.06, 0.05, t], q + [0.03, -0.05, t + 0.32]], [(0, 1, 2)], J.tone("#b98a52"), leaf=True)
        corn.append(J)
    for i in range(5):
        for j in range(3):
            thing("provision_ground", corn[(i + j) % 2], slope_at(-85 + 5 * i, -5 + 5 * j, np.eye(4)), share=f"corn{(i + j) % 2}")
    J = Paint(r)                                             # a fowl
    c = "#8a5a38"
    J.tube([(-0.20, 0, 0.30), (-0.10, 0, 0.20), (0.04, 0, 0.19), (0.12, 0, 0.27), (0.15, 0, 0.36)], [0.02, 0.09, 0.09, 0.045, 0.03], 5, c)
    J.add([(0.16, 0.0, 0.41), (0.16, 0.0, 0.34), (0.23, 0, 0.36)], [(0, 1, 2)], lin("#b5452f"), leaf=True)
    for w in (-0.04, 0.04):
        J.beam((0, w, 0), (0, w, 0.14), 0.015, 0.015, "#c9a050", ends=False)
    for x, y, turn in ((-66.2, 22.7, 30), (-65.4, 21.0, 160), (-50.2, 18.5, 250), (-57.8, 36.6, 80), (-57.2, 35.9, 200), (-69.0, 31.6, 300)):
        thing("provision_ground", J, place(x, y, ground(x, y), turn), share=f"fowl{turn}")


# ---------------------------------------------------------------- where people lived

def small_house(r, k):
    """Sticks and earth under a thatch of leaves, about 3.6 by 2.4 m."""
    P, J = Print(), Paint(r)
    lx, ly = (3.6, 2.4) if k != 3 else (3.9, 2.5)
    a, b, h, d, t = lx / 2, ly / 2, 1.6, 0.35, 0.14
    door = 1.25 if k % 2 == 0 else 1.75
    holes = [(door, d, door + 0.75, d + 1.35)]
    wall(P, J, (-a, -b), (a, -b), h + d, t, holes, "daub", "daub", stone="#7d6046", z=-d)
    wall(P, J, (a, -b), (a, b), h + d, t, [], "daub", "daub", gable=1.05, stone="#7d6046", z=-d)
    wall(P, J, (a, b), (-a, b), h + d, t, [], "daub", "daub", stone="#7d6046", z=-d)
    wall(P, J, (-a, b), (-a, -b), h + d, t, [], "daub", "daub", gable=1.05, stone="#7d6046", z=-d)
    gable_roof(P, J, -a + 0.05, a - 0.05, b, h, 2.72, "thatch", over=0.5, thick=0.15, step=1.2, timber=OLD, lath=99, end_over=0.38)
    shaggy(J, -a + 0.05, a - 0.05, b, h, 2.72, over=0.5, end_over=0.38, n=5)
    for x in (-a, a):
        for y in (-b, b):
            J.beam((x, y, -d), (x * 1.0, y, h + 0.05), 0.12, 0.12, "#6b543f")
    x = -a + door
    J.box((x - 0.05, -b - 0.03, 0), (x + 0.02, -b + 0.1, 1.42), "#5f4a37")
    J.box((x + 0.73, -b - 0.03, 0), (x + 0.80, -b + 0.1, 1.42), "#5f4a37")
    J.beam((x + 0.02, -b - 0.02, 0.72), (x - 0.42, -b - 0.55, 0.70), 0.04, 1.28, "#8a6f52")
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
    for i, (hx, hy, turn, _) in enumerate(HOUSES):           # two to four set round each house, never before its door
        t = math.radians(turn)
        for a in r.permutation([35, 80, 130, 175, 325])[:2 + i % 3]:
            q = r.uniform(2.9, 3.5)
            x, y = hx + q * math.cos(t + math.radians(a)), hy + q * math.sin(t + math.radians(a))
            if y < NORTH - 2.3 and all(abs(x - bx) > bw / 2 or abs(y - by) > bh / 2 for bx, by, bw, bh in BEDS) and all(math.hypot(x - q0, y - q1) > 2.5 for q0, q1, _, _ in HOUSES):
                k = int(r.integers(4))
                thing("quarters", kinds[k], place(x, y, ground(x, y), 0, r.uniform(0.78, 1.0)), share=f"plantain{k}")
    spots = []
    while len(spots) < 40:
        x, y = r.uniform(-29.5, -6.5), r.uniform(33.5, 46.5)
        if all(math.hypot(x - a, y - b) > 2.2 for a, b in spots) or r.uniform() < 0.02:
            spots.append((x, y))
    for i, (x, y) in enumerate(spots):
        thing("plantain_grove", kinds[i % 4], place(x, y, ground(x, y), 0, r.uniform(0.86, 1.14)), share=f"plantain{i % 4}")


def trees():
    kinds = [tree(seed("treeA"), 15.5, 5.6, 1.1, "#4b6229", "#97a64c", 7, 150, 0.55), tree(seed("treeB"), 11.5, 5.2, 0.8, "#536b2d", "#a5b055", 7, 136, 0.42),
             tree(seed("treeC"), 9.5, 4.0, 0.6, "#56682f", "#aaaa5a", 6, 130, 0.40)]
    spots = [(-88.5, -34.5, 2, 1.05), (-85.5, -42, 0, 1.0), (-88.2, -49, 1, 1.05), (-79.5, -47.5, 1, 0.95), (-85.5, -58, 0, 0.92), (-77.5, -56.5, 2, 1.1), (-73.5, -68.5, 0, 1.02),
             (-81.5, -66.5, 1, 1.05), (-88.8, -67.0, 2, 1.1), (-64, -71.5, 2, 1.0), (-76, -36.5, 2, 0.95), (-58.0, 33.8 + 3.2, 1, 0.9), (-42.0, 28.0, 2, 1.02)]
    for x, y, k, s in spots:
        thing("trees", kinds[k], place(x, y, ground(x, y), 0, s), share=f"tree{k}")
    J = palm(seed("palm"), 18.0)
    for x, y, s in ((49.4, 47.8, 1.0), (70.5, 35.5, 0.94)):
        thing("trees", J, place(x, y, ground(x, y), 0, s), share="palm")


def palm(r, high):
    """A royal palm: a pale smooth stem, a green shaft, a crown of long feathered leaves."""
    J = Paint(r)
    stem = high * 0.76
    J.tube([(0, 0, -0.3), (0, 0, 0.6), (0.05, 0, stem * 0.35), (0.12, 0, stem * 0.7), (0.15, 0, stem)], [0.42, 0.34, 0.26, 0.29, 0.20], 9, ["#8d8474", "#a39a88", "#b0a794", "#aaa18e", "#a0977f"])
    J.tube([(0.15, 0, stem), (0.17, 0, stem + 0.8), (0.18, 0, stem + 1.7)], [0.21, 0.20, 0.09], 8, "#7f9446")
    top = np.array([0.18, 0, stem + 1.6])
    for i in range(15):
        a = i * 2.4
        rise = 1.15 - 0.11 * i
        d, side = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
        l = r.uniform(3.4, 4.1)
        spine = [top + d * l * t * (1 - 0.10 * t) + np.array([0, 0, l * (rise * t - (0.55 + 0.45 * rise) * t * t)]) for t in np.linspace(0, 1, 6)]
        c = mix(lin("#4c6529"), lin("#8b9d48"), np.clip(0.75 - 0.05 * i + r.uniform(-0.15, 0.15), 0, 1))
        for k in range(5):
            p, q = spine[k], spine[k + 1]
            for s in (-1, 1):                                # leaflets: three narrow blades on each side of each length
                for e in range(3):
                    b = p + (q - p) * (e + 0.5) / 3
                    w = (0.95 if k < 4 else 0.6) * (0.55 + 0.45 * min(1, k * 0.6 + 0.3))
                    tip = b + side * s * w * r.uniform(0.85, 1.1) + (q - p) * 0.45 + [0, 0, -0.30 * w]
                    m = unit(q - p) * 0.09
                    J.add([b - m, b + m, tip], [(0, 1, 2)], [[c * 0.75, c * 0.75, c * 1.1]], leaf=True)
    return J


def planter_house():
    r = seed("planter")
    P, J = Print(), Paint(r)
    # drawn with its front to -y, then turned to face west
    lx, ly, h, d = 13.0, 8.0, 3.8, 0.8
    a, b, t = lx / 2, ly / 2, 0.55
    front = [(x, d + 0.95, x + 1.05, d + 2.45) for x in (1.2, 3.6, 8.35, 10.75)] + [(5.85, d, 7.15, d + 2.35)]
    side = [(x, d + 0.95, x + 1.0, d + 2.45) for x in (1.6, 5.4)]
    loft = [(3.6, d + 4.6, 4.4, d + 5.6)]
    back = [(x, d + 0.95, x + 1.05, d + 2.45) for x in (1.6, 5.9, 10.2)]
    wall(P, J, (-a, -b), (a, -b), h + d, t, front, "limewash", "smoke", z=-d)
    wall(P, J, (a, -b), (a, b), h + d, t, side, "limewash", "smoke", gable=4.2, z=-d)
    wall(P, J, (a, b), (-a, b), h + d, t, back, "limewash", "smoke", z=-d)
    wall(P, J, (-a, b), (-a, -b), h + d, t, side, "limewash", "smoke", gable=4.2, z=-d)
    J.box((-a + 0.5, -b + 0.5, 0.0), (a - 0.5, b - 0.5, 0.06), "#6f5a45", skip=("b",))
    J.box((-a + 0.5, -b + 0.5, 3.3), (a - 0.5, b - 0.5, 3.45), "#5f4a38")
    gable_roof(P, J, -a, a, b, h, 8.0, "shingle", over=0.45, step=1.6, timber=OLD, lath=99, end_over=0.2)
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
    for x in (-0.65, 0.65):
        J.box((x - 0.12, -b - 0.07, 0), (x + 0.12, -b + 0.05, 2.45), "#b5a88f")
    J.box((-0.77, -b - 0.10, 2.33), (0.77, -b + 0.05, 2.55), "#b5a88f")
    J.box((-0.63, -b + 0.38, 0.0), (0.63, -b + 0.44, 2.35), "#5c4433")
    J.box((-1.1, -b - 0.9, -d), (1.1, -b, -0.02), "#a99c86")
    J.box((-1.1, -b - 1.3, -d), (1.1, -b - 0.9, -0.2), "#a99c86")
    J.box((a - 1.7, -0.6, 5.0), (a - 0.5, 0.6, 9.2), "#b3a68e")
    J.box((a - 1.8, -0.7, 9.2), (a - 0.4, 0.7, 9.45), "#a0937c")
    y = -b - 0.52                                            # the gutter that leads rain to a cistern in the yard
    J.beam((-a - 0.2, y, h - 0.35), (a + 0.2, y, h - 0.45), 0.16, 0.12, "#6d5846")
    J.beam((a - 0.2, y, h - 0.45), (a - 0.2, y, 0.75), 0.09, 0.09, "#6d5846")
    tub(J, (a - 2.4, -b - 2.0), (a + 0.1, -b - 0.25), -0.5, 1.15, "#b5a88f", "#46534a", 0.95)
    m = place(62, 42, 2.55, -90)
    Q, K = Print(), Paint(r)
    move(Q, P, m)
    K.put(J, m)
    for line in ([(58, 34.8), (51.5, 34.8)], [(51.5, 34.8), (51.5, 40.6)], [(51.5, 43.4), (51.5, 49.2)], [(51.5, 49.2), (58, 49.2)]):
        hedge(Q, K, line, 2.2, 0.9, "#364a22", "#6c8240", step=0.8, kind="hedge:dark")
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


def hedge(P, J, line, high, thick, c0, c1, step=0.62, kind="hedge"):
    """Clipped bushes in a row: a leafy mass with small leaves standing out all over it."""
    r = J.r
    for (ax, ay), (bx, by) in zip(line, line[1:]):
        l = math.hypot(bx - ax, by - ay)
        n = max(2, round(l / 1.1))
        pts = np.array([[ax + (bx - ax) * i / n, ay + (by - ay) * i / n] for i in range(n + 1)])
        side = np.array([-(by - ay), bx - ax]) / l * thick / 2
        prof = [(-0.90, -0.1), (-0.95, 0.88), (-0.55, 0.97), (0.55, 0.97), (0.95, 0.88), (0.90, -0.1)]
        p = [(*(q + side * a), ground(*q) + high * b * (1 + r.uniform(-0.03, 0.03))) for q in pts for a, b in prof]
        f = [(i * 6 + j, i * 6 + j + 1, (i + 1) * 6 + j + 1, (i + 1) * 6 + j) for i in range(n) for j in range(5)]
        round_ = np.cumsum([0, high, thick * 0.25, thick * 0.55, thick * 0.25, high])
        P.sheet(p, [q[::-1] for q in f], [(l * i / n, round_[j]) for i in range(n + 1) for j in range(6)], kind)
        for q in ((0, 1, 2, 3, 4, 5), tuple(range(n * 6, n * 6 + 6))[::-1]):
            P.sheet([p[j] for j in q], [tuple(range(6))], [(prof[j % 6][0] * thick / 2, prof[j % 6][1] * high) for j in q], kind)
        for i in range(int(l * (2 * high + thick) / step ** 2 * 1.5)):
            t, u = r.uniform(0, 1), r.uniform(0, 2 * high + thick)
            q = np.array([ax + (bx - ax) * t, ay + (by - ay) * t])
            if u < high:
                a, z, out = -1.0, u, -side
            elif u > high + thick:
                a, z, out = 1.0, u - high - thick, side
            else:
                a, z, out = (u - high) / thick * 2 - 1, high, side * 0
            o = unit([*(out * 2), 0.6 if z < high else 1.0] + r.normal(0, 0.3, 3))
            s1 = unit(np.cross(o, r.normal(0, 1, 3)))
            s2 = np.cross(o, s1)
            k = r.uniform(0.16, 0.30)
            m = np.array([*(q + side * a), ground(*q) + z])
            J.add([m - s1 * k, m - s2 * k * 0.6 + o * 0.03, m + s1 * k, m + s2 * k * 0.6 + o * 0.03], [(0, 1, 2, 3)], mix(lin(c0), lin(c1), np.clip(0.25 + 0.5 * z / high + r.uniform(-0.25, 0.25), 0, 1)), leaf=True)


def hedges():
    x0, x1, y0, y1 = PEN
    for line in ([(x0 + 0.2, y0 + 0.2), (x1, y0 + 0.2)], [(x1, y0 + 0.2), (x1, y1)], [(x1, y1), (x0 + 0.2, y1)], [(-61, -20.5), (-52, -22.5), (-42, -20.5), (-35.5, -15.5)]):
        P, J = Print(), Paint(seed(f"hedge{line}"))
        hedge(P, J, line, 1.5, 0.8, "#566a2f", "#a3ae55")
        thing("hedges", P)
        thing("hedges", J)


def cattle_pen():
    r = seed("pen")
    J = Paint(r)
    x0, x1, y0, y1 = PEN
    rails(J, [(x0, y0 + 0.6), (x0, y0 + 4.2)], ground, posts=1.8, high=1.4, bars=(0.40, 0.80, 1.20))        # the open side and its gate
    rails(J, [(x0, y0 + 7.4), (x0, y1 - 0.4)], ground, posts=1.8, high=1.4, bars=(0.40, 0.80, 1.20))
    n = 12                                                   # the dung heap
    at = (x1 - 3.0, y0 + 2.8)
    pts = []
    for q, z in ((1.0, 0.0), (0.8, 0.5), (0.45, 0.95), (0.05, 1.1)):
        for j in range(n):
            a = 2 * math.pi * j / n
            k = 1.9 * q * r.uniform(0.9, 1.1)
            x, y = at[0] + k * math.cos(a), at[1] + k * 0.85 * math.sin(a)
            pts.append((x, y, ground(x, y) - 0.03 + z * r.uniform(0.9, 1.1)))
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(3) for j in range(n)]
    J.add(pts, f, [J.tone("#5a432f", 0.15) for _ in f], soft=True)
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
    P = Print()
    prof = [(-0.56, 0.07), (-0.60, 0.62), (-0.35, 0.84), (0.0, 0.94), (0.35, 0.84), (0.60, 0.62), (0.56, 0.07)]
    P.sheet([(x, a, z + b) for a, b in prof for x in (-1.12, 1.12)], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(6)], [(x, 0.33 * i) for i in range(7) for x in (0, 2.24)], "stalks:green")
    P.sheet([(-1.12, a, z + b) for a, b in prof], [tuple(range(7))], prof, "ends")
    P.sheet([(1.12, a, z + b) for a, b in prof], [tuple(range(7))[::-1]], prof, "ends")
    for i in range(80):                                      # canes laid along the bed
        y = r.uniform(-0.62, 0.62)
        zz = z + 0.55 + 0.52 * (1 - (y / 0.75) ** 2) * r.uniform(0.45, 1.05)
        l, x = r.uniform(0.85, 1.15), r.uniform(-0.25, 0.25)
        t = r.normal(0, 0.05, 2)
        J.beam((x - l, y - t[0] * l, zz - t[1] * l), (x + l, y + t[0] * l, zz + t[1] * l), 0.055, 0.055, r.choice(["#8f9a45", "#a6a852", "#7a8a3c", "#b9ab62"]), by=0.15)
    for i in range(50):
        J.blade((r.uniform(-1.2, -0.8), r.uniform(-0.6, 0.6), z + r.uniform(0.6, 1.0)), (-1, r.uniform(-0.6, 0.6), r.uniform(-0.1, 0.5)), r.uniform(0.5, 0.8), 0.08, 0.8, lin("#5f7630"), lin("#b0b85c"))
    for s, h in ((-1, 1), (1, 4)):
        J.put(beast(seed(f"draught{s}"), "ox", HIDES[h], step=0.12 * s), place(3.0, s * 0.58, 0))
    thing("cane_cart", (P, J), slope_at(10.1, -20.5, place(turn=97)))


def asses():
    spots = [(15.6, -33.2, 118), (13.0, -28.2, 114), (12.6, -12.4, 128), (6.2, -11.9, 158)]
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
    J.beam((0.48, 0.02, 1.08), (0.95, 0.05, 1.20), 0.05, 0.05, "#a3ab52")
    stand("people_mill", J, 1.95, -0.35, 0.0, 178)
    stand("people_mill", person(r, hands=((0.42, 0.14, 1.08), (0.42, -0.16, 1.12)), feet=(-0.10, 0.12), skirt=True), -1.80, 0.32, 0.0, -4)
    J = person(r, hands=((0.36, 0.22, 1.02), (0.36, -0.22, 1.02)), feet=(0.22, -0.18), skirt=True)
    bundle(J, (0.38, -0.78, 1.10), (0.38, 0.78, 1.10), 0.13)
    stand("people_mill", J, 2.3, -4.2, 0.0, 105)
    J = person(r, tall=1.35, hands=((0.30, 0.20, 1.12), (0.30, -0.20, 1.12)), feet=(0.18, -0.16), skirt=True)
    k = 1.35 / 1.65
    armful(J, (0.36 * k, 0, 1.17 * k), 0.95, 15)
    stand("people_mill", J, 14.6, -14.2, None, -28)

    # at the coppers, on the open side of the bench
    for y, lean, lift in ((-0.45, 0.20, 0.05), (2.75, 0.10, 0.20), (4.65, 0.22, 0.05)):
        J = person(r, hands=((0.48, 0.10, 1.05 + lift), (0.28, -0.16, 0.92 + lift)), feet=(0.10, -0.10), stoop=lean)
        a, b = np.array([0.10, -0.26, 0.82 + lift]), np.array([1.50, 0.40, 0.62])
        J.tube([a, b], [0.022, 0.018], 5, "#9a8262")
        J.lathe([(0.05, -0.04), (0.13, 0.0), (0.12, 0.05), (0.03, 0.01)], 9, b + [0.05, 0.02, 0], ["#b0683c"] * 4)
        stand("people_coppers", J, -11.75, y, LOW, 180)
    # at the fires below: one with an armful of dried cane, one standing by with a rake
    J = person(r, hands=((0.38, 0.20, 0.98), (0.38, -0.20, 0.98)), feet=(0.18, -0.16))
    armful(J, (0.40, 0, 1.07), 1.45, 18)
    stand("people_coppers", J, -20.4, -0.9, None, 12)
    J = person(r, hands=((0.40, 0.12, 1.10), (0.24, -0.16, 0.95)), feet=(0.10, -0.12))
    J.tube([(0.05, -0.26, 0.80), (1.60, 0.40, 1.45)], [0.022, 0.018], 5, "#8a7354")
    stand("people_coppers", J, -17.3, -0.9, FIRE, 58)

    # along the ripe cane: five cutting, three tying, two walking with a bundle on the head
    rows = [(-51.5, 0), (-49.2, 1), (-46.6, 0), (-44.3, 0), (-41.6, 1), (-39.0, 0), (-36.4, 1), (-34.0, 0)]
    for i, (y, tying) in enumerate(rows):
        x = 24.1 + r.normal(0, 0.18) - (1.7 if tying else 0)
        if not tying:
            J = person(r, hands=((0.62, 0.14, 0.82), (0.55, -0.18, 0.52)), feet=(0.24, -0.16), stoop=0.95, skirt=i % 4 == 2)
            J.beam((0.58, -0.18, 0.50), (0.80, -0.10, 0.32), 0.05, 0.012, "#8f8d88")
            J.beam((0.66, 0.14, 0.05), (0.70, 0.18, 1.75), 0.035, 0.035, "#a8a24c")
            stand("people_field", J, x, y, None, r.normal(0, 14))
        else:
            J = person(r, hands=((0.46, 0.16, 0.50), (0.46, -0.16, 0.50)), feet=(0.14, -0.10), stoop=0.85, skirt=i % 2 == 0)
            bundle(J, (0.50, -0.78, 0.30), (0.50, 0.78, 0.30), 0.15)
            if i == 4:                                       # she has a baby on her back, held by a cloth
                J.tube([(-0.02, 0, 0.98), (0.08, 0, 1.14), (0.20, 0, 1.27)], [0.09, 0.125, 0.08], 7, J.cloth * 1.06, by=0)
                J.lathe([(0.01, -0.07), (0.066, 0.0), (0.05, 0.05), (0.01, 0.07)], 7, (0.27, 0, 1.37), [J.skin * 1.05] * 4)
            stand("people_field", J, x, y, None, 90 + r.normal(0, 25))
    for x, y, turn, skirt in ((20.6, -31.0, 128, True), (18.9, -28.3, 122, False)):
        J = person(r, hands=((0.10, 0.34, 1.72), (0.10, -0.24, 0.80)), feet=(0.24, -0.22), skirt=skirt)
        bundle(J, (-0.75, 0, 1.84), (0.80, 0, 1.82), 0.14)
        stand("people_field", J, x, y, None, turn)

    # with the cattle
    a = math.radians(-22)
    J = person(r, hands=((0.36, 0.22, 1.02), (0.30, -0.24, 0.78)), feet=(0.22, -0.20))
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
    xs = ground_lines(WEST, EAST, -34, 12, 1.15, 3.3, (-14.76, -14.32, -14.22, -6.8, -6.55, -29.0, 1.0))
    ys = ground_lines(SOUTH, NORTH, -31, 15, 1.15, 3.3, (-6.95, -6.6, 6.6, 6.95, -26.8, -15.2))
    X, Y = np.meshgrid(xs, ys)
    Z = height(X, Y)
    GRID.update(x=xs, y=ys, z=Z)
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


def roads():
    """The road and the paths: a skin over the ground that shows the same picture, so that they can be pointed at."""
    xs, ys = GRID["x"], GRID["y"]
    Z = GRID["z"]

    def on_mesh(x, y):
        i, j = min(max(int(np.searchsorted(xs, x)) - 1, 0), len(xs) - 2), min(max(int(np.searchsorted(ys, y)) - 1, 0), len(ys) - 2)
        u, v = (x - xs[i]) / (xs[i + 1] - xs[i]), (y - ys[j]) / (ys[j + 1] - ys[j])
        a, b, c, d = Z[j, i], Z[j, i + 1], Z[j + 1, i + 1], Z[j + 1, i]
        one = a + u * (b - a) + v * (c - b) if u > v else a + u * (c - d) + v * (d - a)
        two = a + u * (b - a) + v * (d - a) if u + v < 1 else c + (1 - u) * (d - c) + (1 - v) * (b - c)
        return max(one, two)

    G = Print()
    for n, (line, half) in enumerate([(ROAD, 1.45)] + [(q, 0.55) for q in PATHS]):
        p = np.array(line)
        l = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
        t = np.linspace(0, l[-1], max(2, round(l[-1] / 1.1)) + 1)
        p = np.stack([np.interp(t, l, p[:, k]) for k in (0, 1)], 1)
        d = np.gradient(p, axis=0)
        s = np.stack([-d[:, 1], d[:, 0]], 1) / (np.hypot(*d.T)[:, None] + 1e-9)
        at = len(G.v)
        wide = (-1, 0, 1)
        for q, w in zip(p, s):
            for k in wide:
                x, y = np.clip(q[0] + w[0] * k * half, WEST, EAST), np.clip(q[1] + w[1] * k * half, SOUTH, NORTH)
                G.v.append(np.array([x, y, on_mesh(x, y) + 0.035 + 0.004 * (n > 0)]))
        for i in range(len(p) - 1):
            for k in range(2):
                f = [at + 3 * i + k + 1, at + 3 * i + k, at + 3 * i + k + 3, at + 3 * i + k + 4]
                G.f.append(f)
                G.uv.append(("ground", [((G.v[j][0] - WEST) / (EAST - WEST), (G.v[j][1] - SOUTH) / (NORTH - SOUTH)) for j in f]))
    thing("estate_road", G)


def gully_wall():
    """A low rough wall across the gully, which held back the soil that washed off the fields."""
    r = seed("gully")
    J = Paint(r)
    a, b = np.array([-91.5, -55.5]), np.array([-76.0, -48.0])
    n = 34
    for i in range(n):
        for k in range(3):
            q = a + (b - a) * (i + 0.5 * (k % 2) + r.uniform(-0.1, 0.1)) / n
            z = ground(*q) - 0.1 + 0.30 * k
            w = r.uniform(0.20, 0.30)
            J.lathe([(w * 0.8, 0), (w * 1.1, 0.13), (w * 0.8, 0.30), (0.02, 0.33)], 5, (q[0] + r.normal(0, 0.05), q[1] + r.normal(0, 0.05), z), [mix(lin("#8c8069"), lin("#b9ac92"), r.uniform())] * 4, soft=False)
    thing("land_slope", J)


GRID = {}


def grass():
    """Tufts and stones on the open land."""
    r = seed("grass")
    kinds = []
    for k in range(4):
        J = Paint(r)
        for i in range(13):
            a, q = r.uniform(0, 2 * math.pi), 1.7 * math.sqrt(r.uniform())
            p = np.array([q * math.cos(a), q * math.sin(a), -0.03])
            c = mix(lin("#7d8844"), lin("#b9aa6c"), r.uniform())
            for _ in range(3):
                b = r.uniform(0, 2 * math.pi)
                d = np.array([math.cos(b) * 0.5, math.sin(b) * 0.5, 1]) * r.uniform(0.22, 0.52)
                s = np.array([-math.sin(b), math.cos(b), 0]) * 0.05
                J.add([p - s, p + s, p + d], [(0, 1, 2)], [[c * 0.7, c * 0.7, mix(c, lin("#c9bd80"), 0.4)]], leaf=True)
        kinds.append(J)
    boxes = [FIELDS[k] for k in FIELDS] + [PEN, DRYING, (-31, 14, -29, 12), (-31, -5, 33, 47), (51, 70, 34, 50), (17, 27, -23, -13)]
    boxes += [(x - w / 2 - 1, x + w / 2 + 1, y - h / 2 - 1, y + h / 2 + 1) for x, y, w, h in BEDS] + [(x - 3, x + 3, y - 3, y + 3) for x, y, _, _ in HOUSES]
    n = tries = 0
    while n < 165 and tries < 9000:
        tries += 1
        x, y = r.uniform(WEST + 2, EAST - 2), r.uniform(SOUTH + 2, NORTH - 2)
        p, q = np.array([x]), np.array([y])
        if any(a - 1.2 < x < b + 1.2 and c - 1.2 < y < d + 1.2 for a, b, c, d in boxes) or far(p, q, ROAD)[0] < 3.2 or min(far(p, q, l)[0] for l in PATHS) < 2.2 or pond_edge(p, q)[0] < 1.45 or math.hypot(x - MILL[0], y - MILL[1]) < 6:
            continue
        thing("land_slope", kinds[n % 4], slope_at(x, y, np.eye(4) * np.array([1, 1, 1, 1])), share=f"grass{n % 4}")
        n += 1


def make_all():
    slab()
    for f in (roads, gully_wall, cattle_mill, sweeps, rollers, boiling_house, coppers, cisterns, filling_room, fire_room, wood_pile, still_house, curing_house, sugar_pots,
              cane_platform, trash_heap, windmill, fields, provision, quarters, plantains, trees, planter_house, pond, hedges, cattle_pen, cattle, cart, asses, people, grass):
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
        a = a.astype(np.float16)                            # three figures are enough for light, and pack much smaller
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = a[::-1]
    im.pixels.foreach_set(px.ravel())
    im.update()
    im.pack()
    im.use_fake_user = True                                  # kept in the file even when nothing shows it yet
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
        me["least"] = shape.least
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
        o.matrix_world = Matrix(m.tolist())                  # a bare list would be read column by column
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
    d.energy, d.angle, d.color = 4.3, math.radians(2.6), (1.0, 0.79, 0.55)
    o = bpy.data.objects.new("lamp", d)
    o.rotation_euler = Vector(SUN).to_track_quat("Z", "Y").to_euler()
    scene.collection.objects.link(o)
    w = bpy.data.worlds.new("room")
    scene.world = w
    w.use_nodes = True
    b = w.node_tree.nodes["Background"]
    b.inputs[0].default_value = (0.80, 0.86, 1.0, 1)
    b.inputs[1].default_value = 0.42
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.render.threads_mode = "FIXED"
    scene.render.threads = THREADS
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 2
    scene.cycles.seed = 1680
    scene.view_settings.view_transform = "Standard"


def save():
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND), compress=True)


# ---------------------------------------------------------------- light

def stand_in(objects, side):
    """One mesh in the place of many, so that their light is measured in one go. The many are hidden meanwhile.
    side is 1 for the front of each face and -1 for its back."""
    V, F, N, UV, C, M = [], [], [], [], [], []
    n = 0
    for o in objects:
        o.hide_render = True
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
        start, total, mat = (np.empty(len(me.polygons), np.int32) for _ in range(3))
        me.polygons.foreach_get("loop_start", start)
        me.polygons.foreach_get("loop_total", total)
        me.polygons.foreach_get("material_index", mat)
        face = np.repeat(np.arange(len(total)), total)
        ring = np.arange(len(lv))
        if side < 0:                                         # turn each face over, keeping its first corner first
            ring = start[face] + (total[face] - (ring - start[face])) % total[face]
        V.append(co[lv][ring])
        N.append(cn[ring] * side)
        M.append(mat)
        F += [tuple(range(n + s, n + s + t)) for s, t in zip(start, total)]
        if me.uv_layers:
            uv = np.empty(len(lv) * 2, np.float32)
            me.uv_layers[0].uv.foreach_get("vector", uv)
            UV.append(uv.reshape(-1, 2)[ring])
        else:
            c = np.empty(len(lv) * 4, np.float32)
            me.color_attributes["paint"].data.foreach_get("color", c)
            C.append(c.reshape(-1, 4)[ring])
        n += len(lv)
    me = bpy.data.meshes.new("stand_in")
    me.from_pydata(np.concatenate(V).tolist(), [], F)
    if UV:
        me.uv_layers.new(name="UVMap").uv.foreach_set("vector", np.concatenate(UV).ravel())
    else:
        me.color_attributes.new("paint", "FLOAT_COLOR", "CORNER").data.foreach_set("color", np.concatenate(C).ravel())
    for q in objects[0].data.materials:
        me.materials.append(q)
    me.polygons.foreach_set("material_index", np.concatenate(M))
    me.polygons.foreach_set("use_smooth", [True] * len(F))
    me.normals_split_custom_set(np.concatenate(N).tolist())
    o = bpy.data.objects.new("stand_in", me)
    bpy.context.scene.collection.objects.link(o)
    return o


def reopen():
    bpy.ops.wm.open_mainfile(filepath=str(BLEND))
    bpy.context.view_layer.update()                          # a file just opened does not yet know where its things stand


def measure(objects, side, samples, size, margin, places=None):
    """The light that falls on these objects, as a picture; `places` gives every face its own spot in it."""
    scene = bpy.context.scene
    im = bpy.data.images.new("measured", *size, float_buffer=True, alpha=False)
    im.colorspace_settings.name = "Non-Color"
    o = stand_in(objects, side)
    if places is not None:
        o.data.uv_layers.new(name="UVMap").uv.foreach_set("vector", places.astype(np.float32).ravel())
    spots = []
    for m in o.data.materials:
        q = m.node_tree.nodes.new("ShaderNodeTexImage")
        q.image = im
        m.node_tree.nodes.active = q
        spots.append((m, q))
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.bake.target = "IMAGE_TEXTURES"
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = margin
    scene.render.bake.use_clear = True
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
    a = read(im.name).copy()
    for m, q in spots:
        m.node_tree.nodes.remove(q)
    for q in objects:
        q.hide_render = False
    me = o.data
    bpy.data.objects.remove(o)
    bpy.data.meshes.remove(me)
    bpy.data.images.remove(im)
    return a


def firsts():
    """One object for each mesh: the one in the middle of its kind."""
    by = {}
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            by.setdefault(o.data.name, []).append(o)
    return [v[len(v) // 2] for _, v in sorted(by.items())]


GRAINS = {"ground": 24, "works": 20, "paint": 32}            # rays from each point in one round
ROUNDS = 3                                                   # and never more, so that the file is always the same


def bake(parts, rounds):
    """Measures the light in rounds, each added to the ones before; the first round begins afresh after a build."""
    import time
    reopen()
    scene = bpy.context.scene
    scene.render.threads = THREADS
    reps = firsts()
    for part in [p for _ in range(rounds) for p in parts]:
        t = time.time()
        done = scene.get("rounds_" + part, 0)
        if done >= ROUNDS:
            print(part, "has its", ROUNDS, "rounds")
            continue
        scene.cycles.seed = 1680 + done
        group = [q for q in reps if q.data.materials[0].name == part and q["object"] != "estate_road"]
        for q in scene.objects:                              # the road is a skin on the land and shares its light
            if q.get("object") == "estate_road":
                q.hide_render = True
        (measure_paint if part == "paint" else measure_picture)(part, group, done)
        scene["rounds_" + part] = done + 1
        for q in scene.objects:
            q.hide_render = False
        save()
        print(part, "round", done + 1, round(time.time() - t), "s", flush=True)


def measure_picture(name, group, done):
    a = measure(group, 1, GRAINS[name], [q // 2 for q in bpy.data.images[name + "_paint"].size], 6)
    if done:
        a = (read(name + "_light") * done + a) / (done + 1)
    picture(name + "_light", a, colour=False)


def measure_paint(name, group, done):
    """A leaf, or a face of many sides, gets one point in a small picture; other faces get two by two, one for each corner."""
    total = np.concatenate([[len(p.vertices) for p in q.data.polygons] for q in group])
    leafy = np.concatenate([[p.material_index == 1 for p in q.data.polygons] for q in group])
    flat = leafy | (total > 4)
    cell = np.where(flat, (np.cumsum(flat) - 1) // 4, 0)
    cell[~flat] = (flat.sum() + 3) // 4 + np.arange((~flat).sum())
    across = math.ceil(math.sqrt(cell.max() + 1))
    at = np.stack([cell % across, cell // across], 1) * 2
    k = (np.cumsum(flat) - 1) % 4
    at[flat] += np.stack([k % 2, k // 2], 1)[flat]
    face = np.repeat(np.arange(len(total)), total)
    nth = np.arange(len(face)) - np.repeat(np.cumsum(total) - total, total)
    n = np.where(flat, 0, total)[face]
    turn = 2 * np.pi * nth / total[face]
    uv = 0.5 + 0.9 * np.stack([np.cos(turn), np.sin(turn)], 1)
    uv[n == 4] = np.array([(0, 0), (2, 0), (2, 2), (0, 2)], float)[nth[n == 4]]
    uv[n == 3] = np.array([(0, 0), (2.2, 0), (0, 2.2)])[nth[n == 3]]
    near = np.zeros((len(n), 2), int)
    near[n == 4] = np.array([(0, 0), (1, 0), (1, 1), (0, 1)])[nth[n == 4]]
    near[n == 3] = np.array([(0, 0), (1, 0), (0, 1)])[nth[n == 3]]
    near += at[face]
    places = (at[face] + uv) / (across * 2)

    def light_on(side, places):
        a = measure(group, side, GRAINS[name], [across * 2] * 2, 0, places)[::-1]
        return a[near[:, 1], near[:, 0]]

    front = light_on(1, places)
    most = np.zeros(len(total))
    np.maximum.at(most, face, front.mean(1))
    ask = leafy | (most < 0.03)                              # leaves are lit from both sides; a dark face may be drawn inside out
    back = light_on(-1, np.where(ask[face][:, None], places, -1.0))
    start = (np.cumsum(total) - total)[face]
    back = back[start + (total[face] - (np.arange(len(face)) - start)) % total[face]]
    back[~ask[face]] = 0
    hi, lo = np.maximum(front, back), np.minimum(front, back)
    light = np.where(leafy[face][:, None], 0.72 * hi + 0.28 * lo, hi)
    most = np.zeros((len(total), 3))                         # a corner buried in a wall must not blacken the whole face
    np.maximum.at(most, face, light)
    light = np.maximum(light, most[face] * 0.5)
    first = 0
    for q in group:
        me = q.data
        n = len(me.loops)
        mine = light[first:first + n]
        first += n
        if q["object"] == "trees":
            mine = blend(me, mine)
        if done:
            old = np.empty(n * 4, np.float32)
            me.color_attributes["light"].data.foreach_get("color", old)
            mine = (old.reshape(-1, 4)[:, :3] * done + mine) / (done + 1)
            me.color_attributes.remove(me.color_attributes["light"])
        a = me.color_attributes.new("light", "FLOAT_COLOR", "CORNER")
        a.data.foreach_set("color", np.column_stack([mine, np.ones(n)]).astype(np.float32).ravel())


DARK = 0.045     # the least light anywhere, so that no corner goes quite black


def blend(me, light):
    """The leaves of a tree lean on the light of the leaves round them, so that a crown looks round and soft."""
    at = np.array([p.center[:] for p in me.polygons])
    first = np.array([p.loop_start for p in me.polygons])
    leaf = np.array([p.material_index == 1 for p in me.polygons])
    own, at = light[first[leaf]], at[leaf]
    near = np.exp(-((at[:, None] - at[None]) ** 2).sum(-1) / 0.9 ** 2)
    out = light.copy()
    out[np.repeat(leaf, [p.loop_total for p in me.polygons])] = np.repeat(0.4 * own + 0.6 * near @ own / near.sum(1, keepdims=True), 3, 0)
    return out


def develop(c):
    """From light to what the screen shows: brightness, then a soft shoulder so that nothing burns out."""
    c = np.maximum(c * 1.22, 0)
    grey = c.mean(-1, keepdims=True)
    c = np.maximum(grey + (c - grey) * 1.06, 0)
    return np.clip(c / (1 + (c / 1.15) ** 2.2) ** (1 / 2.2), 0, 1)


# ---------------------------------------------------------------- the file for the browser

def webp(a, quality):
    b = BytesIO()
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(b, "WEBP", quality=quality, method=6)
    return b.getvalue()


def calm(a):
    """Takes the grain out of measured light: a lone speck goes, then each point leans on neighbours of nearly the same brightness."""
    a = np.median([np.roll(a, (dy, dx), (0, 1)) for dy in (-1, 0, 1) for dx in (-1, 0, 1)], axis=0)
    out, weight = a.copy(), np.ones(a.shape[:2] + (1,))
    grey = a.mean(-1, keepdims=True)
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            if dx or dy:
                b, g = np.roll(a, (dy, dx), (0, 1)), np.roll(grey, (dy, dx), (0, 1))
                w = np.exp(-(dx * dx + dy * dy) / 3.0 - ((g - grey) / (0.05 + 0.12 * grey)) ** 2)
                out, weight = out + b * w, weight + w
    return out / weight


def lit_picture(name):
    paint, light = read(name + "_paint"), read(name + "_light")
    h, w = paint.shape[:2]
    light = calm(light)
    big = np.stack([np.asarray(Image.fromarray(light[..., k].astype(np.float32)).resize((w, h), Image.BICUBIC)) for k in range(3)], -1)
    return screen(develop(lin(paint) * np.hypot(big, DARK)))


SPREAD = ("land_slope", "cane_ripe", "cane_half_grown", "cane_young", "cane_cut", "plantain_grove")    # many copies, which the browser draws in one go


def apart(ms):
    """Where the copies of a mesh stand, seen from the one in their middle: its own place and size, then a move, a turn and a size for each."""
    at = np.array([m[:3, 3] for m in ms])
    size = np.array([np.linalg.norm(m[:3, :3], axis=0) for m in ms])
    mid = np.argmin(np.linalg.norm(at - at.mean(0), axis=1))
    base = np.eye(4)
    base[:3, :3] *= size[mid].max()
    base[:3, 3] = at[mid]
    turns = []
    for m, k in zip(ms, size):
        t = m[:3, :3] / k
        assert np.allclose(t.T @ t, np.eye(3), atol=1e-5) and np.linalg.det(t) > 0
        q = Matrix(t.tolist()).to_quaternion()
        turns.append((q.x, q.y, q.z, q.w))
    return base, {"TRANSLATION": (at - at[mid]) / base[0, 0], "ROTATION": np.array(turns), "SCALE": size / base[0, 0]}


def glb():
    """Writes the scene with its light already in the colours, so that the browser needs no lamps.
    Positions are kept as 16-bit numbers (KHR_mesh_quantization), which three.js reads without a decoder."""
    reopen()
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
    made, copies, total, once = {}, {}, 0, 0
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
                c = develop(c[0] * np.hypot(c[1], me["least"]))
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
                                         min=q.min(0).tolist(), max=q.max(0).tolist())}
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
        copies.setdefault((k, o["object"]), []).append((o.name, m))
    for (k, row), some in copies.items():
        if row in SPREAD and len(some) > 1:
            base, shifts = apart([m for _, m in some])
            attributes = {name: accessor(bufferView=view(a.astype("<f4").tobytes()), componentType=5126, count=len(a), type=f"VEC{a.shape[1]}") for name, a in shifts.items()}
            nodes.append({"name": some[0][0], "mesh": k, "matrix": np.round(base.T.ravel(), 6).tolist(), "extensions": {"EXT_mesh_gpu_instancing": {"attributes": attributes}}})
        else:
            nodes += [{"name": name, "mesh": k, "matrix": np.round(m.T.ravel(), 6).tolist()} for name, m in some]
    images = [{"bufferView": view(p), "mimeType": "image/webp", "name": n} for p, n in zip(pictures, ("ground", "works"))]
    paint = lambda name, extra: {"name": name, "doubleSided": True, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 1, **extra}, "extensions": {"KHR_materials_unlit": {}}}
    doc = {
        "asset": {"version": "2.0", "generator": "blender/scenes/barbados_sugar_works.py"},
        "extensionsUsed": ["KHR_mesh_quantization", "KHR_materials_unlit", "EXT_texture_webp", "EXT_mesh_gpu_instancing"],
        "extensionsRequired": ["KHR_mesh_quantization", "EXT_texture_webp", "EXT_mesh_gpu_instancing"],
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
    print(f"glb {len(data) / 1e6:.2f} MB, {len(nodes)} things to draw, {len(meshes)} meshes, {total} triangles drawn, {once} stored")


# ---------------------------------------------------------------- pictures

VIEWS = {   # what is looked at, where from (degrees: 0 is east, 90 north), how high, how far, lens
    "poster": ((-15, -4, 0), 240, 31, 238, 50),
    "south": ((-10, -10, -2), 270, 36, 230, 50),
    "east": ((-10, -10, -2), 350, 34, 230, 50),
    "north": ((-10, -10, -2), 80, 34, 230, 50),
    "west": ((-10, -10, -2), 180, 32, 230, 50),
    "works": ((-10, -4, 0), 232, 34, 68, 50),
    "boiling": ((-12, 0, -1), 218, 40, 30, 50),
    "mill": ((0, 0, 3), 262, 22, 34, 50),
    "curing": ((-5, -21, 1.5), 285, 30, 32, 50),
    "quarters": ((-58, 33, -3), 232, 26, 62, 50),
    "windmill": ((30, 24, 7), 215, 14, 48, 50),
    "field": ((20, -40, 0), 200, 24, 42, 50),
}


def camera(view):
    at, az, el, away, lens = VIEWS[view]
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
    """Ready for a picture: the dark table the slab stands on, which is not in the file for the browser."""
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
    for o in bpy.data.objects:                               # the ground shows the roads too; their skin would cast a thin shadow
        o.hide_render = o.hide_render or o.name.startswith("estate_road")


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
    reopen()
    table()
    a = render("poster", (1600, 900), 220)
    for q in (88, 84, 80, 76, 70, 64, 58):
        b = webp(a, q)
        if len(b) < 295_000:
            break
    (OUT / "barbados_sugar_works.webp").write_bytes(b)
    print("poster", len(b) // 1000, "KB at quality", q)


def look(folder, views, size=(960, 540), samples=24):
    reopen()
    table()
    for v in views or VIEWS:
        Image.fromarray((render(v, size, samples) * 255).astype(np.uint8)).save(Path(folder) / f"{v}.png")


if __name__ == "__main__":
    step, rest = (sys.argv[1] if len(sys.argv) > 1 else ""), sys.argv[2:]
    steps = {"build": build, "bake": lambda: bake([rest[0]] if rest else list(GRAINS), int(rest[1]) if len(rest) > 1 else ROUNDS), "glb": glb, "poster": poster, "look": lambda: look(rest[0], rest[1:])}
    if step not in steps:
        raise SystemExit(__doc__)
    steps[step]()
