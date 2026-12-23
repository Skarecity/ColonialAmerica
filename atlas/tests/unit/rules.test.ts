import { describe, expect, test } from 'vitest';
import { nearest, range, segments } from '../../src/model/rules.ts';
import type { Cite, Fact } from '../../src/model/types.ts';

const cite: Cite = {
  item: 'test/obs/001', dossier: 'test', text: 'A made-up figure for testing.',
  sourceIds: ['s1'], verification: 'recalled',
};

let made = 0;
function fact(over: Partial<Fact> = {}): Fact {
  made += 1;
  return {
    id: `test/obs/${String(made).padStart(3, '0')}`, place: 'barbados', scope: 'whole',
    group: 'african_enslaved', basis: 'people', metric: 'population', year: 1773,
    value: 1000, unit: 'people', kind: 'counted', cite, ...over,
  };
}

/** Each line as [first year, last year, style], easy to compare. */
const lines = (facts: Fact[]) => segments(facts).map((s) => [s.from.year, s.to.year, s.style]);

describe('nearest: show a close record with its own year, or say there is none', () => {
  test('a record two years off is near, not exact', () => {
    expect(nearest([{ year: 1773 }, { year: 1786 }], 1788))
      .toMatchObject({ state: 'near', item: { year: 1786 }, gap: 2 });
  });

  test('a record of the year itself is exact', () => {
    expect(nearest([{ year: 1773 }, { year: 1786 }], 1773))
      .toEqual({ state: 'exact', item: { year: 1773 }, gap: 0 });
  });

  test('Barbados in 1500 has no record', () => {
    expect(nearest([{ year: 1627 }], 1500)).toEqual({ state: 'none' });
    expect(nearest([], 1500)).toEqual({ state: 'none' });
  });

  test('a tie goes to the earlier record, whatever the order', () => {
    const earlier = { state: 'near', item: { year: 1780 }, gap: 5 };
    expect(nearest([{ year: 1780 }, { year: 1790 }], 1785)).toEqual(earlier);
    expect(nearest([{ year: 1790 }, { year: 1780 }], 1785)).toEqual(earlier);
  });

  test('12 years is near and 13 is not, on either side', () => {
    expect(nearest([{ year: 1700 }], 1712)).toMatchObject({ state: 'near', gap: 12 });
    expect(nearest([{ year: 1700 }], 1688)).toMatchObject({ state: 'near', gap: 12 });
    expect(nearest([{ year: 1700 }], 1713)).toEqual({ state: 'none' });
    expect(nearest([{ year: 1700 }], 1687)).toEqual({ state: 'none' });
  });

  test('the reach can be narrowed', () => {
    expect(nearest([{ year: 1700 }], 1705, 4)).toEqual({ state: 'none' });
  });

  test('hands back the very record it was given', () => {
    const record = fact({ year: 1786 });
    const found = nearest([record], 1788);
    expect(found.state !== 'none' && found.item).toBe(record);
  });
});

describe('range: a band when the evidence is a band, nothing when there is no number', () => {
  test('a range with no single value stays a range', () => {
    expect(range({ value: null, low: 8.4e6, high: 112e6 })).toEqual([8.4e6, 112e6]);
  });

  test('no number at all is null, never zero', () => {
    expect(range({ value: null })).toBeNull();
  });

  test('a single value is a band of no width', () => {
    expect(range({ value: 68548 })).toEqual([68548, 68548]);
  });

  test('a recorded zero is a figure, not a gap', () => {
    expect(range({ value: 0 })).toEqual([0, 0]);
  });

  test('a value with a range keeps the range', () => {
    expect(range({ value: 53.9e6, low: 43e6, high: 65e6 })).toEqual([43e6, 65e6]);
  });

  test('"at least" with no upper figure is not passed off as exact', () => {
    expect(range({ value: null, low: 5000 })).toBeNull();
    expect(range({ value: null, high: 5000 })).toBeNull();
  });

  test('a null bound read from JSON counts as missing', () => {
    const row = JSON.parse('{ "value": 100, "low": null, "high": null }');
    expect(range(row)).toEqual([100, 100]);
    expect(range({ ...row, value: null })).toBeNull();
  });

  test('broken numbers never reach a chart', () => {
    expect(range({ value: NaN })).toBeNull();
    expect(range({ value: null, low: 10, high: 5 })).toBeNull();
  });
});

