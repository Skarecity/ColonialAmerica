// The one state of the atlas: which year, which place, which layers. The address bar carries it, so a view can be sent as a link.
import { useSyncExternalStore } from 'react';

export type Layer = 'land' | 'people' | 'trade' | 'events';
export const LAYERS: readonly Layer[] = ['people', 'trade', 'land', 'events'];
export const [FIRST, LAST, START] = [1492, 1804, 1788] as const;

export interface AtlasState {
  year: number;
  /** The place whose page or card is open. */
  place: string | null;
  /** A sheet about a line, an event or a piece of ground lies open. What it is about is not in the address, and App keeps it. */
  sheet: boolean;
  layers: ReadonlySet<Layer>;
  /** One good at a time (`sugar`), or null for every trade the map draws. */
  good: string | null;
}

let state: AtlasState = { year: START, place: null, sheet: false, layers: new Set<Layer>(['people', 'trade']), good: null };
/** Set once places.json is in. Until then any id in the address is kept, and afterwards an unknown one is dropped. */
let known: ((id: string) => boolean) | null = null;
const listeners = new Set<() => void>();

type View = Pick<AtlasState, 'place' | 'sheet' | 'year'>;
const isMap = ({ place, sheet }: View) => place === null && !sheet;
/** Browsers refuse a page that rewrites its address too often, and a dragged slider would, so the address follows the year a moment later. */
let writing: ReturnType<typeof setTimeout> | undefined;
/** The views that the reader left for another page since the address was last written, each with the year it had last. Every one gets a step
 *  of its own in the history of the browser, and Back leads through them all. A new year only changes the address of the step it is in. */
let left: View[] = [];
/** Runs while the browser is on its way back to the map from which a page was opened. What is written now would end up in the wrong step. */
let returning: ReturnType<typeof setTimeout> | undefined;
/** The address that was last read or written. The browser tells of the same step twice, and the second time there is nothing left to read. */
let seen = '';

/** How many steps back the map lies from which this page was opened. A page that was reached by its address has no such number: one step back
 *  from there may lead out of the atlas. The number is kept in the step itself, so that a reload does not lose it. */
const toMap = () => (globalThis.history?.state as { toMap?: number } | null | undefined)?.toMap;

/** Writes a view into the address, over the one that is there or as a new step. False where the browser refuses; the atlas goes on without it. */
function write(how: 'pushState' | 'replaceState', view: View, steps: number | undefined) {
  try { history[how](steps ? { toMap: steps } : null, '', toHash(view)); } catch { /* It says no by what follows. */ }
  return location.hash === toHash(view) && toMap() === steps;
}
function writeAddress() {
  clearTimeout(writing);
  writing = undefined;
  if (returning) return;
  const views: View[] = [...left, state];
  left = [];
  let before = views[0]!, steps = toMap();
  if (location.hash !== toHash(before)) write('replaceState', before, steps);
  for (const view of views.slice(1)) {
    const next = isMap(view) ? undefined : isMap(before) ? 1 : steps && steps + 1;
    // The map holds such a number only where the browser did not go back when a page was closed. There the next page takes the same step again.
    // So does a place that is opened from a sheet: nobody could go back to the sheet, since the address does not say what it was about.
    const again = before.sheet || (isMap(before) && steps === 1);
    if (!again && write('pushState', view, next)) steps = next;
    else write('replaceState', view, steps);
    before = view;
  }
  seen = location.hash;
}
function set(next: Partial<AtlasState>, write = true) {
  state = { ...state, ...next };
  if (write && typeof location !== 'undefined') writing ??= setTimeout(writeAddress, 400);
  for (const listener of listeners) listener();
}
/** Turns to another page. It gets its step at once: on a busy map a moment later may be seconds, and Back would lead out of the atlas. */
function turn(to: Pick<AtlasState, 'place' | 'sheet'>) {
  left.push(state);
  set(to);
  if (typeof location !== 'undefined') writeAddress();
}
/** The browser is back at the map, or did not go. Either way the map is what the reader sees, and its address is put right. */
function back() {
  clearTimeout(returning);
  returning = undefined;
  writeAddress();
}
const inRange = (year: number) => Math.max(FIRST, Math.min(LAST, Math.round(year)));

export const toHash = ({ place, year }: Pick<AtlasState, 'place' | 'year'>) => `#${place ?? 'map'}-${year}`;
/** `#barbados-1788` or `#map-1788`. Anything else is the map at 1788. */
export function fromHash(hash: string): Pick<AtlasState, 'place' | 'year'> {
  const found = /^#([a-z0-9_]+)-(\d{4})$/.exec(hash);
  const year = Number(found?.[2]);
  if (!found || year < FIRST || year > LAST) return { place: null, year: START };
  const place = found[1]!;
  if (place === 'map') return { place: null, year };
  return known && !known(place) ? { place: null, year: START } : { place, year };
}

export const atlas = {
  get: () => state,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  setYear: (year: number) => { if (inRange(year) !== state.year) set({ year: inRange(year) }); },
  open(place: string) { if (place !== state.place) turn({ place, sheet: false }); },
  /** Opens the sheet about a line, an event or a piece of ground, or keeps it open for another of them. */
  about() { if (!state.sheet) turn({ place: null, sheet: true }); },
  /** Closing goes back to the map from which the page was opened, and adds no step. Only the year is the one that the reader sees now. */
  close() {
    if (isMap(state)) return;
    if (writing) writeAddress();
    const map = left.findLastIndex(isMap), steps = map < 0 && toMap();
    // Opened and closed again before the address was written: there is nothing to go back from.
    if (map >= 0) left.length = map;
    else if (steps) {
      left = [];
      // Twice over, so that a busy page hears first that the browser is back, and only then that the time is up.
      returning = setTimeout(() => { returning = setTimeout(back, 500); }, 500);
      history.go(-steps);
    }
    set({ place: null, sheet: false });
  },
  toggle(layer: Layer) {
    const layers = new Set(state.layers);
    if (!layers.delete(layer)) layers.add(layer);
    set({ layers });
  },
  setGood: (good: string | null) => set({ good }),
  /** Call once with the ids of places.json. Reads the address, and follows it from then on. */
  start(isPlace: (id: string) => boolean) {
    known = isPlace;
    // An address that is right as it stands is not written again: a later one, followed in the meantime, would be lost under it.
    const read = () => { clearTimeout(writing); writing = undefined; left = []; seen = location.hash; const next = fromHash(seen); set({ ...next, sheet: false }, seen !== toHash(next)); };
    const stepped = () => (returning ? back() : read()), renamed = () => { if (!returning && location.hash !== seen) read(); };
    read();
    addEventListener('popstate', stepped);
    addEventListener('hashchange', renamed);
    return () => { removeEventListener('popstate', stepped); removeEventListener('hashchange', renamed); };
  },
};

export type Atlas = AtlasState & Omit<typeof atlas, 'get' | 'subscribe' | 'start'>;
export function useAtlas(): Atlas {
  return { ...useSyncExternalStore(atlas.subscribe, atlas.get, atlas.get), ...atlas };
}
