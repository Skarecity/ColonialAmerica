// Checks research/data/slavevoyages_region_to_dest_by_25yr.json against the totals the SlaveVoyages page
// printed with each table, and against the three tables read separately on an earlier day. The table for
// 1801-1804, the atlas's last years, has its own file and is checked against its printed totals.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Table { selection: string[]; rows: string[][] }
interface Period { period: string; years: [number, number]; embarked: Table; disembarked: Table }
interface RegionToDest { source: string; retrieved: string; available: boolean; notes: string[]; periods: Period[] }
interface Grid { areas: string[]; columns: string[]; body: Map<string, number[]> }

const load = <T>(name: string): T =>
  JSON.parse(readFileSync(join(import.meta.dirname, `../../../research/data/slavevoyages_${name}.json`), 'utf8')) as T;

const people = (cell: string): number => {
  if (!/^\d{1,3}(,\d{3})*$/.test(cell)) throw new Error(`not a printed whole number: "${cell}"`);
  return Number(cell.replaceAll(',', ''));
};

/** Header cells carry their width as "Brazil{5}"; spread each one over the columns it covers. */
const spread = (row: string[]): string[] =>
  row.flatMap((cell) => {
    const [, name = '', width = '1'] = /^(.*?)(?:\{(\d+)\})?$/.exec(cell) ?? [];
    return Array<string>(Number(width)).fill(name);
  });

function grid(table: Table, headerRows: 1 | 2): Grid {
  const areas = spread(table.rows[0] ?? []).slice(1);
  const columns = headerRows === 2 ? (table.rows[1] ?? []).slice(1) : [...areas];
  columns[columns.length - 1] = areas.at(-1) ?? ''; // "Totals" is printed in the first header row only
  const body = new Map(table.rows.slice(headerRows).map(([name = '', ...cells]) => [name, cells.map(people)]));
  if (areas.length !== columns.length || new Set(columns).size !== columns.length) throw new Error('header does not fit');
  if (body.size !== table.rows.length - headerRows) throw new Error('a row name is repeated');
  for (const [name, cells] of body) if (cells.length !== columns.length) throw new Error(`row "${name}" does not fit`);
  return { areas, columns, body };
}

const cell = (g: Grid, row: string, column: string): number => g.body.get(row)?.[g.columns.indexOf(column)] ?? 0;
const regions = (g: Grid): string[] => [...g.body.keys()].filter((name) => name !== 'Totals');
const places = (g: Grid): string[] => g.columns.filter((name) => name !== 'Totals');
const sum = (numbers: number[]): number => numbers.reduce((a, b) => a + b, 0);

/** Every row and column whose cells do not add up to the total printed for it. */
function misfits(g: Grid): string[] {
  const wrong: string[] = [];
  for (const name of g.body.keys()) {
    const added = sum(places(g).map((place) => cell(g, name, place)));
    if (added !== cell(g, name, 'Totals')) wrong.push(`row ${name}: ${added}, printed ${cell(g, name, 'Totals')}`);
  }
  for (const column of g.columns) {
    const added = sum(regions(g).map((region) => cell(g, region, column)));
    if (added !== cell(g, 'Totals', column)) wrong.push(`column ${column}: ${added}, printed ${cell(g, 'Totals', column)}`);
  }
  return wrong;
}

const file = load<RegionToDest>('region_to_dest_by_25yr');
const lastYears = load<RegionToDest>('region_to_dest_1801_1804');
const landedByPlace = grid(load<Table>('dest_by_25yr'), 2);
const embarkedByRegion = grid(load<Table>('origin_by_25yr'), 1);
const readPeriods = (f: RegionToDest) => f.periods.map((p) => ({
  period: p.period, years: p.years, embarked: grid(p.embarked, 2), landed: grid(p.disembarked, 2),
}));
const read = readPeriods(file);
const selections = (p: Period): string[][] => [p.embarked.selection, p.disembarked.selection];
const BOTH_READINGS = ['Only embarked', 'Only disembarked'].map((cells) =>
  ['Embarkation regions', 'Specific disembarkation regions', cells]);

