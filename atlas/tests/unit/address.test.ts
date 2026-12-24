import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** The address bar, with as much of the browser as state.ts uses of it. As in a browser, the news of a new address comes a moment after it. */
const page = { hash: '', written: [] as string[], told: [] as (() => void)[] };
const follow = (hash: string) => { page.hash = hash; };
const news = () => { for (const tell of page.told) tell(); };

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  Object.assign(page, { hash: '', written: [], told: [] });
  vi.stubGlobal('location', page);
  vi.stubGlobal('history', { replaceState: (_: unknown, __: string, hash: string) => { page.hash = hash; page.written.push(hash); } });
  vi.stubGlobal('addEventListener', (_: string, tell: () => void) => page.told.push(tell));
  vi.stubGlobal('removeEventListener', () => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const start = async () => { const { atlas } = await import('../../src/ui/state.ts'); atlas.start((id) => id === 'barbados'); return atlas; };

it('an address followed just after another is not lost under the first', async () => {
  const atlas = await start();
  vi.advanceTimersByTime(1000);
  follow('#map-1500');
  news();
  vi.advanceTimersByTime(399);
  follow('#barbados-1788');
  vi.advanceTimersByTime(1);
  news();
  expect(atlas.get()).toMatchObject({ place: 'barbados', year: 1788 });
});

it('an address of nowhere is put right, and the address follows the slider', async () => {
  follow('#nowhere-1788');
  const atlas = await start();
  vi.advanceTimersByTime(400);
  expect(page.hash).toBe('#map-1788');
  atlas.setYear(1700);
  atlas.setYear(1701);
  vi.advanceTimersByTime(400);
  expect(page.written).toEqual(['#map-1788', '#map-1701']);
});

/** The history of a browser, as far as the atlas uses it: steps back and forward come a moment after they are asked for, first as popstate, then as hashchange. */
class Steps {
  steps: { hash: string; state: unknown }[]; at = 0; refuses = false; gone = false; told: Record<string, (() => void)[]> = { popstate: [], hashchange: [] };
  constructor(hash = '') { this.steps = [{ hash, state: null }]; }
  get hash() { return this.steps[this.at]!.hash; }
  get state() { return this.steps[this.at]!.state; }
  get all() { return this.steps.map(({ hash }) => hash); }
  replaceState(state: unknown, _: string, hash: string) { if (this.refuses) throw new Error('refused'); this.steps[this.at] = { hash, state }; }
  pushState(state: unknown, _: string, hash: string) { if (this.refuses) throw new Error('refused'); this.steps.splice(++this.at, Infinity, { hash, state }); }
  go(by: number) { setTimeout(() => this.move(this.at + by), 5); }
  /** Back and Forward of the browser itself. A step past the first one leaves the atlas. */
  move(to: number) {
    if (to < 0) this.gone = true;
    if (!this.steps[to]) return;
    const was = this.hash;
    this.at = to;
    this.news(was);
  }
  follow(hash: string) { const was = this.hash; this.steps.splice(++this.at, Infinity, { hash, state: null }); this.news(was); }
  news(was: string) { for (const tell of this.told.popstate!) tell(); if (this.hash !== was) setTimeout(() => { for (const tell of this.told.hashchange!) tell(); }, 1); }
}
/** The atlas in such a browser. `begin` loads it, once more after a reload. */
async function visit(browser: Steps) {
  vi.resetModules();
  browser.told = { popstate: [], hashchange: [] };
  vi.stubGlobal('location', browser);
  vi.stubGlobal('history', browser);
  vi.stubGlobal('addEventListener', (kind: string, tell: () => void) => browser.told[kind]!.push(tell));
  const { atlas } = await import('../../src/ui/state.ts');
  atlas.start((id) => ['barbados', 'jamaica', 'cuba'].includes(id));
  wait();
  return { atlas, at: () => `${atlas.get().place ?? (atlas.get().sheet ? 'sheet' : 'map')} ${atlas.get().year}` };
}
const wait = (ms = 1500) => vi.advanceTimersByTime(ms);

it('Back closes a page or returns to the place before, and Forward goes the other way, each at the year it had last', async () => {
  const browser = new Steps(), { atlas, at } = await visit(browser);
  atlas.open('barbados'); wait();
  atlas.setYear(1700); wait(); atlas.setYear(1680); wait();
  atlas.open('jamaica'); wait();
  atlas.setYear(1690); wait();
  expect(browser.all).toEqual(['#map-1788', '#barbados-1680', '#jamaica-1690']);
  browser.move(1); wait();
  expect(at()).toBe('barbados 1680');
  browser.move(0); wait();
  expect(at()).toBe('map 1788');
  browser.move(1); wait();
  expect(at()).toBe('barbados 1680');
  expect(browser.all).toEqual(['#map-1788', '#barbados-1680', '#jamaica-1690']);
});

it('ten places opened and closed leave one step, and closing keeps the year of the board', async () => {
  const browser = new Steps(), { atlas, at } = await visit(browser);
  for (let i = 0; i < 10; i += 1) {
    atlas.open('barbados'); wait();
    atlas.setYear(1700 + i); wait();
    if (i % 2) { atlas.open('jamaica'); wait(); }
    atlas.close(); wait();
    expect(at()).toBe(`map ${1700 + i}`);
    expect([browser.at, browser.hash]).toEqual([0, `#map-${1700 + i}`]);
  }
});

it('a page that was reached by its address is closed in its place', async () => {
  const browser = new Steps('#barbados-1700'), { atlas, at } = await visit(browser);
  atlas.close(); wait();
  expect([at(), browser.gone, browser.all]).toEqual(['map 1700', false, ['#map-1700']]);
  browser.follow('#jamaica-1750'); wait();
  expect(at()).toBe('jamaica 1750');
  atlas.close(); wait();
  expect([at(), browser.at, browser.all]).toEqual(['map 1750', 1, ['#map-1700', '#map-1750']]);
  // From a page that was reached by its address to another: the first keeps its step, the map takes that of the second.
  browser.follow('#jamaica-1750'); wait();
  atlas.open('cuba'); wait(); atlas.close(); wait();
  expect([at(), browser.gone, browser.all]).toEqual(['map 1750', false, ['#map-1700', '#map-1750', '#jamaica-1750', '#map-1750']]);
});

it('after a reload the page still knows that it was opened from the map', async () => {
  const browser = new Steps(), first = await visit(browser);
  first.atlas.open('barbados'); wait(); first.atlas.setYear(1700); wait();
  const { atlas, at } = await visit(browser);
  expect(at()).toBe('barbados 1700');
  atlas.close(); wait();
  expect([at(), browser.at, browser.gone]).toEqual(['map 1700', 0, false]);
});

it('an opened place has its step at once, so that Back never leaves the atlas however busy the map is', async () => {
  const browser = new Steps(), { atlas, at } = await visit(browser);
  atlas.setYear(1700); atlas.open('barbados');
  expect(browser.all).toEqual(['#map-1700', '#barbados-1700']);
  browser.move(0); wait();
  expect([at(), browser.gone]).toEqual(['map 1700', false]);
});

it('no place opened just after another is lost, and one that is closed at once is only left as a step forward', async () => {
  const browser = new Steps(), { atlas, at } = await visit(browser);
  atlas.open('barbados'); wait(100); atlas.close(); wait();
  expect([at(), browser.at, browser.hash]).toEqual(['map 1788', 0, '#map-1788']);
  atlas.setYear(1700); atlas.open('barbados'); wait(50); atlas.setYear(1701); atlas.open('jamaica'); atlas.setYear(1702); atlas.open('jamaica'); wait();
  expect([at(), browser.all]).toEqual(['jamaica 1702', ['#map-1700', '#barbados-1701', '#jamaica-1702']]);
  atlas.open('cuba'); wait(50); atlas.close(); wait();
  expect([at(), browser.at, browser.hash]).toEqual(['map 1702', 0, '#map-1702']);
});

it('two steps back in quick succession, and a place opened while the browser is still on its way back', async () => {
  const browser = new Steps(), { atlas, at } = await visit(browser);
  atlas.open('barbados'); wait(); atlas.open('jamaica'); wait();
  browser.move(1); browser.move(0); wait();
  expect([at(), browser.all]).toEqual(['map 1788', ['#map-1788', '#barbados-1788', '#jamaica-1788']]);
  atlas.open('cuba'); wait();
  atlas.close(); atlas.close(); atlas.open('jamaica'); atlas.setYear(1700); wait();
  expect([at(), browser.at, browser.all]).toEqual(['jamaica 1700', 1, ['#map-1788', '#jamaica-1700']]);
  atlas.close(); wait();
  expect([at(), browser.at, browser.gone]).toEqual(['map 1700', 0, false]);
});

it('the second news of one step does not undo what the reader did after the first', async () => {
  const browser = new Steps(), { atlas, at } = await visit(browser);
  atlas.open('barbados'); wait();
  browser.move(0); atlas.setYear(1650); wait();
  expect([at(), browser.hash]).toEqual(['map 1650', '#map-1650']);
});

it('where the browser refuses every address, the atlas goes on without one', async () => {
  const browser = new Steps(), { atlas, at } = await visit(browser);
  browser.refuses = true;
  atlas.open('barbados'); wait(); atlas.setYear(1700); wait();
  expect([at(), browser.all]).toEqual(['barbados 1700', ['#map-1788']]);
  atlas.close(); wait();
  expect([at(), browser.gone, browser.all]).toEqual(['map 1700', false, ['#map-1788']]);
});

it('where the browser refuses only new steps, the address is written over, and closing does not leave the atlas', async () => {
  const browser = new Steps(), { atlas, at } = await visit(browser);
  browser.pushState = () => { throw new Error('refused'); };
  atlas.open('barbados'); wait();
  expect([at(), browser.all]).toEqual(['barbados 1788', ['#barbados-1788']]);
  atlas.close(); wait();
  expect([at(), browser.gone, browser.all]).toEqual(['map 1788', false, ['#map-1788']]);
});

it('where the browser refuses to go back, the page is closed in its place, and further pages add no steps', async () => {
  const browser = new Steps(), { atlas, at } = await visit(browser);
  browser.go = () => {};
  for (const place of ['barbados', 'jamaica', 'cuba']) {
    atlas.open(place); wait();
    expect([at(), browser.at, browser.hash]).toEqual([`${place} 1788`, 1, `#${place}-1788`]);
    atlas.close(); wait();
    expect([at(), browser.all]).toEqual(['map 1788', ['#map-1788', '#map-1788']]);
  }
});

it('the sheet about a line, an event or a piece of ground has a step too, which a place opened from it takes over', async () => {
  const browser = new Steps(), { atlas, at } = await visit(browser);
  atlas.about(); atlas.about(); wait(); atlas.setYear(1700); wait();
  expect([at(), browser.at, browser.all]).toEqual(['sheet 1700', 1, ['#map-1788', '#map-1700']]);
  browser.move(0); wait();
  expect([at(), browser.gone]).toEqual(['map 1788', false]);
  atlas.about(); wait(); atlas.close(); wait();
  expect([at(), browser.at, browser.gone]).toEqual(['map 1788', 0, false]);
  atlas.about(); atlas.open('barbados'); wait();
  expect([at(), browser.at, browser.all]).toEqual(['barbados 1788', 1, ['#map-1788', '#barbados-1788']]);
  atlas.about(); wait();
  expect([at(), browser.at]).toEqual(['sheet 1788', 2]);
  browser.move(1); wait();
  expect(at()).toBe('barbados 1788');
  atlas.about(); atlas.close(); wait();
  expect([at(), browser.at, browser.gone]).toEqual(['map 1788', 0, false]);
});

it('on any way through the atlas, each step shows what was left there, and Back leaves only from the first', async () => {
  let seed = 11;
  const dice = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const places = ['barbados', 'jamaica', 'cuba'];
  for (let walk = 0; walk < 1500; walk += 1) {
    const browser = new Steps(), { atlas, at } = await visit(browser), log: string[] = [];
    // What a reader expects: the steps, the one they are at, and how far back from each the map lies from which it was opened.
    const steps = [{ view: 'map', year: 1788, back: 0 }];
    let now = 0;
    for (let move = 0; move < 14; move += 1) {
      const here = steps[now]!, does = dice(9);
      const turn = (view: string) => {
        if (here.view === 'sheet') here.view = view;
        else { steps.splice(now + 1, Infinity, { view, year: here.year, back: here.view === 'map' ? 1 : here.back + 1 }); now += 1; }
      };
      if (does < 3) { const place = places[dice(3)]!; log.push(place); if (here.view !== place) turn(place); atlas.open(place); }
      else if (does === 3) { log.push('sheet'); if (here.view !== 'sheet') turn('sheet'); atlas.about(); }
      else if (does === 4) { const year = 1500 + dice(300); log.push(`${year}`); here.year = year; atlas.setYear(year); }
      else if (does === 5) { log.push('close'); if (here.view !== 'map') { now -= here.back; steps[now]!.year = here.year; } atlas.close(); }
      else if (does === 6 && now > 0) { log.push('back'); wait(); now -= 1; browser.move(now); }
      // A sheet cannot be shown again by going forward: its step shows the map.
      else if (does === 7 && now < steps.length - 1 && steps[now + 1]!.view !== 'sheet') { log.push('forward'); wait(); now += 1; browser.move(now); }
      else continue;
      if (dice(3) || log.at(-1) === 'close') wait();
      const { view, year } = steps[now]!;
      expect([at(), browser.gone], log.join(', ')).toEqual([`${view} ${year}`, false]);
    }
    wait();
    expect([browser.at, browser.hash], log.join(', ')).toEqual([now, `#${steps[now]!.view.replace('sheet', 'map')}-${steps[now]!.year}`]);
    expect(browser.all.slice(0, now + 1), log.join(', ')).toEqual(steps.slice(0, now + 1).map(({ view, year }) => `#${view.replace('sheet', 'map')}-${year}`));
  }
}, 30_000);
