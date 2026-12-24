// What the trade section shows for a year: which records, how wide each ribbon, and the series drawn over the years.
import { drawable } from '../../model/flows.ts';
import type { CountedWith, Line, PageFact, PageFlow, PlaceFile, Span } from '../../model/data.ts';
import { nearest, range, reaches } from '../../model/rules.ts';
import { listed, span } from './people-chart.ts';

/** People are not goods: whatever moved them, they are never in this section. */
const PEOPLE = new Set(['captives', 'native_captives', 'migrants', 'deported']);
export const isGoods = (good: string) => !PEOPLE.has(good);

const GOODS: Record<string, string> = {
  molasses_rum: 'Rum and molasses', fish: 'Fish and whale products', provisions: 'Food and drink', timber: 'Timber and wood', manufactures: 'Manufactured goods',
  royal_subsidy: 'Money sent by the crown', other: 'Other goods', furs: 'Furs', hides: 'Hides', livestock: 'Live animals',
};
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const goodName = (good: string) => GOODS[good] ?? upper(good.replaceAll('_', ' '));

/** A record of a part of a trade carries a fourth word in its `overlap` name. */
const PARTS: Record<string, string> = {
  company: 'one company’s trade only', ship: 'one ship only', fleet: 'one fleet only', molasses: 'molasses only', rum: 'rum only', annatto: 'annatto dye', foreign: 'only goods grown elsewhere',
  clayed: 'white sugar only', raw: 'raw sugar only', muscovado: 'raw sugar only', cloth: 'cloth only', crown: 'the crown’s share only', five_towns: 'from five towns of Puerto Rico only',
  amsterdam: 'to the port of Amsterdam only', hamburg: 'to the port of Hamburg only', havana: 'from Havana only', bahamas: 'the Bahamas alone', bermuda: 'Bermuda alone',
  guadeloupe: 'from Guadeloupe alone', puerto_rico: 'Puerto Rico alone', essequibo_demerara: 'from Essequibo and Demerara only',
};
export function partOf(flow: PageFlow): string | null {
  // Read from the name itself: a line may end at an island that is finer than the place in its name.
  const part = flow.overlap.split('-')[3];
  if (part === undefined || part === flow.from || part === flow.to) return null;
  return PARTS[part] ?? 'a part of this trade only';
}

/** A name inside a sentence: `the Leeward Islands`, but `Barbados`, and `Tortola and the Virgin Islands`. */
export const the = (name: string): string => (/^(The|Foreign) /.test(name) ? `${name.startsWith('The') ? '' : 'the '}${name.charAt(0).toLowerCase()}${name.slice(1)}`
  : !/ and /.test(name) && /^Bahamas$|\b(islands|indies|guianas|states|caribbean|homelands)\b/i.test(name) ? `the ${name}` : name);
/** A region, as against the places within it. One name goes on after a comma: "West Indies, islands not named". A name that is a list of places means all of them. */
export const asOne = (name: string): string => `${the(name.replace(/, islands not named$/, ''))} ${/ and /.test(name) ? 'together' : 'as a whole'}`;

export type Way = 'out' | 'in' | 'on';
export interface Ribbon {
  flow: PageFlow;
  way: Way;
  /** The place at the other end. */
  other: string;
  /** Years between the chosen year and the record. */
  gap: number;
  /** A nearer record tells of a part of this trade only, so the whole is shown in its place. */
  whole: boolean;
  /** `scale`: height by weight, against the heaviest of the same good. `plain`: the amount is known, but no other yearly weight of the same good
   *  to set it against, so only the direction is drawn. `unknown`: no amount. */
  look: 'scale' | 'plain' | 'unknown';
  /** Pixels, for `scale` only. */
  height?: number;
}

export function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

