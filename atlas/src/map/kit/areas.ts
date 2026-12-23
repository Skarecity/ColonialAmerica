import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { project } from '../../model/projection.ts';
import { WIDE, type Sheet, read } from './relief.ts';
import type { Box } from './view.ts';

/** What the kit needs to know of an area. Anything else in the file is passed on to the designer untouched. */
export interface AreaProperties { place: string; id?: string; holder?: string; holderKind?: 'empire' | 'nation' | 'maroon'; level?: 'documented' | 'inferred' | 'claimed'; note?: string;
  /** The same outline serves for whoever held it and for whoever claimed it. Its paint is asked for twice, once for each. */
  both?: true }
export type Side = 'held' | 'claim';
/** How to paint one area. `soft` is how much of the way from its border to its middle the colour takes to reach full strength: 0
 *  is a hard edge, 1 fades all the way in. A shore is not a border, so nothing fades there. `kind` is any number the designer's GLSL wants to tell areas apart by. */
export interface AreaPaint { color: string; alpha?: number; soft?: number; kind?: number }
export type PaintArea = (area: AreaProperties, side: Side) => AreaPaint;
export type AreaData = FeatureCollection<Polygon | MultiPolygon, AreaProperties>;

/** Areas as a grid the graphics card can look things up in. Each cell holds four bytes: the number of the area that held it, how
 *  far it is from that area's nearest border on land, then the same for the area that claimed it. `soft` is in map units. */
export interface AreaGrid { box: Box; width: number; height: number; cells: Uint8Array; list: { properties: AreaProperties; side: Side; paint: AreaPaint; soft: number; /** From its border to its middle, in map units. */ deep: number }[] }

const CELL = 0.015;
/** Distances to a border are measured up to this many map units. */
export const REACH = 0.4;
/** Two areas may meet where no border was found, as two colonies of one crown do, or an area and the sea. There, all four cells round
 *  a point lie further than this from any border, and the seam between them must not count as one. */
export const SEAM = 1.5 * CELL;
/** Cells by which an area runs past its own shore, so that no gap shows where two surveys of the coast disagree. */
const OVERRUN = 4;
/** How far beyond an outline to look for what lies there, in map units: first just past it, then further off. */
const BEYOND = [0.006, 0.04, 0.08, 0.12];
/** How far from the sea the relief must have a point before it counts as land that no area covers. */
const INLAND = 0.08;
type Point = [x: number, y: number];

