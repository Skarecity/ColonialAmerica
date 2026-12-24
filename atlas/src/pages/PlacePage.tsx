// The page of a place: it loads the files, says who held the place and who lived there, and shows the sections in their order.
import { type ComponentType, type KeyboardEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import licences from '../../../curation/licences.json';
import { type AtlasData, loadAtlas, loadPlace } from '../data/load.ts';
import * as people from '../map/layers/people.ts';
import type { Economy, PageFact, PlaceFile, PlaceRow } from '../model/data.ts';
import { isUnread, lookOf } from '../model/rules.ts';
import { NARROW, useCovers, useNarrow } from '../ui/covers.ts';
import { atlas } from '../ui/state.ts';
import { Cited, SourceContext } from './cite.tsx';
import { type Ground, groundOf, hasPage, type Held, heldIn, RULE, whoseLand, wordsOf } from './held.ts';
import { otherTime } from './pictures.ts';
import { SceneView } from './SceneView.tsx';
import { Chapter, chapterOf } from './sections/Chapter.tsx';
import { Day } from './sections/Day.tsx';
import { Disputes } from './sections/Disputes.tsx';
import { SomeOf } from './sections/Figures.tsx';
import { MotherCountry } from './sections/MotherCountry.tsx';
import { someOf } from './sections/other-figures.ts';
import { People } from './sections/People.tsx';
import { besideWords } from './sections/people-beside.tsx';
import { cutOff, groupsOf, peopleOf, toldFor, who } from './sections/people-chart.ts';
import { Relations } from './sections/Relations.tsx';
import { Sources } from './sections/Sources.tsx';
import { Timeline } from './sections/Timeline.tsx';
import { Trade } from './sections/Trade.tsx';
import { asOne, hasGoodsIn, isGoods, measureName, tieNamesGoods } from './sections/trade-ribbons.ts';
import { Unknown } from './sections/Unknown.tsx';
import { Voices } from './sections/Voices.tsx';
import { OnTheirPages, Places, placesWith, withTheirPages } from './sections/within.tsx';
import { Work } from './sections/Work.tsx';
import { amount, itemsOf, KindMark, SourceDrawer, span } from './SourceDrawer.tsx';
import { goBack, KeepPlace, type Spot, spotOf } from './Spot.tsx';
import type { SectionProps, StoryFile } from './types.ts';
import './PlacePage.css';

const SECTIONS: { id: string; link: string; Part: ComponentType<SectionProps> }[] = [
  { id: 'people', link: 'People', Part: People },
  { id: 'work', link: 'Work', Part: Work },
  { id: 'day', link: 'A day here', Part: Day },
  { id: 'relations', link: 'Who dealt with whom', Part: Relations },
  { id: 'trade', link: 'Trade', Part: Trade },
  { id: 'mother-country', link: RULE, Part: MotherCountry },
  { id: 'voices', link: 'Voices', Part: Voices },
  { id: 'timeline', link: 'Timeline', Part: Timeline },
  { id: 'unknown', link: 'What we don’t know', Part: Unknown },
  { id: 'disputes', link: 'Disputes', Part: Disputes },
  { id: 'sources', link: 'Sources', Part: Sources },
];

// ---- What the page says at its head

type Shared = Omit<SectionProps, 'file' | 'story'>;
/** What stands before the name of a group inside a sentence: "the" for `French Caribbean`, nothing for `Bermuda and the Bahamas`. */
const article = (name: string) => (/^(?!The |.* and ).*(islands|indies|caribbean)$/i.test(name) ? 'the ' : '');

/** `mark`: the comma or full stop after the name, which would otherwise be free to begin the next line. `name`: where the sentence calls the place something else. */
function PlaceLink({ row, open, mark, name = row.name }: { row: PlaceRow; open: (id: string) => void; mark?: string; name?: string }) {
  // A long name may break over two lines, so its stop goes inside the link and cannot be left alone at the edge.
  const long = Boolean(mark) && name.length > 28;
  const link = <button type="button" className="tbl-link" onClick={() => open(row.id)}>{name}{long && mark}</button>;
  return mark && !long ? <span className="pg-keep">{link}{mark}</span> : link;
}

/** The words of the map on who held the ground, `held by the Kalinago.`, where each holder that has a page of its own leads to it. */
function HeldBy({ ground, here, placeOf, openPlace }: Pick<Shared, 'placeOf' | 'openPlace'> & { ground: Ground; here: string }) {
  const parts: ReactNode[] = [];
  let rest = `${wordsOf(ground)}.`;
  for (const { id, name } of ground.owners.filter((owner) => hasPage(owner.id, placeOf, here))) {
    const bare = name.replace(/^the /, '');
    const at = rest.indexOf(name) + name.length - bare.length;
    const stop = /^[.,]/.exec(rest.slice(at + bare.length))?.[0];
    parts.push(rest.slice(0, at), <PlaceLink key={id} row={placeOf(id)!} name={bare} open={openPlace} mark={stop} />);
    rest = rest.slice(at + bare.length + (stop?.length ?? 0));
  }
  return <>{parts}{rest}</>;
}

/** Who held the place in the year, in the words of the map, with the sources that this page has. */
function Holder({ place, data, year, known, held: { own, on }, placeOf, openPlace }: Shared & { place: PlaceRow; data: AtlasData; known: (item: string) => boolean; held: Held }) {
  if (own.length > 0) {
    const several = place.kind === 'town' || own.some(({ mark }) => mark.area !== own[0]!.mark.area);
    return <>{own.map((ground) => {
      const { mark } = ground, name = !several ? '' : ground.whole ? `All of ${groundOf(on)}` : mark.name;
      // `Eleuthera, held by Britain`, but `Eleuthera: no record says who held it`.
      const stop = /^(probably )?(held|claimed) /.test(wordsOf(ground)) ? ',' : ':';
      const whose = whoseLand(ground, year, several && !ground.whole ? 'it' : groundOf(on), placeOf, place.id);
      return (
        <p key={`${mark.area} ${mark.level} ${mark.holder}`} className="pg-holder">
          <Cited items={mark.cites.filter(known)} about={`who held ${ground.whole ? groundOf(on) : mark.name} in ${year}`}><strong>{year}:</strong> {name && `${name}${stop} `}<HeldBy ground={ground} here={place.id} placeOf={placeOf} openPlace={openPlace} /></Cited>
          {whose && <span className="pg-whose">{whose.text} {whose.pages}</span>}
          {mark.level !== 'claimed' && place.kind !== 'town' && <small>{mark.note}</small>}
        </p>
      );
    })}</>;
  }
  if (place.kind === 'nation') {
    const held = data.holdings.rows.filter((row) => row.holder === place.id && row.level !== 'claimed' && row.from <= year && year <= row.to);
    const rows = [...new Set(held.map(({ area }) => data.holdings.pages[area] ?? area))].flatMap((id) => placeOf(id) ?? [])
      // The ground of a town or a Maroon settlement was held long before the place was there.
      .filter(({ active }) => active[0] <= year && year <= active[1]);
    if (rows.length === 0) return null;
    return <p className="pg-holder"><Cited items={[...new Set(held.flatMap(({ cites }) => cites))].filter(known)} about={`the land they held in ${year}`}>
      <strong>{year}:</strong> held land, all or in part, on {rows.map((row, i) => <span key={row.id}>{i === 0 ? '' : i === rows.length - 1 ? ' and ' : ' '}<PlaceLink row={row} open={openPlace} mark={i < rows.length - 2 ? ',' : i === rows.length - 1 ? '.' : ''} /></span>)}
    </Cited></p>;
  }
  return null;
}

/** The places that this one is part of or takes in. Much is told only of a whole group of islands, on the page of the group. */
function Family({ place, data, placeOf, openPlace }: Shared & { place: PlaceRow; data: AtlasData }) {
  const group = place.partOf ? placeOf(place.partOf) : undefined;
  const parts = data.places.filter((row) => row.partOf === place.id && (row.built || row.partial));
  if (!group && parts.length === 0) return null;
  return <div className="pg-family">
    {group && place.id === 'st_martin' && <p>The Dutch part of the island belongs with {article(group.name)}<PlaceLink row={group} open={openPlace} mark="." /></p>}
    {group && place.id !== 'st_martin' && <p>Part of {article(group.name)}<PlaceLink row={group} open={openPlace} mark="." />{place.kind === 'colony' && (group.built || group.partial) && ` What the sources tell only of ${article(group.name)}${group.name.replace(/^The /, 'the ')} together is on that page.`}</p>}
    {parts.length > 0 && <p className="tbl-links"><span>{place.kind === 'nation' ? 'Their own pages:' : 'Within it:'}</span>{parts.map((row) => <PlaceLink key={row.id} row={row} open={openPlace} />)}</p>}
  </div>;
}

const SWATCHES: Record<string, string> = { african_enslaved: 'enslaved', african_free: 'freeOfColour', european: 'white', indigenous: 'native' };

/** Goods and trades of the year by rank. People are never listed with goods: the slave trade is told under People and Work. */
const ABOUT_PEOPLE = /captive|enslaved (africans|people (as|for))/i;
export function mainGoods(file: PlaceFile, year: number): Economy[] {
  const goods = file.economy.filter(({ commodity, yearFrom, yearTo }) => !ABOUT_PEOPLE.test(commodity) && yearFrom <= year && year <= yearTo);
  return goods.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)).slice(0, 3);
}

