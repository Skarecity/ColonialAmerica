// What the trade section shows for a year: which records, how wide each ribbon, and the series drawn over the years.
import { drawable } from '../../model/flows.ts';
import type { Line, PageFact, PageFlow, PlaceFile } from '../../model/data.ts';
import { range } from '../../model/rules.ts';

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
  clayed: 'white sugar only', raw: 'raw sugar only', muscovado: 'raw sugar only', cloth: 'cloth only', crown: 'the crown’s share only', five_towns: 'from five towns only',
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
  /** `scale`: height by weight, against the heaviest of the same good. `alone`: a yearly weight, but no other of the same good to set it against.
   *  `plain`: the amount is known, but not a yearly weight. `unknown`: no amount. */
  look: 'scale' | 'alone' | 'plain' | 'unknown';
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
const away = (flow: PageFlow, year: number) => Math.max(flow.yearFrom - year, year - flow.yearTo, 0);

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
    if (!scaled(flow)) return { ...base, look: range(flow) ?? flow.low ?? flow.high ? 'plain' : 'unknown' };
    const weights = rows.filter((row) => row.flow.good === flow.good && scaled(row.flow)).map((row) => row.flow.tonnes![0]);
    if (weights.length === 1) return { ...base, look: 'alone' };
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

/** The years nearest to the chosen one that have any record of goods, for a year that has none within reach. */
export function closest(file: PlaceFile, year: number): PageFlow | null {
  return file.flows.filter((flow) => isGoods(flow.good)).reduce<PageFlow | null>((best, flow) => (best === null || away(flow, year) < away(best, year) ? flow : best), null);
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
