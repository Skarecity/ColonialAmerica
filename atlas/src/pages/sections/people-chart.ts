// What the people chart of a page shows, worked out from the place's file: which records are drawn, what they are called, and what is
// said for the chosen year. No drawing here. Nothing is added up.
import { scaleLinear } from 'd3-scale';
import type { CountedWith, Line, PageFact, PageFlow, PlaceFile, Span } from '../../model/data.ts';
import { nearest, range } from '../../model/rules.ts';
import type { Kind } from '../../model/types.ts';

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

export interface PeopleData {
  /** People alive here, by year. The chart and its table both show exactly these. */
  rows: PageFact[];
  lines: { from: PageFact; to: PageFact; style: Line['style'] }[];
  /** People landed from Africa. The chart and its table both show exactly these. */
  landed: PageFlow[];
  /** Records that one of the figures above already counts: told, never drawn beside it. */
  within: (PageFact | PageFlow)[];
  /** Fighting men, households and tributaries, and counts of people that give no number to draw. */
  others: PageFact[];
  joint: Joint[];
}

/** Records that exist only for a group of places. */
export interface Joint { place: string; of: 'people' | 'landed' | 'men'; years: Span[] }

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
  const byStart = (a: PageFlow, b: PageFlow) => a.yearFrom - b.yearFrom || a.yearTo - b.yearTo;
  const others = file.facts
    .filter((fact) => fact.show !== 'text' && free(fact) && (isPopulation(fact) ? range(fact) === null : ['fighting_men', 'households', 'tributaries'].includes(fact.basis)))
    .sort((a, b) => a.year - b.year);
  return {
    rows, lines, landed: landings.filter(free).sort(byStart), others, joint: jointOf(file.countedWith ?? []),
    within: [...people.filter((x) => !free(x)), ...landings.filter((x) => !free(x)).sort(byStart)],
  };
}

