import { readdirSync, readFileSync } from 'node:fs';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type { FullCite, PlaceFile, PlaceRow } from '../../src/model/data.ts';
import { spanOf } from '../../src/model/periods.ts';
import { Day } from '../../src/pages/sections/Day.tsx';
import { Disputes } from '../../src/pages/sections/Disputes.tsx';
import { Timeline } from '../../src/pages/sections/Timeline.tsx';
import { Unknown } from '../../src/pages/sections/Unknown.tsx';
import { Voices } from '../../src/pages/sections/Voices.tsx';
import type { SectionProps, StoryFile } from '../../src/pages/types.ts';

const data = new URL('../../public/data/', import.meta.url);
const read = <T,>(path: string) => JSON.parse(readFileSync(new URL(path, data), 'utf8')) as T;
const places = new Map(read<PlaceRow[]>('places.json').map((place) => [place.id, place]));
const fileOf = (id: string) => read<PlaceFile>(`place/${id}.json`);
const everyFile = readdirSync(new URL('place/', data)).map((name) => fileOf(name.replace('.json', '')));
const five = ['barbados', 'saint_domingue', 'kalinago', 'nevis', 'cuba'].map(fileOf);
const stories = readdirSync(new URL('story/', data)).map((name) => read<StoryFile>(`story/${name}`));
const sections = { Day, Voices, Timeline, Unknown, Disputes };

const html = (Section: ComponentType<SectionProps>, file: PlaceFile, year = 1788, story: StoryFile | null = null) => renderToStaticMarkup(
  <Section file={file} story={story} year={year} nameOf={(id) => places.get(id)?.name ?? id} placeOf={(id) => places.get(id)} openPlace={() => {}}
    held={{ own: [], on: file.place, within: [] }} />);
/** What a reader sees: the marks of HTML gone, its written signs read. */
const textOf = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>')
  .replaceAll('&amp;', '&').replace(/\s+/g, ' ');
const flat = (words: string) => words.replace(/\s+/g, ' ').trim();
const sourceMarks = (markup: string) => markup.split('class="cite"').length - 1;

const barbados = fileOf('barbados');
const empty: PlaceFile = { ...barbados, life: [], quotes: [], events: [], gaps: [], disputes: [] };
const cite = (item: string, more: Partial<FullCite> = {}): FullCite => ({ item, text: `Text of ${item.length}.`, sourceIds: ['barbados/x'], verification: 'read_in_source', ...more });
const line = (text: string, ...cites: string[]) => ({ text, cites });
const story: StoryFile = {
  id: 'barbados', lede: [], actors: [], ties: [],
  periods: [
    { from: 1627, to: 1650, title: 'First chapter', lines: [line('First line.', 'a/obs/001')] },
    { from: 1651, to: 1750, title: 'Second chapter', lines: [line('Second line.', 'a/obs/001')] },
  ],
  day: [
    { aspect: 'work', from: 1640, to: 1660, lines: [line('Early work.', 'a/obs/001')] },
    { aspect: 'work', from: 1780, to: 1790, lines: [line('Late work.', 'a/obs/001'), line('More late work.', 'a/obs/002')] },
    { aspect: 'leisure', lines: [line('Rest <b>day</b>.', 'a/obs/002')] },
  ],
  voices: [{ item: 'barbados/quo/007', mediation: 'Told to a minister.' }, { item: 'a/quo/009', mediation: 'Through two hands.' }, { item: 'a/quo/404', mediation: 'Lost.' }],
  unknown: [line('An unknown.', 'a/obs/001')],
  cites: { 'a/obs/001': cite('a/obs/001'), 'a/obs/002': cite('a/obs/002', { verification: 'recalled' }), 'a/quo/009': cite('a/quo/009', { text: 'Words from elsewhere', note: 'Doubted by some.' }) },
  sources: [{ id: 'barbados/x', citation: 'A Book (London, 1700)' }],
};

