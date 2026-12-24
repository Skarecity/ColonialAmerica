// The rulebook for sorted figures (curation/RULES.md), enforced. The closed lists live in curation/rules.json.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Basis, Flow, Kind } from '../src/model/types.ts';

/** An observation or flow as the research dossiers write it. Only the parts the checks read. */
export interface Item {
  id: string;
  unit: string;
  metric?: string;
  /** Whom an observation counts: `total`, `european`, `african_enslaved` and so on. */
  group?: string;
  commodity?: string;
  scope?: string;
  year?: number;
  from?: number;
  to?: number;
  period_end?: number;
  from_place?: string;
  to_place?: string;
  value?: number | null;
  low?: number | null;
  high?: number | null;
  note?: string;
  text?: string;
  evidence?: string;
  more_evidence?: { evidence?: string }[];
  formula?: string;
  source_ids: string[];
  verification?: string;
}

export interface Dossier {
  id: string;
  sources: { id: string; ref?: string; url?: string }[];
  observations: Item[];
  flows: Item[];
  /** What the sources disagree about, each in a few sentences. */
  disputes?: string[];
}

/** `ok`: safe to show. `warn`: shown with `why` beside it. `never`: kept out of the atlas. */
export type Rule = 'ok' | 'warn' | 'never';

export interface JudgedFact {
  kind: Kind;
  model: string | null;
  rule: Rule;
  why: string;
  place: string;
  scope: string;
  basis: Basis;
  series: string;
  /** The normal name of the unit, where the dossier's own wording is not on the list. */
  unit?: string;
  /** A plain sentence for readers, where the dossier's note will not do. */
  text?: string;
  /** Shown as a point: no line joins it to any other figure. */
  alone?: true;
  /** `upper`: the source gives the number as a limit, "did not exceed", "fewer than", "at most". The atlas then says "at most" wherever it says the number. */
  limit?: 'upper';
  /** The name of this count, `population-antigua-1774-european`: the same in every dossier that holds it. */
  overlap?: string;
  /** Marks, among the figures that share an overlap, the one the atlas draws. */
  draw?: true;
  /** The overlap name of each larger figure or flow that already counts some of these people or goods: one, or a list. */
  within?: string | string[];
}

export interface JudgedFlow {
  good: string;
  per: Flow['per'];
  leg: Flow['leg'];
  legal: Flow['legal'];
  kind: Kind;
  model?: string | null;
  rule: Rule;
  why: string;
  /** The same goods have the same name in every dossier, and are drawn once. */
  overlap: string;
  /** The overlap name of each larger flow, or figure, that already counts some of these goods: one, or a list. */
  within?: string | string[];
  tonnes?: [number, number];
  unit?: string;
  text?: string;
  /** As for a figure. */
  limit?: 'upper';
}

export interface FactsFile {
  dossier: string;
  facts: Record<string, JudgedFact>;
  flows: Record<string, JudgedFlow>;
}

/** One row of curation/overlaps.json: wherever `draw` is shown, `others` are left out of the same map or chart, and never added to it. */
export interface Overlap {
  overlap: string;
  draw: string;
  others: string[];
  why: string;
}

/**
 * One row of curation/breaks.json: a year in which what a figure told of a place stopped being true, so that none is carried across it.
 * curation/RULES.md, "The years in which a figure is drawn", says how to add one.
 */
export interface Break {
  places: string[];
  /** The first year of the new state. */
  year: number;
  /** Only figures for these groups, such as `african_enslaved` at the end of slavery. Left out: everybody, and goods too. */
  groups?: string[];
  /** Only these figures or flows, by id. Left out: all. */
  items?: string[];
  /** What happened, in one plain sentence. */
  what: string;
  /** The event, transfer, figure or other item that says so, by id. */
  source: string;
}

/** A dossier with the file that sorts it. */
export interface Sorted {
  dossier: Dossier;
  file: FactsFile;
}

interface Unit {
  /** What the unit measures: people, weight, money and so on. */
  of: string;
  /** Kilograms in one unit, low and high. Only with a source that states it. */
  kg?: [number, number];
  source?: string;
  /** Words of which one must be the first measure in the dossier's own unit, so that a cask is never read as a ton. */
  word?: string;
  /** A weight that differs from cask to cask: only where the item, or a dispute with its number, gives it in these words. */
  stated?: string;
  /** A weight its source gives for these goods, places and years, and for no others. */
  for?: { goods: string; not?: string; places?: string[]; from?: number; to?: number };
}

interface Series {
  basis: Basis[];
  of: string[];
  show: 'line' | 'points' | 'text';
  join_years?: number;
  covers: string;
}

export interface Rules {
  kinds: Kind[];
  rules: Rule[];
  bases: Basis[];
  models: Record<string, string>;
  goods: Record<string, string>;
  pers: Flow['per'][];
  legs: Flow['leg'][];
  legals: Flow['legal'][];
  units: Record<string, Unit>;
  aliases: Record<string, string>;
  /** What a price or a rate may be counted per, besides a unit on the list. */
  per: string[];
  series: Record<string, Series>;
  /** Words in a metric or unit that show it counts births or deaths, not people alive. */
  not_population: string;
  /** Sources that count in English pounds. From any other, a bare `lb` is some other nation's. */
  english: { units: string[]; sources: string[] };
  /** The words for each kind of measure: a unit whose first measure is not a weight cannot become a weight. */
  measure_words: Record<string, string>;
  /** `pounds` may be money or a weight, and `tons` a weight or the size of a ship. These words beside them settle which. */
  signs: Record<string, string>;
  /** Kinds of money that must keep their name: `pounds, Barbados money` never becomes sterling. */
  coins: string[];
  colonial_money: string;
  /** Words for things that are counted, not measured: `skins or pounds` are skins. */
  other_words: string;
  /** With `products` these make names such as `sugar_exported` and `rice_price`. */
  acts: Record<string, Omit<Series, 'basis'>>;
  products: string[];
  /** Words in a metric or unit that show it does not count people. */
  basis_words: Partial<Record<Basis, string>>;
  slavevoyages: { ref: string; site: string; not: string };
  /** The reviewers' rulings on single items. `own_page`: sorted `ok` or `warn` for its place's page, but kept off the map of flows. */
  binding: Record<string, { rule?: 'never' | 'warn' | 'own_page'; alone?: true; by: string }>;
  caribbean: string[];
  /** What two items must share: under one overlap name, and besides that if they hold the very same number. */
  alike: { name: (keyof JudgedFact)[]; number: (keyof JudgedFact)[] };
  /** How `doubleFaults` finds two items that may count the same people or goods. */
  double_counts: {
    /** The step at which an act or a leg counts the goods: `exported` when `sent`, `imported` when `brought`. */
    steps: Record<string, string>;
    /** The same for series of people: whom they count, and at which step. */
    people: Record<string, [good: string, step: string]>;
    /** Places as scopes write them: `only to Great Britain` ends in `england`. */
    ends: Record<string, string>;
    /** Regions whose figures hold places that `part_of` in places.json does not put under them. */
    holds: Record<string, string[]>;
    /** Pairs of words that show two parts to be different goods: raw sugar and white. */
    unlike: [string, string][];
    /** Pairs of names or ids that only look alike, and why they may stand side by side. */
    apart: { items: [string, string]; why: string }[];
  };
  /** Every place id in curation/places.json. */
  places: Set<string>;
  /** The larger place that each place is part of: `antigua` in `leeward_islands`. */
  parents: Map<string, string>;
}