/** As in rules.ts: a record further away than this is not shown for a year. */
export const REACH = 12;
const TALLEST = 26;
const yearsOf = (record: PageFact | PageFlow): Span => ('year' in record ? record.years ?? [record.year, record.year] : [record.yearFrom, record.yearTo]);
/** Years between the chosen year and the years a record is for: none where they hold it. */
export function away(record: PageFact | PageFlow, year: number): number {
  const [from, to] = yearsOf(record);
  return Math.max(from - year, year - to, 0);
}

interface Row { flow: PageFlow; gap: number; whole: boolean }

/**
 * The records to show for a year: for each good and each pair of places the nearest within 12 years, and nothing twice. `out` are those from
 * or to another place that may cover some of the same trade as one that is shown.
 */
function chosen(file: PlaceFile, year: number): { rows: Row[]; out: PageFlow[] } {
  const goods = file.flows.filter((flow) => isGoods(flow.good));
  const near = [...groupBy(goods, (flow) => flow.overlap).values()].flatMap((same) => nearestOf(same, year));
  const held = new Set(near.flatMap((flow) => flow.holds ?? []));
  const route = (flow: PageFlow) => [flow.good, flow.from, flow.to, flow.leg].join(' ');
  const free: Row[] = [];
  for (const flows of groupBy(near, route).values()) {
    const all = flows.filter((flow) => !held.has(flow.id));
    const gap = Math.min(...all.map((flow) => away(flow, year)));
    const whole = flows.some((flow) => away(flow, year) < gap);
    for (const flow of all) if (away(flow, year) === gap) free.push({ flow, gap, whole });
  }
  // A record for a region may cover the trade of an island in it, so the two never stand side by side: the nearer to the year stands, and of two
  // equally near the one for the region.
  const partsOfRegion = (flow: PageFlow) => file.sameGoods?.find(({ overlap }) => overlap === flow.overlap)?.of ?? [];
  const rows: Row[] = [];
  for (const row of [...free].sort((a, b) => a.gap - b.gap || partsOfRegion(b.flow).length - partsOfRegion(a.flow).length))
    if (!rows.some(({ flow }) => partsOfRegion(flow).includes(row.flow.overlap) || partsOfRegion(row.flow).includes(flow.overlap))) rows.push(row);
  // Of what is left out, too, the nearest is named, which is what the page of the other place shows for this year.
  const told = new Set(rows.map(({ flow }) => route(flow)));
  const out = [...groupBy(near.filter((flow) => !told.has(route(flow))), route).values()].flatMap((flows) => {
    const gap = Math.min(...flows.map((flow) => away(flow, year)));
    return flows.filter((flow) => away(flow, year) === gap);
  });
  return { rows, out };
}

const wayOf = (flow: PageFlow, here: string): Way => (flow.leg !== 'first' ? 'on' : flow.from === here ? 'out' : 'in');

/** What the list of a year leaves out because some of that trade may be in it already, by the way it went, the good and the years. */
export function leftOut(file: PlaceFile, year: number): { way: Way; good: string; years: Span; from: boolean; others: string[] }[] {
  const here = file.place.id;
  const groups = groupBy(chosen(file, year).out, (flow) => [wayOf(flow, here), flow.from === here, flow.good, flow.yearFrom, flow.yearTo].join(' '));
  return [...groups.values()].map(([flow, ...more]) => ({
    way: wayOf(flow!, here), good: flow!.good, years: yearsOf(flow!), from: flow!.from !== here, others: [...new Set([flow!, ...more].map(({ from, to }) => (from === here ? to : from)))],
  })).sort((a, b) => goodName(a.good).localeCompare(goodName(b.good)) || a.years[0] - b.years[0] || a.years[1] - b.years[1]);
}

