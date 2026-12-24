// How many people lived at each place in a year, as far as anyone recorded it. Nothing is added up, shared out or filled in here:
// which record stands for which year is settled in facts-map.json (`drawn`), and a place without one says so.
import type { AtlasData } from '../../data/load.ts';
import type { MapFact, PlaceRow } from '../../model/data.ts';
import { isUnread, nearest, range, UNREAD } from '../../model/rules.ts';
import type { Basis } from '../../model/types.ts';
import type { PeopleMark, PeoplePart } from '../marks.ts';
import { GROUPS as SEVERAL, isActive } from '../places.ts';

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
  if (drawn.length === 0) {
    const group = countedWith(entry, index, year), beside = group ? null : toldAt(place, index, year);
    if (beside) return { place, state: 'counted_with', parts: [], with: beside.told[0]!.at.id, label: beside.label };
    return group ?? { place, state: 'none', parts: [], ...withoutFigure(entry, index, year) };
  }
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

const from = (dossier: string, ...numbers: string[]): string[] => numbers.map((number) => `${dossier}/obs/${number}`);

/** Lists whose scope says "two towns", while the passages name them. */
const LISTS: Record<string, { items: string[]; who: string; more: string }> = {
  san_juan: { items: from('puerto_rico_trinidad', '003', '005', '006'), who: 'in lists of two towns together, San Juan and San Germán', more: 'Historians who add up these lists give some numbers for the district of San Juan' },
};

/** The nearest group whose record takes this place in: one that the map draws in the year, unless `told` gives others. It gives the group's name and year, never its number: nobody knows this place's share. */
function countedWith({ row, groups }: Entry, index: Map<string, Entry>, year: number, told = (group: Entry): MapFact[] => drawnIn(group, year)): PeopleMark | null {
  for (const [i, group] of groups.entries()) {
    const entry = index.get(group.id);
    if (!entry) continue;
    // A town is in the count wherever its island is named. A small island near a larger one is not.
    const names = (row.kind === 'town' ? [row, ...groups.slice(0, i)] : [row]).map(({ name }) => name);
    // Nobody was counted in a town before there was one.
    const facts = told(entry).filter((fact) => takesIn(fact, row, names) && (row.kind !== 'town' || fact.year >= row.active[0]));
    const people = facts.filter(({ basis }) => basis === 'people');
    // `drawn` has already settled how far a record reaches.
    const near = nearest(people.length > 0 ? people : facts, year, Infinity);
    if (near.state === 'none') continue;
    return { place: row.id, state: 'counted_with', parts: [], with: group.id, label: withLabel(near.item, group, row) };
  }
  return null;
}

// ---- Counted under the name of a neighbour

