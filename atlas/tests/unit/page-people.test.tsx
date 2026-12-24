import { readdirSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type { PageFact, PlaceFile, PlaceRow } from '../../src/model/data.ts';
import { IN, toldAs } from '../../src/pages/sections/other-figures.ts';
import { cutOff, layout, peopleOf, repick, toldFor } from '../../src/pages/sections/people-chart.ts';
import { People } from '../../src/pages/sections/People.tsx';

const read = (path: string) => JSON.parse(readFileSync(new URL(`../../public/data/${path}`, import.meta.url), 'utf8'));
const places = new Map((read('places.json') as PlaceRow[]).map((place) => [place.id, place]));
const load = (id: string) => read(`place/${id}.json`) as PlaceFile;
const nameOf = (id: string) => places.get(id)?.name ?? id;
const html = (file: PlaceFile, year: number) => renderToStaticMarkup(<People file={file} story={null} year={year} nameOf={nameOf} placeOf={(id) => places.get(id)} openPlace={() => {}}
  held={{ own: [], on: file.place, within: [] }} />);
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
    const { rows, landed, within, others, moved } = peopleOf(file);
    const drawn = itemsIn(markup, 'g');
    const listed = itemsIn(markup, 'tr');
    // Deaths, shares, people at one kind of work and the like stand in lists of their own: see tests/unit/every-figure.test.tsx.
    const inLists = file.facts.filter((fact) => ['sea', ...IN.people, ...IN.moved].includes(toldAs(fact)?.part ?? '')).map((fact) => fact.id);
    const told = [...rows, ...landed].map((item) => item.id).sort();
    if (id === 'kalinago') expect(drawn).toEqual([]);
    else expect(drawn).toEqual(told);
    expect(listed).toEqual([...told, ...within.map((item) => item.id), ...others.map((item) => item.id), ...moved.map((item) => item.id), ...inLists].sort());
    // The line over several figures of one kind has their words and no figure.
    expect(markup.match(/<tr .*?<\/tr>/gs)!.filter((row) => !row.startsWith('<tr class="pg-figures-of"')).every((row) => row.includes('class="cite"'))).toBe(true);
  });
});

const allFiles = () => readdirSync(new URL('../../public/data/place', import.meta.url)).map((name) => [name, load(name.replace('.json', ''))] as const);

test('every other place reads as plain words too', () => {
  for (const [name, file] of allFiles()) {
    for (const year of [1600, 1788]) {
      const markup = html(file, year);
      expect(textOf(markup), name).not.toMatch(/NaN|undefined|\bnull\b|Infinity|\b[a-z]+_[a-z_]+\b|\/(obs|flw)\//);
      expect(markup, name).not.toMatch(/="[^"]*(NaN|undefined|Infinity)/);
    }
  }
});

test('everyone on record as brought, landed or sent away is on the page of either end, once', () => {
  for (const [name, file] of allFiles()) {
    const here = [
      ...file.flows.filter(({ good }) => ['captives', 'native_captives', 'migrants', 'deported'].includes(good)),
      ...file.facts.filter(({ metric, basis }) => basis === 'people' && /^(captives_(landed|embarked|shipped_on)|people_deported|migrants_landed)$/.test(metric)),
    ].map(({ id }) => id);
    const shown = itemsIn(html(file, 1788), 'tr');
    expect(here.filter((id) => shown.filter((one) => one === id).length !== 1), name).toEqual([]);
  }
});

describe('people brought from, or sent to, other places', () => {
  const list = (id: string) => textOf(html(load(id), 1788)).split('People brought from, or sent to, other places')[1] ?? '';

  test('the years, the other place, the amount, how it is known and its caution', () => {
    expect(list('dominica')).toMatch(/1784 to 1787 Enslaved people sent or sold on to the French Caribbean From Dominica alone.* 4,960 each year estimated/);
    expect(list('dominica')).toMatch(/1751 to 1800 Enslaved people sent or sold on to other places only voyages with a surviving record .* 24,690 modelled by SlaveVoyages/);
    expect(list('jamaica')).toMatch(/1770 to 1776 Enslaved people sent or sold on to Saint-Domingue smuggled .* 5,000 each year estimated/);
    expect(list('saint_domingue')).toMatch(/Enslaved people sent or sold on from Jamaica smuggled .* 5,000 each year/);
    expect(list('barbados')).toMatch(/1655 People who left for Jamaica .* 3,300 estimated/);
    expect(list('barbados')).toMatch(/1744 People taken by force to Essequibo .* 50 .*estimated/);
    expect(list('barbados')).toContain('42,091');
    expect(list('maroons')).toMatch(/1571 People who came from Panama and Cartagena .* 300 in the year estimated/);
  });

  test('never drawn, and never in the same record twice', () => {
    for (const [name, file] of allFiles()) {
      const { rows, landed, within, others, moved } = peopleOf(file);
      const ids = [...rows, ...landed, ...within, ...others, ...moved].map(({ id }) => id);
      expect(new Set(ids).size, name).toBe(ids.length);
      const drawn = itemsIn(html(file, 1788), 'g');
      expect(moved.filter(({ id }) => drawn.includes(id)), name).toEqual([]);
    }
  });
});