function jointOf(all: CountedWith[]): Joint[] {
  const found = new Map<string, Joint>();
  for (const { place, of, way, years } of [...all].sort((a, b) => a.years[0] - b.years[0])) {
    const what = of === 'population' ? 'people' : of === 'fighting_men' ? 'men' : of === 'captives' && way === 'to' ? 'landed' : null;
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

/** Few records are told as a dated list: a chart of one or two years would show mostly empty space. */
export const isChart = ({ rows, landed }: PeopleData): boolean => new Set(rows.map(({ year }) => year)).size >= 3 || landed.length >= 3;

// ---- Words --------------------------------------------------------------------------------------------------------------------------

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const number = (n: number): string => n.toLocaleString('en-GB');
export const span = ([from, to]: Span): string => (from === to ? String(from) : `${from} to ${to}`);
export const listed = (words: string[], last = 'and'): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`);

export function amount({ value, low, high }: { value: number | null; low?: number; high?: number }): string {
  if (value !== null) return number(value);
  if (low !== undefined && high !== undefined) return low === high ? number(low) : `${number(low)} to ${number(high)}`;
  if (low !== undefined) return `at least ${number(low)}`;
  return high === undefined ? 'no number given' : `at most ${number(high)}`;
}

export function how({ kind, model }: { kind: Kind; model?: string }): string {
  if (kind !== 'modelled') return kind;
  return model === undefined ? 'modelled' : `modelled by ${model === 'This atlas' ? 'this atlas' : model}`;
}

/** Whether a figure covers all of the place, or even more than it. The others count a part. */
export const isWhole = ({ scope }: PageFact): boolean => !scope.startsWith('only ');

/** The groups on record here, in the usual order. */
export const groupsOf = (rows: PageFact[]): string[] => ORDER.filter((group) => rows.some((row) => row.group === group));
export const labelOf = (group: string): string => GROUPS[group]?.label ?? 'People';

/** Who was counted, and in small print which part. In the group `other` the part is the only name the people have. */
export function who(fact: PageFact): { label: string; part: string } {
  const label = fact.basis !== 'people' ? (OTHER_COUNTS[fact.metric] ?? OTHER_COUNTS[fact.basis] ?? 'Other counts') : labelOf(fact.group);
  if (fact.group === 'other' && !isWhole(fact)) return { label: upper(fact.scope.slice('only '.length)), part: '' };
  const group = fact.basis !== 'people' && fact.group !== 'total' && GROUPS[fact.group] ? GROUPS[fact.group]!.label : '';
  return { label, part: [group, fact.scope === 'whole' ? '' : fact.scope].filter(Boolean).join(', ') };
}

function noun(fact: PageFact, withScope: boolean): string {
  if (fact.group === 'other' && !isWhole(fact)) return fact.scope.slice('only '.length);
  return `${GROUPS[fact.group]?.noun ?? 'people'}${fact.scope === 'whole' || !withScope ? '' : ` (${fact.scope})`}`;
}

export function when({ yearFrom, yearTo, per }: PageFlow): string {
  const years = span([yearFrom, yearTo]);
  return per === 'year' && yearTo > yearFrom ? `${years}, each year` : years;
}

// ---- The chosen year ----------------------------------------------------------------------------------------------------------------

/** Figures of one year that were made in one way, and so can be said in one breath. `scope` is given where they all count the same part. */
export interface Told { year: number; kind: Kind; model?: string; scope?: string; facts: PageFact[]; text: string }

/**
 * For each group the record of the year, or else the nearest one under its own year. Parts speak only where no record near covers the
 * whole, and then each for itself: the Garifuna and the Kalinago of St Vincent are two peoples.
 */
export function toldFor(rows: PageFact[], year: number): Told[] {
  const found = new Map<string, Told>();
  for (const group of ORDER) {
    const all = rows.filter((row) => row.group === group);
    const whole = recordsNear(all.filter(isWhole), year);
    const scopes = new Set(all.filter((row) => !isWhole(row)).map(({ scope }) => scope));
    const parts = [...scopes].flatMap((scope) => recordsNear(all.filter((row) => row.scope === scope), year));
    for (const fact of whole.length > 0 ? whole : parts) {
      const key = JSON.stringify([fact.year, fact.kind, fact.model]);
      const told = found.get(key) ?? { year: fact.year, kind: fact.kind, ...(fact.model && { model: fact.model }), facts: [], text: '' };
      told.facts.push(fact);
      found.set(key, told);
    }
  }
  const all = [...found.values()].sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year) || a.year - b.year || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  for (const told of all) {
    const [first] = told.facts;
    if (first!.scope !== 'whole' && told.facts.every(({ scope, group }) => scope === first!.scope && group !== 'other')) told.scope = first!.scope;
    told.text = `${figures(told.facts, told.scope === undefined)}, ${how(told)}`;
  }
  return all;
}

/** The records of the nearest year. Two witnesses to one year are both heard. */
function recordsNear(rows: PageFact[], year: number): PageFact[] {
  const near = nearest(rows, year);
  return near.state === 'none' ? [] : rows.filter((row) => row.year === near.item.year);
}

function figures(facts: PageFact[], withScope: boolean): string {
  const amounts = new Map<string, string[]>();
  for (const fact of facts) {
    const name = noun(fact, withScope);
    amounts.set(name, [...(amounts.get(name) ?? []), amount(fact)]);
  }
  return listed([...amounts].map(([name, values]) => `${[...new Set(values)].join(' or ')} ${name}`));
}

/** Groups that no record of a colony counts by themselves, so that their absence from the chart is not read as nobody. */
export function unrecorded({ rows }: PeopleData): string[] {
  const has = (group: string) => rows.some((row) => row.group === group);
  return ['african_enslaved', 'african_free', 'european', 'indigenous'].filter((group) => !has(group) && !(group.startsWith('african') && has('african_all'))).map((group) => GROUPS[group]!.noun);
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
