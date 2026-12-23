// What the trade section shows for a year: which records, how wide each ribbon, and the series drawn over the years.
import { drawable } from '../../model/flows.ts';
import type { CountedWith, Line, PageFact, PageFlow, PlaceFile, Span } from '../../model/data.ts';
import { nearest, range } from '../../model/rules.ts';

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
  const whole = `${flow.good}-${flow.from}-${flow.to}`;
  if (flow.overlap === whole) return null;
  return PARTS[flow.overlap.slice(whole.length + 1)] ?? 'a part of this trade only';
}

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

/** The records to show for a year: for each good and each pair of places the nearest within 12 years, and nothing twice. */
export function ribbons(file: PlaceFile, year: number): Ribbon[] {
  const goods = file.flows.filter((flow) => isGoods(flow.good));
  const near = [...groupBy(goods, (flow) => flow.overlap).values()].flatMap((same) => nearestOf(same, year));
  const held = new Set(near.flatMap((flow) => flow.holds ?? []));
  const rows: { flow: PageFlow; gap: number; whole: boolean }[] = [];
  for (const flows of groupBy(near, (flow) => [flow.good, flow.from, flow.to, flow.leg].join(' ')).values()) {
    const free = flows.filter((flow) => !held.has(flow.id));
    const gap = Math.min(...free.map((flow) => away(flow, year)));
    const whole = flows.some((flow) => away(flow, year) < gap);
    for (const flow of free) if (away(flow, year) === gap) rows.push({ flow, gap, whole });
  }
  return rows.map(({ flow, gap, whole }): Ribbon => {
    const out = flow.from === file.place.id;
    const base = { flow, gap, whole, way: flow.leg === 'first' ? (out ? 'out' as const : 'in' as const) : 'on' as const, other: out ? flow.to : flow.from };
    const weights = rows.filter((row) => row.flow.good === flow.good && scaled(row.flow)).map((row) => row.flow.tonnes![0]);
    if (!scaled(flow) || weights.length === 1) return { ...base, look: range(flow) ?? flow.low ?? flow.high ? 'plain' : 'unknown' };
    return { ...base, look: 'scale', height: Math.max(2, (flow.tonnes![0] / Math.max(...weights)) * TALLEST) };
  }).sort((a, b) => goodName(a.flow.good).localeCompare(goodName(b.flow.good)) || (b.height ?? 0) - (a.height ?? 0) || (a.flow.id < b.flow.id ? -1 : 1));
}
/** Of records of the same goods, the one to show for a year, if any is within reach. Of two equally far the earlier one, as everywhere in the atlas. */
function nearestOf(flows: PageFlow[], year: number): PageFlow[] {
  const gap = Math.min(...flows.map((flow) => away(flow, year)));
  if (gap > REACH) return [];
  return drawable(flows, flows.some((flow) => flow.yearTo === year - gap) || gap === 0 ? year - gap : year + gap) as PageFlow[];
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
const metricOf = (flow: PageFlow, here: string) => `${flow.good}_${flow.to === here ? 'imported' : flow.leg === 'first' ? 'exported' : 'reexported'}`;

/** Whether the section has another record of the goods of a chart, moved the same way, within reach of the year: in another unit, in the table of
 *  other figures or as a shipment. A chart without a figure near the year may not say then that no record is found. */
export function beside(file: PlaceFile, { metric, charts, others }: Measure, series: Series, year: number): boolean {
  const near = (record: PageFact | PageFlow) => away(record, year) <= REACH;
  return charts.some((chart) => chart !== series && chart.facts.some(near)) || others.some(({ fact }) => near(fact))
    || (MOVED.test(metric) && file.flows.some((flow) => metricOf(flow, file.place.id) === metric && near(flow)));
}

/** Whether the place has a record of its own of goods that another record counts for a group of places, in some of the same years. */
export function ownRecord(file: PlaceFile, { of, way, years }: CountedWith): boolean {
  const here = file.place.id;
  const metrics = way ? (way === 'from' ? [`${of}_exported`, `${of}_reexported`] : [`${of}_imported`]) : [of];
  const same = (record: PageFact | PageFlow) => { const [from, to] = yearsOf(record); return from <= years[1] && years[0] <= to; };
  return file.facts.some((fact) => fact.basis === 'not_people' && fact.show === 'line' && metrics.includes(fact.metric) && same(fact))
    || file.flows.some((flow) => metrics.includes(metricOf(flow, here)) && same(flow));
}

/** Whether the Trade section holds a figure or a shipment of goods for this very year. */
export const hasGoodsIn = (file: PlaceFile, year: number): boolean => file.flows.some((flow) => isGoods(flow.good) && away(flow, year) === 0)
  || file.facts.some((fact) => fact.basis === 'not_people' && fact.show === 'line' && measureName(fact.metric) !== null && away(fact, year) === 0);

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
