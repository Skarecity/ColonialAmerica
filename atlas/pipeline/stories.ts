// `npm run stories`: turns the page texts of curation/pages into public/data/story/<id>.json, each with every passage and source that it
// cites. The passages are the compiler's own: nothing here words a passage or a source.
import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FullCite, PageData, PageTie, Quote, Source } from '../src/model/data.ts';
import type { Story, StoryFile } from '../src/pages/types.ts';
import { compile } from './compile.ts';
import type { Compiled } from './compile.ts';
import { load } from './load.ts';
import type { Entry, FullDossier, Inputs, LifeItem } from './load.ts';
import type { FactsFile, JudgedFact } from './validate.ts';

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Every item a page rests on, each once. */
export function citedBy(story: Story): string[] {
  const lines = [...story.lede, ...story.periods.flatMap((period) => period.lines), ...story.day.flatMap((day) => day.lines), ...story.unknown];
  return [...new Set([...lines.flatMap(({ cites }) => cites), ...story.ties.map(({ item }) => item), ...story.voices.map(({ item }) => item)])].sort(byText);
}

/** The passages, quotations and relations of a compiled atlas by item, and its sources by id. */
export interface Shelf { cites: Map<string, FullCite>; quotes: Map<string, Quote>; ties: Map<string, PageTie>; sources: Map<string, Source> }
const emptyShelf = (): Shelf => ({ cites: new Map(), quotes: new Map(), ties: new Map(), sources: new Map() });

/** Everything the compiler has worded, or that and what is on a shelf already. */
export function shelve({ pages, trades }: Compiled, { cites, quotes, ties, sources }: Shelf = emptyShelf()): Shelf {
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (typeof value === 'object' && value !== null) {
      if ('item' in value && 'sourceIds' in value && 'verification' in value) cites.set((value as FullCite).item, value as FullCite);
      else Object.values(value).forEach(walk);
    }
  };
  const files: PageData[] = [...pages.values(), ...trades.values()];
  for (const file of files) {
    walk(file);
    for (const quote of file.quotes) quotes.set(quote.cite.item, quote);
    for (const tie of file.ties) ties.set(tie.cite.item, tie);
    for (const source of file.sources) sources.set(source.id, source);
  }
  return { cites, quotes, ties, sources };
}

/**
 * The compiler leaves out dossiers whose figures are not sorted yet, copies of an item that another dossier has, and quotations not read
 * in their source. For a page that cites one of those, it is given a dossier with nothing else in it, and words the passage as always.
 */
function only(dossier: FullDossier, wanted: Set<string>): FullDossier {
  const passage = (item: Entry & { text: string }, note?: string): LifeItem => ({ ...item, aspect: '', period: '', note });
  const { flows, economy, life, relations, mother_country, events, primary_quotes, observations } = dossier;
  const isRead = ({ verification }: Entry): boolean => verification === 'read_in_source';
  const told = [
    ...[flows, economy, life, mother_country, events].flat().map((item) => passage(item, item.note)),
    // The compiler gives a quotation without its note.
    ...primary_quotes.filter((item) => !isRead(item)).map((item) => passage(item)),
  ];
  return {
    ...dossier, observations: observations.filter(({ id }) => wanted.has(id)), life: told.filter(({ id }) => wanted.has(id)),
    // These two stay what they are, for a page shows the author of a quotation and the years of a relation.
    primary_quotes: primary_quotes.filter((item) => wanted.has(item.id) && isRead(item)), relations: relations.filter(({ id }) => wanted.has(id)),
    flows: [], economy: [], mother_country: [], events: [], disputes: [], gaps: [],
  };
}

/** The compiler takes no figure that nobody has sorted. This lets it word the passage; what it says of the figure is thrown away. */
const unsorted = (place: string): JudgedFact => ({ kind: 'estimated', model: null, rule: 'ok', why: '', place, scope: 'whole', basis: 'people', series: 'population' });

