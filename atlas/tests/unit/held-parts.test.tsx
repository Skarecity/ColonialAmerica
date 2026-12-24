// Places drawn in several parts, whose own rows in holdings.json speak only for some of their ground. The page must tell each part for itself,
// and the name on the map must take a holder from the parts wherever one of them had one. Checked against the rows, not against the land layer.
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import * as land from '../../src/map/layers/land.ts';
import { GROUPS, placesOn } from '../../src/map/places.ts';
import type { Holding, PlaceFile } from '../../src/model/data.ts';
import { heldIn, ruledBy } from '../../src/pages/held.ts';
import { PlaceView } from '../../src/pages/PlacePage.tsx';
import { itemsOf } from '../../src/pages/SourceDrawer.tsx';

const json = (file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8'));
const data = { places: json('places.json'), facts: json('facts-map.json'), flows: json('flows.json'), holdings: json('holdings.json'), events: json('events.json'), coverage: json('coverage.json'), areas: json('areas/caribbean.geojson') } as AtlasData;
const file = json('place/bahamas.json') as PlaceFile;
const placeOf = (id: string) => data.places.find((row) => row.id === id);
const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);

const words = (html: string) => html.replace(/<[^>]*>/g, ' ').replaceAll('&#x27;', "'").replaceAll('&amp;', '&').replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1').trim();
/** The lines at the head of a page that say who held the place, each as it is read, without the mark of its sources and without its note. */
const linesOf = (page: PlaceFile, year: number) => [...renderToStaticMarkup(<PlaceView file={page} story={null} data={data} year={year} openPlace={() => {}} />).matchAll(/<p class="pg-holder">(.*?)<\/p>/gs)].map(([, html = '']) => ({
  text: words(html.replace(/<button type="button" class="cite".*?<\/button>/gs, '').replace(/<small>.*?<\/small>/gs, '').replace(/<span class="pg-whose">.*?<\/span>/gs, '')),
  note: words(/<small>(.*?)<\/small>/s.exec(html)?.[1] ?? ''), cited: html.includes('class="cite"'),
}));
const said = (year: number) => linesOf(file, year).map(({ text }) => text);
const rowsAt = (area: string, year: number) => data.holdings.rows.filter((row) => row.area === area && row.from <= year && year <= row.to);
const holderOf = (rows: Holding[]) => rows.filter(({ level, holder }) => level !== 'claimed' && holder !== 'none' && holder !== 'unknown').map(({ holder }) => holder);

describe('the page of the Bahamas', () => {
  it('says for New Providence, for Eleuthera and for the rest who held them, each in its own line', () => {
    expect(said(1773)).toEqual([
      '1773: New Providence, held by Britain.', '1773: Eleuthera, held by Britain.',
      '1773: The rest of the Bahamas: no record says who held it.', '1773: The rest of the Bahamas, claimed but not held by Britain.',
    ]);
    expect(said(1650)).toEqual([
      '1650: New Providence: probably nobody lived here after the Lucayan people were taken.', '1650: New Providence, claimed but not held by Spain.', '1650: Eleuthera, probably held by England.',
      '1650: The rest of the Bahamas: no record says who held it.', '1650: The rest of the Bahamas, claimed but not held by Spain.',
    ]);
    expect(said(1684)).toContain('1684: New Providence: no record says who held it.');
    expect(said(1710)[0]).toBe('1710: New Providence, held by the pirates of New Providence.');
    expect(said(1782).slice(0, 2)).toEqual(['1782: New Providence, held by Spain.', '1782: Eleuthera, held by Britain.']);
    expect(said(1804)).toEqual(['1804: New Providence, held by Britain.', '1804: Eleuthera, held by Britain.', '1804: The rest of the Bahamas, held by Britain.']);
  });

  it('gives one line for the whole where the rows of all parts say the same', () => {
    expect(said(1500)).toEqual(['1500: held by the Lucayan people.', '1500: claimed but not held by Spain.']);
    expect(said(1600)).toEqual([
      '1600: New Providence: probably nobody lived here after the Lucayan people were taken.', '1600: Eleuthera: probably nobody lived here after the Lucayan people were taken.',
      '1600: The rest of the Bahamas: no record says who held it.', '1600: All of the Bahamas, claimed but not held by Spain.',
    ]);
  });

  it('has, in every year, the note of each part’s own row, and can open every source of it', () => {
    const known = itemsOf(file, null);
    for (const year of YEARS) {
      const lines = linesOf(file, year);
      for (const area of ['new_providence', 'eleuthera', 'bahamas']) for (const row of rowsAt(area, year)) {
        for (const id of row.cites) expect(known.has(id), `${area} ${year} ${id}`).toBe(true);
        if (row.level !== 'claimed') expect(lines.some(({ note }) => note === words(row.note)), `${area} ${year}`).toBe(true);
      }
      for (const { text, cited } of lines) expect(cited, text).toBe(true);
      // Nobody is said to hold what a row does not give them, and no year says of the whole that nobody knows, while a part was held.
      const held = ['new_providence', 'eleuthera', 'bahamas'].flatMap((area) => holderOf(rowsAt(area, year)));
      expect(lines.map(({ text }) => text), String(year)).not.toContain(`${year}: no record says who held it.`);
      if (held.length === 0) expect(lines.filter(({ text }) => / held (partly )?by /.test(text.replace('claimed but not held by', ''))), String(year)).toEqual([]);
    }
  }, 60_000);

  it('says of the rule from Europe no less than of the parts', () => {
    const ruled = (year: number) => ruledBy(heldIn(data, placeOf('bahamas')!, year, placeOf), year)?.text;
    expect(ruled(1773)).toBe('In 1773 the Bahamas were held in part by Britain.');
    expect(ruled(1650)).toBe('In 1650 the Bahamas were probably held in part by England.');
    expect(ruled(1782)).toBe('In 1782 the Bahamas were held partly by Spain and partly by Britain.');
    expect(ruled(1600)).toBe('No record says who held the Bahamas in 1600.');
    expect(ruled(1500)).toBe('No European country ruled the Bahamas in 1500.');
    expect(ruled(1804)).toBe('In 1804 the Bahamas were held by Britain.');
  });
});

