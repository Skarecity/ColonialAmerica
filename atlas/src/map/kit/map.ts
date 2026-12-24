import { project, unproject } from '../../model/projection.ts';
import { type AreaData, type AreaPaint, type AreaProperties, type PaintArea, areaAt, gridAreas } from './areas.ts';
import { controls } from './controls.ts';
import { stageFlat } from './flat.ts';
import { Labels, type PlaceSpec } from './labels.ts';
import { placeList } from './list.ts';
import { WIDE } from './relief.ts';
import { type Strip, lay, place } from './ribbon.ts';
import { stage3d } from './stage3d.ts';
import type { Ribbon, RibbonStyle, Stage, StageOptions, Uniforms } from './stage.ts';
import { Eye, type Frame, type Limits, type LonLat, type Padding, type View, fit, keep } from './view.ts';
import './map.css';

export type { AreaData, AreaPaint, AreaProperties, PaintArea, LonLat, Padding, PlaceSpec, RibbonStyle, View };
export type { Flat, FlatGround, Form } from './stage.ts';

export interface RibbonSpec extends RibbonStyle {
  id: string; name: string; detail?: string;
  /** Longitude and latitude of points on the way, in the order of travel. The line curves smoothly through them. */
  path: LonLat[];
  /** Drawn and picked, but left out of the list for the keyboard, because another route there tells the same. */
  silent?: boolean;
}
/** What is under the pointer, tapped, or reached with the keyboard. x and y are pixels in the container. Over land, `held` and `claim`
 *  tell who held it and who claimed it; either may be missing. 'undrawn' is land that no area covers: this map does not show who held
 *  it, which is not the same as finding no record. From the keyboard, x and y are where the place, or the middle of what shows of the
 *  route, will be once the map has brought it into view. */
export interface Hit { type: 'place' | 'ribbon' | 'area' | 'undrawn'; id: string; held?: AreaProperties; claim?: AreaProperties; bare?: AreaProperties; x: number; y: number; by: 'mouse' | 'touch' | 'keyboard' }
/** Where to fly: a place or route by its id, places to hold in view, or a point. */
export type Target = string | { hold: LonLat[] } | { lon: number; lat: number };

export interface MapOptions extends Omit<StageOptions, 'redraw' | 'lost'> {
  /** What a screen reader calls the map. */
  label: string;
  /** How much of each edge the page's own panels cover, in pixels. The map centres itself in the rest. */
  padding?: Padding;
  /** Places the opening view must hold. The default runs from western Cuba to Barbados and the coast of Guiana. */
  open?: LonLat[]; tilt?: number; limits?: Partial<Limits>;
  /** 'auto' falls back to the flat map if WebGL is missing or fails. 'flat' never tries it. */
  renderer?: 'auto' | 'flat';
  onHover?: (hit: Hit | null) => void;
  onPick?: (hit: Hit | null) => void;
  onMove?: (view: View) => void;
  onFallback?: (reason: unknown) => void;
}

const OPENING: LonLat[] = [[-84.95, 21.86], [-82.4, 23.2], [-59.4, 13.1], [-57.1, 5.9], [-73, 23.5]];
const LIMITS: Limits = { width: [1.2, 40], tilt: [0, 55], bearing: [-30, 30], centre: [-36, 2, 10, 42] };
/** Seconds for the view to cover most of the way to where the hand has put it. */
const SETTLE = 0.09;
const KEYS = ['x', 'y', 'width', 'tilt', 'bearing'] as const;
/** What the keyboard reaches must lie this many pixels clear of the edges (less on a phone), and a route must show this many of its own. */
const [CLEAR, FAIR] = [40, 80];

export type AtlasMap = ReturnType<typeof createMap>;

