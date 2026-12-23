import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type { PlaceRow } from '../../src/model/data.ts';
import { canOpen, findPlaces, plain, Results, Search, whatItIs } from '../../src/ui/Search.tsx';

const all = JSON.parse(readFileSync(new URL('../../public/data/places.json', import.meta.url), 'utf8')) as PlaceRow[];
const names = (typed: string) => findPlaces(all, typed).map((place) => place.name);
const said = (id: string) => whatItIs(all.find((place) => place.id === id)!, all);

function place(name: string, more: Partial<PlaceRow> = {}): PlaceRow {
  return { id: plain(name).replaceAll(' ', '_'), name, kind: 'colony', lon: 0, lat: 0, page: 'card', active: [1492, 1804], built: true, ...more };
}

describe('finding a place', () => {
  test('accents, capitals, marks and spaces do not matter', () => {
    expect(names('CURACAO')).toContain('Curaçao');
    expect(names('  curaçao ')).toContain('Curaçao');
    expect(names('kalina')).toContain("Kali'na");
    expect(names('st georges')).toContain("St George's");
    expect(names('numʉnʉʉ')).toEqual(names('numunuu'));
    expect(names('port au prince')).toEqual(['Port-au-Prince']);
  });

  test('St, Saint and a The in front are one spelling', () => {
    // The Leeward Islands are also known by the names of the four.
    expect(names('saint kitts')).toEqual(['St Kitts', 'Leeward Islands']);
    expect(names('st domingue')).toEqual(['Saint-Domingue']);
    expect(names('the bahamas')).toContain('Bahamas');
    expect(names('guianas')).toContain('The Guianas');
  });

  test('other names find a place too', () => {
    // Le Cap is Cap-Haïtien today.
    expect(names('haiti')).toEqual(['Saint-Domingue', 'Le Cap']);
    expect(names('iroquois')).toEqual(['Haudenosaunee']);
  });

  test('names that begin with the words come first, then later words, then other names', () => {
    const places = [place('Fourth', { also: ['Old Port'] }), place('Third', { also: ['Port Three'] }), place('Second Port'), place('Port First'), place('Seaport')];
    expect(findPlaces(places, 'port').map((found) => found.name)).toEqual(['Port First', 'Second Port', 'Third', 'Fourth']);
  });

  test('places with no page come after all the others', () => {
    const places = [place('Port A', { built: false }), place('Port B', { built: false, partial: true }), place('Some Port')];
    expect(findPlaces(places, 'port').map((found) => found.name)).toEqual(['Port B', 'Some Port', 'Port A']);
    for (const typed of ['s', 'ca', 'new', 'san']) {
      const open = findPlaces(all, typed).map(canOpen);
      expect(open).toEqual([...open].sort((a, b) => Number(b) - Number(a)));
    }
  });

  test('nothing typed finds nothing, and neither does a name that is not there', () => {
    for (const typed of ['', '   ', '-', 'the', 'zzz']) expect(names(typed)).toEqual([]);
  });

  test('every place of the atlas is among the first eight for its own name', () => {
    const lost = all.filter((one) => !findPlaces(all, one.name).slice(0, 8).includes(one));
    expect(lost.map((one) => one.name)).toEqual([]);
  });
});

describe('what a place is', () => {
  test('its kind and what it is part of', () => {
    expect(said('barbados')).toBe('Colony · British West Indies');
    expect(said('bridgetown')).toBe('Town · Barbados');
    expect(said('kalinago')).toBe('Native nation · Taino, Lucayan, Kalinago and Garifuna');
    expect(said('haudenosaunee')).toBe('Native nations');
    expect(said('leeward_islands')).toBe('Colonies · British West Indies');
    expect(said('marie_galante')).toBe('Island · Guadeloupe');
    expect(said('england')).toBe('Country');
  });

  test('Maroons and African peoples are never called Native nations', () => {
    expect(said('accompong')).toBe('Maroon town');
    expect(said('saramaka')).toBe('Maroon community');
    expect(said('kongo')).toBe('African state · West Central Africa');
    expect(said('gold_coast')).toBe('Region of Africa');
    const parentOf = (one: PlaceRow) => all.find((other) => other.id === one.partOf);
    for (const one of all) {
      const line = [one, parentOf(one), parentOf(parentOf(one) ?? one)].map((other) => other?.id);
      if (line.includes('maroons')) expect(whatItIs(one, all)).toMatch(/^Maroon/);
      if (line.includes('african_origins')) expect(whatItIs(one, all)).not.toMatch(/Native|Colon|Country/);
    }
  });
});

describe('the markup', () => {
  const list = (typed: string, active = 0) => renderToStaticMarkup(<Results id="r" places={all} found={findPlaces(all, typed)} active={active} />);
  const options = (html: string) => html.match(/<li .*?<\/li>/g) ?? [];

  test('at rest it is an empty combobox with no list', () => {
    const html = renderToStaticMarkup(<Search places={all} />);
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-autocomplete="list"');
    expect(html).toContain('aria-label="Find a place"');
    expect(html).toMatch(/<button[^>]*>Search<\/button>/);
    expect(html).not.toContain('listbox');
    expect(html).not.toContain('no place of that name');
  });

  test('the list holds eight options at most, one of them chosen', () => {
    const html = list('s', 2);
    expect(html).toContain('role="listbox"');
    expect(options(html)).toHaveLength(8);
    expect(options(html).map((option) => option.includes('aria-selected="true"')).indexOf(true)).toBe(2);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  });

  test('a place with no page says so and is marked as one that cannot be opened', () => {
    const [havana] = options(list('havana'));
    expect(havana).not.toContain('aria-disabled');
    expect(havana).not.toContain('not built yet');
    const [cherokee] = options(list('cherokee'));
    expect(cherokee).toContain('aria-disabled="true"');
    expect(cherokee).toContain('not built yet');
  });

  test('another name is never printed, only the name of the place', () => {
    for (const one of all) {
      for (const other of one.also ?? []) {
        const row = options(renderToStaticMarkup(<Results id="r" places={all} found={[one]} active={0} />))[0]!;
        const shown = row.match(/<b>(.*?)<\/b>/)![1];
        expect(shown).toBe(renderToStaticMarkup(<>{one.name}</>));
        if (!`${one.name} ${whatItIs(one, all)}`.includes(other)) expect(row).not.toContain(renderToStaticMarkup(<>{other}</>));
      }
    }
  });
});
