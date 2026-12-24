/**
 * How a number was made. `counted`: a census, customs book or register (solid). `estimated`: a judgement by a
 * contemporary or a historian (hatched). `modelled`: worked out from a rule (dashed, naming whose model).
 */
export type Kind = 'counted' | 'estimated' | 'modelled';

/** What was counted. Fighting men, tributaries and households are never turned into people silently. */
export type Basis = 'people' | 'fighting_men' | 'tributaries' | 'households' | 'not_people';

/** The passage behind a statement. Readers see `text`; `evidence` appears only in the source drawer. */
export interface Cite {
  item: string;
  /** In older files only; the item's id says the same. */
  text: string;
  evidence?: string;
  recalledPart?: string;
  note?: string;
  sourceIds: string[];
  verification: 'read_in_source' | 'search_snippet' | 'recalled';
}

/** One dated figure for one place. `value` is null when the evidence gives only a range, or no number. */
export interface Fact {
  id: string;
  place: string;
  /** The area or part of the population covered, such as `whole` or `eleven parishes`. */
  scope: string;
  group: string;
  basis: Basis;
  metric: string;
  year: number;
  value: number | null;
  low?: number;
  high?: number;
  unit: string;
  kind: Kind;
  /** Whose model, when `kind` is `modelled`. */
  model?: string;
  /** The source gives the number as a limit: "did not exceed", "fewer than", "at most". */
  limit?: 'upper';
  /** A caution shown to readers beside the figure. */
  warn?: string;
  /** Nobody read this number in its source: we saw it only in a search result, a summary or another writer's book. */
  unread?: true;
  cite: Cite;
}

/** Goods or people moved between two places. Resale and onward legs are never added to first shipments. */
export interface Flow {
  id: string;
  good: string;
  from: string;
  to: string;
  yearFrom: number;
  /** The last year covered, itself included. */
  yearTo: number;
  /** `year`: the figure is a yearly amount. `period`: a total for all the years. `once`: a single shipment. */
  per: 'year' | 'period' | 'once';
  value: number | null;
  low?: number;
  high?: number;
  unit: string;
  /** Low and high weight, only where the source's own unit has a stated conversion. */
  tonnes?: [number, number];
  leg: 'first' | 'resale' | 'onward';
  legal: 'recorded' | 'smuggled' | 'mixed';
  kind: Kind;
  model?: string;
  /** As for a figure. */
  limit?: 'upper';
  warn?: string;
  /** As for a figure: nobody read this number in its source. */
  unread?: true;
  /** Flows that describe the same goods share this name, and only one of them is drawn. */
  overlap: string;
  cite: Cite;
}

/** A dated relation between two parties. `yearTo` is null when no end is recorded. */
export interface Tie {
  id: string;
  a: string;
  b: string;
  nature: string;
  yearFrom: number;
  yearTo: number | null;
  cite: Cite;
}

/** The closest record to a year: of that year, `gap` years away, or none within reach. */
export type Near<T> = { state: 'exact' | 'near'; item: T; gap: number } | { state: 'none' };