/**
 * The people of the card: the same records that the People section tells for the year, in the order of the map. Men able to fight,
 * households and people on tax lists come from the map's own choice, for that section only lists them.
 */
export function cardPeople(file: PlaceFile, year: number, onMap: string[]): PageFact[] {
  const told = toldFor(peopleOf(file).rows, year).flatMap(({ facts }) => facts);
  return [...groupsOf(told).flatMap((group) => told.filter((fact) => fact.group === group)), ...file.facts.filter(({ id, basis }) => basis !== 'people' && onMap.includes(id))];
}

/** Whether goods of the year stand under Trade in a figure for this place and others together. */
const goodsWithOthers = (file: PlaceFile, year: number): boolean =>
  (file.countedWith ?? []).some(({ of, way, years }) => years[0] <= year && year <= years[1] && (way ? isGoods(of) : measureName(of) !== null));

/** What a place without a written page shows first: its people, its goods, and how far the work on it has come. */
function Card({ file, data, year, placeOf, openPlace }: Shared & { file: PlaceFile; data: AtlasData }) {
  const { place } = file;
  const mark = useMemo(() => people.view(data, year).find((m) => m.place === place.id), [data, year, place.id]);
  const facts = useMemo(() => cardPeople(file, year, (mark?.parts ?? []).map(({ item }) => item)), [file, year, mark]);
  const cut = cutOff(peopleOf(file).rows, year);
  const goods = mainGoods(file, year);
  const partOf = (id: string) => placeOf(id)?.partOf;
  const theirGoods = placesWith(file, year, 'economy', partOf, goods.length > 0 || hasGoodsIn(file, year) ? [] : ['from', 'to', 'made']);
  const wide = mark?.with ?? mark?.elsewhere, group = wide ? placeOf(wide) : undefined;
  const joint = peopleOf(file).joint.some(({ of, years }) => of === 'people' && years.some(([from, to]) => from - 12 <= year && year <= to + 12));
  const theirPeople = { file, year, placeOf, openPlace, nameOf: (id: string) => placeOf(id)?.name ?? id, what: 'people', when: 'near that year' } as const;
  const thePages = (ids: string[]) => <> There {ids.length > 1 ? 'are records' : 'is a record'} for that year on the page{ids.length > 1 && 's'} of <Places ids={ids} mark="." nameOf={(id) => placeOf(id)?.name ?? id} openPlace={openPlace} /></>;
  const beside = withTheirPages(people.beside(data, place.id, year), file, year, placeOf), own = facts.length > 0 || cut !== null, elsewhere = besideWords(beside, { year, own, openPlace, lower: facts.length === 0 });
  const nation = place.kind === 'nation', some = facts.length > 0 ? [] : someOf(file, year), instead = some.length > 0 && <> On record instead: <SomeOf some={some} /></>;
  return <section className="pg-card" aria-labelledby="pg-card-title">
    <h3 id="pg-card-title">{place.built ? 'In short' : 'Partly built'}</h3>
    {place.built && <>
      {facts.length > 0
        ? <><table><tbody>{facts.map((fact) => {
            const { label, part } = who(fact);
            const when = span(fact.years ?? [fact.year, fact.year]);
            return <tr key={fact.id} data-away={fact.year !== year || undefined}>
              <th scope="row"><i className={`tbl-swatch tbl-${SWATCHES[fact.group] ?? 'undivided'}`} data-kind={lookOf(fact)} />{label}{part && <small>{part}</small>}</th>
              <td><Cited items={[fact.id]} about={[label, part, when].filter(Boolean).join(', ')}><b>{fact.unit === 'people' ? amount(fact)!.replace(/ people$/, '') : amount(fact)!.replace(/(\d) (?!to )/, '$1\u00a0')}</b></Cited><small><KindMark kind={fact.kind} model={fact.model} unread={isUnread(fact)} />, {when}</small></td>
            </tr>;
          })}</tbody></table>{elsewhere && !beside.places && <p>{elsewhere}</p>}</>
        : elsewhere && !(beside.places && cut !== null) ? <p>People: {elsewhere}{beside.told?.told[0]!.alone && ` No figure for ${beside.told.told[0]!.alone} alone was found near ${year}.`}{!beside.told && instead}</p>
        : group ? <p>People: {mark!.label}. No figure for {place.name} alone was found near {year}. See <PlaceLink row={group} open={openPlace} mark="." /><OnTheirPages {...theirPeople} />{instead}</p>
        : cut !== null ? <p>People: no record found of how many {nation ? 'they were' : 'lived here'} in {year}. The nearest figure, of {cut}, does not stand for this year: too much changed in between.{elsewhere ? <> {elsewhere}</> : <OnTheirPages {...theirPeople} />}{instead}</p>
        : joint ? <p>People: no figure for {place.name} alone was found within twelve years of {year}. What was counted with others is under People.{instead}</p>
        : some.length > 0 ? <p>People: <SomeOf some={some} /> No record found of how many {nation ? 'they were' : 'lived here'} in all within twelve years of {year}.<OnTheirPages {...theirPeople} /></p>
        : <p>People: no record found of how many {nation ? 'they were' : 'lived here'} within twelve years of {year}.<OnTheirPages {...theirPeople} /></p>}
      {goods.length > 0
        ? <p>Main goods and trades in {year}: {goods.map((row, i) => <span key={row.id}>{i > 0 && ' '}<Cited items={[row.id]} about={row.commodity}>{row.commodity}{i < goods.length - 1 ? ',' : '.'}</Cited></span>)}</p>
        : hasGoodsIn(file, year) ? <p>We have no summary of the main goods and trades for {year}. What is on record is under Trade.{theirGoods.length > 0 && thePages(theirGoods)}</p>
        : theirGoods.length > 0 ? <p>Main goods and trades: no record found for {asOne(place.name)} in {year}.{thePages(theirGoods)}</p>
        : goodsWithOthers(file, year) ? <p>Main goods and trades: no record found for {place.name} alone in {year}. What was counted with others is under Trade.</p>
        : tieNamesGoods(file, year) ? <p>We have no summary of the main goods and trades for {year}. A record of goods that changed hands is under Who dealt with whom.</p>
        : <p>Main goods and trades: no record found for {year}.</p>}
    </>}
    <p className="pg-status">{!place.built
      ? 'This place has not been researched yet. The page holds only what our other pages say of it, so a gap here does not mean that no record exists.'
      : place.page === 'full' ? 'Full page to come. Until then, this is what the records hold, in short form.' : 'A card, not a full page: this is what the records hold, in short form.'}</p>
  </section>;
}
/** A picture made of the place itself, by its id in curation/licences.json. One marked `sensitive` never stands here. */
const PICTURES: Record<string, string> = {
  barbados: 'ligon-1657-barbados-map', saint_domingue: 'ponce-1791-cap-francois-view', le_cap: 'phelipeau-1789-cap-francois-plan', martinique: 'du-tertre-1667-martinique-map',
  kalinago: 'brunias-1780-kalinago-family', st_vincent: 'byres-1776-st-vincent-plan', dominica: 'brunias-1780-linen-market-dominica',
};
const THERE: Record<string, string> = { yes: 'The maker had been there.', no: 'The maker was never there.', unknown: 'We do not know whether the maker was ever there.' };

