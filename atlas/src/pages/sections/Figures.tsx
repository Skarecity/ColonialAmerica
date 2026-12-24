// Dated figures that no chart draws, under a heading of their own: see other-figures.ts.
import { isUnread } from '../../model/rules.ts';
import { Cited } from '../cite.tsx';
import { KindMark } from '../SourceDrawer.tsx';
import type { SectionProps } from '../types.ts';
import { forYear, type Part, PARTS, type someOf, type Told, toldIn } from './other-figures.ts';
import { away, groupBy, yearsIn } from './trade-ribbons.ts';
import './Figures.css';

/** Whether any of these parts has a figure, near the year or not. */
export const hasFigures = (file: SectionProps['file'], parts: Part[]): boolean => toldIn(file).some(({ part }) => parts.includes(part));

/** `bare`: the section has the heading already. */
export function Figures({ file, year, parts, bare = false }: Pick<SectionProps, 'file' | 'year'> & { parts: Part[]; bare?: boolean }) {
  return <>{parts.map((part) => {
    const { now, then, today } = forYear(file, part, year), { title, note }: { title: string; note?: string } = PARTS[part];
    if (now.length + then.length + today.length === 0) return null;
    const pieza = [...now, ...then].some(({ fact }) => fact.unit.startsWith('piezas'));
    return <div key={part} className="pg-figures">
      {!bare && <h4>{title}</h4>}
      {note && <p>{note}{pieza && ' A “pieza de Indias” was a unit of labour, not a person: one healthy adult. Children, and people who were sick or old, counted as part of one, so more people were shipped than piezas.'}</p>}
      <Rows rows={now} year={year} />
      {then.length > 0 && <details open={now.length === 0}><summary>At other times ({then.length})</summary><Rows rows={then} year={year} /></details>}
      {today.length > 0 && <><p>From a study of people living today, not a figure of any year of this atlas:</p><Rows rows={today} year={year} today /></>}
    </div>;
  })}</>;
}

/** Figures of one kind stand together under their words, and a caution that several of them share is said once, over them. */
function Rows({ rows, year, today }: { rows: Told[]; year: number; today?: boolean }) {
  if (rows.length === 0) return null;
  return <table>{[...groupBy(rows, ({ label, scope }) => `${label}|${scope}`)].map(([key, some]) => {
    const { label, scope } = some[0]!, series = some.length > 1;
    const shared = series ? [...groupBy(some.filter(({ fact }) => fact.warn), cautionOf)].filter(([, those]) => those.length > 1) : [];
    return <tbody key={key}>
      {series && <tr className="pg-figures-of"><th scope="rowgroup" colSpan={2}>{label}{scope && <small>{scope}</small>}
        {shared.map(([caution, those]) => <small key={caution}>{those.length < some.length && `${yearsIn(those.map(({ fact }) => fact))}: `}{caution}</small>)}</th></tr>}
      {some.map((told) => {
        const { fact, amount, years } = told;
        return <tr key={fact.id} data-item={fact.id} data-away={(!today && away(fact, year) > 0) || undefined}>
          <th scope="row"><b>{today ? `Study of ${years}` : years}</b>{!series && <> {label}{scope && <small>{scope}</small>}</>}{fact.warn && !shared.some(([caution]) => caution === cautionOf(told)) && <small>{fact.warn}</small>}</th>
          <td><Cited items={[fact.id, ...(fact.also ?? []).map(({ id }) => id)]} about={`${label}, ${years}`}><b>{amount}</b></Cited><small><KindMark kind={fact.kind} model={fact.model} unread={isUnread(fact)} /></small></td>
        </tr>;
      })}
    </tbody>;
  })}</table>;
}

/** Cautions of a series that differ only in the years of each figure, which stand beside it, are one. */
const cautionOf = ({ fact: { warn } }: Told): string => (warn ?? '').replace(/^An average for \d{4} to \d{4}\b/, 'An average for each period');

const HOW = { counted: 'counted in', estimated: 'estimated for', modelled: 'worked out for' };
/** `800 salt rakers, estimated for 1776.`: what is on record where nothing says how many lived here. */
export function SomeOf({ some }: { some: ReturnType<typeof someOf> }) {
  return <>{some.map(({ fact, words, years }, i) => <span key={fact.id}>{i > 0 && ' '}<Cited items={[fact.id]} about={`${words}, ${years}`}>{words}, {HOW[fact.kind]} {years}{i < some.length - 1 ? ';' : '.'}</Cited></span>)}{some.length > 1 && ' Some of these may be the same people.'}</>;
}
