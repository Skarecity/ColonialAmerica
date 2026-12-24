import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, test } from 'vitest';
import { loadAtlas } from '../../src/data/load.ts';
import type { AtlasData } from '../../src/data/load.ts';
import { boughtBy, GOODS, menu, titleOf, view } from '../../src/map/layers/trade.ts';
import type { RouteMark } from '../../src/map/marks.ts';
import type { MapFlow, PlaceFile } from '../../src/model/data.ts';

const folder = join(import.meta.dirname, '../../public/data');
const data = await loadAtlas((address) => Promise.resolve(new Response(readFileSync(join(folder, address.replace('./data/', '')), 'utf8'))));

/** The mark of one flow in a year, on the real data. */
function mark(year: number, item: string): RouteMark {
  const found = view(data, year, null).find((m) => m.item === item);
  if (!found) throw new Error(`${item} is not drawn in ${year}`);
  return found;
}

/** Barbados sugar of 1730 as its own page has it. The map draws one line for all the British islands in those years, so the record is written out here. */
const BARBADOS_1730: MapFlow = {
  id: 'barbados/flw/009', good: 'sugar', from: 'barbados', to: 'england', yearFrom: 1730, yearTo: 1730, per: 'year', value: 22769, unit: 'hogsheads of 13 cwt', tonnes: [15037, 15037],
  leg: 'first', legal: 'recorded', kind: 'estimated', overlap: 'sugar-barbados-england', drawn: [[1718, 1742]],
  warn: 'Not a count: 17,077 hogsheads landed in London, with a guessed third added for the other ports; the customs weighed about 15 per cent less.',
  cite: { item: 'barbados/flw/009', text: '', sourceIds: [], verification: 'read_in_source' },
};
/** The mark of one flow as if the map had no other. */
function only(flow: MapFlow, year: number): RouteMark {
  const [found] = view({ ...data, flows: { ...data.flows, flows: [flow] } } as AtlasData, year, null);
  if (!found) throw new Error('nothing drawn');
  return found;
}
/** The mark of a made-up flow: Barbados sugar of 1730 with some fields changed. */
function made(over: Partial<MapFlow>, year = 1730): RouteMark {
  const { tonnes: _weight, warn: _warn, ...plain } = BARBADOS_1730;
  return only({ ...plain, unit: 'hogsheads', drawn: [[1700, 1760]], ...over }, year);
}

