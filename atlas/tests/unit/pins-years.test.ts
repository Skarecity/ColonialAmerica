import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AreaData } from '../../src/map/kit/map.ts';
import { type Item, pinsOver } from '../../src/map/table/pins.ts';
import { project, unproject } from '../../src/model/projection.ts';

/** As much of an element as the blocks and names need. Its size is the size it was made with. */
class Part {
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  classList = { add() {} };
  isConnected = true;
  marks = new Set<string>();
  offsetWidth: number;
  offsetHeight: number;
  constructor(width = 0, height = 0) { this.offsetWidth = width; this.offsetHeight = height; }
  append() {}
  remove() {}
  replaceChildren() {}
  setAttribute(name: string) { this.marks.add(name); }
  removeAttribute(name: string) { this.marks.delete(name); }
  toggleAttribute(name: string, on = !this.marks.has(name)) { if (on) this.marks.add(name); else this.marks.delete(name); }
  getContext() { return { canvas: this, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => { const ground = groundAt((i >> 2) % w * 4, Math.floor((i >> 2) / w) * 4); return i % 4 === 0 ? ground * 3 : i % 4 === 3 && ground ? 255 : 0; }) }) }; }
}
/** Whose ground a point of the screen is, as the number of the outline it lies in, from 1; 0 for the sea. */
let groundAt: (x: number, y: number) => number = () => 0;
const part = (width: number, height: number) => new Part(width, height) as unknown as HTMLElement;
const rest = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

const [W, H] = [1000, 640];
const [x, y] = project(-70, 18) as [number, number];
const NOWHERE = { type: 'FeatureCollection', features: [] } as unknown as AreaData;
/** Twelve places in one corner, where there is no room for all of their blocks, so that a search goes on for long; and twenty in open sea, one after another. */
const CROWD = Array.from({ length: 12 }, (_, i): [string, number, number] => [`crowd${i}`, x + 7 + (i % 4) * 0.3, y - 4 + Math.floor(i / 4) * 0.3]);
const PLACES = Array.from({ length: 20 }, (_, i): [string, number, number] => [`p${i}`, x - 7.5 + (i * 7 % 5) * 2.3, y + 4 - (i % 4) * 2]);
const itemsOf = (count: number): Item[] => [...PLACES.slice(0, count), ...CROWD].map(([id, px, py], i) => {
  const at = unproject(px, py) as [number, number];
  return { id, at, shores: [[...at, 180]], dot: part(8, 8), spare: true, plate: part(58, 44), name: part(74, 18), rank: 13 + i / 10 };
});

