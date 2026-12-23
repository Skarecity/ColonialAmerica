// People taken across the ocean, people sold on from one colony to another, and, always apart from both, people who moved or were sent away.
import type { AtlasData } from '../../data/load.ts';
import type { CrossingPeriod, Destination, MapFlow, Span } from '../../model/data.ts';
import type { Kind } from '../../model/types.ts';
import type { CrossingMark, When } from '../marks.ts';

/** `captives`: people taken from Africa, and people sold on. `native_captives`: Native people, whom the map colours apart from them. */
export interface Crossing extends CrossingMark {
  who: 'captives' | 'native_captives';
}
/** One record of people sold on, or of Native people taken captive. */
export interface Onward extends Crossing {
  /** The dossier's own words on the record. */
  text: string;
  /** Seen only in a search result, not in the source itself. */
  snippet?: true;
}
/** People who moved of their own will or by flight (`migrants`), and people sent away but not sold (`deported`). */
export interface Move {
  id: string;
  who: 'migrants' | 'deported';
  from: string;
  to: string;
  years: Span;
  when: When;
  /** People in the whole period, and in an average year of it. Null where the source gives no such number. */
  people: number | null;
  perYear: number | null;
  kind: Kind;
  model?: string;
  warn?: string;
  item: string;
  text: string;
  label: string;
}

/** What the table says of one destination, or of all of them together (`id` is null). */
export interface Landing {
  id: string | null;
  name: string;
  places: string[];
  years: Span;
  landed: number;
  perYear: number;
  died?: number;
  regions: { id: string; name: string; landed: number }[];
}

/** From north to south down the west coast of Africa, then round to the east. */
const COAST = ['senegambia', 'sierra_leone', 'windward_coast', 'gold_coast', 'bight_of_benin', 'bight_of_biafra', 'west_central_africa', 'southeast_africa'];
const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

export const number = (n: number): string => n.toLocaleString('en-GB', { maximumFractionDigits: 0 });
export const people = (n: number): string => (n === 1 ? '1 person' : `${number(n)} people`);
export const perYearInWords = (n: number): string => (n < 1 ? 'fewer than one a year' : `about ${number(n)} a year`);
const lengthOf = ([from, to]: Span): number => to - from + 1;
const holds = ([from, to]: Span, year: number): boolean => from <= year && year <= to;
export const yearsInWords = ([from, to]: Span): string => (from === to ? `in ${from}` : `from ${from} to ${to}`);

/** The printed name of a place, or of a destination in the SlaveVoyages table. */
export function nameOf(data: AtlasData, id: string): string {
  const destination = data.flows.crossings.periods.flatMap((period) => period.destinations).find((d) => d.id === id);
  return destination?.name ?? data.places.find((place) => place.id === id)?.name ?? id.replaceAll('_', ' ');
}
const placeName = (data: AtlasData, id: string): string => data.places.find((place) => place.id === id)?.name ?? id.replaceAll('_', ' ');

export const periodAt = (data: AtlasData, year: number): CrossingPeriod | undefined => data.flows.crossings.periods.find((period) => holds(period.years, year));

/** A destination by its own id, or every destination that counts the place with this id. */
function destinationsAt(period: CrossingPeriod, id: string): Destination[] {
  const own = period.destinations.filter((destination) => destination.id === id);
  return own.length > 0 ? own : period.destinations.filter((destination) => destination.places.includes(id));
}

export function view(data: AtlasData, year: number): Crossing[] {
  return [...ocean(data, year), ...onward(data, year)];
}

