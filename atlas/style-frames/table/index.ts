import areasText from '../kit/areas-1788.geojson?raw';
import { type Data1788, type Place, loadData } from '../kit/data.ts';
import { type AreaData, type AtlasMap, type Hit, type LonLat, createMap } from '../kit/map.ts';
import { Eye } from '../kit/view.ts';
import { project, unproject } from '../../src/model/projection.ts';
import { el, number } from './dom.ts';
import { flatGround } from './ground-flat.ts';
import { castHeight, groundGlsl } from './ground.ts';
import { HOLDERS, type Layer, METAL, OWN } from './holders.ts';
import { keyOf } from './key.ts';
import { type Line, linesOf, ribbonGlsl } from './lines.ts';
import { pieces, plateOf, yearOf } from './marks.ts';
import { type Subject, pages } from './page.ts';
import { type Item, pinsOver } from './pins.ts';
import { rail } from './rail.ts';
import { EVENT_AT, MUST, ORDER, SHORES, SHORT, SIDE } from './where.ts';
import './table.css';

/** What the three styles share. Anything left out is taken from the kit. */
export interface Shared { data?: Data1788; areas?: AreaData; /** Skip the opening. */ still?: boolean }
const [WIDE_OPEN, NARROW_OPEN]: LonLat[][] = [[[-85.3, 22], [-82.4, 25.6], [-58.4, 13.1], [-61, 10.2], [-73, 25.6]], [[-79.3, 18.2], [-72.5, 21.6], [-57.9, 13.1], [-61.5, 10.4], [-70, 21.6]]];
/** The closest the reader may come. Beyond this the relief has no more detail to give. */
const CLOSEST = 3;

let current: (() => void) | null = null;

