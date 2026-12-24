import type { Look } from '../../model/rules.ts';
import type { PeopleMark, PeoplePart } from '../marks.ts';
import { el, svg } from './dom.ts';

/** People are drawn as squares of one size everywhere on the map, a thousand people to a square, laid in rows from the bottom up. */
export const UNIT = 1000;

/** `undivided`: people whom the record does not sort into the four groups. */
export type Part = 'enslaved' | 'undivided' | 'freeOfColour' | 'white' | 'native';
/** From the bottom of a block to its top. */
export const PARTS: Part[] = ['enslaved', 'undivided', 'freeOfColour', 'white', 'native'];
/** A gap in the block sets the enslaved apart from everyone else, and those whom the record does not divide apart from both. */
const TIER: Record<Part, number> = { enslaved: 0, undivided: 1, freeOfColour: 2, white: 2, native: 2 };
const GROUP: Record<string, Part> = { african_enslaved: 'enslaved', african_free: 'freeOfColour', european: 'white', indigenous: 'native' };
export const partOf = (group: string): Part => GROUP[group] ?? 'undivided';
/** `away`: from another year than the map's, so drawn fainter. */
export interface Piece { part: Part; low: number; high: number; kind: Look; year: number; away?: boolean }

const piece = ({ group, low, high, kind, unread, year, when }: PeoplePart): Piece => ({ part: partOf(group), low, high, kind: unread ? 'unread' : kind, year, away: when === 'near' });

/** What stands on the map for a place. Its groups where the record gives them, else its total, never both: a total is not another group.
 *  Households, fighting men and people counted for a tax are not people counted one by one, so they give no squares: `asides` tells them. */
export function pieces(mark: PeopleMark | undefined): Piece[] {
  if (!mark) return [];
  // The layer has already left out any record that counts the same people twice.
  const parts = mark.parts.filter(({ basis }) => basis === 'people'), { total } = mark, whole = total?.basis === 'people' ? [piece(total)] : [];
  // A total of the year itself says more of it than groups from other years.
  if (!parts.length || (whole.length && total!.when === 'exact' && parts.every(({ when }) => when === 'near'))) return whole;
  const rest = undividedOf(mark);
  return [...parts.map(piece), ...(rest ? [piece(rest)] : [])].sort((a, b) => PARTS.indexOf(a.part) - PARTS.indexOf(b.part));
}
const [HELD, FREE] = [['african_enslaved', 'african_all'], ['european', 'other']];
/** Three figures of a number that is worked out from two others say enough. */
const roughly = (v: number) => Number(v.toPrecision(3));
/** Those whom the total has beside the groups drawn: the record says that they lived there, and not who they were. A total of another year
 *  fills a block up only where the groups leave a whole side of the people out, the enslaved or the free: 14,000 enslaved people of 1785 are not
 *  the 60,962 people counted in Santo Domingo in 1782. What is left then is worked out by us, and no count. Never from a total that goes with
 *  another count, and where the groups are everyone in their own year, what a later total has more may be people born or landed since. */
export function undividedOf(mark: PeopleMark): PeoplePart | undefined {
  const { total } = mark, parts = mark.parts.filter(({ basis }) => basis === 'people');
  if (total?.basis !== 'people' || !parts.length) return undefined;
  // What is left when a number that is itself a limit is taken off is at least so many.
  const limit = !parts.some((part) => part.limit === 'upper') ? total.limit : total.limit ? undefined : 'lower';
  const [fewest, all] = [parts.reduce((sum, { low }) => sum + low, 0), parts.reduce((sum, { high }) => sum + high, 0)];
  if (parts.some(({ year }) => year !== total.year)) {
    const has = (side: string[]) => parts.some(({ group }) => side.includes(group));
    if (mark.apart || (has(HELD) && has(FREE)) || all > total.low * 0.9) return undefined;
    const [low, high] = [roughly(total.low - all), roughly(total.high - fewest)];
    return { ...total, limit, group: 'undivided', low, high, value: low === high ? low : null, when: 'near', kind: 'modelled', model: 'This atlas' };
  }
  const [least, most] = [total.low - fewest, total.high - all];
  const [low, high] = [Math.max(0, Math.min(least, most)), Math.max(least, most)];
  return high > 0 ? { ...total, limit, group: 'undivided', low, high, value: low === high ? low : null } : undefined;
}
export const asides = (mark: PeopleMark | undefined): PeoplePart[] => (mark ? [...mark.parts, ...(mark.total ? [mark.total] : [])] : []).filter(({ basis }) => basis !== 'people' && basis !== 'not_people');

/** The year a block stands for: that of its largest part. */
export const yearOf = (list: Piece[]): number | undefined => list.length ? list.reduce((most, next) => (next.low > most.low ? next : most)).year : undefined;

