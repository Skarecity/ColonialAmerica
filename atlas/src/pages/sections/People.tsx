// How many people lived here, group by group and year by year, and beside them the people landed from Africa.
import { area, line } from 'd3-shape';
import { type PointerEvent, type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type AtlasData, loadAtlas, loadPlace } from '../../data/load.ts';
import * as people from '../../map/layers/people.ts';
import type { PageFact, PageFlow, PlaceFile, PlaceRow, Within } from '../../model/data.ts';
import { type Look, lookOf, range, UNREAD } from '../../model/rules.ts';
import { Cited, SourceContext } from '../cite.tsx';
import { SourceDrawer } from '../SourceDrawer.tsx';
import type { SectionProps } from '../types.ts';
import { Figures, hasFigures, SomeOf } from './Figures.tsx';
import { IN, someOf } from './other-figures.ts';
import { besideWords } from './people-beside.tsx';
import {
  amount, type Beside, cutOff, FOOT, groupsOf, how, isChart, isFlow, isWhole, type Joint, journey, labelOf, type Layout, layout, listed, number, type PeopleData, peopleOf, per, type Picked, repick, span, toldFor, TOP, unrecorded, who, withArticle, yearsOf,
} from './people-chart.ts';
import { asOne } from './trade-ribbons.ts';
import { OnTheirPages, placesWith, withTheirPages } from './within.tsx';
import './People.css';

const COLOURS: Record<string, string> = { african_enslaved: 'conch', african_free: 'straw', european: 'blue', indigenous: 'sea' };
const colourOf = (group: string) => COLOURS[group] ?? 'bone';
const HATCHED = ['conch', 'straw', 'blue', 'sea', 'bone'];
/** How far from a mark the pointer may be and still read it. While one is read, only pointing right at another replaces it. */
const [REACH, RIGHT_AT] = [26, 7];

type Item = PageFact | PageFlow;
const said = (item: Item) => ({ years: span(yearsOf(item)), ...(isFlow(item) ? { label: 'People landed from Africa', part: '' } : who(item)) });