/** The places with a model that a reader can walk around. */
const SCENES: Record<string, string> = { barbados: 'barbados_sugar_works' };

function Picture({ id, year }: { id: string; year: number }) {
  const picture = licences.pictures.find((p) => p.id === PICTURES[id]);
  if (!picture?.usable || !picture.file || picture.sensitive) return null;
  const other = otherTime(picture.year, year);
  return <figure className="pg-picture">
    <img src={`./${picture.file}`} alt={picture.title} loading="lazy" />
    <figcaption>
      <span>{other && <><strong>{other}</strong> </>}{picture.title}. {picture.maker}, {picture.year}. {THERE[picture.maker_present] ?? THERE.unknown}</span>
      <details><summary>What it shows, and what it leaves out</summary><p>{picture.note}</p></details>
      <small><a href={picture.page_url} target="_blank" rel="noreferrer">{picture.credit}</a></small>
    </figcaption>
  </figure>;
}

function Lede({ file, story }: { file: PlaceFile; story: StoryFile | null }) {
  if (story) return <div className="pg-lede">{story.lede.map(({ text, cites }, i) => <p key={i} className={i === 0 ? 'tbl-finding' : undefined}><Cited items={cites} about="this sentence">{text}</Cited></p>)}</div>;
  if (!file.summary) return null;
  const [first = '', ...rest] = file.summary.split(/(?<=[.!?]) (?=\p{Lu})/u);
  return <div className="pg-lede"><p className="tbl-finding">{first}</p>{rest.length > 0 && <p>{rest.join(' ')}</p>}
    <p className="pg-small">This is our own summary. The figures and passages below open their sources.</p></div>;
}

