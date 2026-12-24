import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { loadAtlas, type AtlasData } from '../../src/data/load.ts';
import * as people from '../../src/map/layers/people.ts';
import type { PeopleMark, PeoplePart } from '../../src/map/marks.ts';
import type { MapFact, PlaceFile, PlaceRow } from '../../src/model/data.ts';

const DATA = new URL('../../public/data/', import.meta.url);
const fromDisk = async (address: string): Promise<Response> => new Response(readFileSync(new URL(address.replace('./data/', ''), DATA)));

let data: AtlasData;
const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);
/** Every mark of every year, made once. */
let all: { year: number; marks: PeopleMark[] }[];
beforeAll(async () => {
  data = await loadAtlas(fromDisk);
  all = YEARS.map((year) => ({ year, marks: people.view(data, year) }));
});

const markOf = (from: AtlasData, place: string, year: number): PeopleMark => {
  const marks = people.view(from, year).filter((m) => m.place === place);
  expect(marks).toHaveLength(1);
  return marks[0]!;
};
const mark = (place: string, year: number): PeopleMark => markOf(data, place, year);
const part = (m: PeopleMark, group: string, basis = 'people'): PeoplePart | undefined => m.parts.find((p) => p.group === group && p.basis === basis);
const figures = (m: PeopleMark): PeoplePart[] => (m.total ? [...m.parts, m.total] : m.parts);
/** The groups of people side by side at a place: "european 1668". */
const groupsOf = (m: PeopleMark): string[] => m.parts.filter((p) => p.basis === 'people').map((p) => `${p.group} ${p.year}`);
const inside = (year: number, { drawn }: MapFact): boolean => drawn.some(([from, to]) => from <= year && year <= to);

/**
 * Records that count the same people, listed by hand from the dossiers: the one that takes in the others, then those others. A star: the
 * others are only a few of its people, so they never stand in its place.
 */
const TWICE: Record<string, string[]> = {
  barbados: ['barbados/obs/008 > barbados/obs/007 barbados/obs/011 barbados/obs/012', '*barbados/obs/009 barbados/obs/010 barbados/obs/015 > barbados/obs/060'],
  bahamas: ['bermuda_bahamas/obs/025 bermuda_bahamas/obs/027 bermuda_bahamas/obs/029 bermuda_bahamas/obs/059 > bermuda_bahamas/obs/031', 'bermuda_bahamas/obs/022 > bermuda_bahamas/obs/023'],
  berbice: ['*guianas/obs/009 > guianas/obs/008'],
  // All free people of 1775, and the white people and free people of colour of other years.
  cayenne: ['guianas/obs/025 > guianas/obs/027 guianas/obs/056 guianas/obs/057 guianas/obs/058 guianas/obs/060 guianas/obs/061'],
  cuba: ['cuba/obs/006 > cuba/obs/002'],
  curacao: ['dutch_antilles/obs/003 > dutch_antilles/obs/014'],
  dominica: ['ceded_islands/obs/069 > ceded_islands/obs/002 ceded_islands/obs/003 ceded_islands/obs/004 ceded_islands/obs/006'],
  jamaica: [
    'jamaica/obs/015 jamaica/obs/021 jamaica/obs/024 jamaica/obs/027 > jamaica/obs/014 jamaica/obs/016 jamaica/obs/017 jamaica/obs/018 jamaica/obs/020 jamaica/obs/022 '
      + 'jamaica/obs/023 jamaica/obs/025 jamaica/obs/026 jamaica/obs/028 jamaica/obs/029 jamaica/obs/067 jamaica/obs/068 jamaica/obs/069',
  ],
  martinique: ['*martinique_guadeloupe/obs/017 > martinique_guadeloupe/obs/021'],
  puerto_rico: ['puerto_rico_trinidad/obs/011 > puerto_rico_trinidad/obs/016 puerto_rico_trinidad/obs/017 taino_kalinago/obs/028',
    // The three groups of 1802 add up to everyone counted that year, so the Native people of 1787 or their families are in them.
    '*puerto_rico_trinidad/obs/022 puerto_rico_trinidad/obs/023 puerto_rico_trinidad/obs/024 > puerto_rico_trinidad/obs/053'],
  saint_domingue: ['saint_domingue/obs/007 > saint_domingue/obs/003', 'saint_domingue/obs/001 > saint_domingue/obs/002 saint_domingue/obs/003 saint_domingue/obs/005'],
  // All the Black people of the island in 1574 were counted by another writer than the 20,000 enslaved of 1568.
  santo_domingo: ['santo_domingo/obs/056 > santo_domingo/obs/052', 'santo_domingo/obs/015 > santo_domingo/obs/014'],
  st_eustatius: ['dutch_antilles/obs/026 dutch_antilles/obs/029 dutch_antilles/obs/032 > dutch_antilles/obs/027 dutch_antilles/obs/028 dutch_antilles/obs/030 dutch_antilles/obs/031 '
    + 'dutch_antilles/obs/033 dutch_antilles/obs/034 dutch_antilles/obs/055 dutch_antilles/obs/056 dutch_antilles/obs/057'],
  // Breen's column 'Blacks' of 1789 is not split into free and enslaved, and his 'Coloured' of both years is one group.
  st_lucia: ['ceded_islands/obs/042 > ceded_islands/obs/073', 'ceded_islands/obs/045 > ceded_islands/obs/041 ceded_islands/obs/042', 'ceded_islands/obs/041 > ceded_islands/obs/044'],
  st_thomas: ['*danish_west_indies/obs/011 danish_west_indies/obs/012 > danish_west_indies/obs/025'],
  suriname: [
    'suriname/obs/091 > suriname/obs/089 suriname/obs/090', 'suriname/obs/002 > suriname/obs/004 suriname/obs/005 suriname/obs/051',
    'suriname/obs/015 > suriname/obs/011 suriname/obs/012 suriname/obs/013 suriname/obs/014 suriname/obs/059 suriname/obs/060 suriname/obs/061',
  ],
};
const twiceAt = (place: string) => (TWICE[place] ?? []).map((row) => {
  const [wholes, parts] = row.replace('*', '').split(' > ').map((ids) => ids.split(' ')) as [string[], string[]];
  return { few: row.startsWith('*'), wholes, parts };
});