export function People({ file, year, nameOf, placeOf, openPlace }: SectionProps) {
  const data = useMemo(() => peopleOf(file), [file]);
  const [open, setOpen] = useState(false);
  const id = useId().replace(/\W/g, '');
  const { rows, landed, others, moved, joint } = data;
  const map = useMap(people.looksBeside(file.place));
  const loaded = map === 'waiting' || map === 'failed' ? null : map;
  const beside = useMemo(() => loaded && people.beside(loaded, file.place.id, year), [loaded, file, year]);
  const [source, setSource] = useState<{ at: string; item: string } | null>(null);
  if (rows.length + landed.length + others.length + moved.length + joint.length === 0 && map === null && !hasFigures(file, ['sea', ...IN.people, ...IN.moved])) return null;

  const chart = isChart(data);
  const { place } = file;
  const missing = rows.length > 0 && place.built && place.kind === 'colony' ? unrecorded(file.facts) : [];
  const links = { file, year, nameOf, placeOf, openPlace };
  const atSea = <DiedAtSea openPlace={openPlace} />;
  const twin = <>
    <Rows items={rows} hatch={id} />
    {landed.length > 0 && <><h4>People landed from Africa</h4><Rows items={landed} hatch={id} /></>}
    {data.within.length > 0 && <>
      <h4>Other records of the same people</h4>
      <p className="pg-people-note">These overlap the figures above, so they are not drawn and never added to them. A count and a model may disagree.</p>
      <Rows items={data.within} hatch={id} />
    </>}
  </>;
  return <>
    <section className="pg-people">
      <h3>People</h3>
      <Hatches id={id} />
      {map !== 'waiting' && <OfTheYear {...links} data={data} beside={map === 'failed' ? map : beside} openSource={(at, item) => setSource({ at, item })} />}
      {map === 'failed' && <p className="pg-status" role="alert">The figures for these people that stand on other pages could not be loaded. Check the connection and try again.</p>}
      {data.beside.length > 0 && <Elsewhere beside={data.beside} nameOf={nameOf} openPlace={openPlace} />}
      {joint.map((one) => <CountedWith key={`${one.of} ${one.place}`} joint={one} nameOf={nameOf} openPlace={openPlace} />)}
      {chart && <Chart data={data} atSea={atSea} year={year} built={place.built} hatch={id} elsewhere={placesWith(file, year, 'landed', (id) => placeOf(id)?.partOf).length > 0 && <> in {asOne(place.name)} in {year}.<OnTheirPages {...links} what="landed" /></>} />}
      {!chart && landed.length > 0 && <Caution atSea={atSea} />}
      {missing.length > 0 && <p className="pg-people-note">No separate figure found for {listed(missing, 'or')}{file.within?.some(({ what }) => what === 'counted') && ` in ${asOne(place.name)}`}.</p>}
      {chart
        ? <>
          <button type="button" className="tbl-button" aria-expanded={open} aria-controls={`${id}-table`} onClick={() => setOpen(!open)}>
            {open ? 'Hide the table' : 'Show every figure in a table'}
          </button>
          <div id={`${id}-table`} className="pg-people-twin" hidden={!open}>{twin}</div>
        </>
        : rows.length + landed.length > 0 && <div className="pg-people-twin">{twin}</div>}
      <Figures file={file} year={year} parts={['sea']} />
      {others.length > 0 && <>
        <h4>Counted in other ways</h4>
        <p className="pg-people-note">These records do not count everyone. We leave them in their own units and do not turn them into people.</p>
        <Rows items={others} hatch={id} />
      </>}
      <Figures file={file} year={year} parts={IN.people} />
      {moved.length > 0 && <>
        <h4>People brought from, or sent to, other places</h4>
        <MovedNote data={data} atSea={atSea} />
        <Moved items={moved} year={year} hatch={id} theirs={<OnTheirPages {...links} what="moved" />} say={(item) => ({ ...said(item), ...(isFlow(item) && { label: journey(item, place.id, nameOf), part: item.legal === 'smuggled' ? 'smuggled' : '' }) })} />
      </>}
      <Figures file={file} year={year} parts={IN.moved} />
    </section>
    {source && <SourceOf key={source.item} {...source} close={() => setSource(null)} />}
  </>;
}

// ---- Figures under the name of an island or colony

let atlasData: Promise<AtlasData> | null = null;

/** The figures of the map, which a section is not given. Only a people that has figures on other marks asks for them, and all share one copy. */
function useMap(wanted: boolean): AtlasData | 'waiting' | 'failed' | null {
  const [map, setMap] = useState<AtlasData | 'waiting' | 'failed' | null>(null);
  // Before the page is painted, so that its links to the parts of the page have this one from the start.
  useLayoutEffect(() => {
    if (!wanted) return;
    let live = true;
    setMap('waiting');
    atlasData ??= loadAtlas().catch((error: unknown) => { atlasData = null; throw error; });
    atlasData.then((found) => live && setMap(found), () => live && setMap('failed'));
    return () => { live = false; };
  }, [wanted]);
  return map;
}

/** Whether the page itself tells a figure for the year, or owns up to one of its own that does not stand for it. */
const ownIn = ({ rows }: PeopleData, year: number): boolean => toldFor(rows, year).length > 0 || cutOff(rows, year) !== null;

/** The same on the page, with the source of each figure and its caution. */
export function ToldBeside({ beside, own, year, openPlace, openSource }: { beside: people.Beside; own: boolean; year: number; openPlace: (id: string) => void; openSource: (at: string, item: string) => void }) {
  const told = beside.told?.told ?? [];
  const words = besideWords(beside, { year, own, openPlace, cite: (one, words) => <Cited items={[one.item]} about={`${one.at.name}, ${one.year}`}>{words}</Cited> });
  // A group's own figure stands alone, and so do the words for one that does not reach the year.
  if (words === null || (own && beside.places)) return null;
  const all = [...told, ...beside.some, ...beside.takenAway, ...(beside.passed ? [beside.passed] : [])];
  return (
    <SourceContext.Provider value={([item]) => { const one = all.find((other) => other.item === item); if (one) openSource(one.at.id, one.item); }}>
      <p className="pg-people-year" data-away={(told.length > 0 && told.every((one) => one.year !== year)) || undefined}>{words}</p>
      {told.some(({ warn }) => warn) && <ul className="pg-people-warn">{told.map(({ at, item, year: own, warn }) => warn && <li key={item}><b>{at.name}, {own}.</b> {warn}</li>)}</ul>}
    </SourceContext.Provider>
  );
}

