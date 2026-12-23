import type { Cite, Kind } from '../../src/model/types.ts';
import raw from './data-1788.json' with { type: 'json' };

/**
 * The one set of figures that all three styles draw: the Caribbean and the Guianas in 1788. Every number comes from an item in
 * research/dossiers, named in `item`, or from the SlaveVoyages table in research/data.
 *
 * What a style must keep to:
 * - `counted` solid, `estimated` hatched, `modelled` dashed, with the name in `model` beside it.
 * - A figure from another year is drawn fainter and carries its own year. See `yearsAway`.
 * - A null figure means that no record was found. Say so in words. Never leave a blank or draw a zero.
 * - People landed are people. Never draw them with, or like, the goods.
 */

type LonLat = [number, number];
/** `near` is the Caribbean sheet. `wide` places lie east of it, on the sheet that runs out over the Atlantic. */
export type SheetName = 'near' | 'wide';
export type Group = 'enslaved' | 'freeOfColour' | 'white' | 'native' | 'total';
/** A key into `Data1788.sources`, such as `barbados/pitman`. */
export type SourceKey = string;

/** What stands behind every figure. */
interface Sourced {
  /** The dossier item, such as `saint_domingue/obs/026`. */
  item: string;
  /** Other items that hold the same fact, or part of it. */
  alsoItems?: string[];
  /** The number is printed in the passage that `item` quotes, beside the number the item itself records. */
  sharesPassage?: true;
  /** `search_snippet`: we saw only a search extract, not the page. Tell readers so. */
  verification: Cite['verification'];
  sources: SourceKey[];
}

/** One number of people: `value`, or `low` and `high` when the source gives a range. */
export interface Figure extends Sourced {
  value?: number;
  low?: number;
  high?: number;
  /** Families are never turned into people. */
  unit: 'people' | 'families';
  year: number;
  kind: Kind;
  model?: string;
  /** Who and where was counted. */
  scope: string;
  /** The source's own name for the group, where it differs from ours. Not for headings. */
  said?: string;
  /** A caution to show beside the figure. */
  note?: string;
  /** The items added up, where the total is our sum. */
  sumOf?: string[];
}

/** Null means that no record was found for that group. */
export interface Groups extends Record<Group, Figure | null> {
  /** True when every figure belongs to one count. When false, never show the groups as shares of `total`. */
  oneCount: boolean;
}

export interface People extends Groups {
  /** The total of the count the groups belong to, where `total` is from another year. */
  groupsTotal?: Figure;
  /** People whom the source does not sort into our groups. Part of the total, so they must be shown. */
  unsplit?: (Figure & { label: string })[];
  /** A second count that disagrees. Show both, and never join them with a line. */
  otherCount?: Groups & { label: string };
  note?: string;
  /** What `note` rests on, where that is not one of the figures. */
  alsoItems?: string[];
  sources?: SourceKey[];
}

export interface Holder {
  /** Matches `holder` in areas-1788.geojson. All the Maroon towns of Jamaica and Bahoruco share `maroons`. */
  id: string;
  name: string;
  kind: 'empire' | 'nation' | 'maroon';
  /** `recalled`: general knowledge that no dossier item supports yet. */
  basis: 'item' | 'recalled';
  items?: string[];
  sources?: SourceKey[];
  note?: string;
}

export interface Place {
  /** As in curation/places.json, except `st_barthelemy` and `kalinago_st_vincent`, which are not there yet. */
  id: string;
  name: string;
  kind: 'island' | 'mainland' | 'nation' | 'maroon';
  lon: number;
  lat: number;
  sheet: SheetName;
  /** Set when the point is not exact. Says what it stands for. */
  approximate?: string;
  /** Who held the ground in 1788. */
  holder: Holder;
  /** St Martin was shared. */
  alsoHeldBy?: Holder;
  /** An empire's claim to ground it did not hold. Draw it unlike ground held. */
  claimedBy?: { by: string[]; note: string; items: string[]; sources: SourceKey[] };
  /** The place whose island or colony this community lived in. */
  onIsland?: string;
  people: People | null;
  /** Given when `people` is null. */
  reason?: 'no record found within 12 years';
  /** The people here are inside another record: a place's own, or one in `jointRecords`. Show this instead of `reason`, and never add
   *  them again. */
  countedWith?: { place?: string; record?: string; note: string };
  /** For editors only: a nearer figure still to be added to the dossiers, a figure that must not be added, or how a doubtful reading was
   *  settled. Not for readers. */
  editorLead?: string;
}

