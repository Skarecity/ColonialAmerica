// What a place sent out and took in, near the chosen year, and its goods over the years. People are never among the goods.
import { useId } from 'react';
import { scaleLinear } from 'd3-scale';
import type { PageFact, PageFlow, PlaceFile } from '../../model/data.ts';
import { isUnread, lookOf, range } from '../../model/rules.ts';
import { Cited } from '../cite.tsx';
import { amount, KindMark, span } from '../SourceDrawer.tsx';
import type { SectionProps } from '../types.ts';
import { away, beside, closest, goodName, groupBy, isGoods, type Measure, measureName, measures, nearerFigure, nearestFigures, ownRecord, partOf, REACH, type Ribbon, ribbons, type Series, shipped, type Way, weight, whenOf } from './trade-ribbons.ts';
import './Trade.css';

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const the = (name: string) => (/^(The|Foreign) /.test(name) ? `${name.startsWith('The') ? '' : 'the '}${lower(name)}` : /^Bahamas$|\b(islands|indies|guianas|states|caribbean)\b/i.test(name) ? `the ${name}` : name);
const listed = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const itemsOf = (record: { id: string; also?: { id: string }[] }) => [record.id, ...(record.also ?? []).map(({ id }) => id)];

/** The figure in the source's own unit. The files say `vessels` for ships of every size. */
const figure = (record: PageFact | PageFlow, none: string, unit = record.unit) => amount({ ...record, unit: unit === 'vessels' ? 'ships' : unit }) ?? none;
/** `cwt` is written out in the titles of charts, and at the first amount of the section, whose id is `first`. */
const inFull = (unit: string) => unit.replace(/\bcwt\b/, 'hundredweight (cwt)');
const amountOf = (flow: PageFlow, first?: string) => figure(flow, 'amount not known', flow.id === first ? inFull(flow.unit) : flow.unit);
const Kind = ({ of }: { of: PageFact | PageFlow }) => <KindMark kind={of.kind} model={of.model} unread={isUnread(of)} />;
const LAW = { recorded: '', smuggled: 'smuggled', mixed: 'legal and smuggled together' };
const WAYS: [Way, string, string][] = [
  ['out', 'Sent out', ''], ['in', 'Brought in', ''],
  ['on', 'Sold on again', 'These goods had already been shipped once. This is their second journey, so it is never added to the first.'],
];

