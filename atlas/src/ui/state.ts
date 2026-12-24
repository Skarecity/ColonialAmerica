// The one state of the atlas: which year, which place, which layers. The address bar carries it, so a view can be sent as a link.
import { useSyncExternalStore } from 'react';

export type Layer = 'land' | 'people' | 'trade' | 'events';
export const LAYERS: readonly Layer[] = ['people', 'trade', 'land', 'events'];
export const [FIRST, LAST, START] = [1492, 1804, 1788] as const;

export interface AtlasState {
  year: number;
  /** The place whose page or card is open. */
  place: string | null;
  layers: ReadonlySet<Layer>;
  /** One good at a time (`sugar`), or null for every trade the map draws. */
  good: string | null;
}

let state: AtlasState = { year: START, place: null, layers: new Set<Layer>(['people', 'trade']), good: null };
/** Set once places.json is in. Until then any id in the address is kept, and afterwards an unknown one is dropped. */
let known: ((id: string) => boolean) | null = null;
const listeners = new Set<() => void>();

/** Browsers refuse a page that rewrites its address too often, and a dragged slider would, so the address follows a moment later. */
let writing: ReturnType<typeof setTimeout> | undefined;
function writeHash() {
  writing = undefined;
  if (location.hash !== toHash(state)) history.replaceState(null, '', toHash(state));
}
function set(next: Partial<AtlasState>, write = true) {
  state = { ...state, ...next };
  if (write && typeof location !== 'undefined') writing ??= setTimeout(writeHash, 400);
  for (const listener of listeners) listener();
}
const inRange = (year: number) => Math.max(FIRST, Math.min(LAST, Math.round(year)));

export const toHash = ({ place, year }: Pick<AtlasState, 'place' | 'year'>) => `#${place ?? 'map'}-${year}`;
/** `#barbados-1788` or `#map-1788`. Anything else is the map at 1788. */
export function fromHash(hash: string): { place: string | null; year: number } {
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
  open: (place: string) => set({ place }),
  close: () => set({ place: null }),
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
    const read = () => { clearTimeout(writing); writing = undefined; const next = fromHash(location.hash); set(next, location.hash !== toHash(next)); };
    read();
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  },
};

export type Atlas = AtlasState & Omit<typeof atlas, 'get' | 'subscribe' | 'start'>;
export function useAtlas(): Atlas {
  return { ...useSyncExternalStore(atlas.subscribe, atlas.get, atlas.get), ...atlas };
}
