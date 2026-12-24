// What the layers tell the map to draw in a given year. Pure data: no pixels, colours or DOM, so it can be tested without a canvas.
// src/map/layers/*.ts make these from the compiled files; the map turns them into blocks, ribbons, ground and pins.
import type { Basis, Kind } from '../model/types.ts';
import type { Span } from '../model/data.ts';

/** `exact`: of the year itself. `near`: the nearest record, at most 12 years away, drawn faded under its own year. */
export type When = 'exact' | 'near';

// ---- People: people.view(data, year) -> PeopleMark[], one for every built place active in the year ----------------------------------
export interface PeoplePart {
  /** As in facts-map.json: african_enslaved, african_free, african_all, european, indigenous, mixed, other, total. */
  group: string;
  basis: Basis;
  /** Null when only `low` and `high` are known. Never draw null as 0. */
  value: number | null;
  low: number;
  high: number;
  /** 0 for a single figure; for a range (high - low) / (high + low), so that a wider range is drawn less sharply. */
  blur: number;
  year: number;
  when: When;
  kind: Kind;
  model?: string;
  /** The source gives the number as a limit. `lower` only for those who are left when we take a limit off a total. */
  limit?: 'upper' | 'lower';
  /** Seen only in a search result, never in the source: drawn open, whatever its kind. */
  unread?: true;
  unit: string;
  /** Whom the number leaves out or takes in besides, as the record has it: "only the Maroon towns". Missing where it is everyone of the group. */
  scope?: string;
  warn?: string;
  item: string;
}
export interface PeopleMark {
  place: string;
  /** `counted_with`: only the group of islands named in `with` was counted. `none`: the map has no figure for the year; where a page has one that may speak for it, the label says so. */
  state: When | 'counted_with' | 'none' | 'not_built';
  /** Groups that may stand side by side. A total stands apart in `total` and is never added to them. */
  parts: PeoplePart[];
  total?: PeoplePart;
  /** The total and the groups are of two different counts, so what one has more than the other says nothing. */
  apart?: true;
  with?: string;
  /** Where the mark has no figure: the wider place whose page has one that counts these people too and may speak for the year. The label names it. */
  elsewhere?: string;
  /** One plain sentence for the label, the hover text and screen readers: "no record found", "counted in 1773", "counted with ...". */
  label: string;
}

// ---- Land: land.view(data, year) -> LandMark[], at most one held and any number of claims for each area ------------------------------
export interface LandMark {
  area: string;
  name: string;
  /** Null: nobody lived there (`none`) or no record says who held it (`unknown`); `label` says which. */
  holder: string | null;
  holderKind: 'empire' | 'nation' | 'maroon' | 'other' | 'none' | 'unknown';
  /** What to print, `the Kalinago`. */
  holderName: string;
  level: 'documented' | 'inferred' | 'claimed';
  /** firm: documented. soft: inferred. dashed: only claimed. */
  edge: 'firm' | 'soft' | 'dashed';
  shared?: true;
  approximate?: true;
  note: string;
  cites: string[];
  label: string;
}

// ---- Trade: trade.view(data, year, good) -> RouteMark[] and crossings.view(data, year) -> CrossingMark[] ----------------------------
export interface RouteMark {
  id: string;
  good: string;
  from: string;
  to: string;
  years: Span;
  when: When;
  /** Tonnes a year, low and high: the line's width. `unknown`: known to have existed, never measured or not in weight. */
  width: [number, number] | 'unknown';
  /** The figure in the source's own unit, ready to print. */
  amount: string;
  kind: Kind;
  model?: string;
  unread?: true;
  /** Drawn the same width as the first shipment's share, in its own style, and never added to it. */
  leg: 'first' | 'resale' | 'onward';
  legal: 'recorded' | 'smuggled' | 'mixed';
  /** At an end that stands for a group: the one island that the source counts there, */
  at?: { from?: string; to?: string };
  /** or several counted together: those that the source names, or those that the group's crown held then. */
  ends?: { from?: string[]; to?: string[] };
  warn?: string;
  item: string;
  label: string;
}
/** People taken across the ocean, or sold on from one colony to another. Never in a list, legend, colour or total with goods. */
export interface CrossingMark {
  id: string;
  leg: 'ocean' | 'onward';
  /** An African region (`gold_coast`) for one line of `routes`, or `africa` for a whole destination. For `onward`, a place. */
  from: string;
  to: string;
  /** The places the source counts together at the end of the line. */
  places: string[];
  years: Span;
  when: When;
  /** People landed alive in the whole period, and in an average year of it. Null where the source gives no number. */
  landed: number | null;
  perYear: number | null;
  /** Put aboard and not landed. Only for a whole destination: the source does not bear it for one region's line. */
  died?: number;
  kind: Kind;
  model?: string;
  warn?: string;
  item: string;
  label: string;
}

// ---- Events: events.view(data, year) -> EventMark[]. Never hidden by a place's own years ---------------------------------------------
export interface EventMark {
  id: string;
  year: number;
  /** Years before the slider's year; 0 is this year. The map shows events of the last `REACH` years, older ones fainter. */
  ago: number;
  title: string;
  places: string[];
  warn?: string;
  item: string;
}

/** Everything the map draws at one moment. */
export interface Scene {
  year: number;
  people: PeopleMark[];
  land: LandMark[];
  routes: RouteMark[];
  crossings: CrossingMark[];
  events: EventMark[];
}
