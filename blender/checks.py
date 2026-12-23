#!/usr/bin/env python3
"""Checks on the relief sheets, against things elevation.py did not make: surveyed summits, the tiles themselves,
Natural Earth's polygons measured with shapely, and the control points the app's own projection wrote.

    python blender/checks.py [caribbean] [hemisphere] --work DIR     the folder elevation.py worked in

Needs numpy, Pillow and shapely. The exit code is 1 if anything fails.
"""
import argparse, json, math, os, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import elevation as el

Image.MAX_IMAGE_PIXELS = None
FIXTURE = os.path.join(el.REPO, "atlas/tests/fixtures/projection.json")

# How far below its surveyed height a summit may read at full size. The plan asks for 15%, and the Caribbean sheet, whose
# pixels average 0.7 km of ground, is held to that. A hemisphere pixel averages 3 km, which takes a quarter off a lone
# peak however good the data, so that sheet is held only to 30% and does NOT meet the plan's figure; the strict test there
# is sheets_agree(): the same ground, averaged from the finer sheet, must give the same height.
PLANNED, SHORTFALL = 0.15, {"caribbean": 0.15, "hemisphere": 0.30}
# name, lon, lat, surveyed height in metres
SUMMITS = {
    "caribbean": [
        ("Pico Duarte", -70.998, 19.023, 3098), ("Blue Mountain Peak", -76.579, 18.046, 2256),
        ("Pic la Selle", -71.976, 18.360, 2680), ("Pico Turquino", -76.836, 19.989, 1974),
        ("La Soufriere, Guadeloupe", -61.664, 16.045, 1467), ("Morne Diablotins, Dominica", -61.398, 15.503, 1447),
        ("Montagne Pelee", -61.165, 14.809, 1397), ("Soufriere, St Vincent", -61.180, 13.330, 1234),
        ("Pico Cristobal Colon", -73.687, 10.838, 5700),
        ("Pico Bolivar", -71.046, 8.541, 4978), ("Pico de Orizaba", -97.268, 19.030, 5636)],
    "hemisphere": [
        ("Pico Duarte", -70.998, 19.023, 3098), ("Blue Mountain Peak", -76.579, 18.046, 2256),
        ("Aconcagua", -70.011, -32.653, 6961), ("Chimborazo", -78.817, -1.469, 6263),
        ("Huascaran", -77.604, -9.122, 6768), ("Illimani", -67.783, -16.650, 6438),
        ("Denali", -151.007, 63.069, 6190), ("Mount Whitney", -118.292, 36.579, 4421),
        ("Pico de Orizaba", -97.268, 19.030, 5636), ("Mount Washington", -71.303, 44.270, 1917)]}
# name, west, south, east, north, greatest surveyed depth within
TRENCHES = {
    "caribbean": [("Puerto Rico Trench", -68, 19, -64, 20.5, 8408), ("Cayman Trough", -82, 18, -76, 20, 7686)],
    "hemisphere": [("Puerto Rico Trench", -68, 19, -64, 20.5, 8408), ("Atacama Trench", -73, -26, -70, -20, 8065)]}
# Cones only a few kilometres across lose more than 15% to a pixel's average, but must still stand up out of the sea
CONES = [("Mount Scenery, Saba", -63.239, 17.635, 877), ("The Quill, St Eustatius", -62.963, 17.477, 602),
         ("Soufriere Hills, Montserrat", -62.177, 16.720, 915)]
# Islands that must not be lost, each with a point at its middle
ISLANDS = [("Saba", -63.235, 17.632), ("St Eustatius", -62.978, 17.489), ("Montserrat", -62.187, 16.742),
           ("Nevis", -62.587, 17.153), ("Barbuda", -61.790, 17.640), ("Anguilla", -63.055, 18.222),
           ("St Barthelemy", -62.833, 17.900), ("St John", -64.740, 18.340), ("La Desirade", -61.050, 16.320),
           ("Terre-de-Haut", -61.580, 15.865), ("Bequia", -61.235, 13.010), ("Mustique", -61.183, 12.882),
           ("Canouan", -61.327, 12.713), ("Mayreau", -61.390, 12.639), ("Union Island", -61.435, 12.600),
           ("Carriacou", -61.455, 12.480), ("Petite Martinique", -61.383, 12.525), ("Barbados", -59.560, 13.170),
           ("Tortuga", -72.790, 20.040), ("Grand Turk", -71.140, 21.470), ("Providencia", -81.375, 13.350)]
