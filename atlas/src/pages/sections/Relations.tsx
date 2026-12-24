// The relations diagram: the parties of a place, joined by the ties recorded for the chosen year.
import { Fragment, type ReactNode, useCallback, useId, useMemo, useState } from 'react';
import { atlas, FIRST, LAST } from '../../ui/state.ts';
import { Cited } from '../cite.tsx';
import type { SectionProps } from '../types.ts';
import { activeIn, type Bond, byRecord, draw, frame, gather, headed, nearestYears, others, type Rec, SIDES, upper, yearsOf } from './relations.ts';
import { OnTheirPages, placesWith } from './within.tsx';
import './Relations.css';

/** The room in Table's panel, until the page has measured its own. */
const PANEL = 327;
const kindClass = (nature: string) => `pg-rel-${nature.replace(/[^a-z]+/g, '-')}`;
const pair = (b: Bond) => `${b.a.label} and ${b.b.label}`;

export function Relations({ file, story, year, nameOf, placeOf, openPlace }: SectionProps) {
  const relations = useMemo(() => gather(file, story, nameOf), [file, story, nameOf]);
  const { bonds, aside, undated } = relations;
  if (bonds.length + aside.length + undated.length === 0) return null;
  const now = activeIn(bonds, year);
  // A story has chosen what to show, so what it leaves out stays folded away. Without one, the year's own records are told in full.
  const beside = story ? [] : activeIn(aside, year);
  const more = aside.filter((record) => !beside.includes(record));
  const among = aside.length === 0 ? '' : story ? ' between these parties' : ' between two parties';
  const rest = others(bonds, year, among);
  const nothing = !story && beside.length === 0;
  return (
    <section className="pg-rel">
      <h3>{`Who dealt with whom in ${year}`}</h3>
      {now.length > 0 ? <Diagram relations={relations} now={now} year={year} />
        : <NoTie what={nothing ? 'a tie' : `a tie${among}`} near={nothing ? [...bonds, ...aside] : bonds} year={year} theirs={nothing && placesWith(file, year, 'ties', (id) => placeOf(id)?.partOf).length > 0 && <OnTheirPages {...{ file, year, nameOf, placeOf, openPlace }} what="ties" />} />}
      {headed(beside, year).map(({ id, title, list }) => <Fragment key={id}><h4>{title}</h4><Records list={list} /></Fragment>)}
      {rest && <p className="pg-rel-note">{rest}</p>}
      {more.length > 0 && (
        <details>
          <summary>{story ? 'Other ties, not in the diagram' : `${beside.length > 0 ? 'More records' : 'Records'} that name several parties`} ({more.length})</summary>
          <Records list={more} />
        </details>
      )}
      {undated.length > 0 && (
        <details>
          <summary>More ties, told in words ({undated.length})</summary>
          <p className="pg-rel-note">These are not in the diagram, because our data for this page does not hold their years.</p>
          <ul className="pg-rel-list">
            {undated.map((cite) => <li key={cite.item}><p><Cited items={[cite.item]} about="a tie between parties">{cite.text}</Cited></p></li>)}
          </ul>
        </details>
      )}
    </section>
  );
}

const Records = ({ list }: { list: Rec[] }) => <ul className="pg-rel-list">{list.map((record) => <li key={record.tie} data-aside={record.tie}><Told record={record} /></li>)}</ul>;

/** `near` holds the records whose years are offered instead, `theirs` leads to the pages of the places within this one. */
function NoTie({ what, near: records, year, theirs }: { what: string; near: Rec[]; year: number; theirs: ReactNode }) {
  const near = nearestYears(records, year, FIRST, LAST);
  return (
    <>
      <p>No record found of {what} in {year}.{theirs}{near.length > 0 && ` The nearest ${theirs ? 'here ' : ''}${near.length > 1 ? 'are' : 'is'} from:`}</p>
      {near.length > 0 && (
        <p className="pg-rel-near">
          {near.map((y) => <button key={y} type="button" aria-label={`Go to ${y}`} onClick={() => atlas.setYear(y)}>{y}</button>)}
        </p>
      )}
    </>
  );
}