// ---- The page itself, from files that are already here

export interface Loaded { file: PlaceFile; story: StoryFile | null; data: AtlasData }

/** Everything under the name of the place. No loading here, so a test can print it. */
export function PlaceView({ file, story, data, year, openPlace, folded = false }: Loaded & {
  year: number; openPlace: (id: string) => void;
  /** The low sheet on a phone: only the head can be reached until the reader opens it. */
  folded?: boolean;
}) {
  const [items, setItems] = useState<string[] | null>(null);
  const places = useMemo(() => new Map(data.places.map((row) => [row.id, row])), [data]);
  const known = useMemo(() => itemsOf(file, story), [file, story]);
  const placeOf = useCallback((id: string) => places.get(id), [places]);
  const held = useMemo(() => heldIn(data, file.place, year, placeOf), [data, file, year, placeOf]);
  const chapter = chapterOf(story, year);
  const shared: Shared = { year, held, nameOf: (id) => places.get(id)?.name ?? id, placeOf, openPlace };
  const props: SectionProps = { ...shared, file, story };

  // A section with nothing to show returns null, so which links there are is read off the page.
  const body = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<string[]>([]);
  useLayoutEffect(() => {
    const now = SECTIONS.filter(({ id }) => body.current?.querySelector(`#pg-${id}`)?.childElementCount).map(({ id }) => id);
    setShown((before) => (before.join() === now.join() ? before : now));
  });
  const goTo = (id: string) => {
    const part = body.current?.querySelector<HTMLElement>(`#pg-${id}`);
    const details = part?.querySelector<HTMLDetailsElement>(':scope > details');
    if (details) details.open = true;
    part?.scrollIntoView({ block: 'start' });
    part?.focus({ preventScroll: true });
  };
  return (
    <SourceContext.Provider value={setItems}>
      <KeepPlace body={body} />
      <div className="tbl-lead">
        <Holder {...shared} place={file.place} data={data} known={(item) => known.has(item)} />
        {/* The chapter of the year comes first, on the low sheet of a phone too: the introduction may tell of another time. */}
        {story && chapter && <Chapter chapter={chapter} story={story} />}
        <Lede file={file} story={story} />
        {/* A page without a story has nothing else to show on the low sheet than who lived there. */}
        {!story && folded && <Card {...shared} file={file} data={data} />}
      </div>
      <div className="tbl-body pg-body" ref={body} inert={folded}>
        {shown.length > 1 && <nav className="tbl-links pg-links" aria-label="On this page">
          {SECTIONS.filter(({ id }) => shown.includes(id)).map(({ id, link }) => <button key={id} type="button" className="tbl-link" onClick={() => goTo(id)}>{link}</button>)}
        </nav>}
        <Family {...shared} place={file.place} data={data} />
        {!story && !folded && <Card {...shared} file={file} data={data} />}
        {SCENES[file.place.id] && <SceneView scene={SCENES[file.place.id]!} year={year} />}
        <Picture id={file.place.id} year={year} />
        {SECTIONS.map(({ id, Part }) => <div key={id} id={`pg-${id}`} className="pg-part" tabIndex={-1}><Part {...props} /></div>)}
      </div>
      {items && <SourceDrawer items={items} file={file} story={story} onClose={() => setItems(null)} />}
    </SourceContext.Provider>
  );
}

