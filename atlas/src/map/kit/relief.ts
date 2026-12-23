import { DataUtils } from 'three';
import meta from '../../../public/relief/caribbean/meta.json';
import nearLand from '../../../public/relief/caribbean/land.webp';
import nearShade from '../../../public/relief/caribbean/shade.webp';
import bounds from './relief/bounds.json';
import nearGround from './relief/near-ground.webp';
import wideGround from './relief/wide-ground.webp';
import wideLand from './relief/wide-land.webp';
import wideShade from './relief/wide-shade.webp';
import type { Box } from './view.ts';

/** Height on the map, in map units, for a height in metres and a distance to the shore in map units (minus at sea). */
export type HeightOf = (metres: number, coast: number) => number;

/** About twelve times true height for hills, less for high ranges, so that Barbados stands up beside the Andes. The sea floor is
 *  stretched far less, and land stands a little clear of the water. */
export const standardHeight: HeightOf = (metres, coast) => coast <= 0
  ? Math.min(metres, 0) * 3e-5
  : 0.12 * ((1 + Math.max(metres, 0) / 1000) ** 0.6 - 1) / 0.6 + 0.012 * Math.min(1, coast / 0.03);

/** One sheet of relief. `data` holds, for each point, metres, distance to the shore, height on the map and share of land, as half floats. */
export interface Sheet { box: Box; width: number; height: number; data: Uint16Array; land: ImageBitmap; shade: ImageBitmap }

/** `wide` runs from the Pacific to the open Atlantic and opens the map; `near` is the full Caribbean sheet, faded in after it. */
const FILES = {
  wide: { box: bounds.wide as Box, ground: wideGround, land: wideLand, shade: wideShade },
  near: { box: meta.bounds as Box, ground: nearGround, land: nearLand, shade: nearShade },
};
export const WIDE = FILES.wide.box;
export const NEAR = FILES.near.box;
/** Width of the band inside the near sheet's edge where the wide one takes over. */
export const FADE = bounds.fade;

async function picture(address: string, most: number): Promise<ImageBitmap> {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = address;
  await image.decode();
  const plain: ImageBitmapOptions = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
  if (image.naturalWidth > most) Object.assign(plain, { resizeWidth: most, resizeQuality: 'high' });
  return createImageBitmap(image, plain);
}

/** Load a sheet. `most` is the widest picture the graphics card takes. */
export async function loadSheet(name: keyof typeof FILES, heightOf: HeightOf, most = 8192): Promise<Sheet> {
  const file = FILES[name];
  const ground = await picture(file.ground, most);
  const { width, height } = ground;
  const land = await picture(file.land, most);
  const [pen, landPen] = [ground, land].map((image) => {
    const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })!;
    context.drawImage(image, 0, 0, width, height);
    return context;
  }) as [CanvasRenderingContext2D, CanvasRenderingContext2D];
  ground.close();
  const data = new Uint16Array(width * height * 4);
  const half = DataUtils.toHalfFloat;
  for (let row = 0; row < height; row += 128) {
    const rows = Math.min(128, height - row);
    const [pixels, dryness] = [pen, landPen].map((context) => context.getImageData(0, row, width, rows).data) as [Uint8ClampedArray, Uint8ClampedArray];
    for (let i = 0, o = row * width * 4; i < pixels.length; i += 4, o += 4) {
      const metres = pixels[i]! * 256 + pixels[i + 1]! - 11000;
      const root = (pixels[i + 2]! - 128) / 127;
      const coast = root * Math.abs(root);
      data[o] = half(metres);
      data[o + 1] = half(coast);
      data[o + 2] = half(heightOf(metres, coast));
      data[o + 3] = half(dryness[i]! / 255);
    }
    // Leave room for the page to answer the reader between strips.
    if (row % 512 === 0) await new Promise((resolve) => setTimeout(resolve));
  }
  pen.canvas.width = landPen.canvas.width = 0;
  return { box: file.box, width, height, data, land, shade: await picture(file.shade, most) };
}

/** Read one value of a sheet between its points, as the graphics card does. channel: 0 metres, 1 shore, 2 height on the map, 3 share of land. */
export function read(sheet: Sheet, x: number, y: number, channel: 0 | 1 | 2 | 3): number {
  const { box, width, height, data } = sheet;
  const u = Math.max(0, Math.min(width - 1.001, (x - box[0]) / (box[2] - box[0]) * width - 0.5));
  const v = Math.max(0, Math.min(height - 1.001, (box[3] - y) / (box[3] - box[1]) * height - 0.5));
  const i = Math.floor(u);
  const j = Math.floor(v);
  const at = (j * width + i) * 4 + channel;
  const value = (step: number) => DataUtils.fromHalfFloat(data[at + step]!);
  const [north, south] = [value(0) + (value(4) - value(0)) * (u - i), value(width * 4) + (value(width * 4 + 4) - value(width * 4)) * (u - i)];
  return north + (south - north) * (v - j);
}

/** How far the near sheet has taken over at a point, 0 to 1. */
export function nearness(x: number, y: number): number {
  const inset = Math.min(x - NEAR[0], NEAR[2] - x, y - NEAR[1], NEAR[3] - y) / FADE;
  const t = Math.max(0, Math.min(1, inset));
  return t * t * (3 - 2 * t);
}

/** Land or sea, for the pointer. The distance to the shore is too coarse to know the smallest islands. */
export const isLand = (wide: Sheet | undefined, near: Sheet | undefined, x: number, y: number): boolean => {
  const sheet = near && nearness(x, y) > 0.5 ? near : wide;
  return sheet !== undefined && read(sheet, x, y, 3) > 0.35;
};
