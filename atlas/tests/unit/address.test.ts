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