export function readRules(root: string): Rules {
  const read = (path: string): unknown => JSON.parse(readFileSync(join(root, path), 'utf8'));
  const places = read('curation/places.json') as { id: string; part_of?: string | null }[];
  return {
    ...(read('curation/rules.json') as Omit<Rules, 'places' | 'parents'>),
    places: new Set(places.map((p) => p.id)),
    parents: new Map(places.flatMap((p) => (p.part_of ? [[p.id, p.part_of]] : []))),
  };
}

const PERIOD = ' in the period';

/** The normal name of a unit on the list, or the wording itself. `barrels per year` are barrels, as every yearly figure is. */
function normal(wording: string, rules: Pick<Rules, 'aliases' | 'units'>): string {
  const plain = wording.replace(/ (per|a) year$/, '');
  if (rules.units[wording] || !(rules.aliases[plain] ?? rules.units[plain])) return rules.aliases[wording] ?? wording;
  return rules.aliases[wording] ?? rules.aliases[plain] ?? plain;
}

/** The normal name of a figure's unit: the sorter's own, or the plain synonym on the list, or the dossier's wording. */
export function unitOf(item: Pick<Item, 'unit' | 'commodity'>, judged: { unit?: string }, rules: Pick<Rules, 'aliases' | 'units'>): string {
  const unit = judged.unit ?? normal(item.unit, rules);
  // A flow says in `per` whether it is a yearly amount or a total, so its unit need not.
  return item.commodity !== undefined && unit.endsWith(PERIOD) ? unit.slice(0, -PERIOD.length) : unit;
}

/** Kilograms in one unit, or null where no source states a weight: a cask of unknown weight stays a cask. */
export function weightOf(unit: string, rules: Pick<Rules, 'units' | 'per'>): [number, number] | null {
  return measure(unit, rules)?.kg ?? null;
}

/** Reads `thousand lb`, `reales per lb` or `people in the period` as built from units on the list. */
function measure(unit: string, rules: Pick<Rules, 'units' | 'per'>): Unit | null {
  if (unit.endsWith(PERIOD)) return measure(unit.slice(0, -PERIOD.length), rules);
  const listed = rules.units[unit];
  if (listed) return listed;
  const [top, below, ...more] = unit.split(' per ');
  if (top !== undefined && below !== undefined) {
    const above = measure(top, rules);
    if (more.length > 0 || !above || !(rules.units[below] || rules.per.includes(below))) return null;
    return { of: above.of === 'money' ? 'price' : 'rate' };
  }
  const [, size, rest] = /^(thousand|million) (.+)$/.exec(unit) ?? [];
  const base = rest === undefined ? undefined : rules.units[rest];
  if (!base) return null;
  const times = size === 'million' ? 1e6 : 1e3;
  return base.kg ? { ...base, kg: [base.kg[0] * times, base.kg[1] * times] } : base;
}

/** The units on the list that a unit is built from: `reales per lb` holds `lb`. */
function unitsIn(unit: string, rules: Rules): string[] {
  if (unit.endsWith(PERIOD)) return unitsIn(unit.slice(0, -PERIOD.length), rules);
  return unit.split(' per ').map((part) => part.replace(/^(thousand|million) /, '')).filter((part) => rules.units[part]);
}

/** True when the text holds one of the words, given as `lbs?|pounds?`. */
const says = (text: string, words: string): boolean => new RegExp(`(?<![\\p{L}])(${words})(?![\\p{L}])`, 'iu').test(text);

const NATION = /\b(French|Spanish|Portuguese|Dutch|Danish|US)\b/g;

/** What a unit's name counts, without whose it is: `pesos` for `gold pesos`, `pounds` for `pounds, Barbados currency`. */
const noun = (name: string, rules: Rules): string =>
  rules.coins.reduce((left, coin) => left.replace(coin, ''), (name.split(/,| of /)[0] ?? '').replace(NATION, ''));

/** True when a unit's noun is in the dossier's wording: `livres`, `livre`. */
function sharesWord(name: string, wording: string, rules: Rules): boolean {
  const stems = (text: string) => (text.normalize('NFD').replace(/\p{M}/gu, '').replaceAll('£', 'pounds ').toLowerCase().match(/\p{L}{3,}/gu) ?? [])
    .map((word) => word.replace(/(es|s|e)$/, ''));
  // `cargas (loads)` are loads, but `cargas of three fanegas` are not fanegas, nor `pounds (60 florins)` florins.
  const known = new Set(stems(wording.replace(/ of .*/, '').replace(/\([^)]*\d[^)]*\)/g, '')));
  return stems(noun(name, rules)).some((stem) => known.has(stem));
}

/**
 * The first measure in a unit's wording, and what it may measure. `chests of forty arrobas` are chests, a package;
 * `pounds` alone may be a weight or money; `skins or pounds` are skins, which `of` leaves empty.
 */
function firstMeasure(wording: string, rules: Rules): { words: string; of: string[] } | null {
  const found = Object.entries({ ...rules.measure_words, '': rules.other_words }).flatMap(([of, words]) => {
    const match = new RegExp(`(?<!\\p{L})(${words})(?!\\p{L})`, 'iu').exec(wording);
    return match ? [{ of, at: match.index, words: match[0] }] : [];
  });
  const first = found.sort((a, b) => a.at - b.at)[0];
  if (!first) return null;
  const of = found.filter((other) => other.at === first.at && other.words === first.words && other.of !== '').map((other) => other.of);
  const sure = of.find((kind) => says(wording, rules.signs[kind] ?? '^$'));
  return { words: first.words, of: sure === undefined ? of : [sure] };
}

/** True when a listed unit is a fair name for the first measure in the wording: the same measure, or that cask with its weight. */
function names(name: string, wording: string, rules: Rules): boolean {
  const { of = '', word, stated, for: only } = rules.units[name] ?? {};
  const first = firstMeasure(wording, rules);
  const starts = word !== undefined && new RegExp(`^(${word})(?!\\p{L})`, 'iu').test(first?.words ?? wording);
  if (stated !== undefined || only !== undefined) return starts;
  const measured = of in rules.measure_words;
  if (first ? !(measured ? first.of.includes(of) : first.of.length === 0) : measured) return false;
  return word === undefined ? !measured || sharesWord(name, wording, rules) : starts;
}

function seriesOf(name: string, rules: Rules): Series | null {
  const listed = rules.series[name];
  if (listed) return listed;
  const cut = name.lastIndexOf('_');
  const act = rules.acts[name.slice(cut + 1)];
  return act && rules.products.includes(name.slice(0, cut)) ? { ...act, basis: ['not_people'] } : null;
}

