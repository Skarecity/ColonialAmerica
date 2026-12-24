// The shell of a place page, printed from the real files as the browser would first draw it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import type { PlaceFile } from '../../src/model/data.ts';
import { loadStory, mainGoods, PlacePage, PlaceView, STORIES } from '../../src/pages/PlacePage.tsx';
import { amount, itemsOf, SourceDrawer } from '../../src/pages/SourceDrawer.tsx';
import { isWhole, labelOf, peopleOf, toldFor } from '../../src/pages/sections/people-chart.ts';
import { Sources } from '../../src/pages/sections/Sources.tsx';
import type { StoryFile } from '../../src/pages/types.ts';

// The other sections have tests of their own.
vi.mock('../../src/pages/sections/People.tsx', () => ({ People: () => null }));
vi.mock('../../src/pages/sections/Work.tsx', () => ({ Work: () => null }));
vi.mock('../../src/pages/sections/Day.tsx', async (original) => ({ ...(await original<typeof import('../../src/pages/sections/Day.tsx')>()), Day: () => null }));
vi.mock('../../src/pages/sections/Relations.tsx', () => ({ Relations: () => null }));
vi.mock('../../src/pages/sections/Trade.tsx', () => ({ Trade: () => null }));
vi.mock('../../src/pages/sections/MotherCountry.tsx', () => ({ MotherCountry: () => null }));
vi.mock('../../src/pages/sections/Voices.tsx', () => ({ Voices: () => null }));
vi.mock('../../src/pages/sections/Timeline.tsx', () => ({ Timeline: () => null }));
vi.mock('../../src/pages/sections/Unknown.tsx', () => ({ Unknown: () => null }));
vi.mock('../../src/pages/sections/Disputes.tsx', () => ({ Disputes: () => null }));