describe('what is drawn', () => {
  test('only the pairs that the file joins', () => {
    for (const id of FIVE) {
      const file = load(id);
      const pairs = new Set(file.lines.map(({ from, to }) => `${from} ${to}`));
      const { lines } = peopleOf(file);
      expect(lines.every(({ from, to }) => pairs.has(`${from.id} ${to.id}`))).toBe(true);
    }
    // Counted from the file's own facts: a line joins two counts of people, or two figures of goods.
    const { facts, lines: joined } = load('barbados');
    const byId = new Map(facts.map((fact) => [fact.id, fact]));
    const ends = joined.map(({ from, to }) => [byId.get(from)!, byId.get(to)!]);
    const ofPeople = ends.filter((pair) => pair.every(({ basis }) => basis === 'people'));
    expect(ofPeople.length).toBeGreaterThan(0);
    expect(peopleOf(load('barbados')).lines.length).toBe(ofPeople.length);
    expect(ends.filter((pair) => !ofPeople.includes(pair)).every((pair) => pair.every(({ basis, metric }) => basis === 'not_people' && metric.startsWith('sugar_')))).toBe(true);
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
    const text = textOf(html(load('cuba'), 1788));
    expect(text).toContain('Other records of the same people These overlap the figures above, so they are not drawn and never added to them. A count and a model may disagree.');
    expect(text).not.toContain('Already counted');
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

  test('a total stands after the groups and is none of them', () => {
    expect(toldFor(peopleOf(load('cuba')).rows, 1788).map(({ text }) => text)).toContain('84,590 enslaved people, 54,152 free people of colour and 133,559 white people; 272,301 people in all, counted');
  });

  test('Black people counted together are not told again as enslaved people', () => {
    const { rows } = peopleOf(load('barbados'));
    const black = (year: number) => toldFor(rows, year).flatMap(({ facts }) => facts).filter(({ group }) => group.startsWith('african')).map(({ group, year: own }) => [group, own]);
    expect(black(1670)).toEqual([['african_all', 1668]]);
    expect(black(1672)).toEqual([['african_enslaved', 1673]]);
    // The chart and the table keep both.
    expect(rows.filter(({ year }) => year === 1668 || year === 1673).map(({ group }) => group)).toEqual(expect.arrayContaining(['african_all', 'african_enslaved']));
    // As far from the one as from the other: the divided groups say more.
    const tie = rows.map((row) => (row.group === 'african_all' ? { ...row, year: 1667 } : row));
    expect(toldFor(tie, 1670).flatMap(({ facts }) => facts).some(({ group }) => group === 'african_all')).toBe(false);
  });

  test('free people counted together are not told again by group', () => {
    const { rows } = peopleOf(load('puerto_rico'));
    const free = (year: number) => toldFor(rows, year).flatMap(({ facts }) => facts).filter(({ group }) => ['other', 'african_free', 'european'].includes(group)).map(({ group, year: own }) => [group, own]);
    expect(free(1768)).toEqual([['other', 1765]]);
    expect(free(1774)).toEqual([['african_free', 1776], ['european', 1776]]);
  });

  test('a nation without a record near the year has no single "here"', () => {
    const text = textOf(html(load('kalinago'), 1700));
    expect(text).toContain('No record found, within 12 years of 1700, of how many there were in all. Numbers for single islands are on the pages of those islands.');
    expect(text).not.toContain('lived here');
    // A Maroon town stood in one place, on one island.
    const town = textOf(html(load('accompong'), 1788));
    expect(town).toContain('No record found, within 12 years of 1788, of how many there were in all.');
    expect(town).not.toContain('single islands');
  });

  test('a list of the whole place keeps its own year, as on the map', () => {
    const told = (place: string, year: number) => toldFor(peopleOf(load(place)).rows, year).map(({ year: own, scope, text }) => [own, scope, text]);
    // The Company's tax lists stood unread beside a census eight or eleven years away.
    expect(told('st_thomas', 1691)[0]).toEqual([1691, undefined, '555 enslaved people (only people on the tax lists) and 389 white people, counted']);
    expect(told('st_croix', 1745)[0]).toEqual([1745, 'only people on the tax lists', '2,878 enslaved people, counted']);
    // In a year that has both, the count of everyone speaks.
    const row = peopleOf(load('st_thomas')).rows.find(({ group, reach }) => group === 'african_enslaved' && reach === undefined);
    const both = [{ scope: 'only people on the tax lists', value: 70 }, { scope: 'whole', value: 90 }].map((over, i) => ({ ...row!, year: 1700, ...over, id: `test/obs/${i}` }));
    expect(toldFor(both, 1700).flatMap(({ facts }) => facts.map(({ value }) => value))).toEqual([90]);
  });

  test('no figure is told across a break, at any place in any year', () => {
    const breaks = JSON.parse(readFileSync(new URL('../../../curation/breaks.json', import.meta.url), 'utf8')) as { places: string[]; year: number; groups?: string[]; items?: string[] }[];
    const across: string[] = [];
    let told = 0;
    for (const file of readdirSync(new URL('../../public/data/place/', import.meta.url))) {
      const { rows } = peopleOf(load(file.replace('.json', '')));
      for (let year = 1492; year <= 1804; year += 1) for (const fact of toldFor(rows, year).flatMap(({ facts }) => facts)) {
        told += 1;
        const cut = breaks.some((row) => (row.items ? row.items.includes(fact.id) : row.places.includes(fact.place) && (row.groups === undefined || row.groups.includes(fact.group)))
          && (fact.years ?? [fact.year, fact.year])[1] < row.year !== year < row.year && year !== fact.year);
        if (cut) across.push(`${file} ${year}: ${fact.id} of ${fact.year}`);
      }
    }
    expect(told).toBeGreaterThan(5000);
    expect(across).toEqual([]);
  });

  test('where only a figure from before or after a break is near, the page names its year and tells no number', () => {
    // Slavery was ended in 1794, and nobody was counted again until it was back.
    for (const [place, year, near] of [['guadeloupe', 1796, 1790], ['guadeloupe', 1798, 1802], ['cayenne', 1796, 1789], ['saint_domingue', 1795, 1790], ['barbados', 1620, 1627]] as const) {
      const { rows } = peopleOf(load(place));
      expect([place, year, toldFor(rows, year).filter(({ facts }) => facts.some(({ group }) => group !== 'indigenous')), cutOff(rows, year)]).toEqual([place, year, [], near]);
      expect(textOf(html(load(place), year))).toContain(`No record found of how many people there were in ${year}. The nearest figure, of ${near}, does not stand for this year`);
    }
    expect(cutOff(peopleOf(load('barbados')).rows, 1690)).toBe(null);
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

describe('the mark that is read out', () => {
  const [one, two] = peopleOf(load('barbados')).rows as [PageFact, PageFact];

  test('stays while the pointer crosses empty chart to its source, until a press beside every mark', () => {
    const near = repick(null, one, 'hover');
    expect(repick(near, null, 'hover')?.item).toBe(one);
    expect(repick(near, two, 'hover')?.item).toBe(two);
    expect(repick(near, null, 'press')).toBeNull();
  });

  test('once pressed, stays although the pointer passes over others; a finger that slides reads on', () => {
    const held = repick(null, one, 'press');
    expect(repick(held, two, 'hover')?.item).toBe(one);
    expect(repick(held, two, 'press')?.item).toBe(two);
    expect(repick(held, two, 'drag')?.item).toBe(two);
  });
});

describe('around the chart', () => {
  test('Barbados: fighting men stay men', () => {
    const text = textOf(html(load('barbados'), 1645));
    expect(text).toMatch(/Men able to fight White people .*18,300 to 18,600 men/);
  });

  test('Nevis is counted with the Leeward Islands, and the words lead there', () => {
    const markup = html(load('nevis'), 1720);
    expect(textOf(markup)).toContain('1672, 1720, 1724, 1729 and 1745: the people here were counted in one figure for the Leeward Islands');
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
