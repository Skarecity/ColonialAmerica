// Every shipment of goods that the map's layer names has a line on the map, or stands on the list below with its reason.
import { readFileSync } from 'node:fs';
import { geoContains } from 'd3-geo';
import { expect, it } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import * as trade from '../../src/map/layers/trade.ts';
import { lay } from '../../src/map/kit/ribbon.ts';
import { goodsWays, shipment } from '../../src/map/table/ways.ts';
import { unproject } from '../../src/model/projection.ts';

const json = (file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8'));
const data = { places: json('places.json'), facts: json('facts-map.json'), flows: json('flows.json'), holdings: json('holdings.json'), events: json('events.json'), coverage: json('coverage.json'), areas: json('areas/caribbean.geojson') } as AtlasData;

/** Points along a way as the map draws it, bent through its own. */
const curve = (path: [number, number][]) => lay(path).points.filter((_, i) => i % 3 === 0).map(([x, y]) => unproject(x, y)!);

/** These touch no place of this map. */
const ELSEWHERE = ['rhode_island>west_africa', 'france>northern_europe', 'brazil>portugal', 'denmark>amsterdam'];
/** The source names neither an island nor a port at one end, and the amounts are small. The pages tell of them. */
const NO_PORT = ['martinique_guadeloupe>foreign_caribbean', 'st_vincent>spanish_america', 'bermuda_bahamas>west_indies', 'puerto_rico>foreign_caribbean', 'foreign_caribbean>puerto_rico'];

it('no shipment is left off the map in silence, in any year', () => {
  const missing = new Set<string>();
  for (let year = 1492; year <= 1804; year += 1) for (const { from, to } of trade.view(data, year, null)) if (goodsWays(from, to, data).length === 0) missing.add(`${from}>${to}`);
  expect([...missing].sort()).toEqual([...ELSEWHERE, ...NO_PORT].sort());
});

/** Which crown's islands a name for several stands for, and the groups that they are taken from. */
const HELD_BY: Record<string, [crown: string, groups: string[]]> = {
  british_west_indies: ['england', ['british_west_indies', 'leeward_islands', 'ceded_islands']], leeward_islands: ['england', ['leeward_islands']],
  french_caribbean: ['france', ['french_caribbean', 'martinique_guadeloupe', 'ceded_islands']], martinique_guadeloupe: ['france', ['martinique_guadeloupe']], danish_west_indies: ['denmark', ['danish_west_indies']],
};
const isHeld = (area: string, crown: string, year: number) => data.holdings.rows.some((row) => row.area === area && row.holder === crown && row.level !== 'claimed' && row.from <= year && year <= row.to);

it('a number for several islands comes from those that their crown held, from each by a thin way, and its line sets out where they meet', () => {
  let seen = 0;
  for (let year = 1492; year <= 1804; year += 1) for (const mark of trade.view(data, year, null)) for (const side of ['from', 'to'] as const) {
    const [crown, groups] = HELD_BY[mark[side]] ?? [], { ways: [way], stems } = shipment(mark, data);
    if (!crown || !groups || !way || mark.at?.[side]) continue;
    const record = Math.floor((mark.years[0] + mark.years[1]) / 2);
    const islands = data.places.filter(({ id, kind, partOf }) => kind === 'colony' && groups.includes(partOf!) && !groups.includes(id) && isHeld(id, crown, record) && isHeld(id, crown, year)).map(({ id }) => id);
    expect(mark.ends?.[side], `${mark.id} in ${year}`).toEqual(islands);
    if (mark.id === 'dutch_antilles/flw/015') { expect(stems).toEqual([]); continue; } // from St Eustatius to its neighbours: too short to part
    expect(stems.map(({ place }) => place)).toEqual(islands);
    for (const { place, path } of stems) {
      const out = side === 'from' ? path : path.toReversed(), at = data.places.find(({ id }) => id === place)!;
      expect(Math.hypot(out[0]![0] - at.lon, out[0]![1] - at.lat), `${place} in ${mark.id}`).toBeLessThan(0.8); // Le Cap lies furthest from the middle of its colony
      // It leads to where the line sets out, or to another thin way that does.
      const end = out.at(-1)!, start = side === 'from' ? way[0]! : way.at(-1)!;
      const on = stems.some((other) => other.place !== place && other.path.some((q, i) => { const p = other.path[i - 1]; return p && Math.hypot(end[0] - p[0], end[1] - p[1]) + Math.hypot(end[0] - q[0], end[1] - q[1]) < Math.hypot(p[0] - q[0], p[1] - q[1]) + 1e-6; }));
      expect(on || Math.hypot(end[0] - start[0], end[1] - start[1]) < 1e-6, `${place} in ${mark.id}`).toBe(true);
      seen += 1;
    }
  }
  expect(seen).toBeGreaterThan(1000);
});

it('no island lends its port to a crown that did not hold it: Grenada under France in 1758 and 1780', () => {
  const from = (year: number, id: string) => trade.view(data, year, null).find((mark) => mark.id === id)!.ends!.from!;
  expect(from(1758, 'flow_sugar/flw/015')).not.toContain('grenada'); // the record is of 1769
  expect(from(1769, 'flow_sugar/flw/015')).toContain('grenada');
  expect(from(1780, 'flow_sugar/flw/015')).not.toContain('grenada');
  expect(from(1700, 'flow_sugar/ser/british_sugar_customs_1699_1775/1700')).toEqual(['anguilla', 'antigua', 'barbados', 'barbuda', 'jamaica', 'montserrat', 'nevis', 'st_kitts', 'tortola']);
  // Dutch again in 1802: the record is of 1801, and there is nobody else whose islands it could be.
  expect(from(1802, 'guianas/flw/008')).toEqual(['berbice', 'demerara', 'essequibo']);
});

it('where a source names its islands, the line comes from those alone', () => {
  const end = (year: number, id: string) => { const { at, ends } = trade.view(data, year, null).find((mark) => mark.id === id)!; return at ?? ends; };
  expect(end(1620, 'bermuda_bahamas/flw/002')).toEqual({ from: 'bermuda' });
  expect(end(1729, 'bermuda_bahamas/flw/004')).toEqual({ to: 'bermuda' });
  expect(end(1787, 'bermuda_bahamas/flw/009')).toEqual({ from: 'bahamas' });
  expect(end(1750, 'guianas/flw/006')).toEqual({ from: ['essequibo', 'demerara'] });
  expect(end(1804, 'ceded_islands/flw/010')).toEqual({ from: ['dominica', 'st_vincent', 'grenada', 'tobago'] });
});

it('no thin way runs over land', () => {
  // The test would see land: here is the middle of Jamaica.
  expect(data.areas.features.filter((land) => geoContains(land, [-77.3, 18.15])).length).toBeGreaterThan(0);
  const seen = new Set<string>();
  for (let year = 1492; year <= 1804; year += 1) for (const mark of trade.view(data, year, null)) for (const { place, path } of shipment(mark, data).stems) {
    const key = JSON.stringify(path);
    if (seen.has(key)) continue;
    seen.add(key);
    for (const at of curve(path)) for (const land of data.areas.features) if (geoContains(land, at)) {
      // The coast is drawn coarsely, so a port may lie a little inside its own.
      const home = data.places.find(({ id }) => id === place)!;
      expect(Math.hypot(at[0] - home.lon, at[1] - home.lat), `${mark.id}: from ${place} over ${land.properties.area} at ${at}`).toBeLessThan(0.5);
    }
  }
  expect(seen.size).toBeGreaterThan(20);
});

it('the yearly British sugar has a line from 1699 to 1775, out of the open sea north of the islands', () => {
  for (let year = 1699; year <= 1775; year += 1) {
    const [mark, ...more] = trade.view(data, year, 'sugar').filter(({ from }) => from === 'british_west_indies');
    expect(more).toEqual([]);
    const { ways: [way, ...others], stems } = shipment(mark!, data);
    expect(others).toEqual([]);
    expect(stems.length).toBeGreaterThan(8);
    // North of the last island, clear of the way of the people carried to Jamaica and of the ground of Spain.
    const [lon, lat] = way![0]!;
    expect(lat).toBeGreaterThan(20.5);
    expect(lat).toBeLessThan(22.5);
    expect(lon).toBeGreaterThan(-67);
    expect(lon).toBeLessThan(-63);
    expect(way!.at(-1)![1]).toBeGreaterThan(45);
  }
});
