// How many people lived at each place in a year, as far as anyone recorded it. Nothing is added up, shared out or filled in here:
// which record stands for which year is settled in facts-map.json (`drawn`), and a place without one says so.
import type { AtlasData } from '../../data/load.ts';
import type { MapFact, PlaceRow } from '../../model/data.ts';
import { nearest, range } from '../../model/rules.ts';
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

/** One place, with the places it is part of, from the nearest to the widest. */
interface Entry {
  row: PlaceRow;
  groups: PlaceRow[];
  facts: MapFact[];
}
const indexes = new WeakMap<AtlasData, Map<string, Entry>>();

/** One mark for every place active in the year. */
export function view(data: AtlasData, year: number): PeopleMark[] {
  const index = indexOf(data);
  const marks: PeopleMark[] = [];
  for (const entry of index.values()) {
    const { id, active, built } = entry.row;
    if (year < active[0] || year > active[1]) continue;
    marks.push(built ? markOf(entry, index, year) : { place: id, state: 'not_built', parts: [], label: 'not built yet' });
  }
  return marks;
}

function markOf(entry: Entry, index: Map<string, Entry>, year: number): PeopleMark {
  const place = entry.row.id;
  const facts = withoutWhole(drawnIn(entry, year));
  if (facts.length === 0) return countedWith(entry, index, year) ?? { place, state: 'none', parts: [], label: 'no record found' };

  const figures = facts.map((fact) => partOf(fact, facts, year)).filter((part) => part !== null);
  const total = figures.find(isTotal);
  return {
    place,
    // A record without a number is still a record, though nothing can be drawn from it.
    state: figures.length === 0 ? 'none' : figures.some((part) => part.when === 'exact') ? 'exact' : 'near',
    parts: figures.filter((part) => !isTotal(part)),
    ...(total && { total }),
    label: figures.length === 0 ? 'a record without a usable number' : labelOf(facts),
  };
}

/** Only people can be a place's total: a total of households stays among the parts, in its own unit. */
const isTotal = ({ group, basis }: PeoplePart): boolean => group === 'total' && basis === 'people';

function partOf(fact: MapFact, beside: MapFact[], year: number): PeoplePart | null {
  const ends = range(fact);
  if (ends === null) return null;
  const [low, high] = ends;
  const warn = warnOf(fact, beside);
  return {
    group: fact.group, basis: fact.basis, value: fact.value, low, high, blur: high > low ? (high - low) / (high + low) : 0,
    year: fact.year, when: fact.year === year ? 'exact' : 'near', kind: fact.kind, ...(fact.model && { model: fact.model }),
    unit: fact.unit, ...(warn && { warn }), item: fact.id,
  };
}

/** What a reader must know beside the number: who is not in it, or who else is, and then the record's own caution. */
function warnOf(fact: MapFact, beside: MapFact[]): string {
  const notes: string[] = [];
  if (fact.scope.startsWith('only ')) notes.push(`Not everyone: ${fact.scope}.`);
  else if (fact.scope !== 'whole') notes.push(`Takes in more than the name says: ${fact.scope}.`);
  if (isPeople(fact, 'african_all')) {
    const parts = [beside.some((other) => isPeople(other, 'african_enslaved')) && 'enslaved', beside.some((other) => isPeople(other, 'african_free')) && 'free'].filter(Boolean);
    if (parts.length > 0) notes.push(`This is for all Black people, enslaved and free, so it cannot be added to what is shown beside it for ${parts.join(' and ')} people.`);
  }
  if (fact.warn) notes.push(fact.warn);
  return notes.join(' ');
}

const isPeople = (fact: MapFact, group: string): boolean => fact.group === group && fact.basis === 'people';

/** Where the enslaved were counted in the same year, a figure for all Black people would show them a second time. */
function withoutWhole(facts: MapFact[]): MapFact[] {
  return facts.filter((fact) => !isPeople(fact, 'african_all') || !facts.some((other) => isPeople(other, 'african_enslaved') && other.year === fact.year));
}

// ---- Counted only with others

