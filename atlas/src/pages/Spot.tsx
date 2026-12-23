// Where the reader is on the page, so that what changes above, with the year or the width, does not move the words away from under the eye.
import { Component, type RefObject } from 'react';

/** The line under what stays in view at the head of the page. */
const lineOf = (page: HTMLElement) => page.getBoundingClientRect().top + parseFloat(getComputedStyle(page).scrollPaddingTop);
const below = (line: number) => (each: Element) => { const { bottom, height } = each.getBoundingClientRect(); return height > 0 && bottom > line; };
const partsOf = (page: HTMLElement) => [...page.querySelectorAll('.tbl-lead > *, .pg-body > :not(.pg-links)')];

/** For another width: the part of the page that stands just under the head, and how far down in it, from 0 to 1. */
export interface Spot { part: Element; down: number }
export function spotOf(page: HTMLElement): Spot | null {
  if (page.scrollTop === 0) return null;
  const line = lineOf(page);
  const part = partsOf(page).find(below(line));
  if (!part) return null;
  const { top, height } = part.getBoundingClientRect();
  return { part, down: Math.max(0, (line - top) / height) };
}
export function goBack(page: HTMLElement, { part, down }: Spot) {
  const { top, height } = part.getBoundingClientRect();
  page.scrollTop += top + down * height - lineOf(page);
}

/** Something on the page, its height on the screen, and whether it was a part that opens and stood open. */
interface Mark { element: Element; top: number; open: boolean }
/** For another year: `at` holds the parts that cross the same line, from the outside in; `seen` the words and pictures from there down, the nearest first. */
export interface Stood { at: Mark[]; seen: Mark[] }
/** The one thing on the page that goes with the year: its place among the events. */
const GOES_ALONG = '.pg-thisyear';
const hasWords = (element: Element) => element.localName === 'img' || [...element.childNodes].some(({ nodeType, nodeValue }) => nodeType === 3 && nodeValue!.trim() !== '');

export function whereStood(page: HTMLElement): Stood {
  const stood: Stood = { at: [], seen: [] };
  if (page.scrollTop === 0) return stood;
  const [line, foot] = [lineOf(page), page.getBoundingClientRect().bottom];
  const mark = (element: Element): Mark => ({ element, top: element.getBoundingClientRect().top, open: element.matches('details[open]') });
  const see = (row: Element[]) => {
    for (const element of row) {
      const { top, bottom, height } = element.getBoundingClientRect();
      if (height === 0 || bottom <= line || top >= foot || element.matches(GOES_ALONG) || !element.checkVisibility()) continue;
      if (hasWords(element)) stood.seen.push(mark(element));
      see([...element.children]);
    }
  };
  const parts = partsOf(page);
  see(parts);
  // What crosses the line comes first, and the outer before the inner.
  stood.seen.sort((a, b) => Math.max(a.top, line) - Math.max(b.top, line));
  for (let next = parts.find(below(line)); next; next = [...next.children].find(below(line))) stood.at.push(mark(next));
  return stood;
}
/**
 * The first words at the line or under it that the page still has stand where they stood. Where the new year has taken away all that was in
 * view, the part it was in stands still, but its end never goes above the line: what comes after it has not been read yet.
 */
export function holdStill(page: HTMLElement, { at, seen }: Stood) {
  // A part that the reader is in stays open, though in the new year it would stand folded.
  for (const { element, open } of at) if (open) element.setAttribute('open', '');
  const isThere = ({ element }: Mark) => element.isConnected && element.checkVisibility() && element.getBoundingClientRect().height > 0;
  const words = seen.find(isThere);
  const held = words ?? at.findLast(isThere);
  if (!held) return;
  const { top, height } = held.element.getBoundingClientRect();
  const moved = top - (words ? held.top : Math.max(held.top, lineOf(page) - height));
  if (Math.abs(moved) >= 1) page.scrollTop += moved;
}

/**
 * The page is changed as a whole when the year moves, also above the reader. Some browsers hold the words still by themselves, others do not.
 * React tells only a class of the moment before the page changes.
 */
export class KeepPlace extends Component<{ body: RefObject<HTMLElement | null> }> {
  override getSnapshotBeforeUpdate(): Stood {
    const page = this.page();
    return page ? whereStood(page) : { at: [], seen: [] };
  }
  override componentDidUpdate(_: unknown, __: unknown, stood: Stood) {
    const page = this.page();
    if (page) holdStill(page, stood);
  }
  override render() { return null; }
  private page() { return this.props.body.current?.closest<HTMLElement>('.pg-page') ?? null; }
}
