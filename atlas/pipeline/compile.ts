// `npm run data`: turns the dossiers and the curated tables into the files the atlas loads (src/model/data.ts describes them).
// It works out no history of its own. It leaves out what the rulebook leaves out, says where each thing came from, and decides once,
// here, what the map may show in which year, so that nothing is counted twice.
import { mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import type {
  AtlasEvent, CountedWith, Coverage, CrossingPeriod, Crossings, FlowsFile, FullCite, Holding, HoldingsFile, Line, MapFact, MapFlow,
  PageData, PageFact, PageFlow, PageTie, PlaceFile, PlaceRow, Source, Span, TradeFile,
} from '../src/model/data.ts';
import { segments } from '../src/model/rules.ts';
import type { Cite, Fact } from '../src/model/types.ts';
import { load } from './load.ts';
import type { CuratedPlace, Entry, FullDossier, Happening, Inputs, Movement, Observation, PrintedTable, Relation, Transfer, VoyagePeriod } from './load.ts';
import { unitOf } from './validate.ts';
import type { JudgedFact, JudgedFlow, Rules } from './validate.ts';

/** The years of the slider. */
const FIRST = 1492;
const LAST = 1804;
/** History rule: how far from its own year a record may still stand in for a year without one. */
const REACH = 12;

// ---- Choices made here, because no curated table holds them yet ------------------------------------------------------------------------

/**
 * Where the names in an event's words do not give its places. `drop`: a namesake, a comparison, or someone's later life. `add`: where
 * it happened or whom it touched, though the words name a town, a river or a leader that places.json does not have.
 */
const EVENT_PLACES: Record<string, { drop?: string[]; add?: string[] }> = {
  'bermuda_bahamas/evt/001': { add: ['bahamas'] },
  'bermuda_bahamas/evt/004': { drop: ['west_indies'], add: ['bermuda'] },
  'bermuda_bahamas/evt/005': { drop: ['grenada', 'st_georges_grenada'], add: ['st_george_bermuda'] },
  'bermuda_bahamas/evt/014': { add: ['bahamas'] },
  'ceded_islands/evt/006': { add: ['st_vincent'] },
  'ceded_islands/evt/013': { add: ['st_vincent'] },
  'cuba/evt/013': { drop: ['spanish_america'] },
  'danish_west_indies/evt/007': { add: ['st_john'] },
  'danish_west_indies/evt/012': { drop: ['new_york'] },
  'dutch_antilles/evt/007': { add: ['curacao'] },
  'dutch_antilles/evt/008': { drop: ['albany', 'new_york'] },
  'dutch_antilles/evt/013': { add: ['curacao'] },
  'flow_slave_trade/evt/003': { add: ['spanish_america'] },
  'flow_slave_trade/evt/005': { add: ['spanish_america'] },
  'flow_slave_trade/evt/006': { add: ['spanish_america'] },
  'flow_sugar/evt/006': { add: ['british_north_america'] },
  'flow_sugar/evt/007': { add: ['british_north_america'] },
  'guianas/evt/001': { add: ['guianas'] },
  'guianas/evt/002': { drop: ['brazil'] },
  'guianas/evt/007': { drop: ['canada_new_france'] },
  'jamaica/evt/005': { add: ['panama_cartagena', 'panama_city'] },
  'jamaica/evt/009': { drop: ['maroons'], add: ['trelawny_town'] },
  'jamaica/evt/010': { drop: ['british_west_indies'] },
  'leeward_islands/evt/015': { drop: ['guadeloupe'] },
  'maroons/evt/002': { add: ['panama_cartagena', 'panama_maroons'] },
  'maroons/evt/007': { add: ['palmares'] },
  'maroons/evt/009': { add: ['moore_town'] },
  'maroons/evt/010': { add: ['jamaica'] },
  'maroons/evt/011': { add: ['suriname'] },
  'maroons/evt/012': { add: ['suriname'] },
  'maroons/evt/013': { add: ['suriname'] },
  'maroons/evt/014': { add: ['bahoruco'] },
  'maroons/evt/015': { add: ['trelawny_town'] },
  'martinique_guadeloupe/evt/007': { drop: ['kalinago'] },
  'puerto_rico_trinidad/evt/002': { add: ['puerto_rico'] },
  'puerto_rico_trinidad/evt/005': { add: ['puerto_rico'] },
  'puerto_rico_trinidad/evt/013': { drop: ['spanish_america'] },
  'santo_domingo/evt/002': { add: ['taino'] },
  'taino_kalinago/evt/001': { add: ['santo_domingo'] },
  'taino_kalinago/evt/002': { add: ['santo_domingo', 'taino'] },
  'taino_kalinago/evt/003': { add: ['santo_domingo'] },
  'taino_kalinago/evt/004': { add: ['taino'] },
  'taino_kalinago/evt/009': { add: ['kalinago'] },
  'taino_kalinago/evt/011': { add: ['taino'] },
  'taino_kalinago/evt/014': { add: ['st_vincent'] },
};

/** Areas of areas/caribbean.geojson that are no place of their own, and the place whose page tells who held them. */
const AREA_PAGES: Record<string, string> = {
  caicos: 'turks_islands',
  cayman_islands: 'jamaica',
  martinique_capesterre: 'martinique',
  st_barthelemy: 'martinique_guadeloupe',
  st_martin_dutch: 'st_martin',
  st_martin_french: 'st_martin',
  st_vincent_windward: 'st_vincent',
};

/** The destinations of the SlaveVoyages table: our places for each, and the name to print where the table's own would mislead. */
const DESTINATIONS: Record<string, { places: string[]; name?: string }> = {
  Africa: { places: ['african_origins'], name: 'Landed again in Africa' },
  Amazonia: { places: ['maranhao_para'] },
  Antigua: { places: ['antigua'] },
  Bahia: { places: ['bahia'] },
  Barbados: { places: ['barbados'] },
  'Brazil unspecified': { places: ['brazil'], name: 'Brazil, port not known' },
  'British Guiana': { places: ['berbice', 'demerara', 'essequibo'], name: 'Berbice, Demerara and Essequibo' },
  'Carolinas / Georgia': { places: ['carolinas_georgia'] },
  Chesapeake: { places: ['chesapeake'] },
  Cuba: { places: ['cuba'] },
  'Danish West Indies': { places: ['danish_west_indies'] },
  Dominica: { places: ['dominica'] },
  'Dutch Caribbean': { places: ['dutch_antilles'] },
  'Dutch Guianas': { places: ['dutch_guianas'] },
  Europe: { places: ['europe'] },
  'French Caribbean unspecified': { places: ['french_caribbean'], name: 'French Caribbean, island not known' },
  'French Guiana': { places: ['cayenne'] },
  Grenada: { places: ['grenada'] },
  Guadeloupe: { places: ['guadeloupe'] },
  'Gulf states': { places: ['louisiana_illinois', 'florida'] },
  Jamaica: { places: ['jamaica'] },
  Martinique: { places: ['martinique'] },
  'Montserrat / Nevis': { places: ['montserrat', 'nevis'], name: 'Montserrat and Nevis together' },
  'Northern U.S.': { places: ['british_north_america'], name: 'Northern colonies of North America' },
  'Other British Caribbean': { places: ['british_west_indies'], name: 'Other British islands' },
  'Other Spanish Americas': { places: ['spanish_america'], name: 'Other parts of Spanish America' },
  Pernambuco: { places: ['pernambuco'] },
  'Puerto Rico': { places: ['puerto_rico'] },
  'Rio de la Plata': { places: ['rio_de_la_plata'] },
  'Saint-Domingue': { places: ['saint_domingue'] },
  'South-east Brazil': { places: ['rio_sao_paulo_south'] },
  'Spanish Circum-Caribbean': { places: ['spanish_america'], name: 'Spanish mainland around the Caribbean' },
  'St. Kitts': { places: ['st_kitts'] },
  'St. Vincent': { places: ['st_vincent'] },
  'Trinidad / Tobago': { places: ['trinidad', 'tobago'], name: 'Trinidad and Tobago together' },
  'U.S.A. unspecified': { places: ['united_states'], name: 'United States, port not known' },
};

/** What the notes beside the tables say of one column in some periods. */
function destinationIn(column: string, [from]: Span): { places: string[]; name?: string } {
  if (column === 'Gulf states' && from === 1751) return { places: ['florida'] };
  if (column === 'Gulf states' && from === 1776) return { places: ['louisiana_illinois', 'florida'], name: 'Louisiana, lower Mississippi and Florida together' };
  if (column === 'Gulf states' && from === 1801) return { places: ['louisiana_illinois', 'florida'], name: 'Louisiana and Florida together' };
  if (column === 'Northern U.S.' && from >= 1776) return { places: ['united_states'], name: 'Northern United States' };
  const known = DESTINATIONS[column];
  if (!known) throw new Error(`SlaveVoyages has a destination this script does not know: "${column}". Add it to DESTINATIONS.`);
  return known;
}

const AFRICAN_REGIONS: Record<string, string> = {
  'Bight of Benin': 'bight_of_benin',
  'Bight of Biafra': 'bight_of_biafra',
  'Gold Coast': 'gold_coast',
  'Senegambia and off-shore Atlantic': 'senegambia',
  'Sierra Leone': 'sierra_leone',
  'South-east Africa and Indian ocean islands': 'southeast_africa',
  'West Central Africa and St. Helena': 'west_central_africa',
  'Windward Coast': 'windward_coast',
};

// ---- Small tools ---------------------------------------------------------------------------------------------------------------------

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byId = (a: { id: string }, b: { id: string }): number => byText(a.id, b.id);
const unique = <T>(items: T[]): T[] => [...new Set(items)];
const sum = (numbers: number[]): number => numbers.reduce((a, b) => a + b, 0);

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(what);
  return value;
}

