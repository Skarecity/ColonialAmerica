// A shipment, or a journey of people, is on the page of the place that it left and on the page of the place that it reached. No page says that
// no record is found where the data hold one for that place and year, and none sets a region beside an island in it for the same goods.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import { GROUPS } from '../../src/map/places.ts';
import type { PageFact, PageFlow, PlaceFile, PlaceRow } from '../../src/model/data.ts';
import { reaches } from '../../src/model/rules.ts';
import { heldIn } from '../../src/pages/held.ts';
import { PlaceView } from '../../src/pages/PlacePage.tsx';
import { People } from '../../src/pages/sections/People.tsx';
import { peopleOf, yearsOf } from '../../src/pages/sections/people-chart.ts';
import { Trade } from '../../src/pages/sections/Trade.tsx';
import { away, goodName, isGoods, leftOut, measures, REACH, ribbons, shipped, toldWithin } from '../../src/pages/sections/trade-ribbons.ts';
import type { SectionProps } from '../../src/pages/types.ts';

const FOLDER = new URL('../../public/data/', import.meta.url);
const read = <T,>(file: string) => JSON.parse(readFileSync(new URL(file, FOLDER), 'utf8')) as T;
const places = read<PlaceRow[]>('places.json');
const data = { places, facts: read('facts-map.json'), flows: read('flows.json'), holdings: read('holdings.json'), events: read('events.json'), coverage: read('coverage.json'), areas: read('areas/caribbean.geojson') } as AtlasData;
const placeOf = (id: string) => places.find((row) => row.id === id);
const nameOf = (id: string) => placeOf(id)?.name ?? id;
const files = new Map(readdirSync(new URL('place/', FOLDER)).map((file) => { const page = read<PlaceFile>(`place/${file}`); return [page.place.id, page] as const; }));
const fileOf = (id: string) => files.get(id)!;
/** Every seventh year keeps the sweep short. PAGE_YEARS=1 walks through every year. */
const STEP = Number(process.env.PAGE_YEARS ?? 7);
const YEARS = Array.from({ length: 313 }, (_, i) => 1492 + i);

const html = (Section: FunctionComponent<SectionProps>, id: string, year: number) =>
  renderToStaticMarkup(createElement(Section, { file: fileOf(id), story: null, year, nameOf, placeOf, openPlace: () => {}, held: heldIn(data, fileOf(id).place, year, placeOf) }));
const words = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replaceAll('&#x27;', "'").replaceAll('&amp;', '&').replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1');
const card = (id: string, year: number) => renderToStaticMarkup(createElement(PlaceView, { file: fileOf(id), story: null, data, year, openPlace: () => {} })).match(/<section class="pg-card".*?<\/section>/)![0];
/** The regions that a place lies in, the nearest first. */
const regionsOf = (id: string): string[] => { const up = placeOf(id)?.partOf; return up === undefined ? [] : [up, ...regionsOf(up)]; };
/** What the pages of the places within a region have of goods sent out or brought in: single shipments, and figures over the years. */
const recordsIn = (region: string) => [...files].filter(([id]) => regionsOf(id).includes(region)).flatMap(([id, file]) => [
  ...file.flows.filter(({ good }) => isGoods(good)).map((record) => ({ id, record, way: record.from === id ? 'out' : 'in', speaks: (year: number) => away(record, year) <= REACH && reaches(record, year) })),
  ...shipped(measures(file)).map(({ fact, way }) => ({ id, record: fact, way, speaks: (year: number) => away(fact, year) <= REACH })),
]);

/** Every movement that any page or the map holds, once, whichever page has it. */
const moved = new Map<string, Pick<PageFlow, 'id' | 'good' | 'from' | 'to' | 'yearFrom' | 'yearTo'>>();
for (const flow of data.flows.flows) moved.set(flow.id, flow);
for (const { flows } of files.values()) for (const flow of flows) for (const one of [flow, ...(flow.also ?? [])]) moved.set(one.id, one);
const inFile = (id: string) => new Set(files.get(id)?.flows.flatMap((flow) => [flow.id, ...(flow.also ?? []).map((one) => one.id)]) ?? []);

