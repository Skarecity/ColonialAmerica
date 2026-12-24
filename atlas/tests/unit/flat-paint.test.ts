import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AreaGrid, PaintArea } from '../../src/map/kit/areas.ts';
import { type Drawn, inksOf, isBehind, paintAll, paintChanges } from '../../src/map/kit/paint.ts';
import type { Sheet } from '../../src/map/kit/relief.ts';
import type { Flat } from '../../src/map/kit/stage.ts';
import { stageFlat } from '../../src/map/kit/flat.ts';
import { turns } from '../../src/map/kit/turns.ts';
import type { Box } from '../../src/map/kit/view.ts';

/** A strip of land, 0.9 map units long, with two areas side by side. The second is also claimed by a third. */
const BOX: Box = [0, 0, 0.9, 0.06];
const [WIDTH, HEIGHT] = [900, 60];
const picture = () => ({ width: 2, height: 2, close() {} }) as ImageBitmap;
const sheet: Sheet = { box: BOX, width: 2, height: 2, data: new Uint16Array(16), land: picture(), shade: picture() };
vi.mock('../../src/map/kit/relief.ts', async (load) => ({ ...await load<object>(), loadSheet: (name: string) => (name === 'wide' ? Promise.resolve(sheet) : new Promise(() => {})) }));

function gridOf(paint: PaintArea): AreaGrid {
  const [width, height] = [60, 4], cells = new Uint8Array(width * height * 4);
  for (let c = 0; c < cells.length; c += 4) { const east = (c / 4) % width >= 30; cells.set([east ? 2 : 1, 200, east ? 3 : 0, 200], c); }
  const list = (['', 'west', 'east', 'claimed'] as const).map((place, i) => ({ properties: { place }, side: i === 3 ? 'claim' as const : 'held' as const, paint: { color: '#000000', alpha: 0 }, soft: 0, deep: 0.3 }));
  list.forEach((entry, i) => { if (i) entry.paint = paint(entry.properties, entry.side) as typeof entry.paint; });
  return { box: BOX, width, height, cells, list };
}
/** The west changes its holder every year, the east every tenth year, and the claim is always the same. */
const colours = (year: number): PaintArea => ({ place }) => ({ color: `#${(place === 'west' ? year * 37 % 4096 + 4096 : place === 'east' ? Math.floor(year / 10) * 91 : 80).toString(16).padStart(6, '3')}`, alpha: 0.8 });
let asked = 0;
const flat: Flat = ({ land, shade, held, claim }) => { asked += 1; return [0, 1, 2].map((i) => 255 * land * shade * (0.7 * held.paint[i]! * held.paint[3] + 0.3 * claim.paint[i]! * claim.paint[3])) as [number, number, number]; };
const inks = (year: number) => inksOf(gridOf(colours(year)), new Set());
const drawn: Drawn[] = [{ sheet, land: new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255), shade: new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(153) }];
function painted(year: number) {
  const job = paintAll(BOX, WIDTH, HEIGHT, drawn, gridOf(colours(year)), inks(year), flat);
  for (;;) { const { done, value } = job.next(); if (done) return value; }
}
const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

