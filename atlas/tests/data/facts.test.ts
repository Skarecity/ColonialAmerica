// Checks how each dossier's figures were sorted (curation/facts/<dossier>.json) against the rulebook
// (curation/RULES.md, in machine form curation/rules.json). The small fixtures prove that each rule bites.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Dossier, FactsFile, Item, JudgedFact, JudgedFlow, Overlap } from '../../pipeline/validate.ts';
import { countFaults, doubleFaults, linkFaults, overlapFaults, readRules, repeatedIds, unitOf, validateFacts, weightOf } from '../../pipeline/validate.ts';
import { drawable } from '../../src/model/flows.ts';
import type { Flow } from '../../src/model/types.ts';

const root = join(import.meta.dirname, '../../..');
const text = (path: string) => readFileSync(join(root, path), 'utf8');
const rules = readRules(root);

const dossiers = readdirSync(join(root, 'research/dossiers')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
const sorted = existsSync(join(root, 'curation/facts'))
  ? readdirSync(join(root, 'curation/facts')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort()
  : [];
const dossier = (id: string) => JSON.parse(text(`research/dossiers/${id}.json`)) as Dossier;
const files = sorted.map((id) => ({ dossier: dossier(id), file: JSON.parse(text(`curation/facts/${id}.json`)) as FactsFile }));

describe('sorted dossiers', () => {
  it.each(sorted)('%s follows the rulebook', (id) => {
    expect(dossiers).toContain(id);
    const raw = text(`curation/facts/${id}.json`);
    expect(repeatedIds(raw)).toEqual([]);
    expect(validateFacts(dossier(id), JSON.parse(raw) as FactsFile, rules)).toEqual([]);
  });

  const waiting = dossiers.filter((id) => !sorted.includes(id));
  const overlaps = JSON.parse(text('curation/overlaps.json')) as Overlap[];

  it('puts a part of a trade inside a whole that exists', () => {
    expect(linkFaults(files, waiting.map(dossier))).toEqual([]);
  });

  it('draws a count once when several dossiers hold it', () => {
    expect(countFaults(files, waiting.map(dossier), rules)).toEqual([]);
  });

  it('never leaves a total beside its parts: islands, years, flows, crops', () => {
    expect(doubleFaults(files, rules)).toEqual([]);
  });

  it('bites on the real figures: Dominica and Grenada in 1773, and the flows of 1770', () => {
    const without = (id: string) => files.map(({ dossier: d, file }) => {
      const cut = <J extends object>(judged: Record<string, J>) => Object.fromEntries(Object.entries(judged).map(([key, j]) => [key, key === id ? { ...j, within: undefined } : j]));
      return { dossier: d, file: { ...file, facts: cut(file.facts), flows: cut(file.flows) } };
    });
    for (const [part, total] of [['ceded_islands/obs/066', 'flow_sugar/obs/073'], ['ceded_islands/obs/067', 'flow_sugar/obs/073'], ['jamaica/flw/016', 'flow_sugar/obs/071'], ['flow_slave_trade/obs/040', 'flow_slave_trade/obs/033']] as const) {
      expect(doubleFaults(without(part), rules).filter((fault) => fault.includes(part) && fault.includes(total))).toHaveLength(1);
    }
  });

  it('lists in overlaps.json everything that must not be drawn or added twice', () => {
    expect(overlapFaults(overlaps, files, waiting.map(dossier))).toEqual([]);
  });

  it('names in overlaps.json the flow that the map itself would draw', () => {
    const all = new Map(files.flatMap(({ dossier: d, file }) => d.flows.map((item) => [item.id, { item, j: file.flows[item.id]! }] as const)));
    const asFlow = (id: string) => {
      const { item, j } = all.get(id)!;
      return { id, kind: j.kind, overlap: j.overlap, yearFrom: item.from, yearTo: item.to } as Flow;
    };
    for (const row of overlaps.filter((o) => all.has(o.draw))) {
      for (const id of row.others.filter((other) => all.get(other)?.j.overlap === row.overlap && all.get(other)?.j.rule !== 'never')) {
        const [a, b] = [asFlow(row.draw), asFlow(id)];
        expect(drawable([a, b], Math.max(a.yearFrom, b.yearFrom)).map((flow) => flow.id)).toEqual([row.draw]);
      }
    }
  });

  if (waiting.length > 0) it.todo(`${waiting.length} of ${dossiers.length} dossiers not sorted yet: ${waiting.join(', ')}`);

  it('leaves no Caribbean dossier out once the Caribbean is marked complete', () => {
    expect(rules.caribbean.filter((id) => !dossiers.includes(id))).toEqual([]);
    const missing = rules.caribbean.filter((id) => !sorted.includes(id));
    expect(existsSync(join(root, 'curation/facts/.caribbean-complete')) ? missing : []).toEqual([]);
  });
});

describe('the rulebook itself', () => {
  it('gives every weight a source, and a low no higher than its high', () => {
    const bad = Object.entries(rules.units).filter(([, u]) => u.kg && (!u.source || !(0 < u.kg[0] && u.kg[0] <= u.kg[1])));
    expect(bad).toEqual([]);
  });

  it('says of every weighed cask, skin or coin where its weight may be used', () => {
    const packed = /hogshead|barrel|chest|box|roll|bag|bale|pack|fanega|carga|skin|peso|dried fish/;
    expect(Object.entries(rules.units).filter(([name, u]) => u.kg && packed.test(name) && !u.stated && !u.for)).toEqual([]);
    const places = Object.values(rules.units).flatMap((u) => u.for?.places ?? []);
    expect(places.filter((place) => !rules.places.has(place))).toEqual([]);
  });

  it('gives every weight a word that the source must use', () => {
    expect(Object.entries(rules.units).filter(([, u]) => u.kg && !u.word)).toEqual([]);
  });

  it('marks as English only sources that exist, and never the Dutch, Spanish or Swedish ones', () => {
    const ids = new Set(dossiers.flatMap((id) => dossier(id).sources.map((s) => s.id)));
    expect(rules.english.sources.filter((id) => !ids.has(id))).toEqual([]);
    expect(['menkman', 'fonseca2', 'myers1912', 'essai', 'innis'].filter((id) => rules.english.sources.includes(id))).toEqual([]);
  });

  it('leads every alias to a unit on the list', () => {
    const listed = (unit: string) => rules.units[unit.replace(' in the period', '')] !== undefined || unit === 'people per estate';
    expect(Object.values(rules.aliases).filter((unit) => !listed(unit))).toEqual([]);
  });

  it('builds its series from known measures and bases', () => {
    const measures = new Set([...Object.values(rules.units).map((u) => u.of), 'price', 'rate']);
    const all = { ...rules.series, ...rules.acts };
    expect(Object.entries(all).filter(([, s]) => s.of.some((m) => !measures.has(m)))).toEqual([]);
    expect(Object.entries(rules.series).filter(([, s]) => s.basis.some((b) => !rules.bases.includes(b)))).toEqual([]);
    expect(Object.entries(all).filter(([, s]) => (s.show === 'line') !== (s.join_years !== undefined))).toEqual([]);
  });

  it('knows every place, series and item in its list of double counts', () => {
    const { people, ends, holds, apart } = rules.double_counts;
    expect([...Object.values(ends), ...Object.entries(holds).flat(2)].filter((place) => !rules.places.has(place))).toEqual([]);
    expect(Object.keys(people).filter((series) => rules.series[series] === undefined)).toEqual([]);
    const names = new Set(files.flatMap(({ file }) => Object.entries({ ...file.facts, ...file.flows }).flatMap(([id, j]) => [id, j.overlap])));
    expect(apart.filter(({ items, why: reason }) => !items.every((name) => names.has(name)) || !/^\p{Lu}.*\.$/u.test(reason))).toEqual([]);
  });

  it('binds only items that exist', () => {
    const ids = new Set(dossiers.flatMap((id) => [...dossier(id).observations, ...dossier(id).flows].map((item) => item.id)));
    expect(Object.keys(rules.binding).filter((id) => !ids.has(id))).toEqual([]);
  });
});

// A dossier of nine figures and seven flows, sorted without a fault. Each case below spoils one thing.
const small: Dossier = {
  id: 'small',
  sources: [
    { id: 'census' },
    { id: 'pitman' },
    { id: 'menkman' },
    { id: 'estimates', ref: 'local:slavevoyages_estimates', url: 'https://www.slavevoyages.org/assessment/estimates' },
    { id: 'voyages', url: 'https://www.slavevoyages.org/american/database' },
    { id: 'notes', url: 'https://www.slavevoyages.org/documents/download/Notes_IntraAmerican_trade.docx' },
  ],
  observations: [
    { id: 'small/obs/001', metric: 'population', unit: 'persons', value: 37315, source_ids: ['census'], verification: 'read_in_source' },
    { id: 'small/obs/002', metric: 'men fit to bear arms', unit: 'men', value: 18300, source_ids: ['census'], verification: 'read_in_source' },
    { id: 'small/obs/003', metric: 'tribute payers', unit: 'tribute payers', value: 900, source_ids: ['census'], verification: 'read_in_source' },
    { id: 'small/obs/004', metric: 'households (vecinos)', unit: 'vecinos', value: 200, source_ids: ['census'], verification: 'read_in_source' },
    { id: 'small/obs/005', metric: 'sugar exported', unit: 'hundredweight', value: 1000, note: 'Do not chart beside 1787.', source_ids: ['pitman'], verification: 'read_in_source' },
    { id: 'small/obs/006', metric: 'captives shipped on', unit: 'people in 25 years', value: 500, source_ids: ['voyages'], verification: 'read_in_source' },
    { id: 'small/obs/007', metric: 'price of an enslaved African', unit: 'pounds sterling', value: 20, source_ids: ['census'], verification: 'search_snippet' },
    { id: 'small/obs/008', metric: 'burials recorded by the parishes', unit: 'burials', value: 1026, source_ids: ['census'], verification: 'read_in_source' },
    { id: 'small/obs/009', metric: 'sugar exported', unit: 'hogsheads', scope: 'yearly average, 1740-48', value: 13948, source_ids: ['census'], verification: 'read_in_source' },
  ],
  flows: [
    { id: 'small/flw/001', commodity: 'enslaved people', unit: 'people landed alive in the period', value: 25875, from_place: 'african_origins', to_place: 'barbados', from: 1726, to: 1750, source_ids: ['estimates'], verification: 'read_in_source' },
    { id: 'small/flw/002', commodity: 'sugar', unit: 'hundredweight a year', value: 110965, from: 1788, to: 1788, source_ids: ['pitman'], verification: 'read_in_source' },
    { id: 'small/flw/003', commodity: 'sugar', unit: 'hogsheads', value: 10498, from: 1770, to: 1770, note: 'With 3,524 tierces.', source_ids: ['census'], verification: 'read_in_source' },
    { id: 'small/flw/004', commodity: 'sugar', unit: 'lb', value: 24270000, from: 1779, to: 1779, source_ids: ['menkman'], verification: 'read_in_source' },
    { id: 'small/flw/005', commodity: 'enslaved people sold by a company', unit: 'people landed in the period', value: 4986, from: 1740, to: 1745, source_ids: ['census'], verification: 'read_in_source' },
    { id: 'small/flw/006', commodity: 'sugar', unit: 'hogsheads a year, average', value: 2320, from: 1758, to: 1767, more_evidence: [{ evidence: 'hogs- heads of sugar (of twelve to sixteen hundred- weight)' }], source_ids: ['census'], verification: 'read_in_source' },
    { id: 'small/flw/007', commodity: 'rice', unit: 'barrels', value: 9115, from: 1719, to: 1719, source_ids: ['census'], verification: 'read_in_source' },
  ],
  disputes: [
    'Hogsheads grew heavier over the century, from about 12 to 16 hundredweight.',
    'The 22,769 hogsheads of 1730 is not a count. Customs weighed about 19,000 hogsheads of 13 cwt.',
  ],
};

const fact = (changes: Partial<JudgedFact>): JudgedFact => ({
  kind: 'counted', model: null, rule: 'ok', why: '', place: 'barbados', scope: 'whole', basis: 'people', series: 'population', ...changes,
});
const flow = (changes: Partial<JudgedFlow>): JudgedFlow => ({
  good: 'sugar', per: 'year', leg: 'first', legal: 'recorded', kind: 'counted', rule: 'ok', why: '', overlap: 'sugar-barbados-england', ...changes,
});
const why = 'Owners hid people from the tax list, so this is a minimum.';
const whole = 'captives-african_origins-barbados';

const clean = (): FactsFile => ({
  dossier: 'small',
  facts: {
    'small/obs/001': fact({}),
    'small/obs/002': fact({ basis: 'fighting_men', series: 'fighting_men' }),
    'small/obs/003': fact({ basis: 'tributaries', series: 'tributaries' }),
    'small/obs/004': fact({ basis: 'households', series: 'households' }),
    'small/obs/005': fact({ basis: 'not_people', series: 'sugar_exported', rule: 'warn', why, scope: 'only to Great Britain' }),
    'small/obs/006': fact({ kind: 'modelled', model: 'SlaveVoyages', series: 'captives_shipped_on', unit: 'people in the period', rule: 'warn', why: 'A total for 1726 to 1750.' }),
    'small/obs/007': fact({ basis: 'not_people', series: 'captive_price', unit: 'pounds sterling per person', rule: 'warn', why }),
    'small/obs/008': fact({ series: 'deaths' }),
    'small/obs/009': fact({ basis: 'not_people', series: 'sugar_exported', rule: 'warn', why: 'A yearly average of 1740 to 1748.' }),
  },
  flows: {
    'small/flw/001': flow({ good: 'captives', per: 'period', legal: 'mixed', kind: 'modelled', model: 'SlaveVoyages', overlap: whole }),
    'small/flw/002': flow({ tonnes: [5637, 5637] }),
    'small/flw/003': flow({}),
    'small/flw/004': flow({ unit: 'Dutch lb', tonnes: [11989, 11992], leg: 'resale', overlap: 'sugar-dutch_antilles-netherlands' }),
    'small/flw/005': flow({ good: 'captives', per: 'period', overlap: `${whole}-company`, within: whole }),
    'small/flw/006': flow({ unit: 'hogsheads of 12 to 16 cwt', tonnes: [1414, 1886] }),
    'small/flw/007': flow({ good: 'rice', unit: 'rice barrels of 350 to 450 lb', tonnes: [1447, 1860], overlap: 'rice-south_carolina-england' }),
  },
});

/** The faults found after one change to the clean file. */
function faults(spoil: (file: FactsFile) => void, from: Dossier = small): string[] {
  const file = clean();
  spoil(file);
  return validateFacts(from, file, rules);
}
/** The small dossier with one item written differently. */
const rewrite = (id: string, changes: Partial<Item>): Dossier => {
  const edit = (items: Item[]) => items.map((item) => (item.id === id ? { ...item, ...changes } : item));
  return { ...small, observations: edit(small.observations), flows: edit(small.flows) };
};
const spoilFact = (n: string, changes: Record<string, unknown>) => faults((file) => Object.assign(file.facts[`small/obs/${n}`]!, changes));
const spoilFlow = (n: string, changes: Record<string, unknown>) => faults((file) => Object.assign(file.flows[`small/flw/${n}`]!, changes));

describe('validateFacts', () => {
  it('passes a file without a fault', () => {
    expect(validateFacts(small, clean(), rules)).toEqual([]);
  });

  it.each<[string, () => string[], RegExp]>([
    ['another dossier', () => faults((f) => { f.dossier = 'barbados'; }), /^dossier/],
    ['a figure left out', () => faults((f) => { delete f.facts['small/obs/001']; }), /obs\/001: not sorted/],
    ['a flow left out', () => faults((f) => { delete f.flows['small/flw/003']; }), /flw\/003: not sorted/],
    ['an unknown figure', () => faults((f) => { f.facts['small/obs/999'] = fact({}); }), /obs\/999: no such/],
    ['a flow among the facts', () => faults((f) => { f.facts['small/flw/003'] = fact({}); }), /flw\/003: no such/],
    ['a missing field', () => faults((f) => { delete (f.facts['small/obs/001'] as Partial<JudgedFact>).scope; }), /obs\/001: scope/],
    ['an unknown field', () => spoilFact('001', { colour: 'red' }), /unknown field "colour"/],
    ['an unknown field on a flow', () => spoilFlow('003', { colour: 'red' }), /unknown field "colour"/],

    ['a kind off the list', () => spoilFact('001', { kind: 'guessed' }), /kind "guessed"/],
    ['a rule off the list', () => spoilFlow('003', { rule: 'maybe' }), /rule "maybe"/],
    ['a basis off the list', () => spoilFact('001', { basis: 'souls' }), /basis "souls"/],
    ['a series off the list', () => spoilFact('001', { series: 'headcount' }), /series "headcount"/],
    ['an act no good has', () => spoilFact('005', { series: 'sugar_admired' }), /series "sugar_admired"/],
    ['a good off the list', () => spoilFlow('003', { good: 'ginger', overlap: 'ginger-barbados-england' }), /good "ginger"/],
    ['a period off the list', () => spoilFlow('003', { per: 'month' }), /per "month"/],
    ['a leg off the list', () => spoilFlow('003', { leg: 'second' }), /leg "second"/],
    ['a legality off the list', () => spoilFlow('003', { legal: 'legal' }), /legal "legal"/],
    ['a place off the map', () => spoilFact('001', { place: 'atlantis' }), /place "atlantis"/],

    ['a warning without a reason', () => spoilFact('001', { rule: 'warn' }), /needs a why/],
    ['a ban without a reason', () => spoilFlow('003', { rule: 'never' }), /needs a why/],
    ['a reason on a safe figure', () => spoilFact('001', { why }), /why must be empty/],
    ['a reason that is not a sentence', () => spoilFact('001', { rule: 'warn', why: 'too low' }), /plain sentences/],
    ['a reason of two sentences', () => spoilFact('001', { rule: 'warn', why: 'It is low. Owners hid people.' }), /one sentence/],
    ['a reason that names an item', () => spoilFact('001', { rule: 'warn', why: 'See small/obs/002 for a better count.' }), /item id/],
    ['a text that runs on', () => spoilFact('001', { text: `Low ${'and lower '.repeat(24)}still.` }), /text .* up to 240/],
    ['an average of several years passed as one year', () => spoilFact('009', { rule: 'ok', why: '' }), /average or total of several years/],
    ['an average that hides its years', () => spoilFact('009', { why }), /with the years in its why/],
    ['a total of several years passed as one year', () => spoilFact('006', { rule: 'ok', why: '' }), /average or total of several years/],
    ['a reason that runs on', () => spoilFact('001', { rule: 'warn', why: `Low ${'and lower '.repeat(24)}still.` }), /up to 240/],
    ['a caution in the note ignored', () => spoilFact('005', { rule: 'ok', why: '' }), /do not chart/i],
    ['a figure seen only in a search passed as safe', () => spoilFact('007', { rule: 'ok', why: '' }), /not read in the source/],

    ['a model without a name', () => spoilFact('001', { kind: 'modelled' }), /model must be named/],
    ['a model off the list', () => spoilFact('001', { kind: 'modelled', model: 'Somebody' }), /model "Somebody"/],
    ['a model on a count', () => spoilFact('001', { model: 'SlaveVoyages' }), /model must be null/],
    ['SlaveVoyages as a count', () => spoilFlow('001', { kind: 'counted', model: undefined }), /always modelled/],
    ['SlaveVoyages voyage records as an estimate', () => spoilFact('006', { kind: 'estimated', model: null }), /always modelled/],
    ['SlaveVoyages beside another source', () => faults((f) => { f.flows['small/flw/001']!.model = 'This atlas'; }, rewrite('small/flw/001', { source_ids: ['estimates', 'census'] })), /always modelled/],
    ['SlaveVoyages under another name', () => spoilFlow('001', { model: 'This atlas' }), /always modelled/],

    ['fighting men as people', () => spoilFact('002', { basis: 'people', series: 'population', unit: 'people' }), /obs\/002: .*fighting_men/],
    ['tribute payers as people', () => spoilFact('003', { basis: 'people', series: 'population', unit: 'people' }), /obs\/003: .*tributaries/],
    ['households as people', () => spoilFact('004', { basis: 'people', series: 'population', unit: 'people' }), /obs\/004: .*households/],
    ['burials as people alive', () => spoilFact('008', { series: 'population' }), /births, burials or deaths/],
    ['a basis its series does not have', () => spoilFact('001', { basis: 'not_people' }), /series population/],

    ['a unit its series cannot carry', () => spoilFact('001', { unit: 'men' }), /unit "men"/],
    ['a unit off the list', () => spoilFact('005', { unit: 'piles' }), /unit "piles"/],
    ['a unit off the list on a flow', () => spoilFlow('003', { unit: 'piles' }), /unit "piles"/],
    ['a total under another measure', () => spoilFact('006', { unit: 'thousand people in the period' }), /thousands/],
    ['a total of many years as one year', () => spoilFact('006', { unit: 'people' }), /in the period/],
    ['a total of many years as a yearly flow', () => spoilFlow('001', { per: 'year' }), /per must not be "year"/],
    ['a yearly flow as a total', () => spoilFlow('002', { per: 'period' }), /per must be "year"/],

    ['a year in the scope', () => spoilFact('001', { scope: 'only 1680' }), /scope/],
    ['a scope in free words', () => spoilFact('001', { scope: 'whole colony' }), /scope/],

    ['tonnes from a cask of unknown weight', () => spoilFlow('003', { tonnes: [6400, 6400] }), /no stated weight/],
    ['tonnes that do not follow', () => spoilFlow('002', { tonnes: [5637, 9999] }), /tonnes should be/],
    ['tonnes the wrong way round', () => spoilFlow('002', { tonnes: [5700, 5500] }), /tonnes should be/],
    ['tonnes left out', () => spoilFlow('002', { tonnes: undefined }), /tonnes should be/],

    ['Dutch pounds read as English', () => spoilFlow('004', { unit: undefined, tonnes: [11006, 11009] }), /whose "lb"/],
    ['Dutch pounds named as English', () => spoilFlow('004', { unit: 'lb', tonnes: [11006, 11009] }), /whose "lb"/],
    ['casks relabelled as tonnes', () => spoilFlow('003', { unit: 'tonnes', tonnes: [10498, 10498] }), /"hogsheads" cannot become "tonnes"/],
    ['casks relabelled as pounds', () => spoilFlow('003', { unit: 'lb, nation not stated', tonnes: [4.761, 5.252] }), /cannot become/],
    ['one kind of cask relabelled as another', () => spoilFlow('003', { unit: 'barrels' }), /"hogsheads" cannot become "barrels"/],
    ['a cask weight that only a general dispute gives', () => spoilFlow('003', { unit: 'hogsheads of 16 cwt', tonnes: [8533, 8533] }), /does not say "16 cwt"/],
    ['the top of a range taken as the weight', () => spoilFlow('006', { unit: 'hogsheads of 16 cwt', tonnes: [1886, 1886] }), /does not say "16 cwt"/],
    ['hundredweight changed to pounds', () => spoilFlow('002', { unit: 'lb', tonnes: [50.32, 50.33] }), /cannot become/],
    ['a single amount turned into thousands', () => spoilFlow('004', { unit: 'thousand Dutch lb', tonnes: [11989380, 11991807] }), /thousand/],
    ['a barrel of the wrong years', () => spoilFlow('007', { unit: 'rice barrels of 450 to 525 lb', tonnes: [1860, 2170] }), /only for rice, 1730 to 1775/],
    ['a barrel of earlier years', () => faults(() => {}, rewrite('small/flw/007', { from: 1740, to: 1740 })), /only for rice, 1700 to 1730/],
    ['a barrel of the wrong goods', () => spoilFlow('007', { good: 'timber', unit: 'pitch or turpentine barrels', tonnes: [1158, 1158], overlap: 'timber-south_carolina-england' }), /only for/],
    ['casks relabelled as money', () => spoilFact('009', { series: 'exports_value', unit: 'pounds sterling' }), /cannot become/],

    ['somebody else’s count under the SlaveVoyages name', () => spoilFlow('005', { overlap: whole, within: undefined }), /belongs to SlaveVoyages/],
    ['alone written as false', () => spoilFact('001', { alone: false }), /alone is either true/],
    ['draw written as false', () => spoilFact('001', { draw: false }), /draw is either true/],
    ['a drawn copy of nothing', () => spoilFact('001', { draw: true }), /draw needs an overlap/],
    ['a drawn copy that is kept out', () => spoilFact('001', { draw: true, overlap: 'population-barbados-1684', rule: 'never', why }), /draw and never/],
    ['a count named for another place', () => spoilFact('001', { overlap: 'population-jamaica-1684' }), /must read population-barbados-<year>/],
    ['a count named for another series', () => spoilFact('002', { overlap: 'population-barbados-1684' }), /must read fighting_men-barbados-<year>/],
    ['a count named without a year', () => spoilFact('001', { overlap: 'population-barbados-european' }), /must read population-barbados-<year>/],
    ['a count inside itself', () => spoilFact('001', { overlap: 'population-barbados-1684', within: 'population-barbados-1684' }), /within/],
    ['a count inside no figure and no route', () => spoilFact('001', { within: 'the whole colony' }), /within/],
    ['an overlap for another good', () => spoilFlow('007', { overlap: 'gold-south_carolina-england' }), /overlap/],
    ['an overlap with a place off the map', () => spoilFlow('003', { overlap: 'sugar-barbados-britain' }), /overlap/],
    ['a flow inside itself', () => spoilFlow('003', { within: 'sugar-barbados-england' }), /within/],
    ['a flow inside no route at all', () => spoilFlow('003', { within: 'the whole trade' }), /within/],
    ['a wrong name in a list', () => spoilFlow('003', { within: ['sugar_exported-barbados-1770', 'the whole trade'] }), /within "the whole trade"/],
    ['a name twice in a list', () => spoilFact('001', { within: ['population-barbados-1684', 'population-barbados-1684'] }), /within must hold/],
    ['an empty list', () => spoilFact('001', { within: [] }), /within must hold/],
  ])('catches %s', (_, find, message) => {
    const found = find();
    expect(found.join('\n')).toMatch(message);
    expect(found).toHaveLength(1);
  });

  it('holds a figure to the reviewers’ ruling', () => {
    const bound = { ...rules, binding: { 'small/obs/001': { rule: 'never' as const, by: 'a test' }, 'small/flw/003': { rule: 'warn' as const, by: 'a test' } } };
    expect(validateFacts(small, clean(), bound)).toEqual([
      expect.stringMatching(/obs\/001: .*must be never/), expect.stringMatching(/flw\/003: .*must be warn or never/),
    ]);
  });

  it('keeps a line away from a figure the reviewers set apart', () => {
    const bound = { ...rules, binding: { 'small/obs/001': { alone: true as const, by: 'a test' }, 'small/obs/008': { alone: true as const, by: 'a test' } } };
    // Burials are drawn as points, so only the first needs it.
    expect(validateFacts(small, clean(), bound)).toEqual([expect.stringMatching(/obs\/001: .*alone/)]);
    const file = clean();
    file.facts['small/obs/001']!.alone = true;
    expect(validateFacts(small, file, bound)).toEqual([]);
  });

  it('takes a cask’s weight from a dispute only when the dispute gives the item’s own number', () => {
    const at = (value: number) => rewrite('small/flw/003', { value });
    const weigh = (tonnes: [number, number]) => (file: FactsFile) => { Object.assign(file.flows['small/flw/003']!, { unit: 'hogsheads of 13 cwt', tonnes }); };
    expect(faults(weigh([15037, 15037]), at(22769))).toEqual([]);
    expect(faults(weigh([15037, 15037]), at(22770))).toEqual([expect.stringMatching(/does not say "13 cwt"/)]);
  });

  it('keeps the thousands of a figure printed in thousands', () => {
    const large = rewrite('small/flw/002', { unit: 'thousand lb' });
    const weigh = (unit: string | undefined, tonnes: [number, number]) => faults((f) => { Object.assign(f.flows['small/flw/002']!, { unit, tonnes }); }, large);
    expect(weigh(undefined, [50320, 50332])).toEqual([]);
    expect(weigh('lb', [50.32, 50.33])).toEqual([expect.stringMatching(/thousands/)]);
  });

  it('takes a bare pound as English only where every source is', () => {
    const from = (source_ids: string[]) =>
      faults((f) => { Object.assign(f.flows['small/flw/004']!, { unit: undefined, tonnes: [11006, 11009] }); }, rewrite('small/flw/004', { source_ids }));
    expect(from(['pitman'])).toEqual([]);
    expect(from(['pitman', 'menkman'])).toEqual([expect.stringMatching(/whose "lb"/)]);
  });

  /** The faults in a flow of 1,000 whose unit the dossier writes one way and the sorter another, with tonnes that follow from it. */
  const renamed = (wording: string, unit: string, item: Partial<Item> = {}) => {
    const kg = weightOf(unit, rules);
    const per = /\b(a|per) year\b/.test(wording) ? 'year' : 'once';
    return faults((f) => { Object.assign(f.flows['small/flw/003']!, { unit, per, tonnes: kg ?? undefined }); },
      rewrite('small/flw/003', { unit: wording, value: 1000, ...item }));
  };

  it.each([
    ['chests of forty arrobas a year', 'Portuguese arrobas', 'chests of 40 Portuguese arrobas', {}],
    ['boxes of 35 arrobas per year', 'Portuguese arrobas', 'chests of 35 Portuguese arrobas', {}],
    ['quintals of 100 pounds', 'French lb', 'French quintals', {}],
    ['livres per 100 French pounds', 'livres tournois per French lb', 'livres tournois per French quintals', {}],
    ['bales (zurrones) of 214 pounds, five-year total', 'Spanish lb', 'indigo bales of 214 lb', { commodity: 'indigo' }],
    ['packs of 50 pounds', 'lb, nation not stated', 'beaver packs of 50 lb', { commodity: 'beaver' }],
    ['fanegas of 110 lb a year', 'Spanish lb', 'cacao fanegas of 110 lb', { commodity: 'cacao' }],
    ['hundredweight (112 lb)', 'lb', 'cwt', { source_ids: ['pitman'] }],
    ['tuns of 252 gallons', 'gallons', 'tuns', {}],
    ['cargas of three fanegas per year', 'fanegas', 'cargas', {}],
    ['pesos of 8 reales', 'reales', 'pesos', {}],
    ['pesos (of 8 reales)', 'reales', 'pesos', {}],
    ['reales per pound', 'pounds, currency not stated', 'reales per Spanish lb', {}],
    ['pounds sterling per hogshead', 'pounds sterling per barrels', 'pounds sterling per hogsheads', {}],
    ['pence a gallon', 'pence sterling per bushels', 'pence sterling per gallons', {}],
    ['réis per box of 35 arrobas', 'réis per Portuguese arrobas', 'réis per chests of 35 Portuguese arrobas', {}],

    ['casks (barricas)', 'people', 'casks', {}],
    ['casks (barriques) a year', 'tonnes', 'casks', {}],
    ['piezas de Indias', 'people', 'piezas de Indias', {}],
    ['piezas de Indias, whole contract', 'people', 'piezas de Indias', {}],
    ['logs on one ship (about 125 tons)', 'tons burden', 'logs', {}],
    ['skins or pounds, as Innis gives them', 'lb, nation not stated', 'skins', {}],
    ['pounds sterling, first cost, per year', 'lb, nation not stated', 'pounds sterling', {}],
    ['pounds weight per year', 'pounds, currency not stated', 'lb, nation not stated', {}],
    ['pounds weight (French) per year', 'Danish lb', 'French lb', {}],
    ['Dutch pounds', 'French lb', 'Dutch lb', {}],
    ['French pounds', 'pounds sterling', 'French lb', {}],
    ['skins', 'people', 'skins', {}],
    ['quintals of dried cod (about 112 lb each)', 'Spanish quintals', 'quintals of dried fish', { commodity: 'dried cod' }],
    ['arrobas (about 25 pounds each)', 'Portuguese arrobas', 'Spanish arrobas', {}],
    ['arrobas in the period (about 14.7 kg each)', 'Spanish arrobas', 'Portuguese arrobas', {}],

    ['pounds, Barbados current money', 'pounds sterling', 'pounds, Barbados currency', {}],
    ['pounds, Connecticut money', 'pounds sterling', 'pounds, New England currency', {}],
    ["pounds 'Country pay' (local goods at local prices, not sterling)", 'pounds sterling', 'pounds, currency not stated', {}],
    ['pounds sterling, seven years together', 'pounds, Jamaica currency', 'pounds sterling', {}],
    ['pounds sterling, customs values', 'pounds sterling', 'pounds sterling, official customs values', {}],
    ['colonial livres a year, value (estimate)', 'livres tournois', 'colonial livres', {}],
    ['pesos ensayados per year (assessed)', 'pesos', 'pesos ensayados', {}],
    ['Spanish dollars (pesos)', 'US dollars', 'pesos', {}],
    ['French livres, value', 'French francs', 'livres tournois', {}],
    ['pieces of eight', 'pieces', 'pesos', {}],
    ['gold ducats', 'gold pesos', 'ducats', {}],
    ['tons of shipping cleared', 'tons, kind not stated', 'tons burden', {}],
    ['barrels per year', 'hogsheads', 'barrels', {}],
    ['made beaver', 'beaver skins', 'made beaver', { commodity: 'beaver' }],
  ] satisfies [string, string, string, Partial<Item>][])('reads "%s" by its first measure word: not %s but %s', (wording, wrong, right, item) => {
    expect(renamed(wording, wrong, item)).toEqual([`small/flw/003: "${wording}" cannot become "${wrong}"`]);
    expect(renamed(wording, right, item)).toEqual([]);
  });

  it('lets a sorter say less than the dossier does', () => {
    expect(renamed('pounds sterling, seven years together', 'pounds, currency not stated')).toEqual([]);
    expect(renamed('French livres weight in one ship', 'lb, nation not stated')).toEqual([]);
  });

  it('holds a total to its first measure word too', () => {
    const casks = rewrite('small/obs/009', { unit: 'casks (barricas), total for the period' });
    const total = (unit: string) => faults((f) => { f.facts['small/obs/009']!.unit = `${unit} in the period`; }, casks);
    expect(total('casks')).toEqual([]);
    expect(total('hogsheads')).toEqual([expect.stringMatching(/cannot become "hogsheads in the period"/)]);
  });

  it('leaves the source its own unit where nothing is drawn', () => {
    const lashes = rewrite('small/obs/001', { unit: 'lashes' });
    const judge = (changes: Partial<JudgedFact>) => faults((f) => { Object.assign(f.facts['small/obs/001']!, changes); }, lashes);
    expect(judge({ basis: 'not_people', series: 'law' })).toEqual([]);
    expect(judge({ rule: 'never', why })).toEqual([]);
    expect(judge({})).toEqual([expect.stringMatching(/unit "lashes" is not on the list/)]);
  });

  it('asks for no tonnes where the figure has only one end', () => {
    const open = rewrite('small/flw/002', { value: null, low: 1000, high: null });
    expect(faults((f) => { delete f.flows['small/flw/002']!.tonnes; }, open)).toEqual([]);
  });

  it('gives a standard cask weight only to the goods and places its source speaks of', () => {
    const cuban = 'boxes of 16 Spanish arrobas';
    const year = { from: 1775, to: 1775, to_place: 'spain' };
    expect(renamed('boxes', cuban, { ...year, from_place: 'cuba' })).toEqual([]);
    expect(renamed('boxes', cuban, { ...year, from_place: 'jamaica' })).toEqual([expect.stringMatching(/only for sugar, .* from cuba or havana/)]);
    expect(renamed('barrels', 'pitch or turpentine barrels', { commodity: 'pitch' })).toEqual([]);
    expect(renamed('barrels', 'pitch or turpentine barrels', { commodity: 'pitch and tar' })).toEqual([expect.stringMatching(/not tar/)]);
  });

  const average = (note: string, item: Partial<Item> = {}) => faults((f) => { Object.assign(f.facts['small/obs/009']!, { rule: 'ok', why: '' }); },
    rewrite('small/obs/009', { scope: 'whole colony', note, ...item }));

  it.each<Partial<Item>>([
    { metric: 'sugar exported, ten-year average' },
    { metric: 'average sugar crop', scope: 'whole colony, 1720-29' },
    { unit: 'hogsheads a year, average of 1794-1800' },
    { scope: 'average for 1740-48' },
    { scope: 'total for 1740 and 1741' },
    { from: 1740, to: 1748 },
  ])('finds the years a figure stands for in its other fields: %o', (item) => {
    expect(average('', item).join()).toMatch(/average or total of several years/);
  });

  it('takes the mean price of one year as that year’s', () => {
    expect(average('', { scope: 'Oaxaca, mean price for the year' })).toEqual([]);
    expect(average('', { metric: 'average sugar crop' })).toEqual([]);
  });

  it.each([
    'Yearly average for 1770-78. The scan prints the zeros as letters.',
    'Average of 1787-89, legal exports only.',
    'Isert\'s average "one year with another", not counting what was smuggled.',
    'Governor Hope\'s average from the registers since June 1707.',
    'Average of seven years ending January 1755.',
    'Table for 1788-1792, read as a yearly average.',
    'Thirty-year average before 1765.',
    'Yearly mean of 1765-77.',
    '"Fifteen pounds", in words. Average for about 50 people brought in over the previous seven years.',
    'Total for the 25 years, not one year.',
    'Total for 1658-1662, placed at the last year.',
  ])('finds the years a figure stands for in its note: %s', (note) => {
    expect(average(note).join()).toMatch(/average or total of several years/);
  });

  it.each([
    'These are single years, not averages.',
    'Yearly average from probate records of two counties.',
    'Customs table by William Brown. Wright gave a five-year average of £101,240 in 1773.',
    'One year\'s exports. The words "Average 1805" in the heading belong to the rum, cotton and coffee columns in Young\'s book.',
    'Edwards\'s own average for the 29,506 people sold in 1788.',
    'Part of the 12,998 total for that year. Two Russian writers: do not average them.',
  ])('does not take a single year for an average: %s', (note) => {
    expect(average(note)).toEqual([]);
  });

  it('wants a total that only the note admits to say so in its unit', () => {
    const from = rewrite('small/obs/001', { note: 'Total for the 25 years, not one year.' });
    const total = (unit?: string) => faults((f) => { Object.assign(f.facts['small/obs/001']!, { unit, series: 'captives_embarked', rule: 'warn', why: 'A total for 1701 to 1725.' }); }, from);
    expect(total()).toEqual([expect.stringMatching(/must end in "in the period"/)]);
    expect(total('people in the period')).toEqual([]);
  });

  it('keeps on its own page what the reviewers keep off the map', () => {
    const bound = { ...rules, binding: { 'small/flw/003': { rule: 'own_page' as const, by: 'a test' } } };
    expect(validateFacts(small, clean(), bound)).toEqual([]);
    const file = clean();
    Object.assign(file.flows['small/flw/003']!, { rule: 'never', why });
    expect(validateFacts(small, file, bound)).toEqual([expect.stringMatching(/flw\/003: .*own page.*not never/)]);
  });

  it('leaves the historians’ notes on the SlaveVoyages site to their own authors', () => {
    const notes = rewrite('small/flw/001', { source_ids: ['notes'] });
    const theirs = { model: 'Borucki, Eltis and Wheat', leg: 'onward' as const, overlap: 'captives-jamaica-cuba' };
    expect(faults((f) => { Object.assign(f.flows['small/flw/001']!, theirs); }, notes)).toEqual([]);
  });

  it('does not ask for tonnes when a figure is banned', () => {
    expect(spoilFlow('002', { rule: 'never', why, tonnes: undefined })).toEqual([]);
  });
});

describe('linkFaults', () => {
  const linked = (spoil: (file: FactsFile) => void, waiting: Dossier[] = []) => {
    const file = clean();
    spoil(file);
    return linkFaults([{ dossier: small, file }], waiting);
  };
  const part = 'small/flw/005';

  it('passes a part whose whole covers the same years', () => {
    expect(linked(() => {})).toEqual([]);
  });

  it('catches a part whose whole was never sorted, or is of other years, or is kept out', () => {
    const jamaica = 'captives-african_origins-jamaica';
    expect(linked((f) => { f.flows[part]!.within = [whole, jamaica]; })).toEqual([expect.stringMatching(/there is no flow or figure named "captives-african_origins-jamaica"/)]);
    const later = rewrite(part, { from: 1762, to: 1763 });
    expect(linkFaults([{ dossier: later, file: clean() }], [])).toEqual([expect.stringMatching(/covers any of the same years/)]);
    expect(linked((f) => { f.flows['small/flw/001']!.rule = 'never'; })).toEqual([expect.stringMatching(/no flow or figure named/)]);
  });

  it('lets two parts stand alone where no whole covers their years', () => {
    expect(linked((f) => { delete f.flows[part]!.within; f.flows['small/flw/001']!.overlap = 'captives-african_origins-jamaica'; })).toEqual([]);
  });

  it('waits for a whole in a dossier that is not sorted yet', () => {
    const jamaica: Dossier = { ...small, id: 'jamaica', flows: [{ ...small.flows[0]!, id: 'jamaica/flw/001', to_place: 'jamaica' }] };
    const inJamaica = (f: FactsFile) => { f.flows[part]!.within = [whole, 'captives-african_origins-jamaica']; };
    expect(linked(inJamaica, [jamaica])).toEqual([]);
    const elsewhere: Dossier = { ...jamaica, flows: [{ ...jamaica.flows[0]!, to_place: 'cuba' }] };
    expect(linked(inJamaica, [elsewhere])).toEqual([expect.stringMatching(/there is no flow or figure named/)]);
  });

  it('catches a part drawn beside its whole, even one that is inside something else', () => {
    expect(linked((f) => { delete f.flows[part]!.within; })).toEqual([expect.stringMatching(/flw\/005: .*within must name it/)]);
    const file = clean();
    file.facts['small/obs/009']!.overlap = 'sugar_exported-barbados-1744';
    file.flows[part]!.within = 'sugar_exported-barbados-1744';
    expect(linkFaults([{ dossier: rewrite('small/obs/009', { year: 1744 }), file }], [])).toEqual([expect.stringMatching(/flw\/005: .*within must name it/)]);
  });

  it('lets a flow be inside a figure of the same years, or inside a row of them', () => {
    const inside = (within: string, year: number) => {
      const file = clean();
      file.facts['small/obs/005']!.overlap = `sugar_exported-barbados-${year}`;
      file.flows['small/flw/003']!.within = within;
      return linkFaults([{ dossier: rewrite('small/obs/005', { year }), file }], []);
    };
    expect(inside('sugar_exported-barbados-1770', 1770)).toEqual([]);
    expect(inside('sugar_exported-barbados', 1770)).toEqual([]);
    expect(inside('sugar_exported-barbados-1788', 1788)).toEqual([expect.stringMatching(/nothing named "sugar_exported-barbados-1788" covers/)]);
    expect(inside('sugar_exported-barbados', 1788)).toEqual([expect.stringMatching(/nothing named "sugar_exported-barbados" covers/)]);
  });
});

// Antigua is one of the Leeward Islands. The islands' own dossier and one on slavery both hold their figures for 1774.
describe('countFaults', () => {
  const count = (id: string, value: number, more: Partial<Item> = {}): Item => ({
    id, metric: 'population', group: 'african_enslaved', unit: 'persons', year: 1774, value, source_ids: ['census'], verification: 'read_in_source', ...more,
  });
  const landed: Item = { id: 'islands/flw/001', commodity: 'sugar', unit: 'hogsheads', value: 5000, from: 1774, to: 1774, from_place: 'antigua', to_place: 'england', source_ids: ['census'] };
  const islands: Dossier = { id: 'islands', sources: [{ id: 'census' }], flows: [landed], observations: [count('islands/obs/001', 81270), count('islands/obs/002', 37808)] };
  const theme: Dossier = { id: 'theme', sources: [{ id: 'census' }], flows: [], observations: [count('theme/obs/001', 37808)] };

  const all = 'population-leeward_islands-1774-african_enslaved';
  const one = 'population-antigua-1774-african_enslaved';
  type Facts = Record<'region' | 'island' | 'copy', JudgedFact>;
  /** The three figures sorted without a fault, then changed. */
  const counted = (spoil: (facts: Facts) => void = () => {}, change: { islands?: Dossier; theme?: Dossier; waiting?: Dossier[] } = {}) => {
    const facts: Facts = {
      region: fact({ place: 'leeward_islands', overlap: all }),
      island: fact({ place: 'antigua', overlap: one, draw: true, within: all }),
      copy: fact({ place: 'antigua', overlap: one, within: all }),
    };
    spoil(facts);
    const trade = flow({ overlap: 'sugar-antigua-england' });
    return countFaults([
      { dossier: change.islands ?? islands, file: { dossier: 'islands', facts: { 'islands/obs/001': facts.region, 'islands/obs/002': facts.island }, flows: { 'islands/flw/001': trade } } },
      { dossier: change.theme ?? theme, file: { dossier: 'theme', facts: { 'theme/obs/001': facts.copy }, flows: {} } },
    ], change.waiting ?? [], rules);
  };

  it('passes a copy, and an island within its region', () => {
    expect(counted()).toEqual([]);
  });

  it.each<[string, (facts: Facts) => void, RegExp]>([
    ['a copy without a name', (f) => { delete f.copy.overlap; }, /theme\/obs\/001.*same figure.*one overlap name/],
    ['two copies drawn', (f) => { f.copy.draw = true; }, /exactly one.*draw/],
    ['no copy drawn', (f) => { delete f.island.draw; }, /exactly one.*draw/],
    ['copies sorted unlike', (f) => { f.copy.kind = 'estimated'; }, /sort both alike: kind/],
    ['a copy kept out of the atlas', (f) => { Object.assign(f.copy, { rule: 'never', why }); delete f.copy.overlap; delete f.copy.within; }, /sort both alike: rule/],
    ['one name for two scopes', (f) => { f.copy.scope = 'only the town'; }, /sort both alike: scope/],
    ['a whole that no one holds', (f) => { f.copy.within = 'population-nevis-1774-african_enslaved'; delete f.region.overlap; }, /there is no figure or flow named "population-nevis-1774-african_enslaved"/],
    ['a name of another year', (f) => { f.island.overlap = f.copy.overlap = 'population-antigua-1770-african_enslaved'; }, /islands\/obs\/002: .*its own year, 1774/],
    ['a name that nothing shares', (f) => { delete f.copy.within; delete f.island.within; f.region.scope = 'only the English colonies'; }, /islands\/obs\/001: nothing else names/],
  ])('catches %s', (_, spoil, fault) => {
    expect(counted(spoil).join('\n')).toMatch(fault);
  });

  it('keeps apart two islands, two groups and two years that happen to share a number', () => {
    const other = (more: Partial<Item>, place = 'antigua') => counted((f) => { f.copy = fact({ place, within: all }); if (more.group ?? more.year) delete f.copy.within; },
      { theme: { ...theme, observations: [count('theme/obs/001', 37808, more)] } });
    expect(other({}, 'nevis')).toEqual([]);
    expect(other({ group: 'european' })).toEqual([]);
    expect(other({ year: 1788 })).toEqual([]);
  });

  it('lets a part be a year away from its whole, and no more, but for people living in a place, whom the map carries twelve years to each side', () => {
    const taken = (year: number, more: Partial<JudgedFact> = {}) => counted((f) => { f.copy = fact({ place: 'nevis', within: all, ...more }); }, { theme: { ...theme, observations: [count('theme/obs/001', 9000, { year })] } });
    const landed = { series: 'captives_landed' };
    const isFar = [expect.stringMatching(/nothing named ".*" is of the same years/)];
    expect(taken(1773, landed)).toEqual([]);
    expect(taken(1771, landed)).toEqual(isFar);
    // The whole is of 1774. Two counts can meet in one year of the map as long as they are no more than twice twelve years apart.
    expect([1773, 1771, 1750].map((year) => taken(year))).toEqual([[], [], []]);
    expect(taken(1749)).toEqual(isFar);
  });

  it('links a figure to the flow that carries the same goods', () => {
    const exported = count('theme/obs/001', 5000, { metric: 'sugar exported', group: 'n/a', unit: 'hogsheads' });
    const repeated = (within?: string) => counted((f) => {
      f.copy = fact({ place: 'antigua', scope: 'only to England', basis: 'not_people', series: 'sugar_exported', ...(within && { within }) });
    }, { theme: { ...theme, observations: [exported] } });
    expect(repeated()).toEqual([expect.stringMatching(/theme\/obs\/001: islands\/flw\/001 carries the same 5000, so within must name "sugar-antigua-england"/)]);
    expect(repeated('sugar-antigua-england')).toEqual([]);
    // 5,000 people who live on the island are not 5,000 hogsheads that leave it.
    expect(counted((f) => { f.copy = fact({ place: 'antigua' }); }, { theme: { ...theme, observations: [count('theme/obs/001', 5000, { group: 'total' })] } })).toEqual([]);
  });

  it('waits for a flow in a dossier that is not sorted yet', () => {
    const later: Dossier = { ...islands, id: 'later', flows: [{ ...landed, id: 'later/flw/001', from_place: 'nevis' }] };
    const toNevis = (f: Facts) => { f.copy = fact({ place: 'nevis', series: 'sugar_exported', basis: 'not_people', within: 'sugar-nevis-england' }); };
    const nevis = { ...theme, observations: [count('theme/obs/001', 700, { group: 'n/a' })] };
    expect(counted(toNevis, { theme: nevis, waiting: [later] })).toEqual([]);
    expect(counted(toNevis, { theme: nevis })).toEqual([expect.stringMatching(/there is no figure or flow named "sugar-nevis-england"/)]);
  });
});

// Each case is one figure or flow for a total and one for its part, without a link between them.
describe('doubleFaults', () => {
  type One = [item: Partial<Item>, sorted: Partial<JudgedFact> | Partial<JudgedFlow>];
  const sugar = { basis: 'not_people' as const, series: 'sugar_exported' };
  const pair = (...both: [One, One]) => {
    const made = both.map(([item, j], at) => {
      const isFlow = 'overlap' in j && 'leg' in j;
      return { isFlow, item: { id: `pair/${isFlow ? 'flw' : 'obs'}/00${at + 1}`, unit: 'hogsheads', group: 'n/a', value: 100 * (at + 1), source_ids: ['census'], ...item } as Item, j };
    });
    const facts = made.filter((one) => !one.isFlow);
    const flows = made.filter((one) => one.isFlow);
    return doubleFaults([{
      dossier: { id: 'pair', sources: [], observations: facts.map((one) => one.item), flows: flows.map((one) => one.item) },
      file: {
        dossier: 'pair',
        facts: Object.fromEntries(facts.map((one) => [one.item.id, fact(one.j as Partial<JudgedFact>)])),
        flows: Object.fromEntries(flows.map((one) => [one.item.id, flow(one.j as Partial<JudgedFlow>)])),
      },
    }], rules);
  };
  const sent = (from: string, to = 'england', more: Partial<JudgedFlow> = {}): Partial<JudgedFlow> => ({ leg: 'first', overlap: `sugar-${from}-${to}`, ...more });
  const during = (from: number, to = from) => ({ from, to });

  it.each<[string, One, One]>([
    ['a region beside its island', [{ year: 1774 }, { place: 'leeward_islands' }], [{ year: 1774 }, { place: 'antigua' }]],
    ['a region and its island with the same limited scope', [{ year: 1773 }, { ...sugar, place: 'british_west_indies', scope: 'only to Great Britain' }], [{ year: 1773 }, { ...sugar, place: 'dominica', scope: 'only to Great Britain' }]],
    ['a region’s average beside one island’s year', [during(1714, 1734), { ...sugar, place: 'leeward_islands' }], [{ year: 1724 }, { ...sugar, place: 'antigua', scope: 'only to England' }]],
    ['an average beside one of its own years', [during(1772, 1775), { ...sugar, place: 'jamaica', scope: 'only to Great Britain' }], [{ year: 1773 }, { ...sugar, place: 'jamaica', scope: 'only to Great Britain' }]],
    ['an average whose years stand only in its words', [{ year: 1744, scope: 'yearly average, 1740-48' }, { ...sugar }], [{ year: 1742 }, { ...sugar }]],
    ['a long total beside a decade', [during(1668, 1803), { series: 'captives_landed', place: 'suriname' }], [during(1730, 1739), { series: 'captives_landed', place: 'suriname' }]],
    ['a total beside the flows it adds up', [{ year: 1770 }, { ...sugar, place: 'british_west_indies', scope: 'only sugar in hogsheads, to Great Britain' }], [during(1770), sent('jamaica')]],
    ['all ports beside a flow of people sold on', [during(1784, 1787), { series: 'captives_shipped_on', place: 'british_west_indies' }], [during(1784, 1787), { good: 'captives', leg: 'onward', overlap: 'captives-dominica-french_caribbean' }]],
    ['all goods sold on beside a flow to one country', [{ year: 1768 }, { ...sugar, series: 'sugar_reexported', place: 'st_eustatius', scope: 'only registered exports' }], [during(1768), sent('st_eustatius', 'netherlands', { leg: 'resale' })]],
    ['the flow of a region beside that of its island', [during(1787), sent('leeward_islands')], [during(1787), sent('antigua')]],
    ['a crop beside the export made from it', [{ year: 1776 }, { ...sugar, series: 'sugar_made', place: 'grenada' }], [during(1776), sent('grenada', 'england', { overlap: 'sugar-grenada-england-muscovado' })]],
    ['an import beside what one colony sent', [{ year: 1788 }, { ...sugar, series: 'sugar_imported', place: 'england', scope: 'only from British colonies to England' }], [during(1788), sent('jamaica')]],
    ['landings on a coast beside those of one company', [during(1776, 1800), { good: 'captives', leg: 'first', overlap: 'captives-african_origins-cuba' }], [during(1783, 1793), { series: 'captives_landed', place: 'west_indies', scope: 'only people landed from Liverpool ships' }]],
  ])('catches %s', (_, total, part) => {
    expect(pair(total, part)).toEqual([expect.stringMatching(/^pair\/(obs|flw)\/00\d and pair\/(obs|flw)\/00\d may count the same/)]);
    // The link that the fault asks for settles it, alone or in a list.
    const name = 'leg' in total[1] ? total[1].overlap! : `${(total[1] as JudgedFact).series ?? 'population'}-${(total[1] as JudgedFact).place ?? 'barbados'}-${total[0].from ?? total[0].year}`;
    const named: One = [total[0], { ...total[1], overlap: name }];
    expect(pair(named, [part[0], { ...part[1], within: name }])).toEqual([]);
    expect(pair(named, [part[0], { ...part[1], within: ['sugar-brazil-portugal', name] }])).toEqual([]);
    expect(pair(named, [part[0], { ...part[1], within: 'sugar-brazil-portugal' }])).toHaveLength(1);
  });

  it('takes a name without its year as every figure in that row', () => {
    const total: One = [during(1701, 1725), { series: 'captives_shipped_on', place: 'west_indies', overlap: 'captives_shipped_on-west_indies-1701' }];
    const port = (within: string): One => [during(1626, 1800), { series: 'captives_shipped_on', place: 'dutch_antilles', within }];
    expect(pair(total, port('captives_shipped_on-west_indies'))).toEqual([]);
    expect(pair(total, port('captives_shipped_on-jamaica'))).toHaveLength(1);
  });

  it.each<[string, One, One]>([
    ['two islands', [{ year: 1774 }, { place: 'antigua' }], [{ year: 1774 }, { place: 'nevis' }]],
    ['two groups', [{ year: 1774, group: 'european' }, { place: 'leeward_islands' }], [{ year: 1774, group: 'african_enslaved' }, { place: 'antigua' }]],
    ['other years', [during(1714, 1734), { ...sugar, place: 'leeward_islands' }], [{ year: 1770 }, { ...sugar, place: 'antigua' }]],
    ['periods that only touch', [during(1701, 1725), { series: 'captives_landed' }], [during(1725, 1750), { series: 'captives_landed' }]],
    ['two witnesses to one year', [{ year: 1684 }, {}], [{ year: 1684 }, {}]],
    ['two companies', [during(1701, 1725), { series: 'captives_landed', scope: 'only the West India Company' }], [during(1710, 1720), { series: 'captives_landed', scope: 'only the port of Bridgetown' }]],
    ['raw sugar and white', [{ year: 1788 }, { ...sugar, place: 'saint_domingue', scope: 'only raw sugar' }], [during(1788), sent('saint_domingue', 'france', { overlap: 'sugar-saint_domingue-france-clayed' })]],
    ['sugar and rum', [{ year: 1788 }, { ...sugar }], [{ year: 1788 }, { ...sugar, series: 'rum_exported' }]],
    ['people living on an island and people landed there', [{ year: 1774 }, {}], [{ year: 1774 }, { series: 'captives_landed' }]],
    ['exports to anywhere and imports from anywhere', [{ year: 1788 }, { ...sugar, place: 'cuba' }], [{ year: 1788 }, { ...sugar, series: 'sugar_imported', place: 'france' }]],
    ['prices', [{ year: 1788 }, { ...sugar, series: 'sugar_price', place: 'leeward_islands' }], [{ year: 1788 }, { ...sugar, series: 'sugar_price', place: 'antigua' }]],
    ['a total kept out of the atlas', [{ year: 1774 }, { place: 'leeward_islands', rule: 'never', why }], [{ year: 1774 }, { place: 'antigua' }]],
  ])('leaves alone %s', (_, one, other) => {
    expect(pair(one, other)).toEqual([]);
  });
});

describe('overlapFaults', () => {
  const company = 'small/flw/005';
  const landings = 'small/flw/001';
  const row = (changes: Partial<Overlap> = {}): Overlap => ({
    overlap: whole, draw: landings, others: [company], why: 'The Company sold some of the people already counted when they landed.', ...changes,
  });
  const listed = (rows: Overlap[], spoil: (file: FactsFile) => void = () => {}, waiting: Dossier[] = []) => {
    const file = clean();
    spoil(file);
    return overlapFaults(rows, [{ dossier: small, file }], waiting);
  };

  it('passes a table that lists every part beside its whole', () => {
    expect(listed([row()])).toEqual([]);
  });

  it.each<[string, Overlap[], RegExp]>([
    ['a part left out', [], /flw\/005 and small\/flw\/001.*no row/],
    ['an item that does not exist', [row({ others: [company, 'small/flw/099'] })], /"small\/flw\/099" is no observation or flow/],
    ['an item both drawn and left out', [row({ others: [company, landings] })], /both drawn and left out/],
    ['an empty list', [row(), row({ draw: 'small/flw/003', overlap: 'sugar-barbados-england', others: [] })], /leaves nothing out/],
    ['a wrong name', [row({ overlap: 'captives-african_origins-jamaica' })], /is sorted under "captives-african_origins-barbados"/],
    ['one item drawn in two rows', [row(), row()], /two rows/],
    ['an item id in the why', [row({ why: 'See small/flw/001.' })], /names an item id/],
    ['a field too many', [{ ...row(), by: 'someone' } as Overlap], /unknown field "by"/],
  ])('catches %s', (_, rows, fault) => {
    expect(listed(rows).join('\n')).toMatch(fault);
  });

  it('catches a drawn item that the sorter kept out of the atlas', () => {
    const backwards = (f: FactsFile) => { f.flows[company]!.rule = 'never'; f.flows[landings]!.within = `${whole}-company`; };
    expect(listed([row({ draw: company, others: [landings], overlap: `${whole}-company` })], backwards)).toEqual([expect.stringMatching(/sorted never/)]);
  });

  it('catches a part that only shares a row with its whole, or that is left out without being within', () => {
    const third = 'small/flw/003';
    const shares = [row({ overlap: 'sugar-barbados-england', draw: third, others: [company, landings] })];
    const both = (f: FactsFile) => { f.flows[company]!.within = [whole, 'sugar-barbados-england']; f.flows[landings]!.within = 'sugar-barbados-england'; };
    expect(listed(shares, both)).toEqual([expect.stringMatching(/flw\/005 and small\/flw\/001 count the same, but no row holds both/)]);
    expect(listed([...shares, row()], both)).toEqual([]);
    expect(listed([row({ others: [company, third] })])).toEqual([expect.stringMatching(/flw\/003 is left out by the row "captives-african_origins-barbados", so within must name it/)]);
  });

  it('asks for a row under each name in a list, and under each year of a row of figures', () => {
    const years = rewrite('small/obs/005', { year: 1770 });
    const file = clean();
    Object.assign(file.facts['small/obs/005']!, { overlap: 'sugar_exported-barbados-1770' });
    Object.assign(file.flows['small/flw/003']!, { within: 'sugar_exported-barbados' });
    const rows = (...more: Overlap[]) => overlapFaults([row(), ...more], [{ dossier: years, file }], []);
    expect(rows().join('\n')).toMatch(/flw\/003 and small\/obs\/005 count the same, but no row holds both/);
    expect(rows(row({ overlap: 'sugar_exported-barbados-1770', draw: 'small/obs/005', others: ['small/flw/003'] }))).toEqual([]);
  });

  it('takes the drawn copy of a count from the item marked draw', () => {
    const name = 'sugar_exported-barbados-1788';
    const twice = (f: FactsFile) => {
      Object.assign(f.facts['small/obs/005']!, { overlap: name, draw: true });
      Object.assign(f.facts['small/obs/009']!, { overlap: name });
    };
    const copies = (draw: string, other: string) => row({ overlap: name, draw, others: [other] });
    expect(listed([row(), copies('small/obs/005', 'small/obs/009')], twice)).toEqual([]);
    expect(listed([row(), copies('small/obs/009', 'small/obs/005')], twice)).toEqual([expect.stringMatching(/obs\/005 is marked draw/)]);
    expect(listed([row()], twice).join()).toMatch(/obs\/005 is marked draw/);
  });

  it('may draw an item from a dossier that is not sorted yet', () => {
    const later: Dossier = { ...small, id: 'later', observations: [], flows: [{ ...small.flows[2]!, id: 'later/flw/001' }] };
    const rows = [row(), row({ draw: 'later/flw/001', overlap: 'sugar-barbados-england', others: ['small/flw/003'] })];
    expect(listed(rows, () => {}, [later])).toEqual([]);
    expect(listed(rows).join()).toMatch(/"later\/flw\/001" is no observation or flow/);
  });
});

describe('units', () => {
  it('reads persons as people, and lets the sorted unit win', () => {
    expect(unitOf({ unit: 'persons' }, {}, rules)).toBe('people');
    expect(unitOf({ unit: 'hogsheads' }, { unit: 'hogsheads of 13 cwt' }, rules)).toBe('hogsheads of 13 cwt');
  });

  it('drops "per year", which every yearly figure means', () => {
    expect(unitOf({ unit: 'barrels per year' }, {}, rules)).toBe('barrels');
    expect(unitOf({ unit: 'per 1,000 people a year' }, {}, rules)).toBe('per 1,000 people a year');
    expect(unitOf({ unit: 'arrobas a year' }, {}, rules)).toBe('arrobas a year');
  });

  it('leaves the length of a flow to its own field', () => {
    expect(unitOf({ unit: 'people in the period', commodity: 'enslaved people' }, {}, rules)).toBe('people');
    expect(unitOf({ unit: 'people in the period' }, {}, rules)).toBe('people in the period');
  });

  it('never guesses which pound or which hogshead', () => {
    for (const unit of ['pounds', 'livres', 'libras', 'tons', 'barrels']) expect(rules.aliases[unit]).toBeUndefined();
    expect(weightOf('hogsheads', rules)).toBeNull();
  });

  it('weighs a thousand pounds as a thousand pounds', () => {
    const [low, high] = weightOf('thousand lb', rules)!;
    expect(low).toBeCloseTo(453.54, 1);
    expect(high).toBeCloseTo(453.59, 1);
  });
});

describe('repeatedIds', () => {
  it('finds an id written twice, which parsing would hide', () => {
    expect(repeatedIds('{ "a/obs/001": {}, "a/obs/002": {}, "a/obs/001": {} }')).toEqual(['a/obs/001']);
    expect(repeatedIds('{ "a/obs/001": { "why": "a/obs/001 is weak" } }')).toEqual([]);
  });
});