/** Leaves out keys without a value, so that the files say nothing where there is nothing to say. */
function tidy<T extends object>(item: T): T {
  return Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined)) as T;
}

/** How far a year lies outside a span. 0 inside it. */
const gapTo = ([from, to]: Span, year: number): number => (year < from ? from - year : year > to ? year - to : 0);

// ---- Words for readers -----------------------------------------------------------------------------------------------------------------

const ITEM_ID = String.raw`(?:[a-z_]+/)?(?:obs|flw|evt|rel|eco|life|quo|moc)/\d{3}`;
const IN_BRACKETS = new RegExp(String.raw`\s*\([^()]*${ITEM_ID}[^()]*\)`, 'g');
const SEE_ITEM = new RegExp(String.raw`[;:,]\s*see (?:also )?${ITEM_ID}(?: and ${ITEM_ID})*`, 'g');
const HAS_ITEM = new RegExp(String.raw`${ITEM_ID}|\btables\.\w|"tables"`);

/** Notes were written for the people who built the atlas. This takes out what points at our own item numbers, and names our files in words. */
function forReaders(words: string, names: Map<string, string>): string {
  const plain = words.replace(IN_BRACKETS, '').replace(SEE_ITEM, '')
    .split(/(?<=[.?!]['’”"]?)(?<!\b(?:St|Mr|Mrs|Dr|Capt|vol|no|p|pp|c)\.)\s+/)
    .filter((sentence) => !HAS_ITEM.test(sentence)).join(' ');
  return plain.replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (id) => names.get(id) ?? id).trim();
}

/** Words with which a note says that a figure does not count someone. */
const LEFT_OUT = /\b(without|except|excluding|leaves? out|left out|missing|not (included|counted|in)|no line|merges|separate(ly)?)\b/i;

/** Words in a scope that take in the small islands under a larger one, without naming them. */
const WITH_ALL = /\b(whole colony|dependent islands|Grenadines)\b/;

// ---- Places ------------------------------------------------------------------------------------------------------------------------------

/** What lies in what: from `part_of` in places.json and the wider regions in rules.json. */
class Atlas {
  readonly rows: CuratedPlace[];
  readonly byId: Map<string, CuratedPlace>;
  private readonly above = new Map<string, Set<string>>();
  private readonly words: { word: string; pattern: RegExp; places: CuratedPlace[] }[];

  constructor(rows: CuratedPlace[], rules: Rules) {
    this.rows = [...rows].sort(byId);
    this.byId = new Map(this.rows.map((place) => [place.id, place]));
    const direct = new Map(this.rows.map((place) => [place.id, place.part_of ? [place.part_of] : []]));
    for (const [region, held] of Object.entries(rules.double_counts.holds)) for (const id of held) direct.get(id)?.push(region);
    const climb = (id: string, seen: Set<string>): Set<string> => {
      for (const up of direct.get(id) ?? []) if (!seen.has(up)) climb(up, seen.add(up));
      return seen;
    };
    for (const id of this.byId.keys()) this.above.set(id, climb(id, new Set()));
    const words = this.rows
      .flatMap((place) => [place.name.replace(/ \(.*\)$/, ''), ...(place.also ?? [])].map((word) => ({ word: plainWords(word), place })))
      .filter(({ word }) => word.length > 3);
    this.words = [...groupBy(words, ({ word }) => word)]
      .map(([word, all]) => ({ word, pattern: new RegExp(`(?<![\\p{L}-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}-])`, 'gu'), places: all.map(({ place }) => place) }))
      .sort((a, b) => b.word.length - a.word.length || byText(a.word, b.word));
  }

  get(id: string): CuratedPlace {
    return must(this.byId.get(id), `"${id}" is not in curation/places.json.`);
  }

  regionsOf(id: string): Set<string> {
    return this.above.get(id) ?? new Set();
  }

  /** True for one place and itself, or a region that holds it. */
  meets(a: string, b: string): boolean {
    return a === b || this.regionsOf(a).has(b) || this.regionsOf(b).has(a);
  }

  /** The places a text names, longest name first, so that `St John's, Antigua` is not taken for St John. */
  named(text: string, home?: string): string[] {
    let left = plainWords(text);
    const found: string[] = [];
    for (const { word, pattern, places } of this.words) {
      if (!left.includes(word)) continue;
      const without = left.replace(pattern, ' ~ ');
      if (without === left) continue;
      left = without;
      const place = places.find(({ dossier }) => dossier === home) ?? places[0];
      if (place) found.push(place.id);
    }
    return unique(found).sort();
  }
}

/** One spelling of apostrophes and of `St`, so that names in the texts match those in places.json. */
const plainWords = (text: string): string => text.replace(/[’ʼ]/g, "'").replace(/\bSt\. /g, 'St ').replace(/\s+/g, ' ');

// ---- Sorted figures ------------------------------------------------------------------------------------------------------------------------

/** A figure or flow the atlas may show, with what the rulebook says about it. */
interface Kept<T> {
  dossier: FullDossier;
  item: T;
  shown: T extends Observation ? PageFact : PageFlow;
  within: string[];
  overlap?: string;
  years: Span;
}
type KeptFact = Kept<Observation> & { judged: JudgedFact };
type KeptFlow = Kept<Movement> & { judged: JudgedFlow };

/** `captives_shipped_on-west_indies` in `within`, without a year, means every figure so named (curation/RULES.md). */
const means = (name: string, overlap: string | undefined): boolean =>
  overlap !== undefined && (name === overlap || (name.split('-').length === 2 && overlap.startsWith(`${name}-`) && overlap.split('-').length === 3));
const holds = (whole: { overlap?: string }, part: { within: string[] }): boolean => part.within.some((name) => means(name, whole.overlap));

function seriesOf(name: string, rules: Rules): { show: PageFact['show']; join_years?: number; product?: string; act?: string } {
  const listed = rules.series[name];
  if (listed) return listed;
  const cut = name.lastIndexOf('_');
  const act = must(rules.acts[name.slice(cut + 1)], `"${name}" is no series in curation/rules.json.`);
  return { ...act, product: name.slice(0, cut), act: name.slice(cut + 1) };
}

/** The series of people that the map shows. Each is a different way of counting, so no two are ever one number. */
const PEOPLE_ON_MAP = ['population', 'fighting_men', 'tributaries', 'households'];
/** Where goods are when each kind of figure counts them. A flow says the same with its leg. */
const STEPS: Record<string, 'first' | 'in' | 'resale'> = { made: 'first', exported: 'first', imported: 'in', reexported: 'resale' };
/** The goods of flows that a figure's product may be part of, where the names differ. */
const GOODS_OF: Record<string, string[]> = { rum: ['molasses_rum'], molasses: ['molasses_rum'], silver_and_gold: ['silver', 'gold'], beaver: ['furs'], livestock: ['livestock'], horses: ['livestock'] };

/** Something the map may show: a figure at a place, or a flow. */
interface Mark {
  id: string;
  kept: { fact?: PageFact; flow?: PageFlow };
  years: Span;
  /** One voyage or raid is not the state of a trade, so it never stands in for another year. */
  once: boolean;
  /** Marks with one slot answer the same question, so only one of them is shown. */
  slot: string;
  /** Lower comes first, among marks of one slot that are equally near in time. */
  order: number[];
  at: string[];
  goods: string[];
  step?: string;
  wide: boolean;
  overlap?: string;
  within: string[];
}

function compare(a: number[], b: number[]): number {
  for (const [i, n] of a.entries()) if (n !== (b[i] ?? 0)) return n - (b[i] ?? 0);
  return 0;
}

/** Years in order, as spans without gaps. */
function spans(years: number[]): Span[] {
  const found: Span[] = [];
  for (const year of years) {
    const last = found.at(-1);
    if (last && last[1] === year - 1) last[1] = year;
    else found.push([year, year]);
  }
  return found;
}

/** Reads a SlaveVoyages table: people by African region and destination. The printed totals are used as they stand. */
function readTable({ rows }: PrintedTable): { columns: string[]; cells: Map<string, number[]> } {
  const [, header = [], ...body] = rows;
  const number = (cell: string): number => {
    if (!/^\d{1,3}(,\d{3})*$/.test(cell)) throw new Error(`"${cell}" in the SlaveVoyages table is no whole number.`);
    return Number(cell.replaceAll(',', ''));
  };
  return { columns: header.slice(1), cells: new Map(body.map(([region = '', ...cells]) => [region, cells.map(number)])) };
}

function crossingsIn({ years, embarked, disembarked }: VoyagePeriod, nameOf: (place: string) => string): CrossingPeriod {
  const [aboard, landed] = [readTable(embarked), readTable(disembarked)];
  if (aboard.columns.join() !== landed.columns.join()) throw new Error(`The two SlaveVoyages tables for ${years.join('-')} do not have the same columns.`);
  const totalOf = (table: typeof aboard, column: number): number => must(table.cells.get('Totals')?.at(column), 'The SlaveVoyages table has no totals.');
  const columns = landed.columns.flatMap((column, i) => (column === '' || totalOf(aboard, i) + totalOf(landed, i) === 0 ? [] : [{ column, i, id: column.toLowerCase().replace(/[^a-z]+/g, '_').replace(/_$/, '') }]));
  return {
    years,
    landed: totalOf(landed, -1),
    died: totalOf(aboard, -1) - totalOf(landed, -1),
    destinations: columns.map(({ column, i, id }) => {
      const [on, off] = [totalOf(aboard, i), totalOf(landed, i)];
      const { places, name } = destinationIn(column, years);
      return tidy({ id, name: name ?? places.map(nameOf).join(' and '), places, landed: off, died: off === 0 || off > on ? undefined : on - off });
    }),
    // One cell of the table cannot tell how many died: some show more people landed than put aboard.
    routes: [...landed.cells].filter(([region]) => region !== 'Totals').flatMap(([region, cells]) => columns.flatMap(({ i, id }) => {
      const people = must(cells[i], 'A row of the SlaveVoyages table is too short.');
      return people === 0 ? [] : [{ from: must(AFRICAN_REGIONS[region], `SlaveVoyages has a region of Africa this script does not know: "${region}".`), to: id, landed: people }];
    })),
  };
}

/** A range stays a range, and a missing number stays missing. */
const amount = ({ value, low, high }: { value?: number | null; low?: number | null; high?: number | null }): Pick<Fact, 'value' | 'low' | 'high'> =>
  tidy({ value: value ?? null, low: low ?? undefined, high: high ?? undefined });

class Compiler {
  readonly inputs: Inputs;
  readonly rules: Rules;
  readonly atlas: Atlas;
  readonly built: FullDossier[];
  readonly names: Map<string, string>;
  readonly sources = new Map<string, Source>();
  readonly facts: KeptFact[] = [];
  readonly flows: KeptFlow[] = [];

  constructor(inputs: Inputs) {
    this.inputs = inputs;
    this.rules = inputs.rules;
    this.atlas = new Atlas(inputs.places, inputs.rules);
    this.built = [...inputs.sorted.keys()].sort().map((id) => must(inputs.dossiers.get(id), `No dossier ${id}.`));
    this.names = new Map([...inputs.dossiers.values()].map((dossier) => [dossier.id, dossier.name]));
    for (const place of this.atlas.rows) if (!this.names.has(place.id)) this.names.set(place.id, place.name);
    for (const dossier of this.built) {
      const file = must(inputs.sorted.get(dossier.id), `No curation/facts/${dossier.id}.json.`);
      for (const item of dossier.observations) {
        const judged = must(file.facts[item.id], `${item.id} is not sorted in curation/facts.`);
        if (judged.rule !== 'never') this.facts.push(this.fact(dossier, item, judged));
      }
      for (const item of dossier.flows) {
        const judged = must(file.flows[item.id], `${item.id} is not sorted in curation/facts.`);
        if (judged.rule !== 'never') this.flows.push(this.flow(dossier, item, judged));
      }
    }
    this.facts.sort((a, b) => byId(a.item, b.item));
    this.flows.sort((a, b) => byId(a.item, b.item));
  }

  // ---- What stands behind an item

  /** Notes that a source is in use, and gives its id in the output. */
  private know(dossier: FullDossier, id: string, item: Entry): string {
    const key = `${dossier.id}/${id}`;
    const { citation, type, ref, url } = must(dossier.sources.find((source) => source.id === id), `${item.id} rests on a source that ${dossier.id} does not list: ${id}.`);
    // Some citations also say where our own copy of a table lies, which is no help to a reader.
    this.sources.set(key, tidy({ id: key, citation: citation.replace(/;[^;()]*research\/data\/[^;()]*/g, ''), type, ref: ref?.startsWith('local:') ? undefined : ref, url }));
    return key;
  }

  cite(dossier: FullDossier, item: Entry, text: string, note?: string): FullCite {
    for (const id of item.source_ids) {
      this.know(dossier, id, item);
    }
    const said = note === undefined ? '' : forReaders(note, this.names);
    const recalled = item.recalled_part === undefined ? '' : forReaders(item.recalled_part, this.names);
    const more: FullCite['more'] = [
      ...[item.evidence_2, item.evidence_3].flatMap((evidence) => (evidence ? [{ evidence }] : [])),
      ...(item.more_evidence ?? []).flatMap(({ source_id, evidence }) => (evidence ? [tidy({ sourceId: source_id && this.know(dossier, source_id, item), evidence })] : [])),
    ];
    return tidy({
      item: item.id,
      dossier: dossier.id,
      text: forReaders(text, this.names),
      evidence: item.evidence || undefined,
      recalledPart: recalled || undefined,
      note: said || undefined,
      sourceIds: item.source_ids.map((id) => `${dossier.id}/${id}`),
      verification: item.verification,
      // Some workings name the table in the dossier they were added up from. The sum itself stays.
      formula: item.formula?.replace(/,? (?:(?:sums )?(?:of|from|in) )?tables\.\w+/g, '') || undefined,
      more: more.length > 0 ? more : undefined,
    });
  }

  private fact(dossier: FullDossier, item: Observation, judged: JudgedFact): KeptFact {
    const series = seriesOf(judged.series, this.rules);
    const years: Span = [Math.min(item.from ?? item.year, item.year), Math.max(item.to ?? item.period_end ?? item.year, item.year)];
    const several = years[1] > years[0];
    // The sorter's sentence, which is there because the note will not do for readers. Then the note. A figure with neither gets its bare label, which claims nothing new.
    const written = judged.text ?? forReaders(item.note ?? '', this.names);
    const label = `${item.metric.slice(0, 1).toUpperCase()}${item.metric.slice(1).replaceAll('_', ' ')}: ${item.scope}, ${several ? years.join(' to ') : item.year}.`;
    const cite = this.cite(dossier, item, written || label);
    const shown: PageFact = tidy({
      id: item.id, place: this.atlas.get(judged.place).id, scope: judged.scope, group: item.group, basis: judged.basis, metric: judged.series,
      year: item.year, years: several ? years : undefined, ...amount(item), unit: unitOf(item, judged, this.rules), kind: judged.kind,
      model: judged.model ?? undefined, warn: judged.why || undefined, show: series.show, cite,
    });
    return { dossier, item, judged, shown, within: [judged.within ?? []].flat(), overlap: judged.overlap, years };
  }

  private flow(dossier: FullDossier, item: Movement, judged: JudgedFlow): KeptFlow {
    // The name says the route in our place ids, and is finer than the dossier's own where that names a whole region.
    const [, from = '', to = ''] = judged.overlap.split('-');
    const shown: PageFlow = tidy({
      id: item.id, good: judged.good, from: this.atlas.get(from).id, to: this.atlas.get(to).id, yearFrom: item.from, yearTo: item.to,
      per: judged.per, ...amount(item), unit: unitOf(item, judged, this.rules), tonnes: judged.tonnes, leg: judged.leg, legal: judged.legal,
      kind: judged.kind, model: judged.model ?? undefined, warn: judged.why || undefined, overlap: judged.overlap,
      cite: this.cite(dossier, item, judged.text ?? item.text, judged.text === undefined ? item.note : undefined),
    });
    return { dossier, item, judged, shown, within: [judged.within ?? []].flat(), overlap: judged.overlap, years: [item.from, item.to] };
  }

  // ---- The map

  /** Copies of one count are one record: the one the sorter marked is shown, and the others stand behind it as witnesses. */
  private merged(facts: KeptFact[]): { main: KeptFact; also: KeptFact[] }[] {
    return [...groupBy(facts, ({ item, overlap }) => overlap ?? item.id).values()].map((copies) => {
      const main = must(copies.find(({ judged }) => judged.draw) ?? copies[0], 'an empty group');
      return { main, also: copies.filter((copy) => copy !== main) };
    });
  }

  /** What the map can show: people alive in a place, goods it made or traded, and flows. The rest is for the pages. */
  private marks(): Mark[] {
    const facts = this.merged(this.facts).map(({ main }) => main);
    const figures = facts.flatMap((kept): Mark[] => {
      const { shown, judged, item, overlap, within, years } = kept;
      const { act, product } = seriesOf(judged.series, this.rules);
      const step = act === undefined ? undefined : STEPS[act];
      if (!PEOPLE_ON_MAP.includes(judged.series) && step === undefined) return [];
      if (this.isSumOfParts(kept, facts)) return [];
      return [{
        id: item.id, years, once: false, overlap, within, kept: { fact: shown },
        slot: JSON.stringify([shown.place, shown.metric, shown.group, shown.basis]),
        at: [shown.place], goods: product === undefined ? [] : GOODS_OF[product] ?? [product], step,
        wide: this.isWide(shown.place), order: [Number(shown.scope !== 'whole'), Number(shown.kind !== 'counted'), years[1] - years[0], shown.year],
      }];
    });
    const routes = this.flows.flatMap(({ shown, item, overlap, within, years }): Mark[] => {
      if (this.rules.binding[item.id]?.rule === 'own_page') return [];
      // People taken from Africa are drawn from the SlaveVoyages table alone, which gives the part of Africa too.
      if (shown.good === 'captives' && shown.leg === 'first' && this.fromAfrica(shown.from)) return [];
      return [{
        id: item.id, years, once: shown.per === 'once', overlap, within, kept: { flow: shown },
        slot: shown.overlap, at: [shown.from, shown.to], goods: [shown.good], step: shown.leg, wide: this.isWide(shown.from),
        // The same choice as `drawable` in src/model/flows.ts.
        order: [Number(shown.kind !== 'counted'), years[1] - years[0]],
      }];
    });
    return [...routes, ...figures];
  }

  fromAfrica(place: string): boolean {
    return place === 'african_origins' || this.atlas.regionsOf(place).has('african_origins');
  }

  /** A region that no dossier is about, such as the British West Indies: it is shown only where nothing in it has a record of its own. */
  private isWide(place: string): boolean {
    return this.atlas.get(place).dossier === null;
  }

  /** True for a figure that only adds up others of the same year, all of which the map can show in its stead. */
  private isSumOfParts({ item, shown, overlap }: KeptFact, facts: KeptFact[]): boolean {
    const inside = facts.filter((part) => part.item.id !== item.id && holds({ overlap }, part) && part.shown.year === shown.year
      && part.shown.metric === shown.metric && part.shown.group === shown.group && part.shown.place !== shown.place);
    // The Irish of Montserrat are within the people of Montserrat, so they are no further part of the whole.
    const parts = inside.filter((part) => !inside.some((other) => holds(other, part)));
    return parts.length > 1 && shown.value !== null && parts.every((part) => part.shown.value !== null) && sum(parts.map((part) => part.shown.value ?? 0)) === shown.value;
  }

  /** True when two marks may show the same people or goods, so that the map must choose. */
  private clash(a: Mark, b: Mark): boolean {
    const [one, other] = [a.kept.fact, b.kept.fact];
    if (one && other) {
      if (one.place === other.place && one.group !== other.group) return false;
      if (holds(a, b) || holds(b, a)) return true;
      if (one.group !== other.group || !this.atlas.meets(one.place, other.place)) return false;
      return one.metric === other.metric || (a.step === 'first' && b.step === 'first' && a.goods.some((good) => b.goods.includes(good)));
    }
    if (holds(a, b) || holds(b, a)) return true;
    if (!a.goods.some((good) => b.goods.includes(good))) return false;
    const [flow, second] = [a.kept.flow ?? b.kept.flow, a.kept.flow && b.kept.flow];
    if (flow && second) {
      // Two named parts of one trade, such as raw and white sugar, may stand side by side.
      const parts = flow.from === second.from && flow.to === second.to && [flow, second].every(({ overlap }) => overlap.split('-').length > 3);
      return flow.leg === second.leg && !parts && this.atlas.meets(flow.from, second.from) && this.atlas.meets(flow.to, second.to);
    }
    const fact = one ?? other;
    const step = one ? a.step : b.step;
    if (!flow || !fact) return false;
    return step === 'in' ? this.atlas.meets(flow.to, fact.place) : step === flow.leg && this.atlas.meets(flow.from, fact.place);
  }

  /** The years in which each mark is on the map. */
  drawnYears(): { mark: Mark; drawn: Span[] }[] {
    const marks = this.marks();
    const clashes = new Map(marks.map((mark) => [mark, new Set<Mark>()]));
    for (const [i, a] of marks.entries()) {
      for (const b of marks.slice(i + 1)) {
        if (a.slot === b.slot || !this.clash(a, b)) continue;
        clashes.get(a)?.add(b);
        clashes.get(b)?.add(a);
      }
    }
    const slots = [...groupBy(marks, ({ slot }) => slot).values()];
    // A broad place comes before the places in it, so that a group of islands is not cut down to the one island with a record.
    const depth = ({ at }: Mark): number => sum(at.map((place) => this.atlas.regionsOf(place).size));
    // A town must not push out the colony that its people are counted in.
    const isTown = ({ kept }: Mark): boolean => kept.fact !== undefined && this.atlas.get(kept.fact.place).kind === 'town';
    const years = new Map(marks.map((mark) => [mark, [] as number[]]));
    for (let year = FIRST; year <= LAST; year += 1) {
      const nearest = slots.flatMap((slot) => {
        const near = slot.filter((mark) => gapTo(mark.years, year) <= (mark.once ? 0 : REACH));
        // One district must not pass for the whole colony because its record is a few years nearer.
        const rank = (mark: Mark): number[] => [Number(mark.kept.fact?.scope.startsWith('only ') ?? false), gapTo(mark.years, year), ...mark.order];
        return near.sort((a, b) => compare(rank(a), rank(b)) || byId(a, b)).slice(0, 1);
      });
      const rank = (mark: Mark): number[] => [Number(!mark.kept.flow), Number(mark.wide), Number(isTown(mark)), gapTo(mark.years, year), depth(mark)];
      nearest.sort((a, b) => compare(rank(a), rank(b)) || byId(a, b));
      const chosen: Mark[] = [];
      for (const mark of nearest) {
        if (chosen.some((other) => clashes.get(mark)?.has(other))) continue;
        chosen.push(mark);
        years.get(mark)?.push(year);
      }
    }
    return marks.map((mark) => ({ mark, drawn: spans(years.get(mark) ?? []) })).filter(({ drawn }) => drawn.length > 0).sort((a, b) => byId(a.mark, b.mark));
  }

  crossings(): Crossings {
    const { voyages } = this.inputs;
    return {
      model: 'SlaveVoyages',
      warn: 'Worked out by the SlaveVoyages project from the records of voyages, with an allowance for those that are lost. Nobody counted these people one by one. The dead are those put aboard and not landed.',
      source: {
        id: 'slavevoyages/estimates',
        citation: `SlaveVoyages, Trans-Atlantic Slave Trade Estimates: people put aboard and people landed, by part of Africa, place of landing and period (read on ${voyages.retrieved}).`,
        type: 'dataset',
        url: voyages.source,
      },
      periods: [...voyages.periods].sort((a, b) => a.years[0] - b.years[0]).map((period) => crossingsIn(period, (id) => this.atlas.get(id).name)),
    };
  }

  // ---- Events

  /** Every place an event touched. `active` years play no part here: they are for a place's own marker. */
  placesOf(dossier: FullDossier, event: Happening): string[] {
    const home = event.from_dossier ?? dossier.id;
    const own = this.atlas.byId.get(home);
    const isRegion = this.atlas.rows.filter((place) => place.part_of === home && place.kind !== 'town').length > 1;
    const { drop = [], add = [] } = EVENT_PLACES[event.id] ?? {};
    const moved = this.inputs.transfers.filter(({ cites }) => cites.includes(event.id)).map(({ place }) => place);
    const named = [...this.atlas.named(`${event.title}. ${event.text}`, home), ...moved, ...add].filter((id) => !drop.includes(id));
    // A town brings its island with it.
    const towns = named.flatMap((id) => (this.atlas.get(id).kind === 'town' ? [this.atlas.get(id).part_of ?? id] : []));
    // England or Lisbon is where a thing was decided. It is the place of an event only if the event names no other.
    const isAway = (id: string): boolean => {
      const { kind, part_of } = this.atlas.get(id);
      return (kind === 'partner' || (part_of !== undefined && part_of !== null && this.atlas.get(part_of).kind === 'partner')) && !this.fromAfrica(id);
    };
    const all = unique([...named, ...towns, ...(own && !isRegion ? [own.id] : [])]);
    const here = all.filter((id) => !isAway(id));
    // An island stands for its region, which is the place only of what touched all of it.
    const closer = here.filter((id) => id !== own?.id || !isRegion || add.includes(id));
    const found = [closer, here, own ? [own.id] : [], all].find((ids) => ids.length > 0);
    return [...must(found, `${event.id} names no place of the atlas: say where it belongs in EVENT_PLACES.`)].sort();
  }

  /** The caution on a figure goes wherever a text repeats the figure. Round numbers are left alone: they turn up by chance. */
  cautions(dossier: FullDossier, text: string, [from, to]: Span): string | undefined {
    const repeated = [...this.facts, ...this.flows].filter((kept) => {
      const { value, warn } = kept.shown;
      return kept.dossier === dossier && warn !== undefined && value !== null && value > 999 && value % 100 !== 0
        && kept.years[0] - 3 <= to && from <= kept.years[1] + 3 && new RegExp(`(?<![\\d,])${value.toLocaleString('en-US')}(?![\\d,]*\\d)`).test(text);
    });
    return unique([...groupBy(repeated, ({ shown }) => String(shown.value)).values()].map(([first]) => first?.shown.warn)).join(' ') || undefined;
  }

  private event(dossier: FullDossier, item: Happening): AtlasEvent {
    return tidy({
      id: item.id, year: item.year, title: item.title, places: this.placesOf(dossier, item),
      warn: this.cautions(dossier, item.text, [item.year, item.year]), cite: this.cite(dossier, item, item.text, item.note),
    });
  }

  events(): { dossier: FullDossier; event: AtlasEvent }[] {
    return this.built.flatMap((dossier) => dossier.events.filter((item) => !this.isCopy(item)).map((item) => ({ dossier, event: this.event(dossier, item) })))
      .sort((a, b) => a.event.year - b.event.year || byId(a.event, b.event));
  }

  /** A dossier about a trade repeats some items of the places' own dossiers. Where both are compiled, the place's own is enough. */
  private isCopy(item: Entry): boolean {
    return item.from_dossier !== undefined && this.inputs.sorted.has(item.from_dossier);
  }

  // ---- Who held each area

  private readonly held = new Map<string, FullCite>();

  /**
   * Some rows rest on a passage whose own figure the rulebook rejects: it says where people lived, and its number is worthless. The row
   * then points at the source by name, and neither the item nor its number reaches the atlas.
   */
  private rejected(id: string): { dossier: FullDossier; item: Entry } | undefined {
    const dossier = this.built.find((one) => id.startsWith(`${one.id}/`));
    const file = dossier && this.inputs.sorted.get(dossier.id);
    const item = dossier && [...dossier.observations, ...dossier.flows].find((entry) => entry.id === id);
    return item && (file?.facts[id] ?? file?.flows[id])?.rule === 'never' ? { dossier, item } : undefined;
  }

  private holdingKey(id: string): string {
    const found = this.rejected(id);
    return found ? `${found.dossier.id}/source/${found.item.source_ids.join('+')}` : id;
  }

  /** What a row of the holdings rests on: a transfer from curation/transfers.json, or an item of any dossier. */
  private holdingCite(id: string): FullCite {
    const known = this.held.get(id);
    if (known) return known;
    const transfer = id.startsWith('transfer/') ? must(this.inputs.transfers.find((row) => `transfer/${row.id}` === id), `No transfer ${id}.`) : undefined;
    const rejected = this.rejected(id);
    const cite = transfer ? this.transferCite(transfer) : rejected ? this.placeCite(id, rejected) : this.itemCite(id);
    this.held.set(id, cite).set(this.holdingKey(id), cite);
    return cite;
  }

  private transferCite({ id, note, sources }: Transfer): FullCite {
    const keys = sources.map(({ citation, ref }) => {
      // One book may be cited with different pages or volumes, so the wording is part of what makes a source.
      const key = `transfers/${ref}`;
      const same = [...this.sources.values()].filter((source) => source.id === key || source.id.startsWith(`${key}#`));
      const source = same.find((other) => other.citation === citation) ?? { id: same.length === 0 ? key : `${key}#${same.length + 1}`, citation, ref };
      this.sources.set(source.id, source);
      return source.id;
    });
    const [first, ...more] = sources.map(({ evidence }, i) => ({ sourceId: keys[i], evidence }));
    return tidy({
      item: `transfer/${id}`, dossier: 'transfers', text: forReaders(note, this.names), evidence: first?.evidence, sourceIds: unique(keys),
      verification: sources.every(({ verification }) => verification === 'read_in_source') ? 'read_in_source' as const : 'search_snippet' as const,
      more: more.length > 0 ? more : undefined,
    });
  }

  private placeCite(id: string, { dossier, item }: { dossier: FullDossier; item: Entry }): FullCite {
    const { sourceIds, verification } = this.cite(dossier, item, '');
    return { item: this.holdingKey(id), dossier: dossier.id, text: 'Used only for the places it names. It also gives a number of people, which the atlas leaves out.', sourceIds, verification };
  }

  private itemCite(id: string): FullCite {
    const kept = [...this.facts, ...this.flows].find(({ item }) => item.id === id);
    if (kept) return kept.shown.cite;
    const dossier = must(this.inputs.dossiers.get(id.split('/')[0] ?? ''), `No dossier holds ${id}.`);
    const item = [...dossier.events, ...dossier.relations, ...dossier.mother_country, ...dossier.life, ...dossier.economy].find((entry) => entry.id === id);
    if (!item) throw new Error(`curation/holdings rests on ${id}, which is missing or not to be shown.`);
    return this.cite(dossier, item, item.text, item.note);
  }

  holdings(): HoldingsFile {
    const rows = [...this.inputs.holdings]
      .sort((a, b) => byText(a.area, b.area) || a.from - b.from || a.to - b.to || byText(a.holder, b.holder))
      .map((row): Holding => tidy({ ...row, note: forReaders(row.note, this.names) }));
    const ids = unique(rows.flatMap(({ cites }) => cites)).sort();
    const areas = unique(rows.map(({ area }) => area)).filter((area) => !this.atlas.byId.has(area));
    return {
      rows: rows.map((row) => ({ ...row, cites: row.cites.map((id) => this.holdingKey(id)) })),
      cites: Object.fromEntries(ids.map((id) => [this.holdingKey(id), light(this.holdingCite(id))])),
      pages: Object.fromEntries(areas.map((area) => [area, this.atlas.get(must(AREA_PAGES[area], `${area} is no place: name in AREA_PAGES the place whose page tells who held it.`)).id])),
    };
  }

  // ---- Pages

  /** Figures and flows in the order of time, each count once, with what it already holds and which lines may join it. */
  private figures(facts: KeptFact[], flows: KeptFlow[]): Pick<PageData, 'facts' | 'lines' | 'flows'> {
    const counts = this.merged(facts);
    // Two witnesses to one trade in the same years are one flow. Others with that name cover other years.
    const trades = [...groupBy(flows, ({ overlap, years }) => `${overlap} ${years.join('-')}`).values()].map((copies) => {
      const [main, ...also] = [...copies].sort((a, b) => Number(b.shown.kind === 'counted') - Number(a.shown.kind === 'counted') || byId(a.item, b.item));
      return { main: must(main, 'an empty group'), also };
    });
    const all = [...counts, ...trades].map(({ main }) => main);
    const heldBy = (whole: KeptFact | KeptFlow): string[] | undefined => {
      const ids = all.filter((part) => part !== whole && holds(whole, part)).map(({ item }) => item.id).sort();
      return ids.length > 0 ? ids : undefined;
    };
    return {
      facts: counts.map(({ main, also }) => tidy({ ...main.shown, holds: heldBy(main), also: also.length > 0 ? also.map(({ shown }) => shown) : undefined }))
        .sort((a, b) => byText(a.metric, b.metric) || byText(a.group, b.group) || a.year - b.year || byId(a, b)),
      lines: this.lines(counts.map(({ main }) => main)),
      flows: trades.map(({ main, also }) => tidy({ ...main.shown, holds: heldBy(main), also: also.length > 0 ? also.map(({ shown }) => shown) : undefined }))
        .sort((a, b) => byText(a.overlap, b.overlap) || a.yearFrom - b.yearFrom || byId(a, b)),
    };
  }

  private lines(facts: KeptFact[]): Line[] {
    const byItem = new Map(facts.map((kept) => [kept.item.id, kept]));
    const joinable = facts.filter(({ shown, judged }) => shown.show === 'line' && judged.alone !== true).map(({ shown }) => shown);
    return segments(joinable).filter(({ from, to }) => {
      const [a, b] = [must(byItem.get(from.id), from.id), must(byItem.get(to.id), to.id)];
      const reach = seriesOf(from.metric, this.rules).join_years ?? 0;
      // An average and a year inside it are not two moments.
      return to.year - from.year <= reach && a.years[1] < b.years[0] && !holds(a, b) && !holds(b, a);
    }).map(({ from, to, style }) => ({ from: from.id, to: to.id, style })).sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to));
  }

  /** The rest of a dossier, or the part of it that `keep` picks out by its words. */
  private told(dossier: FullDossier, keep: (text: string) => boolean): Omit<PageData, 'facts' | 'lines' | 'flows' | 'events' | 'sources'> {
    const own = <T extends Entry>(items: T[], words: (item: T) => string): T[] => items.filter((item) => keep(words(item))).sort(byId);
    const warn = (text: string, years: Span): string | undefined => this.cautions(dossier, text, years);
    const always: Span = [-Infinity, Infinity];
    return {
      ties: this.ties(dossier, (tie) => keep(`${tie.parties.join('. ')}. ${tie.text}`)),
      life: own(dossier.life, ({ aspect, text }) => `${aspect}. ${text}`).map((item) => tidy({
        id: item.id, aspect: item.aspect.replaceAll('_', ' '), period: item.period, warn: warn(item.text, always), cite: this.cite(dossier, item, item.text, item.note),
      })),
      economy: own(dossier.economy, ({ text, destination }) => `${text} ${destination}`).map((item) => tidy({
        id: item.id, commodity: item.commodity, yearFrom: item.from, yearTo: item.to, rank: item.rank ?? undefined, labour: item.labour, destination: item.destination,
        warn: warn(item.text, [item.from, item.to]), cite: this.cite(dossier, item, item.text, item.note),
      })).sort((a, b) => a.yearFrom - b.yearFrom || byId(a, b)),
      motherCountry: own(dossier.mother_country, ({ text }) => text).map((item) => tidy({
        id: item.id, yearFrom: item.from, yearTo: item.to, warn: warn(item.text, [item.from, item.to]), cite: this.cite(dossier, item, item.text, item.note),
      })).sort((a, b) => a.yearFrom - b.yearFrom || byId(a, b)),
      quotes: own(dossier.primary_quotes.filter(({ verification }) => verification === 'read_in_source'), ({ text, translation = '', context, work }) => `${text} ${translation} ${context} ${work}`).map((item) => tidy({
        id: item.id, text: item.text, translation: item.translation, author: item.author, work: item.work, year: item.year,
        context: forReaders(item.context, this.names), cite: this.cite(dossier, item, item.text),
      })).sort((a, b) => a.year - b.year || byId(a, b)),
      disputes: dossier.disputes.filter(keep).map((text) => forReaders(text, this.names)),
      gaps: dossier.gaps.filter(keep).map((text) => forReaders(text, this.names)),
    };
  }

  private ties(dossier: FullDossier, keep: (tie: Relation) => boolean): PageTie[] {
    return dossier.relations.filter(keep).map((tie): PageTie => {
      const [a, b, ...others] = tie.parties;
      return tidy({
        id: tie.id, parties: tie.parties, ...(others.length === 0 ? { a, b } : {}), nature: tie.nature.replaceAll('_', ' '), yearFrom: tie.from, yearTo: tie.to ?? null,
        warn: this.cautions(dossier, tie.text, [tie.from, tie.to ?? tie.from]), cite: this.cite(dossier, tie, tie.text, tie.note),
      });
    }).sort((x, y) => x.yearFrom - y.yearFrom || byId(x, y));
  }

  /** Every source that a page's cites name, and no other. */
  private sourcesOf(page: object): Source[] {
    const ids = new Set<string>();
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (typeof value === 'object' && value !== null) {
        const { sourceIds = [], sourceId } = value as { sourceIds?: string[]; sourceId?: string };
        for (const id of sourceId === undefined ? sourceIds : [sourceId]) ids.add(id);
        Object.values(value).forEach(walk);
      }
    };
    walk(page);
    return [...ids].sort().map((id) => must(this.sources.get(id), `No source ${id}.`));
  }

  trades(): Map<string, TradeFile> {
    return new Map(this.built.filter(({ id }) => !this.atlas.byId.has(id)).map((dossier) => {
      const own = <T>(kept: Kept<T>): boolean => kept.dossier === dossier;
      const data = {
        ...this.figures(this.facts.filter(own), this.flows.filter(own)), ...this.told(dossier, () => true),
        events: dossier.events.map((item) => this.event(dossier, item)).sort((a, b) => a.year - b.year || byId(a, b)),
      };
      return [dossier.id, { id: dossier.id, name: dossier.name, summary: forReaders(dossier.summary ?? '', this.names), ...data, sources: this.sourcesOf(data) }];
    }));
  }

  /** The pages of all built places, and a part of a page for any other place that they say something about. */
  pages(events: { dossier: FullDossier; event: AtlasEvent }[]): Map<string, PlaceFile> {
    const homes = new Map(this.built.map((dossier) => [dossier.id, dossier]));
    const land = groupBy(this.holdings().rows, ({ area }) => AREA_PAGES[area] ?? area);
    const pages = new Map<string, PlaceFile>();
    const isBuilt = (id: string): boolean => homes.has(this.atlas.get(id).dossier ?? '');
    for (const place of this.atlas.rows) {
      const home = place.dossier === null ? undefined : homes.get(place.dossier);
      const isHome = home?.id === place.id;
      const names = (text: string): boolean => this.atlas.named(text, home?.id).includes(place.id);
      const tied = home && this.built.filter((dossier) => dossier !== home && this.atlas.byId.has(dossier.id));
      // An island of a group has its own page, so the card of the group keeps only what none of them tells. A nation's page keeps all.
      const family = isHome && place.page === 'card' ? this.atlas.rows.filter(({ dossier, page, id }) => dossier === home.id && page === 'full' && id !== place.id).map(({ id }) => id) : [];
      const told = (ids: string[]): boolean => (isHome ? !ids.some((id) => family.includes(id)) : ids.includes(place.id));
      const parts = home && this.told(home, (text) => told(this.atlas.named(text, home.id)));
      const row = this.row(place, home !== undefined);
      const data = {
        ...this.figures(
          this.facts.filter(({ shown }) => shown.place === place.id),
          // A flow is told in full at each end that has a page. England's file holds only what no such page tells.
          this.flows.filter(({ shown: { from, to } }) => (from === place.id || to === place.id) && (home || !(isBuilt(from) || isBuilt(to)))),
        ),
        // From other dossiers come only the relations in which this place's people are a party, not each one that mentions it.
        ties: [...(parts?.ties ?? []), ...(tied ?? []).flatMap((dossier) => this.ties(dossier, ({ parties }) => names(parties.join('. '))))].sort((a, b) => a.yearFrom - b.yearFrom || byId(a, b)),
        life: parts?.life ?? [], economy: parts?.economy ?? [], motherCountry: parts?.motherCountry ?? [],
        events: events.filter(({ dossier, event }) => event.places.includes(place.id) || (dossier === home && told(event.places))).map(({ event }) => event),
        quotes: parts?.quotes ?? [], disputes: parts?.disputes ?? [], gaps: parts?.gaps ?? [],
      };
      const rows = land.get(place.id);
      const held = rows && { cites: Object.fromEntries(unique(rows.flatMap(({ cites }) => cites)).sort().map((id) => [id, this.holdingCite(id)])) };
      if (!home && data.facts.length + data.flows.length + data.events.length === 0 && !held) continue;
      const counted = home ? this.countedWith(place) : [];
      const page = tidy({
        place: home ? row : { ...row, partial: true as const },
        summary: isHome && home.summary ? forReaders(home.summary, this.names) : undefined,
        ...data, countedWith: counted.length > 0 ? counted : undefined, land: held,
      });
      pages.set(place.id, { ...page, sources: this.sourcesOf(page) });
    }
    return pages;
  }

  /**
   * Figures that exist only for a group of places this one belongs to. The number itself is never passed on: nobody knows this place's
   * share. If the source names whom it counted, this place must be among them.
   */
  countedWith(place: CuratedPlace): CountedWith[] {
    if (place.kind === 'town' || place.kind === 'partner') return [];
    const regions = this.atlas.regionsOf(place.id);
    const meets = (a: Span, b: Span): boolean => a[0] <= b[1] && b[0] <= a[1];
    const members = (region: string, text: string): string[] => this.atlas.named(text).filter((id) => this.atlas.regionsOf(id).has(region));
    const isLeftOut = (text: string): boolean => text.split(/(?<=[.;?!])\s+/).some((sentence) => LEFT_OUT.test(sentence) && this.atlas.named(sentence).includes(place.id));
    const covers = ({ item, shown }: KeptFact): boolean => {
      const words = [item.scope, shown.scope, shown.cite.text, item.note, shown.warn].join('. ');
      const named = members(shown.place, item.scope);
      if (isLeftOut(words)) return false;
      if (named.length > 0) return named.includes(place.id);
      // The card of a group stands for all its islands. Of any other place the source must say that it means more than the island itself.
      const isGroup = this.atlas.get(shown.place).page === 'card' && !this.isWide(shown.place);
      return isGroup || WITH_ALL.test(item.scope) || members(shown.place, `${words}. ${item.evidence ?? ''}`).includes(place.id);
    };
    // A flow is often put down to a group when it is one island's. Only where two or more are named was it counted for them together.
    const shares = ({ item }: KeptFlow, region: string): boolean => {
      const words = `${item.text} ${item.note ?? ''}`;
      const named = members(region, words);
      return named.length > 1 && named.includes(place.id) && !isLeftOut(words);
    };
    const mine = this.facts.filter(({ shown }) => shown.place === place.id);
    const figures = this.merged(this.facts).map(({ main }) => main).filter((kept) => {
      const { shown, years } = kept;
      if (shown.show !== 'line' || !regions.has(shown.place)) return false;
      const known = mine.filter((own) => own.shown.metric === shown.metric && own.shown.basis === shown.basis && meets(own.years, years));
      const groups = unique(known.map((own) => own.shown.group));
      return !groups.includes(shown.group) && !(shown.group === 'total' && groups.length > 1) && covers(kept);
    }).map(({ shown, years }): CountedWith => tidy({ place: shown.place, item: shown.id, of: shown.metric, group: shown.group === 'n/a' ? undefined : shown.group, basis: shown.basis, years }));
    const flows = (['from', 'to'] as const).flatMap((way) => this.flows.filter((kept) => {
      const { shown, years } = kept;
      const own = this.flows.some((other) => other.shown.good === shown.good && other.shown[way] === place.id && meets(other.years, years));
      return regions.has(shown[way]) && !own && shares(kept, shown[way]);
    }).map(({ shown, years }): CountedWith => ({ place: shown[way], item: shown.id, of: shown.good, way, years })));
    const key = ({ item: _item, ...rest }: CountedWith): string => JSON.stringify(rest);
    return [...groupBy([...figures, ...flows], key).values()].flatMap(([first]) => first ?? [])
      .sort((a, b) => byText(a.of, b.of) || a.years[0] - b.years[0] || byText(a.item, b.item));
  }

  row({ id, name, also, kind, lon, lat, part_of, page, active, moves, edge }: CuratedPlace, built: boolean): PlaceRow {
    return tidy({ id, name, also: also && also.length > 0 ? also : undefined, kind, lon, lat, partOf: part_of ?? undefined, page, active, moves: moves && moves.length > 0 ? moves : undefined, edge, built });
  }

  coverage(events: AtlasEvent[]): Coverage {
    const years = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i);
    return {
      first: FIRST,
      last: LAST,
      facts: years.map((year) => unique(this.facts.filter(({ shown }) => shown.year === year).map(({ item, overlap }) => overlap ?? item.id)).length),
      flows: years.map((year) => unique(this.flows.filter(({ shown }) => shown.yearFrom <= year && year <= shown.yearTo).map(({ shown }) => shown.overlap)).length),
      events: years.map((year) => events.filter((event) => event.year === year).length),
    };
  }
}

