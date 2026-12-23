import type { LonLat } from '../kit/map.ts';

/** Which places find room first. */
export const ORDER = ['jamaica', 'saint_domingue', 'cuba', 'santo_domingo', 'puerto_rico', 'guadeloupe', 'martinique', 'barbados', 'kalinago', 'garifuna', 'bahoruco', 'st_vincent', 'dominica', 'grenada', 'trinidad', 'st_kitts', 'curacao', 'st_lucia', 'st_croix', 'tobago', 'antigua', 'bahamas',
  'suriname', 'demerara', 'essequibo', 'berbice', 'cayenne', 'saramaka', 'ndyuka', 'nevis', 'montserrat', 'st_eustatius', 'st_thomas', 'accompong', 'st_john', 'kalina', 'lokono', 'tortola', 'turks_islands'];
export const SHORT: Record<string, string> = { tortola: 'Tortola', kalinago: 'Kalinago', kalinago_st_vincent: 'Kalinago', trelawny_town: 'Trelawny Town', charles_town_maroons: 'Charles Town', moore_town: 'Moore Town', bahoruco: 'Bahoruco', accompong: 'Accompong Maroons', santo_domingo: 'Santo Domingo' };

/**
 * Where a block of people is moored: points on the shore of its own island, best first, and the way the block likes to stand from each, in
 * degrees clockwise from up the screen. The larger islands have several, so that one is in sight however close the reader comes. The way is
 * chosen to keep clear of the island's own ground and of the routes at its port; the rest is worked out on the screen.
 */
export const SHORES: Record<string, [lon: number, lat: number, way: number][]> = {
  saint_domingue: [[-74.3, 18.32, 180], [-72.72, 19.05, 270], [-73.2, 19.93, 0]],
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
/** Names that are never left out for want of room: they are tied to their mark and stand on clear water. */
export const MUST = new Set(['kalinago', 'garifuna']);

/** Where the plate of each event is pinned. One that speaks of many islands is pinned to none and lies on the sea among them. */
export const EVENT_AT: { pin?: [lon: number, lat: number, way: number]; free?: LonLat[] }[] = [
  { free: [[-65.2, 13.9], [-65.6, 13.2], [-64.8, 14.6], [-66.4, 12.9], [-58.2, 15.2]] }, { pin: [-71.62, 17.75, 190] }, { pin: [-78.33, 18.3, 260] }, { pin: [-82.4, 23.16, 330] },
  { free: [[-65.6, 12], [-66, 12.5], [-64.8, 11.7], [-71, 13.4], [-73, 14]] }, { pin: [-72.05, 19.75, 45] }, { pin: [-64.85, 18.4, 20] }, { pin: [-72.75, 19.93, 330] },
];