const YEARLY = /\b(a|per) year\b/i;
const TOTAL = /\b(in the (period|decade)|whole (trade|period|contract)|all years|total (for|over)|year total|years together|(in|over) [\w ]+ years|1\d{3}-\d{2,4})\b/i;
/** `yearly average, 1740-48` or `mean of 1556-1559`, but not `mean price for the year`. */
const AVERAGE = /^(?!.*\b(for the year|year to)\b)(?=.*\b(average|mean)\b).*(\byears?\b|\byearly\b|\bannual\b|\d{4})/i;
/** Several years, however written: `1770-78`, `the last five years`, `since 1707`. */
const SPAN = String.raw`(\byears\b|\b1\d{3} ?(-|–|to|and) ?\d{2,4}\b|\bsince\b|\bcentury\b|\byear with another\b)`;
/** How a note opens on a figure that is not one year's: `Yearly average for 1770-78`, `Table for 1788-1792`. */
const SPREAD = new RegExp(String.raw`\b(average year|year average)\b|\b(average|(yearly|annual) mean)\b.*${SPAN}|${SPAN}.*\baverage\b|^table .*${SPAN}`, 'i');
/** A later sentence counts only if it begins so: `Average for the previous seven years.` */
const AVERAGE_FOR = new RegExp(String.raw`^((yearly|annual) )?(average|mean) (for|of) .*${SPAN}`, 'i');
const TOTAL_FOR = new RegExp(String.raw`^(a )?total for .*${SPAN}`, 'i');
const CAUTION = /\bdo not (chart|plot|draw)\b/i;
const SENTENCE = /^\p{Lu}.*[.?]$/su;
const NEXT_SENTENCE = /[.?!]\s+\p{Lu}/u;
const ITEM_ID = /\/(obs|flw|evt|q)\/\d/;
/** `whole`, `only the port of London`, `with Nevis`: short, in the same words each time, and never a year. */
const SCOPE = /^(whole|(only|with) (?!.*\d{4})[^;.()]{2,70})$/u;

const FACT_FIELDS = {
  needed: ['kind', 'model', 'rule', 'why', 'place', 'scope', 'basis', 'series'], may: ['unit', 'text', 'alone', 'limit', 'overlap', 'draw', 'within'],
};
const FLOW_FIELDS = {
  needed: ['good', 'per', 'leg', 'legal', 'kind', 'rule', 'why', 'overlap'], may: ['model', 'within', 'tonnes', 'unit', 'text', 'limit'],
};

/** Every fault in one sorted dossier, in plain words. An empty list means the file follows the rulebook. */
export function validateFacts(dossier: Dossier, file: FactsFile, rules: Rules): string[] {
  const faults: string[] = [];
  if (file.dossier !== dossier.id) faults.push(`dossier: the file says "${file.dossier}", not "${dossier.id}"`);
  const check = <J>(items: Item[], judged: Record<string, J>, judge: (item: Item, j: J) => string[]) => {
    const known = new Set(items.map((item) => item.id));
    for (const id of Object.keys(judged)) if (!known.has(id)) faults.push(`${id}: no such item in this part of the dossier`);
    for (const item of items) {
      const j = judged[item.id];
      if (j === undefined) faults.push(`${item.id}: not sorted`);
      else faults.push(...judge(item, j).map((fault) => `${item.id}: ${fault}`));
    }
  };
  check(dossier.observations, file.facts, (item, j) => factFaults(item, j, dossier, rules));
  check(dossier.flows, file.flows, (item, j) => flowFaults(item, j, dossier, rules));
  return faults;
}

function factFaults(item: Item, j: JudgedFact, dossier: Dossier, rules: Rules): string[] {
  const shape = fieldFaults(j, FACT_FIELDS);
  if (shape.length > 0) return shape;
  const faults = [
    ...listFaults({ kind: [j.kind, rules.kinds], rule: [j.rule, rules.rules], basis: [j.basis, rules.bases] }),
    ...whyFaults(item, j, rules),
  ];
  const describesSource = j.series === 'about_a_source';
  if (!describesSource) faults.push(...modelFaults(item, j, dossier, rules));
  if (!rules.places.has(j.place)) faults.push(`place "${j.place}" is not in curation/places.json`);
  if (!SCOPE.test(j.scope)) faults.push(`scope "${j.scope}" must be "whole", "only …" or "with …", short and without a year`);
  if (j.alone !== undefined && j.alone !== true) faults.push('alone is either true or left out');
  if (j.limit !== undefined && (j.limit !== 'upper' || j.kind === 'counted')) faults.push('limit is "upper" or left out, and a count is no limit');
  faults.push(...countNameFaults(j, rules));
  if (manyYears(item) && j.rule !== 'never' && (j.rule === 'ok' || !/\d{4}/.test(j.why))) {
    faults.push('an average or total of several years needs a warning, with the years in its why');
  }

  const words = `${item.metric ?? ''} ${item.unit}`.replaceAll('_', ' ');
  for (const [basis, pattern] of Object.entries(rules.basis_words)) {
    if (j.basis === 'people' && new RegExp(pattern, 'i').test(words)) faults.push(`"${words}" does not count people: basis ${basis}`);
  }

  if (j.series === 'population' && says(words, rules.not_population)) faults.push(`"${words}" counts births, burials or deaths, not a population`);

  const series = seriesOf(j.series, rules);
  if (!series) return [...faults, `series "${j.series}" is not on the list`];
  const ruling = rules.binding[item.id];
  if (ruling?.alone && !j.alone && j.rule !== 'never' && series.show === 'line') faults.push(`by ${ruling.by}, alone must be true`);
  if (rules.bases.includes(j.basis) && !series.basis.includes(j.basis)) {
    faults.push(`series ${j.series} has basis ${series.basis.join(' or ')}, not ${j.basis}`);
  }
  // What stays out of the atlas, or appears only in a sentence, may keep the source's own unit.
  if (j.rule === 'never' || series.show === 'text') return faults;
  const unit = unitOf(item, j, rules);
  const found = measure(unit, rules);
  if (!found || !series.of.includes(found.of)) {
    faults.push(`unit "${unit}" ${found ? `measures ${found.of}, which series ${j.series} does not carry` : 'is not on the list'}`);
  } else if (isTotal(item) && !unit.endsWith(PERIOD)) {
    faults.push(`this is a total of several years, so the unit "${unit}" must end in "${PERIOD.trim()}"`);
  } else {
    faults.push(...unitFaults(item, unit, [j.place], dossier, rules));
  }
  return faults;
}

/** Faults in how one figure names its count, before it is held against the others (`countFaults`). */
function countNameFaults({ overlap, draw, within, rule, series, place }: JudgedFact, rules: Rules): string[] {
  const faults: string[] = [];
  if (draw !== undefined && draw !== true) faults.push('draw is either true or left out');
  else if (draw && overlap === undefined) faults.push('draw needs an overlap: it picks one of the figures that share a name');
  else if (draw && rule === 'never') faults.push('it cannot be both draw and never');
  if (overlap !== undefined && !(overlap.startsWith(`${series}-${place}-`) && isCount(overlap, rules))) {
    faults.push(`overlap "${overlap}" must read ${series}-${place}-<year>, and then one word for a group or part if it needs one`);
  }
  return [...faults, ...withinFaults(within, overlap, rules)];
}

const listOf = (within: string | string[] | undefined): string[] => (within === undefined ? [] : [within].flat());

/** Each name in `within` is that of a figure or a flow, or a figure's name without the year, which stands for a row of them. */
function withinFaults(within: string | string[] | undefined, overlap: string | undefined, rules: Rules): string[] {
  const all = listOf(within);
  const faults = all.filter((name) => name === overlap || !(isCount(name, rules) || isRoute(name, rules) || isRow(name, rules)))
    .map((name) => `within "${name}" must be the overlap name of a larger figure, or of a flow`);
  if (within !== undefined && (all.length === 0 || new Set(all).size < all.length)) faults.push('within must hold one name, or a list without repeats');
  return faults;
}

/** True when a name in `within` means this overlap name. `captives_shipped_on-west_indies` means that of every year. */
function means(name: string, overlap: string | undefined): boolean {
  if (overlap === undefined || name === overlap) return name === overlap;
  return name.split('-').length === 2 && overlap.startsWith(`${name}-`) && overlap.split('-').length === 3;
}

