// The slider is moved while the reader is in the middle of a page. React runs here as in a browser, on a stand-in for its document that knows how
// high each part is, so the page itself is tested: without its guard (KeepPlace) these tests fail.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import type { PlaceFile } from '../../src/model/data.ts';
import type { StoryFile } from '../../src/pages/types.ts';

// ---- A document with heights: blocks stand under one another, or where their style puts them; a line of text holds 44 letters and is 20 px high.

const [LETTERS, LINE, VIEW, HEAD] = [44, 20, 844, 68];
const INLINE = new Set(['span', 'b', 'strong', 'small', 'button', 'a', 'i', 'em', 'cite', 'br']);
const VOID = { top: 0, bottom: 0, height: 0, left: 0, right: 0, width: 327 };
/** Changes with everything that is done to the document. */
let version = 0;

/** The few selectors that the page uses on itself: `h3`, `#pg-day`, `.pg-page`, `details[open]`. */
const selectors = new Map<string, RegExpExecArray>();
function selectorOf(text: string): RegExpExecArray {
  const known = selectors.get(text) ?? /^(?=.)([a-z]+\d?)?(?:#([\w-]+))?(?:\.([\w-]+))?(?:\[(\w+)\])?$/.exec(text);
  if (!known) throw new Error(`The stand-in does not know the selector ${text}`);
  selectors.set(text, known);
  return known;
}

class Knot {
  parentNode: Tag | null = null;
  ownerDocument = page;
  nodeType: number;
  nodeName: string;
  constructor(type: number, name: string) { this.nodeType = type; this.nodeName = name; }
  get parentElement() { return this.parentNode; }
  get isConnected(): boolean { return this === (page.body as Knot) || (this.parentNode?.isConnected ?? false); }
  get nextSibling(): Knot | null { const all = this.parentNode?.childNodes ?? []; return all[all.indexOf(this) + 1] ?? null; }
  addEventListener() {}
  removeEventListener() {}
}
class Words extends Knot {
  data: string;
  constructor(text: string) { super(3, '#text'); this.data = text; }
  get nodeValue() { return this.data; }
  set nodeValue(text: string) { this.data = text; version++; }
  get textContent() { return this.data; }
}
class Tag extends Knot {
  childNodes: Knot[] = [];
  attributes = new Map<string, string>();
  style: Record<string, unknown> = { setProperty(name: string, value: string) { this[name] = value; } };
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  clientWidth = 327;
  rolled = 0;
  localName: string;
  constructor(name: string) { super(1, name.toUpperCase()); this.localName = name; }
  get tagName() { return this.nodeName; }
  get nodeValue() { return null; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get children() { return this.childNodes.filter((one): one is Tag => one instanceof Tag); }
  get childElementCount() { return this.children.length; }
  get textContent(): string { return this.childNodes.map((one) => (one as Tag | Words).textContent).join(''); }
  set textContent(text: string) { this.childNodes = []; if (text) this.appendChild(new Words(text)); version++; }
  get className() { return this.getAttribute('class') ?? ''; }
  insertBefore(child: Knot, before: Knot | null) {
    child.parentNode?.removeChild(child);
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, child);
    child.parentNode = this; version++;
    return child;
  }
  appendChild(child: Knot) { return this.insertBefore(child, null); }
  removeChild(child: Knot) { this.childNodes = this.childNodes.filter((one) => one !== child); child.parentNode = null; version++; return child; }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  hasAttribute(name: string) { return this.attributes.has(name); }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); version++; }
  removeAttribute(name: string) { this.attributes.delete(name); version++; }
  matches(selector: string): boolean {
    const [, tag, id, name, attribute] = selectorOf(selector);
    return (!tag || this.localName === tag) && (!id || this.getAttribute('id') === id) && (!name || this.className.split(' ').includes(name)) && (!attribute || this.hasAttribute(attribute));
  }
  closest(selector: string): Tag | null { return this.matches(selector) ? this : this.parentNode?.closest(selector) ?? null; }
  all(): Tag[] { return this.children.flatMap((one) => [one, ...one.all()]); }
  querySelector(selector: string) { return this.all().find((one) => one.matches(selector)) ?? null; }
  querySelectorAll(selector: string) {
    if (selector !== '.tbl-lead > *, .pg-body > :not(.pg-links)') return this.all().filter((one) => one.matches(selector));
    return [...this.querySelector('.tbl-lead')!.children, ...this.querySelector('.pg-body')!.children.filter((one) => !one.matches('.pg-links'))];
  }
  /** The page is the only thing that scrolls, and it goes no further than its end, as in a browser. */
  get scrollTop() { return Math.max(0, Math.min(this.rolled, heights().end - VIEW)); }
  set scrollTop(to: number) { this.rolled = to; this.rolled = this.scrollTop; }
  checkVisibility() { return heights().of.has(this); }
  getBoundingClientRect() {
    if (this.matches('.pg-page')) return { ...VOID, bottom: VIEW, height: VIEW };
    const found = heights().of.get(this);
    const top = (found?.top ?? 0) - this.closest('.pg-page')!.scrollTop;
    return found ? { ...VOID, top, bottom: top + found.height, height: found.height } : VOID;
  }
}

