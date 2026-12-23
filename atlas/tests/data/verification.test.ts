// What a reader is told about how a number was read. The rules are in curation/RULES.md, under "Who read it".
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compile } from '../../pipeline/compile.ts';
import { load } from '../../pipeline/load.ts';
import type { FullCite, MapFact, MapFlow, PageFact, PageFlow } from '../../src/model/data.ts';

const inputs = load(join(import.meta.dirname, '../../..'));
const out = compile(inputs);

type Shown = MapFact | MapFlow | PageFact | PageFlow;
const isFigure = (value: object): value is Shown => 'kind' in value && 'cite' in value && ('metric' in value || 'good' in value);

/** Every object of the files that the atlas loads, at any depth. */
function* objects(value: unknown): Generator<object> {
  if (typeof value !== 'object' || value === null) return;
  if (!Array.isArray(value)) yield value;
  for (const inner of Object.values(value)) yield* objects(inner);
}
const everything = [...objects([out.factsMap, out.flows, out.events, out.holdings, [...out.pages.values()], [...out.trades.values()]])];
const figures = everything.filter(isFigure);
const cites = everything.filter((value): value is FullCite => 'verification' in value && 'text' in value && 'item' in value);
/** What each page and each trade says under "Where the sources disagree" and "What we don't know". */
const lists = [...out.pages.values(), ...out.trades.values()].map((page) => ({ said: [...page.disputes, ...page.gaps] }));

