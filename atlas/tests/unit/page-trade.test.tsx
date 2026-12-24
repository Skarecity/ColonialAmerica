// Trade, work and the mother country on the page of a place, printed from the compiled files.
import { readFileSync } from 'node:fs';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import { nameOf as nameOfHolder, view } from '../../src/map/layers/land.ts';
import type { PageFlow, PlaceFile, PlaceRow } from '../../src/model/data.ts';
import { FOR_EUROPE, heldIn, RULE, ruledBy } from '../../src/pages/held.ts';
import { FOR_SEVERAL, MotherCountry } from '../../src/pages/sections/MotherCountry.tsx';
import { Trade } from '../../src/pages/sections/Trade.tsx';
import { FIGURE_SAYS, goodName, isGoods, isShipment, measures, ribbons, shipped, yearsIn } from '../../src/pages/sections/trade-ribbons.ts';
import { Work } from '../../src/pages/sections/Work.tsx';
import type { SectionProps } from '../../src/pages/types.ts';

const read = <T,>(file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8')) as T;
const places = read<PlaceRow[]>('places.json');
const data = { places, facts: read('facts-map.json'), flows: read('flows.json'), holdings: read('holdings.json'), events: read('events.json'), coverage: read('coverage.json'), areas: read('areas/caribbean.geojson') } as AtlasData;
const placeOf = (id: string) => places.find((row) => row.id === id);
const nameOf = (id: string) => places.find((row) => row.id === id)?.name ?? id;
const load = (id: string) => read<PlaceFile>(`place/${id}.json`);
/** Every seventh year keeps the sweep short. PAGE_YEARS=1 walks through every year. */
const STEP = Number(process.env.PAGE_YEARS ?? 7);
const YEARS = [1500, 1650, 1700, 1770, 1788, 1804];
const YEARS_ALL = Array.from({ length: 313 }, (_, i) => 1492 + i);
const FIVE = ['barbados', 'saint_domingue', 'kalinago', 'nevis', 'cuba'];
const MORE = ['jamaica', 'dominica', 'st_eustatius', 'puerto_rico_trinidad', 'santo_domingo', 'st_croix', 'guianas', 'suriname', 'antigua', 'france'];

const html = (Section: FunctionComponent<SectionProps>, file: PlaceFile, year: number) =>
  renderToStaticMarkup(createElement(Section, { file, story: null, year, nameOf, placeOf, openPlace: () => {}, held: heldIn(data, file.place, year, placeOf) }));
const words = (markup: string) => markup.replace(/<[^>]+>/g, ' ');
const plainTitle = (title: string) => title.replaceAll('&#x27;', "'").replaceAll('&amp;', '&');
/** What stands between the title of a folded chart and its first words: its years. */
const FOLD = '(?: <small>[^<]*</small></summary><div class="pg-series">)?';

describe('the text of the three sections', () => {
  for (const id of [...FIVE, ...MORE]) {
    it(`${id}: no broken values and no raw ids`, () => {
      const file = load(id);
      for (const year of YEARS) for (const Section of [Trade, Work, MotherCountry]) {
        const markup = html(Section, file, year);
        // Labels for a screen reader are words on the page too.
        const text = words(markup) + [...markup.matchAll(/aria-label="([^"]*)"/g)].map((found) => found[1]).join(' ');
        expect(text).not.toMatch(/\bNaN\b|\bundefined\b|\bnull\b|\[object/);
        expect(text).not.toMatch(/\b[a-z]+_[a-z_]+\b|\/(obs|flw|eco|moc)\//);
      }
    });
  }

  it('shows markup in a source as characters', () => {
    const file = load('barbados');
    file.economy[0]!.cite.text = '<b>bold</b>';
    file.motherCountry[0]!.cite.text = '<b>bold</b>';
    file.flows.find((flow) => flow.good === 'sugar')!.warn = '<b>bold</b>';
    for (const [Section, year] of [[Work, 1640], [MotherCountry, 1640], [Trade, 1728]] as const) {
      const markup = html(Section, file, year);
      expect(markup).toContain('&lt;b&gt;bold');
      expect(markup).not.toContain('<b>bold');
    }
  });
});

describe('trade', () => {
  it('never holds people, whatever the place and year', () => {
    for (const id of [...FIVE, ...MORE]) {
      const file = load(id);
      for (const year of YEARS) for (const { flow } of ribbons(file, year)) expect(isGoods(flow.good)).toBe(true);
      for (const { metric } of measures(file)) expect(metric).not.toMatch(/captive|migrant|deported/);
    }
  });

  it('shows a whole or its parts, never both, and only records within twelve years', () => {
    for (const id of [...FIVE, ...MORE]) for (const year of YEARS) {
      const rows = ribbons(load(id), year);
      const shown = new Set(rows.map(({ flow }) => flow.id));
      for (const { flow, gap } of rows) {
        expect(gap).toBeLessThanOrEqual(12);
        for (const inside of flow.holds ?? []) expect(shown.has(inside)).toBe(false);
      }
    }
    expect(ribbons(load('saint_domingue'), 1788).filter(({ flow }) => flow.good === 'sugar').map(({ flow }) => flow.value)).toEqual([163405220]);
    // The parts of 1767 are nearer to 1776 than the whole of 1788. In 1756 Cuba's whole stands for the company's part that it counts.
    expect(ribbons(load('saint_domingue'), 1776).filter(({ flow }) => flow.good === 'sugar').map(({ flow }) => flow.yearFrom)).toEqual([1767, 1767]);
    expect(ribbons(load('cuba'), 1756).filter(({ flow }) => flow.good === 'sugar').map(({ flow, whole }) => [flow.value, whole])).toEqual([[173800, true]]);
  });

  it('gives a ribbon a width by weight only where there is a yearly weight', () => {
    const [grown] = load('barbados').flows.filter((flow) => flow.good === 'sugar');
    const flow = (id: string, more: Partial<PageFlow>): PageFlow => ({ ...grown!, holds: undefined, id, overlap: id, ...more });
    const file = { ...load('barbados'), flows: [
      flow('a', { to: 'england', tonnes: [1000, 1000] }), flow('b', { to: 'france', tonnes: [500, 900] }), flow('c', { to: 'spain', tonnes: undefined }),
      flow('d', { to: 'denmark', tonnes: undefined, value: null }), flow('e', { to: 'portugal', per: 'period', tonnes: [90000, 90000] }), flow('f', { good: 'cotton', to: 'england', tonnes: [2, 2] }),
    ] };
    const rows = new Map(ribbons(file, 1728).map((row) => [row.flow.id, row]));
    expect(rows.get('b')!.height).toBeCloseTo(rows.get('a')!.height! / 2);
    expect([rows.get('c')!.look, rows.get('d')!.look, rows.get('e')!.look, rows.get('f')!.look]).toEqual(['plain', 'unknown', 'plain', 'plain']);
    for (const id of ['c', 'd', 'e', 'f']) expect(rows.get(id)!.height).toBeUndefined();
    expect(html(Trade, file, 1728)).toContain('amount not known');
  });

  it('draws no quantity for goods that have one weight only', () => {
    const rows = ribbons(load('saint_domingue'), 1788);
    expect(rows.filter(({ way }) => way === 'out').map(({ flow }) => flow.good)).toEqual(expect.arrayContaining(['indigo', 'cotton', 'coffee', 'sugar']));
    for (const row of rows) if (rows.filter(({ flow }) => flow.good === row.flow.good && flow.tonnes).length < 2) expect([row.look, row.height]).toEqual(['plain', undefined]);
    expect(words(html(Trade, load('saint_domingue'), 1788))).toMatch(/thin arrow gives the direction, not the amount/);
  });

  it('says that no record is found only where the section prints none', () => {
    const text = (id: string, year: number) => words(html(Trade, load(id), year));
    expect(text('barbados', 1700)).toContain('What was sent out near 1700 is in the figures below.');
    expect(text('barbados', 1700)).toMatch(/14,022 hogsheads/);
    expect(text('st_kitts', 1730)).toContain('What was sent out near 1730 is in the figures below.');
    // The hogsheads of 1700 have a unit of their own, so they are in the table, which then stands open, and no chart denies them.
    expect(html(Trade, load('barbados'), 1700)).toMatch(/<details class="pg-twin" open=""><summary>Other figures for goods/);
    // The chart of hogsheads has 1716 to 1724, so near 1720 it is drawn and near 1700 folded, and there too it denies nothing.
    expect(text('barbados', 1700)).toMatch(/Sugar sent out, in hogsheads\s+1716 to 1724, 1774 and 1785\s+This chart has no figure within 12 years of 1700\. Other records of these goods near that year are in this section\./);
    // With nothing within reach, the nearest of all records is named, whether a shipment or a yearly figure.
    expect(text('barbados', 1600)).toMatch(/No record of a shipment found within 12 years of 1600\. The nearest is for 1660 to 1685:\s+sugar sent out/);
    for (const id of ['barbados', 'nevis', 'st_kitts', 'montserrat', 'england', 'france', 'suriname', 'jamaica', 'st_croix', 'leeward_islands']) {
      const file = load(id);
      const figures = shipped(measures(file));
      for (let year = 1640; year <= 1804; year += 6) {
        const drawn = html(Trade, file, year);
        for (const { name, charts, others } of measures(file)) {
          const every = [...charts.flatMap(({ facts }) => facts), ...others.map(({ fact }) => fact)];
          if (!every.some((fact) => (fact.years?.[0] ?? fact.year) - 12 <= year && year <= (fact.years?.[1] ?? fact.year) + 12)) continue;
          expect(drawn, `${id} ${year}`).not.toMatch(new RegExp(`<h4>${name}[^<]*</h4>${FOLD}<p>No record found within`));
        }
        const near = figures.filter(({ fact }) => (fact.years?.[0] ?? fact.year) - 12 <= year && year <= (fact.years?.[1] ?? fact.year) + 12);
        if (near.length === 0) continue;
        const said = words(drawn);
        expect(said, `${id} ${year}`).not.toContain('No record of a shipment');
        for (const [way, moved] of [['out', 'sent out'], ['in', 'brought in']] as const)
          if (near.some((one) => one.way === way)) expect(said, `${id} ${year}`).not.toMatch(new RegExp(`No record found[^.]*${moved}`));
      }
    }
  });

  it('never denies a record that stands elsewhere in the section, at any place in any year', () => {
    const near = (from: number, to: number, year: number) => from - 12 <= year && year <= to + 12;
    let denied = 0;
    for (const { id, built, partial } of places) {
      if (!built && !partial) continue;
      const file = load(id);
      const all = measures(file);
      if (all.length + file.flows.length + (file.countedWith ?? []).length === 0) continue;
      for (let year = 1492; year <= 1804; year += STEP) {
        const drawn = html(Trade, file, year);
        expect(drawn, `${id} ${year}`).not.toContain('No record found in this unit');
        for (const { metric, name } of all) {
          const [, good, moved] = /^(.+)_(exported|imported|reexported)$/.exec(metric) ?? [];
          const known = file.facts.some((fact) => fact.basis === 'not_people' && fact.show === 'line' && fact.metric === metric && near(fact.years?.[0] ?? fact.year, fact.years?.[1] ?? fact.year, year))
            || file.flows.some((flow) => flow.good === good && near(flow.yearFrom, flow.yearTo, year)
              && (moved === 'imported' ? flow.to === id : flow.from === id && (flow.leg === 'first') === (moved === 'exported')));
          for (const [, caption = ''] of drawn.matchAll(new RegExp(`<h4>${name}(?:, in [^<]*)?</h4>${FOLD}<p>(No record found|This chart has no figure)`, 'g'))) {
            denied += 1;
            expect(`${id} ${year} ${name}: ${caption}`).toBe(`${id} ${year} ${name}: ${known ? 'This chart has no figure' : 'No record found'}`);
          }
        }
        // What is said to be counted only for a group has no record of the place's own in the same years.
        const only = words([...drawn.matchAll(/<p>Counted only together with others.*?<\/p>/g)].join(' '));
        for (const { of, way, years: [from, to] } of file.countedWith ?? []) {
          if (way === undefined || !isGoods(of)) continue;
          const own = file.flows.some((flow) => flow.good === of && (way === 'from' ? flow.from : flow.to) === id && flow.yearFrom <= to && from <= flow.yearTo)
            || file.facts.some((fact) => fact.show === 'line' && fact.metric.startsWith(`${of}_`) && new RegExp(way === 'from' ? '_(re)?exported$' : '_imported$').test(fact.metric)
              && (fact.years?.[0] ?? fact.year) <= to && from <= (fact.years?.[1] ?? fact.year));
          const told = `${goodName(of).toLowerCase()} ${way === 'from' ? 'sent out' : 'brought in'}, ${from === to ? from : `${from} to ${to}`}`;
          if (own) expect(only.toLowerCase(), `${id} ${year}`).not.toContain(told);
        }
      }
    }
    expect(denied).toBeGreaterThan(100);
  }, 60_000);

  it('keeps apart what is counted only for a group and what is counted for the place too', () => {
    const text = (id: string, year: number) => words(html(Trade, load(id), year));
    for (const id of ['st_kitts', 'nevis', 'antigua', 'montserrat']) {
      expect(text(id, 1730), id).toMatch(/Also counted in one figure with others: [^.]*sugar sent out, 1726 to 1730/);
      expect(text(id, 1730), id).not.toMatch(/Counted only together with others[^.]*sugar sent out, 1726 to 1730/);
    }
    expect(text('antigua', 1770)).not.toMatch(/No record found within 12 years of 1770/);
    expect(text('suriname', 1740)).not.toMatch(/No record found within 12 years of 1740/);
    expect(text('bahamas', 1776)).toContain('No record found of goods sent out or brought in.');
  });

  it('writes out the hundredweight in the title of a chart and at the first amount, and names our own reckoning in small letters', () => {
    const text = words(html(Trade, load('barbados'), 1728));
    expect(text).toContain('Sugar sent out, in hundredweight (cwt)');
    expect(text.indexOf('hundredweight (cwt)')).toBeLessThan(text.search(/\bcwt\b(?!\))/));
    expect(text).toContain('modelled by this atlas');
    expect(text).not.toContain('This atlas');
    for (const id of [...FIVE, ...MORE]) for (const year of YEARS) {
      const printed = words(html(Trade, load(id), year).replace(/<small>.*?<\/small>/gs, ''));
      if (/[\d,]+ (\w+ of [\d to]+ )?cwt\b/.test(printed)) expect(printed, `${id} ${year}`).toContain('hundredweight (cwt)');
    }
  });

  it('prints the own year of a record from another year, and says so where there is none', () => {
    const nevis = load('nevis');
    expect(words(html(Trade, nevis, 1765))).toMatch(/2,329 hogsheads.*counted , 1770, the nearest record to 1765/s);
    // In 1775 the sugar of 1773 is nearer, so the shipment of 1770 is not called the nearest.
    expect(words(html(Trade, nevis, 1775))).toMatch(/2,329 hogsheads.*counted , 1770, with a nearer figure below, of 1773.*30,369 cwt , 1773/s);
    expect(words(html(Trade, nevis, 1650))).toMatch(/No record of a shipment found within 12 years of 1650/);
    expect(html(Trade, load('kalinago'), 1650)).toBe('');
  });

  it('sets the same rows in the table as in the ribbons and in each chart', () => {
    for (const id of [...FIVE, ...MORE]) for (const year of YEARS) {
      const file = load(id);
      const markup = html(Trade, file, year);
      const table = /<summary>The same shipments as a table<\/summary>(.*?)<\/table>/s.exec(markup)?.[1] ?? '';
      expect(table.match(/<tr/g)?.length ?? 0).toBe(ribbons(file, year).length);
      expect(markup.match(/class="pg-ribbon"/g)?.length ?? 0).toBe(ribbons(file, year).length);
      for (const chart of markup.split('class="pg-series"').slice(1)) {
        const twin = /<table>(.*?)<\/table>/s.exec(chart)![1]!;
        const marks = [...chart.matchAll(/<g data-kind="\w+" data-item="([^"]+)"/g)].map((found) => found[1]);
        expect(marks.length).toBeGreaterThan(1);
        expect([...twin.matchAll(/<tr data-item="([^"]+)"/g)].map((found) => found[1])).toEqual(marks);
      }
    }
  });

  it('never puts two units on one axis, joins only what the file joins, and loses no figure', () => {
    for (const id of [...FIVE, ...MORE]) {
      const file = load(id);
      const joins = new Set(file.lines.map((line) => `${line.from} ${line.to}`));
      for (const { charts, others } of measures(file)) {
        for (const { unit, facts, lines } of charts) {
          expect(new Set(facts.map((fact) => fact.unit))).toEqual(new Set([unit]));
          for (const line of lines) expect(joins.has(`${line.from} ${line.to}`)).toBe(true);
          for (const whole of facts) for (const inside of whole.holds ?? []) expect(facts.some((fact) => fact.id === inside)).toBe(false);
        }
        const all = [...charts.flatMap((chart) => chart.facts), ...others.map(({ fact }) => fact)];
        expect(new Set(all).size).toBe(all.length);
        expect(all.length).toBe(file.facts.filter((fact) => fact.metric === all[0]!.metric && fact.basis === 'not_people' && fact.show === 'line').length);
      }
    }
  });

  // ---- A shipment is told once, a caution once, and what is far from the year is folded
  const STEPS = YEARS_ALL.filter((_, i) => i % STEP === 0);
  const traded = places.filter(({ built, partial }) => built || partial).map(({ id }) => load(id)).filter((file) => measures(file).length + ribbons(file, 1788).length > 0);
  /** The section as printed, kept for the three sweeps that read all of it. */
  const kept = new Map<string, string>();
  const printed = (file: PlaceFile, year: number) => {
    const key = `${file.place.id} ${year}`;
    const markup = kept.get(key) ?? html(Trade, file, year);
    kept.set(key, markup);
    return markup;
  };
  /** The lists of the section: the ribbons of each way, the table of other figures, and the table of each chart. */
  const partsOf = (markup: string) => {
    const [above = '', below = ''] = [markup.split(/<div class="pg-series">|<details class="pg-twin"/)[0]!, markup];
    return { ribbons: above.split('<div class="pg-way">').slice(1), others: /<summary>(?:Other figures|Figures) for goods \(\d+\)<\/summary>(.*?)<\/details>/s.exec(below)?.[1] ?? '', charts: below.split('<summary>The same figures as a table</summary>').slice(1).map((part) => part.split('</details>')[0]!) };
  };
  const itemsIn = (markup: string) => [...markup.matchAll(/<tr data-item="([^"]+)"/g)].map((found) => found[1]!);

  it('does not repeat a shipment of the list among the other figures, and leaves nothing else out', () => {
    const out = new Set<string>();
    for (const file of traded) for (const year of STEPS) {
      const markup = printed(file, year);
      const rows = ribbons(file, year);
      const { others, charts } = partsOf(markup);
      const tabled = new Set([others, ...charts].flatMap(itemsIn));
      for (const measure of measures(file)) for (const fact of [...measure.charts.flatMap(({ facts }) => facts), ...measure.others.map((other) => other.fact)]) {
        const same = rows.find(({ flow }) => isShipment(fact, flow, file.place.id))?.flow;
        if (tabled.has(fact.id)) { if (itemsIn(others).includes(fact.id)) expect(same, `${file.place.id} ${year} ${fact.id}`).toBeUndefined(); continue; }
        // Left out: the same number, in the same unit, of the same source, stands in the list above for the same year, or for years that hold it
        // where the shipment itself names the figure.
        out.add(fact.id);
        expect(same, `${file.place.id} ${year} ${fact.id}`).toBeDefined();
        const [from, to] = [fact.years?.[0] ?? fact.year, fact.years?.[1] ?? fact.year];
        expect([same!.value, same!.low, same!.high, same!.unit]).toEqual([fact.value, fact.low, fact.high, fact.unit]);
        if (same!.yearFrom !== from || same!.yearTo !== to) expect([same!.holds?.includes(fact.id), same!.yearFrom <= from, to <= same!.yearTo], fact.id).toEqual([true, true, true]);
        for (const id of fact.cite.sourceIds) expect(same!.cite.sourceIds).toContain(id);
      }
      const said = /(?:Other figures|Figures) for goods \((\d+)\)/.exec(markup)?.[1];
      expect(Number(said ?? 0), `${file.place.id} ${year}`).toBe(itemsIn(others).length);
    }
    expect(out.size).toBeGreaterThan(8);
  }, 60_000);

  it('never prints the number of a shipment a second time for the same source and year, whatever the figure is called', () => {
    // Read from the files alone, without the rule that leaves a figure out. Every year, because each of these stands near few years.
    const twice: string[] = [];
    for (const file of traded) for (const year of YEARS_ALL) {
      const rows = ribbons(file, year);
      const same = [...file.facts].filter((fact) => fact.basis === 'not_people' && fact.show === 'line' && /_(exported|imported|reexported)$/.test(fact.metric)).flatMap((fact) => rows.filter(({ flow }) =>
        fact.value !== null && fact.value === flow.value && fact.unit === flow.unit && flow.yearFrom <= (fact.years?.[1] ?? fact.year) && (fact.years?.[0] ?? fact.year) <= flow.yearTo && fact.cite.sourceIds.some((id) => flow.cite.sourceIds.includes(id))).map(({ flow }) => ({ fact, flow })));
      if (same.length === 0) continue;
      const markup = printed(file, year);
      const { others } = partsOf(markup);
      const spoken = [...markup.matchAll(/<div class="pg-series">(?:<h4>.*?<\/h4>)?<p>(.*?)<\/p>/gs)].map((found) => words(found[1]!));
      for (const { fact, flow } of same) {
        const number = fact.value!.toLocaleString('en-GB');
        if (itemsIn(others).includes(fact.id) || spoken.some((text) => text.includes(number))) twice.push(`${file.place.id} ${year} ${fact.id}`);
        // What only the figure says is not lost: its own caution is the shipment's, stands beside it in our words, or is told with the chart.
        const row = [...markup.matchAll(/<li class="pg-ribbon".*?<\/li>/gs)].map(([one]) => words(one)).find((text) => text.includes(flow.value!.toLocaleString('en-GB')))!;
        if (fact.warn && fact.warn !== flow.warn) expect(row, fact.id).toContain(FIGURE_SAYS[fact.id] ?? 'a caution that nobody read');
        // And the row names the good that the figure is of.
        const good = fact.metric.replace(/_(exported|imported|reexported)$/, '').replaceAll('_', ' ');
        expect(row.toLowerCase(), fact.id).toMatch(new RegExp(good === 'molasses rum' ? 'rum' : good));
      }
    }
    expect(twice).toEqual([]);
  }, 60_000);

  it('opens the passage of a figure that it leaves out with the shipment, and takes the words that only the figure has from its own caution', () => {
    const file = load('british_west_indies');
    // The one ribbon of 1787 that says the same as a figure.
    const { flow } = ribbons(file, 1787).find((row) => row.flow.id === 'flow_sugar/flw/017')!;
    expect(isShipment(file.facts.find(({ id }) => id === 'flow_sugar/obs/062')!, flow, file.place.id)).toBe(true);
    const row = [...html(Trade, file, 1787).matchAll(/<li class="pg-ribbon".*?<\/li>/gs)].map(([one]) => words(one)).find((text) => text.includes('1,620,205'))!;
    expect(row).toMatch(/2 sources/);
    const said = Object.fromEntries(traded.flatMap(({ facts }) => facts).filter(({ id }) => id in FIGURE_SAYS).map(({ id, warn }) => [id, warn]));
    expect(said).toEqual({
      'danish_west_indies/obs/045': 'Given as “over eleven million pounds”, or 11,000 casks of 1,000 pounds each, by a former schoolmaster of the island, in a year of half crops; some three million pounds more went to other countries.',
      'flow_sugar/obs/057': 'Only what was entered at the custom houses: smuggled molasses is missing, so the true amount was higher.',
    });
    expect(Object.keys(FIGURE_SAYS).sort()).toEqual(Object.keys(said).sort());
  });

  it('says a caution that several rows share once, above them, and loses none', () => {
    const plain = (text: string) => words(text).replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');
    const merged = new Set<string>();
    // Saint-Domingue, whose cautions are put together, is read in every year.
    for (const file of traded) for (const year of file.place.id === 'saint_domingue' ? YEARS_ALL : STEPS) {
      const { ribbons: ways, others, charts } = partsOf(printed(file, year));
      const record = new Map([...file.facts, ...file.flows].map((one) => [one.id, one]));
      for (const list of [...ways, others, ...charts]) {
        const single = [...list.matchAll(/<small>([^<]*)<\/small>/g)].map((found) => plain(found[1]!));
        const above = [...list.matchAll(/<p class="pg-trade-note">((?:The next \d+ figures share this caution\.|For [^:]*:) [^<]*)<\/p>/g)].map((found) => plain(found[1]!));
        const warns = single.filter((text) => [...record.values()].some(({ warn }) => warn === text));
        expect(new Set(warns).size, `${file.place.id} ${year}`).toBe(warns.length);
        for (const text of above) if (/ are missing/.test(text)) merged.add(text.replace(/^The next \d+ figures share this caution\. /, ''));
        for (const text of above) for (const warn of warns) expect(text, `${file.place.id} ${year}`).not.toContain(warn);
        // Every row of a table that has a caution shows it, by itself or in the words above.
        for (const id of itemsIn(list)) {
          const warn = record.get(id)?.warn;
          if (warn) expect([...warns, ...above].some((text) => text.includes(warn) || (/^The next/.test(text) && / are missing/.test(text) && / is missing/.test(warn))), `${file.place.id} ${year} ${id}`).toBe(true);
        }
      }
      const shown = ways.map(plain).join(' ');
      for (const { flow } of ribbons(file, year)) if (flow.warn && !/smuggled [a-z ]+ is missing/.test(flow.warn)) expect(shown, `${file.place.id} ${year}`).toContain(flow.warn);
    }
    // These are the only cautions that we put together from more than one. Each was read against those that it stands for.
    expect([...merged].sort()).toEqual([
      'Only what paid the colony’s export tax, so smuggled coffee, cotton and indigo are missing and the true amounts were higher.',
      'Only what paid the colony’s export tax, so smuggled coffee, cotton, indigo and sugar are missing and the true amounts were higher.',
    ]);
  }, 60_000);

  it('tells no shipment across a break, at any place in any year, and says so where nothing else is left', () => {
    const breaks = JSON.parse(readFileSync(new URL('../../../curation/breaks.json', import.meta.url), 'utf8')) as { places: string[]; year: number; groups?: string[]; items?: string[] }[];
    const touches = (row: (typeof breaks)[number], flow: PageFlow) => (row.items ? row.items.includes(flow.id) : !row.groups && [flow.from, flow.to].some((id) => row.places.includes(id)));
    let told = 0;
    const across: string[] = [];
    for (const { id } of places.filter(({ built, partial }) => built || partial)) {
      const file = load(id);
      for (const year of YEARS_ALL) for (const { flow } of ribbons(file, year)) {
        told += 1;
        if (breaks.some((row) => touches(row, flow) && ((flow.yearTo < row.year && row.year <= year) || (year < row.year && row.year <= flow.yearFrom)))) across.push(`${id} ${year}: ${flow.id}`);
      }
    }
    expect(told).toBeGreaterThan(2000);
    expect(across).toEqual([]);
    // The sugar, coffee, cotton and indigo of 1788 are not those of the years of war.
    const text = words(html(Trade, load('saint_domingue'), 1794)).replace(/\s+/g, ' ');
    expect(text).not.toMatch(/, 1788, the nearest record to 1794/);
    expect(text).toContain('No record found, for 1794, of how much was brought in. The nearest, for 1780 to 1789, does not stand for this year');
    // Taken in 1781, St Eustatius is not told by its trade of 1779 afterwards.
    expect(words(html(Trade, load('st_eustatius'), 1785)).replace(/\s+/g, ' ')).not.toMatch(/nearest record to 1785/);
  });

  it('on Saint-Domingue in 1788 warns of smuggling once in what stands open, and keeps the other figures folded', () => {
    const markup = html(Trade, load('saint_domingue'), 1788);
    const open = markup.replace(/<details class="pg-twin">.*?<\/details>/gs, '');
    expect(words(open).match(/smuggled coffee/g)).toHaveLength(1);
    expect(words(open)).toContain('The next 4 figures share this caution. Only what paid the colony’s export tax, so smuggled coffee, cotton, indigo and sugar are missing');
    expect(open).not.toContain('pg-twin');
    expect(markup).toContain('<details class="pg-twin"><summary>Other figures for goods (11)</summary>');
    for (const figure of ['68,151,180', '6,286,126', '930,016', '163,405,220']) expect(words(partsOf(markup).others)).not.toContain(figure);
    // The figures of 1801 open it from 1792 on: after the rising of August 1791 the shipments of 1788 speak for no year.
    const opens = (year: number) => html(Trade, load('saint_domingue'), year).includes('<details class="pg-twin" open=""><summary>Other figures');
    expect([1789, 1791, 1792, 1795, 1801].map(opens)).toEqual([false, false, true, true, true]);
  });

  it('folds the charts that have no figure within twelve years under a line with the good and its years, after all that has one', () => {
    const near = (fact: { year: number; years?: readonly number[] }, year: number) => (fact.years?.[0] ?? fact.year) - 12 <= year && year <= (fact.years?.[1] ?? fact.year) + 12;
    const seen = { open: 0, folded: 0 };
    for (const file of traded) for (const year of STEPS) {
      const markup = printed(file, year);
      const lines = [...markup.matchAll(/<details class="pg-twin"><summary><h4>(.*?)<\/h4> <small>(.*?)<\/small><\/summary>/g)].map((found) => [plainTitle(found[1]!), found[2]]);
      const standing = [...markup.matchAll(/<div class="pg-series"><h4>(.*?)<\/h4>/g)].map((found) => plainTitle(found[1]!));
      const all = measures(file).flatMap(({ name, charts }) => charts.map(({ unit, facts }) => ({ title: `${name}${unit === 'vessels' ? '' : `, in ${unit.replace(/\bcwt\b/, 'hundredweight (cwt)')}`}`, facts })));
      expect(standing, `${file.place.id} ${year}`).toEqual(all.filter(({ facts }) => facts.some((fact) => near(fact, year))).map(({ title }) => title));
      const far = all.filter(({ facts }) => !facts.some((fact) => near(fact, year)));
      expect(lines, `${file.place.id} ${year}`).toEqual(far.map(({ title, facts }) => [title, yearsIn(facts)]));
      if (lines.length > 0) for (const other of ['<div class="pg-series"><h4>', 'for goods (']) expect(markup.lastIndexOf(other), `${file.place.id} ${year}`).toBeLessThan(markup.indexOf('<details class="pg-twin"><summary><h4>'));
      seen.open += standing.length; seen.folded += lines.length;
    }
    expect(Math.min(seen.open, seen.folded)).toBeGreaterThan(50);
    const barbados = html(Trade, load('barbados'), 1680);
    expect(barbados).not.toContain('<div class="pg-series"><h4>');
    expect(words(barbados)).toMatch(/Sugar sent out, in hogsheads\s+1716 to 1724, 1774 and 1785/);
  }, 60_000);

  it('keeps a second journey apart from the first', () => {
    const rows = ribbons(load('st_eustatius'), 1779);
    expect(rows.length).toBeGreaterThan(0);
    for (const { flow, way } of rows) expect(way === 'on').toBe(flow.leg !== 'first');
    expect(words(html(Trade, load('st_eustatius'), 1779))).toMatch(/Sold on again.*never added to the first/s);
  });
});

describe('records of other years', () => {
  it('are fainter in work and in the mother country, and those of the chosen year are not', () => {
    for (const [Section, id, year] of [[Work, 'saint_domingue', 1500], [Work, 'barbados', 1700], [MotherCountry, 'barbados', 1690], [MotherCountry, 'cuba', 1762]] as const) {
      const [now = '', then = ''] = html(Section, load(id), year).split('class="pg-work-people"')[0]!.split(/<details[^>]*>/);
      expect(now).not.toMatch(/<li data-away/);
      expect(then).toMatch(/<li data-away="true"/);
      expect(then).not.toMatch(/<li>/);
    }
  });
});

describe('work', () => {
  it('tells of the trade in people apart from the goods', () => {
    for (const id of ['barbados', 'curacao', 'dominica', 'jamaica', 'saint_domingue', 'st_kitts', 'st_thomas']) {
      const markup = html(Work, load(id), 1788);
      const [goods = '', people = ''] = markup.split('class="pg-work-people"');
      expect(people).not.toBe('');
      for (const title of goods.matchAll(/<h4>(.*?)<small>/g)) expect(title[1]).not.toMatch(/captive|enslaved (africans|people (as|for))/i);
    }
  });
});

describe('rule from Europe', () => {
  const said = (id: string, year: number) => words(/<p class="pg-mother-note">.*?<\/p>(<p>.*?<\/p>)?/.exec(html(MotherCountry, load(id), year))?.[1] ?? '').trim();
  const files = new Map<string, PlaceFile>();
  const fileOf = (id: string) => { const file = files.get(id) ?? load(id); files.set(id, file); return file; };
  const ruled = places.filter(({ kind, built, partial }) => kind !== 'nation' && (built || partial)).filter(({ id }) => load(id).motherCountry.length > 0);

  it('agrees with holdings.json on who held each place, in every year', () => {
    const { rows, pages } = data.holdings;
    const crowns: Record<string, string> = { denmark: 'Denmark', england: '(England|Britain)', france: 'France', netherlands: 'the Netherlands', spain: 'Spain', sweden: 'Sweden' };
    let checked = 0;
    for (const place of ruled) {
      const area = rows.some((row) => row.area === place.id) ? place.id : place.kind === 'town' ? place.partOf! : null;
      if (!area) continue;
      for (const year of YEARS_ALL) {
        // The rows of the Bahamas speak only for the rest of them: New Providence and Eleuthera, which lie in them, have rows of their own.
        const here = rows.filter((row) => (row.area === area || (pages[row.area] === area && row.area.startsWith(area)) || (area === 'bahamas' && ['new_providence', 'eleuthera'].includes(row.area))) && row.level !== 'claimed' && row.from <= year && year <= row.to);
        const text = ruledBy(heldIn(data, place, year, placeOf), year)!.text;
        checked += 1;
        const held = here.filter((row) => row.holder in crowns);
        // Every crown that held it is named, and none that did not; a claim is no rule.
        for (const [crown, name] of Object.entries(crowns)) expect(new RegExp(`\\b${name}\\b`).test(text.replace(/\(Hispaniola\)/, '')), `${place.id} ${year}: ${text}`).toBe(held.some(({ holder }) => holder === crown));
        // Of some ground that nobody seems to have held, the map says only that no record tells. The section says no more than the map.
        const unknown = here.some(({ holder }) => holder === 'unknown' || holder === 'none') && view(data, year).some(({ area: on, label }) => on === area && label.includes('no record says who held it'));
        const forEurope = held.length > 0 || here.some(({ holder }) => FOR_EUROPE.has(holder));
        expect(text.startsWith('No European country ruled '), `${place.id} ${year}: ${text}`).toBe(!forEurope && !unknown);
        if (!forEurope && unknown) expect(text, `${place.id} ${year}`).toMatch(/^No record says who held /);
      }
    }
    expect(checked).toBeGreaterThan(313 * 28);
  }, 60_000);

  it('says in one sentence who ruled, or that no European country did', () => {
    expect(said('barbados', 1650)).toBe('In 1650 Barbados was held by England.');
    expect(said('barbados', 1788)).toBe('In 1788 Barbados was held by Britain.');
    expect(said('le_cap', 1788)).toBe('In 1788 Saint-Domingue was held by France.');
    expect(said('dominica', 1700)).toBe('No European country ruled Dominica in 1700.');
    expect(said('dominica', 1788)).toBe('In 1788 Dominica was held partly by Britain and probably partly by the Kalinago.');
    expect(said('saint_domingue', 1804)).toBe('No European country ruled Saint-Domingue in 1804.');
    expect(said('barbados', 1600)).toBe('No record says who held Barbados in 1600.');
    expect(said('guianas', 1500)).toBe('No European country ruled the Guianas in 1500.');
    // The parts of a group had different countries over them, so the group itself says nothing of who ruled.
    expect(ruledBy(heldIn(data, placeOf('leeward_islands')!, 1700, placeOf), 1700)).toBeNull();
    // Where no European country ruled, a missing record of rule from Europe is no gap.
    expect(words(html(MotherCountry, load('dominica'), 1700))).not.toContain('No record found');
    expect(words(html(MotherCountry, load('saint_domingue'), 1600))).toMatch(/held by Spain/);
  });

  it('does not let a record for several colonies speak against that sentence', () => {
    expect(words(html(MotherCountry, load('demerara'), 1700))).toMatch(/No European country ruled Demerara in 1700\. The record below tells of several colonies together, and its years are not those of Demerara alone\.\s+1621 to 1791/);
    expect(words(html(MotherCountry, load('demerara'), 1745))).toContain('The records below tell of several colonies together, and their years are not those of Demerara alone.');
    expect(said('demerara', 1746)).toBe('In 1746 Demerara was held by the Netherlands.');
    // Every record that stands under the sentence was read: the others tell of a treaty that left the islands alone, and of a war that was lost.
    const under = new Set<string>();
    for (const place of ruled) for (const year of YEARS_ALL) {
      if (ruledBy(heldIn(data, place, year, placeOf), year)?.by !== 'others') continue;
      for (const row of fileOf(place.id).motherCountry) if (row.yearFrom <= year && year <= row.yearTo) under.add(row.id);
    }
    expect([...under].sort()).toEqual(['ceded_islands/moc/002', ...FOR_SEVERAL, 'saint_domingue/moc/007']);
  }, 60_000);

  it('has read, one by one, every holder that is neither a crown nor a nation', () => {
    const others = [...new Set(data.holdings.rows.filter(({ level, holder }) => level !== 'claimed' && !['none', 'unknown'].includes(holder) && nameOfHolder(data, holder, 1700).kind === 'other').map(({ holder }) => holder))];
    expect(others.filter((holder) => !FOR_EUROPE.has(holder)).sort()).toEqual([
      'Amina rebels', 'Armies of the revolution of 1791', 'Armies of the war of independence', 'Berbice rebels', 'Castaways from the Sea Venture', 'Dessalines’s government in Haiti', 'French and English freebooters',
      'French settlers', 'Hunters and freebooters', 'Insurgents led by Julien Fédon', 'Pirates of New Providence', 'The army in the woods',
    ]);
    for (const holder of FOR_EUROPE) expect(others).toContain(holder);
  });

  it('is called the same in the link and in the heading of every page, and left out for a nation', () => {
    for (const { id } of ruled) for (const year of [1500, 1700, 1788]) expect(/<h3>(.*?)<\/h3>/.exec(html(MotherCountry, load(id), year))?.[1], id).toBe(RULE);
    expect(RULE).toBe('Rule from Europe');
    for (const nation of ['kalinago', 'taino', 'garifuna']) expect(html(MotherCountry, load(nation), 1770)).toBe('');
  });

  it('puts the periods that hold the year first', () => {
    const markup = html(MotherCountry, load('barbados'), 1690);
    const [now = '', then = ''] = markup.split('<details>');
    expect([...now.matchAll(/<strong>(\d+)(?: to (\d+))?/g)].every((found) => Number(found[1]) <= 1690 && Number(found[2] ?? found[1]) >= 1690)).toBe(true);
    expect(then).toContain('At other times');
  });
});
