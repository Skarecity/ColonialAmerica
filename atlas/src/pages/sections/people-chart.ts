// What the people chart of a page shows, worked out from the place's file: which records are drawn, what they are called, and what is
// said for the chosen year. No drawing here. Nothing is added up.
import { scaleLinear } from 'd3-scale';
import type { CountedWith, Line, PageFact, PageFlow, PlaceFile, Span } from '../../model/data.ts';
import { isUnread, nearest, range, reaches, UNREAD, upTo } from '../../model/rules.ts';
import type { Cite, Kind } from '../../model/types.ts';

/** The order everywhere on the page, the same as on the map. `noun` follows a number. */
const GROUPS: Record<string, { label: string; noun: string }> = {
  african_enslaved: { label: 'Enslaved people', noun: 'enslaved people' },
  african_free: { label: 'Free people of colour', noun: 'free people of colour' },
  african_all: { label: 'Black people, enslaved and free', noun: 'Black people (enslaved and free)' },
  mixed: { label: 'People of mixed descent', noun: 'people of mixed descent' },
  european: { label: 'White people', noun: 'white people' },
  indigenous: { label: 'Native people', noun: 'Native people' },
  other: { label: 'Other people', noun: 'other people' },
  total: { label: 'Everyone', noun: 'people in all' },
};
const ORDER = Object.keys(GROUPS);
const KINDS: Kind[] = ['counted', 'estimated', 'modelled'];

/** Counts of something else than people, each in its own unit. */
const OTHER_COUNTS: Record<string, string> = {
  fighting_men: 'Men able to fight', soldiers: 'Soldiers', households: 'Households', tributaries: 'People on tax lists',
};

/** Counts of people on the move. They tell how many went, never how many lived here. */
const MOVED: Record<string, string> = {
  captives_landed: 'Enslaved people landed or brought in', captives_shipped_on: 'Enslaved people sent or sold on to other places',
  captives_embarked: 'Enslaved people put aboard in Africa', people_enslaved: 'People taken away as slaves', people_deported: 'People deported or taken prisoner', migrants_landed: 'People who came to settle',
};
const PEOPLE = ['captives', 'native_captives', 'migrants', 'deported'];

export interface PeopleData {
  /** People alive here, by year. The chart and its table both show exactly these. */
  rows: PageFact[];
  lines: { from: PageFact; to: PageFact; style: Line['style'] }[];
  /** People landed from Africa. The chart and its table both show exactly these. */
  landed: PageFlow[];
  /** Other records of people whom the figures above count too: told, never drawn beside them. */
  within: (PageFact | PageFlow)[];
  /** Fighting men, households and tributaries, and counts of people that give no number to draw. */
  others: PageFact[];
  /** Everyone else on record as brought here or sent away. Two of these may tell of the same people, so they are a list and nothing more. */
  moved: (PageFact | PageFlow)[];
  joint: Joint[];
  /** The people's own figures under the name of an island or colony. A nation is in no group of places, so its rows of `countedWith` are these. */
  beside: Beside[];
}

/** Records that exist only for a group of places. */
export interface Joint { place: string; of: 'people' | 'landed' | 'men' | 'sent' | 'left' | 'came'; years: Span[] }

/** The page that has them, and the years of the records. */
export interface Beside { place: string; years: Span[] }

