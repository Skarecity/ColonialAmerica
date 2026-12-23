import type { AreaData, LonLat, View } from '../kit/map.ts';
import { lay } from '../kit/ribbon.ts';
import { Eye, type Frame } from '../kit/view.ts';
import { project } from '../../model/projection.ts';
import { el, svg } from './dom.ts';

/**
 * What stands on the map: blocks of people, names, signs and dates. They are set out in pixels, not in degrees, so a block keeps the same
 * small distance from its shore however close the reader comes. Whenever the map comes to rest, everything looks again for the nearest free
 * spot: off the land, off every route, off each other and inside the open part of the window. A block that has to stand further off is
 * tied to its shore by a thin line.
 */
export interface Item {
  id: string;
  /** Its true place, where `dot` stands. */
  at: LonLat;
  /** Points of its shore, best first, each with the way its block likes to stand from there, in degrees clockwise from up the screen, and what
   *  it costs besides to stand above the point while the reader is far off. */
  shores?: [lon: number, lat: number, way: number, above?: number][];
  dot?: HTMLElement; plate?: HTMLElement; name?: HTMLElement;
  /** The dot stands in for a block that found no room. */
  spare?: boolean;
  /** Lower numbers choose first. */
  rank: number;
  /** The way the name likes to stand from its block or dot. */
  side?: number;
  /** The name shows once the view is at most this many map units wide. */
  within?: number;
  /** A name that may be tied to its dot, and stand further off, rather than be left out. */
  must?: boolean;
  /** It is written on a line, and may cover it. */
  over?: boolean;
  /** Its name may stand farther off, rather than not at all. */
  sure?: boolean;
  /** A town: its name stands close by, since other towns are near. */
  town?: boolean;
  /** Where a sign or a date may lie: its middle, best first. It has neither dot nor tie. */
  spots?: LonLat[];
  /** The place whose ground is its own, where that is not the place itself. */
  ground?: string;
  /** An island, and the place it is counted with: a block beside an island that has none of its own would be read as that island's. */
  island?: boolean; partner?: string;
  /** The other land on the same island: their blocks never change sides. */
  beside?: string;
  /** Keep off the land as well as can be. */
  wary?: boolean;
  /** A sign or a sea's name: nothing to choose. */
  mute?: boolean;
}
/** A route as the pins must respect it: `file` is how many pixels of it, back from its end, are cut with strokes. */
export interface Way { path: LonLat[]; half: number; file?: number }
export interface Open { left: number; top: number; right: number; bottom: number }

type Rect = [x0: number, y0: number, x1: number, y1: number];
type Point = [x: number, y: number];
/** A block standing `far` pixels from a shore point: how far off its middle is, the box it takes, what it costs, and its tie. */
interface Seat { moor: number; way: number; far: number; off: Point; rect: Rect; cost: number; tie: [Point, Point] | null }
interface Spot { middle: Point; base: number; start: Point | undefined; cost: number }
interface Pin extends Item {
  /** On the map. The last of `points`, where there are shores, is the place itself, for a view with no shore in it. */
  points: Point[]; shored: number; true: Point; high: number; middles: Point[];
  /** Which point it is moored to now, and how far off, in pixels, the middles of its block and its name are. */
  moor: number; block: Point | null; tag: Point | null;
  /** What it has chosen while a place is being found for everything, and where it stood when the last search ended. */
  seat: Seat | null; spot: Spot | null; held: { moor: number; off: Point } | null;
  /** The same as they are shown while they glide to a new spot. */
  from: [Point | null, Point | null]; shown: [Point | null, Point | null];
  /** Where its dot stands during a search, if it shows one. */
  mark: Rect | null;
  size: { dot: Point; plate: Point; name: Point };
  rects: { dot: Rect | null; plate: Rect | null; name: Rect | null };
}