describe('SlaveVoyages: African region to destination, by 25-year period', () => {
  it('covers 1501-1800 in twelve periods, each read once for people embarked and once for people landed', () => {
    expect(file.available).toBe(true);
    expect(file.periods.map((p) => p.years)).toEqual(Array.from({ length: 12 }, (_, i) => [1501 + 25 * i, 1525 + 25 * i]));
    for (const p of file.periods) {
      expect(p.period).toBe(p.years.join('-'));
      expect(selections(p)).toEqual(BOTH_READINGS);
    }
  });

  describe.each(read)('$period', ({ period, embarked, landed }) => {
    it.each([['embarked', embarked], ['landed', landed]] as const)('%s: rows and columns add up to the printed totals', (_, g) => {
      expect(misfits(g)).toEqual([]);
      expect(cell(g, 'Totals', 'Totals')).toBeGreaterThan(0);
    });

    it('has the same regions and destinations in both tables', () => {
      expect(landed.areas).toEqual(embarked.areas);
      expect(landed.columns).toEqual(embarked.columns);
      expect([...landed.body.keys()]).toEqual([...embarked.body.keys()]);
    });

    it('people landed, summed over regions, equal slavevoyages_dest_by_25yr.json at every destination', () => {
      // The page leaves out a destination with no figures in the period; the older table prints it as 0.
      const added = landedByPlace.columns.map((column) => [column, sum(regions(landed).map((r) => cell(landed, r, column)))]);
      expect(added).toEqual(landedByPlace.columns.map((column) => [column, cell(landedByPlace, period, column)]));
      for (const [i, place] of landed.columns.entries())
        expect(landedByPlace.areas[landedByPlace.columns.indexOf(place)], place).toBe(landed.areas[i]);
    });

    it('people embarked, summed over destinations, equal slavevoyages_origin_by_25yr.json for every region', () => {
      const added = embarkedByRegion.columns.map((region) => [region, sum(places(embarked).map((p) => cell(embarked, region, p)))]);
      expect(added).toEqual(embarkedByRegion.columns.map((region) => [region, cell(embarkedByRegion, period, region)]));
      expect(regions(embarked).filter((region) => !embarkedByRegion.columns.includes(region))).toEqual([]);
    });
  });

  it('gives 457,612 people landed in Barbados, 1626-1775', () => {
    const inside = read.filter((p) => p.years[0] >= 1626 && p.years[1] <= 1775);
    expect(sum(inside.map((p) => cell(p.landed, 'Totals', 'Barbados')))).toBe(457_612);
  });

  // "Embarked minus landed" cannot be read as deaths at sea in these cells: the page itself shows more people
  // landed than embarked, or people embarked and nobody landed. A new one means a misread table.
  it('has only the eleven known cells where embarked and landed do not fit together', () => {
    const odd = read.flatMap(({ period, embarked, landed }) =>
      regions(embarked).flatMap((region) =>
        places(embarked).flatMap((place) => {
          const [on, off] = [cell(embarked, region, place), cell(landed, region, place)];
          return off > on || (on > 0 && off === 0) ? [`${period} ${region} > ${place}: ${on}, ${off}`] : [];
        })));
    expect(odd).toEqual([
      '1651-1675 Senegambia and off-shore Atlantic > Martinique: 35, 39',
      '1701-1725 Gold Coast > Africa: 202, 0',
      '1726-1750 Senegambia and off-shore Atlantic > Dutch Guianas: 352, 0',
      '1726-1750 Sierra Leone > Guadeloupe: 63, 72',
      '1726-1750 Windward Coast > Antigua: 149, 0',
      '1751-1775 Bight of Benin > Antigua: 1449, 2597',
      '1751-1775 Bight of Biafra > French Caribbean unspecified: 1752, 1977',
      '1751-1775 Sierra Leone > Dominica: 2391, 3055',
      '1751-1775 Windward Coast > Africa: 211, 0',
      '1776-1800 Bight of Benin > South-east Brazil: 230, 257',
      '1776-1800 Senegambia and off-shore Atlantic > Africa: 335, 0',
    ]);
  });
});

describe('SlaveVoyages: African region to destination, 1801-1804', () => {
  const [last] = readPeriods(lastYears);
  if (!last) throw new Error('the 1801-1804 file has no table');
  const { embarked, landed } = last;

  it('holds one table for 1801-1804, read once for people embarked and once for people landed', () => {
    expect(lastYears).toMatchObject({ source: file.source, available: true });
    expect(lastYears.periods.map((p) => [p.period, p.years])).toEqual([['1801-1804', [1801, 1804]]]);
    expect(lastYears.periods.flatMap(selections)).toEqual(BOTH_READINGS);
  });

  it.each([['embarked', embarked, 364_560], ['landed', landed, 325_030]] as const)(
    '%s: rows and columns add up to the printed totals', (_, g, total) => {
      expect(misfits(g)).toEqual([]);
      expect(cell(g, 'Totals', 'Totals')).toBe(total);
    });

  it('has the same regions and destinations in both tables, all of them known from the 25-year tables', () => {
    expect([landed.areas, landed.columns, [...landed.body.keys()]]).toEqual([embarked.areas, embarked.columns, [...embarked.body.keys()]]);
    expect(regions(embarked).filter((region) => !embarkedByRegion.columns.includes(region))).toEqual([]);
    for (const [i, place] of landed.columns.entries())
      expect(landedByPlace.areas[landedByPlace.columns.indexOf(place)], place).toBe(landed.areas[i]);
  });

  it('never shows more people landed than embarked, or people embarked and nobody landed', () => {
    const odd = regions(embarked).flatMap((region) => places(embarked).filter((place) => {
      const [on, off] = [cell(embarked, region, place), cell(landed, region, place)];
      return off > on || (on > 0 && off === 0);
    }).map((place) => `${region} > ${place}`));
    expect(odd).toEqual([]);
  });
});
