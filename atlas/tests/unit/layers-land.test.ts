// Checks what the land layer gives the map: against the real compiled files, and against small made-up rows for the edge cases.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { geoBounds, geoContains } from 'd3-geo';
import { describe, expect, test } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import * as land from '../../src/map/layers/land.ts';
import * as mainland from '../../src/map/layers/mainland.ts';
import type { LandMark } from '../../src/map/marks.ts';
import type { Holding, PlaceRow } from '../../src/model/data.ts';

const root = join(import.meta.dirname, '../..');
const read = <T>(path: string): T => JSON.parse(readFileSync(join(root, path), 'utf8')) as T;

/** The land layer reads only these three files. */
const atlas = (parts: Pick<AtlasData, 'places' | 'holdings' | 'areas'>): AtlasData => ({
  facts: [], events: [], flows: { flows: [] } as unknown as AtlasData['flows'], coverage: { first: 1492, last: 1804, facts: [], flows: [], events: [] }, ...parts,
});
const data = atlas({
  places: read('public/data/places.json'), holdings: read('public/data/holdings.json'), areas: read('public/data/areas/caribbean.geojson'),
});
const drawn = read<mainland.Drawn>('style-frames/kit/areas-1788.geojson');

const FIRST = 1492;
const LAST = 1804;
const YEARS = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i);
const AREAS = data.areas.features.map((f) => f.properties.area);
const rows = data.holdings.rows;
const byYear = new Map(YEARS.map((year) => [year, land.view(data, year)]));

const isHeld = (m: LandMark): boolean => m.level !== 'claimed';
const at = (area: string, year: number): LandMark[] => byYear.get(year)!.filter((m) => m.area === area);
const heldAt = (area: string, year: number): LandMark => at(area, year).find(isHeld)!;
const claimsAt = (area: string, year: number): (string | null)[] => at(area, year).filter((m) => !isHeld(m)).map((m) => m.holder).sort();
const rowsAt = (area: string, year: number): Holding[] => rows.filter((r) => r.area === area && r.from <= year && year <= r.to);

