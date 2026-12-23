// Where the reader stands: turned and tilted about a point of the model, near or far. Plain sums, no drawing.
export type Point = [number, number, number];
export interface Box { min: Point; max: Point }
/** `yaw` 0 looks from the front, that is from +z. `tilt` 0 would look along the ground. Both in radians. */
export interface View { yaw: number; tilt: number; far: number; at: Point }
export interface Bounds { home: View; box: Box; near: number; far: number }

const DEGREE = Math.PI / 180;
export const TILTS = [10 * DEGREE, 80 * DEGREE] as const;
/** Where the camera of the picture stood, so that the picture passes into the model without a turn. */
export const HOME = { yaw: -30 * DEGREE, tilt: 33 * DEGREE };
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
const each = (make: (i: 0 | 1 | 2) => number): Point => [make(0), make(1), make(2)];
export const middle = ({ min, max }: Box): Point => each((i) => (min[i] + max[i]) / 2);

/** From the point looked at towards the eye, and the right and the top of the picture. */
export function axes(yaw: number, tilt: number): { back: Point; right: Point; up: Point } {
  const [sy, cy, st, ct] = [Math.sin(yaw), Math.cos(yaw), Math.sin(tilt), Math.cos(tilt)];
  return { back: [ct * sy, st, ct * cy], right: [cy, 0, -sy], up: [-st * sy, ct, -st * cy] };
}
export function eyeOf({ yaw, tilt, far, at }: View): Point {
  const { back } = axes(yaw, tilt);
  return each((i) => at[i] + back[i] * far);
}

/**
 * A view that holds the whole box and has as much room over it as under it.
 * `wide` and `high` are half the picture's width and height at a distance of 1.
 */
export function frame(box: Box, yaw: number, tilt: number, wide: number, high: number): View {
  const { back, right, up } = axes(yaw, tilt);
  let at = middle(box);
  let far = 0;
  // Near things look larger, so the middle of the box is not the middle of the picture: a few rounds bring the two together.
  for (let round = 0; round < 6; round += 1) {
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((corner) => {
      const from = each((i) => (corner >> i & 1 ? box.max[i] : box.min[i]) - at[i]);
      const along = (axis: Point) => from[0] * axis[0] + from[1] * axis[1] + from[2] * axis[2];
      return { x: along(right), y: along(up), z: along(back) };
    });
    far = Math.max(...corners.map(({ x, y, z }) => z + Math.max(Math.abs(x) / wide, Math.abs(y) / high)));
    const heights = corners.map(({ y, z }) => y / (far - z));
    const off = (Math.max(...heights) + Math.min(...heights)) / 2 * far;
    if (round < 5) at = each((i) => at[i] - (i === 1 ? 0 : back[i] / Math.cos(tilt)) * off / Math.sin(tilt));
  }
  return { yaw, tilt, far, at };
}

export function boundsOf(box: Box, wide: number, high: number): Bounds {
  const whole = frame(box, HOME.yaw, HOME.tilt, wide, high);
  const home = { ...whole, far: whole.far * 1.02 };
  const corners = [1, 3, 5, 7].map((eighth) => frame(box, eighth * Math.PI / 4, HOME.tilt, wide, high).far);
  return { home, box, near: home.far * 0.045, far: Math.max(home.far, ...corners) * 1.05 };
}

/** The nearest view that is allowed. */
export const keep = (view: View, { box, near, far }: Bounds): View => ({
  yaw: view.yaw,
  tilt: clamp(view.tilt, ...TILTS),
  far: clamp(view.far, near, far),
  at: each((i) => clamp(view.at[i], box.min[i], box.max[i])),
});

/** Closer (a factor under 1) goes towards `to`; further away leads back to the middle of the model. */
export function nearer(view: View, factor: number, bounds: Bounds, to: Point | null = null): View {
  const far = clamp(view.far * factor, bounds.near, bounds.far);
  const ratio = far / view.far;
  const { home } = bounds;
  if (ratio < 1) return keep({ ...view, far, at: to ? each((i) => to[i] + (view.at[i] - to[i]) * ratio) : view.at }, bounds);
  const left = home.far > view.far ? clamp((home.far - far) / (home.far - view.far), 0, 1) : 0;
  return keep({ ...view, far, at: each((i) => home.at[i] + (view.at[i] - home.at[i]) * left) }, bounds);
}

/** The first view again, by the shorter way round. */
export const homeFrom = (view: View, { home }: Bounds): View =>
  ({ ...home, yaw: home.yaw + Math.round((view.yaw - home.yaw) / (2 * Math.PI)) * 2 * Math.PI });

/** One step of the way from `now` to `goal`; the goal itself once the rest is too small to see. */
export function step(now: View, goal: View, part: number): View {
  const to = (a: number, b: number) => a + (b - a) * part;
  const next: View = { yaw: to(now.yaw, goal.yaw), tilt: to(now.tilt, goal.tilt), far: to(now.far, goal.far), at: each((i) => to(now.at[i], goal.at[i])) };
  const small = goal.far * 2e-4;
  const there = Math.abs(next.yaw - goal.yaw) < 2e-4 && Math.abs(next.tilt - goal.tilt) < 2e-4 && Math.abs(next.far - goal.far) < small
    && next.at.every((x, i) => Math.abs(x - goal.at[i]!) < small);
  return there ? goal : next;
}
