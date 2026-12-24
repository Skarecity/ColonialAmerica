// Who held the ground of a place in a year, from holdings.json: for the head of the page and for its part "Rule from Europe". No React here.
import type { AtlasData } from '../data/load.ts';
import * as land from '../map/layers/land.ts';
import type { LandMark } from '../map/marks.ts';
import type { PlaceRow } from '../model/data.ts';
import { listed, withArticle } from './sections/people-chart.ts';

/** `id` is the holder as holdings.json writes it: the id of a place, or words. */
export interface Owner { id: string; kind: land.Holder['kind']; name: string; sure: boolean }
/** An area as the map marks it, with everyone whom its label names. An area may have more than one mark: a claim beside a holder. */
export interface Ground {
  mark: LandMark;
  owners: Owner[];
  /** Of a place in parts: the rows of all of them say the same, so this one speaks for the whole place. */
  whole?: true;
}

type Find = (id: string) => PlaceRow | undefined;
const pageOf = (data: AtlasData, area: string) => data.holdings.pages[area] ?? area;

/** The marks of all areas in a year, by area. */
function marked(data: AtlasData, year: number): Ground[] {
  return land.view(data, year).map((mark) => {
    const rows = mark.level === 'claimed' ? [] : data.holdings.rows.filter((row) => row.area === mark.area && row.level !== 'claimed' && row.from <= year && year <= row.to);
    // Where one holder gives way to the next within the year, the label names only the next, so whoever is not in it is left out.
    const owners = [...new Set(rows.map(({ holder }) => holder))].filter((id) => id !== 'none' && id !== 'unknown')
      .map((id) => ({ id, ...land.nameOf(data, id, year), sure: rows.some((row) => row.holder === id && row.level === 'documented') }))
      .filter(({ name }) => mark.label.includes(name)).sort((a, b) => mark.label.indexOf(a.name) - mark.label.indexOf(b.name));
    return { mark, owners };
  });
}

/** What a mark says of its ground, without the name of it: `held by France`. */
export const wordsOf = ({ mark }: Ground): string => mark.label.slice(mark.name.length + 2);

/**
 * The ground of a place in parts: first the islands that are places of their own, then the rest. What the rows of all of them say alike, as of
 * the Lucayan people or of Spain’s claim, is said once. The page prints no note with a claim, so there the notes may differ.
 */
function inParts(all: Ground[], islands: readonly string[], rest: Ground[]): Ground[] {
  const grounds = [...islands.flatMap((id) => all.filter(({ mark }) => mark.area === id)), ...rest];
  const key = (ground: Ground) => `${wordsOf(ground)} ${ground.mark.level === 'claimed' ? '' : ground.mark.note}`;
  const alike = (ground: Ground) => grounds.filter((other) => key(other) === key(ground));
  return grounds.flatMap((ground): Ground[] => {
    const same = alike(ground);
    if (same.length <= islands.length) return [ground];
    return ground === same.at(-1) ? [{ ...ground, whole: true, mark: { ...ground.mark, cites: [...new Set(same.flatMap(({ mark }) => mark.cites))] } }] : [];
  });
}

export interface Held {
  /** The ground of the place itself, or of the island on which a town lies. Empty for a group of islands and for a nation. */
  own: Ground[];
  /** The place whose ground that is. */
  on: PlaceRow;
  /** For a place without ground of its own: that of the places within it. */
  within: Ground[];
}

export function heldIn(data: AtlasData, place: PlaceRow, year: number, find: Find): Held {
  const all = marked(data, year);
  // A place may be drawn as two areas (St Martin), or its own rows speak only for the rest of it (the Bahamas). A town lies on the ground of the
  // island it is part of.
  const of = (id: string) => {
    const ground = all.filter(({ mark: { area } }) => area === id || (data.holdings.pages[area] === id && area.startsWith(id)));
    const islands = land.APART[id];
    return islands ? inParts(all, islands, ground) : ground;
  };
  let on = place;
  while (of(on.id).length === 0 && place.kind === 'town' && on.partOf) {
    const next = find(on.partOf);
    if (!next) break;
    on = next;
  }
  const own = of(on.id);
  if (own.length > 0) return { own, on, within: [] };
  const inside = (id: string | undefined): boolean => id !== undefined && (id === place.id || inside(find(id)?.partOf));
  return { own, on: place, within: all.filter(({ mark: { area } }) => inside(find(pageOf(data, area))?.partOf)) };
}