/** Figures of one people that stand under the name of an island or colony. */
interface Elsewhere {
  at: string;
  /** Records on its mark that count these very people, by their scope or their passage, chosen one by one. A scope such as "only free people" proves nothing. */
  items: string[];
  /** Follows the number: where they lived, or who was counted with them. */
  who?: string;
  /** Follows it too, for a record that counts only some of them, by its item. */
  only?: Record<string, string>;
  /** The records count other peoples or towns as well, and nobody knows the share of this one. */
  shared?: true;
  /** Until this year their own page has another estimate, far from this one, and the mark names no number. */
  rivalUntil?: number;
  /** Records that stand on its page and on no mark, in words: facts-map.json does not have them, and the test holds the words to the page file. `of`: whom they count, where that is not the whole people. */
  page?: { item: string; year: number; figure: string; of?: string }[];
  /** Figures on its page of how many were taken away as captives, told from the first year that has no figure for how many lived there. They are rivals for the same raids. */
  takenAway?: { from: number; figures: { item: string; year: number; figure: string }[] };
}
const TOWNS: Elsewhere[] = [{
  at: 'jamaica', items: from('maroons', '025', '031', '032', '043'), who: ' in all the Maroon towns together', shared: true,
  page: [{ item: 'jamaica/obs/033', year: 1791, figure: 'about 1,400 people in all the Maroon towns together, estimated for 1791' }],
}];
const TRELAWNY: Elsewhere[] = [{ ...TOWNS[0]!, page: [...TOWNS[0]!.page!, { item: 'maroons/flw/003', year: 1796, figure: 'about 500 people, estimated for 1796', of: 'those who were shipped to Nova Scotia' }] }];
const SURINAME: Elsewhere[] = [{ at: 'suriname', items: from('maroons', '035'), who: ', Ndyuka and Saramaka together', shared: true }];
/** The page file of each people names the same records, in `countedWith`. */
const TOLD_AT: Record<string, Elsewhere[]> = {
  taino: [{
    at: 'santo_domingo', items: from('santo_domingo', '004', '005', '006', '007', '009', '011', '012', '013'), who: ' on Hispaniola', rivalUntil: 1504,
    only: { 'santo_domingo/obs/007': ', only people listed in the allotment', 'santo_domingo/obs/013': ", only descendants of the island's own people" },
  }],
  lucayan: [{
    at: 'bahamas', items: from('bermuda_bahamas', '019'), who: ', with the Turks and Caicos Islands',
    takenAway: { from: 1505, figures: [
      { item: 'taino_kalinago/flw/001', year: 1509, figure: 'more than 40,000 people, by Las Casas, for about 1509 to 1514' },
      { item: 'santo_domingo/flw/002', year: 1518, figure: 'up to 15,000 people, by the judge Zuazo, who wrote in 1518 and names no island' },
    ] },
  }],
  // The records of 1654 on St Vincent and of 1700, 1732 and 1791 on Dominica give the whole island, where their passages find only the Kalinago.
  kalinago: [
    { at: 'st_vincent', items: from('ceded_islands', '033', '078', '079') },
    { at: 'dominica', items: ['taino_kalinago/obs/018', ...from('ceded_islands', '001', '013')] },
    { at: 'martinique', items: from('martinique_guadeloupe', '021'), who: ' inside the French colony' },
    { at: 'guadeloupe', items: from('martinique_guadeloupe', '045'), who: ' inside the French colony, without Marie-Galante' },
  ],
  garifuna: [
    {
      at: 'st_vincent', items: from('ceded_islands', '032', '034', '077', '080', '082', '083'),
      only: { 'ceded_islands/obs/082': ', only those in arms when France took the island' },
      page: [{ item: 'ceded_islands/obs/035', year: 1796, figure: '4,633 people who had surrendered, counted in 1796', of: 'some of them' }],
    },
    { at: 'roatan', items: [], page: [{ item: 'taino_kalinago/obs/031', year: 1797, figure: '1,362 women and children among 2,026 people landed on Roatán, counted in 1797 (numbers we have only from a search result)', of: 'some of them' }] },
  ],
  ndyuka: SURINAME, saramaka: SURINAME,
  accompong: TOWNS, charles_town_maroons: TOWNS, moore_town: TOWNS, trelawny_town: TRELAWNY,
};
/** Of a figure on another mark that nobody has read in its source. UNREAD itself stands only on the mark that has the figure. */
const FOUND = 'a number we have only from a search result';
/** Before the figures of a people that lived on several islands. They are never added up. */
const LEAD: Record<string, string> = { kalinago: 'only for single islands: ' };
/** How far a figure is told from its own year, as everywhere in the atlas. */
const YEARS = 12;

/** One of these figures: `about 5,000 people, estimated for 1787`, and then `at`, whose name is a link on the page. */
export interface Told {
  at: PlaceRow;
  /** What stands before that name: `the `, or nothing. */
  the: string;
  item: string;
  year: number;
  figure: string;
  /** On the mark in place of `figure`, where the page has a rival estimate beside it. */
  short?: string;
  /** These people as a sentence has them, `the Ndyuka`, where the figure counts others too. */
  alone?: string;
  /** Whom it counts, where that is not the whole people. */
  of?: string;
  warn?: string;
}
/** What the mark, the page and the card of the people all say. `label` is the whole of it. */
export interface ToldBeside { lead: string; told: Told[]; label: string }

