// The ground of the flat map, colour by colour. Relief, light and shore are the same in every year, so a painting remembers for each of its
// points which areas it asked for, and a new year paints only the points whose areas have another colour.
import { type AreaGrid, REACH, areaAt } from './areas.ts';
import { type Sheet, nearness, read } from './relief.ts';
import { type Flat, type FlatArea, type FlatGround, rgb } from './stage.ts';
import type { Box } from './view.ts';

/** A sheet of relief, with its shares of land and its light drawn at the size of the painting. */
export interface Drawn { sheet: Sheet; land: Uint8ClampedArray; shade: Uint8ClampedArray }
/** The colour of every area in one year. Two areas with the same mark look the same. */
export interface Inks { areas: Pick<FlatArea, 'kind' | 'lit' | 'paint'>[]; soft: number[]; marks: string[] }
/** Points that asked for the same two areas. `facts` holds SIZE numbers for each: where it is in the picture, land, light, metres, and how
 *  far it lies inside each of the two areas. */
interface Group { held: number; claim: number; mark: string; facts: number[]; box: Box }
export interface Painting { box: Box; width: number; height: number; data: Uint8ClampedArray<ArrayBuffer>; groups: Map<number, Group> }

const SIZE = 6;
/** Points painted between two looks at the clock. */
const FEW = 2000;
const NONE: FlatArea = { id: 0, edge: REACH, kind: 0, lit: 0, paint: [0, 0, 0, 0] };
export const smooth = (low: number, high: number, v: number) => { const t = Math.max(0, Math.min(1, (v - low) / (high - low))); return t * t * (3 - 2 * t); };

export function inksOf(grid: AreaGrid | null, lit: ReadonlySet<string>): Inks {
  const inks: Inks = { areas: [], soft: [], marks: [] };
  for (const { properties, paint, soft } of grid?.list ?? []) {
    const area: Inks['areas'][number] = { kind: paint.kind ?? 0, lit: lit.has(properties.place) ? 1 : 0, paint: [...rgb(paint.color), paint.alpha ?? 1] };
    inks.areas.push(area);
    inks.soft.push(soft);
    inks.marks.push(JSON.stringify([area, soft]));
  }
  return inks;
}
const inked = ({ areas, soft }: Inks, id: number, edge: number): FlatArea => {
  const area = areas[id];
  if (!area) return NONE;
  const { kind, lit, paint } = area, [r, g, b, a] = paint, fade = soft[id]!;
  return { id, edge, kind, lit, paint: fade ? [r, g, b, a * smooth(0, fade, edge)] : paint };
};
const markOf = ({ marks }: Inks, { held, claim }: Pick<Group, 'held' | 'claim'>) => `${marks[held]} ${marks[claim]}`;