const isWithin = (part: { within?: string | string[] }, whole: { overlap?: string }): boolean => listOf(part.within).some((name) => means(name, whole.overlap));

const sentences = (text = ''): string[] => text.split(/(?<=[.;?!])\s+/);

/** True when an observation adds up several years. */
function isTotal({ unit, scope, note }: Item): boolean {
  return (TOTAL.test(unit) && !YEARLY.test(unit)) || [scope ?? '', ...sentences(note)].some((words) => TOTAL_FOR.test(words));
}

/** True when an observation is an average or a total of several years, so that its one year on a chart would mislead. */
function manyYears(item: Item): boolean {
  const { unit, metric = '', scope = '', note } = item;
  const [from, to] = years(item);
  const [opening = '', ...later] = sentences(note);
  return to > from || isTotal(item) || SPREAD.test(opening) || later.some((words) => AVERAGE_FOR.test(words))
    || AVERAGE.test(`${unit}; ${scope}`) || AVERAGE.test(metric) || (/\baverage\b/i.test(metric) && /\d{4}[-–]\d{2}/.test(scope));
}

function flowFaults(item: Item, j: JudgedFlow, dossier: Dossier, rules: Rules): string[] {
  const shape = fieldFaults(j, FLOW_FIELDS);
  if (shape.length > 0) return shape;
  const faults = [
    ...listFaults({
      good: [j.good, Object.keys(rules.goods)], per: [j.per, rules.pers], leg: [j.leg, rules.legs], legal: [j.legal, rules.legals],
      kind: [j.kind, rules.kinds], rule: [j.rule, rules.rules],
    }),
    ...whyFaults(item, j, rules),
    ...modelFaults(item, j, dossier, rules),
  ];
  if (!isRoute(j.overlap, rules, j.good)) faults.push(`overlap "${j.overlap}" must read ${j.good}-<from>-<to>, with place ids`);
  faults.push(...withinFaults(j.within, j.overlap, rules));
  if (j.rule === 'never') return faults;
  if (/^captives-african_origins-[^-]+$/.test(j.overlap) && !fromSlaveVoyages(item, dossier, rules)) {
    faults.push(`overlap "${j.overlap}" belongs to SlaveVoyages: add a fourth part, and name the whole in within`);
  }

  const yearly = YEARLY.test(item.unit);
  if (yearly && j.per !== 'year' && rules.pers.includes(j.per)) faults.push(`"${item.unit}" is a yearly amount: per must be "year"`);
  if (!yearly && TOTAL.test(item.unit) && j.per === 'year') faults.push(`"${item.unit}" is a total: per must not be "year"`);
  const unit = unitOf(item, j, rules);
  if (!measure(unit, rules)) return [...faults, `unit "${unit}" is not on the list`];
  const places = [item.from_place ?? '', item.to_place ?? ''];
  return [...faults, ...unitFaults(item, unit, places, dossier, rules), ...tonnesFaults(item, j, weightOf(unit, rules), unit)];
}

const PEOPLE = ['people', 'men', 'tribute_payers', 'households'];

/**
 * What may be made of the dossier's own unit. A sorter may say whose pound or peso it is, or add a weight that the
 * source gives. Turning a cask into a ton, or a cask of unknown weight into one of 16 cwt, invents a number.
 */
function unitFaults(item: Item, unit: string, places: string[], dossier: Dossier, rules: Rules): string[] {
  const own = normal(item.unit, rules);
  const parts = unitsIn(unit, rules);
  if (own !== unit && !mayRename(item.unit, own, unit, rules)) return [`"${item.unit}" cannot become "${unit}"`];

  for (const size of ['thousand', 'million']) {
    if (unit.startsWith(`${size} `) !== new RegExp(`(?<!per )\\b${size}\\b`).test(item.unit)) {
      return [`"${item.unit}" cannot gain or lose its ${size}s in "${unit}"`];
    }
  }
  if (parts.some((name) => rules.english.units.includes(name)) && !item.source_ids.every((id) => rules.english.sources.includes(id))) {
    return [`whose "${unit}"? The source is not on the list of English ones: name the nation, or write "not stated"`];
  }
  return parts.flatMap((name) => {
    const { stated, for: only } = rules.units[name] ?? {};
    if (stated !== undefined && !givesWeight(item, stated, dossier)) return [`the item does not say "${stated}": leave the weight out`];
    return only === undefined || fits(item, only, places) ? [] : [`"${name}" is a weight ${fitsWhat(only)}`];
  });
}

/** Whether a sorter's unit still measures what the dossier's wording does. `own` is the wording's normal name, if it has one. */
function mayRename(wording: string, own: string, unit: string, rules: Rules): boolean {
  const [was, now] = [measure(own, rules), measure(unit, rules)];
  const parts = unitsIn(unit, rules);
  const kind = (of = '') => (PEOPLE.includes(of) ? 'people' : of);
  const weighed = parts.some((name) => rules.units[name]?.stated ?? rules.units[name]?.for);
  if (was && kind(was.of) !== kind(now?.of) && !weighed && now?.of !== 'price') return false;
  // A weight or a coin keeps its nation, and a weight that has a normal name keeps that, unless all it says is `lb` or `cwt`.
  const full = `${own} ${wording}`;
  const said = full.match(NATION);
  const mustSay = now?.of === 'weight' || unit.match(NATION);
  if (said && mustSay && !unit.includes('not stated') && !said.some((nation) => unit.includes(nation))) return false;
  if (!keepsCoin(full, parts[0] ?? '', rules)) return false;
  if (was?.kg && !own.startsWith(`${unit} `) && !unitsIn(own, rules).some((name) => rules.english.units.includes(name))) return false;

  // `reales per pound` is two measures, and each part of a sorter's unit is held against its own.
  const [, above = wording, below = ''] = /^(.*?) (?:per|an?|for an?) (?!year\b)(.*)$/.exec(wording) ?? [];
  return parts.every((name, i) => names(name, i === 0 ? above : below, rules));
}

/** False when one kind of money is passed off as another: `pounds, Barbados money` as sterling, or `pesos ensayados` as pesos. */
function keepsCoin(wording: string, name: string, rules: Rules): boolean {
  if (name.includes('not stated')) return true;
  const plain = wording.replace(/(not|probably) \w+/g, '');
  // Only a coin that the list has under this noun: ducats are gold, and there are no `gold ducats` on it.
  const listed = (coin: string) => Object.keys(rules.units).some((unit) => rules.units[unit]?.of === 'money' && unit.includes(coin) && noun(unit, rules).trim() === noun(name, rules).trim());
  if (rules.coins.some((coin) => says(plain, coin) && !name.includes(coin) && listed(coin))) return false;
  return !name.includes('sterling') || says(plain, 'sterling') || !says(plain, rules.colonial_money);
}

const NUMBERS: Record<string, string> = {
  two: '2', eight: '8', ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16',
  'thirty-five': '35', forty: '40', fifty: '50', sixty: '60', 'eighty-one': '81', hundred: '100',
};

