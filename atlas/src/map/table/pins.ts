import type { AreaData, LonLat, View } from '../kit/map.ts';
import { lay } from '../kit/ribbon.ts';
import { turns } from '../kit/turns.ts';
import { Eye, type Frame } from '../kit/view.ts';
import { project } from '../../model/projection.ts';
import { el, svg } from './dom.ts';

/**
 * What stands on the map: blocks of people, names, signs and dates. They are set out in pixels, not in degrees, so a block keeps the same
 * small distance from its shore however close the reader comes. Whenever the map comes to rest, everything looks again for the nearest free
 * spot: off the land, off every route, off each other and inside the open part of the window. A block that has to stand further off is
 * tied to its shore by a thin line. The search goes in short turns. Until it has ended everything stays where it stands, and only what has no
 * place yet is given one between the rest.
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
  /** Below its name stands who held it: a line that may go where the name finds no room with it. */
  tail?: boolean;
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
  /** Where it finds no room in the search, it looks once more when everything else stands, and may then lie further off or on the land. It moves nothing. */
  late?: boolean;
  /** A sign or a sea's name: nothing to choose. */
  mute?: boolean;
}
/** A route as the pins must respect it: `file` is how many pixels of it, back from its end, are cut with strokes. */
export interface Way { path: LonLat[]; half: number; file?: number }
export interface Open { left: number; top: number; right: number; bottom: number }

type Rect = [x0: number, y0: number, x1: number, y1: number];
type Point = [x: number, y: number];
/** A block standing `far` pixels from a shore point: how far off its middle is, the box it takes, and the ends of its tie. What it costs because
 *  of the lines and the land does not depend on the other blocks, so it is worked out once in a search, when it is first asked for. */
interface Stand { order: number; moor: number; far: number; off: Point; rect: Rect; tie: Tie; fixed: number; strays?: number; astray?: boolean; beyond?: boolean; toll?: number; /** Who stood in the way last. */ foe?: Pin; /** Where its name could stand beside it. */ spots?: Choice<Spot> }
/** A thin line from `a` to `b`, the box it lies in, and the pin whose it is. */
interface Tie { a: Point; b: Point; box: Rect; steps: number; who: number }
/** A stand that a block could take now, and what it costs. */
interface Seat { stand: Stand; moor: number; off: Point; rect: Rect; cost: number; tie: Tie | null }
/** A spot for a name, its middle on the screen. `fixed` is what it costs whatever else stands there, `own` what its block's own tie adds, `tie` leads
 *  back to the dot. */
interface Spot { order: number; middle: Point; rect: Rect; fixed: number; /** Without the line on who held the place. */ brief: boolean; own: number; tie: Tie | null; toll?: number; foe?: Pin; /** What the dots of others near by cost. */ dots?: number; /** The line back to the dot where there is no `tie`. */ lead?: Tie }
/** Every stand of a block, or every spot of a name, and the part of the screen that anything must come within `by` of to matter to one of them. */
interface Choice<T> { list: T[]; around: Rect; by: number }
/** What is near enough to matter: boxes by their number, ties, and crosses that would be hidden, all of them of others. */
interface Near { boxes: number[]; ties: Tie[]; crosses: number[] }
interface Pin extends Item {
  /** On the map. The last of `points`, where there are shores, is the place itself, for a view with no shore in it. */
  points: Point[]; shored: number; true: Point; high: number; middles: Point[];
  /** Which point it is moored to now. */
  moor: number;
  /** Where a sign stood in the search, if it was then moved to make room for one that came late, or came late itself. The next search goes on from here, so that
   *  the late ones never change where a place and its name stand in the years after. */
  plain?: { stands: number; block: Point | null };
  /** The point it is shown at, which follows `moor` when something new is shown, and whether its name lies on a line. */
  stands: number; crosses: boolean;
  /** What it has chosen while a place is being found for everything. */
  seat: Seat | null; spot: Spot | null;
  /** Its turn in the search, and the number of its own ground. */
  no: number; soil: number;
  /** How far off, in pixels, the middles of its block and its name are shown, and while they glide to a new spot where from and where to. */
  from: [Point | null, Point | null]; to: [Point | null, Point | null]; shown: [Point | null, Point | null];
  /** Where on the screen the middles of its block and its name were set down last, for as long as the view stays the same. */
  stood: [Point | null, Point | null];
  /** Where its dot stands during a search, if it shows one. */
  mark: Rect | null;
  /** Where its cross stands while its block finds no room, if its name may stand beside that. */
  cross: Rect | null;
  /** `brief` is the size of its name without the line on who held it, where it may go without. */
  size: { dot: Point; plate: Point; name: Point; brief: Point | null };
  /** It stands without that line now. */
  brief: boolean;
  rects: { dot: Rect | null; plate: Rect | null; name: Rect | null };
  /** The thin line that is drawn to its block or its name now, if there is one. */
  line: [Point, Point] | null;
}

