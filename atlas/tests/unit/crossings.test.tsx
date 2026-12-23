import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { loadAtlas } from '../../src/data/load.ts';
import { CrossingsPanel } from '../../src/map/layers/CrossingsPanel.tsx';
import { deathsInWords, peoplePerStroke } from '../../src/map/layers/crossings.ts';

const folder = join(import.meta.dirname, '../../public/data');
const data = await loadAtlas(async (address) => new Response(readFileSync(join(folder, address.replace('./data/', '')))));
const { periods } = data.flows.crossings;
const html = (year: number, destination: string | null) => renderToStaticMarkup(<CrossingsPanel data={data} year={year} destination={destination} openSource={() => {}} />);
const words = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replaceAll('&#x27;', '’').replace(/\s+/g, ' ');

describe('deathsInWords', () => {
  it('says one in seven only where the figures say so', () => {
    expect(deathsInWords(6000, 1000)).toBe('Of every seven people put aboard, one died on the way.');
    expect(deathsInWords(5000, 1000)).toBe('Of every six people put aboard, one died on the way.');
    expect(deathsInWords(7000, 3000)).toBe('Of every ten people put aboard, three died on the way.');
  });
  it('falls back on people in a hundred where no small number is true', () => {
    expect(deathsInWords(849, 151)).toBe('Of every 100 people put aboard, about 15 died on the way.');
    expect(deathsInWords(9990, 10)).toBe('Of every 100 people put aboard, fewer than one died on the way.');
  });
  it('says nothing where the number of dead is not known', () => {
    expect(deathsInWords(500, undefined)).toBeNull();
    expect(deathsInWords(0, undefined)).toBeNull();
  });
  it('is never more than half a person in a hundred from the table', () => {
    const numbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const read = (word: string) => numbers[word] ?? Number(word);
    for (const { landed, died } of periods.flatMap((p) => [p, ...p.destinations])) {
      const said = deathsInWords(landed, died);
      if (died === undefined || said === null) continue;
      const [, of, dead] = /^Of every (\w+) people put aboard, (?:about )?(\w+) died/.exec(said)!;
      expect(Math.abs(read(dead!) / read(of!) - died / (landed + died))).toBeLessThanOrEqual(0.005);
    }
  });
});

describe('peoplePerStroke', () => {
  it('keeps the longest row within sixty strokes', () => {
    expect([40, 60, 61, 6000, 455000].map(peoplePerStroke)).toEqual([1, 1, 2, 100, 10000]);
  });
});

describe('CrossingsPanel', () => {
  it('tells of one destination in words before any bar', () => {
    const period = periods.find((p) => p.years[0] === 1701)!;
    const barbados = period.destinations.find((d) => d.id === 'barbados')!;
    const markup = html(1710, 'barbados');
    const text = words(markup);
    expect(text).toContain('Barbados');
    expect(text).toContain(`${barbados.landed.toLocaleString('en-GB')} people`);
    expect(text).toContain(`${barbados.died!.toLocaleString('en-GB')} more died on the way`);
    expect(markup.indexOf('died on the way')).toBeLessThan(markup.indexOf('<svg'));
  });

  it('has a table twin with the same rows as the bars', () => {
    const markup = html(1790, 'jamaica');
    const bars = [...markup.matchAll(/<dt>([^<]+)<\/dt><dd>([^<]+)<\/dd>/g)].map(([, region, landed]) => [region, landed]);
    const rows = [...markup.matchAll(/<th scope="row">([^<]+)<\/th><td>([^<]+)<\/td><\/tr>/g)].map(([, region, landed]) => [region, landed]);
    expect(bars.length).toBeGreaterThan(5);
    expect(rows).toEqual(bars);
  });

  it('says that deaths are not known for one part of Africa, and that all is a model', () => {
    const text = words(html(1790, 'jamaica'));
    expect(text).toContain('It does not say how many died from each');
    expect(text).toContain('Nobody counted these people one by one');
    expect(text).toContain('SlaveVoyages');
  });

  it('credits neither of two places that the table counts together', () => {
    const text = words(html(1790, 'trinidad'));
    expect(text).toContain('Trinidad and Tobago together');
    expect(text).toContain('It does not say how many were landed in either alone');
  });

  it('says in words that there is no record, and draws no empty bar', () => {
    for (const markup of [html(1495, null), html(1495, 'barbados'), html(1610, 'barbados')]) {
      expect(words(markup)).toContain('No record found');
      expect(markup).not.toContain('<svg');
      expect(markup).not.toContain('<table');
    }
    expect(words(html(1495, null))).toContain('begins in 1501');
  });

  it('does not say that nobody was landed at a place the table never names', () => {
    const text = words(html(1770, 'st_lucia'));
    expect(text).toContain('No record found');
    expect(text).toContain('no line for this place by itself');
    expect(text).not.toContain('shows nobody');
  });

  it('keeps onward sale apart, after the landings, with its own model', () => {
    const text = words(html(1730, 'jamaica'));
    const at = text.indexOf('Sold on to another colony');
    expect(at).toBeGreaterThan(text.indexOf('died on the way'));
    expect(text.slice(at)).toContain('Never add them');
    expect(text.slice(at)).toContain('Borucki, Eltis and Wheat');
    expect(text.slice(0, at)).not.toContain('178,900');
  });

  it('shows Native captives under their own heading', () => {
    const text = words(html(1511, null));
    expect(text.indexOf('40,000 Native people')).toBeGreaterThan(text.indexOf('Native people taken captive'));
  });

  it('explains the one total that its rows do not reach', () => {
    expect(words(html(1710, null))).toContain('202 people put aboard where the table shows nobody landed');
    expect(words(html(1740, null))).not.toContain('where the table shows nobody landed');
  });

  it('writes whole words and numbers in every period and for every destination', () => {
    for (const period of periods) {
      for (const destination of [null, ...period.destinations.map((d) => d.id)]) {
        const text = words(html(period.years[0], destination));
        expect(text).not.toMatch(/NaN|null|undefined|Infinity|[a-z]_[a-z]|\b0 people|\b1 people|\bcargo|\bshipment/i);
      }
    }
  });
});