describe('land: every area in every year', () => {
  test('has exactly one holder, or a stated none or unknown', () => {
    const wrong = YEARS.flatMap((year) => AREAS.filter((area) => at(area, year).filter(isHeld).length !== 1).map((area) => `${area} ${year}`));
    expect(wrong).toEqual([]);
    expect(YEARS.flatMap((year) => byYear.get(year)!.filter((m) => (m.holder === null) !== ['none', 'unknown'].includes(m.holderKind)))).toEqual([]);
  });

  test('says what the record says: its holders, claims, notes and items, and nothing else', () => {
    const wrong: string[] = [];
    for (const year of YEARS) for (const area of AREAS) {
      const [now, mark] = [rowsAt(area, year), heldAt(area, year)];
      const solid = now.filter((r) => r.level !== 'claimed');
      const words = solid.filter((r) => r.holder !== 'none' && r.holder !== 'unknown').map((r) => land.nameOf(data, r.holder, year).name);
      const fits = solid.some((r) => r.level === mark.level && (r.holder === mark.holder || r.holder === mark.holderKind))
        && (mark.shared === true) === solid.length > 1
        && words.every((word) => mark.label.includes(word))
        && solid.every((r) => mark.note.includes(r.note))
        && [...mark.cites].sort().join() === [...new Set(solid.flatMap((r) => r.cites))].sort().join()
        && claimsAt(area, year).join() === now.filter((r) => r.level === 'claimed').map((r) => r.holder).sort().join();
      if (!fits) wrong.push(`${area} ${year}`);
    }
    expect(wrong).toEqual([]);
  });

  test('draws documented ground firm, inferred soft, claimed dashed, and a line drawn by hand never firm', () => {
    const edge = (m: LandMark): string => (m.level === 'claimed' ? 'dashed' : m.level === 'inferred' || m.approximate ? 'soft' : 'firm');
    expect([...byYear.values()].flat().filter((m) => m.edge !== edge(m))).toEqual([]);
    const byHand = new Set(data.areas.features.filter((f) => f.properties.approximate).map((f) => f.properties.area));
    expect([...byYear.values()].flat().filter((m) => byHand.has(m.area) !== (m.approximate === true))).toEqual([]);
    expect(heldAt('st_vincent_windward', 1788)).toMatchObject({ holder: 'garifuna', level: 'documented', edge: 'soft', approximate: true });
    expect(heldAt('barbados', 1788)).toMatchObject({ holder: 'england', level: 'documented', edge: 'firm' });
  });

  test('knows every holder that is no place by name, and never guesses its kind', () => {
    const ids = new Set(data.places.map((p) => p.id));
    const texts = [...new Set(rows.map((r) => r.holder))].filter((h) => !ids.has(h) && h !== 'none' && h !== 'unknown');
    expect(texts.sort()).toEqual(Object.keys(land.NO_PLACE).sort());
    expect(rows.filter((r) => ids.has(r.holder) && land.nameOf(data, r.holder, r.from).kind === 'other')).toEqual([]);
  });

  test('takes under 5 ms for one call, the first call on newly loaded files included', () => {
    const time = (from: AtlasData, year: number): number => {
      const start = performance.now();
      land.view(from, year);
      return performance.now() - start;
    };
    const at = (share: number, times: number[]): number => times.sort((a, b) => a - b)[Math.floor(share * times.length)]!;
    // Each copy is new to the layer, so its first call makes the index. The middle one of nine, because other work on the machine can stop any single call.
    expect(at(0.5, Array.from({ length: 9 }, () => time({ ...data }, 1788)))).toBeLessThan(5);
    // The best of three for each year, for the same reason.
    expect(at(0.95, YEARS.map((year) => Math.min(time(data, year), time(data, year), time(data, year))))).toBeLessThan(5);
  });
});

