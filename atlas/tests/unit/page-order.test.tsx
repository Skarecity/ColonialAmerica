// What a reader meets first on the page of a place: who held it and whose land it was, then the chapter of the year. Printed whole, from the real files.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import licences from '../../../curation/licences.json';
import type { AtlasData } from '../../src/data/load.ts';
import { view } from '../../src/map/layers/land.ts';
import type { PlaceFile } from '../../src/model/data.ts';
import { groundOf, heldIn, whoseLand } from '../../src/pages/held.ts';
import { otherTime } from '../../src/pages/pictures.ts';
import { PlaceView, STORIES } from '../../src/pages/PlacePage.tsx';
import { Drawer } from '../../src/pages/scene/Notes.tsx';
import { sheetOf } from '../../src/pages/scene/sheet.ts';
import { chapterOf } from '../../src/pages/sections/Chapter.tsx';
import { holdStill, whereStood } from '../../src/pages/Spot.tsx';
import type { StoryFile } from '../../src/pages/types.ts';

const json = (file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8'));
const data = { places: json('places.json'), facts: json('facts-map.json'), flows: json('flows.json'), holdings: json('holdings.json'), events: json('events.json'), coverage: json('coverage.json'), areas: json('areas/caribbean.geojson') } as AtlasData;
const load = (id: string) => json(`place/${id}.json`) as PlaceFile;
const placeOf = (id: string) => data.places.find((row) => row.id === id);
const written = [...STORIES].map((id) => [id, load(id), json(`story/${id}.json`) as StoryFile] as const);
const shown = data.places.filter(({ built, partial }) => built || partial);
/** Every seventh year keeps the sweep short. PAGE_YEARS=1 walks through every year. */
const STEP = Number(process.env.PAGE_YEARS ?? 7);
const every = (step: number) => Array.from({ length: Math.ceil((1805 - 1492) / step) }, (_, i) => 1492 + i * step);
const YEARS = every(STEP);
/** For what is asked of every place there is. */
const FEWER = STEP === 1 ? YEARS : every(STEP * 3);

const page = (file: PlaceFile, year: number, story: StoryFile | null = null, folded = false) => renderToStaticMarkup(<PlaceView file={file} story={story} data={data} year={year} openPlace={() => {}} folded={folded} />);
const words = (html: string) => html.replace(/<[^>]*>/g, ' ').replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&').replace(/\s+/g, ' ').trim();
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();
const holderOf = (html: string) => [...html.matchAll(/<p class="pg-holder">.*?<\/p>/gs)].map(([one]) => one);

describe('the chapter of the year', () => {
  for (const [id, file, story] of written) {
    it(`stands open on the page of ${id}, under who held it, above the introduction and the links`, () => {
      const years = new Set([...YEARS, ...story.periods.flatMap(({ from, to }) => [from, to]), 1804].filter((year) => year >= 1492 && year <= 1804));
      for (const year of years) {
        const chapter = story.periods.find(({ from, to }) => from <= year && year <= to);
        const html = page(file, year, story);
        const [lead = '', body = ''] = html.split('<div class="tbl-body');
        expect(lead.match(/class="pg-chapter"/g)?.length ?? 0, `${id} ${year}`).toBe(chapter ? 1 : 0);
        if (!chapter) continue;
        const text = words(lead);
        const years = chapter.from === chapter.to ? `${chapter.from}` : `${chapter.from} to ${chapter.to}`;
        expect(text, `${id} ${year}`).toContain(`${flat(chapter.title)} ${years}`);
        for (const line of chapter.lines) expect(text, `${id} ${year}`).toContain(flat(line.text));
        // Every line that names sources can open them, at the head as in the Timeline.
        const section = /<section id="pg-chapter".*?<\/section>/s.exec(lead)![0];
        expect(section.match(/class="cite"/g)?.length ?? 0, `${id} ${year}`).toBeGreaterThanOrEqual(chapter.lines.filter(({ cites }) => cites.length > 0).length);
        // In this order: who held it, the chapter, the fixed introduction.
        const at = [lead.lastIndexOf('class="pg-holder"'), lead.indexOf('class="pg-chapter"'), lead.indexOf('class="pg-lede"')];
        if (at[0] === -1) at.shift();
        expect(at, `${id} ${year}`).toEqual([...at].sort((a, b) => a - b));
        // In the Timeline its lines are not told a second time: one line leads up to it. (Another section may tell the same of its own.)
        const below = words(/<section class="pg-timeline">.*?<\/section>/s.exec(body)![0]);
        for (const line of chapter.lines) expect(below, `${id} ${year}`).not.toContain(flat(line.text));
        expect(below, `${id} ${year}`).toContain(`${flat(chapter.title)} ${years}, above`);
      }
    }, 60_000);
  }

  it('is not there where no chapter covers the year, and the page is then as before', () => {
    const [, file, story] = written.find(([id]) => id === 'barbados')!;
    const some = { ...story, periods: story.periods.filter(({ from, to }) => to < 1675 || from > 1684) };
    expect(chapterOf(some, 1680)).toBeUndefined();
    const [lead = '', body = ''] = page(file, 1680, some).split('<div class="tbl-body');
    expect(lead).not.toContain('pg-chapter');
    expect(words(body)).toContain(`Open all ${some.periods.length} chapters`);
    expect(words(body)).toContain(flat(some.periods[0]!.lines[0]!.text));
    for (const id of ['jamaica', 'dominica', 'england']) expect(page(load(id), 1750), id).not.toContain('pg-chapter');
  });

  it('stands on the low sheet of a phone too, under who held the place and above the introduction', () => {
    for (const [id, file, story] of written) {
      const low = page(file, 1700, story, true).split('<div class="tbl-body')[0]!;
      expect(low, id).toBe(page(file, 1700, story).split('<div class="tbl-body')[0]!);
      expect(low.indexOf('class="pg-chapter"'), id).toBeGreaterThan(-1);
      expect(low.indexOf('class="pg-chapter"'), id).toBeLessThan(low.indexOf('class="pg-lede"'));
    }
  });

  it('shows on the low sheet who lived there, where no story is written, and shows it once', () => {
    for (const id of ['cayenne', 'st_john', 'jamaica']) {
      const parts = (folded: boolean) => page(load(id), 1789, null, folded).split('<div class="tbl-body').map((part) => part.split('In short').length - 1);
      expect([id, parts(true), parts(false)]).toEqual([id, [1, 0], [0, 1]]);
    }
  });

  it('keeps the headings in order on every page: none is more than one step below the one before', () => {
    for (const { id } of shown) for (const year of [1500, 1680, 1788]) {
      const file = load(id);
      const story = STORIES.has(id) ? (json(`story/${id}.json`) as StoryFile) : null;
      // The name of the place, over all this, is the h2.
      const levels = [2, ...[...page(file, year, story).matchAll(/<h(\d)/g)].map((found) => Number(found[1]))];
      levels.forEach((level, i) => { if (i > 0) expect(level - levels[i - 1]!, `${id} ${year}, heading ${i}`).toBeLessThanOrEqual(1); });
      expect(Math.min(...levels.slice(1), 9), `${id} ${year}`).toBeGreaterThan(2);
    }
  }, 60_000);
});

describe('the place of the reader when the year changes', () => {
  // The node of a test has no screen, so these stand in for the parts of a page: a height, what lies above, and what lies within. page-still.test.tsx moves the whole page.
  const part = (top: number, height: number, children: object[] = [], open = false) => ({
    // What has no parts of its own is something to see: here a picture.
    top, height, children, open, isConnected: true, localName: children.length > 0 ? 'div' : 'img', childNodes: [], matches: (selector: string) => selector === 'details[open]' && open,
    setAttribute() { this.open = true; }, checkVisibility() { return this.height > 0; },
    getBoundingClientRect() { return { top: this.top, bottom: this.top + this.height, height: this.height }; },
  });
  const sheet = (parts: ReturnType<typeof part>[], scrollTop: number) => ({ scrollTop, getBoundingClientRect: () => ({ top: 0, bottom: 800 }), querySelectorAll: () => parts }) as unknown as HTMLElement;
  beforeEach(() => { vi.stubGlobal('getComputedStyle', () => ({ scrollPaddingTop: '60px' })); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('stays at the same words when a longer chapter pushes them down, and at the head when nothing was scrolled', () => {
    const line = part(40, 30);
    const inside = part(10, 200, [part(10, 20), line]);
    const root = sheet([part(-500, 510), inside], 510);
    const stood = whereStood(root);
    expect(stood.at.map(({ element }) => element)).toEqual([inside, line]);
    line.top += 120; inside.top += 120;
    holdStill(root, stood);
    expect(root.scrollTop).toBe(630);
    expect(whereStood(sheet([inside], 0))).toEqual({ at: [], seen: [] });
  });

  it('holds the next thing that the reader saw where the words themselves are gone or folded away, not the part that has shrunk', () => {
    const [line, after] = [part(40, 100), part(140, 100)];
    const list = part(-1000, 1240, [part(-1000, 1040), line, after]);
    const [next, below] = [part(240, 400), part(900, 100)];
    const root = sheet([list, next, below], 2000);
    const stood = whereStood(root);
    // What is not on the screen, the reader did not see.
    expect(stood.seen.map(({ element }) => element)).toEqual([line, after, next]);
    line.isConnected = false; list.height -= 100; after.top -= 100; next.top -= 100;
    holdStill(root, stood);
    expect(root.scrollTop).toBe(1900);
    after.height = 0; list.height -= 100; next.top -= 100;
    root.scrollTop = 2000;
    holdStill(root, stood);
    expect(root.scrollTop).toBe(1800);
  });

  it('never throws a reader past what follows, where all that was in view is gone', () => {
    const line = part(0, 900);
    const list = part(-1000, 1900, [part(-1000, 1000), line]);
    const root = sheet([list, part(900, 100)], 2000);
    const stood = whereStood(root);
    line.isConnected = false;
    // The part stands still while it still reaches the line, and otherwise ends at it.
    list.height = 1500;
    holdStill(root, stood);
    expect(root.scrollTop).toBe(2000);
    list.height = 300;
    holdStill(root, stood);
    expect(list.top + list.height - (root.scrollTop - 2000)).toBe(60);
  });

  it('leaves a part open that the reader is in, and does not open one that was shut', () => {
    const [table, folded] = [part(0, 500, [part(0, 20), part(20, 480)], true), part(500, 20)];
    const root = sheet([table, folded], 100);
    const stood = whereStood(root);
    table.open = false;
    holdStill(root, stood);
    expect([table.open, folded.open]).toEqual([true, false]);
    folded.top = 0; table.top = -500;
    const other = whereStood(root);
    holdStill(root, other);
    expect(folded.open).toBe(false);
  });
});

describe('who held the place', () => {
  const linked = (html: string) => [...html.matchAll(/<button type="button" class="tbl-link">(.*?)<\/button>/g)].map((found) => found[1]!.replace(/[.,]$/, '').replaceAll('&#x27;', "'"));

  it('says the words of the map, and each holder with a page of its own is a link', () => {
    let links = 0;
    for (const { id, kind } of shown) {
      if (kind === 'nation') continue;
      const file = load(id);
      for (const year of FEWER) {
        const { own } = heldIn(data, file.place, year, placeOf);
        const html = own.length > 0 ? holderOf(page(file, year)) : [];
        expect(html.length, `${id} ${year}`).toBe(own.length);
        own.forEach(({ mark, owners }, i) => {
          expect(words(html[i]!).replace(/ ([.,])/g, '$1'), `${id} ${year}`).toContain(mark.label.slice(mark.name.length + 2));
          const pages = owners.filter((owner) => { const row = placeOf(owner.id); return row !== undefined && (row.built || row.partial) && owner.id !== id; });
          expect(linked(html[i]!), `${id} ${year}`).toEqual(pages.map(({ name }) => name.replace(/^the /, '')));
          links += pages.length;
        });
      }
    }
    expect(links).toBeGreaterThan(200);
  }, 60_000);

  it('knows everyone whom the map names as holder of an area', () => {
    for (const year of FEWER) {
      const marks = view(data, year);
      for (const place of shown) for (const { mark, owners } of heldIn(data, place, year, placeOf).own) {
        expect(marks.map(({ label }) => label)).toContain(mark.label);
        const rest = owners.reduce((text, { name }) => text.replace(name, ''), mark.label.slice(mark.name.length + 2));
        if (mark.level !== 'claimed' && owners.length > 0) expect(rest.replace(/held|probably|partly|by|and|[ ,]/g, ''), mark.label).toBe('');
        if (mark.level === 'claimed' || mark.holder === null) expect(owners).toEqual([]);
      }
    }
  }, 60_000);

  it('says whose land it was where a nation or a Maroon community held it, and nowhere else', () => {
    const said = (id: string, year: number) => holderOf(page(load(id), year)).map((one) => words(/<span class="pg-whose">(.*?)<\/span>/.exec(one)?.[1] ?? '')).filter(Boolean);
    expect(said('dominica', 1700)).toEqual(['In 1700 Dominica was the land of the Kalinago. Their page tells more.']);
    expect(said('dominica', 1750)).toEqual(['In 1750 part of Dominica was the land of the Kalinago. Their page tells more.']);
    expect(said('dominica', 1788)).toEqual(['In 1788 part of Dominica was probably the land of the Kalinago. Their page tells more.']);
    expect(said('st_vincent', 1700).join(' ')).toMatch(/Kalinago|Garifuna/);
    expect(said('bahamas', 1500)).toEqual(['In 1500 the Bahamas were the land of the Lucayan people. Their page tells more.']);
    expect(said('turks_islands', 1500)).toEqual(['In 1500 the Turks Islands were probably the land of the Lucayan people. Their page tells more.']);
    for (const id of ['barbados', 'jamaica', 'saint_domingue']) expect(said(id, 1788), id).toEqual([]);
    for (const place of shown) for (const year of YEARS) for (const ground of heldIn(data, place, year, placeOf).own) {
      const theirs = data.holdings.rows.filter((row) => row.area === ground.mark.area && row.level !== 'claimed' && row.holder !== place.id && row.from <= year && year <= row.to && placeOf(row.holder)?.kind === 'nation' && placeOf(row.holder)?.built);
      const line = whoseLand(ground, year, 'it', placeOf, place.id);
      if (theirs.length === 0 || ground.mark.level === 'claimed') expect(line, `${place.id} ${year}`).toBeNull();
      // Two holders of one area may follow each other within the year; the map then names the next.
      else if (theirs.some(({ holder }) => ground.owners.some(({ id }) => id === holder))) expect(line?.text, `${place.id} ${year}`).toMatch(new RegExp(`^In ${year} (part of )?it was (probably )?the land of `));
      if (line && !theirs.some(({ level }) => level === 'documented')) expect(line.text).toContain('probably');
    }
  }, 60_000);
});

describe('the page of a people that has ground of its own', () => {
  it('never calls that ground by the name of the people', () => {
    const said = (id: string, year: number) => holderOf(page(load(id), year)).map((one) => words(/<span class="pg-whose">(.*?)<\/span>/.exec(one)?.[1] ?? '')).filter(Boolean);
    expect(said('bahoruco', 1500)).toEqual(['In 1500 this was probably the land of the Taíno. Their page tells more.']);
    for (const id of ['accompong', 'charles_town_maroons', 'moore_town', 'trelawny_town']) {
      expect(said(id, 1500), id).toEqual(['In 1500 this was the land of the Taíno. Their page tells more.']);
      expect(said(id, 1515), id).toEqual(['In 1515 this was probably the land of the Taíno. Their page tells more.']);
    }
    // In every year, on every such page: the line says "this", and the name of the people is not in it.
    let lines = 0;
    for (const place of shown.filter(({ kind }) => kind === 'nation')) for (const year of every(1)) for (const ground of heldIn(data, place, year, placeOf).own) {
      const line = whoseLand(ground, year, groundOf(place), placeOf, place.id);
      if (!line) continue;
      lines += 1;
      expect(line.text, place.id).toMatch(new RegExp(`^In ${year} (part of )?this was `));
      expect(line.text, place.id).not.toContain(place.name);
    }
    expect(lines).toBeGreaterThan(138);
  }, 60_000);
});

describe('a picture from another time', () => {
  const pictures = [...new Set(shown.map(({ id }) => /<figure class="pg-picture">.*?<\/figure>/s.exec(page(load(id), 1700))?.[0]).filter((one) => one !== undefined))];

  it('says so first in its caption, with the year in which it was made', () => {
    expect(pictures.length).toBe(7);
    for (const { id } of shown) for (const year of [1492, 1650, 1680, 1700, 1755, 1788, 1804]) {
      const figure = /<figure class="pg-picture">.*?<\/figure>/s.exec(page(load(id), year))?.[0];
      if (!figure) continue;
      const picture = licences.pictures.find(({ file }) => figure.includes(`src="./${file}"`))!;
      const made = Number(/\d{4}/.exec(picture.year)![0]);
      const caption = words(/<figcaption>(.*?)<details>/s.exec(figure)![1]!);
      const first = `Made ${picture.year.startsWith('ca.') ? 'about' : 'in'} ${made}, not in ${year}. ${picture.title}`;
      if (Math.abs(made - year) > 25) expect(caption, `${id} ${year}`).toContain(first);
      else expect(caption, `${id} ${year}`).not.toContain('not in');
      expect(caption.startsWith(Math.abs(made - year) > 25 ? 'Made ' : flat(picture.title)), `${id} ${year}`).toBe(true);
    }
  }, 60_000);

  it('says so too in the evidence of a scene', () => {
    const drawer = (year: number) => words(renderToStaticMarkup(<Drawer sheet={sheetOf('barbados_sugar_works')!} year={year} ids={['ligon-1657-barbados-map']} close={() => {}} page={() => {}} />));
    expect(drawer(1680)).not.toContain('not in 1680');
    expect(drawer(1788)).toContain('Made in 1657, not in 1788.');
  });

  it('can read the year of every picture of the atlas', () => {
    expect(otherTime('ca. 1780', 1700)).toBe('Made about 1780, not in 1700.');
    expect(otherTime('1657', 1682)).toBeNull();
    expect(otherTime('1657', 1683)).toBe('Made in 1657, not in 1683.');
    for (const { id, year } of licences.pictures) expect(otherTime(year, 1100), id).toMatch(/^Made (in|about) \d{4}/);
  });
});

it('knows of every story that is written', () => {
  const folder = new URL('../../public/data/story/', import.meta.url);
  expect(existsSync(folder) ? readdirSync(folder).map((name) => name.replace('.json', '')).sort() : []).toEqual([...STORIES].sort());
});