/** `twelve to six- teen hundred- weight` as `12 to 16 cwt`, so that a weight can be looked for in the source's words. */
function plainWeights(text: string): string {
  return text.toLowerCase()
    .replace(/(\p{L})- (?=\p{L})/gu, '$1').replace(/(\d),(?=\d{3})/g, '$1').replace(/(\d) ?½/g, '$1.5')
    .replace(/\b(hundred ?weights?|cwts?\b\.?)/g, 'cwt').replace(/\b(pounds?|lbs?\b\.?)/g, 'lb')
    .replace(/\b\p{L}+(-\p{L}+)?\b/gu, (word) => NUMBERS[word] ?? word)
    .replace(/(\d)( cwt| lb| arrobas)? ?(?:to|or|and|-|–) ?(?=\d)/g, '$1 to ');
}

function givesWeight(item: Item, stated: string, dossier: Dossier): boolean {
  const gives = (text: string) => new RegExp(`(?<![\\d.]|\\d to )${stated.replaceAll('.', '\\.')}\\b`).test(plainWeights(text));
  const own = [item.unit, item.scope, item.note, item.text, item.evidence, item.formula, ...(item.more_evidence ?? []).map((e) => e.evidence)];
  if (own.some((text) => gives(text ?? ''))) return true;
  // A dispute speaks of many figures. It settles this one only if it holds this one's number.
  const amounts = [item.value, item.low, item.high].filter((n) => typeof n === 'number').map(String);
  return (dossier.disputes ?? []).some((text) => gives(text) && amounts.some((n) => new RegExp(`(?<![\\d.])${n}(?![\\d])`).test(plainWeights(text))));
}

type Only = NonNullable<Unit['for']>;

function fits(item: Item, only: Only, places: string[]): boolean {
  const goods = `${item.commodity ?? item.metric ?? ''} ${item.unit}`;
  const [from, to] = years(item);
  return says(goods, only.goods) && !(only.not !== undefined && says(goods, only.not))
    && (only.places === undefined || places.some((place) => only.places?.includes(place)))
    && (only.from === undefined || from >= only.from) && (only.to === undefined || to <= only.to);
}

const fitsWhat = (only: Only): string => [
  `only for ${only.goods.replaceAll('|', ' or ')}`, only.not && `not ${only.not}`,
  only.from && `${only.from} to ${only.to}`, only.places && `from ${only.places.join(' or ')}`,
].filter(Boolean).join(', ');

/** The first and last year a figure covers. */
function years(item: Item): [number, number] {
  const from = item.from ?? item.year ?? NaN;
  return [from, Math.max(from, item.to ?? item.period_end ?? from)];
}

/** The same, also where only the words say it: `yearly average, 1740-48` under the year 1744. */
function span(item: Item): [number, number] {
  const [from, to] = years(item);
  if (from !== to) return [from, to];
  for (const [, first, last = ''] of `${item.unit}; ${item.metric ?? ''}; ${item.scope ?? ''}`.matchAll(/\b(1[4-8]\d\d)(?:[-–]| to (?=\d{4}))(\d{4}|\d\d)\b/g)) {
    const [a, b] = [Number(first), Number(last.length === 4 ? last : `${first?.slice(0, 2)}${last}`)];
    if (a <= from && from <= b) return [a, b];
  }
  return [from, to];
}

const oneYear = (item: Item): boolean => item.from === undefined && span(item)[0] === span(item)[1];

/** True when two items share a year. */
const meet = (a: Item, b: Item): boolean => span(a)[0] <= span(b)[1] && span(b)[0] <= span(a)[1];

/** The same, but a count may be of the year before or after: Havana was counted in 1791 for the census of 1792. */
const near = (a: Item, b: Item): boolean => meet(a, b) || (oneYear(a) && oneYear(b) && Math.abs(years(a)[0] - years(b)[0]) === 1);

/** The map carries a count of people up to twelve years to each side (curation/RULES.md, "The years in which a figure is drawn"). */
const CARRIED = 12;
/** The counts of people who lived in a place. People shipped or sold in one year are never carried to another. */
const LIVED_THERE = ['population', 'fighting_men', 'tributaries', 'households'];

/** True when two counts of people may be carried into one year, so that a link between them keeps the same people from being drawn twice. */
const meetCarried = (a: { item: Item; j: object }, b: { item: Item; j: object }): boolean => {
  const isCarried = ({ j }: { j: object }): boolean => 'series' in j && LIVED_THERE.includes(j.series as string);
  const [[from, to], [first, last]] = [span(a.item), span(b.item)];
  return isCarried(a) && isCarried(b) && first - to <= 2 * CARRIED && from - last <= 2 * CARRIED;
};

/**
 * Faults that show only when files are read together. `within` hides a part where its whole is drawn, so every whole must
 * exist and cover some of the same years; and a part of a trade must not be drawn beside the whole of it.
 */
export function linkFaults(sorted: Sorted[], waiting: Dossier[]): string[] {
  const flows = shown(flowsOf(sorted));
  const facts = shown(factsOf(sorted));
  return flows.flatMap(({ item, j }) => {
    const whole = j.overlap.split('-').slice(0, 3).join('-');
    const beside = whole !== j.overlap && !listOf(j.within).includes(whole) && flows.some((other) => other.j.overlap === whole && meet(other.item, item));
    return [
      ...(beside ? [`${item.id}: "${whole}" already counts these goods in these years, so within must name it`] : []),
      ...listOf(j.within).flatMap((name) => {
        const carried = [...flows.filter((other) => other.j.overlap === name).map((other) => other.item), ...onRoute(name, waiting)];
        const counted = facts.filter((other) => means(name, other.j.overlap)).map((other) => other.item);
        if (carried.length + counted.length === 0) return [`${item.id}: there is no flow or figure named "${name}" for it to be within`];
        const met = carried.some((other) => meet(other, item)) || counted.some((other) => near(other, item));
        return met ? [] : [`${item.id}: nothing named "${name}" covers any of the same years`];
      }),
    ];
  });
}

const factsOf = (sorted: Sorted[]) => sorted.flatMap(({ dossier, file }) => pairs(dossier.observations, file.facts));
const flowsOf = (sorted: Sorted[]) => sorted.flatMap(({ dossier, file }) => pairs(dossier.flows, file.flows));

const pairs = <J>(items: Item[], judged: Record<string, J>): { item: Item; j: J }[] =>
  items.flatMap((item) => (judged[item.id] === undefined ? [] : [{ item, j: judged[item.id] as J }]));

const shown = <P extends { j: { rule: Rule } }>(all: P[]): P[] => all.filter(({ j }) => j.rule !== 'never');

/** The flows of dossiers not sorted yet that run along a named route. */
const onRoute = (name: string, waiting: Dossier[]): Item[] => {
  const [, from, to] = name.split('-');
  return waiting.flatMap((dossier) => dossier.flows).filter((flow) => flow.from_place === from && flow.to_place === to);
};

/** True when an observation counts what a flow carries: `rum_exported` for `molasses_rum`, and people on the move, not a population. */
const isAbout = ({ series, basis }: JudgedFact, good: string): boolean =>
  (basis === 'people' ? series !== 'population' && /captives|deported|migrants/.test(good) : good.includes(series.slice(0, series.lastIndexOf('_')) || series));

const amount = ({ value, low, high }: Item): string => [value, low, high].map((n) => n ?? '').join(' to ');

/**
 * Faults between observations. A count that several dossiers hold has one name and is drawn once, and a flow may carry
 * the very goods that a figure reports: `within` says so.
 */
