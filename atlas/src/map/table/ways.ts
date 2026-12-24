// The way each line takes over the sea. Most were drawn by hand through passages that ships could take; no source gives the way of a voyage.
import type { AtlasData } from '../../data/load.ts';
import type { LonLat } from '../kit/map.ts';
import { lane, laneFrom } from '../lanes.ts';
import type { RouteMark } from '../marks.ts';
import { isNear } from '../places.ts';
import drawn from './ways.json';

const HAND = drawn as unknown as Record<string, LonLat[][]>;
/** Ways drawn for a port that serves several places at once. The nearest port of a group stands for it, and its page says so. */
const PORT: Record<string, string> = {
  montserrat: 'montserrat_nevis', nevis: 'montserrat_nevis', essequibo: 'essequibo_demerara', demerara: 'essequibo_demerara', trinidad: 'trinidad_tobago', tobago: 'trinidad_tobago',
  st_croix: 'danish_west_indies', st_thomas: 'danish_west_indies', st_john: 'danish_west_indies', berbice: 'demerara',
};
/** Groups of colonies that the source does not divide, and the places where a line for the whole group may come to land. */
const LANDS: Record<string, string[]> = { dutch_guianas: ['suriname', 'demerara'], guianas: ['suriname'], dutch_antilles: ['curacao', 'st_eustatius'], danish_west_indies: ['danish_west_indies'], leeward_islands: ['antigua'], martinique_guadeloupe: ['martinique'], puerto_rico_trinidad: ['puerto_rico'], ceded_islands: ['grenada'], bermuda_bahamas: ['bahamas'] };
/** The source names no island here, so there is nowhere for a line to go. */
const NOWHERE = new Set(['british_west_indies', 'french_caribbean', 'west_indies', 'foreign_caribbean', 'spanish_america', 'brazil', 'african_origins']);
/** All the British or all the French islands. Their goods are too much to be left off the map because the source names no island. People sold on
 *  from there are told in words, as before. */
export const WHOLE = new Set(['british_west_indies', 'french_caribbean']);
/** Open water north of the islands of a group, where the ways from all of them can meet and the line of their goods sets out. */
const MEET: Record<string, LonLat> = { british_west_indies: [-65.3, 21.4], french_caribbean: [-66.6, 21.8], martinique_guadeloupe: [-60.4, 17.6] };
/** For any other group they meet on the way of one of its ports, this many degrees north of the last island. */
const BEYOND = 1.2;
const EUROPE = ['england', 'france', 'spain', 'netherlands', 'denmark', 'portugal', 'northern_europe', 'scotland', 'ireland', 'sweden'];

const found = new Map<string, LonLat[][]>();
/** From one place to one or more, in the order of travel. Two ways where ships left by either side of an island. */
export function waysOf(from: string, to: string[], data: AtlasData): LonLat[][] {
  const key = `${from}>${to.join()}`;
  let ways = found.get(key);
  if (!ways) { ways = look(from, to, data); found.set(key, ways); }
  return ways;
}

/** The way of a shipment of goods. */
export function goodsWays(from: string, to: string, data: AtlasData): LonLat[][] {
  const ways = waysOf(from, [to], data);
  return MEET[from] && (ways.length > 0 || WHOLE.has(from)) && !NOWHERE.has(to) ? [laneFrom(MEET[from], LANDS[to]?.[0] ?? to, data.places)] : ways;
}

/** A shipment as it is drawn: its ways, and, where a record counts several islands together, a thin way between each of them and the
 *  point where they meet. Nothing says how much was whose, so the thin ways are all alike. */
export interface Shipment { ways: LonLat[][]; stems: { place: string; path: LonLat[] }[] }
const shipped = new Map<string, Shipment>();
export function shipment({ from, to, at, ends }: Pick<RouteMark, 'from' | 'to' | 'at' | 'ends'>, data: AtlasData): Shipment {
  const key = [from, to, at?.from, at?.to, ends?.from, ends?.to].join('>');
  let known = shipped.get(key);
  if (!known) { known = gathered(from, to, { ...at }, { ...ends }, data); shipped.set(key, known); }
  return known;
}
/** Degrees at which two thin ways count as one. */
const TOUCH = 0.22;
/** Thin ways that would run side by side join and go on as one, or a bundle of them would look like the counted threads of a skein. The
 *  longest way is whole, and each of the others ends where it meets one that is there. All of them run away from their islands. */
