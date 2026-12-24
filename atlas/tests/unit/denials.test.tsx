// The atlas never says that no record was found beside a record that it has. Every place, group and mark is asked for every sentence of that kind,
// and every record of the atlas that could give it the lie is held against the sentence. The marks are asked for every year. The pages are asked for
// every seventh: DENIAL_YEARS=1 asks for all of them, and DENIALS_OUT=<file> writes down what was found.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import * as people from '../../src/map/layers/people.ts';
import { CrossingsPanel } from '../../src/map/layers/CrossingsPanel.tsx';
import { GROUPS, isActive, placesOn } from '../../src/map/places.ts';
import { livedOf } from '../../src/map/table/words.ts';
import type { PageFact, PageFlow, PlaceFile } from '../../src/model/data.ts';
import { spanOf } from '../../src/model/periods.ts';
import { range } from '../../src/model/rules.ts';
import { PlaceView } from '../../src/pages/PlacePage.tsx';
import { OfTheYear } from '../../src/pages/sections/People.tsx';
import { isFlow, peopleOf, toldFor, yearsOf } from '../../src/pages/sections/people-chart.ts';
import { isGoods, measureName } from '../../src/pages/sections/trade-ribbons.ts';
import type { StoryFile } from '../../src/pages/types.ts';
import { goodsOf } from '../../src/ui/LayerKey.tsx';
import { placeCounts, sentence } from '../../src/ui/TimeSlider.tsx';

vi.setConfig({ testTimeout: 1_200_000 });
const read = (name: string) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
const data: AtlasData = { places: read('places.json'), facts: read('facts-map.json'), flows: read('flows.json'), holdings: read('holdings.json'), events: read('events.json'), coverage: read('coverage.json'), areas: read('areas/caribbean.geojson') };
const files = new Map<string, PlaceFile>(readdirSync(new URL('../../public/data/place/', import.meta.url)).map((name) => read(`place/${name}`)).map((file: PlaceFile) => [file.place.id, file]));
/** The three written pages are asked as the reader sees them, with their story. */
const stories = new Map<string, StoryFile>(readdirSync(new URL('../../public/data/story/', import.meta.url)).map((name) => read(`story/${name}`)).map((story: StoryFile) => [story.id, story]));
const rowOf = (id: string) => data.places.find((row) => row.id === id);
const nameOf = (id: string) => rowOf(id)?.name ?? id;
const above = (id: string): string[] => { const up = rowOf(id)?.partOf; return up ? [up, ...above(up)] : []; };
const within = new Map([...files.keys()].map((id) => [id, [...files.keys()].filter((other) => above(other).includes(id))]));
const [FIRST, LAST, STEP] = [1492, 1804, Number(process.env.DENIAL_YEARS ?? 7)];

// ---- What the atlas has: for a kind of record, the ids that a page has for a year

