// What happened in the last few years. A place's own years hide nothing, and neither does its page not being built.
import type { AtlasData } from '../../data/load.ts';
import type { AtlasEvent, EventsFile } from '../../model/data.ts';
import type { EventMark } from '../marks.ts';

/** How many years an event stays on the map after its own. */
export const REACH = 5;

const indexes = new WeakMap<EventsFile, Map<number, AtlasEvent[]>>();

/** The events of the year and of the `REACH` years before it, newest first. */
export function view(data: AtlasData, year: number): EventMark[] {
  const byYear = indexOf(data.events);
  const marks: EventMark[] = [];
  for (let ago = 0; ago <= REACH; ago += 1) {
    for (const { id, year: when, title, places, warn, cite } of byYear.get(year - ago) ?? []) {
      marks.push({ id, year: when, ago, title, places, ...(warn && { warn }), item: cite.item });
    }
  }
  return marks;
}

function indexOf(events: EventsFile): Map<number, AtlasEvent[]> {
  const known = indexes.get(events);
  if (known) return known;
  const byYear = new Map<number, AtlasEvent[]>();
  for (const event of events) {
    const same = byYear.get(event.year);
    if (same) same.push(event);
    else byYear.set(event.year, [event]);
  }
  indexes.set(events, byYear);
  return byYear;
}
