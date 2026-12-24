// A page takes its records of goods and dealings from the words of the dossiers: a record that names the place is told there. A few name a place
// only as a buyer or a market, or mean another place of that name. These must not stand on its page as its own goods or its own history.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compile } from '../../pipeline/compile.ts';
import { load } from '../../pipeline/load.ts';
import { join } from 'node:path';

const root = join(import.meta.dirname, '../../..');
const { pages } = compile(load(root));
const goods = (place: string) => pages.get(place)!.economy.map(({ id }) => id);
const goodsIn = (place: string, year: number) => pages.get(place)!.economy.filter(({ yearFrom, yearTo }) => yearFrom <= year && year <= yearTo).map(({ commodity }) => commodity);
const ties = (place: string) => pages.get(place)!.ties.map(({ id }) => id);

describe('goods on the page of a place', () => {
  it('has the copper of El Cobre on the pages of Cuba and of El Cobre, and not on that of Havana', () => {
    expect(goodsIn('havana', 1762)).toEqual(['services to the fleets', 'warships']);
    expect(goods('havana')).not.toContain('cuba/eco/010');
    for (const place of ['cuba', 'el_cobre']) expect(goods(place), place).toContain('cuba/eco/010');
  });

  it('has the timber of the estates of Suriname on its page, and not on that of the town where offcuts were sold', () => {
    expect(goods('paramaribo')).not.toContain('suriname/eco/004');
    expect(goods('suriname')).toContain('suriname/eco/004');
  });

  it('has the entrepôt trade on the page of Martinique, and not on that of Guadeloupe, which depended on it', () => {
    expect(goods('guadeloupe')).not.toContain('martinique_guadeloupe/eco/008');
    expect(goods('martinique')).toContain('martinique_guadeloupe/eco/008');
  });

  it('leaves the goods that a town did deal in on its page', () => {
    expect(goods('bridgetown')).toEqual(expect.arrayContaining(['barbados/eco/005', 'barbados/eco/007']));
    expect(goods('st_johns_antigua')).toContain('leeward_islands/eco/007');
    expect(goods('san_juan')).toContain('puerto_rico_trinidad/eco/006');
    expect(goods('port_royal_jamaica')).toContain('jamaica/eco/002');
  });

  it('tells of the settlers of St George in Jamaica on the page of Jamaica, and not on that of St George’s in Bermuda', () => {
    expect(ties('st_george_bermuda')).not.toContain('maroons/rel/019');
    expect(ties('jamaica')).toContain('maroons/rel/019');
  });

  it('takes no record off every page: each still stands on the page of its dossier’s own place', () => {
    const files = JSON.parse(readFileSync(join(root, 'curation/places.json'), 'utf8')) as { places?: { id: string }[] } | { id: string }[];
    expect((Array.isArray(files) ? files : files.places!).length).toBeGreaterThan(100);
    const told = new Set([...pages.values()].flatMap(({ economy, ties: some }) => [...economy, ...some].map(({ id }) => id)));
    for (const id of ['cuba/eco/010', 'suriname/eco/004', 'martinique_guadeloupe/eco/008', 'maroons/rel/019']) expect(told.has(id), id).toBe(true);
  });
});