function Diagram({ relations, now, year }: { relations: ReturnType<typeof gather>; now: Bond[]; year: number }) {
  const said = useId();
  const [width, setWidth] = useState(PANEL);
  const measure = useCallback((host: HTMLDivElement | null) => {
    if (!host) return;
    const watch = new ResizeObserver(() => setWidth(Math.max(280, host.clientWidth)));
    watch.observe(host);
    return () => watch.disconnect();
  }, []);
  // A record is chosen as a whole, with every pair it joins. Until the reader chooses, the one that belongs most to this year: the shortest.
  const [picked, pick] = useState<string | null>(null);
  const records = byRecord(now);
  const chosen = records.find(([b]) => b!.tie === picked) ?? records.reduce((best, r) => (span(r[0]!) < span(best[0]!) ? r : best));

  const fixed = useMemo(() => frame(relations, width), [relations, width]);
  const { height, drawn } = draw(fixed, now);
  const { names, run, spots, heads } = fixed;
  const involved = new Set(now.flatMap((b) => [b.a.id, b.b.id]));
  // With a story every party is always there; without one, only those of the year.
  const shown = [...spots.values()].filter(({ party }) => fixed.height !== null || involved.has(party.id));

  return (
    <>
      <div className="pg-rel-diagram" ref={measure} style={{ height }} role="group" aria-label={`Diagram of the ties of ${year}. The same ties follow as a list.`}>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          {[...drawn].sort((x, y) => Number(chosen.includes(x.bond)) - Number(chosen.includes(y.bond))).map(({ bond, run: line, ends }) => (
            <g key={bond.id} className={`pg-rel-tie ${kindClass(bond.nature)}`} data-chosen={chosen.includes(bond)}>
              {ends.map((d, i) => <path key={i} className="pg-rel-end" d={d} />)}
              <path className="pg-rel-run" d={line} />
              <path className="pg-rel-over" d={line} />
            </g>
          ))}
        </svg>
        {heads.map(({ side, column, top }) => (
          <p key={`${side}${column}`} className="pg-rel-head" data-side={side} data-column={column} style={{ top, width: names }}><i aria-hidden="true" />{SIDES[side]}</p>
        ))}
        {shown.map(({ party, column, top, height: tall }) => (
          <p key={party.id} className="pg-rel-party" data-side={party.side ?? undefined} data-column={column} data-on={involved.has(party.id)}
            data-chosen={chosen.some((b) => party === b.a || party === b.b)} style={{ top, height: tall, width: names }}><span>{party.label}</span></p>
        ))}
        {drawn.map(({ bond, y }) => (
          <button key={bond.id} type="button" className="pg-rel-word" data-tie={bond.tie} aria-pressed={chosen.includes(bond)} aria-controls={said}
            aria-label={`${upper(bond.nature)}, ${yearsOf(bond)}: ${pair(bond)}`} style={{ left: run[0], width: run[1] - run[0], top: y - 28 }}
            onClick={() => pick(bond.tie)}><span>{bond.nature}</span></button>
        ))}
      </div>
      <div className="pg-rel-said" id={said} aria-live="polite"><Told record={chosen[0]!} pairs={chosen} /></div>
      <details>
        <summary>{records.length === 1 ? 'This tie as a list' : `These ${records.length} ties as a list`}</summary>
        <ul className="pg-rel-list">{records.map((pairs) => <li key={pairs[0]!.tie} data-tie={pairs[0]!.tie}><Told record={pairs[0]!} pairs={pairs} /></li>)}</ul>
      </details>
    </>
  );
}
const span = (b: Rec) => (b.to ?? b.from) - b.from;

function Told({ record, pairs = [] }: { record: Rec; pairs?: Bond[] }) {
  const { nature, warn, cite } = record;
  const who = (pairs.length > 0 ? pairs.map(pair) : record.who).join('; ');
  return (
    <>
      <p className="pg-rel-what"><b>{upper(nature)}</b>, {yearsOf(record)}<br />{who}</p>
      <p><Cited items={[cite.item]} about={`${nature}, ${yearsOf(record)}, ${who}`}>{cite.text}</Cited></p>
      {warn && <p className="pg-rel-note">{warn}</p>}
    </>
  );
}