FAR_ISLANDS = [("St Helena", -5.710, -15.960), ("Ascension", -14.360, -7.940), ("Fernando de Noronha", -32.420, -3.850),
               ("Bermuda", -64.770, 32.300), ("Sao Tome", 6.600, 0.200)]
# name, lon, lat, is it land between 1492 and 1804?
GROUND = {
    "caribbean": [("Lake Nicaragua", -85.35, 11.45, False), ("Ometepe, island in the lake", -85.622, 11.538, True),
                  ("Lake Texcoco", -99.00, 19.50, False), ("where Gatun Lake was dammed in 1913", -79.90, 9.20, True),
                  ("where Cerron Grande was dammed in 1976", -89.06, 14.03, True), ("Lake Maracaibo", -71.50, 9.80, False),
                  ("where Cinco de Noviembre was dammed", -88.772, 13.993, True), ("where Tepuxtepec was dammed", -100.204, 20.063, True),
                  ("Lago Enriquillo", -71.60, 18.48, False), ("Kingston Harbour", -76.80, 17.955, False)],
    "hemisphere": [("Lake Superior", -87.50, 47.70, False), ("Isle Royale", -88.80, 48.02, True),
                   ("Lake Titicaca", -69.40, -15.90, False), ("where Lake Mead was dammed in 1936", -114.40, 36.10, True),
                   ("where Itaipu was dammed in 1984", -54.40, -24.80, True), ("Lac Saint-Jean", -72.05, 48.60, False),
                   ("where the Salton Sea formed in 1905", -115.85, 33.30, True), ("Seville", -5.98, 37.39, True),
                   ("Luanda", 13.40, -8.90, True), ("mid-Atlantic", -30.00, 10.00, False), ("Chukotka", -178.0, 66.8, True),
                   ("where Cinco de Noviembre was dammed", -88.772, 13.993, True), ("where Tepuxtepec was dammed", -100.204, 20.063, True),
                   ("where Yguazu was dammed", -55.251, -25.204, True), ("where Los Barreales was dammed", -68.835, -38.553, True),
                   ("where Lake Granby was dammed in 1950", -105.85, 40.18, True), ("where Lake Walcott was dammed in 1906", -113.40, 42.68, True),
                   ("where Hebgen Lake was dammed in 1914", -111.234, 44.782, True), ("where La Angostura was dammed in 1942", -109.36, 30.50, True),
                   ("where Santa Rosa was dammed in 1964", -103.68, 20.92, True), ("where Manic-2 was dammed in 1965", -68.41, 49.43, True),
                   ("where Stephens Lake was dammed in 1971", -95.117, 56.433, True), ("where Valdecanas was dammed", -5.50, 39.82, True),
                   ("where Taabo was dammed", -5.10, 6.24, True)]}
# Windows where every coast pixel is measured against the source polygons
WINDOWS = {"caribbean": [("Barbados", -59.55, 13.18), ("Saba and St Eustatius", -63.10, 17.56), ("Grenadines", -61.35, 12.75),
                         ("Montserrat", -62.19, 16.74), ("Kingston", -76.80, 17.95), ("Lake Nicaragua", -85.50, 11.55), ("Havana", -82.36, 23.13)],
           "hemisphere": [("Chesapeake", -76.20, 38.00), ("Titicaca", -69.40, -15.90), ("Chiloe", -73.80, -42.60),
                          ("Bering Strait", -169.0, 65.7), ("Isle Royale", -88.80, 48.02), ("Lisbon", -9.20, 38.70)]}

failures = []

def check(ok, what, detail=""):
    print(f"  {'pass' if ok else 'FAIL'}  {what}{': ' + detail if detail else ''}")
    if not ok: failures.append(what)

def decode(path):
    """Metres from height.png, the way the app will read it."""
    rgb = np.asarray(Image.open(path).convert("RGB")).astype(np.int32)
    return rgb[..., 0] * 256 + rgb[..., 1] - 11000

