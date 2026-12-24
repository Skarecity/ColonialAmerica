import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import * as people from '../../src/map/layers/people.ts';
import * as trade from '../../src/map/layers/trade.ts';
import { lookOf, UNREAD } from '../../src/model/rules.ts';

const read = (file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8'));
const data = { places: read('places.json'), facts: read('facts-map.json'), flows: read('flows.json'), holdings: read('holdings.json'), areas: read('areas/caribbean.geojson'), events: read('events.json') } as AtlasData;
const cite = { item: 'test/obs/001', text: 'Made up for testing.', sourceIds: ['test/s'], verification: 'read_in_source' as const };

describe('a figure seen only in a search result', () => {
  it('never has the look of one read in its source, however it was made', () => {
    expect(lookOf({ kind: 'counted', cite })).toBe('counted');
    expect((['counted', 'estimated', 'modelled'] as const).map((kind) => lookOf({ kind, cite: { ...cite, verification: 'search_snippet' } }))).toEqual(['unread', 'unread', 'unread']);
  });

  it('is marked on the map and says so in words, in every year in which it stands there', () => {
    const facts = new Set(data.facts.filter((fact) => fact.cite.verification !== 'read_in_source').map(({ id }) => id));
    const flows = new Set(data.flows.flows.filter((flow) => flow.cite.verification !== 'read_in_source').map(({ id }) => id));
    const wrong: string[] = [];
    let seen = 0;
    for (let year = 1492; year <= 1804; year += 1) {
      for (const mark of people.view(data, year)) {
        const parts = [...mark.parts, ...(mark.total ? [mark.total] : [])];
        const unread = parts.filter(({ item }) => facts.has(item));
        seen += unread.length;
        if (parts.some((part) => (part.unread === true) !== facts.has(part.item)) || (unread.length > 0) !== mark.label.includes(UNREAD)) wrong.push(`${mark.place} ${year}: ${mark.label}`);
      }
      for (const mark of trade.view(data, year, null)) if ((mark.unread === true) !== flows.has(mark.id) || flows.has(mark.id) !== mark.label.includes(UNREAD)) wrong.push(`${mark.id} ${year}`);
    }
    expect(wrong).toEqual([]);
    // Without such figures there would be nothing to test. When the last of them has been read, this test can go.
    expect(seen > 0).toBe(facts.size > 0);
  });
});
