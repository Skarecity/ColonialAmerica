// What the pages of the places within this one hold for a year. A section that finds nothing of its own leads there, and never says that no record was found beside one of them.
import { Fragment } from 'react';
import type { Beside } from '../../map/layers/people.ts';
import type { PlaceFile, PlaceRow, Within } from '../../model/data.ts';
import type { SectionProps } from '../types.ts';
import { the, toldWithin } from './trade-ribbons.ts';

/** The places within this one whose own page has a record of this kind for the year. A place stands for those within it. */
export function placesWith(file: PlaceFile, year: number, what: Within, partOf: (id: string) => string | undefined, trade: ('from' | 'to' | 'made')[] = []): string[] {
  const found = new Set((file.within ?? []).filter((row) => row.what === what && row.of.some(([from, to]) => from <= year && year <= to)).map(({ place }) => place));
  for (const id of toldWithin(file, year, trade, partOf, 'of')) found.add(id);
  const inOneOf = (id: string | undefined): boolean => id !== undefined && (found.has(id) || inOneOf(partOf(id)));
  return [...found].filter((id) => !inOneOf(partOf(id)));
}

/** The same, with the places and groups within a group of islands whose page tells a figure of theirs that no mark shows. */
export function withTheirPages(beside: Beside, file: PlaceFile, year: number, placeOf: SectionProps['placeOf']): Beside {
  if (!beside.places) return beside;
  const partOf = (id: string) => placeOf(id)?.partOf, there = new Set(beside.places.map(({ id }) => id));
  const isIn = (id: string | undefined): boolean => id !== undefined && (there.has(id) || isIn(partOf(id)));
  const more = placesWith(file, year, 'people', partOf).filter((id) => !isIn(id)).flatMap((id) => placeOf(id) ?? []);
  const holdsOne = ({ id }: PlaceRow): boolean => beside.places!.some((row) => { for (let up = row.partOf; up !== undefined; up = partOf(up)) if (up === id) return true; return false; });
  return { ...beside, places: [...beside.places, ...more.filter((row) => !holdsOne(row))], together: more.filter(holdsOne) };
}

/** `There are records for that year on the pages of Guadeloupe and Martinique.`, or nothing. */
export function OnTheirPages({ file, year, what, when = 'for that year', placeOf, ...links }: { file: PlaceFile; year: number; what: Within; when?: string } & Links & Pick<SectionProps, 'placeOf'>) {
  const ids = placesWith(file, year, what, (id) => placeOf(id)?.partOf);
  return ids.length === 0 ? null : <> There {ids.length > 1 ? 'are records' : 'is a record'} {when} on the page{ids.length > 1 && 's'} of <Places ids={ids} mark="." {...links} /></>;
}

export type Links = Pick<SectionProps, 'nameOf' | 'openPlace'>;
/** A name that holds several places. In a list of names a semicolon parts it from the others. */
export const isList = (name: string): boolean => /,| and /.test(name);

/** Places in a sentence, each a way to its page, which opens at the same year. `mark` ends the list. No comma or stop is free to begin a line: as in PlaceLink, a long
 *  name, which may break over two lines, takes it inside. */
export function Places({ ids, mark, nameOf, openPlace }: Links & { ids: string[]; mark: string }) {
  const names = ids.map((id) => the(nameOf(id)));
  // One name is itself a list: "Dominica, St Lucia, St Vincent, Grenada and Tobago", "Martinique and Guadeloupe".
  const between = names.length > 1 && names.some(isList) ? ';' : ',';
  return <>{names.map((name, i) => {
    const stop = i === ids.length - 1 ? mark : i === ids.length - 2 && between === ',' ? '' : between;
    const long = name.length > 28;
    return <Fragment key={ids[i]}>{i > 0 && (i === ids.length - 1 ? ' and ' : ' ')}<span className={long ? undefined : 'pg-keep'}><button type="button" className="tbl-link" onClick={() => openPlace(ids[i]!)}>{name}{long && stop}</button>{!long && stop}</span></Fragment>;
  })}</>;
}
