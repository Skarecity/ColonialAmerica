// Loads the files that `npm run data` writes. Addresses are relative, so the atlas works wherever it is published.
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import type { AreaProperties, Coverage, EventsFile, FlowsFile, HoldingsFile, MapFact, PlaceFile, PlaceRow, TradeFile } from '../model/data.ts';

/** What the map needs at first view. The passages behind it come later, with the page of each place. */
export interface AtlasData {
  places: PlaceRow[];
  facts: MapFact[];
  flows: FlowsFile;
  holdings: HoldingsFile;
  events: EventsFile;
  coverage: Coverage;
  areas: FeatureCollection<Polygon | MultiPolygon, AreaProperties>;
}
export type Area = Feature<Polygon | MultiPolygon, AreaProperties>;

type Get = (address: string) => Promise<Response>;
const fetchIt: Get = (address) => fetch(address);

export async function loadAtlas(get: Get = fetchIt): Promise<AtlasData> {
  const [places, facts, flows, holdings, events, coverage, areas] = await Promise.all([
    read<AtlasData['places']>('places.json', get),
    read<AtlasData['facts']>('facts-map.json', get),
    read<AtlasData['flows']>('flows.json', get),
    read<AtlasData['holdings']>('holdings.json', get),
    read<AtlasData['events']>('events.json', get),
    read<AtlasData['coverage']>('coverage.json', get),
    read<AtlasData['areas']>('areas/caribbean.geojson', get),
  ]);
  return { places, facts, flows, holdings, events, coverage, areas };
}

/** The page of a place: only for a place that is `built` or `partial` in places.json. */
export const loadPlace = (id: string, get: Get = fetchIt): Promise<PlaceFile> => page('place', id, get);

/** A dossier about a trade: `flow_sugar` or `flow_slave_trade`. */
export const loadTrade = (id: string, get: Get = fetchIt): Promise<TradeFile> => page('trade', id, get);

/** Ids come from the address bar too, so anything that is not an id is refused before it becomes part of an address. */
async function page<T>(kind: 'place' | 'trade', id: string, get: Get): Promise<T> {
  if (!/^[a-z0-9_]+$/.test(id)) throw new Error(`There is no ${kind} called "${id}".`);
  return read<T>(`${kind}/${id}.json`, get);
}

async function read<T>(file: string, get: Get): Promise<T> {
  const address = `./data/${file}`;
  let response: Response;
  try {
    response = await get(address);
  } catch (error) {
    throw new Error(`The atlas could not load ${file}. Check the connection and try again.`, { cause: error });
  }
  if (!response.ok) throw new Error(`The atlas could not load ${file}: the server answered ${response.status}.`);
  try {
    return (await response.json()) as T;
  } catch (error) {
    throw new Error(`The atlas could not read ${file}: it is not the data file it should be.`, { cause: error });
  }
}