// ---- Made-up rows for the edge cases
const place = (over: Partial<PlaceRow> = {}): PlaceRow => ({
  id: 'isle', name: 'Isle', kind: 'colony', lon: 0, lat: 0, page: 'full', active: [1492, 1804], built: true, ...over,
});
let made = 0;
const fact = (over: Partial<MapFact> = {}): MapFact => {
  made += 1;
  const id = `test/obs/${made}`;
  return {
    id, place: 'isle', scope: 'whole', group: 'european', basis: 'people', metric: 'population', year: 1700, value: 1000, unit: 'people',
    kind: 'counted', drawn: [[1690, 1710]], cite: { item: id, text: 'Made up for testing.', sourceIds: ['test/s'], verification: 'read_in_source' }, ...over,
  };
};
const atlasOf = (places: PlaceRow[], facts: MapFact[]): AtlasData => ({
  places, facts, events: [], holdings: { rows: [], cites: {}, pages: {} }, coverage: { first: 1492, last: 1804, facts: [], flows: [], events: [] },
  areas: { type: 'FeatureCollection', features: [] },
  flows: { flows: [], crossings: { model: 'SlaveVoyages', warn: '', source: { id: 's', citation: 's' }, periods: [] } },
});

describe('people: one place in one year', () => {
  test('Barbados in 1500 has no record, and no number stands in for it', () => {
    expect(mark('barbados', 1500)).toEqual({ place: 'barbados', state: 'none', parts: [], label: 'no record found' });
  });

  test('Barbados in 1786 was counted that year', () => {
    const m = mark('barbados', 1786);
    expect(m.state).toBe('exact');
    expect(m.label).toBe('counted in 1786');
    expect(part(m, 'african_enslaved')).toMatchObject({ value: 62115, low: 62115, high: 62115, blur: 0, year: 1786, when: 'exact', kind: 'counted', unit: 'people', item: 'barbados/obs/029' });
    expect(part(m, 'african_enslaved')?.warn).toMatch(/minimum/);
  });

  test('a near record keeps its own year', () => {
    const m = mark('barbados', 1788);
    expect(m.state).toBe('near');
    expect(m.label).toBe('counted in 1786');
    for (const p of m.parts) expect([p.year, p.when]).toEqual([1786, 'near']);
  });

  test('a range is blurred and gets no single number', () => {
    const p = part(mark('barbados', 1734), 'european');
    expect(p).toMatchObject({ value: null, low: 16113, high: 18113, when: 'exact' });
    expect(p?.blur).toBeCloseTo(2000 / 34226);
  });

  test('fighting men stand in their own basis and unit', () => {
    const m = mark('barbados', 1645);
    expect(part(m, 'european', 'fighting_men')).toMatchObject({ unit: 'men', low: 18300, high: 18600 });
    // The 6,000 white people of 1636 give way: they cannot stand beside three times as many white men of the year itself.
    expect(part(m, 'european')).toBeUndefined();
    expect(m.label).toBe('estimated for 1645; fighting men estimated for 1645');
  });

  test('a total stands apart from the groups', () => {
    const m = mark('barbados', 1630);
    expect(m.total).toMatchObject({ group: 'total', value: 1850, year: 1629, when: 'near' });
    expect(part(m, 'total')).toBeUndefined();
  });

  test('households are never the total of a place', () => {
    const m = mark('san_juan', 1644);
    expect(m.total).toBeUndefined();
    expect(part(m, 'total', 'households')).toMatchObject({ value: 200, unit: 'households' });
    expect(m.label).toBe('households estimated for 1644');
  });

  test('a figure for part of a place says so', () => {
    expect(part(mark('trinidad', 1733), 'other')?.warn).toMatch(/^Not everyone: only free adult men\./);
    expect(part(mark('grenada', 1777), 'european')?.warn).toMatch(/^Takes in more than the name says: with the Grenadines\./);
  });

  test('a model names whose it is', () => {
    const m = mark('jamaica', 1739);
    expect(part(m, 'european')).toMatchObject({ kind: 'modelled', model: 'Edward Long' });
    expect(m.label).toMatch(/worked out by Edward Long for 1739/);
  });
});

