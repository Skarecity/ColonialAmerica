// The page beside the map for what is not a place: a line of goods, a line of people, events, or a piece of ground.
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { type AtlasData, loadPlace, loadTrade } from '../data/load.ts';
import type { PlaceFile } from '../model/data.ts';
import { type OpenSource, Cited, SourceContext } from '../pages/cite.tsx';
import { itemsOf, KindMark, SourceDrawer } from '../pages/SourceDrawer.tsx';
import { useCovers, useNarrow } from '../ui/covers.ts';
import type { Subject } from './TableMap.ts';
import { CrossingsPanel } from './layers/CrossingsPanel.tsx';
import type { Crossing } from './layers/crossings.ts';
import { titleOf } from './layers/trade.ts';
import type { CrossingMark, LandMark, Scene } from './marks.ts';
import { number } from './table/dom.ts';
import { GROUPS } from './places.ts';
import { linesOf } from './table/lines.ts';
import { upper } from './table/words.ts';

interface Props { subject: Subject; scene: Scene; data: AtlasData; openPlace: (id: string) => void; about: (subject: Subject) => void; close: () => void }

export function AboutPage({ subject, scene, data, openPlace, about, close }: Props) {
  const [items, setItems] = useState<string[] | null>(null), [full, setFull] = useState(false);
  const title = useRef<HTMLHeadingElement>(null), page = useRef<HTMLElement>(null);
  const { name, body } = contents({ subject, scene, data, openPlace, about }, setItems);

  useCovers(page, useNarrow() && full);
  // A reader on the keyboard is taken to the page, and back to where they were when it closes.
  useEffect(() => { page.current!.scrollTop = 0; setFull(false); setItems(null); if (document.activeElement?.matches(':focus-visible')) title.current!.focus({ preventScroll: true }); }, [subject]);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => { if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true }); };
  }, []);
  return (
    <aside ref={page} className="tbl-page pg-page" data-open="true" data-full={full} aria-label={name}>
      <div className="tbl-head">
        <h2 ref={title} tabIndex={-1}>{name}</h2>
        <div className="pg-buttons">
          <button type="button" className="tbl-close tbl-readon" aria-expanded={full} onClick={() => setFull(!full)}>{full ? 'Show the map' : 'Read on'}</button>
          <button type="button" className="tbl-close" onClick={close}>Close</button>
        </div>
      </div>
      <SourceContext.Provider value={setItems}><div className="tbl-about">{body}</div></SourceContext.Provider>
      {items && <Source items={items} data={data} close={() => setItems(null)} />}
    </aside>
  );
}

