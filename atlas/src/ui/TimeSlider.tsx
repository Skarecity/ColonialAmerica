// The rail along the foot of the table: a scale of years with a bar over each, as tall as the number of records that year.
import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { AtlasData } from '../data/load.ts';
import { isActive, placesOn, spotOf } from '../map/places.ts';
import type { Coverage, PlaceRow } from '../model/data.ts';
import { atlas, useAtlas } from './state.ts';
import './TimeSlider.css';

const TICKS = [1492, 1550, 1600, 1650, 1700, 1750, 1804];
const YEARS_A_SECOND = 6;
/** Every bar stands on a foot this tall, as a share of the strip. Without it a single record could not be seen. */
const FOOT = 0.07;

// ---- The sums -----------------------------------------------------------------------------------------------------------------------

export interface PlaceCount {
  /** Places with a figure of that very year for how many people lived there. */
  counted: number;
  /** Places that were counted that year only as part of their group of islands. */
  together: number;
  /** Places on the map that year whose research is done. */
  outOf: number;
}

/** The Leeward Islands are a group: their figure is for all of them, and the islands are the places. Grenada is a place, though Carriacou lies in it. */
function isGroup(place: PlaceRow, places: PlaceRow[]): boolean {
  const holdsItsLike = places.some(({ partOf, kind }) => partOf === place.id && kind === place.kind);
  return holdsItsLike && (place.kind === 'nation' || (place.kind === 'colony' && place.page === 'card'));
}

/** Each place and year with a figure of its people: from coverage.json, which knows every page, or else from the figures on the map. */
function peopleCounted(facts: AtlasData['facts'], coverage?: Pick<Coverage, 'first' | 'counted'>): { place: string; year: number }[] {
  if (coverage?.counted) return coverage.counted.flatMap((ids, i) => ids.map((place) => ({ place, year: coverage.first + i })));
  return facts.filter(({ metric }) => metric === 'population');
}

/** For each year from `first` to `last`: how many places have a count or an estimate of how many people lived there. A town counts for its colony. */
export function placeCounts({ places, facts, coverage }: Pick<AtlasData, 'places' | 'facts'> & { coverage?: Pick<Coverage, 'first' | 'counted'> }, first: number, last: number): PlaceCount[] {
  const byId = new Map(places.map((place) => [place.id, place]));
  const counted = new Map<number, Set<string>>();
  for (const { place, year } of peopleCounted(facts, coverage)) {
    const row = byId.get(place);
    const home = row?.kind === 'town' ? row.partOf ?? place : place;
    counted.set(year, (counted.get(year) ?? new Set()).add(home));
  }
  const groups = new Set(places.filter((place) => isGroup(place, places)).map(({ id }) => id));
  const own = placesOn({ places } as AtlasData).filter(({ id, built, kind }) => built && !groups.has(id) && (kind === 'colony' || kind === 'nation'));

  return Array.from({ length: last - first + 1 }, (_, i) => {
    const year = first + i;
    const found = counted.get(year);
    // The same test as the map's own: a people that had been moved off the map is no longer one of its places.
    const here = own.filter((place) => isActive(place, year) && spotOf(place, year) !== null);
    const withGroup = ({ id, partOf }: PlaceRow) => partOf !== undefined && groups.has(partOf) && !found?.has(id) && found?.has(partOf);
    return { counted: here.filter(({ id }) => found?.has(id)).length, together: here.filter(withGroup).length, outOf: here.length };
  });
}

/**
 * The sentence for a year. The short one, for a narrow screen, must be true by itself, so it still says that the record is of people:
 * the same year may have records of other things. It never begins with "people", because it stands after the year.
 */
export function sentence({ counted, together, outOf }: PlaceCount, short = false): string {
  if (counted === 0 && together > 0) return short ? 'only groups record people' : `no record found of how many people lived in any one of ${outOf} places, only of a group of them together`;
  if (counted === 0) return short ? 'no record of how many lived' : `no record found of how many people lived in any of ${outOf} places`;
  const places = `${counted} of ${outOf} places`;
  if (short) return `${places} ${counted === 1 ? 'records' : 'record'} people`;
  return `${places} ${counted === 1 ? 'has' : 'have'} a count or an estimate of how many people lived there`;
}

/**
 * How many records a year has. `flows` is every record of people or goods being moved. `people` and `goods` are the same records told
 * apart, and are there only if coverage.json tells them apart.
 */
export interface Records { facts: number; flows: number; events: number; people?: number; goods?: number }
/** coverage.json, with one number a year for everything moved, or with one for people and one for goods. */
export type Counts = Pick<Coverage, 'first' | 'last' | 'facts' | 'events'> & { flows?: number[]; people?: number[]; goods?: number[] };
export function recordsOf(coverage: Counts, year: number): Records {
  const at = (years: number[]) => years[year - coverage.first] ?? 0;
  const [facts, events] = [at(coverage.facts), at(coverage.events)];
  if (!coverage.people || !coverage.goods) return { facts, events, flows: at(coverage.flows ?? []) };
  const [people, goods] = [at(coverage.people), at(coverage.goods)];
  return { facts, events, people, goods, flows: people + goods };
}
const total = ({ facts, flows, events }: Records) => facts + flows + events;