/** Whether an area lies in a place: as an island of it, or as ground whose page it is. */
const above = (id: string): string | undefined => placeOf(id)?.partOf ?? data.holdings.pages[id];
const inside = (id: string, whole: string): boolean => { const up = above(id); return up !== undefined && (up === whole || inside(up, whole)); };
const AREAS = data.areas.features.map(({ properties }) => properties.area);

it('no page says that nobody held its place while an island in it, told elsewhere, had a holder', () => {
  let pages = 0;
  for (const place of data.places.filter(({ kind, built, partial }) => kind !== 'nation' && kind !== 'town' && (built || partial))) {
    const parts = AREAS.filter((area) => area === place.id || inside(area, place.id));
    if (parts.length === 0) continue;
    for (const year of YEARS) {
      const { own } = heldIn(data, place, year, placeOf);
      if (own.length === 0) continue;
      pages += 1;
      if (parts.some((area) => holderOf(rowsAt(area, year)).length > 0)) expect(own.some(({ mark }) => mark.level !== 'claimed' && mark.holder !== null), `${place.id} ${year}`).toBe(true);
    }
  }
  expect(pages).toBeGreaterThan(313 * 35);
}, 60_000);

describe('the holder under a name of the map', () => {
  it('calls the ground that the rows of the Bahamas speak for by its own name, so that nobody takes it for the whole group', () => {
    expect(land.view(data, 1773).filter(({ area }) => area === 'bahamas').map(({ name, label }) => [name, label])).toEqual([
      ['The rest of the Bahamas', 'The rest of the Bahamas: no record says who held it'], ['The rest of the Bahamas', 'The rest of the Bahamas: claimed but not held by Britain'],
    ]);
  });

  const GROUND: Record<string, string> = { st_martin: 'st_martin_french' };
  const under = (id: string, year: number) => {
    const marks = new Map(land.view(data, year).filter(({ level }) => level !== 'claimed').map((mark) => [mark.area, mark]));
    return land.underName(id, GROUND[id] ?? id, (area) => marks.get(area));
  };

  it('is, for the Bahamas, the holder of New Providence in every year that has one, and else that of Eleuthera', () => {
    for (const year of YEARS) {
      const [chief, second, rest] = ['new_providence', 'eleuthera', 'bahamas'].map((area) => holderOf(rowsAt(area, year))[0]);
      expect(under('bahamas', year).map(({ holder }) => holder), String(year)).toEqual([chief ?? second ?? rest ?? null]);
    }
    expect([1500, 1600, 1668, 1684, 1710, 1748, 1764, 1773, 1782, 1783].map((year) => under('bahamas', year)[0]!.holderName)).toEqual(
      ['the Lucayan people', 'not known', 'England', 'England', 'the pirates of New Providence', 'Britain', 'Britain', 'Britain', 'Spain', 'Britain']);
  });

  it('tells, for St Martin, of both parts, also of one whose holder is not known, but not of a part where nobody lived', () => {
    const names = (year: number) => under('st_martin', year).map(({ holderName }) => holderName);
    expect(names(1788)).toEqual(['France', 'the Netherlands']);
    expect(names(1700)).toEqual(['France', 'not known']);
    expect(names(1746)).toEqual(['the Netherlands']);
    expect(names(1692)).toEqual(['not known']);
    expect(new Set(names(1600))).toEqual(new Set(['not known']));
  });

  it('is never "not known" or "nobody" while a part of the place that is told elsewhere had a holder', () => {
    let names = 0;
    for (const { id, kind } of placesOn(data)) {
      if (kind === 'nation' || kind === 'town' || GROUPS.has(id)) continue;
      const parts = AREAS.filter((area) => area === id || inside(area, id));
      if (parts.length === 0) continue;
      for (const year of YEARS) {
        const known = parts.some((area) => holderOf(rowsAt(area, year)).length > 0);
        expect(under(id, year).some(({ holder }) => holder !== null), `${id} ${year}`).toBe(known);
        names += 1;
      }
    }
    expect(names).toBeGreaterThan(313 * 35);
  }, 60_000);
});