/** The part of a cite that the map carries. The passage waits in the page file of the place. */
function light({ item, dossier, text, recalledPart, sourceIds, verification }: FullCite): Cite {
  return tidy({ item, dossier, text, recalledPart, sourceIds, verification });
}

/** Everything the atlas loads. */
export interface Compiled {
  places: PlaceRow[];
  factsMap: MapFact[];
  flows: FlowsFile;
  holdings: HoldingsFile;
  events: AtlasEvent[];
  coverage: Coverage;
  areasText: string;
  pages: Map<string, PlaceFile>;
  trades: Map<string, TradeFile>;
}

export function compile(inputs: Inputs): Compiled {
  const compiler = new Compiler(inputs);
  const events = compiler.events();
  const shown = events.map(({ event }) => event).filter(({ year }) => year >= FIRST && year <= LAST);
  const drawn = compiler.drawnYears();
  const pages = compiler.pages(events);
  return {
    places: compiler.atlas.rows.map((place) => pages.get(place.id)?.place ?? compiler.row(place, false)),
    factsMap: drawn.flatMap(({ mark: { kept: { fact } }, drawn: years }): MapFact[] => {
      if (!fact) return [];
      const { show: _show, cite, ...rest } = fact;
      return [{ ...rest, drawn: years, cite: light(cite) }];
    }),
    flows: {
      flows: drawn.flatMap(({ mark: { kept: { flow } }, drawn: years }): MapFlow[] => (flow ? [{ ...flow, drawn: years, cite: light(flow.cite) }] : [])),
      crossings: compiler.crossings(),
    },
    holdings: compiler.holdings(),
    events: shown.map((event) => ({ ...event, cite: light(event.cite) })),
    coverage: compiler.coverage(shown),
    areasText: inputs.areasText,
    pages,
    trades: compiler.trades(),
  };
}