const CELL = 4;
const AIR = 3;
const FAR = [3, 9, 17, 25, 34, 43, 52, 62, 74, 90, 110, 138, 172];
const WAYS = Array.from({ length: 16 }, (_, i) => i * 22.5);
const clash = (a: Rect, b: Rect, air = AIR) => a[0] < b[2] + air && b[0] < a[2] + air && a[1] < b[3] + air && b[1] < a[3] + air;
/** The box round two boxes. */
const join = (a: Rect, b: Rect): Rect => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const boxAt = ([x, y]: Point, [w, h]: Point): Rect => [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
/** The clear space between two boxes, in pixels: 0 where they touch. */
const apart = (a: Rect, b: Rect) => { const x = Math.max(a[0] - b[2], b[0] - a[2], 0), y = Math.max(a[1] - b[3], b[1] - a[3], 0); return x && y ? Math.hypot(x, y) : x + y; };
/** From this many map units across, every place has its name. */
const NEAR = 14.5;
/** The price of a name without its line on who held the place: more than a lesser name costs, and less than the name itself. */
const TAIL = 2600;
/** The price of lying on another thing: more than any other. */
const NEVER = 20000;
/** The price of leaving the spot where the reader saw it last, while the map itself lies still: `STIR` at least, and `STRAY` for a long way. A
 *  slightly better spot is not worth it, an overlap or a block that would be misread is. */
const [STIR, STRAY] = [220, 450];
/** What breaks one of the rules a reader relies on costs this much: a line that cannot be seen, or a block on the land of another place without a
 *  line to its own. Where something stood may break none of them. */
const WRONG = 2500;
/** The most that a sign may cost that comes late, and what it pays for each name near by: its look tells it from the block of that name.
 *  Further off than this many pixels it would be read as the sign of another coast. */
const [LATE, BESIDE_NAME, REACHED] = [4000, 400, 115];
/** How many of the best spots for a block are tried for their name. */
const MANY = 60;
/** How many more tries a view is given in which something found no room, and how many where only the year is new and each
 *  of the greatest places has its name: the rest was looked at before. */
const [DEEP, AGAIN] = [300, 60];
/** Another place's name keeps this far from a block, and a block this far from an island that has none, or it would be read as that one's. */
const [OTHERS, BARE, SMALL] = [14, 24, 520];
const away = ([x, y]: Point, r: Rect) => Math.hypot(x - (r[0] + r[2]) / 2, y - (r[1] + r[3]) / 2);
const turn = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const heading = (way: number): Point => [Math.sin(way * Math.PI / 180), -Math.cos(way * Math.PI / 180)];
const HEADINGS = new Map(WAYS.map((way) => [way, heading(way)]));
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

/** What a box that is taken holds. */
const [BLOCK, NAME, DOT, SIGN] = [0, 1, 2, 3];
/** Boxes side by side in plain numbers, since a search asks many thousands of times what lies near another box. */
class Boxes {
  length = 0;
  readonly at: Float64Array; readonly who: Int16Array; readonly as: Uint8Array;
  constructor(most: number) { this.at = new Float64Array(most * 4); this.who = new Int16Array(most); this.as = new Uint8Array(most); }
  add(rect: Rect, who: number, as: number) { this.at.set(rect, this.length * 4); this.who[this.length] = who; this.as[this.length] = as; this.length += 1; }
  /** Take away the boxes of one pin, from number `from` on. The others keep their order. */
  drop(who: number, from: number) {
    let to = from;
    for (let i = from; i < this.length; i += 1) if (this.who[i] !== who) { if (i > to) { this.at.copyWithin(to * 4, i * 4, i * 4 + 4); this.who[to] = this.who[i]!; this.as[to] = this.as[i]!; } to += 1; }
    this.length = to;
  }
  /** Whether a box comes within `air` of number `i`. */
  meets(i: number, r: Rect, air: number): boolean { const { at } = this, k = i * 4; return r[0] < at[k + 2]! + air && at[k]! < r[2] + air && r[1] < at[k + 3]! + air && at[k + 1]! < r[3] + air; }
  /** The clear space between a box and number `i`, or Infinity if that is `most` or more. */
  apart(i: number, r: Rect, most: number): number {
    const { at } = this, k = i * 4, x = Math.max(r[0] - at[k + 2]!, at[k]! - r[2], 0);
    if (x >= most) return Infinity;
    const y = Math.max(r[1] - at[k + 3]!, at[k + 1]! - r[3], 0), gap = x && y && y < most ? Math.hypot(x, y) : x + y;
    return gap < most ? gap : Infinity;
  }
  /** How many square pixels of a box number `i` covers. */
  over(i: number, r: Rect): number { const { at } = this, k = i * 4; return Math.max(0, Math.min(r[2], at[k + 2]!) - Math.max(r[0], at[k]!)) * Math.max(0, Math.min(r[3], at[k + 3]!) - Math.max(r[1], at[k + 1]!)); }
}
const tieOf = (a: Point, b: Point, who: number): Tie => ({ a, b, who, steps: Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL)), box: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] });
const within = (r: Rect, [x, y]: Point) => x > r[0] && x < r[2] && y > r[1] && y < r[3];
/** Whether a tie runs through a box. */
const lies = (r: Rect, { a, b, box }: Tie) => box[2] > r[0] - 2 && box[0] < r[2] + 2 && box[3] > r[1] - 2 && box[1] < r[3] + 2
  && (within(r, a) || within(r, b) || meet(a, b, [r[0] - 2, r[1] - 2], [r[2] + 2, r[3] + 2]) || meet(a, b, [r[0] - 2, r[3] + 2], [r[2] + 2, r[1] - 2]));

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
  let [gliding, began, last, stale] = [0, 0, 0, true];
  /** The view in which everything stands as it was last shown. */
  let stoodAt = '';
  /** Since when new things wait for their first spot, and since when no search has come to its end; 0 if neither. */
  let [waiting, behind] = [0, 0];
  const work = turns();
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
    cancelAnimationFrame(gliding); // what still glides is there at once
    for (const id of [...pins.keys()]) drop(id);
    for (const item of items) {
      const was = before.get(item.id);
      const points = (item.shores ?? []).map(([lon, lat]) => project(lon, lat) as Point);
      const pin: Pin = { ...item, points: [...points, project(...item.at) as Point], shored: points.length, true: project(...item.at) as Point, high: lift(item.at), middles: (item.spots ?? []).map((at) => project(...at) as Point), moor: was?.moor ?? 0, stands: was?.stands ?? 0, plain: was?.plain, crosses: was?.crosses ?? false, seat: null, spot: null, no: -1, soil: 0, stood: was?.stood ?? [null, null], from: [null, null], to: was?.to ?? [null, null], shown: was?.to ?? [null, null], mark: null, cross: null, size: { dot: [0, 0], plate: [0, 0], name: [0, 0], brief: null }, brief: was?.brief ?? false, rects: { dot: null, plate: null, name: null }, line: null };
      if (pin.moor >= pin.points.length) pin.moor = 0;
      if (pin.stands >= pin.points.length) pin.stands = 0;
      pin.name?.toggleAttribute('data-over', pin.crosses);
      for (const part of parts) if (pin[part]) { pin[part]!.classList.add('tbl-pin'); pin[part]!.dataset.id = item.id; element.append(pin[part]!); }
      pins.set(item.id, pin);
    }
    // The new elements stand where the old ones stood from the first picture on, not in the corner until they have been solved.
    measure();
    place();
    light();
    stale = fresh = true;
    waiting ||= performance.now();
    behind ||= waiting;
    settle();
  }

  /** The sizes of everything as it is written now. One of the greatest places, and the one that is open, may do without its last line. */
  function measure() {
    const sizeOf = (box: HTMLElement | undefined): Point => [box?.offsetWidth ?? 0, box?.offsetHeight ?? 0];
    const may = [...pins.values()].filter(({ id, tail, name, rank }) => tail && name && (rank < 12.5 || id === chosen));
    for (const pin of pins.values()) { pin.brief &&= may.includes(pin); pin.name?.toggleAttribute('data-brief', false); }
    for (const pin of pins.values()) { for (const part of parts) pin.size[part] = sizeOf(pin[part]); pin.size.brief = null; }
    for (const { name } of may) name!.toggleAttribute('data-brief', true);
    for (const pin of may) pin.size.brief = sizeOf(pin.name);
    for (const { name, brief } of may) name!.toggleAttribute('data-brief', brief);
  }
  const nameSize = ({ brief, size }: Pin) => brief && size.brief ? size.brief : size.name;

  const seen = ([x, y]: Point, z = 0) => { const s = eye!.toScreen(x, y, z); return [s.x, s.y] as Point; };
  const inside = (r: Rect, edge = 4) => r[0] >= open.left + edge && r[1] >= open.top + edge && r[2] <= open.right - edge && r[3] <= open.bottom - edge;

  /** Find a place for everything, and show it. While the reader is still moving, `rounds` is 0 and the first good place will do. It pauses
   *  often; a pause that gives true comes after something was shown. */
  function* search(rounds: number): Generator<boolean, void> {
    if (!eye || !element.isConnected) return;
    element.setAttribute('data-seeking', '');
    const { w, h } = eye.frame;
    measure();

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
    /** Square pixels of a box that lie on the ground of places that have a name on the map, other than its own and the one it is counted with. */
    const onOthers = ([x0, y0, x1, y1]: Rect, { soil, beside, partner }: Pin) => {
      const [next, whole] = [groundOf(beside), groundOf(partner)];
      let cells = 0;
      for (let j = Math.max(0, Math.floor(y0 / CELL)); j <= Math.min(land.down - 1, y1 / CELL); j += 1)
        for (let i = Math.max(0, Math.floor(x0 / CELL)); i <= Math.min(land.across - 1, x1 / CELL); i += 1) { const whose = owner[j * land.across + i]!; if (whose && whose !== soil && whose !== next && whose !== whole && weight[whose] === 1) cells += 1; }
      return cells * CELL * CELL;
    };
    const close = eye.view.width <= NEAR, clear = w < SMALL ? BARE / 2 : BARE;
    /** Only the year or a layer is new: what the reader sees should stay where it is. */
    const here = JSON.stringify([eye.view, eye.frame, open]), still = here === stoodAt;

    /** What stands already, and the ties that lead to it. */
    let lines: Tie[] = [];
    // The place that is open looks first: whatever else finds no room, its name must be there.
    const turnOf = ({ id, rank }: Pin) => id === chosen ? -1 : rank;
    const shows = (point: Point) => { const [x, y] = seen(point); return x >= open.left && x <= open.right && y >= open.top && y <= open.bottom; };
    for (const pin of pins.values()) pin.mark = pin.cross = null;
    const order = [...pins.values()].filter(({ points, middles }) => (middles.length ? middles : points).some(shows)).sort((a, b) => turnOf(a) - turnOf(b));
    const [fars, tieFars] = [FAR.filter((far) => far <= longest()), [4, 10, 20, 34, 52, 74, 100, 130].filter((far) => far <= longest())];
    const taken = new Boxes(blocked.length + order.length * 3);
    for (const rect of blocked) taken.add(rect, -1, SIGN);
    order.forEach((pin, i) => { [pin.no, pin.soil] = [i, groundOf(pin.ground ?? pin.id)]; });
    /** The crosses, each of them there only while its place has no block. */
    const crosses = new Boxes(order.length);
    for (const pin of order) {
      pin.high = lift(pin.at);
      const at = seen(pin.true, pin.high);
      if (!pin.dot || at[0] <= open.left || at[0] >= open.right || at[1] <= open.top || at[1] >= open.bottom) continue;
      const rect = boxAt(at, pin.size.dot);
      if (pin.spare) { crosses.add(rect, pin.no, DOT); if (!pin.mute && (pin.rank < 12.5 || pin.id === chosen)) pin.cross = rect; } else { pin.mark = rect; taken.add(rect, pin.no, DOT); }
    }
    const always = taken.length;
    /** What of others comes within `by` of this part of the screen. */
    const nearby = (r: Rect, by: number, who: number): Near => {
      const near: Near = { boxes: [], ties: [], crosses: [] };
      for (let i = always; i < taken.length; i += 1) if (taken.who[i] !== who && taken.meets(i, r, by)) near.boxes.push(i);
      for (const line of lines) if (line.who !== who && line.box[2] > r[0] - 2 && line.box[0] < r[2] + 2 && line.box[3] > r[1] - 2 && line.box[1] < r[3] + 2) near.ties.push(line);
      for (let i = 0; i < crosses.length; i += 1) if (crosses.who[i] !== who && !order[crosses.who[i]!]!.seat && crosses.meets(i, r, 2)) near.crosses.push(i);
      return near;
    };
    const hides = (r: Rect, near: Near) => { let sum = 0; for (const i of near.crosses) if (crosses.meets(i, r, 2)) sum += 260; return sum; };
    /** A cross on the letters of a name is as bad as another name on them. */
    const struck = (r: Rect, near: Near) => { let sum = 0; for (const i of near.crosses) if (crosses.meets(i, r, 1)) sum += NEVER; return sum; };
    /** The marks of the islands that show no block of their own: many are too small to be found by their ground. */
    const lone = order.flatMap(({ island, plate, partner, mark }) => island && !plate && mark ? [{ rect: mark, partner }] : []);
    const grown = ([x0, y0, x1, y1]: Rect, by: number): Rect => [x0 - by, y0 - by, x1 + by, y1 + by];
    /** What it costs a tie to run through a box. */
    const through = ({ a, b, box, steps }: Tie, i: number) => {
      if (!taken.meets(i, box, 2)) return 0;
      const { at } = taken;
      let cost = 0;
      for (let k = 1; k < steps; k += 1) {
        const x = a[0] + (b[0] - a[0]) * k / steps, y = a[1] + (b[1] - a[1]) * k / steps;
        if (x > at[i * 4]! - 2 && x < at[i * 4 + 2]! + 2 && y > at[i * 4 + 1]! - 2 && y < at[i * 4 + 3]! + 2) cost += 60;
      }
      return cost;
    };
    /** What a tie would run across on its way: the lines, the land and what stands there for good, */
    const tollOf = (tie: Tie, own: number) => {
      const { a, b, steps, who } = tie;
      let cost = 0;
      for (let i = 0; i < always; i += 1) if (taken.who[i] !== who) cost += through(tie, i);
      for (let k = 1; k < steps; k += 1) {
        const x = a[0] + (b[0] - a[0]) * k / steps, y = a[1] + (b[1] - a[1]) * k / steps;
        cost += (strokes.at(x, y) * 40 + threads.at(x, y) * 24) + (land.at(x, y) ? owner[Math.floor(y / CELL) * land.across + Math.floor(x / CELL)] === own ? 2.5 : 14 : 0);
      }
      return cost;
    };
    /** and what stands there now. */
    const crossing = (tie: Tie, near: Near) => {
      const { a, b, box } = tie;
      let cost = 0;
      for (const i of near.boxes) cost += through(tie, i);
      if (cost > 30 * tie.steps) cost += WRONG; // more than half of it is hidden
      for (const line of near.ties) if (line.box[0] <= box[2] && box[0] <= line.box[2] && line.box[1] <= box[3] && box[1] <= line.box[3] && meet(a, b, line.a, line.b)) cost += 130;
      return cost;
    };
    /** How many steps of a tie lie under a box. */
    const under = ([x0, y0, x1, y1]: Rect, { a, b, steps }: Tie) => {
      let hidden = 0;
      for (let k = 0; k <= steps; k += 1) { const x = a[0] + (b[0] - a[0]) * k / steps, y = a[1] + (b[1] - a[1]) * k / steps; if (x > x0 && x < x1 && y > y0 && y < y1) hidden += 1; }
      return hidden;
    };
    /** A block or a name must not lie on another block's tie, least of all along it. */
    const tied = (r: Rect, ties: Tie[]) => { let cost = 0; for (const line of ties) if (lies(r, line)) cost += under(r, line) > line.steps * 0.4 ? WRONG : 120; return cost; };

    /** What it costs a name to lie on the line of its own block: the more of it is hidden the more, and very much where too little is left to be seen. */
    const veiled = (r: Rect, tie: Tie) => {
      if (!lies(r, tie)) return 0;
      const { steps } = tie, hidden = under(r, tie);
      return 90 + hidden * 20 + (hidden * 2 > steps || (steps - hidden) * CELL < 10 ? WRONG : 0);
    };

    /** Whether a sign or a dot that stands there for good is in the way, */
    const stuck = (r: Rect, who: number, air: number) => { for (let i = 0; i < always; i += 1) if (taken.who[i] !== who && taken.meets(i, r, air)) return true; return false; };
    /** or a block or a name that stands there now. The one that was in the way last time is asked first. */
    const barred = (one: Stand | Spot, near: Near, air: number) => {
      const { rect, foe } = one;
      if (foe && ((foe.seat && clash(rect, foe.seat.rect, air)) || (foe.spot && clash(rect, foe.spot.rect, air)))) return true;
      for (const i of near.boxes) if (taken.meets(i, rect, air)) { one.foe = order[taken.who[i]!]; return true; }
      return false;
    };

    /** What it costs to lie on others. No search goes on from there, so with a `limit` it is only asked whether. */
    const crowd = (one: Stand | Spot, near: Near, air: number, limit: number) => {
      if (limit <= NEVER) return barred(one, near, air) ? Infinity : 0;
      let cost = 0;
      for (const i of near.boxes) if (taken.meets(i, one.rect, air)) cost += NEVER + taken.over(i, one.rect);
      return cost;
    };

    /** What it costs to stand elsewhere than before, for a block (0) or a name (1). A few pixels are no move: a block has grown by a row. */
    const stirred = (pin: Pin, part: 0 | 1, [x, y]: Point) => {
      const was = still ? pin.stood[part] : null;
      if (!was) return 0;
      const far = Math.hypot(x - was[0], y - was[1]);
      return far < 3 ? 0 : Math.min(STRAY, STIR + far * 2);
    };
    const event = (pin: Pin) => pin.id.startsWith('event');
    /** The greatest places, and where every place with a block truly lies. */
    const greatest = (pin: Pin) => pin.rank < 12.5 && !pin.mute && !!pin.plate;
    const homes = order.map((pin) => pin.plate ? { x: seen(pin.true)[0], great: greatest(pin), id: pin.id, beside: pin.beside } : null);
    /** Two neighbours whose blocks have changed sides, west for east, would each be read as the other, and worst of all where they share one island. */
    const rivals = homes.map((home, who) => order.filter((pin, i) => {
      const other = homes[i];
      return home && other && i !== who && !event(pin) && Math.abs(home.x - other.x) >= 12 && (home.beside === other.id || home.great || other.great);
    }));
    const swapped = (rect: Rect, who: number) => {
      const home = homes[who]!, middle = (rect[0] + rect[2]) / 2;
      let cost = 0;
      for (const { no, seat } of rivals[who]!) {
        const other = homes[no]!;
        if (!seat || (home.x - other.x) * (middle - (seat.rect[0] + seat.rect[2]) / 2) > 0) continue;
        if (home.beside === other.id) cost += 3000; else if (apart(seat.rect, rect) < 140) cost += 700;
      }
      return cost;
    };
    const shoresSeen = order.filter(({ plate }) => plate).flatMap((pin) => pin.points.slice(0, Math.max(1, pin.shored)).map((point) => ({ who: pin.no, at: seen(point) })));
    const standing = new Map<Pin, Choice<Stand>>();
    /** Every way a block could stand at its shore points inside the window, cheapest first as far as the lines and the land go; or `only` where it stood. */
    const standsOf = (pin: Pin, most: number, only = false): Choice<Stand> => {
      const known = standing.get(pin);
      if (known) return known;
      const size = pin.size.plate, own = pin.soil, shore = pin.points.slice(0, pin.shored).some(shows), found: Stand[] = [];
      pin.points.forEach((point, moor) => {
        if ((moor === pin.shored && shore) || !shows(point)) return;
        const at = seen(point), [, , like = 180, above = 0] = pin.shores?.[moor] ?? [];
        const look = (way: number, far: number, u: Point, off: Point) => {
          const rect = boxAt([at[0] + off[0], at[1] + off[1]], size);
          if (!inside(rect) || stuck(rect, pin.no, AIR)) return;
          // The greatest places are what the eye starts from: they stay close to their own shore.
          let fixed = (far * 1.1 + Math.max(0, far - 17) * 1.2 + Math.max(0, far - 17) ** 2 * 0.055) * (pin.rank < 12.5 ? 3 : 1) + turn(way, like) * 0.22 + moor * 90 + (close || rect[3] > at[1] ? 0 : above);
          if (fixed >= most) return;
          fixed += strokes.under(grown(rect, 1)) * 25 + threads.under(grown(rect, 1)) * 5 + thin.under(rect) * 0.4 + land.under(rect) * (pin.wary ? 0.45 : 0.16);
          if (fixed >= most) return;
          // Without a line it is taken for the block of the land it lies on, or of the land it is as near to as to its own.
          if (far <= 9 && !event(pin)) fixed += onOthers(rect, pin) > 32 ? WRONG : onOthers(grown(rect, 5), pin) ? 300 : 0;
          if (!pin.wary) fixed += Math.min(2000, foreign(rect, land, own) * 0.6) + (foreign(grown(rect, clear), bare, own) || lone.some(({ rect: dot, partner }) => partner !== pin.id && apart(rect, dot) < clear * 0.75) ? 1200 : 0);
          if (fixed < most) found.push({ order: found.length, moor, far, off, rect, tie: tieOf(at, [at[0] + u[0] * far, at[1] + u[1] * far], pin.no), fixed });
        };
        if (!only) for (const far of pin.wary ? FAR : fars) for (const way of WAYS) { const u = HEADINGS.get(way)!, k = reach(u, size, far); look(way, far, u, [Math.round(u[0] * k), Math.round(u[1] * k)]); }
        // Where it stood is one more, though the block may have grown or shrunk by a row since.
        const was = still && moor === (pin.plain?.stands ?? pin.stands) ? pin.stood[0] : null;
        if (was) { const off: Point = [was[0] - at[0], was[1] - at[1]], long = Math.hypot(...off) || 1, u: Point = [off[0] / long, off[1] / long], far = long - reach(u, size, 0); if (far >= 2) look((Math.atan2(u[0], -u[1]) * 180 / Math.PI + 360) % 360, far, u, off); }
      });
      const all: Choice<Stand> = { list: found.sort((a, b) => a.fixed - b.fixed), around: found.reduce<Rect>((box, { rect, tie }) => join(box, join(rect, tie.box)), found[0]?.rect ?? [0, 0, 0, 0]), by: OTHERS };
      if (!only) standing.set(pin, all);
      return all;
    };
    /** What it costs a block to stand here now; null if that is `limit` or more. Lines and other blocks cost most, then a long tie, then a tie
     *  that crosses something. */
    const priceSeat = (pin: Pin, stand: Stand, limit = Infinity, near = nearby(join(stand.rect, stand.tie.box), OTHERS, pin.no)): Seat | null => {
      const { far, rect, tie } = stand, who = pin.no;
      let cost = stand.fixed + crowd(stand, near, AIR, limit);
      if (cost >= limit || (cost += tied(rect, near.ties) + hides(rect, near)) >= limit) return null;
      for (const i of near.boxes) if (taken.as[i] === NAME && taken.apart(i, rect, OTHERS) < OTHERS) cost += pin.late && ended ? BESIDE_NAME : 1200;
      // Nearer to a neighbour's shore than to its own, it would be read as the neighbour's.
      if (far > 17) {
        if (stand.strays === undefined) {
          [stand.strays, stand.astray] = [0, false];
          for (const other of shoresSeen) {
            if (other.who === who) continue;
            const gap = Math.hypot(Math.max(rect[0] - other.at[0], 0, other.at[0] - rect[2]), Math.max(rect[1] - other.at[1], 0, other.at[1] - rect[3]));
            if (gap < Math.min(far, 30) - 8) stand.strays += 1;
            stand.astray ||= gap < far - 8 && homes[other.who]!.great;
          }
          stand.beyond = greatest(pin) && foreign(grown(rect, Math.min(far, 40) - 8), land, pin.soil) > 0;
        }
        cost += stand.strays * 60;
        if (stand.astray && greatest(pin)) cost += 300;
        if (stand.beyond) cost += 200;
      }
      cost += swapped(rect, who) + stirred(pin, 0, [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2]);
      if (cost < limit && far > 9) cost += (stand.toll ??= tollOf(tie, pin.soil)) + crossing(tie, near);
      return cost >= limit ? null : { stand, moor: stand.moor, off: stand.off, rect, cost, tie: far > 9 ? tie : null };
    };
    /** The most that a block may cost before it is rather left out. */
    const mostOf = (pin: Pin) => pin.late && ended ? LATE : Math.min(greatest(pin) ? 7000 : 3000, out(pin) + left(pin));
    /** The best spots for a block, one after another, cheapest first. What the other blocks and names do to a spot is looked at only when
     *  nothing cheaper is left. */
    function* seats(pin: Pin): Generator<Seat, void> {
      const most = mostOf(pin), { list: stands, around, by } = standsOf(pin, most), near = nearby(around, by, pin.no), found: Seat[] = [];
      let next = 0;
      for (let given = 0; ended || given < MANY; given += 1) {
        for (; next < stands.length && (!found.length || stands[next]!.fixed <= found[0]!.cost); next += 1) {
          const seat = priceSeat(pin, stands[next]!, most, near);
          if (!seat) continue;
          let i = found.length;
          while (i > 0 && (found[i - 1]!.cost > seat.cost || (found[i - 1]!.cost === seat.cost && found[i - 1]!.stand.order > seat.stand.order))) i -= 1;
          found.splice(i, 0, seat);
        }
        if (!found.length) return;
        yield found.shift()!;
      }
    }
    const best = (pin: Pin) => pin.plate ? seats(pin).next().value ?? null : null;
    /** What stands in the middle of the window is what the reader came to see. */
    const amid = close ? order.filter((pin) => !pin.mute && !event(pin)).map((pin) => { const [x, y] = seen(pin.points.at(-1)!); return { id: pin.id, far: Math.hypot(x - (open.left + open.right) / 2, y - (open.top + open.bottom) / 2) }; }).filter(({ far }) => far < 90).sort((a, b) => a.far - b.far)[0]?.id : undefined;
    /** Only a tip of it reaches into the window: a block there would crowd out what the window shows, so it comes if it finds a good spot. */
    const beyond = (pin: Pin) => pin.rank < 12.5 && !pin.mute && pin.id !== chosen && pin.id !== amid && !shows(pin.true);
    /** Its name goes only if there is truly no spot for it: every place with a block, and up close every place. */
    const vital = (pin: Pin) => !pin.mute && !event(pin) && !beyond(pin) && (close || !!pin.plate || !!pin.must || pin.id === chosen);
    /** What it costs to leave a name out, and a block. Far off, a small island whose name finds no room is better shown by its cross
     *  than by a block on a long tie that nobody can put a name to. What was there a moment ago is not dropped for a small gain. The name of the
     *  open place weighs more than all others together. */
    const left = (pin: Pin) => pin.id === chosen && !!pin.name ? 40000 : beyond(pin) ? 900 : (still && pin.stood[1] && vital(pin) ? STRAY : 0) + (pin.sure ? 2600 : pin.mute ? pin.must ? 9000 : pin.id.startsWith('year') ? 160 : 45 : event(pin) ? 150 : pin.id === amid ? 6000 : close ? (pin.plate ? 2500 : 900) : pin.rank < 12.5 ? 10000 : pin.rank < 21 ? 6000 - pin.rank * 160 : pin.plate ? w < SMALL ? 900 : 1400 : pin.must ? 900 : 45);
    const out = (pin: Pin) => !pin.plate ? 0 : beyond(pin) ? 600 : (still && pin.stood[0] ? STRAY : 0) + (event(pin) ? 900 : pin.rank < 12.5 || pin.id === chosen || pin.id === amid ? 8000 : 0);
    /** What it costs a name to stand where it would be read as belonging to something else. */
    const misread = (pin: Pin, spot: Spot, plate: Rect | null, near: Near) => {
      const { rect } = spot, own = plate ?? pin.mark ?? pin.cross, clear = pin.mute && pin.must ? 3 : event(pin) ? 8 : OTHERS;
      const off = own ? apart(rect, own) : 0;
      if (spot.dots === undefined) {
        spot.dots = 0;
        if (!pin.mute && !pin.must && own) for (let i = 0; i < always; i += 1) if (taken.as[i] === DOT && taken.who[i] !== pin.no && taken.apart(i, rect, 30) <= off + 1) spot.dots += 120;
      }
      let cost = spot.dots;
      for (const i of near.boxes) {
        const as = taken.as[i];
        if (as === SIGN) continue;
        // Another name nearer to its mark than its own would be read as its name.
        if (as === NAME) { if (!pin.mute && own && off > 1 && taken.apart(i, own, off - 1) < off - 1) cost += 160; } else if (taken.apart(i, rect, clear) < clear) cost += pin.mute ? 150 : 1200;
      }
      return cost;
    };
    /** The most that a name may cost before it is rather left out. The name of one of the greatest places may even lie across the lines. */
    const dearest = (pin: Pin) => pin.id === chosen ? 6000 : pin.sure || pin.id === amid ? 2000 : pin.rank < 12.5 && !pin.mute && !beyond(pin) ? 6000 : w < SMALL && pin.must && !pin.mute ? 2000 : vital(pin) || (pin.mute && pin.must) ? 700 : pin.mute ? 420 : 110;
    /** Every spot for a name beside this stand of its block, or beside the dot, cheapest first as far as the lines and the land go. */
    const spotsOf = (pin: Pin, stand: Stand | null): Choice<Spot> => {
      const plate = stand?.rect ?? null, dot = pin.mark, cross = plate ? null : pin.cross, most = dearest(pin), found: Spot[] = [];
      let [size, brief] = [pin.size.name, false];
      /** `base` is what the way it stands from its block costs. */
      const look = (x: number, y: number, base: number, start?: Point) => {
        const middle: Point = [Math.round(x), Math.round(y)], rect = boxAt(middle, size);
        if (brief) base += TAIL;
        if (base >= most || !inside(rect) || stuck(rect, pin.no, 2) || (plate && clash(rect, plate, 0)) || (dot && clash(rect, dot, 0)) || (cross && clash(rect, cross, 0))) return;
        let fixed = base + strokes.under(rect) * 4 + threads.under(rect) * (pin.over ? 0.04 : pin.middles.length ? 1 : 0.8) + thin.under(rect) * 0.15 + land.under(rect) * (plate ? 0.13 : 0.05);
        if (fixed >= most) return;
        if (!pin.mute) fixed += foreign(rect, land, pin.soil) * 0.8 + Math.min(300, foreign(grown(rect, 9), land, pin.soil) * 0.9);
        if (fixed >= most) return;
        const tie = start ? tieOf(start, [Math.max(rect[0], Math.min(rect[2], start[0])), Math.max(rect[1], Math.min(rect[3], start[1]))], pin.no) : null;
        found.push({ order: found.length, middle, rect, fixed, brief, own: stand && stand.far > 9 ? veiled(rect, stand.tie) : 0, tie });
      };
      const all = () => {
        if (pin.middles.length) pin.middles.forEach((point, i) => { const [x, y] = seen(point); for (const [dx, dy] of [[0, 0], [0, -14], [0, 14], [-18, 0], [18, 0], [0, 28], [0, -28]] as const) look(x + dx, y + dy, i * 12 + (i > 2 ? 400 : 0) + Math.hypot(dx, dy) * 0.6); });
        else if (eye!.view.width <= (pin.id === chosen ? Infinity : pin.within ?? Infinity)) {
          const beside = (rect: Rect, more: number, fars: number[], like: number, start?: Point) => {
            const [x, y, own] = [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2, [rect[2] - rect[0], rect[3] - rect[1]] as Point];
            for (const far of fars) for (const way of WAYS) {
              const u = HEADINGS.get(way)!;
              if (far <= 9) {
                // Close by, a name lines up with an edge or with the middle of its block.
                if (way % 90) continue;
                const aside = Math.abs(u[0]) > 0.5;
                const slide = (aside ? own[1] - size[1] : own[0] - size[0]) / 2;
                for (const s of Math.abs(slide) < 3 ? [0] : [0, -slide, slide]) look(x + u[0] * ((own[0] + size[0]) / 2 + far) + (aside ? 0 : s), y + u[1] * ((own[1] + size[1]) / 2 + far) + (aside ? s : 0), more + far * 0.9 + turn(way, like) * 0.16 + (s ? 4 : 0));
                continue;
              }
              // The two boxes stand clear of each other: grow one by the other and leave through its edge.
              const k = reach(u, [own[0] + size[0], own[1] + size[1]], far);
              look(x + u[0] * k, y + u[1] * k, more + far * 0.9 + turn(way, like) * 0.16, start);
            }
          };
          const at = seen(pin.points[stand?.moor ?? pin.moor]!), off = stand?.off;
          const like = pin.side ?? (off ? (Math.abs(off[0]) > Math.abs(off[1]) * 0.8 ? (off[0] < 0 ? 270 : 90) : off[1] < 0 ? 0 : 180) : pin.shores?.[0]?.[2] ?? 90);
          if (plate) beside(plate, 0, [3, 7], like);
          else if (!pin.plate && dot) beside(dot, 0, pin.id === chosen || (!pin.town && (pin.must || close)) ? tieFars : pin.town ? [4, 10, 20, 34] : [4, 9], like, [(dot[0] + dot[2]) / 2, (dot[1] + dot[3]) / 2]);
          else if (cross) beside(cross, 20, tieFars, like, [(cross[0] + cross[2]) / 2, (cross[1] + cross[3]) / 2]);
          else if (at[0] > open.left && at[0] < open.right && at[1] > open.top && at[1] < open.bottom && (close || pin.id === chosen)) beside(boxAt(at, [6, 6]), 20, [6, 9, 16, 30], like);
          if (plate && dot) beside(dot, 24, [4, 9], like);
        }
      };
      all();
      if (pin.size.brief) { [size, brief] = [pin.size.brief, true]; all(); }
      const own = plate ?? dot ?? cross;
      return {
        list: found.sort((a, b) => a.fixed - b.fixed), around: found.reduce<Rect>((box, { rect, tie }) => join(box, tie ? join(rect, tie.box) : rect), own ?? found[0]?.rect ?? [0, 0, 0, 0]),
        by: found.reduce((most, { rect }) => own ? Math.max(most, apart(rect, own)) : most, OTHERS),
      };
    };
    /** What it costs a name to stand here now; Infinity if that is `limit` or more. */
    const priceName = (pin: Pin, plate: Rect | null, spot: Spot, limit: number, near: Near): number => {
      const { rect, tie } = spot;
      let cost = spot.fixed + crowd(spot, near, 2, limit);
      if (cost >= limit || (cost += tied(rect, near.ties) + struck(rect, near)) >= limit) return Infinity;
      // A name that may only be there at little cost is not left out for having to move.
      cost += misread(pin, spot, plate, near) + spot.own + stirred(pin, 1, spot.middle) * Math.min(1, dearest(pin) / 700);
      if (tie && cost < limit) cost += (spot.toll ??= tollOf(tie, pin.soil)) + crossing(tie, near);
      return cost;
    };
    const nearName = (pin: Pin, own: Rect | null, { rect, tie }: Spot) => nearby(join(tie ? join(rect, tie.box) : rect, own ?? rect), Math.max(OTHERS, own ? apart(rect, own) : 0), pin.no);
    /** The spots of names that have no block beside them. */
    const alone = new Map<Pin, Choice<Spot>>();
    /** The best spot for a name beside this block, or beside the dot, if there is one that costs less than `most`. */
    const nameSpot = (pin: Pin, seat: Seat | null, most = Infinity): { spot: Spot; cost: number } | null => {
      let spots = seat ? seat.stand.spots ??= spotsOf(pin, seat.stand) : alone.get(pin);
      if (!spots) alone.set(pin, spots = spotsOf(pin, null));
      const { list, around, by } = spots;
      let [best, least] = [null as Spot | null, Math.min(most, dearest(pin))];
      if (!list.length || list[0]!.fixed > least) return null;
      const near = nearby(around, by, pin.no);
      for (const spot of list) {
        if (spot.fixed > least) break;
        const cost = priceName(pin, seat?.rect ?? null, spot, least + 1e-9, near);
        if (cost < least || (best && cost === least && spot.order < best.order)) [best, least] = [spot, cost];
      }
      return best && { spot: best, cost: least };
    };
    const free = (pin: Pin) => { taken.drop(pin.no, always); lines = lines.filter(({ who }) => who !== pin.no); pin.seat = pin.spot = null; };
    const sit = (pin: Pin, seat: Seat | null) => {
      pin.seat = seat;
      if (!seat) return;
      taken.add(seat.rect, pin.no, event(pin) ? SIGN : BLOCK);
      if (seat.tie) lines.push(seat.tie);
    };
    const call = (pin: Pin, spot: Spot | null) => {
      pin.spot = spot;
      if (!spot) return;
      const { rect } = spot, dot = pin.plate ? pin.seat ? null : pin.cross : pin.mark;
      taken.add(rect, pin.no, pin.mute ? SIGN : NAME);
      if (!pin.mute && dot) { const a: Point = [(dot[0] + dot[2]) / 2, (dot[1] + dot[3]) / 2]; lines.push(spot.tie ?? (spot.lead ??= tieOf(a, [Math.max(rect[0], Math.min(rect[2], a[0])), Math.max(rect[1], Math.min(rect[3], a[1]))], pin.no))); }
    };
    /** A block and its name choose together, so that a block does not take a spot where its name has no room. */
    const both = (pin: Pin) => {
      if (!pin.name) return sit(pin, best(pin));
      let [chosen, least] = [null as null | { seat: Seat; spot: Spot | null }, out(pin) + left(pin)];
      if (pin.plate) for (const seat of seats(pin)) {
        if (seat.cost >= least) break;
        // Only a name that costs less than what is left can make this seat the best one.
        const name = nameSpot(pin, seat, least - seat.cost + 1) ?? (seat.cost + left(pin) < least ? nameSpot(pin, seat) : null), cost = seat.cost + Math.min(name?.cost ?? Infinity, left(pin));
        if (cost < least) [chosen, least] = [{ seat, spot: name?.spot ?? null }, cost];
      }
      sit(pin, chosen?.seat ?? null);
      call(pin, chosen ? chosen.spot : nameSpot(pin, null)?.spot ?? null);
    };
    /** The one of these that is nearest to where it stood before, if that is no more than a few pixels away. */
    const nearest = <T extends { rect: Rect }>(list: T[], [x, y]: Point) => {
      let [found, least] = [null as T | null, 12];
      for (const one of list) { const { rect } = one, far = Math.hypot((rect[0] + rect[2]) / 2 - x, (rect[1] + rect[3]) / 2 - y); if (far < least) [found, least] = [one, far]; }
      return found;
    };
    /** Set a block and its name down where they stood, as far as they still may stand there. True if neither of them wants a place. */
    const stay = (pin: Pin) => {
      const [block, tag] = pin.stood;
      if (pin.plate && block) {
        const stand = nearest(standsOf(pin, mostOf(pin), true).list, block);
        if (stand) sit(pin, priceSeat(pin, stand, Math.min(mostOf(pin), WRONG)));
      }
      if (pin.name && tag && (pin.seat || !block)) {
        let spots = pin.seat ? pin.seat.stand.spots ??= spotsOf(pin, pin.seat.stand) : alone.get(pin);
        if (!spots) alone.set(pin, spots = spotsOf(pin, null));
        const spot = nearest(spots.list, tag);
        const most = Math.min(dearest(pin), WRONG);
        if (spot && priceName(pin, pin.seat?.rect ?? null, spot, most, nearName(pin, pin.seat?.rect ?? pin.mark ?? pin.cross, spot)) < most) call(pin, spot);
      }
      return (!pin.plate || !!pin.seat) && (!pin.name || !!pin.spot);
    };
    /** Those that may come late look for room between the rest, which stays where it is. The signs whose spot that changes, each with its new one. */
    let ended = false;
    /** It stands near enough, hides no line that ties something to its shore, and its own line runs through no name and is not hidden either. */
    const isClear = (pin: Pin, { rect, tie, stand }: Seat) => {
      if (stand.far > REACHED) return false;
      const near = nearby(join(rect, tie?.box ?? rect), OTHERS, pin.no);
      return tied(rect, near.ties) < WRONG && (!tie || (crossing(tie, near) < WRONG && !near.boxes.some((i) => taken.as[i] === NAME && through(tie, i))));
    };
    const seatLate = () => {
      const late = order.filter((pin, i) => pin.late && !kept[i]!.seat);
      if (!late.length) return null;
      restore();
      ended = true;
      // The signs of the years before give way to them, and take what is left.
      const older = order.flatMap((pin) => event(pin) && !pin.late && pin.seat ? [{ pin, seat: pin.seat }] : []);
      for (const { pin } of older) free(pin);
      for (const pin of late) {
        standing.delete(pin);
        for (const seat of seats(pin)) if (isClear(pin, seat)) { sit(pin, seat); break; }
      }
      for (const { pin, seat } of older) sit(pin, priceSeat(pin, seat.stand, mostOf(pin)) ?? best(pin));
      return new Map([...late, ...older.map(({ pin }) => pin)].map((pin) => [pin, pin.seat]));
    };
    const price = (pin: Pin) => {
      const { seat, spot } = pin;
      const block = !pin.plate ? 0 : seat ? priceSeat(pin, seat.stand)?.cost ?? NEVER : !pin.points.some((point) => inside(boxAt(seen(point), [0, 0]))) ? 0 : out(pin);
      return block + (!pin.name ? 0 : spot ? priceName(pin, seat?.rect ?? null, spot, Infinity, nearName(pin, seat?.rect ?? pin.mark ?? pin.cross, spot)) : left(pin));
    };
    // The greatest places choose first, with their names; then the other blocks; then the other names. Each looks again, now that it knows
    // where the rest stand. Then whatever still pays most goes first and its neighbours after it. The picture that costs least is kept.
    const first = order.filter((pin) => pin.rank < 10 || vital(pin)), rest = order.filter((pin) => !first.includes(pin));
    let [kept, least, costs] = [[] as { seat: Seat | null; spot: Spot | null }[], Infinity, [] as number[]];
    const prices = () => order.map(price), total = (list: number[]) => list.reduce((sum, cost) => sum + cost, 0), picture = () => order.map(({ seat, spot }) => ({ seat, spot }));
    const keep = (list = prices()) => { const cost = total(list); if (cost >= least) return false; [kept, least, costs] = [picture(), cost, list]; return true; };
    const restore = (to = kept) => { [taken.length, lines] = [always, []]; order.forEach((pin, i) => { sit(pin, to[i]!.seat); call(pin, to[i]!.spot); }); };
    /** Take the best that was found so far, */
    const take = () => { alone.clear(); order.forEach((pin, i) => {
      const { seat } = kept[i]!;
      if (seat) pin.moor = seat.moor;
    }); };
    /** and show it, or another picture. */
    const show = (list = kept, whole = true, late: Map<Pin, Seat | null> | null = null) => {
      // Glide from the old spot to the new one, so that the eye can follow a block that moves.
      for (const pin of pins.values()) [pin.from, pin.to] = [pin.shown, [null, null]];
      order.forEach((pin, i) => {
        const { seat, spot } = list[i]!;
        pin.plain = undefined;
        pin.stands = seat?.moor ?? pin.moor;
        const base = seen(pin.middles[0] ?? pin.points[pin.stands]!);
        pin.to = [seat?.off ?? null, spot && [spot.middle[0] - base[0], spot.middle[1] - base[1]]];
        pin.stood = [seat && [(seat.rect[0] + seat.rect[2]) / 2, (seat.rect[1] + seat.rect[3]) / 2], spot && spot.middle];
        if (spot) { pin.brief = spot.brief; pin.name?.toggleAttribute('data-brief', pin.brief); }
        if (spot) pin.crosses = strokes.under(spot.rect) + threads.under(spot.rect) + thin.under(spot.rect) > 0;
        pin.name?.toggleAttribute('data-over', pin.crosses);
        if (!late?.has(pin)) return;
        pin.plain = { stands: pin.stands, block: pin.to[0] };
        const other = late.get(pin)!;
        [pin.stands, pin.to] = [other?.moor ?? pin.stands, [other?.off ?? null, pin.to[1]]];
      });
      stoodAt = still || (whole && rounds) ? here : '';
      began = last = calm() || fresh ? 0 : performance.now();
      if (list === kept) fresh = false;
      cancelAnimationFrame(gliding);
      glide();
    };
    /** Leave everything where it stands, unless something has grown over it, and give what has no place yet the best spot between the rest: the places
     *  at once, dates and other small things only when years have run on for a while. True if that changed anything. */
    const blockAndName = (pin: Pin): Pin['to'] => pin.plain ? [pin.plain.block, pin.to[1]] : pin.to;
    const fill = () => {
      const long = performance.now() - behind > 300;
      const lost = order.filter((pin) => {
        const stands = pin.plain?.stands ?? pin.stands, at = seen(pin.points[stands]!), base = pin.middles[0] ? seen(pin.middles[0]) : at, [block, tag] = blockAndName(pin);
        const boxOf = (from: Point, off: Point | null, size: Point) => { const rect = off && boxAt([from[0] + off[0], from[1] + off[1]], size); return rect && inside(rect, 0) && !stuck(rect, pin.no, 0) && !nearby(rect, 0, pin.no).boxes.length ? rect : null; };
        const plate = pin.plate ? boxOf(at, block, pin.size.plate) : null, name = pin.name && (plate || !pin.plate || !block) ? boxOf(base, tag, nameSize(pin)) : null;
        if (plate) {
          const end: Point = [Math.max(plate[0], Math.min(plate[2], at[0])), Math.max(plate[1], Math.min(plate[3], at[1]))], far = Math.hypot(end[0] - at[0], end[1] - at[1]), tie = tieOf(at, end, pin.no);
          sit(pin, { stand: { order: 0, moor: stands, far, off: block!, rect: plate, tie, fixed: 0 }, moor: stands, off: block!, rect: plate, cost: 0, tie: far > 9 ? tie : null });
        }
        if (name) call(pin, { order: 0, middle: [base[0] + tag![0], base[1] + tag![1]], rect: name, fixed: 0, brief: pin.brief, own: 0, tie: null });
        return (pin.plate && !plate) || (pin.name && !name);
      });
      let changed = false;
      for (const pin of lost) {
        const { seat, spot } = pin, [block, tag] = blockAndName(pin);
        const lifted = (pin.plate && block && !seat) || (pin.name && tag && !spot);
        if (!long && !lifted && !vital(pin)) continue;
        if (seat) call(pin, nameSpot(pin, seat, left(pin))?.spot ?? null); else { free(pin); both(pin); }
        changed ||= pin.seat ? pin.seat !== seat : !!pin.plate && !!block;
        changed ||= pin.spot ? pin.spot !== spot : !!pin.name && !!tag;
      }
      return changed;
    };
    /** How many blocks and names that ought to be there are not, or stand where one of the greatest places would be misread. */
    const missing = () => kept.reduce((sum, { seat, spot }, i) => sum + (vital(order[i]!) ? Number(!!order[i]!.plate && !seat) + Number(!!order[i]!.name && !spot) + Number(!!seat && seat.cost > 900 && greatest(order[i]!)) : 0), 0);
    settled = { ...eye.view };
    stale = false;
    const again = JSON.stringify([eye.view, eye.frame, open, blocked, chosen, drawn, order.map(({ id, size }) => [id, size])], (_, v: unknown) => typeof v === 'number' ? Math.round(v * 1e3) / 1e3 : v);
    const remember = (done: boolean) => { if (!rounds) return; memory.set(again, { kept, done }); if (memory.size > 40) memory.delete(memory.keys().next().value!); };
    const known = still ? undefined : memory.get(again);
    order.forEach(free);
    let homeless: Pin[] | null = null;
    const blank = [...pins.values()].every(({ to }) => !to[0] && !to[1]);
    waiting = 0;
    if (!known?.done) {
      if (!blank && rounds) { if (fill()) show(picture(), false); order.forEach(free); }
      yield false;
    }
    // Whoever comes back to a view finds it as it was. Where the view never changed, what stands there now counts for more.
    if (known) { kept = known.kept; restore(); least = Infinity; keep(); }
    else {
      // Where only the year is new, start from what stands there: an empty map would be filled in another way.
      if (still) {
        homeless = [...first, ...rest].filter((pin) => { const stays = stay(pin); if (!stays && pin.id === chosen) { free(pin); both(pin); } return !stays; });
        yield false;
        for (const pin of homeless) { free(pin); both(pin); yield false; }
        keep();
      } else {
        for (const pin of first) { both(pin); yield false; }
        for (const pin of rest) { sit(pin, best(pin)); yield false; }
        for (const pin of rest) call(pin, pin.name ? nameSpot(pin, pin.seat)?.spot ?? null : null);
        keep();
      }
      // What stands well where it stood is not looked at again: that saves half the time, and it would only be moved for little.
      for (let round = 0; round < rounds; round += 1) { for (const pin of homeless ?? order) { free(pin); both(pin); yield false; } keep(); }
      if (rounds) {
        restore();
        const tried = new Set<string>();
        for (let turn = 0; turn < 40; turn += 1) {
          const dear = order.map((pin, i) => ({ pin, cost: costs[i]! })).filter(({ pin }) => !tried.has(pin.id)).sort((x, y) => y.cost - x.cost)[0];
          if (!dear || dear.cost < (still ? 400 : 60)) break;
          const { pin } = dear, from = seen(pin.points[0]!);
          tried.add(pin.id);
          const near = order.filter((other) => other !== pin && (other.seat || other.spot) && Math.min(other.seat ? away(from, other.seat.rect) : Infinity, other.spot ? away(from, other.spot.rect) : Infinity) < 110);
          // It takes the spot it would have if it stood alone. Neighbours that are not in its way stay; the others look again.
          const stood = near.map(({ seat, spot }) => ({ seat, spot }));
          [pin, ...near].forEach(free);
          both(pin);
          const own = [pin.seat?.rect, pin.spot?.rect].filter((rect) => !!rect);
          const moved = near.filter((other, i) => {
            const { seat, spot } = stood[i]!, boxes = [seat?.rect, spot?.rect].filter((rect) => !!rect);
            if (boxes.some((box) => tied(box, lines.filter(({ who }) => who !== other.no)) || own.some((rect) => clash(box, rect, 2)))) return true;
            sit(other, seat);
            call(other, spot);
            return false;
          });
          for (const one of moved) both(one);
          yield false;
          for (const one of moved) { free(one); both(one); }
          if (keep()) tried.clear(); else restore();
          yield false;
        }
      }
    }
    take();
    const done = known?.done || !missing();
    remember(done);
    if (!rounds || done) { element.removeAttribute('data-seeking'); behind = 0; return show(kept, true, seatLate()); }

    // Something found no room. Go on looking. What is there stays as it is until the end, so that nothing leaves its place only to come back;
    // but if there is nothing yet, show what has been found. A few neighbours at a time are lifted off and set down again in another order.
    // The dice are the same every time, so the same view always ends the same.
    if (blank) { show(kept, false); yield true; }
    const [before, was] = [least, kept];
    let seed = 7;
    const dice = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    let [cost, idle, now] = [least, 0, costs];
    const homeward = order.map((pin) => seen(pin.points[0]!));
    restore();
    const nameless = () => order.some((pin, i) => pin.rank < 12.5 && vital(pin) && !!pin.name && !kept[i]!.spot);
    for (let tries = 0; missing() && (tries < AGAIN || (tries < DEEP && (!still || nameless()))); tries += 1, yield false) {
      const dear = order.map((pin, i) => ({ pin, cost: now[i]! })).filter((one) => one.cost > 60);
      if (!dear.length) continue;
      const [one, two] = [dear[dice(dear.length)]!, dear[dice(dear.length)]!], { pin } = one.cost > two.cost ? one : two, from = homeward[pin.no]!;
      const far = homeward.map(([x, y]) => Math.hypot(x - from[0], y - from[1]));
      const group = order.filter((other) => other.seat || other.spot || other === pin).sort((a, b) => far[a.no]! - far[b.no]!).slice(0, 3 + dice(6));
      for (let i = group.length - 1; i > 0; i -= 1) { const j = dice(i + 1); [group[i], group[j]] = [group[j]!, group[i]!]; }
      const stood = picture();
      group.forEach(free);
      for (const one of group) both(one);
      for (const one of group) { free(one); both(one); }
      // A picture that is a little worse may lead on to a better one. After a while without any, start again from the best.
      const list = prices(), next = total(list);
      idle = keep(list) ? 0 : idle + 1;
      if (next < cost + dice(300)) [cost, now] = [next, list]; else restore(stood);
      if (idle > 50) { restore(); [cost, idle, now] = [least, 0, costs]; }
    }
    element.removeAttribute('data-seeking');
    behind = 0;
    remember(true);
    // Only a picture that is clearly better is worth a change, and much better if the map lay still.
    if (least < before - (still ? 1500 : 250)) take(); else if (blank) return; else kept = was;
    show(kept, true, seatLate());
  }
  /** Find a place for everything now, and go on afterwards if that was not the end of it. */
  function solve(rounds = 2) {
    work.stop();
    const job = search(rounds);
    for (let step = job.next(); !step.done; step = job.next()) if (step.value) return work.start(job);
  }
  function glide() {
    // Where drawing is slow there is no glide, only the new picture.
    const now = performance.now(), slow = now - last > 70;
    last = now;
    const t = slow ? 1 : Math.min(1, (now - began) / 200), eased = 1 - (1 - t) ** 3;
    for (const pin of pins.values()) pin.shown = pin.to.map((to, i) => { const from = pin.from[i]; return !to || !from ? to : [from[0] + (to[0] - from[0]) * eased, from[1] + (to[1] - from[1]) * eased]; }) as Pin['shown'];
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
      const at = seen(pin.points[pin.stands]!), spot = seen(pin.true, pin.high), [block, tag] = pin.shown;
      pin.line = null;
      const on = ([x, y]: Point) => x > open.left - 1 && x < open.right + 1 && y > open.top - 1 && y < open.bottom + 1;
      pin.rects.dot = put(pin.dot, on(spot) && !(pin.spare && block) ? spot : null, pin.size.dot);
      const here = on(at);
      pin.rects.plate = put(pin.plate, block && here ? [at[0] + block[0], at[1] + block[1]] : null, pin.size.plate);
      const base = pin.middles.length ? seen(pin.middles[0]!) : at;
      pin.rects.name = put(pin.name, tag && (pin.middles.length || here) ? [base[0] + tag[0], base[1] + tag[1]] : null, nameSize(pin));
      const [box, start] = pin.rects.plate ? [pin.rects.plate, at] : !pin.mute && pin.dot && (!pin.plate || (pin.spare && !block)) ? [pin.rects.name, spot] : [null, at];
      if (!box) continue;
      const end: Point = [Math.max(box[0], Math.min(box[2], start[0])), Math.max(box[1], Math.min(box[3], start[1]))];
      const long = Math.hypot(end[0] - start[0], end[1] - start[1]);
      if (long < 9) continue;
      pin.line = [start, end];
      const skip = pin.rects.plate ? 0 : 7 / long;
      d += `M${(start[0] + (end[0] - start[0]) * skip).toFixed(1)} ${(start[1] + (end[1] - start[1]) * skip).toFixed(1)}L${end[0].toFixed(1)} ${end[1].toFixed(1)}`;
      if (pin.rects.plate) ends += `M${(start[0] - 2).toFixed(1)} ${start[1].toFixed(1)}a2 2 0 1 0 4 0a2 2 0 1 0 -4 0`;
    }
    ties.replaceChildren(svg('path', { d, class: 'tbl-tie-under' }), svg('path', { d, class: 'tbl-tie' }), svg('path', { d: ends, class: 'tbl-tie-end' }));
  }
  function light() { for (const [id, pin] of pins) for (const part of parts) pin[part]?.toggleAttribute('data-active', id === pointed || id === chosen); }
  /** Look for better spots once the map has been still for a moment. */
  function settle(wait = 110) { work.start(search(2), wait); }
  /** The same for a new year. While years come faster than places are found, what is new gets its first spot at least every third of a second. */
  function follow(wait: number) {
    const job = search(2);
    if (waiting && performance.now() - waiting > 300) job.next();
    work.start(job, wait);
  }

  return {
    element, set,
    /** `key` says which routes these are, so that the same picture is known again. */
    routes(list: Way[], key: string) { if (key === drawn) return; drawn = key; ways = list.map((way) => ({ ...way, ...laid(way.path) })); stale = true; settle(); },
    /** The open part of the window, and what else stands in it. */
    room(next: Open, others: Rect[]) { [open, blocked] = [next, others]; stale = true; settle(); },
    /** The view has changed. `frame` is the window as the kit measures it. */
    move(view: View, frame: Frame) {
      const was = settled, alike = (other: View | undefined | null) => !!other && (['x', 'y', 'width', 'tilt', 'bearing'] as const).every((key) => Math.abs(view[key] - other[key]) < 1e-6);
      // The same view drawn again, as after the ground was painted, does not put off a search that waits.
      const waits = work.busy && alike(eye?.view);
      eye = new Eye(view, frame);
      place();
      if (waits || (!stale && alike(was))) return;
      // Far enough from the last place of rest that the blocks no longer fit: look again on the way.
      if (was && (Math.abs(Math.log(view.width / was.width)) > 0.3 || Math.hypot(view.x - was.x, view.y - was.y) > view.width * 0.25)) { settled = { ...view }; solve(0); settle(); } else settle();
    },
    settle, solve, follow,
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
    boxes: () => [...pins.values()].map(({ id, rects, line }) => ({ id, ...rects, line })),
    dispose() { work.dispose(); cancelAnimationFrame(gliding); element.remove(); },
  };
}
