// Every shipment of goods that the map's layer names has a line on the map, or stands on the list below with its reason.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import * as trade from '../../src/map/layers/trade.ts';
import { goodsWays } from '../../src/map/table/ways.ts';

const json = (file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8'));
const data = { places: json('places.json'), facts: json('facts-map.json'), flows: json('flows.json'), holdings: json('holdings.json'), events: json('events.json'), coverage: json('coverage.json'), areas: json('areas/caribbean.geojson') } as AtlasData;

/** These touch no place of this map. */
const ELSEWHERE = ['rhode_island>west_africa', 'france>northern_europe', 'brazil>portugal', 'denmark>amsterdam'];
/** The source names neither an island nor a port at one end, and the amounts are small. The pages tell of them. */
const NO_PORT = ['martinique_guadeloupe>foreign_caribbean', 'st_vincent>spanish_america', 'bermuda_bahamas>west_indies', 'spanish_america>jamaica', 'puerto_rico_trinidad>foreign_caribbean', 'foreign_caribbean>puerto_rico_trinidad'];

it('no shipment is left off the map in silence, in any year', () => {
  const missing = new Set<string>();
  for (let year = 1492; year <= 1804; year += 1) for (const { from, to } of trade.view(data, year, null)) if (goodsWays(from, to, data).length === 0) missing.add(`${from}>${to}`);
  expect([...missing].sort()).toEqual([...ELSEWHERE, ...NO_PORT].sort());
});

it('the yearly British sugar has a line from 1699 to 1775, out of the open sea and not from one island or among the captives', () => {
  for (let year = 1699; year <= 1775; year += 1) {
    const [mark, ...more] = trade.view(data, year, 'sugar').filter(({ from }) => from === 'british_west_indies');
    expect(more).toEqual([]);
    const [way, ...others] = goodsWays(mark!.from, mark!.to, data);
    expect(others).toEqual([]);
    // Between Hispaniola and Puerto Rico, north of the way of the people carried to Jamaica.
    const [lon, lat] = way![0]!;
    expect(Math.abs(lon + 67.7)).toBeLessThan(0.3);
    expect(lat).toBeGreaterThan(16.9);
    expect(lat).toBeLessThan(17.5);
    expect(way!.at(-1)![1]).toBeGreaterThan(45);
  }
});