/** One mark for each destination where anyone was landed in the period that holds the year. */
function ocean(data: AtlasData, year: number): Crossing[] {
  const period = periodAt(data, year);
  if (!period) return [];
  const { model, warn, source } = data.flows.crossings;
  return period.destinations.filter((destination) => destination.landed > 0).map(({ id, name, places, landed, died }) => {
    const perYear = landed / lengthOf(period.years);
    const dead = died === undefined ? '' : ` ${number(died)} more died on the way.`;
    return {
      id: `africa-${id}-${period.years[0]}`, who: 'captives', leg: 'ocean', from: 'africa', to: id, places, years: period.years, when: 'exact',
      landed, perYear, ...(died === undefined ? {} : { died }), kind: 'modelled', model, warn, item: source.id,
      label: `${name}: ${people(landed)} from Africa landed alive ${yearsInWords(period.years)}, ${perYearInWords(perYear)}.${dead} Worked out by ${model}, not counted.`,
    };
  });
}

/** The parts of Africa that the people of one destination were taken from. Landed only: the table does not bear deaths here. */
export function routesTo(data: AtlasData, year: number, destination: string): Crossing[] {
  const period = periodAt(data, year);
  if (!period) return [];
  const { model, warn, source } = data.flows.crossings;
  return destinationsAt(period, destination).flatMap(({ id, name, places }) => period.routes.filter((route) => route.to === id).map(({ from, landed }): Crossing => {
    const perYear = landed / lengthOf(period.years);
    return {
      id: `${from}-${id}-${period.years[0]}`, who: 'captives', leg: 'ocean', from, to: id, places, years: period.years, when: 'exact',
      landed, perYear, kind: 'modelled', model, warn, item: source.id,
      label: `${placeName(data, from)} to ${name}: ${people(landed)} landed alive ${yearsInWords(period.years)}, ${perYearInWords(perYear)}. Worked out by ${model}, not counted.`,
    };
  }));
}

/** The table's own numbers for a destination, for each destination that counts a place, or for everyone together. */
export function landingsAt(data: AtlasData, year: number, destination: string | null): Landing[] {
  const period = periodAt(data, year);
  if (!period) return [];
  const regionsTo = (to: string | null) => COAST.map((id) => ({
    id,
    name: placeName(data, id),
    landed: period.routes.filter((route) => route.from === id && (to === null || route.to === to)).reduce((sum, route) => sum + route.landed, 0),
  })).filter((region) => region.landed > 0);
  const landing = (id: string | null, name: string, places: string[], landed: number, died?: number): Landing =>
    ({ id, name, places, years: period.years, landed, perYear: landed / lengthOf(period.years), ...(died === undefined ? {} : { died }), regions: regionsTo(id) });
  if (destination === null) return [landing(null, 'Every place of landing together', [], period.landed, period.died)];
  return destinationsAt(period, destination).map((d) => landing(d.id, d.name, d.places, d.landed, d.died));
}

// ---- Records between colonies --------------------------------------------------------------------------------------------------------

const shown = (data: AtlasData, year: number, ...goods: string[]): MapFlow[] =>
  data.flows.flows.filter((flow) => goods.includes(flow.good) && flow.drawn.some((span) => holds(span, year)));

/** What every record between two places has in common. A yearly record gets no total, and a single voyage no average. */
function recordOf(flow: MapFlow, year: number) {
  const years: Span = [flow.yearFrom, flow.yearTo];
  return {
    from: flow.from, to: flow.to, years, when: (holds(years, year) ? 'exact' : 'near') as When, kind: flow.kind,
    ...(flow.model === undefined ? {} : { model: flow.model }), ...(flow.warn === undefined ? {} : { warn: flow.warn }), item: flow.id, text: flow.cite.text,
    total: flow.per === 'year' ? null : flow.value,
    perYear: flow.per === 'once' || flow.value === null ? null : flow.per === 'year' ? flow.value : flow.value / lengthOf(years),
  };
}

