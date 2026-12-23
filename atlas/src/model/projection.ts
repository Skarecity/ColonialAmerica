/*
 * Equal Earth (Savric, Patterson and Jenny, 2018), turned to 60 degrees west. One map unit is 100 km, so the
 * Earth's radius is 63.71 units. That scale is exact for areas; lengths are stretched or squeezed by direction
 * and latitude, so a scale bar has to be worked out for the place it stands in.
 */
const RADIUS = 63.71;
const CENTRE = -60;
const M = Math.sqrt(3) / 2;
const [A1, A2, A3, A4] = [1.340264, -0.081106, 0.000893, 0.003796];
const RADIANS = Math.PI / 180;
/** The value of the curve's parameter at the poles. */
const POLE = Math.PI / 3;
/** Half the world in degrees, with room for rounding on the map's very edge. */
const HALF_TURN = 180 + 1e-9;

/** Height on the map for parameter `t`, on a globe of radius 1. */
function height(t: number): number {
  const t2 = t * t;
  const t6 = t2 * t2 * t2;
  return t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2));
}

/** How fast `height` grows with `t`. */
function slope(t: number): number {
  const t2 = t * t;
  const t6 = t2 * t2 * t2;
  return A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2);
}

/** The same longitude, brought between 180 W and 180 E. */
function wrap(degrees: number): number {
  return Math.abs(degrees) > HALF_TURN ? degrees - 360 * Math.round(degrees / 360) : degrees;
}

/** History rule: every homeland and colony is drawn at its true relative area, so none looks larger than it was. */
export function project(lon: number, lat: number): [number, number] {
  const east = wrap(lon - CENTRE) * RADIANS;
  const t = Math.asin(M * Math.sin(lat * RADIANS));
  return [RADIUS * east * Math.cos(t) / (M * slope(t)), RADIUS * height(t)];
}

/** History rule: a point off the map gives null, so a click on empty space never names a place. */
export function unproject(x: number, y: number): [number, number] | null {
  const target = y / RADIUS;
  if (!(Math.abs(target) <= height(POLE))) return null;
  let t = target / A1;
  for (let step = 0; step < 12; step += 1) t -= (height(t) - target) / slope(t);
  const east = (x / RADIUS) * M * slope(t) / Math.cos(t) / RADIANS;
  if (!(Math.abs(east) <= HALF_TURN)) return null;
  const sine = Math.max(-1, Math.min(1, Math.sin(t) / M));
  return [wrap(east + CENTRE), Math.asin(sine) / RADIANS];
}