const n = (v: number) => String(Math.round(v * 100) / 100);
/** A square cut in two, for a modelled number: the block reads as dashes. */
const halves = (x: number, y: number) => `M${n(x + 0.1)} ${n(y + 0.1)}h.28v.8h-.28zM${n(x + 0.62)} ${n(y + 0.1)}h.28v.8h-.28z`;
/** Only the rim of a square, for a number that we have not read in its source, whoever the people are. */
const rim = (x: number, y: number) => `M${n(x + 0.1)} ${n(y + 0.1)}h.8v.8h-.8zM${n(x + 0.24)} ${n(y + 0.24)}v.52h.52v-.52z`;
/** One square: solid when counted, a slanted stroke when estimated, so that a block of them reads as hatching. */
const full = (x: number, y: number, kind: Look) => kind === 'unread' ? rim(x, y) : kind === 'modelled' ? halves(x, y) : kind === 'counted' ? `M${n(x + 0.1)} ${n(y + 0.1)}h.8v.8h-.8z` : `M${x} ${n(y + 1)}v-.42l.58-.58h.42v.42l-.58.58z`;
/** Not divided in the record: the outline of a square, or of a slanted stroke. */
const outline = (x: number, y: number, kind: Look) => kind === 'unread' ? rim(x, y) : kind === 'modelled' ? halves(x, y) : kind === 'counted' ? `M${n(x + 0.1)} ${n(y + 0.1)}h.8v.8h-.8zM${n(x + 0.32)} ${n(y + 0.32)}v.36h.36v-.36z` : `M${x} ${n(y + 1)}v-.42l.58-.58h.42v.42l-.58.58zM${n(x + 0.24)} ${n(y + 0.76)}h.08l.44-.44v-.08h-.08l-.44.44z`;
/** Native people: a square on its corner. */
const corner = (x: number, y: number, kind: Look) => kind === 'unread' ? `M${n(x + 0.5)} ${n(y)}l.5.5l-.5.5l-.5-.5zM${n(x + 0.5)} ${n(y + 0.2)}l-.3.3l.3.3l.3-.3z` : kind === 'modelled' ? `M${n(x + 0.42)} ${n(y + 0.08)}v.84l-.42-.42zM${n(x + 0.58)} ${n(y + 0.08)}l.42.42l-.42.42z` : kind === 'counted' ? `M${n(x + 0.5)} ${n(y)}l.5.5l-.5.5l-.5-.5z` : `M${n(x + 0.5)} ${n(y)}l.5.5l-.18.18l-.5-.5zM${n(x + 0.18)} ${n(y + 0.32)}l.5.5l-.18.18l-.5-.5z`;
const speck = (x: number, y: number) => `M${n(x + 0.27)} ${n(y + 0.27)}h.46v.46h-.46z`;
const SHAPE: Record<Part, (x: number, y: number, kind: Look) => string> = { enslaved: full, freeOfColour: full, white: full, undivided: outline, native: corner };

/** A block of squares. Its size on the page is `--tile` for each square. Of a range, the squares above its lower end are only just there. */
export function block(list: Piece[], columns?: number, gap = 0.7): SVGElement | null {
  const tiers: { key: string; draw: (x: number, y: number) => string }[][] = [[], [], []];
  for (const { part, low, high, kind, away } of list) {
    const [count, most] = [Math.round(low / UNIT), Math.round(high / UNIT)], look = `tbl-${part}${away ? ' tbl-away' : ''}`;
    for (let i = 0; i < most; i += 1) tiers[TIER[part]]!.push({ key: i < count ? look : `${look} tbl-range`, draw: (x, y) => SHAPE[part](x, y, kind) });
    if (!most && high > 0) tiers[TIER[part]]!.push({ key: look, draw: speck });
  }
  const shown = tiers.filter((cells) => cells.length);
  if (!shown.length) return null;
  const across = columns ?? Math.max(Math.ceil(Math.sqrt(shown.flat().length * 1.12)), shown.length > 1 ? 2 : 1);
  const rows = shown.map((cells) => Math.ceil(cells.length / across));
  const tall = rows.reduce((sum, r) => sum + r, 0) + (shown.length - 1) * gap;
  const paths = new Map<string, string>();
  let foot = tall;
  shown.forEach((cells, tier) => {
    cells.forEach(({ key, draw }, i) => paths.set(key, (paths.get(key) ?? '') + draw(i % across, foot - 1 - Math.floor(i / across))));
    foot -= rows[tier]! + gap;
  });
  return svg('svg', { viewBox: `0 0 ${across} ${n(tall)}`, class: 'tbl-block', style: `--across:${across};--rows:${n(tall)}`, 'aria-hidden': 'true' },
    ...[...paths].map(([look, d]) => svg('path', { d, class: look, 'fill-rule': 'evenodd' })));
}

/** The block of a place, on its tray. */
export function plateOf(mark: PeopleMark | undefined): HTMLElement | undefined {
  const list = pieces(mark), drawn = block(list);
  // On the map the squares are too small to be seen as open, so a question mark stands on the corner. The label says it in words.
  return drawn ? el('div', { class: `tbl-plate${list.some(({ kind }) => kind === 'unread') ? ' tbl-unread' : ''}` }, drawn) : undefined;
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