type Has = (id: string, year: number) => string[];
interface Dated { id: string; from: number; to: number }
/** Read once for each page. */
const having = (of: (file: PlaceFile) => Dated[]): Has => {
  const known = new Map<string, Dated[]>();
  return (id, year) => {
    const file = files.get(id);
    if (!file) return [];
    if (!known.has(id)) known.set(id, of(file));
    return known.get(id)!.filter(({ from, to }) => from <= year && year <= to).map((one) => one.id);
  };
};
const dated = (rows: { id: string; yearFrom: number; yearTo: number | null }[]): Dated[] => rows.map(({ id, yearFrom, yearTo }) => ({ id, from: yearFrom, to: yearTo ?? yearFrom }));
const periods = (life: PlaceFile['life']): Dated[] => life.flatMap(({ id, period }) => { const span = spanOf(period); return span ? [{ id, from: span[0], to: span[1] }] : []; });
/** Daily life as the page tells it: from the story where there is one, and of work where its heading or its records say so. */
const daily = ({ place, life }: PlaceFile, onlyWork: boolean): Dated[] => {
  const told = stories.get(place.id)?.day ?? [], ofWork = new Set(life.filter(({ aspect }) => aspect === 'work').map(({ id }) => id));
  if (told.length === 0) return periods(life.filter(({ id }) => !onlyWork || ofWork.has(id)));
  return told.filter(({ aspect, lines }) => !onlyWork || /\bwork\b|fishing|servants/i.test(aspect) || lines.some(({ cites }) => cites.some((id) => ofWork.has(id)))).map(({ aspect, from = FIRST, to = LAST }) => ({ id: aspect, from, to }));
};
/** Trade in goods that the page tells in words: among daily life, and in a tie that names what changed hands. */
const goodsInWords = ({ place, ties }: PlaceFile): Dated[] => [
  ...(stories.get(place.id)?.day ?? []).filter(({ aspect }) => /trade|buying/i.test(aspect)).map(({ aspect, from = FIRST, to = LAST }) => ({ id: aspect, from, to })),
  ...dated(ties.filter(({ nature, cite }) => nature === 'trade' && /\b(sugar|tobacco|cotton|cloth|hammocks|turtles?|fish|game|hides|salt|cattle)\b/i.test(cite.text))),
];
const populations = (file: PlaceFile): PageFact[] => file.facts.filter((fact) => fact.metric === 'population' && fact.basis === 'people' && range(fact) !== null);
/** Counts of some of the people only: they do not answer how many lived here, but a page or mark that says that no record was found names them. */
const ofSome = (file: PlaceFile): PageFact[] => file.facts.filter(({ metric }) => ['workers', 'servants', 'church_members', 'landowners', 'tributaries', 'households', 'fighting_men'].includes(metric));
const reachOf = ({ id, year, reach }: PageFact): Dated => ({ id, from: reach?.[0] ?? year - 12, to: reach?.[1] ?? year + 12 });
const itsYears = (item: PageFact | PageFlow): Dated => ({ id: item.id, from: yearsOf(item)[0], to: yearsOf(item)[1] });
/** Figures for a group that this place is counted in, by the page that has them. */
const together = (file: PlaceFile, of: (fact: PageFact) => Dated): Dated[] => (file.place.kind === 'nation' ? [] : file.countedWith ?? []).filter((row) => row.of === 'population')
  .flatMap(({ place, item }) => { const fact = files.get(place)?.facts.find(({ id }) => id === item); return fact ? [of(fact)] : []; });
const makes = (file: PlaceFile, not: RegExp) => dated(file.economy.filter(({ commodity }) => !not.test(commodity)));
const HAS = {
  goods: having((file) => makes(file, /captive|enslaved (africans|people (as|for))/i)),
  work: having((file) => makes(file, /captive|runaway|enslaved (africans|people (as|for))/i)),
  goodsInWords: having(goodsInWords),
  dailyWork: having((file) => daily(file, true)),
  day: having((file) => daily(file, false)),
  rule: having((file) => (file.place.kind === 'nation' ? [] : dated(file.motherCountry))),
  ties: having(({ ties }) => dated(ties)),
  events: having(({ events }) => events.map(({ id, year }) => ({ id, from: year, to: year }))),
  landed: having((file) => { const { landed, moved, within } = peopleOf(file); return [...landed, ...within.filter(isFlow), ...moved.filter((item) => (isFlow(item) ? item.good === 'captives' && item.leg === 'first' && item.to === file.place.id : item.metric === 'captives_landed'))].map(itsYears); }),
  moved: having((file) => { const { landed, moved, within } = peopleOf(file); return [...landed, ...moved, ...within.filter((item) => isFlow(item) || item.metric !== 'population')].map(itsYears); }),
  soldFrom: having(({ place, flows }) => flows.filter(({ good, leg, from }) => good === 'captives' && leg !== 'first' && from === place.id).map(itsYears)),
  soldTo: having(({ place, flows }) => flows.filter(({ good, leg, to }) => good === 'captives' && leg !== 'first' && to === place.id).map(itsYears)),
  people: having((file) => populations(file).map(reachOf)),
  counted: having((file) => populations(file).map(itsYears)),
  some: having((file) => ofSome(file).map(reachOf)),
  peopleTogether: having((file) => together(file, reachOf)),
  countedTogether: having((file) => together(file, itsYears)),
  goodsTogether: having((file) => (file.countedWith ?? []).filter(({ of, way }) => (way ? isGoods(of) : measureName(of) !== null)).map(({ item, years }) => ({ id: item, from: years[0], to: years[1] }))),
};

