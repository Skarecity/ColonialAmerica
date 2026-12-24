// How the country in Europe that held a place ruled it: government, tax, trade law, defence.
import type { MotherCountry as Rule } from '../../model/data.ts';
import { Cited } from '../cite.tsx';
import { RULE, ruledBy, were } from '../held.ts';
import { span } from '../SourceDrawer.tsx';
import type { SectionProps } from '../types.ts';
import { Figures, hasFigures } from './Figures.tsx';
import { IN } from './other-figures.ts';
import { withArticle } from './people-chart.ts';
import { OnTheirPages } from './within.tsx';
import './MotherCountry.css';

/**
 * Records of a company or a trade law for several colonies at once, whose years begin before one of those colonies was held: read one by one, among
 * all that stand under "No European country ruled". Without a word on them they would seem to say the opposite.
 */
export const FOR_SEVERAL = new Set(['guianas/moc/001', 'guianas/moc/002']);

export function MotherCountry({ file, year, held, nameOf, placeOf, openPlace }: SectionProps) {
  const { place, motherCountry } = file;
  // No country in Europe ruled a nation of its own. What others did to it is told under relations.
  const told = hasFigures(file, IN.rule);
  if (place.kind === 'nation' || (motherCountry.length === 0 && !told)) return null;
  const order = [...motherCountry].sort((a, b) => a.yearFrom - b.yearFrom || a.yearTo - b.yearTo);
  const now = order.filter((row) => row.yearFrom <= year && year <= row.yearTo);
  const then = order.filter((row) => !now.includes(row));
  const ruled = ruledBy(held, year);
  const name = withArticle(place.name);
  const several = ruled?.by === 'others' ? now.filter(({ id }) => FOR_SEVERAL.has(id)).length : 0;
  return (
    <section className="pg-mother">
      <h3>{RULE}</h3>
      <p className="pg-mother-note">How {name} {were(name)} ruled from Europe: government, tax, trade law and defence.</p>
      {/* Where no record says who held the place, a record of the year itself says more than that sentence. */}
      {ruled && !(ruled.by === 'unknown' && now.length > 0) && <p>{ruled.text}{several > 0 && ` The record${several > 1 ? 's' : ''} below ${several > 1 ? 'tell' : 'tells'} of several colonies together, and ${several > 1 ? 'their' : 'its'} years are not those of ${name} alone.`}</p>}
      {now.length > 0 ? <Rows rows={now} /> : motherCountry.length > 0 && (!ruled || ruled.by === 'europe') && <p>No record found here for {year}.<OnTheirPages {...{ file, year, nameOf, placeOf, openPlace }} what="rule" /></p>}
      {then.length > 0 && <details open={now.length === 0}><summary>At other times ({then.length})</summary><Rows rows={then} faint /></details>}
      <Figures file={file} year={year} parts={IN.rule} />
    </section>
  );
}

/** `faint`: records of other years than the chosen one. */
function Rows({ rows, faint }: { rows: Rule[]; faint?: boolean }) {
  return <ul>{rows.map(({ id, yearFrom, yearTo, warn, cite }) => <li key={id} data-away={faint || undefined}>
    <strong>{span([yearFrom, yearTo])}</strong>
    <p><Cited items={[id]} about={`rule from Europe, ${span([yearFrom, yearTo])}`}>{cite.text}</Cited></p>
    {warn && <small>{warn}</small>}
  </li>)}</ul>;
}