describe('people: nobody stands twice', () => {
  test('Puerto Rico in 1765: the enslaved and all free people, not the free groups of 1776 as well', () => {
    const m = mark('puerto_rico', 1765);
    expect(m.parts.map((p) => [p.group, p.value])).toEqual([['african_enslaved', 5037], ['other', 39846]]);
    expect(m.total?.value).toBe(44883);
    expect(m.label).toBe('counted in 1765');
  });

  test('Puerto Rico from 1769 to 1774: everyone counted in 1772 stands alone, for the groups of 1765 and 1776 are of two other counts', () => {
    expect(groupsOf(mark('puerto_rico', 1768))).toEqual(['african_enslaved 1765', 'other 1765']);
    // The groups of 1776 come to 74,167 people, more than the 70,250 of 1772 that once stood in the same sentence.
    for (const year of [1769, 1771, 1772, 1774]) {
      expect(groupsOf(mark('puerto_rico', year)), String(year)).toEqual([]);
      expect(mark('puerto_rico', year), String(year)).toMatchObject({ total: { value: 70250, year: 1772 }, label: 'counted in 1772' });
    }
    expect(groupsOf(mark('puerto_rico', 1775))).toEqual(['african_enslaved 1776', 'african_free 1776', 'european 1776', 'indigenous 1777']);
  });

  test('a total of another year that is smaller than the groups is left out', () => {
    // 548,000 people beside "about 520,000", and 159,287 beside "about 150,000".
    expect(mark('saint_domingue', 1790)).not.toHaveProperty('total');
    expect(groupsOf(mark('saint_domingue', 1790))).toEqual(['african_enslaved 1790', 'african_free 1789', 'european 1789']);
    for (const year of [1762, 1764]) expect(mark('cuba', year), String(year)).not.toHaveProperty('total');
    // The Maroons of the mountains are in no count of Jamaica, so they neither make the groups more than everyone nor go away with them.
    expect(mark('jamaica', 1680).total).toMatchObject({ value: 18068 });
    // 18,068 people of 1673 are more than either end of the 15,198 to 17,298 of 1670.
    expect(groupsOf(mark('jamaica', 1668))).toEqual([]);
  });

  test('a rounding takes no group away: the enslaved people of the Bahamas in 1788 and of the Danish islands in 1796 stay named', () => {
    // 11,300 people of 1789 beside "about 11,000", and 36,693 of 1797 beside 36,657.
    expect(groupsOf(mark('bahamas', 1788))).toEqual(['african_all 1789', 'european 1789']);
    expect(mark('bahamas', 1788).total).toMatchObject({ value: 11000, year: 1788 });
    expect(groupsOf(mark('danish_west_indies', 1796))).toEqual(['african_enslaved 1797', 'african_free 1797', 'european 1797']);
    expect(mark('danish_west_indies', 1796).total).toMatchObject({ value: 36657, year: 1796 });
    // A made-up place, a hair on either side of five in a hundred.
    for (const [people, named] of [[1050, true], [1051, false]] as const) {
      const m = markOf(atlasOf([place()], [fact({ group: 'total', value: 1000, year: 1700 }), fact({ group: 'african_enslaved', value: people, year: 1702 })]), 'isle', 1700);
      expect([m.parts.length > 0, m.total?.value], String(people)).toEqual([named, 1000]);
    }
  });

  test('Puerto Rico from 1798: the three groups of 1802 are everyone, so no group of 1787 stands beside them', () => {
    expect(groupsOf(mark('puerto_rico', 1789))).toEqual(['african_enslaved 1787', 'african_free 1787', 'european 1787', 'indigenous 1787']);
    for (const year of [1798, 1799]) {
      expect(groupsOf(mark('puerto_rico', year))).toEqual(['african_enslaved 1802', 'african_free 1802', 'european 1802']);
    }
    // From 1790 to 1797 everyone counted in 1792 is nearer, and those groups come to 47,000 more people than that.
    for (const year of [1790, 1794, 1795, 1797]) {
      expect(mark('puerto_rico', year).total).toMatchObject({ value: 115557, year: 1792 });
      expect(groupsOf(mark('puerto_rico', year)).filter((group) => group.endsWith('1802'))).toEqual([]);
    }
  });

  test('Saint-Domingue around 1692: people of mixed descent are not shown beside the freed people who take them in', () => {
    const free = (year: number) => groupsOf(mark('saint_domingue', year)).filter((group) => /mixed|african_free/.test(group));
    expect([1691, 1692, 1693, 1694].map(free)).toEqual([['mixed 1681'], ['mixed 1681'], ['african_free 1703'], ['african_free 1703']]);
  });

  test('Barbados in 1668: all Black people of that year, not the enslaved of 1673 as well', () => {
    expect(groupsOf(mark('barbados', 1668))).toEqual(['african_all 1668', 'european 1668']);
    expect(mark('barbados', 1668).label).toBe('estimated for 1668');
    expect(groupsOf(mark('barbados', 1661))).toEqual(['african_enslaved 1655', 'european 1655']);
    expect(groupsOf(mark('barbados', 1671))).toEqual(['african_enslaved 1673', 'european 1673']);
  });

  test('as near on both sides, the divided groups stay', () => {
    expect(groupsOf(mark('cuba', 1541))).toEqual(['african_enslaved 1532', 'european 1532', 'indigenous 1532']);
    // From 1542 the records of 1550 are nearer. The Spaniards of that year were counted in households.
    expect(groupsOf(mark('cuba', 1542))).toEqual(['indigenous 1550', 'other 1550']);
    expect(part(mark('cuba', 1542), 'european', 'households')).toMatchObject({ value: 322, year: 1550 });
  });

  test('Maroons and the nations of the interior are not among the free people of a colony', () => {
    // The Maroons of Suriname were free by the treaties from 1760 on, so their number of that year is not carried back to 1751.
    expect(groupsOf(mark('suriname', 1751))).toEqual(['african_enslaved 1752', 'other 1752']);
    expect(groupsOf(mark('suriname', 1760))).toEqual(['african_enslaved 1752', 'african_free 1760', 'european 1754']);
    expect(groupsOf(mark('cayenne', 1775))).toEqual(['african_enslaved 1775', 'indigenous 1777', 'other 1775']);
  });

  test('a few people never push out the record that they are part of, though theirs is nearer', () => {
    expect(groupsOf(mark('barbados', 1681))).toEqual(['african_enslaved 1680', 'european 1684']);
    expect(groupsOf(mark('berbice', 1762))).toEqual(['african_enslaved 1762', 'european 1762', 'indigenous 1762']);
    expect(groupsOf(mark('st_thomas', 1688))).toEqual(['african_enslaved 1688', 'european 1688']);
    // The 134 enslaved Native people of Suriname have their own line on the list, beside the Africans.
    expect(groupsOf(mark('suriname', 1684))).toContain('indigenous 1684');
  });

  test('a total of part of a place gives way to the groups it is made of, unless it is nearer', () => {
    expect(groupsOf(mark('st_eustatius', 1742))).toEqual(['african_enslaved 1742', 'european 1742']);
    expect(groupsOf(mark('dominica', 1738))).toEqual(['african_enslaved 1732', 'european 1732', 'indigenous 1732']);
    // The Kalinago are not in the figure for the French and the people they enslaved.
    expect(groupsOf(mark('dominica', 1745))).toContain('total 1745');
    expect(groupsOf(mark('dominica', 1740))).toEqual(['indigenous 1732', 'total 1745']);
  });

  test('the groups of one year never come to more than everyone counted that year', () => {
    const over = all.flatMap(({ year, marks }) => marks.flatMap(({ place: id, parts, total }) => {
      const same = parts.filter((p) => p.basis === 'people' && p.year === total?.year);
      return total && same.reduce((sum, p) => sum + p.low, 0) > total.high ? [`${id} ${year}`] : [];
    }));
    expect(over).toEqual([]);
  });
});

