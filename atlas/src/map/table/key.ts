import type { Span } from '../../model/data.ts';
import type { Layer } from '../../ui/state.ts';
import { el, number, svg } from './dom.ts';
import { METAL, OTHER, OWN } from './holders.ts';
import { YEARS } from '../layers/mainland.ts';
import { THREAD } from './lines.ts';
import { type Piece, block } from './marks.ts';
import { upper } from './words.ts';

/** England and Scotland became one kingdom in this year. */
const UNION = 1707;

const NAMES: [Layer, string][] = [['people', 'People'], ['trade', 'Trade'], ['land', 'Land'], ['events', 'Events']];

type Cell = { layer: Layer; box: HTMLElement };

/** The goods the reader can choose between, the years in which each has a record, and those in which it has a line on this map. */
export interface Goods { list: { id: string; name: string; years: Span[]; lines: Span[] }[]; choose(good: string | null): void }

/** The key is also the switch for each layer. It is made of the marks themselves, so nothing in it has to be translated. On a desk it lies
 *  in the front edge of the table and never grows; on a narrow screen its shortest form stands under the title and the rest folds out. */
export function keyOf(goods: Goods, toggle: (layer: Layer) => void) {
  const some = (part: Piece['part'], people: number, kind: Piece['kind'] = 'counted'): Piece => ({ part, low: people, high: people, kind, year: 1788 });
  const one = (part: Piece['part'], people = 1000, kind: Piece['kind'] = 'counted') => block([some(part, people, kind)], people > 1000 ? 3 : 1)!;
  const native = () => svg('svg', { viewBox: '0 0 34 12', width: 34, height: 12, class: 'tbl-cuts tbl-taken', 'aria-hidden': 'true' }, svg('path', { d: Array.from({ length: 8 }, (_, i) => `M${1 + i * 4} 1v10`).join('') }));
  const row = (mark: Node | Node[], ...text: (Node | string)[]) => el('li', {}, el('span', { class: 'tbl-sample' }, ...[mark].flat()), el('span', {}, ...text));
  const strokes = (wide = 130) => svg('svg', { viewBox: `0 0 ${wide} 12`, width: wide, height: 12, class: 'tbl-cuts', 'aria-hidden': 'true' }, svg('path', { d: Array.from({ length: Math.floor(wide / 4.4) }, (_, i) => `M${1 + i * 4 + Math.floor(i / 10) * 4} 1v10`).join('') }));
  const threads = (wide = 160) => svg('svg', { viewBox: `0 0 ${wide} 14`, width: wide, height: 14, class: 'tbl-skein', 'aria-hidden': 'true' }, svg('path', { d: Array.from({ length: 6 }, (_, i) => `M0 7C10 7 11 ${2 + i * 2} 24 ${2 + i * 2}H${wide}`).join('') }));
  // Without WebGL the lines are plain: the frame says so in `data-flat`, and the key shows what is really on the map.
  const sample = (sculpted: Element, d: string, name: string) => el('span', {}, el('span', { class: 'tbl-sculpted' }, sculpted), el('span', { class: 'tbl-plain' }, svg('svg', { viewBox: '0 0 44 14', width: 44, height: 14, class: name, 'aria-hidden': 'true' }, svg('path', { d }))));
  const people = (wide?: number) => sample(strokes(wide), 'M2 7H42', 'tbl-cuts'), sugar = (wide?: number) => sample(threads(wide), 'M0 7H44', 'tbl-skein');
  const either = (sculpted: string, plain: string) => [el('span', { class: 'tbl-sculpted' }, sculpted), el('span', { class: 'tbl-plain' }, plain)];
  const swatch = (color: string, punch = 0, claimed = false) => el('i', { class: 'tbl-metal', style: `--metal:${color}`, 'data-punch': punch, 'data-claimed': claimed });
  const england = row(swatch(METAL.england!.color, METAL.england!.punch), METAL.england!.name);
  const crown = (id: string) => id === 'england' ? england : row(swatch(METAL[id]!.color, METAL[id]!.punch), METAL[id]!.name);
  const span = () => block([{ part: 'enslaved', low: 1000, high: 3000, kind: 'counted', year: 1788 }], 3)!;
  const list = (...rows: Node[]) => el('ul', { class: 'tbl-list' }, ...rows);
  const line = (mark: Element, head: string, ...text: (Node | string)[]) => el('div', { class: 'tbl-line' }, mark, el('p', {}, el('b', {}, head), ' ', ...text));
  const pair = (...marks: [Element, string][]) => el('li', { class: 'tbl-pair' }, ...marks.flatMap(([mark, text]) => [el('span', { class: 'tbl-sample' }, mark), el('span', {}, text)]));

  /** The mainland is drawn for a few years only. In all others it is plain, and the key says why. */
  const plain = 'mainland, not drawn for this year', bare = [el('ul', { class: 'tbl-list tbl-bare' }, Object.assign(row(swatch('#64786f'), `Plain: ${plain}`), { className: 'tbl-tall' })), el('span', { class: 'tbl-bare' }, swatch('#64786f'), ` ${plain}`)] as const;

  /** The short key names the colour of anyone else's ground only in the years that have such ground. */
  const others = el('span', { class: 'tbl-bare' }, swatch(OTHER), ' others');

  const menu = el('select', { 'aria-label': 'Goods on the map', onchange: () => goods.choose(menu.value || null) });
  /** The sample of an event bears the year of the board, in the key and in its short form. */
  const sampleYears = [el('span', {}), el('span', {})] as const;

  /** The columns of the key, in the order they lie in. The first of them stays in sight for as long as its layer is on. */
  const columns: { layer: Layer; about: string; marks: Node[] }[] = [
    { layer: 'people', about: 'Key to People', marks: [
      list(row(one('enslaved'), 'Enslaved people'), row(one('freeOfColour'), 'Free people of colour'), row(one('white'), 'White people'), row(one('native'), 'Native people'), row(one('undivided'), 'Not divided, or mixed descent'), row(el('span', { class: 'tbl-ring' }), 'Native nation or Maroons')),
    ] },
    { layer: 'people', about: 'Key to People: how they are drawn', marks: [
      list(pair([one('enslaved'), '1,000 people'], [one('enslaved', 400), 'under 500'], [span(), 'a range']), pair([one('enslaved', 3000), 'counted'], [one('enslaved', 3000, 'estimated'), 'estimated'], [one('enslaved', 3000, 'modelled'), 'worked out']),
        pair([el('span', { class: 'tbl-faint' }, one('enslaved', 3000)), 'from another year'], [el('span', { class: 'tbl-unread' }, one('enslaved', 3000, 'unread')), 'seen only in a search result']), row(el('span', { class: 'tbl-none' }), 'No record found'), row(el('span', { class: 'tbl-peg' }), 'Counted with a neighbour'), row(el('span', { class: 'tbl-cross' }), 'Come closer for its count')),
    ] },
    { layer: 'trade', about: 'Key to Trade', marks: [
      line(people(), 'People brought from Africa.', ...either('A stroke is 100 landed in an average year, by SlaveVoyages’ model.', 'Wider: more landed in an average year, by SlaveVoyages’ model.'), el('span', { class: 'tbl-native-taken' }, native(), ' Native people taken captive')),
      line(el('span', { class: 'tbl-goods' }, sugar(64), menu), 'Goods shipped away.', ...either(`A thread is ${number(THREAD)} tonnes a year. Hatched: estimated. Dashed: worked out. Dotted: weight unknown, not small. Two threads apart: sold on. Thin line: one island of a group. Fainter: another year.`, 'The wider, the more. Hatched: estimated, and widened so that it shows. Dashed: weight unknown or worked out, or sold on. Thin line: one island of a group. Fainter: another year.')),
    ] },
    { layer: 'land', about: 'Key to Land', marks: [
      list(...Object.keys(METAL).map(crown), row(swatch(OWN), 'Native, Maroon'), row(swatch(OTHER), 'Others, named'), row(swatch(METAL.spain!.color, 0, true), 'Only claimed, by the crown of that colour'), row(el('i', { class: 'tbl-metal tbl-blurred' }), 'Blurred edge: we infer where it ran')),
      bare[0],
    ] },
    { layer: 'events', about: 'Key to Events', marks: [
      list(Object.assign(row(el('span', { class: 'tbl-event' }, sampleYears[0]), 'This year and the five before. Choose one to read it'), { className: 'tbl-tall' }), Object.assign(row(el('span', { class: 'tbl-peg', 'data-event': '' }), 'An event with no room for its year'), { className: 'tbl-tall' })),
    ] },
  ];
  const shipped = el('span', {}, 'goods shipped away');
  const short: Record<Layer, Node[]> = {
    people: [el('span', {}, one('enslaved'), ' 1,000 enslaved people')],
    trade: [el('span', {}, sugar(32), ' ', shipped), el('span', {}, people(23), ' people brought from Africa, SlaveVoyages\u2019 model')],
    land: [el('span', {}, swatch(METAL.spain!.color, 0, true), ' only claimed'), el('span', {}, swatch(OWN), ' Native or Maroon ground'), others, bare[1]],
    events: [el('span', {}, el('span', { class: 'tbl-event' }, sampleYears[1]), ' an event')],
  };
  const switches = new Map(NAMES.map(([layer, name]) => [layer, el('button', { type: 'button', role: 'switch', class: 'tbl-switch', onclick: () => toggle(layer) }, name)]));
  const cells = columns.map(({ layer, about, marks }) => ({ layer, box: el('div', { class: 'tbl-marks', 'data-layer': layer, role: 'group', 'aria-label': about }, ...marks) }));
  const brief = new Map(NAMES.map(([layer]) => [layer, short[layer]]));
  const shelf = el('div', { class: 'tbl-shelf' }, ...cells.map(({ box }) => box));
  /** Where the key is longer than the table is wide it is laid out in turns, always of whole columns: no word is ever cut off. */
  let [turns, turn] = [[] as (typeof cells)[], 0];
  /** The column that came first when the reader last turned the key, beside the colours of the people, which stay. The key may be laid out
   *  anew, and then that column is still in sight. */
  let sought: (typeof cells)[number] | undefined;
  const turnTo = (next: number) => { turn = next; sought = turns[turn]!.find((cell) => cell !== cells[0]); lay(); };
  const further = el('button', { type: 'button', class: 'tbl-further', onclick: () => turnTo((turn + 1) % turns.length) });
  const reveal = el('button', { type: 'button', class: 'tbl-reveal', 'aria-expanded': 'false', onclick: () => open(element.dataset.open !== 'true') }, 'Key');
  const element = el('section', { class: 'tbl-key', 'aria-label': 'Layers and key' },
    el('div', { class: 'tbl-switches' }, ...switches.values(), reveal), el('p', { class: 'tbl-short' }, ...NAMES.flatMap(([layer]) => short[layer])), shelf, further);
  function open(yes: boolean) { element.dataset.open = String(yes); reveal.textContent = yes ? 'Close' : 'Key'; reveal.setAttribute('aria-label', yes ? 'Close the key' : 'Key'); reveal.setAttribute('aria-expanded', String(yes)); edge(); }
  function edge() {
    const [first, manner] = [cells[0]!, cells[1]!], laid = cells.filter(({ box }) => box.dataset.on === 'true');
    for (const { box } of cells) box.removeAttribute('data-aside');
    delete element.dataset.further;
    const gap = parseFloat(getComputedStyle(shelf).columnGap) || 0, long = (list: Cell[]) => list.reduce((sum, { box }) => sum + box.offsetWidth + gap, -gap);
    const room = shelf.clientWidth;
    if (getComputedStyle(shelf).display !== 'flex' || long(laid) <= room) { turns = [laid]; turn = 0; return; }
    // The colours of the people stay. The rest takes turns beside them, and how a count is drawn comes last.
    element.dataset.further = 'on';
    const left = shelf.clientWidth, stays = laid.filter((cell) => cell === first);
    turns = [];
    for (const cell of laid.filter((one) => one !== first && one !== manner).concat(laid.filter((one) => one === manner))) {
      const last = turns.at(-1);
      if (last && long([...last, cell]) <= left) last.push(cell); else turns.push(long([...stays, cell]) <= left ? [...stays, cell] : [cell]);
    }
    if (stays.length && !turns.some((list) => list.includes(first))) turns.unshift(stays);
    turn = Math.max(0, turns.findIndex((list) => list.includes(sought!)));
    lay();
  }
  function lay() {
    for (const cell of cells) cell.box.toggleAttribute('data-aside', !turns[turn]!.includes(cell));
    further.textContent = turn === turns.length - 1 ? 'Start of the key' : 'Rest of the key';
  }
  /** The goods with a line in this year, and those without: they say so, and can still be chosen. `other`: whether anyone else held ground. */
  function time(year: number, good: string | null, other: boolean) {
    const has = (years: Span[]) => years.some(([from, to]) => from <= year && year <= to);
    const say = ({ name, years, lines }: Goods['list'][number], more = '') => has(lines) ? `${name}${more}` : has(years) ? `${name}: none on this map in ${year}` : `${name}: no record in ${year}`;
    const options = goods.list.map((good) => el('option', { value: good.id }, upper(say(good))));
    menu.replaceChildren(el('option', { value: '' }, 'All goods'), ...options);
    menu.value = good ?? '';
    const chosen = goods.list.find(({ id }) => id === good);
    shipped.textContent = chosen ? say(chosen, ' shipped away') : 'goods shipped away';
    for (const sample of sampleYears) sample.textContent = String(year);
    england.lastChild!.textContent = year < UNION ? 'England' : METAL.england!.name;
    others.hidden = !other;
    const drawn = YEARS[0] <= year && year <= YEARS[1];
    if (bare[0].hidden !== drawn) { for (const part of bare) part.hidden = drawn; edge(); }
  }
  function set(state: ReadonlySet<Layer>) {
    let fresh: Layer | undefined;
    for (const [layer, button] of switches) {
      const now = state.has(layer), own = cells.filter((cell) => cell.layer === layer);
      if (now && own[0]!.box.dataset.on === 'false') fresh = layer;
      button.setAttribute('aria-checked', String(now));
      for (const { box } of own) box.dataset.on = String(now);
      for (const part of brief.get(layer)!) (part as HTMLElement).dataset.on = String(now);
    }
    edge();
    // The marks of a layer that was just laid on come into view.
    if (fresh && turns.length > 1) turnTo(Math.max(0, turns.findIndex((list) => list.some(({ layer, box }) => layer === fresh && box !== cells[1]!.box))));
  }
  return { element, set, edge, time, /** Close the key if it lies open over the map. */ shut() { const was = element.dataset.open === 'true'; if (was) { open(false); reveal.focus(); } return was; } };
}