/** One record to a line, so that a change to one figure shows as a change to one line. */
function print(value: object): string {
  if (Array.isArray(value)) return `[\n${value.map((item) => JSON.stringify(item)).join(',\n')}\n]\n`;
  const parts = Object.entries(value).map(([key, item]) => {
    const long = Array.isArray(item) && item.length > 0 && typeof item[0] === 'object';
    return `${JSON.stringify(key)}: ${long ? `[\n${item.map((one) => JSON.stringify(one)).join(',\n')}\n]` : JSON.stringify(item)}`;
  });
  return `{\n${parts.join(',\n')}\n}\n`;
}

/** Every file, by its path under public/data. */
export function toFiles(data: Compiled): Map<string, string> {
  return new Map([
    ['places.json', print(data.places)],
    ['facts-map.json', print(data.factsMap)],
    ['flows.json', print(data.flows)],
    ['holdings.json', print(data.holdings)],
    ['events.json', print(data.events)],
    ['coverage.json', print(data.coverage)],
    ['areas/caribbean.geojson', data.areasText],
    ...[...data.pages].map(([id, page]): [string, string] => [`place/${id}.json`, print(page)]),
    ...[...data.trades].map(([id, trade]): [string, string] => [`trade/${id}.json`, print(trade)]),
  ]);
}

/** Writes the files. One that an earlier run left behind is reported, for a person to remove: this script deletes nothing. */
export function write(files: Map<string, string>, folder: string): void {
  for (const [path, text] of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  const left = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).replaceAll('\\', '/')).filter((path) => !files.has(path)).sort();
  if (left.length > 0) throw new Error(`No longer compiled, so delete by hand from ${folder}: ${left.join(', ')}`);
}

if (process.argv[1] !== undefined && import.meta.filename === realpathSync(process.argv[1])) {
  const files = toFiles(compile(load(join(import.meta.dirname, '../..'))));
  write(files, join(import.meta.dirname, '../public/data'));
  const bytes = (paths: string[], size: (text: string) => number): string => `${Math.round(sum(paths.map((path) => size(files.get(path) ?? ''))) / 1000)} KB`;
  const all = [...files.keys()];
  const first = all.filter((path) => !/^(place|trade)\//.test(path));
  process.stdout.write(`${files.size} files, ${bytes(all, (text) => Buffer.byteLength(text))} in all; ${bytes(first, (text) => gzipSync(text).length)} compressed at first view.\n`);
}
