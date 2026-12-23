import type { Kind } from '../../src/model/types.ts';
import type { Figure, People, Place } from '../kit/data.ts';
import { el, svg } from './dom.ts';

/** People are drawn as squares of one size everywhere on the map, a thousand people to a square, laid in rows from the bottom up. */
export const UNIT = 1000;

/** `undivided`: people whom the record does not sort into the four groups. */
export type Part = 'enslaved' | 'undivided' | 'freeOfColour' | 'white' | 'native';
/** From the bottom of a block to its top. */
export const PARTS: Part[] = ['enslaved', 'undivided', 'freeOfColour', 'white', 'native'];
/** A gap in the block sets the enslaved apart from everyone else, and those whom the record does not divide apart from both. */
const TIER: Record<Part, number> = { enslaved: 0, undivided: 1, freeOfColour: 2, white: 2, native: 2 };
export interface Piece { part: Part; low: number; high: number; kind: Kind; year: number }

const piece = (part: Part, figure: Figure): Piece => ({ part, low: figure.value ?? figure.low!, high: figure.value ?? figure.high!, kind: figure.kind, year: figure.year });

/** The groups of a place, as its record divides them. Families are never turned into people, so they give nothing here. */
export function groupsOf(people: People | null): Piece[] {
  if (!people) return [];
  const found = (['enslaved', 'freeOfColour', 'white', 'native'] as const).flatMap((group) => {
    const figure = people[group];
    return figure && figure.unit === 'people' ? [piece(group, figure)] : [];
  });
  for (const figure of people.unsplit ?? []) found.push(piece('undivided', figure));
  if (!found.length && people.total?.unit === 'people') found.push(piece('undivided', people.total));
  return found.sort((a, b) => PARTS.indexOf(a.part) - PARTS.indexOf(b.part));
}
/** What stands on the map for a place: one record, the one nearest to 1788. Where only an older count is divided into groups, the nearer
 *  total is drawn undivided, and the older groups are left to the page. The mark, its year, the name beside it, the pointer's words and
 *  the list for the keyboard all take the record from here. */
export function pieces(people: People | null): Piece[] {
  return people?.groupsTotal && people.total ? [piece('undivided', people.total)] : groupsOf(people);
}

/** The year a block stands for: that of its largest part. */
export const yearOf = (list: Piece[]): number | undefined => list.length ? list.reduce((most, next) => (next.low > most.low ? next : most)).year : undefined;

const n = (v: number) => String(Math.round(v * 100) / 100);
/** One square: solid when counted, a slanted stroke when estimated, so that a block of them reads as hatching. */
const full = (x: number, y: number, kind: Kind) => kind === 'counted' ? `M${n(x + 0.1)} ${n(y + 0.1)}h.8v.8h-.8z` : `M${x} ${n(y + 1)}v-.42l.58-.58h.42v.42l-.58.58z`;
/** Not divided in the record: the outline of a square, or of a slanted stroke. */
const outline = (x: number, y: number, kind: Kind) => kind === 'counted' ? `M${n(x + 0.1)} ${n(y + 0.1)}h.8v.8h-.8zM${n(x + 0.32)} ${n(y + 0.32)}v.36h.36v-.36z` : `M${x} ${n(y + 1)}v-.42l.58-.58h.42v.42l-.58.58zM${n(x + 0.24)} ${n(y + 0.76)}h.08l.44-.44v-.08h-.08l-.44.44z`;
/** Native people: a square on its corner. */
const corner = (x: number, y: number, kind: Kind) => kind === 'counted' ? `M${n(x + 0.5)} ${n(y)}l.5.5l-.5.5l-.5-.5z` : `M${n(x + 0.5)} ${n(y)}l.5.5l-.18.18l-.5-.5zM${n(x + 0.18)} ${n(y + 0.32)}l.5.5l-.18.18l-.5-.5z`;
const speck = (x: number, y: number) => `M${n(x + 0.27)} ${n(y + 0.27)}h.46v.46h-.46z`;
const SHAPE: Record<Part, (x: number, y: number, kind: Kind) => string> = { enslaved: full, freeOfColour: full, white: full, undivided: outline, native: corner };