/** The pages that have the figures, with the years of all of them. */
function Elsewhere({ beside, nameOf, openPlace }: { beside: Beside[]; nameOf: (id: string) => string; openPlace: (id: string) => void }) {
  return <p className="pg-people-note">Figures that count them stand on the {beside.length > 1 ? 'pages' : 'page'} of {beside.map(({ place, years }, i) => {
    const name = withArticle(nameOf(place)), the = name.startsWith('the ') ? 'the ' : '';
    return <span key={place}>{i > 0 && (i === beside.length - 1 ? '; and ' : '; ')}{the}<span className="pg-keep"><button type="button" className="tbl-link" onClick={() => openPlace(place)}>{name.slice(the.length)}</button>,</span> for {listed(years.map(span))}</span>;
  })}.</p>;
}

/** All that the section says of the chosen year: the figures for these people elsewhere, its own, and the pages of the places within it that have some. */
export function OfTheYear({ data, beside: found, openSource, ...links }: Pick<SectionProps, 'file' | 'year' | 'nameOf' | 'placeOf' | 'openPlace'> & {
  data: PeopleData; beside: people.Beside | 'failed' | null; openSource: (at: string, item: string) => void;
}) {
  const { file, year, placeOf, openPlace } = links, beside = found && found !== 'failed' ? withTheirPages(found, file, year, placeOf) : found;
  const theirs = (what: Within) => placesWith(file, year, what, (id) => placeOf(id)?.partOf).length > 0;
  // Below a sentence that no figure was found stands what the page has of some of the people. Without that sentence their own list is enough.
  const denies = data.rows.length > 0 || (found && found !== 'failed' && !found.told);
  const some = denies && file.place.kind !== 'nation' && toldFor(data.rows, year).length === 0 ? someOf(file, year) : [];
  return <>
    {beside && beside !== 'failed' && <ToldBeside beside={beside} own={ownIn(data, year)} year={year} openPlace={openPlace} openSource={openSource} />}
    <Year data={data} year={year} place={file.place} beside={beside} near={theirs('people') && <OnTheirPages {...links} what="people" when="near that year" />} then={theirs('counted') && <OnTheirPages {...links} what="counted" />} />
    {some.length > 0 && <p className="pg-people-year" data-away>On record instead: <SomeOf some={some} /></p>}
  </>;
}

/** The passage is in the file of the place that has the figure. */
function SourceOf({ at, item, close }: { at: string; item: string; close: () => void }) {
  const [file, setFile] = useState<PlaceFile | 'failed' | null>(null);
  useEffect(() => {
    let live = true;
    loadPlace(at).then((found) => live && setFile(found), () => live && setFile('failed'));
    return () => { live = false; };
  }, [at]);
  if (file === 'failed') return <p className="pg-status" role="alert">The source could not be loaded. Check the connection and try again.</p>;
  return file && <SourceDrawer items={[item]} file={file} story={null} onClose={close} />;
}

/** What was counted in the chosen year, or the nearest record under its own year. `beside`: what stands above of figures for these people elsewhere,
 *  which this must not deny: null where the page asks for none. `near` and `then` lead to the pages of the places within this one that have a figure
 *  near the year or of the year itself. */