def around(sheet, image, lon, lat, km):
    """The part of an image (full size or shipped) within `km` of a point."""
    x, y = el.project(lon, lat)
    x0, y0, x1, y1 = sheet.bounds
    h, w = image.shape
    reach = km / 100
    c0, c1 = ((np.array([x - reach, x + reach]) - x0) / (x1 - x0) * w).astype(int)
    r0, r1 = ((y1 - np.array([y + reach, y - reach])) / (y1 - y0) * h).astype(int)
    return image[max(r0, 0):r1 + 1, max(c0, 0):c1 + 1]

def at(sheet, image, lon, lat):
    c, r = sheet.pixel(lon, lat)
    return image[int(r), int(c)]

def projection():
    print("projection")
    points = json.load(open(FIXTURE))
    off = [math.dist(el.project(p["lon"], p["lat"]), (p["x"], p["y"])) for p in points]
    check(len(points) >= 20 and max(off) <= 1e-4, "agrees with the app's control points", f"{len(points)} points, worst {max(off):.1e} map units")
    lat = np.linspace(-89, 89, 357)
    check(np.abs(el.latitude(el.project(0.0, lat)[1]) - lat).max() < 1e-9, "latitude() undoes project()")

def files(sheet, height, land):
    out = os.path.join(el.RELIEF, sheet.name)
    meta = json.load(open(os.path.join(out, "meta.json")))
    small, mask = decode(os.path.join(out, "height.png")), np.asarray(Image.open(os.path.join(out, "land.webp")).convert("L"))
    west, south, east, north = el.SHEETS[sheet.name]["box"]
    corners = [el.project(a, b) for a in (west, east) for b in (south, north, min(max(south, 0), north))]
    x0, y0, x1, y1 = meta["bounds"]
    check(all(x0 - 1e-6 <= x <= x1 + 1e-6 and y0 - 1e-6 <= y <= y1 + 1e-6 for x, y in corners), "bounds hold the whole longitude and latitude box", str(meta["bounds"]))
    check(small.shape == (meta["height"], meta["width"]), "meta.json gives the size of height.png", f"{meta['width']} x {meta['height']}")
    square = ((x1 - x0) / meta["width"]) / ((y1 - y0) / meta["height"])
    check(abs(square - 1) < 1e-6 and mask.shape == height.shape == land.shape, "pixels are square and the mask matches the sheet", f"mask {mask.shape[1]} x {mask.shape[0]}")
    check(height.shape[1] >= el.SHEETS[sheet.name]["least_width"], "sheet is wide enough", f"{height.shape[1]} px, {100 * (x1 - x0) / height.shape[1]:.2f} km each")
    check(meta["maxElevation"] == int(small.max()) and meta["exaggeration"] > 0, "maxElevation is the highest value in height.png", f"{meta['maxElevation']} m")
    k = height.shape[1] // small.shape[1]
    block = height.reshape(small.shape[0], k, small.shape[1], k).mean((1, 3))
    check(np.abs(block - small).max() <= 0.51, "height.png unpacks to the sheet's own metres", f"worst {np.abs(block - small).max():.2f} m")
    check(np.array_equal(mask, land), "land.webp is lossless")
    size = sum(os.path.getsize(os.path.join(out, f)) for f in ("height.png", "land.webp", "meta.json")) / 1e6
    check(size < 10, "size on disk", f"{size:.1f} MB")
    return small

def heights(sheet, height, small):
    check(bool(np.isfinite(height).all()) and height.min() > -11000 and height.max() < 7000, "every pixel has a sane height", f"{height.min():.0f} to {height.max():.0f} m")
    for name, lon, lat, true in SUMMITS[sheet.name]:
        full, shipped = (float(around(sheet, im, lon, lat, 6).max()) for im in (height, small))
        met = "" if full / true - 1 >= -PLANNED else f", past the plan's -{100 * PLANNED:.0f}%"
        check(-SHORTFALL[sheet.name] <= full / true - 1 <= 0.05, f"{name} within {100 * SHORTFALL[sheet.name]:.0f}%", f"{full:.0f} m of {true} ({100 * (full / true - 1):+.0f}%{met}); in height.png {shipped:.0f} m ({100 * (shipped / true - 1):+.0f}%)")
    if sheet.name == "caribbean":
        for name, lon, lat, true in CONES:
            top = float(around(sheet, height, lon, lat, 3).max())
            check(0.6 * true < top < 1.15 * true, name, f"{top:.0f} m of {true}")
    for name, west, south, east, north, true in TRENCHES[sheet.name]:
        (c0, r1), (c1, r0) = sheet.pixel(west, south), sheet.pixel(east, north)
        deep = float(height[int(r0):int(r1), int(c0):int(c1)].min())
        check(abs(-deep / true - 1) <= 0.15, name, f"{deep:.0f} m, surveyed {-true}")