describe('land: who is named, and how', () => {
  test('Dominica in 1700 is held by the Kalinago and only claimed by France and England', () => {
    expect(heldAt('dominica', 1700)).toMatchObject({
      holder: 'kalinago', holderKind: 'nation', holderName: 'the Kalinago', level: 'documented', edge: 'firm', label: 'Dominica: held by the Kalinago',
    });
    expect(claimsAt('dominica', 1700)).toEqual(['england', 'france']);
    expect(at('dominica', 1700).find((m) => m.holder === 'france')).toMatchObject({ edge: 'dashed', label: 'Dominica: claimed but not held by France' });
  });

  test('says England before 1707 and Britain from 1707', () => {
    expect(heldAt('barbados', 1706)).toMatchObject({ holder: 'england', holderKind: 'empire', holderName: 'England', label: 'Barbados: held by England' });
    expect(heldAt('barbados', 1707)).toMatchObject({ holder: 'england', holderKind: 'empire', holderName: 'Britain', label: 'Barbados: held by Britain' });
  });

  test('names both holders of shared ground', () => {
    expect(heldAt('st_kitts', 1650)).toMatchObject({ holder: 'england', shared: true, label: 'St Kitts: held partly by England and partly by France' });
    expect(heldAt('dominica', 1788)).toMatchObject({ holder: 'england', shared: true, label: 'Dominica: held partly by Britain and probably partly by the Kalinago' });
    expect(heldAt('suriname', 1600).label).toBe('Suriname: probably held partly by the Kali’na, partly by the Lokono and partly by the Warao');
    expect(heldAt('barbados', 1650).shared).toBeUndefined();
  });

  test('puts first the holder that is documented, and of two such the one that had been there longer', () => {
    expect(heldAt('st_kitts', 1624)).toMatchObject({ holder: 'kalinago', holderKind: 'nation', shared: true });
    expect(heldAt('aruba', 1788)).toMatchObject({ holder: 'netherlands', shared: true });
  });

  test('but puts first the one that held most of the ground, where the notes say so', () => {
    const most: [area: string, from: number, to: number, holder: string, kind: LandMark['holderKind']][] = [
      ['berbice', 1763, 1763, 'Berbice rebels', 'other'],
      ['cuba', 1511, 1514, 'taino', 'nation'],
      ['grenada', 1795, 1795, 'Insurgents led by Julien Fédon', 'other'],
      ['guadeloupe', 1635, 1640, 'kalinago', 'nation'],
      ['jamaica', 1655, 1659, 'england', 'empire'],
      ['saint_domingue', 1802, 1802, 'france', 'empire'],
      ['saint_domingue', 1803, 1803, 'Armies of the war of independence', 'other'],
      ['santo_domingo', 1493, 1503, 'taino', 'nation'],
      ['st_john', 1733, 1733, 'Amina rebels', 'other'],
      ['st_lucia', 1794, 1794, 'england', 'empire'],
      ['st_vincent', 1795, 1795, 'garifuna', 'nation'],
      // A post of sixty men, and later settlements, on ground that three nations held.
      ['suriname', 1492, 1649, 'kalina', 'nation'],
      ['trinidad', 1591, 1699, 'Native nations of Trinidad', 'nation'],
    ];
    for (const [area, from, to, holder, holderKind] of most) for (let year = from; year <= to; year++) {
      expect({ year, ...heldAt(area, year) }).toMatchObject({ year, area, holder, holderKind, shared: true });
    }
    expect(heldAt('berbice', 1763).label).toBe('Berbice: held partly by the Berbice rebels and partly by the Netherlands');
    expect(heldAt('suriname', 1632).label).toBe('Suriname: held probably partly by the Kali’na, probably partly by the Lokono, probably partly by the Warao and partly by England');
  });

  test('keeps one holder first on St Kitts in all the years when it was divided', () => {
    const divided = YEARS.filter((year) => year >= 1626 && heldAt('st_kitts', year).shared);
    expect([divided[0], divided.at(-1), divided.length]).toEqual([1626, 1701, 61]);
    expect(divided.filter((year) => heldAt('st_kitts', year).holder !== 'england')).toEqual([]);
  });

  test('every such choice made by hand is about a row of shared ground that the record still has', () => {
    const shared = new Set(rows.filter((r) => r.shared).map((r) => `${r.area} ${r.from} ${r.holder}`));
    expect([...land.LEAD].filter((row) => !shared.has(row))).toEqual([]);
  });

  test('spells names as the notes beside them do', () => {
    expect(heldAt('cuba', 1500).label).toBe('Cuba: held by the Taíno');
    const words = [...[...byYear.values()].flat(), ...mainland.view(drawn, data, 1788).map((g) => g.mark)].flatMap((m) => [m.label, m.name, m.holderName, m.note]);
    expect(words.filter((text) => /'|Taino/.test(text))).toEqual([]);
  });

  test('calls Maroon communities maroon, and gives holders that are no place the kind that is true of them', () => {
    const kind = (area: string, year: number): string => heldAt(area, year).holderKind;
    for (const town of ['accompong', 'moore_town', 'trelawny_town', 'charles_town_maroons', 'bahoruco']) expect([town, kind(town, 1788)]).toEqual([town, 'maroon']);
    expect(kind('accompong', 1670)).toBe('maroon');
    expect([kind('trinidad', 1550), kind('aruba', 1500), kind('barbados', 1500)]).toEqual(['nation', 'nation', 'nation']);
    expect([kind('tobago', 1650), kind('st_croix', 1655), kind('new_providence', 1710), kind('saint_domingue', 1804)]).toEqual(['other', 'other', 'other', 'other']);
    expect(heldAt('st_croix', 1655)).toMatchObject({ holder: 'Knights of Malta', holderName: 'the Knights of Malta' });
  });

  test('keeps "nobody lived here" apart from "no record says who held it"', () => {
    expect(heldAt('bermuda', 1550)).toMatchObject({ holder: null, holderKind: 'none', label: 'Bermuda: nobody lived here' });
    expect(heldAt('caicos', 1700).label).toBe('The Caicos Islands: probably nobody lived here after the Lucayan people were taken');
    for (const island of ['caicos', 'eleuthera', 'new_providence', 'turks_islands']) for (const year of [1520, 1521, 1640]) {
      expect(heldAt(island, year)).toMatchObject({ holder: null, holderName: 'nobody' });
      expect(heldAt(island, year).label).toMatch(/: probably nobody lived here after the Lucayan people were taken$/);
    }
    expect(heldAt('barbuda', 1650)).toMatchObject({ holder: null, holderKind: 'unknown', label: 'Barbuda: no record says who held it' });
    // In the year a place was emptied, people had lived there until then.
    expect(heldAt('anguilla', 1689).label).toBe('Anguilla: nobody lived here by the end of the year');
    expect([...byYear.values()].flat().filter((m) => m.holderKind === 'unknown' && !m.label.endsWith('no record says who held it'))).toEqual([]);
  });

  test('says nobody lived there only where the note of the row bears it out', () => {
    const row = (r: Holding): string => `${r.area} ${r.from}`;
    const none = rows.filter((r) => r.holder === 'none');
    const silent = none.filter((r) => !heldAt(r.area, r.to).label.includes('nobody lived here'));
    // Settlers on two islands of the Bahamas, an island "largely empty", a town burned but not said to be left, and woodcutters on St Croix.
    expect(silent.map(row).sort()).toEqual(['bahamas 1520', 'barbados 1541', 'new_providence 1684', 'st_croix 1695']);
    expect(silent.filter((r) => !heldAt(r.area, r.to).label.endsWith('no record says who held it'))).toEqual([]);
    // Every other row, read one by one. A new row must be read too before the map may call the place empty.
    expect(none.filter((r) => !silent.includes(r)).map(row).sort()).toEqual([
      'anguilla 1689', 'bermuda 1492', 'caicos 1520', 'cayman_islands 1492', 'eleuthera 1520', 'new_providence 1520', 'st_barthelemy 1656',
      'st_martin_french 1690', 'st_martin_french 1745', 'tobago 1667', 'tobago 1673', 'tortuga 1655', 'turks_islands 1520',
    ]);
  });
});

describe('land: made-up rows', () => {
  const place = (id: string, kind: PlaceRow['kind'], name: string, partOf?: string): PlaceRow => ({
    id, name, kind, lon: 0, lat: 0, page: 'card', active: [1492, 1804], built: true, ...(partOf && { partOf }),
  });
  const row = (holder: string, from: number, to: number, over: Partial<Holding> = {}): Holding => ({
    area: 'isle', holder, from, to, level: 'documented', note: `Note on ${holder} ${from}.`, cites: [`test/${holder}/${from}`], ...over,
  });
  const made = (list: Holding[], approximate?: true): AtlasData => atlas({
    places: [place('england', 'partner', 'England'), place('france', 'partner', 'France'), place('kalinago', 'nation', 'Kalinago'), place('town', 'nation', 'Town Maroons', 'maroons')],
    holdings: { rows: list, cites: {}, pages: {} },
    areas: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { area: 'isle', name: 'The Isle', ...(approximate && { approximate }) }, geometry: { type: 'Polygon', coordinates: [] } }] },
  });
  const both = (list: Holding[], year: number): LandMark[][] => [land.view(made(list), year), land.view(made([...list].reverse()), year)];

  test('where two rows meet in one year, the row that begins in it wins, whatever the order', () => {
    const list = [row('kalinago', 1492, 1650), row('france', 1650, 1700)];
    for (const marks of both(list, 1650)) expect(marks.map((m) => [m.holder, m.shared])).toEqual([['france', undefined]]);
    for (const marks of both(list, 1649)) expect(marks.map((m) => m.holder)).toEqual(['kalinago']);
  });

  test('unless both are shared', () => {
    const list = [row('kalinago', 1492, 1650, { shared: true }), row('france', 1650, 1700, { shared: true })];
    for (const marks of both(list, 1650)) expect(marks.map((m) => [m.holder, m.shared, m.label])).toEqual([['kalinago', true, 'The Isle: held partly by the Kalinago and partly by France']]);
  });

  test('a row of its own that ends when shared ground begins gives way to it, and the other way round', () => {
    const begins = [row('kalinago', 1492, 1650), row('england', 1650, 1660, { shared: true }), row('france', 1650, 1660, { shared: true })];
    for (const marks of both(begins, 1650)) expect(marks[0]!.label).toMatch(/^The Isle: held partly by (England and partly by France|France and partly by England)$/);
    const ends = [row('england', 1640, 1650, { shared: true }), row('france', 1640, 1650, { shared: true }), row('kalinago', 1650, 1700)];
    for (const marks of both(ends, 1650)) expect(marks.map((m) => m.label)).toEqual(['The Isle: held by the Kalinago']);
  });

  test('one mark for each claim, never two by one claimant, and none by the holder', () => {
    const list = [
      row('kalinago', 1492, 1650), row('england', 1650, 1700), row('england', 1600, 1650, { level: 'claimed' }),
      row('france', 1600, 1650, { level: 'claimed' }), row('france', 1650, 1700, { level: 'claimed' }),
    ];
    for (const marks of both(list, 1650)) expect(marks.map((m) => [m.holder, m.level, m.edge, m.cites])).toEqual([['england', 'documented', 'firm', ['test/england/1650']], ['france', 'claimed', 'dashed', ['test/france/1650']]]);
    for (const marks of both(list, 1649)) expect(marks.map((m) => `${m.holder} ${m.level}`).sort()).toEqual(['england claimed', 'france claimed', 'kalinago documented']);
  });

  test('a claim to ground drawn by hand stays dashed, so that it never looks held', () => {
    const marks = land.view(made([row('town', 1650, 1700), row('england', 1650, 1700, { level: 'claimed' })], true), 1660);
    expect(marks.map((m) => [m.holderKind, m.edge, m.approximate])).toEqual([['maroon', 'soft', true], ['empire', 'dashed', true]]);
  });

  test('a holder it does not know is printed as it stands, and "none" is not called empty until its note was read', () => {
    expect(land.view(made([row('A new company', 1650, 1700)]), 1660)[0]).toMatchObject({ holder: 'A new company', holderKind: 'other', label: 'The Isle: held by A new company' });
    expect(land.view(made([row('none', 1650, 1700)]), 1660)[0]).toMatchObject({ holder: null, holderKind: 'none', label: 'The Isle: no record says who held it' });
  });

  test('draws nothing for a year without a row', () => {
    expect(land.view(made([row('france', 1650, 1700)]), 1649)).toEqual([]);
  });
});