/** Everything that the page and the card have to say of figures on other marks and pages. */
export interface Beside {
  /** Figures on other marks that stand for the year, or null. */
  told: ToldBeside | null;
  /** The nearest figure within 12 years, where none is told: a break lies between, or a figure nearer to the year stands on the map in its place. */
  passed: Told | null;
  /** Counts of only some of these people, such as prisoners, from the year of the count on. They are on a page and on no mark, and never pass for all. */
  some: Told[];
  /** Rival figures for how many were taken away as captives. They are never added up, and never pass for how many lived there. */
  takenAway: Told[];
  /** Lists that count a town only together with others, in the words of its mark, and what more they have of it. */
  lists: { at: PlaceRow; label: string; more: string } | null;
  /** On the page of several peoples: those of them that have a figure in the year, on their own mark or on that of a neighbour. Nobody counted them together. */
  members: PlaceRow[] | null;
  /** On the page of a group of islands or colonies, for a year in which no figure speaks for all of them: those with a figure for people of their own. */
  places: PlaceRow[] | null;
  /** Groups within that group whose page has a figure for some of those places together. Only a page knows of them: see withTheirPages. */
  together?: PlaceRow[];
}

/** Several peoples under one name, each with a page of its own. */
const TOGETHER = new Set(['maroons', 'taino_kalinago']);
/** Whether the page of a place has to ask the map for such figures. The foreign colonies that no record names have no places in them. */
export const looksBeside = ({ id }: PlaceRow): boolean => id in TOLD_AT || id in LISTS || TOGETHER.has(id) || (SEVERAL.has(id) && id !== 'foreign_caribbean');

export function beside(data: AtlasData, place: string, year: number): Beside {
  const index = indexOf(data), entry = index.get(place);
  const none: Beside = { told: null, passed: null, some: [], takenAway: [], lists: null, members: null, places: null };
  if (!entry || !looksBeside(entry.row) || !isActive(entry.row, year)) return none;
  if (TOGETHER.has(place)) {
    const has = ({ row }: Entry): boolean => row.partOf === place && row.built && isActive(row, year) && (markOf(index.get(row.id)!, index, year).state !== 'none' || onPage(index.get(row.id)!, year) !== null);
    return { ...none, members: [...index.values()].filter(has).map(({ row }) => row) };
  }
  if (SEVERAL.has(place)) {
    // Their figures are of different years and kinds, and nobody adds them up.
    if (drawnIn(entry, year).length > 0 || countedWith(entry, index, year)) return none;
    // An island without one may have it for its town.
    const inside = (id: string): PlaceRow[] => [...index.values()].filter(({ row }) => row.partOf === id && (row.built || row.partial) && isActive(row, year)).flatMap((one) =>
      markOf(one, index, year).parts.some(({ basis }) => basis === 'people') || onPage(one, year) ? [one.row] : inside(one.row.id));
    return { ...none, places: inside(place) };
  }
  const ownMark = drawnIn(entry, year).length > 0, group = ownMark ? null : countedWith(entry, index, year), lists = LISTS[place];
  if (lists) return group?.label.endsWith(lists.who) ? { ...none, lists: { at: index.get(group.with!)!.row, label: group.label, more: lists.more } } : none;
  const told = ownMark || group ? null : toldAt(place, index, year);
  const onMarks: Told[] = [], onPages: Told[] = [];
  for (const one of TOLD_AT[place]!) {
    const other = index.get(one.at);
    if (!other) continue;
    for (const fact of other.facts) if (one.items.includes(fact.id)) onMarks.push(toldOf(partOf(fact, year), one, entry.row, other));
    for (const record of one.page ?? []) onPages.push({ at: other.row, the: theBefore(other.row), ...record });
  }
  const takenAway = TOLD_AT[place]!.flatMap(({ at, takenAway }) => { const other = index.get(at); return other && takenAway && year >= takenAway.from ? takenAway.figures.map((one) => ({ at: other.row, the: theBefore(other.row), ...one })) : []; });
  const near = ownMark || group || told ? null : nearest([...onMarks, ...onPages.filter((one) => !one.of)], year, YEARS);
  return { ...none, told, takenAway, passed: near && near.state !== 'none' ? near.item : null, some: onPages.filter((one) => one.of && one.year <= year && year - one.year <= YEARS) };
}

