// People whose number stands on the mark of the island or colony beside them: their own mark, page and card must say so, and never "no record found".
import { readdirSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import * as people from '../../src/map/layers/people.ts';
import type { PeopleMark, PeoplePart } from '../../src/map/marks.ts';
import { GROUPS } from '../../src/map/places.ts';
import { livedOf } from '../../src/map/table/words.ts';
import type { PageFact, PageFlow, PlaceFile } from '../../src/model/data.ts';
import { PlaceView } from '../../src/pages/PlacePage.tsx';
import { ToldBeside, Year } from '../../src/pages/sections/People.tsx';
import { cutOff, peopleOf, toldFor } from '../../src/pages/sections/people-chart.ts';

// Every page and card in every year.
vi.setConfig({ testTimeout: 60_000 });
const read = <T,>(file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8')) as T;
const data = { places: read('places.json'), facts: read('facts-map.json'), flows: read('flows.json'), holdings: read('holdings.json'), events: read('events.json'), coverage: read('coverage.json'), areas: read('areas/caribbean.geojson') } as AtlasData;
const files = new Map(readdirSync(new URL('../../public/data/place/', import.meta.url)).map((name) => [name.replace('.json', ''), read<PlaceFile>(`place/${name}`)]));
const load = (id: string) => files.get(id)!;
const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);
const all = YEARS.map((year) => ({ year, marks: people.view(data, year) }));
const markOf = (place: string, year: number) => all[year - 1492]!.marks.find((mark) => mark.place === place)!;
const figures = ({ parts, total }: PeopleMark): PeoplePart[] => (total ? [...parts, total] : parts);
const row = (id: string) => data.places.find((place) => place.id === id)!;
const decode = (html: string) => html.replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&');
/** A name that is a link reads on without a gap, as on the screen. */
const words = (html: string) => decode(html.replace(/<button type="button" class="cite".*?<\/button>/g, '').replace(/<\/?(button|span|strong|b)\b[^>]*>/g, '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const nothing = () => {};
const beside = (place: string, year: number) => people.beside(data, place, year);
/** The page's part for the people and its card, as they stand in a year. */
const cardIn = (place: string, year: number) => /<section class="pg-card".*?<\/section>/.exec(renderToStaticMarkup(<PlaceView file={load(place)} story={null} data={data} year={year} openPlace={nothing} />))![0];
function partIn(place: string, year: number): string {
  const all = peopleOf(load(place)), own = toldFor(all.rows, year).length > 0 || cutOff(all.rows, year) !== null;
  return renderToStaticMarkup(<><ToldBeside beside={beside(place, year)} own={own} year={year} openPlace={nothing} openSource={nothing} /><Year data={all} year={year} place={row(place)} beside={beside(place, year)} /></>);
}

const from = (dossier: string, ...numbers: string[]) => numbers.map((number) => `${dossier}/obs/${number}`);
const TOWNS = from('maroons', '025', '031', '032', '043');
/** Every record on the map that counts these very people under another place's name, chosen by hand: its scope or its passage says who was counted. */
const RECORDS: Record<string, string[]> = {
  garifuna: from('ceded_islands', '032', '034', '077', '080', '082', '083'),
  // Dominica and St Vincent when only the Kalinago lived there, and those whom two French colonies listed.
  kalinago: [...from('ceded_islands', '001', '013', '033', '078', '079'), ...from('martinique_guadeloupe', '021', '045'), ...from('taino_kalinago', '018')],
  lucayan: from('bermuda_bahamas', '019'),
  ndyuka: from('maroons', '035'), saramaka: from('maroons', '035'),
  accompong: TOWNS, charles_town_maroons: TOWNS, moore_town: TOWNS, trelawny_town: TOWNS,
  taino: from('santo_domingo', '004', '005', '006', '007', '009', '011', '012', '013'),
};
/** Records that count them and stand on the page of another place, but on no mark. */
const ON_PAGES: Record<string, string[]> = {
  garifuna: ['ceded_islands/obs/035', 'taino_kalinago/obs/031'],
  ...Object.fromEntries(['accompong', 'charles_town_maroons', 'moore_town', 'trelawny_town'].map((town) => [town, ['jamaica/obs/033', 'maroons/obs/026', ...(town === 'trelawny_town' ? ['maroons/flw/003'] : [])]])),
};
/** The lists of 1530, which take in San Juan and one other town. */
const LISTS = from('puerto_rico_trinidad', '003', '005', '006');
/** Records of Native people or Maroons, on the map or only on a page, that are told for nobody else, and why. */
const LEFT: Record<string, string> = {
  ...Object.fromEntries(from('cuba', '001', '005', '007').map((id) => [id, 'does not name the people'])),
  ...Object.fromEntries(from('puerto_rico_trinidad', '002', '004', '005', '008', '053').map((id) => [id, 'does not name the people, or has people of several origins'])),
  ...Object.fromEntries(from('puerto_rico_trinidad', '029', '034', '039', '062', '065', '068', '073').map((id) => [id, 'does not name the peoples of Trinidad'])),
  'puerto_rico_trinidad/obs/007': 'people set free in one year, whom a bishop took for the own people of Puerto Rico, and no count of who lived there',
  'taino_kalinago/obs/024': 'does not name the people', 'taino_kalinago/obs/028': 'does not name the people', 'taino_kalinago/obs/008': 'people of one fleet, sent to Spain',
  'dutch_antilles/obs/001': 'people of Curaçao, who have no mark of their own', 'danish_west_indies/obs/025': 'does not say who they were',
  'jamaica/obs/005': 'does not say whether all were Taíno', 'guianas/obs/008': 'does not say which nation', 'guianas/obs/023': 'does not say which nation', 'guianas/obs/035': 'several nations, not named',
  'suriname/obs/051': 'does not say which nation', 'maroons/obs/040': 'other Maroons, who have no mark', 'maroons/obs/044': 'before the towns made peace',
  ...Object.fromEntries(from('ceded_islands', '036', '037', '038', '076').map((id) => [id, 'leaves both peoples of St Vincent out'])),
  'ceded_islands/obs/084': 'does not say how many of the prisoners were Garifuna',
  'martinique_guadeloupe/obs/017': 'free people of colour with an unknown number of Kalinago',
  'santo_domingo/obs/059': 'a settlement without a name', 'suriname/obs/013': 'leaves the Maroons out',
  'taino_kalinago/obs/014': 'men of three islands, 600 of them Africans. For its years the mark of the Kalinago has the figure of their own page',
  'suriname/obs/020': 'three peoples together in 1803: the Ndyuka and the Saramaka of that count stand on their own marks',
  'suriname/obs/017': 'the same figure as maroons/obs/035, in another dossier',
  'ceded_islands/obs/081': 'a second estimate for 1763, beside ceded_islands/obs/034', 'santo_domingo/obs/008': 'a second sum of the lists of 1514, beside santo_domingo/obs/009',
  'taino_kalinago/obs/017': 'says only that they were of African descent: that they were forebears of the Garifuna is our reading',
  'ceded_islands/obs/018': 'free people of colour, some of them perhaps Kalinago', 'puerto_rico_trinidad/obs/017': 'free people of colour, some of them with Native forebears',
  'jamaica/obs/070': 'does not say whether the Maroon towns are in it',
  'maroons/obs/045': 'does not name the people', 'maroons/obs/011': 'one band near Cartagena, long before San Basilio',
};
/** What a record can be of that never says how many a people were: a crew, a meeting, a share. */
const NO_NUMBER_OF_A_PEOPLE = new Set(['one_case', 'share_of_people']);

describe('a mark of people who were counted with a neighbour', () => {
  it('never says that no record was found while the record stands on the mark beside it, at any nation or town in any year', () => {
    const denied: Record<string, number> = {};
    let looked = 0;
    for (const { marks } of all) {
      const shown = new Set(marks.flatMap((mark) => figures(mark).map(({ item }) => item)));
      for (const { place, state } of marks) {
        if (!row(place).built || !['nation', 'town'].includes(row(place).kind)) continue;
        looked += 1;
        if (state === 'none' && (place === 'san_juan' ? LISTS : RECORDS[place] ?? []).some((item) => shown.has(item))) denied[place] = (denied[place] ?? 0) + 1;
      }
    }
    expect(looked).toBeGreaterThan(7000);
    expect(denied).toEqual({});
  });

  it('says how many, in which year, how it is known and on whose mark it stands', () => {
    expect(markOf('garifuna', 1788)).toEqual({ place: 'garifuna', state: 'counted_with', parts: [], with: 'st_vincent', label: 'about 5,000 people, estimated for 1787, on the mark of St Vincent' });
    expect(livedOf(markOf('garifuna', 1788))).toBe('About 5,000 people, estimated for 1787, on the mark of St Vincent.');
    expect(markOf('garifuna', 1735).label).toBe('about 6,000 people, estimated for 1735, on the mark of St Vincent');
    // Men in arms are never said to be the whole people.
    expect(markOf('garifuna', 1779).label).toBe('about 1,100 fighting men, only those in arms when France took the island, estimated for 1779, on the mark of St Vincent');
    // A range stays a range, and what nobody read in its source is said to be so.
    expect(markOf('garifuna', 1752).label).toBe('3,000 to 4,000 people, estimated for 1752 (a number we have only from a search result), on the mark of St Vincent');
    expect(markOf('lucayan', 1492).label).toBe('20,000 to 45,000 people, with the Turks and Caicos Islands, estimated for 1492 (a number we have only from a search result), on the mark of the Bahamas');
    expect(markOf('taino', 1508).label).toBe('about 60,000 people on Hispaniola, estimated for 1508, on the mark of Santo Domingo (Hispaniola)');
    expect(markOf('taino', 1510).label).toContain('only people listed in the allotment');
  });

  it('says so where the record counts several peoples or towns together', () => {
    for (const place of ['ndyuka', 'saramaka']) expect(markOf(place, 1765)).toMatchObject({ with: 'suriname', label: '6,000 to 9,000 people, Ndyuka and Saramaka together, worked out by Nassy and others for 1760, on the mark of Suriname' });
    for (const place of ['accompong', 'charles_town_maroons', 'moore_town', 'trelawny_town']) {
      expect(markOf(place, 1788)).toMatchObject({ with: 'jamaica', label: 'about 1,300 people in all the Maroon towns together, estimated for 1787, on the mark of Jamaica' });
      expect(markOf(place, 1773).label).toBe('1,028 people in all the Maroon towns together, counted in 1773, on the mark of Jamaica');
      // A town's own count goes first.
      expect(figures(markOf(place, 1749)).map(({ year }) => year)).toEqual([1749]);
    }
    expect(markOf('san_juan', 1530)).toMatchObject({ with: 'puerto_rico', label: 'counted in 1530, in lists of two towns together, San Juan and San Germán' });
  });

  it('gives the Kalinago island by island, and adds nothing up', () => {
    expect(markOf('kalinago', 1735)).toMatchObject({ with: 'st_vincent', label: 'only for single islands: about 4,000 people, estimated for 1735, on the mark of St Vincent; 938 people, counted in 1732, on the mark of Dominica' });
    // In 1690 the mark of Martinique has them within another number, so it is told of that year of 1687 only.
    expect(markOf('kalinago', 1687).label).toContain('119 people inside the French colony, counted in 1687, on the mark of Martinique; 43 people');
    expect(markOf('kalinago', 1690).label).toBe('only for single islands: about 2,000 people, estimated for 1700, on the mark of Dominica; 43 people inside the French colony, without Marie-Galante, counted in 1687, on the mark of Guadeloupe');
    expect(markOf('kalinago', 1791).label).toBe('only for single islands: at most 20 to 30 households, estimated for 1791, on the mark of Dominica');
    // Their own record of 1674 goes first.
    expect(markOf('kalinago', 1674).state).toBe('exact');
  });

  it('names only records that count these people, and only where the mark beside it shows them, under their own year and kind', () => {
    const met = new Map<string, Set<string>>();
    for (const { year, marks } of all) {
      const on = new Map(marks.map((mark) => [mark.place, mark]));
      for (const mark of marks) {
        const { told } = beside(mark.place, year);
        if (told === null) { expect(RECORDS[mark.place] === undefined || mark.with === undefined, `${mark.place} ${year}`).toBe(true); continue; }
        expect(mark, `${mark.place} ${year}`).toMatchObject({ state: 'counted_with', parts: [], with: told.told[0]!.at.id, label: told.label });
        expect(mark.total).toBeUndefined();
        for (const { at, item, figure: said } of told.told) {
          const part = figures(on.get(at.id)!).find((one) => one.item === item)!;
          met.set(mark.place, (met.get(mark.place) ?? new Set()).add(item));
          expect(said).toContain({ counted: 'counted in', estimated: 'estimated for', modelled: 'worked out' }[part.kind]);
          expect(said).toContain(String(part.year));
          expect(said.includes('a number we have only from a search result')).toBe(part.unread === true);
          if (part.low !== part.high) expect(said).toContain(`${part.low.toLocaleString('en-GB')} to ${part.high.toLocaleString('en-GB')} `);
        }
      }
    }
    expect(Object.fromEntries([...met].map(([place, items]) => [place, [...items].sort()]))).toEqual(Object.fromEntries(Object.entries(RECORDS).map(([place, items]) => [place, [...items].sort()])));
  });

  it('leaves no record of a Native people or of Maroons undecided, in any page file', () => {
    const nations = new Set(data.places.filter(({ kind }) => kind === 'nation').map(({ id }) => id));
    const known = new Set([...Object.values(RECORDS).flat(), ...Object.values(ON_PAGES).flat(), ...Object.keys(LEFT)]);
    const names = /Maroon|Garifuna|Kalinago|Ta[ií]no|Lucayan|Ndyuka|Saramaka|Accompong|Trelawny|Moore Town|Charles Town/, open = new Map<string, string>(), met = new Set<string>();
    for (const { flows } of files.values()) for (const { id } of flows) met.add(id);
    for (const [id, { facts }] of files) for (const fact of facts.flatMap((one): PageFact[] => [one, ...(one.also ?? [])])) {
      met.add(fact.id);
      if (fact.basis === 'not_people' || NO_NUMBER_OF_A_PEOPLE.has(fact.metric) || nations.has(id) || known.has(fact.id)) continue;
      // The words of the record name them, or its group is theirs. A count that says it leaves them out is none of them.
      if (!(fact.group === 'indigenous' || names.test(`${fact.scope} ${fact.group.startsWith('african') || fact.group === 'other' ? `${fact.cite.text ?? ''} ${fact.warn ?? ''}` : ''}`)) || /without .*(Maroon|Native)|non-Native/.test(fact.scope)) continue;
      open.set(fact.id, `${id}: ${fact.group}, ${fact.scope}, ${fact.year}`);
    }
    expect(Object.fromEntries(open)).toEqual({});
    // No reason is kept for a record that is gone.
    expect([...known].filter((id) => !met.has(id))).toEqual([]);
  });

  it('is silent across a break: the wars of 1795 ended both St Vincent and Trelawny Town as they had been', () => {
    const breaks = (JSON.parse(readFileSync(new URL('../../../curation/breaks.json', import.meta.url), 'utf8')) as { places: string[]; year: number; groups?: string[]; items?: string[] }[]);
    const facts = new Map(data.facts.map((fact) => [fact.id, fact]));
    let told = 0;
    for (const { year, marks } of all) for (const { place } of marks) for (const { item } of beside(place, year).told?.told ?? []) {
      const fact = facts.get(item)!;
      told += 1;
      expect(Math.abs(fact.year - year), `${place} ${year}`).toBeLessThanOrEqual(12);
      expect(breaks.some((cut) => (cut.items ? cut.items.includes(item) : cut.places.includes(fact.place) && (cut.groups === undefined || cut.groups.includes(fact.group))) && (fact.year < cut.year) !== (year < cut.year)), `${place} ${year} ${item}`).toBe(false);
    }
    expect(told).toBeGreaterThan(400);
    for (const [place, year] of [['garifuna', 1797], ['trelawny_town', 1796], ['accompong', 1796], ['kalinago', 1713], ['garifuna', 1700]] as const) expect([place, markOf(place, year).state]).toEqual([place, 'none']);
  });

  it('counts nobody twice: every other mark, every block and the line under the slider stay as they were', () => {
    const peoples = new Set([...Object.keys(RECORDS), 'san_juan']);
    const without = { ...data, places: data.places.filter(({ id }) => !peoples.has(id)) };
    for (const { year, marks } of all) {
      expect(marks.filter(({ place }) => !peoples.has(place)), String(year)).toEqual(people.view(without, year));
      const items = marks.flatMap((mark) => figures(mark).map(({ item }) => item));
      expect(new Set(items).size, String(year)).toBe(items.length);
    }
    // The line under the slider counts places with a figure of their own, from this list: no figure of a neighbour has come into it.
    for (const place of Object.keys(RECORDS)) {
      const own = new Set(load(place).facts.filter(({ metric }) => metric === 'population').map(({ year }) => year));
      expect(YEARS.filter((year) => data.coverage.counted![year - 1492]!.includes(place) && !own.has(year)), place).toEqual([]);
    }
  });
});

describe('the page of these people', () => {
  it('names in its file the same records as the map, without a number', () => {
    for (const { id, built, kind } of data.places) {
      if (!built || kind !== 'nation') continue;
      const rows = load(id).countedWith ?? [];
      expect([id, rows.map(({ item }) => item).sort()]).toEqual([id, [...RECORDS[id] ?? [], ...ON_PAGES[id] ?? []].sort()]);
      for (const { place, item } of rows) expect([...load(place).facts.flatMap((fact) => [fact.id, ...(fact.also ?? []).map((other) => other.id)]), ...load(place).flows.map((flow) => flow.id)], item).toContain(item);
      // Told as their own figures on another mark, never as people "counted in one figure" with an island.
      expect(peopleOf(load(id)).joint).toEqual([]);
    }
  });

  it('has on the page and on the card the figures of the mark in every year, with a link to the place, and on the page the source', () => {
    let said = 0;
    for (const place of Object.keys(RECORDS)) for (const { year } of all) {
      const told = beside(place, year).told;
      if (!told) continue;
      said += 1;
      const page = partIn(place, year), card = cardIn(place, year), figures = `${told.lead}${told.told.map(({ figure, the, at }) => `${figure}, on the mark of ${the}${at.name}`).join('; ')}.`;
      for (const text of [words(page), words(card)]) expect(text.toLowerCase(), `${place} ${year}`).toContain(figures.toLowerCase());
      // Until 1504 the page of the Taíno has another estimate beside the island's, so their mark names no number. The page and the card do.
      if (!(place === 'taino' && year <= 1504)) expect(livedOf(markOf(place, year))).toBe(`${figures.charAt(0).toUpperCase()}${figures.slice(1)}`);
      for (const { at, item } of told.told) for (const markup of [page, card]) expect(markup, item).toContain(`<button type="button" class="tbl-link">${at.name}</button>`);
      expect(page.match(/class="cite"/g)!.length).toBeGreaterThanOrEqual(told.told.length);
      expect(words(page) + words(card)).not.toMatch(/undefined|null|NaN|\[object/);
    }
    expect(said).toBeGreaterThan(400);
  });

  it('never denies below what stands above: no nation and no town has "no record found" or a "nearest record" beside a figure that is as near', () => {
    const denied: string[] = [];
    let both = 0;
    for (const { id, built, kind } of data.places) {
      if (!built || (kind !== 'nation' && id !== 'san_juan')) continue;
      for (const { year } of all) {
        if (!markOf(id, year)) continue;
        const { told } = beside(id, year), own = toldFor(peopleOf(load(id)).rows, year);
        if (!told) continue;
        const page = words(partIn(id, year)), card = words(cardIn(id, year)).split('Main goods')[0]!;
        if (own.length > 0) both += 1;
        const nearest = Math.min(...told.told.map((one) => Math.abs(one.year - year)));
        if (/no record found of how many|Nearest record/i.test(page + card) || (nearest === 0 && /no record found/i.test(page + card))) denied.push(`${id} ${year}`);
        // A figure for several towns or peoples: the page says that none was found for this one alone, and gives its own nearest.
        const alone = told.told[0]!.alone;
        if (alone) expect(page, `${id} ${year}`).toContain(own.length > 0 ? `No figure for ${alone} alone was found for ${year}. The nearest, ${own[0]!.year}:` : `No figure for ${alone} alone was found within 12 years of ${year}.`);
      }
    }
    expect(denied).toEqual([]);
    // Four towns in 1739 to 1743 and in 1760 and 1761, the Ndyuka in 1759 to 1769, the Kalinago in 1662 and the Taíno in 1492 to 1504.
    expect(both).toBe(4 * 7 + 11 + 1 + 13);
  });

  it('gives a town and a people its own older figure under its own name', () => {
    expect(words(partIn('accompong', 1739))).toMatch(/^About 940 people in all the Maroon towns together, estimated for 1739, on the mark of Jamaica\. .*No figure for Accompong alone was found for 1739\. The nearest, 1749: 85 free people of colour, counted\./);
    expect(words(partIn('ndyuka', 1765))).toContain('No figure for the Ndyuka alone was found for 1765. The nearest, 1757: 1,500 to 1,600 free people of colour, estimated.');
    expect(words(partIn('trelawny_town', 1788))).toContain('No figure for the Trelawny Town Maroons alone was found within 12 years of 1788.');
    const card = words(cardIn('ndyuka', 1765));
    expect(card).toContain('1,500 to 1,600');
    expect(card).toContain('6,000 to 9,000 people, Ndyuka and Saramaka together, worked out by Nassy and others for 1760, on the mark of Suriname.');
  });

  it('says of the Taíno how many were estimated on Hispaniola, beside the lower estimate of their own page', () => {
    for (const text of [words(partIn('taino', 1500)), words(cardIn('taino', 1500))]) expect(text).toContain('200,000 to 300,000 people on Hispaniola, estimated for 1492, on the mark of Santo Domingo (Hispaniola).');
    expect(words(partIn('taino', 1500))).toContain('The nearest on this page, 1492, only Hispaniola and Puerto Rico: at most 15,300 to 81,500 Native people');
  });
});

describe('a figure that is near and does not stand for the year', () => {
  it('has the words of its record, which the map does not have', () => {
    const records = (file: PlaceFile): [string, (PageFact | PageFlow) & { own: number }][] => [...file.facts.flatMap((fact) => [fact, ...(fact.also ?? [])]).map((one): [string, PageFact & { own: number }] => [one.id, { ...one, own: one.year }]), ...file.flows.map((one): [string, PageFlow & { own: number }] => [one.id, { ...one, own: one.yearFrom }])];
    const facts = new Map([...files.values()].flatMap(records));
    const met = new Set<string>();
    for (const place of Object.keys(ON_PAGES)) for (const { year } of all) {
      const { passed, some } = beside(place, year);
      for (const { item, year: own, figure, at } of [...some, ...(passed && ON_PAGES[place]!.includes(passed.item) ? [passed] : [])]) {
        met.add(item);
        const fact = facts.get(item)!;
        expect(fact.own, item).toBe(own);
        expect(records(load(at.id)).map(([id]) => id)).toContain(item);
        expect(figure).toContain(`${fact.kind === 'counted' ? '' : 'about '}${fact.value!.toLocaleString('en-GB')} `);
        expect(figure).toContain(`${{ counted: 'counted in', estimated: 'estimated for', modelled: 'worked out' }[fact.kind]} ${own}`);
        expect(figure.includes('only from a search result')).toBe(fact.cite.verification === 'search_snippet');
        // Any other number in the words is in the record's own.
        for (const [number] of figure.matchAll(/\d,\d{3}/g)) expect(`${fact.value!.toLocaleString('en-GB')} ${fact.cite.text} ${fact.warn}`, item).toContain(number);
      }
    }
    // The towns' count of 1749 lies in the years of their own.
    expect([...met].sort()).toEqual(['ceded_islands/obs/035', 'jamaica/obs/033', 'maroons/flw/003', 'taino_kalinago/obs/031']);
  });

  it('names the rival figures for those who were taken away, as people taken away, where no figure tells how many lived there', () => {
    const [many, few] = ['taino_kalinago/flw/001', 'santo_domingo/flw/002'].map((item) => load('bahamas').flows.find(({ id }) => id === item)!);
    expect([many!.good, few!.good, many!.value, few!.value]).toEqual(['native_captives', 'native_captives', 40000, 15000]);
    expect([many!.cite.text, few!.cite.text, few!.warn].join(' ')).toMatch(/More than 40,000 people, says Las Casas.*for the same raids, not more people.*Up to 15,000 people.*names no island/);
    const said = 'Two estimates say how many were taken away as captives: more than 40,000 people, by Las Casas, for about 1509 to 1514; and up to 15,000 people, by the judge Zuazo, who wrote in 1518 and names no island. '
      + 'They are rival figures for the same raids, never to be added up. Both are on the page of the Bahamas.';
    for (const { year } of all) {
      const told = beside('lucayan', year).takenAway;
      expect(told.map(({ item }) => item), String(year)).toEqual(year >= 1505 && year <= 1520 ? [many!.id, few!.id] : []);
      if (told.length === 0) continue;
      expect(words(partIn('lucayan', year))).toBe(`No record found of how many they were within twelve years of ${year}. ${said}`);
      expect(words(cardIn('lucayan', year))).toContain(`People: no record found of how many they were within twelve years of ${year}. ${said}`);
    }
  });

  it('is owned up to on the page and on the card in the same words, and never said to be the nearest where one is nearer', () => {
    const PRISONERS = '4,633 people who had surrendered, counted in 1796, on the page of St Vincent';
    const LANDED = '1,362 women and children among 2,026 people landed on Roatán, counted in 1797 (numbers we have only from a search result), on the page of Roatán';
    const say = (place: string, year: number, text: string) => {
      expect(words(partIn(place, year)), `${place} ${year}`).toContain(text.charAt(0).toUpperCase() + text.slice(1));
      expect(words(cardIn(place, year)), `${place} ${year}`).toContain(`People: ${text}`);
    };
    say('garifuna', 1796, `about 5,000 people, estimated for 1787, on the mark of St Vincent. There is also a count of some of them: ${PRISONERS}.`);
    for (const year of [1797, 1798, 1799]) say('garifuna', year, `no record found of how many they were in ${year}. The nearest figure that counts them all, about 5,000 people, estimated for 1787, does not stand for this year; it is on the page of St Vincent. There are also counts of some of them: ${PRISONERS}; and ${LANDED}.`);
    for (const year of [1800, 1802, 1804]) say('garifuna', year, `no record found of how many they were in ${year}. There are only counts of some of them: ${PRISONERS}; and ${LANDED}.`);
    for (const year of [1796, 1803]) say('trelawny_town', year, `no record found of how many they were in ${year}. The nearest figure that counts them all, about 1,400 people in all the Maroon towns together, estimated for 1791, does not stand for this year; it is on the page of Jamaica. There is also a figure for those who were shipped to Nova Scotia: about 500 people, estimated for 1796, on the page of Jamaica.`);
    say('trelawny_town', 1804, 'no record found of how many they were in 1804. There is only a figure for those who were shipped to Nova Scotia: about 500 people, estimated for 1796, on the page of Jamaica.');
    for (const place of ['accompong', 'charles_town_maroons', 'moore_town']) for (const year of [1796, 1799, 1803]) say(place, year, `no record found of how many they were in ${year}. The nearest figure that counts them, about 1,400 people in all the Maroon towns together, estimated for 1791, does not stand for this year; it is on the page of Jamaica.`);
    say('saramaka', 1750, 'no record found of how many they were in 1750. The nearest figure that counts them, 6,000 to 9,000 people, Ndyuka and Saramaka together, worked out by Nassy and others for 1760, does not stand for this year; it is on the page of Suriname.');
    // Nothing of this comes onto a mark. A count of prisoners speaks for no year before it.
    for (const { year } of all) {
      if (markOf('garifuna', year)) expect(markOf('garifuna', year).label).not.toMatch(/4,633|1,362|2,026/);
      expect(beside('garifuna', year).some.map(({ year: own }) => own)).toEqual([1796, 1797].filter((own) => own <= year));
    }
  });

  it('is named wherever there is one: "within twelve years" is said only where there is none', () => {
    const years = new Map([...files.values()].flatMap(({ facts, flows }): [string, number][] => [...facts.flatMap((fact) => [fact, ...(fact.also ?? [])]).map((fact): [string, number] => [fact.id, fact.year]), ...flows.map((flow): [string, number] => [flow.id, flow.yearFrom])]));
    // A count of prisoners speaks for no year before it.
    const near = (place: string, year: number) => [...RECORDS[place]!, ...ON_PAGES[place] ?? []].filter((id) => Math.abs(years.get(id)! - year) <= 12 && (years.get(id)! <= year || !['ceded_islands/obs/035', 'taino_kalinago/obs/031', 'maroons/flw/003'].includes(id)));
    for (const place of Object.keys(RECORDS)) for (const year of YEARS.filter((one) => markOf(place, one)?.state === 'none')) {
      if (toldFor(peopleOf(load(place)).rows, year).length > 0) continue;
      const denies = /within (12|twelve) years/.test(words(partIn(place, year)) + words(cardIn(place, year)));
      expect(denies, `${place} ${year}`).toBe(near(place, year).length === 0);
    }
  });

  it('is on the mark of the Kalinago for the years in which only their page has it', () => {
    for (const { year } of all) {
      const mark = markOf('kalinago', year), own = toldFor(peopleOf(load('kalinago')).rows, year);
      if (mark.state !== 'none') continue;
      expect(mark.label, String(year)).toBe(own.length === 0 ? 'no record found' : `about 4,000 people, estimated for 1674, on their own page; for ${year} itself no record found`);
      expect(own.length > 0).toBe(year >= 1663 && year <= 1672);
    }
    expect(livedOf(markOf('kalinago', 1668))).toBe('About 4,000 people, estimated for 1674, on their own page; for 1668 itself no record found of how many people lived here.');
  });
});

describe('pages that speak of others', () => {
  it('leads from several peoples under one name to those that have a figure', () => {
    const maroons = 'no record found of how many they were in all within twelve years of 1788. There are figures for some of them on their own pages: Accompong, Maroons of Bahoruco, Charles Town Maroons, Moore Town Maroons, Ndyuka, Saramaka and Trelawny Town Maroons.';
    expect(words(cardIn('maroons', 1788))).toContain(`People: ${maroons}`);
    expect(words(partIn('maroons', 1788))).toBe(`N${maroons.slice(1)}`);
    expect(words(cardIn('taino_kalinago', 1787))).toContain('There are figures for some of them on their own pages: Garifuna and Kalinago.');
    for (const place of ['maroons', 'taino_kalinago']) for (const { year, marks } of all) {
      const has = marks.filter((mark) => row(mark.place).partOf === place && (mark.state !== 'none' || mark.label.includes('on their own page'))).map((mark) => row(mark.place));
      expect(beside(place, year).members, `${place} ${year}`).toEqual(has);
      if (has.length === 0) expect(words(partIn(place, year))).toBe(`No record found of how many they were in all within twelve years of ${year}.`);
    }
  });

  it('leads from a group of islands or colonies to those in it that have a figure, and never says beside them that no record was found', () => {
    const groups = data.places.filter(({ id }) => GROUPS.has(id) && files.has(id) && !['maroons', 'taino_kalinago'].includes(id));
    const inside = (id: string, group: string): boolean => { const up = row(id).partOf; return up === group || (up !== undefined && GROUPS.has(up) && inside(up, group)); };
    let led = 0;
    for (const { id, built, active } of groups) for (const { year, marks } of all) {
      if (year < active[0] || year > active[1]) continue;
      const has = marks.filter((mark) => !GROUPS.has(mark.place) && inside(mark.place, id) && mark.parts.some(({ basis }) => basis === 'people')).map((mark) => row(mark.place).name);
      const section = words(partIn(id, year)), card = built ? words(cardIn(id, year)) : '', { places } = beside(id, year);
      // One figure for them all, or for a group within this one, stands before those of single islands.
      if (markOf(id, year)?.parts.length || has.length === 0) continue;
      const own = toldFor(peopleOf(load(id)).rows, year).length > 0, cut = cutOff(peopleOf(load(id)).rows, year) !== null;
      if (own) continue;
      expect(places?.length ?? 0, `${id} ${year}`).toBeGreaterThan(0);
      led += 1;
      if (!cut) for (const text of [section, ...(built ? [card] : [])]) {
        expect(text, `${id} ${year}`).toContain(`o figure for all of these places together was found within twelve years of ${year}. There ${places!.length > 1 ? 'are records on the pages' : 'is a record on the page'} of `);
        expect(text, `${id} ${year}`).not.toMatch(/o record found of how many/);
      } else if (built) expect(card, `${id} ${year}`).toMatch(/does not stand for this year: too much changed in between\. There (is a record|are records) on the pages? of /);
      for (const { name } of places!) expect(built ? card : section).toContain(name);
    }
    expect(led).toBeGreaterThan(800);
    expect(words(cardIn('ceded_islands', 1770))).toContain('People: no figure for all of these places together was found within twelve years of 1770. There are records on the pages of Dominica, Grenada, St Lucia, St Vincent and Tobago.');
    expect(words(cardIn('bermuda_bahamas', 1733))).toContain('There are records on the pages of the Bahamas and Bermuda.');
    // A year with a figure for the whole group says nothing more.
    expect(words(cardIn('leeward_islands', 1756))).not.toContain('There are records on the pages');
    expect(beside('foreign_caribbean', 1788).places).toBeNull();
  });

  it('says that the lists of two towns have numbers for the district of San Juan', () => {
    const text = 'counted in 1530, in lists of two towns together, San Juan and San Germán. Historians who add up these lists give some numbers for the district of San Juan: see Puerto Rico.';
    expect(words(cardIn('san_juan', 1530))).toContain(`People: ${text}`);
    expect(words(cardIn('san_juan', 1530))).not.toContain('No figure for San Juan alone');
    expect(words(partIn('san_juan', 1530))).toBe(`C${text.slice(1)}`);
    // The records do give them.
    const dossier = JSON.parse(readFileSync(new URL('../../../research/dossiers/puerto_rico_trinidad.json', import.meta.url), 'utf8')) as { observations: { id: string; note: string }[] };
    expect(dossier.observations.find(({ id }) => id === LISTS[1])!.note).toContain('774 people in the district of San Juan');
    expect(dossier.observations.find(({ id }) => id === LISTS[2])!.note).toContain('1,931 in the San Juan district');
    for (const { year } of all) expect((beside('san_juan', year).lists !== null) === (year >= 1521 && year <= 1542), String(year)).toBe(true);
    expect(words(partIn('san_juan', 1700))).toBe('');
  });
});

it('reads every page file that there is', () => {
  // A nation that is built later must be looked at here too.
  const nations = data.places.filter(({ kind, built }) => built && kind === 'nation').map(({ id }) => `${id}.json`);
  expect(readdirSync(new URL('../../public/data/place/', import.meta.url))).toEqual(expect.arrayContaining(nations));
});
