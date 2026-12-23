// Checks the lines on the map against the real compiled files.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAtlas } from '../../src/data/load.ts';
import { landingsAt, moved, routesTo, view } from '../../src/map/layers/crossings.ts';
import type { PlaceFile } from '../../src/model/data.ts';
import { itemsOf } from '../../src/pages/SourceDrawer.tsx';

const folder = join(import.meta.dirname, '../../public/data');
const data = await loadAtlas(async (address) => new Response(readFileSync(join(folder, address.replace('./data/', '')))));
const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);
const { periods } = data.flows.crossings;
const sum = (numbers: (number | null | undefined)[]) => numbers.reduce<number>((total, n) => total + (n ?? 0), 0);
const ocean = (year: number) => view(data, year).filter((mark) => mark.leg === 'ocean');
const onward = (year: number) => view(data, year).filter((mark) => mark.leg === 'onward');
const nameOf = (id: string) => data.places.find((place) => place.id === id)!.name;

const partsOfAfrica = (period: (typeof periods)[number], id: string) => period.routes.filter((route) => route.to === id).length;
/** Totals of the dead that one impossible cell of the table bends: see the eleven cells in slavevoyages.test.ts. */
const BENT = ['french_caribbean_unspecified-1751', 'africa-1751', 'africa-1776'];
const bears = (period: (typeof periods)[number], id: string) => partsOfAfrica(period, id) > 1 && !BENT.includes(`${id}-${period.years[0]}`);

describe('people taken across the ocean', () => {
  it('gives no number of dead that rests on one part of Africa alone', () => {
    const single = periods.flatMap((period) => period.destinations.filter((d) => d.landed > 0 && partsOfAfrica(period, d.id) === 1).map((d) => ({ year: period.years[0], id: d.id })));
    expect(single.length).toBeGreaterThan(40);
    for (const { year, id } of single) {
      const mark = ocean(year).find((m) => m.to === id)!;
      expect('died' in mark).toBe(false);
      expect(mark.label).toContain('too unsure here to say how many died');
      expect(landingsAt(data, year, id)[0]!.died).toBeUndefined();
    }
  });

  it('nor one that a cell with more people landed than put aboard, or with none landed, would bend', () => {
    for (const [id, year] of [['french_caribbean_unspecified', 1760], ['africa', 1760], ['africa', 1790]] as const) {
      const mark = ocean(year).find((m) => m.to === id)!;
      expect('died' in mark).toBe(false);
      expect(mark.landed).toBeGreaterThan(0);
      expect(mark.label).toContain('too unsure here to say how many died');
      expect(landingsAt(data, year, id)[0]!.died).toBeUndefined();
    }
  });

  it('lands 457,612 people in Barbados from 1626 to 1775', () => {
    const marks = [1626, 1675, 1690, 1725, 1740, 1775].flatMap((year) => ocean(year).filter((mark) => mark.places.includes('barbados')));
    expect(marks).toHaveLength(6);
    expect(sum(marks.map((mark) => mark.landed))).toBe(457612);
  });

  it('draws sums that equal the table in every period, on its first and last year alike', () => {
    for (const period of periods) {
      for (const year of period.years) {
        const marks = ocean(year);
        // The average is not drawn where slavery had been ended in law by then. Nothing else is left out.
        const out = period.destinations.filter(({ stopped }) => stopped && stopped[0] <= year && year <= stopped[1]);
        expect(out.map(({ id }) => id).sort()).toEqual(year === 1800 ? ['french_guiana', 'guadeloupe', 'saint_domingue'] : year === 1801 ? ['guadeloupe'] : []);
        expect(sum(marks.map((mark) => mark.landed))).toBe(period.landed - sum(out.map((d) => d.landed)));
        expect(marks.map((mark) => mark.died)).toEqual(period.destinations.filter((d) => d.landed > 0 && !out.includes(d)).map((d) => (bears(period, d.id) ? d.died : undefined)));
        for (const mark of marks) {
          expect(mark.years).toEqual(period.years);
          expect(mark.perYear! * (period.years[1] - period.years[0] + 1)).toBeCloseTo(mark.landed!, 6);
        }
      }
    }
  });

  it('draws nobody where the table has no period', () => {
    expect(ocean(1492)).toEqual([]);
    expect(ocean(1500)).toEqual([]);
    expect(landingsAt(data, 1500, null)).toEqual([]);
  });

  it('says on every line that it is SlaveVoyages’ model, and never a count', () => {
    for (const year of YEARS) {
      for (const mark of ocean(year)) {
        expect([mark.kind, mark.model, mark.from, mark.item]).toEqual(['modelled', 'SlaveVoyages', 'africa', 'slavevoyages/estimates']);
        expect(mark.warn).toContain('Nobody counted these people one by one');
        expect(mark.label).toContain('SlaveVoyages');
        expect(mark.landed).toBeGreaterThan(0);
      }
    }
  });

  it('names every place of a joint figure and credits none alone', () => {
    const joint = YEARS.flatMap(ocean).filter((mark) => mark.places.length > 1);
    expect(new Set(joint.map((mark) => mark.to))).toEqual(new Set(['trinidad_tobago', 'montserrat_nevis', 'gulf_states', 'british_guiana']));
    for (const mark of joint) {
      // The table's own name may be narrower than the atlas's: "Louisiana, lower Mississippi and Florida together".
      for (const place of mark.places) expect(mark.label).toContain(nameOf(place).split(' and ')[0]);
      expect(mark.label.split(':')[0]).toMatch(/ and /);
      expect(mark.places).not.toContain(mark.to);
    }
  });

  it('gives the parts of Africa for one destination, landed only and never deaths', () => {
    for (const period of periods) {
      for (const destination of period.destinations) {
        const routes = routesTo(data, period.years[0], destination.id);
        expect(sum(routes.map((route) => route.landed))).toBe(destination.landed);
        for (const route of routes) {
          expect('died' in route).toBe(false);
          expect(route.label).not.toMatch(/died|deaths/);
          expect([route.leg, route.kind, route.model, route.to]).toEqual(['ocean', 'modelled', 'SlaveVoyages', destination.id]);
          expect(route.places).toEqual(destination.places);
        }
      }
    }
    expect(routesTo(data, 1500, 'barbados')).toEqual([]);
    expect(routesTo(data, 1510, 'barbados')).toEqual([]);
  });

  it('finds a joint figure from either place, and keeps two figures for one place apart', () => {
    expect(landingsAt(data, 1790, 'tobago').map((landing) => landing.id)).toEqual(['trinidad_tobago']);
    expect(landingsAt(data, 1750, 'spanish_america').map((landing) => landing.id)).toEqual(['other_spanish_americas', 'spanish_circum_caribbean']);
  });

  it('adds up the parts of Africa to the whole table', () => {
    for (const period of periods) {
      const [all] = landingsAt(data, period.years[0], null);
      expect([all!.landed, all!.died]).toEqual([period.landed, period.died]);
      expect(sum(all!.regions.map((region) => region.landed))).toBe(period.landed);
    }
  });
});