describe('all five sections', () => {
  test.each([...five, ...everyFile].map((file) => [file.place.id, file] as const))('%s: no slips of the machine in the text', (_, file) => {
    for (const Section of Object.values(sections)) {
      for (const year of [1492, 1650, 1788, 1804]) {
        expect(textOf(html(Section, file, year))).not.toMatch(/\bNaN\b|\bundefined\b|\bnull\b|\[object|Infinity|\b[a-z_]+\/[a-z]+\/\d{3}\b|\b[a-z]+_[a-z_]+\b/);
      }
    }
  });

  test.each(stories.map((story) => [story.id, story] as const))('%s: no slips of the machine in the text of its story', (id, story) => {
    for (const Section of Object.values(sections)) for (const year of [1492, 1650, 1788, 1804]) {
      expect(textOf(html(Section, fileOf(id), year, story))).not.toMatch(/\bNaN\b|\bundefined\b|\bnull\b|\[object|Infinity|\b[a-z_]+\/[a-z]+\/\d{3}\b|\b[a-z]+_[a-z_]+\b/);
    }
  });

  test('nothing to show is null, not an empty heading', () => {
    for (const Section of Object.values(sections)) expect(html(Section, empty)).toBe('');
    expect(html(Day, fileOf('nevis'))).toBe('');
  });

  test('the text of a source is shown as it stands, never as HTML', () => {
    const odd = '<b>bold</b> & <img src=x>';
    const file: PlaceFile = {
      ...barbados, gaps: [odd], disputes: [odd],
      life: [{ ...barbados.life[0]!, warn: odd, period: odd, cite: { ...barbados.life[0]!.cite, text: odd } }],
      events: [{ ...barbados.events[0]!, title: odd, cite: { ...barbados.events[0]!.cite, text: odd } }],
      quotes: [{ ...barbados.quotes[0]!, text: odd, translation: odd, author: odd, work: odd, context: odd }],
    };
    for (const Section of Object.values(sections)) {
      expect(html(Section, file)).not.toMatch(/<b>bold|<img/);
      expect(textOf(html(Section, file))).toContain(odd);
    }
  });
});

describe('a day here', () => {
  const shownIn = (markup: string) => [...markup.matchAll(/<dt>(.*?)<\/dt>/g)].map(([, aspect]) => aspect!.replaceAll('&#x27;', "'"));

  test('each part of life shows one record at first, with its period and source, and the button counts them all', () => {
    for (const file of five.filter(({ life }) => life.length > 0)) for (const year of [1650, 1788]) {
      const page = html(Day, file, year);
      const shown = shownIn(page);
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.length).toBeLessThanOrEqual(6);
      expect(new Set(shown).size).toBe(shown.length);
      expect(sourceMarks(page)).toBe(shown.length);
      expect(page).toContain(`Show all ${file.life.length} records of daily life`);
      for (const record of file.life) if (textOf(page).includes(flat(record.cite.text))) expect(textOf(page)).toContain(record.period);
    }
  });

  test.each(stories.map((story) => [story.id, story] as const))('%s: what fits the year stands first, and nothing else is open', (id, story) => {
    for (const year of [1492, 1500, 1650, 1700, 1788, 1804]) {
      const markup = html(Day, fileOf(id), year, story);
      const covers = ({ from, to }: StoryFile['day'][number]) => from! <= year && year <= to!;
      const ofYear = [...new Set(story.day.filter(covers).map(({ aspect }) => aspect.charAt(0).toUpperCase() + aspect.slice(1)))];
      const shown = shownIn(markup).map((aspect) => aspect.toLowerCase());
      if (ofYear.length > 0) {
        expect(shown).toHaveLength(Math.min(6, ofYear.length));
        expect(markup).not.toContain('data-away');
        expect(textOf(markup)).not.toContain('No record found');
      } else {
        expect(shown).toHaveLength(4);
        expect(textOf(markup)).toContain(`No record found for ${year}.`);
      }
      expect(textOf(markup)).toContain(`Show all ${story.day.length} records of daily life`);
    }
  });

  test('Barbados in 1788 opens with the life of 1788, in the order of its story', () => {
    const story = stories.find(({ id }) => id === 'barbados')!;
    expect(shownIn(html(Day, barbados, 1788, story))).toEqual(['Food', 'Worship', 'Children', 'Houses', 'Buying and selling', 'Clothes']);
    expect(shownIn(html(Day, barbados, 1627, story))).toEqual(['Native women and men']);
  });

  test('a year with no record says so, and the records of other years are fainter', () => {
    expect(textOf(html(Day, fileOf('kalinago'), 1788))).toContain('No record found for 1788.');
    const early = html(Day, barbados, 1650);
    expect(textOf(early)).not.toContain('No record found');
    expect(textOf(early)).toContain('Indentured servants were worked hard');
    expect(html(Day, { ...barbados, life: barbados.life.slice(0, 1) }, 1650)).not.toContain('data-away');
    expect(html(Day, { ...barbados, life: barbados.life.slice(0, 1) }, 1788)).toContain('data-away');
  });

  test('a story takes the place of the compiled facts', () => {
    const now = textOf(html(Day, barbados, 1788, story));
    expect(now).toContain('Work 1780 to 1790 Late work.');
    expect(now).toContain('Show all 3 records of daily life');
    // In a year that has no record, the nearest come first and the undated last.
    const page = textOf(html(Day, barbados, 1700, story));
    expect(page).toContain('Work 1640 to 1660 Early work.');
    expect(page.indexOf('Late work')).toBeLessThan(page.indexOf('Leisure'));
    expect(page).toContain('Rest <b>day</b>.');
    // Its only source was never read.
    expect(page).toMatch(/Rest <b>day<\/b>\. source From general knowledge, not checked in a source\./);
    for (const text of [now, page]) expect(text).not.toContain(flat(barbados.life[0]!.cite.text));
  });

  test('a record that nobody read in its source says so beside it', () => {
    const file = everyFile.find(({ life }) => life.some((record) => record.cite.verification === 'recalled'))!;
    const record = file.life.find((each) => each.cite.verification === 'recalled')!;
    expect(textOf(html(Day, { ...file, life: [record] }))).toContain('From general knowledge, not checked in a source.');
  });

  test.each([
    ['1640s-1650s', [1640, 1659]], ['c. 1650', [1645, 1655]], ['Antigua, 1787', [1787, 1787]], ['1687-89', [1687, 1689]], ['1788-1792', [1788, 1792]],
    ['from 1661', [1661, Infinity]], ['1612 onward', [1612, Infinity]], ['17th-18th centuries', [1600, 1799]], ['late 1700s', [1700, 1799]],
    ['Taíno houses, seen by Oviedo after 1514', [1514, 1514]], ['before and after European trade', null],
  ])('the period "%s"', (period, span) => expect(spanOf(period)).toEqual(span));

  test('every printed period that names a year is understood', () => {
    for (const { life } of everyFile) for (const { period } of life) {
      const span = spanOf(period);
      expect(span === null).toBe(!/\d/.test(period));
      if (span) expect(span[0]).toBeLessThanOrEqual(span[1]);
    }
  });
});

describe('voices', () => {
  test('every voice in the atlas has beside it who spoke, where it is printed, and how it reached us', () => {
    for (const file of everyFile) for (const quote of file.quotes) {
      const markup = html(Voices, { ...file, quotes: [quote] });
      const page = textOf(markup);
      for (const words of [quote.text, quote.translation ?? '', quote.author, `${quote.year} ${quote.work}`, quote.context, quote.cite.note ?? '', quote.cite.recalledPart ?? '']) expect(page).toContain(flat(words));
      expect(sourceMarks(markup)).toBe(1);
      expect(markup).not.toContain('<details');
      if (quote.translation) {
        expect(page).toContain('In the original:');
        expect(page.indexOf(flat(quote.translation))).toBeLessThan(page.lastIndexOf(flat(quote.text)));
      }
    }
  });

  test('without a story, the voices closest to the year stand first', () => {
    const page = textOf(html(Voices, barbados, 1650));
    expect(page).toContain('Henry Powell');
    expect(page).not.toContain('Morgan Godwyn');
    expect(page).toContain('Show all 7 voices');
  });

  test.each(stories.map((story) => [story.id, story] as const))('%s: every voice of the story has its speaker, its year and, where it is not English, its English', (id, story) => {
    const file = fileOf(id);
    const quotes = [...file.quotes, ...(story.quotes ?? [])];
    for (const voice of story.voices) {
      const quote = quotes.find(({ cite }) => cite.item === voice.item)!;
      const markup = html(Voices, file, 1788, { ...story, voices: [voice] });
      const page = textOf(markup);
      expect(markup).toContain('<figcaption><strong>');
      for (const words of [quote.author, `${quote.year} ${quote.work}`, voice.mediation, quote.context]) expect(page).toContain(flat(words));
      expect(page).toContain(`“${flat(quote.translation ?? quote.text)}”`);
      expect(page.includes('In the original:')).toBe(quote.translation !== undefined);
      // A voice left in French, Creole or Spanish would show here.
      if (quote.translation === undefined) expect(quote.text).not.toMatch(/\b(les|des|que|nous|vous|los|las|pou|yo)\b/i);
    }
  });

  test('a story chooses the voices, and one that is found nowhere is left out', () => {
    const page = textOf(html(Voices, barbados, 1788, story));
    expect(page).toContain('Told to a minister.');
    expect(page).toContain(barbados.quotes.find(({ id }) => id === 'barbados/quo/007')!.context);
    expect(page).toMatch(/“Words from elsewhere” source A Book \(London, 1700\) Through two hands\. Doubted by some\./);
    expect(page).not.toContain('Lost.');
  });
});

describe('the timeline', () => {
  const yearsIn = (markup: string) => [...markup.matchAll(/<b>(\d{4})<\/b>/g)].map(([, year]) => Number(year));

  test('events and the chosen year stand in order of time, and every event has its source', () => {
    for (const file of everyFile.filter(({ events }) => events.length > 0)) for (const year of [1492, 1650, 1788, 1804]) {
      const markup = html(Timeline, file, year);
      const years = yearsIn(markup);
      expect(years).toEqual([...years].sort((a, b) => a - b));
      expect(markup.split('class="pg-thisyear"').length - 1).toBe(1);
      expect(sourceMarks(markup)).toBe(years.length - 1);
      const inYear = file.events.some((event) => event.year === year);
      expect(textOf(markup).includes('no event found')).toBe(!inYear);
      expect(markup.includes('aria-current="date"')).toBe(inYear);
    }
  });

  test('a long list says how much it leaves out, and nothing is lost', () => {
    const file = fileOf('saint_domingue');
    const page = textOf(html(Timeline, file, 1788));
    const [earlier, later] = [Number(/(\d+) earlier events/.exec(page)![1]), Number(/(\d+) later events/.exec(page)![1])];
    expect(earlier + later + 7).toBe(file.events.length);
    expect(page).toContain(`Show all ${file.events.length} events`);
  });

  test('an event outside the years of the slider cannot be chosen', () => {
    const file = { ...barbados, events: barbados.events.filter(({ year }) => year > 1804 || year === 1692) };
    const markup = html(Timeline, file);
    expect(markup.match(/<button type="button"><b>/g)).toHaveLength(1);
    expect(markup.match(/class="pg-off"/g)).toHaveLength(2);
  });

  test('a story gives the chapters: that of the year is one line that leads up to it, with its events, and the others say what they hold', () => {
    const markup = html(Timeline, barbados, 1700, story);
    const page = textOf(markup);
    // The chapter itself stands at the head of the page: see page-order.test.tsx.
    expect(page).toContain('Second chapter 1651 to 1750, above');
    expect(page).not.toContain('Second line.');
    // Its own events, with the chosen year among them, then those after the last chapter. Those of the first chapter are folded.
    const later = barbados.events.map(({ year }) => year).filter((year) => year >= 1651);
    expect(later.filter((year) => year <= 1750).length).toBeGreaterThan(1);
    expect(yearsIn(markup)).toEqual([...later, 1700].sort((a, b) => a - b));
    expect(page).not.toContain('First line.');
    expect(page).toMatch(/First chapter 1627 to 1650 3 events/);
    // One other chapter has its own button, and needs none for all.
    expect(page).not.toMatch(/Open (all|the other)/);
    const three = { ...story, periods: [...story.periods, { from: 1751, to: 1760, title: 'Third chapter', lines: [line('Third line.', 'a/obs/001')] }] };
    expect(textOf(html(Timeline, barbados, 1700, three))).toContain('Open the other 2 chapters');
    // In a year that no chapter covers, the first is open, as before.
    const none = textOf(html(Timeline, barbados, 1600, story));
    expect(none).toContain('First line.');
    expect(none).toContain('Open all 2 chapters');
    expect(none).not.toContain(', above');
    // Events after the last chapter are still there, and so is the chosen year.
    const after = html(Timeline, barbados, 1788, story);
    expect(yearsIn(after)).toEqual([1627, 1647, 1650, 1766, 1780, 1788, 1805, 1807]);
    // They stand after the last chapter, not inside it.
    expect(after).toMatch(/<\/div><ol>(?!.*pg-chapter)/);
  });
});

describe('gaps and disputes', () => {
  test('the first few stand there, with a button for the rest', () => {
    for (const file of five) {
      const [gaps, disputes] = [html(Unknown, file), html(Disputes, file)];
      for (const [markup, all] of [[gaps, file.gaps], [disputes, file.disputes]] as const) {
        const shown = markup.split('<li>').length - 1;
        expect(shown).toBe(all.length > 4 ? 3 : all.length);
        expect(markup.includes('pg-more')).toBe(all.length > 4);
        for (const text of all.slice(0, shown)) expect(textOf(markup)).toContain(flat(text));
      }
    }
  });

  test('the story speaks first, with its sources', () => {
    const page = textOf(html(Unknown, barbados, 1788, story));
    expect(page.indexOf('An unknown.')).toBeLessThan(page.indexOf(flat(barbados.gaps[0]!)));
    expect(page).toContain('Show all 11 gaps');
    // A long story closes after its first few as well.
    for (const story of stories) {
      const file = fileOf(story.id);
      const markup = html(Unknown, file, 1788, story);
      expect(markup.split('<li>').length - 1).toBe(3);
      expect(textOf(markup)).toContain(flat(story.unknown[0]!.text));
      expect(textOf(markup)).toContain(`Show all ${story.unknown.length + file.gaps.length} gaps`);
    }
  });

  test('an island leads on to its group, which always has gaps to tell', () => {
    expect(textOf(html(Unknown, fileOf('nevis')))).toContain('For gaps that concern others as well, see Leeward Islands');
    expect(textOf(html(Unknown, barbados))).not.toContain('concern others as well');
    for (const { place } of everyFile) if (place.partOf && places.get(place.partOf)?.built) expect(fileOf(place.partOf).gaps.length).toBeGreaterThan(0);
  });
});
