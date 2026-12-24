// How many people lived at each place in a year, as far as anyone recorded it. Nothing is added up, shared out or filled in here:
// which record stands for which year is settled in facts-map.json (`drawn`), and a place without one says so.
import type { AtlasData } from '../../data/load.ts';
import type { MapFact, PlaceRow } from '../../model/data.ts';
import { isUnread, nearest, range, UNREAD } from '../../model/rules.ts';
import type { Basis } from '../../model/types.ts';
import type { PeopleMark, PeoplePart } from '../marks.ts';

/** The order at every place and in every year, so that a group keeps its spot when the slider moves. */
const GROUPS = ['african_enslaved', 'african_free', 'african_all', 'mixed', 'european', 'indigenous', 'other', 'total'];
const BASES: Basis[] = ['people', 'fighting_men', 'households', 'tributaries'];
/** Men, households and people on tax lists are named in the label, so that they never pass for everyone. */
const NOUNS: Record<Basis, string> = { people: '', fighting_men: 'fighting men ', households: 'households ', tributaries: 'people on tax lists ', not_people: '' };

/** Records of these islands say when they take in the small islands near them, or leave it open. For the rest, whole means every island. */
const SMALL_ISLANDS_APART = new Set(['grenada', 'guadeloupe', 'st_vincent']);
const WITH_SMALL_ISLANDS = /\b(dependent islands|Grenadines)\b/;
const MAIN_ISLAND = /^only the main island\b/;

/** One place, with the places it is part of, from the nearest to the widest. */
interface Entry {
  row: PlaceRow;
  groups: PlaceRow[];
  facts: MapFact[];
  overlaps: Overlap[];
}
const indexes = new WeakMap<AtlasData, Map<string, Entry>>();

/** One mark for every place active in the year. */
export function view(data: AtlasData, year: number): PeopleMark[] {
  const index = indexOf(data);
  const marks: PeopleMark[] = [];
  for (const entry of index.values()) {
    const { id, active, built } = entry.row;
    if (year < active[0] || year > active[1]) continue;
    marks.push(built ? markOf(entry, index, year) : { place: id, state: 'not_built', parts: [], label: 'not in this atlas yet' });
  }
  return marks;
}

function markOf(entry: Entry, index: Map<string, Entry>, year: number): PeopleMark {
  const place = entry.row.id;
  const drawn = drawnIn(entry, year);
  if (drawn.length === 0) return countedWith(entry, index, year) ?? toldAt(place, index, year) ?? { place, state: 'none', parts: [], label: 'no record found' };
  // A record without a number is still a record, though nothing can be drawn from it.
  const facts = withoutLeftOver(withoutOverlap(drawn.filter((fact) => range(fact) !== null), entry.overlaps, year), entry.facts);
  if (facts.length === 0) return { place, state: 'none', parts: [], label: 'a record without a usable number' };

  const { facts: told, apart } = oneCount(facts, entry.facts, year);
  const total = told.find(isTotal);
  // Fighting men counted this year do not make an old figure for people any younger.
  const people = told.filter(({ basis }) => basis === 'people');
  return {
    place,
    state: (people.length > 0 ? people : told).some((fact) => fact.year === year) ? 'exact' : 'near',
    parts: told.filter((fact) => !isTotal(fact)).map((fact) => partOf(fact, year)),
    ...(total && { total: partOf(total, year) }),
    ...(apart && total && { apart }),
    label: labelOf(told),
  };
}

/**
 * A total goes with the groups beside it only where no other total of the place stands nearer to one of them in time. If it does not, they are
 * two counts, and the nearer to the year stands alone, the total at the same distance. Nor do groups stand beside a total of another year that
 * is clearly smaller than they are together. Maroons and the nations of the interior are in no count of the colony, and stay.
 */
function oneCount(facts: MapFact[], all: MapFact[], year: number): { facts: MapFact[]; apart?: true } {
  const total = facts.find(isTotal);
  const groups = facts.filter((fact) => fact.basis === 'people' && !isTotal(fact) && !OUTSIDE.test(fact.scope));
  if (!total || groups.every((group) => group.year === total.year)) return { facts };
  const between = (a: MapFact, b: MapFact) => Math.abs(a.year - b.year), away = (fact: MapFact) => Math.abs(fact.year - year);
  const apart = groups.some((group) => all.some((other) => isTotal(other) && range(other) && between(other, group) < between(total, group)));
  const [low, high] = range(total)!, sum = groups.reduce((all, group) => all + range(group)![0], 0);
  // Not for a rounding: the 11,300 people of the Bahamas in 1789 are the "about 11,000" of 1788, and the enslaved among them stay named.
  const over = sum > high && sum > low * 1.05;
  const nearer = groups.every((group) => away(total) < away(group) || (apart && away(total) === away(group)));
  if (nearer && (apart || over)) return { facts: facts.filter((fact) => !groups.includes(fact)) };
  if (over) return { facts: facts.filter((fact) => fact !== total) };
  return { facts, ...(apart && { apart }) };
}