/** Only what the other mark shows this year is told, so it reaches as far as it does there, and no further than a break. The figure stays on that mark. */
function toldAt(place: string, index: Map<string, Entry>, year: number): ToldBeside | null {
  const row = index.get(place)?.row;
  const told = (TOLD_AT[place] ?? []).flatMap((one): Told[] => {
    const entry = index.get(one.at);
    const parts = entry ? markOf(entry, index, year).parts.filter(({ item }) => one.items.includes(item)) : [];
    const people = parts.filter(({ basis }) => basis === 'people');
    const near = nearest(people.length > 0 ? people : parts, year, Infinity);
    if (!entry || !row || near.state === 'none') return [];
    const said = toldOf(near.item, one, row, entry);
    return [year <= (one.rivalUntil ?? -Infinity) ? { ...said, short: whenOf(near.item) } : said];
  });
  if (told.length === 0) return null;
  const lead = LEAD[place] ?? '';
  return { lead, told, label: lead + told.map(({ at, the, figure, short }) => `${short ?? figure}, on the mark of ${the}${at.name}`).join('; ') };
}

function toldOf(part: PeoplePart, { who = '', only = {}, shared }: Elsewhere, row: PlaceRow, { row: at, facts }: Entry): Told {
  const { item, year, basis } = part;
  // The record's own caution alone: that it counts "not everyone" on the island is no news on the page of these people.
  const warn = facts.find(({ id }) => id === item)?.warn;
  const figure = `${howMany(part)} ${NOUNS[basis].trim() || 'people'}${who}${only[item] ?? ''}, ${whenOf(part)}`;
  return { at, the: theBefore(at), item, year, figure, ...(shared && { alone: (/Maroons$|^(Ndyuka|Saramaka)$/.test(row.name) ? 'the ' : '') + row.name }), ...(warn && { warn }) };
}

const whenOf = (part: PeoplePart): string => `${wordsFor(part).join(' ')} ${part.year}${part.unread ? ` (${FOUND})` : ''}`;
/** Not before a name of several parts: `Tortola and the Virgin Islands`. */
export const theBefore = ({ name }: PlaceRow): string => (!/ and /.test(name) && /(islands|indies|bahamas)$/i.test(name) ? 'the ' : '');

// ---- A figure on a page that no mark draws in the year

/** Counts of a part of the people that stand on the page of the place alone: facts-map.json does not have them, and tests/unit/denials.test.tsx holds the words to the page file. */
const ON_PAGE: Record<string, { item: string; year: number; figure: string }[]> = {
  cuba: [{ item: 'cuba/obs/050', year: 1745, figure: '12,403 people, only Puerto Príncipe, counted in 1745' }],
  santo_domingo: [
    { item: 'santo_domingo/obs/030', year: 1764, figure: 'about 8,000 people, only Santiago and its district, estimated for 1764' },
    { item: 'santo_domingo/obs/031', year: 1789, figure: 'about 27,000 people, only Santiago and its district, estimated for 1789' },
  ],
  santo_domingo_city: [{ item: 'santo_domingo/obs/032', year: 1789, figure: '20,000 to 25,000 people, with the district around the city, estimated for 1789' }],
};
/** Counts of some of the people only, which stand on the page of a place for years without any figure for all: they are told, and the words still say that none was found. */
const SOME_ON_PAGE: Record<string, { item: string; year: number; reach?: [number, number]; figure: string }[]> = {
  saint_domingue: [{ item: 'saint_domingue/obs/046', year: 1802, reach: [1802, 1804], figure: 'about 290,000 workers on the plantations, estimated for 1802' }],
  turks_islands: [{ item: 'bermuda_bahamas/obs/050', year: 1776, figure: 'about 800 salt rakers, estimated for 1776' }],
};
const WHOM: Record<string, string> = { african_enslaved: 'enslaved people', african_free: 'free people of colour', african_all: 'Black people, enslaved and free', mixed: 'people of mixed descent', european: 'white people' };