export function compileStories(inputs: Inputs, stories: Story[], atlas: Compiled = compile(inputs)): Map<string, StoryFile> {
  const shelf = shelve(atlas);
  const never = new Set([...inputs.sorted.values()].flatMap(({ facts, flows }) => [...Object.entries(facts), ...Object.entries(flows)]).filter(([, { rule }]) => rule === 'never').map(([id]) => id));
  const voices = (story: Story): string[] => [...new Set(story.voices.map(({ item }) => item))];
  const ties = (story: Story): string[] => [...new Set(story.ties.map(({ item }) => item))];
  const missing = new Set(stories.flatMap((story) => [
    ...citedBy(story).filter((id) => !shelf.cites.has(id)), ...voices(story).filter((id) => !shelf.quotes.has(id)), ...ties(story).filter((id) => !shelf.ties.has(id)),
  ]));
  for (const id of missing) if (never.has(id)) throw new Error(`A page cites ${id}, which curation/facts keeps out of the atlas.`);
  const homes = [...new Set([...missing].map((id) => id.split('/')[0] ?? ''))].sort(byText);
  if (homes.length > 0) {
    const dossiers = new Map([...inputs.dossiers].map(([id, dossier]) => [id, homes.includes(id) ? only(dossier, missing) : dossier]));
    const place = inputs.places[0]?.id ?? '';
    const sorted = new Map(homes.flatMap((id): [string, FactsFile][] => {
      const dossier = dossiers.get(id);
      return dossier ? [[id, { dossier: id, facts: Object.fromEntries(dossier.observations.map((item) => [item.id, unsorted(place)])), flows: {} }]] : [];
    }));
    shelve(compile({ ...inputs, dossiers, sorted, holdings: [] }), shelf);
  }

  return new Map(stories.map((story) => {
    const cites = citedBy(story).map((id) => {
      const cite = shelf.cites.get(id);
      if (!cite) throw new Error(`curation/pages/${story.id}.json cites ${id}, which no dossier holds.`);
      return cite;
    });
    const ids = new Set(cites.flatMap(({ sourceIds, more = [] }) => [...sourceIds, ...more.flatMap(({ sourceId }) => sourceId ?? [])]));
    const sources = [...ids].sort(byText).map((id) => {
      const source = shelf.sources.get(id);
      if (!source) throw new Error(`curation/pages/${story.id}.json rests on the source ${id}, which no dossier lists.`);
      return source;
    });
    const quotes = voices(story).map((id) => {
      const quote = shelf.quotes.get(id);
      if (!quote) throw new Error(`curation/pages/${story.id}.json lets ${id} speak, which is no quotation read in its source.`);
      return quote;
    });
    const records = ties(story).map((id) => {
      const tie = shelf.ties.get(id);
      if (!tie) throw new Error(`curation/pages/${story.id}.json ties two parties by ${id}, which is no relation.`);
      return tie;
    });
    return [story.id, { ...story, quotes, records, cites: Object.fromEntries(cites.map((cite) => [cite.item, cite])), sources }];
  }));
}

/** One record to a line, so that a change to one sentence shows as a change to one line. */
export function print(story: StoryFile): string {
  const parts = Object.entries(story).map(([key, value]: [string, unknown]) => {
    const rows = Array.isArray(value) ? value.map((row) => JSON.stringify(row))
      : typeof value === 'object' && value !== null ? Object.entries(value).map(([id, row]) => `${JSON.stringify(id)}: ${JSON.stringify(row)}`) : null;
    const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{', '}'];
    return `${JSON.stringify(key)}: ${rows === null ? JSON.stringify(value) : rows.length === 0 ? open + close : `${open}\n${rows.join(',\n')}\n${close}`}`;
  });
  return `{\n${parts.join(',\n')}\n}\n`;
}

export function readStories(root: string): Story[] {
  const folder = join(root, 'curation/pages');
  return readdirSync(folder).filter((file) => file.endsWith('.json')).sort(byText).map((file) => JSON.parse(readFileSync(join(folder, file), 'utf8')) as Story);
}

if (process.argv[1] !== undefined && import.meta.filename === realpathSync(process.argv[1])) {
  const root = join(import.meta.dirname, '../..');
  const out = join(import.meta.dirname, '../public/data/story');
  const files = compileStories(load(root), readStories(root));
  mkdirSync(out, { recursive: true });
  for (const [id, story] of files) writeFileSync(join(out, `${id}.json`), print(story));
  const left = readdirSync(out).filter((file) => !files.has(file.replace(/\.json$/, '')));
  if (left.length > 0) throw new Error(`No page text any more, so delete by hand from public/data/story: ${left.join(', ')}`);
  process.stdout.write(`${[...files].map(([id, { cites, sources }]) => `${id}: ${Object.keys(cites).length} passages, ${sources.length} sources`).join('\n')}\n`);
}