/** The nearest group whose record takes this place in. It gives the group's name and year, never its number: nobody knows this place's share. */
function countedWith({ row, groups }: Entry, index: Map<string, Entry>, year: number): PeopleMark | null {
  for (const [i, group] of groups.entries()) {
    const entry = index.get(group.id);
    if (!entry) continue;
    // A town is in the count wherever its island is named. A small island near a larger one is not.
    const names = (row.kind === 'town' ? [row, ...groups.slice(0, i)] : [row]).map(({ name }) => name);
    const facts = drawnIn(entry, year).filter((fact) => takesIn(fact, row, names));
    const people = facts.filter(({ basis }) => basis === 'people');
    // `drawn` has already settled how far a record reaches.
    const near = nearest(people.length > 0 ? people : facts, year, Infinity);
    if (near.state === 'none') continue;
    return { place: row.id, state: 'counted_with', parts: [], with: group.id, label: withLabel(near.item, group) };
  }
  return null;
}

function takesIn({ place, scope }: MapFact, row: PlaceRow, names: string[]): boolean {
  if (names.some((name) => scope.includes(`without ${name}`))) return false;
  if (names.some((name) => scope.includes(name))) return true;
  // "only the walled town", "only people on the tax lists": it does not say that this place was in it.
  if (scope.startsWith('only ')) return false;
  return row.kind === 'town' || !SMALL_ISLANDS_APART.has(place) || WITH_SMALL_ISLANDS.test(scope);
}

// ---- Words

function withLabel(fact: MapFact, group: PlaceRow): string {
  const { basis, scope, year, model } = fact;
  const [how, when] = wordsFor({ ...fact, model: undefined });
  const by = model ? `, by ${nameOf(model)}` : '';
  // Such a record counted only the places it names, not the whole group.
  if (scope.startsWith('only ')) return `${NOUNS[basis]}${how} ${when} ${year}, ${scope.slice('only '.length)} together${by}`;
  return `${NOUNS[basis]}${how} with ${inSentence(group.name)} ${when} ${year}${by}`;
}

/** "counted in 1773 and 1786, estimated for 1768; fighting men estimated for 1645" */
function labelOf(facts: MapFact[]): string {
  return BASES.flatMap((basis) => {
    const years = new Map<string, Set<number>>();
    for (const fact of facts) {
      if (fact.basis !== basis) continue;
      const words = wordsFor(fact).join(' ');
      years.set(words, (years.get(words) ?? new Set()).add(fact.year));
    }
    return years.size === 0 ? [] : [NOUNS[basis] + [...years].map(([words, set]) => `${words} ${list([...set].sort((a, b) => a - b))}`).join(', ')];
  }).join('; ');
}

function wordsFor({ kind, model }: MapFact): [how: string, when: string] {
  if (kind === 'counted') return ['counted', 'in'];
  if (kind === 'estimated') return ['estimated', 'for'];
  return [model ? `worked out by ${nameOf(model)}` : 'worked out', 'for'];
}

const nameOf = (model: string): string => (model === 'This atlas' ? 'this atlas' : model);

const list = (years: number[]): string => (years.length < 2 ? years.join() : `${years.slice(0, -1).join(', ')} and ${years.at(-1)}`);

function inSentence(name: string): string {
  if (name.startsWith('The ')) return `the ${name.slice(4)}`;
  return /(islands|indies|bahamas)$/i.test(name) ? `the ${name}` : name;
}

// ---- Index

const drawnIn = ({ facts }: Entry, year: number): MapFact[] => facts.filter(({ drawn }) => drawn.some(([from, to]) => from <= year && year <= to));

/** Made once for each set of data, so that dragging the slider only looks things up. */
function indexOf(data: AtlasData): Map<string, Entry> {
  const known = indexes.get(data);
  if (known) return known;
  const index = new Map<string, Entry>(data.places.map((row) => [row.id, { row, groups: [], facts: [] }]));
  for (const entry of index.values()) {
    for (let up = index.get(entry.row.partOf ?? ''); up && up !== entry && !entry.groups.includes(up.row); up = index.get(up.row.partOf ?? '')) entry.groups.push(up.row);
  }
  for (const fact of data.facts) if (fact.basis !== 'not_people') index.get(fact.place)?.facts.push(fact);
  const order = (fact: MapFact): number => BASES.indexOf(fact.basis) * GROUPS.length + GROUPS.indexOf(fact.group);
  for (const { facts } of index.values()) facts.sort((a, b) => order(a) - order(b));
  indexes.set(data, index);
  return index;
}
