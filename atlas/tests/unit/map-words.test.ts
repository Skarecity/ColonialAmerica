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
  const mark = markOf('barbados', 1629), { total } = mark, drawn = pieces(mark), sum = (key: 'low' | 'high') => drawn.reduce((all, piece) => all + piece[key], 0);
  expect(drawn.map(({ part }) => part)).toEqual(['enslaved', 'undivided']);
  expect([sum('low'), sum('high')]).toEqual([total!.low, total!.high]);
  expect(drawn[1]!.kind).toBe(total!.kind);
  expect(livedOf(mark)).toContain('of them not divided in the record');
});

it('fills a block up from the total of another year only where a whole side of the people is left out, and never beyond a total', () => {
  let filled = 0;
  for (const year of YEARS) for (const mark of people.view(data, year)) {
    const { total } = mark, parts = mark.parts.filter(({ basis }) => basis === 'people'), drawn = pieces(mark);
    if (!parts.length || drawn.length <= parts.length) continue;
    if (parts.some((part) => part.year !== total!.year)) {
      const rest = drawn.find((piece) => piece.part === 'undivided' && piece.kind === 'modelled')!, groups = parts.map(({ group }) => group);
      expect(rest, `${mark.place} ${year}`).toMatchObject({ away: true, year: total!.year });
      expect(groups.some((group) => /^african_(enslaved|all)$/.test(group)) && groups.some((group) => /^(european|other)$/.test(group)), `${mark.place} ${year}`).toBe(false);
      expect(rest.high + parts.reduce((all, { low }) => all + low, 0), `${mark.place} ${year}`).toBeLessThanOrEqual(total!.high * 1.005);
      filled += 1;
      continue;
    }
    expect(drawn.reduce((all, { high }) => all + high, 0), `${mark.place} ${year}`).toBe(Math.max(total!.high, parts.reduce((all, { high }) => all + high, 0)));
  }
  // The block of Santo Domingo once showed 14,000 enslaved people in 1788, and not one more of the 60,962 people counted there in 1782.
  expect(pieces(markOf('santo_domingo', 1788))).toEqual([
    { part: 'enslaved', low: 12000, high: 14000, kind: 'estimated', year: 1785, away: true }, { part: 'undivided', low: 47000, high: 49000, kind: 'modelled', year: 1782, away: true }]);
  expect(livedOf(markOf('santo_domingo', 1788))).toBe('12,000 to 14,000 enslaved people; 60,962 people in all, of another year, which leaves 47,000 to 49,000 not divided in these records. Estimated for 1785, counted in 1782.');
  // The total of Cuba is of 1755 and its count of enslaved people of 1763.
  expect(pieces(markOf('cuba', 1758)).map(({ part, high }) => [part, high])).toEqual([['enslaved', 32000], ['undivided', 118000]]);
  // The groups of 1765 are everyone in Puerto Rico in that year, so the greater count of 1772 fills nothing up.
  expect(pieces(markOf('puerto_rico', 1769)).map(({ year }) => year)).toEqual([1765, 1765]);
  expect(filled).toBeGreaterThan(20);
});

it('tells of the people landed where the table names no island or port', () => {
  expect(withoutLine(sceneAt(data, 1650, null), data)).toMatch(/from 1626 to 1650: .*Other Spanish lands around the Caribbean \(52,804\)/);
  expect(withoutLine(sceneAt(data, 1650, null), data)).not.toMatch(/Brazil|Bahia|Europe/);
  expect(withoutLine(sceneAt(data, 1492, null), data)).toBe('');
});

it('says of every number whom it counts, in plain words', () => {
  // The free people of the Maroon towns are not those of the rest of Jamaica.
  expect(livedOf(markOf('jamaica', 1788))).toBe('about 250,000 enslaved people; about 10,000 free people of colour; about 1,300 free people of colour (only the Maroon towns); about 30,000 white people (with soldiers and seamen); about 291,400 people (with soldiers and seamen). Estimated for 1787 and 1791.');
  // What goes for all of them is said once.
  expect(livedOf(markOf('guadeloupe', 1790))).toMatch(/^92,545 enslaved people; [^()]*\. Counted in 1790, with its dependent islands\.$/);
  expect(livedOf(markOf('dominica', 1803))).toContain('20 to 30 Native households');
  expect(livedOf(markOf('demerara', 1794))).toContain('12,559 enslaved people on tax lists');
  for (let year = 1492; year <= 1804; year += 1) for (const mark of people.view(data, year)) {
    const text = livedOf(mark);
    expect(text, `${mark.place} ${year}`).not.toMatch(/ of (white|Native|enslaved)\b|enslaved and free,|undefined|\bnull\b/);
    // Two numbers for the same group never stand side by side without a word on the difference.
    const same = [...mark.parts, ...(mark.total ? [mark.total] : [])].map((part) => `${part.group} ${part.basis} ${part.scope ?? ''}`);
    expect(new Set(same).size, `${mark.place} ${year}: ${text}`).toBe(same.length);
  }
});
