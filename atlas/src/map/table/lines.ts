import type { AtlasData } from '../../data/load.ts';
import type { RibbonSpec } from '../kit/map.ts';
import type { Crossing } from '../layers/crossings.ts';
import { titleOf } from '../layers/trade.ts';
import type { CrossingMark, RouteMark, Scene } from '../marks.ts';
import { listed, number } from './dom.ts';
import { shipment, waysOf } from './ways.ts';

/**
 * The two trades are made of different stuff, so that nobody can take one for the other.
 * Goods are light: a skein of threads that springs from its port, one thread for each 5,000 tonnes a year, to the nearest thread.
 * The people brought from Africa are cuts in the table: a file of single strokes that ends at the port, one for each hundred people
 * landed in an average year, in tens. A file is as long as its number, and its strokes can be counted.
 */
export const THREAD = 5000;
/** Pixels from thread to thread, and of glow beside the outer ones. */
export const PITCH = 2;
const HALO = 5;
/** A thin way from one island of several is a hair, one pixel wide whatever was shipped, and paler than any thread. */
const STEM = 0.5;

const hex = (...bytes: number[]) => `#${bytes.map((b) => Math.max(0, Math.min(255, Math.round(b))).toString(16).padStart(2, '0')).join('')}`;

/** The kit hands a ribbon's shader its colour, so the colour carries what it must draw. Blue 255 is sugar: red tells how it was recorded,
 *  green how many threads. Blue 0 is people from Africa, and blue 100 Native people: red and green are the yearly average. */
export const ribbonGlsl = /* glsl */ `
vec4 sugar(Ribbon r) {
  float n = max(1., floor(uColor.g * 255. + .5));
  float open = mix(.07, 1., smoothstep(0., 1., r.along / (30. + r.half_ * 5.)));   // the skein opens out from its port
  float inner = (r.half_ - ${HALO.toFixed(1)}) * open, x = r.across * r.half_;
  float gap = 2. * inner / n;
  float i = clamp(floor((x + inner) / gap), 0., n - 1.);
  float d = abs(x + inner - (i + .5) * gap);
  float core = clamp((.5 - d) * uDense + .5, 0., 1.);
  float how = floor(uColor.r * 255. + .5);
  if (how > 240.) core *= clamp((1.1 - abs(fract(r.along / 6.) - .5) * 6.) * uDense + .5, 0., 1.);            // no weight known: beads
  else if (how > 170.) core *= clamp((5. - abs(fract(r.along / 16.) - .5) * 16.) * uDense + .5, 0., 1.);       // modelled: dashed
  else if (how > 100.) core = clamp((1. - abs(fract((r.along + x * 1.2) / 6.) - .5) * 6.) * uDense + .5, 0., 1.) * step(abs(x), max(inner, 2.4)); // estimated: hatched
  else if (how > 50.) core *= step(.5, step(i, .5) + step(n - 1.5, i));                                         // sold on: only the two outer threads
  if (how > 30. && how < 50.) return vec4(.80, .875, .90, clamp((.5 - abs(x)) * uDense + .5, 0., 1.) * uColor.a);   // from one island of several: a hair, no thread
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
  vec3 who = uColor.b > .2 ? vec3(.247, .804, .706) : vec3(.961, .533, .447);   // Native people who were taken have their own colour
  return vec4(mix(vec3(.07, .03, .05), who, max(cut, way) / max(alpha, 1e-3)), alpha * uColor.a);
}
vec4 ribbon(vec4 color, Ribbon r) { return uColor.b > .5 ? sugar(r) : people(r); }`;

/** Threads on the map for a weight: the nearest number, and never none. */
export const threadsOf = (tonnes: number): number => Math.max(1, Math.round(tonnes / THREAD));

/** What the shader is told of a line: 0 counted, 80 sold on, 128 estimated, 200 modelled, 255 no weight known. */
const HOW = { counted: 0, stem: 40, resale: 80, estimated: 128, modelled: 200, unknown: 255 };

export interface Line extends RibbonSpec {
  trade: 'goods' | 'people'; mark: RouteMark | CrossingMark; away: boolean;
  /** Where the opening starts to draw it, 0 to 1. */
  from: number; until: number;
  /** Half of what is really seen of its width, in pixels, and how much of a file, back from its port, is strokes. */
  room: number; file?: number;
  /** The island whose thin way to the line of its group this is. */
  stem?: string;
}

