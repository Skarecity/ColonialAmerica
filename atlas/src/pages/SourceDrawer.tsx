// The drawer that opens from every "source" mark: what the source says, where it is, and how far to trust it.
import { type KeyboardEvent, useEffect, useMemo, useRef } from 'react';
import type { AtlasEvent, FullCite, PlaceFile, Source, Span } from '../model/data.ts';
import type { Kind } from '../model/types.ts';
import { isUnread, range, UNREAD, upTo } from '../model/rules.ts';
import type { StoryFile } from './types.ts';
import './SourceDrawer.css';

/** One item of the page with its passage, and the figure it belongs to where it has one. */
export interface Found {
  cite: FullCite;
  title?: string;
  /** In English, for a quotation that is not. */
  translation?: string;
  /** `3,849 people`, with the years it is for. */
  figure?: string;
  when?: string;
  kind?: Kind;
  model?: string;
  warn?: string;
}

interface Amount { value: number | null; low?: number; high?: number; limit?: 'upper'; unit: string }
const number = (n: number) => n.toLocaleString('en-GB', { maximumFractionDigits: 2 });

/** The figure in words, or null where the record gives none. An open range says so: `at least 500 people`. */
export function amount(f: Amount): string | null {
  const band = range(f);
  if (band) return upTo(f, `${band[0] === band[1] ? number(band[0]) : `${number(band[0])} to ${number(band[1])}`} ${f.unit}`);
  if (f.low !== undefined && f.high === undefined) return `at least ${number(f.low)} ${f.unit}`;
  if (f.high !== undefined && f.low === undefined) return `at most ${number(f.high)} ${f.unit}`;
  return null;
}
export const span = ([from, to]: Span) => (from === to ? String(from) : `${from} to ${to}`);

/** Every item of the page, also the second witnesses kept inside `also`, by the ids that a page may cite. */
export function itemsOf(file: PlaceFile, story: StoryFile | null): Map<string, Found> {
  const found = new Map<string, Found>();
  const add = (id: string, item: Found) => {
    for (const key of [id, item.cite.item]) if (!found.has(key)) found.set(key, item);
  };
  type Counted = { id: string; kind: Kind; model?: string; warn?: string; cite: FullCite; also?: Counted[] } & Amount;
  const figures = <T extends Counted>(list: T[], when: (item: T) => string) => {
    for (const item of list) {
      const { kind, model, warn, cite } = item;
      add(item.id, { cite, figure: amount(item) ?? undefined, when: when(item), kind, model, warn });
      figures((item.also ?? []) as T[], when);
    }
  };
  figures(file.facts, (fact) => span(fact.years ?? [fact.year, fact.year]));
  figures(file.flows, (flow) => span([flow.yearFrom, flow.yearTo]) + (flow.per === 'period' && flow.yearFrom < flow.yearTo ? ', all the years together' : flow.per === 'year' && flow.yearFrom < flow.yearTo ? ', in an average year' : ''));
  for (const { id, cite, warn } of [...file.ties, ...file.life, ...file.economy, ...file.motherCountry]) add(id, { cite, warn });
  for (const { id, cite, warn, title, year } of file.events as AtlasEvent[]) add(id, { cite, warn, title: `${title}, ${year}` });
  // The quotations and relations of a story may stand in another dossier's file: the story has them in full, its `cites` only the passage.
  for (const { id, cite, warn } of story?.records ?? []) add(id, { cite, warn });
  for (const { id, cite, translation, author, work, year } of [...file.quotes, ...(story?.quotes ?? [])]) add(id, { cite, translation, title: `${author}, ${work}, ${year}` });
  for (const cites of [file.land?.cites, story?.cites]) for (const [id, cite] of Object.entries(cites ?? {})) add(id, { cite });
  return found;
}

const READ: Record<FullCite['verification'], string> = {
  read_in_source: 'We read this passage in the source.',
  search_snippet: 'We saw only a search extract, not the page itself.',
  recalled: 'From general knowledge, not checked.',
};
const KINDS: Record<Kind, string> = { counted: 'Counted', estimated: 'Estimated', modelled: 'Modelled' };
const WHAT: Record<Kind, string> = {
  counted: 'from a census, tax list, customs book or register',
  estimated: 'a judgement by someone of the time or by a historian',
  modelled: 'worked out by a rule from other evidence',
};

