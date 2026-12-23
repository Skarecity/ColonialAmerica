#!/usr/bin/env python3
"""Cut the light copies of the relief that the map kit opens with.

    python atlas/style-frames/kit/make_relief.py        about a minute; needs numpy, scipy and Pillow

Two sheets go to kit/relief/. `wide` runs from the Pacific to the open Atlantic, so that no edge shows round the Caribbean;
it is the hemisphere sheet, faded into the Caribbean one, and is all the first view needs. `near` is the Caribbean at the full
size of height.png; the kit loads it afterwards, with shade.webp and land.webp as they stand in atlas/public/relief/caribbean/.

<sheet>-ground.webp holds two things: R*256+G is metres above -11000, as in height.png but rounded where nobody could see
it, and B is the distance to the nearest shore, d = ((B - 128) / 127)^2 map units, minus at sea, at most 1 (100 km).
"""
import json, os
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt as distance

Image.MAX_IMAGE_PIXELS = None
HERE = os.path.dirname(os.path.abspath(__file__))
RELIEF, OUT = os.path.join(HERE, "../../public/relief"), os.path.join(HERE, "relief")
WIDE = (-52, -16, 32, 60)       # map units
FADE = 3                        # width of the band where the hemisphere sheet gives way to the Caribbean one

def sheet(name):
    folder = os.path.join(RELIEF, name)
    rgb = np.asarray(Image.open(f"{folder}/height.png").convert("RGB")).astype(np.float32)
    grey = [Image.open(f"{folder}/{part}.webp").convert("L") for part in ("land", "shade")]
    return json.load(open(f"{folder}/meta.json"))["bounds"], [Image.fromarray(rgb[..., 0] * 256 + rgb[..., 1] - 11000)] + \
        [Image.fromarray(np.asarray(g).astype(np.float32)) for g in grey]

def cut(image, bounds, box, size):
    """The part of a sheet inside `box`, resampled; pixels average the ground they cover."""
    across, down = image.width / (bounds[2] - bounds[0]), image.height / (bounds[3] - bounds[1])
    window = ((box[0] - bounds[0]) * across, (bounds[3] - box[3]) * down, (box[2] - bounds[0]) * across, (bounds[3] - box[1]) * down)
    return np.asarray(image.resize(size, Image.Resampling.BOX if image.width > size[0] * 1.5 else Image.Resampling.BICUBIC, box=window))

def shore(land, unit):
    solid = land > 127
    return np.where(solid, distance(solid) - 0.5, 0.5 - distance(~solid)) * unit

def ground(name, metres, coast, coarse):
    step = coarse * np.select([metres < -200, metres < 0, metres < 200, metres < 1000], [16, 2, 1, 2], 4)
    packed = (np.round(metres / step) * step + 11000).astype(np.int64)
    away = np.round(128 + 127 * np.sign(coast) * np.sqrt(np.minimum(np.abs(coast), 1)))
    save(f"{name}-ground", np.stack([packed >> 8, packed & 255, away], -1), lossless=True, quality=100, method=6)

def save(name, pixels, **how):
    Image.fromarray(pixels.astype(np.uint8)).save(f"{OUT}/{name}.webp", **how)
    print(name, pixels.shape, f"{os.path.getsize(f'{OUT}/{name}.webp') / 1e3:.0f} kB")

def main():
    os.makedirs(OUT, exist_ok=True)
    far, far_parts = sheet("hemisphere")
    near, near_parts = sheet("caribbean")
    w, h = near_parts[0].size
    shares = shore(np.asarray(near_parts[1]), (near[2] - near[0]) / near_parts[1].width)
    coast = np.asarray(Image.fromarray(shares.astype(np.float32)).resize((w, h), Image.Resampling.BOX))
    ground("near", np.asarray(near_parts[0]), coast, 1)

    def wide(part, width):
        size = (width, round(width * (WIDE[3] - WIDE[1]) / (WIDE[2] - WIDE[0])))
        unit = (WIDE[2] - WIDE[0]) / width
        out = cut(far_parts[part], far, WIDE, size).copy()
        i0, i1 = np.ceil((near[0] - WIDE[0]) / unit), np.floor((near[2] - WIDE[0]) / unit)
        j0, j1 = np.ceil((WIDE[3] - near[3]) / unit), np.floor((WIDE[3] - near[1]) / unit)
        i0, i1, j0, j1 = (int(v) for v in (i0, i1, j0, j1))
        box = (WIDE[0] + i0 * unit, WIDE[3] - j1 * unit, WIDE[0] + i1 * unit, WIDE[3] - j0 * unit)
        inner = cut(near_parts[part], near, box, (i1 - i0, j1 - j0))
        x, y = np.arange(i1 - i0) + 0.5, np.arange(j1 - j0) + 0.5
        edge = np.minimum(np.minimum(x, x[::-1])[None], np.minimum(y, y[::-1])[:, None]) * unit / FADE
        edge = np.clip(edge, 0, 1)
        out[j0:j1, i0:i1] += (inner - out[j0:j1, i0:i1]) * edge * edge * (3 - 2 * edge)
        return out, unit

    land, unit = wide(1, 3072)
    save("wide-land", np.round(np.clip(land, 0, 255)), quality=70, method=6)
    shade, _ = wide(2, 3072)
    save("wide-shade", np.round(np.clip(shade, 0, 255)), quality=62, method=6)
    metres, _ = wide(0, 1536)
    away = shore(land, unit).astype(np.float32)
    ground("wide", metres, np.asarray(Image.fromarray(away).resize(metres.shape[::-1], Image.Resampling.BOX)), 4)
    json.dump({"wide": WIDE, "near": near, "fade": FADE}, open(f"{OUT}/bounds.json", "w"))

if __name__ == "__main__": main()
