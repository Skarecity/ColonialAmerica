// The key of the map, which is also the switch for each layer. It is built from the same marks as the map: see map/table/key.ts.
import { useEffect, useMemo, useRef } from 'react';
import type { AtlasData } from '../data/load.ts';
import { menu } from '../map/layers/trade.ts';
import { keyOf } from '../map/table/key.ts';
import { useAtlas } from './state.ts';

export function LayerKey({ data }: { data: AtlasData }) {
  const { layers, year, good, toggle, setGood } = useAtlas();
  const host = useRef<HTMLDivElement>(null);
  const key = useMemo(() => keyOf({ list: menu(data), choose: setGood }, toggle), [data, setGood, toggle]);

  useEffect(() => {
    host.current!.append(key.element);
    const watch = new ResizeObserver(() => key.edge());
    watch.observe(key.element);
    // The words are wider or narrower once the letters of the atlas are in.
    void document.fonts.ready.then(() => key.edge());
    return () => { watch.disconnect(); key.element.remove(); };
  }, [key]);
  useEffect(() => key.set(layers), [key, layers]);
  useEffect(() => key.time(year, good), [key, year, good]);

  return <div ref={host} className="tbl-keyhost" onKeyDown={(event) => { if (event.key === 'Escape' && key.shut()) { event.stopPropagation(); event.preventDefault(); } }} />;
}
