// Who held each area in a year, and who only claimed it. Pure: the compiled files in, marks out.
import type { AtlasData } from '../../data/load.ts';
import type { AreaProperties, Holding, PlaceRow } from '../../model/data.ts';
import type { LandMark } from '../marks.ts';

type Kind = LandMark['holderKind'];
export interface Holder {
  kind: Kind;
  /** Ready to print inside a sentence: "the Kalinago". */
  name: string;
}

const EMPIRES = new Set(['england', 'france', 'spain', 'netherlands', 'denmark', 'sweden']);
/** England and Scotland became one kingdom in this year. */
const UNION = 1707;

/** Places whose name does not read well inside a sentence with "the" before it, or is spelled otherwise in the notes printed beside it. */
const WORDS: Record<string, string> = {
  accompong: 'the Maroons of Accompong',
  kalina: 'the Kali’na',
  lucayan: 'the Lucayan people',
  netherlands: 'the Netherlands',
  taino: 'the Taíno',
};

/**
 * Every holder that is no place of the atlas, read one by one with the notes of its rows. `other` is for all who were neither an
 * empire, a Native nation nor a Maroon community: rebel armies, new governments, small states, orders, settlers and pirates.
 * The free Black communities of Jamaica count as Maroon: they had left slavery for the hills and held them against the English.
 */
export const NO_PLACE: Record<string, Holder> = {
  'Amina rebels': { kind: 'other', name: 'the Amina rebels' },
  Aricaret: { kind: 'nation', name: 'the Aricaret' },
  'Armies of the revolution of 1791': { kind: 'other', name: 'the armies of the revolution of 1791' },
  'Armies of the war of independence': { kind: 'other', name: 'the armies of the war of independence' },
  'Berbice rebels': { kind: 'other', name: 'the Berbice rebels' },
  Caquetío: { kind: 'nation', name: 'the Caquetío' },
  'Castaways from the Sea Venture': { kind: 'other', name: 'castaways from the Sea Venture' },
  Courland: { kind: 'other', name: 'Courland' },
  'Dessalines’s government in Haiti': { kind: 'other', name: 'Dessalines’s government in Haiti' },
  'Free Black communities of Jamaica': { kind: 'maroon', name: 'the free Black communities of Jamaica' },
  'French and English freebooters': { kind: 'other', name: 'French and English freebooters' },
  'French settlers': { kind: 'other', name: 'French settlers' },
  'Hunters and freebooters': { kind: 'other', name: 'hunters and freebooters' },
  'Insurgents led by Julien Fédon': { kind: 'other', name: 'the insurgents led by Julien Fédon' },
  'Knights of Malta': { kind: 'other', name: 'the Knights of Malta' },
  'Native nations of Trinidad': { kind: 'nation', name: 'the Native nations of Trinidad' },
  'Native nations of the Demerara': { kind: 'nation', name: 'the Native nations of the Demerara' },
  'Native people of Ay-Ay': { kind: 'nation', name: 'the Native people of Ay-Ay' },
  'Native people of Barbados': { kind: 'nation', name: 'the Native people of Barbados' },
  'Pirates of New Providence': { kind: 'other', name: 'the pirates of New Providence' },
  'Provisional council under Magloire Pélage': { kind: 'other', name: 'the provisional council under Magloire Pélage' },
  'The army in the woods': { kind: 'other', name: 'the army in the woods' },
  'Toussaint Louverture’s government': { kind: 'other', name: 'Toussaint Louverture’s government' },
  Warao: { kind: 'nation', name: 'the Warao' },
};

/**
 * The rows with nobody as holder whose note says that the place was empty, by area and first year. The other four do not say so:
 * settlers lived in the Bahamas and on St Croix, Barbados was only "largely empty", and New Providence was burned, not left.
 * A row that is not here reads "no record says who held it" until someone has read its note.
 */
const EMPTY = new Set([
  'anguilla 1689', 'bermuda 1492', 'caicos 1520', 'cayman_islands 1492', 'eleuthera 1520', 'new_providence 1520', 'st_barthelemy 1656',
  'st_martin_french 1690', 'st_martin_french 1745', 'tobago 1667', 'tobago 1673', 'tortuga 1655', 'turks_islands 1520',
]);

/** Of those, the islands that were empty because the Lucayan people had been taken away. The map prints the label alone, so the label says it. */
const TAKEN = new Set(['caicos 1520', 'eleuthera 1520', 'new_providence 1520', 'turks_islands 1520']);

/**
 * The rows of shared ground whose holders come first where the order in `first` would put someone else there: by area, first year and
 * holder, read one by one from the notes. They held most of the ground; where that changed within the year, the later comes first.
 */
