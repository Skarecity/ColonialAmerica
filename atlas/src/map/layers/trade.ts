// Goods on the map: which lines to draw in a year, how wide, and what to say about each. People are never here: see crossings.ts.
import type { AtlasData } from '../../data/load.ts';
import type { MapFlow, PlaceRow, Span } from '../../model/data.ts';
import { perYear } from '../../model/flows.ts';
import { isUnread, UNREAD, upTo } from '../../model/rules.ts';
import type { RouteMark } from '../marks.ts';
import { GROUPS } from '../places.ts';
import { isHeldBy } from './land.ts';

/** Every good the atlas knows, in the order of the reader's menu. People bought, sold or moved are not goods and are not on it. */
export const GOODS: readonly { id: string; name: string }[] = [
  { id: 'sugar', name: 'sugar' },
  { id: 'molasses_rum', name: 'molasses and rum' },
  { id: 'coffee', name: 'coffee' },
  { id: 'cacao', name: 'cacao' },
  { id: 'tobacco', name: 'tobacco' },
  { id: 'cotton', name: 'cotton' },
  { id: 'indigo', name: 'indigo' },
  { id: 'cochineal', name: 'cochineal' },
  { id: 'rice', name: 'rice' },
  { id: 'provisions', name: 'food and drink' },
  { id: 'fish', name: 'fish' },
  { id: 'livestock', name: 'livestock' },
  { id: 'hides', name: 'hides' },
  { id: 'deerskins', name: 'deerskins' },
  { id: 'furs', name: 'furs' },
  { id: 'timber', name: 'timber' },
  { id: 'gold', name: 'gold' },
  { id: 'silver', name: 'silver' },
  { id: 'mercury', name: 'mercury' },
  { id: 'royal_subsidy', name: 'royal subsidy' },
  { id: 'manufactures', name: 'manufactured goods' },
  { id: 'other', name: 'mixed and other goods' },
];
const NAMES = new Map(GOODS.map(({ id, name }) => [id, name]));

/** The fourth word of an overlap name says which part of a trade was counted: here, one kind of the good. */
const KINDS: Record<string, string> = {
  raw: 'raw sugar', muscovado: 'raw sugar', clayed: 'clayed (part-whitened) sugar', foreign: 'foreign sugar',
  molasses: 'molasses', rum: 'rum', syrup: 'syrup', cloth: 'cloth', annatto: 'annatto, a red dye,',
};
/** Or one shipper, port or district that has no place of its own on the map. */
const PARTS: Record<string, { at: 'from' | 'to'; name: string; places?: string[] }> = {
  company: { at: 'from', name: 'one company' },
  crown: { at: 'from', name: 'the crown’s share' },
  fleet: { at: 'from', name: 'one fleet' },
  ship: { at: 'from', name: 'one ship' },
  five_towns: { at: 'from', name: 'five towns' },
  essequibo_demerara: { at: 'from', name: 'Essequibo and Demerara', places: ['essequibo', 'demerara'] },
  hamburg: { at: 'to', name: 'Hamburg' },
};
/** One cargo, where the source says that it went in one ship or one fleet. A plan or a rumour is only a total. */
const CARGOES: Record<string, string> = { ship: 'in one ship', fleet: 'in one fleet' };
/**
 * Flows whose overlap name does not say all of it, though their own source names one island (`part`) or one kind of the good (`kind`),
 * or counts only some islands of a group (`from`, as it stands in a sentence).
 */
