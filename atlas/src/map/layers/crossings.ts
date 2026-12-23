// People taken across the ocean, people sold on from one colony to another, and, always apart from both, people who moved or were moved by force.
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
/** People who moved of their own will or by flight (`migrants`), and people moved by force but not sold (`deported`). */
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
  /** Left out where the table is too unsure to bear it: see `deadAt`. */
  died?: number;
  regions: { id: string; name: string; landed: number }[];
}

/** From north to south down the west coast of Africa, then round to the east. */
const COAST = ['senegambia', 'sierra_leone', 'windward_coast', 'gold_coast', 'bight_of_benin', 'bight_of_biafra', 'west_central_africa', 'southeast_africa'];
/** Lands that a line of the table lies in, where `partOf` in places.json does not say so. The table splits the mainland of North America its own way. */
const ALSO_IN: Record<string, string[]> = {
  dutch_guianas: ['guianas'],
  northern_u_s: ['british_north_america'], u_s_a_unspecified: ['british_north_america'],
  chesapeake: ['united_states'], carolinas_georgia: ['united_states'],
};
/** What four records should say and curation/facts does not say yet. Take a line out once it does. */
const MENDED: Record<string, { from?: string; to?: string; text?: string }> = {
  // The raids were on the Lucayan people of the Bahamas. Nobody lived on Bermuda.
  'taino_kalinago/flw/001': { from: 'bahamas' },
  // The governor wrote of people brought from St Eustatius to St Kitts, not of all the islands around them.
  'leeward_islands/flw/011': { from: 'st_eustatius', to: 'st_kitts' },
  'ceded_islands/flw/005': { text: 'Of 6,203 people landed at Dominica each year, four in five were sold on. Edwards names French and Spanish colonists as the buyers.' },
  'dutch_antilles/flw/007': { text: 'About 3,600 people were taken to Spain’s mainland colonies under the first subcontract of the asiento, Spain’s contract for captives.' },
};
/** Places that the table counts in a wider line, by curation/rules.json, in the periods when it has no line nearer to them. */
const COUNTED_UNDER: Record<string, string> = { berbice: 'dutch_guianas', demerara: 'dutch_guianas', essequibo: 'dutch_guianas', suriname: 'dutch_guianas' };
/** One cell of the table has more people landed than put aboard, or none landed at all: see tests/data/slavevoyages.test.ts. */
const BENT = ['french_caribbean_unspecified-1751', 'africa-1751', 'africa-1776'];
/** By the peace of this year Grenada, Dominica, St Vincent and Tobago went to Britain, and St Lucia to France. */
const CEDED = 1763;
/** Records of people who escaped from slavery, among the others who moved. */
const ESCAPED = ['danish_west_indies/flw/007', 'maroons/flw/001', 'maroons/flw/002'];
export const TOO_UNSURE = 'The table is too unsure here to say how many died on the way.';
const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

export const number = (n: number): string => n.toLocaleString('en-GB', { maximumFractionDigits: 0 });
export const people = (n: number): string => (n === 1 ? '1 person' : `${number(n)} people`);
export const perYearInWords = (n: number): string => (n < 1 ? 'fewer than one a year' : `about ${number(n)} a year`);
const lengthOf = ([from, to]: Span): number => to - from + 1;
const holds = ([from, to]: Span, year: number): boolean => from <= year && year <= to;
export const yearsInWords = ([from, to]: Span): string => (from === to ? `in ${from}` : `from ${from} to ${to}`);

/** The table's lines for the year, or all its lines where it has none for this id then. One id can have another name and other places in another period. */
function linesFor(data: AtlasData, year: number, id: string): Destination[] {
  const now = periodAt(data, year)?.destinations ?? [];
  return now.some((d) => d.id === id) ? now : data.flows.crossings.periods.flatMap((period) => period.destinations);
}
/** The printed name of a place, or of a destination in the SlaveVoyages table. */
export function nameOf(data: AtlasData, year: number, id: string): string {
  return linesFor(data, year, id).find((d) => d.id === id)?.name ?? data.places.find((place) => place.id === id)?.name ?? id.replaceAll('_', ' ');
}
/** A name inside a sentence: `the British West Indies`, `the Guianas`. */
export function inSentence(name: string): string {
  if (name.startsWith('The ')) return `the ${name.slice(4)}`;
  return /^(Bahamas|Bight|British West|Danish West|Dutch|French Caribbean|Gold|Leeward|United States|Windward)/.test(name) ? `the ${name}` : name;
}
const placeName = (data: AtlasData, id: string): string => data.places.find((place) => place.id === id)?.name ?? id.replaceAll('_', ' ');

