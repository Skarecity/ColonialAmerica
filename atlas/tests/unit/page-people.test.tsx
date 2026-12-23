import { readdirSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type { PageFact, PlaceFile, PlaceRow } from '../../src/model/data.ts';
import { layout, peopleOf, toldFor } from '../../src/pages/sections/people-chart.ts';
import { People } from '../../src/pages/sections/People.tsx';

const read = (path: string) => JSON.parse(readFileSync(new URL(`../../public/data/${path}`, import.meta.url), 'utf8'));
const places = new Map((read('places.json') as PlaceRow[]).map((place) => [place.id, place]));
const load = (id: string) => read(`place/${id}.json`) as PlaceFile;
const nameOf = (id: string) => places.get(id)?.name ?? id;
const html = (file: PlaceFile, year: number) => renderToStaticMarkup(<People file={file} story={null} year={year} nameOf={nameOf} placeOf={(id) => places.get(id)} openPlace={() => {}} />);
const entities: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#x27;': "'" };
const textOf = (markup: string) => markup.replace(/<[^>]*>/g, ' ').replace(/&[^;]+;/g, (entity) => entities[entity] ?? entity).replace(/\s+/g, ' ');
const itemsIn = (markup: string, tag: string) => [...markup.matchAll(new RegExp(`<${tag} [^>]*data-item="([^"]+)"`, 'g'))].map(([, id]) => id!).sort();

const FIVE = ['barbados', 'saint_domingue', 'kalinago', 'nevis', 'cuba'];
const YEARS = [1492, 1550, 1680, 1745, 1788, 1804];

describe.each(FIVE)('the people of %s', (id) => {
  const file = load(id);

  test.each(YEARS)('reads as plain words in %i', (year) => {
    const markup = html(file, year);
    const text = textOf(markup);
    expect(text).not.toMatch(/NaN|undefined|\bnull\b|Infinity|\[object/);
    expect(markup).not.toMatch(/="[^"]*(NaN|undefined|Infinity)/);
    // Item ids, place ids and group names of the data.
    expect(text).not.toMatch(/\b[a-z]+_[a-z_]+\b|\/(obs|flw)\//);
  });

  test('the chart and its table hold the same records, each with its source', () => {
    const markup = html(file, 1788);
    const { rows, landed, within, others } = peopleOf(file);
    const drawn = itemsIn(markup, 'g');
    const listed = itemsIn(markup, 'tr');
    const told = [...rows, ...landed].map((item) => item.id).sort();
    if (id === 'kalinago') expect(drawn).toEqual([]);
    else expect(drawn).toEqual(told);
    expect(listed).toEqual([...told, ...within.map((item) => item.id), ...others.map((item) => item.id)].sort());
    expect(markup.match(/<tr .*?<\/tr>/gs)!.every((row) => row.includes('class="cite"'))).toBe(true);
  });
});

test('every other place reads as plain words too', () => {
  for (const name of readdirSync(new URL('../../public/data/place', import.meta.url))) {
    const file = load(name.replace('.json', ''));
    for (const year of [1600, 1788]) {
      const markup = html(file, year);
      expect(textOf(markup), name).not.toMatch(/NaN|undefined|\bnull\b|Infinity|\b[a-z]+_[a-z_]+\b|\/(obs|flw)\//);
      expect(markup, name).not.toMatch(/="[^"]*(NaN|undefined|Infinity)/);
    }
  }
});

describe('what is drawn', () => {
  test('only the pairs that the file joins', () => {
    for (const id of FIVE) {
      const file = load(id);
      const pairs = new Set(file.lines.map(({ from, to }) => `${from} ${to}`));
      const { lines } = peopleOf(file);
      expect(lines.every(({ from, to }) => pairs.has(`${from.id} ${to.id}`))).toBe(true);
    }
    expect(peopleOf(load('barbados')).lines.length).toBe(load('barbados').lines.length);
  });

  test('people landed stand on the scale of the people counted', () => {
    const at = layout(peopleOf(load('barbados')), 340);
    const tall = (part: typeof at.people) => part.y(0) - part.y(10000);
    expect(tall(at.people)).toBeCloseTo(tall(at.arrivals));
  });

  test('a landing that a larger figure already holds is told apart from it', () => {
    const { landed, within } = peopleOf(load('cuba'));
    expect(landed.map(({ id }) => id)).toEqual(['cuba/flw/001', 'cuba/flw/002', 'cuba/flw/003', 'cuba/flw/004', 'cuba/flw/005']);
    expect(within.map(({ id }) => id).sort()).toEqual(['cuba/flw/006', 'cuba/flw/007', 'cuba/flw/013']);
  });

  test('a range is a bar and is said as a range', () => {
    const markup = html(load('barbados'), 1645);
    expect(textOf(markup)).toContain('In 1645: 5,680 to 6,400 enslaved people, estimated');
    expect(markup).toContain('class="pg-people-band"');
  });
});

describe('the chosen year', () => {
  test('its own record, the nearest one under its own year, or none', () => {
    const { rows } = peopleOf(load('barbados'));
    expect(toldFor(rows, 1748).map(({ year, text }) => [year, text])).toEqual([
      [1748, '47,025 enslaved people, 107 free people of colour and 15,252 white people, counted'],
    ]);
    const near = textOf(html(load('barbados'), 1790));
    expect(near).toContain('No record found for 1790 itself.');
    expect(near).toContain('Nearest record, 1786: 62,115 enslaved people, 838 free people of colour and 16,167 white people, counted.');
    expect(textOf(html(load('barbados'), 1500))).toContain('No record found of how many people lived here in 1500');
  });

  test('a part speaks only where no record covers the whole', () => {
    const texts = toldFor(peopleOf(load('saint_domingue')).rows, 1775).map(({ text }) => text).join(' ');
    expect(texts).toContain('291,999 enslaved people');
    expect(texts).not.toContain('57,198');
    // Two peoples of one island, each under its own year.
    const native = toldFor(peopleOf(load('st_vincent')).rows, 1764).flatMap(({ facts }) => facts).filter(({ group }) => group === 'indigenous');
    expect(new Set(native.map(({ scope }) => scope))).toEqual(new Set(['only the Garifuna', 'only the Kalinago']));
  });
});

describe('around the chart', () => {
  test('Barbados: fighting men stay men', () => {
    const text = textOf(html(load('barbados'), 1645));
    expect(text).toMatch(/Men able to fight White people 18,300 to 18,600 men/);
  });

  test('Nevis is counted with the Leeward Islands, and the words lead there', () => {
    const markup = html(load('nevis'), 1720);
    expect(textOf(markup)).toContain('1672, 1720, 1724, 1729 and 1745: the people here were counted with the Leeward Islands');
    expect(markup).toContain('<button type="button" class="tbl-link">Leeward Islands</button>');
  });

  test('the Kalinago have a dated list and no chart', () => {
    const markup = html(load('kalinago'), 1674);
    expect(markup).not.toContain('role="img"');
    expect(textOf(markup)).toMatch(/1674 Native people .*4,000/);
  });

  test('text of a source is shown as it is, never as markup', () => {
    const file = load('barbados');
    const facts = file.facts.map((fact): PageFact => (fact.id === 'barbados/obs/029' ? { ...fact, warn: 'A <b>bold</b> note', scope: 'only <i>one</i> parish' } : fact));
    const markup = html({ ...file, facts }, 1786);
    expect(markup).not.toMatch(/<b>bold|<i>one/);
    expect(textOf(markup)).toContain('A <b>bold</b> note');
  });

  test('nothing at all where there is nothing to show', () => {
    expect(html({ ...load('kalinago'), facts: [] }, 1700)).toBe('');
  });
});
