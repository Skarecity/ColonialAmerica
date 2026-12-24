// The map of the Table: blocks of people, lines of trade, ground, events and names, all of one year. A new year is only a new scene.
import type { AtlasData } from '../data/load.ts';
import type { PlaceRow } from '../model/data.ts';
import { project, unproject } from '../model/projection.ts';
import type { Layer } from '../ui/state.ts';
import { type Hit, type LonLat, type Padding, type View, createMap } from './kit/map.ts';
import { Eye, type Frame } from './kit/view.ts';
import { underName } from './layers/land.ts';
import { boughtBy } from './layers/trade.ts';
import type { CrossingMark, EventMark, LandMark, PeopleMark, RouteMark, Scene } from './marks.ts';
import { GROUPS, isActive, placesOn, spotOf } from './places.ts';
import { el, number } from './table/dom.ts';
import { type Held, areasOf, colours, groundsOf, markOf } from './table/ground-of.ts';
import { flatGround } from './table/ground-flat.ts';
import { castHeight, groundGlsl } from './table/ground.ts';
import { type Line, linesOf, ribbonGlsl, tonnesOf } from './table/lines.ts';
import { WHOLE } from './table/ways.ts';
import { asides, pieces, plateOf, yearOf } from './table/marks.ts';
import { type Item, pinsOver } from './table/pins.ts';
import { BESIDE, MUST, ORDER, SHORES, SHORT, SIDE, SURE_UNTIL, endsOf } from './table/where.ts';
import { groupOf, livedOf, upper } from './table/words.ts';

/** What the reader can ask about that is not a place. */
export type Subject = { type: 'goods'; mark: RouteMark } | { type: 'people'; /** Null for everyone brought from Africa. */ mark: CrossingMark | null } | { type: 'events'; place: string; marks: EventMark[] }
  | { type: 'area'; area: string; name: string; held?: LandMark; claim?: LandMark };
export interface MapEvents {
  open(id: string): void;
  about?(subject: Subject): void;
  /** The map has fallen back to its flat form, or told for the first time which form it has. */
  kind?(kind: '3d' | 'flat'): void;
  /** No map could be drawn, and the reader asks for another try: throw this one away and mount a new one. */
  again?(): void;
}
export interface TableMap {
  setScene(scene: Scene, layers: ReadonlySet<Layer>): void;
  select(id: string | null): void;
  flyTo(id: string): void;
  /** `covers` is what the page and its panels cover now, where that is less than `padding`, the room they may take. */
  setPadding(padding: Padding, covers?: Padding): void;
  /** How much of its head lies under the title for good, so that the relief need not reach there. */
  roof(pixels: number): void;
  readonly kind: '3d' | 'flat';
  dispose(): void;
}

type Edges = Frame['pad'];
const whole = ({ top = 0, right = 0, bottom = 0, left = 0 }: Padding): Edges => ({ top, right, bottom, left });
const [WIDE_OPEN, NARROW_OPEN]: LonLat[][] = [[[-85.3, 22], [-82.4, 25.6], [-58.4, 13.1], [-61, 10.2], [-73, 25.6]], [[-79.3, 18.2], [-72.5, 21.6], [-57.9, 13.1], [-61.5, 10.4], [-70, 21.6]]];
/** The closest the reader may come. Beyond this the relief has no more detail to give. */
const CLOSEST = 3;
/** Towns are named from this many map units across, and other small places from the second. */
const [TOWNS, SMALL] = [9, 17];
/** The block of a place with more people than this is never left out of the opening view to make room for a name. */
const MANY = 50_000;
/** Whose ground a block may stand on, where an area has another name than its place. */
const GROUND: Record<string, string> = { garifuna: 'st_vincent_windward', st_martin: 'st_martin_french' };
/** Areas with a name of their own though no place on the map stands for them, and how close the reader must be to read it. */
const AREA_NAMES: { area: string; text: string; within?: number; spots: LonLat[] }[] = [
  { area: 'cayman_islands', text: 'Cayman Islands', spots: [[-81.2, 19.0], [-80.6, 19.95], [-81.3, 19.6]] },
  { area: 'caicos', text: 'Caicos Islands', within: SMALL, spots: [[-72, 22.15], [-72.4, 21.45]] },
  { area: 'st_barthelemy', text: 'St Barthélemy', within: TOWNS, spots: [[-62.72, 17.98], [-62.95, 17.83]] },
];
/** Two nations whose homeland the land layer shows, though they are no places of this map. */
const HOMELANDS: { id: string; text: string; at: LonLat }[] = [{ id: 'wayuu', text: 'Wayuu', at: [-72.3, 11.9] }, { id: 'miskito', text: 'Miskito', at: [-84.2, 14.2] }];
/** Where the sign of a line may lie, for the lines that lead the picture of 1788. Others find a spot along their own way. */
const SIGN_AT: Record<string, LonLat[]> = {
  'saint_domingue>france': [[-66.05, 26], [-66.4, 25.4], [-65.8, 26.6], [-68.4, 24.3], [-67.6, 23.6]], 'jamaica>england': [[-82.3, 16.4], [-81.9, 15.8], [-82.6, 17]],
  'british_west_indies>england': [[-71.8, 14.6], [-65.9, 14], [-71.8, 13.4], [-73.8, 15.6], [-62.2, 24.4], [-61.6, 23]],
  // Never in the sea south of the colony: its own block of people needs that room.
  'africa>saint_domingue': [[-67.3, 22.5], [-67.1, 22.9], [-67.7, 22.1], [-71.2, 13.3], [-69.6, 14.2]],
};