/** The records to show for a year, each with its place in the list and the look of its ribbon. */
export function ribbons(file: PlaceFile, year: number): Ribbon[] {
  const { rows } = chosen(file, year);
  return rows.map(({ flow, gap, whole }): Ribbon => {
    const out = flow.from === file.place.id;
    const base = { flow, gap, whole, way: wayOf(flow, file.place.id), other: out ? flow.to : flow.from };
    const weights = rows.filter((row) => row.flow.good === flow.good && scaled(row.flow)).map((row) => row.flow.tonnes![0]);
    if (!scaled(flow) || weights.length === 1) return { ...base, look: range(flow) ?? flow.low ?? flow.high ? 'plain' : 'unknown' };
    return { ...base, look: 'scale', height: Math.max(2, (flow.tonnes![0] / Math.max(...weights)) * TALLEST) };
  }).sort((a, b) => goodName(a.flow.good).localeCompare(goodName(b.flow.good)) || (b.height ?? 0) - (a.height ?? 0) || (a.flow.id < b.flow.id ? -1 : 1));
}
/** Of records of the same goods, the one to show for a year, if any is within reach. Of two equally far the earlier one, as everywhere in the atlas. */
function nearestOf(same: PageFlow[], year: number): PageFlow[] {
  const flows = same.filter((flow) => reaches(flow, year));
  const gap = Math.min(...flows.map((flow) => away(flow, year)));
  if (gap > REACH) return [];
  return drawable(flows, flows.some((flow) => flow.yearTo === year - gap) || gap === 0 ? year - gap : year + gap) as PageFlow[];
}
/** The nearest shipment sent out or brought in that is within twelve years and still may not speak for the chosen year, because a break lies between. */
export function cutShipment(file: PlaceFile, year: number, way: 'out' | 'in'): PageFlow | null {
  const cut = file.flows.filter((flow) => isGoods(flow.good) && (way === 'out' ? flow.from : flow.to) === file.place.id && away(flow, year) <= REACH && !reaches(flow, year));
  return cut.sort((a, b) => away(a, year) - away(b, year) || a.yearFrom - b.yearFrom)[0] ?? null;
}
/** Only yearly weights can be set side by side: a total for fifty years, or one ship, is no yearly trade. */
const scaled = (flow: PageFlow) => flow.tonnes !== undefined && flow.per === 'year';

/** The record of goods sent or received nearest to the chosen year, for a year that has none within reach. Of two equally far the earlier one. */
export function closest(file: PlaceFile, year: number): { record: PageFact | PageFlow; what: string; years: Span } | null {
  const all = [
    ...file.flows.filter((flow) => isGoods(flow.good)).map((flow) => ({ record: flow, what: goodName(flow.good) })),
    ...shipped(measures(file)).map(({ fact, name }) => ({ record: fact, what: name })),
  ].map((one) => ({ ...one, years: yearsOf(one.record) }));
  return all.sort((a, b) => away(a.record, year) - away(b.record, year) || a.years[0] - b.years[0])[0] ?? null;
}

/** The figure over the years that is nearer to the chosen year than a ribbon is, for the same good sent the same way. An average put together from
 *  other figures here is no nearer than they are. */
export function nearerFigure({ flow, gap, other }: Ribbon, figures: Shipped[], year: number): PageFact | null {
  const metric = `${flow.good}_${flow.to !== other ? 'imported' : flow.leg === 'first' ? 'exported' : 'reexported'}`;
  const facts = figures.map(({ fact }) => fact).filter((fact) => fact.metric === metric && !(fact.years && fact.holds) && away(fact, year) < gap);
  return nearestFigures(facts, year)[0] ?? null;
}

/** The years of an amount, and whether it is for one of them or for all. */
export function whenOf({ per, yearFrom, yearTo }: PageFlow): string {
  if (yearFrom === yearTo) return per === 'once' ? `${yearFrom}, one shipment` : String(yearFrom);
  return `${yearFrom} to ${yearTo}, ${per === 'year' ? 'in an average year' : per === 'once' ? 'one shipment' : 'all the years together'}`;
}

/** A weight as we work it out from the source's unit: one figure where both ends lie within a hundredth of each other. */
export function weight([low, high]: [number, number]): string {
  const round = (n: number) => Number(n.toPrecision(3)).toLocaleString('en-GB');
  return high - low < high / 100 ? `about ${round(low)} tonnes` : `${round(low)} to ${round(high)} tonnes`;
}

// ---- Goods over the years ----