export const periodAt = (data: AtlasData, year: number): CrossingPeriod | undefined => data.flows.crossings.periods.find((period) => holds(period.years, year));

/** A destination by its own id, or every destination that counts the place with this id. */
function destinationsAt(period: CrossingPeriod, id: string): Destination[] {
  const own = period.destinations.filter((destination) => destination.id === id);
  return own.length > 0 ? own : period.destinations.filter((destination) => destination.places.includes(id));
}

/** The line of the table that counts the people landed at this place together with others, where the place has none of its own. */
export function countedUnder(period: CrossingPeriod, id: string): Destination | undefined {
  return period.destinations.find((d) => d.id === COUNTED_UNDER[id] && d.landed > 0);
}

/** The wider groups of colonies that a place belongs to in a year, the nearest first. */
function groupsOf(data: AtlasData, id: string, year: number): string[] {
  const partOf = (of: string) => data.places.find((place) => place.id === of)?.partOf;
  const groups: string[] = [];
  for (let group = partOf(id); group !== undefined && !groups.includes(group); group = partOf(group)) groups.push(group);
  const all = [id, ...groups];
  if (year >= CEDED && all.includes('ceded_islands') && !all.includes('st_lucia')) groups.push('british_west_indies');
  return groups;
}

/** Destinations of the table that lie in this group, but do not name it: `part` where only some of their places do, or only from some year of the period on. */
function narrower(data: AtlasData, period: CrossingPeriod, id: string): { whole: Destination[]; part: Destination[] } {
  const found: { whole: Destination[]; part: Destination[] } = { whole: [], part: [] };
  for (const d of period.destinations) {
    if (d.id === id || d.places.includes(id)) continue;
    const within = (year: number): number => d.places.filter((place) => ALSO_IN[d.id]?.includes(id) || groupsOf(data, place, year).includes(id)).length;
    const [first, last] = [within(period.years[0]), within(period.years[1])];
    if (last > 0) found[first === d.places.length && last === d.places.length ? 'whole' : 'part'].push(d);
  }
  return found;
}
const mostFirst = (list: Destination[]): Destination[] => list.filter((d) => d.landed > 0).sort((a, b) => b.landed - a.landed);

/** Where in a group of colonies people were landed, by the table's own lines. A line that names the group itself is not among them. */
export function inside(data: AtlasData, year: number, id: string): Destination[] {
  const period = periodAt(data, year);
  return period ? mostFirst(narrower(data, period, id).whole) : [];
}
/** Lines that count a place in the group together with one outside it, or with years before it was in the group. */
export function partlyInside(data: AtlasData, year: number, id: string): Destination[] {
  const period = periodAt(data, year);
  return period ? mostFirst(narrower(data, period, id).part) : [];
}
/** Whether the table has a line, in any period, for this place or for a part of it. */
export const inTable = (data: AtlasData, id: string): boolean => data.flows.crossings.periods.some((period) => {
  const { whole, part } = narrower(data, period, id);
  return destinationsAt(period, id).length + whole.length + part.length > 0;
});

/**
 * Those put aboard for a destination and not landed. Undefined where everyone landed came from one part of Africa: the number would then
 * be of that one line, and the table is not to be trusted for deaths in a single line. Undefined too where one such line bends the total.
 */
export function deadAt(period: CrossingPeriod, { id, died }: Destination): number | undefined {
  return period.routes.filter((route) => route.to === id).length < 2 || BENT.includes(`${id}-${period.years[0]}`) ? undefined : died;
}

export function view(data: AtlasData, year: number): Crossing[] {
  return [...ocean(data, year), ...onward(data, year)];
}