/** Whether a holder has a page of its own, other than the one that is open. */
export const hasPage = (id: string, find: Find, here: string): boolean => { const row = find(id); return row !== undefined && id !== here && Boolean(row.built || row.partial); };

/** `Barbados was`, `the Leeward Islands were`. */
export const were = (name: string) => (/ and |(islands|indies|guianas|bahamas)$/i.test(name) ? 'were' : 'was');

/** What the page calls the ground of a place: a people or a Maroon community has a name of its own, which is no name for its land. */
export const groundOf = (place: PlaceRow) => (place.kind === 'nation' ? 'this' : withArticle(place.name));

/**
 * Whose land it was, where a holder is a Native nation or a Maroon community with a page of its own: "In 1700 Dominica was the land of the
 * Kalinago." Null where the data name no such holder. `it`: what to call the ground.
 */
export function whoseLand({ owners }: Ground, year: number, it: string, find: Find, here: string): { text: string; pages: string } | null {
  const theirs = owners.filter(({ id, kind }) => (kind === 'nation' || kind === 'maroon') && hasPage(id, find, here));
  if (theirs.length === 0) return null;
  const [sure, likely] = [theirs.filter((one) => one.sure), theirs.filter((one) => !one.sure)].map((some) => listed(some.map(({ name }) => name)));
  const whose = !sure ? `probably the land of ${likely}` : `the land of ${sure}${likely && `, and probably of ${likely}`}`;
  return { text: `In ${year} ${theirs.length < owners.length ? `part of ${it} was` : `${it} ${were(it)}`} ${whose}.`, pages: theirs.length > 1 ? 'Their pages tell more.' : 'Their page tells more.' };
}

/**
 * Holders that were no crown of the atlas and yet from Europe, or that held the place in the name of a country there, read one by one with
 * the notes of their rows: of these the page says only that they held it. Of all others that are neither a nation nor a crown (settlers whom
 * no country ruled, pirates, rebel armies, the government of Haiti) it says that no European country ruled.
 */
export const FOR_EUROPE = new Set(['Courland', 'Knights of Malta', 'Provisional council under Magloire Pélage', 'Toussaint Louverture’s government']);

/** What the link to that part and its heading are called. */
export const RULE = 'Rule from Europe';

/** Who ruled the place in the year, in one sentence, or null where the data do not say it for the whole of it. */
export function ruledBy({ own, on, within }: Held, year: number): { text: string; by: 'europe' | 'others' | 'unknown' } | null {
  const ground = (own.length > 0 ? own : within).filter(({ mark }) => mark.level !== 'claimed');
  const [name, owners] = [withArticle(on.name), ground.flatMap((one) => one.owners)];
  if (ground.length === 0) return null;
  const unknown = ground.filter(({ mark }) => mark.holder === null && mark.holderName !== 'nobody');
  if (!owners.some(({ kind, id }) => kind === 'empire' || FOR_EUROPE.has(id))) {
    if (unknown.length === 0) return { text: `No European country ruled ${name} in ${year}.`, by: 'others' };
    // Where nobody was found on some islands of a place and nobody is known to have held the rest, no part had a holder.
    return own.length > 0 && owners.length === 0 ? { text: `No record says who held ${name} in ${year}.`, by: 'unknown' } : null;
  }
  // The islands of a group often had two countries over them, each its own: their pages say which.
  if (own.length === 0) return null;
  const each = [...new Map(owners.map((owner) => [owner.id, { name: owner.name, sure: owners.some(({ id, sure }) => id === owner.id && sure) }])).values()];
  const words = each.length === 1 && ground.some((one) => one.owners.length === 0) ? `${each[0]!.sure ? '' : 'probably '}held in part by ${each[0]!.name}` : land.heldBy(each);
  return { text: `In ${year} ${name} ${were(name)} ${words}.`, by: 'europe' };
}