export const LEAD = new Set([
  // The rebels "soon held almost all the colony", the Dutch only a corner.
  'berbice 1763 Berbice rebels',
  // The Taíno "held most of the island" while Spanish troops hunted them.
  'cuba 1511 taino',
  // The insurgents "held most of the island for over a year", the British the main town.
  'grenada 1795 Insurgents led by Julien Fédon',
  // Our reading: the English had the town, and the Spaniards "held out in the country".
  'jamaica 1655 england',
  // France took "most of the colony" from February and held it until the rising of October, so it comes first for the year as a whole.
  // Toussaint Louverture laid down his arms on 1 May.
  'saint_domingue 1802 france',
  // The French "lost it all again": the open country from the summer, then the coast towns.
  'saint_domingue 1803 Armies of the war of independence',
  // The rebels "held most of the island" from 23 November.
  'st_john 1733 Amina rebels',
  // Divided as it had been before 1666, when England came first, and as it was again from 1699.
  'st_kitts 1671 england',
  // Our reading: the British took Morne Fortuné on 4 April, and the French side fought on "from the woods".
  'st_lucia 1794 england',
  // Britain held "Kingstown and the forts close to it". The Garifuna reached the hills above the town.
  'st_vincent 1795 garifuna',
  // "The shape is far larger" than the English post of 1630 and the French settlement of 1640. These three nations held the rest.
  'suriname 1492 kalina', 'suriname 1492 lokono', 'suriname 1492 Warao',
  // The island's own peoples "held nearly all of it at first". Spain had one town.
  'trinidad 1591 Native nations of Trinidad',
]);

/**
 * Places whose own rows speak only for the rest of their ground, because islands in them are places with rows of their own: those islands, the
 * chief one first. The page tells of each island and then of the rest. St Martin needs no entry: each of its two parts is an area of its page.
 */
export const APART: Record<string, readonly string[]> = { bahamas: ['new_providence', 'eleuthera'] };

/**
 * The marks whose holders stand under the name of a place on the map, `area` being its own ground: of the Bahamas one holder alone, that of the first
 * part that had one, and their own mark, which says that none is known, only where no part had one. Of St Martin both parts, also where the
 * holder of one is not known, but not a part where nobody lived.
 */
export function underName(place: string, area: string, heldAt: (area: string) => LandMark | undefined): LandMark[] {
  const parts = place === 'st_martin' ? ['st_martin_french', 'st_martin_dutch'] : [...(APART[place] ?? []), area];
  const own = heldAt(area), marks = parts.flatMap((part) => heldAt(part) ?? []), held = marks.filter(({ holder }) => holder !== null);
  if (APART[place] && held.length > 0) return held.slice(0, 1);
  const told = APART[place] ? [] : marks.filter(({ holderName }) => holderName !== 'nobody');
  return told.length > 0 ? told : own ? [own] : [];
}

interface HeldRow extends Holding {
  /** First year of the unbroken run of rows in which this holder held the area. */
  since: number;
}
interface Ground {
  area: AreaProperties;
  held: HeldRow[];
  claims: Holding[];
}
interface Index {
  grounds: Ground[];
  places: Map<string, PlaceRow>;
}

/** One index for each set of loaded files, made at the first call, so that moving the slider only looks things up. */
const indexes = new WeakMap<AtlasData, Index>();
function indexOf(data: AtlasData): Index {
  const known = indexes.get(data);
  if (known) return known;
  const grounds = new Map<string, Ground>(data.areas.features.map(({ properties }) => {
    const name = APART[properties.area] ? `The rest of ${properties.name.replace(/^The /, 'the ')}` : properties.name;
    return [properties.area, { area: { ...properties, name }, held: [], claims: [] }];
  }));
  for (const row of [...data.holdings.rows].sort((a, b) => a.from - b.from)) {
    const ground = grounds.get(row.area);
    if (row.level === 'claimed') ground?.claims.push(row);
    else if (ground) {
      const before = ground.held.findLast((r) => r.holder === row.holder && r.to >= row.from - 1);
      ground.held.push({ ...row, since: before?.since ?? row.from });
    }
  }
  const index = { grounds: [...grounds.values()], places: new Map(data.places.map((p) => [p.id, p])) };
  indexes.set(data, index);
  return index;
}

/** The kind of a holder and the words to print for it in a year. */
export const nameOf = (data: AtlasData, holder: string, year: number): Holder => named(indexOf(data).places, holder, year);

function named(places: Index['places'], holder: string, year: number): Holder {
  const place = places.get(holder);
  if (!place) return NO_PLACE[holder] ?? { kind: 'other', name: holder };
  if (EMPIRES.has(holder)) return { kind: 'empire', name: holder === 'england' && year >= UNION ? 'Britain' : (WORDS[holder] ?? place.name) };
  if (place.kind !== 'nation') return { kind: 'other', name: place.name };
  return { kind: place.partOf === 'maroons' ? 'maroon' : 'nation', name: WORDS[holder] ?? `the ${place.name}` };
}