/**
 * `48 figures, 1 event, 19 records of people carried or moved, 18 records of goods moved`. A kind with no record is left out. Many of the
 * people were captives, so they never share a number with goods: while the file has only one number for both, the words are there and the
 * number is not.
 */
export function tally(records: Records, short = false): string {
  const { facts, flows, events, people, goods } = records;
  const some = (n: number, one: string, many: string) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : []);
  const parts = [...some(facts, 'figure', 'figures'), ...some(events, 'event', 'events')];
  if (flows > 0 && short) parts.push(parts.length > 0 ? 'movements' : 'movements of people or of goods');
  else if (people !== undefined && goods !== undefined) parts.push(...some(people, 'record of people carried or moved', 'records of people carried or moved'), ...some(goods, 'record of goods moved', 'records of goods moved'));
  else if (flows > 0) parts.push('movements of people or of goods');
  return parts.join(', ') || 'no record of any kind found';
}

/** What a screen reader says for a year. */
export const spoken = (year: number, count: PlaceCount, records: Records) => `${year}: ${sentence(count)}. ${tally(records)}.`;

/** The nearest year before (-1) or after (1) this one with a record of any kind, or null. */
export function nextRecord(coverage: Counts, year: number, way: -1 | 1): number | null {
  for (let y = year + way; y >= coverage.first && y <= coverage.last; y += way) if (total(recordsOf(coverage, y)) > 0) return y;
  return null;
}

/** How tall the bar of a year is, from 0 (no record, no bar) to 1 (the fullest year). */
export function barHeight(records: number, most: number): number {
  return records > 0 ? FOOT + (1 - FOOT) * (records / most) : 0;
}

/** Where Play goes next, or null at the end. */
export const yearAfter = (year: number, last: number): number | null => (year < last ? year + 1 : null);

// ---- What is drawn ------------------------------------------------------------------------------------------------------------------

const Strip = memo(function Strip({ coverage, year }: { coverage: Counts; year: number }) {
  const { most, bars } = useMemo(() => {
    const totals = Array.from({ length: coverage.last - coverage.first + 1 }, (_, i) => total(recordsOf(coverage, coverage.first + i)));
    const top = Math.max(1, ...totals);
    return { most: top, bars: totals.map((n, i) => (n > 0 ? `M${i} 0V${-barHeight(n, top).toFixed(3)}` : '')).join('') };
  }, [coverage]);
  const now = Math.max(barHeight(total(recordsOf(coverage, year)), most), FOOT);
  return (
    <svg className="tbl-strip" viewBox={`0 -1 ${coverage.last - coverage.first} 1`} preserveAspectRatio="none" aria-hidden="true">
      <path d={bars} />
      <path className="tbl-now" d={`M${year - coverage.first} 0V${-now.toFixed(3)}`} />
    </svg>
  );
});

const STILL = '(prefers-reduced-motion: reduce)';
function useStill(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = matchMedia(STILL);
      query.addEventListener('change', changed);
      return () => query.removeEventListener('change', changed);
    },
    () => matchMedia(STILL).matches,
    () => false,
  );
}

const ICONS = { earlier: 'M10 2 4 8l6 6', later: 'm6 2 6 6-6 6', play: 'M4 2v12l9-6z', stop: 'M3 3h10v10H3z' };
function Knob({ icon, name, about, off = false, press, ...rest }: { icon: keyof typeof ICONS; name: string; about: string; off?: boolean; press: () => void; 'data-play'?: true }) {
  return (
    <button type="button" aria-label={about} aria-disabled={off || undefined} onClick={off ? undefined : press} {...rest}>
      <svg viewBox="0 0 16 16" aria-hidden="true" data-icon={icon}><path d={ICONS[icon]} /></svg>
      <span>{name}</span>
    </button>
  );
}

/** The width of the rail decides which one is seen. Whichever it is, a screen reader reads the full one. */
const InTwoLengths = ({ full, brief }: { full: string; brief: string }) => <><span className="tbl-full">{full}</span><span className="tbl-brief" aria-hidden="true">{brief}</span></>;

