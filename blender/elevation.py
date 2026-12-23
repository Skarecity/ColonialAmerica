#!/usr/bin/env python3
"""Put public elevation tiles and Natural Earth coasts onto the atlas's map projection.

    python blender/elevation.py --sheet caribbean|hemisphere --work DIR      needs numpy and Pillow

Ships, in atlas/public/relief/<sheet>/:
    height.png   metres above -11,000 as R*256+G, sea floor included. Read it without smoothing: blending two
                 packed pixels gives nonsense heights, so unpack first and smooth afterwards.
    land.webp    white where Natural Earth has land, black where it has sea or lake, grey for the share between
    meta.json    bounds [west, south, east, north] in map units of 100 km, to the outer edges of the image;
                 width and height of height.png in pixels; maxElevation in metres, the highest in height.png

Leaves in DIR, for the lighting step, at the sheet's full size with the first row in the north:
    <sheet>.npy         float32 metres               <sheet>_land.npy   uint8, the same picture as land.webp
    <sheet>_firmed.npy  pixels where a small island was made solid        <sheet>.json   bounds and size
    tiles/, naturalearth/                            downloads, kept so a second run is quick

Heights are averaged over each pixel's own ground, so summits read a little low. Heights and coasts are separate
surveys: some land lies below zero, and a few shore pixels disagree. Use the mask, never "above zero", for land.
Along the survey edges in PASTED_EDGES a strip of sea floor 11 km wide is filled in from both sides, not measured.
"""
import argparse, json, math, os, struct, tempfile, time, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RELIEF = os.path.join(REPO, "atlas/public/relief")
WORK = os.path.join(tempfile.gettempdir(), "atlas-relief")
TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
NATURAL_EARTH = "https://naturalearth.s3.amazonaws.com/10m_physical/{name}.zip"

# box: west, south, east, north. zoom: about twice as fine as the sheet, so every pixel averages several samples.
SHEETS = {"caribbean": {"box": (-100, 5, -56, 33), "zoom": 9, "least_width": 5000},
          "hemisphere": {"box": (-172, -58, 25, 74), "zoom": 7, "least_width": 6000}}
WIDTH, SHRINK = 6144, 3     # full sheet, and how many of its pixels make one pixel of height.png
# At zoom 9 the sea floor in each tile is drawn slightly too small: samples drift evenly from 0.32 of a sample too far in
# at one edge to 0.32 at the other, which leaves a step 1.64 samples wide where tiles meet and a faint grid in the light.
# Measured against zoom 7, which joins cleanly, as does the land at both zooms. The value is the total drift per tile.
SEA_DRIFT = {9: 0.64}
# The world grid behind the sea floor has local surveys pasted into it, and their straight edges show under a low light: a
# box around Puerto Rico, another in the western Gulf of Mexico, and one around Florida from 24 N up to 31 N at 78 W.
# (west, south, east, north) of each, along the middle of the spoilt samples, which reach further into the coarser survey.
PASTED_EDGES = [(-68.01, 19.015, -64.32, 19.015), (-68.01, 16.985, -65.00, 16.985), (-65.00, 17.060, -64.27, 17.060),
                (-68.015, 16.99, -68.015, 19.01), (-64.262, 17.07, -64.262, 18.15), (-64.320, 18.75, -64.320, 19.01),
                (-97.20, 24.985, -89.00, 24.985), (-89.015, 24.05, -89.015, 25.00), (-88.60, 23.985, -80.65, 23.985),
                (-77.985, 27.30, -77.985, 31.00), (-79.90, 31.015, -78.00, 31.015)]
SPOILT, LEVELLED = 5.5, (20, 60)    # km each side of an edge: samples to replace, and the least and most ground to level
STEEPEST = 3                # metres per km that levelling may add to the floor, where there is room
FLOOR = 11000               # height.png counts metres from this far below the sea
EXAGGERATION = 12           # suggested stretch of heights; one value, so the two sheets can fade into each other