describe('one line, as the map gets it', () => {
  it('Barbados sugar of 1730, in its own year', () => {
    expect(only(BARBADOS_1730, 1730)).toMatchObject({
      good: 'sugar', from: 'barbados', to: 'england', years: [1730, 1730], when: 'exact', width: [15037, 15037],
      amount: '22,769 hogsheads of 13 cwt a year', kind: 'estimated', leg: 'first', legal: 'recorded',
      label: 'Sugar from Barbados to England, 1730: 22,769 hogsheads of 13 cwt a year (an estimate), about 15,000 tonnes a year. '
        + 'Not a count: 17,077 hogsheads landed in London, with a guessed third added for the other ports; the customs weighed about 15 per cent less.',
    });
  });

  it('ten years later it is the nearest record, under its own year', () => {
    const near = only(BARBADOS_1730, 1740);
    expect(near).toMatchObject({ when: 'near', years: [1730, 1730] });
    expect(near.label).toContain('This figure is from 1730, not 1740.');
  });

  it('Barbados sugar stands on the page of Barbados, and off the map in the years that the yearly line holds it', () => {
    const page = JSON.parse(readFileSync(join(folder, 'place/barbados.json'), 'utf8')) as PlaceFile;
    const { cite: _cite, drawn: _drawn, ...record } = BARBADOS_1730;
    expect(page.flows.find(({ id }) => id === 'barbados/flw/009')).toMatchObject(record);
    expect(page.flows.map(({ id }) => id)).toContain('barbados/flw/012');
    for (const year of [1730, 1740, 1770]) {
      const sugar = view(data, year, 'sugar').filter(({ to, leg }) => to === 'england' && leg === 'first');
      expect(sugar.map(({ item }) => item)).toEqual([`flow_sugar/ser/british_sugar_customs_1699_1775/${year}`]);
    }
  });

  it('the yearly British sugar goes to England until 1754, and to England and Scotland from 1755', () => {
    const line = (year: number) => view(data, year, 'sugar').find(({ item }) => item.startsWith('flow_sugar/ser/'))!;
    for (const year of [1699, 1754]) expect([boughtBy(line(year)), titleOf(line(year))], `${year}`).toEqual([undefined, 'Sugar from the British West Indies to England']);
    for (const year of [1755, 1760, 1775]) expect([boughtBy(line(year)), titleOf(line(year))], `${year}`).toEqual(['England and Scotland', 'Sugar from the British West Indies to England and Scotland']);
  });

  it('says Great Britain where the source counts Great Britain, and only there', () => {
    // England on the map is where the line ends; "imported into Great Britain" takes in Scotland.
    const root = join(import.meta.dirname, '../../../research/dossiers');
    type Row = { id: string; text: string; evidence: string };
    const dossiers = new Map<string, { flows: Row[]; series?: Record<string, { about: string }> }>();
    const dossier = (id: string) => { if (!dossiers.has(id)) dossiers.set(id, JSON.parse(readFileSync(join(root, `${id}.json`), 'utf8'))); return dossiers.get(id)!; };
    let named = 0;
    for (const flow of data.flows.flows.filter(({ from, to }) => from === 'england' || to === 'england')) {
      const [year] = flow.drawn[0] ?? []; if (year === undefined) continue;
      const m = view(data, year, null).find(({ item }) => item === flow.id); if (!m) continue;
      const [of, kind, name] = flow.id.split('/') as [string, string, string];
      const row = kind === 'ser' ? undefined : dossier(of).flows.find(({ id }) => id === flow.id)!;
      const [said, whole] = row ? [row.text, `${row.text} ${row.evidence}`] : [dossier(of).series![name]!.about, dossier(of).series![name]!.about];
      const title = titleOf(m);
      // The customs run has its own words, "England and Scotland", in the test above.
      if (/\b(to|into|from) Great Britain|Great Britain took in/i.test(said)) expect(title, flow.id).toMatch(/ (to|from) Great Britain( |$)/);
      if (title.includes('Great Britain')) { expect(whole, flow.id).toMatch(/Great\.? ?Britain|Great BrU? ?tain/); named += 1; if (flow.to === 'england') expect(boughtBy(m), flow.id).toBe('Great Britain'); }
    }
    expect(named).toBeGreaterThan(20);
    expect(titleOf(mark(1788, 'flow_sugar/flw/001'))).toBe('Sugar from Jamaica to Great Britain');
  });

  it('carries the caution of the record', () => {
    expect(only(BARBADOS_1730, 1730).warn).toMatch(/^Not a count/);
    expect(mark(1801, 'guianas/flw/008')).not.toHaveProperty('warn');
  });

  it('says in the label itself where the record names no destination, because the map prints only the label', () => {
    // The coffee of 1802 is the part that the book itself sends to Great Britain.
    expect(mark(1802, 'jamaica/flw/013').label).not.toContain('guess');
    for (const [year, item, words] of [
      [1752, 'guianas/flw/010', 'the line to France is a guess'],
      [1776, 'ceded_islands/flw/006', 'the source names no destination'], [1776, 'ceded_islands/flw/007', 'the source names no destination'],
      [1776, 'ceded_islands/flw/008', 'the source names no destination'], [1804, 'ceded_islands/flw/010', 'the return names none'],
      [1788, 'flow_sugar/flw/007', 'the line to northern Europe is our reading'], [1790, 'flow_sugar/flw/010', 'which names no destination'],
    ] as const) expect(mark(year, item).label, item).toContain(words);
  });
});