describe('blocks and names while the years run', () => {
  beforeEach(() => {
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { createElement: () => new Part(), createElementNS: () => new Part() });
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 16));
    vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  });
  afterEach(() => { vi.unstubAllGlobals(); groundAt = () => 0; });

  /** A map with the first `count` places, all of them settled. */
  async function mapOf(count: number) {
    const stage = part(W, H), pins = pinsOver(stage, NOWHERE, () => true, () => 0, () => 172);
    const busy = () => (pins.element as unknown as Part).marks.has('data-seeking');
    const settled = async () => { do await rest(200); while (busy()); };
    pins.room({ left: 0, top: 0, right: W, bottom: H }, []);
    pins.move({ x, y, width: 18, tilt: 0, bearing: 0 }, { w: W, h: H, pad: { left: 0, top: 0, right: 0, bottom: 0 } });
    pins.set(itemsOf(count));
    pins.solve();
    await settled();
    const blocks = () => new Map(pins.boxes().flatMap(({ id, plate }) => plate && id.startsWith('p') ? [[id, plate.join()] as const] : []));
    return { pins, blocks, settled, year: (n: number) => { pins.set(itemsOf(n)); pins.follow(60); } };
  }

  it.each([167, 30])('gives a new place its block on the way when a year comes every %i ms', async (gap) => {
    const { pins, blocks, year } = await mapOf(4), before = blocks();
    expect(before.size).toBe(4);
    // Another place in every eighth of the run.
    const years = Math.round(2700 / gap), behind: number[] = [];
    for (let i = 1; i <= years; i += 1) { const count = 4 + Math.ceil(8 * i / years); year(count); await rest(gap); behind.push(count - blocks().size); }
    expect(blocks().size).toBeGreaterThanOrEqual(11);
    // No place waits until the next one has come.
    expect(Math.max(...behind)).toBeLessThanOrEqual(1);
    // What stood there at the start has not moved.
    for (const [id, box] of before) expect(blocks().get(id)).toBe(box);
    pins.dispose();
  });

  it('leaves what stands there where it is when a place comes that chooses first, and when blocks grow or shrink by a row', async () => {
    const { pins, settled, blocks } = await mapOf(8), before = blocks(), names = () => new Map(pins.boxes().flatMap(({ id, name }) => name && id.startsWith('p') ? [[id, name.join()] as const] : [])), called = names();
    expect([before.size, called.size]).toEqual([8, 8]);
    // Right beside each of three others, and before them in the order in which places choose.
    const near = [1, 4, 6].map((i): Item => { const [, px, py] = PLACES[i]!, at = unproject(px + 0.35, py + 0.2) as [number, number]; return { id: `new${i}`, at, shores: [[...at, 180]], dot: part(8, 8), spare: true, plate: part(58, 44), name: part(74, 18), rank: 12.6 }; });
    pins.set([...near, ...itemsOf(8)]);
    pins.follow(60);
    await settled();
    for (const { id } of near) expect(pins.boxes().find((one) => one.id === id)?.plate, id).toBeTruthy();
    expect([...blocks()]).toEqual([...before]);
    expect([...names()]).toEqual([...called]);
    // The middle of a block stays, whatever its height is now.
    const middle = (box: string) => { const [x0, y0, x1, y1] = box.split(',').map(Number) as [number, number, number, number]; return [(x0 + x1) / 2, (y0 + y1) / 2]; };
    for (const height of [40, 48]) {
      pins.set([...near, ...itemsOf(8).map((item) => ({ ...item, plate: part(58, height) }))]);
      pins.follow(60);
      await settled();
      for (const [id, box] of blocks()) { const [now, was] = [middle(box), middle(before.get(id)!)]; expect(Math.hypot(now[0]! - was[0]!, now[1]! - was[1]!), `${id}, ${height} high`).toBeLessThan(3); }
    }
    pins.dispose();
  }, 30_000);

  /** A map of these places alone, each with its block and its name, settled. */
  async function mapWith(items: Item[], areas = NOWHERE) {
    const stage = part(W, H), pins = pinsOver(stage, areas, () => true, () => 0, () => 172), busy = () => (pins.element as unknown as Part).marks.has('data-seeking');
    const settled = async () => { do await rest(200); while (busy()); };
    pins.room({ left: 0, top: 0, right: W, bottom: H }, []);
    pins.move({ x, y, width: 18, tilt: 0, bearing: 0 }, { w: W, h: H, pad: { left: 0, top: 0, right: 0, bottom: 0 } });
    pins.set(items);
    pins.solve();
    await settled();
    return { pins, settled, of: (id: string) => pins.boxes().find((one) => one.id === id)! };
  }
  const placed = (id: string, dx: number, dy: number, more: Partial<Item> = {}): Item => {
    const at = unproject(x + dx, y + dy) as [number, number];
    return { id, at, shores: [[...at, 180]], dot: part(8, 8), spare: true, plate: part(58, 44), name: part(74, 18), rank: 13, ...more };
  };

  it('gives a block a line to its place where it would lie on the ground of another, and does not hide the line under its own name', async () => {
    // The small place lies in a bay: wherever its block stands, it stands on the ground of the other one.
    const { features } = { features: ['small', 'large'].map((place) => ({ type: 'Feature', properties: { place, level: 'documented' }, geometry: { type: 'Polygon', coordinates: [[[-70, 18], [-70, 18.1], [-69.9, 18]]] } })) };
    groundAt = (px, py) => Math.hypot(px - W / 2, py - H / 2) < 8 ? 1 : Math.hypot(px - W / 2, py - H / 2) < 290 ? 2 : 0;
    const { pins, of } = await mapWith([placed('small', 0, 0, { rank: 11 }), placed('large', -5, 3)], { type: 'FeatureCollection', features } as unknown as AreaData);
    const { plate, name, line } = of('small');
    expect(plate, 'the block').toBeTruthy();
    expect(line, 'the line').toBeTruthy();
    const [[ax, ay], [bx, by]] = line!;
    const hidden = Array.from({ length: 21 }, (_, i) => [ax + (bx - ax) * i / 20, ay + (by - ay) * i / 20] as const).filter(([px, py]) => name && px > name[0] && px < name[2] && py > name[1] && py < name[3]);
    expect(hidden.length).toBeLessThan(10);
    pins.dispose();
  });

  it('names the place that is open, whatever stood round it before, and lets the rest stand', async () => {
    // Its neighbours have taken every spot close to it before it is opened.
    const ring = Array.from({ length: 14 }, (_, i) => placed(`near${i}`, Math.cos(i * Math.PI / 7) * 0.7, Math.sin(i * Math.PI / 7) * 0.6, { rank: 11 + i / 10 }));
    const apart = placed('far', -6, -3), own = placed('open', 0, 0, { plate: undefined, spare: false, rank: 70 });
    const { pins, settled, of } = await mapWith([...ring, apart, own]);
    const round = (box: number[] | null) => box?.map(Math.round), before = round(of('far').plate);
    expect(of('open').name).toBeFalsy();
    pins.choose('open');
    await settled();
    expect(of('open').name).toBeTruthy();
    expect(round(of('far').plate)).toEqual(before);
    pins.dispose();
  });

  it('seats a sign that may come late between the rest, and moves no block and no name for it, in its year or in those after', async () => {
    // Eight signs a year among the crowd, those of the year before beside them.
    const sign = (i: number, now: boolean, late: boolean): Item => {
      const [, px, py] = CROWD[i % CROWD.length]!, at = unproject(px + (i % 5) * 0.12, py + (i % 3) * 0.15) as [number, number];
      return { id: `event-${i}`, at, shores: [[...at, 40]], dot: part(8, 8), spare: true, plate: part(46, 21), rank: 20 + Number(!now) + i / 100, wary: true, late: late && now };
    };
    const yearOf = (n: number, late: boolean) => [...itemsOf(8 + n), ...Array.from({ length: 8 }, (_, i) => sign(n * 8 + i, true, late)), ...(n ? Array.from({ length: 8 }, (_, i) => sign(n * 8 - 8 + i, false, late)) : [])];
    const walk = async (late: boolean) => {
      const { pins, settled } = await mapWith(yearOf(0, late)), rests: string[][] = [];
      let seated = 0;
      for (let n = 0; n < 4; n += 1) {
        if (n) { pins.set(yearOf(n, late)); pins.follow(60); await settled(); }
        const boxes = pins.boxes(), others = boxes.filter(({ id }) => !id.startsWith('event')), signs = boxes.filter(({ id, plate }) => plate && id.startsWith('event'));
        rests.push(others.map(({ id, plate, name }) => `${id} ${plate} ${name}`));
        seated += signs.filter(({ id }) => Number(id.slice(6)) >= n * 8).length;
        // It lies on nothing else, and no name lies on the line to its place.
        for (const { id, plate: a, line } of signs) for (const other of boxes) for (const b of [other.plate, other.name]) {
          if (!b || other.id === id) continue;
          expect(a![0] < b[2] && b[0] < a![2] && a![1] < b[3] && b[1] < a![3], `${id} on ${other.id}`).toBe(false);
          if (late && line && b === other.name && Number(id.slice(6)) >= n * 8) for (let k = 1; k < 20; k += 1) { const [px, py] = [0, 1].map((j) => line[0][j]! + (line[1][j]! - line[0][j]!) * k / 20) as [number, number]; expect(px > b[0] && px < b[2] && py > b[1] && py < b[3], `the line of ${id} through ${other.id}`).toBe(false); }
        }
      }
      pins.dispose();
      return { rests, seated };
    };
    const [without, withLate] = [await walk(false), await walk(true)];
    expect(withLate.rests).toEqual(without.rests);
    expect(withLate.seated).toBeGreaterThan(without.seated);
  }, 60_000);

  it('ends with the places of the last year, each block clear of the others', async () => {
    const { pins, blocks, year, settled } = await mapOf(4);
    for (let n = 5; n <= 20; n += 1) { year(n); await rest(5); }
    year(14);
    await settled();
    expect(pins.boxes()).toHaveLength(14 + CROWD.length);
    expect([...blocks().keys()].sort()).toEqual(PLACES.slice(0, 14).map(([id]) => id).sort());
    const boxes = pins.boxes().flatMap(({ plate }) => plate ? [plate] : []);
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(0, i)) expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).toBe(false);
    pins.dispose();
  });
});