describe('segments: join two figures only when they counted the same thing', () => {
  test('two counts 13 years apart are joined by a solid line', () => {
    const [from, to] = [fact({ year: 1773 }), fact({ year: 1786 })];
    expect(segments([from, to])).toEqual([{ from, to, style: 'solid' }]);
  });

  test.each(['estimated', 'modelled'] as const)('%s on either side makes the line dashed', (kind) => {
    expect(lines([fact({ year: 1773, kind }), fact({ year: 1786 })])).toEqual([[1773, 1786, 'dashed']]);
    expect(lines([fact({ year: 1773 }), fact({ year: 1786, kind })])).toEqual([[1773, 1786, 'dashed']]);
    expect(lines([fact({ year: 1773, kind }), fact({ year: 1786, kind })])).toEqual([[1773, 1786, 'dashed']]);
  });

  test('30 years apart is joined and 31 is not', () => {
    expect(lines([fact({ year: 1700 }), fact({ year: 1730 })])).toEqual([[1700, 1730, 'solid']]);
    expect(lines([fact({ year: 1700 }), fact({ year: 1731 })])).toEqual([]);
  });

  test.each([
    ['place', { place: 'jamaica' }],
    ['scope', { scope: 'eleven parishes' }],
    ['basis', { basis: 'fighting_men' }],
    ['group', { group: 'european' }],
    ['metric', { metric: 'baptisms' }],
    ['unit', { unit: 'people over 7' }],
  ] satisfies [string, Partial<Fact>][])('a different %s is never joined', (_name, change) => {
    expect(lines([fact({ year: 1773 }), fact({ year: 1786, ...change })])).toEqual([]);
  });

  test('two currencies are never joined', () => {
    const money = { basis: 'not_people', group: 'n/a', metric: 'exports' } as const;
    expect(lines([
      fact({ ...money, year: 1770, unit: 'pounds sterling' }),
      fact({ ...money, year: 1775, unit: 'livres tournois' }),
    ])).toEqual([]);
  });

  test('figures from two different models are never joined', () => {
    const by = (model: string, year: number) => fact({ kind: 'modelled', model, year });
    expect(lines([by('Model A', 1770), by('Model A', 1780), by('Model B', 1790)]))
      .toEqual([[1770, 1780, 'dashed']]);
  });

  test('lines run between neighbours in time, whatever the order given', () => {
    const given = [fact({ year: 1786 }), fact({ year: 1757 }), fact({ year: 1773 })];
    expect(lines(given)).toEqual([[1757, 1773, 'solid'], [1773, 1786, 'solid']]);
    expect(given.map((f) => f.year)).toEqual([1786, 1757, 1773]);
  });

  test('mixed series are untangled and nothing runs past the last record', () => {
    expect(lines([
      fact({ year: 1773 }), fact({ year: 1773, group: 'european' }),
      fact({ year: 1786 }), fact({ year: 1786, group: 'european' }),
    ])).toEqual([[1773, 1786, 'solid'], [1773, 1786, 'solid']]);
    expect(lines([fact({ year: 1773 })])).toEqual([]);
    expect(lines([])).toEqual([]);
  });

  test('a figure with only a range can be joined; one with no number cannot', () => {
    expect(lines([
      fact({ year: 1645, value: null, low: 5680, high: 6400, kind: 'estimated' }),
      fact({ year: 1650, value: null }),
      fact({ year: 1655 }),
    ])).toEqual([[1645, 1655, 'dashed']]);
  });

  test('when a year has a count and an estimate, the line goes through the count', () => {
    const count = fact({ year: 1773, value: 68548 });
    const found = segments([
      fact({ year: 1757 }), fact({ year: 1773, value: 90000, kind: 'estimated' }), count, fact({ year: 1786 }),
    ]);
    expect(found).toHaveLength(2);
    expect(found[0]?.to).toBe(count);
    expect(found[1]?.from).toBe(count);
  });

  test('rival figures for one year stay points: no line picks a side or skips over them', () => {
    expect(lines([
      fact({ year: 1760 }),
      fact({ year: 1769, value: 133000, kind: 'estimated' }),
      fact({ year: 1769, value: 310000, kind: 'estimated' }),
      fact({ year: 1780 }), fact({ year: 1790 }),
    ])).toEqual([[1780, 1790, 'solid']]);
  });

  test('the same figure recorded twice for one year is not a quarrel', () => {
    expect(lines([fact({ year: 1773 }), fact({ year: 1773 }), fact({ year: 1786 })]))
      .toEqual([[1773, 1786, 'solid']]);
  });
});
