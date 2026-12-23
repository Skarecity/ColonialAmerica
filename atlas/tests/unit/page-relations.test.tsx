import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PageTie, PlaceFile, PlaceRow } from '../../src/model/data.ts';
import { activeIn, byRecord, draw, frame, gather, headed, nearestYears, NOT_IN_FORCE, others } from '../../src/pages/sections/relations.ts';
import { Relations } from '../../src/pages/sections/Relations.tsx';
import type { StoryFile } from '../../src/pages/types.ts';

const read = <T,>(path: string) => JSON.parse(readFileSync(new URL(`../../public/data/${path}`, import.meta.url), 'utf8')) as T;
const names = new Map(read<PlaceRow[]>('places.json').map((p) => [p.id, p.name]));
const nameOf = (id: string) => names.get(id) ?? id;
const files = ['barbados', 'saint_domingue', 'kalinago', 'nevis', 'cuba'].map((id) => read<PlaceFile>(`place/${id}.json`));
const [barbados, saintDomingue, , nevis] = files as [PlaceFile, PlaceFile, PlaceFile, PlaceFile];
const tortuga = read<PlaceFile>('place/tortuga.json');
/** The places whose page is written, each with its story. */
const told = files.slice(0, 3).map((file) => [file, read<StoryFile>(`story/${file.place.id}.json`)] as const);
const everyPage: (readonly [PlaceFile, StoryFile | null])[] = [...files.map((file) => [file, null] as const), [tortuga, null], ...told];
const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);

const html = (file: PlaceFile, year: number, story: StoryFile | null = null) => renderToStaticMarkup(
  <Relations file={file} story={story} year={year} nameOf={nameOf} placeOf={() => undefined} openPlace={() => {}}
    held={{ own: [], on: file.place, within: [] }} />);
const text = (markup: string) => markup.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
/** The ids of the records in the diagram (button), in its list (li), or told beside it (aside). A record may have several buttons. */
const tiesIn = (markup: string, tag: 'button' | 'li') => [...markup.matchAll(new RegExp(`<${tag}[^>]*data-tie="([^"]*)"`, 'g'))].map((m) => m[1]!).sort();
const asideIn = (markup: string) => [...markup.matchAll(/data-aside="([^"]*)"/g)].map((m) => m[1]!);
const distinct = <T,>(list: T[]) => [...new Set(list)];

/** A made-up arrangement of real records of Saint-Domingue. */
const story: StoryFile = {
  id: 'saint_domingue', lede: [], periods: [], day: [], voices: [], unknown: [], sources: [],
  actors: [
    { id: 'taino_people', label: 'Taíno', side: 'native' }, { id: 'the_enslaved', label: 'Enslaved Africans', side: 'african' },
    { id: 'free_colour', label: 'Free people of colour', side: 'mixed' }, { id: 'the_planters', label: 'Planters', side: 'european' }, { id: 'the_crown', label: 'France', side: 'crown' },
  ],
  ties: [
    { item: 'saint_domingue/rel/002', a: 'the_crown', b: 'the_enslaved' }, { item: 'saint_domingue/rel/002', a: 'the_planters', b: 'the_enslaved' },
    { item: 'saint_domingue/rel/009', a: 'free_colour', b: 'the_enslaved' }, { item: 'elsewhere/rel/001', a: 'the_planters', b: 'the_crown' },
  ],
  cites: { 'elsewhere/rel/001': { item: 'elsewhere/rel/001', text: 'A record of another page.', sourceIds: [], verification: 'read_in_source' } },
};