export function peopleOf(file: PlaceFile): PeopleData {
  const isPopulation = (fact: PageFact) => fact.metric === 'population' && fact.basis === 'people';
  const isLanding = (flow: PageFlow) => flow.good === 'captives' && flow.from === 'african_origins' && flow.to === file.place.id && flow.leg === 'first';
  const people = file.facts.filter((fact) => isPopulation(fact) && range(fact) !== null);
  const landings = file.flows.filter((flow) => isLanding(flow) && flow.unit === 'people' && range(flow) !== null);
  const held = new Set([...people, ...landings].flatMap(({ holds }) => holds ?? []));
  const free = ({ id }: { id: string }) => !held.has(id);

  const rows = people.filter(free).sort((a, b) => a.year - b.year || ORDER.indexOf(a.group) - ORDER.indexOf(b.group));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const lines = file.lines.flatMap(({ from, to, style }) => {
    const [a, b] = [byId.get(from), byId.get(to)];
    return a && b ? [{ from: a, to: b, style }] : [];
  });
  const byStart = (a: PageFact | PageFlow, b: PageFact | PageFlow) => yearsOf(a)[0] - yearsOf(b)[0] || yearsOf(a)[1] - yearsOf(b)[1];
  const moves = file.facts.filter((fact) => fact.basis === 'people' && fact.metric in MOVED);
  const others = file.facts
    .filter((fact) => fact.show !== 'text' && free(fact) && (isPopulation(fact) ? range(fact) === null : ['fighting_men', 'households', 'tributaries'].includes(fact.basis)))
    .sort((a, b) => a.year - b.year);
  return {
    rows, lines, landed: landings.filter(free).sort(byStart), others,
    joint: file.place.kind === 'nation' ? [] : jointOf(file.countedWith ?? []), beside: file.place.kind === 'nation' ? besideOf(file.countedWith ?? []) : [],
    within: [...people.filter((x) => !free(x)), ...[...moves, ...landings].filter((x) => !free(x)).sort(byStart)],
    moved: [...moves.filter(free), ...file.flows.filter((flow) => PEOPLE.includes(flow.good) && !landings.includes(flow))].sort(byStart),
  };
}

function jointOf(all: CountedWith[]): Joint[] {
  const found = new Map<string, Joint>();
  for (const { place, of, way, years } of [...all].sort((a, b) => a.years[0] - b.years[0])) {
    const what = of === 'population' ? 'people' : of === 'fighting_men' ? 'men' : !PEOPLE.includes(of) ? null
      : of === 'captives' ? (way === 'to' ? 'landed' : 'sent') : way === 'to' ? 'came' : 'left';
    if (what === null) continue;
    const key = `${what} ${place}`;
    const joint = found.get(key) ?? { place, of: what, years: [] };
    found.set(key, joint);
    const last = joint.years.at(-1);
    // Periods that follow one another are said as one, single years are kept apart.
    if (last && years[0] <= last[1]) last[1] = Math.max(last[1], years[1]);
    else if (last && years[0] === last[1] + 1 && years[1] > years[0]) last[1] = years[1];
    else joint.years.push([...years]);
  }
  return [...found.values()];
}

function besideOf(all: CountedWith[]): Beside[] {
  const found = new Map<string, Span[]>();
  for (const { place, years } of [...all].sort((a, b) => a.years[0] - b.years[0])) found.set(place, [...(found.get(place) ?? []), years]);
  return [...found].map(([place, years]) => ({ place, years }));
}

/** Few records are told as a dated list: a chart of one or two years would show mostly empty space. */
export const isChart = ({ rows, landed }: PeopleData): boolean => new Set(rows.map(({ year }) => year)).size >= 3 || landed.length >= 3;

// ---- Words --------------------------------------------------------------------------------------------------------------------------