/** Build the table inside `root`. Give `root` a size. Returns its own `dispose`. */
export function mount(root: HTMLElement, shared: Shared = {}): { dispose(): void; map: AtlasMap } {
  dispose();
  const data = shared.data ?? loadData();
  const areas = shared.areas ?? JSON.parse(areasText) as AreaData;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const on: Record<Layer, boolean> = { land: false, people: true, trade: true, events: false };
  let [year, gone, opening] = [data.year, false, true];
  /** Where a keyboard reader was before a page opened, to go back to. */
  let back: HTMLElement | null = null;
  /** The place the reader chose last, until they steer the map themselves: + brings them closer to it. */
  let aim: string | null = null;
  /** Where + and − are taking the map, so that a second press goes on from there. */
  let bound: { x: number; y: number; width: number; until: number } | null = null;

  // ---- The room ----
  const stage = el('div', { class: 'tbl-map' });
  const heading = el('h1', {}, `The Caribbean, ${data.year}`);
  const title = el('header', { class: 'tbl-title' }, heading, el('p', {}, 'Who lived here, who was brought here from Africa, and the sugar that was shipped away.'));
  const tip = el('div', { class: 'tbl-tip', 'aria-hidden': 'true' });
  const notice = el('div', { class: 'tbl-notice', role: 'status' });
  const page = el('aside', { class: 'tbl-page', 'data-open': 'true', 'aria-label': 'About the chosen place' });
  const key = keyOf(data, on, (layer) => { on[layer] = !on[layer]; show(); });
  const years = rail(data, (y) => { year = y; show(); });
  const zoom = el('div', { class: 'tbl-zoom', role: 'group', 'aria-label': 'Move closer or further' },
    el('button', { type: 'button', 'aria-label': 'Closer', onclick: () => zoomBy(0.62) }, '+'),
    el('button', { type: 'button', 'aria-label': 'Further away', onclick: () => zoomBy(1.6) }, '\u2212'),
    el('button', { type: 'button', class: 'tbl-home', onclick: () => void map.home() }, 'Whole view'));
  // The kit lists every place and route behind the map, one stop of the Tab key each. This goes past them.
  const skip = el('button', { type: 'button', class: 'tbl-button tbl-skip', onclick: () => zoom.querySelector('button')!.focus() }, 'Go past the list of places');
  const frame = el('div', { class: 'tbl', 'data-opening': 'people' }, el('div', { class: 'tbl-board' }), title, key.element, years.element, skip, stage, zoom, page, notice, tip);
  root.append(frame);

  const narrow = () => frame.clientWidth < 1200;
  /** On a narrow screen the key hangs from the foot of the title, however many lines that takes. */
  const stack = () => { frame.style.setProperty('--title', `${title.offsetHeight}px`); frame.style.setProperty('--sheet', `${sheet()}px`); };
  /** The low height of the sheet: enough for its first words and buttons, and for a telephone on its side the name alone. */
  const sheet = () => frame.clientHeight < 560 ? 56 : frame.clientWidth < 520 ? 218 : 180;
  stack();
  /** What the frame covers of the map. The sheet on a phone counts at its low height, whether it is open or not, so that opening and
   *  closing it never moves the map under the reader's hand. */
  function padding() {
    if (!narrow()) return { top: 10, right: page.dataset.open === 'false' ? 0 : page.offsetWidth, bottom: 6, left: 0 };
    // Two lines of the short key, whether it has one or three: laying a layer on or off must not move the map.
    return { top: title.offsetHeight + (frame.clientHeight < 560 ? 26 : 100), right: 0, bottom: sheet(), left: 0 };
  }

  // ---- The map ----
  let ready = false;
  let hit: Hit | null = null;
  const map = createMap(stage, {
    label: 'The Caribbean in 1788', ground: groundGlsl, ribbon: ribbonGlsl, flat: flatGround(() => on.land), height: castHeight,
    uniforms: { uWood: '#2a1a22', uWoodLit: '#5b3b44', uCopper: '#e2d3c4', uGreen: '#7fa396', uOxide: '#5f6f67', uLamp: '#eef3ec', uLand: 0 },
    ring: ['#1d1117', '#edf1ec'], open: narrow() ? NARROW_OPEN : WIDE_OPEN, padding: padding(), limits: { width: [CLOSEST, 40] },
    onHover: (next) => { hit = next; if (next?.by === 'keyboard') { pins.point(next.id); hover(next); } else look(); },
    onPick: (next) => {
      const own = next?.by === 'keyboard' ? null : pins.hit(...at, touching ? 14 : 4);
      const subject = own && year === data.year ? { type: 'place' as const, id: own } : subjectOf(next);
      if (subject) open(own ? subjectOfPin(own) : subject, next?.by === 'keyboard');
    },
    onMove: (view) => {
      size();
      pins.move(view, { w: stage.clientWidth, h: stage.clientHeight, pad: covered });
      const near = view.width < 17;
      if (frame.dataset.close !== String(near)) { frame.dataset.close = String(near); if (ready) queueMicrotask(() => { if (!gone) stand(); }); }
    },
    onFallback: () => { if (!gone) queueMicrotask(() => { if (!gone) draw(); }); },
  });
  let covered = padding();
  const pins = pinsOver(stage, areas, () => calm.matches, ([lon, lat]) => Math.max(0, map.world(lon, lat)[2]), () => narrow() ? 110 : 172);
  map.setAreas(areas, ({ holder, holderKind, level }) => ({
    color: holderKind === 'empire' ? METAL[holder!]?.color ?? '#888888' : OWN, alpha: 1, soft: level === 'inferred' ? 0.6 : holderKind === 'empire' ? 0.1 : 0.35, kind: holderKind === 'empire' ? METAL[holder!]?.punch ?? 0 : 6,
  }));

  /** The pointer, in pixels of the map. The kit tells what ground or route lies under it; the blocks and names are ours to ask. */
  let [at, touching, looking] = [[-99, -99] as [number, number], false, 0];
  const stop = new AbortController();
  for (const type of ['pointermove', 'pointerdown', 'pointerup'] as const) map.element.addEventListener(type, (event) => {
    const box = stage.getBoundingClientRect();
    [at, touching] = [[event.clientX - box.left, event.clientY - box.top], event.pointerType === 'touch'];
    if (type === 'pointermove' && event.buttons) aim = bound = null;
    if (!touching) looking ||= requestAnimationFrame(() => { looking = 0; if (!gone) look(); });
  }, { capture: true, signal: stop.signal });
  map.element.addEventListener('wheel', () => { aim = bound = null; }, { capture: true, passive: true, signal: stop.signal });
  // The kit's own + and − keys close in on the middle of the window. After a place is chosen they work like the buttons.
  stage.addEventListener('keydown', (event) => {
    if (event.target !== map.element || !aim || event.altKey || event.ctrlKey || event.metaKey || !/^[-_+=]$/.test(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    zoomBy(/[+=]/.test(event.key) ? 0.75 : 1 / 0.75);
  }, { capture: true, signal: stop.signal });
  map.element.addEventListener('pointerleave', () => { at = [-99, -99]; look(); }, { signal: stop.signal });
  function look() {
    const own = year === data.year ? pins.hit(...at, 4) : null;
    pins.point(own ?? (hit?.type === 'place' ? hit.id : null));
    map.element.toggleAttribute('data-own', own !== null);
    const subject = own ? subjectOfPin(own) : null;
    if (subject) say(subject, ...at); else hover(hit);
  }

  // ---- What stands on it ----
  const about = pages(data, (subject) => open(subject, true));
  const named = (place: Place) => SHORT[place.id] ?? place.name;
  /** Every place is in the kit's list, for the keyboard and for screen readers. What is seen of it is drawn by `pins`. */
  for (const place of data.places) map.setPlace({ id: place.id, lon: place.lon, lat: place.lat, name: place.name, detail: about.lived(place.id) });

  function placeItem(place: Place): Item {
    const own = place.kind === 'nation' || place.kind === 'maroon', close = frame.dataset.close === 'true';
    const list = pieces(place.people), when = yearOf(list);
    const rank = ORDER.indexOf(place.id);
    const families = place.people?.native?.unit === 'families' ? place.people.native : null;
    const plate = on.people ? plateOf(place) : undefined;
    const inside = place.countedWith?.place ? data.places.find((p) => p.id === place.countedWith!.place)!.name : null;
    // A cross stands for a block that found no room: the reader has to come closer for it. A peg stands for a place that is counted with
    // another, or for any place while the people are laid aside.
    const dot = el('span', { class: own ? 'tbl-ring' : plate ? 'tbl-cross' : !on.people || inside ? 'tbl-peg' : 'tbl-none' });
    const name = el('div', { class: 'tbl-name', 'data-own': own }, el('b', {}, named(place)),
      on.people && when && when !== data.year ? el('span', { class: 'tbl-when' }, ` ${when}`) : null,
      on.people && families ? el('span', { class: 'tbl-when tbl-families' }, close ? ` ${families.low}\u2013${families.high} families, ${families.year}` : ` ${families.year}`) : null,
      on.people && inside ? el('span', { class: 'tbl-when tbl-inside' }, `counted with ${inside}`) : null,
      on.land && !own ? el('span', { class: 'tbl-holder' }, HOLDERS[place.holder.id]!.replace(/^the /, '') + (place.alsoHeldBy ? ', Netherlands' : '')) : null);
    return { id: place.id, at: [place.lon, place.lat], shores: SHORES[place.id], dot, spare: !own && plate !== undefined, plate, name, rank: 10 + (rank < 0 ? 60 : rank), side: SIDE[place.id], ground: place.id === 'kalinago_st_vincent' ? 'garifuna' : undefined, island: place.kind === 'island', partner: place.countedWith?.place, must: MUST.has(place.id), within: rank < 0 || (narrow() && (place.kind === 'mainland' || rank > 26)) ? 14.5 : undefined };
  }

  const roundly = (n: number, to: number) => `about ${number(Math.round(n / to) * to)}`;
  const tonnes = (id: string) => `${roundly(data.goods.find((flow) => flow.id === id)!.tonnes![0], 1000)} tonnes`;
  const landed = roundly(data.captives.flows.find((flow) => flow.id === 'captives-saint_domingue')!.averagePerYear, 100);
  const [from, to] = data.captives.period;
  const signs: { id: string; spots: LonLat[]; text: [string, string]; trade: 'sugar' | 'people'; slim?: boolean }[] = [
    { id: 'sign-sd', spots: [[-66.05, 26], [-66.4, 25.4], [-65.8, 26.6], [-68.4, 24.3], [-67.6, 23.6]], text: ['Sugar to France', `${tonnes('sugar-saint_domingue')}, 1788`], trade: 'sugar' },
    { id: 'sign-ja', spots: [[-82.3, 16.4], [-81.9, 15.8], [-82.6, 17]], text: ['Sugar to Britain', `${tonnes('sugar-jamaica')} from Jamaica, 1788`], trade: 'sugar', slim: true },
    { id: 'sign-in', spots: [[-67.3, 22.5], [-67.1, 22.9], [-67.7, 22.1], [-73.6, 15.6], [-70.6, 13.6]], text: ['People brought from Africa', `to Saint-Domingue, ${landed} a year by SlaveVoyages’ model`], trade: 'people' },
  ];
  /** Lines that are not from 1788 carry their year, let into the line like the height in a contour. Three that lie side by side and are all
   *  of one year share one date. */
  const DATED: [flow: string, lats: number[]][] = [['sugar-st_croix', [24.6, 23.4, 22.2, 21]], ['sugar-antigua', [23.4, 22.4, 24.4, 21.4]], ['sugar-st_vincent', [22.6, 21.6, 23.6, 20.4]], ['sugar-tobago', [20.6, 19.6, 21.6, 18.4]], ['sugar-dominica', [16.3, 19, 20.2, 21.4]], ['sugar-essequibo_demerara', [15.2, 17, 12.4, 19]], ['sugar-suriname', [13, 11]]];
  function signItems(): Item[] {
    const items: Item[] = [];
    const wide = frame.dataset.close !== 'true';
    if (!narrow() && wide) for (const { id, spots, text, trade, slim } of signs) items.push({ id, at: spots[0]!, spots, rank: 4, mute: true, must: true, name: el('div', { class: 'tbl-sign', 'data-trade': trade, 'data-slim': slim }, el('b', {}, text[0]), text[1]) });
    for (const [id, lats] of DATED) {
      const flow = data.goods.find((goods) => goods.id === id)!;
      const { path } = lines.find((spec) => spec.flow === id)!;
      const spots = lats.map((lat): LonLat => {
        const i = Math.max(1, path.findIndex(([, y]) => y >= lat)), [[x0, y0], [x1, y1]] = [path[i - 1]!, path[i]!];
        return [x0 + (x1 - x0) * Math.max(0, Math.min(1, (lat - y0) / (y1 - y0 || 1))), lat];
      });
      items.push({ id: `year-${id}`, at: spots[0]!, spots, rank: 80, mute: true, name: el('span', { class: 'tbl-lineyear' }, String(flow.year)) });
    }
    return items;
  }
  function eventItems(): Item[] {
    return data.events.map((event, i) => {
      const { pin, free } = EVENT_AT[i]!;
      const plate = el('div', { class: 'tbl-event' }, String(event.year));
      const text = narrow() ? undefined : el('div', { class: 'tbl-happened' }, event.title);
      return pin ? { id: `event-${i}`, at: [pin[0], pin[1]], shores: [pin], dot: el('span', { class: 'tbl-peg', 'data-event': '' }), spare: true, plate, name: text, rank: 20 + i / 10, wary: true } : { id: `event-${i}`, at: free![0]!, spots: free, must: true, name: el('div', { class: 'tbl-free' }, plate, text ?? null), rank: 20 + i / 10 };
    });
  }
  const sea = (id: string, text: string, spots: LonLat[]): Item => ({ id, at: spots[0]!, spots, rank: 90, mute: true, name: el('span', { class: 'tbl-sea' }, text) });
  /** Set out everything that stands on the map as it is now. */
  function stand() {
    const here = year === data.year;
    const items: Item[] = [sea('sea-c', 'Caribbean Sea', [[-69.6, 14.9], [-68.2, 14.2], [-71, 14.2], [-77.5, 14.4]])];
    if (!narrow()) items.push(sea('sea-a', 'Atlantic Ocean', [[-63.2, 26.4], [-66, 27], [-64.4, 25.2]]));
    if (here) {
      items.push(...data.places.map(placeItem));
      if (on.trade) items.push(...signItems());
      if (on.events) items.push(...eventItems());
      // Two nations outside this sample's places, whose ground the land layer shows.
      if (on.land) for (const [id, text, lon, lat] of [['name-wayuu', 'Wayuu', -72.3, 11.9], ['name-miskito', 'Miskito', -84.2, 14.2]] as const) items.push({ id, at: [lon, lat], spots: [[lon, lat]], rank: 40, mute: true, name: el('div', { class: 'tbl-name', 'data-own': true }, el('b', {}, text)) });
    }
    // Events are chosen from the kit's list too.
    data.events.forEach((event, i) => {
      const { pin, free } = EVENT_AT[i]!;
      const [lon, lat] = pin ?? free![0]!;
      if (here && on.events) map.setPlace({ id: `event-${i}`, lon: lon!, lat: lat!, name: `${event.year}. ${event.title}`, detail: 'Event' }); else map.removePlace(`event-${i}`);
    });
    pins.set(items);
    pins.routes(visible() ? lines.map(({ path, room, file, trade }) => ({ path, half: room, file: trade === 'people' ? file : undefined })) : []);
    pins.solve();
  }

  // ---- The lines ----
  let lines: Line[] = [];
  /** How far each trade is drawn, 0 to 1: first the people arrive, then the sugar leaves. */
  const drawn = { people: 0, sugar: 0 };
  let shownBefore = '';
  function draw() {
    const flat = map.kind === 'flat';
    lines = linesOf(data, flat, narrow());
    frame.dataset.flat = String(flat);
    for (const spec of lines) map.setRibbon({ ...spec, progress: progressOf(spec) });
  }
  const visible = () => on.trade && year === data.year;
  function progressOf({ trade, from, until }: Line) {
    if (!visible()) return 0;
    const t = drawn[trade];
    return t >= 1 ? 1 : t <= 0 ? 0 : from + (until - from) * t;
  }
  function advance() { for (const spec of lines) map.setRibbon({ id: spec.id, progress: progressOf(spec) }); }

  /** The one moment of motion. People were brought first; the sugar followed from their work. So the strokes come in from the east and
   *  are cut up to each port, and only then does the light leave. */
  function begin() {
    const finish = () => {
      if (!opening) return;
      opening = false;
      drawn.people = drawn.sugar = 1;
      delete frame.dataset.opening;
      advance();
    };
    if (calm.matches || shared.still || !visible()) return finish();
    const start = performance.now();
    const ease = (t: number) => 1 - (1 - Math.max(0, Math.min(1, t))) ** 2.2;
    const step = () => {
      if (gone || !opening) return;
      const t = (performance.now() - start) / 1000;
      [drawn.people, drawn.sugar] = [ease((t - 0.3) / 3), ease((t - 3) / 2.6)];
      frame.dataset.opening = t < 3 ? 'people' : 'sugar';
      if (t > 5.6) return finish();
      advance();
      requestAnimationFrame(step);
    };
    for (const type of ['pointerdown', 'wheel', 'keydown'] as const) frame.addEventListener(type, finish, { once: true, passive: true, signal: stop.signal });
    requestAnimationFrame(step);
  }

  // ---- What shows ----
  function show() {
    const here = year === data.year;
    frame.dataset.year = here ? 'now' : 'other';
    for (const layer of Object.keys(on) as Layer[]) frame.dataset[layer] = String(on[layer] && here);
    key.set(on);
    heading.textContent = `The Caribbean, ${year}`;
    map.setUniforms({ uLand: on.land && here ? 1 : 0 });
    const state = [here, ...Object.values(on), narrow()].join();
    if (state !== shownBefore) { shownBefore = state; advance(); stand(); }
    notice.replaceChildren(...(here ? [] : [
      el('p', {}, el('strong', {}, `This sample holds only ${data.year}.`), ` In our research ${years.about(year)}`),
      el('button', { type: 'button', class: 'tbl-button', onclick: () => { year = data.year; years.set(year); show(); years.element.querySelector('input')!.focus(); } }, `Return to ${data.year}`),
    ]));
  }

  // ---- Choosing ----
  const subjectOfPin = (id: string): Subject => id.startsWith('event-') ? { type: 'event', at: Number(id.slice(6)) } : { type: 'place', id };
  function subjectOf(hit: Hit | null): Subject | null {
    if (!hit || (year !== data.year && hit.by !== 'keyboard')) return null;
    if (hit.type === 'ribbon') { const spec = lines.find(({ id }) => id === hit.id); return spec ? { type: spec.trade, id: spec.flow } : null; }
    if (hit.type === 'place') return subjectOfPin(hit.id);
    // Ground that belongs to one of our places opens that place. Ground only claimed never does: a claim does not make it theirs.
    if (hit.held && data.places.some(({ id }) => id === hit.held!.place)) return { type: 'place', id: hit.held.place };
    return { type: 'area', held: hit.held, claim: hit.claim };
  }
  const idOf = (subject: Subject) => subject.type === 'place' ? subject.id : subject.type === 'event' ? `event-${subject.at}` : subject.type === 'area' ? (subject.held ?? subject.claim)?.place ?? null : lines.find((spec) => spec.flow === subject.id)?.id ?? null;

  function hover(hit: Hit | null) {
    const subject = subjectOf(hit);
    // Without the land layer, bare ground says nothing until it is chosen.
    if (!hit || !subject || hit.by === 'touch' || (subject.type === 'area' && !on.land)) { tip.dataset.shown = 'false'; return; }
    say(subject, hit.x, hit.y);
  }
  function say(subject: Subject, px: number, py: number) {
    const [head, text] = about.brief(subject);
    tip.replaceChildren(el('b', {}, head), ...(text ? [` ${text}`] : []));
    tip.dataset.shown = 'true';
    const [w, h] = [frame.clientWidth - covered.right, stage.clientHeight - covered.bottom];
    const [x, y] = [Math.min(px + 16, w - tip.offsetWidth - 12), py + 20 + tip.offsetHeight > h ? py - tip.offsetHeight - 14 : py + 20];
    tip.style.transform = `translate(${Math.max(8, Math.round(x))}px, ${Math.round(y)}px)`;
  }

  function closer(id: string) {
    const { lon, lat } = data.places.find((p) => p.id === id)!;
    if (narrow()) setFull(false);
    void map.flyTo({ lon, lat }, { width: Math.min(map.view.width * 0.6, narrow() ? 5 : 7.5) });
  }
  function setFull(full: boolean) {
    page.dataset.full = String(full);
    const more = page.querySelector<HTMLButtonElement>('.tbl-more');
    if (more) { more.textContent = full ? 'Show the map' : 'Read on'; more.setAttribute('aria-expanded', String(full)); }
    page.querySelector<HTMLElement>('.tbl-body')!.inert = narrow() && !full;
  }
  function open(subject: Subject, byKeys = false) {
    // A link inside the page leads on; what opened the first page is still the place to go back to.
    const from = document.activeElement as HTMLElement | null;
    if (!byKeys) back = null; else if (from && !page.contains(from) && from !== document.body) back = from;
    const { title: name, lead, body } = about.of(subject);
    const head = el('h2', { tabindex: -1 }, name);
    page.replaceChildren(
      el('div', { class: 'tbl-head' }, head, el('button', { type: 'button', class: 'tbl-close', onclick: close }, 'Close')),
      el('div', { class: 'tbl-lead' }, ...lead),
      el('div', { class: 'tbl-acts' },
        body.length ? el('button', { type: 'button', class: 'tbl-button tbl-more', onclick: () => setFull(page.dataset.full !== 'true') }) : null,
        subject.type === 'place' ? el('button', { type: 'button', class: 'tbl-button tbl-nearer', onclick: () => closer(subject.id) }, 'Go closer') : null),
      el('div', { class: 'tbl-body' }, ...body));
    aim = subject.type === 'place' ? subject.id : null;
    page.dataset.open = 'true';
    page.inert = false;
    page.scrollTop = 0;
    setFull(byKeys && narrow() && page.dataset.full === 'true');
    cover();
    map.select(idOf(subject));
    pins.choose(idOf(subject));
    if (byKeys) head.focus({ preventScroll: true });
    if (subject.type === 'place') uncover(subject.id);
  }
  /** Tell the map how much of it the frame now covers, and hold the picture still while doing so. `Whole view` then uses all the room. */
  function cover() {
    const next = padding();
    room(next);
    if ((['top', 'right', 'bottom'] as const).every((side) => next[side] === covered[side])) return;
    const [w, h, view] = [stage.clientWidth, stage.clientHeight, map.view];
    const under = map.lonLat((next.left + w - next.right) / 2, (next.top + h - next.bottom) / 2);
    const share = (w - next.left - next.right) / (w - covered.left - covered.right);
    const before = covered;
    covered = next;
    map.setPadding(next);
    if (!under) return;
    // The model is seen aslant, so the width alone does not settle its scale: measure one map unit there, before and after.
    const [x, y] = map.world(under[0], under[1]);
    const unit = (width: number, pad: typeof next, at: { x: number; y: number }) => { const eye = new Eye({ ...view, ...at, width }, { w, h, pad }), [a, b] = [eye.toScreen(x - 0.5, y, 0), eye.toScreen(x + 0.5, y, 0)]; return Math.hypot(b.x - a.x, b.y - a.y); };
    const was = unit(view.width, before, view);
    let width = view.width * share;
    for (let i = 0; i < 3; i += 1) width *= unit(width, next, { x, y }) / was;
    void map.flyTo({ lon: under[0], lat: under[1] }, { width, tilt: view.tilt, bearing: view.bearing, seconds: 0 });
  }
  /** The part of the window where blocks and names may stand. */
  function room({ right, bottom, left } = covered) {
    const own = stage.getBoundingClientRect(), box = zoom.getBoundingClientRect();
    pins.room({ left, top: narrow() ? title.offsetHeight + key.element.offsetHeight : 0, right: stage.clientWidth - right, bottom: stage.clientHeight - (narrow() && page.dataset.open === 'true' ? bottom : 0) }, [[box.left - own.left - 4, box.top - own.top - 4, box.right - own.left + 4, box.bottom - own.top + 4]]);
  }
  /** Slide the map if the page or the sheet has just covered the place it is about. */
  function uncover(id: string) {
    const place = data.places.find((p) => p.id === id);
    if (!place) return;
    const { x, y } = map.screen(place.lon, place.lat);
    if (x > 10 && x < stage.clientWidth - covered.right - 10 && y > covered.top + 6 && y < stage.clientHeight - covered.bottom - 6) return;
    void map.flyTo({ lon: place.lon, lat: place.lat }, { width: map.view.width });
  }
  function close() {
    page.dataset.open = 'false';
    page.inert = true;
    cover();
    map.select(null);
    pins.choose(null);
    const to = back?.isConnected ? back : map.element;
    back = null;
    to.focus({ preventScroll: true });
  }
  /** Closer or further, about the middle of the open window. If the reader has just chosen a place, it is kept well inside. */
  function zoomBy(by: number) {
    const going = bound && performance.now() < bound.until ? bound : null, view = { ...map.view, ...(going && { x: going.x, y: going.y, width: going.width }) };
    const sight = { w: stage.clientWidth, h: stage.clientHeight, pad: covered };
    const [left, right, top, bottom] = [covered.left, sight.w - covered.right, covered.top, sight.h - covered.bottom];
    const place = data.places.find(({ id }) => id === aim), at = place && project(place.lon, place.lat);
    const was = at && new Eye(view, sight).toScreen(...at);
    view.width = Math.max(CLOSEST, view.width * by);
    if (at && was && was.x > left && was.x < right && was.y > top && was.y < bottom) {
      const eye = new Eye(view, sight), now = eye.toScreen(...at);
      const inner = (v: number, from: number, to: number) => Math.max(from + (to - from) * 0.3, Math.min(to - (to - from) * 0.3, v));
      const under = eye.toGround(inner(now.x, left, right), inner(now.y, top, bottom));
      if (under) { view.x += at[0] - under[0]; view.y += at[1] - under[1]; }
    }
    bound = { x: view.x, y: view.y, width: view.width, until: performance.now() + 500 };
    const to = unproject(view.x, view.y);
    if (to) void map.flyTo({ lon: to[0], lat: to[1] }, { width: view.width, seconds: 0.5 });
  }

  // ---- Sizes ----
  /** The side of one square. It grows as the reader comes closer, everywhere alike. */
  let tile = 0;
  function size() {
    const scale = (stage.clientWidth - covered.right) / map.view.width;
    const next = Math.round(Math.max(narrow() ? 2 : 2.5, Math.min(5.5, 0.03 * scale + (frame.clientWidth < 520 ? 1.5 : 1.9))) * 2) / 2;
    if (next !== tile) { tile = next; frame.style.setProperty('--tile', `${tile}px`); }
  }
  let wasNarrow = narrow();
  const watch = new ResizeObserver(() => {
    if (gone) return;
    stack();
    if (narrow() !== wasNarrow) { wasNarrow = narrow(); draw(); setFull(false); }
    show();
    covered = padding();
    map.setPadding(covered);
    room();
    key.edge();
  });
  const watchKey = new ResizeObserver(() => { if (!gone) { room(); key.edge(); } });

  frame.addEventListener('keydown', (event) => { if (event.key === 'Escape') { if (key.shut()) return; if (page.dataset.open === 'true') close(); } }, { signal: stop.signal });

  draw();
  show();
  open({ type: 'place', id: data.card.place });
  aim = null;
  watch.observe(frame);
  watch.observe(title);
  watchKey.observe(key.element);
  map.ready.then(() => { if (!gone) { ready = true; begin(); } }, () => { frame.dataset.failed = 'true'; });
  void map.full.then(() => { if (!gone) pins.settle(); }, () => {});

  const end = () => {
    if (gone) return;
    gone = true;
    current = null;
    stop.abort();
    watch.disconnect();
    watchKey.disconnect();
    cancelAnimationFrame(looking);
    pins.dispose();
    map.dispose();
    frame.remove();
  };
  current = end;
  return { dispose: end, map };
}

/** Take the table down and let go of everything it holds. */
export function dispose(): void { current?.(); }
