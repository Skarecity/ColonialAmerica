import { type ReactNode, useState } from 'react';
import type { Cite } from '../../model/types.ts';
import type { FullCite, Life, Span } from '../../model/data.ts';
import { Cited } from '../cite.tsx';
import type { Line, SectionProps, StoryFile } from '../types.ts';
import './Day.css';

/** The compiled facts name their aspects in one word. This is what a reader sees, and the order of a day. */
const ASPECTS: Record<string, string> = {
  work: 'Work', food: 'Food', housing: 'Housing', dress: 'Clothing', family: 'Family', religion: 'Worship', health: 'Health', learning: 'Learning',
  law: 'Law', towns: 'Towns',
};

/** How many parts of life stand open at first: those of the chosen year, or the nearest where none is of that year. */
const MOST = 6;
const NEAREST = 4;

interface Entry { key: string; aspect: string; when: string; span: Span | null; lines?: Line[]; life?: Life }

export function Day({ file, story, year }: SectionProps) {
  const entries = story?.day.length ? fromStory(story) : fromFacts(file.life);
  const nearest = (records: Entry[]) => Math.min(...records.map(({ span }) => away(span, year)));
  // The parts of life nearest to the chosen year stand first; those equally near keep the order they were written in.
  const aspects = [...new Set(entries.map((entry) => entry.aspect))].map((aspect) => ({
    aspect, entries: entries.filter((entry) => entry.aspect === aspect).sort((a, b) => nearer(away(a.span, year), away(b.span, year))),
  })).sort((a, b) => nearer(nearest(a.entries), nearest(b.entries)));
  const ofYear = aspects.filter(({ entries: records }) => nearest(records) === 0).length;
  const few = Math.min(aspects.length, ofYear > 0 ? Math.min(ofYear, MOST) : NEAREST);
  const [shown, button] = useFew(file.place.id, entries.length, few, `Show all ${entries.length} records of daily life`);
  if (entries.length === 0) return null;
  const all = shown === entries.length;
  return (
    <section className="pg-day">
      <h3>A day here</h3>
      {entries.every(({ span }) => span !== null && away(span, year) > 0) && <p className="pg-note">No record found for {year}. These are from other years.</p>}
      <dl>
        {(all ? aspects : aspects.slice(0, few)).map(({ aspect, entries: records }) => (
          <div key={aspect}>
            <dt>{aspect}</dt>
            {(all ? records : records.slice(0, 1)).map((entry) => (
              <dd key={entry.key} data-away={entry.span !== null && away(entry.span, year) > 0 ? true : undefined}>
                {entry.when && <span className="pg-when">{entry.when}</span>}
                {entry.life && <p><Cited items={[entry.life.cite.item]} about={`${aspect}, ${entry.when}`}>{entry.life.cite.text} </Cited><Caution cite={entry.life.cite} warn={entry.life.warn} /></p>}
                {story && entry.lines?.map((line, i) => <p key={i}><Told line={line} story={story} about={[aspect, entry.when].filter(Boolean).join(', ')} /></p>)}
              </dd>
            ))}
          </div>
        ))}
      </dl>
      {button}
    </section>
  );
}

/**
 * A long list shows its first few, and a button for the rest. Gives how many to show, and the button.
 * It closes again on another place's page. One item is never hidden alone: the button would take its room.
 */
export function useFew(place: string, total: number, few: number, more: string): [shown: number, button: ReactNode] {
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (total <= few + 1) return [total, null];
  const open = openFor === place;
  return [open ? total : few,
    <button type="button" className="pg-more" aria-expanded={open} onClick={() => setOpenFor(open ? null : place)}>{open ? 'Show fewer' : more}</button>];
}

/** A sentence of the page's story with its sources, and a caution where not one of them was read. */
export function Told({ line, story, about }: { line: Line; story: StoryFile; about: string }) {
  const cites = line.cites.map((item) => story.cites[item]).filter((cite): cite is FullCite => cite !== undefined);
  const best = cites.find((cite) => cite.verification === 'read_in_source') ?? cites.find((cite) => cite.verification === 'search_snippet') ?? cites[0];
  return <><Cited items={line.cites} about={about}>{line.text} </Cited>{best && <Caution cite={best} />}</>;
}

/** What a reader should know before trusting a statement, in words beside it. */
export function Caution({ cite, warn }: { cite: Cite; warn?: string }) {
  const read = { read_in_source: '', search_snippet: 'We saw only a search extract of this source.', recalled: 'From general knowledge, not checked in a source.' }[cite.verification];
  const words = [warn, read].filter(Boolean).join(' ');
  return words ? <small className="pg-caution">{words}</small> : null;
}

function fromFacts(life: Life[]): Entry[] {
  const order = Object.keys(ASPECTS);
  const place = (aspect: string) => (order.indexOf(aspect) + order.length) % order.length;
  return [...life].sort((a, b) => place(a.aspect) - place(b.aspect))
    .map((record) => ({ key: record.id, aspect: named(record.aspect), when: record.period, span: spanOf(record.period), life: record }));
}

function fromStory(story: StoryFile): Entry[] {
  return story.day.map(({ aspect, from, to, lines }, i) => ({
    key: `day-${i}`, aspect: named(aspect), lines,
    when: from === undefined ? (to === undefined ? '' : `until ${to}`) : to === undefined ? `from ${from}` : from === to ? String(from) : `${from} to ${to}`,
    span: from === undefined && to === undefined ? null : [from ?? -Infinity, to ?? Infinity],
  }));
}

const named = (aspect: string) => ASPECTS[aspect] ?? aspect.charAt(0).toUpperCase() + aspect.slice(1).replaceAll('_', ' ');

/** For sorting. Two records without a year are equally far: Infinity less Infinity is no number. */
const nearer = (a: number, b: number) => (a === b ? 0 : a - b);

/** Years between a record and the chosen year. A record without a year comes last. */
function away(span: Span | null, year: number): number {
  return span === null ? Infinity : Math.max(0, span[0] - year, year - span[1]);
}

/**
 * The years that a printed period names: `1640s-1650s`, `c. 1650`, `Antigua, 1787`, `from 1661`, `17th-18th centuries`. It decides only
 * what comes first and what is fainter; the period itself is always printed. Null where it names no year.
 */
export function spanOf(period: string): Span | null {
  const found: Span[] = [];
  for (const [, digits, plural, short, century] of period.matchAll(/(\d{4})(s?)(?:[-–](\d{2})(?!\d))?|(\d{2})(?:st|nd|rd|th)\b/g)) {
    if (century) {
      found.push([(Number(century) - 1) * 100, Number(century) * 100 - 1]);
      continue;
    }
    const from = Number(digits);
    found.push([from, short ? Number(digits!.slice(0, 2) + short) : plural ? from + (from % 100 === 0 ? 99 : 9) : from]);
  }
  if (found.length === 0) return null;
  const about = /\bc\.|\babout\b/.test(period) ? 5 : 0;
  // Only `from` and `onward` say that a thing went on. `After 1750` does not say for how long.
  const open = /\bfrom\b|\bonward\b/.test(period);
  return [Math.min(...found.map(([from]) => from)) - about, open ? Infinity : Math.max(...found.map(([, to]) => to)) + about];
}
