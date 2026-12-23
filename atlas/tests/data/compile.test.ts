// Checks what `npm run data` writes against the dossiers and curated tables it was made from. Everything expected here is worked out
// from those files again, not taken from the compiler.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { compile, toFiles, write } from '../../pipeline/compile.ts';
import { load } from '../../pipeline/load.ts';
import type { Entry } from '../../pipeline/load.ts';
import { loadAtlas, loadPlace, loadTrade } from '../../src/data/load.ts';
import type { FullCite, PageData, PageFact, PageFlow, PlaceFile, Span } from '../../src/model/data.ts';
import type { Cite } from '../../src/model/types.ts';

const root = join(import.meta.dirname, '../../..');
const inputs = load(root);
const out = compile(inputs);
const files = toFiles(out);

/** Events that two dossiers tell, and the telling that the map keeps. */
const RETOLD = new Map([
  ['ceded_islands/evt/003', 'martinique_guadeloupe/evt/005'], ['taino_kalinago/evt/008', 'martinique_guadeloupe/evt/005'],
  ['ceded_islands/evt/013', 'taino_kalinago/evt/014'], ['flow_slave_trade/evt/011', 'cuba/evt/010'], ['jamaica/evt/009', 'maroons/evt/010'],
  ['martinique_guadeloupe/evt/006', 'saint_domingue/evt/002'], ['saint_domingue/evt/008', 'maroons/evt/014'],
  ['suriname/evt/009', 'maroons/evt/012'], ['suriname/evt/010', 'maroons/evt/013'],
]);

const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);
const sorted = [...inputs.sorted.values()];
const factRules = new Map(sorted.flatMap((file) => Object.entries(file.facts)));
const flowRules = new Map(sorted.flatMap((file) => Object.entries(file.flows)));
const compiled = [...inputs.sorted.keys()].map((id) => inputs.dossiers.get(id)!);
const observations = new Map(compiled.flatMap((d) => d.observations.map((o) => [o.id, o] as const)));
const movements = new Map(compiled.flatMap((d) => d.flows.map((f) => [f.id, f] as const)));
const listOf = (within: string | string[] | undefined): string[] => [within ?? []].flat();
const page = (id: string): PlaceFile => {
  const found = out.pages.get(id);
  if (!found) throw new Error(`no page ${id}`);
  return found;
};
const everyPage: [string, PageData][] = [...[...out.pages].map(([id, p]) => [`place/${id}`, p] as [string, PageData]), ...[...out.trades].map(([id, t]) => [`trade/${id}`, t] as [string, PageData])];
const withCopies = <T extends { also?: T[] }>(items: T[]): T[] => items.flatMap((item) => [item, ...(item.also ?? [])]);

/** Every item of every dossier, so that a cite can be held against the words it came from. */
const entries = new Map<string, Entry & { text?: string }>([...inputs.dossiers.values()].flatMap((d) =>
  [d.observations, d.flows, d.economy, d.life, d.relations, d.mother_country, d.events, d.primary_quotes].flat().map((item) => [item.id, item as Entry] as const)));

/** Every object in a file that has an `item` and a `verification`, wherever it stands. */
function cites(value: unknown): Cite[] {
  if (Array.isArray(value)) return value.flatMap(cites);
  if (typeof value !== 'object' || value === null) return [];
  const own = 'item' in value && 'verification' in value ? [value as Cite] : [];
  return [...own, ...Object.values(value).flatMap(cites)];
}

const inside = (year: number, spans: Span[]): boolean => spans.some(([from, to]) => from <= year && year <= to);

