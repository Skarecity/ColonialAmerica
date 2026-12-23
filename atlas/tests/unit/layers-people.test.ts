import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { loadAtlas, type AtlasData } from '../../src/data/load.ts';
import * as people from '../../src/map/layers/people.ts';
import type { PeopleMark, PeoplePart } from '../../src/map/marks.ts';
import type { MapFact, PlaceFile, PlaceRow } from '../../src/model/data.ts';

const DATA = new URL('../../public/data/', import.meta.url);
const fromDisk = async (address: string): Promise<Response> => new Response(readFileSync(new URL(address.replace('./data/', ''), DATA)));

let data: AtlasData;
const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);
/** Every mark of every year, made once. */
let all: { year: number; marks: PeopleMark[] }[];
beforeAll(async () => {
  data = await loadAtlas(fromDisk);
  all = YEARS.map((year) => ({ year, marks: people.view(data, year) }));
});

const markOf = (from: AtlasData, place: string, year: number): PeopleMark => {
  const marks = people.view(from, year).filter((m) => m.place === place);
  expect(marks).toHaveLength(1);
  return marks[0]!;
};
const mark = (place: string, year: number): PeopleMark => markOf(data, place, year);
const part = (m: PeopleMark, group: string, basis = 'people'): PeoplePart | undefined => m.parts.find((p) => p.group === group && p.basis === basis);
const figures = (m: PeopleMark): PeoplePart[] => (m.total ? [...m.parts, m.total] : m.parts);
const inside = (year: number, { drawn }: MapFact): boolean => drawn.some(([from, to]) => from <= year && year <= to);

// ---- Made-up rows for the edge cases
const place = (over: Partial<PlaceRow> = {}): PlaceRow => ({
  id: 'isle', name: 'Isle', kind: 'colony', lon: 0, lat: 0, page: 'full', active: [1492, 1804], built: true, ...over,
});
let made = 0;
const fact = (over: Partial<MapFact> = {}): MapFact => {
  made += 1;
  const id = `test/obs/${made}`;
  return {
    id, place: 'isle', scope: 'whole', group: 'european', basis: 'people', metric: 'population', year: 1700, value: 1000, unit: 'people',
    kind: 'counted', drawn: [[1690, 1710]], cite: { item: id, dossier: 'test', text: 'Made up for testing.', sourceIds: ['test/s'], verification: 'recalled' }, ...over,
  };
};
const atlasOf = (places: PlaceRow[], facts: MapFact[]): AtlasData => ({
  places, facts, events: [], holdings: { rows: [], cites: {}, pages: {} }, coverage: { first: 1492, last: 1804, facts: [], flows: [], events: [] },
  areas: { type: 'FeatureCollection', features: [] },
  flows: { flows: [], crossings: { model: 'SlaveVoyages', warn: '', source: { id: 's', citation: 's' }, periods: [] } },
});

describe('people: one place in one year', () => {
  test('Barbados in 1500 has no record, and no number stands in for it', () => {
    expect(mark('barbados', 1500)).toEqual({ place: 'barbados', state: 'none', parts: [], label: 'no record found' });
  });

  test('Barbados in 1786 was counted that year', () => {
    const m = mark('barbados', 1786);
    expect(m.state).toBe('exact');
    expect(m.label).toBe('counted in 1786');
    expect(part(m, 'african_enslaved')).toMatchObject({ value: 62115, low: 62115, high: 62115, blur: 0, year: 1786, when: 'exact', kind: 'counted', unit: 'people', item: 'barbados/obs/029' });
    expect(part(m, 'african_enslaved')?.warn).toMatch(/minimum/);
  });

  test('a near record keeps its own year', () => {
    const m = mark('barbados', 1788);
    expect(m.state).toBe('near');
    expect(m.label).toBe('counted in 1786');
    for (const p of m.parts) expect([p.year, p.when]).toEqual([1786, 'near']);
  });

  test('a range is blurred and gets no single number', () => {
    const p = part(mark('barbados', 1734), 'european');
    expect(p).toMatchObject({ value: null, low: 16113, high: 18113, when: 'exact' });
    expect(p?.blur).toBeCloseTo(2000 / 34226);
  });

  test('fighting men stand in their own basis and unit', () => {
    const m = mark('barbados', 1645);
    expect(part(m, 'european', 'fighting_men')).toMatchObject({ unit: 'men', low: 18300, high: 18600 });
    expect(part(m, 'european')?.year).toBe(1636);
    expect(m.label).toBe('estimated for 1636 and 1645; fighting men estimated for 1645');
  });

  test('a total stands apart from the groups', () => {
    const m = mark('barbados', 1636);
    expect(m.total).toMatchObject({ group: 'total', value: 1850, year: 1629, when: 'near' });
    expect(part(m, 'total')).toBeUndefined();
  });

  test('households are never the total of a place', () => {
    const m = mark('san_juan', 1644);
    expect(m.total).toBeUndefined();
    expect(part(m, 'total', 'households')).toMatchObject({ value: 200, unit: 'households' });
    expect(m.label).toBe('households estimated for 1644');
  });

  test('a figure for part of a place says so', () => {
    expect(part(mark('barbados', 1681), 'other')?.warn).toMatch(/^Not everyone: only Jewish residents\./);
    expect(part(mark('grenada', 1777), 'european')?.warn).toMatch(/^Takes in more than the name says: with the Grenadines\./);
  });

  test('a model names whose it is', () => {
    const m = mark('jamaica', 1739);
    expect(part(m, 'european')).toMatchObject({ kind: 'modelled', model: 'Edward Long' });
    expect(m.label).toMatch(/worked out by Edward Long for 1739/);
  });
});

