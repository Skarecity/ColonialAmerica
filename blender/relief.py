#!/usr/bin/env python3
"""Light the terrain in Blender and write the shading that lies under every map.

    python blender/relief.py --sheet caribbean|hemisphere --work DIR        about an hour at 3 threads: run it in the background
    python blender/relief.py --sheet caribbean --work DIR --crop=-71,19,500 --out look.png        a quick look, 500 km wide
    python blender/relief.py --sheet caribbean --work DIR --check           test the finished file again

Needs bpy, numpy and Pillow, and the <sheet>.npy and <sheet>_land.npy that elevation.py leaves in DIR. Finished tiles are kept
in DIR, named after the settings that change them, so a stopped run carries on where it was; delete them when done.

Ships atlas/public/relief/<sheet>/shade.webp: neutral grey, light and shadow only, on the same pixels as land.webp.
Level open ground, land or sea, is always grey 153. A theme that multiplies its colour by shade / 153 therefore keeps that
colour on the level, brightens it on slopes facing the sun, by up to about 1.5 times, and darkens it in shadow.

The shading is a picture, not a measurement. Before lighting, heights are stretched, high ranges less than low hills, small
rough detail is softened, and faint relief is raised towards the strength of strong relief, so that Barbados shows its form
beside the Andes. The sea floor is stretched far less and loses its finest detail. Read heights from height.png.
"""
import argparse, hashlib, json, math, os, sys, tempfile, time
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import elevation as el

Image.MAX_IMAGE_PIXELS = None
LEVEL = 153                 # grey of level open ground
MOST_BYTES = 3_000_000
# Forms are sorted by size, each step twice as wide as the last (the numbers are blur radii in pixels), and weighed apart.
SIZES = (1.2, 2.4, 4.8, 9.6, 19.2, 38.4, 76.8)
# exaggeration: how many times true height, for low hills; high ranges get less, see TAMED. land: weights of its forms, by size.
# sea, floor: the same for the sea floor.
# typical: slope, before any stretch, that is left as it is; gentler forms are raised towards it and steeper ones lowered.
# coast: how far land stands clear of the water, in pixels, so that a flat shore still catches the light.
LOOK = {"caribbean": {"exaggeration": 9.0, "land": (0.35, 0.5, 0.7, 1, 1.25, 1.15, 1),
                      "sea": 1.8, "floor": (0.1, 0.3, 0.7, 1, 1, 1, 1), "typical": 0.030, "coast": 0.7},
        # A pixel here is 3 km, so whole ranges are small forms; the weights lean to the broad ones, or the west would look crumpled.
        "hemisphere": {"exaggeration": 23.0, "land": (0.3, 0.35, 0.45, 0.65, 1.2, 1.4, 1.2),
                       "sea": 4.0, "floor": (0.1, 0.2, 0.5, 1, 1, 1, 1), "typical": 0.010, "coast": 0.6}}
TAMED = (1000, 0.6)         # above about 1,000 m, height counts for less and less: 300 m counts as 284, 3,000 m as 2,162
EVENED, LEAST = 0.5, 0.3    # how far forms are brought to the typical slope (0 not at all, 1 fully), and the least left of any
RAISED = (2.5, 2.5, 2.5, 2, 1.5, 1, 1)      # the most that faint forms are raised, by size; raising broad ones would sink the plains
ALBEDO = 0.7
DARKEST = 0.12              # least brightness, against 1 for level ground, so that narrow fjords are not black threads
OVERLAP = 24                # pixels that each tile shares with the next on either side, where the two are blended

# ---- Shaping the ground ----
def _mean(a, half, axis):
    a = np.moveaxis(a, axis, 0)
    run = np.cumsum(np.pad(a, [(half + 1, half), (0, 0)], "edge"), 0, dtype=float)
    return np.moveaxis(((run[2 * half + 1:] - run[:-2 * half - 1]) / (2 * half + 1)).astype(np.float32), 0, axis)

def blur(a, radius):
    """Close to a Gaussian of that standard deviation: three running means each way."""
    half = max(round((math.sqrt(4 * radius**2 + 1) - 1) / 2), 1)
    for axis in (0, 1) * 3: a = _mean(a, half, axis)
    return a