describe('width: tonnes a year, or unknown', () => {
  test('a total for 25 years is shared over them', () => {
    const coffee = mark(1760, 'suriname/flw/008');
    expect(coffee.width).toEqual([112490 / 25, 112513 / 25]);
    expect(coffee.amount).toBe('227,712,935 Dutch lb in all, 1750 to 1774');
    expect(coffee.label).toContain('about 4,500 tonnes a year on average');
  });

  test('a range stays a range', () => {
    const sugar = mark(1760, 'barbados/flw/013');
    expect(sugar.width).toEqual([1414, 1886]);
    expect(sugar.label).toContain('about 1,400 to 1,900 tonnes a year');
  });

  test.each([
    ['casks without a stated weight', 1776, 'barbados/flw/012', '10,498 hogsheads a year'],
    ['money', 1787, 'jamaica/flw/012', '758,932 pounds sterling a year'],
    ['ships', 1789, 'danish_west_indies/flw/009', '82 vessels a year'],
    ['gallons', 1770, 'flow_sugar/flw/016', '3,888,370 gallons a year'],
  ])('%s: unknown, and said', (_, year, item, amount) => {
    const found = mark(year, item);
    expect(found).toMatchObject({ width: 'unknown', amount });
    expect(found.label).toContain('This record gives no weight, so the thin line does not mean a small amount.');
    expect(found.label).not.toContain('tonnes');
  });

  test('one ship is not a yearly trade, even where its cargo was weighed', () => {
    const ship = mark(1620, 'bermuda_bahamas/flw/002');
    expect(ship).toMatchObject({ width: 'unknown', amount: '60,000 lb in one ship' });
    expect(ship.label).toContain('A single record, not a yearly trade, so the thin line does not show its size.');
  });

  test('a single record is called one ship or one fleet only where the source says so', () => {
    expect(mark(1587, 'flow_sugar/flw/009').amount).toBe('898 chests of 8 Spanish arrobas in one fleet');
    const plan = mark(1737, 'dutch_antilles/flw/015');
    expect(plan.amount).toBe('6,000 casks in all, 1737');
    expect(plan.label).toMatch(/^Smuggled foreign sugar from St Eustatius to the Leeward Islands: 6,000 casks in all, 1737 \(an estimate\)\. A single record, /);
    expect(plan.label).not.toMatch(/one ship/);
  });

  test('a flow without a number is unknown, never zero', () => {
    const none = made({ value: null });
    expect(none).toMatchObject({ width: 'unknown', amount: 'amount not recorded' });
    expect(none.label).not.toMatch(/\b0\b|NaN|null|undefined|a year/);
    expect(made({ value: null, per: 'period', yearFrom: 1726, yearTo: 1730 }).label).toMatch(/to England, 1726 to 1730: amount not recorded/);
  });
});

describe('amount: the source’s own figure and unit', () => {
  test.each<[string, Partial<MapFlow>, string]>([
    ['a range', { value: null, low: 800, high: 850 }, '800 to 850 hogsheads a year'],
    ['at least', { value: null, low: 800 }, 'at least 800 hogsheads a year'],
    ['at most', { value: null, high: 850 }, 'at most 850 hogsheads a year'],
    ['a figure inside a range', { value: 820, low: 800, high: 850 }, '820 (800 to 850) hogsheads a year'],
    ['a single record', { per: 'once', value: 6000, unit: 'casks' }, '6,000 casks in all, 1730'],
    ['one ship', { per: 'once', value: 6000, unit: 'casks', overlap: 'sugar-barbados-england-ship' }, '6,000 casks in one ship'],
    ['money of an unnamed kind', { value: 6000, unit: 'pounds, currency not stated' }, '6,000 pounds (currency not stated) a year'],
    ['a pound of an unnamed nation', { value: 600, unit: 'lb, nation not stated' }, '600 lb (nation not stated) a year'],
  ])('%s', (_, over, amount) => expect(made(over).amount).toBe(amount));
});

