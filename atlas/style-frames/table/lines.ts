import { type Crossing, type Data1788, averageText, wholePath } from '../kit/data.ts';
import type { RibbonSpec } from '../kit/map.ts';
import { listed, number } from './dom.ts';

/**
 * The two trades are made of different stuff, so that nobody can take one for the other.
 * Sugar is light: a skein of threads that springs from its port, one thread for each 5,000 tonnes, to the nearest thread.
 * The people brought from Africa are cuts in the table: a file of single strokes that ends at the port, one for each hundred people
 * landed in an average year, in tens. A file is as long as its number, and its strokes can be counted.
 */
export const THREAD = 5000;
/** Pixels from thread to thread, and of glow beside the outer ones. */
export const PITCH = 2;
const HALO = 5;

const hex = (...bytes: number[]) => `#${bytes.map((b) => Math.max(0, Math.min(255, Math.round(b))).toString(16).padStart(2, '0')).join('')}`;

/** The kit hands a ribbon's shader its colour, so the colour carries what it must draw. Blue 255 is sugar: red tells how it was recorded,
 *  green how many threads. Blue 0 is people: red and green are the yearly average. */
export const ribbonGlsl = /* glsl */ `
vec4 sugar(Ribbon r) {
  float n = max(1., floor(uColor.g * 255. + .5));
  float open = mix(.07, 1., smoothstep(0., 1., r.along / (30. + r.half_ * 5.)));   // the skein opens out from its port
  float inner = (r.half_ - ${HALO.toFixed(1)}) * open, x = r.across * r.half_;
  float gap = 2. * inner / n;
  float i = clamp(floor((x + inner) / gap), 0., n - 1.);
  float d = abs(x + inner - (i + .5) * gap);
  float core = clamp((.5 - d) * uDense + .5, 0., 1.);
  if (uColor.r > .75) core *= clamp((1.1 - abs(fract(r.along / 6.) - .5) * 6.) * uDense + .5, 0., 1.);            // no weight known: beads
  else if (uColor.r > .25) core = clamp((1. - abs(fract((r.along + x * 1.2) / 6.) - .5) * 6.) * uDense + .5, 0., 1.) * step(abs(x), max(inner, 2.4)); // estimated: hatched
  float glow = .22 * exp(-max(abs(x) - inner, 0.) / 1.5);
  float glint = pow(.5 + .5 * sin((r.along - r.time * r.moving) * .021 + i * 2.4), 12.);
  float source = exp(-r.along / 60.);
  vec3 tone = mix(vec3(.80, .875, .90), vec3(1.), clamp(glint + source, 0., 1.));
  float alpha = max(core * min(1., mix(.80, 1., glint + source)), glow);
  return vec4(tone, alpha * uColor.a * smoothstep(0., 40., r.rest));
}
vec4 people(Ribbon r) {
  float each = floor(uColor.r * 255. + .5) * 256. + floor(uColor.g * 255. + .5);
  float count = each < .5 ? 0. : max(1., floor(each / 100. + .5)), tall = each < 50. ? .45 : 1.;
  float pitch = r.half_ * .8, ten = pitch * 11., from = r.rest - 7.;
  float tens = floor(from / ten), left = from - tens * ten, k = floor(left / pitch);
  bool inFile = from >= 0. && k < 10. && tens * 10. + k < count;
  float dx = left - (k + .5) * pitch;
  float body = step(abs(r.across), tall);
  float cut = inFile ? clamp((.72 - abs(dx)) * uDense + .5, 0., 1.) * body : 0.;
  float shade = inFile ? clamp((.8 - abs(dx - 1.3)) * uDense + .5, 0., 1.) * body : 0.;
  float behind = tens * 10. + min(k, 9.) >= count || from < 0. ? 1. : 0.;
  float way = behind * step(8., r.rest) * clamp((.45 - abs(r.across * r.half_)) * uDense + .5, 0., 1.) * step(fract(r.rest / 7.), .42) * .55;
  float alpha = max(max(cut, way), shade * .75);
  return vec4(mix(vec3(.07, .03, .05), vec3(.961, .533, .447), max(cut, way) / max(alpha, 1e-3)), alpha * uColor.a);
}
vec4 ribbon(vec4 color, Ribbon r) { return uColor.b > .5 ? sugar(r) : people(r); }`;

/** Threads on the map for a weight: the nearest number, and never none. */
export const threadsOf = (tonnes: number): number => Math.max(1, Math.round(tonnes / THREAD));

/** Sea paths are drawn by hand, and where two sugar routes share a lane one would lie on the other and its threads could not be counted.
 *  These are set apart by a part of a degree, from the latitude where they join. */
