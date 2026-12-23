import { describe, expect, test } from 'vitest';
import { drawable, perYear } from '../../src/model/flows.ts';
import type { Cite, Flow } from '../../src/model/types.ts';

const cite: Cite = {
  item: 'test/flw/001', dossier: 'test', text: 'A made-up flow for testing.',
  sourceIds: ['s1'], verification: 'recalled',
};

function flow(over: Partial<Flow> = {}): Flow {
  return {
    id: 'test/flw/001', good: 'sugar', from: 'barbados', to: 'england', yearFrom: 1700, yearTo: 1700,
    per: 'year', value: 100, unit: 'hogsheads', leg: 'first', legal: 'recorded', kind: 'counted',
    overlap: 'sugar-barbados-england', cite, ...over,
  };
}

const ids = (flows: Flow[]) => flows.map((f) => f.id);

describe('perYear: a period total is spread over its years, both ends included', () => {
  test('captives landed in Barbados, 1676-1700', () => {
    expect(perYear(flow({ per: 'period', yearFrom: 1676, yearTo: 1700, value: 93074 })))
      .toEqual([3722.96, 3722.96]);
  });

  test('a yearly figure is left alone, however long it held', () => {
    expect(perYear(flow({ per: 'year', yearFrom: 1701, yearTo: 1710, value: 500 }))).toEqual([500, 500]);
  });

  test('a period total for a single year is that year', () => {
    expect(perYear(flow({ per: 'period', value: 500 }))).toEqual([500, 500]);
  });

  test('both ends of a range are divided', () => {
    expect(perYear(flow({ per: 'period', yearFrom: 1701, yearTo: 1710, value: null, low: 100, high: 250 })))
      .toEqual([10, 25]);
  });

  test('an unmeasured flow gives null, never zero', () => {
    expect(perYear(flow({ value: null }))).toBeNull();
    expect(perYear(flow({ per: 'period', yearTo: 1710, value: null }))).toBeNull();
  });

  test('a single shipment is not passed off as a yearly trade', () => {
    expect(perYear(flow({ per: 'once' }))).toBeNull();
  });

  test('a period that ends before it starts gives null', () => {
    expect(perYear(flow({ per: 'period', yearFrom: 1710, yearTo: 1700 }))).toBeNull();
  });
});

describe('drawable: one overlap group is drawn once, and legs are kept apart', () => {
  test('a count is preferred, even over a narrower estimate', () => {
    expect(ids(drawable([
      flow({ id: 'a', kind: 'estimated', yearFrom: 1700, yearTo: 1700 }),
      flow({ id: 'b', kind: 'counted', yearFrom: 1690, yearTo: 1710 }),
    ], 1700))).toEqual(['b']);
  });

  test('then the narrower period', () => {
    expect(ids(drawable([
      flow({ id: 'a', yearFrom: 1690, yearTo: 1710 }),
      flow({ id: 'b', yearFrom: 1699, yearTo: 1701 }),
    ], 1700))).toEqual(['b']);
  });

  test('then the lower id, whatever the order given', () => {
    const [one, two] = [flow({ id: 'barbados/flw/002' }), flow({ id: 'barbados/flw/010' })];
    expect(ids(drawable([one, two], 1700))).toEqual(['barbados/flw/002']);
    expect(ids(drawable([two, one], 1700))).toEqual(['barbados/flw/002']);
  });

  test('an estimate and a model rank alike, so the narrower period decides', () => {
    expect(ids(drawable([
      flow({ id: 'a', kind: 'estimated', yearFrom: 1690, yearTo: 1710 }),
      flow({ id: 'b', kind: 'modelled', model: 'SlaveVoyages', yearFrom: 1699, yearTo: 1701 }),
    ], 1700))).toEqual(['b']);
  });

  test('a first shipment and a resale in different groups are both drawn, legs unchanged', () => {
    const first = flow({ id: 'a', leg: 'first' });
    const resale = flow({ id: 'b', leg: 'resale', from: 'england', to: 'hamburg', overlap: 'sugar-england-hamburg' });
    const found = drawable([first, resale], 1700);
    expect(found).toEqual([first, resale]);
    expect(found.map((f) => f.leg)).toEqual(['first', 'resale']);
    expect(found[0]).toBe(first);
  });

  test('one group is one mark, even if it holds two legs', () => {
    expect(drawable([flow({ id: 'a', leg: 'first' }), flow({ id: 'b', leg: 'resale' })], 1700)).toHaveLength(1);
  });

  test('only flows active in the year count, first and last years included', () => {
    const period = flow({ yearFrom: 1676, yearTo: 1700 });
    expect(drawable([period], 1675)).toEqual([]);
    expect(drawable([period], 1676)).toEqual([period]);
    expect(drawable([period], 1700)).toEqual([period]);
    expect(drawable([period], 1701)).toEqual([]);
  });

  test('a better figure from another year does not hide the one for this year', () => {
    expect(ids(drawable([
      flow({ id: 'a', kind: 'counted', yearFrom: 1750, yearTo: 1750 }),
      flow({ id: 'b', kind: 'estimated', yearFrom: 1690, yearTo: 1710 }),
    ], 1700))).toEqual(['b']);
  });

  test('groups keep one order from year to year and whatever the order given', () => {
    const flows = [
      flow({ id: 'a1', overlap: 'A', yearFrom: 1700, yearTo: 1705 }),
      flow({ id: 'b1', overlap: 'B', yearFrom: 1700, yearTo: 1720 }),
      flow({ id: 'a2', overlap: 'A', yearFrom: 1706, yearTo: 1720 }),
    ];
    for (const given of [flows, [...flows].reverse()]) {
      expect(ids(drawable(given, 1705))).toEqual(['a1', 'b1']);
      expect(ids(drawable(given, 1706))).toEqual(['a2', 'b1']);
    }
  });

  test('an unmeasured route is still drawn', () => {
    expect(drawable([flow({ value: null })], 1700)).toHaveLength(1);
  });
});