export function Year({ data, year, place, beside, near, then }: { data: PeopleData; year: number; place: PlaceRow; beside: people.Beside | 'failed' | null; near?: ReactNode; then?: ReactNode }) {
  const nearby = beside === 'failed' ? null : beside, alone = nearby?.told?.told[0]?.alone;
  const told = toldFor(data.rows, year);
  const withOthers = (reach: number) => data.joint.some(({ of, years }) => of === 'people' && years.some(([from, to]) => from - reach <= year && year <= to + reach));
  // Without the map nothing can be said of a year that the page has no figure for.
  if (told.length === 0 && (beside === 'failed' || (data.rows.length === 0 && !(nearby && data.beside.length > 0)))) return null;
  if (told.length === 0) {
    const cut = cutOff(data.rows, year);
    if (cut !== null) return <p className="pg-people-year">No record found of how many people there were in {year}. The nearest figure, of {cut}, does not stand for this year: too much changed in between.{near}</p>;
    if (alone) return <p className="pg-people-year">No figure for {alone} alone was found within 12 years of {year}.</p>;
    if (nearby && (nearby.told || nearby.passed || nearby.some.length > 0 || nearby.takenAway.length > 0 || nearby.places?.length)) return null;
    // A nation has no single "here". Only the Native nations of the islands are also counted island by island.
    if (place.kind === 'nation') return <p className="pg-people-year">No record found, within 12 years of {year}, of how many there were in all.{data.rows.some(({ group }) => group === 'indigenous') && ' Numbers for single islands are on the pages of those islands.'}</p>;
    if (place.built && (withOthers(12) || near)) return <p className="pg-people-year">No figure for {withOthers(12) ? `${withArticle(place.name)} alone` : asOne(place.name)} was found for {year}, or within 12 years of it.{near}</p>;
    return <p className="pg-people-year">{place.built ? `No record found of how many people lived here in ${year}, or within 12 years of it.` : `Nothing we have sorted so far says how many people lived here around ${year}.`}</p>;
  }
  const there = ofTheYear(data, year);
  // One caution may stand on several figures of a count: it is said once, for all of them.
  const cautions = new Map<string, { warn: string; year: number; labels: string[] }>();
  for (const fact of told.flatMap(({ facts }) => facts)) {
    if (!fact.warn) continue;
    const key = `${fact.year} ${fact.warn}`;
    const { labels } = cautions.get(key) ?? cautions.set(key, { warn: fact.warn, year: fact.year, labels: [] }).get(key)!;
    const { label, part } = who(fact);
    labels.push(part && !isWhole(fact) ? `${label} (${part})` : label);
  }
  return <>
    {told[0]!.year !== year && (alone ? <p className="pg-people-year">No figure for {alone} alone was found for {year}.</p>
      : !nearby?.told?.told.some((one) => one.year === year) && <p className="pg-people-year">{
        there.length > 0 ? `For ${year} itself there is ${there.every((fact) => !isWhole(fact)) ? 'a record of only some of the people' : 'another figure for the same people'}. The table has it.`
          : withOthers(0) ? `No figure for ${withArticle(place.name)} alone was found for ${year} itself.`
          : then ? `No figure for ${asOne(place.name)} was found for ${year} itself.` : `No record found for ${year} itself.`}{then}</p>)}
    {told.map(({ year: own, scope, facts, text }) => (
      <p key={facts[0]!.id} className="pg-people-year" data-away={own !== year || undefined}>
        <strong>{own === year ? `In ${own}` : `${alone ? 'The nearest' : data.beside.length > 0 ? 'The nearest on this page' : 'Nearest record'}, ${own}`}{scope && `, ${scope}`}:</strong> <Cited items={facts.map((fact) => fact.id)} about={`${text}, ${own}`}>{text}.</Cited>
      </p>
    ))}
    {cautions.size > 0 && <ul className="pg-people-warn">{[...cautions].map(([key, { warn, year: own, labels }]) => <li key={key}><b>{labels.join(', ')}, {own}.</b> {warn}</li>)}</ul>}
  </>;
}

/** The records that the page has of the very year, though others speak for it. */
const ofTheYear = ({ rows, within }: PeopleData, year: number): PageFact[] =>
  [...rows, ...within.filter((item): item is PageFact => !isFlow(item) && item.metric === 'population')].filter((fact) => yearsOf(fact)[0] <= year && year <= yearsOf(fact)[1]);

const JOINT_WORDS = { people: 'the people here were', landed: 'people landed as captives were', men: 'fighting men were', sent: 'people sent or sold on from here as captives were', left: 'people who left were', came: 'people who came were' };

