import type { Cite, Fact, Kind, Near } from './types.ts';

/** Two figures further apart than this are never joined by a line. */
const JOIN_YEARS = 30;

/** History rule: a year without a record shows the closest one within 12 years, under its own year, or "no record found". */
export function nearest<T extends { year: number }>(items: T[], year: number, maxGap = 12): Near<T> {
  let best: T | undefined;
  let gap = Infinity;
  for (const item of items) {
    const away = Math.abs(item.year - year);
    const closer = away < gap || (away === gap && best !== undefined && item.year < best.year);
    if (away <= maxGap && closer) {
      best = item;
      gap = away;
    }
  }
  if (best === undefined) return { state: 'none' };
  return { state: gap === 0 ? 'exact' : 'near', item: best, gap };
}

/** History rule: a record may speak for other years only up to a break. A colony before a conquest or the end of slavery is not the one after it. */
export const reaches = ({ reach }: { reach?: [number, number] }, year: number): boolean => reach === undefined || (reach[0] <= year && year <= reach[1]);

/** History rule: evidence that is a range stays a range, and a missing number is null, never zero or a guess. */
export function range(f: { value: number | null; low?: number; high?: number }): [number, number] | null {
  const low = f.low ?? f.value;
  const high = f.high ?? f.value;
  // An open bound ("at least 5,000"), a reversed range and NaN all fail here: none can be drawn as a band.
  if (low === null || high === null || !(low <= high)) return null;
  return [low, high];
}

/** History rule: a number that a source gives as a limit, "did not exceed", is told as one wherever it is told. `words` begin with the number. */
export const upTo = ({ limit }: { limit?: 'upper' | 'lower' }, words: string): string => (limit ? `${limit === 'upper' ? 'at most' : 'at least'} ${words}` : words);

/** History rule: a line joins two figures only if they counted the same thing over the same area, at most 30 years apart. */
export function segments(facts: Fact[]): { from: Fact; to: Fact; style: 'solid' | 'dashed' }[] {
  const series = new Map<string, Fact[]>();
  for (const fact of facts) {
    if (range(fact) === null) continue;
    const { place, group, basis, scope, metric, unit } = fact;
    addTo(series, JSON.stringify([place, group, basis, scope, metric, unit]), fact);
  }

  const lines: { from: Fact; to: Fact; style: 'solid' | 'dashed' }[] = [];
  for (const members of series.values()) {
    let from: Fact | null = null;
    for (const to of onePerYear(members)) {
      if (from && to && to.year - from.year <= JOIN_YEARS && !rivalModels(from, to)) {
        const counted = from.kind === 'counted' && to.kind === 'counted';
        lines.push({ from, to, style: counted ? 'solid' : 'dashed' });
      }
      from = to;
    }
  }
  return lines;
}

/** The figure to use for each year, in time order, or null for a year whose figures disagree: that breaks the line. */
function onePerYear(series: Fact[]): (Fact | null)[] {
  const years = new Map<number, Fact[]>();
  for (const fact of series) addTo(years, fact.year, fact);
  return [...years].sort(([a], [b]) => a - b).map(([, figures]) => {
    const counts = figures.filter((f) => f.kind === 'counted');
    const [first, ...others] = counts.length > 0 ? counts : figures;
    return first && others.every((other) => String(range(other)) === String(range(first))) ? first : null;
  });
}

/** Two models are two ways of reckoning, so the step between them is not a change in history. */
function rivalModels(a: Fact, b: Fact): boolean {
  return a.kind === 'modelled' && b.kind === 'modelled' && a.model !== b.model;
}

function addTo<K, V>(groups: Map<K, V[]>, key: K, item: V): void {
  const group = groups.get(key);
  if (group) group.push(item);
  else groups.set(key, [item]);
}

/** How a figure is drawn. Solid, hatched and dashed are for figures that we read in their source. One seen only in a search result is drawn open. */
export type Look = Kind | 'unread';
export const UNREAD = 'seen only in a search result';
export const isUnread = ({ cite }: { cite: Pick<Cite, 'verification'> }): boolean => cite.verification !== 'read_in_source';
export const lookOf = (record: { kind: Kind; cite: Pick<Cite, 'verification'> }): Look => (isUnread(record) ? 'unread' : record.kind);