const MEASURES: [RegExp, (good: string) => string][] = [
  [/^(.+)_exported$/, (good) => `${good} sent out`], [/^(.+)_made$/, (good) => `${good} made`],
  [/^(.+)_imported$/, (good) => `${good} brought in`], [/^(.+)_reexported$/, (good) => `${good} sent on again`],
  [/^exports_value$/, () => 'Value of all goods sent out'], [/^ships$/, () => 'Ships'],
];
export function measureName(metric: string): string | null {
  for (const [pattern, words] of MEASURES) {
    const found = pattern.exec(metric);
    if (found && isGoods(found[1] ?? '')) return words(found[1] ? goodName(found[1]) : '');
  }
  return null;
}

export interface Series { unit: string; facts: PageFact[]; lines: Line[] }
export interface Measure {
  metric: string;
  name: string;
  /** One chart for each unit that has figures of at least two years: two units never share an axis. */
  charts: Series[];
  /** All other figures, for a table alone. `within` is the charted or listed figure that already counts them. */
  others: { fact: PageFact; within?: PageFact }[];
}

export interface Shipped { fact: PageFact; name: string; way: 'out' | 'in' }
/** The figures over the years that tell of goods sent out or brought in, as the ribbons do. What was made there is not among them. */
export function shipped(all: Measure[]): Shipped[] {
  return all.filter(({ metric }) => /_(exported|imported|reexported)$|^exports_value$/.test(metric)).flatMap(({ metric, name, charts, others }) =>
    [...charts.flatMap(({ facts }) => facts), ...others.map(({ fact }) => fact)].map((fact) => ({ fact, name, way: metric.endsWith('_imported') ? 'in' as const : 'out' as const })));
}

const MOVED = /^(.+)_(exported|imported|reexported)$/;
/** What a shipment is called among the figures over the years: `sugar_exported` for sugar that this place sent out. */
export const metricOf = (flow: PageFlow, here: string) => `${flow.good}_${flow.to === here ? 'imported' : flow.leg === 'first' ? 'exported' : 'reexported'}`;

/** Whether a record of one measure tells of another too: of itself, and what was sent out of a good tells of what was made of it. */
export const tellsOf = (metric: string, other: string): boolean => metric === other || (other.endsWith('_made') && metric.replace(MOVED, '$1_made') === other);

/** What only the figure says and its shipment does not, read one by one where their cautions differ. It is printed with the shipment. */
export const FIGURE_SAYS: Record<string, string> = {
  'danish_west_indies/obs/045': 'Some three million pounds more went to other countries.',
  'flow_sugar/obs/057': 'This is molasses only, and the true amount was higher.',
};

/**
 * Whether a figure over the years is a shipment of the list once more, and so need not be printed again: the same number of the same goods, from
 * the same source, for the same years or, where the shipment itself names the figure as one that it holds, for a year of them.
 */
export function isShipment(fact: PageFact, flow: PageFlow, here: string): boolean {
  const [[from, to], [first, last]] = [yearsOf(fact), yearsOf(flow)];
  const way = (metric: string) => MOVED.exec(metric)?.[2];
  return (flow.holds?.includes(fact.id) ? way(fact.metric) === way(metricOf(flow, here)) && first <= from && to <= last : fact.metric === metricOf(flow, here) && from === first && to === last)
    && fact.unit === flow.unit && fact.value === flow.value && fact.low === flow.low && fact.high === flow.high
    && fact.cite.sourceIds.every((id) => flow.cite.sourceIds.includes(id)) && (!fact.warn || fact.warn === flow.warn || fact.id in FIGURE_SAYS);
}

/** Whether the section has another record of the goods of a chart, moved the same way, within reach of the year: in another unit, in the table of
 *  other figures or as a shipment. A chart without a figure near the year may not say then that no record is found. */
