import { project } from '../../model/projection.ts';

/** Where the map is looked at from. x and y are map units (1 = 100 km), `width` is how many of them cross the open part of the
 *  screen, `tilt` is degrees from straight down, `bearing` is the compass direction that points up the screen. */
export interface View { x: number; y: number; width: number; tilt: number; bearing: number }
/** Screen edges covered by the page's own panels, in pixels. The map centres itself in what is left. */
export interface Padding { top?: number; right?: number; bottom?: number; left?: number }
export interface Frame { w: number; h: number; pad: Required<Padding>; /** Pixels at the top that always lie under a panel: the relief need not reach there. */ roof?: number }
export type Box = [west: number, south: number, east: number, north: number];
export type LonLat = [lon: number, lat: number];
type Vector = [number, number, number];

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
/** The lens: focal length over screen height. 2 is a long lens, 28 degrees high, which makes the relief look like a model. */
const LENS = 2;

/** A camera for one view of one screen. The 3D map, the flat map, the labels and the picking all measure with this. */
export class Eye {
  readonly view: View;
  readonly frame: Frame;
  readonly focal: number;
  readonly cx: number;
  readonly cy: number;
  /** Pixels in one map unit at the middle of the view. */
  readonly scale: number;
  readonly distance: number;
  readonly right: Vector;
  readonly up: Vector;
  readonly ahead: Vector;
  readonly at: Vector;

  constructor(view: View, frame: Frame) {
    this.view = view;
    this.frame = frame;
    const { w, h, pad } = frame;
    const [t, b] = [view.tilt * Math.PI / 180, view.bearing * Math.PI / 180];
    const [st, ct, sb, cb] = [Math.sin(t), Math.cos(t), Math.sin(b), Math.cos(b)];
    this.focal = LENS * h;
    this.cx = (pad.left + w - pad.right) / 2;
    this.cy = (pad.top + h - pad.bottom) / 2;
    this.scale = Math.max(1, w - pad.left - pad.right) / view.width;
    this.distance = this.focal / this.scale;
    this.right = [cb, -sb, 0];
    this.up = [sb * ct, cb * ct, st];
    this.ahead = [sb * st, cb * st, -ct];
    this.at = [view.x - this.ahead[0] * this.distance, view.y - this.ahead[1] * this.distance, ct * this.distance];
  }

  /** Map position and height to screen pixels. `scale` is pixels per map unit there; `front` is false behind the camera. */
  toScreen(x: number, y: number, z = 0) {
    const d: Vector = [x - this.at[0], y - this.at[1], z - this.at[2]];
    const depth = dot(d, this.ahead);
    const scale = this.focal / Math.max(depth, 1e-6);
    return { x: this.cx + dot(d, this.right) * scale, y: this.cy - dot(d, this.up) * scale, scale, front: depth > 0 };
  }

  /** The map position under a pixel, on level ground at height z; null above the horizon. */
  toGround(px: number, py: number, z = 0): [number, number] | null {
    const [u, v] = [(px - this.cx) / this.focal, (this.cy - py) / this.focal];
    const ray = [0, 1, 2].map((i) => this.ahead[i]! + this.right[i]! * u + this.up[i]! * v) as Vector;
    if (ray[2] > -1e-4) return null;
    const far = (z - this.at[2]) / ray[2];
    return [this.at[0] + ray[0] * far, this.at[1] + ray[1] * far];
  }
}

/** The closest view that holds every one of these places inside the open part of the screen. */
export function fit(places: LonLat[], frame: Frame, tilt: number, bearing = 0, margin = 0.05): View {
  const points = places.map(([lon, lat]) => project(lon, lat));
  const middle = (axis: 0 | 1) => (Math.min(...points.map((p) => p[axis])) + Math.max(...points.map((p) => p[axis]))) / 2;
  const view: View = { x: middle(0), y: middle(1), width: 10, tilt, bearing };
  const { w, h, pad } = frame;
  const open = [(w - pad.left - pad.right) * (1 - 2 * margin), (h - pad.top - pad.bottom) * (1 - 2 * margin)] as const;
  for (let step = 0; step < 24; step += 1) {
    const eye = new Eye(view, frame);
    const seen = points.map(([x, y]) => eye.toScreen(x, y));
    const [x0, x1] = [Math.min(...seen.map((s) => s.x)), Math.max(...seen.map((s) => s.x))];
    const [y0, y1] = [Math.min(...seen.map((s) => s.y)), Math.max(...seen.map((s) => s.y))];
    const centre = eye.toGround((x0 + x1) / 2, (y0 + y1) / 2);
    if (centre) [view.x, view.y] = centre;
    view.width = clamp(view.width * Math.max((x1 - x0) / open[0], (y1 - y0) / open[1]), 0.5, 200);
  }
  return view;
}

export interface Limits { width: [number, number]; tilt: [number, number]; bearing: [number, number]; centre: Box }

/** Keep a view inside its limits, and the edge of the relief off the screen. */
export function keep(view: View, frame: Frame, limits: Limits, sheet: Box): void {
  view.tilt = clamp(view.tilt, ...limits.tilt);
  view.bearing = clamp(view.bearing, ...limits.bearing);
  view.width = clamp(view.width, ...limits.width);
  view.x = clamp(view.x, limits.centre[0], limits.centre[2]);
  view.y = clamp(view.y, limits.centre[1], limits.centre[3]);
  for (let step = 0; step < 40; step += 1) {
    const eye = new Eye(view, frame);
    const { w, h, roof = 0 } = frame, corners = [[0, roof], [w, roof], [0, h], [w, h]].map(([x, y]) => eye.toGround(x!, y!) ?? [1e3, 1e3]);
    const over = (axis: 0 | 1) => [sheet[axis] - Math.min(...corners.map((c) => c[axis]!)), Math.max(...corners.map((c) => c[axis]!)) - sheet[axis + 2]!] as const;
    const [[west, east], [south, north]] = [over(0), over(1)];
    if (Math.max(west, east, south, north) <= 0) return;
    if (west + east > 0 || south + north > 0) view.width *= 0.96;
    else {
      view.x += Math.max(west, 0) - Math.max(east, 0);
      view.y += Math.max(south, 0) - Math.max(north, 0);
    }
  }
}