export function mountMap(host: HTMLElement, data: AtlasData, on: MapEvents): TableMap {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const places = placesOn(data), byId = new Map(data.places.map((place) => [place.id, place]));
  const outlines = new Map(data.areas.features.map((area) => [area.properties.area, area]));
  const areas = areasOf(data);
  let scene: Scene | null = null, layers: ReadonlySet<Layer> = new Set();
  let people = new Map<string, PeopleMark>(), grounds = new Map<string, Held>();
  /** The places that are on the map this year, and where. */
  let here = new Map<string, LonLat>();
  let [gone, ready, opening] = [false, false, true];
  /** The place the reader chose last, until they steer the map themselves: + brings them closer to it. */
  let aim: string | null = null, chosen: string | null = null, reached: string | null = null;
  /** Where + and − are taking the map, so that a second press goes on from there. */
  let bound: { x: number; y: number; width: number; until: number } | null = null;
  const stop = new AbortController();
  const narrow = () => host.clientWidth < 1200;

  // ---- What lies over the map ----
  const tip = el('div', { class: 'tbl-tip', 'aria-hidden': 'true' });
  const zoom = el('div', { class: 'tbl-zoom', role: 'group', 'aria-label': 'Move closer or further' },
    el('button', { type: 'button', 'aria-label': 'Closer', onclick: () => zoomBy(0.62) }, '+'),
    el('button', { type: 'button', 'aria-label': 'Further away', onclick: () => zoomBy(1.6) }, '\u2212'),
    el('button', { type: 'button', class: 'tbl-home', onclick: () => { aim = null; void map.home(); } }, 'Whole view'));
  // The kit lists every place and route behind the map, one stop of the Tab key each. This goes past them.
  const skip = el('button', { type: 'button', class: 'tbl-button tbl-skip', onclick: () => zoom.querySelector('button')!.focus() }, 'Go past the list of places');
  host.dataset.opening = 'people';
  host.append(skip);

  // ---- The map ----
  let covered = whole({}), covers = covered;
  let hit: Hit | null = null;
  let level = '';
  const map = createMap(host, {
    label: 'Map of the Caribbean', ground: groundGlsl, ribbon: ribbonGlsl, flat: flatGround(() => layers.has('land')), height: castHeight,
    uniforms: { uWood: '#2a1a22', uWoodLit: '#5b3b44', uCopper: '#e2d3c4', uGreen: '#7fa396', uOxide: '#5f6f67', uLamp: '#eef3ec', uLand: 0 },
    ring: ['#1d1117', '#edf1ec'], open: narrow() ? NARROW_OPEN : WIDE_OPEN, limits: { width: [CLOSEST, 40] },
    onHover: (next) => {
      hit = next;
      if (next?.by !== 'keyboard') return look();
      // Small places have their mark only up close, and the one that the keyboard has reached.
      if (next.id !== reached) { reached = next.id; stand(); }
      pins.point(next.id);
      hover(next);
    },
    onPick: (next) => {
      const own = next?.by === 'keyboard' ? null : pins.hit(...at, touching ? 14 : 4);
      if (own) pickPin(own); else pick(next);
    },
    onMove: (view) => {
      size();
      pins.move(view, { w: host.clientWidth, h: host.clientHeight, pad: covered });
      const next = view.width <= TOWNS ? 'close' : view.width < SMALL ? 'near' : 'far';
      if (level !== next) { level = next; if (ready) queueMicrotask(() => { if (!gone) stand(); }); }
    },
    onFallback: () => queueMicrotask(() => { if (!gone) { draw(); on.kind?.(map.kind); } }),
  });
  host.append(zoom, tip);
  const pins = pinsOver(host, areas, () => calm.matches, ([lon, lat]) => Math.max(0, map.world(lon, lat)[2]), () => narrow() ? 110 : 172);
  map.setAreas(areas, colours(grounds));

  /** The pointer, in pixels of the map. The kit tells what ground or route lies under it; the blocks and names are ours to ask. */
  let [at, touching, looking] = [[-99, -99] as [number, number], false, 0];
  for (const type of ['pointermove', 'pointerdown', 'pointerup'] as const) map.element.addEventListener(type, (event) => {
    const box = host.getBoundingClientRect();
    [at, touching] = [[event.clientX - box.left, event.clientY - box.top], event.pointerType === 'touch'];
    if (type === 'pointermove' && event.buttons) aim = bound = null;
    if (!touching) looking ||= requestAnimationFrame(() => { looking = 0; if (!gone) look(); });
  }, { capture: true, signal: stop.signal });
  map.element.addEventListener('wheel', () => { aim = bound = null; }, { capture: true, passive: true, signal: stop.signal });
  // The kit's own + and − keys close in on the middle of the window. After a place is chosen they work like the buttons.
  host.addEventListener('keydown', (event) => {
    if (event.target !== map.element || !aim || event.altKey || event.ctrlKey || event.metaKey || !/^[-_+=]$/.test(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    zoomBy(/[+=]/.test(event.key) ? 0.75 : 1 / 0.75);
  }, { capture: true, signal: stop.signal });
  map.element.addEventListener('pointerleave', () => { at = [-99, -99]; look(); }, { signal: stop.signal });
  function look() {
    const own = pins.hit(...at, 4);
    pins.point(own ?? (hit?.type === 'place' ? hit.id : null));
    map.element.toggleAttribute('data-own', own !== null);
    if (own) say(briefPin(own), ...at); else hover(hit);
  }

  // ---- Choosing ----
  /** An area that is a place of the map opens that place. */
  const placeOfArea = (id: string) => here.has(id) ? id : null;
  function areaSubject(hit: Hit): Subject & { type: 'area' } | null {
    const properties = hit.held ?? hit.claim ?? hit.bare;
    if (!properties) return null;
    const held = markOf(hit.held ?? hit.bare, 'held', grounds), claim = markOf(hit.claim, 'claim', grounds);
    const mark = held ?? claim;
    return mark ? { type: 'area', area: mark.area, name: mark.name, ...(held && { held }), ...(claim && { claim }) } : null;
  }
  const eventsAt = (place: string) => eventGroups().get(place) ?? [];
  function pickPin(id: string) { if (id.startsWith('event-')) { const place = id.slice(6); on.about?.({ type: 'events', place, marks: eventsAt(place) }); } else on.open(id); }
  function pick(next: Hit | null) {
    if (!next) return;
    if (next.type === 'place') return pickPin(next.id);
    if (next.type === 'ribbon') { 
      const line = lines.find(({ id }) => id === next.id);
      if (!line) return;
      map.select(line.stem ? `goods-${line.mark.id}-0` : line.id);
      return on.about?.(line.trade === 'goods' ? { type: 'goods', mark: line.mark as RouteMark } : { type: 'people', mark: line.mark as CrossingMark });
    }
    map.select(null);
    const area = areaSubject(next);
    if (!area) return;
    // Ground that belongs to one of our places opens that place. Ground only claimed never does: a claim does not make it theirs.
    const place = area.held && placeOfArea(area.area);
    if (place) on.open(place); else on.about?.(area);
  }
  function briefPin(id: string): [string, string] {
    if (!id.startsWith('event-')) return [nameOf(id), livedOf(people.get(id)) || 'Not in this atlas yet.'];
    const marks = eventsAt(id.slice(6));
    return [marks.map(({ year, title }) => `${year}. ${title}`).slice(0, 4).join('\n'), marks.length > 4 ? `and ${marks.length - 4} more` : ''];
  }
  function hover(hit: Hit | null) {
    if (!hit || hit.by === 'touch') { tip.dataset.shown = 'false'; return; }
    if (hit.type === 'place') return say(briefPin(hit.id), hit.x, hit.y);
    const line = hit.type === 'ribbon' && lines.find(({ id }) => id === hit.id);
    if (line) return say([line.name, line.detail ?? ''], hit.x, hit.y);
    // Without the land layer, bare ground says nothing until it is chosen.
    const area = layers.has('land') && areaSubject(hit), mark = area && (area.held ?? area.claim);
    if (mark) say([mark.name, `${upper(mark.label.slice(mark.name.length + 2))}.`], hit.x, hit.y); else tip.dataset.shown = 'false';
  }
  function say([head, text]: [string, string], px: number, py: number) {
    tip.replaceChildren(el('b', {}, head), ...(text ? [text] : []));
    tip.dataset.shown = 'true';
    const [w, h] = [host.clientWidth - covers.right, host.clientHeight - covers.bottom];
    const [x, y] = [Math.min(px + 16, w - tip.offsetWidth - 12), py + 20 + tip.offsetHeight > h ? py - tip.offsetHeight - 14 : py + 20];
    tip.style.transform = `translate(${Math.max(8, Math.round(x))}px, ${Math.round(y)}px)`;
  }

  // ---- What stands on it ----
  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  const named = (place: PlaceRow) => SHORT[place.id] ?? place.name;
  const shoresOf = (id: string) => { const area = outlines.get(GROUND[id] ?? id); return SHORES[id] ?? (area ? endsOf(area) : undefined); };
  const bare = (words: string) => words.replace(/^the /, '');
  /** Who held the ground, as it stands under a name. Where nobody lived, the land layer's own words, which name the people taken from there. */
  const holderOf = (mark: LandMark) => mark.holder ? bare(mark.holderName) : mark.holderName === 'nobody' ? mark.label.slice(mark.name.length + 2) : 'holder not known';
  /** On a phone, for the last years: the full names of these governments are wider than the name of the place, and would have to go. */
  const SHORT_HOLDER: Record<string, string> = { 'Dessalines’s government in Haiti': 'Haiti', 'Toussaint Louverture’s government': 'Toussaint Louverture' };
  const holderLine = (words: string | undefined) => words ? el('span', { class: 'tbl-holder', 'data-long': words.length > 28 }, words) : null;
  /** The marks whose holders the name of a place tells. Of a place in parts, only the parts that had a holder, if any had. */
  const allHeld = ({ id, kind }: PlaceRow) => layers.has('land') && kind !== 'nation' && kind !== 'town' && !GROUPS.has(id) ? underName(id, GROUND[id] ?? id, (area) => grounds.get(area)?.held) : [];
  const heldAt = (place: PlaceRow) => allHeld(place)[0];
  const ofNation = (mark: LandMark | undefined) => mark?.holderKind === 'nation' || mark?.holderKind === 'maroon';
  /** The nations that hold an island on the map this year. The island's name says so, and stands instead of the nation's own. */
  let told = new Set<string>();

  function placeItem(place: PlaceRow, spot: LonLat): Item | null {
    const { id, kind } = place, mark = people.get(id), year = scene!.year, showing = layers.has('people');
    const nation = kind === 'nation', town = kind === 'town', group = GROUPS.has(id);
    const list = pieces(mark), plate = showing && list.length ? plateOf(mark) : undefined;
    // A name for several places at once is on the map only with the people that a record counts there together.
    if (group && !plate) return null;
    const rank = ORDER.indexOf(id), near = level !== 'far', wanted = id === chosen || id === reached;
    if (town && level !== 'close' && !wanted) return null;
    if (rank < 0 && !nation && !plate && !near && !wanted) return null;
    // Counted only with a group whose block is on the map: from afar, that block and its name stand for the island too.
    if (!near && !wanted && showing && mark?.with && GROUPS.has(mark.with)) return null;
    const when = yearOf(list), aside = showing && !list.length ? asides(mark)[0] : undefined;
    const partner = mark?.with;
    // A cross stands for a block that found no room: the reader has to come closer for it. A peg stands for a place that is counted with
    // another, for one whose record counts something else than people, or for any place while the people are laid aside.
    const dot = el('span', { class: nation ? 'tbl-ring' : plate ? 'tbl-cross' : !showing || partner || aside || mark?.state === 'not_built' ? 'tbl-peg' : 'tbl-none' });
    const held = heldAt(place), native = ofNation(held);
    const holder = [...new Set(allHeld(place).map(holderOf).map((words) => (narrow() && SHORT_HOLDER[words]) || words))].join(', ') || undefined;
    const name = el('div', { class: 'tbl-name', 'data-own': nation }, el('b', {}, named(place)),
      showing && when && when !== year ? el('span', { class: 'tbl-when' }, ` ${when}`) : null,
      aside ? el('span', { class: 'tbl-when tbl-families' }, near ? ` ${groupOf(aside)}, ${aside.year}` : ` ${aside.year}`) : null,
      showing && partner && !nation && !town && near ? el('span', { class: 'tbl-when tbl-inside' }, `counted with ${bare(byId.get(partner)?.name ?? partner)}`) : null,
      holderLine(holder));
    const sure = year <= (SURE_UNTIL[id] ?? 0), tail = !!holder;
    const small = !sure && (rank < 0 || (narrow() && (rank > 26 || spot[1] < 9)));
    // On a narrow screen, and for a group of islands, the great blocks look for their room before any other. Great is where many people were
    // counted, even if the block can draw only some of them, as in Santo Domingo in 1788.
    const great = Math.max(list.reduce((sum, { low }) => sum + low, 0), showing ? mark?.total?.low ?? 0 : 0) > MANY && (narrow() || rank < 0);
    // A people that had to leave has no shore of its own at its new home, and stands on the ground of others there.
    const [away, home] = [spot[0] !== place.lon || spot[1] !== place.lat, GROUND[id]];
    return {
      id, at: spot, shores: away ? undefined : shoresOf(id), dot, spare: !nation && !!plate, plate, name: nation && !plate && !wanted && told.has(id) ? undefined : name,
      rank: 10 + (great ? rank < 0 ? 2 : rank / 20 : rank < 0 ? town ? 75 : 60 : native && !plate ? Math.min(rank, 9) : rank), side: SIDE[id], ground: away ? undefined : home,
      island: outlines.has(id) && !nation && spot[1] > 9, partner, beside: BESIDE[id], sure, tail, must: sure || MUST.has(id) || (!plate && ((rank >= 0 && rank < 8) || native)), town, within: town ? TOWNS : small && !(plate && !narrow()) ? 14.5 : undefined,
    };
  }

  /** Points of a line where it crosses these latitudes, for what is written on it. */
  function along(path: LonLat[], lats: number[]): LonLat[] {
    return lats.flatMap((lat) => {
      const i = path.findIndex(([, y], k) => k > 0 && (y >= lat) !== (path[k - 1]![1] >= lat));
      if (i < 1) return [];
      const [[x0, y0], [x1, y1]] = [path[i - 1]!, path[i]!];
      return [[x0 + (x1 - x0) * (lat - y0) / (y1 - y0 || 1), lat] as LonLat];
    });
  }
  const yearsOf = ([from, to]: readonly [number, number]) => from === to ? `${from}` : `${from}\u2013${to}`;
  function signItems(): Item[] {
    const items: Item[] = [];
    const first = lines.filter(({ id }) => id.endsWith('-0'));
    if (!narrow() && level === 'far') {
      const goods = first.filter((line) => line.trade === 'goods' && (line.mark as RouteMark).width !== 'unknown').sort((a, b) => wide(b) - wide(a)).slice(0, 2);
      const most = first.filter((line) => line.trade === 'people' && (line.mark as CrossingMark).leg === 'ocean').sort((a, b) => ((b.mark as CrossingMark).perYear ?? 0) - ((a.mark as CrossingMark).perYear ?? 0)).slice(0, 1);
      for (const line of [...goods, ...most]) {
        const { from, to } = line.mark, spots = SIGN_AT[`${from}>${to}`] ?? along(line.path, [25.2, 24, 22.8, 20, 17.5, 15.4]).map(([x, y]): LonLat => [x + 2.2, y]);
        if (!spots.length) continue;
        const text = line.trade === 'goods' ? [`${upper((line.mark as RouteMark).good.replaceAll('_', ' and '))} to ${boughtBy(line.mark as RouteMark) ?? nameOf(to)}`, `${tonnesOf(line.mark as RouteMark)}${from === 'saint_domingue' ? '' : ` from ${/ (Indies|Islands|Caribbean)$/.test(nameOf(from)) ? 'the ' : ''}${nameOf(from)}`}, ${yearsOf(line.mark.years)}`]
          : ['People brought from Africa', `to ${(line.mark as CrossingMark).places.map(nameOf).join(', ')}, about ${number(Math.round((line.mark as CrossingMark).perYear ?? 0))} a year${line.mark.model ? ` by ${line.mark.model}\u2019${line.mark.model.endsWith('s') ? '' : 's'} model` : ''}`];
        items.push({ id: `sign-${line.id}`, at: spots[0]!, spots, rank: 4, mute: true, must: true, name: el('div', { class: 'tbl-sign', 'data-trade': line.trade, 'data-slim': from === 'jamaica' }, el('b', {}, text[0]!), text[1]!) });
      }
    }
    // Lines that are not from the year of the map carry their own, let into the line like the height in a contour. Those of all the British or all the
    // French islands set out from the open sea, beside islands that were Spanish: they carry the name of their islands, the widest first.
    const group = ({ trade, mark }: Line) => trade === 'goods' && WHOLE.has(mark.from);
    for (const line of first.filter((line) => line.away || group(line)).sort((a, b) => +group(b) - +group(a) || (group(a) ? wide(b) - wide(a) : 0)).slice(0, 14)) {
      const whole = group(line), spots = along(line.path, whole ? [21.6, 22.6, 20.6, 23.6, 24.6, 19.8] : [23.4, 22.2, 24.6, 21, 19.6, 17.8, 16, 14.2, 11.5]);
      const text = [whole && nameOf(line.mark.from), line.away && yearsOf(line.mark.years)].filter(Boolean).join(' ');
      if (spots.length) items.push({ id: `year-${line.id}`, at: spots[0]!, spots, rank: whole ? line.away ? 5 : 4 : 80, mute: true, must: whole && !line.away, over: whole, name: el('span', { class: 'tbl-lineyear' }, text) });
    }
    return items;
  }
  const wide = ({ mark }: Line) => { const { width } = mark as RouteMark; return width === 'unknown' ? 0 : width[0]; };

  /** Events by the first of their places that is on the map, newest first. */
  let grouped: Map<string, EventMark[]> | null = null;
  function eventGroups(): Map<string, EventMark[]> {
    if (grouped) return grouped;
    grouped = new Map();
    for (const mark of layers.has('events') ? scene?.events ?? [] : []) {
      const place = mark.places.find((id) => here.has(id));
      if (place) grouped.set(place, [...(grouped.get(place) ?? []), mark]);
    }
    return grouped;
  }
  function eventItems(): Item[] {
    return [...eventGroups()].map(([place, marks], i) => {
      const [newest] = marks, spot = here.get(place)!;
      const plate = el('div', { class: 'tbl-event', style: `--ago:${newest!.ago}` }, String(newest!.year), marks.length > 1 ? el('small', {}, ` +${marks.length - 1}`) : null);
      const shores = [...(shoresOf(place) ?? [])].map(([lon, lat, way]): [number, number, number] => [lon, lat, (way + 40) % 360]);
      return {
        id: `event-${place}`, at: spot, shores: shores.length ? shores : [[...spot, 330]], dot: el('span', { class: 'tbl-peg', 'data-event': '' }), spare: true, plate,
        name: narrow() ? undefined : el('div', { class: 'tbl-happened' }, newest!.title), rank: 20 + newest!.ago + i / 100, wary: true, late: narrow() && newest!.ago === 0,
      };
    });
  }
  const sea = (id: string, text: string, spots: LonLat[]): Item => ({ id, at: spots[0]!, spots, rank: 90, mute: true, name: el('span', { class: 'tbl-sea' }, text) });

  /** Set out everything that stands on the map as it is now. */
  function stand() {
    if (!scene) return;
    const items: Item[] = [sea('sea-c', 'Caribbean Sea', [[-69.6, 14.9], [-68.2, 14.2], [-71, 14.2], [-77.5, 14.4]])];
    if (!narrow()) items.push(sea('sea-a', 'Atlantic Ocean', [[-63.2, 26.4], [-66, 27], [-64.4, 25.2]]));
    told = new Set(places.flatMap((place) => { const held = here.has(place.id) ? heldAt(place) : undefined; return held?.holder && ofNation(held) ? [held.holder] : []; }));
    for (const place of places) { const spot = here.get(place.id), item = spot && placeItem(place, spot); if (item) items.push(item); }
    for (const { area, text, within, spots } of AREA_NAMES) {
      const held = grounds.get(area)?.held;
      items.push({ id: `name-${area}`, at: spots[0]!, spots, rank: 72, within, mute: true, name: el('div', { class: 'tbl-name' }, el('b', {}, text), layers.has('land') && held ? holderLine(holderOf(held)) : null) });
    }
    if (layers.has('trade')) items.push(...signItems());
    if (layers.has('events')) items.push(...eventItems());
    if (layers.has('land')) for (const { id, text, at } of HOMELANDS) if (grounds.has(id)) items.push({ id: `name-${id}`, at, spots: [at], rank: 40, mute: true, name: el('div', { class: 'tbl-name', 'data-own': true }, el('b', {}, text)) });
    pins.set(items);
    const drawn = layers.has('trade') ? lines : [];
    pins.routes(drawn.map(({ path, room, file }) => ({ path, half: room, file })), drawn.map(({ id, room, file }) => `${id} ${room} ${file ?? ''}`).join());
    if (ready) pins.follow(60); else pins.solve();
  }
  /** Every place and event is in the kit's list, for the keyboard and for screen readers. What is seen of it is drawn by `pins`. */
  const listed = new Map<string, string>();
  function list() {
    const next = new Map<string, { at: LonLat; name: string; detail: string }>();
    for (const place of places) { const at = here.get(place.id); if (at && !(GROUPS.has(place.id) && !pieces(people.get(place.id)).length)) next.set(place.id, { at, name: place.name, detail: livedOf(people.get(place.id)) }); }
    for (const [place, marks] of eventGroups()) next.set(`event-${place}`, { at: here.get(place)!, name: `${nameOf(place)}: ${marks.map(({ year, title }) => `${year}, ${title}`).join('; ')}`, detail: marks.length > 1 ? 'Events' : 'Event' });
    for (const id of [...listed.keys()]) if (!next.has(id)) { map.removePlace(id); listed.delete(id); }
    for (const [id, { at: [lon, lat], name, detail }] of next) {
      const key = [lon, lat, name, detail].join('|');
      if (listed.get(id) !== key) { map.setPlace({ id, lon, lat, name, detail }); listed.set(id, key); }
    }
  }

  // ---- The lines ----
  let lines: Line[] = [];
  const laid = new Map<string, string>();
  /** How far each trade is drawn, 0 to 1: first the people arrive, then the goods leave. */
  const drawn = { people: 0, goods: 0 };
  function draw() {
    if (!scene) return;
    lines = linesOf(scene, data, map.kind === 'flat', narrow()).lines;
    const now = new Set(lines.map(({ id }) => id));
    for (const id of [...laid.keys()]) if (!now.has(id)) { map.removeRibbon(id); laid.delete(id); }
    for (const line of lines) {
      const { id, name, detail, color, width, form, opacity } = line;
      const key = [name, detail, color, width, form, opacity].join('|');
      if (laid.get(id) !== key) { map.setRibbon({ ...line, progress: progressOf(line) }); laid.set(id, key); }
    }
  }
  function progressOf({ trade, from, until }: Line) {
    if (!layers.has('trade')) return 0;
    const t = drawn[trade];
    return t >= 1 ? 1 : t <= 0 ? 0 : from + (until - from) * t;
  }
  function advance() { for (const line of lines) map.setRibbon({ id: line.id, progress: progressOf(line) }); }

  /** The one moment of motion. People were brought first; the goods followed from their work. So the strokes come in from the east and
   *  are cut up to each port, and only then does the light leave. */
  function begin() {
    const finish = () => {
      if (!opening) return;
      opening = false;
      drawn.people = drawn.goods = 1;
      delete host.dataset.opening;
      advance();
    };
    if (calm.matches || !layers.has('trade') || chosen) return finish();
    const start = performance.now();
    const ease = (t: number) => 1 - (1 - Math.max(0, Math.min(1, t))) ** 2.2;
    const step = () => {
      if (gone || !opening) return;
      const t = (performance.now() - start) / 1000;
      [drawn.people, drawn.goods] = [ease((t - 0.3) / 3), ease((t - 3) / 2.6)];
      host.dataset.opening = t < 3 ? 'people' : 'goods';
      if (t > 5.6) return finish();
      advance();
      requestAnimationFrame(step);
    };
    for (const type of ['pointerdown', 'wheel', 'keydown', 'input'] as const) addEventListener(type, finish, { once: true, passive: true, signal: stop.signal });
    requestAnimationFrame(step);
  }

  // ---- A new scene ----
  let [flushing, was] = [0, null as { scene: Scene; layers: ReadonlySet<Layer>; narrow: boolean } | null];
  function flush() {
    flushing = 0;
    if (gone || !scene) return;
    const year = was?.scene.year !== scene.year, trade = was?.layers.has('trade') !== layers.has('trade');
    if (year) {
      people = new Map(scene.people.map((mark) => [mark.place, mark]));
      grounds = groundsOf(scene.land, data, scene.year);
      here = new Map(places.flatMap((place) => { const spot = isActive(place, scene!.year) && spotOf(place, scene!.year); return spot ? [[place.id, spot] as const] : []; }));
      map.paintAreas(colours(grounds));
    }
    grouped = null;
    if (was?.layers.has('land') !== layers.has('land')) map.setUniforms({ uLand: layers.has('land') ? 1 : 0 });
    if (was?.scene !== scene || was.narrow !== narrow()) draw();
    if (trade) advance();
    was = { scene, layers, narrow: narrow() };
    list();
    stand();
    // The card at the pointer tells of the year before.
    if (tip.dataset.shown === 'true') { if (hit?.by === 'keyboard') hover(hit); else look(); }
  }

  // ---- Moving about ----
  /** How far down the title and the closed key reach on a phone. The key gains a line in some years, for what is new on the map, and so may grow. */
  let eaves = 0, grown = false;
  /** Slide the map if the page or the sheet has just covered the place it is about, or leaves no room beside it for its block. True if it had to. */
  function uncover(id: string) {
    const spot = here.get(id);
    if (!spot) return false;
    const { x, y } = map.screen(...spot);
    const edge = 60, top = Math.max(covered.top, eaves);
    if (x > edge && x < host.clientWidth - covered.right - edge && y > top + 6 && y < host.clientHeight - covered.bottom - 6) return false;
    void map.flyTo({ lon: spot[0], lat: spot[1] }, { width: map.view.width });
    return true;
  }
  /** The picture that a widened page made the map leave, for when the page is narrow again. Forgotten as soon as the reader moves the map. */
  let earlier: { edges: Edges; view: View } | null = null;
  /** Closer or further, about the middle of the open window. If the reader has just chosen a place, it is kept well inside. */
  function zoomBy(by: number) {
    const going = bound && performance.now() < bound.until ? bound : null, view = { ...map.view, ...(going && { x: going.x, y: going.y, width: going.width }) };
    const sight = { w: host.clientWidth, h: host.clientHeight, pad: covered };
    const [left, right, top, bottom] = [covered.left, sight.w - covered.right, covered.top, sight.h - covered.bottom];
    const spot = aim ? here.get(aim) : undefined, at = spot && project(...spot);
    const was = at && new Eye(view, sight).toScreen(...at);
    view.width = Math.max(CLOSEST, view.width * by);
    if (at && was && was.x > left && was.x < right && was.y > top && was.y < bottom) {
      const eye = new Eye(view, sight), now = eye.toScreen(...at);
      const inner = (v: number, from: number, to: number) => Math.max(from + (to - from) * 0.3, Math.min(to - (to - from) * 0.3, v));
      const under = eye.toGround(inner(now.x, left, right), inner(now.y, top, bottom));
      if (under) { view.x += at[0] - under[0]; view.y += at[1] - under[1]; }
    }
    earlier = null;
    bound = { x: view.x, y: view.y, width: view.width, until: performance.now() + 500 };
    const to = unproject(view.x, view.y);
    if (to) void map.flyTo({ lon: to[0], lat: to[1] }, { width: view.width, seconds: 0.5 });
  }
  /** Tell the map how much of it the page now covers, and hold the picture still while doing so. `Whole view` then uses all the room. */
  function cover(next: Edges) {
    if ((['top', 'right', 'bottom', 'left'] as const).every((side) => next[side] === covered[side])) return;
    const [w, h, view, before] = [host.clientWidth, host.clientHeight, map.view, covered];
    covered = next;
    if (!ready) return map.setPadding(next);
    const under = map.lonLat((next.left + w - next.right) / 2, (next.top + h - next.bottom) / 2);
    const share = (w - next.left - next.right) / (w - before.left - before.right);
    map.setPadding(next);
    if (!under) return;
    // The model is seen aslant, so the width alone does not settle its scale: measure one map unit there, before and after.
    const [x, y] = map.world(under[0], under[1]);
    const unit = (width: number, pad: Edges, at: { x: number; y: number }) => { const eye = new Eye({ ...view, ...at, width }, { w, h, pad }), [a, b] = [eye.toScreen(x - 0.5, y, 0), eye.toScreen(x + 0.5, y, 0)]; return Math.hypot(b.x - a.x, b.y - a.y); };
    const was = unit(view.width, before, view);
    let width = view.width * share;
    for (let i = 0; i < 3; i += 1) width *= unit(width, next, { x, y }) / was;
    void map.flyTo({ lon: under[0], lat: under[1] }, { width, tilt: view.tilt, bearing: view.bearing, seconds: 0 });
    if (narrow() || !chosen) return;
    if (next.right > before.right) { if (uncover(chosen)) earlier = { edges: before, view: { ...view } }; return; }
    const back = earlier && aim === chosen && earlier.edges.right === next.right && unproject(earlier.view.x, earlier.view.y);
    if (back) void map.flyTo({ lon: back[0], lat: back[1] }, { width: earlier!.view.width });
    earlier = null;
  }
  /** The part of the window where blocks and names may stand. */
  function room() {
    const own = host.getBoundingClientRect();
    const boxes = [zoom, host.parentElement?.querySelector('.tbl-search')].flatMap((part) => part ? [part.getBoundingClientRect()] : []);
    pins.room({ left: covers.left, top: covers.top, right: host.clientWidth - covers.right, bottom: host.clientHeight - covers.bottom }, boxes.map((box): [number, number, number, number] => [box.left - own.left - 4, box.top - own.top - 4, box.right - own.left + 4, box.bottom - own.top + 4]));
  }

  // ---- Sizes ----
  /** The side of one square. It grows as the reader comes closer, everywhere alike. */
  let tile = 0;
  function size() {
    const scale = (host.clientWidth - covered.right) / map.view.width;
    const next = Math.round(Math.max(narrow() ? 2 : 2.5, Math.min(5.5, 0.03 * scale + (host.clientWidth < 520 ? 1.5 : 1.9))) * 2) / 2;
    if (next !== tile) { tile = next; host.style.setProperty('--tile', `${tile}px`); }
  }
  const watch = new ResizeObserver(() => { if (gone) return; room(); if (was && was.narrow !== narrow()) flush(); });
  watch.observe(host);

  map.ready.then(() => { if (!gone) { ready = true; on.kind?.(map.kind); room(); stand(); begin(); } }, () => {
    // Without a picture of the ground the kit shows its list of places in place of the map.
    host.querySelector('.map-list')!.prepend(el('div', { class: 'tbl-failed', role: 'alert' }, el('p', {}, 'The map could not be drawn. Its places are listed here.'),
      el('button', { type: 'button', class: 'tbl-button', onclick: () => on.again?.() }, 'Try again')));
  });
  void map.full.then(() => { if (!gone) pins.settle(); }, () => {});
  if (import.meta.env.MODE !== 'production') Object.assign(host, { atlasMap: { map, pins } });

  return {
    setScene(next, on) { scene = next; layers = on; flushing ||= requestAnimationFrame(flush); },
    select(id) {
      chosen = aim = id;
      earlier = null;
      map.select(id);
      stand();
      pins.choose(id);
      if (id) { if (flushing) { cancelAnimationFrame(flushing); flush(); } uncover(id); }
    },
    flyTo(id) {
      const spot = here.get(id);
      aim = id;
      if (spot) void map.flyTo({ lon: spot[0], lat: spot[1] }, { width: Math.min(map.view.width, narrow() ? 5 : 7.5) });
    },
    roof(pixels) { grown = pixels > eaves; eaves = pixels; map.roof(pixels); },
    setPadding(padding, now = padding) {
      covers = whole(now);
      host.style.setProperty('--roof', `${covers.top}px`);
      cover(whole(padding));
      room();
      // The key has grown over the place that is open.
      if (grown && ready && chosen && aim === chosen) uncover(chosen);
      grown = false;
    },
    get kind() { return map.kind; },
    dispose() {
      if (gone) return;
      gone = true;
      stop.abort();
      watch.disconnect();
      cancelAnimationFrame(looking);
      cancelAnimationFrame(flushing);
      pins.dispose();
      map.dispose();
      for (const part of [skip, zoom, tip]) part.remove();
      delete host.dataset.opening;
    },
  };
}
