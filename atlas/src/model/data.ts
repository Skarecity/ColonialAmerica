// The shape of every file that `npm run data` writes to public/data. `pipeline/compile.ts` makes them, `src/data/load.ts` loads them.
import type { Basis, Cite, Fact, Flow, Tie } from './types.ts';

/**
 * Source ids in these files carry their dossier, `barbados/ligon1657`, because two dossiers may use one short name for two books.
 * The sources themselves, and the passages (`evidence`), are only in the files under `place` and `trade`: what the map shows about
 * a place is there in full, under the same item id. A flow is in the files of both its ends.
 */
export interface Source {
  id: string;
  citation: string;
  type?: 'primary' | 'secondary' | 'dataset';
  /** Where the text was opened: `ia:...` on archive.org, `gut:...` on Project Gutenberg. */
  ref?: string;
  url?: string;
}

/** What the source drawer shows: the main passage, how a figure was worked out, and any further passages. */
export interface FullCite extends Cite {
  /** The sum behind a figure that the source does not print. */
  formula?: string;
  more?: { sourceId?: string; evidence: string }[];
}

/** First and last year, both included. */
export type Span = [from: number, to: number];

// ---- Loaded at first view -----------------------------------------------------------------------------------------------------------

/** places.json: every place on the map, built or not. */
export interface PlaceRow {
  id: string;
  /** The only name to print. */
  name: string;
  /** For search only: it may hold outsiders' terms of the time. */
  also?: string[];
  kind: 'colony' | 'nation' | 'partner' | 'town';
  lon: number;
  lat: number;
  partOf?: string;
  page: 'full' | 'card';
  /** When the place's own marker is drawn. It never hides an event. */
  active: Span;
  /** Where the people had moved, or been moved, by a year. */
  moves?: { year: number; lon: number; lat: number; note: string }[];
  /** Lies outside the map, which shows it at the edge. */
  edge?: true;
  /** False: this place's own research is not sorted yet, so the map says "not in this atlas yet", never "no record found". */
  built: boolean;
  /** Not built, but `place/<id>.json` exists and holds what the built places say about it: sugar landed in England, for one. */
  partial?: true;
}

/**
 * The years in which the map shows a figure or flow, worked out by the rules of curation/RULES.md, so that nothing is ever on the map
 * twice: not two copies of a count, a region beside its islands, nor a total beside the shipments it adds up. Outside its own years,
 * at most 12 away and never across a year in which the place became another (curation/breaks.json), it is the nearest record: draw it
 * faded, under its own year. The map draws goods as lines and leaves out the figures for them (`not_people`), so a line never gives way to
 * one, and such a figure may stand in its own year beside a line that was carried there. Whoever draws them must then leave out the line.
 */
export interface Drawn {
  drawn: Span[];
}

/**
 * facts-map.json: people counted at a place, and goods it made or sent out where no flow shows them. Other figures are on the pages.
 * Never add up the groups at one place: `total` may stand beside its parts, and `african_all` beside `african_enslaved`, each from its own year.
 */
export interface MapFact extends Fact, Drawn {
  /** Given where the figure is an average or a total of several years. */
  years?: Span;
  /** As on its page: the years for which it may speak, where a break or the place itself allows less than twelve to each side. In some of them the map draws another figure, or none. */
  reach?: Span;
}

export interface MapFlow extends Flow, Drawn {}

/**
 * People taken from Africa to the Americas, from the SlaveVoyages table: the map's only source for this, so no flow in `flows` repeats
 * it. Every figure is modelled. The same people are on the pages as flows named `captives-african_origins-...`.
 */
export interface Crossings {
  model: string;
  warn: string;
  source: Source;
  periods: CrossingPeriod[];
}

export interface CrossingPeriod {
  years: Span;
  /** Everyone landed alive in the period. */
  landed: number;
  /** Everyone put aboard who was not landed. */
  died: number;
  destinations: Destination[];
  /** People landed, by the part of Africa they were taken from. Deaths cannot be given here: the table does not bear it. */
  routes: { from: string; to: string; landed: number }[];
}

export interface Destination {
  /** What `to` in a route points at. */
  id: string;
  name: string;
  /** The places the table counts together here. More than one: never credit the figure to either alone. */
  places: string[];
  landed: number;
  /** Left out where the table shows people put aboard and nobody landed. */
  died?: number;
  /** Years of the period in which slavery was ended in law here, so that the average of all its years is not drawn in them. */
  stopped?: Span;
}

/** flows.json */
export interface FlowsFile {
  flows: MapFlow[];
  crossings: Crossings;
}

/** An event with every place it touched. Places are never a reason to hide it, whatever their `active` years. */
export interface AtlasEvent {
  id: string;
  year: number;
  title: string;
  places: string[];
  /** The caution on a figure that the text repeats. */
  warn?: string;
  cite: FullCite;
}

/** events.json: the events of 1492 to 1804, the years of the slider. Later ones are on the pages. */
export type EventsFile = AtlasEvent[];

/** Who held an area of areas/caribbean.geojson, or claimed it. */
export interface Holding {
  area: string;
  /** A place id where the holder has one. Otherwise words to print; `none` and `unknown` are to be said in words too. */
  holder: string;
  from: number;
  to: number;
  level: 'documented' | 'inferred' | 'claimed';
  shared?: true;
  note: string;
  /** Item ids: keys of `cites`. */
  cites: string[];
}

/** holdings.json */
export interface HoldingsFile {
  rows: Holding[];
  cites: Record<string, Cite>;
  /** The place whose file holds the passages for an area, where that is not the area's own id. */
  pages: Record<string, string>;
}

