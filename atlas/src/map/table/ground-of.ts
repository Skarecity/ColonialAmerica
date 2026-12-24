// Who held which ground, as colours for the map. The outlines never change, so a new year is only new colours.
import type { AtlasData } from '../../data/load.ts';
import type { AreaData, AreaPaint, AreaProperties, PaintArea } from '../kit/map.ts';
import { type Drawn, YEARS, view as mainland } from '../layers/mainland.ts';
import { view } from '../layers/land.ts';
import type { LandMark } from '../marks.ts';
import drawnText from './drawn-1788.geojson?raw';
import { METAL, OTHER, OWN } from './holders.ts';

const NONE: AreaPaint = { color: '#000000', alpha: 0 };
/** Areas that meet on land. Where one holder had both, no seam may show between them. */
const TOUCH: Record<string, string[]> = {
  saint_domingue: ['santo_domingo', 'bahoruco'], santo_domingo: ['saint_domingue', 'bahoruco'], bahoruco: ['santo_domingo', 'saint_domingue'],
  jamaica: ['trelawny_town', 'accompong', 'moore_town', 'charles_town_maroons'], trelawny_town: ['jamaica', 'accompong'], accompong: ['jamaica', 'trelawny_town'],
  moore_town: ['jamaica', 'charles_town_maroons'], charles_town_maroons: ['jamaica', 'moore_town'], martinique: ['martinique_capesterre'], martinique_capesterre: ['martinique'],
  st_vincent: ['st_vincent_windward'], st_vincent_windward: ['st_vincent'], st_martin_french: ['st_martin_dutch'], st_martin_dutch: ['st_martin_french'],
  essequibo: ['demerara'], demerara: ['essequibo', 'berbice'], berbice: ['demerara'],
};
/** Ground drawn by hand for the years round 1788, which the compiled record does not have. */
const drawn = JSON.parse(drawnText) as Drawn;

/** Every area of the map: those of the atlas, each to be coloured twice, and the ground drawn by hand. */
export function areasOf(data: AtlasData): AreaData {
  const own = data.areas.features.map(({ geometry, properties: { area, name } }) => ({ type: 'Feature' as const, geometry, properties: { place: area, id: area, note: name, both: true as const } }));
  const hand = (drawn as unknown as AreaData).features, claimed = ({ properties }: AreaData['features'][number]) => properties.level === 'claimed';
  // Later areas lie over earlier ones: the hinterland a crown claimed under everything, and a homeland over its island.
  return { type: 'FeatureCollection', features: [...hand.filter(claimed), ...own, ...hand.filter((area) => !claimed(area))] };
}

export interface Held { held?: LandMark; claims: LandMark[] }
/** The marks of one year: for each area who held it and who claimed it, and for ground drawn by hand its one mark. */
export function groundsOf(land: LandMark[], data: AtlasData, year: number): Map<string, Held> {
  const areas = new Map<string, Held>();
  for (const mark of land) {
    const entry = areas.get(mark.area) ?? { claims: [] };
    if (mark.level === 'claimed') entry.claims.push(mark); else entry.held ??= mark;
    areas.set(mark.area, entry);
  }
  for (const { mark } of mainland(drawn, data, year)) areas.set(mark.area, mark.level === 'claimed' ? { claims: [mark] } : { held: mark, claims: [] });
  if (year >= YEARS[0] && year <= YEARS[1]) areas.set('kalinago', { claims: [], held: KALINAGO });
  return areas;
}
/** The east coast of Dominica. The compiled record names one holder for the whole island, and this ground was not that holder's. */
const KALINAGO: LandMark = {
  area: 'kalinago', name: 'The east coast of Dominica', holder: 'kalinago', holderKind: 'nation', holderName: 'the Kalinago', level: 'inferred', edge: 'soft', approximate: true, cites: [],
  note: drawn.features.find(({ properties }) => properties.id === 'kalinago')?.properties.note ?? '', label: 'The east coast of Dominica: held by the Kalinago; how far it reached is our reading',
};

const colourOf = (holder: string, kind: LandMark['holderKind']) => kind === 'empire' ? METAL[holder]?.color ?? OTHER : kind === 'nation' || kind === 'maroon' ? OWN : OTHER;
const punchOf = (holder: string, kind: LandMark['holderKind']) => kind === 'empire' ? METAL[holder]?.punch ?? 0 : 6;

/** What the map knows of a point of ground. `side` tells the holder from the claimant. */
export const markOf = (properties: AreaProperties | undefined, side: 'held' | 'claim', areas: Map<string, Held>): LandMark | undefined => {
  const entry = properties && areas.get(properties.id ?? properties.place);
  return side === 'held' ? entry?.held : entry?.claims[0];
};

/** Whether some ground was held in a year by none of those who have a colour of their own: by settlers, by rebels, by the government of Haiti. */
export const othersHold = (data: AtlasData, year: number): boolean => [...groundsOf(view(data, year), data, year).values()].some(({ held }) => held?.holderKind === 'other');

export const colours = (areas: Map<string, Held>): PaintArea => (properties, side) => {
  const { id, both, level } = properties;
  const mark = markOf(properties, both ? side : level === 'claimed' ? 'claim' : 'held', areas);
  if (!mark?.holder || mark.holderKind === 'none' || mark.holderKind === 'unknown') return NONE;
  const { holder, holderKind, edge } = mark;
  const seamless = both && TOUCH[id ?? '']?.some((other) => { const next = areas.get(other); return (side === 'held' ? next?.held : next?.claims[0])?.holder === holder; });
  return { color: colourOf(holder, holderKind), soft: seamless ? 0 : edge === 'soft' ? 0.6 : holderKind === 'empire' ? 0.1 : 0.35, kind: punchOf(holder, holderKind) };
};