const NAMED_IN_SOURCE: Record<string, { part?: string; kind?: string; from?: string; to?: string; places?: string[] }> = {
  'puerto_rico_trinidad/flw/008': { kind: 'cloth' },
  'danish_west_indies/flw/010': { part: 'puerto_rico' },
  'bermuda_bahamas/flw/002': { part: 'bermuda' },
  'ceded_islands/flw/007': { kind: 'rum' },
  'ceded_islands/flw/010': { from: 'Dominica, St Vincent, Grenada and Tobago', places: ['dominica', 'st_vincent', 'grenada', 'tobago'] },
  'flow_sugar/flw/014': { kind: 'molasses' },
  'flow_sugar/flw/018': { kind: 'rum' },
  'leeward_islands/flw/009': { kind: 'rum' },
  'martinique_guadeloupe/flw/011': { kind: 'syrup' },
  'saint_domingue/flw/017': { kind: 'syrup' },
  'jamaica/flw/012': { from: 'Great Britain' },
};
/** The customs figures of the British sugar run take in Scotland from 1755 on. */
const WITH_SCOTLAND = /^flow_sugar\/ser\/british_sugar_customs_1699_1775\/17(5[5-9]|[67]\d)$/;
/** Lines that end at England on the map, where the source counts what came into Great Britain, Scotland included. */
const GREAT_BRITAIN = new Set([
  ...['001', '002', '003', '004', '022'].map((n) => `flow_sugar/flw/${n}`), 'barbados/flw/012', 'ceded_islands/flw/009', 'ceded_islands/flw/015', 'guianas/flw/008', 'guianas/flw/009',
  ...['013', '014', '016'].map((n) => `jamaica/flw/${n}`), ...['013', '014', '015', '016'].map((n) => `leeward_islands/flw/${n}`),
]);
const INTO_GREAT_BRITAIN = /^flow_sugar\/ser\/dominica_sugar_into_great_britain_/;
function namedIn(id: string): (typeof NAMED_IN_SOURCE)[string] | undefined {
  if (WITH_SCOTLAND.test(id)) return { to: 'England and Scotland' };
  return GREAT_BRITAIN.has(id) || INTO_GREAT_BRITAIN.test(id) ? { ...NAMED_IN_SOURCE[id], to: 'Great Britain' } : NAMED_IN_SOURCE[id];
}
/** Where the goods went, when the source counts more than the place at the end of the line. */
export const boughtBy = ({ id }: Pick<RouteMark, 'id'>): string | undefined => namedIn(id)?.to;

/**
 * Names that stand for several islands at the end of a line: the crown whose islands they were, and the groups they are taken from. The islands
 * that Britain gained in 1763 have a group of their own, and the customs of either crown counted those it held with the rest.
 */
const CROWN: Record<string, { holder: string; of: string[] }> = {
  british_west_indies: { holder: 'england', of: ['british_west_indies', 'ceded_islands'] }, french_caribbean: { holder: 'france', of: ['french_caribbean', 'ceded_islands'] },
  leeward_islands: { holder: 'england', of: ['leeward_islands'] }, martinique_guadeloupe: { holder: 'france', of: ['martinique_guadeloupe'] },
  danish_west_indies: { holder: 'denmark', of: ['danish_west_indies'] }, ceded_islands: { holder: 'england', of: ['ceded_islands'] }, guianas: { holder: 'england', of: ['guianas'] },
};
/**
 * What a source counts at an end of a line that stands for a group. `at` is the one island that it names. `ends` are several: those that it
 * names, or else those of the group that its crown held both in the middle of the record's years and in the year of the map.
 */
function countedAt(side: 'from' | 'to', flow: MapFlow, year: number, data: AtlasData, { places }: Lookup): string | string[] | undefined {
  if (!GROUPS.has(flow[side])) return undefined;
  const named = namedIn(flow.id), word = named?.part ?? fourthWord(flow), place = places.get(word);
  if (place && place.id !== flow.from && place.id !== flow.to) return (place.partOf === flow.to ? 'to' : 'from') === side ? place.id : undefined;
  const few = named?.places ?? PARTS[word]?.places;
  if (few && side === 'from') return few;
  const crown = CROWN[flow[side]], middle = Math.floor((flow.yearFrom + flow.yearTo) / 2);
  if (!crown) return undefined;
  const isIn = (id: string | undefined): boolean => id !== undefined && (crown.of.includes(id) || (GROUPS.has(id) && isIn(places.get(id)?.partOf)));
  const held = (when: number) => data.places.filter(({ id, kind, partOf: group }) => kind === 'colony' && !GROUPS.has(id) && isIn(group) && isHeldBy(data, id, crown.holder, when)).map(({ id }) => id);
  const then = held(middle), still = year === middle ? then : held(year).filter((id) => then.includes(id));
  return still.length ? still : then;
}

