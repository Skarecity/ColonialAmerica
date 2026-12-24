import { readFileSync, readdirSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import { isActive, placesOn, spotOf } from '../../src/map/places.ts';
import type { Coverage, MapFact, PlaceFile, PlaceRow } from '../../src/model/data.ts';
import { atlas } from '../../src/ui/state.ts';
import { type Counts, TimeSlider, barHeight, nextRecord, placeCounts, recordsOf, sentence, spoken, tally, yearAfter } from '../../src/ui/TimeSlider.tsx';

const read = <T,>(file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8')) as T;
const coverage = read<Coverage>('coverage.json');
const real = { places: read<PlaceRow[]>('places.json'), facts: read<MapFact[]>('facts-map.json'), coverage } as AtlasData;

const place = (id: string, more: Partial<PlaceRow> = {}): PlaceRow => ({ id, name: id, kind: 'colony', lon: -61, lat: 13, page: 'full', active: [1600, 1603], built: true, ...more });
const people = (id: string, year: number, metric = 'population') => ({ place: id, year, metric }) as MapFact;
const small: Counts = { first: 1600, last: 1605, facts: [0, 2, 0, 0, 1, 0], flows: [0, 1, 0, 0, 0, 0], events: [0, 0, 0, 1, 0, 0] };
/** The same years, with people and goods told apart. */
const apart: Counts = { first: 1600, last: 1605, facts: small.facts, events: small.events, people: [0, 3, 0, 0, 0, 1], goods: [0, 2, 0, 0, 0, 0] };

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
  it('leaves out a place that is not on the map, and a people once they had been moved off it', () => {
    const far = place('far', { lon: -36, lat: -9 }), gone = place('gone', { moves: [{ year: 1602, lon: -63.6, lat: 44.7, note: '' }] });
    const counts = placeCounts({ places: [far, gone], facts: [people('far', 1601), people('gone', 1601), people('gone', 1603)] }, 1600, 1603);
    expect(counts.map(({ counted, outOf }) => [counted, outOf])).toEqual([[0, 1], [1, 1], [0, 0], [0, 0]]);
  });
  it('counts only places the map draws, in every year of the real data', () => {
    expect(placeCounts(real, 1643, 1643)[0]).toMatchObject({ counted: 0, outOf: 49 });
    const drawn = placesOn(real).filter(({ built, kind }) => built && kind !== 'town');
    placeCounts(real, coverage.first, coverage.last).forEach(({ outOf }, i) => {
      const year = coverage.first + i;
      expect(outOf).toBeLessThanOrEqual(drawn.filter((row) => isActive(row, year) && spotOf(row, year)).length);
    });
    // In 1796 Trelawny Town was taken to Nova Scotia, and until 1797 the island of Baliceaux is on the map.
    expect(placeCounts(real, 1795, 1798).map(({ outOf }) => outOf)).toEqual([58, 58, 58, 57]);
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
    // Every page with a population figure of 1788, whether or not the map shows that figure.
    const pages = readdirSync(new URL('../../public/data/place', import.meta.url)).map((file) => read<PlaceFile>(`place/${file}`));
    const homes = pages.filter(({ facts }) => facts.flatMap((fact) => [fact, ...(fact.also ?? [])]).some((fact) => fact.metric === 'population' && fact.year === 1788 && !fact.years))
      .map(({ place: { id } }) => (kind.get(id)?.kind === 'town' ? kind.get(id)!.partOf! : id));
    const drawn = new Set(placesOn(real).filter((row) => row.built && isActive(row, 1788) && spotOf(row, 1788)).map(({ id }) => id));
    const own = [...new Set(homes)].filter((id) => drawn.has(id));
    expect(own).toContain('jamaica');
    expect(placeCounts(real, 1788, 1788)[0]?.counted).toBe(own.length);
  });
  it('knows a place by the page that has its figure, though the map shows another year’s', () => {
    const counted = [[], [], ['one'], []];
    const shown = (year: number) => placeCounts({ places, facts: [people('one', 1601)], coverage: { first: 1600, counted } }, 1600, 1603)[year - 1600];
    expect(shown(1602)).toEqual({ counted: 1, together: 0, outOf: 3 });
    // A place that the map does not draw that year is still not one of them.
    const early = placeCounts({ places, facts: [], coverage: { first: 1600, counted: [[], ['late'], [], []] } }, 1600, 1603)[1];
    expect(early).toEqual({ counted: 0, together: 0, outOf: 2 });
  });
});

