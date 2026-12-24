// Every figure of every place file stands on the page of its place in its own year, with its number and its source. A figure that no section
// tells fails here by its id. FIGURES_OUT=<file> writes down where each of them stands.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import type { PageFact, PlaceFile } from '../../src/model/data.ts';
import * as people from '../../src/map/layers/people.ts';
import { livedOf } from '../../src/map/table/words.ts';
import { reaches } from '../../src/model/rules.ts';
import type { StoryFile } from '../../src/pages/types.ts';

// The mark of a source does not say on the page which records it opens. Here it does.
vi.mock('../../src/pages/cite.tsx', async (original) => ({ ...await original<object>(), Cited: ({ items, children }: { items: string[]; children: unknown }) => <span data-cites={items.join(' ')}>{children as string}</span> }));
const { PlaceView } = await import('../../src/pages/PlacePage.tsx');
const { forYear, isOfToday, PARTS, toldAs } = await import('../../src/pages/sections/other-figures.ts');

vi.setConfig({ testTimeout: 600_000 });
const read = (name: string) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'));
const all = (folder: string) => readdirSync(new URL(`../../public/data/${folder}/`, import.meta.url)).map((name) => read(`${folder}/${name}`));
const data: AtlasData = { places: read('places.json'), facts: read('facts-map.json'), flows: read('flows.json'), holdings: read('holdings.json'), events: read('events.json'), coverage: read('coverage.json'), areas: read('areas/caribbean.geojson') };
const files: PlaceFile[] = all('place');
const stories = new Map<string, StoryFile>(all('story').map((story: StoryFile) => [story.id, story]));

/** Figures that no page shows, each with its reason. */
const LEFT_OUT: Record<string, string> = {};

/** A year of the atlas in which the figure is of the year itself. */
const yearOf = ({ year, years }: PageFact) => Math.min(1804, Math.max(1492, years ? Math.min(years[1], Math.max(years[0], year)) : year));
const print = (file: PlaceFile, year: number) => renderToStaticMarkup(<PlaceView file={file} story={stories.get(file.place.id) ?? null} data={data} year={year} openPlace={() => {}} />);

interface Spot { ids: string[]; words: string; section: string; folded: boolean }
/** The places on a page that cite a record, each with the words of the row or sentence that it stands in. */
function spots(html: string): Spot[] {
  const open: { tag: string; ids: string[]; from: number; section?: string; folded: boolean }[] = [], found: (Omit<Spot, 'words'> & { from: number; to: number })[] = [];
  for (const { 0: text, 1: end, 2: tag, 3: rest, index } of html.matchAll(/<(\/?)([a-z0-9]+)((?:"[^"]*"|[^">])*)>/gi)) {
    if (end) {
      const one = open.pop()!;
      if (one.tag !== tag) throw new Error(`<${one.tag}> is closed by ${text}`);
      // The number stands in the row, line or sentence that the source belongs to.
      if (['tr', 'li', 'p'].includes(one.tag) && one.ids.length > 0) found.push({ ids: one.ids, from: one.from, to: index, section: open.findLast(({ section }) => section)?.section ?? 'head', folded: [...open, one].some(({ folded }) => folded) });
      else open.at(-1)?.ids.push(...one.ids);
      continue;
    }
    if (rest!.endsWith('/') || /^(area|br|col|hr|img|input|link|source|wbr)$/.test(tag!)) continue;
    open.push({
      tag: tag!, from: index + text.length, section: / id="pg-([a-z-]+)" class="pg-part"/.exec(rest!)?.[1], ids: / data-(?:cites|item)="([^"]*)"/.exec(rest!)?.[1]?.split(' ') ?? [],
      // The first child of a closed fold is its title, which holds no figure.
      folded: (tag === 'details' && !/ open=/.test(rest!)) || / hidden=/.test(rest!),
    });
  }
  return found.map(({ from, to, ...spot }) => ({ ...spot, words: html.slice(from, to).replace(/<[^>]+>/g, ' ').replaceAll('&nbsp;', ' ').replaceAll('\u00a0', ' ').replaceAll('&#x27;', "'").replace(/\s+/g, ' ') }));
}
const numbers = ({ value, low, high }: PageFact) => [value, low, high].filter((n): n is number => typeof n === 'number').map((n) => n.toLocaleString('en-GB', { maximumFractionDigits: 2 }));
const holds = (words: string, n: string) => new RegExp(`(?<![\\d.,])${n.replaceAll('.', '\\.')}(?![\\d]|[.,]\\d)`).test(words);