let measured = { version: -1, end: 0, of: new Map<Tag, { top: number; height: number }>() };
function heights() {
  if (measured.version === version) return measured;
  const of = new Map<Tag, { top: number; height: number }>();
  const lay = (tag: Tag, top: number): number => {
    let [height, letters] = [0, 0];
    const line = () => { height += Math.ceil(letters / LETTERS) * LINE; letters = 0; };
    const inside = (child: Knot): void => {
      if (child instanceof Words) letters += child.data.length;
      else if (child instanceof Tag && child.style.top !== undefined) lay(child, top + parseFloat(String(child.style.top)));
      else if (child instanceof Tag && INLINE.has(child.localName)) {
        const first = letters;
        child.childNodes.forEach(inside);
        if (letters > first) of.set(child, { top: top + height + Math.floor(first / LETTERS) * LINE, height: LINE * (Math.ceil(letters / LETTERS) - Math.floor(first / LETTERS)) });
      } else if (child instanceof Tag) { line(); height += lay(child, top + height); }
    };
    // A folded part shows its first line alone. A drawing is as high as it says.
    if (tag.localName === 'img') height = 200;
    else if (tag.localName === 'svg') height = Number(tag.getAttribute('height')) || 0;
    else (tag.localName === 'details' && !tag.hasAttribute('open') ? tag.children.filter((one) => one.localName === 'summary') : tag.childNodes).forEach(inside);
    line();
    const fixed = parseFloat(String(tag.style.height ?? ''));
    if (fixed > 0) height = fixed;
    if (height > 0) of.set(tag, { top, height });
    return height;
  };
  const root = page.body.querySelector('.pg-page');
  measured = { version, of, end: root ? HEAD + lay(root, HEAD) : 0 };
  return measured;
}

const page = { nodeType: 9, nodeName: '#document', activeElement: null as Tag | null, defaultView: globalThis, addEventListener() {}, removeEventListener() {},
  createElement: (name: string) => new Tag(name), createElementNS: (space: string, name: string) => Object.assign(new Tag(name), { namespaceURI: space }), createTextNode: (text: string) => new Words(text), body: null as unknown as Tag };
page.body = new Tag('body');
page.activeElement = page.body;

// ---- The page on it

