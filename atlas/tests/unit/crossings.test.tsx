import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SLAVERY_ENDED } from '../../pipeline/compile.ts';
import { loadAtlas } from '../../src/data/load.ts';
import { CrossingsPanel } from '../../src/map/layers/CrossingsPanel.tsx';
import { deathsInWords, inside, onward, partlyInside, peoplePerStroke, view } from '../../src/map/layers/crossings.ts';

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
  it('says nothing of people from Africa where the reader chose a line of Native people taken captive', () => {
    const native = renderToStaticMarkup(<CrossingsPanel data={data} year={1511} destination="bahamas" native openSource={() => {}} />);
    expect(native).toContain('taken captive in the Americas');
    expect(native).toMatch(/Bahamas to Santo Domingo/);
    expect(native).not.toMatch(/brought from Africa|SlaveVoyages|Sold on/);
  });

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
    const at = text.indexOf('Sold on from here');
    expect(at).toBeGreaterThan(text.indexOf('died on the way'));
    expect(text.slice(at)).toContain('Never add them');
    expect(text.slice(at)).toContain('Borucki, Eltis and Wheat');
    expect(text.slice(0, at)).not.toContain('178,900');
  });

  it('shows Native captives under their own heading', () => {
    const text = words(html(1511, null));
    expect(text.indexOf('40,000 Native people')).toBeGreaterThan(text.indexOf('taken captive in the Americas, not in Africa'));
  });

  it('lists a group of colonies by place where the table has no one number for it', () => {
    for (const [year, id, name, first, last] of [
      [1690, 'brazil', 'Brazil', 'Bahia (103,032)', 'Maranhão and Pará (1,096)'],
      [1630, 'british_west_indies', 'the British West Indies', 'Barbados (25,875)', 'St Kitts (762)'],
      [1722, 'leeward_islands', 'the Leeward Islands', 'Antigua (24,604)', 'St Kitts (7,118)'],
      [1770, 'guianas', 'the Guianas', 'Dutch Guianas (101,932)', 'Cayenne (3,535)'],
      [1790, 'british_north_america', 'British North America', 'The Carolinas and Georgia (26,728)', 'Northern United States (260)'],
    ] as const) {
      const text = words(html(year, id));
      expect(text).toContain(`The SlaveVoyages table gives no one number for ${name}. It lists the people landed`);
      expect(text).toContain(`by place: ${first}; `);
      expect(text).toContain(last);
      expect(text).toContain('Nobody counted these people one by one');
      expect(text).not.toContain('No record found.');
    }
  });

  it('says that others were landed elsewhere in a group that has a line of its own', () => {
    const text = words(html(1640, 'brazil'));
    expect(text).toContain('Brazil Brazil, port not known 1,404 people');
    expect(text).toContain('Others were landed at places that the table lists apart: Bahia (69,239); ');
    expect(words(html(1790, 'united_states'))).toContain('The Carolinas and Georgia (26,728)');
    expect(words(html(1740, 'british_north_america'))).toContain('The Chesapeake (53,913)');
  });

  it('does not share out a number for two places of which only one is in the group', () => {
    const text = words(html(1770, 'ceded_islands'));
    expect(text).toContain('by place: Grenada (50,415); Dominica (41,778); St Vincent (14,013).');
    expect(text).toContain('one number for Trinidad and Tobago together (1,924), and does not say how many of those people were landed here');
    expect(words(html(1610, 'puerto_rico_trinidad'))).toContain('Trinidad and Tobago together (470)');
  });

  it('counts the ceded islands with the British West Indies once they are British, and not before', () => {
    const listed = (year: number, id = 'british_west_indies') => inside(data, year, id).map((d) => `${d.name} ${d.landed}`);
    expect(listed(1790)).toEqual(expect.arrayContaining(['Grenada 71437', 'Dominica 59697', 'St Vincent 36466']));
    expect(words(html(1790, 'british_west_indies'))).toMatch(/lists apart: .*Grenada \(71,437\); Dominica \(59,697\);.* St Vincent \(36,466\)/);
    const early = words(html(1722, 'british_west_indies'));
    for (const name of ['Grenada', 'Dominica', 'St Vincent']) expect(early).not.toContain(name);
    // British from 1763, and the table's period begins in 1751: they are named, but not among the places that were British all along.
    expect(partlyInside(data, 1770, 'british_west_indies').map((d) => d.id)).toEqual(['grenada', 'dominica', 'st_vincent', 'trinidad_tobago']);
    expect(listed(1770).join()).not.toMatch(/Grenada|Dominica|St Vincent/);
    const text = words(html(1770, 'british_west_indies'));
    expect(text).toContain('The table also lists Grenada (50,415); Dominica (41,778); St Vincent (14,013). These places became part of the British West Indies only partway through these years');
    expect(text).toContain('one number for Trinidad and Tobago together (1,924), and does not say how many of those people were landed here');
  });

  it('shows the record of all the British islands at a ceded island once it is British', () => {
    for (const [id, name] of [['grenada', 'Grenada'], ['st_vincent', 'St Vincent']] as const) {
      const text = words(html(1785, id));
      expect(text).toContain('178,900 captive people');
      expect(text).toContain(`This number is for all of the British West Indies. It does not say how many were sold from ${name}.`);
    }
    expect(words(html(1710, 'grenada'))).not.toContain('178,900');
    // The peace of 1763 gave St Lucia to France, and so did that of 1783.
    expect(words(html(1785, 'st_lucia'))).not.toContain('178,900');
    expect(words(html(1785, 'british_west_indies'))).toContain('Dominica to French Caribbean');
  });

  it('names the wider line that counts a place, and never says that nobody was landed there', () => {
    for (const [id, name] of [['berbice', 'Berbice'], ['demerara', 'Demerara'], ['essequibo', 'Essequibo'], ['suriname', 'Suriname']] as const) {
      expect(words(html(1760, id))).toContain(`No record found in the SlaveVoyages table. The SlaveVoyages table has no number for ${name} alone in these years. `
        + 'It has one number for the Dutch Guianas (101,932), and does not say how many of those people were landed here.');
      for (const { years: [year], destinations } of periods) {
        if (destinations.some((d) => d.id === 'dutch_guianas' && d.landed > 0)) expect(words(html(year, id)), `${id} ${year}`).not.toMatch(/shows nobody|no line for this place/);
      }
    }
  });

  it('never says that nobody was brought to a place where the table lands someone', () => {
    for (const period of periods) {
      for (const { id } of data.places) {
        const within = inside(data, period.years[0], id);
        if (within.length === 0 && !period.destinations.some((d) => d.landed > 0 && d.places.includes(id))) continue;
        const text = words(html(period.years[0], id));
        expect(text).not.toMatch(/shows nobody|No record found( in the SlaveVoyages table)?\. The|no line for this place/);
        for (const { name } of within) expect(text).toContain(name);
      }
    }
  });

  it('gives no number of dead where everyone came from one part of Africa', () => {
    const text = words(html(1740, 'amazonia'));
    expect(text).toContain('1,668 people');
    expect(text).toContain('The table is too unsure here to say how many died on the way.');
    expect(text).not.toMatch(/3,162|Of every|more died|how many died from each/);
    const everyone = words(html(1740, null));
    expect(everyone).toContain('Maranhão and Pará 1,668 not sure');
    expect(everyone).toContain('The last line counts those people too');
    expect(everyone).toContain('Where few people were landed, the number of dead is less sure.');
  });

  it('parts people sold on from a place from people brought to it', () => {
    const from = words(html(1772, 'jamaica'));
    expect(from.indexOf('Jamaica to Saint-Domingue')).toBeGreaterThan(from.indexOf('Sold on from here'));
    expect(from.indexOf('Jamaica to Saint-Domingue')).toBeLessThan(from.indexOf('Brought here from another colony'));
    const to = words(html(1772, 'saint_domingue'));
    expect(to.indexOf('Jamaica to Saint-Domingue')).toBeGreaterThan(to.indexOf('Brought here from another colony'));
    expect(to).toContain('These people had already been landed in another colony and were sold again.');
    expect(words(html(1772, 'french_caribbean'))).toContain('Jamaica to Saint-Domingue');
  });

  it('says so where a number is for a whole group of colonies', () => {
    expect(words(html(1750, 'barbados'))).toContain('This number is for all of the British West Indies. It does not say how many were sold from Barbados.');
    expect(words(html(1740, 'amazonia'))).toContain('This number is for all of Brazil. It does not say how many were sold from Maranhão and Pará.');
    expect(words(html(1800, 'trinidad'))).toContain('This number is for all of Spanish America. It does not say how many were brought to Trinidad.');
    expect(words(html(1750, 'other_spanish_americas'))).toContain('It does not say how many were brought to the places this line covers.');
    // The record itself has 155,500 people from Jamaica alone.
    expect(words(html(1750, 'jamaica'))).toContain('This number is for all of the British West Indies. From all the British islands, 155,500 people from Jamaica alone.');
    expect(words(html(1750, 'spanish_america'))).not.toContain('This number is for all of');
  });

  it('calls a line by the name it has in the chosen period', () => {
    expect(html(1740, 'northern_u_s')).toContain('<h2>Northern colonies of North America</h2>');
    expect(html(1790, 'northern_u_s')).toContain('<h2>Northern United States</h2>');
  });

  it('does not lay another island’s record on the islands that have no line of their own', () => {
    expect(words(html(1772, 'other_british_caribbean'))).not.toContain('Jamaica to Saint-Domingue');
  });

  it('tells of the raids on the Bahamas, and never on Bermuda', () => {
    expect(words(html(1511, 'bahamas'))).toContain('Bahamas to Santo Domingo (Hispaniola): about 40,000 Native people taken captive');
    for (const id of ['bermuda', 'st_george_bermuda']) expect(words(html(1511, id))).not.toContain('Native people');
  });

  it('lays a record of St Kitts alone on St Kitts alone', () => {
    const text = words(html(1722, 'st_kitts'));
    expect(text).toContain('St Eustatius to St Kitts: about 1,000 captive people sold on');
    expect(text).not.toContain('for all of the Leeward Islands');
    expect(words(html(1722, 'antigua'))).not.toContain('1,000 captive people');
    expect(words(html(1722, 'leeward_islands'))).toContain('St Eustatius to St Kitts');
    expect(words(html(1722, 'curacao'))).not.toContain('1,000 captive people');
  });

  it('never speaks of people as goods, in any record of people sold on', () => {
    const seen = new Set<string>();
    for (const year of data.flows.flows.filter((flow) => /captives/.test(flow.good)).flatMap((flow) => flow.drawn.map(([first]) => first))) {
      for (const record of onward(data, year)) seen.add(record.item);
      expect(words(html(year, null))).not.toMatch(/cargo|shipment|re-?export|\bimport|deliver|lading/i);
    }
    expect(seen.size).toBe(data.flows.flows.filter((flow) => /captives/.test(flow.good)).length);
  });

  it('opens a source only for a record that has one to open', () => {
    expect(html(1790, 'jamaica')).not.toContain('Source: people landed');
    expect(html(1750, null)).toContain('aria-label="Source: British West Indies to Spanish America');
  });

  it('keeps every bar inside the list that it belongs to', () => {
    expect(html(1790, 'jamaica')).not.toMatch(/<\/dd><svg/);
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

describe('lines from Africa', () => {
  const to = (year: number) => view(data, year).filter(({ leg }) => leg === 'ocean').map((mark) => mark.to);

  it('bring nobody into slavery at a place after it was ended there in law', () => {
    // The average for Saint-Domingue is of 1776 to 1800, and the Convention ended slavery in the French colonies on 4 February 1794.
    expect(to(1793)).toEqual(expect.arrayContaining(['saint_domingue', 'guadeloupe', 'french_guiana', 'martinique']));
    for (const year of [1794, 1797, 1800]) for (const id of ['saint_domingue', 'guadeloupe', 'french_guiana']) expect(to(year), `${id} ${year}`).not.toContain(id);
    // Martinique was in British hands and never saw the decree applied.
    expect(to(1797)).toContain('martinique');
    expect([1801, 1802].map((year) => to(year).includes('guadeloupe'))).toEqual([false, true]);
  });

  it('name an event of our own records for each end of slavery', () => {
    const years = new Map(data.events.map(({ id, year }) => [id, year]));
    for (const { event, years: [from] } of Object.values(SLAVERY_ENDED)) expect(years.get(event), event).toBe(from);
  });
});
