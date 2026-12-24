// What was grown, made and traded, who did the work, and on what terms.
import type { Economy } from '../../model/data.ts';
import { Cited } from '../cite.tsx';
import { span } from '../SourceDrawer.tsx';
import { spanOf } from '../../model/periods.ts';
import type { SectionProps } from '../types.ts';
import { Figures, hasFigures } from './Figures.tsx';
import { IN } from './other-figures.ts';
import { tieNamesGoods } from './trade-ribbons.ts';
import { OnTheirPages } from './within.tsx';
import './Work.css';

/** Rows that tell of trade in people, or of people reckoned as property. They are told apart from the goods, and never ranked with them. */
const ABOUT_PEOPLE = /captive|runaway|enslaved (africans|people (as|for))/i;
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const said = (text: string | undefined) => (text && !/^n\/a$/i.test(text.trim()) ? upper(text.trim()) : null);

/** Headings of daily life that tell of work: `Women’s work and standing`, `Fishing and hunting`, `House servants and craftsmen`. */
const NAMES_WORK = /\bwork\b|servants|seamen|sailors|fishing|canoes|buying and selling/i;
/** And of trade in goods. `Landing and sale` tells of people. */
const NAMES_TRADE = /^trade$|buying and selling/i;

export function Work({ file, story, year, nameOf, placeOf, openPlace }: SectionProps) {
  const order = [...file.economy].sort((a, b) => a.yearFrom - b.yearFrom || (a.rank ?? 99) - (b.rank ?? 99));
  const goods = order.filter(({ commodity }) => !ABOUT_PEOPLE.test(commodity));
  const people = order.filter(({ commodity }) => ABOUT_PEOPLE.test(commodity));
  if (order.length === 0 && !hasFigures(file, IN.work)) return null;
  const holds = (row: Economy) => row.yearFrom <= year && year <= row.yearTo;
  const now = goods.filter(holds).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.yearFrom - b.yearFrom);
  const then = goods.filter((row) => !holds(row));
  // How the work was done may be told among the records of daily life, further down.
  const ofWork = new Set(file.life.filter(({ aspect }) => aspect === 'work').map(({ id }) => id));
  // A written page has headings of its own: they name the work, or the lines under them rest on a record of it.
  const daily = story?.day.length ? story.day.some(({ aspect, from = -Infinity, to = Infinity, lines }) => from <= year && year <= to && (NAMES_WORK.test(aspect) || lines.some(({ cites }) => cites.some((item) => ofWork.has(item)))))
    : file.life.some(({ id, period }) => { const span = spanOf(period); return ofWork.has(id) && span !== null && span[0] <= year && year <= span[1]; });
  const traded = story?.day.some(({ aspect, from = -Infinity, to = Infinity }) => NAMES_TRADE.test(aspect) && from <= year && year <= to);
  const tie = !traded && tieNamesGoods(file, year);
  const told = [(daily || traded) && `What is on record of the ${daily && traded ? 'work and trade' : daily ? 'work' : 'trade'} of that time is under A day here.`, tie && 'A record of goods that changed hands is under Who dealt with whom.'].filter(Boolean).join(' ');
  const none = traded || tie ? `We have no entry here for the goods made or traded in ${year}.` : daily ? `No record found here of the goods made or traded in ${year}.` : `No record found here of the work done in ${year}.`;
  return (
    <section className="pg-work">
      <h3>Work</h3>
      {goods.length > 0 && now.length === 0 && <p>{none}{told && ` ${told}`}<OnTheirPages {...{ file, year, nameOf, placeOf, openPlace }} what="economy" /></p>}
      {now.length > 0 && <Rows rows={now} />}
      {then.length > 0 && <details open={now.length === 0}><summary>At other times ({then.length})</summary><Rows rows={then} faint /></details>}
      <Figures file={file} year={year} parts={['needed', 'works', 'income']} />
      {(people.length > 0 || hasFigures(file, ['prices'])) && <div className="pg-work-people">
        <h4>People bought, sold and priced as property</h4>
        {people.map(({ id, yearFrom, yearTo, warn, cite }) => <p key={id} data-away={!holds({ yearFrom, yearTo } as Economy) || undefined}><strong>{span([yearFrom, yearTo])}.</strong> <Cited items={[id]} about={`people sold, ${yearFrom}`}>{cite.text}</Cited>{warn && <small>{warn}</small>}</p>)}
        <Figures file={file} year={year} parts={['prices']} bare />
      </div>}
    </section>
  );
}

/** `faint`: records of other years than the chosen one. */
function Rows({ rows, faint }: { rows: Economy[]; faint?: boolean }) {
  return <ul className="pg-work-rows">{rows.map(({ id, commodity, labour, destination, yearFrom, yearTo, warn, cite }) => <li key={id} data-away={faint || undefined}>
    <h4>{upper(commodity)} <small>{span([yearFrom, yearTo])}</small></h4>
    <dl>
      {said(labour) && <div><dt>Who did the work</dt><dd>{said(labour)}</dd></div>}
      {said(destination) && <div><dt>Where it went</dt><dd>{said(destination)}</dd></div>}
    </dl>
    <p><Cited items={[id]} about={commodity}>{cite.text}</Cited></p>
    {warn && <small>{warn}</small>}
  </li>)}</ul>;
}