# The atlas covers 1492 to 1804. Natural Earth's lakes are today's, so lakes made by later dams are left out:
# everything it files as a reservoir, and these, which it files as lakes: by name, or by a point well inside the unnamed.
MODERN_LAKES = {"Salton Sea", "Canyon Ferry Lake", "Lake Havasu", "Presa Miguel Hidalgo", "Lake Granby", "Lake Walcott",
                "Hebgen Lake"}
MODERN_LAKES_AT = {"Cerron Grande, El Salvador": (-89.042, 14.045), "Cinco de Noviembre, El Salvador": (-88.772, 13.991),
                   "Solis, Mexico": (-100.609, 20.076), "Tepuxtepec, Mexico": (-100.235, 20.047),
                   "Santa Rosa, Mexico": (-103.691, 20.918), "La Angostura, Sonora": (-109.355, 30.522),
                   "Yguazu, Paraguay": (-55.200, -25.283), "Los Barreales, Argentina": (-68.816, -38.535),
                   "Manic-2, Quebec": (-68.395, 49.537), "Stephens Lake, Manitoba": (-95.220, 56.422),
                   "Valdecanas, Spain": (-5.448, 39.829), "Taabo, Ivory Coast": (-5.096, 6.224)}
# Filed as reservoirs, but old lakes that a dam only raised.
OLD_LAKES = {"Lac Saint-Jean", "Lake Abitibi", "Cedar Lake", "Southern Indian Lake", "Lac Seul", "Sipiwesk Lac",
             "Lake Chelan", "Upper Arrow Lake", "Lower Arrow Lake"}

# ---- Equal Earth, turned to 60 W: the same sums as atlas/src/model/projection.ts, for arrays ----
RADIUS, CENTRE, M = 63.71, -60.0, math.sqrt(3) / 2
A1, A2, A3, A4 = 1.340264, -0.081106, 0.000893, 0.003796

def _rise(t): return t * (A1 + A2 * t**2 + t**6 * (A3 + A4 * t**2))
def _slope(t): return A1 + 3 * A2 * t**2 + t**6 * (7 * A3 + 9 * A4 * t**2)

def _across(lat):
    """Map units per degree of longitude at a latitude. Along one parallel the map's x is a plain multiple of longitude."""
    t = np.arcsin(M * np.sin(np.radians(lat)))
    return RADIUS * np.radians(1) * np.cos(t) / (M * _slope(t))

def project(lon, lat):
    """Longitude and latitude to map units, x east and y north."""
    east = (np.asarray(lon, float) - CENTRE + 180) % 360 - 180
    return east * _across(lat), RADIUS * _rise(np.arcsin(M * np.sin(np.radians(lat))))

def latitude(y):
    """Latitude of a height on the map."""
    t = np.asarray(y, float) / RADIUS / A1
    for _ in range(12): t = t - (_rise(t) - np.asarray(y) / RADIUS) / _slope(t)
    return np.degrees(np.arcsin(np.sin(t) / M))

class Sheet:
    """A rectangle of the map cut into square pixels, just wide enough to hold a box of longitude and latitude."""
    def __init__(self, name, width=WIDTH):
        self.name, self.zoom = name, SHEETS[name]["zoom"]
        west, south, east, north = SHEETS[name]["box"]
        widest = min(max(0, south), north)      # a degree of longitude is longest at the latitude nearest the equator
        x0, x1 = (float(project(lon, widest)[0]) for lon in (west, east))
        y0, y1 = (float(project(CENTRE, lat)[1]) for lat in (south, north))
        self.scale = (x1 - x0) / width          # map units per pixel
        self.width, self.height = width, math.ceil((y1 - y0) / self.scale / SHRINK) * SHRINK
        self.bounds = (x0, y0, x1, y0 + self.height * self.scale)

    def pixel(self, lon, lat):
        """Column and row of a place, counted from the image's north-west corner; whole numbers are pixel edges."""
        x, y = project(lon, lat)
        return (x - self.bounds[0]) / self.scale, (self.bounds[3] - y) / self.scale

    def lonlat(self, col, row):
        """The place under a column and row. Longitudes run on past 180 W rather than jumping."""
        lat = latitude(self.bounds[3] - np.asarray(row, float) * self.scale)
        return CENTRE + (self.bounds[0] + np.asarray(col, float) * self.scale) / _across(lat), lat

