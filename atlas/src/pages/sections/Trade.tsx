// What a place sent out and took in, near the chosen year, and its goods over the years. People are never among the goods.
import { Fragment, useId } from 'react';
import { scaleLinear } from 'd3-scale';
import type { PageFact, PageFlow, PlaceFile } from '../../model/data.ts';
import { isUnread, lookOf, range } from '../../model/rules.ts';
import { Cited } from '../cite.tsx';
import { amount, KindMark, span } from '../SourceDrawer.tsx';
import type { SectionProps } from '../types.ts';
import {
  asOne, away, beside, cautionsByYear, closest, cutShipment, FIGURE_SAYS, goodName, groupBy, isGoods, isShipment, leftOut, type Measure, measureName, measures, metricOf, nearerFigure, nearestFigures, ownRecord, partOf, REACH, type Ribbon, ribbons, type Series, shipped,
  tellsOf, the, toldWithin, underCautions, type Way, weight, whenOf, yearsIn,
} from './trade-ribbons.ts';
import './Trade.css';

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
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

const MOVED = { out: 'sent out', in: 'brought in' };

export function Trade({ file, year, nameOf, placeOf, openPlace }: SectionProps) {
  const rows = ribbons(file, year);
  const all = measures(file);
  const figures = shipped(all);
  const near = figures.filter(({ fact }) => away(fact, year) <= REACH);
  const far = rows.length === 0 && near.length === 0 ? closest(file, year) : null;
  const { only: joint, also } = countedTogether(file, year);
  const here = file.place.name;
  /** The places within this one that have a record of goods moved in one of these ways, which only their own pages tell. */
  const inside = (...moved: string[]) => toldWithin(file, year, moved.map((word) => (word === MOVED.out ? 'from' : 'to')), (id) => placeOf(id)?.partOf);
  if (rows.length === 0 && !far && all.length === 0 && joint.size === 0 && inside(MOVED.out, MOVED.in).length === 0) return null;
  // Where the record has a figure for a group only, we say that none is found for this place alone, and of a group that none is found for all of it.
  const alone = (...moved: string[]) => ([...joint.values()].some((some) => [...some].some((what) => moved.some((word) => what.includes(word)))) ? ` for ${the(here)} alone`
    : inside(...moved).length > 0 ? ` for ${asOne(here)}` : '');
  const inReach = (fact: PageFact) => away(fact, year) <= REACH;
  // A chart that has nothing near the year is folded, and stands after all that has.
  const drawn = all.flatMap((measure) => measure.charts.map((series) => ({ measure, series })));
  const [charted, folded] = [drawn.filter(({ series }) => series.facts.some(inReach)), drawn.filter(({ series }) => !series.facts.some(inReach))];
  // What stands among the shipments is not printed again among the figures.
  const above = (fact: PageFact) => rows.find(({ flow }) => isShipment(fact, flow, file.place.id))?.flow;
  const below = figures.filter(({ fact }) => !above(fact));
  const left = all.map((measure) => ({ ...measure, others: measure.others.filter(({ fact }) => !above(fact)) }));
  // What such a figure says besides stands with the shipment, and its passage opens there.
  const twins = (flow: PageFlow) => figures.map(({ fact }) => fact).filter((fact) => above(fact) === flow);
  const lone = left.flatMap(({ others }) => others.map(({ fact }) => fact));
  // The table of other figures stands open where it holds what is nearest to the year, and what stands open above has nothing as near.
  const standing = [...rows.map(({ flow }) => ({ metric: metricOf(flow, file.place.id), gap: away(flow, year) })), ...charted.flatMap(({ measure: { metric }, series }) => series.facts.map((fact) => ({ metric, gap: away(fact, year) })))];
  const nearestInTable = lone.some((fact) => inReach(fact) && !standing.some(({ metric, gap }) => gap <= away(fact, year) && tellsOf(metric, fact.metric)));
  // The first amount in hundredweight, in the order of the page. The title of a chart explains the word by itself.
  const first = [...WAYS.flatMap(([way]) => rows.filter((row) => row.way === way).map(({ flow }) => flow)), ...(charted.some(({ series: { unit } }) => inFull(unit) !== unit) ? [] : lone)]
    .find(({ unit }) => inFull(unit) !== unit)?.id;
  // The ways of which no shipment is in the list, and among them those of which the section has no figure either.
  const unlisted = (['out', 'in'] as const).filter((way) => !rows.some(({ flow }) => (way === 'out' ? flow.from : flow.to) === file.place.id));
  const within = inside(...unlisted.filter((way) => !near.some((figure) => figure.way === way)).map((way) => MOVED[way]));
  const besides = leftOut(file, year);
  /** The shipments of the list that figures for all that came in count already, in the same unit: "sugar from Jamaica and Barbados". */
  const parts = (facts: PageFact[]) => {
    const some = rows.filter(({ flow }) => facts.some(({ metric, unit, holds }) => metric.endsWith('_imported') && flow.unit === unit && holds?.includes(flow.id)));
    return some.length > 0 ? `${lower(goodName(some[0]!.flow.good))} from ${listed(some.map(({ other }) => the(nameOf(other))))}` : '';
  };
  /** A figure for all that came in of a good is no nearer record of what one place sent, where several sent it. */
  const isOneOfSome = ({ flow: { good, to }, other }: Ribbon) => to === file.place.id && (rows.some((row) => row.flow.good === good && row.flow.to === to && row.other !== other) || besides.some((one) => one.good === good && one.from));
  const label = ({ flow, way, other }: Ribbon) => `${flow.unit === 'vessels' ? 'Ships' : goodName(flow.good)} ${flow.to === other ? 'to' : 'from'} ${the(nameOf(other))}${way === 'on' ? ', sold on' : ''}`;
  return (
    <section className="pg-trade">
      <h3>Trade</h3>
      {file.flows.some(({ good }) => !isGoods(good)) && <p className="pg-trade-note">People who came, were brought or were taken away are not goods, and are not in this list: <span className="pg-keep"><button type="button" className="tbl-link" onClick={() => toPeople()}>see People</button>.</span></p>}
      {WAYS.map(([way, title, note]) => {
        const some = rows.filter((row) => row.way === way);
        if (some.length === 0) return null;
        return <div key={way} className="pg-way">
          <h4>{title}</h4>
          {note && <p className="pg-trade-note">{note}</p>}
          {underCautions(some, ({ flow }) => flow.warn).map(({ id, warn, records }) => <Fragment key={id}>
            {warn && <SharedCaution warn={warn} of={records.length} />}
            {[...groupBy(records, ({ flow }) => flow.good)].map(([good, list]) => <ul key={good} className="pg-good">
              {list.map((row) => <RibbonRow key={row.flow.id} row={row} label={label(row)} year={year} first={first} nearer={isOneOfSome(row) ? null : nearerFigure(row, below, year)} warned={warn !== undefined} twins={twins(row.flow)} />)}
            </ul>)}
          </Fragment>)}
          <LeftOut some={besides.filter((one) => one.way === way)} nameOf={nameOf} openPlace={openPlace} />
        </div>;
      })}
      {rows.length > 0 && <Key rows={rows} here={the(here)} />}
      {rows.length + near.length > 0 && unlisted.map((way) => {
        const moved = MOVED[way];
        const cut = cutShipment(file, year, way);
        return <p key={way} className="pg-trade-note">{near.some((figure) => figure.way === way) ? `What was ${moved} near ${year} is in the figures below.`
          : cut ? `No record found${alone(moved)}, for ${year}, of how much was ${moved}. The nearest, for ${span([cut.yearFrom, cut.yearTo])}, does not stand for this year: too much changed in between.`
          : `No record found${alone(moved)}, within ${REACH} years of ${year}, of how much was ${moved}.`}</p>;
      })}
      {far && <p>No record of a shipment{alone('sent out', 'brought in')} found {away(far.record, year) > REACH ? `within ${REACH} years of ${year}` : `for ${year}`}. The nearest is for {span(far.years)}: <Cited items={itemsOf(far.record)} about={`${far.what}, ${span(far.years)}`}>{lower(far.what)}</Cited>.{away(far.record, year) <= REACH && ' It does not stand for this year: too much changed in between.'}</p>}
      {rows.length + near.length + joint.size === 0 && !far && <p>No record found{alone('sent out', 'brought in')} of goods sent out or brought in.</p>}
      {within.length > 0 && <p>There {within.length > 1 ? 'are records' : 'is a record'} near {year} on the page{within.length > 1 && 's'} of <Places ids={within} mark="." nameOf={nameOf} openPlace={openPlace} /></p>}
      {[...also].map(([place, what]) => <p key={place}>Also counted in one figure with others: {listed([...what])}. <button type="button" className="tbl-link" onClick={() => openPlace(place)}>See {the(nameOf(place))}</button></p>)}
      {[...joint].map(([place, what]) => <p key={place}>Counted only together with others, not for {the(here)} alone: {listed([...what])}. <button type="button" className="tbl-link" onClick={() => openPlace(place)}>See {the(nameOf(place))}</button></p>)}
      {rows.length > 0 && <RibbonTable rows={rows} label={label} first={first} twins={twins} />}
      {charted.map(({ measure, series }) => <div key={`${measure.metric} ${series.unit}`} className="pg-series"><h4>{titleOf(measure, series)}</h4><Chart name={measure.name} series={series} year={year} others={false} above={above} parts={parts} /></div>)}
      <Others measures={left} year={year} first={first} open={drawn.length === 0 || nearestInTable} />
      {folded.map(({ measure, series }) => <details key={`${measure.metric} ${series.unit}`} className="pg-twin">
        <summary><h4>{titleOf(measure, series)}</h4> <small>{yearsIn(series.facts)}</small></summary>
        <div className="pg-series"><Chart name={measure.name} series={series} year={year} others={beside(file, measure, series, year)} above={above} parts={parts} /></div>
      </details>)}
    </section>
  );
}