def tiles(sheet, height, work):
    """Pick points at random, find each one's tile by the textbook formula, and compare. Then the same for points close to
    the mended edges of surveys, where only land and shoals must still agree."""
    rng = np.random.default_rng(1492)
    n, reach = 2 ** sheet.zoom, el.LEVELLED[1] / 100        # km of levelled ground, as degrees with some to spare
    def compare(lon, lat):
        c, r = (int(v) for v in sheet.pixel(lon, lat))
        lon, lat = sheet.lonlat(c + 0.5, r + 0.5)
        x = (lon + 180) / 360 % 1 * n
        y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
        px, py = int(x % 1 * 256), int(y % 1 * 256)
        if not (4 <= px < 252 and 4 <= py < 252): return None
        t = np.asarray(Image.open(el.tile_path(work, sheet.zoom, int(x), int(y))).convert("RGB")).astype(float)[py - 4:py + 5, px - 4:px + 5]
        m = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
        return height[r, c], m[4, 4], np.ptp(m)
    far, near = [], []
    for r, c in zip(rng.integers(0, sheet.height, 400), rng.integers(0, sheet.width, 400)):
        lon, lat = sheet.lonlat(c + 0.5, r + 0.5)
        if not any(w - reach < lon < e + reach and s - reach < lat < n_ + reach for w, s, e, n_ in el.PASTED_EDGES): far.append(compare(lon, lat))
    for w, s, e, n_ in el.PASTED_EDGES:
        near += [compare(lon, lat) for lon, lat in zip(rng.uniform(w - 0.2, e + 0.2, 1000), rng.uniform(s - 0.2, n_ + 0.2, 1000))]
    got, want, rough = np.array([p for p in far if p]).T
    check(len(got) > 300 and bool((np.abs(got - want) <= rough + 1).all()), "random points match their tiles", f"{len(got)} points, middle difference {np.median(np.abs(got - want)):.1f} m")
    got, want, rough = np.array([p for p in near if p and p[1] > -30]).T
    check(len(got) > 100 and bool((np.abs(got - want) <= rough + 15).all()), "mending the sea floor leaves land and shoals alone", f"{len(got)} points above -30 m, middle difference {np.median(np.abs(got - want)):.1f} m, most {np.abs(got - want).max():.0f} m")

def sheets_agree(work):
    """Average the Caribbean sheet over each hemisphere pixel it covers. The two are cut from different tiles, so this
    tests both, and it is what lets one fade into the other without the ground moving."""
    print("both sheets")
    fine, coarse = el.Sheet("caribbean"), el.Sheet("hemisphere")
    a, b = (np.load(os.path.join(work, f"{s.name}.npy")).astype(float) for s in (fine, coarse))
    total = np.zeros((fine.height + 1, fine.width + 1))
    total[1:, 1:] = a.cumsum(0).cumsum(1)
    left, right = ((fine.bounds[i] - coarse.bounds[0]) / coarse.scale for i in (0, 2))
    top, bottom = ((coarse.bounds[3] - fine.bounds[i]) / coarse.scale for i in (3, 1))
    cols, rows = np.arange(math.ceil(left), int(right) + 1), np.arange(math.ceil(top), int(bottom) + 1)
    k = coarse.scale / fine.scale
    x, y = (cols - left) * k, (rows - top) * k
    down = np.stack([np.interp(y, np.arange(fine.height + 1), total[:, j]) for j in range(fine.width + 1)], 1)
    both = np.stack([np.interp(x, np.arange(fine.width + 1), line) for line in down])
    mean = np.diff(np.diff(both, axis=0), axis=1) / k**2
    here = b[rows[0]:rows[-1], cols[0]:cols[-1]]
    for name, part in (("land", mean > 0), ("sea floor", mean <= 0)):
        off, r = here[part] - mean[part], np.corrcoef(here[part], mean[part])[0, 1]
        check(abs(off.mean()) < 1 and np.median(abs(off)) < 5 and r > 0.999, f"same {name} heights over the same ground", f"{part.sum()} pixels, mean difference {off.mean():.2f} m, middle size {np.median(abs(off)):.1f} m, correlation {r:.5f}")
    for name, lon, lat, true in SUMMITS["caribbean"][:2]:
        c, r = coarse.pixel(lon, lat)
        spot = slice(int(r) - rows[0] - 2, int(r) - rows[0] + 3), slice(int(c) - cols[0] - 2, int(c) - cols[0] + 3)
        want, got = mean[spot].max(), here[spot].max()
        check(abs(got / want - 1) < 0.03, f"{name} over 3 km of ground", f"{got:.0f} m, finer sheet averaged {want:.0f} m")