describe('people: a figure for some of the people never passes for all', () => {
  test('one town or district is no total of the place, and the label names it', () => {
    const m = markOf(atlasOf([place()], [fact({ group: 'total', scope: 'only the port', value: 300 })]), 'isle', 1700);
    expect(m.total).toBeUndefined();
    expect(part(m, 'total')).toMatchObject({ value: 300 });
    expect(part(m, 'total')?.warn).toMatch(/^Not everyone: only the port\./);
    expect(m.label).toBe('counted in 1700, only the port');
  });

  test('a count of one district never takes the mark of the whole place, not even in its own year', () => {
    // The 12,403 people of 1745 are of Puerto Príncipe alone, the 27,000 of 1789 of Santiago and its district.
    expect(mark('cuba', 1745)).toMatchObject({ label: 'estimated for 1755', total: { value: 150000 } });
    expect(mark('santo_domingo', 1789).total).toMatchObject({ value: 60962, year: 1782 });
    for (const [id, item] of [['cuba', 'cuba/obs/050'], ['santo_domingo', 'santo_domingo/obs/031']] as const) {
      expect(all.flatMap(({ marks }) => marks.filter((m) => m.place === id).flatMap(figures)).some((p) => p.item === item), item).toBe(false);
      const page = JSON.parse(readFileSync(new URL(`place/${id}.json`, DATA), 'utf8')) as PlaceFile;
      expect(page.facts.some((f) => f.id === item), `${item} on the page`).toBe(true);
    }
  });

  test('162 free men are not the people of Trinidad', () => {
    expect(mark('trinidad', 1733).label).toBe('counted in 1733, only free adult men');
  });

  test('records of different parts say that they are not everyone', () => {
    const rows = [fact({ scope: 'only the port' }), fact({ group: 'african_enslaved', scope: 'only two parishes' })];
    expect(markOf(atlasOf([place()], rows), 'isle', 1700).label).toBe('counted in 1700, not everyone');
    const mixed = [fact(), fact({ group: 'african_enslaved', scope: 'only two parishes' })];
    expect(markOf(atlasOf([place()], mixed), 'isle', 1700).label).toBe('counted in 1700, not everyone');
    // With a total of the whole place beside them, everyone is there.
    expect(markOf(atlasOf([place()], [...mixed, fact({ group: 'total', value: 5000 })]), 'isle', 1700).label).toBe('counted in 1700');
  });

  test('each way of counting names its own part', () => {
    expect(mark('suriname', 1754).label).toBe('estimated for 1752; counted in 1754, only people on the head-tax lists');
    // The enslaved of the whole colony. A count of the South province alone does not stand beside them.
    expect(mark('saint_domingue', 1730).label).toBe('estimated for 1730');
  });

  test('a figure that takes in other islands names them, once', () => {
    expect(mark('guadeloupe', 1753).label).toBe('counted in 1753, estimated for 1753, with Marie-Galante, La Désirade, Les Saintes and part of St Martin');
    expect(mark('grenada', 1777).label).toBe('counted in 1777, with the Grenadines');
  });

  test('no label is silent where every figure covers only a part, and no such figure is a total', () => {
    const byId = new Map(data.facts.map((f) => [f.id, f]));
    const partial = (p: PeoplePart): boolean => byId.get(p.item)!.scope.startsWith('only ');
    const silent = all.flatMap(({ year, marks }) => marks.filter((m) => m.parts.length > 0 && !m.total && m.parts.every(partial) && !/, (only|not everyone)/.test(m.label)).map((m) => `${m.place} ${year}`));
    expect(silent).toEqual([]);
    expect(all.flatMap(({ marks }) => marks).filter(({ total }) => total && partial(total))).toEqual([]);
  });
});