const titleOf = ({ name }: Measure, { unit }: Series) => `${name}${unit !== 'vessels' ? `, in ${inFull(unit)}` : ''}`;

type Links = Pick<SectionProps, 'nameOf' | 'openPlace'>;
/** Places in a sentence, each a way to its page, which opens at the same year. `mark` ends the list. No comma or stop is free to begin a line: as in PlaceLink, a long
 *  name, which may break over two lines, takes it inside. */
function Places({ ids, mark, nameOf, openPlace }: Links & { ids: string[]; mark: string }) {
  const names = ids.map((id) => the(nameOf(id)));
  // One name is itself a list with commas: "Dominica, St Lucia, St Vincent, Grenada and Tobago".
  const between = names.length > 1 && names.some((name) => name.includes(',')) ? ';' : ',';
  return <>{names.map((name, i) => {
    const stop = i === ids.length - 1 ? mark : i === ids.length - 2 && between === ',' ? '' : between;
    const long = name.length > 28;
    return <Fragment key={ids[i]}>{i > 0 && (i === ids.length - 1 ? ' and ' : ' ')}<span className={long ? undefined : 'pg-keep'}><button type="button" className="tbl-link" onClick={() => openPlace(ids[i]!)}>{name}{long && stop}</button>{!long && stop}</span></Fragment>;
  })}</>;
}