export function beside(file: PlaceFile, { metric, charts, others }: Measure, series: Series, year: number): boolean {
  const near = (record: PageFact | PageFlow) => away(record, year) <= REACH;
  return charts.some((chart) => chart !== series && chart.facts.some(near)) || others.some(({ fact }) => near(fact))
    || (MOVED.test(metric) && file.flows.some((flow) => metricOf(flow, file.place.id) === metric && near(flow) && reaches(flow, year)));
}

/** Whether the place has a record of its own of goods that another record counts for a group of places, in some of the same years. */
export function ownRecord(file: PlaceFile, { of, way, years }: CountedWith): boolean {
  const here = file.place.id;
  const metrics = way ? (way === 'from' ? [`${of}_exported`, `${of}_reexported`] : [`${of}_imported`]) : [of];
  const same = (record: PageFact | PageFlow) => { const [from, to] = yearsOf(record); return from <= years[1] && years[0] <= to; };
  return file.facts.some((fact) => fact.basis === 'not_people' && fact.show === 'line' && metrics.includes(fact.metric) && same(fact))
    || file.flows.some((flow) => metrics.includes(metricOf(flow, here)) && same(flow));
}

/** The places within a region whose own pages tell of goods sent out, brought in or made: near the year, or in that very year (`of`). A group stands for the islands in it. */
export function toldWithin(file: PlaceFile, year: number, ways: ('from' | 'to' | 'made')[], partOf: (id: string) => string | undefined, when: 'years' | 'of' = 'years'): string[] {
  const near = new Set((file.tradeWithin ?? []).filter((row) => ways.includes(row.way) && row[when].some(([from, to]) => from <= year && year <= to)).map(({ place }) => place));
  const inOneOf = (id: string | undefined): boolean => id !== undefined && (near.has(id) || inOneOf(partOf(id)));
  return [...near].filter((id) => !inOneOf(partOf(id)));
}

/** Whether the Trade section holds a figure or a shipment of goods for this very year. */
export const hasGoodsIn = (file: PlaceFile, year: number): boolean => file.flows.some((flow) => isGoods(flow.good) && away(flow, year) === 0)
  || file.facts.some((fact) => fact.basis === 'not_people' && fact.show === 'line' && measureName(fact.metric) !== null && away(fact, year) === 0);

/** Whether a tie of the year tells of goods that changed hands: `They brought hammocks, turtles, pigs and fruit`. Trade in captives names none. */
export const tieNamesGoods = ({ ties }: PlaceFile, year: number): boolean =>
  ties.some(({ nature, yearFrom, yearTo, cite }) => nature === 'trade' && yearFrom <= year && year <= (yearTo ?? yearFrom) && /\b(sugar|tobacco|cotton|cloth|hammocks|turtles?|fish|game|hides|salt|cattle)\b/i.test(cite.text));

/** The figures to print for a year: the nearest within reach, and any others of the same year. An average stands for every year that it covers. */
export function nearestFigures(facts: PageFact[], year: number): PageFact[] {
  const middleFirst = [...facts].sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year) || a.year - b.year);
  const near = nearest(middleFirst.map((fact) => ({ fact, year: Math.min(Math.max(year, yearsOf(fact)[0]), yearsOf(fact)[1]) })), year, REACH);
  return near.state === 'none' ? [] : facts.filter((fact) => fact.year === near.item.fact.year);
}

export function measures(file: PlaceFile): Measure[] {
  const goods = file.facts.filter((fact) => fact.basis === 'not_people' && fact.show === 'line' && measureName(fact.metric) !== null);
  return [...groupBy(goods, (fact) => fact.metric)].map(([metric, facts]) => {
    const charts: Series[] = [];
    for (const [unit, all] of groupBy(facts, (fact) => fact.unit)) {
      const shown = notTwice(all).filter((fact) => range(fact) !== null).sort((a, b) => a.year - b.year);
      if (new Set(shown.map((fact) => fact.year)).size < 2) continue;
      const ids = new Set(shown.map((fact) => fact.id));
      charts.push({ unit, facts: shown, lines: file.lines.filter((line) => ids.has(line.from) && ids.has(line.to)) });
    }
    const charted = new Set(charts.flatMap((chart) => chart.facts));
    const others = facts.filter((fact) => !charted.has(fact)).sort((a, b) => a.year - b.year)
      .map((fact) => ({ fact, within: facts.find((whole) => whole.holds?.includes(fact.id)) }));
    return { metric, name: measureName(metric)!, charts, others };
  }).sort((a, b) => b.charts.length - a.charts.length || a.name.localeCompare(b.name));
}