describe('the ground of the flat map, painted year after year', () => {
  beforeEach(() => { asked = 0; });

  it('is the same as one painted from nothing', () => {
    const painting = painted(1700), next = inks(1701), job = paintChanges(painting, () => next, flat);
    while (!job.next().done);
    expect(same(painting.data, painted(1701).data)).toBe(true);
    expect(same(painting.data, painted(1700).data)).toBe(false);
  });

  it('ends with the last year asked for, though every year comes before the last one is painted', () => {
    const painting = painted(1700), years = Array.from({ length: 41 }, (_, i) => inks(1701 + i));
    let now = 0, pauses = 0;
    const job = paintChanges(painting, () => years[now]!, flat);
    while (!job.next().done) { pauses += 1; if (now < years.length - 1) now += 1; }
    expect(pauses).toBeGreaterThanOrEqual(years.length - 1);
    expect(same(painting.data, painted(1741).data)).toBe(true);
    expect(isBehind(painting, years.at(-1)!)).toBe(false);
  });

  it('paints nothing for a year with the same holders as the one before', () => {
    const painting = painted(1700), before = painting.data.slice(), again = inks(1700);
    asked = 0;
    expect(isBehind(painting, again)).toBe(false);
    expect(paintChanges(painting, () => again, flat).next()).toEqual({ done: true, value: null });
    expect(asked).toBe(0);
    expect(same(painting.data, before)).toBe(true);
  });

  it('paints only the areas that have another colour', () => {
    const painting = painted(1701), next = inks(1702);
    asked = 0;
    const job = paintChanges(painting, () => next, flat);
    let step = job.next();
    while (!step.done) step = job.next();
    expect(asked).toBeLessThan(WIDTH * HEIGHT * 0.6);
    expect(step.value![0]).toBeLessThan(10); // the grid begins half a cell inside the picture
    expect(step.value![2]).toBeLessThan(WIDTH * 0.6);
  });
});

describe('a long job in short turns', () => {
  beforeEach(() => { vi.stubGlobal('window', globalThis); });
  afterEach(() => { vi.unstubAllGlobals(); });
  const rest = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

  it('does only the last of many jobs, and leaves the others where they were', async () => {
    const work = turns(), ended: number[] = [];
    // Each job is replaced by the next one half way, until the fifth.
    function* job(n: number) { for (let i = 0; i < 40; i += 1) { if (i === 20 && n < 5) work.start(job(n + 1)); yield; } ended.push(n); }
    work.start(job(1));
    expect(work.busy).toBe(true);
    while (work.busy) await rest(5);
    expect(ended).toEqual([5]);
    work.start(job(6), 5);
    work.stop();
    await rest(30);
    expect(ended).toEqual([5]);
    work.dispose();
  });
});

describe('the flat stage', () => {
  /** What stands on each canvas that was painted, the newest last. */
  let screens: Uint8ClampedArray[] = [];
  beforeEach(() => {
    screens = [];
    asked = 0;
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('ImageData', class { data; width; height; constructor(data: Uint8ClampedArray, width: number, height: number) { this.data = data; this.width = width; this.height = height; } });
    vi.stubGlobal('document', { createElement: () => {
      const canvas = { width: 0, height: 0, remove() {}, getContext: () => {
        let screen: Uint8ClampedArray | null = null;
        return { canvas, clearRect() {}, drawImage() {},
          getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(153) }),
          // As in the browser, only the part that is named reaches the canvas.
          putImageData({ data, width, height }: ImageData, _x: number, _y: number, x0 = 0, y0 = 0, w = width, h = height) {
            if (!screen) screens.push(screen = new Uint8ClampedArray(data.length));
            for (let y = y0; y < y0 + h; y += 1) screen.set(data.subarray((y * width + x0) * 4, (y * width + x0 + w) * 4), (y * width + x0) * 4);
          } };
      } };
      return canvas;
    } });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  async function stageOf(year: number) {
    let pictures = 0;
    const stage = stageFlat({ flat, redraw: () => { pictures += 1; }, lost: () => {} });
    stage.setAreas(() => gridOf(colours(year)));
    await stage.ready;
    return { stage, pictures: () => pictures };
  }
  const rest = () => new Promise((resolve) => { setTimeout(resolve, 400); });

  it('shows the last of a quick run of years, and nothing new for the same holders', async () => {
    const { stage, pictures } = await stageOf(1700);
    for (let year = 1701; year <= 1741; year += 1) { stage.paintAreas(colours(year)); if (year % 4 === 0) await new Promise((resolve) => { setTimeout(resolve, 2); }); }
    await rest();
    const shown = screens.at(-1)!, [count, points] = [pictures(), asked];
    stage.paintAreas(colours(1741));
    await rest();
    expect([pictures(), asked]).toEqual([count, points]);
    stage.dispose();
    const fresh = await stageOf(1741);
    expect(screens.at(-1)).not.toBe(shown);
    expect(same(shown, screens.at(-1)!)).toBe(true);
    fresh.stage.dispose();
  });
});
