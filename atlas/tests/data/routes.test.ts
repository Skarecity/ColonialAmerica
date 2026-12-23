// Holds the lines on the map against the compiled files they are drawn from. What is expected is worked out here again, from the files.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAtlas } from '../../src/data/load.ts';
import * as trade from '../../src/map/layers/trade.ts';
import type { RouteMark } from '../../src/map/marks.ts';
import type { MapFlow, PageData, Span, TradeFile } from '../../src/model/data.ts';

const folder = join(import.meta.dirname, '../../public/data');
const read = (file: string): string => readFileSync(join(folder, file), 'utf8');
const data = await loadAtlas((address) => Promise.resolve(new Response(read(address.replace('./data/', '')))));
const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);
const within = (year: number, spans: Span[]): boolean => spans.some(([from, to]) => from <= year && year <= to);

describe('goods', () => {
  const PEOPLE = ['captives', 'native_captives', 'migrants', 'deported'];
  const rows = data.flows.flows.filter((flow) => !PEOPLE.includes(flow.good));
  const row = new Map(rows.map((flow) => [flow.id, flow]));
  const parents = new Map(data.places.map(({ id, partOf }) => [id, partOf]));
  const isIn = (place: string | undefined, group: string): boolean => place !== undefined && (parents.get(place) === group || isIn(parents.get(place), group));

  /** Every item that a flow already counts, as the pages say. */
  const holds = new Map<string, string[]>();
  for (const kind of ['place', 'trade']) {
    for (const file of readdirSync(join(folder, kind))) {
      for (const flow of (JSON.parse(read(`${kind}/${file}`)) as PageData).flows) if (flow.holds) holds.set(flow.id, flow.holds);
    }
  }

  function tonnesAYear(flow: MapFlow): [number, number] | 'unknown' {
    if (!flow.tonnes || flow.per === 'once') return 'unknown';
    const years = flow.per === 'period' ? flow.yearTo - flow.yearFrom + 1 : 1;
    return [flow.tonnes[0] / years, flow.tonnes[1] / years];
  }

  it('every year shows the rows drawn in it, and nothing else, with their own numbers', () => {
    for (const year of YEARS) {
      const marks = trade.view(data, year, null);
      expect(marks.map((mark) => mark.item).sort(), String(year)).toEqual(rows.filter((flow) => within(year, flow.drawn)).map((flow) => flow.id).sort());
      for (const mark of marks) {
        const flow = row.get(mark.item)!;
        expect(mark).toMatchObject({
          good: flow.good, from: flow.from, to: flow.to, years: [flow.yearFrom, flow.yearTo], kind: flow.kind, leg: flow.leg, legal: flow.legal,
          when: year >= flow.yearFrom && year <= flow.yearTo ? 'exact' : 'near', width: tonnesAYear(flow),
        });
        expect(mark.warn).toBe(flow.warn);
        expect(mark.model).toBe(flow.model);
      }
    }
  });

  it('prints the figure and the unit of the row, and no label has a hole in it', () => {
    for (const year of YEARS) {
      for (const mark of trade.view(data, year, null)) {
        const flow = row.get(mark.item)!;
        const figures = [flow.value, flow.low, flow.high].filter((n) => typeof n === 'number');
        expect(figures.length).toBeGreaterThan(0);
        for (const figure of figures) expect(mark.amount.replaceAll(',', '')).toContain(String(figure));
        expect(mark.amount).toContain(flow.unit.split(', ')[0]);
        expect(mark.label).toContain(mark.amount);
        expect(mark.label).not.toMatch(/NaN|null|undefined|Infinity|_|\b0 /);
        expect(mark.label.includes('This figure is from'), mark.label).toBe(mark.when === 'near');
        // The map prints the label and nothing else, so the record's caution has to be in it.
        expect(mark.label.endsWith(flow.warn ?? '.'), mark.label).toBe(true);
      }
    }
  });

  it('names one island or one kind of a good only where the flow’s own name or the passage behind the figure does', () => {
    const passages = new Map<string, string>();
    for (const file of readdirSync(join(folder, 'place')).map((name) => `place/${name}`).concat('trade/flow_sugar.json')) {
      for (const { id, cite, warn } of (JSON.parse(read(file)) as PageData).flows) passages.set(id, `${cite.text} ${cite.evidence ?? ''} ${warn ?? ''}`);
    }
    const said = { 'Puerto Rico alone': /Puerto Rico|San Juan|O.Reilly/, 'Bermuda alone': /Bermuda/, Rum: /\brum\b/i, Molasses: /molasses/i, Syrup: /syrup/i };
    let checked = 0;
    const sorted = /-(puerto_rico|bermuda|rum|molasses)$/;
    // The rum of the Leeward Islands has its kind in its name, and is held against its passage all the same.
    for (const flow of rows.filter(({ id, overlap }) => !sorted.test(overlap) || id === 'leeward_islands/flw/009')) {
      const label = trade.view(data, flow.drawn[0]![0], flow.good).find((mark) => mark.item === flow.id)!.label.split(':')[0]!;
      for (const [words, passage] of Object.entries(said)) {
        // A line that ends at Puerto Rico itself names that one island as much as the words in brackets do.
        const isIsland = words === 'Puerto Rico alone' && [flow.from, flow.to].includes('puerto_rico');
        if (!isIsland && !label.replace('Smuggled ', '').toLowerCase().startsWith(`${words} from`.toLowerCase()) && !label.includes(`(${words})`)) continue;
        expect(passages.get(flow.id), flow.id).toMatch(passage);
        checked += 1;
      }
    }
    expect(checked).toBe(13);
  });

  it('no two lines are of one overlap group, and none already holds another', () => {
    for (const year of YEARS) {
      const marks = trade.view(data, year, null);
      const groups = marks.map((mark) => row.get(mark.item)!.overlap);
      expect(new Set(groups).size, String(year)).toBe(groups.length);
      expect(new Set(marks.map((mark) => mark.id)).size).toBe(marks.length);
      const shown = new Set(marks.map((mark) => mark.item));
      for (const mark of marks) expect((holds.get(mark.item) ?? []).filter((id) => shown.has(id)), `${year} ${mark.item}`).toEqual([]);
    }
  });

  it('a group of islands never stands beside the same shipment of one of its islands', () => {
    // One coast under two names: the thirteen colonies of British North America became the United States.
    const coast = ['british_north_america', 'united_states'];
    const meets = (a: string, b: string): boolean => a === b || isIn(a, b) || isIn(b, a) || (coast.includes(a) && coast.includes(b));
    // Rum and molasses share one good, but a line of the one never counts the other.
    const kind = (mark: RouteMark): string => /^(?:Smuggled )?(rum|molasses) from /i.exec(mark.label)?.[1]?.toLowerCase() ?? '';
    const unlike = (a: RouteMark, b: RouteMark): boolean => kind(a) !== '' && kind(b) !== '' && kind(a) !== kind(b);
    for (const year of YEARS) {
      const marks = trade.view(data, year, null);
      for (const group of marks) {
        const doubled = marks.filter((one) => one.good === group.good && one.leg === group.leg && isIn(one.from, group.from) && meets(one.to, group.to) && !unlike(one, group));
        expect(doubled.map((one) => one.item), `${year} ${group.item}`).toEqual([]);
      }
    }
  });

  describe('sugar, held against trade/flow_sugar.json', () => {
    const file = JSON.parse(read('trade/flow_sugar.json')) as TradeFile;
    const own = new Map(file.flows.filter((flow) => flow.good === 'sugar').map((flow) => [flow.id, flow]));

    it('every line taken from that file has its figure, unit and weight', () => {
      const seen = new Set<string>();
      for (const year of YEARS) {
        for (const mark of trade.view(data, year, 'sugar').filter(({ item }) => item.startsWith('flow_sugar/'))) {
          const flow = own.get(mark.item)!;
          expect(mark.width).toEqual(tonnesAYear(flow as MapFlow));
          expect(mark.amount.startsWith((flow.value ?? flow.low)!.toLocaleString('en-GB'))).toBe(true);
          seen.add(mark.item);
        }
      }
      expect(seen.size).toBeGreaterThan(8);
    });

    it('all the British islands to Britain, year by year from 1699 to 1775', () => {
      const { rows: table } = (JSON.parse(readFileSync(join(folder, '../../../research/dossiers/flow_sugar.json'), 'utf8')) as { series: { british_sugar_customs_1699_1775: { rows: { year: number; imported_cwt: number }[] } } }).series.british_sugar_customs_1699_1775;
      expect(table.map(({ year }) => year)).toEqual(Array.from({ length: 77 }, (_, i) => 1699 + i));
      const british = (place: string): boolean => place === 'british_west_indies' || isIn(place, 'british_west_indies');
      for (const { year, imported_cwt: cwt } of table) {
        const lines = trade.view(data, year, 'sugar').filter((mark) => mark.leg === 'first' && mark.to === 'england' && british(mark.from));
        expect(lines.map((mark) => mark.item)).toEqual([`flow_sugar/ser/british_sugar_customs_1699_1775/${year}`]);
        const [line] = lines;
        expect(line).toMatchObject({ from: 'british_west_indies', years: [year, year], when: 'exact', kind: 'counted' });
        expect(line!.amount).toContain(cwt.toLocaleString('en-GB'));
        expect(line!.label).toMatch(/all the British islands together\. Legal trade only\./);
        expect(line!.label).toContain(year < 1755 ? 'Until 1754 for England alone, without Scotland.' : 'From 1755 Scotland is counted too.');
        // A hundredweight of 112 lb is 50.80 kg.
        for (const width of line!.width as [number, number]) expect(Math.abs(width / (cwt * 0.05080235) - 1)).toBeLessThan(0.0001);
      }
      // The run never lends its figure to a year it does not have.
      for (const year of [1698, 1776]) expect(trade.view(data, year, 'sugar').filter(({ item }) => item.includes('/ser/british_sugar'))).toEqual([]);
    });
  });

  it('takes under 3 ms for any year', () => {
    for (const year of YEARS) trade.view(data, year, null);
    const times = YEARS.map((year) => {
      const runs = Array.from({ length: 5 }, () => {
        const start = performance.now();
        trade.view(data, year, null);
        return performance.now() - start;
      });
      // The middle of five runs, so that another program on the machine cannot decide the result.
      return runs.sort((a, b) => a - b)[2]!;
    });
    expect(Math.max(...times)).toBeLessThan(3);
  });
});