describe('every figure of every place file', () => {
  const rows = files.flatMap((file) => {
    const byYear = new Map<number, PageFact[]>();
    for (const fact of file.facts.flatMap((one) => [one, ...(one.also ?? []).map((other) => ({ ...one, also: undefined, ...other }) as PageFact)])) byYear.set(yearOf(fact), [...(byYear.get(yearOf(fact)) ?? []), fact]);
    return [...byYear].flatMap(([year, facts]) => {
      const page = spots(print(file, year));
      return facts.map((fact) => {
        const where = page.filter(({ ids, section }) => ids.includes(fact.id) && section !== 'sources');
        const said = where.filter(({ words }) => numbers(fact).every((n) => holds(words, n)));
        return { place: file.place.id, id: fact.id, metric: fact.metric, year, numbers: numbers(fact), cited: where.length, shown: said.map(({ section }) => section), open: said.filter(({ folded }) => !folded).length, fact, file };
      });
    });
  });
  if (process.env.FIGURES_OUT) writeFileSync(process.env.FIGURES_OUT, JSON.stringify(rows.map(({ fact: _, file: __, ...row }) => row)));

  it('stands on its page in its own year, with its number and its source', () => {
    expect(rows.length).toBeGreaterThan(1480);
    expect(rows.filter(({ id, shown }) => shown.length === 0 && !(id in LEFT_OUT)).map(({ place, id, metric, year }) => `${place} ${year}: ${id} (${metric})`)).toEqual([]);
    expect(Object.keys(LEFT_OUT).filter((id) => !rows.some((row) => row.id === id && row.shown.length === 0)), 'left out and shown all the same').toEqual([]);
  });

  it('is told as a limit wherever the source gives a limit: on the map, on the short card, on the page and on its chart', () => {
    const limits = rows.filter(({ fact }) => fact.limit);
    expect(limits.length).toBeGreaterThan(14);
    for (const { place, id, year, fact, file } of limits) {
      const words = [fact.value ?? fact.low!, ...(fact.value === null ? [fact.high!] : [])].map((n) => n.toLocaleString('en-GB')).join(' to ');
      const said = spots(print(file, year)).filter(({ ids, section }) => ids.includes(id) && section !== 'sources').filter(({ words: text }) => holds(text, words));
      expect(said.length, id).toBeGreaterThan(0);
      expect(said.filter(({ words: text }) => !text.includes(`at most ${words}`) && !text.includes(`no more than ${words}`)).map(({ section, words: text }) => `${id} ${section}: ${text}`)).toEqual([]);
      const mark = people.view(data, year).find((one) => one.place === place), onMap = [...(mark?.parts ?? []), ...(mark?.total ? [mark.total] : [])].some(({ item }) => item === id);
      if (onMap) expect(livedOf(mark), id).toContain(`at most ${words} `);
      // No line of the chart runs to or from it.
      expect(file.lines.filter(({ from, to }) => [from, to].includes(id)), id).toEqual([]);
    }
    // The two that the map once told as plain estimates.
    const lived = (place: string, year: number) => livedOf(people.view(data, year).find((one) => one.place === place));
    expect(lived('santo_domingo', 1802)).toBe('at most 95,000 people. Estimated for 1802.');
    expect(lived('cuba', 1763)).toContain('at most 32,000 enslaved people');
  });

  const listed = rows.flatMap(({ fact, file, ...row }) => { const told = toldAs(fact); return told ? [{ ...row, fact, file, told }] : []; });

  it('is not hidden in a fold in its own year, where it stands in one of the dated lists', () => {
    expect(listed.length).toBeGreaterThan(150);
    expect(listed.filter(({ open }) => open === 0).map(({ place, id }) => `${place} ${id}`)).toEqual([]);
  });

  it('is told in words that a reader knows, with its own year', () => {
    for (const { id, fact, told } of listed) {
      expect([told.label, told.scope, told.amount].join(' '), id).not.toMatch(/_|\bn\/a\b|\bper (person|mills)\b|in the period|index from|\bundefined\b/);
      expect(told.amount, id).toMatch(/\d/);
      expect(told.years, id).toBe(fact.years && fact.years[0] !== fact.years[1] ? `${fact.years[0]} to ${fact.years[1]}` : String(fact.year));
    }
    // A price of a person, and what was made from the sale of people, stand under the heading that says so, and never among the goods.
    expect(listed.filter(({ fact, told }) => (fact.metric === 'captive_price') !== (told.part === 'prices') && !/^(flow_sugar\/obs\/08[01]|flow_slave_trade\/obs\/08[23]|suriname\/obs\/047)$/.test(fact.id)).map(({ id }) => id)).toEqual([]);
    // A study of our own time is no figure of a year of the atlas.
    expect(listed.filter(({ fact }) => isOfToday(fact)).map(({ id }) => id)).toEqual(['taino_kalinago/obs/027']);
  });

  it('speaks for the years around it by the rule of the atlas: the nearest within twelve years, never across a break', () => {
    const breaks: { places: string[]; year: number; groups?: string[]; items?: string[] }[] = JSON.parse(readFileSync(new URL('../../../curation/breaks.json', import.meta.url), 'utf8'));
    for (const file of files) for (const part of Object.keys(PARTS) as (keyof typeof PARTS)[]) {
      const own = listed.filter((row) => row.file === file && row.told.part === part);
      if (own.length === 0) continue;
      for (let year = 1492; year <= 1804; year++) {
        const { now, then, today } = forYear(file, part, year);
        // Every figure stands once, open or under its own year.
        expect([...now, ...then, ...today].map(({ fact }) => fact.id).sort(), `${file.place.id} ${part} ${year}`).toEqual(own.map(({ id }) => id).sort());
        for (const { fact } of now) {
          const [from, to] = fact.years ?? [fact.year, fact.year];
          expect(Math.max(from - year, year - to), `${fact.id} in ${year}`).toBeLessThanOrEqual(12);
          expect(reaches(fact, year), `${fact.id} in ${year}`).toBe(true);
          expect(breaks.filter(({ places, year: at, groups, items }) => (items ? items.includes(fact.id) : places.includes(file.place.id) && (!groups || groups.includes(fact.group))) && ((to < at && year >= at) || (from >= at && year < at) || (from < at && at <= to && year < from))), `${fact.id} in ${year} crosses a break`).toEqual([]);
        }
      }
    }
  });
});