/** Paint a part of the map from nothing. It pauses after every row. */
export function* paintAll(box: Box, width: number, height: number, drawn: Drawn[], grid: AreaGrid | null, inks: Inks, flat: Flat): Generator<void, Painting> {
  const painting: Painting = { box, width, height, data: new Uint8ClampedArray(width * height * 4), groups: new Map() };
  const { data, groups } = painting, [far, near] = drawn as [Drawn, Drawn?];
  let [x, y, share, o] = [0, 0, 0, 0];
  let [held, claim] = [null as FlatArea | null, null as FlatArea | null];
  const mix = (a: number, b: number) => a + (b - a) * share;
  const area = (side: boolean) => { if (!grid || !g.land) return NONE; const { index, edge } = areaAt(grid, x, y, side); return inked(inks, index, edge); };
  // One object serves for every point. Areas cost more, so they are looked up only when asked for, and never at sea.
  const g = {
    at: [0, 0] as [number, number], land: 0, elevation: 0, depth: 0, shade: 1,
    get held() { return held ??= area(false); },
    get claim() { return claim ??= area(true); },
  };
  for (let j = 0; j < height; j += 1) {
    for (let i = 0; i < width; i += 1, o += 4) {
      x = g.at[0] = box[0] + (i + 0.5) / width * (box[2] - box[0]);
      y = g.at[1] = box[3] - (j + 0.5) / height * (box[3] - box[1]);
      share = near ? nearness(x, y) : 0;
      held = claim = null;
      g.land = smooth(0.25, 0.75, mix(far.land[o]!, near?.land[o] ?? 0) / 255);
      g.shade = mix(far.shade[o]!, near?.shade[o] ?? 0) / 153;
      const metres = mix(share < 1 ? read(far.sheet, x, y, 0) : 0, share > 0 ? read(near!.sheet, x, y, 0) : 0);
      lie(g, metres);
      put(data, o, flat(g));
      const [a, b] = [(held as FlatArea | null)?.id ?? 0, (claim as FlatArea | null)?.id ?? 0];
      if (!a && !b) continue;
      let group = groups.get(a * 256 + b);
      if (!group) groups.set(a * 256 + b, group = { held: a, claim: b, mark: markOf(inks, { held: a, claim: b }), facts: [], box: [i, j, i, j] });
      group.facts.push(o, g.land, g.shade, metres, g.held.edge, g.claim.edge);
      group.box = [Math.min(group.box[0], i), group.box[1], Math.max(group.box[2], i), j];
    }
    yield;
  }
  return painting;
}
/** Give the points whose areas have changed their new colours. `inks` is asked again after every pause, so that the last year asked for is the
 *  one that is painted. Returns the part of the picture that has changed, or null if nothing has. */
export function* paintChanges({ box, width, height, data, groups }: Painting, inks: () => Inks, flat: Flat): Generator<void, Box | null> {
  let [changed, count] = [null as Box | null, 0];
  const g: FlatGround = { at: [0, 0], land: 0, elevation: 0, depth: 0, shade: 1, held: NONE, claim: NONE };
  for (let again = true; again;) {
    again = false;
    for (const group of groups.values()) {
      const now = inks(), mark = markOf(now, group), { held, claim, facts } = group;
      if (group.mark === mark) continue;
      group.mark = ''; // half painted, until it is done
      changed = changed ? [Math.min(changed[0], group.box[0]), Math.min(changed[1], group.box[1]), Math.max(changed[2], group.box[2]), Math.max(changed[3], group.box[3])] : group.box;
      for (let k = 0; k < facts.length; k += SIZE) {
        const o = facts[k]!, i = o / 4 % width, j = Math.floor(o / 4 / width);
        g.at[0] = box[0] + (i + 0.5) / width * (box[2] - box[0]);
        g.at[1] = box[3] - (j + 0.5) / height * (box[3] - box[1]);
        g.land = facts[k + 1]!;
        g.shade = facts[k + 2]!;
        lie(g, facts[k + 3]!);
        g.held = inked(now, held, facts[k + 4]!);
        g.claim = inked(now, claim, facts[k + 5]!);
        put(data, o, flat(g));
        if ((count += 1) % FEW === 0) { yield; if (inks() !== now) break; }
      }
      // Another year came in during a pause: look through all the groups once more.
      if (inks() === now) group.mark = mark; else again = true;
    }
  }
  return changed;
}
/** Whether a painting still shows other colours than these. */
export const isBehind = ({ groups }: Painting, inks: Inks): boolean => [...groups.values()].some((group) => group.mark !== markOf(inks, group));

function lie(g: { land: number; elevation: number; depth: number }, metres: number) {
  g.elevation = Math.max(metres, 0) * g.land;
  g.depth = Math.max(-metres, 0) * (1 - g.land);
}
function put(data: Uint8ClampedArray, o: number, colour: readonly number[]) {
  data[o] = colour[0]!;
  data[o + 1] = colour[1]!;
  data[o + 2] = colour[2]!;
  data[o + 3] = 255;
}