/** How many records there are for each year from `first` to `last`, in order. A count that two dossiers hold is one record. */
interface CoverageYears {
  first: number;
  last: number;
  facts: number[];
  events: number[];
}

/** coverage.json */
export interface CoverageFile extends CoverageYears {
  /** Movements of people: captives, native captives, migrants and people deported. */
  people: number[];
  /** Movements of goods. Never added to those of people. */
  goods: number[];
  /** The ids of the places on whose own page a figure of the population in that very year stands. */
  counted: string[][];
  flows?: undefined;
}

/** The file, or an older one with a single number for everything moved, which still loads. */
export type Coverage = CoverageFile | (CoverageYears & { flows: number[]; people?: undefined; goods?: undefined; counted?: string[][] });

/** An area to colour, as written in areas/caribbean.geojson. */
export interface AreaProperties {
  area: string;
  name: string;
  /** Drawn by hand: give it a soft edge and say so. */
  approximate?: true;
  note?: string;
}

// ---- Loaded with a page -------------------------------------------------------------------------------------------------------------

export interface PageFact extends Fact {
  cite: FullCite;
  /** `line`: a chart over time. `points`: dated points that no line joins. `text`: said in words only. */
  show: 'line' | 'points' | 'text';
  /** Given where the figure is an average or a total of several years. */
  years?: Span;
  /** The first and last year for which the figure may speak, where a break (curation/breaks.json) or the place itself allows less than twelve years to each side. */
  reach?: Span;
  /** Ids of figures and flows this one already counts. A chart that shows it leaves them out, and no total adds them to it. */
  holds?: string[];
  /** Other records of the same count, kept as witnesses. Never drawn or added. */
  also?: PageFact[];
}

export interface PageFlow extends Flow {
  cite: FullCite;
  /** As for a figure: a shipment does not speak for the years beyond a break at either end. */
  reach?: Span;
  holds?: string[];
  also?: PageFlow[];
}

/** A line that a chart may draw between two of the page's facts. Nothing else may be joined. */
export interface Line {
  from: string;
  to: string;
  style: 'solid' | 'dashed';
}

/** A relation. `a` and `b` are given only where the source names two parties: with more, who dealt with whom is a judgement. */
export interface PageTie extends Omit<Tie, 'a' | 'b'> {
  parties: string[];
  a?: string;
  b?: string;
  warn?: string;
  cite: FullCite;
}

export interface Life {
  id: string;
  aspect: string;
  period: string;
  warn?: string;
  cite: FullCite;
}

export interface Economy {
  id: string;
  commodity: string;
  yearFrom: number;
  yearTo: number;
  rank?: number;
  labour?: string;
  destination: string;
  warn?: string;
  cite: FullCite;
}

export interface MotherCountry {
  id: string;
  yearFrom: number;
  yearTo: number;
  warn?: string;
  cite: FullCite;
}

/** Only quotations read in the source are here. */
export interface Quote {
  id: string;
  text: string;
  /** In English, where `text` is not. */
  translation?: string;
  author: string;
  work: string;
  year: number;
  /** Who wrote it down, when, and how. Always shown with the words. */
  context: string;
  cite: FullCite;
}

/** A figure that exists only for a group of islands. It carries no number: show "counted with ..." and open the group's page. */
export interface CountedWith {
  place: string;
  /** The figure or flow on the group's page. */
  item: string;
  /** The series, for a figure, or the good, for a flow. */
  of: string;
  group?: string;
  basis?: Basis;
  /** For a flow: whether the goods or people were sent from the group or came to it. */
  way?: 'from' | 'to';
  years: Span;
}

/** What a page of either kind holds. */
export interface PageData {
  facts: PageFact[];
  lines: Line[];
  flows: PageFlow[];
  ties: PageTie[];
  life: Life[];
  economy: Economy[];
  motherCountry: MotherCountry[];
  events: AtlasEvent[];
  quotes: Quote[];
  disputes: string[];
  gaps: string[];
  sources: Source[];
}

/**
 * place/<id>.json. For a place that is not built it holds only what the built places say of it: facts, events, and flows from it or to it.
 *
 * What the dossiers tell of a whole group of islands (its laws, a gap in all its records) is on the page of the group, which `partOf`
 * names, and not on the pages of the islands: say there "of the Leeward Islands together" and lead on to it. A group's own page is a
 * card, so it does not repeat what an island's page tells.
 */
export interface PlaceFile extends PageData {
  place: PlaceRow;
  summary?: string;
  countedWith?: CountedWith[];
  /** Trades of a region on this page, by their `overlap`, and those `of` places within it that may count some of the same goods. A list has the one or the other. */
  sameGoods?: { overlap: string; of: string[] }[];
  /**
   * For a region: the places within it whose own pages tell of goods sent out (`from`) or brought in (`to`), as shipments or as figures over the
   * years, or of goods made there and ships that called (`made`). `of` are the years that those records are for, and `years` those for which they may speak.
   */
  tradeWithin?: { place: string; way: 'from' | 'to' | 'made'; of: Span[]; years: Span[] }[];
  /**
   * What the pages of the places within this one hold, and for which years, so that this page never says that no record was found beside one of
   * theirs. `people` are the years for which one of their figures may speak, `counted` the years that those figures are for.
   */
  within?: { place: string; what: Within; of: Span[] }[];
  /** The passages behind the rows of holdings.json that tell who held this place. */
  land?: { cites: Record<string, FullCite> };
}

export type Within = 'economy' | 'rule' | 'life' | 'ties' | 'events' | 'landed' | 'moved' | 'people' | 'counted';

/** trade/<id>.json: a dossier about a trade, which belongs to no one place. */
export interface TradeFile extends PageData {
  id: string;
  name: string;
  summary: string;
}