export function Trade({ file, year, nameOf, openPlace }: SectionProps) {
  const rows = ribbons(file, year);
  const all = measures(file);
  const figures = shipped(all);
  const near = figures.filter(({ fact }) => away(fact, year) <= REACH);
  const far = rows.length === 0 && near.length === 0 ? closest(file, year) : null;
  const { only: joint, also } = countedTogether(file, year);
  if (rows.length === 0 && !far && all.length === 0 && joint.size === 0) return null;
  const here = file.place.name;
  // Where the record has a figure for a group only, we say that none is found for this place alone.
  const alone = (...moved: string[]) => ([...joint.values()].some((some) => [...some].some((what) => moved.some((word) => what.includes(word)))) ? ` for ${the(here)} alone` : '');
  const charted = all.flatMap(({ charts }) => charts);
  const lone = all.flatMap(({ others }) => others.map(({ fact }) => fact));
  // The table of other figures stands open where it alone holds what is known near the year.
  const inReach = (fact: PageFact) => away(fact, year) <= REACH;
  const onlyInTable = all.some(({ charts, others }) => others.some(({ fact }) => inReach(fact)) && !charts.some(({ facts }) => facts.some(inReach)));
  // The first amount in hundredweight, in the order of the page. The title of a chart explains the word by itself.
  const first = [...WAYS.flatMap(([way]) => rows.filter((row) => row.way === way).map(({ flow }) => flow)), ...(charted.some(({ unit }) => inFull(unit) !== unit) ? [] : lone)]
    .find(({ unit }) => inFull(unit) !== unit)?.id;
  const label = ({ flow, way, other }: Ribbon) => `${flow.unit === 'vessels' ? 'Ships' : goodName(flow.good)} ${flow.to === other ? 'to' : 'from'} ${the(nameOf(other))}${way === 'on' ? ', sold on' : ''}`;
  return (
    <section className="pg-trade">
      <h3>Trade</h3>
      {file.flows.some(({ good }) => !isGoods(good)) && <p className="pg-trade-note">People who came, were brought or were taken away are not goods, and are not in this list: <button type="button" className="tbl-link" onClick={() => toPeople()}>see People</button>.</p>}
      {WAYS.map(([way, title, note]) => {
        const some = rows.filter((row) => row.way === way);
        if (some.length === 0) return null;
        return <div key={way} className="pg-way">
          <h4>{title}</h4>
          {note && <p className="pg-trade-note">{note}</p>}
          {[...groupBy(some, ({ flow }) => flow.good)].map(([good, list]) => <ul key={good} className="pg-good">
            {list.map((row) => <RibbonRow key={row.flow.id} row={row} label={label(row)} year={year} first={first} nearer={nearerFigure(row, figures, year)} />)}
          </ul>)}
        </div>;
      })}
      {rows.length > 0 && <Key rows={rows} here={the(here)} />}
      {rows.length + near.length > 0 && (['out', 'in'] as const).filter((way) => !rows.some(({ flow }) => (way === 'out' ? flow.from : flow.to) === file.place.id)).map((way) => {
        const moved = way === 'out' ? 'sent out' : 'brought in';
        return <p key={way} className="pg-trade-note">{near.some((figure) => figure.way === way) ? `What was ${moved} near ${year} is in the figures below.`
          : `No record found${alone(moved)}, within ${REACH} years of ${year}, of how much was ${moved}.`}</p>;
      })}
      {far && <p>No record of a shipment{alone('sent out', 'brought in')} found within {REACH} years of {year}. The nearest is for {span(far.years)}: <Cited items={itemsOf(far.record)} about={`${far.what}, ${span(far.years)}`}>{lower(far.what)}</Cited>.</p>}
      {rows.length + near.length + joint.size === 0 && !far && <p>No record found of goods sent out or brought in.</p>}
      {[...also].map(([place, what]) => <p key={place}>Also counted in one figure with others: {listed([...what])}. <button type="button" className="tbl-link" onClick={() => openPlace(place)}>See {the(nameOf(place))}</button></p>)}
      {[...joint].map(([place, what]) => <p key={place}>Counted only together with others, not for {the(here)} alone: {listed([...what])}. <button type="button" className="tbl-link" onClick={() => openPlace(place)}>See {the(nameOf(place))}</button></p>)}
      {rows.length > 0 && <RibbonTable rows={rows} label={label} first={first} />}
      {all.flatMap((measure) => measure.charts.map((series) => <Chart key={`${measure.metric} ${series.unit}`} name={measure.name} series={series} year={year} others={beside(file, measure, series, year)} />))}
      <Others measures={all} year={year} first={first} open={charted.length === 0 || onlyInTable} />
    </section>
  );
}

const toPeople = () => {
  const part = document.getElementById('pg-people');
  part?.scrollIntoView({ block: 'start' });
  part?.focus({ preventScroll: true });
};

/** Goods that a record gives for a group of islands together, in words, by the place whose page has the figure: `only` where this place has no
 *  record of its own for those years, `also` where it has one. */
function countedTogether(file: PlaceFile, year: number): Record<'only' | 'also', Map<string, Set<string>>> {
  const all = { only: new Map<string, Set<string>>(), also: new Map<string, Set<string>>() };
  for (const row of file.countedWith ?? []) {
    const { place, of, way, years } = row;
    const found = ownRecord(file, row) ? all.also : all.only;
    const what = way ? (isGoods(of) ? `${goodName(of)} ${way === 'from' ? 'sent out' : 'brought in'}` : null) : measureName(of);
    if (what === null || year < years[0] - REACH || year > years[1] + REACH) continue;
    found.set(place, (found.get(place) ?? new Set<string>()).add(`${lower(what)}, ${span(years)}`));
  }
  return all;
}

// ---- The ribbons, and the same rows as a table

const remarks = ({ flow }: Ribbon) => [partOf(flow), LAW[flow.legal]].filter(Boolean).join('; ');

