// Trade, work and the mother country on the page of a place, printed from the compiled files.
import { readFileSync } from 'node:fs';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { HoldingsFile, PageFlow, PlaceFile, PlaceRow } from '../../src/model/data.ts';
import { HELD, holders, MotherCountry } from '../../src/pages/sections/MotherCountry.tsx';
import { Trade } from '../../src/pages/sections/Trade.tsx';
import { goodName, isGoods, measures, ribbons, shipped } from '../../src/pages/sections/trade-ribbons.ts';
import { Work } from '../../src/pages/sections/Work.tsx';
import type { SectionProps } from '../../src/pages/types.ts';

const read = <T,>(file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8')) as T;
const places = read<PlaceRow[]>('places.json');
const nameOf = (id: string) => places.find((row) => row.id === id)?.name ?? id;
const load = (id: string) => read<PlaceFile>(`place/${id}.json`);
/** Every seventh year keeps the sweep short. PAGE_YEARS=1 walks through every year. */
const STEP = Number(process.env.PAGE_YEARS ?? 7);
const YEARS = [1500, 1650, 1700, 1770, 1788, 1804];
const FIVE = ['barbados', 'saint_domingue', 'kalinago', 'nevis', 'cuba'];
const MORE = ['jamaica', 'dominica', 'st_eustatius', 'puerto_rico_trinidad', 'santo_domingo', 'st_croix', 'guianas', 'suriname', 'antigua', 'france'];

const html = (Section: FunctionComponent<SectionProps>, file: PlaceFile, year: number) =>
  renderToStaticMarkup(createElement(Section, { file, story: null, year, nameOf, placeOf: (id) => places.find((row) => row.id === id), openPlace: () => {} }));
const words = (markup: string) => markup.replace(/<[^>]+>/g, ' ');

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
    expect(text('barbados', 1700)).toMatch(/Sugar sent out, in hogsheads\s+This chart has no figure within 12 years of 1700\. Other records of these goods near that year are in this section\./);
    // With nothing within reach, the nearest of all records is named, whether a shipment or a yearly figure.
    expect(text('barbados', 1600)).toMatch(/No record of a shipment found within 12 years of 1600\. The nearest is for 1676:\s+sugar sent out/);
    for (const id of ['barbados', 'nevis', 'st_kitts', 'montserrat', 'england', 'france', 'suriname', 'jamaica', 'st_croix', 'leeward_islands']) {
      const file = load(id);
      const figures = shipped(measures(file));
      for (let year = 1640; year <= 1804; year += 6) {
        const drawn = html(Trade, file, year);
        for (const { name, charts, others } of measures(file)) {
          const every = [...charts.flatMap(({ facts }) => facts), ...others.map(({ fact }) => fact)];
          if (!every.some((fact) => (fact.years?.[0] ?? fact.year) - 12 <= year && year <= (fact.years?.[1] ?? fact.year) + 12)) continue;
          expect(drawn, `${id} ${year}`).not.toMatch(new RegExp(`<h4>${name}[^<]*</h4><p>No record found within`));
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
          for (const [, caption = ''] of drawn.matchAll(new RegExp(`<h4>${name}(?:, in [^<]*)?</h4><p>(No record found|This chart has no figure)`, 'g'))) {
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

describe('the mother country', () => {
  it('agrees with holdings.json on who held each place', () => {
    const { rows } = read<HoldingsFile>('holdings.json');
    const crowns = ['denmark', 'england', 'france', 'netherlands', 'spain', 'sweden'];
    for (const id of Object.keys(HELD)) {
      const here = rows.filter((row) => row.area === id && row.level !== 'claimed' && crowns.includes(row.holder));
      expect(here.length, id).toBeGreaterThan(0);
      for (let year = 1492; year <= 1804; year++) {
        const held = [...new Set(here.filter((row) => row.from <= year && year <= row.to).map((row) => row.holder))].sort();
        expect(holders({ id }, year), `${id} in ${year}`).toEqual(held);
      }
    }
  });

  it('is headed by the country of that year, and left out for a nation', () => {
    const title = (id: string, year: number) => /<h3>(.*?)<\/h3>/.exec(html(MotherCountry, load(id), year))?.[1];
    expect(title('barbados', 1650)).toBe('England');
    expect(title('barbados', 1788)).toBe('Great Britain');
    expect(title('saint_domingue', 1788)).toBe('France');
    expect(title('le_cap', 1788)).toBe('France');
    for (const nation of ['kalinago', 'taino', 'garifuna']) expect(html(MotherCountry, load(nation), 1770)).toBe('');
  });

  it('puts the periods that hold the year first', () => {
    const markup = html(MotherCountry, load('barbados'), 1690);
    const [now = '', then = ''] = markup.split('<details>');
    expect([...now.matchAll(/<strong>(\d+)(?: to (\d+))?/g)].every((found) => Number(found[1]) <= 1690 && Number(found[2] ?? found[1]) >= 1690)).toBe(true);
    expect(then).toContain('At other times');
  });
});