describe('label: what kind of trade it was', () => {
  test('counted, estimated and modelled are told apart, and a model is named', () => {
    expect(made({ kind: 'counted' }).label).toContain('(counted)');
    expect(made({ kind: 'estimated' }).label).toContain('(an estimate)');
    expect(made({ kind: 'modelled', model: 'SlaveVoyages' })).toMatchObject({ model: 'SlaveVoyages' });
    expect(made({ kind: 'modelled', model: 'SlaveVoyages' }).label).toContain('(worked out by SlaveVoyages)');
    expect(made({ kind: 'modelled', model: 'This atlas' }).label).toContain('(worked out by this atlas)');
  });

  test('goods sold on are a second leg', () => {
    const resale = mark(1788, 'flow_sugar/flw/007');
    expect(resale.leg).toBe('resale');
    expect(resale.label).toContain('Sold on after an earlier voyage, so never add it to first shipments.');
  });

  test('smuggled goods are called smuggled', () => {
    expect(mark(1787, 'martinique_guadeloupe/flw/011').label).toMatch(/^Smuggled syrup from Martinique and Guadeloupe \(Guadeloupe alone\)/);
    expect(mark(1791, 'ceded_islands/flw/011').label).toContain('Legal and smuggled trade together.');
  });

  test('a group of islands is called a group, and a single island is not', () => {
    const group = 'This line stands for the British West Indies as a group, not for any one place in it: the figure does not say how much came from each.';
    expect(mark(1769, 'flow_sugar/flw/015').label).toContain(group);
    expect(only(BARBADOS_1730, 1730).label).not.toContain('group');
    expect(mark(1768, 'martinique_guadeloupe/flw/020').label).not.toContain('group');
  });

  test('a group line names only the islands that the record holds', () => {
    const { label } = mark(1804, 'ceded_islands/flw/010');
    expect(label).toMatch(/^Sugar from Dominica, St Vincent, Grenada and Tobago to England, 1805: 51,127 hogsheads of 13 cwt a year/);
    expect(label).toContain('This line stands for Dominica, St Vincent, Grenada and Tobago as a group, not for any one place in it: the figure does not say how much came from each.');
    // St Lucia comes only in the record's own caution, which says that it is left out.
    expect(label.replace('added together, without St Lucia;', '')).not.toContain('St Lucia');
  });

  test('where only a part of a place or of a good is counted, that part is named', () => {
    expect(mark(1787, 'bermuda_bahamas/flw/009').label).toMatch(/^Cotton from Bermuda and the Bahamas \(the Bahamas alone\) to England/);
    expect(mark(1750, 'suriname/flw/008').label).toMatch(/^Coffee from Suriname to the Netherlands \(Amsterdam alone\)/);
    expect(mark(1768, 'martinique_guadeloupe/flw/021').label).toMatch(/^Raw sugar from Guadeloupe to France/);
    expect(mark(1512, 'puerto_rico_trinidad/flw/001').label).toMatch(/^Gold from Puerto Rico to Spain/);
    expect(mark(1512, 'puerto_rico_trinidad/flw/001').label).not.toContain('as a group');
    expect(mark(1505, 'santo_domingo/flw/001').label).toMatch(/^Gold from Santo Domingo \(Hispaniola; the crown’s share alone\) to Spain/);
    expect(mark(1620, 'bermuda_bahamas/flw/002').label).toMatch(/^Tobacco from Bermuda and the Bahamas \(Bermuda alone\) to England/);
    expect(mark(1786, 'leeward_islands/flw/009').label).toMatch(/^Rum from the Leeward Islands to the United States/);
    expect(mark(1765, 'puerto_rico_trinidad/flw/007').label).toContain(' from Puerto Rico (five towns alone) to ');
    // The inspector reckoned the clothes of the people he had counted, all of them in Puerto Rico.
    expect(mark(1765, 'puerto_rico_trinidad/flw/008').label).toMatch(/^Smuggled cloth from .+ to Puerto Rico, 1765: /);
  });

  test('the heading of a line is the start of its label, without the year', () => {
    expect(titleOf(only(BARBADOS_1730, 1730))).toBe('Sugar from Barbados to England');
    expect(titleOf(mark(1760, 'suriname/flw/008'))).toBe('Coffee from Suriname to the Netherlands (Amsterdam alone)');
    expect(titleOf(mark(1737, 'dutch_antilles/flw/015'))).toBe('Smuggled foreign sugar from St Eustatius to the Leeward Islands');
    expect(titleOf(made({ value: null, per: 'period', yearFrom: 1726, yearTo: 1730 }))).toBe('Sugar from Barbados to England');
    for (let year = 1492; year <= 1804; year += 1) {
      for (const line of view(data, year, null)) {
        expect(titleOf(line)).toMatch(/^[A-Z].* from .+ to .+/);
        expect(titleOf(line)).not.toMatch(/\d|:|_/);
      }
    }
  });

  test('every part that the data names has its words, and none of them is an id', () => {
    for (const flow of data.flows.flows.filter((f) => GOODS.some(({ id }) => id === f.good) && f.overlap.split('-').length > 3)) {
      const { label } = mark(flow.drawn[0]![0], flow.id);
      // Where the line already ends at the part itself, the end names it and no more words are needed.
      if ([flow.from, flow.to].includes(flow.overlap.split('-')[3]!)) {
        expect(label, flow.overlap).not.toContain(' alone)');
        continue;
      }
      const whole = made({ ...flow, id: 'made/flw/001', overlap: flow.overlap.split('-').slice(0, 3).join('-') }, flow.drawn[0]![0]).label;
      expect(label.split(':')[0], flow.overlap).not.toBe(whole.split(':')[0]);
    }
  });
});