function CountedWith({ joint, nameOf, openPlace }: { joint: Joint; nameOf: (id: string) => string; openPlace: (id: string) => void }) {
  const name = withArticle(nameOf(joint.place));
  const the = name.startsWith('the ') ? 'the ' : '';
  const years = joint.years.map(span);
  return <p>{listed(years)}: {JOINT_WORDS[joint.of]} counted in one figure for {the}<button type="button" className="tbl-link" onClick={() => openPlace(joint.place)}>{name.slice(the.length)}</button></p>;
}

function MovedNote({ data: { rows, landed, moved }, atSea }: { data: PeopleData; atSea: ReactNode }) {
  const above = rows.length + landed.length > 0;
  const same = moved.length > 1 ? `Some of these records may tell of the same people${above ? ', or of people in the figures above' : ''}. We never add them up.`
    : above ? 'The figures above may count these people too. We never add them up.' : '';
  const ashore = landed.length === 0 && moved.some((item) => !isFlow(item) && item.metric === 'captives_landed');
  return same || ashore ? <p className="pg-people-note">{same}{ashore && <> People landed are not people alive here: some died, some were sold on.{atSea}</>}</p> : null;
}

const Caution = ({ atSea }: { atSea: ReactNode }) => <p className="pg-people-note">People landed are not people alive here: some died, some were sold on.{atSea}</p>;

/** The figures are of the whole trade, and stand on one page. */
const DiedAtSea = ({ openPlace }: { openPlace: (id: string) => void }) => <> Many had died at sea before. <button type="button" className="tbl-link" onClick={() => openPlace('african_origins')}>See how many, at African homelands</button></>;

// ---- The chart ----------------------------------------------------------------------------------------------------------------------

/** `elsewhere` ends the sentence that nobody is on record as landed here, where the page of a place within this one has a record. */
function Chart({ data, atSea, year, built, hatch, elsewhere }: { data: PeopleData; atSea: ReactNode; year: number; built: boolean; hatch: string; elsewhere: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);
  const [picked, setPicked] = useState<Picked>(null);
  useLayoutEffect(() => {
    const host = box.current!;
    const measure = () => setWidth(Math.max(280, Math.floor(host.clientWidth)));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(host);
    return () => watch.disconnect();
  }, []);
  const at = layout(data, width);
  const { rows, landed } = data;
  const ringed = new Set(toldFor(rows, year).flatMap(({ facts }) => facts.map(({ id }) => id)));
  const current = landed.filter(({ yearFrom, yearTo }) => yearFrom <= year && year <= yearTo);
  const [fact, flow] = [rows.find((row) => row === picked?.item), landed.find((one) => one === picked?.item)];
  return (
    <div className="pg-people-chart" ref={box}>
      {rows.length > 0 && <>
        <Key data={data} hatch={hatch} />
        <Plot at={at} part={at.people} year={year} label={`People recorded here from ${rows[0]!.year} to ${rows.at(-1)!.year}. The table below gives every figure.`} pick={(x, y, by) => setPicked((before) => repick(before, closest(rows, at, x, y, before && by === 'hover' ? RIGHT_AT : REACH), by))}>
          {data.lines.map((join) => <Join key={`${join.from.id} ${join.to.id}`} join={join} at={at} />)}
          {[...rows].sort((a, b) => Number(isWhole(b)) - Number(isWhole(a))).map((row) => {
            const [low, high] = range(row)!;
            return <Mark key={row.id} id={row.id} group={row.group} kind={lookOf(row)} small={!isWhole(row)} ring={row === fact || ringed.has(row.id)} hatch={hatch} x={at.x(row.year)} top={at.people.y(high)} foot={at.people.y(low)} />;
          })}
        </Plot>
        <Reading item={fact} />
      </>}
      {landed.length > 0 && <>
        <h4>People landed from Africa</h4>
        {current.map((one) => <p key={one.id}><Cited items={[one.id]} about={landing(one)}>{landing(one)}.</Cited>{one.warn && <small> {one.warn}</small>}</p>)}
        {current.length === 0 && <p>{built ? 'No record found' : 'Nothing sorted so far tells'} of people landed {elsewhere ? <>from Africa{elsewhere}</> : `here from Africa in ${year}.`}</p>}
        <p className="pg-people-note">People landed are not people alive here: some died, some were sold on. Each bar is everyone landed in its years{rows.length > 0 && ', on the same scale as the people above'}.{atSea}</p>
        <Plot at={at} part={at.arrivals} year={year} label={`People landed from Africa, ${landed[0]!.yearFrom} to ${landed.at(-1)!.yearTo}. The table below gives every figure.`} pick={(x, y, by) => setPicked((before) => repick(before, landed.find(({ yearFrom, yearTo }) => y <= at.arrivals.base && at.x(yearFrom) <= x && x <= at.x(yearTo + 1)) ?? null, by))}>
          {landed.map((one) => {
            const [low, high] = range(one)!;
            const [from, to] = [at.x(one.yearFrom) + 1, at.x(one.yearTo + 1) - 1];
            const bar = { x: from, width: Math.max(3, to - from) };
            const { y, base } = at.arrivals;
            return (
              <g key={one.id} className="pg-people-mark" data-item={one.id} data-kind={lookOf(one)} data-ring={one === flow || undefined} style={{ color: 'var(--conch)' }}>
                <rect {...bar} y={y(low)} height={Math.max(0, base - y(low))} fill={fillOf(lookOf(one), 'conch', hatch)} />
                {high > low && <rect {...bar} y={y(high)} height={y(low) - y(high)} fill="currentColor" fillOpacity=".25" />}
              </g>
            );
          })}
        </Plot>
        <Reading item={flow} />
      </>}
    </div>
  );
}

