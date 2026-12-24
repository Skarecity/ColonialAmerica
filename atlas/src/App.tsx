// The whole atlas on one table: the map, its key, the years, the search, and the page of whatever the reader has chosen.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type AtlasData, loadAtlas } from './data/load.ts';
import { AboutPage } from './map/AboutPage.tsx';
import { sceneAt } from './map/scene.ts';
import { type Subject, type TableMap, mountMap } from './map/TableMap.ts';
import { PlacePage } from './pages/PlacePage.tsx';
import { LayerKey } from './ui/LayerKey.tsx';
import { Search } from './ui/Search.tsx';
import { TimeSlider } from './ui/TimeSlider.tsx';
import { atlas, useAtlas } from './ui/state.ts';

export function App() {
  const [data, setData] = useState<AtlasData | null>(null), [failed, setFailed] = useState<string | null>(null), [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(null);
    loadAtlas().then((found) => live && setData(found), (error: Error) => live && setFailed(error.message));
    return () => { live = false; };
  }, [tries]);
  if (data) return <Table data={data} />;
  return (
    <main className="tbl">
      {failed ? <div className="tbl-notice" role="alert"><p>{failed}</p><button type="button" className="tbl-button" onClick={() => setTries(tries + 1)}>Try again</button></div>
        : <p className="tbl-wait" role="status">Laying out the map</p>}
    </main>
  );
}

function Table({ data }: { data: AtlasData }) {
  const { year, place, sheet, layers, good } = useAtlas();
  const [about, setAbout] = useState<Subject | null>(null), [flat, setFlat] = useState(false), [tries, setTries] = useState(0);
  const frame = useRef<HTMLElement>(null), host = useRef<HTMLDivElement>(null), map = useRef<TableMap | null>(null);
  const scene = useMemo(() => sceneAt(data, year, good), [data, year, good]);
  /** What the sheet is about, while one is open. */
  const subject = sheet ? about : null, paged = place !== null || subject !== null;

  useLayoutEffect(() => {
    const ids = new Set(data.places.map(({ id }) => id));
    if (atlas.get().good === null) atlas.setGood('sugar');
    return atlas.start((id) => ids.has(id));
  }, [data]);

  /** What the page and the panels cover of the map. On a narrow screen without a page the islands lie low, over a strip of South America, and
   *  their blocks have the sea above. When the sheet opens or closes, the map holds the picture still under the reader's hand. */
  const cover = useCallback(() => {
    const table = frame.current!, title = table.querySelector<HTMLElement>('.tbl-title')!, key = table.querySelector<HTMLElement>('.tbl-key'), rail = table.querySelector<HTMLElement>('.tbl-rail')!;
    const [w, h] = [table.clientWidth, table.clientHeight], page = table.querySelector<HTMLElement>('.tbl-page'), open = page !== null;
    // A page that is widened covers more. The key under it changes its width at the same time, which brings us here.
    if (w >= 1200) { map.current?.roof(0); const right = page?.offsetWidth ?? 0; map.current?.setPadding({ top: 10, right, bottom: 6, left: 0 }, { right }); return; }
    const sheet = h < 560 ? 56 : w < 520 ? 218 : 180;
    table.style.setProperty('--title', `${title.offsetHeight}px`);
    table.style.setProperty('--sheet', `${sheet}px`);
    table.style.setProperty('--years', `${rail.offsetHeight}px`);
    const room = table.querySelector<HTMLElement>('.tbl-map')!.offsetHeight, top = title.offsetHeight + (h < 560 ? 26 : 100);
    if (key?.dataset.open !== 'true') map.current?.roof(title.offsetHeight + (key?.offsetHeight ?? 0));
    map.current?.setPadding(open ? { top, right: 0, bottom: sheet, left: 0 } : { top: Math.max(top, room - 0.72 * w), right: 0, bottom: 0, left: 0 }, { top: title.offsetHeight + (key?.offsetHeight ?? 0), bottom: open ? sheet : 0 });
  }, []);

  useEffect(() => {
    const made = mountMap(host.current!, data, { open: (id) => atlas.open(id), about: (next) => { if (atlas.get().place) made.select(null); setAbout(next); atlas.about(); }, kind: (kind) => setFlat(kind === 'flat'), again: () => setTries((n) => n + 1) });
    map.current = made;
    cover();
    const watch = new ResizeObserver(cover);
    for (const part of [frame.current!, ...frame.current!.querySelectorAll('.tbl-title, .tbl-key, .tbl-rail')]) watch.observe(part);
    return () => { watch.disconnect(); made.dispose(); map.current = null; };
  }, [data, cover, tries]);
  useEffect(() => map.current?.setScene(scene, layers), [scene, layers, tries]);
  useLayoutEffect(cover, [paged, cover]);
  useEffect(() => { if (!subject) map.current?.select(place); }, [place, subject, tries]);

  // The whole document listens, since the cursor may be nowhere once a place is opened from the search.
  useEffect(() => {
    if (!paged) return;
    const keys = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) atlas.close(); };
    document.addEventListener('keydown', keys);
    return () => document.removeEventListener('keydown', keys);
  }, [paged]);
  return (
    <main className="tbl" ref={frame} data-flat={flat}>
      <div className="tbl-board" />
      <header className="tbl-title">
        <h1>The Caribbean, {year}</h1>
        <p>Who lived here, who was brought here from Africa, and the goods that were shipped away.</p>
      </header>
      <Search places={data.places} />
      <LayerKey data={data} />
      <TimeSlider coverage={data.coverage} data={data} />
      <div className="tbl-map" ref={host} />
      {place ? <PlacePage id={place} year={year} data={data} /> : subject && <AboutPage subject={subject} scene={scene} data={data} openPlace={atlas.open} about={setAbout} close={atlas.close} />}
    </main>
  );
}