describe('what may be shown', () => {
  it('leaves out every figure and flow the rulebook rejects', () => {
    const never = [...factRules, ...flowRules].filter(([, judged]) => judged.rule === 'never').map(([id]) => `"${id}"`);
    expect(never.length).toBeGreaterThan(30);
    expect([...files].flatMap(([path, text]) => never.filter((id) => text.includes(id)).map((id) => `${path}: ${id}`))).toEqual([]);
  });

  it('puts every other figure and flow on the page of its place, and changes no number', () => {
    const facts = new Map([...out.pages.values()].flatMap((p) => withCopies(p.facts)).map((f) => [f.id, f]));
    const flows = new Map([...out.pages.values()].flatMap((p) => withCopies(p.flows)).map((f) => [f.id, f]));
    const wrong = <J extends { rule: string; why: string }>(rules: Map<string, J>, shown: Map<string, PageFact | PageFlow>, items: Map<string, { value?: number | null; low?: number | null; high?: number | null }>) =>
      [...rules].filter(([, judged]) => judged.rule !== 'never').filter(([id, judged]) => {
        const [found, item] = [shown.get(id), items.get(id)];
        return !found || !item || found.value !== (item.value ?? null) || found.low !== (item.low ?? undefined) || found.high !== (item.high ?? undefined) || (found.warn ?? '') !== judged.why;
      }).map(([id]) => id);
    expect(wrong(factRules, facts, observations)).toEqual([]);
    expect(wrong(flowRules, flows, movements)).toEqual([]);
  });

  it('gives every fact, flow and other item a cite whose sources are in the same file', () => {
    const bad = everyPage.flatMap(([path, data]) => {
      const sources = new Set(data.sources.map((s) => s.id));
      return cites(data).filter((c) => c.sourceIds.some((id) => !sources.has(id)) || (c.sourceIds.length === 0 && c.verification !== 'recalled')
        || ((c as FullCite).more ?? []).some((m) => m.sourceId !== undefined && !sources.has(m.sourceId))).map((c) => `${path}: ${c.item}`);
    });
    expect(bad).toEqual([]);
    expect(everyPage.every(([, data]) => new Set(data.sources.map((s) => s.id)).size === data.sources.length)).toBe(true);
    expect(everyPage.flatMap(([, data]) => [...data.facts, ...data.flows, ...data.ties, ...data.life, ...data.economy, ...data.motherCountry, ...data.events, ...data.quotes]).filter((x) => !x.cite)).toEqual([]);
  });

  it('keeps the passages behind the map in the page files, one step away', () => {
    const has = (file: string, id: string) => cites(out.pages.get(file)).some((c) => c.item === id && c.sourceIds !== undefined);
    expect(out.factsMap.filter((f) => !has(f.place, f.id)).map((f) => f.id)).toEqual([]);
    const built = new Set(out.places.filter((p) => p.built).map((p) => p.id));
    // In the file of each end that is built, or else of both.
    const ends = ({ from, to }: { from: string; to: string }) => ([from, to].some((id) => built.has(id)) ? [from, to].filter((id) => built.has(id)) : [from, to]);
    expect(out.flows.flows.filter((f) => ends(f).some((id) => !has(id, f.id))).map((f) => f.id)).toEqual([]);
    expect(out.events.filter((e) => e.places.length === 0 || e.places.some((p) => !has(p, e.id))).map((e) => e.id)).toEqual([]);
    expect(out.holdings.rows.flatMap((r) => r.cites.filter((id) => !has(out.holdings.pages[r.area] ?? r.area, id)).map((id) => `${r.area}: ${id}`))).toEqual([]);
    const light = [out.factsMap, out.flows, out.events, out.holdings].flatMap(cites) as FullCite[];
    expect(light.filter((c) => c.evidence !== undefined || c.formula !== undefined || c.more !== undefined)).toEqual([]);
  });

  it('shows what was seen only in a search result, or recalled, with that status on it', () => {
    const all = [...everyPage.flatMap(([, data]) => cites(data)), ...[out.factsMap, out.flows, out.events, out.holdings].flatMap(cites)];
    const mislabelled = all.filter((c) => c.dossier !== 'transfers' && (c.verification !== entries.get(c.item)?.verification || (c.recalledPart === undefined) !== !entries.get(c.item)?.recalled_part));
    expect([...new Set(mislabelled.map((c) => c.item))]).toEqual([]);
    expect(new Set(all.map((c) => c.verification))).toEqual(new Set(['read_in_source', 'search_snippet', 'recalled']));
  });

  it('leaves out quotations that nobody read in the source', () => {
    const quotes = compiled.flatMap((d) => d.primary_quotes);
    const unread = quotes.filter((q) => q.verification !== 'read_in_source').map((q) => q.id);
    expect(unread.length).toBeGreaterThan(0);
    const shown = new Set(everyPage.flatMap(([, data]) => data.quotes.map((q) => q.id)));
    expect(unread.filter((id) => [...files.values()].some((text) => text.includes(`"${id}"`)))).toEqual([]);
    expect(quotes.filter((q) => q.verification === 'read_in_source' && !shown.has(q.id)).map((q) => q.id)).toEqual([]);
  });

  it('never prints our item numbers, file names or working notes to readers', () => {
    const NOT_WORDS = new Set(['id', 'item', 'dossier', 'sourceIds', 'sourceId', 'evidence', 'formula', 'ref', 'url', 'citation', 'overlap', 'holds', 'cites', 'from', 'to', 'place', 'places', 'metric', 'of', 'area', 'group', 'basis', 'good', 'verification', 'partOf', 'pages', 'show', 'parties', 'holder']);
    const words = (value: unknown, key = ''): string[] => {
      if (typeof value === 'string') return NOT_WORDS.has(key) ? [] : [value];
      if (Array.isArray(value)) return value.flatMap((item) => words(item, key));
      if (typeof value !== 'object' || value === null) return [];
      return Object.entries(value).flatMap(([name, item]) => (name === 'pages' ? [] : words(item, name)));
    };
    const slips = [...files].filter(([path]) => path.endsWith('.json')).flatMap(([path, text]) => words(JSON.parse(text)).filter((w) => /\b(obs|flw|evt|rel|eco|life|quo|moc)\/\d|\b[a-z]+_[a-z]+\b/.test(w)).map((w) => `${path}: ${w}`));
    expect(slips).toEqual([]);
    // Words about how the atlas was made. Mend them in curation, or, in a dossier's text, by a line in REWORDED in pipeline/compile.ts.
    const WORKING = /\bdossiers?\b|\bchecker\b|\b(search )?snippets?\b|\bitems?\b|\bseries field\b|\bunder series\b|\bflows?\b|(pounds|quintals|totals) already held|\((recalled|see the (flows|observations)|the \w+ dossier)\b|\bobs\b|\.(json|csv|txt|ts)\b|research\/data|\bfor this project\b|\bsearch digests?\b|\bas an observation\b|\bsee (the )?observations\b|\bin observations\b|\bth(e|is) row (is worked|rests|stops)\b/i;
    // Orders to whoever draws the atlas, which are no use to whoever reads it.
    const ORDERS = /(^|[.?!:;]['’”"]? )(Show|Draw)\b|\bdo not draw\b|\bchart should\b|\bbe charted\b|\bshould (not )?be (shown|drawn)\b|\bas a claim, dashed\b/;
    const said = [...files].filter(([path]) => path.endsWith('.json')).flatMap(([path, text]) => {
      const sources = path === 'holdings.json' || !text.includes('"sources"') ? [] : (JSON.parse(text) as { sources: { citation: string }[] }).sources.map(({ citation }) => citation.replace(/\(castinstone[^)]*\), item \d+|archive\.org item \d+/, ''));
      return [...words(JSON.parse(text)), ...sources].filter((w) => WORKING.test(w) || ORDERS.test(w)).map((w) => `${path}: ${w}`);
    });
    expect([...new Set(said)]).toEqual([]);
    expect([...files].filter(([path, text]) => path.endsWith('.json') && text.includes('coord_note')).map(([path]) => path)).toEqual([]);
    expect(everyPage.flatMap(([path, data]) => cites(data).filter((c) => c.text.trim() === '').map((c) => `${path}: ${c.item}`))).toEqual([]);
    expect(everyPage.flatMap(([, data]) => [...data.facts, ...data.flows]).filter((shown) => /\btables\.\w/.test(shown.cite.formula ?? '')).map(({ id }) => id)).toEqual([]);
  });
});

describe('what the map draws', () => {
  /** Every region that a place lies in. */
  const above = (id: string, seen = new Set<string>()): Set<string> => {
    const up = [inputs.rules.parents.get(id), ...Object.entries(inputs.rules.double_counts.holds).filter(([, held]) => held.includes(id)).map(([region]) => region)];
    for (const next of up) if (next !== undefined && !seen.has(next)) above(next, seen.add(next));
    return seen;
  };

  const rule = (id: string) => factRules.get(id) ?? flowRules.get(id)!;
  const group = (id: string) => observations.get(id)?.group;
  const marks = [...out.factsMap, ...out.flows.flows];
  const means = (name: string, overlap: string | undefined) =>
    overlap !== undefined && (name === overlap || (name.split('-').length === 2 && overlap.startsWith(`${name}-`) && overlap.split('-').length === 3));

  it('never shows two records of one count, or a part beside the whole that holds it', () => {
    const clashes: string[] = [];
    for (const year of YEARS) {
      const drawn = marks.filter((m) => inside(year, m.drawn));
      for (const a of drawn) {
        for (const b of drawn) {
          if (a === b) continue;
          const [ra, rb] = [rule(a.id), rule(b.id)];
          // Enslaved people within the total for their own island are two answers to two questions. The map shows one group at a time.
          const twoGroups = group(a.id) !== undefined && group(b.id) !== undefined && group(a.id) !== group(b.id) && 'place' in ra && 'place' in rb && ra.place === rb.place;
          if ((ra.overlap !== undefined && ra.overlap === rb.overlap) || (!twoGroups && listOf(ra.within).some((name) => means(name, rb.overlap)))) clashes.push(`${year}: ${a.id} and ${b.id}`);
        }
      }
    }
    expect(clashes).toEqual([]);
  });

  /** Nobody says whether Carriacou, counted in 1750, was also in Grenada's count of 1753, so the two may stand side by side. */
  const maybeApart = (a: { place: string; year: number }, b: { place: string; year: number }) =>
    [[a, b], [b, a]].some(([large, small]) => large!.place === 'grenada' && large!.year === 1753 && small!.place === 'carriacou');

  it('never shows a region beside one of its islands, or two figures for one group at one place', () => {
    const clashes = new Set<string>();
    for (const year of YEARS) {
      const drawn = out.factsMap.filter((f) => inside(year, f.drawn));
      for (const a of drawn) {
        for (const b of drawn) {
          if (a.id >= b.id || a.metric !== b.metric || a.group !== b.group || maybeApart(a, b)) continue;
          if (a.place === b.place || above(a.place).has(b.place) || above(b.place).has(a.place)) clashes.add(`${a.id} and ${b.id}`);
        }
      }
    }
    expect([...clashes]).toEqual([]);
  });

  it('never counts someone at an island and again in its group under another name, such as "enslaved" and "everyone"', () => {
    const people = out.factsMap.filter((f) => f.basis !== 'not_people');
    const holdsAll = (all: string, some: string) => all === 'total' || (all === 'african_all' && ['african_enslaved', 'african_free'].includes(some));
    const isTown = (id: string) => inputs.places.find((p) => p.id === id)?.kind === 'town';
    const twice = people.flatMap((region) => people.filter((f) => above(f.place).has(region.place) && f.metric === region.metric && f.basis === region.basis && f.group !== region.group
      // A town's whole people were not all among the enslaved of the colony.
      && (holdsAll(region.group, f.group) || (holdsAll(f.group, region.group) && !isTown(f.place)))
      && !maybeApart(region, f)
      && YEARS.some((year) => inside(year, region.drawn) && inside(year, f.drawn))).map((f) => `${f.id} within ${region.id}`));
    expect(twice).toEqual([]);
  });

  it('never shows rum of the British West Indies beside that of their Leeward Islands, though the coast it went to changed its name', () => {
    const [all, part] = ['flow_sugar/flw/016', 'leeward_islands/flw/009'].map((id) => out.flows.flows.find((f) => f.id === id)!);
    expect([all!.to, part!.to]).toEqual(['british_north_america', 'united_states']);
    expect(YEARS.filter((year) => inside(year, all!.drawn) && inside(year, part!.drawn))).toEqual([]);
  });

  it('does not let the few people of a small island push out those of the large one it belongs to', () => {
    const drawn = (place: string, group: string, year: number) => out.factsMap.find((f) => f.place === place && f.group === group && f.metric === 'population' && inside(year, f.drawn))?.value;
    // Everyone counted on Carriacou in 1750 is there, white and Black.
    expect([drawn('grenada', 'european', 1750), drawn('carriacou', 'european', 1750), drawn('carriacou', 'african_all', 1750)]).toEqual([1263, 92, 107]);
    // The count of 1777 was of Grenada with the Grenadines, so Carriacou has no figure beside it.
    expect([drawn('grenada', 'european', 1770), drawn('carriacou', 'european', 1770)]).toEqual([1324, undefined]);
  });

  it('shows a record in its own years, or as the nearest one within 12 years, and one voyage only in its own', () => {
    const own = (m: (typeof marks)[number]): Span => ('good' in m ? [m.yearFrom, m.yearTo] : m.years ?? [m.year, m.year]);
    expect(marks.filter((m) => m.drawn.length === 0).map((m) => m.id)).toEqual([]);
    const far = marks.filter((m) => m.drawn.some(([from, to]) => from > to || from < 1492 || to > 1804 || from < own(m)[0] - 12 || to > own(m)[1] + 12
      || ('good' in m && m.per === 'once' && (from < m.yearFrom || to > m.yearTo))));
    expect(far.map((m) => m.id)).toEqual([]);
  });

  it('picks, for each place and group, the nearest figure for all of the place, and one for a part of it only failing that', () => {
    const own = (f: (typeof out.factsMap)[number]): Span => f.years ?? [f.year, f.year];
    const gap = (f: (typeof out.factsMap)[number], year: number) => Math.max(own(f)[0] - year, year - own(f)[1], 0);
    const isPart = (f: (typeof out.factsMap)[number]) => f.scope.startsWith('only ');
    const keyOf = (f: (typeof out.factsMap)[number]) => JSON.stringify([f.place, f.metric, f.group]);
    const missed: string[] = [];
    for (const key of new Set(out.factsMap.map(keyOf))) {
      const figures = out.factsMap.filter((f) => keyOf(f) === key);
      for (const year of YEARS) {
        const shown = figures.find((f) => inside(year, f.drawn));
        if (!shown) continue;
        const better = figures.filter((f) => gap(f, year) <= 12 && (isPart(f) === isPart(shown) ? gap(f, year) < gap(shown, year) : isPart(shown)));
        if (better.length > 0) missed.push(`${year} ${shown.id}, not ${better.map((f) => f.id).join(' or ')}`);
      }
    }
    expect(missed).toEqual([]);
  });

  it('does not take one district for the whole colony of Santo Domingo', () => {
    const in1788 = out.factsMap.filter((f) => f.place === 'santo_domingo' && f.metric === 'population' && f.group === 'total' && inside(1788, f.drawn));
    expect(in1788.map((f) => f.scope)).toEqual(['whole']);
  });

  it('draws the four Leeward Islands of 1678 and never their sum beside them', () => {
    const in1678 = out.factsMap.filter((f) => f.metric === 'population' && inside(1678, f.drawn) && f.group === 'european').map((f) => f.place);
    expect(in1678).toEqual(expect.arrayContaining(['antigua', 'montserrat', 'nevis', 'st_kitts']));
    expect(in1678).not.toContain('leeward_islands');
  });

  it('draws the sugar of 1770 as flows and never the total for the British islands beside them', () => {
    expect(out.flows.flows.filter((f) => f.good === 'sugar' && f.to === 'england' && inside(1770, f.drawn)).length).toBeGreaterThan(4);
    expect(out.factsMap.filter((f) => inside(1770, f.drawn)).map((f) => f.id)).not.toContain('flow_sugar/obs/071');
  });

  it('keeps off the map the flows that the reviewers want on their own page only', () => {
    const own = Object.entries(inputs.rules.binding).filter(([, b]) => b.rule === 'own_page').map(([id]) => id);
    expect(out.flows.flows.filter((f) => own.includes(f.id))).toEqual([]);
    expect(out.pages.get('jamaica')?.flows.some((f) => f.id === 'jamaica/flw/008')).toBe(true);
  });

  it('shows people brought from Africa once, from the SlaveVoyages table', () => {
    expect(out.flows.flows.filter((f) => f.good === 'captives' && f.leg === 'first' && (f.from === 'african_origins' || inputs.places.find((p) => p.id === f.from)?.dossier === 'african_origins'))).toEqual([]);
    expect(out.flows.crossings.model).toBe('SlaveVoyages');
    expect(out.flows.crossings.periods.map((p) => p.years)).toEqual([...Array.from({ length: 12 }, (_, i) => [1501 + 25 * i, 1525 + 25 * i]), [1801, 1804]]);
  });
});

describe('people taken from Africa', () => {
  const people = (cell: string) => Number(cell.replaceAll(',', ''));

  it('lands 457,612 people in Barbados between 1626 and 1775, on the map and on the page', () => {
    const onMap = out.flows.crossings.periods.filter(({ years }) => years[0] >= 1626 && years[1] <= 1775).flatMap((p) => p.destinations.filter((d) => d.places.includes('barbados')).map((d) => d.landed));
    const onPage = page('barbados').flows.filter((f) => f.overlap === 'captives-african_origins-barbados' && f.yearFrom >= 1626 && f.yearTo <= 1775).map((f) => f.value ?? NaN);
    expect(onMap).toHaveLength(6);
    expect(onMap.reduce((a, b) => a + b, 0)).toBe(457612);
    expect(onPage).toHaveLength(6);
    expect(onPage.reduce((a, b) => a + b, 0)).toBe(457612);
  });

  it('gives deaths at sea for whole periods and whole destinations only, never for one route', () => {
    for (const [i, period] of out.flows.crossings.periods.entries()) {
      const { embarked, disembarked } = inputs.voyages.periods[i]!;
      const total = (rows: string[][]) => people(rows.at(-1)!.at(-1)!);
      expect(period.landed).toBe(total(disembarked.rows));
      expect(period.died).toBe(total(embarked.rows) - total(disembarked.rows));
      expect(period.destinations.reduce((n, d) => n + d.landed, 0)).toBe(period.landed);
      expect(period.routes.reduce((n, r) => n + r.landed, 0)).toBe(period.landed);
      expect(new Set(period.routes.flatMap((r) => Object.keys(r)))).toEqual(new Set(['from', 'to', 'landed']));
      expect(period.routes.filter((r) => r.landed === 0 || !period.destinations.some((d) => d.id === r.to))).toEqual([]);
      expect(period.destinations.filter((d) => d.died !== undefined && !(d.died >= 0))).toEqual([]);
    }
  });

  it('says that no deaths can be given where the table shows people put aboard and nobody landed', () => {
    const africa = out.flows.crossings.periods.find((p) => p.years[0] === 1701)!.destinations.filter((d) => d.places.includes('african_origins'));
    expect(africa.filter((d) => d.died !== undefined || d.landed > 0)).toEqual([]);
  });

  it('knows every place it points at', () => {
    const known = new Set(inputs.places.map((p) => p.id));
    expect(out.flows.crossings.periods.flatMap((p) => [...p.destinations.flatMap((d) => d.places), ...p.routes.map((r) => r.from)]).filter((id) => !known.has(id))).toEqual([]);
  });
});

describe('places', () => {
  it('marks as built only places whose dossier is sorted, and lists the rest as not built yet', () => {
    expect(out.places.map((p) => p.id)).toEqual(inputs.places.map((p) => p.id).sort());
    const wrong = out.places.filter((p) => p.built !== inputs.sorted.has(inputs.places.find((q) => q.id === p.id)?.dossier ?? ''));
    expect(wrong).toEqual([]);
    expect(out.places.filter((p) => p.built).length).toBeGreaterThan(90);
    expect(out.places.filter((p) => !p.built).length).toBeGreaterThan(200);
  });

  it('has a file for each built place, and a partial one only where a built place tells of an unbuilt one', () => {
    expect([...out.pages.keys()].sort()).toEqual(out.places.filter((p) => p.built || p.partial).map((p) => p.id));
    expect(out.places.filter((p) => p.built && p.partial)).toEqual([]);
    const partial = out.places.filter((p) => p.partial).map((p) => page(p.id));
    expect(partial.map((p) => p.place.id)).toContain('england');
    expect(partial.filter((p) => p.facts.length + p.flows.length + p.events.length + Object.keys(p.land?.cites ?? {}).length === 0).map((p) => p.place.id)).toEqual([]);
  });

  it('shows a figure only at the place it was counted for: a region never lends its number to an island', () => {
    const lent = [...out.pages].flatMap(([id, p]) => withCopies(p.facts).filter((f) => f.place !== id || factRules.get(f.id)?.place !== id).map((f) => `${id}: ${f.id}`));
    expect(lent).toEqual([]);
    expect(out.factsMap.filter((f) => factRules.get(f.id)?.place !== f.place)).toEqual([]);
  });

  it('tells everything in a dossier on some page: what concerns one island on its own, the rest on the card of its group', () => {
    const shown = new Set(everyPage.flatMap(([, data]) => [...data.ties, ...data.life, ...data.economy, ...data.motherCountry, ...data.events].map((x) => x.id)));
    const items = compiled.flatMap((d) => [...d.relations, ...d.life, ...d.economy, ...d.mother_country, ...d.events]);
    expect(items.filter((x) => !shown.has(RETOLD.get(x.id) ?? x.id)).map((x) => x.id)).toEqual([]);
    const said = (pick: (d: { disputes: string[]; gaps: string[] }) => string[]) => compiled.filter((d) => out.pages.has(d.id)).map((d) => [d.id, pick(d).length, new Set([...out.pages.values()].filter((p) => inputs.places.find((q) => q.id === p.place.id)?.dossier === d.id).flatMap(pick)).size] as const);
    expect([...said((d) => d.disputes), ...said((d) => d.gaps)].filter(([, all, there]) => all !== there)).toEqual([]);
  });

  it('says that Nevis was counted with the Leeward Islands, where only the group has a figure, and copies no number', () => {
    const nevis = page('nevis');
    const group = (nevis.countedWith ?? []).filter((c) => c.place === 'leeward_islands' && c.of === 'population');
    expect(group.length).toBeGreaterThan(0);
    for (const c of group) {
      expect(nevis.facts.filter((f) => f.metric === c.of && f.group === c.group && f.basis === c.basis && f.year >= c.years[0] && f.year <= c.years[1])).toEqual([]);
      expect(page('leeward_islands').facts.map((f) => f.id)).toContain(c.item);
    }
    // 1678 has Nevis's own count.
    expect(group.filter((c) => c.years[0] === 1678)).toEqual([]);
  });

  it('never gives a number with "counted with", and points each at a figure on the region\'s own page', () => {
    const rows = [...out.pages].flatMap(([id, p]) => (p.countedWith ?? []).map((c) => ({ id, ...c })));
    expect(new Set(rows.flatMap((c) => Object.keys(c)))).toEqual(new Set(['id', 'place', 'item', 'of', 'group', 'basis', 'way', 'years']));
    const astray = rows.filter((c) => {
      const region = page(c.place);
      return ![...withCopies(region.facts), ...withCopies(region.flows)].some((x) => x.id === c.item) || c.place === c.id;
    });
    expect(astray).toEqual([]);
  });

  it('says "counted with" only where the source counted the place, and the place had no figure of its own', () => {
    const years = (id: string, of: string, region: string) => (page(id).countedWith ?? []).filter((c) => c.of === of && c.place === region).map((c) => c.years[0]);
    // The source of 1753 does not say whether Carriacou was counted. The census of 1777 took it in.
    expect(years('carriacou', 'population', 'grenada')).not.toContain(1753);
    expect(years('carriacou', 'population', 'grenada')).toContain(1777);
    // "La Guadeloupe à elle seule": the sugar works of 1715 were Guadeloupe's own.
    for (const small of ['les_saintes', 'marie_galante']) expect((page(small).countedWith ?? []).map((c) => c.item)).not.toContain('martinique_guadeloupe/obs/051');
    expect(years('demerara', 'captives', 'dutch_guianas')).toEqual([1726, 1751, 1776]);
    // Antigua's own sugar of 1770 is told as a flow.
    expect(page('antigua').flows.some((f) => f.good === 'sugar' && f.yearFrom === 1770)).toBe(true);
    expect(years('antigua', 'sugar_exported', 'british_west_indies')).not.toContain(1770);
  });
});

describe('events', () => {
  const dated = compiled.flatMap((d) => d.events);

  it('carries every event of the slider\'s years, with its year, and puts it on the page of each place it names', () => {
    const shown = new Map(out.events.map((e) => [e.id, e]));
    const copies = new Set(compiled.flatMap((d) => d.events).filter((e) => 'from_dossier' in e && inputs.sorted.has(String(e.from_dossier))).map((e) => e.id));
    expect(dated.filter((e) => e.year <= 1804 && !copies.has(e.id) && !RETOLD.has(e.id) && shown.get(e.id)?.year !== e.year).map((e) => e.id)).toEqual([]);
    expect(out.events.filter((e) => e.year < 1492 || e.year > 1804)).toEqual([]);
    expect(out.events.filter((e) => e.places.some((p) => !page(p).events.some((x) => x.id === e.id))).map((e) => e.id)).toEqual([]);
  });

  it('tells an event once, and leaves a telling out only for another of the same year and people', () => {
    const texts = new Map(dated.map((e) => [e.id, e]));
    const shown = new Map(out.events.map((e) => [e.id, e]));
    for (const [left, kept] of RETOLD) {
      expect([left, shown.has(left)]).toEqual([left, false]);
      expect([left, shown.get(kept)?.year]).toEqual([left, texts.get(left)?.year]);
    }
    // The kept telling stands at every place that the other named.
    expect(shown.get('martinique_guadeloupe/evt/005')?.places).toEqual(expect.arrayContaining(['dominica', 'guadeloupe', 'kalinago', 'martinique', 'st_vincent']));
    expect(shown.get('taino_kalinago/evt/014')?.places).toEqual(expect.arrayContaining(['baliceaux', 'garifuna', 'roatan', 'st_vincent']));
    expect(shown.get('maroons/evt/014')?.places).toEqual(['bahoruco', 'saint_domingue', 'santo_domingo']);
    expect(shown.get('saint_domingue/evt/002')?.places).toEqual(['guadeloupe', 'martinique', 'saint_domingue']);
    expect(shown.get('maroons/evt/010')?.places).toEqual(['jamaica', 'trelawny_town']);
  });

  it('keeps later events, such as the end of the British trade in 1807, on the pages', () => {
    expect(page('barbados').events.map((e) => e.year)).toContain(1807);
  });

  it('is never hidden by the years in which a place is active', () => {
    const active = new Map(inputs.places.map((p) => [p.id, p.active]));
    const outside = out.events.filter((e) => e.places.some((p) => e.year < active.get(p)![0] || e.year > active.get(p)![1]));
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.filter((e) => e.places.some((p) => !page(p).events.some((x) => x.id === e.id)))).toEqual([]);
  });

  it('names every place of an event that touched several', () => {
    const places = (id: string) => out.events.find((e) => e.id === id)?.places;
    expect(places('barbados/evt/002')).toEqual(expect.arrayContaining(['barbados', 'st_kitts']));
    expect(places('taino_kalinago/evt/014')).toEqual(expect.arrayContaining(['garifuna', 'st_vincent']));
    expect(places('barbados/evt/008')).toEqual(expect.arrayContaining(['barbados', 'bridgetown']));
  });

  it('tells the Maroons\' wars on their page, though their point in the open sea carries no pin for them', () => {
    const theirs = ['saint_domingue/evt/005', 'suriname/evt/008', 'suriname/evt/011', 'suriname/evt/013', 'jamaica/evt/014'];
    expect(page('maroons').events.map((e) => e.id)).toEqual(expect.arrayContaining(theirs));
    expect(out.events.filter((e) => e.places.includes('maroons')).map((e) => e.id)).toEqual([]);
  });

  it('tells Toussaint\'s entry into Santo Domingo once on its page', () => {
    expect(page('santo_domingo').events.filter((e) => e.year === 1801).map((e) => e.id)).toEqual(['santo_domingo/evt/015']);
    expect(page('saint_domingue').events.map((e) => e.id)).toContain('saint_domingue/evt/013');
  });

  it('does not take a namesake for the place', () => {
    expect(out.events.find((e) => e.id === 'jamaica/evt/002')?.places).not.toContain('seville');
    expect(out.events.find((e) => e.id === 'dutch_antilles/evt/008')?.places).not.toContain('albany');
  });
});

describe('the removal of the Garifuna', () => {
  const NUMBERS = /4,633|5,080|2,248|2,026|1,362|4633|5080|2248|2026|1362/;
  const about = (words: string) => /garifuna|st\.? vincent|roat[aá]n|baliceaux|honduras|surrendered/i.test(words);

  it('never gives a number of people without its warning', () => {
    const bare = everyPage.flatMap(([path, data]) => [
      ...[...withCopies(data.facts), ...withCopies(data.flows)].filter((x) => NUMBERS.test(String(x.value)) && about(`${x.cite.text} ${'scope' in x ? x.scope : ''} ${'place' in x ? x.place : x.from}`)),
      ...[...data.events, ...data.ties, ...data.life].filter((x) => NUMBERS.test(x.cite.text) && about(x.cite.text)),
    ].filter((x) => !x.warn).map((x) => `${path}: ${x.id}`));
    expect(bare).toEqual([]);
    expect(page('st_vincent').facts.filter((f) => [4633, 5080].includes(f.value ?? 0)).every((f) => (f.warn ?? '').length > 20)).toBe(true);
    // The events of 1797 give no number, and the caution says why.
    expect(out.events.find((e) => e.id === 'taino_kalinago/evt/014')?.warn).toMatch(/2,248 .*2,026 .*search results/);
  });

  it('draws the voyage to Roatán once', () => {
    const drawn = out.flows.flows.filter((f) => f.overlap === 'deported-ceded_islands-central_america' && f.drawn.length > 0);
    for (const year of YEARS) expect(drawn.filter((f) => inside(year, f.drawn)).length).toBeLessThan(2);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.filter((f) => !f.warn)).toEqual([]);
  });
});