const isPartial = ({ scope }: MapFact): boolean => scope.startsWith('only ');

/** Only people of the whole place can be its total. A total of households, or of one town, stays among the parts. */
const isTotal = (fact: MapFact): boolean => fact.group === 'total' && fact.basis === 'people' && !isPartial(fact);

function partOf(fact: MapFact, year: number): PeoplePart {
  const [low, high] = range(fact)!;
  const warn = warnOf(fact);
  return {
    group: fact.group, basis: fact.basis, value: fact.value, low, high, blur: high > low ? (high - low) / (high + low) : 0,
    year: fact.year, when: fact.year === year ? 'exact' : 'near', kind: fact.kind, ...(fact.model && { model: fact.model }), ...(isUnread(fact) && { unread: true as const }),
    unit: fact.unit, ...(fact.scope !== 'whole' && { scope: fact.scope }), ...(warn && { warn }), item: fact.id,
  };
}

/** What a reader must know beside the number: who is not in it, or who else is, and then the record's own caution. */
function warnOf(fact: MapFact): string {
  const notes: string[] = [];
  if (isPartial(fact)) notes.push(`Not everyone: ${fact.scope}.`);
  else if (fact.scope !== 'whole') notes.push(`Takes in more than the name says: ${fact.scope}.`);
  if (fact.warn) notes.push(fact.warn);
  return notes.join(' ');
}

// ---- The same people in two records

/** A record that takes in the people of others at the same place. `few`: those are only some of its people, and it says no more of the rest. */
interface Overlap {
  whole: MapFact;
  parts: Set<MapFact>;
  few: boolean;
}

const FREE = ['european', 'african_free', 'mixed', 'indigenous'];
/** Which records take in which groups, by group and scope: the first row that fits a record counts. A total of the whole place is not here, for it stands apart. */
const DIVIDED: [group: string, scope: RegExp, takesIn: string[]][] = [
  ['african_all', /^/, ['african_enslaved', 'african_free']],
  // The one place with both, Saint-Domingue, counted freed people "of African or mixed descent" as free in 1703, and 'mixed' in 1681.
  ['african_free', /^whole$/, ['mixed']],
  ['other', /^only free people\b/, FREE],
  ['other', /^only enslaved people, Black and Native together$/, ['african_enslaved']],
  ['total', /^only (white and enslaved people|French settlers and the people they enslaved)$/, ['african_enslaved', 'european']],
  ['total', /^only .*(non-Native people|without .*Native people)$/, ['african_enslaved', 'african_free', 'african_all', 'mixed', 'european', 'other']],
  ['total', /^only /, ['african_enslaved', 'african_all', 'other', ...FREE]],
];
/** Maroons and the nations of the interior lived outside the colony, so its counts leave them out. */
const OUTSIDE = /^only (?!.*without).*(Maroon|of the interior)/;
/** Records with a few people in them who also have a record of their own. */
const FEW: [group: string, scope: RegExp, few: string, fewScope: RegExp][] = [
  ['european', /^whole$/, 'other', /^only Jewish residents$/],
  ['african_enslaved', /^with enslaved Native people$/, 'indigenous', /^only Native people held /],
  ['african_enslaved', /^only people on the tax lists$/, 'indigenous', /^only enslaved Native people$/],
  ['african_free', /^with Kalinago /, 'indigenous', /^only Kalinago inside /],
];

function overlapsOf(facts: MapFact[]): Overlap[] {
  const people = facts.filter(({ basis }) => basis === 'people');
  const overlaps: Overlap[] = [];
  const add = (whole: MapFact, few: boolean, takesIn: (fact: MapFact) => boolean): void => {
    const parts = new Set(people.filter(takesIn));
    if (parts.size > 0) overlaps.push({ whole, parts, few });
  };
  for (const whole of people) {
    for (const [group, scope, few, fewScope] of FEW) if (group === whole.group && scope.test(whole.scope)) add(whole, true, (fact) => fact.group === few && fewScope.test(fact.scope));
    const row = DIVIDED.find(([group, scope]) => group === whole.group && scope.test(whole.scope));
    if (row) add(whole, false, (fact) => row[2].includes(fact.group) && !OUTSIDE.test(fact.scope));
  }
  return overlaps;
}