describe('people: places counted only with others', () => {
  test('Nevis in 1720 names the Leeward Islands and copies no number', () => {
    expect(mark('nevis', 1720)).toEqual({ place: 'nevis', state: 'counted_with', parts: [], with: 'leeward_islands', label: 'counted with the Leeward Islands in 1720' });
    expect(mark('nevis', 1724).label).toBe('estimated with the Leeward Islands for 1724');
    expect(mark('nevis', 1678).state).toBe('exact');
  });

  test('where the record names its islands, only those were in it', () => {
    expect(mark('dominica', 1672)).toMatchObject({ state: 'counted_with', with: 'ceded_islands', label: 'fighting men estimated for 1672, Dominica, St Lucia and St Vincent together' });
    expect(mark('tobago', 1672).state).toBe('none');
    expect(mark('grenada', 1672).state).toBe('none');
    expect(mark('essequibo', 1796)).toMatchObject({ with: 'guianas', label: 'estimated for 1796, Essequibo and Demerara together' });
    expect(mark('cayenne', 1804).with).toBeUndefined();
  });

  test('a small island is in the count of a larger one only where the record takes in the small islands', () => {
    expect(mark('carriacou', 1777)).toMatchObject({ state: 'counted_with', with: 'grenada' });
    expect(mark('carriacou', 1700).state).toBe('none');
    expect(mark('bequia', 1804).state).toBe('none');
    expect(mark('marie_galante', 1685).state).toBe('none');
    expect(mark('marie_galante', 1671).with).toBe('guadeloupe');
  });

  test('a town is counted with its island, or with the group its island was counted in', () => {
    expect(mark('bridgetown', 1786)).toMatchObject({ state: 'counted_with', with: 'barbados', label: 'counted with Barbados in 1786' });
    expect(mark('charlotte_amalie', 1773).with).toBe('danish_west_indies');
    expect(mark('paramaribo', 1690).label).toBe('worked out with Suriname for 1690, by Nassy and others');
    // The 20 or 30 Kalinago households of 1791 say nothing of a town, while the count of the island in 1788 does.
    expect(mark('roseau', 1791).label).toBe('counted with Dominica in 1788');
    // The record names New Providence, and Nassau is on it. It names St Vincent too, but Bequia is another island.
    expect(mark('nassau', 1671)).toMatchObject({ with: 'bahamas', label: 'estimated for 1671, New Providence and Eleuthera together' });
    expect(mark('bequia', 1672).state).toBe('none');
  });

  test('an island is never said to be counted with a group unless its own page says so too', () => {
    const groups = new Map<string, Set<string>>();
    for (const { id, built, kind } of data.places) {
      const file = new URL(`place/${id}.json`, DATA);
      if (!built || kind === 'town' || !existsSync(file)) continue;
      groups.set(id, new Set(((JSON.parse(readFileSync(file, 'utf8')) as PlaceFile).countedWith ?? []).map((c) => c.place)));
    }
    const wrong = all.flatMap(({ year, marks }) => marks.filter((m) => m.with !== undefined && groups.has(m.place) && !groups.get(m.place)!.has(m.with)).map((m) => `${m.place} ${year}`));
    expect(wrong).toEqual([]);
  });
});