describe('people: how near a mark is', () => {
  test('fighting men or households of the year do not make old figures for people this year\'s', () => {
    for (const [id, year] of [['jamaica', 1733], ['suriname', 1672], ['st_vincent', 1779], ['dominica', 1791]] as const) {
      const m = mark(id, year);
      expect(m.parts.some((p) => p.basis !== 'people' && p.when === 'exact')).toBe(true);
      expect([id, m.state]).toEqual([id, 'near']);
    }
    // Where there is nothing but households, or people on a tax list, theirs is the year that counts.
    expect(mark('san_juan', 1644).state).toBe('exact');
    expect(mark('berbice', 1782)).toMatchObject({ state: 'exact', parts: [{ basis: 'tributaries', year: 1782 }] });
    // The 2,000 Maroons of 1571 cannot stand beside 1,700 fighting men, counted in one of their towns alone, of the year itself.
    expect(mark('panama_maroons', 1573)).toMatchObject({ state: 'exact', parts: [{ basis: 'fighting_men', value: 1700, year: 1573 }, { basis: 'households', year: 1573 }] });
  });
});

describe('people: places counted only with others', () => {
  test('Nevis in 1720 names the Leeward Islands and copies no number', () => {
    expect(mark('nevis', 1720)).toEqual({ place: 'nevis', state: 'counted_with', parts: [], with: 'leeward_islands', label: 'counted with the Leeward Islands in 1720' });
    expect(mark('nevis', 1724).label).toBe('estimated with the Leeward Islands for 1724');
    expect(mark('nevis', 1678).state).toBe('exact');
  });

  test('where the record names its islands, only those were in it', () => {
    expect(mark('dominica', 1672)).toMatchObject({ state: 'counted_with', with: 'ceded_islands', label: 'fighting men estimated for 1672, Dominica, St Lucia and St Vincent together' });
    expect(mark('tobago', 1672).state).toBe('none');
    expect(mark('grenada', 1672).state).toBe('none');
    expect(mark('essequibo', 1796)).toMatchObject({ with: 'guianas', label: 'estimated for 1796, Essequibo and Demerara together' });
    expect(mark('cayenne', 1804).with).toBeUndefined();
  });

  test('a small island is in the count of a larger one only where the record takes in the small islands', () => {
    expect(mark('carriacou', 1777)).toMatchObject({ state: 'counted_with', with: 'grenada' });
    expect(mark('carriacou', 1700).state).toBe('none');
    expect(mark('bequia', 1804).state).toBe('none');
    expect(mark('marie_galante', 1685).state).toBe('none');
    // The census of 1671 is of Guadeloupe, and no source says that it took in the small islands. The one of 1699 did.
    expect(mark('marie_galante', 1671).state).toBe('none');
    expect(mark('marie_galante', 1700).with).toBe('guadeloupe');
  });

  test('a town is counted with its island, or with the group its island was counted in', () => {
    expect(mark('bridgetown', 1786)).toMatchObject({ state: 'counted_with', with: 'barbados', label: 'counted with Barbados in 1786' });
    expect(mark('charlotte_amalie', 1773).with).toBe('danish_west_indies');
    expect(mark('paramaribo', 1690).label).toBe('worked out with Suriname for 1690, by Nassy and others');
    // The 20 or 30 Kalinago households of 1791 say nothing of a town, while the count of the island in 1788 does.
    expect(mark('roseau', 1791).label).toBe('counted with Dominica in 1788');
    // The record names New Providence, and Nassau is on it. It names St Vincent too, but Bequia is another island.
    expect(mark('nassau', 1671)).toMatchObject({ with: 'bahamas', label: 'estimated for 1671, New Providence and Eleuthera together' });
    expect(mark('bequia', 1672).state).toBe('none');
  });

  test('a town was in no count made before it existed', () => {
    expect(mark('santo_domingo_city', 1498)).toEqual({ place: 'santo_domingo_city', state: 'none', parts: [], label: 'no record found' });
    // The records of 1627 and 1745 are as near or nearer, but they are older than the towns.
    expect(mark('bridgetown', 1628).label).toBe('estimated with Barbados for 1629');
    expect(mark('port_au_prince', 1749).label).toBe('estimated with Saint-Domingue for 1754');
    const founded = new Map(data.places.filter((p) => p.kind === 'town').map((p) => [p.id, p.active[0]]));
    for (const { marks } of all) {
      for (const m of marks) if (m.with && founded.has(m.place)) expect(Number(/\d{4}/.exec(m.label)![0])).toBeGreaterThanOrEqual(founded.get(m.place)!);
    }
  });

  test('a town on the main island is in the count of the main island', () => {
    expect(mark('basse_terre', 1685)).toMatchObject({ state: 'counted_with', with: 'guadeloupe', label: 'counted with Guadeloupe in 1687, only the main island, without Marie-Galante' });
    expect(mark('marie_galante', 1685).state).toBe('none');
  });

  test('the city of Santo Domingo is counted with the colony of that name', () => {
    expect(mark('santo_domingo_city', 1606).label).toBe('counted with the colony of Santo Domingo in 1606');
  });

  test('an island is never said to be counted with a group unless its own page says so too', () => {
    const groups = new Map<string, Set<string>>();
    for (const { id, built, kind } of data.places) {
      const file = new URL(`place/${id}.json`, DATA);
      if (!built || kind === 'town' || !existsSync(file)) continue;
      groups.set(id, new Set(((JSON.parse(readFileSync(file, 'utf8')) as PlaceFile).countedWith ?? []).map((c) => c.place)));
    }
    const wrong = all.flatMap(({ year, marks }) => marks.filter((m) => m.with !== undefined && groups.has(m.place) && !groups.get(m.place)!.has(m.with)).map((m) => `${m.place} ${year}`));
    // The Taíno are no island in a group: their own page compares its figure with the one for Hispaniola in so many words.
    expect(wrong.filter((mark) => !mark.startsWith('taino '))).toEqual([]);
    const taino = JSON.parse(readFileSync(new URL('place/taino.json', DATA), 'utf8')) as PlaceFile;
    expect(taino.facts.find(({ id }) => id === 'taino_kalinago/obs/002')?.warn).toContain('for Hispaniola alone is far higher, 200,000 to 300,000');
  });
});