const json = (file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8'));
const data = { places: json('places.json'), facts: json('facts-map.json'), flows: json('flows.json'), holdings: json('holdings.json'), events: json('events.json'), coverage: json('coverage.json'), areas: json('areas/caribbean.geojson') } as AtlasData;
const load = (id: string) => json(`place/${id}.json`) as PlaceFile;
const PLACES = ['barbados', 'saint_domingue', 'kalinago', 'nevis', 'cuba'];
const files = PLACES.map(load);
const storyOf = (id: string) => (existsSync(new URL(`../../public/data/story/${id}.json`, import.meta.url)) ? (json(`story/${id}.json`) as StoryFile) : null);
const nothing = () => {};
const built = data.places.filter((place) => place.built).map(({ id }) => id);

const decode = (html: string) => html.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&');
const words = (html: string) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const page = (file: PlaceFile, year: number, story: StoryFile | null = null) => renderToStaticMarkup(createElement(PlaceView, { file, story, data, year, openPlace: nothing }));
const card = (file: PlaceFile, year: number) => words(page(file, year).match(/<section class="pg-card".*?<\/section>/)![0]);
const drawer = (file: PlaceFile, items: string[], story: StoryFile | null = null) => renderToStaticMarkup(createElement(SourceDrawer, { items, file, story, onClose: nothing }));
const printedIds = (text: string) => text.match(/\b[a-z]+_[a-z_]+\b|\b[a-z_]+\/(obs|flw|rel|evt|life|eco|moc|quo)\/\d+/g) ?? [];

describe('the page of a place', () => {
  for (const file of files) {
    for (const year of [1492, 1650, 1700, 1762, 1788, 1804]) {
      it(`${file.place.name} in ${year} has no hole in its text`, () => {
        const text = words(page(file, year));
        expect(text).not.toMatch(/\b(NaN|undefined|null|Infinity)\b/);
        expect(printedIds(text)).toEqual([]);
      });
    }
  }

  it('says who held the place in the year', () => {
    // The holder is a link to its own page, so the full stop stands after the mark of the button.
    expect(words(page(load('barbados'), 1650))).toContain('1650: held by England .');
    expect(words(page(load('barbados'), 1788))).toContain('1788: held by Britain .');
    expect(words(page(load('cuba'), 1762))).toMatch(/1762: held partly by (Spain and partly by Britain|Britain and partly by Spain)/);
    expect(words(page(load('kalinago'), 1700))).toMatch(/1700: held land, all or in part, on .*Dominica/);
  });

  it('is a card with people and goods where no story is written', () => {
    const text = words(page(load('barbados'), 1788));
    expect(text).toContain('Full page to come');
    expect(text).toContain('Enslaved people');
    expect(text).toContain('Main goods and trades in 1788: raw sugar');
  });

  it('says on the card which part of the people a figure counts', () => {
    expect(card(load('dominica'), 1750)).toContain('Part of the people only French settlers and the people they enslaved 3,032 source estimated , 1745');
    const kitts = card(load('st_kitts'), 1680);
    expect(kitts).toContain('Enslaved people only the English part 1,436');
    expect(kitts).toContain('White people only the English part 1,897');
  });

  it('leaves no group off the card that the People section tells of', () => {
    expect(card(load('nevis'), 1750)).toMatch(/Enslaved people 8,380 source \w+ , 1756/);
    expect(card(load('st_kitts'), 1750)).toMatch(/Enslaved people 21,891 source \w+ , 1756/);
    for (const id of built) {
      const file = load(id);
      for (const year of [1650, 1700, 1750, 1788]) {
        const text = card(file, year);
        expect(text, `${id} ${year}`).not.toMatch(/\b(NaN|undefined|null)\b/);
        for (const fact of toldFor(peopleOf(file).rows, year).flatMap(({ facts }) => facts)) {
          if (isWhole(fact)) expect(text, `${id} ${year}`).toContain(labelOf(fact.group));
          if (fact.group === 'total' && fact.basis === 'people' && !isWhole(fact)) expect(text, `${id} ${year}`).toContain('Part of the people');
          expect(text, `${id} ${year}`).toContain(`${amount(fact)!.replace(/ people$/, '')} source ${fact.kind}`);
          if (fact.scope !== 'whole') expect(text.toLowerCase(), `${id} ${year}`).toContain(fact.scope.replace(/^only /, '').toLowerCase());
        }
      }
    }
  });

  it('never lets a comma or a full stop after a link begin a line', () => {
    for (const id of built) {
      for (const year of [1650, 1788]) {
        const loose = page(load(id), year).replace(/<span class="pg-keep">.*?<\/span>/g, '');
        expect(loose, id).not.toMatch(/<\/button>(<\/span>)*[,.;]/);
      }
    }
    expect(words(page(load('kalinago'), 1650))).toMatch(/1650: held land, all or in part, on .*Dominica , .* and [^,.]+ \. \d+ sources/);
  });

  it('says that no goods are on record only where the file has none for the year', () => {
    const goods = /^(?!captives|native_captives|migrants|deported)\w+_(exported|imported|reexported|made)$|^exports_value$|^ships$/;
    const step = Number(process.env.PAGE_YEARS ?? 7);
    const said = { none: 0, under: 0 };
    for (const { id, built: whole } of data.places) {
      if (!whole) continue;
      const file = load(id);
      for (let year = 1492; year <= 1804; year += step) {
        const known = file.flows.some(({ good, yearFrom, yearTo }) => !['captives', 'native_captives', 'migrants', 'deported'].includes(good) && yearFrom <= year && year <= yearTo)
          || file.facts.some((fact) => fact.basis === 'not_people' && fact.show === 'line' && goods.test(fact.metric) && (fact.years?.[0] ?? fact.year) <= year && year <= (fact.years?.[1] ?? fact.year));
        const text = card(file, year);
        if (text.includes('Main goods and trades: no record found')) { said.none += 1; expect(known, `${id} ${year}`).toBe(false); }
        if (text.includes('What is on record is under Trade')) { said.under += 1; expect(known, `${id} ${year}`).toBe(true); }
      }
    }
    expect(Math.min(said.none, said.under)).toBeGreaterThan(10);
    expect(card(load('st_kitts'), 1730)).toContain('We have no summary of the main goods and trades for 1730. What is on record is under Trade.');
  }, 60_000);

  it('gives the Dutch islands only their part of St Martin', () => {
    const text = words(page(load('st_martin'), 1788));
    expect(text).toMatch(/The Dutch part of the island belongs with the Dutch Caribbean islands ?\./);
    expect(text).not.toContain('Part of the Dutch Caribbean islands');
  });

  it('says so when a place is only partly built', () => {
    expect(words(page(load('british_west_indies'), 1788))).toContain('has not been researched yet');
  });

  it('never lists people among the goods', () => {
    for (const id of built) {
      for (let year = 1500; year <= 1804; year += 20) {
        expect(mainGoods(load(id), year).map((row) => row.commodity).filter((name) => /captive|slave trade|enslaved Africans/i.test(name))).toEqual([]);
      }
    }
  });

  it('prints the lede of a story with its sources in place of the summary', () => {
    const file = load('barbados');
    const story: StoryFile = { id: 'barbados', lede: [{ text: 'Sugar <b>made</b> it.', cites: ['barbados/evt/001'] }], periods: [], actors: [], ties: [], day: [], voices: [], unknown: [], cites: {}, sources: [] };
    const html = page(file, 1788, story);
    expect(words(html)).toContain('Sugar <b>made</b> it. source');
    expect(words(html)).not.toContain('Full page to come');
    expect(words(html)).not.toContain('our own summary');
  });

  it('prints each written story whole, and can open everything that it cites', () => {
    for (const file of files) {
      const story = storyOf(file.place.id);
      if (!story) continue;
      const text = words(page(file, 1788, story));
      expect(text).not.toMatch(/\b(NaN|undefined|null)\b/);
      expect(printedIds(text)).toEqual([]);
      for (const { text: line } of story.lede) expect(text).toContain(line.replace(/\s+/g, ' ').trim());
      const all = itemsOf(file, story);
      const lines = [...story.lede, ...story.unknown, ...story.periods.flatMap((p) => p.lines), ...story.day.flatMap((d) => d.lines)];
      const cited = [...lines.flatMap(({ cites }) => cites), ...story.ties.map(({ item }) => item), ...story.voices.map(({ item }) => item)];
      expect(cited.filter((id) => !all.has(id)), file.place.id).toEqual([]);
    }
  });

  it('first says that it is loading', () => {
    expect(words(renderToStaticMarkup(createElement(PlacePage, { id: 'barbados', year: 1788 })))).toContain('Loading the page');
  });
});

describe('the story file', () => {
  const answer = (status: number, body: string, type: string) => () => Promise.resolve(new Response(body, { status, headers: { 'content-type': type } }));
  it('is null where there is none', async () => {
    expect(await loadStory('nevis', answer(404, '', 'text/plain'))).toBeNull();
    expect(await loadStory('nevis', answer(200, '<!doctype html>', 'text/html'))).toBeNull();
  });
  it('is asked for only where one is written, and then always', () => {
    const written = readdirSync(new URL('../../public/data/story', import.meta.url)).map((name) => name.replace(/\.json$/, ''));
    expect([...STORIES].sort()).toEqual(written.sort());
    expect(written.filter((id) => data.places.find((place) => place.id === id)?.page !== 'full')).toEqual([]);
  });
  it('is an error where the server fails', async () => {
    await expect(loadStory('nevis', answer(500, '', 'text/plain'))).rejects.toThrow('500');
  });
});

describe('the source drawer', () => {
  it('finds every item of a page, with its passage and its sources', () => {
    for (const file of files) {
      const all = itemsOf(file, null);
      const ids = [file.facts, file.flows, file.ties, file.life, file.economy, file.motherCountry, file.events, file.quotes].flatMap((rows) => rows.map(({ id }) => id));
      const witnesses = [...file.facts, ...file.flows].flatMap((row) => (row.also ?? []).map(({ id }) => id));
      for (const id of [...ids, ...witnesses, ...Object.keys(file.land?.cites ?? {})]) expect(all.has(id), id).toBe(true);
      for (const id of all.keys()) {
        const text = words(drawer(file, [id]));
        const { cite } = all.get(id)!;
        expect(text, id).not.toMatch(/\b(NaN|undefined|null)\b|fault of ours/);
        // Only what we have from general knowledge may go without a source, and it says so.
        if (text.includes('No source is recorded')) expect([cite.sourceIds, cite.verification], id).toEqual([[], 'recalled']);
        expect(text, id).toContain(words(renderToStaticMarkup(createElement('p', {}, cite.text))));
      }
    }
  });

  it('shows the figure, its kind, its caution and how it was read', () => {
    const text = words(drawer(load('nevis'), ['leeward_islands/obs/019']));
    expect(text).toContain('3,849 people');
    expect(text).toContain('counted');
    expect(text).toContain('any free Black people are counted here with the enslaved');
    expect(text).toContain('We read this passage in the source.');
    expect(words(drawer(load('barbados'), ['barbados/flw/001']))).toContain('modelled by SlaveVoyages');
  });

  it('gives a quotation in English too', () => {
    const text = words(drawer(load('saint_domingue'), ['saint_domingue/quo/007']));
    expect(text).toContain('Ce qui fait la grande force des Espagnols');
    expect(text).toContain('In English: What makes the Spaniards so strong');
  });

  it('names the speaker and the year of a quotation that a story borrows, and gives it in English', () => {
    let borrowed = 0;
    for (const file of files) {
      const story = storyOf(file.place.id);
      for (const quote of story?.quotes ?? []) {
        const text = words(drawer(file, [quote.cite.item], story));
        const plain = (part: string) => part.replace(/\s+/g, ' ').trim();
        expect(text, quote.id).toContain(plain(`${quote.author}, ${quote.work}, ${quote.year}`));
        if (quote.translation) expect(text, quote.id).toContain(plain(`In English: ${quote.translation}`));
        if (!file.quotes.some(({ id }) => id === quote.id)) borrowed += 1;
      }
      const all = itemsOf(file, story);
      for (const { cite, warn } of story?.records ?? []) if (warn) expect(all.get(cite.item)?.warn, cite.item).toBe(warn);
    }
    expect(borrowed).toBeGreaterThan(0);
  });

  it('finds what only the story cites', () => {
    const cite = { item: 'jamaica/evt/001', text: 'Told by the story alone.', sourceIds: ['jamaica/x'], verification: 'recalled' as const };
    const story: StoryFile = { id: 'nevis', lede: [], periods: [], actors: [], ties: [], day: [], voices: [], unknown: [], cites: { 'jamaica/evt/001': cite }, sources: [{ id: 'jamaica/x', citation: 'A book' }] };
    const text = words(drawer(load('nevis'), ['jamaica/evt/001'], story));
    expect(text).toContain('Told by the story alone.');
    expect(text).toContain('A book');
    expect(text).toContain('From general knowledge, not checked.');
  });

  it('shows the marks in a source as characters', () => {
    const file = load('nevis');
    file.facts[0]!.cite = { ...file.facts[0]!.cite, evidence: 'as <b>printed</b> & sold' };
    expect(drawer(file, [file.facts[0]!.id])).toContain('as &lt;b&gt;printed&lt;/b&gt; &amp; sold');
  });

  it('says plainly when an item is not there', () => {
    expect(words(drawer(load('nevis'), ['nowhere/obs/001']))).toContain('We could not find the source');
  });

  it('never makes a number out of an open range', () => {
    expect(amount({ value: null, low: 500, unit: 'people' })).toBe('at least 500 people');
    expect(amount({ value: null, high: 500, unit: 'people' })).toBe('at most 500 people');
    expect(amount({ value: null, unit: 'people' })).toBeNull();
    expect(amount({ value: 1200, low: 1000, high: 1500, unit: 'people' })).toBe('1,000 to 1,500 people');
  });
});

describe('the list of sources', () => {
  it('holds every source of the page once, the writings of the time first', () => {
    for (const file of files) {
      const html = renderToStaticMarkup(createElement(Sources, { file, story: null, year: 1788, nameOf: (id) => id, placeOf: () => undefined, openPlace: nothing, held: { own: [], on: file.place, within: [] } }));
      const text = words(html);
      for (const { citation } of file.sources) expect(text).toContain(citation.replace(/\s+/g, ' ').trim());
      const [first, second] = [text.indexOf('Written or printed at the time'), text.indexOf('Historians')];
      expect(first).toBeGreaterThan(-1);
      if (second > -1) expect(first).toBeLessThan(second);
    }
  });
});