/** Every line on the map this year. One that has no way we could draw, because its source names no island, is in `unplaced`. */
export function linesOf(scene: Scene, data: AtlasData, flat: boolean, narrow: boolean): { lines: Line[]; unplaced: CrossingMark[] } {
  const lines: Line[] = [], unplaced: CrossingMark[] = [];
  const name = new Map(data.places.map((p) => [p.id, p.name]));
  for (const mark of scene.crossings as (CrossingMark & Partial<Crossing>)[]) {
    // The parts of Africa are told on the page. On the map one file of strokes ends at each port.
    if (mark.leg === 'ocean' && mark.from !== 'africa') continue;
    const ways = waysOf(mark.leg === 'ocean' ? 'africa' : mark.from, mark.leg === 'ocean' ? mark.places : [mark.to], data);
    if (!ways.length) { if (mark.perYear || mark.landed) unplaced.push(mark); continue; }
    // A number for several places is not divided among them. Its strokes are cut once, on the first of its ways.
    ways.forEach((path, i) => {
      const each = i ? 0 : Math.round(mark.perYear ?? 0), faint = mark.when === 'near', native = mark.who === 'native_captives';
      lines.push({
        id: `people-${mark.id}-${i}`, trade: 'people', mark, away: faint, from: mark.leg === 'ocean' ? 0.45 : 0, until: 1,
        name: mark.leg === 'ocean' ? `People brought from Africa to ${listed(mark.places.map((id) => name.get(id) ?? id))}` : `${native ? 'Native people taken captive,' : 'People sold on'} from ${name.get(mark.from) ?? mark.from} to ${name.get(mark.to) ?? mark.to}`,
        detail: mark.label, path, cap: 'flat', room: 5, file: Math.max(1, Math.round(each / 100)) * (narrow ? 3.2 : 4) * 1.1 + 10, opacity: faint ? 0.62 : 1,
        ...(flat ? { color: native ? '#3fcdb4' : '#f58872', width: Math.max(2, each / 1200), form: 'dashed' as const } : { color: hex(each >> 8, each & 255, native ? 100 : 0), width: narrow ? 8 : 10 }),
      });
    });
  }
  for (const mark of scene.routes) {
    const { ways, stems } = shipment(mark, data);
    for (const { place, path } of stems) {
      // Several records of the same islands share their thin ways.
      const id = `stem-${mark.from}>${mark.to}-${place}`;
      if (lines.some((line) => line.id === id)) continue;
      lines.push({
        id, stem: place, silent: true, trade: 'goods', mark, away: mark.when === 'near', from: 0, until: 1, name: `${name.get(place) ?? place}, counted with others`, detail: mark.label,
        path, cap: 'flat', room: 1, file: 0, opacity: STEM, ...(flat ? { color: '#e6eef0', width: 1, form: 'solid' as const } : { color: hex(HOW.stem, 1, 255), width: PITCH + HALO * 2 }),
      });
    }
    ways.forEach((path, i) => {
      const known = mark.width !== 'unknown', threads = known ? Math.max(1, Math.round(mark.width[0] as number / ways.length / THREAD)) : 1;
      const sold = mark.leg !== 'first', faint = mark.when === 'near';
      const wide = Math.max(sold && known ? 3 : 1, threads) * PITCH, look = !known ? 'unknown' : mark.kind !== 'counted' ? mark.kind : sold ? 'resale' : 'counted';
      lines.push({
        id: `goods-${mark.id}-${i}`, trade: 'goods', mark, away: faint, from: 0, until: 0.55, name: titleOf(mark), detail: mark.label,
        path, cap: 'flat', room: (flat && look === 'estimated' ? 8 : wide) / 2 + 2, opacity: faint ? 0.66 : 1,
        // On the flat map an estimate has to be this wide, or its hatching would not show. The key says so.
        ...(flat ? { color: '#e6eef0', width: look === 'estimated' ? Math.max(8, wide) : wide, form: look === 'estimated' ? 'hatched' as const : look === 'counted' ? 'solid' as const : 'dashed' as const }
          : { color: hex(HOW[look], Math.max(threads, wide / PITCH), 255), width: wide + HALO * 2 }),
      });
    });
  }
  return { lines, unplaced };
}

/** `about 80,000 tonnes`, for a sign on the map. */
export const tonnesOf = ({ width }: RouteMark): string => width === 'unknown' ? '' : `about ${number(Math.round(width[0] / (width[0] < 2000 ? 100 : 1000)) * (width[0] < 2000 ? 100 : 1000))} tonnes`;