export function countFaults(sorted: Sorted[], waiting: Dossier[], rules: Rules): string[] {
  const all = factsOf(sorted);
  const facts = shown(all);
  const flows = shown(flowsOf(sorted));
  const faults: string[] = [];

  const unlike = (a: JudgedFact, b: JudgedFact, fields: (keyof JudgedFact)[]) => fields.filter((field) => a[field] !== b[field]);

  for (const name of new Set(facts.flatMap(({ j }) => j.overlap ?? []))) {
    const same = facts.filter(({ j }) => j.overlap === name);
    const drawn = same.filter(({ j }) => j.draw);
    const [first] = drawn.length > 0 ? drawn : same;
    if (!first) continue;
    if (same.length > 1 && drawn.length !== 1) faults.push(`${same.map(({ item }) => item.id).join(' and ')}: one count, "${name}", so exactly one of them needs draw`);
    if (years(first.item)[0] !== Number(name.split('-')[2])) faults.push(`${first.item.id}: "${name}" must give its own year, ${years(first.item)[0]}`);
    if (same.length === 1 && drawn.length === 0 && ![...facts, ...flows].some(({ j }) => listOf(j.within).some((whole) => means(whole, name)))) {
      faults.push(`${first.item.id}: nothing else names "${name}": leave it out, or mark draw if a dossier still to be sorted holds a copy`);
    }
    for (const other of same) {
      const fields = unlike(first.j, other.j, rules.alike.name);
      if (fields.length > 0) faults.push(`${other.item.id} and ${first.item.id} are one count, "${name}", so sort both alike: ${fields.join(', ')}`);
    }
  }

  const twins = new Map<string, typeof all>();
  for (const fact of all) {
    const { item, j } = fact;
    if (item.value === null && item.low === null && item.high === null) continue;
    const key = [j.series, j.place, item.group, ...years(item), amount(item)].join('|');
    twins.set(key, [...(twins.get(key) ?? []), fact]);
  }
  for (const [first, ...rest] of twins.values()) {
    for (const other of rest) {
      if (!first) continue;
      const both = `${other.item.id} and ${first.item.id} hold the same figure`;
      const fields = unlike(first.j, other.j, [...rules.alike.name, ...rules.alike.number]);
      // Under one name the first list has been checked above.
      const fresh = first.j.overlap !== undefined && first.j.overlap === other.j.overlap ? fields.filter((field) => !rules.alike.name.includes(field)) : fields;
      if (fresh.length > 0) faults.push(`${both}: sort both alike: ${fresh.join(', ')}`);
      else if (first.j.rule !== 'never' && (first.j.overlap === undefined || first.j.overlap !== other.j.overlap)) faults.push(`${both}, so both need one overlap name`);
    }
  }

  for (const { item, j } of facts) {
    const above = listOf(j.within);
    for (const name of above) {
      const named = [...facts, ...flows].filter((other) => means(name, other.j.overlap));
      const wholes = [...named.map((other) => other.item), ...onRoute(name, waiting)];
      if (wholes.length === 0) faults.push(`${item.id}: there is no figure or flow named "${name}" for it to be within`);
      else if (!wholes.some((whole) => near(whole, item)) && !named.some((whole) => meetCarried(whole, { item, j }))) faults.push(`${item.id}: nothing named "${name}" is of the same years`);
    }
    const carried = flows.find(({ item: flow, j: judged }) => isAbout(j, judged.good) && amount(flow) === amount(item) && meet(flow, item)
      && [flow.from_place, flow.to_place, ...judged.overlap.split('-').slice(1, 3)].includes(j.place));
    if (carried && ![carried.j.overlap, ...listOf(carried.j.within)].some((name) => above.includes(name))) {
      faults.push(`${item.id}: ${carried.item.id} carries the same ${carried.item.value ?? amount(carried.item)}, so within must name "${carried.j.overlap}"`);
    }
  }
  return faults;
}

/** What an item counts: whom or what, at which step, and between which places. `null` stands for anywhere. */
interface Count {
  item: Item;
  j: JudgedFact | JudgedFlow;
  isFlow: boolean;
  good: string;
  step: string;
  from: string | null;
  to: string | null;
  /** What is left of an `only …` once its places are taken out: `sugar in hogsheads`. Empty for a whole. */
  part: string;
  /** The words that may name a kind of the good. */
  kind: string;
  years: [number, number];
}

/** Goods sent out were made before, and brought in after. No other steps hold the same goods. */
const NEXT: Record<string, string> = { made: 'sent', sent: 'brought' };

/** The one place that an `only to …`, `only from …` or `only the port of …` names as the other end of a trade. */
export function endOf(scope: string, { double_counts: { ends } }: Rules): { way: 'to' | 'from'; place: string } | undefined {
  if (!scope.startsWith('only ')) return undefined;
  for (const [words, place] of Object.entries(ends).sort(([a], [b]) => b.length - a.length)) {
    const [, way] = new RegExp(`\\b(to|from|the port of) ${words}(?!\\p{L})`, 'u').exec(scope) ?? [];
    if (way !== undefined) return { way: way === 'from' ? 'from' : 'to', place };
  }
  return undefined;
}

function countOfFlow(item: Item, j: JudgedFlow, rules: Rules): Count {
  const [, from = null, to = null, kind = ''] = j.overlap.split('-');
  return { item, j, isFlow: true, good: j.good, step: rules.double_counts.steps[j.leg] ?? '', from, to, part: '', kind: kind.replaceAll('_', ' '), years: span(item) };
}

function countOfFact(item: Item, j: JudgedFact, rules: Rules): Count {
  const { steps, people, ends } = rules.double_counts;
  const cut = j.series.lastIndexOf('_');
  const [product, act] = [j.series.slice(0, cut), steps[j.series.slice(cut + 1)]];
  const [good, step] = people[j.series] ?? (act !== undefined && rules.products.includes(product) ? [product, act] : [j.series, '']);
  let from = step === 'brought' ? null : j.place;
  let to = step === 'brought' ? j.place : null;
  let part = j.scope.startsWith('only ') ? j.scope.slice('only '.length) : '';
  for (const [words, place] of Object.entries(ends).sort(([a], [b]) => b.length - a.length)) {
    const [found, way] = new RegExp(`\\b(to|from|the port of) ${words}(?!\\p{L})`, 'u').exec(part) ?? [];
    if (found === undefined) continue;
    if (way === 'from') from = place;
    else if (step !== 'brought') to = place;
    part = part.replace(found, '');
  }
  part = part.replace(/^direct\b/, '').replace(/^[ ,]+|[ ,]+$/g, '');
  return { item, j, isFlow: false, good, step, from, to, part, kind: `${good} ${j.scope}`, years: span(item) };
}

/**
 * Every two items that may count the same people or goods must be linked, or named in `apart`: the same goods at the same
 * step or the next, places that hold each other or are not told, and years that meet. So a region cannot stand unseen
 * beside its islands, an average beside its years, nor a total beside the flows it adds up.
 */