describe('the relations of a place', () => {
  it('prints no broken value and no id, in any year', () => {
    for (const [file, its] of everyPage) for (const year of YEARS) {
      const markup = html(file, year, its);
      expect(markup).not.toMatch(/NaN|Infinity|undefined/);
      expect(text(markup)).not.toMatch(/\bnull\b|\b[a-z]+_[a-z_]+\b|\/rel\/\d/);
    }
  }, 30_000);

  it('draws and lists the same ties, all of the chosen year, each with its source', () => {
    for (const file of files) for (const year of [1500, 1650, 1694, 1788]) {
      const markup = html(file, year);
      const drawn = tiesIn(markup, 'button');
      expect(drawn).toEqual(tiesIn(markup, 'li'));
      expect(drawn.length).toBe(file.ties.filter((t) => t.a && t.b && t.yearFrom <= year && year <= t.yearTo!).length);
      expect(markup.match(/class="cite"/g)?.length ?? 0).toBe((drawn.length ? drawn.length + 1 : 0) + asideIn(markup).length);
    }
  });

  it('counts records, not pairs: those of the year and the others are together every record once', () => {
    for (const [file, its] of everyPage) {
      const { bonds, aside, undated } = gather(file, its, nameOf);
      const records = distinct(bonds.map((b) => b.tie));
      const onFile = distinct([...file.ties, ...(its?.records ?? [])].map((t) => t.id));
      expect(records.length + aside.length + undated.length).toBe(onFile.length);
      for (const year of YEARS) {
        const said = /(\d+|One) other tie/.exec(others(bonds, year) ?? '')?.[1] ?? '0';
        const now = byRecord(activeIn(bonds, year)).length;
        expect(now + (said === 'One' ? 1 : Number(said))).toBe(records.length);
      }
    }
  });

  it('hides no record: each is drawn, told beside the diagram, or counted among the other years', () => {
    for (const [file, its] of everyPage) for (const year of [1500, 1653, 1700, 1788]) {
      const markup = html(file, year, its);
      const { bonds, aside } = gather(file, its, nameOf);
      expect(distinct(tiesIn(markup, 'button'))).toEqual(distinct(activeIn(bonds, year).map((b) => b.tie)).sort());
      expect([...asideIn(markup)].sort()).toEqual(aside.map((t) => t.tie).sort());
      if (its && aside.length > 0) expect(text(markup)).toContain(`Other ties, not in the diagram (${aside.length})`);
    }
  });

  it('says how many other ties there are and when', () => {
    // Of 21 ties between two parties, those of 1640, 1688 and 1721 last until 1807.
    expect(text(html(barbados, 1788))).toContain('18 other ties between two parties are on record, all earlier, between 1500 and 1695.');
    expect(text(html(barbados, 1650))).toMatch(/13 other ties between two parties are on record: 1 earlier, 1500 to 1541; 12 later, between 1661 and 1807\./);
  });

  it('offers the nearest years where a year has none', () => {
    const { bonds, aside } = gather(saintDomingue, null, nameOf);
    const all = [...bonds, ...aside];
    const empty = YEARS.find((y) => activeIn(all, y).length === 0 && nearestYears(all, y, 1492, 1804).length === 2)!;
    const markup = html(saintDomingue, empty);
    expect(text(markup)).toContain(`No record found of a tie in ${empty}.`);
    for (const y of nearestYears(all, empty, 1492, 1804)) {
      expect(markup).toContain(`Go to ${y}`);
      expect(activeIn(all, y).length).toBeGreaterThan(0);
    }
    expect(markup).not.toContain('<svg');
  });

  it('offers the nearest year with a diagram where a year has only records of several parties', () => {
    expect(text(html(tortuga, 1653))).toContain('No record found of a tie between two parties in 1653. The nearest is from: 1666');
  });

  it('tells the records that name several parties, and leaves the section out only where there is no tie at all', () => {
    const during = html(nevis, 1700);
    expect(text(during)).toContain('No record found of a tie between two parties in 1700.');
    expect(text(during)).toMatch(/Records of 1700 that name several parties Law , 1700 to 1701 Enslaved Africans; White inhabitants of Nevis; Nevis Assembly In 1700-01 Nevis passed a slave act/);
    expect(text(during)).toContain('More records that name several parties (1)');
    const after = html(nevis, 1788);
    expect(text(after)).toContain('No record found of a tie in 1788. The nearest is from: 1701');
    expect(text(after)).toContain('Records that name several parties (2)');
    expect(text(html(tortuga, 1788))).toContain('Records that name several parties (3)');
    expect(html({ ...nevis, ties: [] }, 1700)).toBe('');
  });

  it('heads the records of several parties truly: of the year, still in force, or by the year in which they began', () => {
    const dominica = read<PlaceFile>('place/dominica.json');
    expect(text(html(dominica, 1700))).toMatch(/Agreements still in force in 1700 Treaty , 1660 to 1763/);
    expect(text(html(dominica, 1700))).not.toContain('Records of 1700');
    expect(text(html(dominica, 1660))).toMatch(/Records of 1660 that name several parties Treaty , 1660 .* Treaty , 1660 to 1763/);
    // In the last of its years an agreement may have ended already, so it is named by the year in which it was made.
    expect(text(html(dominica, 1763))).toContain('Records from 1660 that name several parties');
    const seen = new Map<string, string>();
    for (const place of read<PlaceRow[]>('places.json').filter((row) => row.built || row.partial)) {
      const { aside } = gather(read<PlaceFile>(`place/${place.id}.json`), null, nameOf);
      for (const year of YEARS) {
        const active = activeIn(aside, year);
        const groups = headed(active, year);
        expect(groups.flatMap(({ list }) => list.map(({ tie }) => tie)).sort(), `${place.id} ${year}`).toEqual(active.map(({ tie }) => tie).sort());
        for (const { title, list } of groups) for (const b of list) {
          if (title.startsWith('Agreements')) { expect(b.nature).toBe('treaty'); expect([b.from < year, year < b.to!], `${b.tie} ${year}`).toEqual([true, true]); seen.set(b.tie, `${b.from} to ${b.to}`); }
          else expect(title, b.tie).toBe(`Records ${b.from === year ? 'of' : 'from'} ${b.from} that name several parties`);
        }
      }
    }
    // Each was read: its text tells of an agreement that was kept over these years. One that is new here has to be read too.
    expect(Object.fromEntries([...seen].sort())).toEqual({
      'ceded_islands/rel/004': '1660 to 1763', 'maroons/rel/018': '1668 to 1670', 'martinique_guadeloupe/rel/005': '1660 to 1763', 'saint_domingue/rel/006': '1785 to 1791', 'suriname/rel/005': '1686 to 1800',
    });
    for (const tie of NOT_IN_FORCE) expect(seen.has(tie)).toBe(false);
  }, 60_000);

  it('shows the words of a source as words, never as markup', () => {
    const tie: PageTie = { ...barbados.ties.find((t) => t.a)!, a: '<i>One</i>', b: 'Two', warn: '<u>w</u>' };
    const markup = html({ ...barbados, ties: [{ ...tie, cite: { ...tie.cite, text: 'He wrote <b>no</b>' } }] }, tie.yearFrom);
    expect(markup).toContain('&lt;b&gt;no&lt;/b&gt;');
    expect(markup).not.toMatch(/<b>no|<i>One|<u>/);
  });

  it('uses only the first year of a tie with no recorded end, and says so', () => {
    const file = { ...barbados, ties: [{ ...barbados.ties.find((t) => t.a)!, yearFrom: 1600, yearTo: null }] };
    expect(text(html(file, 1600))).toContain('1600, no end recorded');
    expect(text(html(file, 1601))).toContain('No record found');
  });

  it('keeps every party in one place, and lets no two names or words of a year overlap', () => {
    for (const relations of [...everyPage.map(([f, its]) => gather(f, its, nameOf)), gather(saintDomingue, story, nameOf)]) for (const width of [308, 327, 820]) {
      const fixed = frame(relations, width);
      for (const year of YEARS) {
        const now = activeIn(relations.bonds, year);
        if (now.length === 0) continue;
        const { height, drawn } = draw(fixed, now);
        const spots = [...new Set(now.flatMap((b) => [b.a.id, b.b.id]))].map((id) => fixed.spots.get(id)!);
        for (const s of spots) {
          expect(s.top + s.height).toBeLessThanOrEqual(height);
          for (const o of spots) if (o !== s && o.column === s.column) expect(s.top + s.height <= o.top || o.top + o.height <= s.top).toBe(true);
        }
        drawn.forEach((d, i) => {
          expect(d.y - (i ? drawn[i - 1]!.y : 0)).toBeGreaterThanOrEqual(i ? 33.9 : 27.9);
          expect(d.y).toBeLessThanOrEqual(height);
        });
      }
    }
  });

  it('with a story, shows its parties by side and joins one record to every pair it names', () => {
    const markup = html(saintDomingue, 1788, story);
    expect(tiesIn(markup, 'button')).toEqual(['saint_domingue/rel/002', 'saint_domingue/rel/002', 'saint_domingue/rel/009']);
    // One record is one entry of the list, with all its pairs, and is chosen as a whole.
    expect(tiesIn(markup, 'li')).toEqual(['saint_domingue/rel/002', 'saint_domingue/rel/009']);
    expect(text(markup)).toContain('These 2 ties as a list');
    expect(text(markup)).toContain('France and Enslaved Africans; Planters and Enslaved Africans');
    const pressed = [...markup.matchAll(/<button[^>]*data-tie="([^"]*)" aria-pressed="true"/g)].map((m) => m[1]);
    expect(distinct(pressed).length).toBe(1);
    expect(pressed.length).toBe(tiesIn(markup, 'button').filter((id) => id === pressed[0]).length);
    for (const { label } of story.actors) expect(text(markup)).toContain(label);
    expect(text(markup)).not.toMatch(/\b[a-z]+_[a-z_]+\b/);
    // A record whose years are not on this page is told, not drawn.
    expect(text(markup)).toContain('More ties, told in words (1)');
    expect(text(markup)).toContain('A record of another page.');
  });

  it('draws the ties of other dossiers that a story brings, each in its own years', () => {
    for (const [file, its] of told) {
      const { bonds, undated } = gather(file, its, nameOf);
      expect(undated).toEqual([]);
      const brought = its.records!.filter((t) => !file.ties.some((own) => own.id === t.id));
      expect(brought.length).toBeGreaterThan(0);
      for (const { id, yearFrom, yearTo } of brought) expect(bonds.find((b) => b.tie === id)).toMatchObject({ from: yearFrom, to: yearTo });
    }
  });

  it('gives a record the same words in the diagram as in the list', () => {
    for (const [file, its] of told) for (const year of [1660, 1700, 1788]) {
      const markup = html(file, year, its);
      expect(distinct(tiesIn(markup, 'button'))).toEqual(tiesIn(markup, 'li'));
      const list = text(markup.slice(markup.indexOf('as a list</summary>')));
      for (const b of activeIn(gather(file, its, nameOf).bonds, year)) expect(list).toContain(`${b.a.label} and ${b.b.label}`);
    }
  });
});