// ---- What is said

interface Found { kind: string; relation: string; id: string; year: number; records: string[]; said: string }
const found: Found[] = [], wider: Found[] = [], asked = new Map<string, number>();
const textOf = (html: string) => html.replace(/<button type="button" class="cite".*?<\/button>/g, '').replace(/<[^>]*>/g, ' ').replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&').replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim();
const linksIn = (html: string) => new Set([...html.matchAll(/class="tbl-link"[^>]*>(.*?)<\/button>/g)].map(([, name]) => textOf(name!).replace(/[.,;:]$/, '').replace(/^the /i, '')));
const print = (element: ReactElement) => renderToStaticMarkup(element);

/** A sentence that denies: `own` records and those of a group stand against it, and so do those of the places within, unless the same words lead to their pages. */
function against(kind: string, id: string, year: number, html: string | undefined, { own = [], shared = [], inside, up }: { own?: string[]; shared?: string[]; inside?: Has; up?: Has }) {
  if (html === undefined) return;
  asked.set(kind, (asked.get(kind) ?? 0) + 1);
  const said = textOf(html), names = linksIn(html);
  const add = (list: Found[], relation: string, records: string[]) => { if (records.length > 0) list.push({ kind, relation, id, year, records, said }); };
  add(found, 'its own record', own);
  add(found, 'a record of it and others together', / alone\b|counted with /.test(said) ? [] : shared);
  const isLed = (place: string) => [place, ...above(place)].some((one) => one !== id && !above(id).includes(one) && names.has(nameOf(one).replace(/^The /, '')));
  add(found, 'a record of a place within it', inside ? within.get(id)!.filter((place) => isActive(rowOf(place)!, year) || inside !== HAS.people).filter((place) => !isLed(place)).flatMap((place) => inside(place, year).map((item) => `${place} ${item}`)) : []);
  add(wider, 'a record of the wider place', up ? above(id).flatMap((place) => up(place, year).map((item) => `${place} ${item}`)) : []);
}

