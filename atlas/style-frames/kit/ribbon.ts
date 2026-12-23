import { CatmullRomCurve3, Vector3 } from 'three';
import { project } from '../../src/model/projection.ts';
import type { Ribbon } from './stage.ts';
import type { Eye, LonLat } from './view.ts';

type Point = [x: number, y: number];
/** A ribbon as it lies on the screen now, in pixels. Both ways of drawing the map, the picking and the labels work from this. */
export interface Strip {
  /** The middle and the two edges at each step along it. */
  mid: Point[]; left: Point[]; right: Point[];
  /** Pixels run from the start, at the scale of the middle of the view, and half the width there. */
  along: number[]; half: number[];
  /** The arrowhead, one flat triangle. The strip stops at its base, where it is `neck` pixels to either side. */
  head: { tip: Point; left: Point; right: Point; base: Point; long: number; half: number; neck: number } | null;
}

/** Pixels from one step to the next. */
const STEP = 5;
/** How far a strip may run off the screen, in pixels, before it is measured only roughly, this many points at a time. */
const [BEYOND, BLOCK] = [60, 16];
/** The pattern of the two broken forms, the same in 3D and flat. */
export const HATCH = 7;
export const dashOf = (half: number) => Math.max(1.3, Math.min(4, half));
/** Pixels that the two lines round a picked ribbon reach outside it. */
export const RING = [2, 3.5] as const;

const blend = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const apart = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const towards = (a: Point, b: Point): Point => { const long = apart(a, b) || 1; return [(b[0] - a[0]) / long, (b[1] - a[1]) / long]; };

/** Curve a path through its points and cut it into even steps on the map. */
export function lay(path: LonLat[]): { points: Point[]; run: number[] } {
  if (path.length < 2) throw new Error('a ribbon needs two points or more');
  const curve = new CatmullRomCurve3(path.map((at) => new Vector3(...project(...at), 0)), false, 'centripetal');
  curve.arcLengthDivisions = path.length * 20;
  const points = curve.getSpacedPoints(Math.min(1500, Math.max(24, Math.ceil(curve.getLength() / 0.06))));
  const run = [0];
  for (let i = 1; i < points.length; i += 1) run.push(run[i - 1]! + points[i]!.distanceTo(points[i - 1]!));
  return { points: points.map((p) => [p.x, p.y]), run };
}

/** Lay a ribbon out for one view. Its width is measured across a direction smoothed over that width, and its height is smoothed too, so
 *  that hills and tight bends cannot tear or fold it. */
