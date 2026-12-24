// Find a place by any name it has had. The field shows only the name the atlas prints, whichever name was typed.
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { PlaceRow } from '../model/data.ts';
import { useAtlas } from './state.ts';
import './Search.css';

const MOST = 8;

/** Places that have a page to open. */
export const canOpen = (place: PlaceRow) => place.built || place.partial === true;

/** One spelling for everything typed or stored: no accents, capitals or marks, `St` written out, and no `The` in front. */
export function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replaceAll('ʉ', 'u').replace(/['’‘ʼ:]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/\b(st|sainte)\b/g, 'saint')
    .replace(/^the( |$)/, '');
}

/** 0: the name begins with the words. 1: a later word of it does. 2 and 3: the same for its other names. */
function rank(place: PlaceRow, words: string): number | null {
  const at = (name: string) => ` ${plain(name)}`.indexOf(` ${words}`);
  const name = at(place.name);
  if (name >= 0) return name === 0 ? 0 : 1;
  const others = (place.also ?? []).map(at).filter((found) => found >= 0);
  if (others.length === 0) return null;
  return others.includes(0) ? 2 : 3;
}

/** Every place that fits, best first. Those that cannot be opened yet come after all the others. */
export function findPlaces(places: readonly PlaceRow[], typed: string): PlaceRow[] {
  const words = plain(typed);
  if (!words) return [];
  return places
    .map((place) => ({ place, rank: rank(place, words) }))
    .filter((row): row is { place: PlaceRow; rank: number } => row.rank !== null)
    .sort((a, b) => Number(canOpen(b.place)) - Number(canOpen(a.place)) || a.rank - b.rank || a.place.name.localeCompare(b.place.name, 'en'))
    .map((row) => row.place);
}

/** Where the four kinds of the data would say something untrue: an island that was never a colony by itself, a group, a trading post. */
const WORDS: Record<string, string> = {
  accompong: 'Maroon town', charles_town_maroons: 'Maroon town', moore_town: 'Maroon town', san_basilio: 'Maroon town',
  trelawny_town: 'Maroon town', yanga: 'Maroon town', maroons: 'Maroon communities',
  african_origins: 'African societies', ndongo_matamba: 'African states',
  aruba: 'island', baliceaux: 'island', barbuda: 'island', bequia: 'island', bonaire: 'island', carriacou: 'island',
  cubagua: 'island', eleuthera: 'island', les_saintes: 'islands', margarita: 'island', marie_galante: 'island',
  new_providence: 'island', roatan: 'island', tortuga: 'island', turks_islands: 'islands',
  west_indies: 'islands', atlantic_islands: 'islands',
  british_north_america_after_1783: 'colonies', dutch_guianas: 'colonies', foreign_caribbean: 'colonies',
  new_england: 'colonies, later states', chesapeake: 'colonies, later states', carolinas_georgia: 'colonies, later states',
  carolina: 'colony', new_spain: 'colony', belize: 'settlement', mosquito_shore: 'settlements',
  choco: 'region', guarani_missions: 'mission towns', york_factory: 'trading post',
  europe: 'region', northern_europe: 'region', mediterranean: 'region', manila: 'town',
};

/** The colonies that declared independence in 1776. */
const THIRTEEN = new Set([
  'new_hampshire', 'massachusetts', 'rhode_island', 'connecticut', 'new_york', 'new_jersey', 'pennsylvania', 'delaware', 'maryland',
  'virginia', 'north_carolina', 'south_carolina', 'georgia',
]);

/** What a place is, and what it is part of: `Town · Barbados`. */
export function whatItIs(place: PlaceRow, places: readonly PlaceRow[]): string {
  // The data files the whole island under the Dutch ones. France and the Netherlands divided it in 1648.
  if (place.id === 'st_martin') return 'Island, part French and part Dutch';

  const parentOf = (child: PlaceRow) => places.find((other) => other.id === child.partOf);
  const parent = parentOf(place);
  const inAfrica = parent?.id === 'african_origins' || parent?.partOf === 'african_origins';
  const holds = (kind: PlaceRow['kind']) => places.some((other) => other.partOf === place.id && other.kind === kind);

  let what: string = place.kind;
  if (place.kind === 'nation') {
    if (parent?.id === 'maroons') what = 'Maroon community';
    else if (inAfrica) what = 'African state';
    else what = holds('nation') || /(nations|peoples)$/.test(place.name) ? 'Native nations' : 'Native nation';
  } else if (place.kind === 'partner') what = inAfrica ? 'region of Africa' : 'country';
  else if (place.kind === 'colony') {
    if (parent?.id === 'united_states') what = 'region, later a state';
    else if (THIRTEEN.has(place.id)) what = 'colony, later a state';
    else if (place.page === 'card' && holds('colony')) what = 'colonies';
  }
  what = WORDS[place.id] ?? what;
  what = what[0]!.toUpperCase() + what.slice(1);

  // `Trinidad` is told nothing by `Puerto Rico and Trinidad`, so it says what that is part of.
  const own = place.name.replace(/ communities$/, '');
  let whole = parent;
  while (whole?.name.includes(own)) whole = parentOf(whole);
  // These two only gather places of one sort, and the word before has said which.
  return whole && whole.id !== 'maroons' && whole.id !== 'african_origins' ? `${what} · ${whole.name}` : what;
}

interface ResultsProps {
  id: string;
  places: readonly PlaceRow[];
  found: readonly PlaceRow[];
  active: number;
  onPoint?: (index: number) => void;
  onChoose?: (place: PlaceRow) => void;
}

/** The list under the field. */
export function Results({ id, places, found, active, onPoint, onChoose }: ResultsProps) {
  return (
    <ul className="tbl-found-list" role="listbox" id={id} aria-label="Places found">
      {found.slice(0, MOST).map((place, index) => (
        <li
          key={place.id}
          id={`${id}-${index}`}
          className="tbl-found-place"
          role="option"
          aria-selected={index === active}
          aria-disabled={canOpen(place) ? undefined : true}
          // Read out with a pause between the parts, which otherwise run together.
          aria-label={[place.name, whatItIs(place, places).replace(' · ', ', '), canOpen(place) ? '' : 'not in this atlas yet'].filter(Boolean).join(', ')}
          onMouseMove={() => onPoint?.(index)}
          onClick={() => onChoose?.(place)}
        >
          <b>{place.name}</b>{' '}
          <span className="tbl-found-what">{whatItIs(place, places)}</span>
          {!canOpen(place) && <>{' '}<span className="tbl-found-later">not in this atlas yet</span></>}
        </li>
      ))}
    </ul>
  );
}

/** Whether the reader is writing somewhere, so that a typed `/` belongs there. A slider or a tick box is not a place to write. */
function isWriting(element: Element | null): boolean {
  if (element instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'range', 'reset', 'submit'].includes(element.type);
  return element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement || (element instanceof HTMLElement && element.isContentEditable);
}

export function Search({ places }: { places: PlaceRow[] }) {
  const { open } = useAtlas();
  const [typed, setTyped] = useState('');
  const [active, setActive] = useState(0);
  const [inUse, setInUse] = useState(false);
  /** On a phone: the field is out, over the title. Wider screens always show it. */
  const [out, setOut] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const list = `${id}-list`;

  const words = plain(typed);
  const found = inUse && words ? findPlaces(places, typed) : [];
  const shown = Math.min(found.length, MOST);

  function enter() {
    // At once, because a phone opens its keyboard only for a field that gets the cursor during the tap itself.
    flushSync(() => setOut(true));
    field.current?.focus();
    field.current?.select();
  }

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented || isWriting(document.activeElement)) return;
      event.preventDefault();
      enter();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (shown > 0) document.getElementById(`${list}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, shown, list]);

  /** Puts the field away. The cursor goes back to the button on a phone, where the field is no longer there to hold it. */
  function leave() {
    flushSync(() => setOut(false));
    field.current?.blur();
    button.current?.focus();
  }

  function choose(place: PlaceRow | undefined) {
    if (!place || !canOpen(place)) return;
    setTyped('');
    // On a phone the field goes away, and its button is what the page gives the cursor back to when it closes.
    if (button.current?.offsetParent) leave();
    // The page takes the cursor as it opens. One that was open already does not, so it is put there.
    flushSync(() => open(place.id));
    document.querySelector<HTMLElement>('.tbl-page h2')?.focus({ preventScroll: true });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && shown > 0) {
      setActive((active + (event.key === 'ArrowDown' ? 1 : -1) + shown) % shown);
    } else if (event.key === 'Enter') {
      choose(found[active]);
    } else if (event.key === 'Escape') {
      // This Escape is for the field, not for the page that is open beside it.
      event.stopPropagation();
      if (typed) setTyped('');
      else leave();
    } else return;
    event.preventDefault();
  }

  return (
    <div className="tbl-search" role="search" data-out={out}>
      <button
        ref={button}
        type="button"
        className="tbl-search-button"
        aria-expanded={out}
        aria-controls={id}
        // Keeps the cursor in the field until the tap is done. Otherwise the field would close first and this tap open it again.
        onMouseDown={(event) => { if (out) event.preventDefault(); }}
        onClick={() => (out ? leave() : enter())}
      >
        {out ? 'Close' : 'Search'}
      </button>
      <div className="tbl-search-field" id={id}>
        <input
          ref={field}
          type="text"
          role="combobox"
          aria-label="Find a place"
          aria-autocomplete="list"
          aria-expanded={shown > 0}
          aria-controls={shown > 0 ? list : undefined}
          aria-activedescendant={shown > 0 ? `${list}-${active}` : undefined}
          aria-keyshortcuts="/"
          placeholder="Find a place"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          value={typed}
          onChange={(event) => { setTyped(event.target.value); setActive(0); }}
          onKeyDown={onKeyDown}
          onFocus={() => setInUse(true)}
          onBlur={() => { setInUse(false); setOut(false); }}
        />
        <kbd aria-hidden="true">/</kbd>
        {/* A press on the list leaves the cursor in the field. */}
        <div className="tbl-found" onMouseDown={(event) => event.preventDefault()}>
          {shown > 0 && <Results id={list} places={places} found={found} active={active} onPoint={setActive} onChoose={choose} />}
          <p role="status">
            {inUse && words && shown === 0 && 'no place of that name in the atlas'}
            {found.length > MOST && `the first ${MOST} of ${found.length}: type more of the name`}
          </p>
        </div>
      </div>
    </div>
  );
}