def even_out(metres, weights, most, pixel, typical):
    """Take the ground apart into forms of each size, bring faint and strong ones closer together, and add them up again."""
    rest, total = metres, 0
    for size, weight, limit in zip(SIZES, np.moveaxis(np.asarray(weights, np.float32), -1, 0), most):
        smooth = blur(rest, size)
        form, rest = rest - smooth, smooth
        steep = np.sqrt(blur(form * form, 2.5 * size)) / (pixel * size)
        total = total + form * weight * np.clip((typical / (steep + 1e-6))**EVENED, LEAST, limit)
    return total + rest

def sculpt(metres, land, solid, pixel, look):
    """Heights of the model, in pixels. `land` is the mask, `solid` the same with lakes counted as ground, both 0 to 1, and
    `pixel` is metres of ground in a pixel. The two surveys disagree here and there; the mask decides what is land."""
    knee, power = TAMED
    up = knee * ((1 + np.maximum(metres, 0) * (solid > 0) / knee)**power - 1) / power
    alone = 0.7 * (1 - np.clip(1.5 * blur(land, 38.4), 0, 1)[..., None])     # small islands keep more of their detail
    weights = np.array(look["land"], np.float32)
    up = even_out(up, weights + (1 - weights) * alone, RAISED, pixel, look["typical"]) * look["exaggeration"] / pixel
    up = np.maximum(up, -20 * np.clip(2 * blur(solid, 19.2) - 1, 0, 1))         # evening out can sink a plain, but never its shore
    down = np.minimum(even_out(np.minimum(metres, 0), look["floor"], (1,) * len(SIZES), pixel, look["typical"]), 0) * look["sea"] / pixel
    inland = np.clip(2 * blur(land, 2.5) - 1, 0, 1) * land      # 0 on the shore, 1 a few pixels in
    return (solid * up + (1 - solid) * down + look["coast"] * land + inland**0.7).astype(np.float32)

# ---- Blender ----
def joins(length, tile):
    """Cut a length into equal pieces no longer than `tile`."""
    cuts = [int(v) for v in np.linspace(0, length, math.ceil(length / tile) + 1)]
    return list(zip(cuts, cuts[1:]))

def _nodes(tree, *names):
    tree.nodes.clear()
    return [tree.nodes.new(n) for n in names]