describe('people: every year of the slider', () => {
  test('one mark for each place active that year; a place that is not built says only that', () => {
    for (const { year, marks } of all) {
      const active = data.places.filter((p) => p.active[0] <= year && year <= p.active[1]);
      expect(marks.map((m) => m.place)).toEqual(active.map((p) => p.id));
      for (const [i, p] of active.entries()) {
        if (p.built) expect(marks[i]!.state).not.toBe('not_built');
        else expect(marks[i]).toEqual({ place: p.id, state: 'not_built', parts: [], label: 'not in this atlas yet' });
      }
    }
  });

  test('every figure is a record drawn that year, unchanged, and only what counts the same people again is left out', () => {
    const byId = new Map(data.facts.map((f) => [f.id, f]));
    for (const { year, marks } of all) {
      for (const m of marks) {
        if (m.state === 'not_built') continue;
        const shown = figures(m);
        for (const p of shown) {
          const f = byId.get(p.item)!;
          expect(inside(year, f) && f.place === m.place && f.basis !== 'not_people').toBe(true);
          expect([p.group, p.basis, p.value, p.year, p.kind, p.model, p.unit]).toEqual([f.group, f.basis, f.value, f.year, f.kind, f.model, f.unit]);
          expect(p.low <= p.high && p.blur >= 0 && p.blur < 1 && (p.blur > 0) === (p.low < p.high)).toBe(true);
          expect(p.when).toBe(p.year === year ? 'exact' : 'near');
          expect(Math.abs(p.year - year)).toBeLessThanOrEqual(12);
          if (f.warn) expect(p.warn).toContain(f.warn);
        }
        const drawn = data.facts.filter((f) => f.place === m.place && f.basis !== 'not_people' && inside(year, f)).map((f) => f.id);
        const items = new Set(shown.map((p) => p.item));
        const pairs = twiceAt(m.place).map(({ few, wholes, parts }) => ({ few, whole: drawn.filter((id) => wholes.includes(id)), parts: drawn.filter((id) => parts.includes(id)) }))
          .filter(({ whole, parts }) => whole.length > 0 && parts.length > 0);
        const out = new Set(pairs.flatMap(({ few, whole, parts }) => {
          const away = (ids: string[]): number => Math.min(...ids.map((id) => Math.abs(byId.get(id)!.year - year)));
          return few || away(whole) < away(parts) ? parts : whole;
        }));
        // Two counts of the whole place: either the total stands alone, no farther from the year than any group, or it is less than the groups.
        const due = drawn.filter((id) => !out.has(id)), missing = due.filter((id) => !items.has(id)).map((id) => byId.get(id)!);
        expect([...items].filter((id) => !due.includes(id)), `${m.place} ${year}`).toEqual([]);
        const least = (f: MapFact): number => f.value ?? f.low!, whole = due.map((id) => byId.get(id)!).find((f) => f.group === 'total' && f.basis === 'people' && !f.scope.startsWith('only '));
        const inIt = due.map((id) => byId.get(id)!).filter((f) => f !== whole && f.basis === 'people' && !/Maroon|of the interior/.test(f.scope));
        if (missing.length > 0) {
          const alone = missing.every((f) => inIt.includes(f)) && missing.length === inIt.length && m.total !== undefined, sum = inIt.reduce((all, f) => all + least(f), 0);
          const tooFew = missing.length === 1 && missing[0] === whole && sum > (whole!.value ?? whole!.high!) * 1.05;
          expect(alone || tooFew, `${m.place} ${year}: ${missing.map(({ id }) => id).join()}`).toBe(true);
          expect(inIt.some((f) => f.year !== whole!.year), `${m.place} ${year}`).toBe(true);
          if (alone) for (const f of missing) expect(Math.abs(whole!.year - year), `${m.place} ${year}`).toBeLessThanOrEqual(Math.abs(f.year - year));
        }
        // Whatever stands side by side adds up: the groups are never more than the total named with them, but for a rounding.
        if (m.total?.basis === 'people' && inIt.some((f) => f.year !== whole!.year)) {
          expect(inIt.filter((f) => items.has(f.id)).reduce((sum, f) => sum + least(f), 0), `${m.place} ${year}`).toBeLessThanOrEqual(Math.max(m.total.high, m.total.low * 1.05));
        }
        const dated = shown.some((p) => p.basis === 'people') ? shown.filter((p) => p.basis === 'people') : shown;
        const states = { exact: dated.some((p) => p.when === 'exact'), near: dated.length > 0 && dated.every((p) => p.when === 'near') };
        if (m.state === 'exact' || m.state === 'near') expect(states[m.state]).toBe(true);
        else expect([shown, m.total]).toEqual([[], undefined]);
        expect(m.state === 'counted_with').toBe(m.with !== undefined);
        expect(m.label).not.toMatch(/NaN|undefined|null|_/);
      }
    }
  });

  test('a year takes under 5 ms, index and all', async () => {
    const fresh = await loadAtlas(fromDisk);
    const start = performance.now();
    for (const year of YEARS) people.view(fresh, year);
    expect((performance.now() - start) / YEARS.length).toBeLessThan(5);
  });
});