/** The lines of a year, of one good or, for null, of all. */
export function view(data: AtlasData, year: number, good: string | null): RouteMark[] {
  const flows = data.flows.flows.filter((flow) => NAMES.has(flow.good) && (good === null || flow.good === good) && isIn(year, flow.drawn));
  if (flows.length === 0) return [];
  const atlas = lookUp(data.places);
  return flows.map((flow) => {
    const when = year >= flow.yearFrom && year <= flow.yearTo ? 'exact' : 'near';
    const width = tonnesAYear(flow) ?? 'unknown';
    const amount = amountOf(flow);
    const counted = (['from', 'to'] as const).map((side) => [side, countedAt(side, flow, year, data, atlas)] as const);
    const [at, ends] = [counted.filter(([, places]) => typeof places === 'string'), counted.filter(([, places]) => Array.isArray(places))].map((some) => some.length ? Object.fromEntries(some) : undefined) as [RouteMark['at'], RouteMark['ends']];
    return {
      id: flow.id, good: flow.good, from: flow.from, to: flow.to, years: [flow.yearFrom, flow.yearTo], when, width, amount, kind: flow.kind,
      ...(flow.model !== undefined && { model: flow.model }), ...(isUnread(flow) && { unread: true as const }),
      leg: flow.leg, legal: flow.legal,
      ...(at && { at }), ...(ends && { ends }),
      ...(flow.warn !== undefined && { warn: flow.warn }),
      item: flow.id,
      label: labelOf(flow, year, when, width, amount, atlas),
    };
  });
}

/** A heading for a line: the start of its label, up to the figure and without the year. "Sugar from Barbados to England". */
export const titleOf = ({ label }: Pick<RouteMark, 'label'>): string => label.split(': ')[0]!.replace(/, \d{4}( to \d{4})?$/, '');

/** For the reader's menu: the goods that have a line, and the years in which they have one. */
export function menu(data: AtlasData): { id: string; name: string; years: Span[] }[] {
  return GOODS.flatMap(({ id, name }) => {
    const years = joined(data.flows.flows.filter((flow) => flow.good === id).flatMap((flow) => flow.drawn));
    return years.length > 0 ? [{ id, name, years }] : [];
  });
}

const isIn = (year: number, spans: Span[]): boolean => spans.some(([from, to]) => from <= year && year <= to);

/** Spans that touch or overlap become one. */
function joined(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** Null without a stated weight, without a number, and for a single shipment, which is no yearly trade. */
function tonnesAYear(flow: MapFlow): [number, number] | null {
  if (!flow.tonnes) return null;
  const [low, high] = flow.tonnes;
  return perYear({ ...flow, value: null, low, high });
}

// ---- Words --------------------------------------------------------------------------------------------------------------------------

const digits = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 });
/** Our own conversion is only as good as two figures. */
const rounded = new Intl.NumberFormat('en-GB', { maximumSignificantDigits: 2 });

function amountOf(flow: MapFlow): string {
  const number = figureOf(flow);
  if (number === null) return 'amount not recorded';
  const figure = upTo(flow, number);
  const unit = flow.unit.replace(/, (.*not stated)$/, ' ($1)');
  const cargo = flow.per === 'once' ? CARGOES[fourthWord(flow)] : undefined;
  return `${figure} ${unit} ${flow.per === 'year' ? 'a year' : cargo ?? `in all, ${spanOf(flow)}`}`;
}

/** The word of the overlap name that says which part of a trade was counted; empty for the whole of it. */
const fourthWord = ({ overlap }: MapFlow): string => overlap.split('-')[3] ?? '';

function figureOf({ value, low, high }: MapFlow): string | null {
  const range = low !== undefined && high !== undefined ? `${digits.format(low)} to ${digits.format(high)}` : null;
  if (value !== null) return range === null ? digits.format(value) : `${digits.format(value)} (${range})`;
  if (range !== null) return range;
  if (low !== undefined) return `at least ${digits.format(low)}`;
  return high === undefined ? null : `at most ${digits.format(high)}`;
}

const spanOf = ({ yearFrom, yearTo }: MapFlow): string => (yearFrom === yearTo ? String(yearFrom) : `${yearFrom} to ${yearTo}`);