/** A block of squares. Its size on the page is `--tile` for each square. Of a range, the lower end is drawn. */
export function block(list: Piece[], columns?: number, gap = 0.7): SVGElement | null {
  const tiers: { part: Part; draw: (x: number, y: number) => string }[][] = [[], [], []];
  for (const { part, low, high, kind } of list) {
    const count = Math.round(low / UNIT);
    for (let i = 0; i < count; i += 1) tiers[TIER[part]]!.push({ part, draw: (x, y) => SHAPE[part](x, y, kind) });
    if (!count && high > 0) tiers[TIER[part]]!.push({ part, draw: speck });
  }
  const shown = tiers.filter((cells) => cells.length);
  if (!shown.length) return null;
  const across = columns ?? Math.max(Math.ceil(Math.sqrt(shown.flat().length * 1.12)), shown.length > 1 ? 2 : 1);
  const rows = shown.map((cells) => Math.ceil(cells.length / across));
  const tall = rows.reduce((sum, r) => sum + r, 0) + (shown.length - 1) * gap;
  const paths = new Map<Part, string>();
  let foot = tall;
  shown.forEach((cells, tier) => {
    cells.forEach(({ part, draw }, i) => paths.set(part, (paths.get(part) ?? '') + draw(i % across, foot - 1 - Math.floor(i / across))));
    foot -= rows[tier]! + gap;
  });
  return svg('svg', { viewBox: `0 0 ${across} ${n(tall)}`, class: 'tbl-block', style: `--across:${across};--rows:${n(tall)}`, 'aria-hidden': 'true' },
    ...[...paths].map(([part, d]) => svg('path', { d, class: `tbl-${part}`, 'fill-rule': 'evenodd' })));
}

/** The block of a place, on its tray. */
export function plateOf(place: Place): HTMLElement | undefined {
  const list = pieces(place.people), drawn = block(list);
  return drawn ? el('div', { class: 'tbl-plate', 'data-away': yearOf(list) !== 1788 }, drawn) : undefined;
}

/** Cuts in the table, one for each hundred people landed in an average year, in tens. The same marks as on the map. */
export function cuts(average: number, room: number, tall = 11, pitch = 4): SVGElement {
  const count = Math.max(1, Math.round(average / 100));
  const ten = pitch * 11;
  const perRow = Math.max(1, Math.floor((room + pitch) / ten)) * 10;
  const rows = Math.ceil(count / perRow);
  const high = tall + 6;
  let d = '';
  for (let i = 0; i < count; i += 1) {
    const [row, k] = [Math.floor(i / perRow), i % perRow];
    const x = k * pitch + Math.floor(k / 10) * pitch + 0.75;
    d += average < 50 ? `M${x} ${row * high + tall * 0.3}v${tall * 0.4}` : `M${x} ${row * high}v${tall}`;
  }
  const wide = Math.min(count, perRow) * pitch + Math.floor((Math.min(count, perRow) - 1) / 10) * pitch;
  return svg('svg', { viewBox: `0 0 ${wide} ${rows * high - 6}`, width: wide, height: rows * high - 6, class: 'tbl-cuts', 'aria-hidden': 'true' }, svg('path', { d }));
}

/** Threads lying down, `each` tonnes to a thread. The last one is cut to its share, so that the whole is the exact weight. */
export function skein(tonnes: number, each: number): SVGElement {
  const whole = Math.floor(tonnes / each), rest = tonnes / each - whole;
  const rows = whole + (rest > 0.004 ? 1 : 0);
  const d = Array.from({ length: rows }, (_, i) => `M0 ${i * 3 + 0.75}H${i < whole ? 100 : Math.max(1, rest * 100).toFixed(1)}`).join('');
  return svg('svg', { viewBox: `0 0 100 ${rows * 3 - 1.5}`, preserveAspectRatio: 'none', height: rows * 3 - 1.5, class: 'tbl-threads', 'aria-hidden': 'true' }, svg('path', { d }));
}