describe('lines and coverage', () => {
  it('joins only figures that may be joined', () => {
    const wrong = everyPage.flatMap(([path, data]) => {
      const facts = new Map(data.facts.map((f) => [f.id, f]));
      return data.lines.filter(({ from, to }) => {
        const [a, b] = [facts.get(from), facts.get(to)];
        const [ra, rb] = [factRules.get(from), factRules.get(to)];
        if (!a || !b || !ra || !rb) return true;
        const act = inputs.rules.series[a.metric] ?? inputs.rules.acts[a.metric.slice(a.metric.lastIndexOf('_') + 1)]!;
        return ra.alone || rb.alone || act.show !== 'line' || b.year - a.year > (act.join_years ?? 0) || a.year >= b.year
          || (['place', 'group', 'basis', 'scope', 'metric', 'unit'] as const).some((k) => a[k] !== b[k]) || (a.holds ?? []).includes(b.id) || (b.holds ?? []).includes(a.id);
      }).map((l) => `${path}: ${l.from} to ${l.to}`);
    });
    expect(wrong).toEqual([]);
    expect(page('barbados').lines.length).toBeGreaterThan(0);
  });

  it('counts for 1788 what the dossiers hold for 1788', () => {
    const { first, last, facts, flows, events } = out.coverage;
    expect([first, last, facts.length, flows.length, events.length]).toEqual([1492, 1804, 313, 313, 313]);
    const kept = [...factRules].filter(([id, j]) => j.rule !== 'never' && observations.get(id)?.year === 1788);
    // A count that two dossiers hold is one record.
    const records = new Set(kept.map(([id, j]) => j.overlap ?? id));
    expect(kept.length).toBeGreaterThan(30);
    expect(facts[1788 - 1492]).toBe(records.size);
    const moving = [...flowRules].filter(([id, j]) => j.rule !== 'never' && movements.get(id)!.from <= 1788 && movements.get(id)!.to >= 1788);
    expect(flows[1788 - 1492]).toBe(new Set(moving.map(([, j]) => j.overlap)).size);
    expect(events[1788 - 1492]).toBe(out.events.filter((e) => e.year === 1788).length);
  });
});