const landing = (flow: PageFlow) => `${span(yearsOf(flow))}: ${amount(flow)} people landed${per(flow)}, ${how(flow)}`;

/** The mark that the reader points at, in words. */
function Reading({ item }: { item: Item | undefined }) {
  if (item === undefined) return <p className="pg-people-read pg-people-note">Point at a mark to read it. Press it to keep it.</p>;
  const { years, label, part } = said(item);
  return <p className="pg-people-read" aria-live="polite"><strong>{years}.</strong> {label}{part && ` (${part})`}: <Cited items={[item.id]} about={`${label}, ${years}`}><b>{amount(item)}{per(item)}</b>, {how(item)}.</Cited>{item.warn && <small> {item.warn}</small>}</p>;
}

function closest(rows: PageFact[], at: Layout, x: number, y: number, reach: number): PageFact | null {
  let best: PageFact | null = null;
  for (const fact of rows) {
    const [low, high] = range(fact)!.map(at.people.y) as [number, number];
    const away = Math.hypot(at.x(fact.year) - x, y < high ? high - y : y > low ? y - low : 0);
    if (away < reach) [best, reach] = [fact, away];
  }
  return best;
}

/** The frame that both drawings share: the scale, the years and the line of the chosen year. */
function Plot({ at, part, year, label, pick, children }: { at: Layout; part: Layout['people']; year: number; label: string; pick: (x: number, y: number, by: 'hover' | 'press' | 'drag') => void; children: ReactNode }) {
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    // A finger that slides along the chart reads mark after mark.
    pick(event.clientX - box.left, event.clientY - box.top, event.type === 'pointerdown' ? 'press' : event.buttons > 0 ? 'drag' : 'hover');
  };
  const inside = at.first <= year && year <= at.last;
  const x = at.x(Math.min(at.last, Math.max(at.first, year)));
  const early = x < at.left + 60;
  return (
    <svg width={at.width} height={part.height} role="img" aria-label={label} onPointerMove={point} onPointerDown={point}>
      {part.ticks.map((tick) => (
        <g key={tick} className="pg-people-grid">
          <line x1={at.left} x2={at.width - 10} y1={part.y(tick)} y2={part.y(tick)} />
          <text x={at.left - 7} y={part.y(tick) + 4.5} textAnchor="end">{number(tick)}</text>
        </g>
      ))}
      <line className="pg-people-base" x1={at.left} x2={at.width - 10} y1={part.base} y2={part.base} />
      {at.years.map((tick) => { const late = at.x(tick) + 17 > at.width; return <text key={tick} x={late ? at.width : at.x(tick)} y={part.base + FOOT - 5} textAnchor={late ? 'end' : 'middle'}>{tick}</text>; })}
      {inside && <line className="pg-people-now" x1={x} x2={x} y1={TOP - 4} y2={part.base} />}
      <text className="pg-people-now-year" x={early ? Math.max(at.left, x - 16) : Math.min(at.width - 10, x + 16)} y={12} textAnchor={early ? 'start' : 'end'}>
        {inside ? year : year < at.first ? `${year} is earlier than this chart` : `${year} is later than this chart`}
      </text>
      {children}
    </svg>
  );
}

