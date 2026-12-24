// Which places stand on the map, and where, in a given year.
import type { AtlasData } from '../data/load.ts';
import type { PlaceRow } from '../model/data.ts';
import type { LonLat } from './kit/map.ts';

/** From Roatán to Cayenne, and from the Guianas to Bermuda. */
const [WEST, SOUTH, EAST, NORTH] = [-88, 3, -51, 33];
export const isNear = ({ lon, lat }: { lon: number; lat: number }): boolean => lon > WEST && lon < EAST && lat > SOUTH && lat < NORTH;

/** Names that stand for several places at once. Their mark lies among the islands, and only while a record counts them together. */
export const GROUPS = new Set(['british_west_indies', 'bermuda_bahamas', 'ceded_islands', 'danish_west_indies', 'dutch_antilles', 'dutch_guianas', 'foreign_caribbean', 'french_caribbean', 'guianas', 'leeward_islands', 'maroons', 'martinique_guadeloupe', 'panama_cartagena', 'puerto_rico_trinidad', 'spanish_america', 'taino_kalinago', 'west_indies']);

/** The places of the first map: researched, or told of by those that are, in the Caribbean and the Guianas. */
export const placesOn = (data: AtlasData): PlaceRow[] => data.places.filter((place) => (place.built || place.partial) && place.kind !== 'partner' && !place.edge && isNear(place));

export const isActive = ({ active: [from, to] }: PlaceRow, year: number): boolean => year >= from && year <= to;

/** Where its people were in this year; null once they had been moved off the map. */
export function spotOf(place: PlaceRow, year: number): LonLat | null {
  const moved = (place.moves ?? []).filter((move) => move.year <= year).sort((a, b) => a.year - b.year).at(-1);
  const at = moved ?? place;
  return isNear(at) ? [at.lon, at.lat] : null;
}
