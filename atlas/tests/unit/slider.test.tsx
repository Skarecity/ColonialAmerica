import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import type { Coverage, MapFact, PlaceRow } from '../../src/model/data.ts';
import { atlas } from '../../src/ui/state.ts';
import { TimeSlider, barHeight, nextRecord, placeCounts, recordsOf, sentence, spoken, tally, yearAfter } from '../../src/ui/TimeSlider.tsx';

const read = <T,>(file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8')) as T;
const coverage = read<Coverage>('coverage.json');
const real = { places: read<PlaceRow[]>('places.json'), facts: read<MapFact[]>('facts-map.json'), coverage } as AtlasData;

const place = (id: string, more: Partial<PlaceRow> = {}): PlaceRow => ({ id, name: id, kind: 'colony', lon: 0, lat: 0, page: 'full', active: [1600, 1603], built: true, ...more });
const people = (id: string, year: number, metric = 'population') => ({ place: id, year, metric }) as MapFact;
const small: Coverage = { first: 1600, last: 1605, facts: [0, 2, 0, 0, 1, 0], flows: [0, 1, 0, 0, 0, 0], events: [0, 0, 0, 1, 0, 0] };

afterEach(() => atlas.setYear(1788));

describe('how many places have a record', () => {
  const places = [
    place('group', { page: 'card' }), place('one', { partOf: 'group' }), place('two', { partOf: 'group' }),
    place('late', { active: [1602, 1603] }), place('town', { kind: 'town', page: 'card', partOf: 'late' }),
    place('unsorted', { built: false }), place('england', { kind: 'partner' }),
  ];
  const count = (...facts: MapFact[]) => placeCounts({ places, facts }, 1600, 1603);

  it('counts a place once, however many of its people were counted', () => {
    expect(count(people('one', 1601), people('one', 1601))[1]).toEqual({ counted: 1, together: 0, outOf: 2 });
  });
  it('leaves out goods, other years and places that are not researched', () => {
    expect(count(people('one', 1601, 'sugar_made'), people('one', 1600), people('unsorted', 1601), people('england', 1601))[1]).toEqual({ counted: 0, together: 0, outOf: 2 });
  });
  it('keeps islands counted only as a group apart', () => {
    expect(count(people('group', 1601), people('one', 1601))[1]).toEqual({ counted: 1, together: 1, outOf: 2 });
  });
  it('credits a town to its colony, and only once the colony is on the map', () => {
    expect(count(people('town', 1602))[2]).toEqual({ counted: 1, together: 0, outOf: 3 });
    expect(count(people('town', 1601))[1]?.counted).toBe(0);
  });
  it('never finds more places than there are, in any year of the real data', () => {
    const counts = placeCounts(real, coverage.first, coverage.last);
    expect(counts).toHaveLength(313);
    for (const { counted, together, outOf } of counts) {
      expect(outOf).toBeGreaterThan(0);
      expect(counted + together).toBeLessThanOrEqual(outOf);
    }
  });
  it('agrees with a separate count of 1788', () => {
    const kind = new Map(real.places.map((row) => [row.id, row]));
    const homes = real.facts.filter((fact) => fact.metric === 'population' && fact.year === 1788)
      .map((fact) => (kind.get(fact.place)?.kind === 'town' ? kind.get(fact.place)?.partOf : fact.place));
    expect(placeCounts(real, 1788, 1788)[0]?.counted).toBe(new Set(homes).size);
  });
});

describe('the words', () => {
  const whole = (counted: number) => sentence({ counted, together: 0, outOf: 55 }).map(({ text }) => text).join('');
  const narrow = (counted: number) => sentence({ counted, together: 0, outOf: 55 }).map(({ text, spare }) => (spare ? '' : text)).join('');
  it('says how many places in one sentence', () => {
    expect(whole(15)).toBe('15 of 55 places have a record of how many people lived there');
    expect(whole(1)).toBe('1 of 55 places has a record of how many people lived there');
    expect(whole(0)).toBe('no record found of how many people lived in any of 55 places');
  });
  it('still reads as a sentence on a narrow screen', () => {
    expect(narrow(15)).toBe('15 of 55 places have a record');
    expect(narrow(0)).toBe('no record found in 55 places');
  });
  it('keeps the kinds of record apart, and leaves out a kind that has none', () => {
    expect(tally({ facts: 41, flows: 12, events: 3 })).toBe('41 figures, 12 movements of people or goods, 3 events');
    expect(tally({ facts: 1, flows: 1, events: 1 }, true)).toBe('1 figure, 1 movement, 1 event');
    expect(tally({ facts: 0, flows: 2, events: 0 }, true)).toBe('2 movements');
    expect(tally({ facts: 0, flows: 0, events: 0 })).toBe('no record found');
  });
  it('never calls the movement of people a shipment, and never prints a zero or NaN', () => {
    const counts = placeCounts(real, coverage.first, coverage.last);
    counts.forEach((count, i) => {
      const text = spoken(coverage.first + i, count, recordsOf(coverage, coverage.first + i));
      expect(text).not.toMatch(/shipment|cargo|NaN|undefined|\b0\b/);
    });
  });
});

describe('moving through the years', () => {
  it('jumps to the nearest year with a record of any kind', () => {
    expect(nextRecord(small, 1601, 1)).toBe(1603);
    expect(nextRecord(small, 1603, 1)).toBe(1604);
    expect(nextRecord(small, 1605, -1)).toBe(1604);
    expect(nextRecord(small, 1601, -1)).toBeNull();
    expect(nextRecord(small, 1604, 1)).toBeNull();
  });
  it('stops at the last year', () => {
    expect(yearAfter(1803, 1804)).toBe(1804);
    expect(yearAfter(1804, 1804)).toBeNull();
  });
  it('gives an empty year no bar, one record a bar that can be seen, and the fullest year the whole height', () => {
    expect(barHeight(0, 86)).toBe(0);
    expect(barHeight(1, 86)).toBeGreaterThan(0.07);
    expect(barHeight(2, 86)).toBeGreaterThan(barHeight(1, 86));
    expect(barHeight(86, 86)).toBe(1);
  });
});

describe('the markup', () => {
  const draw = (year: number) => { atlas.setYear(year); return renderToStaticMarkup(<TimeSlider coverage={coverage} data={real} />); };

  it('is a real range input that says its year in words', () => {
    const html = draw(1788);
    const input = /<input[^>]*>/.exec(html)?.[0] ?? '';
    for (const part of ['type="range"', 'min="1492"', 'max="1804"', 'step="1"', 'value="1788"', 'aria-label="Year"']) expect(input).toContain(part);
    expect(input).toMatch(/aria-valuetext="1788: \d+ of \d+ places have a record of how many people lived there\. .+"/);
  });
  it('draws one bar for each year with a record and none for the others', () => {
    const bars = /class="tbl-strip"[^>]*><path d="([^"]*)"/.exec(draw(1788))?.[1] ?? '';
    const filled = coverage.facts.filter((n, i) => n + coverage.flows[i]! + coverage.events[i]! > 0).length;
    expect(filled).toBeLessThan(313);
    expect(bars.match(/M/g)).toHaveLength(filled);
  });
  it('says so where a year has no record at all', () => {
    const empty = coverage.facts.findIndex((n, i) => n + coverage.flows[i]! + coverage.events[i]! === 0) + coverage.first;
    expect(draw(empty)).toContain('no record found');
  });
  it('has the buttons, and turns one off at the end of the years', () => {
    expect(draw(1788)).toMatch(/Earlier year with a record: 1787.*Play.*Later year with a record: 1789/);
    expect(draw(1804)).toMatch(/<button[^>]*aria-label="Later: no record after this year"[^>]*aria-disabled="true"/);
    expect(draw(1492)).toMatch(/<button[^>]*aria-label="Earlier: no record before this year"[^>]*aria-disabled="true"/);
  });
});
