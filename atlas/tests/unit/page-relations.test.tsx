import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PageTie, PlaceFile, PlaceRow } from '../../src/model/data.ts';
import { activeIn, draw, frame, gather, nearestYears } from '../../src/pages/sections/relations.ts';
import { Relations } from '../../src/pages/sections/Relations.tsx';
import type { StoryFile } from '../../src/pages/types.ts';

const read = <T,>(path: string) => JSON.parse(readFileSync(new URL(`../../public/data/${path}`, import.meta.url), 'utf8')) as T;
const names = new Map(read<PlaceRow[]>('places.json').map((p) => [p.id, p.name]));
const nameOf = (id: string) => names.get(id) ?? id;
const files = ['barbados', 'saint_domingue', 'kalinago', 'nevis', 'cuba'].map((id) => read<PlaceFile>(`place/${id}.json`));
const [barbados, saintDomingue, , nevis] = files as [PlaceFile, PlaceFile, PlaceFile, PlaceFile];
const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);

const html = (file: PlaceFile, year: number, story: StoryFile | null = null) => renderToStaticMarkup(
  <Relations file={file} story={story} year={year} nameOf={nameOf} placeOf={() => undefined} openPlace={() => {}} />);
const text = (markup: string) => markup.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const tiesIn = (markup: string, tag: string) => [...markup.matchAll(new RegExp(`<${tag}[^>]*data-tie="([^"]*)"`, 'g'))].map((m) => m[1]).sort();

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
  cites: { 'elsewhere/rel/001': { item: 'elsewhere/rel/001', dossier: 'elsewhere', text: 'A record of another page.', sourceIds: [], verification: 'read_in_source' } },
};

describe('the relations of a place', () => {
  it('prints no broken value and no id, in any year', () => {
    for (const file of files) for (const year of YEARS) {
      const markup = html(file, year);
      expect(markup).not.toMatch(/NaN|Infinity|undefined/);
      expect(text(markup)).not.toMatch(/\bnull\b|\b[a-z]+_[a-z_]+\b|\/rel\/\d/);
    }
  });

  it('draws and lists the same ties, all of the chosen year, each with its source', () => {
    for (const file of files) for (const year of [1500, 1650, 1694, 1788]) {
      const markup = html(file, year);
      const drawn = tiesIn(markup, 'button');
      expect(drawn).toEqual(tiesIn(markup, 'li'));
      expect(drawn.length).toBe(file.ties.filter((t) => t.a && t.b && t.yearFrom <= year && year <= t.yearTo!).length);
      expect(markup.match(/class="cite"/g)?.length ?? 0).toBe(drawn.length ? drawn.length + 1 : 0);
    }
  });

  it('says how many other ties there are and when', () => {
    // Of 21 ties between two parties, those of 1640, 1688 and 1721 last until 1807.
    expect(text(html(barbados, 1788))).toContain('18 other ties are on record, all earlier, between 1500 and 1695.');
    expect(text(html(barbados, 1650))).toMatch(/13 other ties are on record: 1 earlier, 1500 to 1541; 12 later, between 1661 and 1807\./);
  });

  it('offers the nearest years where a year has none', () => {
    const { bonds } = gather(saintDomingue, null, nameOf);
    const empty = YEARS.find((y) => activeIn(bonds, y).length === 0 && nearestYears(bonds, y, 1492, 1804).length === 2)!;
    const markup = html(saintDomingue, empty);
    expect(text(markup)).toContain(`No record found of a tie between two parties in ${empty}.`);
    for (const y of nearestYears(bonds, empty, 1492, 1804)) {
      expect(markup).toContain(`Go to ${y}`);
      expect(activeIn(bonds, y).length).toBeGreaterThan(0);
    }
    expect(markup).not.toContain('<svg');
  });

  it('is left out where no record names just two parties', () => {
    expect(html(nevis, 1700)).toBe('');
  });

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
    for (const relations of [...files.map((f) => gather(f, null, nameOf)), gather(saintDomingue, story, nameOf)]) for (const width of [308, 327, 820]) {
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
    expect(tiesIn(markup, 'button').length).toBe(3);
    expect(tiesIn(markup, 'li')).toEqual(tiesIn(markup, 'button'));
    for (const { label } of story.actors) expect(text(markup)).toContain(label);
    expect(text(markup)).not.toMatch(/\b[a-z]+_[a-z_]+\b/);
    // A record whose years are not on this page is told, not drawn.
    expect(text(markup)).toContain('A record of another page.');
  });
});