function RibbonRow({ row, label, year, first, nearer }: { row: Ribbon; label: string; year: number; first?: string; nearer: PageFact | null }) {
  const { flow, gap, look, height } = row;
  const more = remarks(row);
  return (
    <li className="pg-ribbon" data-away={gap > 0 || undefined}>
      <span>{label}</span>
      <Cited items={itemsOf(flow)} about={`${label}, ${span([flow.yearFrom, flow.yearTo])}`}><b>{amountOf(flow, first)}</b></Cited>
      <i className="pg-band" data-kind={lookOf(flow)} data-look={look} data-way={flow.to === row.other ? 'out' : 'in'} style={height ? { height: `${height.toFixed(1)}px` } : undefined} aria-hidden="true" />
      <small><Kind of={flow} />, {whenOf(flow)}{gap > 0 && (nearer ? `, with a nearer figure below, of ${span(nearer.years ?? [nearer.year, nearer.year])}` : `, the nearest record ${row.whole ? 'of the whole trade ' : ''}to ${year}`)}{flow.tonnes && `, ${weight(flow.tonnes)}`}{more && `, ${more}`}.</small>
      {flow.good === 'other' || flow.good === 'manufactures' ? <small>{flow.cite.text}</small> : null}
      {flow.warn && <small>{flow.warn}</small>}
    </li>
  );
}

function Key({ rows, here }: { rows: Ribbon[]; here: string }) {
  const has = (look: Ribbon['look']) => rows.some((row) => row.look === look);
  return <p className="pg-trade-note">The upright line is {here}; the points show which way the goods went.
    {has('scale') && has('plain') && ' Thickness compares shipments of the same good only; a thin arrow gives the direction, not the amount.'}
    {has('scale') && !has('plain') && ' Thickness compares shipments of the same good only.'}
    {has('plain') && !has('scale') && ' A thin arrow gives the direction, not the amount.'}
    {rows.some(({ look, flow }) => look === 'scale' && flow.tonnes![0] < flow.tonnes![1] * 0.99) && ' Where the weight is a range, the ribbon shows its lower end.'}
    {has('unknown') && ' A thin dashed line means that the amount is not known.'}</p>;
}

function RibbonTable({ rows, label, first }: { rows: Ribbon[]; label: (row: Ribbon) => string; first?: string }) {
  return (
    <details className="pg-twin">
      <summary>The same shipments as a table</summary>
      <table><tbody>{rows.map((row) => {
        const { flow } = row;
        const more = remarks(row);
        return <tr key={flow.id} data-away={row.gap > 0 || undefined}>
          <th scope="row">{label(row)}<small>{whenOf(flow)}{more && `; ${more}`}</small></th>
          <td><Cited items={itemsOf(flow)} about={`${label(row)}, ${flow.yearFrom}`}><b>{amountOf(flow, first)}</b></Cited><small><Kind of={flow} /></small></td>
        </tr>;
      })}</tbody></table>
    </details>
  );
}

// ---- Goods over the years

const scopeOf = (fact: PageFact) => (fact.scope === 'whole' ? '' : fact.scope);
const yearsOf = (fact: PageFact) => (fact.years ? `${span(fact.years)}, in an average year` : String(fact.year));
const short = (n: number) => (n >= 1e6 ? `${n / 1e6} million` : n.toLocaleString('en-GB'));

const [HEIGHT, TOP, FOOT] = [158, 12, 132];