/** Whether a record may speak for a year in which the map draws another in its place, or none. No further than a break, as on the page. */
const mayTell = ({ year: own, reach }: Pick<MapFact, 'year' | 'reach'>, year: number): boolean => Math.abs(own - year) <= YEARS && (!reach || (reach[0] <= year && year <= reach[1]));

/** What the page of the place tells for a year in which its mark has no figure, the nearest first: `about 4,000 people, estimated for 1674`. */
function onPage({ row, facts }: Entry, year: number): string | null {
  const able = facts.filter((fact) => fact.basis === 'people' && fact.metric === 'population' && range(fact) !== null && mayTell(fact, year));
  const own = [...able].sort((a, b) => Number(b.group === 'total') - Number(a.group === 'total')).map((fact) => {
    const part = partOf(fact, year);
    return { year: fact.year, figure: `${howMany(part)} ${WHOM[fact.group] ?? 'people'}${fact.scope === 'whole' ? '' : `, ${fact.scope}`}, ${whenOf(part)}` };
  });
  const near = nearest([...own, ...(ON_PAGE[row.id] ?? []).filter((one) => mayTell(one, year))], year, YEARS);
  return near.state === 'none' ? null : near.item.figure;
}

/**
 * The words of a mark without a figure. Where a page has one that may speak for the year, they say so, and for the year itself that no record was found:
 * `about 4,000 people, estimated for 1674, on their own page; for 1663 itself no record found`. The map goes on: "of how many people lived here".
 */
function withoutFigure(entry: Entry, index: Map<string, Entry>, year: number): Pick<PeopleMark, 'label' | 'elsewhere'> {
  const own = onPage(entry, year), none = `for ${year} itself no record found`;
  if (own) return { label: `${own}, on ${entry.row.kind === 'nation' ? 'their' : 'its'} own page; ${none}` };
  const wider = countedWith(entry, index, year, ({ facts }) => facts.filter((fact) => mayTell(fact, year)));
  if (wider) return { label: `${wider.label}; ${none}`, elsewhere: wider.with! };
  const some = nearest((SOME_ON_PAGE[entry.row.id] ?? []).filter((one) => mayTell(one, year)), year, YEARS);
  return { label: some.state === 'none' ? 'no record found' : `${some.item.figure}, on its own page; no record found` };
}

function takesIn({ id, place, scope }: MapFact, row: PlaceRow, names: string[]): boolean {
  if (LISTS[row.id]?.items.includes(id)) return true;
  if (names.some((name) => scope.includes(`without ${name}`))) return false;
  if (names.some((name) => scope.includes(name))) return true;
  // "only the walled town", "only people on the tax lists": it does not say that this place was in it. The towns stood on the main island.
  if (scope.startsWith('only ')) return row.kind === 'town' && MAIN_ISLAND.test(scope);
  return row.kind === 'town' || !SMALL_ISLANDS_APART.has(place) || WITH_SMALL_ISLANDS.test(scope);
}

// ---- Words

function withLabel(fact: MapFact, group: PlaceRow, row: PlaceRow): string {
  const { basis, scope, year, model } = fact;
  const [how, when] = wordsFor({ ...fact, model: undefined });
  const lists = LISTS[row.id];
  if (lists?.items.includes(fact.id)) return `${how} ${when} ${year}, ${lists.who}`;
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

/** `938`, `about 5,000` for what is not a count, and a range as a range. */
function howMany({ low, high, kind }: PeoplePart): string {
  const [least, most] = [low, high].map((n) => Math.round(n).toLocaleString('en-GB'));
  return low < high ? `${least} to ${most}` : `${kind === 'counted' ? '' : 'about '}${least}`;
}

function wordsFor({ kind, model }: Pick<MapFact, 'kind' | 'model'>): [how: string, when: string] {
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