/** What stands on the page of a region or of an island in it, and may be a part or the whole of a trade in the list. */
function LeftOut({ some, ...links }: Links & { some: ReturnType<typeof leftOut> }) {
  if (some.length === 0) return null;
  const one = some.length === 1 && some[0]!.others.length === 1;
  return <p className="pg-trade-note">{one ? 'Another record may cover some of the same trade, so it is not in this list' : 'Other records may cover some of the same trade, so they are not in this list'}: {some.map(({ good, years, from, others }, i) => <Fragment key={`${good} ${years.join()}`}>
    {i > 0 && ' '}{lower(goodName(good))} of {span(years)} {from ? 'from' : 'to'} <Places ids={others} mark={i < some.length - 1 ? ';' : '.'} {...links} />
  </Fragment>)} {one ? 'The page of that place gives the amount.' : 'The pages of those places give the amounts.'}</p>;
}

/** A caution that the next few records share, said once over them. */
const SharedCaution = ({ warn, of }: { warn: string; of: number }) => <p className="pg-trade-note">The next {of} figures share this caution. {warn}</p>;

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

/** `warned`: its caution stands over it, for it and others. `twins`: figures that say the same and are not printed again. */
function RibbonRow({ row, label, year, first, nearer, warned, twins }: { row: Ribbon; label: string; year: number; first?: string; nearer: PageFact | null; warned: boolean; twins: PageFact[] }) {
  const { flow, gap, look, height } = row;
  const more = remarks(row);
  return (
    <li className="pg-ribbon" data-away={gap > 0 || undefined}>
      <span>{label}</span>
      <Cited items={[flow, ...twins].flatMap(itemsOf)} about={`${label}, ${span([flow.yearFrom, flow.yearTo])}`}><b>{amountOf(flow, first)}</b></Cited>
      <i className="pg-band" data-kind={lookOf(flow)} data-look={look} data-way={flow.to === row.other ? 'out' : 'in'} style={height ? { height: `${height.toFixed(1)}px` } : undefined} aria-hidden="true" />
      <small><Kind of={flow} />, {whenOf(flow)}{gap > 0 && (nearer ? `, with a nearer figure below, of ${span(nearer.years ?? [nearer.year, nearer.year])}` : `, the nearest record ${row.whole ? 'of the whole trade ' : ''}to ${year}`)}{flow.tonnes && `, ${weight(flow.tonnes)}`}{more && `, ${more}`}.</small>
      {flow.good === 'other' || flow.good === 'manufactures' ? <small>{flow.cite.text}</small> : null}
      {flow.warn && !warned && <small>{flow.warn}</small>}
      {twins.map(({ id }) => FIGURE_SAYS[id] && <small key={id}>{FIGURE_SAYS[id]}</small>)}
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

function RibbonTable({ rows, label, first, twins }: { rows: Ribbon[]; label: (row: Ribbon) => string; first?: string; twins: (flow: PageFlow) => PageFact[] }) {
  return (
    <details className="pg-twin">
      <summary>The same shipments as a table</summary>
      <table><tbody>{rows.map((row) => {
        const { flow } = row;
        const more = remarks(row);
        return <tr key={flow.id} data-away={row.gap > 0 || undefined}>
          <th scope="row">{label(row)}<small>{whenOf(flow)}{more && `; ${more}`}</small></th>
          <td><Cited items={[flow, ...twins(flow)].flatMap(itemsOf)} about={`${label(row)}, ${flow.yearFrom}`}><b>{amountOf(flow, first)}</b></Cited><small><Kind of={flow} /></small></td>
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

/** `others`: the section has another record of these goods near the year, so the chart speaks of itself alone. `above`: the shipment that has the same figure. `parts`: the
 *  shipments of the list that a figure takes in. */
function Chart({ name, series: { facts, lines }, year, others, above, parts }: { name: string; series: Series; year: number; others: boolean; above: (fact: PageFact) => PageFlow | undefined; parts: (facts: PageFact[]) => string }) {
  const hatch = useId();
  const spans = facts.flatMap((fact) => fact.years ?? [fact.year]);
  const [first, last] = [Math.min(...spans), Math.max(...spans)];
  const x = scaleLinear([first, last], [4, 96]);
  const y = scaleLinear([0, Math.max(...facts.map((fact) => range(fact)![1]))], [FOOT, TOP]).nice(3);
  const at = (value: number) => `${x(value).toFixed(2)}%`;
  const mid = (fact: PageFact) => y(fact.value ?? (range(fact)![0] + range(fact)![1]) / 2);
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const near = nearestFigures(facts, year);
  const [told, now] = [near.flatMap((fact) => above(fact) ?? []), near.filter((fact) => !above(fact))];
  const inside = parts(now);
  const ticks = y.ticks(3);
  const cautions = cautionsByYear(facts);
  const warned = new Set(cautions.flatMap(({ records }) => records));
  return (
    <>
      <p>{near.length === 0 && (others ? `This chart has no figure within ${REACH} years of ${year}. Other records of these goods near that year are in this section.` : `No record found within ${REACH} years of ${year}.`)}
        {told.length > 0 && `The figure${told.length > 1 ? 's' : ''} for ${yearsIn(told)} ${told.length > 1 ? 'are' : 'is'} in the list above.`}
        {now.map((fact, i) => <span key={fact.id} data-away={away(fact, year) > 0 || undefined}>{(i > 0 || told.length > 0) && ' '}
          <Cited items={itemsOf(fact)} about={`${name}, ${fact.year}`}><b>{figure(fact, 'number not known')}</b>, {yearsOf(fact)}{scopeOf(fact) && `, ${scopeOf(fact)}`}, <Kind of={fact} /></Cited></span>)}</p>
      {inside && <p className="pg-trade-note">The {inside}, in the list above, is part of this figure.</p>}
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
        {cautions.map(({ when, warn }) => <p key={warn} className="pg-trade-note">For {when}: {warn}</p>)}
        <table><tbody>{facts.map((fact) => <FactRow key={fact.id} fact={fact} label={yearsOf(fact)} about={name} warned={warned.has(fact)} />)}</tbody></table>
      </details>
    </>
  );
}

function FactRow({ fact, label, about, more, unit, faint, warned }: { fact: PageFact; label: string; about: string; more?: string; unit?: string; faint?: boolean; warned: boolean }) {
  const small = [scopeOf(fact), more].filter(Boolean).join('; ');
  return <tr data-item={fact.id} data-away={faint || undefined}>
    <th scope="row">{label}{small && <small>{small}</small>}{fact.warn && !warned && <small>{fact.warn}</small>}</th>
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
      {underCautions(rows, ({ fact }) => fact.warn).map(({ id, warn, records }) => <Fragment key={id}>
        {warn && <SharedCaution warn={warn} of={records.length} />}
        <table><tbody>{records.map(({ name, fact, within }) => <FactRow key={fact.id} fact={fact} about={name} label={`${name}, ${yearsOf(fact)}`} more={within && 'already counted in another figure here'}
          unit={fact.id === first ? inFull(fact.unit) : undefined} faint={away(fact, year) > 0} warned={warn !== undefined} />)}</tbody></table>
      </Fragment>)}
    </details>
  );
}