export function createMap(container: HTMLElement, options: MapOptions) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const limits = { ...LIMITS, ...options.limits };
  const frame: Frame = { w: Math.max(1, container.clientWidth), h: Math.max(1, container.clientHeight), pad: { top: 0, right: 0, bottom: 0, left: 0, ...options.padding } };
  const element = Object.assign(document.createElement('div'), { className: 'map-stage', tabIndex: 0 });
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', `${options.label}. Arrow keys move the map, plus and minus zoom, 0 goes back to the start. Its places and routes are listed before it.`);
  const labels = new Labels(() => redraw());
  const list = placeList({ focus: (id) => { bring(id); point(keyed(id)); }, blur: () => point(null), pick: (id) => { bring(id); options.onPick?.(keyed(id)); } });
  container.classList.add('map-kit');
  container.dataset.state = 'loading';
  container.append(list.element);

  const ribbons = new Map<string, { spec: RibbonSpec; ribbon: Ribbon }>();
  let areas: Parameters<Stage['setAreas']>[0] | null = null;
  let recolour = (_paint: PaintArea) => {};
  let [pointed, chosen] = [null as Hit | null, null as string | null];
  let [touched, gone, stale, shown] = [false, false, true, false];
  /** Every route as it lies on the screen now. */
  const strips = new Map<string, Strip>();
  let [request, last, frames] = [0, 0, 0];
  let flight: { from: View; to: View; start: number; seconds: number; done: () => void } | null = null;

  // ---- What draws it ----
  let stage: Stage;
  let started = () => {};
  let failed = (_reason: unknown) => {};
  const ready = new Promise<void>((resolve, reject) => { [started, failed] = [resolve, reject]; });
  const drawing: StageOptions = { ...options, uniforms: { ...options.uniforms }, redraw: () => redraw(), lost: () => fallBack(new Error('the graphics card was lost')) };
  function start(make: (o: StageOptions) => Stage) {
    stage = make(drawing);
    shown = false;
    // Always right after the list: a canvas that takes over later must not cover what the page has laid on the map since.
    list.element.after(stage.canvas);
    if (!element.isConnected) stage.canvas.after(labels.element, element);
    stage.resize(frame.w, frame.h);
    if (areas) stage.setAreas(areas);
    for (const { ribbon } of ribbons.values()) stage.setRibbon(ribbon);
    const here = stage;
    // Whoever waits for `full` hears of it there. The map itself does without the finer ground.
    here.full.catch(() => {});
    here.ready.then(() => redraw(), (error) => {
      if (here.kind === '3d') fallBack(error); else { container.dataset.state = 'failed'; failed(error); }
    });
  }
  function fallBack(reason: unknown) {
    if (gone || stage?.kind === 'flat') return;
    stage?.dispose();
    options.onFallback?.(reason);
    start(stageFlat);
    if (goal) Object.assign(view, settle(goal));
  }

  // ---- Where it is looked at from ----
  const settle = (to: View) => { if (stage.kind === 'flat') to.tilt = to.bearing = 0; keep(to, frame, limits, WIDE); return to; };
  const opening = () => settle(fit(options.open ?? OPENING, frame, stage.kind === 'flat' ? 0 : options.tilt ?? 38));
  let goal: View | undefined;
  try { if (options.renderer === 'flat') start(stageFlat); else start(stage3d); } catch (error) { fallBack(error); }
  goal = opening();
  const view: View = { ...goal };
  const target = goal;
  /** The camera of the picture on the screen. */
  let now = new Eye(view, frame);

  /** Draw again, with everything in new places, or `again` in the same places. */
  function redraw() { stale = true; again(); }
  function again() { if (!request && !gone) request = requestAnimationFrame(tick); }
  function tick(time: number) {
    request = 0;
    const step = Math.min(0.1, (time - last) / 1000);
    last = time;
    const moving = flight ? soar(flight, Math.max(0, time - flight.start) / 1000) : approach(step);
    now = new Eye(view, frame);
    const fresh = stale;
    if (stale) {
      stale = false;
      strips.clear();
      // The order here is the order they are drawn in: what is picked or pointed at comes last, over the others in its lane.
      for (const { ribbon } of [...ribbons.values()].sort((a, b) => Number(a.ribbon.lit) - Number(b.ribbon.lit))) { const strip = place(ribbon, now, stage.heightAt); if (strip) strips.set(ribbon.id, strip); }
      labels.element.style.setProperty('--map-unit', `${now.scale.toFixed(2)}px`);
      labels.layout(now, stage.heightAt, active(), [...strips.values()].map(({ mid }) => mid), moving);
      options.onMove?.({ ...view });
    }
    try {
      if (stage.draw(now, time / 1000, fresh ? strips : null) && !shown) { shown = true; container.dataset.state = 'ready'; started(); }
    } catch (error) {
      if (stage.kind === 'flat') throw error;
      console.error(error); // for the designer; the reader gets the flat map
      fallBack(error);
      return;
    }
    frames += 1;
    if (moving) redraw();
    else if ([...ribbons.values()].some(({ ribbon }) => ribbon.drift && ribbon.progress !== 0)) again();
  }
  function approach(step: number): boolean {
    let moving = false;
    for (const key of KEYS) {
      const rest = target[key] - view[key];
      const there = calm.matches || Math.abs(rest) < (key === 'tilt' || key === 'bearing' ? 0.02 : target.width * 2e-4);
      view[key] = there ? target[key] : view[key] + rest * (1 - Math.exp(-step / SETTLE));
      moving ||= !there;
    }
    return moving;
  }
  function soar({ from, to, seconds }: NonNullable<typeof flight>, passed: number): boolean {
    const t = Math.min(1, passed / seconds);
    const eased = t * t * t * (t * (6 * t - 15) + 10);
    for (const key of KEYS) view[key] = from[key] + (to[key] - from[key]) * eased;
    view.width = from.width * (to.width / from.width) ** eased;
    // While the scale changes, move so that the ground slides past at an even pace.
    const share = Math.abs(to.width / from.width - 1) < 0.02 ? eased : (view.width - from.width) / (to.width - from.width);
    for (const key of ['x', 'y'] as const) view[key] = from[key] + (to[key] - from[key]) * share;
    if (t === 1) land();
    return t < 1;
  }
  /** Be there at once, so that `screen` answers for the new view even before it is drawn. */
  function jump(to: View) {
    Object.assign(view, to);
    now = new Eye(view, frame);
    redraw();
  }
  /** End a flight where it is. */
  function land() {
    if (!flight) return;
    const { done } = flight;
    flight = null;
    Object.assign(target, view);
    done();
  }
  function fly(to: View, seconds?: number): Promise<void> {
    land();
    Object.assign(target, settle(to));
    if (calm.matches || seconds === 0) { jump(target); return Promise.resolve(); }
    const far = Math.hypot(to.x - view.x, to.y - view.y) / Math.max(view.width, to.width) + Math.abs(Math.log(to.width / view.width));
    return new Promise((done) => { flight = { from: { ...view }, to: { ...target }, start: performance.now(), seconds: seconds ?? Math.min(2.4, 0.7 + far * 0.45), done }; redraw(); });
  }
  /** After the open part of the screen changes: the opening view again if nobody has moved the map, else the same centre. */
  function reframe() {
    land();
    jump(Object.assign(target, touched ? settle({ ...target }) : opening()));
  }
  function resize() {
    const [w, h] = [container.clientWidth, container.clientHeight];
    if (!w || !h || (w === frame.w && h === frame.h)) return;
    Object.assign(frame, { w, h });
    stage.resize(w, h);
    reframe();
  }

  // ---- What is where ----
  const seen = (at: [number, number], eye = now) => eye.toScreen(...at, Math.max(0, stage.heightAt(...at)));
  /** Where to look for a place or a route once the map has come to rest. For a route it is the middle of the longest stretch in the open
   *  part of the screen, or, if hardly any of it is there, the end nearest to the opening view: its port, not the middle of the ocean. */
  function spot(id: string): { at: [number, number]; x: number; y: number; inView: boolean } | null {
    const eye = new Eye(target, frame);
    const { w, h, pad } = frame;
    const clear = Math.min(CLEAR, (w - pad.left - pad.right) / 25);
    const look = (at: [number, number]) => { const { x, y } = seen(at, eye); return { at, x, y, inView: x > pad.left + clear && x < w - pad.right - clear && y > pad.top + clear && y < h - pad.bottom - clear }; };
    const pin = labels.pins.get(id);
    if (pin) return look(pin.point);
    const route = ribbons.get(id)?.ribbon;
    if (!route) return null;
    const { points, run, progress = 1 } = route;
    const drawn = points.filter((_, i) => i === 0 || run[i]! <= run.at(-1)! * progress).map(look);
    let [start, from, to] = [0, 0, 0];
    drawn.forEach(({ inView }, i) => { if (!inView) start = i + 1; else if (i - start > to - from) [from, to] = [start, i]; });
    if ((run[to]! - run[from]!) * eye.scale >= Math.min(FAIR, run[drawn.length - 1]! * eye.scale / 2)) return drawn[(from + to) >> 1]!;
    const { x, y } = opening();
    const [first, last] = [drawn[0]!, drawn.at(-1)!].map(({ at }) => Math.hypot(at[0] - x, at[1] - y)) as [number, number];
    return { ...(last < first ? drawn.at(-1)! : drawn[0]!), inView: false };
  }
  function keyed(id: string): Hit {
    const { x, y } = spot(id)!;
    return { type: ribbons.has(id) ? 'ribbon' : 'place', id, x, y, by: 'keyboard' };
  }
  /** Slide a place, or a route's port, into view, unless enough shows already: only as far as the middle half of the open screen, so
   *  that the reader keeps what they were looking at. */
  function bring(id: string) {
    const { at, x, y, inView } = spot(id)!;
    if (inView) return;
    const { w, h, pad } = frame;
    const inner = (v: number, from: number, to: number) => Math.max(from + (to - from) / 4, Math.min(to - (to - from) / 4, v));
    const under = new Eye(target, frame).toGround(inner(x, pad.left, w - pad.right), inner(y, pad.top, h - pad.bottom))!;
    touched = true;
    void fly({ ...target, x: target.x + at[0] - under[0], y: target.y + at[1] - under[1] });
  }
  function find(x: number, y: number, by: Hit['by']): Hit | null {
    const place = labels.hit(x, y, by === 'touch' ? 14 : 5);
    if (place) return { type: 'place', id: place, x, y, by };
    let [ribbon, least] = ['', by === 'touch' ? 14 : 6];
    for (const [id, { mid, half, head }] of strips) {
      const line = head ? [...mid, head.tip] : mid;
      for (let k = 1; k < line.length; k += 1) {
        const [a, b] = [line[k - 1]!, line[k]!];
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
        const away = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) - half[k - 1]!;
        if (away < least) [ribbon, least] = [id, away];
      }
    }
    if (ribbon) return { type: 'ribbon', id: ribbon, x, y, by };
    // Come down along the line of sight until it meets the ground, since a hill leans over the land behind it; then close in.
    const meets = (z: number) => { const at = now.toGround(x, y, z); return at !== null && stage.heightAt(...at) >= z; };
    let [low, step] = [1.2, 0.005];
    while (low > 0 && !meets(low)) low = Math.max(0, low - step);
    for (let k = 0; low > 0 && k < 3; k += 1) { step /= 2; if (meets(low + step)) low += step; }
    const ground = now.toGround(x, y, low);
    const grid = stage.areas();
    if (!grid || !ground || !stage.isLand(...ground)) return null;
    const of = (claimed: boolean) => { const { index } = areaAt(grid, ...ground, claimed), area = grid.list[index]!; return index && area.paint.alpha !== 0 ? area.properties : undefined; };
    const [held, claim] = [of(false), of(true)];
    // Ground that is on the map but has no colour this year: nobody is known to have held it, which the page then says.
    const bare = held || claim ? undefined : grid.list[areaAt(grid, ...ground, false).index]!.properties;
    return { type: held || claim || bare?.both ? 'area' : 'undrawn', id: (held ?? claim ?? bare)?.place ?? '', held, claim, x, y, by, ...(bare?.both && { bare }) };
  }

  // ---- Pointing and picking ----
  const active = () => new Set([pointed?.id ?? '', chosen ?? ''].filter((id) => id !== ''));
  function mark() {
    const on = active();
    for (const { ribbon } of ribbons.values()) if (ribbon.lit !== on.has(ribbon.id)) { ribbon.lit = on.has(ribbon.id); stage.setRibbon(ribbon); }
    stage.light(on);
    list.press(chosen);
    redraw();
  }
  function point(hit: Hit | null) {
    element.dataset.over = String(hit !== null);
    // Ground held and ground only claimed can belong to the same place, so the name alone does not tell whether something changed.
    if (hit && pointed ? (['type', 'id', 'held', 'claim', 'bare'] as const).every((key) => hit[key] === pointed![key]) : hit === pointed) return;
    pointed = hit;
    mark();
    options.onHover?.(hit);
  }
  const release = controls(element, {
    eye: () => new Eye(target, frame), goal: target, home: () => Object.assign(target, opening()),
    take: land, moved() { touched = true; settle(target); redraw(); },
    point: (x, y) => point(find(x, y, 'mouse')),
    tap(x, y, touch) { const hit = find(x, y, touch ? 'touch' : 'mouse'); if (touch) point(hit); options.onPick?.(hit); },
    leave: () => point(null),
  });
  const resizer = new ResizeObserver(resize);
  resizer.observe(container);
  const calmed = () => { for (const id of ribbons.keys()) map.setRibbon({ id }); };
  calm.addEventListener('change', calmed);

  const map = {
    /** Resolves when the map can first be seen; `full` when all its detail is in. */
    ready, full: ready.then(() => stage.full),
    /** The element that takes the pointer and the arrow keys, and the list behind the map. */
    element, list: list.element,
    get kind() { return stage.kind; },
    get view(): View { return { ...view }; },
    /** How many pictures have been drawn. A map at rest draws none. */
    get frames() { return frames; },

    /** Add a place, or replace the one with its id. */
    setPlace(spec: PlaceSpec) { labels.set(spec, project(spec.lon, spec.lat)); if (!spec.caption) list.set('Places', spec); redraw(); },
    removePlace(id: string) { labels.drop(id); list.drop(id); redraw(); },
    /** Add a route, or change any part of the one with this id. */
    setRibbon(change: Partial<RibbonSpec> & { id: string }) {
      const before = ribbons.get(change.id);
      const spec = { ...before?.spec, ...change } as RibbonSpec;
      const way = before && !change.path ? { points: before.ribbon.points, run: before.ribbon.run } : lay(spec.path);
      const ribbon: Ribbon = { ...spec, ...way, drift: calm.matches ? 0 : spec.drift ?? 0, lit: active().has(spec.id) };
      ribbons.set(spec.id, { spec, ribbon });
      stage.setRibbon(ribbon);
      if (!spec.silent && (!before || change.name || change.detail)) list.set('Routes', spec);
      redraw();
    },
    removeRibbon(id: string) { ribbons.delete(id); strips.delete(id); stage.dropRibbon(id); list.drop(id); redraw(); },
    /** Drape areas on the ground. The GLSL reads them as `g.held` and `g.claim`. */
    setAreas(data: AreaData, paint: PaintArea) { let colours = paint; areas = (ground) => gridAreas(data, colours, ground); recolour = (next) => { colours = next; }; stage.setAreas(areas); redraw(); },
    /** New colours for the same areas, as when the year changes. */
    paintAreas(paint: PaintArea) { recolour(paint); stage.paintAreas(paint); redraw(); },
    setUniforms(values: Uniforms) { Object.assign(drawing.uniforms!, values); stage.setUniforms(values); redraw(); },
    /** Mark a place, route or area as the one being read about, or none. */
    select(id: string | null) { chosen = id; mark(); },
    setPadding(padding: Padding) { Object.assign(frame.pad, padding); reframe(); },
    /** How much of the top lies under a panel for good. It counts from the next move on. */
    roof(pixels: number) { frame.roof = pixels; },

    /** Map units: x east, y north, z up. 1 is 100 km. */
    world(lon: number, lat: number): [number, number, number] { const at = project(lon, lat); return [...at, stage.heightAt(...at)]; },
    /** Pixels in the container. `scale` is pixels per map unit there. */
    screen(lon: number, lat: number) {
      const { x, y, scale, front } = seen(project(lon, lat));
      return { x, y, scale, inView: front && x >= 0 && y >= 0 && x <= frame.w && y <= frame.h };
    },
    lonLat(x: number, y: number): LonLat | null { const at = now.toGround(x, y); return at && unproject(...at); },
    find: (x: number, y: number) => find(x, y, 'mouse'),
    /** `width` is how many map units should cross the open part of the screen. Resolves on arrival, or when the reader takes over. */
    flyTo(to: Target, how: { width?: number; tilt?: number; bearing?: number; seconds?: number } = {}): Promise<void> {
      touched = true;
      const lean = { tilt: how.tilt ?? target.tilt, bearing: how.bearing ?? target.bearing };
      if (typeof to === 'object' && 'hold' in to) return fly({ ...fit(to.hold, frame, lean.tilt, lean.bearing), ...lean }, how.seconds);
      const at = typeof to === 'string' ? spot(to)?.at : project(to.lon, to.lat);
      return at ? fly({ x: at[0], y: at[1], width: how.width ?? Math.min(target.width, 6), ...lean }, how.seconds) : Promise.resolve();
    },
    /** Back to the opening view. */
    home: (seconds?: number) => fly(opening(), seconds).then(() => { touched = false; }),
    dispose() {
      gone = true;
      land();
      cancelAnimationFrame(request);
      release();
      resizer.disconnect();
      calm.removeEventListener('change', calmed);
      labels.dispose();
      stage.dispose();
      for (const part of [list.element, element]) part.remove();
      container.classList.remove('map-kit');
      delete container.dataset.state;
    },
  };
  return map;
}