// ---- Loading

/** The places whose story is written. For the others there is no file to ask for, and a browser reports every request that finds none as an error. */
export const STORIES: ReadonlySet<string> = new Set(['barbados', 'kalinago', 'saint_domingue']);

/** The story of a place, or null where none is written yet. A server without the file may answer with its start page instead. */
export async function loadStory(id: string, get: (address: string) => Promise<Response> = (address) => fetch(address)): Promise<StoryFile | null> {
  const response = await get(`./data/story/${id}.json`);
  if (response.status === 404 || (response.ok && !response.headers.get('content-type')?.includes('json'))) return null;
  if (!response.ok) throw new Error(`The story of ${id} did not load: the server answered ${response.status}.`);
  return (await response.json()) as StoryFile;
}

let atlasData: Promise<AtlasData> | null = null;
/** Loaded once and kept, for a page that was not given the atlas's own copy. */
function sharedData(): Promise<AtlasData> {
  atlasData ??= loadAtlas().catch((error: unknown) => { atlasData = null; throw error; });
  return atlasData;
}

type State = { id: string; at: 'loading' | 'failed' } | { id: string; at: 'unbuilt'; place: PlaceRow | undefined; data: AtlasData } | ({ id: string; at: 'ready' } & Loaded);

/** `named` hears of the place as soon as its name is known, for the head of the page while the rest loads. */
async function loadAll(id: string, given: AtlasData | undefined, named: (place: PlaceRow | undefined) => void): Promise<State> {
  const data = given ?? (await sharedData());
  const place = data.places.find((row) => row.id === id);
  named(place);
  if (!place || !(place.built || place.partial)) return { id, at: 'unbuilt', place, data };
  const [file, story] = await Promise.all([loadPlace(id), STORIES.has(id) ? loadStory(id) : null]);
  return { id, at: 'ready', file, story, data };
}