export const isFlow = (item: PageFact | PageFlow): item is PageFlow => 'yearFrom' in item;
export const yearsOf = (item: PageFact | PageFlow): Span => (isFlow(item) ? [item.yearFrom, item.yearTo] : item.years ?? [item.year, item.year]);

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const number = (n: number): string => n.toLocaleString('en-GB');
export const span = ([from, to]: Span): string => (from === to ? String(from) : `${from} to ${to}`);
export const listed = (words: string[], last = 'and'): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`);

export function amount({ value, low, high, limit }: { value: number | null; low?: number; high?: number; limit?: 'upper' }): string {
  if (value !== null) return upTo({ limit }, number(value));
  if (low !== undefined && high !== undefined) return upTo({ limit }, low === high ? number(low) : `${number(low)} to ${number(high)}`);
  if (low !== undefined) return `at least ${number(low)}`;
  return high === undefined ? 'no number given' : `at most ${number(high)}`;
}

/** What must follow the amount, where it is not simply people of the years beside it. */
export function per(item: PageFact | PageFlow): string {
  const [from, to] = yearsOf(item);
  if (isFlow(item)) return item.per !== 'year' ? '' : to > from ? ' each year' : ' in the year';
  if (item.basis !== 'people') return ` ${item.unit}`;
  if (!(item.metric in MOVED)) return '';
  // A record with one year only may still be the total of several: its caution says which.
  if (item.unit === 'people in the period') return to > from ? '' : ' in the period';
  return to > from ? ' each year' : '';
}

export function how({ kind, model, cite }: { kind: Kind; model?: string; cite: Pick<Cite, 'verification'> }): string {
  const made = kind !== 'modelled' || model === undefined ? kind : `modelled by ${model === 'This atlas' ? 'this atlas' : model}`;
  return isUnread({ cite }) ? `${made}, ${UNREAD}` : made;
}

/** Whether a figure covers all of the place, or even more than it. The others count a part. */
export const isWhole = ({ scope }: PageFact): boolean => !scope.startsWith('only ');

/** People on a list that somebody kept, for a tax or an allotment. Some may be missing, but the list is of the whole place and no part of it. */
const isList = ({ scope }: PageFact): boolean => /^only people (listed in the allotment|on (the .*(lists?|register)|whom .* tax was paid))$/.test(scope);

/** The groups on record here, in the usual order. */
export const groupsOf = (rows: PageFact[]): string[] => ORDER.filter((group) => rows.some((row) => row.group === group));
export const labelOf = (group: string): string => GROUPS[group]?.label ?? 'People';

/** Who was counted, and in small print which part. In the group `other` the part is the only name the people have. */
export function who(fact: PageFact): { label: string; part: string } {
  if (fact.metric in MOVED) {
    const group = fact.metric.startsWith('captives') || fact.group === 'other' || fact.group === 'total' ? '' : labelOf(fact.group);
    return { label: MOVED[fact.metric]!, part: [group, fact.scope === 'whole' ? '' : fact.scope].filter(Boolean).join(', ') };
  }
  // A total of some of the people is never told as a total of everyone.
  const label = fact.basis !== 'people' ? (OTHER_COUNTS[fact.metric] ?? OTHER_COUNTS[fact.basis] ?? 'Other counts')
    : fact.group === 'total' && !isWhole(fact) ? 'Part of the people' : labelOf(fact.group);
  if (fact.group === 'other' && !isWhole(fact)) return { label: upper(fact.scope.slice('only '.length)), part: '' };
  const group = fact.basis !== 'people' && fact.group !== 'total' && GROUPS[fact.group] ? GROUPS[fact.group]!.label : '';
  return { label, part: [group, fact.scope === 'whole' ? '' : fact.scope].filter(Boolean).join(', ') };
}

function noun(fact: PageFact, withScope: boolean): string {
  if (fact.group === 'other' && !isWhole(fact)) return fact.scope.slice('only '.length);
  return `${GROUPS[fact.group]?.noun ?? 'people'}${fact.scope === 'whole' || !withScope ? '' : ` (${fact.scope})`}`;
}

/** People who were brought here or left, with the place at the other end. `here` is the place of the page. */
export function journey(flow: PageFlow, here: string, nameOf: (id: string) => string): string {
  const away = flow.from === here;
  const other = withArticle(nameOf(away ? flow.to : flow.from));
  if (flow.good === 'native_captives') return `Native people taken as captives ${away ? 'to' : 'from'} ${other}`;
  if (flow.good === 'migrants') return `People who ${away ? 'left for' : 'came from'} ${other}`;
  if (flow.good === 'deported') return `People ${away ? 'taken by force to' : 'brought by force from'} ${other}`;
  if (flow.leg !== 'first') return `Enslaved people sent or sold on ${away ? 'to' : 'from'} ${other}`;
  return `Enslaved people ${away ? 'taken to' : 'brought from'} ${other}`;
}

/** `the Leeward Islands`, but `Bermuda and the Bahamas`. */
export function withArticle(name: string): string {
  if (name.startsWith('The ')) return `the ${name.slice(4)}`;
  return !/,| and /.test(name) && (/\b(islands|indies|guianas|caribbean)$/i.test(name) || /^(Bahamas$|Río de la Plata$|Kingdom )/.test(name)) ? `the ${name}` : name;
}

// ---- The chosen year ----------------------------------------------------------------------------------------------------------------

/** Figures of one year that were made in one way, and so can be said in one breath. `scope` is given where they all count the same part. */
export interface Told { year: number; kind: Kind; model?: string; scope?: string; facts: PageFact[]; text: string }

/**
 * For each group the record of the year, or else the nearest one under its own year. Parts speak only where no record near covers the
 * whole, and then each for itself: the Garifuna and the Kalinago of St Vincent are two peoples.
 */
export function toldFor(rows: PageFact[], year: number): Told[] {
  const told = ORDER.flatMap((group) => {
    const all = rows.filter((row) => row.group === group);
    // As on the map, a list of everyone keeps its own year: a count from years away does not take its place.
    const near = recordsNear(all.filter((row) => isWhole(row) || isList(row)), year);
    const whole = near.some(isWhole) ? near.filter(isWhole) : near;
    const scopes = new Set(all.filter((row) => !isWhole(row)).map(({ scope }) => scope));
    const parts = [...scopes].flatMap((scope) => recordsNear(all.filter((row) => row.scope === scope), year));
    return whole.length > 0 ? whole : parts;
  });
  const found = new Map<string, Told>();
  for (const fact of nobodyTwice(told, year)) {
    const key = JSON.stringify([fact.year, fact.kind, fact.model, isUnread(fact)]);
    const same = found.get(key) ?? { year: fact.year, kind: fact.kind, ...(fact.model && { model: fact.model }), facts: [], text: '' };
    same.facts.push(fact);
    found.set(key, same);
  }
  const all = [...found.values()].sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year) || a.year - b.year || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  for (const told of all) {
    const [first] = told.facts;
    if (first!.scope !== 'whole' && told.facts.every(({ scope, group }) => scope === first!.scope && group !== 'other')) told.scope = first!.scope;
    told.text = `${figures(told.facts, told.scope === undefined)}, ${how(first!)}`;
  }
  return all;
}

/** The groups whose people a record also counts, as on the map: Black people counted together, and free people counted together. */
const takesIn = ({ group, scope }: PageFact): string[] => group === 'african_all' ? ['african_enslaved', 'african_free']
  : group === 'other' && /^only free people\b/.test(scope) ? ['african_free', 'mixed', 'european', 'indigenous'] : [];
/** Maroons and the nations of the interior lived outside the colony, so its counts leave them out. */
const OUTSIDE = /^only (?!.*without).*(Maroon|of the interior)/;

/** Nobody is told twice: of a record and the groups it takes in the nearer one speaks, and on a tie the groups, which say more. */
function nobodyTwice(facts: PageFact[], year: number): PageFact[] {
  const away = (fact: PageFact) => Math.abs(fact.year - year);
  let kept = facts;
  for (const wide of facts) {
    const parts = kept.filter(({ group, scope }) => takesIn(wide).includes(group) && !OUTSIDE.test(scope));
    if (parts.length === 0 || !kept.includes(wide)) continue;
    const wideSpeaks = away(wide) < Math.min(...parts.map(away));
    kept = kept.filter((fact) => (wideSpeaks ? !parts.includes(fact) : fact !== wide));
  }
  return kept;
}

/** The records of the nearest year. Two witnesses to one year are both heard. */
function recordsNear(rows: PageFact[], year: number): PageFact[] {
  const able = rows.filter((row) => reaches(row, year));
  const near = nearest(able, year);
  return near.state === 'none' ? [] : able.filter((row) => row.year === near.item.year);
}

/** The year of the nearest record that is near enough and still may not speak for the chosen one, or null where there is none. */
export function cutOff(rows: PageFact[], year: number): number | null {
  const near = nearest(rows, year);
  return near.state === 'near' && !reaches(near.item, year) ? near.item.year : null;
}

/** The groups in one breath, and after them the total, which is none of them. */
function figures(facts: PageFact[], withScope: boolean): string {
  const [totals, groups] = [facts.filter(({ group }) => group === 'total'), facts.filter(({ group }) => group !== 'total')];
  return [groups, totals].filter((some) => some.length > 0).map((some) => amountsOf(some, withScope)).join('; ');
}

function amountsOf(facts: PageFact[], withScope: boolean): string {
  const amounts = new Map<string, string[]>();
  for (const fact of facts) {
    const name = noun(fact, withScope);
    amounts.set(name, [...(amounts.get(name) ?? []), amount(fact)]);
  }
  return listed([...amounts].map(([name, values]) => `${[...new Set(values)].join(' or ')} ${name}`));
}

/** Groups for which a colony has no figure of their own, of people or of households, so that their absence from the chart is not read as nobody. Records in words may tell of them. */
export function unrecorded(facts: PageFact[]): string[] {
  const has = (group: string) => facts.some((row) => row.group === group && !(row.metric in MOVED));
  return ['african_enslaved', 'african_free', 'european', 'indigenous'].filter((group) => !has(group) && !(group.startsWith('african') && has('african_all'))).map((group) => GROUPS[group]!.noun);
}

// ---- The mark that is read out ------------------------------------------------------------------------------------------------------

/** `held`: the reader pressed the mark, so that passing over others does not change it. */
export type Picked = { item: PageFact | PageFlow; held: boolean } | null;

/** What is read out after the pointer moved or pressed. Empty chart on the way to the source keeps the mark: only a press there lets it go. */
export function repick(before: Picked, found: PageFact | PageFlow | null, by: 'hover' | 'press' | 'drag'): Picked {
  if (by === 'press') return found && { item: found, held: true };
  if (!found || found === before?.item || (by === 'hover' && before?.held)) return before;
  return { item: found, held: by === 'drag' };
}

// ---- The drawing --------------------------------------------------------------------------------------------------------------------

export const TOP = 26;
export const FOOT = 22;

export function layout({ rows, landed }: PeopleData, width: number) {
  const years = [...rows.map(({ year }) => year), ...landed.flatMap(({ yearFrom, yearTo }) => [yearFrom, yearTo + 1])];
  const first = Math.floor((Math.min(...years) - 1) / 10) * 10;
  const last = Math.ceil((Math.max(...years) + 1) / 10) * 10;
  const most = (all: (PageFact | PageFlow)[]) => Math.max(0, ...all.map((item) => range(item)![1]));
  const [people, arrivals] = [most(rows), most(landed)];
  // Two drawings share one height by their tallest figures, so that one person takes as much room in either.
  const tall = Math.min(440, Math.max(340, width * 0.5)) * (rows.length > 0 && landed.length > 0 ? 1 : 0.65);
  const each = tall / (people + arrivals);
  const left = Math.ceil(number(Math.max(people, arrivals)).length * 7.2) + 8;
  const x = scaleLinear().domain([first, last]).range([left, width - 10]);
  const part = (max: number) => {
    const height = max * each;
    const y = scaleLinear().domain([0, max]).range([TOP + height, TOP]);
    return { height: TOP + height + FOOT, base: TOP + height, y, ticks: y.ticks(Math.max(1, Math.round(height / 48))).filter((tick) => tick > 0) };
  };
  return {
    width, left, x, first, last,
    years: x.ticks(Math.max(2, Math.floor((width - left) / 76))).filter(Number.isInteger),
    people: part(people), arrivals: part(arrivals),
  };
}
export type Layout = ReturnType<typeof layout>;