/** One mark for each destination where anyone was landed in the period that holds the year. */
function ocean(data: AtlasData, year: number): Crossing[] {
  const period = periodAt(data, year);
  if (!period) return [];
  const { model, warn, source } = data.flows.crossings;
  return period.destinations.filter((destination) => destination.landed > 0).map((destination) => {
    const { id, name, places, landed } = destination;
    const died = deadAt(period, destination);
    const perYear = landed / lengthOf(period.years);
    const dead = died === undefined ? TOO_UNSURE : `${number(died)} more died on the way.`;
    return {
      id: `africa-${id}-${period.years[0]}`, who: 'captives', leg: 'ocean', from: 'africa', to: id, places, years: period.years, when: 'exact',
      landed, perYear, ...(died === undefined ? {} : { died }), kind: 'modelled', model, warn, item: source.id,
      label: `${name}: ${people(landed)} from Africa landed alive ${yearsInWords(period.years)}, ${perYearInWords(perYear)}. ${dead} Worked out by ${model}, not counted.`,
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
  return destinationsAt(period, destination).map((d) => landing(d.id, d.name, d.places, d.landed, deadAt(period, d)));
}

// ---- Records between colonies --------------------------------------------------------------------------------------------------------

const shown = (data: AtlasData, year: number, ...goods: string[]): MapFlow[] =>
  data.flows.flows.filter((flow) => goods.includes(flow.good) && flow.drawn.some((span) => holds(span, year))).map((flow) => {
    const { from, to, text } = MENDED[flow.id] ?? {};
    return { ...flow, from: from ?? flow.from, to: to ?? flow.to, cite: { ...flow.cite, text: text ?? flow.cite.text } };
  });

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
/** `who` and `what` are the two halves of `captive people | sold on`, so that `a year` stands beside the number it belongs to. */
function sentence(data: AtlasData, flow: MapFlow, who: string, what: string): string {
  return `${placeName(data, flow.from)} to ${placeName(data, flow.to)}: ${amount(flow)} ${who}${flow.per === 'year' ? ' a year' : ''} ${what}, ${yearsInWords([flow.yearFrom, flow.yearTo])}. ${howMade(flow)}`;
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
      label: native ? sentence(data, flow, 'Native people', 'taken captive') : sentence(data, flow, 'captive people', 'sold on'),
    };
  });
}

/** People who moved or escaped, and people moved by force but not sold. Never drawn or added with captives. */
export function moved(data: AtlasData, year: number): Move[] {
  return shown(data, year, 'migrants', 'deported').map((flow) => {
    const { total, ...record } = recordOf(flow, year);
    const deported = flow.good === 'deported';
    const what = deported ? 'moved by force' : ESCAPED.includes(flow.id) ? 'who escaped from slavery' : 'who moved';
    return { ...record, id: flow.id, who: deported ? 'deported' : 'migrants', people: total, label: sentence(data, flow, 'people', what) };
  });
}

/** What a reader chose: the places it stands for, and the wider groups those belong to. */
export interface Chosen {
  places: string[];
  groups: string[];
  /** A line for the rest of a group, such as `Other British islands`: a record of the whole group is never of this line alone. */
  rest: boolean;
}
export function chosenAt(data: AtlasData, year: number, id: string): Chosen {
  const lines = linesFor(data, year, id);
  const places = lines.find((d) => d.id === id)?.places ?? [id];
  const rest = !places.includes(id) && lines.some((d) => d.id !== id && d.places.every((place) => places.some((p) => place === p || groupsOf(data, place, year).includes(p))));
  const groups = places.flatMap((place) => groupsOf(data, place, year));
  return rest ? { places: [], groups: [...places, ...groups], rest } : { places, groups, rest };
}

/** Whether one end of a record is the chosen place or lies in it (`here`), or is a wider group that holds it (`group`). */
export function fit(data: AtlasData, year: number, end: string, { places, groups }: Chosen): 'here' | 'group' | null {
  if (places.includes(end) || groupsOf(data, end, year).some((group) => places.includes(group))) return 'here';
  return groups.includes(end) ? 'group' : null;
}

/** Whether the words of a record give a number for this place alone: `155,500 people from Jamaica alone`. */
export const hasOwnNumber = (text: string, name: string): boolean => text.split(/[.;] /).some((part) => part.includes(name) && /\d/.test(part.slice(0, part.indexOf(name))));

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
  const name = inSentence(first.name);
  if (regions.length === 1) return `The table has them all taken from one part of Africa, ${name}.`;
  return `${first.landed * 2 > landed ? 'More than half of them' : 'The largest number'}, ${number(first.landed)}, were taken from ${name}.`;
}

/** How many people one stroke stands for, so that the longest row has at most sixty: 1, 2, 5, 10, 20, 50 and so on. */
export function peoplePerStroke(largest: number): number {
  for (let ten = 1; ; ten *= 10) {
    for (const step of [1, 2, 5]) if (largest <= step * ten * 60) return step * ten;
  }
}