/** `data`: the atlas's loaded files, if the caller has them. Without them the page loads its own copy. */
export function PlacePage({ id, year, data }: { id: string; year: number; data?: AtlasData }) {
  const [state, setState] = useState<State>({ id, at: 'loading' });
  const [row, setRow] = useState<PlaceRow | undefined>(undefined);
  const [tries, setTries] = useState(0);
  const [wide, setWide] = useState(false);
  const narrow = useNarrow();
  const page = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    setState({ id, at: 'loading' });
    loadAll(id, data, (place) => live && setRow(place)).then((next) => live && setState(next), () => live && setState({ id, at: 'failed' }));
    return () => { live = false; };
  }, [id, data, tries]);

  useCovers(page, narrow && wide);
  // Whoever opened the page is remembered first, and gets the focus back when it closes.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => { if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true }); };
  }, []);
  // The head stays in view while the page scrolls under it, so the page must know how high it is.
  useEffect(() => {
    const head = page.current!.querySelector<HTMLElement>('.tbl-head')!;
    const watch = new ResizeObserver(() => page.current?.style.setProperty('--head', `${head.offsetHeight}px`));
    watch.observe(head);
    return () => watch.disconnect();
  }, []);
  // The reader may widen, narrow or fold the page from anywhere in it, and goes on reading at the same words.
  const spot = useRef<Spot | null>(null);
  const setWidth = (next: boolean) => {
    if (wide || !narrow) spot.current = spotOf(page.current!);
    setWide(next);
  };
  useLayoutEffect(() => {
    const here = page.current!;
    if (narrow && !wide) { here.scrollTop = 0; return; }
    const back = spot.current;
    if (!back) return;
    spot.current = null;
    goBack(here, back);
    // The charts measure the new width and draw themselves again just after this, so the place is looked up once more.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => goBack(here, back)); });
    return () => cancelAnimationFrame(frame);
  }, [wide, narrow]);
  // A reader on the keyboard is taken to the name of each new place.
  useEffect(() => {
    page.current!.scrollTop = 0;
    spot.current = null;
    if (matchMedia(NARROW).matches) setWide(false);
    if (document.activeElement?.matches(':focus-visible')) title.current!.focus({ preventScroll: true });
  }, [id]);

  const now: State = state.id === id ? state : { id, at: 'loading' };
  const name = (row?.id === id && row.name) || { loading: 'Loading', failed: 'Not loaded', unbuilt: 'No such place', ready: '' }[now.at];
  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.stopPropagation();
    if (wide) setWidth(false); else atlas.close();
  };
  return (
    <aside ref={page} className="tbl-page pg-page" data-open="true" data-wide={wide} data-full={wide} aria-label={name} onKeyDown={keys}>
      <div className="tbl-head">
        <h2 ref={title} tabIndex={-1}>{/ \(.*\)$/.test(name) ? <>{name.replace(/\(.*\)$/, '')}<small>{name.match(/\(.*\)$/)![0]}</small></> : name}</h2>
        <div className="pg-buttons">
          {now.at === 'ready' && <button type="button" className="tbl-close" aria-expanded={wide} onClick={() => setWidth(!wide)}>{wide ? (narrow ? 'Show the map' : 'Narrower') : narrow ? 'Read on' : 'Wider'}</button>}
          <button type="button" className="tbl-close" onClick={() => atlas.close()}>Close</button>
        </div>
      </div>
      <div aria-live="polite">
        {now.at === 'loading' && <p className="pg-status">Loading the page…</p>}
        {now.at === 'failed' && <div className="pg-status"><p>The page could not be loaded. Check the connection and try again.</p><button type="button" className="tbl-button" onClick={() => setTries(tries + 1)}>Try again</button></div>}
      </div>
      {now.at === 'unbuilt' && <p className="pg-status">{now.place
        ? 'This place is not in the atlas yet. We have not sorted the research on it, so the atlas shows nothing for it. That does not mean that no record was found.'
        : 'The atlas has no place under this address.'}</p>}
      {now.at === 'ready' && <PlaceView key={id} file={now.file} story={now.story} data={now.data} year={year} openPlace={atlas.open} folded={narrow && !wide} />}
    </aside>
  );
}