function labelOf(flow: MapFlow, year: number, when: RouteMark['when'], width: RouteMark['width'], amount: string, { places, groups }: Lookup): string {
  const { what, from, to, partOfGroup } = partOf(flow, places);
  const years = amount.endsWith(spanOf(flow)) ? '' : `, ${spanOf(flow)}`;
  const sentences = [`${capital(`${flow.legal === 'smuggled' ? 'smuggled ' : ''}${what}`)} from ${from} to ${to}${years}: ${amount} (${madeBy(flow)})${weightIn(flow, width)}.`];
  if (when === 'near') sentences.push(`This figure is from ${spanOf(flow)}, not ${year}.`);
  if (flow.per === 'once') sentences.push('A single record, not a yearly trade, so the thin line does not show its size.');
  else if (width === 'unknown') sentences.push('This record gives no weight, so the thin line does not mean a small amount.');
  if (flow.leg !== 'first') sentences.push('Sold on after an earlier voyage, so never add it to first shipments.');
  if (flow.legal === 'mixed') sentences.push('Legal and smuggled trade together.');
  if (groups.has(flow.from) && !partOfGroup) sentences.push(`This line stands for ${from} as a group, not for any one place in it: the figure does not say how much came from each.`);
  // Last, and always: this is where a record admits that its destination is a guess or that something is missing.
  if (flow.warn !== undefined) sentences.push(flow.warn);
  return sentences.join(' ');
}

/** What was counted, and where, when that is less than all of the good or all of the place. */
function partOf(flow: MapFlow, places: Map<string, PlaceRow>): { what: string; from: string; to: string; partOfGroup: boolean } {
  const named = namedIn(flow.id);
  const word = named?.part ?? fourthWord(flow);
  const place = places.get(word);
  // A line that already ends at the island needs no word on it.
  const part = place && [flow.from, flow.to].includes(place.id) ? undefined : place ? { at: place.partOf === flow.to ? 'to' : 'from', name: nameOf(place.id, places) } : PARTS[word];
  const end = (side: 'from' | 'to'): string => {
    const name = named?.[side] ?? nameOf(flow[side], places);
    if (part?.at !== side) return name;
    // One pair of brackets, for a name that has its own: Santo Domingo (Hispaniola).
    return name.endsWith(')') ? `${name.slice(0, -1)}; ${part.name} alone)` : `${name} (${part.name} alone)`;
  };
  return {
    what: KINDS[named?.kind ?? word] ?? NAMES.get(flow.good) ?? flow.good,
    from: end('from'), to: end('to'),
    partOfGroup: part?.at === 'from',
  };
}

/** A name as it stands inside a sentence. */
function nameOf(id: string, places: Map<string, PlaceRow>): string {
  const name = places.get(id)?.name ?? id.replaceAll('_', ' ');
  if (/^(Bahamas|British West|French Caribbean|Leeward|Danish West|Dutch|United States|West Indies)/.test(name)) return `the ${name}`;
  return name.replace(/^The /, 'the ').replace(/^Foreign /, 'foreign ').replace(/^Northern /, 'northern ');
}

function madeBy({ kind, model, cite }: MapFlow): string {
  const made = kind === 'counted' ? 'counted' : kind === 'estimated' ? 'an estimate' : `worked out by ${(model ?? 'a model').replace('This atlas', 'this atlas')}`;
  return isUnread({ cite }) ? `${made}, ${UNREAD}` : made;
}

function weightIn(flow: MapFlow, width: RouteMark['width']): string {
  if (width === 'unknown') return '';
  const [low, high] = width.map((tonnes) => rounded.format(tonnes));
  return `, ${flow.limit ? 'at most' : 'about'} ${low === high ? low : `${low} to ${high}`} tonnes a year${flow.per === 'period' ? ' on average' : ''}`;
}

const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

interface Lookup {
  places: Map<string, PlaceRow>;
  /** Names that stand for several colonies, each with a page of its own: the British West Indies, but not Guadeloupe and its small islands. */
  groups: Set<string>;
}
/** The places never change while the atlas is open, so they are sorted out once and not for every year of the slider. */
const lookups = new WeakMap<PlaceRow[], Lookup>();

function lookUp(rows: PlaceRow[]): Lookup {
  const known = lookups.get(rows);
  if (known) return known;
  const members = new Map<string, number>();
  for (const { partOf: group, kind, page } of rows) {
    if (group !== undefined && kind === 'colony' && page === 'full') members.set(group, (members.get(group) ?? 0) + 1);
  }
  const made = {
    places: new Map(rows.map((place) => [place.id, place])),
    groups: new Set([...members].filter(([, count]) => count > 1).map(([group]) => group)),
  };
  lookups.set(rows, made);
  return made;
}
