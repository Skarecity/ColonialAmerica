import type { Data1788 } from '../kit/data.ts';
import { el, number, svg } from './dom.ts';

const TICKS = [1492, 1550, 1600, 1650, 1700, 1750, 1804];

/** The rail along the foot of the table: a scale of years with a cut above each one, as tall as the number of places with a record. */
export function rail({ evidence, year }: Data1788, moved: (year: number) => void) {
  const { from, to, outOf, years } = evidence;
  const span = to - from;
  const most = Math.max(...years.map(({ places }) => places));
  const bar = (y: number, places: number) => `M${y - from + 0.5} 0V${-places}`;
  const now = svg('path', { d: '', class: 'tbl-now' });
  const chart = svg('svg', { viewBox: `0 ${-most} ${span + 1} ${most}`, preserveAspectRatio: 'none', class: 'tbl-strip', 'aria-hidden': 'true' },
    svg('path', { d: years.filter(({ places }) => places).map((y) => bar(y.year, y.places)).join('') }), now);
  const slider = el('input', { type: 'range', min: from, max: to, step: 1, value: year, 'aria-label': 'Year', class: 'tbl-years' });
  const says = el('output', { class: 'tbl-says' });
  const more = el('details', { class: 'tbl-counts' }, el('summary', {}, 'What counts'), el('div', {}, el('p', {}, evidence.counts), el('p', {}, `Left out: ${evidence.leftOut.charAt(0).toLowerCase()}${evidence.leftOut.slice(1)}`)));

  function set(value: number) {
    slider.value = String(value);
    const { places } = years[value - from]!;
    now.setAttribute('d', bar(value, Math.max(places, 0.4)));
    slider.style.setProperty('--at', String((value - from) / span));
    const text = places ? `${places} of ${outOf} places ${places === 1 ? 'has' : 'have'} a record` : `no record found, of ${outOf} places`;
    slider.setAttribute('aria-valuetext', `${value}: ${text}`);
    says.replaceChildren(el('strong', {}, String(value)), ` ${text}`, places ? el('span', {}, ' of how many people lived there') : '');
  }
  slider.addEventListener('input', () => { set(Number(slider.value)); moved(Number(slider.value)); });
  set(year);

  const element = el('div', { class: 'tbl-rail' },
    el('div', { class: 'tbl-railtop' }, says, more),
    el('div', { class: 'tbl-scale' }, chart, slider,
      el('div', { class: 'tbl-ticks', 'aria-hidden': 'true' }, ...TICKS.map((y) => el('span', { style: `--at:${(y - from) / span}` }, String(y))))));
  return { element, set, about: (y: number) => { const { places } = years[y - from]!; return places ? `${number(places)} of ${outOf} places ${places === 1 ? 'has' : 'have'} a record from ${y}, but it is not drawn here yet.` : `no place has a record from ${y}.`; } };
}