describe('mainland: ground the compiled record lacks', () => {
  const ids = (year: number): string[] => mainland.view(drawn, data, year).map((g) => g.mark.area).sort();
  const markOf = (id: string, year = 1788): LandMark => mainland.view(drawn, data, year).find((g) => g.mark.area === id)!.mark;

  test('is drawn for 1776 to 1800 only', () => {
    expect(mainland.YEARS).toEqual([1776, 1800]);
    expect(YEARS.filter((year) => ids(year).length > 0)).toEqual(YEARS.filter((year) => year >= 1776 && year <= 1800));
  });

  test('is, in 1788, all and only the ground that no compiled area covers', () => {
    const areas = data.areas.features.map((f) => ({ f, box: geoBounds(f) }));
    const covered = ([lon, lat]: [number, number]): boolean =>
      areas.some(({ f, box: [[w, s], [e, n]] }) => lon >= w && lon <= e && lat >= s && lat <= n && geoContains(f, [lon, lat]));
    /** The share of a shape that the compiled areas cover, from points spread evenly over it. */
    const share = (f: mainland.Drawn['features'][number]): number => {
      const [[w, s], [e, n]] = geoBounds(f);
      const steps = Array.from({ length: 16 }, (_, i) => (i + 0.5) / 16);
      const inside = steps.flatMap((x) => steps.map((y): [number, number] => [w + x * (e - w), s + y * (n - s)])).filter((p) => geoContains(f, p));
      return inside.filter(covered).length / inside.length;
    };
    expect(ids(1788)).toEqual(drawn.features.filter((f) => share(f) < 0.5).map((f) => f.properties.id).sort());
    expect(ids(1788)).toHaveLength(19);
  });

  test('keeps the holder, level and note of the file, and says so where it gives no source', () => {
    const noteOf = (id: string, note: string): string => (id === 'margarita' ? 'Shown as Spanish in these years. No source for that has been recorded here yet.' : note.replaceAll("'", '’'));
    for (const { mark, geometry, place } of mainland.view(drawn, data, 1788)) {
      const { properties, geometry: shape } = drawn.features.find((f) => f.properties.id === mark.area)!;
      // The file calls Margarita documented, but nobody has recorded the document.
      const level = mark.area === 'margarita' ? 'inferred' : properties.level;
      expect({ ...mark, place }).toMatchObject({
        place: properties.place, holder: properties.holder === 'britain' ? 'england' : properties.holder, holderKind: properties.holderKind, level, note: noteOf(properties.id, properties.note),
        edge: { documented: 'firm', inferred: 'soft', claimed: 'dashed' }[level], cites: [],
      });
      expect(geometry).toBe(shape);
      expect(mark.note).not.toBe('');
    }
  });

  test('says in words who held it, and that a crown held only part of what it claimed', () => {
    expect(markOf('wayuu').label).toBe('The homeland of the Wayuu: held by the Wayuu; how far it reached is our reading');
    expect(markOf('saramaka')).toMatchObject({ holderKind: 'maroon', holderName: 'the Saramaka' });
    expect(markOf('kalina')).toMatchObject({ holder: 'kalina', shared: true });
    expect(markOf('kalina').label).toContain('held partly by the Kali’na, partly by the Lokono and partly by the Warao');
    expect(markOf('margarita')).toMatchObject({ level: 'inferred', edge: 'soft', label: 'Margarita: held by Spain' });
    expect(markOf('new_granada-claim').label).toBe('New Granada: claimed by Spain, which held only part of it');
    expect(markOf('belize')).toMatchObject({ holder: 'england', holderName: 'Britain', label: 'Belize: worked by British wood-cutters, on land that stayed Spanish by treaty' });
  });

  test('leaves out what was not yet, or no longer, so', () => {
    // East Florida was British until July 1784. The British cut wood as far as the Sibun only under the convention of 1786.
    expect([1783, 1784].map((year) => ids(year).includes('florida-claim'))).toEqual([false, true]);
    expect([1785, 1786].map((year) => ids(year).includes('belize'))).toEqual([false, true]);
    // The claim behind a Dutch colony is not drawn as Dutch in years when the record has the colony in British or French hands.
    const dutch = (id: string): number[] => YEARS.filter((year) => ids(year).includes(id));
    for (const river of ['essequibo', 'demerara', 'berbice']) {
      expect(dutch(`${river}-claim`)).toEqual(YEARS.filter((y) => (y >= 1776 && y <= 1780) || (y >= 1784 && y <= 1795)));
    }
    expect(dutch('suriname-claim')).toEqual(YEARS.filter((y) => y >= 1776 && y <= 1798));
    expect(dutch('cayenne-claim')).toEqual(YEARS.filter((y) => y >= 1776 && y <= 1800));
  });

  test('loads the file it is drawn from', async () => {
    expect(await mainland.load()).toEqual(drawn);
  });
});