describe('the words', () => {
  const whole = (counted: number) => sentence({ counted, together: 0, outOf: 55 });
  const narrow = (counted: number) => sentence({ counted, together: 0, outOf: 55 }, true);
  it('says how many places in one sentence', () => {
    expect(whole(15)).toBe('15 of 55 places have a count or an estimate of how many people lived there');
    expect(whole(1)).toBe('1 of 55 places has a count or an estimate of how many people lived there');
    expect(whole(0)).toBe('no record found of how many people lived in any of 55 places');
  });
  it('still says on a narrow screen that the record is of people', () => {
    expect(narrow(15)).toBe('15 of 55 places record people');
    expect(narrow(1)).toBe('1 of 55 places records people');
    expect(narrow(0)).toBe('no record of how many lived');
  });
  it('keeps the kinds of record apart, and leaves out a kind that has none', () => {
    expect(tally({ facts: 41, flows: 30, people: 12, goods: 18, events: 3 })).toBe('41 figures, 3 events, 12 records of people carried or moved, 18 records of goods moved');
    expect(tally({ facts: 1, flows: 1, people: 1, goods: 0, events: 1 })).toBe('1 figure, 1 event, 1 record of people carried or moved');
    expect(tally({ facts: 41, flows: 30, people: 12, goods: 18, events: 0 }, true)).toBe('41 figures, movements');
    expect(tally({ facts: 0, flows: 0, events: 0 })).toBe('no record of any kind found');
    expect(tally({ facts: 0, flows: 0, events: 0 }, true)).toBe('no record of any kind found');
  });
  it('never gives people and goods one number: without a number for each it gives none', () => {
    expect(tally({ facts: 0, flows: 1, events: 0 }, true)).toBe('movements of people or of goods');
    expect(sentence({ counted: 0, together: 5, outOf: 55 }, true)).toBe('only groups record people');
    expect(tally({ facts: 41, flows: 30, events: 3 })).toBe('41 figures, 3 events, movements of people or of goods');
    expect(recordsOf(small, 1601)).toEqual({ facts: 2, events: 0, flows: 1 });
    expect(recordsOf(apart, 1601)).toEqual({ facts: 2, events: 0, people: 3, goods: 2, flows: 5 });
    expect(nextRecord(apart, 1604, 1)).toBe(1605);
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
  const all = (i: number) => { const { facts, flows, events } = recordsOf(coverage, coverage.first + i); return facts + flows + events; };
  const draw = (year: number) => { atlas.setYear(year); return renderToStaticMarkup(<TimeSlider coverage={coverage} data={real} />); };

  it('is a real range input that says its year in words', () => {
    const html = draw(1788);
    const input = /<input[^>]*>/.exec(html)?.[0] ?? '';
    for (const part of ['type="range"', 'min="1492"', 'max="1804"', 'step="1"', 'value="1788"', 'aria-label="Year"']) expect(input).toContain(part);
    expect(input).toMatch(/aria-valuetext="1788: \d+ of \d+ places have a count or an estimate of how many people lived there\. .+"/);
  });
  it('says in the panel why the movements have no number, and only until they are counted apart', () => {
    const why = 'not yet counted apart';
    const { first, last, facts, events, counted = [] } = coverage;
    const told: Coverage = { first, last, facts, events, counted, people: facts, goods: events };
    atlas.setYear(1788);
    const html = renderToStaticMarkup(<TimeSlider coverage={told} data={real} />);
    expect(html).toContain('records of people carried or moved');
    expect(html).not.toContain(why);
    const joined: Coverage = { first, last, facts, events, flows: facts };
    expect(renderToStaticMarkup(<TimeSlider coverage={joined} data={real} />)).toContain(why);
  });
  it('draws one bar for each year with a record and none for the others', () => {
    const bars = /class="tbl-strip"[^>]*><path d="([^"]*)"/.exec(draw(1788))?.[1] ?? '';
    const filled = coverage.facts.filter((_, i) => all(i) > 0).length;
    expect(filled).toBeLessThan(313);
    expect(bars.match(/M/g)).toHaveLength(filled);
  });
  it('says so where a year has no record at all', () => {
    const empty = coverage.facts.findIndex((_, i) => all(i) === 0) + coverage.first;
    expect(draw(empty)).toContain('no record of any kind found');
    expect(draw(empty)).toContain('data-none');
    expect(draw(1788)).not.toContain('data-none');
  });
  it('has the buttons, and turns one off at the end of the years', () => {
    expect(draw(1788)).toMatch(/Earlier year with a record: 1787.*Play.*Later year with a record: 1789/);
    expect(draw(1804)).toMatch(/<button[^>]*aria-label="Later: no record after this year"[^>]*aria-disabled="true"/);
    expect(draw(1492)).toMatch(/<button[^>]*aria-label="Earlier: no record before this year"[^>]*aria-disabled="true"/);
  });
});