describe('people: made-up rows', () => {
  test('all Black people are not shown beside the enslaved and the free of the same year', () => {
    const [whole, enslaved, free] = [fact({ group: 'african_all', value: 90 }), fact({ group: 'african_enslaved', value: 70 }), fact({ group: 'african_free', value: 20 })];
    const m = markOf(atlasOf([place()], [whole, enslaved, free]), 'isle', 1700);
    expect(m.parts.map((p) => p.group)).toEqual(['african_enslaved', 'african_free']);
  });

  test('of all Black people and the enslaved in different years, the nearer record stays, and alone it is always shown', () => {
    const rows = atlasOf([place()], [fact({ group: 'african_all', value: 90, year: 1695 }), fact({ group: 'african_enslaved', value: 70 })]);
    expect([1697, 1698].map((year) => groupsOf(markOf(rows, 'isle', year)))).toEqual([['african_all 1695'], ['african_enslaved 1700']]);
    expect(groupsOf(markOf(atlasOf([place()], [fact({ group: 'african_all', year: 1695 })]), 'isle', 1700))).toEqual(['african_all 1695']);
  });

  test('groups that add up to everyone of their year leave no room for a group of another year, unless it lived outside', () => {
    const groups = [fact({ value: 60 }), fact({ group: 'african_enslaved', value: 40 })];
    const others = [fact({ group: 'indigenous', year: 1695, value: 5 }), fact({ group: 'african_free', scope: 'only Maroon towns', year: 1695, value: 9 })];
    const total = (value: number) => fact({ group: 'total', value, drawn: [[1701, 1710]] });
    const shown = (all: number) => groupsOf(markOf(atlasOf([place()], [...groups, ...others, total(all)]), 'isle', 1700));
    expect(shown(100)).toEqual(['african_enslaved 1700', 'african_free 1695', 'european 1700']);
    expect(shown(105)).toEqual(['african_enslaved 1700', 'african_free 1695', 'european 1700', 'indigenous 1695']);
  });

  test('a record without a usable number pushes nothing out', () => {
    const rows = [fact({ group: 'african_all', value: null, low: 5000 }), fact({ group: 'african_enslaved', year: 1695 })];
    expect(markOf(atlasOf([place()], rows), 'isle', 1700)).toMatchObject({ parts: [{ group: 'african_enslaved' }], label: 'counted in 1695' });
  });

  test('fighting men are never the same people as a count of everyone', () => {
    const rows = [fact({ group: 'african_all' }), fact({ group: 'african_enslaved', basis: 'fighting_men', unit: 'men' })];
    expect(markOf(atlasOf([place()], rows), 'isle', 1700).parts).toHaveLength(2);
  });

  test('goods are never people', () => {
    const sugar = fact({ basis: 'not_people', metric: 'sugar_exported', group: 'n/a', unit: 'lb' });
    expect(markOf(atlasOf([place()], [sugar]), 'isle', 1700)).toEqual({ place: 'isle', state: 'none', parts: [], label: 'no record found' });
  });

  test('a record is shown in its drawn years and no others', () => {
    const facts = [fact({ drawn: [[1690, 1695], [1700, 1702]] })];
    expect([1689, 1690, 1695, 1696, 1700, 1702, 1703].map((year) => markOf(atlasOf([place()], facts), 'isle', year).state))
      .toEqual(['none', 'near', 'near', 'none', 'exact', 'near', 'none']);
  });

  test('zero people counted is a record, and is not blurred into NaN', () => {
    expect(markOf(atlasOf([place()], [fact({ value: 0 })]), 'isle', 1700).parts[0]).toMatchObject({ value: 0, low: 0, high: 0, blur: 0 });
  });

  test('a record with an open end is not drawn, and is not called missing', () => {
    const m = markOf(atlasOf([place()], [fact({ value: null, low: 5000 })]), 'isle', 1700);
    expect(m).toEqual({ place: 'isle', state: 'none', parts: [], label: 'a record without a usable number' });
  });

  test('a group that is no record of its own passes the question on, and a ring of groups ends', () => {
    const places = [place({ partOf: 'a' }), place({ id: 'a', name: 'A Islands', page: 'card', partOf: 'b' }), place({ id: 'b', name: 'B', page: 'card', partOf: 'a' })];
    expect(markOf(atlasOf(places, [fact({ place: 'b' })]), 'isle', 1700)).toMatchObject({ state: 'counted_with', with: 'b' });
    expect(markOf(atlasOf(places, []), 'isle', 1700).state).toBe('none');
  });

  test('a place outside its active years has no mark', () => {
    expect(people.view(atlasOf([place({ active: [1600, 1650] })], [fact()]), 1700)).toEqual([]);
  });

  test('one people with two estimates stands on the map once, and its own mark says where its figure is', () => {
    for (const year of [1492, 1500, 1504]) {
      const marks = people.view(data, year);
      const taino = marks.find((m) => m.place === 'taino')!, island = marks.find((m) => m.place === 'santo_domingo')!;
      expect(taino, `${year}`).toMatchObject({ parts: [], state: 'counted_with', with: 'santo_domingo' });
      expect(taino.label).toMatch(/^estimated for \d{4}, on the mark of Santo Domingo \(Hispaniola\)$/);
      expect(island.parts.length, `${year}`).toBeGreaterThan(0);
    }
    expect(people.view(data, 1492).find((m) => m.place === 'santo_domingo')!.parts[0]).toMatchObject({ low: 200_000, high: 300_000, warn: expect.stringContaining('15,300 to 81,500') });
  });
});