/** One number for several places together. */
export interface JointRecord { id: string; name: string; covers: string[]; figure: Figure; note: string }

/** Sugar shipped in one year. */
export interface GoodsFlow extends Sourced {
  id: string;
  good: 'sugar';
  /** More than one place where the source gives them as one amount. */
  from: string[];
  /** `stated` is false where the source names no destination. Then show `note`. */
  to: { id: string; name: string; stated: boolean; note?: string };
  /** In the source's own unit. */
  value: number;
  unit: string;
  /** Low and high. Absent where the unit has no stated weight; then `noTonnes` says why, and no width may stand for it. */
  tonnes?: [number, number];
  conversion?: string;
  noTonnes?: string;
  year: number;
  /** The value is the source's yearly average around `year`. */
  yearlyAverage?: true;
  kind: Kind;
  model?: string;
  /** Resale is sugar already counted when another island first shipped it. Never add the two. */
  leg: 'first' | 'resale';
  note?: string;
  /** Ids in `crossings`. Two when the source does not say how the amount divided: draw both alike and give the number once. */
  crossings: string[];
  /** For editors only, as on `Place`. */
  editorLead?: string;
}

export interface GoodsGap { places: string[]; why: string; item?: string; sources?: SourceKey[] }

export interface Landed {
  region: string;
  landed: number;
  /** An average over the 25 years. Never call it the number for 1788. Null when it is below one person a year: those people were still
   *  landed, so never print 0. `averageText` gives the words. */
  averagePerYear: number | null;
}

/** People carried from Africa and landed alive, 1776 to 1800. */
export interface CaptiveFlow {
  id: string;
  to: string;
  /** The table's own name for the destination. */
  column: string;
  places: string[];
  landed: number;
  averagePerYear: number;
  byRegion: Landed[];
  note?: string;
  alsoItems?: string[];
  /** The table does not name the islands. No line can be drawn, so the number must be given in words. */
  unplaced?: true;
  /** As for goods: two lines share one number. */
  crossings: string[];
}

export interface Captives extends Omit<Sourced, 'alsoItems' | 'sharesPassage'> {
  period: [number, number];
  years: number;
  kind: 'modelled';
  model: string;
  basis: string;
  credit: string;
  retrieved: string;
  /** Show this wherever `averagePerYear` appears. */
  averageMeans: string;
  /** Each flow's regions add up to its total within a few people, because the table was rounded. */
  flows: CaptiveFlow[];
  byRegion: Landed[];
  landed: number;
  averagePerYear: number;
  /** For the whole region and the whole period only. Never divide it among islands or parts of Africa. */
  diedAtSea: { people: number; embarked: number; landed: number; averagePerYear: number; kind: 'modelled'; model: string; period: [number, number]; note: string };
  leftOut: { column: string; landed: number; why: string }[];
  note: string;
}

/** A sea path drawn by hand through passages that ships could take. No source gives the route, and it is not the track of a voyage. Say
 *  `words.schematic` nearby. */
export interface Crossing {
  id: string;
  schematic: true;
  direction: 'out' | 'in';
  port: string;
  through: string[];
  sheet: SheetName;
  /** In the order of travel, on the sheet named by `sheet`. */
  path: LonLat[];
  /** The rest of the way over the open Atlantic, for the wide sheet. Shares one point with `path`. Empty when `sheet` is `wide`. */
  open: LonLat[];
}

export interface EvidenceYear {
  year: number;
  /** How many places have a record of population from that year. 0 means that no record was found. */
  places: number;
  ids: string[];
}
export interface Evidence {
  from: number;
  to: number;
  outOf: number;
  /** What counts as a record, and what does not. Both are for readers. */
  counts: string;
  leftOut: string;
  years: EvidenceYear[];
}

