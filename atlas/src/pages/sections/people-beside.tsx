// What the page of a people and its card "In short" say of figures that stand under the name of another place. One text for both.
import type { ReactNode } from 'react';
import { type Beside, type Told, theBefore } from '../../map/layers/people.ts';
import type { PlaceRow } from '../../model/data.ts';
import { isList } from './within.tsx';

interface Says {
  year: number;
  /** The page has a figure of its own for the year, or owns up to one: then only what the mark says stands beside it. */
  own: boolean;
  openPlace: (id: string) => void;
  /** The words go on after "People: ". */
  lower?: boolean;
  /** Puts the mark of the source after a figure. The card has none: the passages are in the files of the other places. */
  cite?: (one: Told, words: ReactNode) => ReactNode;
}
/** What the page and its card say of figures for these people on other marks and pages, in the words of their own mark, or null where there is nothing to say. */
export function besideWords({ told, passed, some, takenAway, lists, members, places, together = [] }: Beside, { year, own, openPlace, lower, cite = (_, words) => words }: Says): ReactNode {
  const first = (text: string) => (lower ? text : text.charAt(0).toUpperCase() + text.slice(1));
  const link = ({ id, name }: PlaceRow, stop: string) => <span className="pg-keep"><button type="button" className="tbl-link" onClick={() => openPlace(id)}>{name}</button>{stop}</span>;
  const each = (all: Told[], on: 'mark' | 'page', begins = false) => all.map((one, i) => {
    const last = i === all.length - 1;
    return <span key={one.item}>{on === 'page' && last && i > 0 && 'and '}{cite(one, <>{begins && i === 0 ? first(one.figure) : one.figure}, on the {on} of {one.the}{link(one.at, last ? '.' : ';')}</>)}{!last && ' '}</span>;
  });
  const counted = some.every(({ figure }) => figure.includes(', counted in ')), [is, count] = some.length > 1 ? ['are', counted ? 'counts of' : 'figures for'] : ['is', counted ? 'a count of' : 'a figure for'];
  const counts = some.length > 0 && <> There {is} {told || passed ? 'also' : 'only'} {count} {some[0]!.of}: {each(some, 'page')}</>;
  if (told) return <>{told.lead && first(told.lead)}{each(told.told, 'mark', !told.lead)}{counts}</>;
  if (places) {
    if (places.length === 0) return null;
    const between = places.length > 1 && places.some(({ name }) => isList(name)) ? ';' : ',';
    const pages = <>There {places.length > 1 ? 'are records on the pages' : 'is a record on the page'} of {places.map((row, i) =>
      <span key={row.id}>{theBefore(row)}{link(row, i === places.length - 1 ? '.' : i < places.length - 2 ? between : between === ';' ? '; and' : ' and')}{i < places.length - 1 && ' '}</span>)}{together.map((row) => <span key={row.id}> The page of {theBefore(row)}{link(row, '')} has a record of some of them together.</span>)}</>;
    return own ? pages : <>{first('no figure for all of these places together was found')} within twelve years of {year}. {pages}</>;
  }
  if (own) return null;
  if (lists) return <>{first(lists.label)}. {lists.more}: see {link(lists.at, '.')}</>;
  const none = first('no record found of how many they were');
  if (members) return <>{none} in all within twelve years of {year}.{members.length > 0 && <> There are figures for {members.length > 1 ? 'some of them on their own pages' : 'one people among them, on its own page'}: {members.map((row, i) =>
    <span key={row.id}>{link(row, i === members.length - 1 ? '.' : i === members.length - 2 ? ' and' : ',')}{i < members.length - 1 && ' '}</span>)}</>}</>;
  if (takenAway.length > 0) return <>{none} within twelve years of {year}. {takenAway.length === 2 ? 'Two estimates say' : 'An estimate says'} how many were taken away as captives: {takenAway.map((one, i) =>
    <span key={one.item}>{i > 0 && '; and '}{cite(one, one.figure)}</span>)}. {takenAway.length > 1 && 'They are rival figures for the same raids, never to be added up. '}{takenAway.length > 1 ? 'Both are' : 'It is'} on the page of {takenAway[0]!.the}{link(takenAway[0]!.at, '.')}</>;
  if (!passed && !counts) return null;
  return <>{none} in {year}.{passed && <> The nearest figure that counts them{counts && ' all'}, {cite(passed, <>{passed.figure},</>)} does not stand for this year; it is on the page of {passed.the}{link(passed.at, '.')}</>}{counts}</>;
}
