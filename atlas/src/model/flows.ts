import { range } from './rules.ts';
import type { Flow } from './types.ts';

/** History rule: a total for several years is shared over all of them, and a single shipment (null) is not a yearly trade. */
export function perYear(f: Flow): [number, number] | null {
  const amount = range(f);
  if (amount === null || f.per === 'once') return null;
  if (f.per === 'year') return amount;
  const years = f.yearTo - f.yearFrom + 1;
  return years > 0 ? [amount[0] / years, amount[1] / years] : null;
}

/** History rule: the same goods are drawn once, and resale or onward legs stay apart from first shipments, never summed. */
export function drawable(flows: Flow[], year: number): Flow[] {
  const chosen = new Map<string, Flow>();
  for (const flow of flows) {
    if (year < flow.yearFrom || year > flow.yearTo) continue;
    const rival = chosen.get(flow.overlap);
    if (!rival || preference(flow, rival) < 0) chosen.set(flow.overlap, flow);
  }
  // Sorted by group, which is unique here, so moving the year never reshuffles the routes that stay.
  return [...chosen.values()].sort((a, b) => (a.overlap < b.overlap ? -1 : 1));
}

/** Below zero when `a` is the better witness: a count first, then the narrower period, then the lower id. */
function preference(a: Flow, b: Flow): number {
  return Number(b.kind === 'counted') - Number(a.kind === 'counted')
    || (a.yearTo - a.yearFrom) - (b.yearTo - b.yearFrom)
    || (a.id < b.id ? -1 : 1);
}