describe('people sold on', () => {
  const flows = data.flows.flows;

  it('shows each record of captives in its own years, as its own leg, with its own model', () => {
    for (const flow of flows.filter((f) => f.good === 'captives' || f.good === 'native_captives')) {
      const year = flow.drawn[0]![0];
      const mark = onward(year).find((m) => m.item === flow.id)!;
      expect(mark.years).toEqual([flow.yearFrom, flow.yearTo]);
      expect(mark.when).toBe(year < flow.yearFrom || year > flow.yearTo ? 'near' : 'exact');
      expect([mark.kind, mark.model, mark.warn, mark.who]).toEqual([flow.kind, flow.model, flow.warn, flow.good]);
      expect(mark.died).toBeUndefined();
      expect(mark.label).toContain(String(flow.yearFrom));
    }
  });

  it('never puts one into a landing total', () => {
    const items = new Set(YEARS.flatMap(onward).map((mark) => mark.item));
    expect(items.size).toBeGreaterThan(14);
    expect(YEARS.flatMap(ocean).filter((mark) => items.has(mark.item))).toEqual([]);
  });

  it('has its passage in the file of the place that the record starts from', () => {
    for (const flow of flows.filter((f) => f.good === 'captives' || f.good === 'native_captives')) {
      const file = JSON.parse(readFileSync(join(folder, `place/${flow.from}.json`), 'utf8')) as PlaceFile;
      expect(itemsOf(file, null).get(flow.id)?.cite.sourceIds.length).toBeGreaterThan(0);
    }
  });

  it('gives a yearly record no invented total, and a total its average', () => {
    const yearly = onward(1772).find((mark) => mark.item === 'saint_domingue/flw/008')!;
    expect([yearly.landed, yearly.perYear]).toEqual([null, 5000]);
    expect(yearly.label).toContain('about 5,000 captive people a year sold on');
    const total = onward(1665).find((mark) => mark.item === 'dutch_antilles/flw/007')!;
    expect([total.landed, total.perYear]).toEqual([3600, 720]);
  });

  it('does not say that everyone put aboard one fleet was landed', () => {
    const fleet = onward(1495).find((mark) => mark.item === 'taino_kalinago/flw/002')!;
    expect([fleet.who, fleet.landed, fleet.perYear]).toEqual(['native_captives', null, null]);
    expect(fleet.label).toContain('500 Native people');
  });
});

describe('people who moved, and people sent away', () => {
  it('are never among captives', () => {
    const captives = new Set(YEARS.flatMap((year) => view(data, year)).map((mark) => mark.item));
    const others = YEARS.flatMap((year) => moved(data, year));
    expect(others.filter((mark) => captives.has(mark.item))).toEqual([]);
    expect(new Set(others.map((mark) => mark.item))).toEqual(new Set(data.flows.flows.filter((f) => f.good === 'migrants' || f.good === 'deported').map((f) => f.id)));
    expect(new Set(others.map((mark) => mark.who))).toEqual(new Set(['migrants', 'deported']));
  });

  it('says who escaped, who was moved by force, and who moved', () => {
    const labels = new Map(YEARS.flatMap((year) => moved(data, year)).map((mark) => [mark.item, mark.label]));
    for (const item of ['danish_west_indies/flw/007', 'maroons/flw/002']) expect(labels.get(item)).toContain(' people who escaped from slavery, ');
    expect(labels.get('maroons/flw/001')).toContain('about 300 people a year who escaped from slavery');
    expect(labels.get('guianas/flw/012')).toContain('about 50 people moved by force');
    expect(labels.get('bermuda_bahamas/flw/011')).toContain('1,458 people who moved');
  });

  it('writes no id, empty number or missing word in any label', () => {
    for (const year of YEARS) {
      const routes = periods.find((p) => year === p.years[0])?.destinations.flatMap((d) => routesTo(data, year, d.id)) ?? [];
      for (const { label } of [...view(data, year), ...moved(data, year), ...routes]) expect(label).not.toMatch(/_|NaN|null|undefined|\b0 people/);
    }
  });

  it('gives every mark of a year its own id', () => {
    for (const year of YEARS) {
      const ids = [...view(data, year), ...moved(data, year)].map((mark) => mark.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
