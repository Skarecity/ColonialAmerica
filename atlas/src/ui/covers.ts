import { type RefObject, useEffect, useSyncExternalStore } from 'react';

/** On a narrow screen the page is a sheet from below, as in table.css. */
export const NARROW = '(max-width: 1199px)';
export const useNarrow = () => useSyncExternalStore(
  (changed) => { const query = matchMedia(NARROW); query.addEventListener('change', changed); return () => query.removeEventListener('change', changed); },
  () => matchMedia(NARROW).matches, () => false);

/** While a page wholly covers the map, nothing under it takes the focus or is read out. The years stay in reach below it, and so does the
 *  search, which comes up over the page as soon as the cursor is in it. Call it before whatever gives the focus back to a part of the map. */
export function useCovers(page: RefObject<HTMLElement | null>, whole: boolean) {
  useEffect(() => {
    if (!whole) return;
    const under = page.current!.parentElement!.querySelectorAll<HTMLElement>(':scope > :is(.tbl-title, .tbl-keyhost, .tbl-map)');
    for (const part of under) part.inert = true;
    return () => { for (const part of under) part.inert = false; };
  }, [page, whole]);
}