function joined(stems: Shipment['stems']): Shipment['stems'] {
  const long = (path: LonLat[]) => path.reduce((sum, [x, y], i) => sum + (i ? Math.hypot(x - path[i - 1]![0], y - path[i - 1]![1]) : 0), 0);
  const cut = new Map<string, LonLat[]>();
  for (const { place, path } of [...stems].sort((a, b) => long(b.path) - long(a.path))) {
    let end: LonLat[] = path;
    for (let i = 1; i < path.length && end === path; i += 1) {
      let least = TOUCH;
      for (const other of cut.values()) for (let k = 1; k < other.length; k += 1) {
        const [[x, y], [x0, y0], [x1, y1]] = [path[i]!, other[k - 1]!, other[k]!], [dx, dy] = [x1 - x0, y1 - y0];
        const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1))), at: LonLat = [x0 + dx * t, y0 + dy * t], far = Math.hypot(x - at[0], y - at[1]);
        if (far < least) [least, end] = [far, [...path.slice(0, i), at]];
      }
    }
    cut.set(place, end);
  }
  return stems.map(({ place }) => ({ place, path: cut.get(place)! }));
}

function gathered(from: string, to: string, at: { from?: string; to?: string }, ends: NonNullable<RouteMark['ends']>, data: AtlasData): Shipment {
  const side = ends.from?.length ? 'from' : ends.to?.length ? 'to' : null, islands = side ? ends[side]! : [];
  /** The port that gives the line its way: the one that stands for the group, if it was counted, or else the first that was. */
  const port = (id: string, places: string[] | undefined) => MEET[id] || !places?.length ? id : LANDS[id]?.find((place) => places.includes(place)) ?? places[0]!;
  const ways = goodsWays(at.from ?? port(from, ends.from), at.to ?? port(to, ends.to), data), [way] = ways;
  if (!side || !way) return { ways, stems: [] };
  // Work outward from the islands, whichever way the goods went.
  let out = side === 'from' ? way : way.toReversed();
  if (side === 'to' || !MEET[from]) {
    const far = data.places.filter(({ id }) => islands.includes(id)).reduce((most, { lat }) => Math.max(most, lat), -90) + BEYOND;
    const first = out.findIndex(([, lat]) => lat > far);
    // Too short a way to part: it only ends at the group, and its card says so.
    if (first < 1) return { ways, stems: [] };
    const [[x0, y0], [x1, y1]] = [out[first - 1]!, out[first]!];
    out = [[x0 + (x1 - x0) * (far - y0) / (y1 - y0), far].map((v) => Math.round(v * 1000) / 1000) as LonLat, ...out.slice(first)];
  }
  const stems = joined(islands.map((place) => ({ place, path: laneFrom(out[0]!, place, data.places).reverse() }))).map(({ place, path }) => ({ place, path: side === 'from' ? path : path.reverse() }));
  return { ways: [side === 'from' ? out : out.toReversed()], stems };
}

function look(from: string, to: string[], data: AtlasData): LonLat[][] {
  if (NOWHERE.has(from)) return [];
  if (from === 'africa') {
    const ports = new Set<string>();
    for (const id of to) for (const at of LANDS[id] ?? [id]) { const port = HAND[`africa>${at}`] ? at : PORT[at] ?? at; if (HAND[`africa>${port}`]) ports.add(port); }
    // The table counts Tobago and Trinidad, or all the Danish islands, together: one way for them all.
    return [...ports].map((port) => HAND[`africa>${port}`]![0]!);
  }
  const [end] = to;
  if (!end || NOWHERE.has(end)) return [];
  // A line that touches no place of this map would only pass over it.
  if (![from, end].some((id) => { const place = data.places.find((row) => row.id === id); return place && isNear(place); })) return [];
  const start = LANDS[from]?.[0] ?? from, port = (id: string) => HAND[id] ?? null;
  const own = port(`${start}>${end}`) ?? port(`${PORT[start]}>${end}`) ?? (EUROPE.includes(end) ? EUROPE.map((other) => port(`${start}>${other}`) ?? port(`${PORT[start]}>${other}`)).find(Boolean) : null);
  if (own) return own;
  const way = lane(LANDS[from]?.[0] ?? from, LANDS[end]?.[0] ?? end, data.places);
  return way.length > 1 ? [way] : [];
}