/** A figure is left out where another already counts it. An average is left out itself where the years inside it were counted. */
function notTwice(facts: PageFact[]): PageFact[] {
  const out = new Set<string>();
  for (const whole of facts) {
    const inside = facts.filter((fact) => whole.holds?.includes(fact.id));
    if (whole.years && inside.some((fact) => fact.kind === 'counted' && !fact.years)) out.add(whole.id);
    else for (const fact of inside) out.add(fact.id);
  }
  return facts.filter((fact) => !out.has(fact.id));
}

/** The years of some records in words: `1716 to 1724, 1774 and 1785`. Years that follow one another are said together. */
export function yearsIn(records: (PageFact | PageFlow)[]): string {
  const runs: Span[] = [];
  for (const [from, to] of records.map(yearsOf).sort((a, b) => a[0] - b[0])) {
    const last = runs.at(-1);
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else runs.push([from, to]);
  }
  return listed(runs.map(span));
}

// ---- Cautions that several records share ----

/** One caution, but for the name of the goods. */
const SMUGGLED = /smuggled ([a-z ]+) is missing and the true amount was higher/;
const alike = (warn: string) => warn.replace(SMUGGLED, 'smuggled goods');

/** The cautions that at least two records share, each once and in words that hold for all of its records. */
export function shared<T>(records: T[], warnOf: (record: T) => string | undefined): { warn: string; records: T[] }[] {
  const all = groupBy(records.filter((record) => warnOf(record)), (record) => alike(warnOf(record)!));
  return [...all.values()].filter((some) => some.length > 1).map((some) => {
    const goods = [...new Set(some.map((record) => SMUGGLED.exec(warnOf(record)!)?.[1] ?? ''))];
    const warn = warnOf(some[0]!)!;
    return { warn: goods.length > 1 ? warn.replace(SMUGGLED, `smuggled ${listed(goods)} are missing and the true amounts were higher`) : warn, records: some };
  });
}

/** The records in their order, but those that share a caution stand together under it, where the first of them stood. `id` is the same from year to year, so that the rows stay the same rows. */
export function underCautions<T>(records: T[], warnOf: (record: T) => string | undefined): { id: string; warn?: string; records: T[] }[] {
  const groups = shared(records, warnOf);
  const blocks: { id: string; warn?: string; records: T[] }[] = [];
  for (const record of records) {
    const group = groups.find((one) => one.records.includes(record));
    const last = blocks.at(-1);
    if (group) { if (group.records[0] === record) blocks.push({ id: alike(warnOf(record)!), ...group }); }
    else if (last && last.warn === undefined) last.records.push(record);
    else blocks.push({ id: `no caution ${blocks.filter((block) => block.warn === undefined).length}`, records: [record] });
  }
  return blocks;
}

/** For a table in order of time, whose rows must stay where they are: each shared caution with the years that it is for. */
export function cautionsByYear(facts: PageFact[]): { when: string; warn: string; records: PageFact[] }[] {
  return shared(facts, ({ warn }) => warn).map(({ warn, records }) => {
    const runs: PageFact[][] = [];
    for (const fact of records) {
      const run = runs.at(-1);
      if (run && facts.indexOf(fact) === facts.indexOf(run.at(-1)!) + 1) run.push(fact);
      else runs.push([fact]);
    }
    const when = runs.map((run) => span([yearsOf(run[0]!)[0], yearsOf(run.at(-1)!)[1]]));
    return { when: records.length === facts.length ? 'every year here' : listed(when), warn, records };
  });
}