/** `others`: the section has another record of these goods near the year, so the chart speaks of itself alone. */
function Chart({ name, series: { unit, facts, lines }, year, others }: { name: string; series: Series; year: number; others: boolean }) {
  const hatch = useId();
  const spans = facts.flatMap((fact) => fact.years ?? [fact.year]);
  const [first, last] = [Math.min(...spans), Math.max(...spans)];
  const x = scaleLinear([first, last], [4, 96]);
  const y = scaleLinear([0, Math.max(...facts.map((fact) => range(fact)![1]))], [FOOT, TOP]).nice(3);
  const at = (value: number) => `${x(value).toFixed(2)}%`;
  const mid = (fact: PageFact) => y(fact.value ?? (range(fact)![0] + range(fact)![1]) / 2);
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const now = nearestFigures(facts, year);
  const ticks = y.ticks(3);
  return (
    <div className="pg-series">
      <h4>{name}{unit !== 'vessels' && `, in ${inFull(unit)}`}</h4>
      <p>{now.length === 0 ? (others ? `This chart has no figure within ${REACH} years of ${year}. Other records of these goods near that year are in this section.` : `No record found within ${REACH} years of ${year}.`) : now.map((fact, i) => <span key={fact.id} data-away={away(fact, year) > 0 || undefined}>{i > 0 && ' '}
        <Cited items={itemsOf(fact)} about={`${name}, ${fact.year}`}><b>{figure(fact, 'number not known')}</b>, {yearsOf(fact)}{scopeOf(fact) && `, ${scopeOf(fact)}`}, <Kind of={fact} /></Cited></span>)}</p>
      <div className="pg-line" aria-hidden="true">
        <div className="pg-line-y" style={{ width: `${Math.max(...ticks.map((tick) => short(tick).length))}ch`, height: HEIGHT }}>{ticks.map((tick) => <span key={tick} style={{ top: y(tick) }}>{short(tick)}</span>)}</div>
        <svg width="100%" height={HEIGHT}>
          <defs><pattern id={hatch} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.5" height="3" /></pattern></defs>
          {ticks.map((tick) => <line key={tick} className="pg-grid" x1="0" x2="100%" y1={y(tick)} y2={y(tick)} />)}
          {year >= first && year <= last && <line className="pg-now" x1={at(year)} x2={at(year)} y1={TOP - 8} y2={FOOT} />}
          {lines.map(({ from, to, style }) => <line key={`${from} ${to}`} className="pg-join" data-style={style} x1={at(byId.get(from)!.year)} y1={mid(byId.get(from)!)} x2={at(byId.get(to)!.year)} y2={mid(byId.get(to)!)} />)}
          {facts.map((fact) => {
            const [low, high] = range(fact)!;
            return <g key={fact.id} data-kind={lookOf(fact)} data-item={fact.id} className="pg-point">
              {fact.years && <line x1={at(fact.years[0])} x2={at(fact.years[1])} y1={mid(fact)} y2={mid(fact)} />}
              {low === high ? <circle cx={at(fact.year)} cy={y(high)} r="4.5" fill={lookOf(fact) === 'estimated' ? `url(#${hatch})` : undefined} />
                : <rect x={at(fact.year)} y={y(high)} width="9" height={y(low) - y(high)} transform="translate(-4.5 0)" fill={lookOf(fact) === 'estimated' ? `url(#${hatch})` : undefined} />}
            </g>;
          })}
          {[first, ...x.ticks(4).filter((tick) => Number.isInteger(tick) && x(tick) - 4 > 14 && 96 - x(tick) > 14), last].map((tick) => <text key={tick} x={at(tick)} y={HEIGHT - 6}>{tick}</text>)}
        </svg>
      </div>
      <details className="pg-twin">
        <summary>The same figures as a table</summary>
        <table><tbody>{facts.map((fact) => <FactRow key={fact.id} fact={fact} label={yearsOf(fact)} about={name} />)}</tbody></table>
      </details>
    </div>
  );
}

function FactRow({ fact, label, about, more, unit, faint }: { fact: PageFact; label: string; about: string; more?: string; unit?: string; faint?: boolean }) {
  const small = [scopeOf(fact), more].filter(Boolean).join('; ');
  return <tr data-item={fact.id} data-away={faint || undefined}>
    <th scope="row">{label}{small && <small>{small}</small>}{fact.warn && <small>{fact.warn}</small>}</th>
    <td><Cited items={itemsOf(fact)} about={`${about}, ${fact.year}`}><b>{figure(fact, 'number not known', unit)}</b></Cited><small><Kind of={fact} /></small></td>
  </tr>;
}

/** Figures that no chart shows: alone in their unit, or already counted in another figure. */
function Others({ measures: all, year, first, open }: { measures: Measure[]; year: number; first?: string; open: boolean }) {
  const rows = all.flatMap(({ name, others }) => others.map((other) => ({ name, ...other })));
  if (rows.length === 0) return null;
  const charts = all.some((measure) => measure.charts.length > 0);
  return (
    <details className="pg-twin" open={open}>
      <summary>{charts ? 'Other figures for goods' : 'Figures for goods'} ({rows.length})</summary>
      <p className="pg-trade-note">In the units of the sources, which differ, so these cannot be added or set side by side.</p>
      <table><tbody>{rows.map(({ name, fact, within }) => <FactRow key={fact.id} fact={fact} about={name} label={`${name}, ${yearsOf(fact)}`} more={within && 'already counted in another figure here'}
        unit={fact.id === first ? inFull(fact.unit) : undefined} faint={away(fact, year) > 0} />)}</tbody></table>
    </details>
  );
}