# ---- Elevation ----
def fetch(url, path):
    """Download once; the file appears under its name only when it is whole."""
    if os.path.exists(path): return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    part = f"{path}.{os.getpid()}.part"
    for wait in (1, 4, 15, None):
        try:
            with urllib.request.urlopen(url, timeout=60) as r, open(part, "wb") as f: f.write(r.read())
            os.replace(part, path)
            return path
        except OSError as e:
            if wait is None: raise RuntimeError(f"could not fetch {url}: {e}") from e
            time.sleep(wait)

def tile_path(work, z, x, y): return os.path.join(work, "tiles", str(z), str(x), f"{y}.png")

def _mercator(lat, zoom):
    """Rows of 256-pixel tiles counted from the top of the web map."""
    return (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * 2**zoom * 256

def _sample(at, drift):
    """Which sample of the tiles lies at a point of the web map. With no drift the two are the same."""
    if not drift: return at
    tile, edges = np.floor(np.asarray(at) / 256) * 256, 128 + (np.arange(257) - 128) * (1 - drift / 256)
    edges[0], edges[-1] = 0, 256
    return tile + np.interp(at - tile, edges, np.arange(257))

def resample(sheet, work):
    """Average the tiles over each pixel. A row of the sheet is one parallel, so its tile rows are averaged first and
    then its columns, both by exact shares of a sample. Where the sea floor drifts, it is averaged from its true places."""
    n = 2**sheet.zoom
    edges = _mercator(sheet.lonlat(0, np.arange(sheet.height + 1))[1], sheet.zoom)
    cols = np.arange(sheet.width + 1)
    lon = [sheet.lonlat(cols[[0, -1]], np.full(2, r + 0.5))[0] for r in range(sheet.height)]
    left, right = ((np.array([l[i] for l in lon]) + 180) / 360 * n * 256 for i in (0, 1))
    if (np.diff(edges).min() < 1) or ((right - left).min() < sheet.width): raise ValueError("tiles are coarser than the sheet; raise its zoom")

    first, last = int(edges[0] // 256), int(edges[-1] // 256)
    spans = {}                                  # tile row -> the tile columns it needs
    for ty in range(first, last + 1):
        used = (edges[1:] > ty * 256) & (edges[:-1] < (ty + 1) * 256)
        if used.any(): spans[ty] = (int(left[used].min() // 256), int(right[used].max() // 256))
    wanted = [(x % n, ty) for ty, (a, b) in spans.items() for x in range(a, b + 1)]
    print(f"{sheet.name}: {len(wanted)} tiles at zoom {sheet.zoom}", flush=True)
    started = time.time()
    with ThreadPoolExecutor(8) as pool:
        for i, _ in enumerate(pool.map(lambda t: fetch(TILES.format(z=sheet.zoom, x=t[0], y=t[1]), tile_path(work, sheet.zoom, *t)), wanted), 1):
            if i % 1000 == 0: print(f"  {i} tiles, {time.time() - started:.0f} s", flush=True)

    def band(ty):
        a, b = spans[ty]
        out = np.empty((256, (b - a + 1) * 256), np.float32)
        for i, x in enumerate(range(a, b + 1)):
            rgb = np.asarray(Image.open(tile_path(work, sheet.zoom, x % n, ty)).convert("RGB")).astype(np.float32)
            out[:, i * 256:(i + 1) * 256] = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
        return a * 256, out

    def average(r, drift):
        top, bottom = _sample(edges[r:r + 2], drift)
        cuts = _sample(left[r] + (right[r] - left[r]) * cols / sheet.width, drift)
        c0, c1 = int(cuts[0]), int(math.ceil(cuts[-1])) + 1
        line = np.zeros(c1 - c0)
        for ty, (start, data) in bands.items():
            i = np.arange(max(int(top) - ty * 256, 0), min(int(math.ceil(bottom)) - ty * 256, 256))
            share = np.minimum(i + 1 + ty * 256, bottom) - np.maximum(i + ty * 256, top)
            piece = share @ data[i, c0 - start:c1 - start].astype(float)
            line[:len(piece)] += piece
        run = np.concatenate([[0], np.cumsum(line / (bottom - top))])
        return np.diff(np.interp(cuts - c0, np.arange(len(run)), run)) / np.diff(cuts)

    height, bands, drift = np.empty((sheet.height, sheet.width), np.float32), {}, SEA_DRIFT.get(sheet.zoom)
    for r in range(sheet.height):
        near = range(int(edges[r] // 256), int(np.nextafter(edges[r + 1], 0) // 256) + 1)
        bands = {ty: bands[ty] if ty in bands else band(ty) for ty in near}
        height[r] = average(r, 0)
        if drift: height[r] = np.where(height[r] < 0, average(r, drift), height[r])
    return height

def _even(v, half):
    """Running mean along the first axis, over `half` places each way."""
    run = np.cumsum(np.pad(v, [(half + 1, half)] + [(0, 0)] * (v.ndim - 1), "edge"), 0)
    return (run[2 * half + 1:] - run[:-2 * half - 1]) / (2 * half + 1)

def mend(sheet, height):
    """Take the step out of each pasted edge. First the two sides are brought level, each keeping its own detail, over
    more ground where the step is higher; no depth changes by more than half. Then the 11 km of spoilt samples between them
    are replaced by the floor on either side, mirrored, and faded from one to the other, going no higher or deeper than
    the ground beside them. It all fades out past the ends and before any land in reach, and nowhere ends up at more than
    three times its old depth, which spares the shoals."""
    km = 100 * sheet.scale
    core = max(round(SPOILT / km), 1)
    near, far = max(round(LEVELLED[0] / km), 5), max(round(LEVELLED[1] / km), 8)
    d, gap = np.arange(-far, far + 1), 2 * core + 2
    a, b = far - core - 1, far + core + 1       # the last good place on each side
    for west, south, east, north in PASTED_EDGES:
        (c0, r1), (c1, r0) = sheet.pixel(west, south), sheet.pixel(east, north)
        if south == north:
            cols = np.arange(int(c0) - near, int(c1) + near + 1)[:, None] + 0 * d
            rows = int(r0) + d[None] + 0 * cols
        else:
            rows = np.arange(int(r0) - near, int(r1) + near + 1)[:, None] + 0 * d
            cols = sheet.pixel(west, sheet.lonlat(0, rows[:, 0] + 0.5)[1])[0].astype(int)[:, None] + d
        old = height[rows, cols].astype(float)
        def slope(z, i, j, half): return _even((z[:, j] - z[:, i]) / (j - i), half)

        # The step is only what the slope of neither side can explain, or a natural scarp crossing the edge would count.
        rise = _even(old[:, b:b + 2].mean(1) - old[:, a - 1:a + 1].mean(1), near // 2)
        natural = np.sort([(gap + 1) * slope(old, i, j, near // 2) for i, j in ((far - near, a), (b, far + near))], 0)
        step = rise - np.clip(rise, *natural)
        shore = np.where(old >= 0, abs(d), 2 * far).min(1)
        reach = np.clip(np.minimum(abs(step) / STEEPEST / km, shore), near, far)
        reach = _even(np.min([np.roll(np.pad(reach, near, "edge"), k)[near:-near] for k in range(-near, near + 1)], 0), near)
        share = np.cos(np.clip((abs(d) - core) / (reach[:, None] - core), 0, 1) * np.pi / 2)**2 / 2
        new = old + np.clip(-np.sign(d) * share * step[:, None], old / 2, -old / 2)

        t = np.arange(1, gap)
        first, across, last = (slope(new, i, j, core)[:, None] for i, j in ((a - core, a), (a, b), (b, b + core)))
        turn = t * (1 - t / gap)                # leaves each side at its own slope, then heads for the other side
        fade = (1 - np.cos(t / gap * np.pi)) / 2
        bridge = ((new[:, a - t] + 2 * (across * t + (first - across) * turn)) * (1 - fade)
                  + (new[:, b + gap - t] - 2 * (across * (gap - t) + (last - across) * turn)) * fade)
        around = np.hstack([new[:, a - core:a + 1], new[:, b:b + core + 1]])
        new[:, a + 1:b] = np.clip(bridge, around.min(1, keepdims=True), around.max(1, keepdims=True))
        i = np.arange(len(old))
        stops = np.concatenate([[-1, len(old)], np.flatnonzero(shore <= near)])
        keep = np.clip(abs(i[:, None] - stops).min(1) / near, 0, 1)[:, None]
        height[rows, cols] = np.where(old < 0, np.clip(old + keep * (new - old), 3 * old, np.maximum(old, -1)), old)
    return height

# ---- Land and lakes ----
def shapes(work, name):
    """Yield (attributes, rings) for each record of a Natural Earth polygon file. Outer rings run clockwise, holes the other way."""
    z = zipfile.ZipFile(fetch(NATURAL_EARTH.format(name=name), os.path.join(work, "naturalearth", f"{name}.zip")))
    shp, dbf = z.read(f"{name}.shp"), z.read(f"{name}.dbf")
    count, head, size = struct.unpack("<IHH", dbf[4:12])
    fields, p = [], 32
    while dbf[p] != 13:
        fields.append((dbf[p:p + 11].split(b"\0")[0].decode(), dbf[p + 16]))
        p += 32
    p = 100
    for i in range(count):
        length = struct.unpack(">i", shp[p + 4:p + 8])[0] * 2
        body, p, q, row = shp[p + 8:p + 8 + length], p + 8 + length, head + i * size + 1, {}
        for key, w in fields:
            row[key], q = dbf[q:q + w].decode("utf-8", "replace").strip(" \0"), q + w
        kind = struct.unpack("<i", body[:4])[0]
        if kind == 0: continue
        if kind != 5: raise ValueError(f"{name}: expected polygons, found shape type {kind}")
        parts, points = struct.unpack("<2i", body[36:44])
        starts = [*struct.unpack(f"<{parts}i", body[44:44 + 4 * parts]), points]
        xy = np.frombuffer(body, "<f8", points * 2, 44 + 4 * parts).reshape(-1, 2)
        yield row, [xy[a:b] for a, b in zip(starts, starts[1:])]

def ring_area(ring):
    """Signed area; negative for clockwise."""
    x, y = (ring - ring[0]).T
    return float(np.sum(x[:-1] * y[1:] - x[1:] * y[:-1])) / 2

def _inside(ring, lon, lat):
    (x, y), (u, v) = ring[:-1].T, ring[1:].T
    cross = (y > lat) != (v > lat)
    return bool(np.sum(x[cross] + (lat - y[cross]) / (v[cross] - y[cross]) * (u[cross] - x[cross]) > lon) % 2)

def land_rings(work): return [ring for _, rings in shapes(work, "ne_10m_land") for ring in rings]

def lake_rings(work):
    """Lakes as they were between 1492 and 1804, as nearly as today's outlines allow. Lake Texcoco is from the historic file.
    Every lake listed above must be found, so that a wrong point or a changed name stops the run."""
    keep = [ring for _, rings in shapes(work, "ne_10m_lakes_historic") for ring in rings]
    missing = {*MODERN_LAKES, *OLD_LAKES, *MODERN_LAKES_AT}
    for row, rings in shapes(work, "ne_10m_lakes"):
        name = row["name"]
        here = {name} | {place for place, at in MODERN_LAKES_AT.items() if _inside(rings[0], *at)}
        missing -= here
        dammed = row["featurecla"] == "Reservoir" and name not in OLD_LAKES
        if not dammed and not here & {*MODERN_LAKES, *MODERN_LAKES_AT}: keep += rings
    if missing: raise ValueError(f"not found among Natural Earth's lakes: {', '.join(sorted(missing))}")
    return keep

def _cut(p, q, axis):
    """Split segments p->q wherever `axis` crosses a whole number."""
    a, b = p[:, axis], q[:, axis]
    low, high = np.minimum(a, b), np.maximum(a, b)
    first = np.floor(low)
    pieces = np.maximum(np.ceil(high) - first, 1).astype(np.int64)
    i = np.repeat(np.arange(len(p)), pieces)
    k = first[i] + np.arange(len(i)) - np.repeat(np.cumsum(pieces) - pieces, pieces)
    span = np.where(high > low, b - a, 1)[i]
    s, t = (np.clip(k, low[i], high[i]) - a[i]) / span, (np.clip(k + 1, low[i], high[i]) - a[i]) / span
    level = (high == low)[i]
    s, t = np.where(level, 0, np.minimum(s, t)), np.where(level, 1, np.maximum(s, t))
    step = (q - p)[i]
    return p[i] + step * s[:, None], p[i] + step * t[:, None]

def _trace(sheet, rings):
    """Rings as short segments in pixels, drawn twice where the sheet runs on past 180 W."""
    p, q = (np.concatenate([r[a:b] for r in rings]) for a, b in ((0, -1), (1, None)))
    for axis in (0, 1):                         # a long straight edge in degrees is a curve on the map
        p, q = (e / 4 for e in _cut(p * 4, q * 4, axis))
    out = []
    for turn in (0, -360):
        ends = [np.column_stack([((e[:, 0] + turn - CENTRE) * _across(e[:, 1]) - sheet.bounds[0]) / sheet.scale,
                                 (sheet.bounds[3] - project(CENTRE, e[:, 1])[1]) / sheet.scale]) for e in (p, q)]
        lo, hi = np.minimum(*ends), np.maximum(*ends)
        near = (hi[:, 1] > 0) & (lo[:, 1] < sheet.height) & (lo[:, 0] < sheet.width)
        out.append([e[near] for e in ends])
    return (np.concatenate(e) for e in zip(*out))

def _cover(p, q, width, height):
    """Exact share of each pixel inside clockwise rings. Each edge adds its signed height to every pixel east of it."""
    p, q = _cut(p, q, 1)
    row = np.floor((p[:, 1] + q[:, 1]) / 2).astype(np.int64)
    on = (row >= 0) & (row < height)
    p, q = _cut(p[on], q[on], 0)
    row, middle = np.floor((p[:, 1] + q[:, 1]) / 2).astype(np.int64), (p[:, 0] + q[:, 0]) / 2
    on = (middle < width) & (row >= 0) & (row < height)
    row, middle, rise = row[on], np.maximum(middle[on], 0), (p[:, 1] - q[:, 1])[on]
    col = np.floor(middle).astype(np.int64)
    part, cell = middle - col, row * (width + 1) + col
    size = (width + 1) * height
    total = np.bincount(cell, rise * (1 - part), size) + np.bincount(cell + 1, rise * part, size + 1)[:size]
    return np.cumsum(total.reshape(height, width + 1), 1)[:, :width]

def land_mask(sheet, work):
    """Share of land in each pixel, and which pixels were firmed up. An island of a square kilometre or more is never
    left as a grey smudge: its fullest pixel is made solid, and the rest of it is raised by the same factor."""
    rings = land_rings(work)
    share = np.clip(_cover(*_trace(sheet, rings), sheet.width, sheet.height), 0, 1)
    lakes = np.clip(_cover(*_trace(sheet, lake_rings(work)), sheet.width, sheet.height), 0, 1)
    share = np.clip(share - lakes, 0, 1)
    firmed, before = np.zeros(share.shape, bool), share.sum()
    for ring in rings:
        lon, lat = ring.mean(0)
        km2 = -ring_area(ring) * 111.2**2 * math.cos(math.radians(lat))
        if not 1 <= km2 <= 40 * (100 * sheet.scale)**2: continue
        c, r = (int(v) for v in sheet.pixel(lon, lat))
        if not (0 <= c < sheet.width and 0 <= r < sheet.height): continue
        reach = int(np.abs(np.subtract(sheet.pixel(ring[:, 0], ring[:, 1]), [[c], [r]])).max()) + 2
        r0, c0 = max(r - reach, 0), max(c - reach, 0)
        spot = (slice(r0, r + reach + 1), slice(c0, c + reach + 1))
        here = share[spot]
        corner = np.array([c0, r0])
        alone = _cover(*(e - corner for e in _trace(sheet, [ring])), here.shape[1], here.shape[0])
        best = alone.max()
        if not 0 < best < 1: continue
        raised = np.maximum(here, np.minimum(alone / best, 1))
        firmed[spot] |= raised > here + 1e-9
        share[spot] = raised
    print(f"{sheet.name}: firming small islands added {100 * (share.sum() / before - 1):.3f}% to the land", flush=True)
    return np.round(share * 255).astype(np.uint8), firmed

# ---- Files ----
def write(sheet, height, land, firmed, work):
    out = os.path.join(RELIEF, sheet.name)
    os.makedirs(out, exist_ok=True)
    np.save(os.path.join(work, f"{sheet.name}.npy"), height)
    np.save(os.path.join(work, f"{sheet.name}_land.npy"), land)
    np.save(os.path.join(work, f"{sheet.name}_firmed.npy"), firmed)
    bounds = [round(v, 9) for v in sheet.bounds]
    json.dump({"bounds": bounds, "width": sheet.width, "height": sheet.height}, open(os.path.join(work, f"{sheet.name}.json"), "w"))

    w, h = sheet.width // SHRINK, sheet.height // SHRINK
    metres = np.round(height.reshape(h, SHRINK, w, SHRINK).mean((1, 3), dtype=float)).astype(np.int64)
    packed = np.clip(metres + FLOOR, 0, 65535)
    rgb = np.stack([packed >> 8, packed & 255, np.zeros_like(packed)], -1).astype(np.uint8)
    Image.fromarray(rgb).save(os.path.join(out, "height.png"), optimize=True)
    Image.fromarray(land).convert("RGB").save(os.path.join(out, "land.webp"), lossless=True, quality=100, method=6)
    meta = {"bounds": bounds, "width": w, "height": h, "maxElevation": int(metres.max()), "exaggeration": EXAGGERATION,
            "land": {"width": sheet.width, "height": sheet.height}}
    with open(os.path.join(out, "meta.json"), "w") as f: f.write(json.dumps(meta) + "\n")
    for name in ("height.png", "land.webp"): print(f"  {name} {os.path.getsize(os.path.join(out, name)) / 1e6:.1f} MB")

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--sheet", choices=SHEETS, required=True)
    p.add_argument("--work", default=WORK, help="folder for downloads and full-size arrays")
    a = p.parse_args()
    sheet = Sheet(a.sheet)
    print(f"{sheet.name}: {sheet.width} x {sheet.height} px, {100 * sheet.scale:.3f} km each, bounds {[round(b, 3) for b in sheet.bounds]}", flush=True)
    land, firmed = land_mask(sheet, a.work)
    write(sheet, mend(sheet, resample(sheet, a.work)), land, firmed, a.work)

if __name__ == "__main__":
    main()