const json = (file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8'));
const data = { places: json('places.json'), facts: json('facts-map.json'), flows: json('flows.json'), holdings: json('holdings.json'), events: json('events.json'), coverage: json('coverage.json'), areas: json('areas/caribbean.geojson') } as AtlasData;
/** Every so many years, and at each end of a chapter. PAGE_YEARS=1 walks through every year. */
const STEP = Number(process.env.PAGE_YEARS ?? 21);
let root: Root;
let View: typeof import('../../src/pages/PlacePage.tsx').PlaceView;
let show: (year: number) => void;
let sheet: Tag;

beforeAll(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', page);
  vi.stubGlobal('HTMLIFrameElement', class {});
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('getComputedStyle', () => ({ scrollPaddingTop: `${HEAD}px` }));
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const { createRoot } = await import('react-dom/client');
  ({ PlaceView: View } = await import('../../src/pages/PlacePage.tsx'));
  root = createRoot(page.body as unknown as HTMLElement);
});
afterAll(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

function open(id: string, story: boolean) {
  const [file, told] = [json(`place/${id}.json`) as PlaceFile, story ? (json(`story/${id}.json`) as StoryFile) : null];
  show = (year) => { act(() => root.render(<aside className="pg-page"><View key={id} file={file} story={told} data={data} year={year} openPlace={() => {}} /></aside>)); sheet = page.body.querySelector('.pg-page')!; };
}
/** What a reader sees under the head: every piece of text that is still in view, from the top. */
const inView = () => sheet.all().filter((one) => /^(h[34]|p|li|dt|dd|tr|summary)$/.test(one.localName) && !one.closest('.pg-thisyear') && one.checkVisibility() && one.getBoundingClientRect().bottom > HEAD && one.getBoundingClientRect().top < VIEW)
  .map((one) => ({ one, text: one.textContent, top: one.getBoundingClientRect().top })).sort((a, b) => a.top - b.top);
const topOf = (one: Tag) => one.getBoundingClientRect().top;
/** Puts the middle of a piece of text on the reading line. */
const readAt = (one: Tag) => { sheet.scrollTop += topOf(one) + one.getBoundingClientRect().height / 2 - HEAD; };
const find = (name: string, text: string) => sheet.querySelectorAll(name).find((one) => one.checkVisibility() && one.textContent.includes(text))!;

describe('a page whose year is moved under the reader', () => {
  it('stays where the reader is when the words at the line go away: Saint-Domingue from 1791 to 1792, at the end of a day here', () => {
    open('saint_domingue', true);
    show(1791);
    const last = sheet.querySelector('#pg-day')!.all().filter((one) => one.localName === 'dd').at(-1)!;
    readAt(last);
    const heading = sheet.querySelector('#pg-relations')!.querySelector('h3')!;
    const stood = topOf(heading);
    expect(stood).toBeGreaterThan(HEAD);
    show(1792);
    expect(last.isConnected).toBe(false);
    expect(heading.textContent).toBe('Who dealt with whom in 1792');
    expect(Math.abs(topOf(heading) - stood)).toBeLessThanOrEqual(1);
  });

  it('does not shut a table that the reader is in: Saint-Domingue from 1792 to 1791, in the other figures for goods', () => {
    open('saint_domingue', true);
    show(1792);
    const table = sheet.querySelectorAll('details[open]').find((one) => one.textContent.startsWith('Other figures for goods'))!;
    const row = table.querySelectorAll('tr').at(-3)!;
    readAt(row);
    const stood = topOf(row);
    show(1791);
    expect(table.hasAttribute('open')).toBe(true);
    expect(Math.abs(topOf(row) - stood)).toBeLessThanOrEqual(1);
    // Nobody is in it now, so the slider folds it as it folds it for everyone.
    show(1792);
    sheet.scrollTop = 0;
    show(1791);
    expect(table.hasAttribute('open')).toBe(false);
  });

  for (const [id, story] of [['barbados', true], ['saint_domingue', true], ['kalinago', true], ['jamaica', false], ['dominica', false]] as const) {
    it(`keeps in its place the first thing that is still there, wherever the reader is on the page of ${id}`, () => {
      open(id, story);
      const ends = story ? (json(`story/${id}.json`) as StoryFile).periods.flatMap(({ from, to }) => [from, to]) : [1713, 1741, 1751];
      const years = [...new Set([...ends, ...Array.from({ length: Math.ceil(311 / STEP) }, (_, i) => 1493 + i * STEP)])].filter((year) => year > 1492 && year < 1804);
      let [moves, i] = [0, 0];
      for (const year of years) {
        show(year);
        // To the next year and back, each time from another part of the page.
        for (const next of [year + 1, year]) {
          i += 0.382;
          sheet.scrollTop = 200 + (i % 1) * (heights().end - VIEW - 900);
          const before = inView();
          show(next);
          const still = before.find(({ one }) => one.isConnected && one.checkVisibility());
          // At its very end a page that has become shorter cannot move further.
          if (!still || sheet.scrollTop >= heights().end - VIEW) continue;
          moves += 1;
          expect(Math.abs(topOf(still.one) - still.top), `${year} to ${next}, at ${before[0]!.text.slice(0, 60)}, then ${still.text.slice(0, 60)}`).toBeLessThanOrEqual(1);
        }
      }
      expect(moves).toBeGreaterThan(years.length * 1.5);
    }, 120_000);
  }
});