/** A number that is no year, no day of a month and no name of a century or a war. */
const FIGURE = /\d|\b(?:three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|dozens?)\b/i;
const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December';
const withoutDates = (text: string): string => text
  .replaceAll(new RegExp(`\\b\\d{1,2}(?:-\\d{1,2})? (?:${MONTH})\\b`, 'g'), '')
  .replaceAll(new RegExp(`\\b(?:${MONTH}) \\d{1,2}\\b(?!,\\d)`, 'g'), '')
  .replaceAll(/\bSeven Years[’'] War\b/g, '')
  .replaceAll(/\b1[4-9]\d\d(?:[-–]\d{1,4})?s?\b/g, '')
  .replaceAll(/\b1[4-9]th\b/g, '');

/** Plain words for "nobody read this in its source". */
const SAYS_SO = [
  /\bonly (?:in|from|through|to us from|as|as quoted in)\b[^.]*\b(?:search|summary|summaries|abstract|extract|encyclopedia|essay|blog|later paper|quoted|later writer)/i,
  /\bonly\b[^.]*\bsummary\b/i,
  /\b(?:have|has) not (?:read|seen|opened)\b/i,
  /\bin no book that we could open\b/i,
  /\bsearch (?:result|summary|summaries|extract)/i,
];
const saysSo = ({ warn = '', cite: { text } }: Shown): boolean => SAYS_SO.some((words) => words.test(warn) || words.test(text));

/** Plain words for "read elsewhere in a source", or for a sum of our own. A writer is named here only if we have opened the book. */
const SAYS_WHERE = [
  /\bthe same (?:author|book|chapter|journal|passage|treaty|volume)\b/i,
  /\bpp?\. \d|\bvol\. \d/,
  /\bin the book\b|\bthe page before\b|\bthe scan\b|\bthe table\b|\bprice printed as\b/i,
  /\bCalendar of State Papers\b/,
  /\b(?:Borde|Du Tertre|Jameson|Moreau de Saint-Méry|Netscher|Oldendorp|Raynal)\b/,
  /\bour sum\b|\bfigures that we chart\b/,
];
const FROM_MEMORY = /\b(?:general knowledge|from memory|we remember|recalled)\b/i;
const sentences = (text: string): string[] => text.split(/(?<=[.?!]) (?=[A-Z“"'£])/);
/** Sentences with a number that rest on nothing but memory. */
const unsourced = (text: string): string[] => sentences(text).filter((said) => FIGURE.test(withoutDates(said)) && !SAYS_WHERE.some((words) => words.test(said)));

describe('what nobody read', () => {
  it('never gives the reader a figure from memory', () => {
    expect(figures.length).toBeGreaterThan(1000);
    expect(figures.filter(({ cite }) => cite.verification === 'recalled').map(({ id }) => id)).toEqual([]);
    const recalled = cites.filter(({ verification }) => verification === 'recalled');
    expect(recalled.length).toBeGreaterThan(0);
    expect([...new Set(recalled.filter(({ text }) => FIGURE.test(withoutDates(text))).map(({ item, text }) => `${item}: ${text}`))]).toEqual([]);
    // An item that was read may have a part that was not. A number there says where we read it, or it goes.
    const parts = cites.flatMap(({ item, recalledPart }) => (recalledPart ? unsourced(recalledPart).map((said) => `${item}: ${said}`) : []));
    expect(cites.some(({ recalledPart }) => recalledPart)).toBe(true);
    expect([...new Set(parts)]).toEqual([]);
  });

  it('holds what is said of disputes and gaps to the same two rules', () => {
    expect(lists.some(({ said }) => said.some((text) => FROM_MEMORY.test(text)))).toBe(true);
    const remembered = lists.flatMap(({ said }) => said.flatMap(sentences)).filter((text) => FROM_MEMORY.test(text) && FIGURE.test(withoutDates(text)));
    expect([...new Set(remembered)]).toEqual([]);
    // A figure that was seen only in a search result says so there too, on whatever page it stands, unless another record of the same number
    // was read. Round numbers are left alone: they turn up by chance.
    const numbersOf = ({ value, low, high }: Shown): number[] => [value, low, high].filter((number): number is number => typeof number === 'number' && number > 99 && number % 100 !== 0);
    const read = new Set(figures.filter(({ unread }) => !unread).flatMap(numbersOf));
    const seen = new Map(figures.filter(({ unread }) => unread).flatMap((figure) => numbersOf(figure).filter((number) => !read.has(number)).map((number) => [number, figure.id] as const)));
    const repeats = [...new Set(lists.flatMap(({ said }) => said))].flatMap((text) => [...seen].flatMap(([number, id]) =>
      new RegExp(`(?<![\\d,.])${number.toLocaleString('en-US')}(?![\\d,]*\\d)`).test(text) ? [{ id, text }] : []));
    expect(repeats.length).toBeGreaterThan(0);
    expect([...new Set(repeats.filter(({ text }) => !SAYS_SO.some((words) => words.test(text))).map(({ id, text }) => `${id}: ${text}`))]).toEqual([]);
  });

  it('knows a number from memory from one that was read', () => {
    for (const memory of ['The number of dead, about 300.', 'Modern accounts give about 67 ships.', 'Du Tertre was there. Over 3,000 people were carried off.']) expect(unsourced(memory)).toHaveLength(1);
    for (const read of ['Jameson puts the garrison at fifty or sixty men.', 'The burning was in 1631.', 'By 18 February 88 people had died (Calendar of State Papers, 1737).']) expect(unsourced(read)).toEqual([]);
  });

  it('knows a figure from a date', () => {
    for (const date of ['On 17 March 1768 they rose.', 'Parliament ended the trade in 1807-08.', 'In the 1690s.', 'It began on 2-3 March 1795.', 'This was the Seven Years’ War.']) expect(FIGURE.test(withoutDates(date))).toBe(false);
    for (const count of ['Nine were executed.', 'Another 3.9 million people', 'some 200 to 300 thousand', 'by 1510 only 33,523 were left']) expect(FIGURE.test(withoutDates(count))).toBe(true);
  });

  it('marks every figure that was seen only in a search result, and no other', () => {
    const wrong = figures.filter(({ unread, cite }) => (unread === true) !== (cite.verification === 'search_snippet'));
    expect([...new Set(wrong.map(({ id }) => id))]).toEqual([]);
    expect(out.factsMap.some(({ unread }) => unread)).toBe(true);
    expect(figures.some((figure) => 'good' in figure) && figures.some((figure) => 'metric' in figure)).toBe(true);
  });

  it('shows three figures that were once kept out only because each has now been read, and says that nobody knows who counted', () => {
    const sources = new Map([...out.pages.values()].flatMap(({ sources: listed }) => listed.map(({ id, citation }) => [id, citation] as const)));
    for (const [id, from] of [['saint_domingue/obs/008', /Popkin/], ['saint_domingue/obs/009', /Popkin/], ['danish_west_indies/obs/060', /as given in an article/]] as const) {
      const shown = figures.filter((figure) => figure.id === id);
      expect(shown.length, id).toBeGreaterThan(0);
      for (const { unread, warn, cite } of shown) {
        expect([id, unread, cite.verification]).toEqual([id, undefined, 'read_in_source']);
        expect(warn, id).toMatch(/does not say who counted|do not (say who counted|name its source)/);
        expect(cite.sourceIds.map((source) => sources.get(source)).join(), id).toMatch(from);
      }
    }
  });

  it('never draws the free people of colour of a colony as if nobody else lived there', () => {
    const colonies = new Set(out.places.filter(({ kind }) => kind === 'colony').map(({ id }) => id));
    const people = out.factsMap.filter(({ metric, basis, place }) => metric === 'population' && basis === 'people' && colonies.has(place));
    const isFew = ({ group, scope }: MapFact): boolean => ['african_free', 'mixed'].includes(group) && scope === 'whole';
    const alone = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i).flatMap((year) => {
      const there = people.filter(({ drawn }) => drawn.some(([from, to]) => from <= year && year <= to));
      return there.filter((fact) => isFew(fact) && there.every((other) => other.place !== fact.place || isFew(other))).map(({ id, year: own }) => `${year} ${id}${own === year ? ', its own year' : ''}`);
    });
    expect(people.some(isFew)).toBe(true);
    expect(alone).toEqual([]);
  });

  it('says so beside each of them, in its caution or in its text', () => {
    expect([...new Set(figures.filter((figure) => figure.unread && !saysSo(figure)).map(({ id, warn, cite }) => `${id}: ${warn} | ${cite.text}`))]).toEqual([]);
  });
});