/**
 * Nobody stands on the map twice. Of a record and the groups it takes in, the nearer in time stays, and at the same distance the groups,
 * which say more. A few people never stand for the many they were counted with, however near their record is.
 */
function withoutOverlap(facts: MapFact[], overlaps: Overlap[], year: number): MapFact[] {
  const away = (fact: MapFact): number => Math.abs(fact.year - year);
  let kept = facts;
  for (const { whole, parts, few } of overlaps) {
    const beside = kept.filter((fact) => parts.has(fact));
    if (beside.length === 0 || !kept.includes(whole)) continue;
    const wholeStays = few || away(whole) < Math.min(...beside.map(away));
    kept = kept.filter((fact) => (wholeStays ? !parts.has(fact) : fact !== whole));
  }
  return kept;
}

/**
 * Where the groups of one year add up to everyone counted at the place that year, nobody is left for a group of another year: its people,
 * or their families, are in those groups already. Only people who lived outside the colony can stand beside them.
 */
function withoutLeftOver(shown: MapFact[], all: MapFact[]): MapFact[] {
  const groups = shown.filter((fact) => fact.basis === 'people' && !isTotal(fact));
  const sum = (year: number): number => groups.filter((fact) => fact.year === year).reduce((total, { value }) => total + (value ?? NaN), 0);
  const full = all.find((fact) => isTotal(fact) && fact.value !== 0 && fact.value === sum(fact.year));
  return full ? shown.filter((fact) => !groups.includes(fact) || fact.year === full.year || OUTSIDE.test(fact.scope)) : shown;
}

// ---- Counted only with others

/** The nearest group whose record takes this place in. It gives the group's name and year, never its number: nobody knows this place's share. */
function countedWith({ row, groups }: Entry, index: Map<string, Entry>, year: number): PeopleMark | null {
  for (const [i, group] of groups.entries()) {
    const entry = index.get(group.id);
    if (!entry) continue;
    // A town is in the count wherever its island is named. A small island near a larger one is not.
    const names = (row.kind === 'town' ? [row, ...groups.slice(0, i)] : [row]).map(({ name }) => name);
    // Nobody was counted in a town before there was one.
    const facts = drawnIn(entry, year).filter((fact) => takesIn(fact, row, names) && (row.kind !== 'town' || fact.year >= row.active[0]));
    const people = facts.filter(({ basis }) => basis === 'people');
    // `drawn` has already settled how far a record reaches.
    const near = nearest(people.length > 0 ? people : facts, year, Infinity);
    if (near.state === 'none') continue;
    return { place: row.id, state: 'counted_with', parts: [], with: group.id, label: withLabel(near.item, group) };
  }
  return null;
}

/** The figures for Native people in early Hispaniola are of the Taíno, and stand under the island's name. */
const TOLD_AT: Record<string, string> = { taino: 'santo_domingo' };

/** People whose figure stands on another mark. Without this their own mark would say that no record was found. */
function toldAt(place: string, index: Map<string, Entry>, year: number): PeopleMark | null {
  const entry = index.get(TOLD_AT[place] ?? '');
  const facts = entry ? drawnIn(entry, year).filter((fact) => fact.group === 'indigenous' && fact.basis === 'people') : [];
  const near = nearest(facts, year, Infinity);
  if (!entry || near.state === 'none') return null;
  return { place, state: 'counted_with', parts: [], with: entry.row.id, label: `${wordsFor(near.item).join(' ')} ${near.item.year}, on the mark of ${entry.row.name}` };
}

function takesIn({ place, scope }: MapFact, row: PlaceRow, names: string[]): boolean {
  if (names.some((name) => scope.includes(`without ${name}`))) return false;
  if (names.some((name) => scope.includes(name))) return true;
  // "only the walled town", "only people on the tax lists": it does not say that this place was in it. The towns stood on the main island.
  if (scope.startsWith('only ')) return row.kind === 'town' && MAIN_ISLAND.test(scope);
  return row.kind === 'town' || !SMALL_ISLANDS_APART.has(place) || WITH_SMALL_ISLANDS.test(scope);
}

// ---- Words