/** A line between two records. Where one of them is a range, a band as wide as what is known. */
function Join({ join: { from, to, style }, at }: { join: PeopleData['lines'][number]; at: Layout }) {
  const ends = [from, to].map((fact) => ({ x: at.x(fact.year), low: at.people.y(range(fact)![0]), high: at.people.y(range(fact)![1]) }));
  const edge = (side: 'low' | 'high') => line<(typeof ends)[number]>().x((end) => end.x).y((end) => end[side])(ends)!;
  const band = ends.some(({ low, high }) => low !== high);
  return (
    <g className="pg-people-join" data-style={style} data-part={!isWhole(from) || undefined} style={{ color: `var(--${colourOf(from.group)})` }}>
      {band && <path className="pg-people-band" d={area<(typeof ends)[number]>().x((end) => end.x).y0((end) => end.low).y1((end) => end.high)(ends)!} />}
      <path d={edge('high')} />
      {band && <path d={edge('low')} />}
    </g>
  );
}

const fillOf = (kind: Look, colour: string, hatch: string) => (kind === 'counted' ? 'currentColor' : kind === 'estimated' ? `url(#${hatch}-${colour})` : 'var(--board)');

/** Counted is solid, estimated is hatched, modelled is a broken outline, and one seen only in a search result an unbroken one. Native people are diamonds. A range is a bar from its low end to its high one. */
function Mark({ id, group, kind, small, ring, hatch, x, top, foot }: { id?: string; group: string; kind: Look; small?: boolean; ring?: boolean; hatch: string; x: number; top: number; foot: number }) {
  const size = small ? 6 : 9;
  const [across, down] = group === 'african_all' ? [size * 0.6, size * 1.3] : group === 'mixed' || group === 'other' ? [size * 1.3, size * 0.6] : [size, size];
  const isRange = foot > top;
  const tall = isRange ? Math.max(3, foot - top) : down;
  const middle = (top + foot) / 2;
  const [w, h] = [across / 2, tall / 2];
  const slope = Math.min(h, w * 1.25);
  const wide = group === 'indigenous' ? w * 1.25 : w;
  const shape = group === 'indigenous'
    ? `M${x} ${middle - (isRange ? h : slope)}L${x + wide} ${middle - (isRange ? h - slope : 0)}V${middle + (isRange ? h - slope : 0)}L${x} ${middle + (isRange ? h : slope)}L${x - wide} ${middle + (isRange ? h - slope : 0)}V${middle - (isRange ? h - slope : 0)}Z`
    : `M${x - w} ${middle - h}H${x + w}V${middle + h}H${x - w}Z`;
  const colour = colourOf(group);
  return (
    <g className="pg-people-mark" data-item={id} data-kind={kind} data-ring={ring || undefined} style={{ color: `var(--${colour})` }}>
      {ring && <path className="pg-people-mark-ring" d={shape} />}
      <path className="pg-people-mark-under" d={shape} />
      <path d={shape} fill={fillOf(kind, colour, hatch)} />
    </g>
  );
}

