// The relations diagram: the parties of a place, joined by the ties recorded for the chosen year.
import { useCallback, useId, useMemo, useState } from 'react';
import { atlas, FIRST, LAST } from '../../ui/state.ts';
import { Cited } from '../cite.tsx';
import type { SectionProps } from '../types.ts';
import { activeIn, type Bond, draw, frame, gather, nearestYears, others, SIDES, upper, yearsOf } from './relations.ts';
import './Relations.css';

/** The room in Table's panel, until the page has measured its own. */
const PANEL = 327;
const kindClass = (nature: string) => `pg-rel-${nature.replace(/[^a-z]+/g, '-')}`;
const pair = (b: Bond) => `${b.a.label} and ${b.b.label}`;

export function Relations({ file, story, year, nameOf }: SectionProps) {
  const relations = useMemo(() => gather(file, story, nameOf), [file, story, nameOf]);
  const { bonds, undrawn, crowded } = relations;
  if (bonds.length === 0 && undrawn.length === 0) return null;
  const now = activeIn(bonds, year);
  const rest = others(bonds, year);
  return (
    <section className="pg-rel">
      <h3>{`Who dealt with whom in ${year}`}</h3>
      {now.length > 0 ? <Diagram relations={relations} now={now} year={year} /> : <NoTie bonds={bonds} year={year} />}
      {rest && <p className="pg-rel-note">{rest}</p>}
      {crowded > 0 && (
        <p className="pg-rel-note">
          {crowded === 1 ? 'One more record names' : `${crowded} more records name`} three or more parties at once and {crowded === 1 ? 'is' : 'are'} not shown here.
        </p>
      )}
      {undrawn.length > 0 && (
        <>
          <h4>Ties whose years are not on this page</h4>
          <ul className="pg-rel-list">
            {undrawn.map((cite) => <li key={cite.item}><p><Cited items={[cite.item]} about="a tie between parties">{cite.text}</Cited></p></li>)}
          </ul>
        </>
      )}
    </section>
  );
}

function NoTie({ bonds, year }: { bonds: Bond[]; year: number }) {
  const near = nearestYears(bonds, year, FIRST, LAST);
  return (
    <>
      <p>No record found of a tie between two parties in {year}.{near.length > 0 && ` The nearest ${near.length > 1 ? 'are' : 'is'} from:`}</p>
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
  const [picked, pick] = useState<string | null>(null);
  // Until the reader chooses, the tie that belongs most to this year: the shortest.
  const chosen = now.find((b) => b.id === picked) ?? now.reduce((best, b) => (span(b) < span(best) ? b : best));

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
          {[...drawn].sort((x, y) => Number(x.bond === chosen) - Number(y.bond === chosen)).map(({ bond, run: line, ends }) => (
            <g key={bond.id} className={`pg-rel-tie ${kindClass(bond.nature)}`} data-chosen={bond === chosen}>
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
            data-chosen={party === chosen.a || party === chosen.b} style={{ top, height: tall, width: names }}><span>{party.label}</span></p>
        ))}
        {drawn.map(({ bond, y }) => (
          <button key={bond.id} type="button" className="pg-rel-word" data-tie={bond.id} aria-pressed={bond === chosen} aria-controls={said}
            aria-label={`${upper(bond.nature)}, ${yearsOf(bond)}: ${pair(bond)}`} style={{ left: run[0], width: run[1] - run[0], top: y - 28 }}
            onClick={() => pick(bond.id)}><span>{bond.nature}</span></button>
        ))}
      </div>
      <div className="pg-rel-said" id={said} aria-live="polite"><Told bond={chosen} /></div>
      <details className="pg-rel-twin">
        <summary>{now.length === 1 ? 'This tie as a list' : `These ${now.length} ties as a list`}</summary>
        <ul className="pg-rel-list">{now.map((b) => <li key={b.id} data-tie={b.id}><Told bond={b} /></li>)}</ul>
      </details>
    </>
  );
}
const span = (b: Bond) => (b.to ?? b.from) - b.from;

function Told({ bond }: { bond: Bond }) {
  const { nature, warn, cite } = bond;
  return (
    <>
      <p className="pg-rel-what"><b>{upper(nature)}</b>, {yearsOf(bond)}<br />{pair(bond)}</p>
      <p><Cited items={[cite.item]} about={`${nature}, ${yearsOf(bond)}, ${pair(bond)}`}>{cite.text}</Cited></p>
      {warn && <p className="pg-rel-note">{warn}</p>}
    </>
  );
}
