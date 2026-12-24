// The short key of a phone names the colour of "others" in the years in which the map paints it, and in no other year.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import { view } from '../../src/map/layers/land.ts';
import { areasOf, colours, groundsOf, othersHold } from '../../src/map/table/ground-of.ts';
import { OTHER } from '../../src/map/table/holders.ts';

const read = (file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8')) as never;
const data = { places: read('places.json'), holdings: read('holdings.json'), areas: read('areas/caribbean.geojson') } as unknown as AtlasData;

it('others hold ground in just the years in which the map is painted in their colour', () => {
  const areas = areasOf(data).features, wrong: string[] = [], years: number[] = [];
  for (let year = 1492; year <= 1804; year += 1) {
    const paint = colours(groundsOf(view(data, year), data, year));
    const painted = areas.some(({ properties }) => paint(properties, 'held').color === OTHER);
    if (painted) years.push(year);
    if (othersHold(data, year) !== painted) wrong.push(`${year}: painted ${painted}`);
  }
  expect(wrong).toEqual([]);
  // The armies of the revolution, Toussaint Louverture's government and Haiti; a year in which only crowns, nations and Maroons held ground.
  for (const year of [1650, 1710, 1801, 1803, 1804]) expect(years).toContain(year);
  for (const year of [1492, 1600, 1788, 1800, 1802]) expect(years).not.toContain(year);
});