/** Rasterise. History rule: ground held and ground claimed are kept apart, so that a claim can never paint over a holder. */
export function gridAreas(data: AreaData, paint: PaintArea, ground: Sheet): AreaGrid {
  const list: AreaGrid['list'] = [{ properties: { place: '' }, side: 'held', paint: { color: '#000000', alpha: 0 }, soft: 0, deep: 0 }];
  const shapes = data.features.map(({ properties, geometry }) => {
    list.push({ properties, side: properties.level === 'claimed' ? 'claim' : 'held', paint: list[0]!.paint, soft: 0, deep: 0 });
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    const rings = polygons.flat().map((ring) => thin(ring.map(([lon, lat]) => project(lon!, lat!))));
    return { claim: properties.level === 'claimed' ? 2 : 0, holder: properties.holder, rings, crossings: levels(rings) };
  });
  /** For each area that serves for both, the number it has as a claim. */
  const twin = new Uint8Array(256);
  data.features.forEach(({ properties }, i) => { if (properties.both) { twin[i + 1] = list.length; list.push({ ...list[i + 1]!, side: 'claim' }); } });
  if (list.length > 256) throw new Error('at most 255 areas');
  const points = shapes.flatMap((shape) => shape.rings.flat());
  const edge = (axis: 0 | 1, sign: 1 | -1) => sign * points.reduce((most, p) => Math.max(most, sign * p[axis]), -Infinity);
  const box: Box = [Math.max(WIDE[0], edge(0, -1) - REACH), Math.max(WIDE[1], edge(1, -1) - REACH), Math.min(WIDE[2], edge(0, 1) + REACH), Math.min(WIDE[3], edge(1, 1) + REACH)];
  const width = Math.max(1, Math.round((box[2] - box[0]) / CELL));
  const height = Math.max(1, Math.round((box[3] - box[1]) / CELL));
  const cells = new Uint8Array(width * height * 4);
  const col = (x: number) => (x - box[0]) / CELL - 0.5;
  const row = (y: number) => (box[3] - y) / CELL - 0.5;

  shapes.forEach(({ claim, rings, crossings }, index) => {
    // An islet can slip between the cells, so mark the cells under its corners too.
    for (const ring of rings) if (ring.length < 24 && ring.every((p) => Math.hypot(p[0] - ring[0]![0], p[1] - ring[0]![1]) < 4 * CELL))
      for (const p of ring) cells[(Math.round(row(p[1])) * width + Math.round(col(p[0]))) * 4 + claim] = index + 1;
    for (let j = 0; j < height; j += 1) {
      const xs = crossings(box[3] - (j + 0.5) * CELL).map(col).sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let i = Math.max(0, Math.ceil(xs[k]!)); i <= Math.min(width - 1, xs[k + 1]!); i += 1) cells[(j * width + i) * 4 + claim] = index + 1;
    }
  });
  /** Whether a piece of an area's outline parts it from ground that is held, or claimed, by somebody else or by nobody we have drawn. What
   *  is left is shore, and the lines between two colonies of one crown. The relief is too coarse to know every harbour and river mouth,
   *  so land that no area covers counts only if it goes on: past an inlet the areas begin again, or the sea is near. */
  const isBorder = (own: (typeof shapes)[number], [ax, ay]: Point, [bx, by]: Point) => [1, -1].some((side) => {
    const long = Math.hypot(bx - ax, by - ay) || 1;
    const beyond = BEYOND.map((far) => [(ax + bx) / 2 + (by - ay) / long * far * side, (ay + by) / 2 - (bx - ax) / long * far * side] as Point);
    const over = ([x, y]: Point) => shapes.filter(({ crossings }) => crossings(y).filter((edge) => edge < x).length % 2 === 1);
    const next = over(beyond[0]!);
    if (next.length) return !next.some((other) => other === own || (other.claim === own.claim && other.holder && other.holder === own.holder));
    return beyond.every((p) => read(ground, ...p, 1) > INLAND && !over(p).length);
  });
  const far = new Float32Array(width * height * 2).fill(REACH * REACH);
  for (const shape of shapes) for (const ring of shape.rings) for (let k = 0; k + 1 < ring.length; k += 1) {
    if (!isBorder(shape, ring[k]!, ring[k + 1]!)) continue;
    const [[ax, ay], [bx, by]] = [ring[k]!, ring[k + 1]!];
    const [dx, dy] = [bx - ax, by - ay];
    const square = dx * dx + dy * dy || 1e-12;
    const [i0, i1] = [Math.max(0, Math.ceil(col(Math.min(ax, bx) - REACH))), Math.min(width - 1, col(Math.max(ax, bx) + REACH))];
    const [j0, j1] = [Math.max(0, Math.ceil(row(Math.max(ay, by) + REACH))), Math.min(height - 1, row(Math.min(ay, by) - REACH))];
    for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
      const px = box[0] + (i + 0.5) * CELL - ax;
      const py = box[3] - (j + 0.5) * CELL - ay;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / square));
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      const at = (j * width + i) * 2 + shape.claim / 2;
      if (d < far[at]!) far[at] = d;
    }
  }
  const deepest = new Float32Array(list.length);
  for (let c = 0; c < far.length; c += 1) {
    const away = Math.sqrt(far[c]!);
    const index = cells[c * 2]!;
    if (index && away > deepest[index]!) deepest[index] = away;
    cells[c * 2 + 1] = Math.round(away / REACH * 255);
  }
  list.forEach((entry, i) => { entry.deep = deepest[i]!; });
  // Grow each area over its own shore, a cell at a time, but never inland, save over the river mouths that the relief takes for land:
  // ground in neither layer that is shut in from two sides.
  const beside = [-4, 4, -width * 4, width * 4];
  const shore = (c: number) => read(ground, box[0] + ((c >> 2) % width + 0.5) * CELL, box[3] - (Math.floor((c >> 2) / width) + 0.5) * CELL, 1) < OVERRUN * CELL * 0.6;
  const inlet = (c: number) => !cells[c ^ 2] && [4, width * 4].some((step) => [step, -step].every((way) => [1, 2, 3, 4, 5].some((k) => cells[c + way * k])));
  for (const claim of [0, 2]) {
    let rim: number[] = [];
    for (let c = claim; c < cells.length; c += 4) if (cells[c] && beside.some((step) => cells[c + step] === 0)) rim.push(c);
    for (let step = 0; step < OVERRUN; step += 1) {
      const next: number[] = [];
      for (const c of rim) for (const to of beside) if (cells[c + to] === 0 && (shore(c + to) || inlet(c + to))) { cells[c + to] = cells[c]!; next.push(c + to); }
      rim = next;
    }
  }
  for (let c = 0; c < cells.length; c += 4) { const claim = twin[cells[c]!]!; if (claim) { cells[c + 2] = claim; cells[c + 3] = cells[c + 1]!; list[claim]!.deep = list[cells[c]!]!.deep; } }
  const grid = { box, width, height, cells, list };
  paintGrid(grid, paint);
  return grid;
}

