// The words that go with a scene: one row at a time with what we know, and the list of them all.
import { type KeyboardEvent, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { Cited, SourceContext } from '../cite.tsx';
import { otherTime } from '../pictures.ts';
import { BASIS, groupsOf, type Row, type Sheet, sourcesOf } from './sheet.ts';

/** Opens the sources of the scene. The page's own drawer knows only the page's records: those are handed on to it. */
export function Sources({ sheet, year, children }: { sheet: Sheet; year?: number; children: ReactNode }) {
  const page = useContext(SourceContext);
  const [ids, setIds] = useState<string[] | null>(null);
  const open = (asked: string[]) => (sourcesOf(asked, sheet).works.length > 0 ? setIds(asked) : page(asked));
  return (
    <SourceContext value={open}>
      {children}
      {ids && <Drawer sheet={sheet} year={year} ids={ids} close={() => setIds(null)} page={page} />}
    </SourceContext>
  );
}

export function Drawer({ sheet, year, ids, close, page }: { sheet: Sheet; year?: number; ids: string[]; close: () => void; page: (items: string[]) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { items, works } = sourcesOf(ids, sheet);
  useEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    if (!element.open) element.showModal();
    return () => { element.close(); if (opener?.isConnected) opener.focus(); };
  }, []);
  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  // The page's drawer opens once this one has shut, and so gives the focus back to the mark that opened this one.
  const handOn = () => { close(); setTimeout(() => page(items)); };
  return (
    <dialog ref={dialog} className="scene-drawer" aria-labelledby="scene-drawer-title" onKeyDown={keys} onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === dialog.current) close(); }}>
      <div>
        <div className="scene-drawer-head">
          <h3 id="scene-drawer-title" tabIndex={-1} autoFocus>{works.length + items.length > 1 ? 'The sources' : 'The source'}</h3>
          <button type="button" onClick={close}>Close</button>
        </div>
        <ul>
          {works.map(({ id, citation, url, picture, made, title }) => {
            const other = made !== undefined && year !== undefined && otherTime(made, year);
            return (
              <li key={id}>
                {picture && <img src={picture} alt={title ?? ''} loading="lazy" onError={(event) => { event.currentTarget.hidden = true; }} />}
                <p>{other && <><strong>{other}</strong> </>}{url ? <a href={url} target="_blank" rel="noreferrer">{citation}<span className="scene-hidden"> (opens a new page)</span></a> : citation}</p>
              </li>
            );
          })}
          {items.length > 0 && <li><button type="button" onClick={handOn}>{items.length > 1 ? `${items.length} records on this page` : 'A record on this page'}</button></li>}
        </ul>
      </div>
    </dialog>
  );
}

export function Card({ row, missing }: { row: Row; /** The model is open and has no mesh for this row. */ missing: boolean }) {
  const { word, says } = BASIS[row.basis];
  return (
    <>
      <h4>{row.label}</h4>
      <p className="scene-basis" data-basis={row.basis}><b>{word}.</b> {says}</p>
      <p><Cited items={row.seen_in} about={row.label}>{row.note} </Cited></p>
      {missing && <p className="scene-small">Not shown in the model.</p>}
      {row.seen_in.length === 0 && row.basis !== 'guessed' && <p className="scene-small">No source is recorded for this.</p>}
    </>
  );
}

/** How many of the rows are known in which way, in words. */
export function tally(rows: Row[]): string {
  const some = (Object.keys(BASIS) as (keyof typeof BASIS)[]).map((basis) => [basis, rows.filter((row) => row.basis === basis).length] as const).filter(([, n]) => n > 0);
  return some.map(([basis, n]) => `${n} ${BASIS[basis].word.toLowerCase()}`).join(', ');
}

export function List({ sheet, chosen, choose, open }: { sheet: Sheet; chosen: string | null; choose: (object: string) => void; open: boolean }) {
  return (
    <details className="scene-list" open={open}>
      <summary>Who and what is in the scene</summary>
      {groupsOf(sheet.rows).map(({ title, rows }) => (
        <section key={title} aria-label={title}>
          <h4>{title}</h4>
          <p className="scene-small">{tally(rows)}</p>
          <ol>{rows.map(({ object, label, basis }) => (
            <li key={object}>
              <button type="button" aria-current={object === chosen || undefined} onClick={() => choose(object)}>
                <span>{label}</span><small>{BASIS[basis].word.toLowerCase()}</small>
              </button>
            </li>
          ))}</ol>
        </section>
      ))}
    </details>
  );
}

export function Lede({ sheet }: { sheet: Sheet }) {
  return (
    <div className="scene-lede">
      <h3>{sheet.title}</h3>
      {sheet.lede.map(({ text, cites }) => <p key={text}><Cited items={cites} about={sheet.title}>{text} </Cited></p>)}
    </div>
  );
}