function amount({ value, low, high, kind }: MapFlow): string {
  const about = kind === 'counted' ? '' : 'about ';
  if (value !== null) return `${about}${number(value)}`;
  return low !== undefined && high !== undefined ? `${about}${number(low)} to ${number(high)}` : 'an unknown number of';
}
const howMade = ({ kind, model }: MapFlow): string => (kind === 'modelled' ? `Worked out by ${model}, not counted.` : kind === 'estimated' ? 'An estimate, not a count.' : 'Counted.');
function sentence(data: AtlasData, flow: MapFlow, who: string): string {
  return `${placeName(data, flow.from)} to ${placeName(data, flow.to)}: ${amount(flow)} ${who}${flow.per === 'year' ? ' a year' : ''}, ${yearsInWords([flow.yearFrom, flow.yearTo])}. ${howMade(flow)}`;
}

/** People sold on, and Native people taken captive. Never part of a number of people landed from Africa. */
export function onward(data: AtlasData, year: number): Onward[] {
  return shown(data, year, 'captives', 'native_captives').map((flow) => {
    const { total, ...record } = recordOf(flow, year);
    const native = flow.good === 'native_captives';
    return {
      ...record, id: flow.id, who: native ? 'native_captives' : 'captives', leg: 'onward', places: [flow.to],
      // The number for a single fleet is of people put aboard: nobody set down how many were landed.
      landed: flow.per === 'once' ? null : total,
      ...(flow.cite.verification === 'search_snippet' ? { snippet: true as const } : {}),
      label: sentence(data, flow, native ? 'Native people taken captive' : 'captive people sold on'),
    };
  });
}

/** People who moved, and people sent away but not sold. Never drawn or added with captives. */
export function moved(data: AtlasData, year: number): Move[] {
  return shown(data, year, 'migrants', 'deported').map((flow) => {
    const { total, ...record } = recordOf(flow, year);
    const deported = flow.good === 'deported';
    return { ...record, id: flow.id, who: deported ? 'deported' : 'migrants', people: total, label: sentence(data, flow, deported ? 'people sent away' : 'people who moved') };
  });
}

/** Whether a record names this place, or a group of colonies that the place belongs to. */
export function touches(data: AtlasData, record: { from: string; to: string }, places: string[]): boolean {
  const around = new Set<string>();
  for (const place of places) {
    for (let id: string | undefined = place; id !== undefined && !around.has(id); id = data.places.find((row) => row.id === id)?.partOf) around.add(id);
  }
  return around.has(record.from) || around.has(record.to);
}

// ---- Words and strokes ---------------------------------------------------------------------------------------------------------------

/**
 * How many of the people put aboard died, in the smallest whole numbers that are true to half a person in a hundred. Null where the
 * table gives no number of dead.
 */
export function deathsInWords(landed: number, died: number | undefined): string | null {
  if (died === undefined || landed + died === 0) return null;
  const share = died / (landed + died);
  for (let of = 2; of <= 10; of += 1) {
    const dead = Math.round(share * of);
    if (dead > 0 && Math.abs(dead / of - share) <= 0.005) return `Of every ${WORDS[of]} people put aboard, ${WORDS[dead]} died on the way.`;
  }
  const inHundred = Math.round(share * 100);
  return `Of every 100 people put aboard, ${inHundred === 0 ? 'fewer than one' : `about ${inHundred}`} died on the way.`;
}

/** The part of Africa that most were taken from. */
export function mostFrom({ landed, regions }: Landing): string | null {
  const [first] = [...regions].sort((a, b) => b.landed - a.landed);
  if (!first) return null;
  const name = /^(Gold|Windward|Bight)/.test(first.name) ? `the ${first.name}` : first.name;
  if (regions.length === 1) return `The table has them all taken from one part of Africa, ${name}.`;
  return `${first.landed * 2 > landed ? 'More than half of them' : 'The largest number'}, ${number(first.landed)}, were taken from ${name}.`;
}

/** How many people one stroke stands for, so that the longest row has at most sixty: 1, 2, 5, 10, 20, 50 and so on. */
export function peoplePerStroke(largest: number): number {
  for (let ten = 1; ; ten *= 10) {
    for (const step of [1, 2, 5]) if (largest <= step * ten * 60) return step * ten;
  }
}