function askPage(id: string, file: PlaceFile, year: number) {
  const { place } = file, openPlace = () => {}, html = print(<PlaceView file={file} story={stories.get(id) ?? null} data={data} year={year} openPlace={openPlace} />);
  const sections = new Map([...html.matchAll(/<section class="(pg-[a-z]+)[^"]*".*?>(.*?)<\/section>/gs)].map(([, name, body]) => [name!, body!]));
  const saying = (html: string | undefined, denial: RegExp) => [...(html ?? '').matchAll(/<p[^>]*>.*?<\/p>/gs)].map(([paragraph]) => paragraph).find((paragraph) => denial.test(textOf(paragraph)));
  const card = sections.get('pg-card'), section = sections.get('pg-people'), ask = against;
  const data_ = peopleOf(file), own = HAS.people(id, year), shared = HAS.peopleTogether(id, year), inside = HAS.people;
  ask('card: how many people', id, year, saying(card, /^People: (.*[;:.] )?(no|for \d+ itself no) (record|figure).* (found|near)/i), { own, shared, inside });
  // No figure for all beside one for some of the people: the card and the section name the nearest of each kind.
  const unnamed = (html: string | undefined) => { const some = ofSome(file).filter((one) => HAS.some(id, year).includes(one.id)), text = textOf(html ?? ''); return some.filter((one) => !some.some((other) => other.metric === one.metric && other.group === one.group && text.includes(range(other)![1].toLocaleString('en-GB')))).map((one) => one.id); };
  const denied = saying(card, /^People: (.*[;:.] )?(no|for \d+ itself no) (record|figure).* (found|near)/i);
  ask('card: how many people, beside a count of some', id, year, denied, { own: unnamed(denied) });
  ask('card: main goods', id, year, saying(card, /^Main goods and trades: no record found/), { own: [...HAS.goods(id, year), ...HAS.goodsInWords(id, year)], shared: HAS.goodsTogether(id, year), inside: HAS.goods, up: HAS.goods });
  ask('card: main goods, only trade', id, year, saying(card, /^We have no summary of the main goods/), { own: HAS.goods(id, year), inside: HAS.goods, up: HAS.goods });
  if (section !== undefined) {
    const beside = people.looksBeside(place) ? people.beside(data, id, year) : null;
    const said = print(<OfTheYear {...{ file, year, nameOf, placeOf: rowOf, openPlace }} data={data_} beside={beside} openSource={() => {}} />), text = textOf(said);
    const denies = /\bno (record|figure)\b/i.test(text), told = toldFor(data_.rows, year).length > 0;
    ask('page: how many people, near the year', id, year, denies && !told ? said : undefined, { own, shared, inside });
    ask('page: how many people, beside a count of some', id, year, denies && !told && place.kind !== 'nation' ? said : undefined, { own: unnamed(said) });
    ask('page: how many people, in the year itself', id, year, denies && told ? said : undefined, { own: HAS.counted(id, year), shared: HAS.countedTogether(id, year), inside: HAS.counted });
    ask('page: people landed', id, year, saying(section, /(No record found|Nothing sorted so far tells) of people landed/), { own: HAS.landed(id, year), inside: HAS.landed, up: HAS.landed });
    ask('page: people brought or sent', id, year, saying(section, /^No record found for \d+\. The nearest/), { own: HAS.moved(id, year), inside: HAS.moved });
    const missing = textOf(saying(section, /^No separate figure found/) ?? '');
    if (missing && year === FIRST) for (const [name, group] of [['enslaved people', 'african_enslaved'], ['free people of colour', 'african_free'], ['white people', 'european'], ['Native people', 'indigenous']] as const) {
      const of = ({ facts }: PlaceFile) => facts.filter((fact) => fact.group === group && !/captives|migrants|deported/.test(fact.metric)).map((fact) => fact.id);
      if (missing.includes(name)) ask('page: groups without a record', id, year, missing, { own: of(file), shared: / as a whole| together/.test(missing) ? [] : within.get(id)!.flatMap((one) => of(files.get(one)!)) });
    }
  }
  ask('page: work', id, year, saying(sections.get('pg-work'), /No record found here of/), { own: /under A day here/.test(html) ? [] : HAS.dailyWork(id, year), inside: HAS.work, up: HAS.work });
  ask('page: work', id, year, saying(sections.get('pg-work'), /No record found here of the goods/), { own: HAS.goodsInWords(id, year) });
  ask('page: a day', id, year, saying(sections.get('pg-day'), /^No record found for/), { own: HAS.day(id, year), inside: HAS.day, up: HAS.day });
  ask('page: rule', id, year, saying(sections.get('pg-mother'), /No record found here for/), { own: HAS.rule(id, year), inside: HAS.rule, up: HAS.rule });
  ask('page: ties', id, year, saying(sections.get('pg-rel'), /No record found of a tie(?! between)/), { own: HAS.ties(id, year), inside: HAS.ties, up: HAS.ties });
  ask('page: timeline', id, year, /<li class="pg-thisyear">.*?<\/li>/s.exec(sections.get('pg-timeline') ?? '')?.[0].match(/.*no event found.*/s)?.[0], { own: HAS.events(id, year), inside: HAS.events, up: HAS.events });
  // Goods of the places within, by the way that the sentence speaks of. Of a place's own shipments and figures tests/unit/page-trade.test.tsx asks the same.
  for (const paragraph of (sections.get('pg-trade') ?? '').match(/<p[^>]*>.*?<\/p>/gs) ?? []) {
    const said = textOf(paragraph);
    // `No record found within 12 years of 1750` by itself stands under one chart, and speaks of its one measure.
    if (!/No record (of a shipment|found[ ,].*how much was).* within 12 years of|No record found.* within 12 years of .*how much was/.test(said)) continue;
    // Said of a group as a whole, it is true beside a record of one place in it.
    if (/ as a whole| together/.test(said)) continue;
    const led = linksIn(sections.get('pg-trade')!), ways = / how much was sent out/.test(said) ? ['from'] : / how much was brought in/.test(said) ? ['to'] : ['from', 'to'];
    ask('page: trade', id, year, paragraph, { own: (file.tradeWithin ?? []).filter(({ place, way, of }) => ways.includes(way) && ![place, ...above(place)].some((one) => led.has(nameOf(one).replace(/^The /, ''))) && of.some(([from, to]) => from - 12 <= year && year <= to + 12)).map(({ place, way }) => `${place} ${way}`) });
  }
  // A record of the wider place is not of this one alone. The head of the page leads there.
  if (wider.some((one) => one.id === id && one.year === year)) expect(above(id).some((up) => linksIn(html).has(nameOf(up).replace(/^The /, ''))) || id === 'st_martin', `${id} leads to the wider place`).toBe(true);
}

const lines = (some: Found[]) => [...new Set(some.map(({ kind, relation, id }) => `${kind} | ${relation} | ${id}`))].map((key) => {
  const those = some.filter(({ kind, relation, id }) => `${kind} | ${relation} | ${id}` === key);
  return `${key} | ${those.length}: ${those.slice(0, 4).map(({ year }) => year).join(', ')} | ${those[0]!.records.slice(0, 3).join(', ')} | ${those[0]!.said.slice(0, 260)}`;
});

/** The governor of Saint-Domingue counted men alone in 1669. That does not say how many people lived on Tortuga, which its mark speaks of. */
const ONLY_MEN = 'saint_domingue/obs/077';

describe('no sentence denies a record that the atlas has', () => {
  it('on the marks of the map, in every year', () => {
    const onMap = new Set(placesOn(data).map(({ id }) => id).filter((id) => !GROUPS.has(id)));
    for (let year = FIRST; year <= LAST; year++) for (const mark of people.view(data, year)) {
      if (!onMap.has(mark.place) || mark.state !== 'none') continue;
      const said = livedOf(mark), own = HAS.people(mark.place, year);
      // The words may tell the figure and deny it for the year itself alone.
      if (/^no record found$/i.test(mark.label)) against('mark, beside a count of some', mark.place, year, said, { own: ofSome(files.get(mark.place)!).filter(({ basis, id }) => basis === 'people' && HAS.some(mark.place, year).includes(id)).map(({ id }) => id) });
      against('mark', mark.place, year, said, { own: /own page; for \d+ itself/.test(said) ? HAS.counted(mark.place, year) : own, shared: (/; for \d+ itself/.test(said) ? HAS.countedTogether : HAS.peopleTogether)(mark.place, year).filter((id) => id !== ONLY_MEN) });
    }
  });

  it('with the figure of the page in the words of a mark that has none, and no other', () => {
    const met = new Set<string>();
    for (let year = FIRST; year <= LAST; year++) for (const { place, state, label, elsewhere } of people.view(data, year)) {
      const [, told] = /^(.*), on (?:its|their) own page; for \d+ itself no record found$/.exec(label) ?? [];
      if (state !== 'none' || !told) { if (state === 'none') expect(label, `${place} ${year}`).toMatch(elsewhere ? /; for \d+ itself no record found$/ : /^(no record found|a record without a usable number|about 800 salt rakers, estimated for 1776, on its own page; no record found|about 290,000 workers on the plantations, estimated for 1802, on its own page; no record found)$/); continue; }
      const fact = populations(files.get(place)!).filter(({ id }) => HAS.people(place, year).includes(id)).find((one) => {
        const [low, high] = range(one)!.map((n) => Math.round(n).toLocaleString('en-GB')), number = low === high ? `${one.kind === 'counted' ? '' : 'about '}${low} ` : `${low} to ${high} `;
        return told.startsWith(number) && told.includes(`${one.kind === 'counted' ? 'counted in' : one.kind === 'estimated' ? 'estimated for' : 'worked out'}`) && told.includes(String(one.year)) && (one.scope === 'whole' || told.includes(`, ${one.scope}`));
      });
      expect(fact, `${place} ${year}: ${label}`).toBeDefined();
      // The mark of a group is on the map only with a figure.
      if (!GROUPS.has(place)) met.add(`${place} ${fact!.id}`);
    }
    expect([...met].sort()).toEqual(['bahamas bermuda_bahamas/obs/022', 'berbice guianas/obs/018', 'cuba cuba/obs/050', 'kalinago taino_kalinago/obs/029', 'panama_maroons maroons/obs/010', 'santo_domingo santo_domingo/obs/030', 'santo_domingo santo_domingo/obs/031', 'santo_domingo_city santo_domingo/obs/032', 'willemstad dutch_antilles/obs/004']);
  });

  it('on the pages and their cards', () => {
    for (const [id, file] of files) for (let year = FIRST; year <= LAST; year += STEP) askPage(id, file, year);
  });

  it('on the slider, in the list of goods and in the panel of the crossings', () => {
    const counts = placeCounts(data, FIRST, LAST), onSlider = new Set(placesOn(data).map(({ id }) => id));
    const goods = goodsOf(data);
    for (let year = FIRST; year <= LAST; year++) {
      const { counted, together } = counts[year - FIRST]!, said = sentence(counts[year - FIRST]!);
      if (counted === 0) against('slider', 'all', year, said, { own: together > 0 && / only of /.test(said) ? [] : [...files.values()].filter(({ place }) => place.built && onSlider.has(place.id) && place.kind !== 'town').flatMap(({ place }) => HAS.counted(place.id, year)) });
      for (const { id, name, years } of goods) if (!years.some(([from, to]) => from <= year && year <= to)) {
        against('list of goods', id, year, `${name}: no record in ${year}`, { own: [...files.values()].flatMap(({ flows }) => flows).filter(({ good, yearFrom, yearTo }) => good === id && yearFrom <= year && year <= yearTo).map((flow) => flow.id) });
      }
    }
    for (const id of files.keys()) for (let year = FIRST; year <= LAST; year += STEP) {
      const said = textOf(print(<CrossingsPanel data={data} year={year} destination={id} openSource={() => {}} />));
      // "No record found in the SlaveVoyages table" speaks of the table alone.
      if (/No record found\./.test(said)) against('panel of the crossings', id, year, said, { own: HAS.landed(id, year) });
      for (const [title, records] of [['Sold on from here, or brought from another colony', [HAS.soldFrom, HAS.soldTo]], ['Sold on from here', [HAS.soldFrom]], ['Brought here from another colony', [HAS.soldTo]]] as const) {
        if (said.includes(`${title} No record found for these years.`)) against('panel of the crossings: sold on', id, year, said.slice(said.indexOf(title)), { own: records.flatMap((of) => of(id, year)) });
      }
    }
  });

  it('and so none is left', () => {
    if (process.env.DENIALS_OUT) writeFileSync(process.env.DENIALS_OUT, JSON.stringify({ asked: [...asked], found: lines(found), wider: lines(wider), counts: [...new Set([...found, ...wider].map(({ kind, relation }) => `${kind} | ${relation}`))].map((key) => [key, [...found, ...wider].filter(({ kind, relation }) => `${kind} | ${relation}` === key).length]) }, null, 1));
    expect(asked.size).toBeGreaterThan(12);
    expect(lines(found)).toEqual([]);
  });
});
