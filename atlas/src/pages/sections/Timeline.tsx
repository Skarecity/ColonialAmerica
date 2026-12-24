import { Fragment, type ReactNode, useState } from 'react';
import type { AtlasEvent } from '../../model/data.ts';
import { atlas, FIRST, LAST } from '../../ui/state.ts';
import { Cited } from '../cite.tsx';
import type { SectionProps, StoryFile } from '../types.ts';
import { chapterOf, Lines, type Period, toChapter, yearsOf } from './Chapter.tsx';
import { Caution, useFew } from './Day.tsx';
import { OnTheirPages } from './within.tsx';
import './Timeline.css';

const FEW = 7;

export function Timeline(props: SectionProps) {
  const { file, story, year, nameOf, placeOf, openPlace } = props;
  const events = [...file.events].sort((a, b) => a.year - b.year);
  const periods = [...(story?.periods ?? [])].sort((a, b) => a.from - b.from);
  if (events.length === 0 && periods.length === 0) return null;
  const theirs = <OnTheirPages {...{ file, year, nameOf, placeOf, openPlace }} what="events" />;
  return (
    <section className="pg-timeline">
      <h3>Timeline</h3>
      {events.some(onMap) && <p className="pg-note">Choose an event to take the whole atlas to its year.</p>}
      {story && periods.length > 0 ? <Chapters key={file.place.id} story={story} periods={periods} events={events} year={year} theirs={theirs} />
        : <Window place={file.place.id} events={events} year={year} theirs={theirs} />}
    </section>
  );
}

/** Without a story: the events round the chosen year, and a button for all of them. `theirs` leads to the events of the places within this one. */
function Window({ place, events, year, theirs }: { place: string; events: AtlasEvent[]; year: number; theirs: ReactNode }) {
  const [shown, button] = useFew(place, events.length, FEW, `Show all ${events.length} events`);
  const before = events.filter((event) => event.year < year).length;
  const start = Math.max(0, Math.min(before - Math.floor(FEW / 2), events.length - shown));
  const end = start + shown;
  return (
    <>
      {start > 0 && <p className="pg-note">{start === 1 ? 'One earlier event' : `${start} earlier events`}, from {events[0]!.year}</p>}
      <Events events={events.slice(start, end)} year={year} mark theirs={theirs} />
      {end < events.length && <p className="pg-note">{events.length - end === 1 ? 'One later event' : `${events.length - end} later events`}, to {events.at(-1)!.year}</p>}
      {button}
    </>
  );
}

/** With a story: its periods as chapters, and each event in the chapter of its year. That of the chosen year stands at the head of the page, so here is one line that leads up to it. */
function Chapters({ story, periods, events, year, theirs }: { story: StoryFile; periods: Period[]; events: AtlasEvent[]; year: number; theirs: ReactNode }) {
  const [touched, setTouched] = useState<Record<number, boolean>>({});
  const holds = (period: Period, when: number) => period.from <= when && when <= period.to;
  const current = chapterOf(story, year);
  const others = periods.filter((period) => period !== current);
  const isOpen = (period: Period) => touched[period.from] ?? (!current && period === periods[0]);
  const all = others.every(isOpen);
  const loose = events.filter((event) => !periods.some((period) => holds(period, event.year)));
  const between = (after: number, before: number) => {
    const these = loose.filter((event) => event.year > after && event.year < before);
    const mark = !current && year > after && year < before;
    return (these.length > 0 || mark) && <Events events={these} year={year} mark={mark} theirs={theirs} />;
  };
  return (
    <>
      {between(-Infinity, periods[0]!.from)}
      {periods.map((period, i) => {
        const inside = events.filter((event) => period === periods.find((each) => holds(each, event.year)));
        const here = period === current;
        const open = here || isOpen(period);
        return (
          <Fragment key={period.from}>
            <div className="pg-chapter" data-now={here || undefined}>
              <h4>
                {here ? <button type="button" onClick={toChapter}><span>{period.title}</span> <small>{yearsOf(period)}, above</small></button>
                  : <button type="button" aria-expanded={open} onClick={() => setTouched({ ...touched, [period.from]: !open })}>
                    <span>{period.title}</span> <small>{yearsOf(period)}</small>
                  </button>}
              </h4>
              {open && !here && <Lines period={period} story={story} />}
              {open && (inside.length > 0 || here) && <Events events={inside} year={year} mark={here} theirs={theirs} />}
              {!open && inside.length > 0 && <p className="pg-note">{inside.length === 1 ? 'One event' : `${inside.length} events`}</p>}
            </div>
            {between(period.to, periods[i + 1]?.from ?? Infinity)}
          </Fragment>
        );
      })}
      {others.length > 1 && (
        <button type="button" className="pg-more" aria-expanded={all} onClick={() => setTouched(Object.fromEntries(others.map((period) => [period.from, !all])))}>
          {all ? 'Close the chapters' : current ? `Open the other ${others.length} chapters` : `Open all ${others.length} chapters`}
        </button>
      )}
    </>
  );
}

/** Events in order of time. With `mark`, the chosen year stands among them in its place. */
function Events({ events, year, mark, theirs }: { events: AtlasEvent[]; year: number; mark: boolean; theirs: ReactNode }) {
  const at = events.findIndex((event) => event.year >= year);
  const now = mark && (
    <li key="now" className="pg-thisyear"><b>{year}</b> <span>{events[at]?.year === year ? 'the year on the map' : <>the year on the map: no event found.{theirs}</>}</span></li>
  );
  const rows = events.map((event) => <Event key={event.id} event={event} now={event.year === year} />);
  return <ol>{at < 0 ? [...rows, now] : [...rows.slice(0, at), now, ...rows.slice(at)]}</ol>;
}

/** The slider has no year for an event outside its range, so that one cannot be chosen. */
const onMap = ({ year }: AtlasEvent) => year >= FIRST && year <= LAST;

function Event({ event, now }: { event: AtlasEvent; now: boolean }) {
  const { year, title, cite, warn } = event;
  return (
    <li className="pg-event" aria-current={now ? 'date' : undefined}>
      {onMap(event) ? <button type="button" onClick={() => atlas.setYear(year)}><b>{year}</b> <span>{title}</span></button>
        : <p className="pg-off"><b>{year}</b> <span>{title}</span></p>}
      <div>
        <Cited items={[cite.item]} about={`${title}, ${year}`}>{cite.text} </Cited>
        <Caution cite={cite} warn={warn} />
      </div>
    </li>
  );
}
