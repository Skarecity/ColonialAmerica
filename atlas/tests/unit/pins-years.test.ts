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
  getContext() { return { canvas: this, beginPath() {}, fill() {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) }; }
}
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
  afterEach(() => { vi.unstubAllGlobals(); });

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