def build(ground, around, sun, threads):
    """One tile of ground under a sun and a sky, seen straight down, one unit to a pixel. The outer `around` pixels cast
    shadows into the picture but are not in it. Returns a switch that leaves only the "sun" or the "sky" shining."""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.render.threads_mode, scene.render.threads = "FIXED", threads
    scene.render.use_persistent_data = True                     # keeps the ground in memory between the sun and the sky
    image = scene.render.image_settings
    image.file_format, image.color_mode, image.color_depth = "OPEN_EXR", "RGB", "32"
    cycles = scene.cycles
    cycles.device, cycles.use_adaptive_sampling, cycles.use_auto_tile = "CPU", False, False
    cycles.pixel_filter_type, cycles.filter_width = "BOX", 1
    cycles.max_bounces = cycles.diffuse_bounces = 1             # one bounce, which lights the shaded sides of valleys

    h, w = ground.shape
    x, y = np.meshgrid(np.arange(w) + 0.5, h - np.arange(h) - 0.5)
    mesh = bpy.data.meshes.new("ground")
    mesh.vertices.add(w * h)
    mesh.vertices.foreach_set("co", np.stack([x, y, ground], -1).astype(np.float32).ravel())
    i = np.arange(w * h, dtype=np.int32).reshape(h, w)
    corners = np.stack([i[1:, :-1], i[1:, 1:], i[:-1, 1:], i[:-1, :-1]], -1).ravel()
    mesh.loops.add(len(corners))
    mesh.loops.foreach_set("vertex_index", corners)
    mesh.polygons.add(len(corners) // 4)
    mesh.polygons.foreach_set("loop_start", np.arange(0, len(corners), 4, dtype=np.int32))
    mesh.update(calc_edges=True)
    clay = bpy.data.materials.new("clay")
    matt, out = _nodes(clay.node_tree, "ShaderNodeBsdfDiffuse", "ShaderNodeOutputMaterial")
    matt.inputs["Color"].default_value = (ALBEDO, ALBEDO, ALBEDO, 1)
    clay.node_tree.links.new(matt.outputs[0], out.inputs[0])
    mesh.materials.append(clay)

    def place(name, data, at=(0, 0, 0), turned=(0, 0, 0)):
        thing = bpy.data.objects.new(name, data)
        thing.location, thing.rotation_euler = at, turned
        scene.collection.objects.link(thing)
        return thing
    place("ground", mesh)

    camera = bpy.data.cameras.new("camera")
    wide, high = w - 2 * around, h - 2 * around
    camera.type, camera.ortho_scale, camera.clip_end = "ORTHO", max(wide, high), 1e5
    scene.camera = place("camera", camera, (w / 2, h / 2, float(ground.max()) + 100))
    scene.render.resolution_x, scene.render.resolution_y = wide, high

    # Each light alone gives level open ground a brightness of exactly 1.
    lamp = bpy.data.lights.new("sun", "SUN")
    lamp.angle, lamp.energy = math.radians(sun["width"]), math.pi / ALBEDO / math.sin(math.radians(sun["height"]))
    lamp = place("sun", lamp, turned=(math.radians(90 - sun["height"]), 0, math.radians(180 - sun["azimuth"])))
    # The sky is brighter in the north and darker in the south by `lean`, which gives form to slopes the sun does not reach.
    world = scene.world = bpy.data.worlds.new("sky")
    way, dot, add, glow, out = _nodes(world.node_tree, "ShaderNodeTexCoord", "ShaderNodeVectorMath", "ShaderNodeMath",
                                      "ShaderNodeBackground", "ShaderNodeOutputWorld")
    dot.operation, add.operation = "DOT_PRODUCT", "ADD"
    dot.inputs[1].default_value, add.inputs[1].default_value = (0, sun["lean"], 0), 1
    for a, b in ((way.outputs["Generated"], dot.inputs[0]), (dot.outputs["Value"], add.inputs[0]),
                 (add.outputs[0], glow.inputs["Color"]), (glow.outputs[0], out.inputs[0])):
        world.node_tree.links.new(a, b)

    def only(which):
        lamp.hide_render = which != "sun"
        glow.inputs["Strength"].default_value = 1 / ALBEDO if which == "sky" else 0
    return only

def shoot(samples, denoise=True):
    """Render what is built and return its brightness, first row in the north."""
    import bpy
    scene = bpy.context.scene
    scene.cycles.samples, scene.cycles.use_denoising = samples, denoise
    with tempfile.TemporaryDirectory() as folder:
        scene.render.filepath = os.path.join(folder, "tile.exr")
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(scene.render.filepath)
        image.colorspace_settings.name = "Non-Color"
        w, h = image.size
        values = np.empty(w * h * image.channels, np.float32)
        image.pixels.foreach_get(values)
        bpy.data.images.remove(image)
    return values.reshape(h, w, -1)[::-1, :, 0].copy()

def light(ground, area, sun, samples, threads, tile, keep):
    """Sun and sky over `area` (top, left, bottom, right) of the ground, on a leading axis. Tiles overlap and are blended.
    Before blending, neighbours are compared where they overlap, which shows any seam that blending would hide."""
    top, left, bottom, right = area
    around = max(128, math.ceil(np.ptp(ground) / math.tan(math.radians(sun["height"]))))       # the longest shadow there can be
    edge, h, w = around + OVERLAP, bottom - top, right - left
    ground = np.pad(ground, edge, "edge")[top:bottom + 2 * edge, left:right + 2 * edge]
    settings = repr((sorted(sun.items()), samples, tile, area, around, OVERLAP, ALBEDO)).encode()
    keep = os.path.join(keep, "lit-" + hashlib.sha256(ground.tobytes() + settings).hexdigest()[:12])
    os.makedirs(keep, exist_ok=True)
    shape = h + 2 * OVERLAP, w + 2 * OVERLAP
    total, weight = np.zeros((2, *shape), np.float32), np.zeros(shape, np.float32)
    gaps, spots, started = [], [(r, c) for r in joins(h, tile) for c in joins(w, tile)], time.time()
    print(f"  {len(spots)} tiles, kept in {keep}", flush=True)
    for n, ((r0, r1), (c0, c1)) in enumerate(spots, 1):
        path = os.path.join(keep, f"{r0}_{c0}.npy")
        if not os.path.exists(path):
            only, both = build(ground[r0:r1 + 2 * edge, c0:c1 + 2 * edge], around, sun, threads), []
            for which in ("sun", "sky"):
                only(which)
                both.append(shoot(samples))
            np.save(path + ".part.npy", np.stack(both))
            os.replace(path + ".part.npy", path)
            print(f"  tile {n} of {len(spots)}, {time.time() - started:.0f} s", flush=True)
        both = np.load(path)
        # Fades in from the fourth pixel, because the denoiser spoils the outermost ones.
        ramp = [np.clip((np.minimum(np.arange(k), np.arange(k)[::-1]) - 3) / (2 * OVERLAP - 7), 0, 1) for k in both.shape[1:]]
        share = np.outer(*ramp).astype(np.float32)
        spot = slice(r0, r1 + 2 * OVERLAP), slice(c0, c1 + 2 * OVERLAP)
        for shared in (np.s_[4:2 * OVERLAP - 4, 4:-4], np.s_[4:-4, 4:2 * OVERLAP - 4]):         # the top side, the left side
            before = weight[spot][shared]
            if before.min() > 0: gaps.append((both - total[:, *spot] / np.maximum(weight[spot], 1e-9))[:, *shared].mean((1, 2)))
        total[:, *spot] += both * share
        weight[spot] += share
    if gaps: print(f"  before blending, neighbouring tiles differ by at most {LEVEL * np.abs(gaps).max():.2f} greys along a side", flush=True)
    inner = slice(OVERLAP, -OVERLAP), slice(OVERLAP, -OVERLAP)
    return total[:, *inner] / weight[inner]

def grey(both, fill):
    """Mix sun and sky and turn brightness into grey. Level ground stays at 1. The scale is nearly straight below it, but the
    darkest gorge stops short of black; above, it bends so that the brightest slopes come close to white and never reach it."""
    sun, sky = both
    v = np.maximum(((1 - fill) * sun + fill * sky) * np.minimum(sky, 1), 0)     # the last factor deepens hollows
    v = np.sqrt((v**2 + DARKEST**2) / (1 + DARKEST**2))
    level = LEVEL / 255
    return np.round(255 * np.where(v < 1, level * v, 1 - (1 - level) * np.exp(-level * (v - 1) / (1 - level)))).astype(np.uint8)

# ---- Files ----
def save(image, path):
    """The best quality that keeps the file within MOST_BYTES."""
    picture = Image.fromarray(image).convert("RGB")
    if not path.endswith(".webp"): return picture.save(path)
    good, bad, part = 0, 101, path + ".part"
    while bad - good > 1:
        quality = min((good + bad) // 2 if bad < 101 else 90 if not good else 100, 100)
        picture.save(part, "WEBP", quality=quality, method=6)
        size = os.path.getsize(part)
        print(f"  quality {quality}: {size / 1e6:.2f} MB", flush=True)
        if size <= MOST_BYTES:
            good = quality
            os.replace(part, path)
        else: bad = quality
    if os.path.exists(part): os.remove(part)
    if not good: raise ValueError(f"{path} will not fit in {MOST_BYTES} bytes")

def render(sheet, metres, land, a, out):
    os.nice(10)
    # Holds every thread of this process, the denoiser's as well, to as many processors as were asked for.
    if hasattr(os, "sched_setaffinity"): os.sched_setaffinity(0, sorted(os.sched_getaffinity(0))[:a.threads])
    started = time.time()
    look = dict(LOOK[sheet.name])
    look.update({key: value for key, value in (("exaggeration", a.exaggeration), ("sea", a.sea)) if value is not None})
    sun = {"azimuth": a.sun_azimuth, "height": a.sun_height, "width": a.sun_width, "lean": a.sky_lean}
    solid = np.clip(el._cover(*el._trace(sheet, el.land_rings(a.work)), sheet.width, sheet.height), 0, 1).astype(np.float32)
    window, area = (slice(None), slice(None)), (0, 0, sheet.height, sheet.width)
    if a.crop:
        lon, lat, km = (float(v) for v in a.crop.split(","))
        (col, row), half = sheet.pixel(lon, lat), km / 200 / sheet.scale
        area = [int(np.clip(v, 0, n)) for v, n in ((row - half, sheet.height), (col - half, sheet.width), (row + half, sheet.height), (col + half, sheet.width))]
        above, beside = max(area[0] - 400, 0), max(area[1] - 400, 0)        # wide enough for the largest forms to be right
        window = slice(above, area[2] + 400), slice(beside, area[3] + 400)
        area = area[0] - above, area[1] - beside, area[2] - above, area[3] - beside
    mask = land[window] / np.float32(255)
    ground = sculpt(np.array(metres[window]), mask, np.maximum(solid[window], mask), 1e5 * sheet.scale, look)
    print(f"{sheet.name}: ground shaped in {time.time() - started:.0f} s, {ground.min():.0f} to {ground.max():.0f} pixels high", flush=True)
    with tempfile.TemporaryDirectory() as passing:      # tiles of a crop are not worth keeping
        both = light(ground, area, sun, a.samples, a.threads, a.tile, passing if a.crop else a.work)
    save(grey(both, a.fill), out)
    print(f"{out}: {both.shape[2]} x {both.shape[1]}, {os.path.getsize(out) / 1e6:.2f} MB, {(time.time() - started) / 60:.0f} minutes", flush=True)

# ---- Checks ----
# Places that must show form: name, lon, lat, km across, and the least range of greys there (5th to 95th percentile, on land)
PLACES = {"caribbean": [("Cordillera Central, Hispaniola", -70.9, 19.0, 120, 90), ("Blue Mountains, Jamaica", -76.6, 18.05, 50, 90),
                        ("Dominica", -61.35, 15.42, 50, 90), ("St Vincent", -61.19, 13.25, 34, 90), ("Barbados", -59.55, 13.18, 40, 45),
                        ("Antigua", -61.79, 17.07, 30, 45)],
          "hemisphere": [("Andes near Cusco", -72.0, -13.5, 500, 90), ("Andes near Quito", -78.5, -0.5, 400, 90), ("Hispaniola", -71.0, 19.0, 400, 80),
                         ("Appalachians", -79.5, 38.3, 400, 50), ("Jamaica", -77.3, 18.1, 220, 60)]}

def check(sheet, metres, land, path, tile):
    """Test the finished file as the app will read it. Returns how many things are wrong."""
    wrong = []
    def say(ok, what, detail):
        print(f"  {'pass' if ok else 'FAIL'}  {what}: {detail}")
        if not ok: wrong.append(what)
    print(f"{sheet.name}: {path}")
    rgb, size = np.asarray(Image.open(path).convert("RGB")).astype(np.int16), os.path.getsize(path)
    shade, land = rgb[..., 1].astype(float), np.asarray(land)
    say(shade.shape == land.shape and shade.shape[1] >= el.SHEETS[sheet.name]["least_width"], "same pixels as land.webp", f"{shade.shape[1]} x {shade.shape[0]}")
    say(size <= MOST_BYTES, "file size", f"{size / 1e6:.2f} MB")
    say(np.ptp(rgb, 2).max() <= 1, "neutral grey", f"channels differ by {np.ptp(rgb, 2).max()} at most")

    flat = abs(metres - blur(np.array(metres), 8)) < 0.5
    for name, part in (("land", land == 255), ("sea", (land == 0) & (metres < 0))):
        level = np.median(shade[flat & part])
        say(abs(level - LEVEL) <= 2, f"level {name} is grey {LEVEL}", f"middle value {level:.0f} over {(flat & part).sum()} pixels")
    say(shade.min() >= 10 and shade.max() <= 245, "nothing burnt out or blocked up", f"darkest {shade.min():.0f}, lightest {shade.max():.0f}")

    # Which way does the ground face? Downhill to the north-west is towards the sun.
    south, east = np.gradient(blur(np.array(metres), 2.4))
    facing = {name: (a * south + b * east) for name, a, b in (("north-west", 1, 1), ("north-east", 1, -1))}
    solid = land == 255
    r = {name: np.corrcoef(np.arctan(f[solid] / 100), shade[solid])[0, 1] for name, f in facing.items()}
    say(r["north-west"] > 0.4 and r["north-west"] > 2 * abs(r["north-east"]), "light comes from the north-west", ", ".join(f"{k} slopes {v:+.2f}" for k, v in r.items()))
    spread = {name: shade[part].std() for name, part in (("land", solid), ("sea", land == 0))}
    say(spread["sea"] < 0.7 * spread["land"], "sea floor is gentler than the land", ", ".join(f"{k} {v:.1f}" for k, v in spread.items()))
    for name, lon, lat, km, least in PLACES[sheet.name]:
        (c, r), half = (int(v) for v in sheet.pixel(lon, lat)), round(km / 200 / sheet.scale)
        spot = slice(max(r - half, 0), r + half), slice(max(c - half, 0), c + half)
        low, high = np.percentile(shade[spot][land[spot] > 127], [5, 95])
        say(high - low >= least, f"{name} shows its form", f"greys {low:.0f} to {high:.0f}")

    # Move the coast about under the shading and see where they agree best. The shading has an edge on both sides of the
    # shore, a bright one and a dark one, so the middle of the agreement is what counts, not its peak.
    def edges(a): return np.hypot(a[1:-1, 2:] - a[1:-1, :-2], a[2:, 1:-1] - a[:-2, 1:-1])
    lit, shore, m = edges(shade), edges(land.astype(float)) > 127, 6
    rows, cols = np.nonzero(shore[m:-m, m:-m])
    match = np.array([[lit[rows + m + dy, cols + m + dx].mean() for dx in range(-m, m + 1)] for dy in range(-m, m + 1)])
    match = (match - match.min())**2
    dy, dx = (float((match.sum(1 - k) * np.arange(-m, m + 1)).sum() / match.sum()) for k in (0, 1))
    say(math.hypot(dx, dy) < 1, "coasts lie on Natural Earth's", f"off by {dx:+.2f} px east, {dy:+.2f} px south, over {len(rows)} shore pixels")

    # A seam would be a step running the whole side of a tile. Ground has steps too: a line as long as a tile's side, drawn
    # anywhere, has more than 1.5 greys in 1 case in 1,000. light() measures the finer matter, how well tiles agree.
    for name, a in (("above and below", shade), ("side by side", shade.T)):
        sides = [k for k, _ in joins(a.shape[1], tile)]
        step = np.abs(np.add.reduceat(np.diff(a, axis=0), sides, axis=1)) / np.diff(sides + [a.shape[1]])
        worst = max((step[k] - np.median(step[cut - 8:cut + 8], 0)).max() for cut, _ in joins(len(a), tile)[1:] for k in range(cut - 2, cut + 2))
        say(worst < 1.5, f"no seams between tiles {name}", f"sharpest step along the side of a tile {worst:.2f} greys more than the lines beside it")
    print(f"{len(wrong)} failed" if wrong else "all passed")
    return len(wrong)

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--sheet", choices=LOOK, required=True)
    p.add_argument("--work", default=el.WORK, help="folder where elevation.py left its arrays")
    p.add_argument("--out", help="file to write; the format follows its ending")
    p.add_argument("--exaggeration", type=float, help="times true height, on land")
    p.add_argument("--sea", type=float, help="the same for the sea floor")
    p.add_argument("--sun-azimuth", type=float, default=315, help="where the sun stands, in degrees clockwise from north")
    p.add_argument("--sun-height", type=float, default=32, help="degrees above the horizon")
    p.add_argument("--sun-width", type=float, default=6, help="degrees across; wider makes softer shadows")
    p.add_argument("--fill", type=float, default=0.4, help="share of the light that comes from the sky")
    p.add_argument("--sky-lean", type=float, default=0.7, help="how much brighter the sky is in the north, 0 to 1")
    p.add_argument("--samples", type=int, default=64, help="light paths per pixel, for each of sun and sky; 64, denoised, "
                   "differs from 1,024 by 1.5 greys in 255 (root mean square, over Hispaniola's mountains), 16 by 2.3")
    p.add_argument("--threads", type=int, default=3)
    p.add_argument("--tile", type=int, default=1024, help="largest side of a tile in pixels")
    p.add_argument("--crop", help="--crop=LON,LAT,KM lights only a square this wide around a place")
    p.add_argument("--check", action="store_true", help="only test the file that is there")
    a = p.parse_args()
    if a.crop and not a.out: p.error("--crop needs --out, so that it cannot replace the whole sheet")
    if not 0 < a.sun_height < 90: p.error("--sun-height must be between 0 and 90")
    sheet, out = el.Sheet(a.sheet), a.out or os.path.join(el.RELIEF, a.sheet, "shade.webp")
    metres, land = (np.load(os.path.join(a.work, f"{a.sheet}{end}.npy"), mmap_mode="r") for end in ("", "_land"))
    if not a.check:
        render(sheet, metres, land, a, out)
        if a.crop: return
    sys.exit(check(sheet, metres, land, out, a.tile))

if __name__ == "__main__":
    main()
