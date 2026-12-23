// The way each line takes over the sea. Most were drawn by hand through passages that ships could take; no source gives the way of a voyage.
import type { AtlasData } from '../../data/load.ts';
import type { LonLat } from '../kit/map.ts';
import { lane } from '../lanes.ts';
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
/** Goods of all the British or all the French islands together set out from the open sea between the islands, by the way of lanes.ts: their figures
 *  are too large to be left off the map because the source names no island. People sold on from there are told in words, as before. */
export const WHOLE = new Set(['british_west_indies', 'french_caribbean']);
/** They begin north of this, clear of the strokes that stand for the people carried to Jamaica. */
const CLEAR = 16.9;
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
  if (ways.length > 0 || !WHOLE.has(from) || NOWHERE.has(to)) return ways;
  const way = lane(from, LANDS[to]?.[0] ?? to, data.places).filter(([, lat]) => lat > CLEAR);
  return way.length > 1 ? [way] : [];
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
  if (own) return LANDS[from] && LANDS[from][0] !== from ? own.map((way) => fromMiddle(from, way, data)) : own;
  const way = lane(LANDS[from]?.[0] ?? from, LANDS[end]?.[0] ?? end, data.places);
  return way.length > 1 ? [way] : [];
}

/** A line for a whole group of islands starts from the middle of the group, not from the port of one of them. */
function fromMiddle(group: string, way: LonLat[], data: AtlasData): LonLat[] {
  const at = data.places.find(({ id }) => id === group);
  if (!at) return way;
  const rest = way.findIndex(([, lat]) => lat > at.lat + 1.4);
  return rest < 1 ? way : [[at.lon, at.lat], ...way.slice(rest)];
}