/** Give every area its colour again. Where the areas lie does not change, so this is quick enough to do for every year. */
export function paintGrid(grid: AreaGrid, paint: PaintArea): void {
  grid.list.forEach((entry, i) => {
    if (i === 0) return;
    entry.paint = paint(entry.properties, entry.side);
    entry.soft = (entry.paint.soft ?? 0) * entry.deep;
  });
}

/** The area at a point: its number and how far inside its border the point lies. The same sums as `findArea` in glsl.ts. */
export function areaAt(grid: AreaGrid, x: number, y: number, claim: boolean): { index: number; edge: number } {
  const [u, v] = [(x - grid.box[0]) / CELL - 0.5, (grid.box[3] - y) / CELL - 0.5];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  if (i < 0 || j < 0 || i >= grid.width - 1 || j >= grid.height - 1) return { index: 0, edge: REACH };
  const [a, b] = [u - i, v - j];
  const c = (j * grid.width + i) * 4 + (claim ? 2 : 0);
  const corners = [c, c + 4, c + grid.width * 4, c + grid.width * 4 + 4];
  const weights = [(1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b];
  const heaviest = (but: number) => corners.reduce((best, _, k) => (grid.cells[corners[k]!] !== but && (best < 0 || weights[k]! > weights[best]!) ? k : best), -1);
  const index = grid.cells[corners[heaviest(-1)]!]!;
  const far = corners.map((at) => grid.cells[at + 1]! / 255 * REACH);
  const sum = (sign: (k: number) => number) => far.reduce((total, d, k) => total + weights[k]! * d * sign(k), 0);
  const inside = sum((k) => (grid.cells[corners[k]!] === index ? 1 : -1));
  return { index: inside >= 0 ? index : grid.cells[corners[heaviest(index)]!]!, edge: Math.min(...far) > SEAM ? sum(() => 1) : Math.abs(inside) };
}

/** Where a level line crosses an area's outline. From west to east, the area lies between the first crossing and the second, the third
 *  and the fourth, and so on, whichever way round its rings were drawn. */
function levels(rings: Point[][]): (y: number) => number[] {
  const bands = new Map<number, [Point, Point][]>();
  for (const ring of rings) for (let k = 0; k + 1 < ring.length; k += 1) {
    const [a, b] = ring[k]![1] < ring[k + 1]![1] ? [ring[k]!, ring[k + 1]!] : [ring[k + 1]!, ring[k]!];
    for (let j = Math.floor(a[1] / CELL); j <= b[1] / CELL; j += 1) bands.get(j)?.push([a, b]) ?? bands.set(j, [[a, b]]);
  }
  return (y) => {
    const xs = [];
    for (const [a, b] of bands.get(Math.floor(y / CELL)) ?? []) if (a[1] <= y && b[1] > y) xs.push(a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]));
    return xs;
  };
}

/** Drop points closer together than a third of a cell, which only cost time. */
function thin(ring: Point[]): Point[] {
  let kept = ring[0]!;
  return ring.filter((p, i) => {
    const keep = i === 0 || i === ring.length - 1 || Math.hypot(p[0] - kept[0], p[1] - kept[1]) > CELL / 3;
    if (keep) kept = p;
    return keep;
  });
}