describe('a movement has two ends', () => {
  it('and stands in the file of each, goods and people alike', () => {
    const held = new Map(places.map(({ id }) => [id, inFile(id)]));
    expect(moved.size).toBeGreaterThan(300);
    expect([...moved.values()].flatMap(({ id, from, to }) => [from, to].filter((end) => !held.get(end)!.has(id)).map((end) => `${end}: ${id}`))).toEqual([]);
  });

  it('and neither has a page that denies it, in any year', () => {
    const denied: string[] = [];
    for (const { id } of places) {
      const mine = [...moved.values()].filter(({ from, to }) => from === id || to === id) as PageFlow[];
      for (let year = 1492; year <= 1804; year += STEP) {
        // A record from the other side of a break is told in words of its own. One that another record tells too reaches as far as that one.
        const near = mine.filter((flow) => away(flow, year) <= REACH && reaches(fileOf(id)?.flows.find((one) => one.id === flow.id || one.also?.some((twin) => twin.id === flow.id)) ?? flow, year));
        const goods = near.filter(({ good }) => isGoods(good));
        if (near.length === 0) continue;
        if (!files.has(id)) { denied.push(`${id} ${year}: no page`); continue; }
        if (near.length > goods.length && html(People, id, year) === '') denied.push(`${id} ${year}: nothing under People`);
        if (goods.length === 0) continue;
        const text = words(html(Trade, id, year));
        const no = text === '' ? 'nothing under Trade' : /No record (of a shipment|found of goods)[^.]*/.exec(text)?.[0];
        if (no) denied.push(`${id} ${year}: ${no}`);
        for (const [end, way] of [['from', 'sent out'], ['to', 'brought in']] as const) if (goods.some((flow) => flow[end] === id) && new RegExp(`No record found[^.]*how much was ${way}`).test(text)) denied.push(`${id} ${year}: nothing ${way}`);
      }
    }
    expect(denied).toEqual([]);
  }, 120_000);

  it('so Denmark in 1764 tells the sugar of St Croix, and France in 1788 that of Saint-Domingue', () => {
    expect(words(html(Trade, 'denmark', 1764))).toMatch(/Brought in.*Sugar from St Croix 19,500 to 23,400 casks/);
    expect(words(html(Trade, 'st_croix', 1764))).toMatch(/Sent out.*Sugar to Denmark 19,500 to 23,400 casks/);
    expect(words(html(Trade, 'denmark', 1764))).not.toContain('No record of a shipment');
    expect(words(html(Trade, 'france', 1788))).toMatch(/Brought in.*Coffee from Saint-Domingue 68,151,180 French lb.*Sugar from Saint-Domingue 163,405,220 French lb/);
    expect(existsSync(new URL('place/netherlands.json', FOLDER))).toBe(true);
    expect(words(html(Trade, 'england', 1788))).toMatch(/Sugar from Jamaica 1,124,017/);
  });

  it('and no list sets a region beside a place within it for the same goods, or loses either', () => {
    const wider = (id: string, region: string): boolean => { const up = placeOf(id)?.partOf; return up !== undefined && (up === region || wider(up, region)); };
    const meet = (a: string, b: string) => a === b || wider(a, b) || wider(b, a);
    const beside: string[] = [], lost: string[] = [];
    for (const [id, file] of files) for (let year = 1492; year <= 1804; year += STEP) {
      const rows = ribbons(file, year), out = leftOut(file, year);
      for (const a of rows) for (const b of rows) {
        if (a === b || a.flow.good !== b.flow.good || a.way !== b.way || a.other === b.other || !meet(a.other, b.other)) continue;
        // Rum is no molasses, though the two share a name in our list.
        if (/rum$/.test(a.flow.overlap) !== /rum$/.test(b.flow.overlap) && a.flow.good === 'molasses_rum') continue;
        beside.push(`${id} ${year}: ${a.flow.overlap} beside ${b.flow.overlap}`);
      }
      for (const flow of file.flows.filter((one) => isGoods(one.good) && away(one, year) <= REACH && reaches(one, year))) {
        const other = flow.from === id ? flow.to : flow.from;
        const isRow = rows.some((row) => row.flow.good === flow.good && row.other === other && row.flow.leg === flow.leg);
        const isNamed = out.some((one) => one.good === flow.good && one.others.includes(other));
        if (!isRow && !isNamed) lost.push(`${id} ${year}: ${flow.id}`);
      }
    }
    expect(beside).toEqual([]);
    expect(lost).toEqual([]);
  }, 120_000);

  it('but names the one that it leaves out, with a way to its page', () => {
    const england = html(Trade, 'england', 1770);
    expect(words(england)).toContain('Sugar from the British West Indies 1,818,229');
    expect(words(england)).not.toMatch(/Sugar from (Barbados|Jamaica|Antigua)/);
    expect(words(england)).toMatch(/Other records may cover some of the same trade, so they are not in this list: sugar of 1770 from Antigua, Barbados, .* and St Vincent/);
    expect(england).toMatch(/<button[^>]*class="tbl-link"[^>]*>Barbados<\/button>/);
    expect(words(html(Trade, 'denmark', 1764))).toContain('Another record may cover some of the same trade, so it is not in this list: sugar of 1770 from the Danish West Indies.');
    expect(words(html(Trade, 'denmark', 1770))).toMatch(/Sugar from the Danish West Indies.*sugar of 1764 from St Croix/);
  });

  it('and says that a figure for all that came in takes in the shipments of the list', () => {
    expect(words(html(Trade, 'france', 1788))).toMatch(/188,350,000 French lb, 1788, counted.*The sugar from Saint-Domingue, in the list above, is part of this figure\./);
    expect(words(html(Trade, 'england', 1788))).toMatch(/2,065,700 cwt, 1788.*The sugar from Jamaica, Grenada and Barbados, in the list above, is part of this figure\./);
  });

  it('and every page that it leads to has the record there, in that very year', () => {
    const astray: string[] = [];
    for (const [id, file] of files) for (const year of YEARS) {
      for (const { good, years, others } of leftOut(file, year)) for (const other of others)
        if (!ribbons(fileOf(other), year).some(({ flow, other: end }) => end === id && flow.good === good && flow.yearFrom === years[0] && flow.yearTo === years[1])) astray.push(`${id} ${year}: ${good} of ${years} at ${other}`);
      for (const place of toldWithin(file, year, ['from', 'to'], (one) => placeOf(one)?.partOf))
        if (ribbons(fileOf(place), year).length === 0 && !shipped(measures(fileOf(place))).some(({ fact }) => away(fact, year) <= REACH)) astray.push(`${id} ${year}: ${place}`);
    }
    expect(astray).toEqual([]);
  }, 60_000);

  it('and the page of a region says that it lacks a record of the whole, and leads on to the places within it', () => {
    const wrong: string[] = [];
    let led = 0;
    for (const id of files.keys()) {
      const within = recordsIn(id);
      if (within.length === 0) continue;
      const whole = fileOf(id).place.name.replace(', islands not named', '').toLowerCase();
      for (let year = 1492; year <= 1804; year += STEP) {
        if (!within.some(({ speaks }) => speaks(year))) continue;
        const text = words(html(Trade, id, year));
        if (text === '') wrong.push(`${id} ${year}: nothing under Trade`);
        // A figure for a wider group is said to be for no single place in it, and then there is a record to lead to.
        const none = [...text.matchAll(/No record (?:of a shipment|found(?: of goods)?)(.*?)(?: found |, (?:within|for) |\.)/g)].filter(([said]) => !/ alone/.test(said));
        for (const [said, of] of none) {
          // The words before `as a whole` are the name of the region, and never one island out of a list of them.
          const name = / for (?:the )?(.+?) (?:as a whole|together)/.exec(of!)?.[1]?.toLowerCase();
          if (name === whole.replace(/^the /, '')) led += 1;
          else if (/No record of a shipment|of goods/.test(said) || name !== undefined) wrong.push(`${id} ${year}: ${said}`);
        }
        for (const [way, moved] of [['out', 'sent out'], ['in', 'brought in']]) if (within.some((one) => one.way === way && one.speaks(year)))
          for (const [said] of text.matchAll(new RegExp(`No record found[^.]* how much was ${moved}`, 'g'))) if (!/ as a whole| together| alone/.test(said)) wrong.push(`${id} ${year}: ${said}`);
        if (/No record of a shipment|No record found[^.]* of goods/.test(text) && !/There (is a record|are records) near \d+ on the pages? of /.test(text)) wrong.push(`${id} ${year}: leads nowhere`);
      }
    }
    expect(wrong).toEqual([]);
    expect(led).toBeGreaterThan(50);
  }, 120_000);

  it('by its own name: a list of islands is no single island, and all of them are not one whole', () => {
    const ceded = words(html(Trade, 'ceded_islands', 1770));
    expect(ceded).toContain('No record of a shipment for Dominica, St Lucia, St Vincent, Grenada and Tobago together found within 12 years of 1770.');
    expect(ceded).toContain('There are records near 1770 on the pages of Dominica, Grenada, St Vincent and Tobago.');
    const danish = words(html(Trade, 'danish_west_indies', 1790));
    expect(danish).toContain('No record of a shipment for the Danish West Indies as a whole found within 12 years of 1790.');
    expect(danish).toContain('There is a record near 1790 on the page of St Croix.');
    expect(words(html(Trade, 'west_indies', 1700))).toContain('for the West Indies as a whole');
    expect(words(html(Trade, 'british_west_indies', 1800))).toContain('on the pages of Barbados; Bermuda and the Bahamas; Dominica, St Lucia, St Vincent, Grenada and Tobago; Jamaica; and Tortola and the Virgin Islands.');
    // Neither of these pages has a record of its own, and each had no Trade section at all.
    expect(words(html(Trade, 'dutch_antilles', 1768))).toContain('No record found for the Dutch Caribbean islands as a whole of goods sent out or brought in. There is a record near 1768 on the page of St Eustatius.');
    expect(words(html(Trade, 'african_origins', 1750))).toContain('No record found for the African homelands as a whole of goods sent out or brought in. There is a record near 1750 on the page of West Africa.');
  });

  it('and its card does not deny the goods that a place within it has for that very year', () => {
    const wrong: string[] = [];
    let led = 0;
    for (const { id, built } of places) {
      // Here what was made there and the ships that called count too, as they do on the card of a single place.
      const within = built ? [...recordsIn(id), ...[...files].filter(([one]) => regionsOf(one).includes(id)).flatMap(([one, file]) => measures(file)
        .flatMap(({ charts, others }) => [...charts.flatMap(({ facts }) => facts), ...others.map(({ fact }) => fact)]).map((record) => ({ id: one, record })))] : [];
      for (const year of within.length > 0 ? YEARS : []) {
        const own = within.filter(({ record }) => away(record, year) === 0).map((one) => one.id);
        if (own.length === 0) continue;
        const text = words(card(id, year));
        if (!text.includes('Main goods and trades: no record found')) continue;
        const [, links] = /There (?:is a record|are records) for that year on the pages? of (.*?)\. /.exec(text) ?? [];
        // A group stands for the islands in it.
        if (links && own.every((one) => [one, ...regionsOf(one)].some((name) => links.includes(nameOf(name))))) led += 1;
        else wrong.push(`${id} ${year}: ${text.slice(text.indexOf('Main goods'))}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(led).toBeGreaterThan(40);
    expect(words(card('dutch_antilles', 1768))).toContain('Main goods and trades: no record found for the Dutch Caribbean islands as a whole in 1768. There are records for that year on the pages of Curaçao and St Eustatius.');
    expect(words(card('dutch_antilles', 1630))).toContain('Main goods and trades: no record found for 1630.');
  }, 60_000);

  it('and no stop after a link is free to begin a line', () => {
    for (const id of files.keys()) for (const year of [1650, 1700, 1770, 1788])
      expect(html(Trade, id, year).replace(/<span class="pg-keep">.*?<\/span>/g, ''), `${id} ${year}`).not.toMatch(/<button[^>]*class="tbl-link"[^>]*>[^<]*<\/button>[,.;]/);
  });

  it('and the words of a record hold at both of its ends', () => {
    // On the page of the African homelands slavery did not end "here" in 1794. In the phrases below the word is for the record, or for the place that the row names.
    const ofTheRecord = /counted here|A hogshead here|no year here|not from this island by name/g;
    const said = [...files.values()].flatMap(({ flows }) => flows.flatMap((flow) => [flow, ...(flow.also ?? [])])).flatMap(({ id, warn, cite }) => [warn, cite.text].map((text) => `${id}: ${text ?? ''}`));
    expect([...new Set(said)].filter((text) => /\bhere\b|\bthis (island|colony|port|place)\b/.test(text.replace(ofTheRecord, '')))).toEqual([]);
  });

  it('and the foreign colonies that no record names have a page, but no mark in the open sea', () => {
    // A name for several places stands on the map only with the people that a record counts there together, and none does.
    expect(files.has('foreign_caribbean')).toBe(true);
    expect(GROUPS.has('foreign_caribbean')).toBe(true);
    expect(data.facts.filter(({ place }) => place === 'foreign_caribbean')).toEqual([]);
  });
});

describe('A long list of people brought or sent', () => {
  const rowsIn = (markup: string) => (markup.match(/<tr data-item=/g) ?? []).length;
  it.each([1500, 1600, 1700, 1788, 1800])('opens at the records nearest to %i, with every other one folded up below them', (year) => {
    const { moved } = peopleOf(fileOf('african_origins')), away = (item: PageFact | PageFlow) => { const [from, to] = yearsOf(item); return Math.max(from - year, year - to, 0); };
    const least = Math.min(...moved.map(away)), near = moved.filter((item) => away(item) === least).length;
    const [open, folded] = html(People, 'african_origins', year).split('People brought from, or sent to, other places</h4>')[1]!.split('<details>');
    expect(rowsIn(open!)).toBe(near);
    expect(rowsIn(folded!)).toBe(moved.length - near);
    const widths = [...open!.matchAll(/<tr data-item="([^"]+)"/g)].map(([, id]) => { const [from, to] = yearsOf(moved.find((item) => item.id === id)!); return to - from; });
    expect(widths).toEqual([...widths].sort((a, b) => a - b));
    expect(moved.length).toBeGreaterThan(80);
    expect(words(folded!)).toContain(`At other times (${moved.length - near})`);
    expect(words(open!).includes(`No record found for ${year}.`)).toBe(least > 0);
  });
});