const CELL = 4;
const AIR = 3;
const FAR = [3, 9, 17, 25, 34, 43, 52, 62, 74, 90, 110, 138, 172];
const WAYS = Array.from({ length: 16 }, (_, i) => i * 22.5);
const clash = (a: Rect, b: Rect, air = AIR) => a[0] < b[2] + air && b[0] < a[2] + air && a[1] < b[3] + air && b[1] < a[3] + air;
const boxAt = ([x, y]: Point, [w, h]: Point): Rect => [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
/** The clear space between two boxes, in pixels: 0 where they touch. */
const apart = (a: Rect, b: Rect) => Math.hypot(Math.max(a[0] - b[2], b[0] - a[2], 0), Math.max(a[1] - b[3], b[1] - a[3], 0));
/** From this many map units across, every place has its name. */
const NEAR = 14.5;
/** The price of lying on another thing: more than any other. */
const NEVER = 20000;
/** How many of the best spots for a block are tried for their name. */
const MANY = 60;
/** How many more tries a view is given in which something found no room. */
const DEEP = 300;
/** Another place's name keeps this far from a block, and a block this far from an island that has none, or it would be read as that one's. */
const [OTHERS, BARE, SMALL] = [14, 24, 520];
const away = ([x, y]: Point, r: Rect) => Math.hypot(x - (r[0] + r[2]) / 2, y - (r[1] + r[3]) / 2);
const turn = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const heading = (way: number): Point => [Math.sin(way * Math.PI / 180), -Math.cos(way * Math.PI / 180)];
/** How far the middle of a box must be from a point for the box to clear it by `gap`, in this direction. */
const reach = ([u, v]: Point, [w, h]: Point, gap: number) => Math.min(Math.abs(u) > 1e-6 ? w / 2 / Math.abs(u) : 1e9, Math.abs(v) > 1e-6 ? h / 2 / Math.abs(v) : 1e9) + gap;

/** Whether two stretches of line cross. */
const meet = (a: Point, b: Point, c: Point, d: Point) => {
  const side = (p: Point, q: Point, r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
};

/** Sums over a coarse picture of the screen, so that "how much of this box lies on a route" takes four look-ups. */
class Sums {
  readonly across: number; readonly down: number; readonly cells: Float32Array; private sums: Float64Array;
  constructor(w: number, h: number) { this.across = Math.ceil(w / CELL) + 1; this.down = Math.ceil(h / CELL) + 1; this.cells = new Float32Array(this.across * this.down); this.sums = new Float64Array((this.across + 1) * (this.down + 1)); }
  stamp(x: number, y: number, half: number) {
    for (let j = Math.max(0, Math.floor((y - half) / CELL)); j <= Math.min(this.down - 1, (y + half) / CELL); j += 1)
      for (let i = Math.max(0, Math.floor((x - half) / CELL)); i <= Math.min(this.across - 1, (x + half) / CELL); i += 1) this.cells[j * this.across + i] = 1;
  }
  add() {
    const side = this.across + 1;
    for (let j = 0; j < this.down; j += 1) for (let i = 0, row = 0; i < this.across; i += 1) { row += this.cells[j * this.across + i]!; this.sums[(j + 1) * side + i + 1] = this.sums[j * side + i + 1]! + row; }
  }
  /** Square pixels of a box that are taken. */
  under(r: Rect): number {
    const side = this.across + 1, { sums } = this;
    const i0 = Math.max(0, Math.min(this.across, Math.floor(r[0] / CELL))), i1 = Math.max(0, Math.min(this.across, Math.floor((r[2] + CELL) / CELL)));
    const j0 = side * Math.max(0, Math.min(this.down, Math.floor(r[1] / CELL))), j1 = side * Math.max(0, Math.min(this.down, Math.floor((r[3] + CELL) / CELL)));
    return (sums[j1 + i1]! - sums[j0 + i1]! - sums[j1 + i0]! + sums[j0 + i0]!) * CELL * CELL;
  }
  at(x: number, y: number): number { return this.cells[Math.floor(y / CELL) * this.across + Math.floor(x / CELL)] ?? 0; }
}

const lays = new WeakMap<LonLat[], ReturnType<typeof lay>>();
/** The curve through a way, worked out once for each. */
const laid = (path: LonLat[]) => { let line = lays.get(path); if (!line) lays.set(path, line = lay(path)); return line; };

/** `lift` is how high the ground stands at a place, in map units; `longest` how long a tie may be, in pixels. */
export function pinsOver(stage: HTMLElement, areas: AreaData, calm: () => boolean, lift: (at: LonLat) => number, longest: () => number) {
  const ties = svg('svg', { class: 'tbl-ties' });
  const element = el('div', { class: 'tbl-pins', 'aria-hidden': 'true' }, ties);
  stage.append(element);
  const pins = new Map<string, Pin>();
  let ways: (Way & { points: Point[]; run: number[] })[] = [], drawn = '';
  let [eye, settled] = [null as Eye | null, null as View | null];
  let [open, blocked] = [{ left: 0, top: 0, right: 0, bottom: 0 } as Open, [] as Rect[]];
  let [pointed, chosen] = [null as string | null, null as string | null];
  let [resting, seeking, gliding, began, last, stale] = [0, 0, 0, 0, 0, true];
  /** What was found for the last views, so that going back to one brings the same picture. */
  const memory = new Map<string, { kept: { seat: Seat | null; spot: Spot | null }[]; done: boolean }>();
  /** A new set of things has been laid out: they stand where they belong at once. */
  let fresh = true;
  const grounds = [...new Set(areas.features.map(({ properties }) => properties.place))];
  /** The claims first, so that who held a ground lies over who only claimed it. */
  const shapes = areas.features.map(({ geometry, properties: { place, level } }) => ({
    ground: grounds.indexOf(place) + 1, claimed: level === 'claimed',
    rings: (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map((rings) => rings[0]!.map(([lon, lat]) => project(lon!, lat!) as Point)),
  })).sort((a, b) => Number(b.claimed) - Number(a.claimed));
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;

  const parts = ['dot', 'plate', 'name'] as const;
  function drop(id: string) { const pin = pins.get(id); if (pin) for (const part of parts) pin[part]?.remove(); pins.delete(id); }
  function set(items: Item[]) {
    const before = new Map(pins);
    for (const id of [...pins.keys()]) drop(id);
    for (const item of items) {
      const was = before.get(item.id);
      const points = (item.shores ?? []).map(([lon, lat]) => project(lon, lat) as Point);
      const pin: Pin = { ...item, points: [...points, project(...item.at) as Point], shored: points.length, true: project(...item.at) as Point, high: lift(item.at), middles: (item.spots ?? []).map((at) => project(...at) as Point), moor: was?.moor ?? 0, block: was?.block ?? null, tag: null, seat: null, spot: null, held: was?.held ?? null, from: [null, null], shown: was?.shown ?? [null, null], mark: null, size: { dot: [0, 0], plate: [0, 0], name: [0, 0] }, rects: { dot: null, plate: null, name: null } };
      if (pin.moor >= pin.points.length) pin.moor = 0;
      for (const part of parts) if (pin[part]) { pin[part]!.classList.add('tbl-pin'); pin[part]!.dataset.id = item.id; element.append(pin[part]!); }
      pins.set(item.id, pin);
    }
    // The new elements stand where the old ones stood from the first picture on, not in the corner until they have been solved.
    for (const pin of pins.values()) for (const part of parts) pin.size[part] = [pin[part]?.offsetWidth ?? 0, pin[part]?.offsetHeight ?? 0];
    place();
    light();
    stale = fresh = true;
    settle();
  }

  const seen = ([x, y]: Point, z = 0) => { const s = eye!.toScreen(x, y, z); return [s.x, s.y] as Point; };
  const inside = (r: Rect, edge = 4) => r[0] >= open.left + edge && r[1] >= open.top + edge && r[2] <= open.right - edge && r[3] <= open.bottom - edge;

  /** Find a place for everything. While the reader is still moving, `rounds` is 0 and the first good place will do. */
  function solve(rounds = 2) {
    if (!eye || !element.isConnected) return;
    clearTimeout(resting);
    clearTimeout(seeking);
    element.removeAttribute('data-seeking');
    const { w, h } = eye.frame;
    for (const pin of pins.values()) for (const part of parts) if (pin[part]) { pin[part]!.removeAttribute('data-off'); pin[part]!.removeAttribute('data-over'); }
    for (const pin of pins.values()) for (const part of parts) pin.size[part] = [pin[part]?.offsetWidth ?? 0, pin[part]?.offsetHeight ?? 0];

    // What lies on the screen: strokes, threads, the thin ways, and land.
    const [strokes, threads, thin, land, bare] = [new Sums(w, h), new Sums(w, h), new Sums(w, h), new Sums(w, h), new Sums(w, h)];
    for (const { points, run, half, file } of ways) {
      const long = run.at(-1)! * eye.scale;
      for (let i = 1; i < points.length; i += 1) {
        const [a, b] = [seen(points[i - 1]!), seen(points[i]!)];
        if (Math.max(a[0], b[0]) < -20 || Math.min(a[0], b[0]) > w + 20 || Math.max(a[1], b[1]) < -20 || Math.min(a[1], b[1]) > h + 20) continue;
        const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL));
        const cut = file !== undefined && long - run[i]! * eye.scale < file;
        const sums = file === undefined ? threads : cut ? strokes : thin;
        for (let k = 0; k < steps; k += 1) sums.stamp(a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps, file !== undefined && !cut ? 0.5 : half);
      }
    }
    Object.assign(pen.canvas, { width: land.across, height: land.down });
    for (const { ground, rings } of shapes) {
      pen.beginPath();
      for (const ring of rings) {
        const s = ring.map((point) => seen(point));
        if (s.every(([x]) => x < 0) || s.every(([x]) => x > w) || s.every(([, y]) => y < 0) || s.every(([, y]) => y > h)) continue;
        s.forEach(([x, y], i) => (i ? pen.lineTo(x / CELL, y / CELL) : pen.moveTo(x / CELL, y / CELL)));
        pen.closePath();
      }
      pen.fillStyle = `rgb(${ground * 3} 0 0)`;
      pen.fill('nonzero');
    }
    const { data } = pen.getImageData(0, 0, land.across, land.down);
    /** Whose ground each cell is, and which grounds are islands that show no block of their own. */
    const owner = new Uint8Array(land.cells.length);
    const blockless = new Set([...pins.values()].filter(({ plate, island }) => island && !plate).map(({ id }) => grounds.indexOf(id) + 1));
    for (let i = 0; i < owner.length; i += 1) if (data[i * 4 + 3]! > 100) { land.cells[i] = 1; owner[i] = Math.round(data[i * 4]! / 3); if (blockless.has(owner[i]!)) bare.cells[i] = 1; }
    for (const sums of [strokes, threads, thin, land, bare]) sums.add();
    const groundOf = (id: string | undefined) => id === undefined ? 0 : grounds.indexOf(id) + 1;
    const kin = new Uint8Array(256);
    for (const { id, partner } of pins.values()) if (partner) kin[groundOf(id)] = groundOf(partner);
    /** Ground that no name on the map belongs to, such as the mainland, misleads less. */
    const weight = Float32Array.from({ length: 256 }, (_, i) => pins.has(grounds[i - 1] ?? '') ? 1 : 0.25);
    /** Square pixels of a box that lie on ground of others. */
    const foreign = ([x0, y0, x1, y1]: Rect, sums: Sums, own: number) => {
      if (!sums.under([x0, y0, x1, y1])) return 0;
      let cells = 0;
      for (let j = Math.max(0, Math.floor(y0 / CELL)); j <= Math.min(land.down - 1, y1 / CELL); j += 1)
        for (let i = Math.max(0, Math.floor(x0 / CELL)); i <= Math.min(land.across - 1, x1 / CELL); i += 1) { const at = j * land.across + i; if (sums.cells[at] && owner[at] !== own && (sums !== bare || kin[owner[at]!] !== own)) cells += weight[owner[at]!]!; }
      return cells * CELL * CELL;
    };
    const near = eye.view.width <= NEAR, clear = w < SMALL ? BARE / 2 : BARE;

    /** What stands already, and the ties that lead to it. */
    let taken: { rect: Rect; id: string; as: 'block' | 'name' | 'dot' | 'sign' }[] = [], lines: { a: Point; b: Point; id: string }[] = [];
    const fixed: typeof taken = blocked.map((rect) => ({ rect, id: '', as: 'sign' }));
    // The chosen place is among the first to look, but the greatest still go before it.
    const turnOf = ({ id, rank }: Pin) => id === chosen ? Math.min(rank, 12.5) : rank;
    const shows = (point: Point) => { const [x, y] = seen(point); return x >= open.left && x <= open.right && y >= open.top && y <= open.bottom; };
    for (const pin of pins.values()) { pin.block = pin.tag = pin.mark = null; pin.rects = { dot: null, plate: null, name: null }; }
    const order = [...pins.values()].filter(({ points, middles }) => (middles.length ? middles : points).some(shows)).sort((a, b) => turnOf(a) - turnOf(b));
    const [fars, tieFars] = [FAR.filter((far) => far <= longest()), [4, 10, 20, 34, 52, 74, 100, 130].filter((far) => far <= longest())];
    /** The crosses, each of them there only while its place has no block. */
    const crosses: { rect: Rect; pin: Pin }[] = [];
    for (const pin of order) {
      pin.high = lift(pin.at);
      const at = seen(pin.true, pin.high);
      if (!pin.dot || at[0] <= open.left || at[0] >= open.right || at[1] <= open.top || at[1] >= open.bottom) continue;
      const rect = boxAt(at, pin.size.dot);
      if (pin.spare) crosses.push({ rect, pin }); else { pin.mark = rect; fixed.push({ rect, id: pin.id, as: 'dot' }); }
    }
    const hides = (r: Rect, id: string) => { let sum = 0; for (const { rect, pin } of crosses) if (!pin.seat && pin.id !== id && clash(r, rect, 2)) sum += 260; return sum; };
    taken = [...fixed];
    /** The marks of the islands that show no block of their own: many are too small to be found by their ground. */
    const lone = order.flatMap(({ island, plate, partner, mark }) => island && !plate && mark ? [{ rect: mark, partner }] : []);
    /** How bad it is to stand here. */
    const crowd = (r: Rect, id: string, air = AIR) => { let sum = 0; for (const t of taken) if (t.id !== id && clash(r, t.rect, air)) sum += NEVER + Math.max(0, Math.min(r[2], t.rect[2]) - Math.max(r[0], t.rect[0])) * Math.max(0, Math.min(r[3], t.rect[3]) - Math.max(r[1], t.rect[1])); return sum; };
    const grown = ([x0, y0, x1, y1]: Rect, by: number): Rect => [x0 - by, y0 - by, x1 + by, y1 + by];
    /** What a tie would run across on its way. */
    const crossing = (a: Point, b: Point, id: string, own: number) => {
      const steps = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL));
      let cost = 0;
      for (let k = 1; k < steps; k += 1) {
        const [x, y] = [a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps];
        cost += (strokes.at(x, y) * 40 + threads.at(x, y) * 24) + (land.at(x, y) ? owner[Math.floor(y / CELL) * land.across + Math.floor(x / CELL)] === own ? 2.5 : 14 : 0);
        for (const t of taken) if (t.id !== id && x > t.rect[0] - 2 && x < t.rect[2] + 2 && y > t.rect[1] - 2 && y < t.rect[3] + 2) cost += 60;
      }
      for (const line of lines) if (line.id !== id && meet(a, b, line.a, line.b)) cost += 130;
      return cost;
    };
    /** Whether a tie runs through a box. */
    const lies = (r: Rect, a: Point, b: Point) => meet(a, b, [r[0] - 2, r[1] - 2], [r[2] + 2, r[3] + 2]) || meet(a, b, [r[0] - 2, r[3] + 2], [r[2] + 2, r[1] - 2]);
    /** A block or a name must not lie on another block's tie. */
    const tied = (r: Rect, id: string) => { let cost = 0; for (const { a, b, id: other } of lines) if (other !== id && lies(r, a, b)) cost += 120; return cost; };

    /** The greatest places, and where every place with a block truly lies. */
    const greatest = (pin: Pin) => pin.rank < 12.5 && !pin.mute && !!pin.plate;
    const homes = new Map(order.filter(({ plate }) => plate).map((pin) => [pin.id, { x: seen(pin.true)[0], great: greatest(pin), beside: pin.beside }]));
    /** Two neighbours whose blocks have changed sides, west for east, would each be read as the other, and worst of all where they share one island. */
    const swapped = (rect: Rect, id: string) => {
      const home = homes.get(id)!, middle = (r: Rect) => (r[0] + r[2]) / 2;
      let cost = 0;
      for (const t of taken) {
        const other = t.as === 'block' && t.id !== id ? homes.get(t.id) : undefined;
        if (!other || Math.abs(home.x - other.x) < 12 || (home.x - other.x) * (middle(rect) - middle(t.rect)) > 0) continue;
        if (home.beside === t.id) cost += 3000; else if ((home.great || other.great) && apart(rect, t.rect) < 140) cost += 700;
      }
      return cost;
    };
    const shoresSeen = order.filter(({ plate }) => plate).flatMap((pin) => pin.points.slice(0, Math.max(1, pin.shored)).map((point) => ({ id: pin.id, at: seen(point) })));
    /** What it costs a block to stand `far` pixels from this shore point, in this direction; null if that is `limit` or more. Lines and
     *  other blocks cost most, then a long tie, then a tie that crosses something. */
    const priceSeat = (pin: Pin, moor: number, way: number, far: number, limit = Infinity): Seat | null => {
      const size = pin.size.plate, at = seen(pin.points[moor]!), u = heading(way), k = reach(u, size, far);
      const off: Point = [Math.round(u[0] * k), Math.round(u[1] * k)];
      const rect = boxAt([at[0] + off[0], at[1] + off[1]], size);
      if (!inside(rect)) return null;
      // The greatest places are what the eye starts from: they stay close to their own shore.
      let cost = (far * 1.1 + Math.max(0, far - 17) * 1.2 + Math.max(0, far - 17) ** 2 * 0.055) * (pin.rank < 12.5 ? 3 : 1) + turn(way, pin.shores?.[moor]?.[2] ?? 180) * 0.22 + moor * 90 + (near || rect[3] > at[1] ? 0 : pin.shores?.[moor]?.[3] ?? 0);
      if (cost >= limit) return null;
      cost += strokes.under(grown(rect, 1)) * 25 + threads.under(grown(rect, 1)) * 5 + thin.under(rect) * 0.4 + land.under(rect) * (pin.wary ? 0.45 : 0.16);
      if (cost >= limit) return null;
      const own = groundOf(pin.ground ?? pin.id);
      if (!pin.wary) cost += Math.min(2000, foreign(rect, land, own) * 0.6) + (foreign(grown(rect, clear), bare, own) || lone.some(({ rect: dot, partner }) => partner !== pin.id && apart(rect, dot) < clear * 0.75) ? 1200 : 0);
      if (cost >= limit) return null;
      cost += crowd(rect, pin.id) + tied(rect, pin.id) + hides(rect, pin.id);
      for (const other of taken) if (other.as === 'name' && other.id !== pin.id && apart(rect, other.rect) < OTHERS) cost += 1200;
      // Nearer to a neighbour's shore than to its own, it would be read as the neighbour's.
      if (far > 17) {
        let astray = false;
        for (const other of shoresSeen) {
          if (other.id === pin.id) continue;
          const gap = Math.hypot(Math.max(rect[0] - other.at[0], 0, other.at[0] - rect[2]), Math.max(rect[1] - other.at[1], 0, other.at[1] - rect[3]));
          if (gap < Math.min(far, 30) - 8) cost += 60;
          astray ||= gap < far - 8 && homes.get(other.id)!.great;
        }
        if (astray && greatest(pin)) cost += 300;
      }
      if (far > 17 && greatest(pin) && foreign(grown(rect, Math.min(far, 40) - 8), land, own)) cost += 200;
      cost += swapped(rect, pin.id);
      const edge: Point = [at[0] + u[0] * far, at[1] + u[1] * far];
      if (cost < limit && far > 9) cost += crossing(at, edge, pin.id, own);
      return cost >= limit ? null : { moor, way, far, off, rect, cost, tie: far > 9 ? [at, edge] : null };
    };
    /** The best spots for a block, cheapest first. */
    const seats = (pin: Pin): Seat[] => {
      const found: Seat[] = [];
      let limit = Math.min(greatest(pin) ? 7000 : 3000, out(pin) + left(pin));
      const shore = pin.points.slice(0, pin.shored).some(shows);
      pin.points.forEach((point, moor) => {
        if (moor === pin.shored && shore) return;
        const at = seen(point);
        if (at[0] < open.left || at[0] > open.right || at[1] < open.top || at[1] > open.bottom) return;
        for (const far of pin.wary ? FAR : fars) for (const way of WAYS) {
          const seat = priceSeat(pin, moor, way, far, limit);
          if (!seat) continue;
          // What stood here before stays, unless there is something better.
          if (pin.held && moor === pin.held.moor) seat.cost += Math.min(14, Math.hypot(seat.off[0] - pin.held.off[0], seat.off[1] - pin.held.off[1]) * 0.3);
          found.push(seat);
          if (found.length > MANY * 1.6) { found.sort((x, y) => x.cost - y.cost).length = MANY; limit = Math.min(limit, found[MANY - 1]!.cost); }
        }
      });
      return found.sort((x, y) => x.cost - y.cost).slice(0, MANY);
    };
    const event = (pin: Pin) => pin.id.startsWith('event');
    /** What stands in the middle of the window is what the reader came to see. */
    const amid = near ? order.filter((pin) => !pin.mute && !event(pin)).map((pin) => { const [x, y] = seen(pin.points.at(-1)!); return { id: pin.id, far: Math.hypot(x - (open.left + open.right) / 2, y - (open.top + open.bottom) / 2) }; }).filter(({ far }) => far < 90).sort((a, b) => a.far - b.far)[0]?.id : undefined;
    /** Its name goes only if there is truly no spot for it: every place with a block, and up close every place. */
    const vital = (pin: Pin) => !pin.mute && !event(pin) && (near || !!pin.plate || !!pin.must || pin.id === chosen);
    /** What it costs to leave a name out, and a block. Far off, a small island whose name finds no room is better shown by its cross
     *  than by a block on a long tie that nobody can put a name to. */
    const left = (pin: Pin) => pin.sure ? 2600 : pin.mute ? pin.must ? 9000 : pin.id.startsWith('year') ? 160 : 45 : event(pin) ? 150 : pin.id === chosen || pin.id === amid ? 6000 : near ? (pin.plate ? 2500 : 900) : pin.rank < 12.5 ? w < SMALL ? 6000 : 2600 : pin.rank < 21 ? 6000 - pin.rank * 160 : pin.plate ? w < SMALL ? 900 : 1400 : pin.must ? 900 : 45;
    const out = (pin: Pin) => !pin.plate ? 0 : event(pin) ? 900 : pin.rank < 12.5 || pin.id === chosen || pin.id === amid ? 8000 : 0;
    /** What it costs a name to stand where it would be read as belonging to something else. */
    const misread = (pin: Pin, rect: Rect, plate: Rect | null) => {
      const own = plate ?? pin.mark, clear = pin.mute && pin.must ? 3 : event(pin) ? 8 : OTHERS;
      let cost = 0;
      for (const other of taken) {
        if (other.id === pin.id || other.as === 'sign') continue;
        // Another name nearer to its mark than its own would be read as its name.
        if (other.as === 'name') { if (!pin.mute && own && apart(other.rect, own) < apart(rect, own) - 1) cost += 160; continue; }
        const gap = apart(rect, other.rect);
        if (other.as === 'block') { if (gap < clear) cost += pin.mute ? 150 : 1200; } else if (!pin.mute && !pin.must && gap < 30 && own && gap <= apart(rect, own) + 1) cost += 120;
      }
      return cost;
    };
    /** What it costs a name to stand with its middle here. `base` is what the way it stands from its block costs already. */
    const priceName = (pin: Pin, seat: Seat | null, middle: Point, base: number, start: Point | undefined, limit = Infinity): number => {
      const rect = boxAt(middle, pin.size.name), plate = seat?.rect ?? null;
      if (base >= limit || !inside(rect)) return Infinity;
      let cost = base + strokes.under(rect) * 4 + threads.under(rect) * (pin.over ? 0.04 : pin.middles.length ? 1 : 0.8) + thin.under(rect) * 0.15 + land.under(rect) * (plate ? 0.13 : 0.05);
      if (cost >= limit) return Infinity;
      const own = groundOf(pin.ground ?? pin.id);
      if (!pin.mute) cost += foreign(rect, land, own) * 0.8 + Math.min(300, foreign(grown(rect, 9), land, own) * 0.9);
      if (cost >= limit) return Infinity;
      cost += crowd(rect, pin.id, 2) + tied(rect, pin.id) + hides(rect, pin.id);
      for (const own of [plate, pin.mark]) if (own && clash(rect, own, 0)) cost += NEVER;
      if (cost < limit) cost += misread(pin, rect, plate) + (seat?.tie && lies(rect, ...seat.tie) ? 90 : 0);
      if (start && cost < limit) cost += crossing(start, [Math.max(rect[0], Math.min(rect[2], start[0])), Math.max(rect[1], Math.min(rect[3], start[1]))], pin.id, own);
      return cost;
    };
    /** The best spot for a name beside this block, or beside the dot. */
    const nameSpot = (pin: Pin, seat: Seat | null): Spot | null => {
      const size = pin.size.name, plate = seat?.rect ?? null, dot = pin.mark;
      let [best, least] = [null as Spot | null, pin.sure || pin.id === chosen || pin.id === amid || (w < SMALL && greatest(pin)) ? 2000 : vital(pin) || (pin.mute && pin.must) ? 700 : pin.mute ? 420 : 110];
      const look = ([x, y]: Point, base: number, start?: Point) => {
        const middle: Point = [Math.round(x), Math.round(y)], cost = priceName(pin, seat, middle, base, start, least);
        if (cost < least) [best, least] = [{ middle, base, start, cost }, cost];
      };
      if (pin.middles.length) pin.middles.forEach((point, i) => { const [x, y] = seen(point); for (const [dx, dy] of [[0, 0], [0, -14], [0, 14], [-18, 0], [18, 0], [0, 28], [0, -28]] as const) look([x + dx, y + dy], i * 12 + (i > 2 ? 400 : 0) + Math.hypot(dx, dy) * 0.6); });
      else if (eye!.view.width <= (pin.id === chosen ? Infinity : pin.within ?? Infinity)) {
        const beside = (rect: Rect, more: number, fars: number[], like: number, start?: Point) => {
          const [x, y, own] = [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2, [rect[2] - rect[0], rect[3] - rect[1]] as Point];
          for (const far of fars) for (const way of WAYS) {
            if (far <= 9) {
              // Close by, a name lines up with an edge or with the middle of its block.
              if (way % 90) continue;
              const [u, v] = heading(way), aside = Math.abs(u) > 0.5;
              const slide = (aside ? own[1] - size[1] : own[0] - size[0]) / 2;
              for (const s of Math.abs(slide) < 3 ? [0] : [0, -slide, slide]) look([x + u * ((own[0] + size[0]) / 2 + far) + (aside ? 0 : s), y + v * ((own[1] + size[1]) / 2 + far) + (aside ? s : 0)], more + far * 0.9 + turn(way, like) * 0.16 + (s ? 4 : 0));
              continue;
            }
            const u = heading(way);
            // The two boxes stand clear of each other: grow one by the other and leave through its edge.
            const k = reach(u, [own[0] + size[0], own[1] + size[1]], far);
            look([x + u[0] * k, y + u[1] * k], more + far * 0.9 + turn(way, like) * 0.16, start);
          }
        };
        const at = seen(pin.points[seat?.moor ?? pin.moor]!), off = seat?.off;
        const like = pin.side ?? (off ? (Math.abs(off[0]) > Math.abs(off[1]) * 0.8 ? (off[0] < 0 ? 270 : 90) : off[1] < 0 ? 0 : 180) : pin.shores?.[0]?.[2] ?? 90);
        if (plate) beside(plate, 0, [3, 7], like);
        else if (!pin.plate && dot) beside(dot, 0, pin.town ? [4, 10, 20, 34] : pin.must || near ? tieFars : [4, 9], like, [(dot[0] + dot[2]) / 2, (dot[1] + dot[3]) / 2]);
        else if (at[0] > open.left && at[0] < open.right && at[1] > open.top && at[1] < open.bottom && (near || pin.id === chosen)) beside(boxAt(at, [6, 6]), 20, [6, 9, 16, 30], like);
        if (plate && dot) beside(dot, 24, [4, 9], like);
      }
      return best;
    };
    const free = (pin: Pin) => { taken = [...fixed, ...taken.slice(fixed.length).filter(({ id }) => id !== pin.id)]; lines = lines.filter(({ id }) => id !== pin.id); pin.seat = pin.spot = null; };
    const sit = (pin: Pin, seat: Seat | null) => {
      pin.seat = seat;
      if (!seat) return;
      taken.push({ rect: seat.rect, id: pin.id, as: event(pin) ? 'sign' : 'block' });
      if (seat.tie) lines.push({ a: seat.tie[0], b: seat.tie[1], id: pin.id });
    };
    const call = (pin: Pin, spot: Spot | null) => {
      pin.spot = spot;
      if (!spot) return;
      const rect = boxAt(spot.middle, pin.size.name), dot = pin.mark;
      taken.push({ rect, id: pin.id, as: pin.mute ? 'sign' : 'name' });
      if (!pin.mute && dot && !pin.plate) { const a: Point = [(dot[0] + dot[2]) / 2, (dot[1] + dot[3]) / 2]; lines.push({ a, b: [Math.max(rect[0], Math.min(rect[2], a[0])), Math.max(rect[1], Math.min(rect[3], a[1]))], id: pin.id }); }
    };
    /** A block and its name choose together, so that a block does not take a spot where its name has no room. */
    const both = (pin: Pin) => {
      const list = pin.plate ? seats(pin) : [];
      if (!pin.name) return sit(pin, list[0] ?? null);
      if (!list.length) { sit(pin, null); return call(pin, nameSpot(pin, null)); }
      let [best, least] = [null as null | { seat: Seat; spot: Spot | null }, out(pin) + left(pin)];
      for (const seat of list) {
        if (seat.cost >= least) break;
        const spot = nameSpot(pin, seat), cost = seat.cost + Math.min(spot?.cost ?? Infinity, left(pin));
        if (cost < least) [best, least] = [{ seat, spot }, cost];
      }
      sit(pin, best?.seat ?? null);
      call(pin, best ? best.spot : nameSpot(pin, null));
    };
    const price = (pin: Pin) => {
      const { seat, spot } = pin;
      const block = !pin.plate ? 0 : seat ? priceSeat(pin, seat.moor, seat.way, seat.far)?.cost ?? NEVER : !pin.points.some((point) => inside(boxAt(seen(point), [0, 0]))) ? 0 : out(pin);
      return block + (!pin.name ? 0 : spot ? priceName(pin, seat, spot.middle, spot.base, spot.start) : left(pin));
    };
    // The greatest places choose first, with their names; then the other blocks; then the other names. Each looks again, now that it knows
    // where the rest stand. Then whatever still pays most goes first and its neighbours after it. The picture that costs least is kept.
    const first = order.filter((pin) => pin.rank < 10 || vital(pin)), rest = order.filter((pin) => !first.includes(pin));
    let [kept, least] = [[] as { seat: Seat | null; spot: Spot | null }[], Infinity];
    const total = () => order.reduce((sum, pin) => sum + price(pin), 0), picture = () => order.map(({ seat, spot }) => ({ seat, spot }));
    const keep = (cost = total()) => { if (cost >= least) return false; [kept, least] = [picture(), cost]; return true; };
    const restore = (to = kept) => { order.forEach(free); order.forEach((pin, i) => { sit(pin, to[i]!.seat); call(pin, to[i]!.spot); }); };
    /** Show the best that was found so far. */
    const show = () => {
      order.forEach((pin, i) => {
        const { seat, spot } = kept[i]!;
        if (seat) pin.moor = seat.moor;
        pin.held = seat && { moor: seat.moor, off: seat.off };
        pin.block = seat?.off ?? null;
        const base = seen(pin.middles[0] ?? pin.points[pin.moor]!), rect = spot && boxAt(spot.middle, pin.size.name);
        pin.tag = spot && [spot.middle[0] - base[0], spot.middle[1] - base[1]];
        if (rect) pin.name!.toggleAttribute('data-over', strokes.under(rect) + threads.under(rect) + thin.under(rect) > 0);
      });
      // Glide from the old spot to the new one, so that the eye can follow a block that moves.
      for (const pin of pins.values()) pin.from = [pin.shown[0], pin.shown[1]];
      began = last = calm() || fresh ? 0 : performance.now();
      fresh = false;
      cancelAnimationFrame(gliding);
      glide();
    };
    /** How many blocks and names that ought to be there are not, or stand where one of the greatest places would be misread. */
    const missing = () => kept.reduce((sum, { seat, spot }, i) => sum + (vital(order[i]!) ? Number(!!order[i]!.plate && !seat) + Number(!!order[i]!.name && !spot) + Number(!!seat && seat.cost > 900 && greatest(order[i]!)) : 0), 0);
    settled = { ...eye.view };
    stale = false;
    const again = JSON.stringify([eye.view, eye.frame, open, blocked, chosen, drawn, order.map(({ id, size }) => [id, size])], (_, v: unknown) => typeof v === 'number' ? Math.round(v * 1e3) / 1e3 : v);
    const remember = (done: boolean) => { if (!rounds) return; memory.set(again, { kept, done }); if (memory.size > 40) memory.delete(memory.keys().next().value!); };
    const known = memory.get(again);
    // A view that was laid out before looks the same again.
    if (known) { kept = known.kept; restore(); least = Infinity; keep(); }
    else {
      order.forEach(free);
      for (const pin of first) both(pin);
      for (const pin of rest) sit(pin, pin.plate ? seats(pin)[0] ?? null : null);
      for (const pin of rest) call(pin, pin.name ? nameSpot(pin, pin.seat) : null);
      keep();
      for (let round = 0; round < rounds; round += 1) { for (const pin of order) { free(pin); both(pin); } keep(); }
      if (rounds) {
        restore();
        const tried = new Set<string>();
        for (let turn = 0; turn < 40; turn += 1) {
          const dear = order.filter(({ id }) => !tried.has(id)).map((pin) => ({ pin, cost: price(pin) })).sort((x, y) => y.cost - x.cost)[0];
          if (!dear || dear.cost < 60) break;
          const { pin } = dear, from = seen(pin.points[0]!);
          tried.add(pin.id);
          const near = order.filter((other) => other !== pin && (other.seat || other.spot) && Math.min(other.seat ? away(from, other.seat.rect) : Infinity, other.spot ? away(from, boxAt(other.spot.middle, other.size.name)) : Infinity) < 110);
          // It takes the spot it would have if it stood alone. Neighbours that are not in its way stay; the others look again.
          const stood = near.map(({ seat, spot }) => ({ seat, spot }));
          [pin, ...near].forEach(free);
          both(pin);
          const own = [pin.seat?.rect, pin.spot && boxAt(pin.spot.middle, pin.size.name)].filter((rect) => !!rect);
          const moved = near.filter((other, i) => {
            const { seat, spot } = stood[i]!, boxes = [seat?.rect, spot && boxAt(spot.middle, other.size.name)].filter((rect) => !!rect);
            if (boxes.some((box) => tied(box, other.id) || own.some((rect) => clash(box, rect, 2)))) return true;
            sit(other, seat);
            call(other, spot);
            return false;
          });
          for (const one of moved) both(one);
          for (const one of moved) { free(one); both(one); }
          if (keep()) tried.clear(); else restore();
        }
      }
    }
    show();
    const done = known?.done || !missing();
    remember(done);
    if (!rounds || done) return;

    // Something found no room. Go on looking between the pictures, and show the result only if more of it fits. A few neighbours at a time
    // are lifted off and set down again in another order. The dice are the same every time, so the same view always ends the same.
    const before = least;
    let [seed, tries] = [7, 0];
    const dice = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    let [cost, idle] = [least, 0];
    const shuffle = () => {
      const dear = order.map((pin) => ({ pin, cost: price(pin) })).filter((one) => one.cost > 60);
      if (!dear.length) return;
      const [one, two] = [dear[dice(dear.length)]!, dear[dice(dear.length)]!], { pin } = one.cost > two.cost ? one : two, from = seen(pin.points[0]!);
      const far = (other: Pin) => { const [x, y] = seen(other.points[0]!); return Math.hypot(x - from[0], y - from[1]); };
      const group = order.filter((other) => other.seat || other.spot || other === pin).sort((a, b) => far(a) - far(b)).slice(0, 3 + dice(6));
      for (let i = group.length - 1; i > 0; i -= 1) { const j = dice(i + 1); [group[i], group[j]] = [group[j]!, group[i]!]; }
      const was = picture();
      group.forEach(free);
      for (const one of group) both(one);
      for (const one of group) { free(one); both(one); }
      // A picture that is a little worse may lead on to a better one. After a while without any, start again from the best.
      const next = total();
      idle = keep(next) ? 0 : idle + 1;
      if (next < cost + dice(300)) cost = next; else restore(was);
      if (idle > 50) { restore(); [cost, idle] = [least, 0]; }
    };
    const go = () => {
      for (const until = performance.now() + 9; tries < DEEP && missing() && performance.now() < until; tries += 1) shuffle();
      if (tries < DEEP && missing()) { seeking = window.setTimeout(go, 4); return; }
      element.removeAttribute('data-seeking');
      remember(true);
      if (least < before - 250) show();
    };
    restore();
    element.setAttribute('data-seeking', '');
    seeking = window.setTimeout(go, 4);
  }
  function glide() {
    // Where drawing is slow there is no glide, only the new picture.
    const now = performance.now(), slow = now - last > 70;
    last = now;
    const t = slow ? 1 : Math.min(1, (now - began) / 200), eased = 1 - (1 - t) ** 3;
    for (const pin of pins.values()) pin.shown = [pin.block, pin.tag].map((to, i) => { const from = pin.from[i]; return !to || !from ? to : [from[0] + (to[0] - from[0]) * eased, from[1] + (to[1] - from[1]) * eased]; }) as Pin['shown'];
    place();
    if (t < 1) gliding = requestAnimationFrame(glide);
  }

  /** Put everything where it belongs for the picture on the screen now. */
  function place() {
    if (!eye) return;
    let d = '', ends = '';
    const put = (box: HTMLElement | undefined, middle: Point | null, size: Point): Rect | null => {
      if (!box) return null;
      box.toggleAttribute('data-off', !middle);
      if (!middle) return null;
      box.style.transform = `translate(${(middle[0] - size[0] / 2).toFixed(1)}px, ${(middle[1] - size[1] / 2).toFixed(1)}px)`;
      return boxAt(middle, size);
    };
    for (const pin of pins.values()) {
      const at = seen(pin.points[pin.moor]!), spot = seen(pin.true, pin.high), [block, tag] = pin.shown;
      const on = ([x, y]: Point) => x > open.left - 1 && x < open.right + 1 && y > open.top - 1 && y < open.bottom + 1;
      pin.rects.dot = put(pin.dot, on(spot) && !(pin.spare && block) ? spot : null, pin.size.dot);
      const here = on(at);
      pin.rects.plate = put(pin.plate, block && here ? [at[0] + block[0], at[1] + block[1]] : null, pin.size.plate);
      const base = pin.middles.length ? seen(pin.middles[0]!) : at;
      pin.rects.name = put(pin.name, tag && (pin.middles.length || here) ? [base[0] + tag[0], base[1] + tag[1]] : null, pin.size.name);
      const [box, start] = pin.rects.plate ? [pin.rects.plate, at] : !pin.mute && pin.dot && !pin.plate ? [pin.rects.name, spot] : [null, at];
      if (!box) continue;
      const end: Point = [Math.max(box[0], Math.min(box[2], start[0])), Math.max(box[1], Math.min(box[3], start[1]))];
      const long = Math.hypot(end[0] - start[0], end[1] - start[1]);
      if (long < 9) continue;
      const skip = pin.rects.plate ? 0 : 7 / long;
      d += `M${(start[0] + (end[0] - start[0]) * skip).toFixed(1)} ${(start[1] + (end[1] - start[1]) * skip).toFixed(1)}L${end[0].toFixed(1)} ${end[1].toFixed(1)}`;
      if (pin.rects.plate) ends += `M${(start[0] - 2).toFixed(1)} ${start[1].toFixed(1)}a2 2 0 1 0 4 0a2 2 0 1 0 -4 0`;
    }
    ties.replaceChildren(svg('path', { d, class: 'tbl-tie-under' }), svg('path', { d, class: 'tbl-tie' }), svg('path', { d: ends, class: 'tbl-tie-end' }));
  }
  function light() { for (const [id, pin] of pins) for (const part of parts) pin[part]?.toggleAttribute('data-active', id === pointed || id === chosen); }
  /** Look for better spots once the map has been still for a moment. */
  function settle(wait = 110) { clearTimeout(resting); resting = window.setTimeout(() => solve(), wait); }

  return {
    element, set,
    /** `key` says which routes these are, so that the same picture is known again. */
    routes(list: Way[], key: string) { if (key === drawn) return; drawn = key; ways = list.map((way) => ({ ...way, ...laid(way.path) })); stale = true; settle(); },
    /** The open part of the window, and what else stands in it. */
    room(next: Open, others: Rect[]) { [open, blocked] = [next, others]; stale = true; settle(); },
    /** The view has changed. `frame` is the window as the kit measures it. */
    move(view: View, frame: Frame) {
      eye = new Eye(view, frame);
      place();
      const was = settled;
      const same = was && !stale && (['x', 'y', 'width', 'tilt', 'bearing'] as const).every((key) => Math.abs(view[key] - was[key]) < 1e-6);
      if (same) return;
      clearTimeout(seeking);
      // Far enough from the last place of rest that the blocks no longer fit: look again on the way.
      if (was && (Math.abs(Math.log(view.width / was.width)) > 0.3 || Math.hypot(view.x - was.x, view.y - was.y) > view.width * 0.25)) { settled = { ...view }; clearTimeout(resting); solve(0); settle(); } else settle();
    },
    settle, solve,
    point(id: string | null) { if (id !== pointed) { pointed = id; light(); } },
    choose(id: string | null) { chosen = id; light(); stale = true; settle(0); },
    /** What the pointer is on. */
    hit(x: number, y: number, slack: number): string | null {
      let [best, least] = [null as string | null, slack];
      for (const { id, rects, mute } of pins.values()) {
        if (mute) continue;
        for (const part of parts) {
          const r = rects[part];
          if (!r) continue;
          const away = Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - y, 0, y - r[3])) - (part === 'dot' ? 1 : 0);
          if (away < least) [best, least] = [id, away];
        }
      }
      return best;
    },
    /** For checking: what stands where. */
    boxes: () => [...pins.values()].map(({ id, rects }) => ({ id, ...rects })),
    dispose() { clearTimeout(resting); clearTimeout(seeking); cancelAnimationFrame(gliding); element.remove(); },
  };
}