const APART: Record<string, { by: number; from: number }> = { 'dominica-atlantic': { by: 0.34, from: 16.6 }, 'cuba-spain': { by: 0.42, from: 23.9 }, 'jamaica-britain-florida': { by: -0.16, from: 24.2 }, 'montserrat_nevis-britain': { by: 0.1, from: 18.5 }, 'st_kitts-britain': { by: -0.12, from: 19 },
  // This one only passes Barbados. A little further out, it leaves that island room for its own block.
  'essequibo_demerara-netherlands': { by: 1.3, from: 8 } };
function pathOf(crossing: Crossing): [number, number][] {
  const lane = APART[crossing.id];
  const path = wholePath(crossing);
  return lane ? path.map(([lon, lat]) => [lon + lane.by * Math.max(0, Math.min(1, (lat - lane.from) / 1.2)), lat]) : path;
}

export interface Line extends RibbonSpec { trade: 'sugar' | 'people'; flow: string; away: boolean; /** Where the opening starts to draw it, 0 to 1. */ from: number; until: number; /** Half of what is really seen of its width, in pixels, and how much of a file, back from its port, is strokes. */ room: number; file?: number }

/** Every route on the map. Sugar that was only sold on, through St Eustatius, is left out: most of it was first shipped from French islands
 *  whose own sugar it is, and light drawn twice would count it twice. Its page says so. */
export function linesOf(data: Data1788, flat: boolean, narrow: boolean): Line[] {
  const crossing = new Map(data.crossings.map((c) => [c.id, c]));
  const name = new Map(data.places.map((p) => [p.id, p.name]));
  const long = (path: [number, number][]) => path.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - path[i]![0], y - path[i]![1]), 0);
  /** What share of the whole way lies on the near sheet, which is what the opening view shows. */
  const near = (c: Crossing) => c.open.length ? Math.min(1, long(c.path) * 1.15 / long(wholePath(c))) : 0.55;
  const lines: Line[] = [];
  // Some numbers in the table cover several places and are not divided among them. Their strokes are cut once, on the first of their ways;
  // the other ways are drawn without any, and the page says so.
  for (const id of new Set(data.captives.flows.flatMap((flow) => flow.crossings))) {
    const c = crossing.get(id)!;
    const flows = data.captives.flows.filter((flow) => flow.crossings.includes(id));
    const each = flows.filter((flow) => flow.crossings[0] === id).reduce((sum, flow) => sum + flow.averagePerYear, 0);
    lines.push({
      id: `people-${id}`, flow: id, trade: 'people', away: false, from: 1 - near(c), until: 1,
      name: `People brought from Africa to ${listed(flows.map(({ to }) => to))}`,
      detail: flows.map((f) => `${averageText(f.averagePerYear)} people landed a year on average, 1776 to 1800, by SlaveVoyages’ model`).join('; '),
      path: pathOf(c), cap: 'flat', room: 5, file: Math.max(1, Math.round(each / 100)) * (narrow ? 3.2 : 4) * 1.1 + 10,
      ...(flat ? { color: '#f58872', width: Math.max(2, each / 1200), form: 'dashed' as const } : { color: hex(each >> 8, each & 255, 0), width: narrow ? 8 : 10 }),
    });
  }
  for (const flow of data.goods) {
    if (flow.leg === 'resale') continue;
    const ways = flow.crossings.length;
    const threads = flow.tonnes ? threadsOf(flow.tonnes[0] / ways) : 1;
    const from = listed(flow.from.map((id) => name.get(id)!));
    for (const id of flow.crossings) {
      const c = crossing.get(id)!;
      const kind = !flow.tonnes ? 255 : flow.kind === 'estimated' ? 128 : 0;
      lines.push({
        id: `sugar-${id}`, flow: flow.id, trade: 'sugar', away: flow.year !== data.year, from: 0, until: near(c),
        name: `Sugar from ${from}${flow.to.stated ? ` to ${flow.to.name}` : ''}`,
        detail: `${number(flow.value)} ${flow.unit}${flow.tonnes ? `, or ${number(flow.tonnes[0])} tonnes` : ''}, ${flow.kind} in ${flow.year}${ways > 1 ? ', by two routes' : ''}`,
        path: pathOf(c), cap: 'flat', room: (flat && kind === 128 ? 8 : threads * PITCH) / 2 + 2, opacity: flow.year === data.year ? 1 : 0.66,
        // On the flat map an estimate has to be this wide, or its hatching would not show. The key says so.
        ...(flat ? { color: '#e6eef0', width: kind === 128 ? Math.max(8, threads * PITCH) : threads * PITCH, form: kind === 128 ? 'hatched' as const : flow.tonnes ? 'solid' as const : 'dashed' as const, cap: 'flat' as const }
          : { color: hex(kind, threads, 255), width: threads * PITCH + HALO * 2 }),
      });
    }
  }
  return lines;
}
