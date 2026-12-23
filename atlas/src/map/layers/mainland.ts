// Ground around 1788 that the compiled record does not have yet: the claims on the mainland, Belize, Margarita, and the homelands of
// the Saramaka, Ndyuka, Wayuu, Kali'na, Lokono and Miskito. It was drawn by hand for that time (style-frames/kit/make_areas.py says
// from what), so it is shown for a few years only. In any other year the mainland is not drawn on this map yet.
import type { FeatureCollection, MultiPolygon } from 'geojson';
import type { AtlasData } from '../../data/load.ts';
import type { Span } from '../../model/data.ts';
import type { LandMark } from '../marks.ts';
import { heldBy, nameOf } from './land.ts';

export const YEARS: Span = [1776, 1800];

/** style-frames/kit/areas-1788.geojson */
export type Drawn = FeatureCollection<MultiPolygon, {
  id: string;
  place: string;
  holder: string;
  holderKind: 'empire' | 'nation' | 'maroon';
  level: LandMark['level'];
  note: string;
}>;

/** A mark like those of the land layer, with its own shape, because it has none in areas/caribbean.geojson. */
export interface MainlandGround {
  mark: LandMark;
  /** The place whose page it opens. */
  place: string;
  geometry: MultiPolygon;
}

interface Ground {
  /** Given where the ground was so for only some of the years. */
  years?: Span;
  /** Others the note names as living on the same ground. */
  with?: string[];
  /** Given where "held by" would say more than the note does. */
  words?: string;
  /** Given where the file has no note, so that the reader is told what the ground rests on. */
  note?: string;
  /** Given where the file calls the ground documented and names no source for it. */
  level?: LandMark['level'];
}

/** The features of the file that lie outside every compiled area. All its other features are islands and strips that the record has. */
const GROUND: Record<string, Ground> = {
  margarita: { level: 'inferred', note: 'Shown as Spanish in these years. No source for that has been recorded here yet.' },
  saramaka: {},
  ndyuka: {},
  wayuu: {},
  kalina: { with: ['lokono', 'Warao'] },
  lokono: {},
  miskito: {},
  // Cutting as far south as the Sibun was allowed by the convention of 1786 (yucatan/evt/014).
  belize: { years: [1786, 1800], words: 'worked by British wood-cutters, on land that stayed Spanish by treaty' },
  'venezuela-claim': {},
  'new_granada-claim': {},
  'panama_cartagena-claim': {},
  // British from 1763. Spain took St Augustine back in July 1784 (florida/evt/010, florida/evt/012).
  'florida-claim': { years: [1784, 1800] },
  'central_america-claim': {},
  'yucatan-claim': {},
  'essequibo-claim': {},
  'demerara-claim': {},
  'berbice-claim': {},
  'suriname-claim': {},
  'cayenne-claim': {},
};

/** Half a megabyte, so it is fetched on its own and not with the program. */
export const load = async (): Promise<Drawn> => JSON.parse((await import('../../../style-frames/kit/areas-1788.geojson?raw')).default) as Drawn;

/**
 * Draw these after the compiled areas: along the Pomeroon and the Corentyne a homeland runs a little way over a Dutch strip, and there
 * the homeland keeps the ground. The marks have no items to cite, because the file names its sources only in its notes.
 */
export function view(drawn: Drawn, data: AtlasData, year: number): MainlandGround[] {
  if (!within(YEARS, year)) return [];
  return drawn.features.flatMap(({ properties, geometry }) => {
    const { id, place } = properties;
    const ground = GROUND[id];
    const level = ground?.level ?? properties.level;
    const holder = properties.holder === 'britain' ? 'england' : properties.holder;
    if (!ground || !within(ground.years ?? YEARS, year) || (level === 'claimed' && lost(data, place, holder, year))) return [];
    const { kind, name: holderName } = nameOf(data, holder, year);
    const placeName = data.places.find((p) => p.id === place)?.name ?? place;
    const name = holder === place ? `The homeland of ${holderName}` : placeName;
    const names = [holderName, ...(ground.with ?? []).map((other) => nameOf(data, other, year).name)];
    const words = ground.words ?? (level === 'claimed' ? `claimed by ${holderName}, which held only part of it`
      : heldBy(names.map((each) => ({ name: each, sure: true }))) + (properties.level === 'inferred' ? '; how far it reached is our reading' : ''));
    const mark: LandMark = {
      area: id,
      name,
      holder,
      holderKind: kind,
      holderName,
      level,
      edge: level === 'claimed' ? 'dashed' : level === 'inferred' ? 'soft' : 'firm',
      ...(ground.with && { shared: true as const }),
      // The file has straight apostrophes, all other notes curly ones.
      note: ground.note ?? properties.note.replaceAll("'", '’'),
      cites: [],
      label: `${name}: ${words}`,
    };
    return [{ mark, place, geometry }];
  });
}

const within = ([from, to]: Span, year: number): boolean => from <= year && year <= to;

/** Whether the record has the colony itself in other hands that year. Then the file, drawn for 1788, cannot say who claimed the land behind it. */
const lost = (data: AtlasData, colony: string, crown: string, year: number): boolean => {
  const held = data.holdings.rows.filter((r) => r.area === colony && r.level !== 'claimed' && r.from <= year && year <= r.to);
  return held.length > 0 && !held.some((r) => r.holder === crown);
};
