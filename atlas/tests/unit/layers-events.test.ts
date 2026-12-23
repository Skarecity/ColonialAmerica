import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { loadAtlas, type AtlasData } from '../../src/data/load.ts';
import * as events from '../../src/map/layers/events.ts';
import type { AtlasEvent } from '../../src/model/data.ts';

const DATA = new URL('../../public/data/', import.meta.url);
const fromDisk = async (address: string): Promise<Response> => new Response(readFileSync(new URL(address.replace('./data/', ''), DATA)));

let data: AtlasData;
beforeAll(async () => {
  data = await loadAtlas(fromDisk);
});

const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);
const event = (id: string, year: number, over: Partial<AtlasEvent> = {}): AtlasEvent => ({
  id, year, title: `What happened in ${year}`, places: ['barbados'],
  cite: { item: id, dossier: 'test', text: 'Made up for testing.', sourceIds: ['test/s'], verification: 'recalled' }, ...over,
});

describe('events: the last few years', () => {
  test('every event of the year and of the five before it, and no other', () => {
    for (const year of YEARS) {
      const expected = data.events.filter((e) => e.year <= year && e.year >= year - 5).map((e) => e.id);
      expect(events.view(data, year).map((e) => e.id).sort()).toEqual(expected.sort());
    }
    expect(events.REACH).toBe(5);
  });

  test('newest first, each with its own year and how long ago it was', () => {
    for (const year of YEARS) {
      const marks = events.view(data, year);
      for (const [i, m] of marks.entries()) {
        expect(m.ago).toBe(year - m.year);
        if (i > 0) expect(m.ago).toBeGreaterThanOrEqual(marks[i - 1]!.ago);
      }
    }
  });

  test('a mark is the event itself', () => {
    const [first] = events.view(data, 1494);
    expect(first).toEqual({ id: 'jamaica/evt/001', year: 1494, ago: 0, title: 'Columbus lands', places: ['jamaica'], item: 'jamaica/evt/001' });
  });

  test('places that are not built, or not there yet, hide nothing', () => {
    const unbuilt = new Set(data.places.filter((p) => !p.built).map((p) => p.id));
    expect(events.view(data, 1553).filter((e) => e.places.every((id) => unbuilt.has(id))).map((e) => e.id)).toContain('maroons/evt/001');
    // Moore Town's marker begins in 1739.
    expect(events.view(data, 1735).find((e) => e.id === 'maroons/evt/009')?.places).toContain('moore_town');
  });
});

describe('events: made-up rows', () => {
  test('the order of the file does not matter, and a caution goes with its event', () => {
    const rows = [event('a', 1700), event('c', 1705, { warn: 'Take care.' }), event('b', 1703), event('old', 1699), event('next', 1706)];
    const marks = events.view({ ...data, events: rows }, 1705);
    expect(marks.map((m) => [m.id, m.ago])).toEqual([['c', 0], ['b', 2], ['a', 5]]);
    expect(marks[0]?.warn).toBe('Take care.');
    expect('warn' in marks[1]!).toBe(false);
  });

  test('years without events give an empty list', () => {
    expect(events.view({ ...data, events: [] }, 1700)).toEqual([]);
  });

  test('a year takes under 5 ms', () => {
    const start = performance.now();
    for (const year of YEARS) events.view(data, year);
    expect((performance.now() - start) / YEARS.length).toBeLessThan(5);
  });
});