export function place({ points, run, width, unit, cap = 'round', progress = 1 }: Ribbon, eye: Eye, heightAt: (x: number, y: number) => number): Strip | null {
  const last = points.length - 1;
  const end = run[last]! * progress;
  if (end <= 0) return null;
  const onMap = unit === 'map';
  const half = Math.max(0.5, width * (onMap ? eye.scale : 1) / 2);

  // Steps along the map: fewer when it is small on the screen, more, along a curve, when it is large, and hardly any off the screen.
  const every = Math.max(1, Math.floor(STEP * last / (run[last]! * eye.scale)));
  const { w, h } = eye.frame;
  /** Whether any of the path between two of its points can be on the screen. */
  const near = (i: number, j: number) => {
    const [a, b] = [eye.toScreen(...points[i]!), eye.toScreen(...points[j]!)];
    const slack = BEYOND + (run[j]! - run[i]!) * Math.max(a.scale, b.scale) / 2;
    return Math.max(a.x, b.x) > -slack && Math.min(a.x, b.x) < w + slack && Math.max(a.y, b.y) > -slack && Math.min(a.y, b.y) < h + slack;
  };
  const ground: Point[] = [];
  const along: number[] = [];
  /** Heights added up, so that a mean over any stretch takes one step. */
  const heights = [0];
  for (let i = 0, next; i < last && run[i]! < end; i = next) {
    const here = near(i, Math.min(last, i + every * BLOCK));
    next = Math.min(last, i + (here ? every : every * BLOCK));
    const long = run[next]! - run[i]!;
    const parts = here ? Math.max(1, Math.round(long * eye.scale / STEP)) : 1;
    const until = Math.min(1, (end - run[i]!) / long);
    const [p, a, b, q] = [points[Math.max(0, i - every)]!, points[i]!, points[next]!, points[Math.min(last, next + every)]!];
    for (let k = i ? 1 : 0; k <= parts; k += 1) {
      const t = Math.min(k / parts, until);
      const curve = (axis: 0 | 1) => a[axis] + 0.5 * t * (b[axis] - p[axis] + t * (2 * p[axis] - 5 * a[axis] + 4 * b[axis] - q[axis] + t * (3 * (a[axis] - b[axis]) + q[axis] - p[axis])));
      const at: Point = parts > 1 ? [curve(0), curve(1)] : blend(a, b, t);
      ground.push(at);
      along.push((run[i]! + long * t) * eye.scale);
      heights.push(heights.at(-1)! + (here ? Math.max(0, heightAt(...at)) : 0));
      if (t >= until) break;
    }
  }
  if (ground.length < 2) return null;
  const about = Math.max(1, Math.round(half / STEP));
  const level = ground.map((_, i) => { const [from, to] = [Math.max(0, i - about - 1), Math.min(ground.length, i + about + 2)]; return (heights[to]! - heights[from]!) / (to - from); });

  // From here on everything lies in one plane: the map for a width in map units, the screen for a width in pixels.
  const unitOf = onMap ? eye.scale : 1;
  const seen = (p: Point, z: number): Point => { const { x, y } = eye.toScreen(p[0], p[1], z); return [x, y]; };
  const line = onMap ? ground : ground.map((p, i) => seen(p, level[i]!));
  const show = (p: Point, z: number) => (onMap ? seen(p, z) : p);
  const side = onMap ? -1 : 1; // up the map is down the screen's own count
  const beside = (p: Point, way: Point, v: number): Point => [p[0] - way[1] * v * side / unitOf, p[1] + way[0] * v * side / unitOf];

  let head: Strip['head'] = null;
  let final: Point | null = null;
  if (cap === 'arrow') {
    const tip = line.at(-1)!;
    const wide = Math.max(half * 2.2, 5);
    let i = line.length - 2;
    while (i > 0 && apart(line[i]!, tip) * unitOf < wide * 2) i -= 1;
    const [from, to] = [apart(line[i]!, tip), apart(line[i + 1]!, tip)];
    const t = Math.max(0, Math.min(1, (from - wide * 2 / unitOf) / (from - to || 1)));
    const base = blend(line[i]!, line[i + 1]!, t);
    final = towards(base, tip);
    const [long, z] = [Math.max(1e-3, apart(base, tip) * unitOf), level.at(-1)!];
    const broad = Math.min(wide, long / 2);
    head = { tip: show(tip, z), left: show(beside(base, final, -broad), z), right: show(beside(base, final, broad), z), base: show(base, z), long, half: broad, neck: Math.min(half, broad) };
    const run_ = along[i]! + (along[i + 1]! - along[i]!) * t;
    for (const list of [line, along, level] as unknown[][]) list.length = i + 1;
    // Let the ribbon swing round into the line of the head, however sharply the path turned there.
    line.forEach((p, k) => { const far = run_ - along[k]!; if (far < wide * 3) line[k] = blend(p, [base[0] - final![0] * far / unitOf, base[1] - final![1] * far / unitOf], (1 - far / wide / 3) ** 2); });
    line.push(base); along.push(run_); level.push(z);
  }
  const strip: Strip = { mid: [], left: [], right: [], along, half: [], head };
  let [l, r] = [null as Point | null, null as Point | null];
  line.forEach((p, i) => {
    const way = final && i === line.length - 1 ? final : towards(line[Math.max(0, i - about)]!, line[Math.min(line.length - 1, i + about)]!);
    // On the inside of a bend tighter than the ribbon is wide, an edge would run backwards. Hold it still until it can go on.
    const edge = (v: number, before: Point | null) => { const q = beside(p, way, v); return before && (q[0] - before[0]) * way[0] + (q[1] - before[1]) * way[1] < 0 ? before : q; };
    [l, r] = [edge(-half, l), edge(half, r)];
    const z = level[i]!;
    strip.mid.push(show(p, z)); strip.left.push(show(l, z)); strip.right.push(show(r, z));
    strip.half.push(onMap ? Math.max(0.5, half * eye.toScreen(p[0], p[1], z).scale / eye.scale) : half);
  });
  return strip;
}
