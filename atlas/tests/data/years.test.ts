// Checks the years in which a figure or a line is on the map against the five rules of curation/RULES.md ("The years in which a figure
// is drawn"), over all places and all years. What is expected here is worked out from the dossiers and curated tables, not by the compiler.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compile } from '../../pipeline/compile.ts';
import { load } from '../../pipeline/load.ts';
import { breakFaults } from '../../pipeline/validate.ts';
import type { Break, BreakKeys } from '../../pipeline/validate.ts';
import type { MapFact, MapFlow, Span } from '../../src/model/data.ts';

const root = join(import.meta.dirname, '../../..');
const inputs = load(root);
const out = compile(inputs);
const marks: (MapFact | MapFlow)[] = [...out.factsMap, ...out.flows.flows];

const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);
const inside = (year: number, spans: Span[]): boolean => spans.some(([from, to]) => from <= year && year <= to);
const isFlow = (mark: MapFact | MapFlow): mark is MapFlow => 'good' in mark;
const own = (mark: MapFact | MapFlow): Span => (isFlow(mark) ? [mark.yearFrom, mark.yearTo] : mark.years ?? [mark.year, mark.year]);
const gap = (mark: MapFact | MapFlow, year: number): number => Math.max(own(mark)[0] - year, year - own(mark)[1], 0);
const placesOf = (mark: MapFact | MapFlow): string[] => (isFlow(mark) ? [mark.from, mark.to] : [mark.place]);
const byId = new Map(marks.map((mark) => [mark.id, mark]));
const drawnOf = (id: string): Span[] => byId.get(id)?.drawn ?? [];
const isPeople = (mark: MapFact | MapFlow): mark is MapFact => !isFlow(mark) && mark.basis !== 'not_people';

const factRules = new Map([...inputs.sorted.values()].flatMap((file) => Object.entries(file.facts)));
const flowRules = new Map([...inputs.sorted.values()].flatMap((file) => Object.entries(file.flows)));
const listOf = (within: string | string[] | undefined): string[] => [within ?? []].flat();
/** A name in overlaps.json may leave out its last word, and then stands for every row of that kind. */
const means = (name: string, overlap: string | undefined): boolean =>
  overlap !== undefined && (name === overlap || (name.split('-').length === 2 && overlap.startsWith(`${name}-`) && overlap.split('-').length === 3));
const ruleOf = (id: string) => factRules.get(id) ?? flowRules.get(id);
/** True when curation says that one of the two counts people or goods of the other. */
const nameOf = (id: string): string | undefined => ruleOf(id)?.overlap ?? out.flows.flows.find((flow) => flow.id === id)?.overlap;
const isLinked = (a: string, b: string): boolean => {
  const [one, other] = [ruleOf(a), ruleOf(b)];
  return (nameOf(a) !== undefined && nameOf(a) === nameOf(b)) || listOf(one?.within).some((name) => means(name, nameOf(b))) || listOf(other?.within).some((name) => means(name, nameOf(a)));
};

/** Every region that a place lies in, and the place itself. */
function regionsOf(id: string, seen = new Set([id])): Set<string> {
  const row = inputs.places.find((place) => place.id === id);
  const up = [inputs.rules.parents.get(id), row?.part_of, ...Object.entries(inputs.rules.double_counts.holds).filter(([, held]) => held.includes(id)).map(([region]) => region)];
  for (const next of up) if (next && !seen.has(next)) regionsOf(next, seen.add(next));
  return seen;
}
const isNested = (a: string, b: string): boolean => regionsOf(a).has(b) || regionsOf(b).has(a);

/** Peoples with land of their own beside the colony: the Maroons of Jamaica, the Garifuna and the Kalinago of St Vincent. */
const OWN_LAND = /^only (?!.*(without|outside|inside)).*(Maroon|Garifuna|Kalinago|of the interior| Town$)/;
/** Scopes that begin with "only" and still speak for the whole colony. */
const NEARLY_WHOLE = /^only (the colony, without .*|the main island, without Marie-Galante|civilians, without the garrison|people on the (head-)?tax lists|people on whom head tax was paid|white and enslaved people|outside Garifuna and Kalinago land)$/;
const isPart = ({ scope }: { scope: string }): boolean => scope.startsWith('only ') && !NEARLY_WHOLE.test(scope);
/** Lists that may leave people out, but were made for the whole colony. */
const A_LIST = /^only people (listed in the allotment|on (the .*(lists?|register)|whom .* tax was paid))$/;
/** A province, a town or one owner's people: not all of the place, nor a list of all, nor its men, nor a people beside the colony. */
const isDistrict = (fact: { scope: string }): boolean => isPart(fact) && !A_LIST.test(fact.scope) && fact.scope !== 'only men' && !OWN_LAND.test(fact.scope);
/** The name of a province, a parish or some towns. A people or a list is no part of the land. */
const OF_LAND = /^only (the (North|South|East|West) province|the parish of .*|Santiago.*|Puerto Príncipe|New Providence and Eleuthera|Tortuga, Port Margot and Léogane|Essequibo and Demerara)$/;
const questionOf = (fact: MapFact): string => JSON.stringify([fact.place, fact.metric, fact.group, fact.basis, OWN_LAND.test(fact.scope) ? fact.scope : '']);

const touches = (row: Break, mark: MapFact | MapFlow): boolean =>
  (row.items ? row.items.includes(mark.id) : placesOf(mark).some((place) => row.places.includes(place)) && (row.groups === undefined || (!isFlow(mark) && row.groups.includes(mark.group))));