def seams(sheet, height):
    """Where two tiles meet, one pixel should differ from the next no more than it does elsewhere. Sea and land are
    taken apart, because the smooth sea floor shows a seam that rough land would hide."""
    n = 2 ** sheet.zoom
    lat = sheet.lonlat(0.5, np.arange(sheet.height + 1))[1]
    down = np.flatnonzero(np.diff(((1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * n).astype(int)))
    r = np.arange(0, sheet.height)
    lon0, step = sheet.lonlat(0, r + 0.5)[0], sheet.lonlat(1, r + 0.5)[0] - sheet.lonlat(0, r + 0.5)[0]
    span = range(math.ceil((lon0.min() + 180) / 360 * n), math.floor(((lon0 + step * sheet.width).max() + 180) / 360 * n) + 1)
    across = [((k / n * 360 - 180) - lon0) / step for k in span]
    for name, part in (("sea floor", height < 0), ("land", height > 0)):
        for way in ("rows", "columns"):
            ratios, joins = [], down if way == "rows" else across
            for join in joins:
                if way == "rows":       # the join runs through pixel row `join`; take the steps into and out of rows around it
                    if not 8 < join < sheet.height - 10: continue
                    v, ok = height[join - 6:join + 8].T, part[join - 6:join + 8].all(0)
                else:
                    inside = (join > 8) & (join < sheet.width - 10)
                    at_row, c = r[inside], np.floor(join[inside]).astype(int)
                    pick = c[:, None] + np.arange(-6, 8)
                    v, ok = height[at_row[:, None], pick], part[at_row[:, None], pick].all(1)
                if ok.sum() < 300: continue
                d = np.abs(np.diff(v[ok], axis=1)).mean(0)
                ratios.append((d[5] + d[6]) / (d[:4].mean() + d[8:12].mean()))
            if len(ratios) < 8: continue
            check(abs(np.mean(ratios) - 1) < 0.03, f"no seam in the {name} between {way} of tiles", f"{len(ratios)} joins, steps there are {np.mean(ratios):.3f} times those around them")

def across(sheet, height, edge, km):
    """Heights on a line `km` to each side of every place along an edge. Off the sheet they read 1, as if land."""
    (west, south, east, north), reach = edge, max(round(km / 100 / sheet.scale), 6)
    d = np.arange(-reach, reach + 1)
    (c0, r1), (c1, r0) = sheet.pixel(west, south), sheet.pixel(east, north)
    if south == north:
        cols = np.arange(int(c0), int(c1))[:, None] + 0 * d
        rows = int(r0) + d + 0 * cols
    else:
        rows = np.arange(int(r0), int(r1))[:, None] + 0 * d
        cols = sheet.pixel(west, sheet.lonlat(0, rows[:, 0] + 0.5)[1])[0].astype(int)[:, None] + d
    on = (rows >= 0) & (rows < sheet.height) & (cols >= 0) & (cols < sheet.width)
    return np.where(on, height[np.clip(rows, 0, sheet.height - 1), np.clip(cols, 0, sheet.width - 1)], 1).astype(float), d

def pasted_edges(sheet, height):
    """Along the mended edges of surveys pasted into the sea floor, the floor should neither step nor go smooth. Both are
    measured in stretches of 30 km, 24 km to each side. For comparison, of 150 lines drawn at random over the mended
    floor, 19 in 20 have steps under 2.9 times those beside them, and 9 in 10 have 0.7 to 1.4 times the grain."""
    pixel = 100 * sheet.scale
    piece, steps, grains = max(round(30 / pixel), 8), [], []
    for edge in el.PASTED_EDGES:
        v, d = across(sheet, height, edge, 24)
        v = v[(v < 0).all(1)]
        if len(v) * pixel < 60: continue            # too short to tell from chance
        parts = np.array_split(v, max(len(v) // piece, 1))
        step, mid = np.stack([np.diff(p, axis=1).mean(0) for p in parts]), abs(d[:-1] + 0.5) < max(round(7 / pixel), 1)
        bend = abs(step - step[:, ~mid].mean(1, keepdims=True)).mean(0)
        steps.append(bend[mid].max() / bend[~mid].mean())
        core, at = max(round(3.4 / pixel), 1), d[1:-1]
        curve = [abs(np.diff(p, 2, axis=1)).mean(0) for p in parts]
        grains.append(np.median([(c[abs(at) <= core].mean() + 0.05) / (math.sqrt(c[at < -3 * core].mean() * c[at > 3 * core].mean()) + 0.05) for c in curve]))
    check(max(steps) < 2.2, "pasted surveys leave no step", "steps along them, against the floor beside: " + ", ".join(f"{x:.2f}" for x in steps))
    check(min(grains) > 0.6 and max(grains) < 1.75, "the bridges have the grain of the floor beside them", ", ".join(f"{x:.2f}" for x in grains))

def straight_lines(sheet, height):
    """Surveys are cut along whole degrees, so look for a step down the whole length of every one, whether or not it is on
    the list of edges to mend. A line scores by the step at it against the wander of the floor beside, over 80 km."""
    west, south, east, north = el.SHEETS[sheet.name]["box"]
    pixel, found = 100 * sheet.scale, []
    piece, near = max(round(20 / pixel), 6), max(round(6 / pixel), 2)
    for edge in [(west, y, east, y) for y in range(south + 1, north)] + [(x, south + 0.3, x, north - 0.3) for x in range(west + 1, east)]:
        v, d = across(sheet, height, edge, 24)
        n = len(v) // piece
        if n < 4: continue
        v = v[:n * piece].reshape(n, piece, -1)
        step, at = np.diff(v, axis=2).mean(1), d[:-1] + 0.5
        mid = abs(at) < near
        trend = np.polynomial.polynomial.polyval(at, np.polynomial.polynomial.polyfit(at[~mid], step[:, ~mid].T, 1))
        off = step - trend
        score = np.where((v < 0).all((1, 2)), abs(off[:, mid]).max(1) / (np.sqrt((off[:, ~mid]**2).mean(1)) + 0.3), 0)
        runs = np.sort(np.lib.stride_tricks.sliding_window_view(score, 4), 1)[:, 1]     # all but the weakest of 4 in a row
        k, along = int(runs.argmax()), (runs.argmax() + 2) * piece
        lon, lat = (west + (east - west) * along / (n * piece), edge[1]) if edge[1] == edge[3] else (edge[0], float(sheet.lonlat(0, int(sheet.pixel(edge[0], edge[3])[1]) + along)[1]))
        found.append((runs[k], f"{runs[k]:.1f} on {abs(edge[1]):.0f} {'N' if edge[1] >= 0 else 'S'} near {abs(lon):.0f} {'W' if lon < 0 else 'E'}" if edge[1] == edge[3]
                      else f"{runs[k]:.1f} on {abs(edge[0]):.0f} {'W' if edge[0] < 0 else 'E'} near {abs(lat):.0f} {'N' if lat >= 0 else 'S'}"))
    found.sort(reverse=True)
    top = "strongest " + "; ".join(text for _, text in found[:6])
    if sheet.name == "caribbean": check(found[0][0] < 7, "no other whole degree is cut straight", f"{len(found)} lines, {top}")
    else: print(f"        not mended on this sheet, look at these when lit: straight steps on whole degrees, {top}")

def coast(sheet, height, land, work):
    firmed = np.load(os.path.join(work, f"{sheet.name}_firmed.npy"))
    from shapely import STRtree, box, transform, unary_union
    from shapely.geometry import Polygon
    km2 = (100 * sheet.scale) ** 2
    islands = ISLANDS + (FAR_ISLANDS if sheet.name == "hemisphere" else [])
    fullest = {name: int(around(sheet, land, lon, lat, max(100 * sheet.scale * 1.01, 2.2)).max()) / 255 for name, lon, lat in islands}
    lost = [f"{name} (fullest pixel {best:.2f})" for name, best in fullest.items() if best < 0.98]
    check(not lost, "all named islands survive", "lost: " + ", ".join(lost) if lost else f"{len(fullest)}: " + ", ".join(fullest))
    for name, lon, lat, dry in GROUND[sheet.name]:
        v = int(at(sheet, land, lon, lat))
        check(v > 200 if dry else v < 55, f"{name} is {'land' if dry else 'water'}", f"mask {v}")

    # The mask is made by adding up signed areas; here the same coasts are cut with shapely instead.
    pixel = lambda p: np.column_stack(sheet.pixel(p[:, 0], p[:, 1]))
    shape = lambda rings: ([Polygon(r) for r in rings if el.ring_area(r) < 0], [Polygon(r) for r in rings if el.ring_area(r) > 0])
    ground, water = shape(el.land_rings(work)), shape(el.lake_rings(work))
    trees = [(STRtree(g), g) for g in ground + water]
    worst, compared = 0.0, 0
    for name, lon, lat in WINDOWS[sheet.name]:
        c, r = (int(v) for v in sheet.pixel(lon, lat))
        half = 30
        (w, n), (e, s) = sheet.lonlat(c - half - 9, r - half - 9), sheet.lonlat(c + half + 9, r + half + 9)
        (w2, _), (e2, _) = sheet.lonlat(c - half - 9, r + half + 9), sheet.lonlat(c + half + 9, r - half - 9)
        patch = box(min(w, w2), s, max(e, e2), n)
        solid, inner, lake, isle = (transform(unary_union([g[i].buffer(0).intersection(patch) for i in t.query(patch)]).segmentize(0.02), pixel) if len(t.query(patch)) else box(0, 0, 0, 0) for t, g in trees)
        want = solid.difference(inner).difference(lake.difference(isle))
        for i in range(r - half, r + half):
            for j in range(c - half, c + half):
                v = land[i, j] / 255
                if 0 < v < 1 and not firmed[i, j]:
                    worst, compared = max(worst, abs(want.intersection(box(j, i, j + 1, i + 1)).area - v)), compared + 1
    check(compared > 300 and worst < 0.03, "coast pixels hold the share of land Natural Earth gives them", f"{compared} pixels, worst off by {worst:.3f}")

    # Elevation and Natural Earth are separate surveys; if the sheet is placed right, their coasts agree best unshifted.
    a, b = (land > 127), (height > 0)
    m = 6
    core = a[m:-m, m:-m]
    miss = {(dy, dx): float((core != b[m + dy:b.shape[0] - m + dy, m + dx:b.shape[1] - m + dx]).mean()) for dy in range(-m, m + 1, 1) for dx in range(-m, m + 1, 1)}
    dy, dx = min(miss, key=miss.get)
    check(max(abs(dy), abs(dx)) <= 1, "elevation and coast line up", f"best at {dx} px east, {dy} px south; {100 * miss[0, 0]:.1f}% of pixels differ")
    print(f"        land in the mask {a.sum() * km2 / 1e6:.2f} million km2; land below sea level {100 * float((a & (height < 0)).sum() / a.sum()):.1f}% of it")

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("sheets", nargs="*", default=list(el.SHEETS))
    p.add_argument("--work", default=el.WORK)
    a = p.parse_args()
    projection()
    for name in a.sheets:
        print(name)
        sheet = el.Sheet(name)
        height, land = (np.load(os.path.join(a.work, f"{name}{end}.npy")) for end in ("", "_land"))
        small = files(sheet, height, land)
        heights(sheet, height, small)
        tiles(sheet, height, a.work)
        seams(sheet, height)
        pasted_edges(sheet, height)
        straight_lines(sheet, height)
        coast(sheet, height, land, a.work)
    if all(os.path.exists(os.path.join(a.work, f"{name}.npy")) for name in el.SHEETS): sheets_agree(a.work)
    print(f"{len(failures)} failed" if failures else "all passed")
    sys.exit(bool(failures))

if __name__ == "__main__":
    main()