export function TimeSlider({ coverage, data }: { coverage: Coverage; data: AtlasData }) {
  const { year, setYear } = useAtlas();
  const { first, last } = coverage;
  const counts = useMemo(() => placeCounts(data, first, last), [data, first, last]);
  const [playing, setPlaying] = useState(false);
  /** Read out after a button is pressed. The slider itself reads out its own value. */
  const [said, setSaid] = useState('');
  const still = useStill();

  const input = useRef<HTMLInputElement>(null);
  const frame = useRef(0);
  const count = counts[year - first] ?? { counted: 0, together: 0, outOf: 0 };
  const records = recordsOf(coverage, year);
  const before = nextRecord(coverage, year, -1);
  const after = nextRecord(coverage, year, 1);

  // The thumb follows the hand at once; the rest of the atlas follows at most once a frame.
  const follow = () => {
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0;
      if (input.current) setYear(Number(input.current.value));
    });
  };
  useEffect(() => () => { cancelAnimationFrame(frame.current); frame.current = 0; }, []);
  useEffect(() => { if (input.current && !frame.current) input.current.value = String(year); }, [year]);

  const byTens = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const step = { PageUp: 10, PageDown: -10 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const slider = event.currentTarget;
    slider.value = String(Number(slider.value) + step);
    follow();
  };

  useEffect(() => {
    if (!playing) return;
    const stop = () => setPlaying(false);
    // The Play button stops itself, so a press on it must not count here as well: it would stop and then start again.
    const touched = (event: Event) => {
      const onPlay = event.target instanceof Element && event.target.closest('[data-play]') !== null;
      const presses = !(event instanceof KeyboardEvent) || event.key === 'Enter' || event.key === ' ';
      if (!(onPlay && presses && event.type !== 'wheel')) stop();
    };
    const timer = setInterval(() => {
      const next = yearAfter(atlas.get().year, last);
      if (next !== null) setYear(next);
      if (next === null || next === last) stop();
    }, 1000 / YEARS_A_SECOND);
    const kinds = ['pointerdown', 'keydown', 'wheel'] as const;
    for (const kind of kinds) addEventListener(kind, touched, { capture: true, passive: true });
    return () => {
      clearInterval(timer);
      for (const kind of kinds) removeEventListener(kind, touched, { capture: true });
    };
  }, [playing, last, setYear]);

  const go = (to: number) => {
    setYear(to);
    setSaid(spoken(to, counts[to - first] ?? count, recordsOf(coverage, to)));
  };
  const play = () => {
    if (playing) return setPlaying(false);
    if (still) return go(Math.min(year + 1, last));
    if (year === last) setYear(first);
    setSaid('');
    setPlaying(true);
  };

  return (
    <div className="tbl-rail">
      <div className="tbl-railhead">
        <details className="tbl-counts" onKeyDown={(event) => {
          // This Escape is for the card, not for the page that is open beside it.
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')!.focus();
        }}>
          <summary data-none={total(records) === 0 || undefined}>
            <span className="tbl-told"><strong>{year}</strong> <InTwoLengths full={sentence(count)} brief={sentence(count, true)} /></span>
            <span className="tbl-tally" data-apart={records.people !== undefined || undefined}>
              <InTwoLengths full={tally(records)} brief={tally(records, true)} />
              <span className="tbl-what">What counts</span>
            </span>
          </summary>
          <WhatCounts year={year} count={count} records={records} />
        </details>
        <div className="tbl-jumps" role="group" aria-label="Move through the years">
          <Knob icon="earlier" name="Earlier" about={before === null ? 'Earlier: no record before this year' : `Earlier year with a record: ${before}`} off={before === null} press={() => { if (before !== null) go(before); }} />
          {still
            ? <Knob icon="play" name="Next" about="Next year" off={year === last} press={play} data-play />
            : <Knob icon={playing ? 'stop' : 'play'} name={playing ? 'Stop' : 'Play'} about={playing ? 'Stop' : 'Play, year by year'} press={play} data-play />}
          <Knob icon="later" name="Later" about={after === null ? 'Later: no record after this year' : `Later year with a record: ${after}`} off={after === null} press={() => { if (after !== null) go(after); }} />
        </div>
      </div>
      <div className="tbl-scale">
        <Strip coverage={coverage} year={year} />
        <input ref={input} type="range" className="tbl-years" min={first} max={last} step={1} defaultValue={year} aria-label="Year" aria-valuetext={spoken(year, count, records)} onInput={follow} onKeyDown={byTens} />
        <div className="tbl-ticks" aria-hidden="true">
          {TICKS.map((tick) => <span key={tick} style={{ left: `${((tick - first) / (last - first)) * 100}%` }}>{tick}</span>)}
        </div>
      </div>
      <p className="tbl-spoken" role="status">{said}</p>
    </div>
  );
}

function WhatCounts({ year, count, records }: { year: number; count: PlaceCount; records: Records }): ReactNode {
  return (
    <div>
      <p><strong>{year}: {tally(records)}.</strong> The bar over a year stands for all of these together. A year without a bar has no record.</p>
      <p>A figure is any number in the atlas for that year: people, crops, prices. A record of people or of goods being moved counts in every year that its source covers.{records.flows > 0 && records.people === undefined && ' Their number is left out, because the records of people, many of them captives, are not yet counted apart from the records of goods.'}</p>
      <p>A place has a record of its people if someone counted or estimated them that year: all of them, one group, or one part, such as a town.{count.together > 0 && ` In ${year}, some places were counted only together with their neighbours, and are not included.`}</p>
      <p>The {count.outOf} places are those on the map in {year} that this atlas has researched so far. A town is part of its colony. A few figures are only on the page of a place, not on the map, and those places are not included.</p>
    </div>
  );
}