describe('the goods', () => {
  it('has a readable name for every good', () => {
    const names = new Map(GOODS.map(({ id, name }) => [id, name]));
    expect(names.get('molasses_rum')).toBe('molasses and rum');
    expect(names.get('royal_subsidy')).toBe('royal subsidy');
    for (const { name } of GOODS) expect(name).toMatch(/^[a-z ]+$/);
  });

  it('is every good on the list of curation/rules.json but the people', () => {
    const rules = JSON.parse(readFileSync(join(folder, '../../../curation/rules.json'), 'utf8')) as { goods: Record<string, string> };
    const people = ['captives', 'native_captives', 'deported', 'migrants'];
    expect(GOODS.map(({ id }) => id).sort()).toEqual(Object.keys(rules.goods).filter((id) => !people.includes(id)).sort());
  });

  it('shows one good at a time when asked', () => {
    const coffee = view(data, 1788, 'coffee');
    expect(coffee.length).toBeGreaterThan(0);
    expect(coffee).toEqual(view(data, 1788, null).filter((m) => m.good === 'coffee'));
    expect(view(data, 1788, 'unheard_of')).toEqual([]);
  });

  it.each(['captives', 'native_captives', 'deported', 'migrants'])('never answers for people: %s', (good) => {
    for (let year = 1492; year <= 1804; year += 1) expect(view(data, year, good)).toEqual([]);
  });

  it('the menu says in which years each good has a line', () => {
    const sugar = menu(data).find(({ id }) => id === 'sugar')!;
    expect(sugar.name).toBe('sugar');
    expect(menu(data).map(({ id }) => id)).not.toContain('captives');
    for (const { id, years } of menu(data)) {
      for (let year = 1492; year <= 1804; year += 1) {
        expect(years.some(([from, to]) => from <= year && year <= to), `${id} ${year}`).toBe(view(data, year, id).length > 0);
      }
      years.slice(1).forEach(([from], i) => expect(from).toBeGreaterThan(years[i]![1] + 1));
    }
  });
});