describe('the files', () => {
  const size = (path: string) => gzipSync(files.get(path)!, { level: 9 }).length;

  it('are the same bytes on every run, whatever order the disk lists its files in', () => {
    const again = load(root);
    const turned = { ...again, dossiers: new Map([...again.dossiers].reverse()), sorted: new Map([...again.sorted].reverse()), places: [...again.places].reverse(), transfers: [...again.transfers].reverse() };
    const second = toFiles(compile(turned));
    expect([...second.keys()]).toEqual([...files.keys()]);
    expect([...files].filter(([path, text]) => second.get(path) !== text).map(([path]) => path)).toEqual([]);
  });

  it('take less than 6 MB in all', () => {
    expect([...files.values()].reduce((bytes, text) => bytes + Buffer.byteLength(text), 0)).toBeLessThan(6e6);
  });

  it('take less than 600 KB, compressed, at first view, with relative addresses', async () => {
    const asked: string[] = [];
    const atlas = await loadAtlas((address) => {
      asked.push(address);
      return Promise.resolve(new Response(files.get(address.replace('./data/', '')) ?? null, { status: files.has(address.replace('./data/', '')) ? 200 : 404 }));
    });
    expect(asked.filter((address) => !address.startsWith('./data/'))).toEqual([]);
    expect(asked.map((address) => address.replace('./data/', '')).sort()).toEqual(['areas/caribbean.geojson', 'coverage.json', 'events.json', 'facts-map.json', 'flows.json', 'holdings.json', 'places.json']);
    expect(asked.reduce((bytes, address) => bytes + size(address.replace('./data/', '')), 0)).toBeLessThan(600_000);
    expect(atlas.places).toEqual(out.places);
    expect(atlas.areas.features.length).toBe(inputs.areas.features.length);
  });

  it('copy the outlines of the islands unchanged', () => {
    expect(files.get('areas/caribbean.geojson')).toBe(readFileSync(join(root, 'curation/areas/caribbean.geojson'), 'utf8'));
  });

  it('are written once, and a file left from an earlier run is reported, not deleted', () => {
    const folder = mkdtempSync(join(tmpdir(), 'atlas-'));
    write(files, folder);
    expect(readFileSync(join(folder, 'places.json'), 'utf8')).toBe(files.get('places.json'));
    // The page texts are written by a script of their own.
    mkdirSync(join(folder, 'story'));
    writeFileSync(join(folder, 'story/barbados.json'), '{}');
    write(files, folder);
    writeFileSync(join(folder, 'place/atlantis.json'), '{}');
    expect(() => write(files, folder)).toThrow('place/atlantis.json');
  });
});

describe('loading in the browser', () => {
  const answer = (body: string | null, status = 200) => () => Promise.resolve(new Response(body, { status }));

  it('loads a page and a trade', async () => {
    const asked: string[] = [];
    const get = (address: string) => {
      asked.push(address);
      return Promise.resolve(new Response(files.get(address.replace('./data/', ''))));
    };
    expect((await loadPlace('barbados', get)).place.id).toBe('barbados');
    expect((await loadTrade('flow_sugar', get)).id).toBe('flow_sugar');
    expect(asked).toEqual(['./data/place/barbados.json', './data/trade/flow_sugar.json']);
  });

  it('says plainly what went wrong, and with which file', async () => {
    await expect(loadPlace('nowhere', answer(null, 404))).rejects.toThrow(/place\/nowhere\.json.*404/);
    await expect(loadPlace('barbados', answer('<!doctype html>'))).rejects.toThrow(/place\/barbados\.json/);
    await expect(loadPlace('barbados', () => Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow(/place\/barbados\.json.*connection/i);
    await expect(loadPlace('../../secret', answer('{}'))).rejects.toThrow(/no place/i);
  });
});
