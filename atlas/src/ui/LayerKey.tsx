// The key of the map, which is also the switch for each layer. It is built from the same marks as the map: see map/table/key.ts.
import { useEffect, useMemo, useRef } from 'react';
import type { AtlasData } from '../data/load.ts';
import { menu } from '../map/layers/trade.ts';
import { othersHold } from '../map/table/ground-of.ts';
import type { Span } from '../model/data.ts';
import { keyOf } from '../map/table/key.ts';
import { goodsWays } from '../map/table/ways.ts';
import { useAtlas } from './state.ts';

/** Goods of a record that no line can show, with its years: 22,000,000 pesos from Mexico to Santo Domingo in a hundred years (santo_domingo/flw/006). */
const UNDRAWN: Record<string, Span[]> = { royal_subsidy: [[1690, 1790]] };

/** Some records are of a trade that never touched the places of this map: their goods stay in the menu, and it says so. */
export function goodsOf(data: AtlasData) {
  const lined = new Map(menu({ ...data, flows: { ...data.flows, flows: data.flows.flows.filter(({ from, to }) => goodsWays(from, to, data).length > 0) } }).map(({ id, years }) => [id, years]));
  return menu(data).map((good) => ({ ...good, years: [...good.years, ...(UNDRAWN[good.id] ?? [])], lines: lined.get(good.id) ?? [] }));
}

export function LayerKey({ data }: { data: AtlasData }) {
  const { layers, year, good, toggle, setGood } = useAtlas();
  const host = useRef<HTMLDivElement>(null);
  const key = useMemo(() => keyOf({ list: goodsOf(data), choose: setGood }, toggle), [data, setGood, toggle]);

  useEffect(() => {
    host.current!.append(key.element);
    const watch = new ResizeObserver(() => key.edge());
    watch.observe(key.element);
    // The words are wider or narrower once the letters of the atlas are in.
    void document.fonts.ready.then(() => key.edge());
    return () => { watch.disconnect(); key.element.remove(); };
  }, [key]);
  useEffect(() => key.set(layers), [key, layers]);
  useEffect(() => key.time(year, good, othersHold(data, year)), [key, data, year, good]);

  return <div ref={host} className="tbl-keyhost" onKeyDown={(event) => { if (event.key === 'Escape' && key.shut()) { event.stopPropagation(); event.preventDefault(); } }} />;
}