function withLabel(fact: MapFact, group: PlaceRow): string {
  const { basis, scope, year, model } = fact;
  const [how, when] = wordsFor({ ...fact, model: undefined });
  const by = model ? `, by ${nameOf(model)}` : '';
  const withGroup = `${NOUNS[basis]}${how} with ${inSentence(group)} ${when} ${year}`;
  if (MAIN_ISLAND.test(scope)) return `${withGroup}${by}, ${scope}`;
  // Such a record counted only the places it names, not the whole group.
  if (isPartial(fact)) return `${NOUNS[basis]}${how} ${when} ${year}, ${scope.slice('only '.length)} together${by}`;
  return withGroup + by;
}

/** "counted in 1773 and 1786, estimated for 1768; fighting men estimated for 1645", and "estimated for 1789, only Santiago and its district" */
function labelOf(facts: MapFact[]): string {
  return BASES.flatMap((basis) => {
    const phrases = new Map<string, MapFact[]>();
    for (const fact of facts) {
      if (fact.basis !== basis) continue;
      const words = [...wordsFor(fact), isUnread(fact)].join(' ');
      phrases.set(words, [...(phrases.get(words) ?? []), fact]);
    }
    if (phrases.size === 0) return [];
    const said = [...phrases.values()].map((same) => ({ when: `${wordsFor(same[0]!).join(' ')} ${list([...new Set(same.map(({ year }) => year))].sort((a, b) => a - b))}${isUnread(same[0]!) ? ` (${UNREAD})` : ''}`, who: whoIsIn(same) }));
    const who = said[0]!.who;
    // Said once where it goes for every phrase, else after each phrase that it belongs to.
    if (said.every((phrase) => phrase.who === who)) return [NOUNS[basis] + [...said.map(({ when }) => when), who].filter(Boolean).join(', ')];
    return [NOUNS[basis] + said.map((phrase) => [phrase.when, phrase.who].filter(Boolean).join(', ')).join('; ')];
  }).join('; ');
}

/** Who the records of one phrase leave out, or take in besides, if anyone. */
function whoIsIn(facts: MapFact[]): string {
  const scopes = new Set(facts.map(({ scope }) => scope));
  const [scope] = scopes;
  if (scopes.size === 1 && scope !== 'whole') return scope!;
  return facts.some(isPartial) && !facts.some(isTotal) ? 'not everyone' : '';
}

function wordsFor({ kind, model }: MapFact): [how: string, when: string] {
  if (kind === 'counted') return ['counted', 'in'];
  if (kind === 'estimated') return ['estimated', 'for'];
  return [model ? `worked out by ${nameOf(model)}` : 'worked out', 'for'];
}

const nameOf = (model: string): string => (model === 'This atlas' ? 'this atlas' : model);

const list = (years: number[]): string => (years.length < 2 ? years.join() : `${years.slice(0, -1).join(', ')} and ${years.at(-1)}`);

function inSentence({ name, kind }: PlaceRow): string {
  // "Santo Domingo (Hispaniola)": the colony, which has a city of the same name.
  const plain = name.replace(/ \(.*\)$/, '');
  if (plain !== name) return kind === 'colony' ? `the colony of ${plain}` : plain;
  if (name.startsWith('The ')) return `the ${name.slice(4)}`;
  return /(islands|indies|bahamas)$/i.test(name) ? `the ${name}` : name;
}

// ---- Index

const drawnIn = ({ facts }: Entry, year: number): MapFact[] => facts.filter(({ drawn }) => drawn.some(([from, to]) => from <= year && year <= to));

/** Made once for each set of data, so that dragging the slider only looks things up. */
function indexOf(data: AtlasData): Map<string, Entry> {
  const known = indexes.get(data);
  if (known) return known;
  const index = new Map<string, Entry>(data.places.map((row) => [row.id, { row, groups: [], facts: [], overlaps: [] }]));
  for (const entry of index.values()) {
    for (let up = index.get(entry.row.partOf ?? ''); up && up !== entry && !entry.groups.includes(up.row); up = index.get(up.row.partOf ?? '')) entry.groups.push(up.row);
  }
  for (const fact of data.facts) if (fact.basis !== 'not_people') index.get(fact.place)?.facts.push(fact);
  const order = (fact: MapFact): number => BASES.indexOf(fact.basis) * GROUPS.length + GROUPS.indexOf(fact.group);
  for (const entry of index.values()) {
    entry.facts.sort((a, b) => order(a) - order(b));
    entry.overlaps = overlapsOf(entry.facts);
  }
  indexes.set(data, index);
  return index;
}