function contents({ subject, scene, data, openPlace, about }: Omit<Props, 'close'>, openSource: OpenSource): { name: string; body: ReactNode } {
  const { year } = scene;
  const placeOf = (id: string) => data.places.find((place) => place.id === id), nameOf = (id: string) => placeOf(id)?.name ?? id;
  const link = (id: string) => { const place = placeOf(id); return place && (place.built || place.partial) ? <button key={id} type="button" className="tbl-link" onClick={() => openPlace(id)}>{place.name}</button> : <span key={id}>{nameOf(id)}</span>; };

  if (subject.type === 'people') {
    if (!subject.mark) return { name: 'Taken from Africa', body: <>{withoutLine(scene, data) && <p>{withoutLine(scene, data)}</p>}<CrossingsPanel data={data} year={year} destination={null} openSource={openSource} /></> };
    const { leg, from, to, places, who } = subject.mark as CrossingMark & Partial<Crossing>;
    const name = who === 'native_captives' ? 'Native people taken captive' : leg === 'ocean' ? 'People taken from Africa' : 'People sold on';
    return { name, body: <><CrossingsPanel data={data} year={year} destination={leg === 'ocean' ? to : from} native={who === 'native_captives'} openSource={openSource} /><p className="tbl-links">{(leg === 'ocean' ? places : [from, to]).map(link)}<button type="button" className="tbl-link" onClick={() => about({ type: 'people', mark: null })}>Everyone brought from Africa</button></p></> };
  }
  if (subject.type === 'goods') {
    const now = scene.routes.find(({ id }) => id === subject.mark.id), mark = now ?? subject.mark;
    const { from, to, label, kind, model, item, legal, ends } = mark;
    const leave = !!ends?.from?.length, islands = ends?.from?.length ? ends.from : ends?.to ?? [];
    return { name: titleOf(mark), body: <>
      {!now && <p className="pg-status">This record is not for {year}, so its line is not on the map now.</p>}
      <p>{label} <Cited items={[item]} about={label} /></p>
      <p><KindMark kind={kind} model={model} unread={!!mark.unread} /></p>
      {legal !== 'recorded' && <p>{legal === 'smuggled' ? 'Smuggled: the law of the time did not allow this trade.' : 'Partly smuggled: some of this trade was against the law of the time.'}</p>}
      {islands.length > 0 && <p>One figure for several islands together: it does not say how much {leave ? 'came from' : 'went to'} each. The thin lines, all alike, {leave ? 'come from' : 'lead to'} {islands.map((id, i) => <Fragment key={id}>{i > 0 && (i === islands.length - 1 ? ' and ' : ', ')}{link(id)}</Fragment>)}.</p>}
      <p className="tbl-note">The way the line takes over the sea is ours. No source here gives the course of a voyage.</p>
      <p className="tbl-links">{[from, to].map(link)}</p>
    </> };
  }
  if (subject.type === 'events') {
    const marks = scene.events.filter(({ id, places }) => subject.marks.some((mark) => mark.id === id) || places.includes(subject.place));
    return { name: `What happened in ${nameOf(subject.place)}`, body: <>
      {marks.length === 0 && <p>No event recorded here from {year - 5} to {year}.</p>}
      <ul className="tbl-events">{marks.map(({ id, year: when, title, warn, item }) => <li key={id}><b>{when}</b> <span>{title} <Cited items={[item]} about={`${title}, ${when}`} /></span>{warn && <small>{warn}</small>}</li>)}</ul>
      <p className="tbl-links">{link(subject.place)}</p>
    </> };
  }
  const { area, name } = subject;
  const known = data.areas.features.some(({ properties }) => properties.area === area);
  const marks = known ? scene.land.filter((mark) => mark.area === area) : [subject.held, subject.claim].filter((mark) => mark !== undefined);
  const tell = (mark: LandMark) => <div key={`${mark.level} ${mark.holder}`}><p>{upper(mark.label.slice(mark.name.length + 2))}. {mark.level === 'inferred' && <span className="tbl-note">This is inferred from other records.</span>}</p>{mark.note && <p className="tbl-note">{mark.note}</p>}</div>;
  const page = data.holdings.pages[area] ?? area;
  return { name, body: <><p className="tbl-note">{year}</p>{marks.map(tell)}{placeOf(page) && <p className="tbl-links">{link(page)}</p>}</> };
}

/** People landed in or round the Caribbean who have no line on the map, because the table names no island or port for them. */
export function withoutLine(scene: Scene, data: AtlasData): string {
  const marks = linesOf(scene, data, true, false).unplaced.filter(({ leg, places, landed }) => leg === 'ocean' && landed && places.every((id) => GROUPS.has(id)));
  if (!marks.length) return '';
  const [from, to] = marks[0]!.years, parts = marks.map(({ label, landed }) => `${label.split(':')[0]} (${number(landed!)})`);
  return `The map has no line for these people, because the table names no island or port where they were landed alive from ${from} to ${to}: ${parts.join('; ')}.`;
}

/** The drawer needs the file that holds the passage. */
function Source({ items, data, close }: { items: string[]; data: AtlasData; close: () => void }) {
  const [file, setFile] = useState<PlaceFile | 'failed' | null>(null);
  useEffect(() => {
    let live = true;
    fileOf(items[0]!, data).then((found) => live && setFile(found), () => live && setFile('failed'));
    return () => { live = false; };
  }, [items, data]);
  if (file === 'failed') return <p className="pg-status" role="alert">The source could not be loaded. Check the connection and try again.</p>;
  return file && <SourceDrawer items={items} file={file} story={null} onClose={close} />;
}

/** A record stands in the files of the places that it names. Only if none of them has it, it is in the file of the dossier it is named after. */
export async function fileOf(item: string, data: AtlasData, get?: Parameters<typeof loadPlace>[1]): Promise<PlaceFile> {
  const { source, warn } = data.flows.crossings;
  if (item === source.id) {
    const cite = { item, text: `${source.citation} ${warn}`, sourceIds: [source.id], verification: 'read_in_source' as const };
    return { ...NOTHING, land: { cites: { [item]: cite } }, sources: [source], place: data.places[0]! };
  }
  const dossier = item.split('/')[0]!, flow = data.flows.flows.find(({ id }) => id === item), event = data.events.find(({ id }) => id === item);
  for (const id of new Set([...(flow ? [flow.from, flow.to] : []), ...(event?.places ?? []), dossier])) {
    const place = data.places.find((row) => row.id === id);
    if (!place || !(place.built || place.partial)) continue;
    const file = await loadPlace(id, get);
    if (itemsOf(file, null).has(item)) return file;
  }
  return { ...(await loadTrade(dossier, get)), place: data.places[0]! };
}
const NOTHING = { facts: [], lines: [], flows: [], ties: [], life: [], economy: [], motherCountry: [], events: [], quotes: [], disputes: [], gaps: [] };