/** True when a break lies between a figure's own years and the year. */
const isCut = (mark: MapFact | MapFlow, year: number): boolean =>
  inputs.breaks.some((row) => touches(row, mark) && ((own(mark)[1] < row.year && row.year <= year) || (year < row.year && row.year <= own(mark)[0])));

/** Every count of people that the rulebook lets the atlas use, whether the map shows it or not. */
interface Count { id: string; place: string; group: string; basis: string; scope: string; years: Span; range: Span }
const counts: Count[] = [...inputs.sorted.keys()].flatMap((id) => inputs.dossiers.get(id)!.observations).flatMap((item) => {
  const rule = factRules.get(item.id);
  if (!rule || rule.rule === 'never' || rule.series !== 'population' || inputs.rules.binding[item.id]?.rule === 'own_page') return [];
  const years: Span = [Math.min(item.from ?? item.year, item.year), Math.max(item.to ?? item.period_end ?? item.year, item.year)];
  return [{ id: item.id, place: rule.place, group: item.group, basis: rule.basis, scope: rule.scope, years, range: [item.low ?? item.value ?? 0, item.high ?? item.value ?? 0] }];
});
const apart = (a: Span, b: Span): number => Math.max(a[0] - b[1], b[0] - a[1], 0);

describe('1. the nearer figure wins', () => {
  it('carries no figure past the middle between its year and that of another for the same people and place', () => {
    const wrong: string[] = [];
    for (const question of new Set(out.factsMap.map(questionOf))) {
      const figures = out.factsMap.filter((fact) => questionOf(fact) === question);
      for (const shown of figures) {
        for (const year of YEARS.filter((y) => inside(y, shown.drawn) && gap(shown, y) > 0)) {
          // A part of the place, such as one province, never takes a year from a figure for all of it.
          const nearer = figures.filter((other) => other !== shown && gap(other, year) < gap(shown, year) && !isCut(other, year) && (isPart(shown) || !isPart(other)));
          if (nearer.length > 0) wrong.push(`${year}: ${shown.id}, not ${nearer.map(({ id }) => id).join(' or ')}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  /** Returns for a group of islands that print a number for each island, read one by one in the dossiers. */
  const LEEWARDS = ['antigua', 'montserrat', 'nevis', 'st_kitts'];
  const DANISH = ['st_croix', 'st_john', 'st_thomas'];
  const TOLD: Record<string, string[]> = {
    'leeward_islands/obs/001': LEEWARDS, 'leeward_islands/obs/004': LEEWARDS, 'leeward_islands/obs/005': LEEWARDS, 'leeward_islands/obs/006': LEEWARDS,
    'leeward_islands/obs/007': LEEWARDS, 'leeward_islands/obs/010': LEEWARDS, 'leeward_islands/obs/011': LEEWARDS, 'danish_west_indies/obs/001': DANISH,
    'danish_west_indies/obs/002': DANISH, 'danish_west_indies/obs/009': DANISH, 'danish_west_indies/obs/010': DANISH, 'danish_west_indies/obs/049': DANISH,
    'danish_west_indies/obs/050': DANISH, 'danish_west_indies/obs/051': DANISH,
  };

  it('counts as nearer a figure that stands in a return for a wider group', () => {
    const wrong = Object.entries(TOLD).flatMap(([id, islands]) => {
      const region = byId.get(id) as MapFact | undefined;
      if (!region) return [];
      return out.factsMap.filter((fact) => islands.includes(fact.place) && fact.metric === region.metric && fact.group === region.group && fact.basis === region.basis)
        .flatMap((fact) => YEARS.filter((year) => inside(year, fact.drawn) && gap(region, year) < gap(fact, year)).map((year) => `${year}: ${fact.id}, not ${id}`));
    });
    expect(Object.keys(TOLD).filter((id) => byId.has(id)).length).toBeGreaterThan(10);
    expect(wrong).toEqual([]);
  });

  it('does not draw the enslaved people of Antigua, Nevis and Montserrat of 1678 in the years of the return of 1672', () => {
    // Antigua 570, Nevis 1,739 and Montserrat 523 in 1672. The year 1675 is as near to either.
    for (const [id, place] of [['leeward_islands/obs/023', 'antigua'], ['leeward_islands/obs/019', 'nevis'], ['leeward_islands/obs/021', 'montserrat']] as const) {
      expect(byId.get(id)).toMatchObject({ place, group: 'african_enslaved', year: 1678 });
      expect([id, YEARS.filter((year) => year < 1675 && inside(year, drawnOf(id)))]).toEqual([id, []]);
      expect(inside(1678, drawnOf(id))).toBe(true);
    }
    expect(YEARS.filter((year) => year >= 1667 && year <= 1674 && !inside(year, drawnOf('leeward_islands/obs/001')))).toEqual([]);
  });

  it('gives a year that is as near to a read figure as to an unread one to the read one', () => {
    const wrong = out.factsMap.filter((fact) => fact.unread).flatMap((fact) => YEARS.filter((year) => inside(year, fact.drawn) && gap(fact, year) > 0).flatMap((year) =>
      out.factsMap.filter((other) => questionOf(other) === questionOf(fact) && !other.unread && !isPart(other) && gap(other, year) === gap(fact, year) && !isCut(other, year)).map(({ id }) => `${year}: ${fact.id}, not ${id}`)));
    expect(out.factsMap.some((fact) => fact.unread && fact.drawn.length > 0)).toBe(true);
    expect(wrong).toEqual([]);
  });
});

describe('figures carried from different years to one place', () => {
  const least = ({ value, low }: MapFact): number => low ?? value ?? 0;
  const most = ({ value, high }: MapFact): number => high ?? value ?? Infinity;

  it('never shows a group larger than everybody at its place, nor groups that come to a tenth more than everybody', () => {
    const wrong: string[] = [];
    for (const total of out.factsMap.filter((fact) => fact.group === 'total' && fact.basis === 'people' && !isPart(fact))) {
      for (const year of YEARS.filter((y) => inside(y, total.drawn))) {
        const groups = out.factsMap.filter((fact) => fact.place === total.place && fact.basis === 'people' && fact.metric === total.metric && inside(year, fact.drawn) && !OWN_LAND.test(fact.scope));
        // Free people of colour are not in a total of white and enslaved people alone.
        const counted = groups.filter((fact) => ['european', 'african_enslaved', 'african_free'].includes(fact.group) && !(fact.group === 'african_free' && total.scope === 'only white and enslaved people'));
        if ([total, ...counted].every((fact) => gap(fact, year) === 0)) continue;
        if (counted.some((fact) => least(fact) > most(total)) || counted.reduce((sum, fact) => sum + least(fact), 0) > most(total) * 1.1) wrong.push(`${year}: ${total.id} and ${counted.map(({ id }) => id).join()}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('carries the groups of one return together, so that Puerto Rico never seems to have had no free people of colour', () => {
    const inPuertoRico = (group: string): MapFact[] => out.factsMap.filter((fact) => fact.place === 'puerto_rico' && fact.group === group && fact.basis === 'people' && !isPart(fact) && fact.year > 1770);
    const wrong = YEARS.filter((year) => {
      const [white, enslaved, free] = ['european', 'african_enslaved', 'african_free'].map((group) => inPuertoRico(group).filter((fact) => inside(year, fact.drawn)).map((fact) => fact.year));
      return white?.join() !== free?.join() || enslaved?.join() !== free?.join();
    });
    // From 1765 to 1770 the enslaved people of the count of 1765 stand beside all its free people.
    expect(wrong.filter((year) => year > 1770)).toEqual([]);
    expect(inPuertoRico('african_free').length).toBeGreaterThan(2);
  });

  it('carries no group of a return to a year in which a figure for a wider place holds another of its groups and shows this one too', () => {
    const whole = out.factsMap.filter((fact) => fact.metric === 'population' && fact.basis === 'people' && fact.group !== 'total' && !OWN_LAND.test(fact.scope));
    const isSame = (a: string, b: string): boolean => a === b || (a.startsWith('african_') && b.startsWith('african_') && [a, b].includes('african_all'));
    const missing = whole.flatMap((shown) => {
      const others = whole.filter((fact) => fact.place === shown.place && own(fact).join() === own(shown).join() && !isSame(fact.group, shown.group));
      const wider = whole.filter((fact) => fact.place !== shown.place && regionsOf(shown.place).has(fact.place));
      return YEARS.filter((year) => gap(shown, year) > 0 && inside(year, shown.drawn)).flatMap((year) => {
        const above = wider.filter((fact) => inside(year, fact.drawn));
        return others.filter((other) => !whole.some((fact) => fact.place === shown.place && isSame(fact.group, other.group) && inside(year, fact.drawn))
          && above.some((fact) => isSame(fact.group, other.group) && above.some((beside) => beside.place === fact.place && beside.group === shown.group)))
          .map((other) => `${year}: ${shown.id} without ${other.id}`);
      });
    });
    expect(missing).toEqual([]);
    // Grenada's numbers for 1763 have Carriacou in them, so the 92 white and the 107 Black people of Carriacou in 1750 stop in one year.
    expect(['074', '075'].map((id) => drawnOf(`ceded_islands/obs/${id}`))).toEqual([[[1738, 1758]], [[1738, 1758]]]);
  });

  /** A total goes with the count of the enslaved in its own return, or with the nearest one in time where that has none. */
  const goesWith = (total: Count, enslaved: Count): boolean => {
    const isBetween = (row: Break, other: Count): boolean => (total.years[1] < row.year) !== (other.years[1] < row.year);
    const cuts = (row: Break, count: Count): boolean => (row.items ? row.items.includes(count.id) : row.places.includes(count.place) && (row.groups?.includes(count.group) ?? true));
    const same = counts.filter((other) => other.place === enslaved.place && other.group === enslaved.group && other.basis === 'people' && !isPart(other)
      && !inputs.breaks.some((row) => isBetween(row, other) && (cuts(row, total) || cuts(row, other))));
    const nearest = Math.min(...same.map((other) => apart(other.years, total.years)));
    return same.some((other) => apart(other.years, total.years) === nearest && apart(other.range, enslaved.range) <= total.range[1] * 0.1 + 1);
  };

  it('stands no total beside a count of the enslaved that does not go with it, as if the rest had been free people', () => {
    const count = new Map(counts.map((one) => [one.id, one]));
    const whole = out.factsMap.filter((fact) => fact.metric === 'population' && fact.basis === 'people' && !isPart(fact));
    const pairs = whole.filter(({ group }) => group === 'total').flatMap((total) => whole
      .filter((fact) => fact.place === total.place && ['african_enslaved', 'african_all'].includes(fact.group) && YEARS.some((year) => inside(year, total.drawn) && inside(year, fact.drawn)))
      .map((fact) => [total, fact] as const));
    expect(pairs.length).toBeGreaterThan(20);
    expect(pairs.filter(([total, fact]) => !goesWith(count.get(total.id)!, count.get(fact.id)!)).map(([total, fact]) => `${total.id} and ${fact.id}`)).toEqual([]);
  });

  it('never shows the 10,200 people of St Croix in 1755 beside the few enslaved of the years before, nor those of Tobago in 1791 beside 1771', () => {
    const together = (a: string, b: string): number[] => YEARS.filter((year) => inside(year, drawnOf(a)) && inside(year, drawnOf(b)));
    expect(YEARS.filter((year) => year < 1755 && inside(year, drawnOf('danish_west_indies/obs/061')))).toEqual([]);
    expect(['031', '032', '059'].map((id) => drawnOf(`danish_west_indies/obs/${id}`).length > 0)).toEqual([true, true, true]);
    expect(together('ceded_islands/obs/048', 'ceded_islands/obs/062')).toEqual([]);
    expect([drawnOf('ceded_islands/obs/048').length, drawnOf('ceded_islands/obs/062').length]).toEqual([1, 1]);
  });

  it('keeps the census of Santo Domingo of 1782-83 on the map to 1794, with the enslaved people reckoned in 1785, and no plea in its place', () => {
    // 60,962 people and 12,000 to 14,000 of them enslaved: no other count of the enslaved lies nearer to this census.
    expect(drawnOf('santo_domingo/obs/053')).toEqual([[1777, 1794]]);
    expect(inside(1790, drawnOf('santo_domingo/obs/052'))).toBe(true);
    expect(drawnOf('santo_domingo/obs/026')).toEqual([]);
  });

  it('carries no total to a year for which the white and the enslaved people were both counted nearer', () => {
    const wrong = out.factsMap.filter((fact) => fact.group === 'total' && fact.basis === 'people').flatMap((total) => YEARS.filter((year) => inside(year, total.drawn) && gap(total, year) > 0
      && ['european', 'african_enslaved'].every((group) => out.factsMap.some((fact) => fact.place === total.place && fact.basis === 'people' && fact.group === group && inside(year, fact.drawn) && gap(fact, year) < gap(total, year)))).map((year) => `${year}: ${total.id}`));
    expect(wrong).toEqual([]);
  });
});

describe('2 and 5. nothing is carried across a break', () => {
  it('draws no figure and no line on the other side of a break', () => {
    const crossed = marks.flatMap((mark) => YEARS.filter((year) => inside(year, mark.drawn) && gap(mark, year) > 0 && isCut(mark, year)).map((year) => `${mark.id} in ${year}`));
    expect(crossed).toEqual([]);
  });

  const first = (id: string): number => Math.min(...drawnOf(id).map(([from]) => from));
  const last = (id: string): number => Math.max(...drawnOf(id).map(([, to]) => to));

  it.each<[string, { until?: [number, string[]]; from?: [number, string[]] }]>([
    ['the English conquest of Jamaica', { until: [1655, ['jamaica/obs/006', 'jamaica/obs/007']], from: [1656, ['jamaica/obs/008', 'jamaica/obs/009']] }],
    ['the English driven from St Kitts in 1689', { until: [1688, ['leeward_islands/obs/016', 'leeward_islands/obs/017']] }],
    ['the end of slavery on Guadeloupe and its return', { until: [1793, ['martinique_guadeloupe/obs/031', 'martinique_guadeloupe/obs/038', 'martinique_guadeloupe/obs/042']], from: [1802, ['martinique_guadeloupe/obs/032', 'martinique_guadeloupe/obs/043']] }],
    ['the revolution in Saint-Domingue', { until: [1791, ['saint_domingue/obs/020', 'saint_domingue/obs/021', 'saint_domingue/obs/022', 'saint_domingue/obs/027']] }],
    ['the end of Nanny Town', { until: [1733, ['maroons/obs/023']] }],
    ['the founding of Santiago del Príncipe', { from: [1597, ['maroons/obs/009']] }],
    ['the rising of Miguel', { until: [1553, ['maroons/obs/002']], from: [1553, ['maroons/obs/002']] }],
    ['the Garifuna shipped from St Vincent', { until: [1796, ['ceded_islands/obs/083']] }],
    ['the people of Trelawny Town shipped from Jamaica', { until: [1795, ['maroons/obs/043']] }],
    ['the raids on the Lucayans', { from: [1508, ['taino_kalinago/flw/001']], until: [1520, ['taino_kalinago/flw/001']] }],
    ['the Royal Company of Havana, ordered in December 1740', { from: [1740, ['cuba/flw/016']], until: [1760, ['cuba/flw/016']] }],
    ['the British in Demerara from April 1796', { from: [1796, ['guianas/flw/008', 'guianas/flw/009']], until: [1795, ['guianas/flw/006', 'guianas/flw/007']] }],
    ['the American war, in which planters of Saint-Domingue sold people on', { from: [1778, ['flow_slave_trade/flw/004']], until: [1783, ['flow_slave_trade/flw/004']] }],
  ])('stops at %s', (_, { until, from }) => {
    for (const id of [...until?.[1] ?? [], ...from?.[1] ?? []]) expect([id, drawnOf(id).length > 0]).toEqual([id, true]);
    for (const id of until?.[1] ?? []) expect([id, last(id) <= until![0]]).toEqual([id, true]);
    for (const id of from?.[1] ?? []) expect([id, first(id) >= from![0]]).toEqual([id, true]);
  });

  it('draws nobody as enslaved where slavery had ended in law', () => {
    const enslaved = out.factsMap.filter((fact) => fact.group === 'african_enslaved');
    const drawn = (place: string, years: Span) => enslaved.filter((fact) => fact.place === place && YEARS.some((year) => inside(year, [years]) && inside(year, fact.drawn))).map(({ id }) => id);
    expect(drawn('saint_domingue', [1794, 1804])).toEqual([]);
    expect(drawn('guadeloupe', [1795, 1801])).toEqual([]);
  });

  it('does not cut the people of Grenada in 1763, for a change of flag alone is no break', () => {
    const across = out.factsMap.filter((fact) => fact.place === 'grenada' && isPeople(fact) && inside(1762, fact.drawn) && inside(1763, fact.drawn));
    expect(across.length).toBeGreaterThan(0);
  });
});

describe('curation/breaks.json', () => {
  const dossiers = [...inputs.dossiers.values()];
  const known: BreakKeys = {
    items: new Set(dossiers.flatMap((d) => [...d.observations, ...d.flows].map(({ id }) => id))),
    groups: new Set(dossiers.flatMap((d) => d.observations.map(({ group }) => group))),
    places: new Set(inputs.places.map(({ id }) => id)),
    sources: new Set([
      ...dossiers.flatMap((d) => [d.observations, d.flows, d.economy, d.life, d.relations, d.events].flat().map(({ id }) => id)),
      ...dossiers.flatMap((d) => d.sources.map(({ id }) => `${d.id}/${id}`)),
      ...inputs.transfers.map(({ id }) => `transfer/${id}`),
      ...inputs.holdings.map(({ area, from }) => `holding/${area}-${from}`),
    ]),
  };

  it('has rows without a fault, each with a source that exists', () => {
    expect(inputs.breaks.length).toBeGreaterThan(50);
    expect(breakFaults(inputs.breaks, known)).toEqual([]);
  });

  it('has no row that changes nothing', () => {
    const marksOf = (breaks: Break[]): (MapFact | MapFlow)[] => {
      const { factsMap, flows } = compile({ ...inputs, breaks });
      return [...factsMap, ...flows.flows];
    };
    const without = marksOf([]);
    const crosses = (row: Break, mark: MapFact | MapFlow): boolean => {
      const [from, to] = own(mark);
      return (to < row.year && mark.drawn.some(([, end]) => end >= row.year)) || (from >= row.year && mark.drawn.some(([start]) => start < row.year));
    };
    const changes = (row: Break, seen: (MapFact | MapFlow)[]): boolean => seen.some((mark) => touches(row, mark) && crosses(row, mark));
    // Without any break, some figure that the row touches would stand on the wrong side of its year; or it would without this row alone, where
    // another break makes room for it.
    const idle = inputs.breaks.filter((row) => !changes(row, without) && !changes(row, marksOf(inputs.breaks.filter((other) => other !== row))));
    expect(idle.map((row) => `${row.places.join()} ${row.year}`)).toEqual([]);
    // Each figure that a row names lies near enough to be carried across its year, by itself or when the others in the row are held back.
    const near = (row: Break, mark: MapFact | MapFlow): boolean => (own(mark)[1] < row.year ? own(mark)[1] + 12 >= row.year : own(mark)[0] >= row.year && own(mark)[0] - 12 < row.year);
    const isNear = (row: Break, id: string, seen: (MapFact | MapFlow)[]): boolean => seen.some((mark) => mark.id === id && near(row, mark));
    const withoutItem = (row: Break, id: string): Break[] => inputs.breaks.map((other) => (other === row ? { ...row, items: row.items?.filter((item) => item !== id) } : other));
    const far = inputs.breaks.flatMap((row) => (row.items ?? []).filter((id) => !isNear(row, id, without) && !isNear(row, id, marks) && !isNear(row, id, marksOf(withoutItem(row, id)))).map((id) => `${row.places.join()} ${row.year}: ${id}`));
    expect(far).toEqual([]);
  }, 60_000);

  const row = (changes: Partial<Break> = {}): Break => ({ places: ['jamaica'], year: 1655, what: 'An English army took the island.', source: 'jamaica/evt/003', ...changes });

  it('passes a plain row', () => {
    expect(breakFaults([row(), row({ year: 1734, items: ['maroons/obs/023'] })], known)).toEqual([]);
  });

  it.each<[string, Break[], RegExp]>([
    ['a source that does not exist', [row({ source: 'jamaica/evt/999' })], /its source "jamaica\/evt\/999" does not exist/],
    ['no place', [row({ places: [] })], /it names no place/],
    ['a place that is not on the map', [row({ places: ['atlantis'] })], /"atlantis" is no place/],
    ['a year outside the atlas', [row({ year: 1492 })], /from 1493 to 1804/],
    ['a group that nobody counts', [row({ groups: ['settlers'] })], /no figure counts the group "settlers"/],
    ['an item that does not exist', [row({ items: ['jamaica/obs/999'] })], /"jamaica\/obs\/999" is no observation or flow/],
    ['an empty list', [row({ items: [] })], /leave the field out/],
    ['groups and items together', [row({ groups: ['european'], items: ['jamaica/obs/006'] })], /not both/],
    ['two sentences', [row({ what: 'An army came. It took the island.' })], /must be one sentence/],
    ['an item id in the words', [row({ what: 'See jamaica/evt/003.' })], /names an item id/],
    ['the same break twice', [row(), row()], /stands twice/],
    ['a field too many', [{ ...row(), by: 'someone' } as Break], /unknown field "by"/],
    ['a field left out', [{ places: ['jamaica'], year: 1655, what: 'An English army took the island.' } as Break], /source/],
  ])('catches %s', (_, rows, fault) => {
    expect(breakFaults(rows, known).join('\n')).toMatch(fault);
  });
});

describe('3. a figure stands in its own year', () => {
  const isTown = (place: string | undefined): boolean => inputs.places.some(({ id, kind }) => id === place && kind === 'town');

  /** One district gives its own year to a figure for the whole of its place, which has the same people in it, and one part of the land to any. */
  const standsForAll = (all: MapFact, one: { place: string; group: string; basis: string; scope: string }): boolean =>
    isDistrict(one) && !isPart(all) && all.place === one.place && (all.group === one.group || OF_LAND.test(one.scope)) && all.basis === one.basis;

  it('never lets one district stand for a whole colony that has a figure within reach', () => {
    const wrong = out.factsMap.filter((fact) => isPeople(fact) && isDistrict(fact)).flatMap((fact) => YEARS.filter((year) => inside(year, fact.drawn)
      && out.factsMap.some((all) => standsForAll(all, fact) && gap(all, year) <= 12 && !isCut(all, year))).map((year) => `${year}: ${fact.id}`));
    expect(wrong).toEqual([]);
    const total = (place: string, group: string, years: number[]) => years.map((year) => out.factsMap.filter((fact) => fact.place === place && fact.group === group && fact.basis === 'people' && fact.scope === 'whole' && inside(year, fact.drawn)).length);
    // The South province of Saint-Domingue in 1751 and 1775, Puerto Príncipe on Cuba in 1745, and Santiago in Santo Domingo.
    expect(total('saint_domingue', 'african_enslaved', [1750, 1751, 1752, 1774, 1775, 1776])).toEqual([1, 1, 1, 1, 1, 1]);
    expect(total('cuba', 'total', [1744, 1745, 1746])).toEqual([1, 1, 1]);
    expect(total('santo_domingo', 'total', [1723, 1724, 1725, 1763, 1764, 1765, 1788, 1789, 1790])).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it('never puts the people of one district beside a count of the whole colony', () => {
    const people = out.factsMap.filter((fact) => fact.basis === 'people');
    expect(people.filter(({ scope }) => OF_LAND.test(scope)).length).toBeGreaterThan(0);
    const wrong = people.filter(({ scope }) => OF_LAND.test(scope)).flatMap((one) => people.filter((all) => all.place === one.place && !isPart(all))
      .flatMap((all) => YEARS.filter((year) => inside(year, one.drawn) && inside(year, all.drawn)).map((year) => `${year}: ${one.id} beside ${all.id}`)));
    expect(wrong).toEqual([]);
    // White people of the South province of Saint-Domingue, 3,445 in 1730 and 3,084 in 1751, beside everyone enslaved in the colony.
    for (const id of ['saint_domingue/obs/037', 'saint_domingue/obs/038', 'saint_domingue/obs/040']) expect(drawnOf(id), id).toEqual([]);
  });

  it('carries the goods of whole countries outwards from the years in which they stand, and none that its own year does not show', () => {
    const goods = out.factsMap.filter((fact) => fact.basis === 'not_people');
    // The average of several years may give all of them to the single years.
    const astray = goods.filter((fact) => fact.years === undefined && !inside(fact.year, fact.drawn));
    expect(astray.map(({ id }) => id)).toEqual([]);
    // Raw sugar sent out again from England in 1753.
    expect(byId.get('flow_sugar/obs/012')).toMatchObject({ place: 'england', year: 1753 });
    expect([1752, 1753, 1754].map((year) => inside(year, drawnOf('flow_sugar/obs/012')))).toEqual([true, true, true]);
    // England's imports of 1700 are in the yearly table, which has that year's line.
    expect(drawnOf('flow_sugar/obs/001')).toEqual([]);
  });

  it('draws the coffee of Jamaica in 1793 and the Jamaican Maroons in 1739', () => {
    expect(inside(1793, drawnOf('jamaica/obs/044'))).toBe(true);
    expect(byId.get('jamaica/obs/044')).toMatchObject({ metric: 'coffee_exported', year: 1793 });
    expect(inside(1739, drawnOf('maroons/obs/025'))).toBe(true);
    expect(byId.get('maroons/obs/025')).toMatchObject({ place: 'jamaica', scope: 'only the Maroon towns', year: 1739 });
  });

  it('draws St Croix in 1793, though the return of the three islands of 1794 takes in the same count', () => {
    expect(byId.get('danish_west_indies/obs/055')).toMatchObject({ place: 'st_croix', year: 1793, drawn: [[1793, 1793]] });
  });

  it('leaves its own year only to a record that counts the same people or goods', () => {
    const missing = marks.flatMap((mark) => YEARS.filter((year) => gap(mark, year) === 0 && !inside(year, mark.drawn)).map((year) => ({ mark, year })));
    const isExplained = ({ mark, year }: { mark: MapFact | MapFlow; year: number }): boolean => marks.some((other) => {
      if (other === mark || !inside(year, other.drawn)) return false;
      // The figure that holds these people is of that very year, or counts the same place or the colony of this town.
      if (isLinked(mark.id, other.id) && (!isPeople(mark) || gap(other, year) === 0 || placesOf(other)[0] === placesOf(mark)[0] || isTown(placesOf(mark)[0]))) return true;
      const meets = placesOf(mark).slice(0, 1).some((place) => placesOf(other).some((second) => isNested(place, second)));
      // Another count of that very year for the same place or its region.
      if (gap(other, year) === 0 && meets && isFlow(mark) === isFlow(other)) return true;
      // Goods that a line carries.
      return !isPeople(mark) && isFlow(other) && meets;
    });
    expect(missing.filter((one) => !isExplained(one)).map(({ mark, year }) => `${year} ${mark.id}`)).toEqual([]);
  });

  it('keeps off the map no count of people but for one that holds them or is of the same year', () => {
    const LIVING = ['population', 'fighting_men', 'tributaries', 'households'];
    const items = new Map([...inputs.sorted.keys()].flatMap((id) => inputs.dossiers.get(id)!.observations.map((o) => [o.id, o] as const)));
    const never = [...factRules].filter(([id, rule]) => {
      const { year = 0 } = items.get(id) ?? {};
      return rule.rule !== 'never' && LIVING.includes(rule.series ?? '') && year >= 1492 && year <= 1804 && !byId.has(id) && inputs.rules.binding[id]?.rule !== 'own_page';
    }).map(([id, rule]) => ({ id, place: rule.place, year: items.get(id)!.year as number, group: items.get(id)!.group, basis: rule.basis, scope: rule.scope }));
    expect(never.length).toBeGreaterThan(5);
    const unexplained = never.filter(({ id, place, year, group, basis, scope }) => !out.factsMap.some((other) => inside(year, other.drawn)
      && (isLinked(id, other.id) || (gap(other, year) === 0 && other.basis === basis && isNested(place, other.place)) || standsForAll(other, { place, group, basis, scope }))));
    expect(unexplained.map(({ id }) => id)).toEqual([]);
  });
});

describe('4. nobody is there twice', () => {
  const towns = ['trelawny_town', 'charles_town_maroons', 'accompong', 'moore_town'];
  /** Which bands or peoples each figure for a people outside the colony counts, by its place and scope. A place of its own is its own people. */
  const BANDS: Record<string, string[]> = {
    'jamaica: only the Maroon towns': [...towns, 'Nanny Town', 'Guy\'s Town'],
    'jamaica: only Nanny Town': ['Nanny Town'],
    'jamaica: only Guy\'s Town': ['Guy\'s Town'],
    'jamaica: only Maroons in the eastern mountains': ['moore_town', 'charles_town_maroons', 'Nanny Town', 'Guy\'s Town'],
    'suriname: only the Ndyuka and Saramaka Maroons': ['ndyuka', 'saramaka'],
    'suriname: only the Boucou and Musinga Maroons': ['Boucou', 'Musinga'],
    'suriname: only Maroons at peace with the colony': ['ndyuka', 'saramaka', 'Boucou', 'Musinga'],
    'st_vincent: only the Garifuna': ['Garifuna'],
    'st_vincent: only Garifuna in arms when France took the island': ['Garifuna'],
    'st_vincent: only the Kalinago': ['kalinago'],
    'cayenne: only Native people of the interior': ['the interior of Cayenne'],
    'santo_domingo: only one Maroon settlement in the mountains': ['a settlement of Santo Domingo'],
  };
  const nations = new Set(inputs.places.filter(({ kind }) => kind === 'nation').map(({ id }) => id));
  const outside = out.factsMap.filter((fact) => isPeople(fact) && (nations.has(fact.place) || OWN_LAND.test(fact.scope)));
  const bandsOf = (fact: MapFact): string[] => (nations.has(fact.place) ? [fact.place] : BANDS[`${fact.place}: ${fact.scope}`] ?? []);

  it('knows which people each figure for Maroons, Garifuna and Kalinago counts', () => {
    expect(outside.length).toBeGreaterThan(30);
    expect(outside.filter((fact) => bandsOf(fact).length === 0).map((fact) => `${fact.id}: ${fact.place}: ${fact.scope}`)).toEqual([]);
  });

  it('never draws a town, a band or a people beside a figure that holds it', () => {
    const twice = outside.flatMap((a, i) => outside.slice(i + 1).filter((b) => a.basis === b.basis && bandsOf(a).some((band) => bandsOf(b).includes(band))
      && YEARS.some((year) => inside(year, a.drawn) && inside(year, b.drawn))).map((b) => `${a.id} and ${b.id}`));
    expect(twice).toEqual([]);
  });

  it('draws the four Maroon towns of 1749 or all Jamaican Maroons, and the Ndyuka or the Ndyuka with the Saramaka', () => {
    const [all, four] = ['maroons/obs/025', ['maroons/obs/027', 'maroons/obs/028', 'maroons/obs/029', 'maroons/obs/030']] as const;
    expect(four.map((id) => (byId.get(id) as MapFact).place).sort()).toEqual([...towns].sort());
    for (const id of four) {
      expect([id, inside(1749, drawnOf(id))]).toEqual([id, true]);
      expect([id, YEARS.filter((year) => inside(year, drawnOf(id)) && inside(year, drawnOf(all)))]).toEqual([id, []]);
    }
    const [ndyuka, both] = ['maroons/obs/034', 'maroons/obs/035'];
    expect([inside(1757, drawnOf(ndyuka)), inside(1760, drawnOf(both))]).toEqual([true, true]);
    expect(YEARS.filter((year) => inside(year, drawnOf(ndyuka)) && inside(year, drawnOf(both)))).toEqual([]);
  });

  it('never draws together two records that curation links as one, or as a whole and its part', () => {
    const people = out.factsMap.filter(isPeople);
    // The enslaved people of an island and everyone on it are two answers to two questions, and the map shows them as groups of one place.
    const twice = people.flatMap((a, i) => people.slice(i + 1).filter((b) => (a.place !== b.place || a.group === b.group) && isLinked(a.id, b.id)
      && YEARS.some((year) => inside(year, a.drawn) && inside(year, b.drawn))).map((b) => `${a.id} and ${b.id}`));
    expect(twice).toEqual([]);
  });
});

describe('5. a line runs only while its trade did', () => {
  it('never runs before both of its places are there, nor after one is gone, but in its own years', () => {
    const active = new Map(inputs.places.map((place) => [place.id, place.active]));
    const astray = out.flows.flows.flatMap((flow) => YEARS.filter((year) => inside(year, flow.drawn) && gap(flow, year) > 0 && [flow.from, flow.to].some((id) => active.has(id) && !inside(year, [active.get(id)!]))).map((year) => `${flow.id} in ${year}`));
    expect(astray).toEqual([]);
  });

  /** The map with every figure for goods struck out, which readers do not see on it. */
  const linesAlone = (): Map<string, MapFlow> => {
    const sorted = new Map([...inputs.sorted].map(([id, file]) => [id, { ...file, facts: Object.fromEntries(Object.entries(file.facts).map(([item, rule]) => [item, rule.basis === 'not_people' ? { ...rule, rule: 'never' as const } : rule])) }]));
    return new Map(compile({ ...inputs, sorted }).flows.flows.map((flow) => [flow.id, flow]));
  };

  it('gives no year of a line to a figure for goods, which the map does not draw, unless that shows the line to be more than twice too large', () => {
    const alone = linesAlone();
    const perYear = (flow: MapFlow): number => (flow.low ?? flow.value ?? 0) / (flow.per === 'period' ? flow.yearTo - flow.yearFrom + 1 : 1);
    const lost = [...alone.values()].flatMap((flow) => YEARS.filter((year) => inside(year, flow.drawn) && !inside(year, drawnOf(flow.id))).map((year) => ({ flow, year })));
    const unexplained = lost.filter(({ flow, year }) => !out.factsMap.some((fact) => fact.basis === 'not_people' && fact.place === flow.from && [`${flow.good}_exported`, `${flow.good}_made`].includes(fact.metric) && fact.unit === flow.unit
      && gap(fact, year) < gap(flow, year) && perYear(flow) > 2 * (fact.high ?? fact.value ?? Infinity)));
    expect(unexplained.map(({ flow, year }) => `${year} ${flow.id}`)).toEqual([]);
    // Jamaica sent England 16,711,591 lb of coffee in 1802, but only 3,983,576 lb left the island in 1793. Saint-Domingue sent France
    // 68,151,180 French lb in 1788, and grew 15,600,000 in 1767.
    expect([...new Set(lost.map(({ flow }) => flow.id))]).toEqual(['jamaica/flw/013', 'saint_domingue/flw/011']);
  }, 30_000);

  it('draws the sugar of Jamaica, Suriname, Barbados and Cuba in years where only a figure for goods is nearer', () => {
    const draws = (from: string, year: number): boolean => out.flows.flows.some((flow) => flow.good === 'sugar' && flow.from === from && flow.leg === 'first' && inside(year, flow.drawn));
    for (const [from, years] of [['jamaica', [1793, 1798]], ['suriname', [1718, 1727, 1740, 1747, 1775, 1786]], ['barbados', [1780, 1786]], ['cuba', [1793, 1802]]] as const) {
      for (const year of years) expect([from, year, draws(from, year)]).toEqual([from, year, true]);
    }
  });

  it('never lets a few people carried from another year pass for everyone, where a total of the place stands', () => {
    // 2,302 Native people of 1787 stood alone beside the 115,557 people of 1792.
    expect(inside(1795, drawnOf('puerto_rico_trinidad/obs/053'))).toBe(false);
    expect(inside(1793, drawnOf('puerto_rico_trinidad/obs/053'))).toBe(true);
    const people = marks.filter(isPeople).filter(({ basis, metric, scope }) => basis === 'people' && metric === 'population' && !/Maroon|of the interior/.test(scope));
    const few = YEARS.flatMap((year) => people.filter((total) => total.group === 'total' && !total.scope.startsWith('only ') && inside(year, total.drawn)).flatMap((total) => {
      const groups = people.filter((mark) => mark.place === total.place && mark.group !== 'total' && inside(year, mark.drawn));
      const all = groups.reduce((sum, { high, value }) => sum + (high ?? value ?? 0), 0);
      return groups.length > 0 && groups.every((mark) => gap(mark, year) > 0 && mark.year !== total.year) && all * 10 < (total.low ?? total.value ?? 0) ? [`${total.place} ${year}`] : [];
    }));
    expect(few).toEqual([]);
  });

  it('gives a year to the line whose own years are nearer, among those of one trade', () => {
    const wrong = out.flows.flows.flatMap((flow) => YEARS.filter((year) => inside(year, flow.drawn) && gap(flow, year) > 0).flatMap((year) =>
      out.flows.flows.filter((other) => other !== flow && other.overlap === flow.overlap && other.per !== 'once' && !other.id.includes('/ser/') && gap(other, year) < gap(flow, year) && !isCut(other, year)).map((other) => `${year}: ${flow.id}, not ${other.id}`)));
    expect(wrong).toEqual([]);
  });
});