/** Solid, hatched, dashed or, for a figure that we have not read in its source, open; and always the words as well. */
export function KindMark({ kind, model, unread }: { kind: Kind; model?: string; unread: boolean }) {
  return <span className="pg-kind" data-unread={unread || undefined}><i data-kind={unread ? 'unread' : kind} aria-hidden="true" />{KINDS[kind].toLowerCase()}{kind === 'modelled' && model ? ` by ${model === 'This atlas' ? 'this atlas' : model}` : ''}{unread && `, ${UNREAD}`}</span>;
}

export function Citation({ source }: { source: Source }) {
  return source.url
    ? <a href={source.url} target="_blank" rel="noreferrer">{source.citation}<span className="pg-hidden"> (opens a new page)</span></a>
    : <>{source.citation}</>;
}

function Item({ found: { cite, title, translation, figure, when, kind, model, warn }, sources }: { found: Found; sources: Map<string, Source> }) {
  const passages = [{ evidence: cite.evidence, sourceId: undefined as string | undefined }, ...(cite.more ?? [])].filter((p) => p.evidence);
  const cited = [...new Set([...cite.sourceIds, ...(cite.more ?? []).flatMap((p) => p.sourceId ?? [])])].flatMap((id) => sources.get(id) ?? []);
  return (
    <li className="pg-item">
      {title && <h4>{title}</h4>}
      {figure && <p className="pg-item-figure"><b>{figure}</b>{when && <span>{when}</span>}</p>}
      <p>{cite.text}</p>
      {translation && <p>In English: {translation}</p>}
      {kind && <p className="pg-item-kind"><KindMark kind={kind} model={model} unread={isUnread({ cite })} /> <small>{WHAT[kind]}</small></p>}
      {warn && <p className="pg-warn"><strong>Take care. </strong>{warn}</p>}
      {cite.formula && <><h5>How the figure was worked out</h5><p>{cite.formula}</p></>}
      {passages.length > 0 && <>
        <h5>{passages.length > 1 ? 'The passages' : 'The passage'}</h5>
        {passages.map(({ evidence, sourceId }, i) => (
          <figure key={i}>
            <blockquote>{evidence}</blockquote>
            {passages.length > 1 && sourceId && sources.get(sourceId) && <figcaption>{sources.get(sourceId)!.citation}</figcaption>}
          </figure>
        ))}
        <p className="pg-small">Given as our copy of the source prints it, with its old spelling and any faults of the scan.</p>
      </>}
      <h5>{cited.length > 1 ? 'Sources' : 'Source'}</h5>
      {cited.length > 0
        ? <ul className="pg-item-sources">{cited.map((source) => <li key={source.id}><Citation source={source} /></li>)}</ul>
        : <p>No source is recorded for this.</p>}
      <p className="pg-read">{READ[cite.verification]}</p>
      {cite.recalledPart && <p className="pg-read">Not in the passage we read, and not checked unless a source is named: {cite.recalledPart.replace(/^general knowledge[^:]*:\s*/i, '')}</p>}
    </li>
  );
}

export function SourceDrawer({ items, file, story, onClose }: { items: string[]; file: PlaceFile; story: StoryFile | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const all = useMemo(() => itemsOf(file, story), [file, story]);
  const sources = useMemo(() => new Map([...file.sources, ...(story?.sources ?? [])].map((source) => [source.id, source])), [file, story]);
  const found = [...new Set(items.flatMap((id) => all.get(id) ?? []))];
  const missing = items.filter((id) => !all.has(id)).length;

  // A modal <dialog> keeps the focus inside, makes the page behind it inert, and gives the focus back when it closes.
  useEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    if (!element.open) element.showModal();
    return () => { element.close(); if (opener?.isConnected) opener.focus(); };
  }, []);
  useEffect(() => { dialog.current!.scrollTop = 0; }, [items]);

  // Escape closes the drawer alone: the page behind listens for the same key.
  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };
  return (
    <dialog ref={dialog} className="pg-drawer" aria-labelledby="pg-drawer-title" onKeyDown={keys} onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === dialog.current) onClose(); }}>
      <div className="pg-drawer-in">
        <div className="pg-drawer-head">
          <h3 id="pg-drawer-title" tabIndex={-1} autoFocus>{found.length > 1 ? `${found.length} sources for this` : 'The source'}</h3>
          <button type="button" className="tbl-close" onClick={onClose}>Close</button>
        </div>
        <ul>{found.map((item) => <Item key={item.cite.item} found={item} sources={sources} />)}</ul>
        {missing > 0 && <p className="pg-warn">{found.length === 0 ? 'We could not find the source of this in the page’s data. That is a fault of ours.' : `We could not find ${missing} more of the sources named here. That is a fault of ours.`}</p>}
      </div>
    </dialog>
  );
}
