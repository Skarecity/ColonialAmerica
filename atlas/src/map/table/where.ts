import type { Area } from '../../data/load.ts';
import type { LonLat } from '../kit/map.ts';

/** Which places find room first. */
export const ORDER = ['jamaica', 'saint_domingue', 'cuba', 'santo_domingo', 'puerto_rico', 'barbados', 'guadeloupe', 'martinique', 'kalinago', 'garifuna', 'bahoruco', 'st_vincent', 'dominica', 'grenada', 'trinidad', 'st_kitts', 'curacao', 'st_lucia', 'st_croix', 'tobago', 'antigua', 'bahamas',
  'suriname', 'demerara', 'essequibo', 'berbice', 'cayenne', 'saramaka', 'ndyuka', 'nevis', 'montserrat', 'st_eustatius', 'st_thomas', 'accompong', 'st_john', 'kalina', 'lokono', 'turks_islands'];
export const SHORT: Record<string, string> = {
  tortola: 'Tortola', trelawny_town: 'Trelawny Town', charles_town_maroons: 'Charles Town', moore_town: 'Moore Town', bahoruco: 'Bahoruco', taino: 'Taíno', accompong: 'Accompong Maroons', santo_domingo: 'Santo Domingo',
  santo_domingo_city: 'City of Santo Domingo', st_george_bermuda: 'St George\u2019s', st_johns_antigua: 'St John\u2019s', kalina: 'Kali\u2019na', san_basilio: 'San Basilio',
};

/**
 * Where a block of people is moored: points on the shore of its own island, best first, and the way the block likes to stand from each, in
 * degrees clockwise from up the screen. The larger islands have several, so that one is in sight however close the reader comes. The way is
 * chosen to keep clear of the island's own ground and of the routes at its port; the rest is worked out on the screen. A fourth number is
 * what it costs a block, in the view of all the islands, to stand above the point: north of Saint-Domingue it would be read as one of the Bahamas.
 */
export const SHORES: Record<string, [lon: number, lat: number, way: number, above?: number][]> = {
  saint_domingue: [[-74.3, 18.32, 180, 1800], [-72.72, 19.05, 270, 1800], [-73.2, 19.93, 0, 1800]],
  jamaica: [[-77.4, 17.74, 190], [-78.3, 18.2, 250], [-77.0, 18.42, 0]],
  cuba: [[-79.6, 21.62, 195], [-82.0, 22.45, 180], [-76.9, 19.88, 190], [-77.2, 21.65, 20], [-75.0, 20.7, 20]],
  santo_domingo: [[-70.55, 18.2, 180], [-69.9, 18.42, 180], [-68.6, 18.2, 160], [-70.0, 19.7, 0], [-71.4, 17.65, 200]],
  puerto_rico: [[-66.5, 17.95, 180], [-66.4, 18.49, 0], [-65.65, 18.2, 120], [-67.2, 18.15, 240]],
  bahamas: [[-75.75, 23.55, 45], [-77.35, 25.05, 45]], turks_islands: [[-71.14, 21.47, 60]],
  st_croix: [[-64.75, 17.68, 180]], st_thomas: [[-64.95, 18.33, 200]], st_john: [[-64.73, 18.32, 160]], st_eustatius: [[-62.99, 17.49, 235]],
  st_kitts: [[-62.83, 17.33, 235]], nevis: [[-62.63, 17.14, 245]], montserrat: [[-62.23, 16.73, 250]],
  guadeloupe: [[-61.8, 16.05, 265]], dominica: [[-61.48, 15.4, 270]], martinique: [[-61.23, 14.72, 270], [-60.85, 14.55, 90]], st_lucia: [[-61.07, 13.88, 270]],
  st_vincent: [[-61.28, 13.24, 270]], garifuna: [[-61.11, 13.31, 75]], grenada: [[-61.79, 12.13, 270], [-61.6, 12.12, 80]], barbados: [[-59.43, 13.16, 90], [-59.6, 13.33, 0]],
  tobago: [[-60.52, 11.3, 75]], trinidad: [[-61.0, 10.55, 80], [-61.5, 10.4, 270]], curacao: [[-69.0, 12.3, 20]],
  demerara: [[-58.16, 6.83, 30]], essequibo: [[-58.6, 7.05, 330]], berbice: [[-57.45, 6.25, 40]], suriname: [[-55.15, 5.98, 0]], cayenne: [[-52.3, 5.02, 35]],
};
/** The way a name likes to stand from its block or its mark, where that is not the way its block stands. */
export const SIDE: Record<string, number> = { cuba: 270, jamaica: 180, saint_domingue: 90, santo_domingo: 180, kalinago: 75, garifuna: 90, bahoruco: 225, accompong: 280, trelawny_town: 0, charles_town_maroons: 0, moore_town: 90, barbuda: 90, antigua: 60, tortola: 20 };
/** Two lands on one island. */
export const BESIDE: Record<string, string> = { saint_domingue: 'santo_domingo', santo_domingo: 'saint_domingue' };
/** Names that are never left out for want of room: they are tied to their mark and stand on clear water. */
export const MUST = new Set(['kalinago', 'garifuna', 'antigua']);
/** Names that have to be there while their people held the ground: until Enriquillo's peace of 1533, the Taíno on Hispaniola. */
export const SURE_UNTIL: Record<string, number> = { taino: 1533 };

/** The ends of an island, for one that has no line above: leeward side first, then windward, south and north. */
export function endsOf({ geometry }: Area): [lon: number, lat: number, way: number][] {
  const points = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).flatMap((rings) => rings[0] ?? []) as LonLat[];
  if (!points.length) return [];
  const most = (by: (p: LonLat) => number) => points.reduce((best, p) => (by(p) > by(best) ? p : best));
  return ([[most(([x]) => -x), 270], [most(([x]) => x), 90], [most(([, y]) => -y), 180], [most(([, y]) => y), 0]] as const).map(([[lon, lat], way]) => [lon, lat, way]);
}