export interface HistoryEvent extends Sourced {
  year: number;
  title: string;
  text: string;
  places: string[];
  /** The passage behind a sentence of `text` that the item does not quote. */
  passage?: { source: SourceKey; page: string; evidence: string };
}

export interface ShippedGood extends Sourced {
  good: string;
  value: number;
  unit: string;
  tonnes: [number, number];
  year: number;
  kind: Kind;
  note?: string;
}

export interface Card {
  place: string;
  name: string;
  where: string;
  /** The heading. */
  finding: string;
  /** Two figures each: the returns of 1788, then Moreau de Saint-Méry's for 1789. */
  groups: { group: Group; label: string; figures: Figure[] }[];
  disagreement: string;
  shipped: { year: number; to: string; goods: ShippedGood[]; note: string; alsoItems: string[] };
  captives: {
    landed: number; averagePerYear: number; period: [number, number]; kind: 'modelled'; model: string; item: string; text: string; byRegion: Landed[]; sources: SourceKey[];
    inOneYear: Sourced & { year: number; people: number; men: number; women: number; boys: number; girls: number; kind: Kind; note: string };
    bornInAfrica: { text: string; item: string; sources: SourceKey[] };
  };
  /** Reported speech. `writtenDownBy` and `setting` must be shown with it. */
  passage: Sourced & {
    text: string; language: string; translation: string; translatedBy: string; speaker: string; year: number; who: string; writtenDownBy: string; setting: string;
    whoSource: { source: SourceKey; evidence: string };
  };
  notFound: string[];
  picture: {
    id: string;
    /** Under atlas/public. */
    file: string;
    width: number; height: number;
    /** The engraving without its page margins: left, top, right, bottom, as shares of the picture. */
    plate: [number, number, number, number];
    title: string; maker: string; year: number; alt: string; caption: string; credit: string; licence: string; page: string; changes: string;
  };
  sources: { source: SourceKey; usedFor: string }[];
}

export interface Source { citation: string; type: 'primary' | 'secondary' | 'dataset'; url?: string }

export interface Data1788 {
  year: number;
  /** A record further from `year` than this is not used. */
  maxGap: number;
  /** Wording that all three styles share. */
  words: Record<'noRecord' | 'noRecordLong' | Kind | 'otherYear' | 'schematic' | 'average' | 'resale', string> & { groups: Record<Group, string> };
  places: Place[];
  jointRecords: JointRecord[];
  goods: GoodsFlow[];
  /** Places with no sugar figure, and why. */
  goodsGaps: GoodsGap[];
  captives: Captives;
  crossings: Crossing[];
  evidence: Evidence;
  /** In order of year. */
  events: HistoryEvent[];
  card: Card;
  sources: Record<SourceKey, Source>;
}

/** The figures, bundled with the page. Nothing is fetched. */
export function loadData(): Data1788 {
  return raw as unknown as Data1788;
}

/** How far a record is from 1788. Anything but 0 is drawn fainter, with its own year beside it. */
export const yearsAway = (figure: { year: number }, year = 1788): number => Math.abs(figure.year - year);

/** `405,000` or `45,000 to 50,000`, with the unit only when it is not people. Null gives the words for a missing record. */
export function figureText(figure: Figure | null, noRecord = 'No record found'): string {
  if (!figure) return noRecord;
  const text = (n: number) => n.toLocaleString('en-GB');
  const amount = figure.value !== undefined ? text(figure.value) : `${text(figure.low!)} to ${text(figure.high!)}`;
  return figure.unit === 'people' ? amount : `${amount} ${figure.unit}`;
}

/** A yearly average of people landed. Never 0, because someone was landed. */
export const averageText = (average: number | null): string => average === null ? 'fewer than 1' : average.toLocaleString('en-GB');

/** The whole path in the order of travel, for the wide sheet: from port to open sea, or from open sea to port. */
export function wholePath({ direction, path, open }: Crossing): LonLat[] {
  return direction === 'out' ? [...path, ...open.slice(1)] : [...open.slice(0, -1), ...path];
}
