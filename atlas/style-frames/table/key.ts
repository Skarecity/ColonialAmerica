import type { Data1788 } from '../kit/data.ts';
import { el, number, svg } from './dom.ts';
import { type Layer, METAL, OWN } from './holders.ts';
import { THREAD } from './lines.ts';
import { type Piece, block } from './marks.ts';

const NAMES: [Layer, string][] = [['people', 'People'], ['trade', 'Trade'], ['land', 'Land'], ['events', 'Events']];

type Cell = { layer: Layer; box: HTMLElement };

/** The key is also the switch for each layer. It is made of the marks themselves, so nothing in it has to be translated. On a desk it lies
 *  in the front edge of the table and never grows; on a narrow screen its shortest form stands under the title and the rest folds out. */
export function keyOf(data: Data1788, on: Record<Layer, boolean>, toggle: (layer: Layer) => void) {
  const { groups } = data.words;
  const some = (part: Piece['part'], people: number, kind: Piece['kind'] = 'counted'): Piece => ({ part, low: people, high: people, kind, year: 1788 });
  const one = (part: Piece['part'], people = 1000, kind: Piece['kind'] = 'counted') => block([some(part, people, kind)], people > 1000 ? 3 : 1)!;
  const row = (mark: Node | Node[], ...text: (Node | string)[]) => el('li', {}, el('span', { class: 'tbl-sample' }, ...[mark].flat()), el('span', {}, ...text));
  const strokes = (wide = 130) => svg('svg', { viewBox: `0 0 ${wide} 12`, width: wide, height: 12, class: 'tbl-cuts' }, svg('path', { d: Array.from({ length: Math.floor(wide / 4.4) }, (_, i) => `M${1 + i * 4 + Math.floor(i / 10) * 4} 1v10`).join('') }));
  const threads = (wide = 160) => svg('svg', { viewBox: `0 0 ${wide} 14`, width: wide, height: 14, class: 'tbl-skein' }, svg('path', { d: Array.from({ length: 6 }, (_, i) => `M0 7C10 7 11 ${2 + i * 2} 24 ${2 + i * 2}H${wide}`).join('') }));
  // Without WebGL the lines are plain: the frame says so in `data-flat`, and the key shows what is really on the map.
  const sample = (sculpted: Element, d: string, name: string) => el('span', {}, el('span', { class: 'tbl-sculpted' }, sculpted), el('span', { class: 'tbl-plain' }, svg('svg', { viewBox: '0 0 44 14', width: 44, height: 14, class: name }, svg('path', { d }))));
  const people = (wide?: number) => sample(strokes(wide), 'M2 7H42', 'tbl-cuts'), sugar = (wide?: number) => sample(threads(wide), 'M0 7H44', 'tbl-skein');
  const either = (sculpted: string, plain: string) => [el('span', { class: 'tbl-sculpted' }, sculpted), el('span', { class: 'tbl-plain' }, plain)];
  const swatch = (color: string, punch = 0, claimed = false) => el('i', { class: 'tbl-metal', style: `--metal:${color}`, 'data-punch': punch, 'data-claimed': claimed });
  const crown = (id: string) => row(swatch(METAL[id]!.color, METAL[id]!.punch), { france: 'France', britain: 'Britain', spain: 'Spain', netherlands: 'Netherlands', denmark: 'Denmark', sweden: 'Sweden' }[id]!);
  const list = (...rows: Node[]) => el('ul', { class: 'tbl-list' }, ...rows);
  const line = (mark: Element, head: string, ...text: (Node | string)[]) => el('div', { class: 'tbl-line' }, mark, el('p', {}, el('b', {}, head), ' ', ...text));
  const pair = (...marks: [Node, string][]) => el('li', { class: 'tbl-pair' }, ...marks.flatMap(([mark, text]) => [el('span', { class: 'tbl-sample' }, mark), el('span', {}, text)]));

  /** The columns of the key, in the order they lie in. The first of them stays in sight for as long as its layer is on. */
  const columns: { layer: Layer; about: string; marks: Node[] }[] = [
    { layer: 'people', about: 'Key to People', marks: [
      list(row(one('enslaved'), groups.enslaved), row(one('freeOfColour'), groups.freeOfColour), row(one('white'), groups.white), row(one('native'), groups.native), row(one('undivided'), 'Not divided in the record'), row(el('span', { class: 'tbl-ring' }), 'Native or Maroon ground')),
    ] },
    { layer: 'people', about: 'Key to People: how they are drawn', marks: [
      list(pair([one('enslaved'), '1,000 people'], [one('enslaved', 400), 'under 500']), pair([one('enslaved', 3000), 'counted'], [one('enslaved', 3000, 'estimated'), 'estimated']),
        row(el('span', { class: 'tbl-faint' }, one('enslaved', 3000)), 'Fainter: another year'), row(el('span', { class: 'tbl-none' }), 'No record found'), row(el('span', { class: 'tbl-peg' }), 'Counted with a neighbour'), row(el('span', { class: 'tbl-cross' }), 'Come closer for its count')),
    ] },
    { layer: 'trade', about: 'Key to Trade', marks: [
      line(people(), 'People brought from Africa.', ...either('A stroke is 100 people landed in an average year, by SlaveVoyages’ model.', 'The wider, the more people landed in an average year, by SlaveVoyages’ model.')),
      line(sugar(), 'Sugar shipped away.', ...either(`A thread is ${number(THREAD)} tonnes. Hatched: estimated. Dotted: weight unknown. Fainter: not 1788.`, 'The wider, the more. Hatched: estimated, and widened so that it shows. Dashed: weight unknown. Fainter: not 1788.')),
    ] },
    { layer: 'land', about: 'Key to Land', marks: [
      list(...['france', 'britain', 'spain', 'netherlands', 'denmark', 'sweden'].map(crown), row(swatch(OWN), 'Held by a Native nation or Maroons'), Object.assign(row(swatch(METAL.spain!.color, 0, true), 'Only claimed, by the crown of that colour. Who held it is not shown'), { className: 'tbl-tall' })),
    ] },
    { layer: 'events', about: 'Key to Events', marks: [
      list(Object.assign(row(el('span', { class: 'tbl-event' }, '1791'), 'What happened near 1788. Choose one to read it'), { className: 'tbl-tall' }), Object.assign(row(el('span', { class: 'tbl-peg', 'data-event': '' }), 'An event with no room for its year'), { className: 'tbl-tall' })),
    ] },
  ];
  const short: Record<Layer, Node[]> = {
    people: [el('span', {}, one('enslaved'), ' 1,000 enslaved people')],
    trade: [el('span', {}, sugar(32), ' sugar shipped away'), el('span', {}, people(23), ' people brought from Africa, SlaveVoyages\u2019 model')],
    land: [el('span', {}, swatch(METAL.spain!.color, 0, true), ' only claimed'), el('span', {}, swatch(OWN), ' Native or Maroon ground')],
    events: [el('span', {}, el('span', { class: 'tbl-event' }, '1791'), ' an event')],
  };
  const switches = new Map(NAMES.map(([layer, name]) => [layer, el('button', { type: 'button', role: 'switch', class: 'tbl-switch', onclick: () => toggle(layer) }, name)]));
  const cells = columns.map(({ layer, about, marks }) => ({ layer, box: el('div', { class: 'tbl-marks', 'data-layer': layer, role: 'group', 'aria-label': about }, ...marks) }));
  const brief = new Map(NAMES.map(([layer]) => [layer, short[layer]]));
  const shelf = el('div', { class: 'tbl-shelf' }, ...cells.map(({ box }) => box));
  /** Where the key is longer than the table is wide it is laid out in turns, always of whole columns: no word is ever cut off. */
  let [turns, turn] = [[] as (typeof cells)[], 0];
  const further = el('button', { type: 'button', class: 'tbl-further', onclick: () => { turn = (turn + 1) % turns.length; lay(); } });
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
      if (last && long([...last, cell]) <= left) last.push(cell); else turns.push([...stays, cell]);
    }
    turn = Math.min(turn, turns.length - 1);
    lay();
  }
  function lay() {
    for (const cell of cells) cell.box.toggleAttribute('data-aside', !turns[turn]!.includes(cell));
    further.textContent = turn === turns.length - 1 ? 'Start of the key' : 'Rest of the key';
  }
  function set(state: Record<Layer, boolean>) {
    let fresh: Layer | undefined;
    for (const [layer, button] of switches) {
      const now = state[layer], own = cells.filter((cell) => cell.layer === layer);
      if (now && own[0]!.box.dataset.on === 'false') fresh = layer;
      button.setAttribute('aria-checked', String(now));
      for (const { box } of own) box.dataset.on = String(now);
      for (const part of brief.get(layer)!) (part as HTMLElement).dataset.on = String(now);
    }
    edge();
    // The marks of a layer that was just laid on come into view.
    if (fresh && turns.length > 1) { turn = Math.max(0, turns.findIndex((list) => list.some(({ layer, box }) => layer === fresh && box !== cells[1]!.box))); lay(); }
  }
  set(on);
  return { element, set, edge, /** Close the key if it lies open over the map. */ shut() { const was = element.dataset.open === 'true'; if (was) { open(false); reveal.focus(); } return was; } };
}