function Hatches({ id }: { id: string }) {
  return (
    <svg className="pg-people-hatches" width="0" height="0" aria-hidden="true">
      <defs>
        {HATCHED.map((colour) => (
          <pattern key={colour} id={`${id}-${colour}`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="4" height="4" fill="var(--board)" /><rect width="2" height="4" fill={`var(--${colour})`} />
          </pattern>
        ))}
      </defs>
    </svg>
  );
}

const Swatch = ({ group, kind, small, hatch }: { group: string; kind: Look; small?: boolean; hatch: string }) => (
  <svg className="pg-people-swatch" width="16" height="16" aria-hidden="true"><Mark group={group} kind={kind} small={small} hatch={hatch} x={8} top={8} foot={8} /></svg>
);

/** Only what the chart really shows. */
function Key({ data: { rows, lines }, hatch }: { data: PeopleData; hatch: string }) {
  const kinds = (['counted', 'estimated', 'modelled', 'unread'] as const).filter((kind) => rows.some((row) => lookOf(row) === kind));
  return (
    <div className="pg-people-key">
      <ul>{groupsOf(rows).map((group) => <li key={group}><Swatch group={group} kind="counted" hatch={hatch} />{labelOf(group)}</li>)}</ul>
      <ul>
        {kinds.map((kind) => <li key={kind}><Swatch group="total" kind={kind} hatch={hatch} />{kind === 'unread' ? UNREAD : kind}</li>)}
        {rows.some((row) => !isWhole(row)) && <li><Swatch group="total" kind="counted" small hatch={hatch} />only a part of the place or group</li>}
        {rows.some((row) => row.value === null) && <li><svg className="pg-people-swatch" width="16" height="16" aria-hidden="true"><Mark group="total" kind="counted" hatch={hatch} x={8} top={1} foot={15} /></svg>a range</li>}
        {lines.some(({ style }) => style === 'dashed') && <li><svg className="pg-people-swatch" width="26" height="16" aria-hidden="true"><g className="pg-people-join" data-style="dashed"><path d="M0 8H26" /></g></svg>not both counted</li>}
      </ul>
    </div>
  );
}

// ---- The table ----------------------------------------------------------------------------------------------------------------------

/** What a flow stands for, by its good. People of whom the record does not say who they were stay undivided. */
const groupOf = (item: Item) => (!isFlow(item) ? item.group : item.good === 'captives' ? 'african_enslaved' : item.good === 'native_captives' ? 'indigenous' : 'total');

/** A long list opens at the records nearest to the chosen year, those for the fewest years first; the others are folded up below them. */
const LONG = 12;
function Moved({ items, year, theirs, ...how }: { items: Item[]; year: number; theirs: ReactNode; hatch: string; say: typeof said }) {
  const away = (item: Item) => { const [from, to] = yearsOf(item); return Math.max(from - year, year - to, 0); };
  const width = (item: Item) => { const [from, to] = yearsOf(item); return to - from; };
  const least = Math.min(...items.map(away)), now = items.length > LONG ? items.filter((item) => away(item) === least).sort((a, b) => width(a) - width(b)) : items, then = items.filter((item) => !now.includes(item));
  return <>
    {least > 0 && now !== items && <p className="pg-people-year">No record found for {year}. The nearest {now.length > 1 ? 'are' : 'is'} for other years.{theirs}</p>}
    <Rows items={now} {...how} />
    {then.length > 0 && <details><summary>At other times ({then.length})</summary><Rows items={then} {...how} /></details>}
  </>;
}

function Rows({ items, hatch, say = said }: { items: Item[]; hatch: string; say?: typeof said }) {
  if (items.length === 0) return null;
  return (
    <table className="pg-people-table">
      <thead><tr><th scope="col">Year</th><th scope="col">Who</th><th scope="col">How many</th></tr></thead>
      <tbody>
        {items.map((item) => {
          const { years, label, part } = say(item);
          const people = isFlow(item) || item.basis === 'people';
          return (
            <tr key={item.id} data-item={item.id}>
              <th scope="row">{years}</th>
              <td>
                {people && <Swatch group={groupOf(item)} kind={lookOf(item)} small={!isFlow(item) && !isWhole(item)} hatch={hatch} />}{label}
                {part && <small>{part}</small>}
                {item.warn && <small>{item.warn}</small>}
                {item.also?.map((other) => <small key={other.id}>Another record of the same: <Cited items={[other.id]} about={`${label}, ${said(other).years}`}>{amount(other)}{per(other)}, {how(other)}, {said(other).years}</Cited></small>)}
              </td>
              <td><Cited items={[item.id]} about={`${label}, ${years}`}><b>{amount(item)}{per(item)}</b><small>{how(item)}</small></Cited></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
