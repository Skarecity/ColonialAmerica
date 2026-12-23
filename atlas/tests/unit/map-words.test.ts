// What the map says of its lines and blocks, in every year: the name of a line, the people a record does not divide, and those without a line.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import { withoutLine } from '../../src/map/AboutPage.tsx';
import * as people from '../../src/map/layers/people.ts';
import { titleOf } from '../../src/map/layers/trade.ts';
import type { RouteMark } from '../../src/map/marks.ts';
import { sceneAt } from '../../src/map/scene.ts';
import { linesOf } from '../../src/map/table/lines.ts';
import { pieces } from '../../src/map/table/marks.ts';
import { livedOf } from '../../src/map/table/words.ts';

const json = (file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8'));
const data = { places: json('places.json'), facts: json('facts-map.json'), flows: json('flows.json'), holdings: json('holdings.json'), events: json('events.json'), coverage: json('coverage.json'), areas: json('areas/caribbean.geojson') } as AtlasData;
const YEARS = Array.from({ length: 313 }, (_, i) => 1492 + i);
const markOf = (place: string, year: number) => people.view(data, year).find((mark) => mark.place === place)!;

it('names a line of goods as its page does, and never calls Native captives "sold on"', () => {
  let [goods, native] = [0, 0];
  for (const year of YEARS) for (const { trade, mark, name } of linesOf(sceneAt(data, year, null), data, true, false).lines) {
    if (trade === 'goods') { goods += 1; expect(name).toBe(titleOf(mark as RouteMark)); }
    else if ((mark as { who?: string }).who === 'native_captives') { native += 1; expect(name).toMatch(/^Native people taken captive, from .+ to .+/); }
  }
  expect(goods).toBeGreaterThan(1000);
  expect(native).toBeGreaterThan(0);
});

it('draws those whom a total of the same year has beside its groups as not divided, with its own range, and says so', () => {
  const mark = markOf('santo_domingo', 1785), { total } = mark, drawn = pieces(mark), sum = (key: 'low' | 'high') => drawn.reduce((all, piece) => all + piece[key], 0);
  expect(drawn.map(({ part }) => part)).toEqual(['enslaved', 'undivided']);
  expect([sum('low'), sum('high')]).toEqual([total!.low, total!.high]);
  expect(drawn[1]!.kind).toBe(total!.kind);
  expect(livedOf(mark)).toContain('of them not divided in the record');
});

it('never fills a block up from the total of another year, and never beyond the total of its own', () => {
  for (const year of YEARS) for (const mark of people.view(data, year)) {
    const { total } = mark, parts = mark.parts.filter(({ basis }) => basis === 'people'), drawn = pieces(mark);
    if (!parts.length || drawn.length <= parts.length) continue;
    expect(new Set([...parts, total!].map((part) => part.year)).size, `${mark.place} ${year}`).toBe(1);
    expect(drawn.reduce((all, { high }) => all + high, 0), `${mark.place} ${year}`).toBe(Math.max(total!.high, parts.reduce((all, { high }) => all + high, 0)));
  }
  // The total of Cuba is of 1755 and its count of enslaved people of 1763.
  expect(pieces(markOf('cuba', 1758)).map(({ part }) => part)).toEqual(['enslaved']);
});

it('tells of the people landed where the table names no island or port', () => {
  expect(withoutLine(sceneAt(data, 1650, null), data)).toMatch(/from 1626 to 1650: .*Other Spanish lands around the Caribbean \(52,804\)/);
  expect(withoutLine(sceneAt(data, 1650, null), data)).not.toMatch(/Brazil|Bahia|Europe/);
  expect(withoutLine(sceneAt(data, 1492, null), data)).toBe('');
});