export function doubleFaults(sorted: Sorted[], rules: Rules): string[] {
  const { holds, unlike, apart } = rules.double_counts;
  const above = (place: string): string[] => {
    const next = [rules.parents.get(place) ?? [], Object.keys(holds).filter((region) => holds[region]?.includes(place))].flat();
    return [place, ...next.flatMap(above)];
  };
  const regions = new Map([...rules.places].map((place) => [place, new Set(above(place))]));
  const touch = (a: string | null, b: string | null) => a === null || b === null || regions.get(a)?.has(b) || regions.get(b)?.has(a);

  /** Prices, rates, shares and what is only told in words are never added up. */
  const adds = ({ series }: JudgedFact) => {
    const { show, of } = seriesOf(series, rules) ?? { show: 'text', of: [] };
    return show !== 'text' && !of.every((measured) => ['price', 'rate', 'share'].includes(measured));
  };
  const counts = [
    ...shown(factsOf(sorted)).filter(({ j }) => adds(j)).map(({ item, j }) => countOfFact(item, j, rules)),
    ...shown(flowsOf(sorted)).map(({ item, j }) => countOfFlow(item, j, rules)),
  ];

  const sameGoods = (a: Count, b: Count) => a.good === b.good || a.good.split('_').includes(b.good) || b.good.split('_').includes(a.good);
  const sameYears = ({ years: [a, b] }: Count, { years: [c, d] }: Count) => a <= d && c <= b && !(a < b && c < d && (b === c || d === a));
  const otherKind = (a: Count, b: Count) => unlike.some(([one, two]) => (says(a.kind, one) && says(b.kind, two)) || (says(a.kind, two) && says(b.kind, one)));
  const maybeSame = (a: Count, b: Count): boolean => {
    if (!sameGoods(a, b) || !sameYears(a, b) || !(a.step === b.step || NEXT[a.step] === b.step || NEXT[b.step] === a.step)) return false;
    if (!touch(a.from, b.from) || !touch(a.to, b.to) || otherKind(a, b)) return false;
    // What Jamaica sent anywhere and what France brought in from anywhere are not known to share a cask.
    const [sent, brought] = a.step === 'sent' ? [a, b] : [b, a];
    if (sent.step !== brought.step && brought.step === 'brought' && sent.to === null && brought.from === null) return false;
    // `linkFaults` holds the parts of one route against its whole.
    if (a.isFlow && b.isFlow) return a.from !== b.from || a.to !== b.to;
    if (a.isFlow !== b.isFlow) {
      const [flow, fact] = a.isFlow ? [a, b] : [b, a];
      return !((flow.j as JudgedFlow).legal === 'smuggled' && fact.part !== '');
    }
    if (a.item.group !== b.item.group || (a.part !== '' && b.part !== '' && a.part !== b.part)) return false;
    // Two figures for one place and year are two witnesses, or their scopes say how they differ.
    const [one, two] = [a.j as JudgedFact, b.j as JudgedFact];
    return !(one.series === two.series && one.place === two.place && oneYear(a.item) && oneYear(b.item));
  };

  const linked = (a: Count, b: Count) => (a.j.overlap !== undefined && a.j.overlap === b.j.overlap) || isWithin(a.j, b.j) || isWithin(b.j, a.j);
  const called = ({ item, j }: Count, name: string) => item.id === name || j.overlap === name;
  const known = (a: Count, b: Count) => apart.some(({ items: [one, two] }) => (called(a, one) && called(b, two)) || (called(a, two) && called(b, one)));
  return counts.flatMap((a, at) => counts.slice(at + 1).filter((b) => maybeSame(a, b) && !linked(a, b) && !known(a, b))
    .map((b) => `${a.item.id} and ${b.item.id} may count the same ${a.good.replaceAll('_', ' ')}: name the larger, and put the other within it`));
}

const OVERLAP_FIELDS = { needed: ['overlap', 'draw', 'others', 'why'], may: [] };

/** Faults in curation/overlaps.json, which must list every copy and every part beside the item that is drawn. */
export function overlapFaults(rows: Overlap[], sorted: Sorted[], waiting: Dossier[]): string[] {
  const judged = new Map([...factsOf(sorted), ...flowsOf(sorted)].map(({ item, j }) => [item.id, j as JudgedFact | JudgedFlow]));
  const known = new Set([...judged.keys(), ...waiting.flatMap((d) => [...d.observations, ...d.flows]).map((item) => item.id)]);
  const faults = rows.flatMap((row, at) => {
    const { overlap, draw, others, why } = row;
    const shape = fieldFaults(row, OVERLAP_FIELDS);
    if (shape.length > 0) return shape.map((fault) => `row "${overlap}": ${fault}`);
    const found = [draw, ...others].filter((id) => !known.has(id)).map((id) => `"${id}" is no observation or flow`);
    if (others.length === 0) found.push('it leaves nothing out');
    if (others.includes(draw)) found.push(`${draw} is both drawn and left out`);
    if (new Set(others).size < others.length) found.push('it names an item twice');
    if (rows.findIndex((other) => other.draw === draw) !== at) found.push(`${draw} is drawn in two rows: join them`);
    const j = judged.get(draw);
    if (j?.rule === 'never') found.push(`${draw} is sorted never, so it cannot be drawn`);
    else if (j && j.overlap !== overlap) found.push(`${draw} is sorted under "${j.overlap}"`);
    return [...found, ...sentenceFaults('why', why)].map((fault) => `row "${overlap}": ${fault}`);
  });

  /** True when a row of this name leaves out the second item beside the first, or beside a copy of the first. */
  const listed = (name: string | undefined, whole: string, part: string) =>
    rows.some(({ overlap, draw, others }) => overlap === name && others.includes(part) && [draw, ...others].includes(whole));
  const facts = shown(factsOf(sorted));
  const flows = shown(flowsOf(sorted));
  // A count is one whatever its year, but two flows with one name are one trade in different years, and clash only where they meet.
  const both = [...facts.map((fact) => ({ ...fact, count: true })), ...flows.map((flow) => ({ ...flow, count: false }))];
  for (const { item, j } of facts) {
    if (j.draw && !rows.some((row) => row.draw === item.id)) faults.push(`${item.id} is marked draw, but no row draws it`);
  }
  for (const { overlap, others } of rows) {
    for (const { item, j } of both.filter((one) => others.includes(one.item.id) && one.j.overlap !== overlap)) {
      if (!listOf(j.within).some((name) => means(name, overlap))) faults.push(`${item.id} is left out by the row "${overlap}", so within must name it`);
    }
  }
  both.forEach((a, at) => {
    if (a.j.within !== undefined && !rows.some((row) => row.others.includes(a.item.id))) faults.push(`${a.item.id} is within "${listOf(a.j.within).join('" and "')}", but no row leaves it out`);
    both.forEach((b, i) => {
      const copies = i > at && a.j.overlap !== undefined && a.j.overlap === b.j.overlap && (a.count || meet(a.item, b.item));
      const part = isWithin(a.j, b.j) && (near(a.item, b.item) || meetCarried(a, b));
      const missing = (copies && !listed(b.j.overlap, a.item.id, b.item.id) && !listed(b.j.overlap, b.item.id, a.item.id)) || (part && !listed(b.j.overlap, b.item.id, a.item.id));
      if (missing) faults.push(`${a.item.id} and ${b.item.id} count the same, but no row holds both`);
    });
  });
  return faults;
}

const BREAK_FIELDS = { needed: ['places', 'year', 'what', 'source'], may: ['groups', 'items'] };

/** What a row of breaks.json may point at: every figure and flow, the groups they count, the places, and every id that can be a source. */
export interface BreakKeys {
  items: Set<string>;
  groups: Set<string>;
  places: Set<string>;
  sources: Set<string>;
}