describe('people: every year of the slider', () => {
  test('one mark for each place active that year; a place that is not built says only that', () => {
    for (const { year, marks } of all) {
      const active = data.places.filter((p) => p.active[0] <= year && year <= p.active[1]);
      expect(marks.map((m) => m.place)).toEqual(active.map((p) => p.id));
      for (const [i, p] of active.entries()) {
        if (p.built) expect(marks[i]!.state).not.toBe('not_built');
        else expect(marks[i]).toEqual({ place: p.id, state: 'not_built', parts: [], label: 'not built yet' });
      }
    }
  });

  test('every figure is a record drawn that year, unchanged, and none is left out', () => {
    const byId = new Map(data.facts.map((f) => [f.id, f]));
    for (const { year, marks } of all) {
      for (const m of marks) {
        if (m.state === 'not_built') continue;
        const shown = figures(m);
        for (const p of shown) {
          const f = byId.get(p.item)!;
          expect(inside(year, f) && f.place === m.place && f.basis !== 'not_people').toBe(true);
          expect([p.group, p.basis, p.value, p.year, p.kind, p.model, p.unit]).toEqual([f.group, f.basis, f.value, f.year, f.kind, f.model, f.unit]);
          expect(p.low <= p.high && p.blur >= 0 && p.blur < 1 && (p.blur > 0) === (p.low < p.high)).toBe(true);
          expect(p.when).toBe(p.year === year ? 'exact' : 'near');
          expect(Math.abs(p.year - year)).toBeLessThanOrEqual(12);
          if (f.warn) expect(p.warn).toContain(f.warn);
        }
        const drawn = data.facts.filter((f) => f.place === m.place && f.basis !== 'not_people' && inside(year, f)).map((f) => f.id);
        expect(shown.map((p) => p.item).sort()).toEqual(drawn.sort());
        const states = { exact: shown.some((p) => p.when === 'exact'), near: shown.length > 0 && shown.every((p) => p.when === 'near') };
        if (m.state === 'exact' || m.state === 'near') expect(states[m.state]).toBe(true);
        else expect([shown, m.total]).toEqual([[], undefined]);
        expect(m.state === 'counted_with').toBe(m.with !== undefined);
        expect(m.label).not.toMatch(/NaN|undefined|null|_/);
      }
    }
  });

  test('a year takes under 5 ms, index and all', async () => {
    const fresh = await loadAtlas(fromDisk);
    const start = performance.now();
    for (const year of YEARS) people.view(fresh, year);
    expect((performance.now() - start) / YEARS.length).toBeLessThan(5);
  });
});

describe('people: made-up rows', () => {
  test('all Black people are not shown beside the enslaved and the free of the same year', () => {
    const [whole, enslaved, free] = [fact({ group: 'african_all', value: 90 }), fact({ group: 'african_enslaved', value: 70 }), fact({ group: 'african_free', value: 20 })];
    const m = markOf(atlasOf([place()], [whole, enslaved, free]), 'isle', 1700);
    expect(m.parts.map((p) => p.group)).toEqual(['african_enslaved', 'african_free']);
  });

  test('all Black people of another year stay, with a caution that they are no further group', () => {
    const whole = fact({ group: 'african_all', value: 90, year: 1695 });
    const m = markOf(atlasOf([place()], [whole, fact({ group: 'african_enslaved', value: 70 })]), 'isle', 1700);
    expect(part(m, 'african_all')?.warn).toBe('This is for all Black people, enslaved and free, so it cannot be added to what is shown beside it for enslaved people.');
    expect(part(markOf(atlasOf([place()], [whole]), 'isle', 1700), 'african_all')?.warn).toBeUndefined();
  });

  test('goods are never people', () => {
    const sugar = fact({ basis: 'not_people', metric: 'sugar_exported', group: 'n/a', unit: 'lb' });
    expect(markOf(atlasOf([place()], [sugar]), 'isle', 1700)).toEqual({ place: 'isle', state: 'none', parts: [], label: 'no record found' });
  });

  test('a record is shown in its drawn years and no others', () => {
    const facts = [fact({ drawn: [[1690, 1695], [1700, 1702]] })];
    expect([1689, 1690, 1695, 1696, 1700, 1702, 1703].map((year) => markOf(atlasOf([place()], facts), 'isle', year).state))
      .toEqual(['none', 'near', 'near', 'none', 'exact', 'near', 'none']);
  });

  test('zero people counted is a record, and is not blurred into NaN', () => {
    expect(markOf(atlasOf([place()], [fact({ value: 0 })]), 'isle', 1700).parts[0]).toMatchObject({ value: 0, low: 0, high: 0, blur: 0 });
  });

  test('a record with an open end is not drawn, and is not called missing', () => {
    const m = markOf(atlasOf([place()], [fact({ value: null, low: 5000 })]), 'isle', 1700);
    expect(m).toEqual({ place: 'isle', state: 'none', parts: [], label: 'a record without a usable number' });
  });

  test('a group that is no record of its own passes the question on, and a ring of groups ends', () => {
    const places = [place({ partOf: 'a' }), place({ id: 'a', name: 'A Islands', page: 'card', partOf: 'b' }), place({ id: 'b', name: 'B', page: 'card', partOf: 'a' })];
    expect(markOf(atlasOf(places, [fact({ place: 'b' })]), 'isle', 1700)).toMatchObject({ state: 'counted_with', with: 'b' });
    expect(markOf(atlasOf(places, []), 'isle', 1700).state).toBe('none');
  });

  test('a place outside its active years has no mark', () => {
    expect(people.view(atlasOf([place({ active: [1600, 1650] })], [fact()]), 1700)).toEqual([]);
  });
});
