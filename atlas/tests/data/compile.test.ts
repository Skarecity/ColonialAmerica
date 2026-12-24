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

const inside = (year: number, spans: Span[]): boolean => spans.some(([from, to]) => from <= year && year <= to);
const YEARS = Array.from({ length: 1804 - 1492 + 1 }, (_, i) => 1492 + i);
const sorted = [...inputs.sorted.values()];
const factRules = new Map(sorted.flatMap((file) => Object.entries(file.facts)));
const flowRules = new Map(sorted.flatMap((file) => Object.entries(file.flows)));
const compiled = [...inputs.sorted.keys()].map((id) => inputs.dossiers.get(id)!);
const observations = new Map(compiled.flatMap((d) => d.observations.map((o) => [o.id, o] as const)));
const movements = new Map(compiled.flatMap((d) => d.flows.map((f) => [f.id, f] as const)));
const listOf = (within: string | string[] | undefined): string[] => [within ?? []].flat();

/** The yearly tables of the dossiers and the judgements on them, read here again: one row for each year of each column that is shown. */
interface Run {
  table: string; columns: string[]; suffix?: string; map?: 'whole' | 'year'; verification?: string; within?: Record<string, Span>;
  years?: Span; skip?: Record<string, string>; blank_years?: number[]; fact?: { place: string; overlap?: string }; flow?: { overlap: string };
}
interface Table { verification?: string; columns?: string[]; rows: (Record<string, unknown> | unknown[])[] }
const series = JSON.parse(readFileSync(join(root, 'curation/series.json'), 'utf8')) as { runs: Run[]; left_out: Record<string, string>; left_out_in_part: Record<string, string> };
const tables = new Map<string, Table>([...inputs.dossiers.values()].flatMap((d) => {
  const { series: runs = {}, tables: more = {} } = d as unknown as Record<'series' | 'tables', Record<string, Table> | undefined>;
  return Object.entries({ ...runs, ...more }).map(([name, table]) => [`${d.id}/${name}`, table] as const);
}));
interface RunRow { run: Run; year: number; value: number; verification?: string; within: string[]; place?: string; overlap?: string }
/** What a table gives for one column in each year. */
function column({ columns = [], rows }: Table, name: string): Map<number, unknown> {
  if (rows.every((row) => 'colony' in row)) return new Map(Object.entries(rows.find((row) => (row as { colony: string }).colony === name)!).filter(([key]) => /^\d{4}$/.test(key)).map(([year, value]) => [Number(year), value]));
  return new Map(rows.map((row): [number, unknown] => (Array.isArray(row) ? [Number(row[0]), row[columns.indexOf(name)]] : [Number(row.year), row[name]])));
}
const runRows = new Map<string, RunRow>(series.runs.flatMap((run) => {
  const [dossier, name] = run.table.split('/');
  const table = tables.get(run.table)!;
  const parts = run.columns.map((of) => column(table, of));
  return [...parts[0]!.keys()].filter((year) => !run.skip?.[year] && !run.blank_years?.includes(year) && (!run.years || inside(year, [run.years]))).map((year): [string, RunRow] => [
    `${dossier}/ser/${name}/${year}${run.suffix ? `/${run.suffix}` : ''}`,
    {
      ...(run.fact ?? run.flow!), run, year, value: parts.reduce((all, part) => all + (part.get(year) as number), 0), verification: table.verification ?? run.verification,
      within: Object.entries(run.within ?? {}).filter(([, years]) => inside(year, [years])).map(([whole]) => factRules.get(whole)?.overlap ?? whole),
    },
  ]);
}));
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
    const mislabelled = all.filter((c) => !c.item.startsWith('transfer/') && (c.verification !== (runRows.get(c.item) ?? entries.get(c.item))?.verification || (c.recalledPart === undefined) !== !entries.get(c.item)?.recalled_part));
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
    const NOT_WORDS = new Set(['id', 'item', 'dossier', 'sourceIds', 'sourceId', 'evidence', 'formula', 'ref', 'url', 'citation', 'overlap', 'holds', 'cites', 'from', 'to', 'place', 'places', 'metric', 'of', 'area', 'group', 'basis', 'good', 'verification', 'partOf', 'pages', 'show', 'parties', 'holder', 'counted']);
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

  const rule = (id: string) => factRules.get(id) ?? flowRules.get(id) ?? runRows.get(id)!;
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
          if ((ra.overlap !== undefined && ra.overlap === rb.overlap) || (!twoGroups && listOf(ra.within).some((name) => means(name, rb.overlap ?? b.id)))) clashes.push(`${year}: ${a.id} and ${b.id}`);
        }
      }
    }
    expect(clashes).toEqual([]);
  });

  /** Nobody says whether Carriacou, counted in 1750, was also in Grenada's count of 1753, so the two may stand side by side. */
  const maybeApart = (a: { place: string; year: number }, b: { place: string; year: number }) =>
    [[a, b], [b, a]].some(([large, small]) => large!.place === 'grenada' && large!.year === 1753 && small!.place === 'carriacou');

  /**
   * The Maroons, the Garifuna and the Kalinago lived on land of their own beside the colony, and no count of it has them in it. Each people
   * or band has a figure of its own, which stands beside the colony's and beside that of another band.
   */
  const OWN_LAND = /^only (?!.*(without|outside|inside)).*(Maroon|Garifuna|Kalinago|of the interior| Town$)/;
  const isApart = (a: { place: string; scope: string }, b: { place: string; scope: string }) => a.place === b.place && a.scope !== b.scope && (OWN_LAND.test(a.scope) || OWN_LAND.test(b.scope));
  /** The English colonies of the Leeward Islands in 1672, and the French half of St Kitts in 1671: different people. */
  const isOtherHalf = (a: { scope: string }, b: { scope: string }) => [[a, b], [b, a]].some(([one, two]) => one!.scope === 'only the English colonies' && two!.scope === 'only the French part');

  it('never shows a region beside one of its islands, or two figures for one group at one place', () => {
    const clashes = new Set<string>();
    for (const year of YEARS) {
      const drawn = out.factsMap.filter((f) => inside(year, f.drawn));
      for (const a of drawn) {
        for (const b of drawn) {
          if (a.id >= b.id || a.metric !== b.metric || a.group !== b.group || maybeApart(a, b) || isApart(a, b) || isOtherHalf(a, b)) continue;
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
    // The counts of 1771 and 1777 were of Grenada with the Grenadines, so Carriacou has no figure beside them.
    expect([drawn('grenada', 'european', 1770), drawn('carriacou', 'european', 1770)]).toEqual([1661, undefined]);
    expect([drawn('grenada', 'european', 1777), drawn('carriacou', 'european', 1777)]).toEqual([1324, undefined]);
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
    // These counts take in the whole colony but for a small part, or everyone on a list. The nearest year decides between them and the rest.
    const NEARLY_WHOLE = ['only the main island, without Marie-Galante', 'only civilians, without the garrison', 'only people on the tax lists', 'only people on the head-tax lists', 'only people on whom head tax was paid', 'only white and enslaved people', 'only outside Garifuna and Kalinago land'];
    // A list keeps its own year, though it may leave people out, and so does a figure for goods, which the map does not draw. A district
    // gives even its own year to a count of the whole colony.
    const A_LIST = /^only people (listed in the allotment|on (the .*(lists?|register)|whom .* tax was paid))$/;
    // A count of the men is no district, but it does not speak for everyone either.
    const ONLY_MEN = 'only men';
    const isPart = (f: (typeof out.factsMap)[number]) => f.scope.startsWith('only ') && f.scope !== ONLY_MEN && !f.scope.startsWith('only the colony, without ') && !NEARLY_WHOLE.includes(f.scope);
    // A people with land of its own is another question than the colony beside it.
    const keyOf = (f: (typeof out.factsMap)[number]) => JSON.stringify([f.place, f.metric, f.group, OWN_LAND.test(f.scope) ? f.scope : '']);
    // The years of curation/breaks.json, which no figure crosses.
    const isCut = (f: (typeof out.factsMap)[number], year: number) => inputs.breaks.some((row) => (row.items ? row.items.includes(f.id) : row.places.includes(f.place) && (row.groups?.includes(f.group) ?? true))
      && ((own(f)[1] < row.year && row.year <= year) || (year < row.year && row.year <= own(f)[0])));
    const missed: string[] = [];
    for (const key of new Set(out.factsMap.map(keyOf))) {
      const figures = out.factsMap.filter((f) => keyOf(f) === key);
      for (const year of YEARS) {
        const shown = figures.find((f) => inside(year, f.drawn));
        if (!shown) continue;
        const better = figures.filter((f) => gap(f, year) <= 12 && !isCut(f, year) && (isPart(f) === isPart(shown) ? gap(f, year) < gap(shown, year) : isPart(shown) && f.scope !== ONLY_MEN && !((A_LIST.test(shown.scope) || shown.basis === 'not_people') && gap(shown, year) === 0 && gap(f, year) > 0)));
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

  it('draws the sugar of 1770 from the British islands as one line, and never their total beside it', () => {
    const lines = out.flows.flows.filter((f) => f.good === 'sugar' && f.to === 'england' && f.leg === 'first' && inside(1770, f.drawn));
    expect(lines.map((f) => [f.id, f.from])).toEqual([['flow_sugar/ser/british_sugar_customs_1699_1775/1770', 'british_west_indies']]);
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

describe('yearly tables', () => {
  const allFacts = new Map([...out.pages.values()].flatMap((p) => withCopies(p.facts)).map((f) => [f.id, f]));
  const allFlows = new Map([...out.pages.values()].flatMap((p) => withCopies(p.flows)).map((f) => [f.id, f]));
  const onMap = new Map(marks().map((m) => [m.id, m]));
  function marks() { return [...out.factsMap, ...out.flows.flows]; }
  interface CustomsRow { year: number; imported_cwt: number; raw_reexported_cwt: number; reading_doubt?: string }
  const customs = tables.get('flow_sugar/british_sugar_customs_1699_1775')!.rows as unknown as CustomsRow[];
  const sugarId = (year: number) => `flow_sugar/ser/british_sugar_customs_1699_1775/${year}`;

  it('gives each year of each table once, with the number of the dossier', () => {
    expect(runRows.size).toBeGreaterThan(330);
    const wrong = [...runRows].filter(([id, row]) => (allFacts.get(id) ?? allFlows.get(id))?.value !== row.value).map(([id]) => id);
    expect(wrong).toEqual([]);
    const shown = [...allFacts.keys(), ...allFlows.keys()].filter((id) => id.includes('/ser/'));
    expect(shown.filter((id) => !runRows.has(id))).toEqual([]);
    expect(shown).toHaveLength(runRows.size);
  });

  it('says of every table of these two dossiers whether it is shown, and if not, why', () => {
    const judged = [...series.runs.map((run) => run.table), ...Object.keys(series.left_out)];
    const all = [...tables.keys()].filter((name) => ['flow_sugar', 'flow_slave_trade', 'leeward_islands'].includes(name.split('/')[0]!));
    expect(all.length).toBeGreaterThan(12);
    expect(all.filter((name) => !judged.includes(name))).toEqual([]);
    expect(judged.filter((name) => !tables.has(name))).toEqual([]);
    expect(Object.keys(series.left_out).filter((name) => series.runs.some((run) => run.table === name))).toEqual([]);
    for (const why of [...Object.values(series.left_out), ...Object.values(series.left_out_in_part)]) expect(why.length).toBeGreaterThan(20);
  });

  it('draws British sugar for each of the 77 years from 1699 to 1775, in that year alone, as the customs weighed it', () => {
    expect(customs.map(({ year }) => year)).toEqual(Array.from({ length: 77 }, (_, i) => 1699 + i));
    expect(customs.filter((row) => row.reading_doubt)).toHaveLength(9);
    for (const { year, imported_cwt: value, reading_doubt: doubt } of customs) {
      const flow = out.flows.flows.find((f) => f.id === sugarId(year));
      expect(flow).toMatchObject({ good: 'sugar', from: 'british_west_indies', to: 'england', yearFrom: year, yearTo: year, per: 'year', value, unit: 'cwt', leg: 'first', kind: 'counted', drawn: [[year, year]] });
      // A hundredweight of 112 lb is 50.80 kg. Five figures are given.
      for (const tonnes of flow!.tonnes!) expect(Math.abs(tonnes / (value * 0.05080235) - 1)).toBeLessThan(0.0001);
      expect(flow!.warn).toMatch(/all the British islands together\. Legal trade only\./);
      // Part of the jump from 1754 to 1755 is Scotland, which the customs figures take in from that year on.
      expect([year, flow!.warn!.includes('Until 1754 for England alone, without Scotland.'), flow!.warn!.includes('From 1755 Scotland is counted too.')]).toEqual([year, year < 1755, year >= 1755]);
      // Two of the nine doubts are about the sugar sent out again, and stand with that figure.
      const [own, other] = [flow, page('england').facts.find((f) => f.id === `${sugarId(year)}/reexported`)];
      const [doubted, clear] = doubt?.startsWith('re-export') ? [other, own] : [own, other];
      if (doubt) expect(doubted!.warn, String(year)).toContain(`hard to read for this year: ${doubt}.`);
      for (const x of doubt ? [clear] : [own, other]) expect(x?.warn ?? '', String(year)).not.toContain('hard to read');
      expect(flow!.cite.sourceIds.length).toBeGreaterThan(0);
    }
    expect(new Set(customs.map(({ year }) => allFlows.get(sugarId(year))!.overlap)).size).toBe(1);
  });

  it('draws no single British island\'s sugar to Britain in those years, and keeps it on the page of the island', () => {
    const british = (id: string): boolean => id === 'british_west_indies' || inputs.rules.parents.get(id) === 'british_west_indies' || out.places.some((p) => p.id === id && p.partOf !== undefined && british(p.partOf));
    const lines = out.flows.flows.filter((f) => f.good === 'sugar' && f.leg === 'first' && f.to === 'england' && british(f.from) && !f.id.includes('/ser/british_sugar'));
    expect(lines.filter((f) => f.drawn.some(([from, to]) => from <= 1775 && to >= 1699)).map((f) => f.id)).toEqual([]);
    for (const [place, id] of [['barbados', 'barbados/flw/009'], ['barbados', 'barbados/flw/012'], ['jamaica', 'jamaica/flw/016'], ['antigua', 'leeward_islands/flw/013']] as const) expect(page(place).flows.map((f) => f.id)).toContain(id);
    // The sugar of other nations' islands is still there.
    for (const year of [1740, 1770]) expect(out.flows.flows.some((f) => f.good === 'sugar' && ['france', 'netherlands', 'denmark'].includes(f.to) && inside(year, f.drawn)), String(year)).toBe(true);
  });

  it('keeps on the page of England the sugar sent out again, and draws no line for it, since the source names no country', () => {
    const again = page('england').facts.filter((f) => f.id.endsWith('/reexported'));
    // Two years already stand there as single figures.
    expect(again.map((f) => f.year)).toEqual(customs.map(({ year }) => year).filter((year) => ![1700, 1753].includes(year)));
    for (const f of again) expect([f.year, f.value]).toEqual([f.year, customs.find(({ year }) => year === f.year)!.raw_reexported_cwt]);
    expect(again.filter((f) => onMap.has(f.id) || !/does not say where it went/.test(f.warn ?? ''))).toEqual([]);
  });

  it('says of each year whether the customs were those of England or of Great Britain, and joins no line from the one to the other', () => {
    const { facts, lines } = page('england');
    const again = facts.filter((f) => f.metric === 'sugar_reexported' && !f.years && f.scope.startsWith('only raw sugar'));
    expect(again).toHaveLength(77);
    for (const f of again) expect([f.year, f.scope]).toEqual([f.year, `only raw sugar from ${f.year < 1755 ? 'England' : 'Great Britain'}`]);
    // Macpherson was read for the years from 1760 on.
    expect(again.filter((f) => f.id.includes('/ser/') && f.cite.sourceIds.includes('flow_sugar/macpherson3') !== (f.year >= 1760)).map((f) => f.id)).toEqual([]);
    const sugar = new Map(facts.filter((f) => f.metric.startsWith('sugar_')).map((f) => [f.id, f.year]));
    const joined = lines.flatMap(({ from, to }) => (sugar.has(from) && sugar.has(to) ? [[sugar.get(from)!, sugar.get(to)!]] : []));
    expect(joined.length).toBeGreaterThan(60);
    expect(joined.filter(([from, to]) => from! < 1755 && to! >= 1755)).toEqual([]);
  });

  it('never puts the people on a customs list with goods, on the map, or beside those landed from Africa as if they were more', () => {
    const people = [...runRows].filter(([id]) => id.startsWith('flow_slave_trade/'));
    expect(people.length).toBeGreaterThan(150);
    for (const [id] of people) {
      expect(allFacts.get(id), id).toMatchObject({ unit: 'people', basis: 'people', group: 'african_enslaved' });
      expect([id, onMap.has(id), allFlows.has(id)]).toEqual([id, false, false]);
    }
    const landed = page('jamaica').flows.filter((f) => f.from === 'african_origins' && f.good === 'captives' && f.yearFrom >= 1726 && f.yearTo <= 1775);
    expect(landed.length).toBe(2);
    for (const f of landed) expect((f.holds ?? []).filter((id) => id.includes('/jamaica_customs/') && id.endsWith('/in')).length).toBe(25);
  });

  it('draws every yearly run in its own years only, and leaves Dominica\'s foreign sugar out where the return enters nothing', () => {
    expect(out.flows.flows.filter((f) => f.id.includes('/ser/') && JSON.stringify(f.drawn) !== JSON.stringify([[f.yearFrom, f.yearFrom]])).map((f) => f.id)).toEqual([]);
    const line = out.flows.flows.filter((f) => f.overlap === 'sugar-dominica-england-foreign');
    // The ten yearly figures, and the older average of 1767 to 1773 for the years around them.
    expect(line.filter((f) => f.id.includes('/ser/'))).toHaveLength(10);
    expect([1773, 1774, 1775, 1776].map((year) => line.some((f) => inside(year, f.drawn)))).toEqual([true, false, false, true]);
  });
});

describe('records of the very year', () => {
  const flow = (id: string) => out.flows.flows.find((f) => f.id === id);
  const drawnIn = (id: string, year: number) => inside(year, flow(id)?.drawn ?? []);

  it('shows the foreign molasses counted in 1769, and keeps the sugar of the French islands in the years after', () => {
    expect(drawnIn('flow_sugar/flw/014', 1769)).toBe(true);
    // Cayenne is no island, and has a small line of its own.
    const toFrance = (year: number) => out.flows.flows.filter((f) => f.good === 'sugar' && f.from !== 'cayenne' && f.to === 'france' && f.leg === 'first' && inside(year, f.drawn));
    // Raw and clayed sugar of all the French islands together, in the years for which it was reckoned, and no island beside it.
    for (const year of [1774, 1776, 1777, 1778]) expect([year, toFrance(year).map((f) => f.id)]).toEqual([year, ['flow_sugar/flw/019', 'flow_sugar/flw/020']]);
    // In 1775 the islands have a record of the very year. Martinique and Guadeloupe have one line together.
    expect([...new Set(toFrance(1775).map((f) => f.from))].sort()).toEqual(['martinique_guadeloupe', 'saint_domingue']);
  });

  it('shows the rum of all the British islands counted in 1787 in that year, and that of the Leeward Islands alone in the years around it', () => {
    const rum = (year: number) => out.flows.flows.filter((f) => f.good === 'molasses_rum' && f.to === 'united_states' && ['british_west_indies', 'leeward_islands'].includes(f.from) && inside(year, f.drawn)).map((f) => [f.id, f.value]);
    expect(rum(1787)).toEqual([['flow_sugar/flw/017', 1620205]]);
    for (const year of [1786, 1788]) expect(rum(year)).toEqual([['leeward_islands/flw/009', 665600]]);
  });

  it('shows the people of Berbice counted in 1762 and of Guadeloupe counted in 1687 in those years', () => {
    const enslaved = (place: string, year: number) => out.factsMap.find((f) => f.place === place && f.metric === 'population' && f.group === 'african_enslaved' && inside(year, f.drawn));
    expect(enslaved('berbice', 1762)).toMatchObject({ year: 1762, value: 3833 });
    expect(enslaved('guadeloupe', 1687)).toMatchObject({ year: 1687, value: 4982 });
  });

  it('never runs a line to a place that is not there, but in the years of its own figure', () => {
    const active = new Map(out.places.map((p) => [p.id, p.active]));
    const astray = out.flows.flows.filter((f) => YEARS.some((year) => inside(year, f.drawn) && (year < f.yearFrom || year > f.yearTo) && [f.from, f.to].some((id) => !inside(year, [active.get(id)!])))).map((f) => f.id);
    expect(astray).toEqual([]);
    const spans = (coast: string) => out.flows.flows.filter((f) => [f.from, f.to].includes(coast)).flatMap((f) => f.drawn);
    expect(Math.min(...spans('united_states').map(([from]) => from))).toBeGreaterThanOrEqual(1776);
    expect(Math.max(...spans('british_north_america').map(([, to]) => to))).toBeLessThanOrEqual(1783);
  });
});

describe('words about people', () => {
  it('never speaks of captive or moved people as of goods', () => {
    const CARGO = /\bre-?export|\bimport(s|ed|ation)?\b|\bexport(s|ed)?\b|\bdeliver(ed|y|ies)\b|\bshipments?\b|\blading\b|\bcargo|\bsupply contract|\bfetched\b|\bpesos a head\b/i;
    const people = everyPage.flatMap(([, data]) => [...withCopies(data.flows).filter((f) => ['captives', 'native_captives', 'migrants', 'deported'].includes(f.good)), ...withCopies(data.facts).filter((f) => f.basis === 'people' || f.metric.startsWith('captive'))]);
    const said = (x: PageFact | PageFlow) => `${'scope' in x ? x.scope : ''} ${x.cite.text} ${x.warn ?? ''} ${x.cite.formula ?? ''}`;
    expect(people.length).toBeGreaterThan(100);
    expect([...new Set(people.filter((x) => CARGO.test(said(x))).map((x) => `${x.id}: ${said(x)}`))]).toEqual([]);
  });

  it('never tells in any passage of imports, exports or deliveries of people', () => {
    const OF_PEOPLE = /\b(imports?|exports?|shipments?|deliver(y|ies)|supply) of (the )?(enslaved |captive )?(people|africans|slaves|captives)\b|\b(slave|captive)s? (imports?|exports?|shipments?|deliveries)\b|\bdeliver(ed)? ([\w,]+ ){0,2}(people|africans|slaves|captives)\b|\b(people|africans|slaves|captives) (were |it )?delivered\b|\bthemselves were the cargo\b|\bcargo was captive/i;
    // What an old writer said, and the title of a book, stay as they are.
    const told = (value: unknown, key = ''): string[] => {
      if (typeof value === 'string') return ['evidence', 'citation', 'translation'].includes(key) ? [] : [value];
      if (Array.isArray(value)) return value.flatMap((item) => told(item, key));
      return typeof value === 'object' && value !== null ? Object.entries(value).flatMap(([name, item]) => told(item, name)) : [];
    };
    const slips = [...files].filter(([path]) => path.endsWith('.json')).flatMap(([path, text]) => told(JSON.parse(text)).filter((w) => OF_PEOPLE.test(w)).map((w) => `${path}: ${w}`));
    expect([...new Set(slips)]).toEqual([]);
  });

  it('gives the corrected ends and words on the pages as well as on the map', () => {
    const on = (place: string, id: string) => withCopies(page(place).flows).find((f) => f.id === id);
    // Two witnesses to one set of raids on the Lucayan people.
    for (const id of ['taino_kalinago/flw/001', 'santo_domingo/flw/002']) for (const place of ['bahamas', 'santo_domingo']) expect(on(place, id), `${place} ${id}`).toMatchObject({ from: 'bahamas', to: 'santo_domingo' });
    expect(on('st_kitts', 'leeward_islands/flw/011')).toMatchObject({ from: 'st_eustatius', to: 'st_kitts' });
    expect(on('dominica', 'ceded_islands/flw/005')!.cite.text).toBe('Of 6,203 people landed at Dominica each year, four in five were sold on. Edwards names French and Spanish colonists as the buyers.');
    const [spanish] = everyPage.flatMap(([, data]) => withCopies(data.flows)).filter((f) => f.id === 'dutch_antilles/flw/007');
    expect(spanish!.cite.text).toBe('About 3,600 people were taken to Spain\'s mainland colonies under the first contract of this kind.');
    expect(out.flows.crossings.warn).toContain('from the records of voyages, with an allowance for voyages whose records are lost');
  });

  it('claims no more for Barbados than its sources do', () => {
    expect(page('barbados').ties.find((x) => x.id === 'barbados/rel/004')?.warn).toMatch(/^Later historians dispute that Dutch ships/);
    const market = page('barbados').economy.find((x) => x.id === 'barbados/eco/007')!;
    expect(`${market.cite.text} ${market.labour}`).not.toMatch(/ran much of|many of them women/);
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
    const lent = [...out.pages].flatMap(([id, p]) => withCopies(p.facts).filter((f) => f.place !== id || (factRules.get(f.id) ?? runRows.get(f.id)?.run.fact)?.place !== id).map((f) => `${id}: ${f.id}`));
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
        const [ra, rb] = [from, to].map((id) => factRules.get(id) ?? (runRows.has(id) ? { ...runRows.get(id)!, alone: undefined, limit: undefined } : undefined));
        if (!a || !b || !ra || !rb) return true;
        const act = inputs.rules.series[a.metric] ?? inputs.rules.acts[a.metric.slice(a.metric.lastIndexOf('_') + 1)]!;
        return ra.alone || rb.alone || ra.limit || rb.limit || act.show !== 'line' || b.year - a.year > (act.join_years ?? 0) || a.year >= b.year
          || (['place', 'group', 'basis', 'scope', 'metric', 'unit'] as const).some((k) => a[k] !== b[k]) || (a.holds ?? []).includes(b.id) || (b.holds ?? []).includes(a.id);
      }).map((l) => `${path}: ${l.from} to ${l.to}`);
    });
    expect(wrong).toEqual([]);
    expect(page('barbados').lines.length).toBeGreaterThan(0);
  });

  it('draws no line through a break: from the figures before a conquest, a rising or the end of slavery to those after it', () => {
    const breaks: { places: string[]; year: number; groups?: string[]; items?: string[] }[] = JSON.parse(readFileSync(join(root, 'curation/breaks.json'), 'utf8'));
    const crossed = everyPage.flatMap(([path, { facts, lines }]) => lines.flatMap(({ from, to }) => {
      const ends = [from, to].map((id) => facts.find((f) => f.id === id)!), [last, first] = [(ends[0]!.years ?? [0, ends[0]!.year])[1], (ends[1]!.years ?? [ends[1]!.year])[0]];
      return breaks.filter(({ places, year, groups, items }) => last < year && year <= first && ends.some(({ id, place, group }) => (items ? items.includes(id) : places.includes(place) && (!groups || groups.includes(group)))))
        .map(({ year }) => `${path}: ${from} to ${to} runs through ${year}`);
    }));
    expect(crossed).toEqual([]);
    // Lines on the two sides of a break stay: Guadeloupe before 1790, Saint-Domingue 1802 to 1803.
    expect(page('guadeloupe').lines.length).toBeGreaterThan(5);
    expect(page('saint_domingue').lines).toContainEqual({ from: 'saint_domingue/obs/079', to: 'saint_domingue/obs/080', style: 'dashed' });
  });

  it('knows every number that its own words call a limit', () => {
    /** What the words of these call a limit is not the number itself. */
    const OF_ANOTHER = new Set([
      // Another writer's number, another year's, another place's, or a part of this one.
      'santo_domingo/obs/004', 'santo_domingo/obs/053', 'santo_domingo/obs/054', 'santo_domingo/obs/056', 'leeward_islands/obs/042', 'suriname/obs/004', 'suriname/obs/091', 'maroons/obs/025', 'guianas/obs/010',
      'guianas/obs/033', 'ceded_islands/obs/022', 'ceded_islands/obs/081', 'puerto_rico_trinidad/obs/008', 'puerto_rico_trinidad/obs/010', 'barbados/obs/040', 'suriname/obs/049', 'jamaica/obs/007',
      // The top of a range only, whose other end is no limit.
      'barbados/obs/004', 'suriname/obs/017', 'maroons/obs/035',
      // A price that was fixed, and the largest crew that one man saw.
      'taino_kalinago/obs/009', 'taino_kalinago/obs/007',
    ]);
    const LIMIT = /upper limit|\bceiling\b|at most|(not|n't) (have )?exceed|(no|not) (more than|above)|do not reach|fewer than (an? |\d|(one|two|five|six|ten|\w+ty) (hundred|thousand))|les limites/i;
    const told = [...factRules, ...flowRules].filter(([, j]) => j.rule !== 'never').map(([id, j]) => { const item = (observations.get(id) ?? movements.get(id))! as { note?: string; text?: string; unit: string }; return { id, limit: j.limit, words: [j.why, j.text, item.note, item.unit].join(' ') }; });
    expect(told.filter(({ id, limit, words }) => !limit && LIMIT.test(words) && !OF_ANOTHER.has(id)).map(({ id }) => id)).toEqual([]);
    expect(told.filter(({ limit }) => limit).length).toBeGreaterThan(15);
  });

  it('counts for 1788 what the dossiers hold for 1788', () => {
    const { first, last, facts, people, goods, counted, events } = out.coverage;
    expect([first, last, ...[facts, people, goods, counted, events].map((list) => list.length)]).toEqual([1492, 1804, 313, 313, 313, 313, 313]);
    const kept = [...factRules].filter(([id, j]) => j.rule !== 'never' && observations.get(id)?.year === 1788);
    // A count that two dossiers hold is one record.
    const records = new Set(kept.map(([id, j]) => j.overlap ?? id));
    expect(kept.length).toBeGreaterThan(30);
    expect(facts[1788 - 1492]).toBe(records.size);
    const moving = [...flowRules].filter(([id, j]) => j.rule !== 'never' && movements.get(id)!.from <= 1788 && movements.get(id)!.to >= 1788);
    const isPeople = (good: string) => ['captives', 'native_captives', 'migrants', 'deported'].includes(good);
    expect(people[1788 - 1492]).toBe(new Set(moving.filter(([, j]) => isPeople(j.good)).map(([, j]) => j.overlap)).size);
    expect(goods[1788 - 1492]).toBe(new Set(moving.filter(([, j]) => !isPeople(j.good)).map(([, j]) => j.overlap)).size);
    expect(events[1788 - 1492]).toBe(out.events.filter((e) => e.year === 1788).length);
  });

  it('never adds people to goods, and names the places counted in each year, Kingston in Jamaica in 1788 among them', () => {
    expect(out.coverage).not.toHaveProperty('flows');
    const all = [...out.pages.values()].flatMap((p) => p.flows);
    for (const [good, list] of [['sugar', out.coverage.goods], ['captives', out.coverage.people]] as const) {
      const moved = all.filter((f) => (good === 'captives') === ['captives', 'native_captives', 'migrants', 'deported'].includes(f.good));
      for (const year of [1650, 1709, 1770, 1788]) expect([good, year, list[year - 1492]]).toEqual([good, year, new Set(moved.filter((f) => f.yearFrom <= year && year <= f.yearTo).map((f) => f.overlap)).size]);
    }
    for (const year of YEARS) {
      const there = [...out.pages].filter(([, p]) => withCopies(p.facts).some((f) => f.metric === 'population' && f.year === year && !f.years && [f.value, f.low, f.high].some((n) => typeof n === 'number'))).map(([id]) => id);
      expect([year, [...out.coverage.counted[year - 1492]!].sort()]).toEqual([year, there.sort()]);
    }
    expect(out.coverage.counted[1788 - 1492]).toContain('kingston');
    expect(out.places.find((p) => p.id === 'kingston')?.partOf).toBe('jamaica');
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
  }, 30_000);

  it('take less than 330 KB for the page of any one place, and less than 60 KB compressed', () => {
    // A reader loads this file when a page opens, and no other place's. Jamaica has the largest.
    const pages = [...files.keys()].filter((path) => path.startsWith('place/'));
    expect(pages.length).toBeGreaterThan(100);
    expect(pages.filter((path) => Buffer.byteLength(files.get(path)!) >= 330_000 || size(path) >= 60_000)).toEqual([]);
  });

  it('take less than 1.45 MB for what is loaded at the start, and less than 8 MB in all', () => {
    const bytes = (paths: string[]): number => paths.reduce((sum, path) => sum + Buffer.byteLength(files.get(path)!), 0);
    expect(bytes([...files.keys()].filter((path) => !/^(place|trade)\//.test(path)))).toBeLessThan(1.45e6);
    expect(bytes([...files.keys()])).toBeLessThan(8e6);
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