/** Faults in curation/breaks.json. Whether a row changes the map is for a test to say, because only the compiler knows. */
export function breakFaults(rows: Break[], known: BreakKeys): string[] {
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    const shape = fieldFaults(row, BREAK_FIELDS);
    const name = `break of ${String(row.year)} in ${String(row.places)}`;
    if (shape.length > 0) return shape.map((fault) => `${name}: ${fault}`);
    const { places, year, groups, items, what, source } = row;
    const key = JSON.stringify([places, year, groups, items]);
    const found = [
      ...(places.length === 0 ? ['it names no place'] : []),
      ...places.filter((place) => !known.places.has(place)).map((place) => `"${place}" is no place in places.json`),
      ...(Number.isInteger(year) && year > 1492 && year <= 1804 ? [] : ['the year must be from 1493 to 1804']),
      ...(groups?.length === 0 || items?.length === 0 ? ['an empty list: leave the field out'] : []),
      ...(groups && items ? ['give groups or items, not both'] : []),
      ...(groups ?? []).filter((group) => !known.groups.has(group)).map((group) => `no figure counts the group "${group}"`),
      ...(items ?? []).filter((id) => !known.items.has(id)).map((id) => `"${id}" is no observation or flow`),
      ...(known.sources.has(source) ? [] : [`its source "${source}" does not exist`]),
      ...(seen.has(key) ? ['the same break stands twice'] : []),
      ...sentenceFaults('what', what),
    ];
    seen.add(key);
    return found.map((fault) => `${name}: ${fault}`);
  });
}

function fieldFaults(judged: object, fields: { needed: string[]; may: string[] }): string[] {
  const has = Object.entries(judged).filter(([, value]) => value !== undefined).map(([name]) => name);
  return [
    ...fields.needed.filter((name) => !has.includes(name)).map((name) => `${name} is missing`),
    ...has.filter((name) => !fields.needed.includes(name) && !fields.may.includes(name)).map((name) => `unknown field "${name}"`),
  ];
}

function listFaults(fields: Record<string, [value: string, list: string[]]>): string[] {
  return Object.entries(fields).filter(([, [value, list]]) => !list.includes(value))
    .map(([name, [value]]) => `${name} "${value}" is not on the list`);
}

function whyFaults(item: Item, j: { rule: Rule; why: string; text?: string }, rules: Rules): string[] {
  const faults: string[] = [];
  if (j.rule === 'ok') {
    if (j.why !== '') faults.push('why must be empty when the rule is ok');
    if (CAUTION.test(`${item.note ?? ''} ${item.text ?? ''}`)) faults.push('its own note says "do not chart": the rule cannot be ok');
    if (item.verification !== 'read_in_source') faults.push('not read in the source: the rule cannot be ok');
  } else if (j.why === '' && rules.rules.includes(j.rule)) {
    faults.push(`rule ${j.rule} needs a why`);
  }
  if (j.why !== '') faults.push(...sentenceFaults('why', j.why));
  if (j.text !== undefined && j.text !== '') faults.push(...sentenceFaults('text', j.text));
  const ruling = rules.binding[item.id];
  if (ruling?.rule === 'never' && j.rule !== 'never') faults.push(`by ${ruling.by}, the rule must be never`);
  if (ruling?.rule === 'own_page' && j.rule === 'never') faults.push(`by ${ruling.by}, it stays on its own page: the rule must be ok or warn, not never`);
  if (ruling?.rule === 'warn' && j.rule === 'ok') faults.push(`by ${ruling.by}, the rule must be warn or never`);
  return faults;
}

/** A `why` is one plain sentence and a `text` may be several. Neither sends a reader to an item id. */
function sentenceFaults(name: 'why' | 'text' | 'what', words: string): string[] {
  const faults: string[] = [];
  if (!SENTENCE.test(words) || words.length > 240) faults.push(`${name} "${words}" must be plain sentences, up to 240 characters`);
  else if (name !== 'text' && NEXT_SENTENCE.test(words)) faults.push(`${name} "${words}" must be one sentence`);
  if (ITEM_ID.test(words)) faults.push(`"${words}" names an item id, which means nothing to a reader`);
  return faults;
}

function modelFaults(item: Item, j: { kind: Kind; model?: string | null }, dossier: Dossier, rules: Rules): string[] {
  if (fromSlaveVoyages(item, dossier, rules)) {
    const right = j.kind === 'modelled' && j.model === 'SlaveVoyages';
    return right ? [] : ['a SlaveVoyages figure is always modelled, with model "SlaveVoyages"'];
  }
  if (j.kind !== 'modelled') return j.model ? [`model must be null for a ${j.kind} figure`] : [];
  if (!j.model) return ['model must be named for a modelled figure'];
  return rules.models[j.model] === undefined ? [`model "${j.model}" is not on the list`] : [];
}

/** True when the figure uses the SlaveVoyages estimates, or rests on its database alone. */
function fromSlaveVoyages(item: Item, dossier: Dossier, rules: Rules): boolean {
  const { ref, site, not } = rules.slavevoyages;
  const sources = item.source_ids.map((id) => dossier.sources.find((s) => s.id === id));
  if (sources.some((s) => s?.ref === ref)) return true;
  return sources.length > 0 && sources.every((s) => s?.url !== undefined && s.url.includes(site) && !s.url.includes(not));
}

function isRoute(name: string, rules: Rules, good = Object.keys(rules.goods).find((g) => name.startsWith(`${g}-`))): boolean {
  if (good === undefined || !name.startsWith(`${good}-`)) return false;
  const [from, to, detail = 'none', ...more] = name.slice(good.length + 1).split('-');
  return rules.places.has(from ?? '') && rules.places.has(to ?? '') && /^[a-z0-9_]+$/.test(detail) && more.length === 0;
}

/** `population-antigua-1774-european`: a series, a place, a year and, where it needs one, a word for a group or part. */
function isCount(name: string, rules: Rules): boolean {
  const [series = '', place = '', year = '', detail = 'none', ...more] = name.split('-');
  return seriesOf(series, rules) !== null && rules.places.has(place) && /^1[4-8]\d\d$/.test(year) && /^[a-z0-9_]+$/.test(detail) && more.length === 0;
}

/** `captives_shipped_on-west_indies`: a count's name without its year. */
function isRow(name: string, rules: Rules): boolean {
  const [series = '', place = '', ...more] = name.split('-');
  return seriesOf(series, rules) !== null && rules.places.has(place) && more.length === 0;
}

/** A weight is given wherever, and only where, the unit has a stated one, and it follows from the figure. */
function tonnesFaults(item: Item, j: JudgedFlow, kg: [number, number] | null, unit: string): string[] {
  const low = item.low ?? item.value ?? null;
  const high = item.high ?? item.value ?? null;
  if (kg === null || low === null || high === null) {
    return j.tonnes === undefined ? [] : [`"${unit}" has no stated weight, or the figure no amount: leave tonnes out`];
  }
  const due: [number, number] = [(low * kg[0]) / 1000, (high * kg[1]) / 1000];
  const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) <= Math.max(0.05, b * 0.01);
  if (j.tonnes?.length === 2 && near(j.tonnes[0], due[0]) && near(j.tonnes[1], due[1]) && j.tonnes[0] <= j.tonnes[1]) return [];
  return [`tonnes should be [${due.map((t) => Number(t.toPrecision(4))).join(', ')}]`];
}

/** Ids written more than once as keys. Parsing keeps only the last, so the raw text is searched. */
export function repeatedIds(text: string): string[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const [, id] of text.matchAll(/"([^"\s]+\/(?:obs|flw)\/\d+)"\s*:/g)) {
    if (id === undefined) continue;
    if (seen.has(id)) twice.add(id);
    seen.add(id);
  }
  return [...twice];
}