export function view(data: AtlasData, year: number): LandMark[] {
  const { grounds, places } = indexOf(data);
  const now = (row: Holding): boolean => row.from <= year && year <= row.to;
  return grounds.flatMap(({ area, held, claims }) => {
    const holders = holding(held.filter(now)).map((row) => ({ row, ...named(places, row.holder, year) })).sort(first);
    // Rows run in order of their first year, so where two claims by one claimant meet, the later one is kept.
    const claimants = new Map(claims.filter((row) => now(row) && !holders.some((h) => h.row.holder === row.holder)).map((row) => [row.holder, row]));
    const marks = holders.length > 0 ? [heldMark(area, holders, year)] : [];
    return [...marks, ...[...claimants.values()].map((row) => claimMark(area, row, named(places, row.holder, year)))];
  });
}

/** The rows that hold in a year. Where one ends in the year in which the next begins, the one that begins wins, unless they are shared. */
function holding(rows: HeldRow[]): HeldRow[] {
  const newest = rows.at(-1);
  if (rows.length < 2 || !newest) return rows;
  const alone = rows.find((row) => row.from === newest.from && !row.shared);
  return alone ? [alone] : rows.filter((row) => row.shared);
}

/** Whether this holder held the area in a year, alone or with others. A claim is not enough. */
export const isHeldBy = (data: AtlasData, area: string, holder: string, year: number): boolean =>
  holding(indexOf(data).grounds.find((ground) => ground.area.area === area)?.held.filter((row) => row.from <= year && year <= row.to) ?? []).some((row) => row.holder === holder);

type HeldBy = Holder & { row: HeldRow };
const leads = (row: Holding): boolean => LEAD.has(`${row.area} ${row.from} ${row.holder}`);
/**
 * Who comes first on shared ground, and so gives the mark its holder and the map its colour: those in LEAD, then one that is
 * documented before one that is inferred, then the one that had been there longer, then by name. The label names them all.
 */
const first = (a: HeldBy, b: HeldBy): number =>
  Number(leads(b.row)) - Number(leads(a.row)) || Number(a.row.level === 'inferred') - Number(b.row.level === 'inferred') || a.row.since - b.row.since || (a.name < b.name ? -1 : 1);

function heldMark(area: AreaProperties, holders: HeldBy[], year: number): LandMark {
  const { row, kind, name } = holders[0]!;
  const nobody = row.holder === 'none' || row.holder === 'unknown' ? row.holder : null;
  const key = `${row.area} ${row.from}`;
  const empty = nobody === 'none' && EMPTY.has(key);
  // A place that was emptied in a year had people in it until then.
  const since = TAKEN.has(key) ? ' after the Lucayan people were taken' : year === row.from && year > 1492 ? ' by the end of the year' : '';
  const words = empty ? `${likely(row)}nobody lived here${since}`
    : nobody ? 'no record says who held it' : heldBy(holders.map((h) => ({ name: h.name, sure: h.row.level === 'documented' })));
  return {
    area: area.area,
    name: area.name,
    holder: nobody ? null : row.holder,
    holderKind: nobody ?? kind,
    holderName: empty ? 'nobody' : nobody ? 'not known' : name,
    level: row.level,
    edge: row.level === 'inferred' || area.approximate ? 'soft' : 'firm',
    ...(holders.length > 1 && { shared: true as const }),
    ...(area.approximate && { approximate: true as const }),
    note: unique(holders.map((h) => h.row.note)).join(' '),
    cites: unique(holders.flatMap((h) => h.row.cites)),
    label: `${area.name}: ${words}`,
  };
}

function claimMark(area: AreaProperties, row: Holding, { kind, name }: Holder): LandMark {
  return {
    area: area.area,
    name: area.name,
    holder: row.holder,
    holderKind: kind,
    holderName: name,
    level: 'claimed',
    edge: 'dashed',
    ...(area.approximate && { approximate: true as const }),
    note: row.note,
    cites: row.cites,
    label: `${area.name}: claimed but not held by ${name}`,
  };
}

const unique = (items: string[]): string[] => [...new Set(items)];
const likely = (row: Holding): string => (row.level === 'inferred' ? 'probably ' : '');

/** "held by X", "held partly by X and probably partly by Y", "probably held partly by X, partly by Y and partly by Z". */
export function heldBy(holders: { name: string; sure: boolean }[]): string {
  const none = holders.every((h) => !h.sure);
  const start = none ? 'probably held' : 'held';
  if (holders.length === 1) return `${start} by ${holders[0]!.name}`;
  const parts = holders.map((h) => `${h.sure || none ? '' : 'probably '}partly by ${h.name}`);
  return `${start} ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}
