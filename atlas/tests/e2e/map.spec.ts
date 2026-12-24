// The built atlas in a real browser, from a folder address as on the published site.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { SHORT } from '../../src/map/table/where.ts';

// Playwright is installed beside the project, not in it, so only what is used here is described.
interface Box { x: number; y: number; width: number; height: number }
interface Locator {
  first(): Locator; click(): Promise<void>; focus(): Promise<void>; count(): Promise<number>; boundingBox(): Promise<Box | null>;
  allTextContents(): Promise<string[]>; getAttribute(name: string): Promise<string | null>; selectOption(value: string): Promise<unknown>;
}
interface Page {
  goto(url: string): Promise<unknown>; locator(css: string, how?: { hasText?: string | RegExp }): Locator; url(): string; setViewportSize(size: { width: number; height: number }): Promise<void>;
  on(event: 'pageerror', listen: (error: Error) => void): void; on(event: 'console', listen: (message: { type(): string; text(): string; location(): { url: string } }) => void): void; on(event: 'request', listen: (request: { url(): string }) => void): void;
  evaluate<T>(run: () => T): Promise<T>; evaluate<T, G>(run: (given: G) => T, given: G): Promise<T>; addInitScript(run: () => void): Promise<void>; waitForTimeout(ms: number): Promise<void>; emulateMedia(media: { reducedMotion: 'no-preference' }): Promise<void>;
  keyboard: { press(key: string): Promise<void>; type(text: string): Promise<void> }; mouse: { move(x: number, y: number, how?: { steps: number }): Promise<void>; down(): Promise<void>; up(): Promise<void>; click(x: number, y: number): Promise<void> };
}
interface Expect { toBe(value: unknown): Promise<void>; toEqual(value: unknown): Promise<void>; toContain(value: unknown): Promise<void>; toHaveText(value: string | RegExp): Promise<void>; toHaveCount(n: number): Promise<void>; toHaveURL(value: RegExp): Promise<void>; toBeVisible(how?: { timeout: number; intervals?: number[] }): Promise<void>; toBeFocused(): Promise<void>; toBeGreaterThan(n: number): Promise<void>; toBeLessThan(n: number): Promise<void> }
interface Test {
  (name: string, run: (given: { page: Page }) => Promise<void>): void;
  beforeAll(run: () => Promise<void>): void; afterAll(run: () => void): void; beforeEach(run: (given: { page: Page }) => Promise<void>): void; afterEach(run: () => void): void;
}
const { test, expect } = createRequire(import.meta.url)('playwright/test') as { test: Test; expect: ((value: unknown) => Expect) & { poll(read: () => Promise<unknown>, how?: { timeout: number; intervals?: number[] }): Expect } };

const DIST = join(import.meta.dirname, '../../dist'), FOLDER = '/some/folder/';
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary' };
/** As strict as a page that hosts the atlas may be: nothing from elsewhere, and nothing fetched but the atlas's own files. */
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'";
let server: Server, home = '';
test.beforeAll(async () => {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('Build the atlas first: npm run build');
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    const file = join(DIST, pathname === FOLDER ? 'index.html' : pathname.startsWith(FOLDER) ? decodeURIComponent(pathname.slice(FOLDER.length)) : '..');
    if (!file.startsWith(join(DIST, '/')) || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-security-policy': POLICY });
    createReadStream(file).pipe(response);
  });
  await new Promise<void>((done) => server.listen(0, done));
  home = `http://localhost:${(server.address() as AddressInfo).port}${FOLDER}`;
});
test.afterAll(() => { server.closeAllConnections(); server.close(); });

/** Every test also checks these two at its end: nothing went wrong, and nothing was fetched from anywhere else. */
let faults: string[] = [], elsewhere: string[] = [];
test.beforeEach(async ({ page }) => {
  [faults, elsewhere] = [[], []];
  page.on('pageerror', (error) => faults.push(error.message));
  // Most places have no written story yet; the page asks for one and is told so.
  page.on('console', (message) => { if (message.type() === 'error' && !message.location().url.includes('/data/story/')) faults.push(message.text()); });
  page.on('request', (request) => { if (!/^(data|blob):/.test(request.url()) && !request.url().startsWith(home)) elsewhere.push(request.url()); });
});
test.afterEach(async () => {
  if (faults.length || elsewhere.length) throw new Error([...faults, ...elsewhere.map((url) => `asked another address: ${url}`)].join('\n'));
});

const ready = (page: Page) => expect(page.locator('.map-kit[data-state="ready"]')).toBeVisible({ timeout: 60_000 });
const places = async (page: Page) => (await page.locator('.map-list ul[aria-label="Places"] button').allTextContents()).sort();
const noWebGL = (page: Page) => page.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) { return kind.startsWith('webgl') ? null : (get as (...all: unknown[]) => unknown).call(this, kind, ...rest); } as typeof get; });

test('the map draws, and a click on Barbados opens it', async ({ page }) => {
  await page.goto(home);
  await ready(page);
  await expect(page.locator('h1')).toHaveText('The Caribbean, 1788');
  await expect(page.locator('.tbl').first()).toBeVisible();
  const name = page.locator('.tbl-name:not([data-off])', { hasText: 'Barbados' });
  await expect(name).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  const box = (await name.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.tbl-page h2').first()).toHaveText('Barbados');
  await expect(page).toHaveURL(/#barbados-1788$/);
  await page.locator('.tbl-close', { hasText: 'Close' }).click();
  await expect(page.locator('.tbl-page')).toHaveCount(0);
  await expect(page).toHaveURL(/#map-1788$/);
});

for (const [name, width, height] of [['desk', 1440, 900], ['phone', 390, 844]] as const) test(`at 1788, on a ${name}, Saint-Domingue has its block and its name, west of the block of Santo Domingo`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await page.goto(home);
  await ready(page);
  const middle = async (css: string, hasText?: string) => { const { x, width } = (await page.locator(css, { hasText }).boundingBox())!; return x + width / 2; };
  await expect(page.locator('.tbl-plate[data-id="saint_domingue"]:not([data-off])')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.tbl-name[data-id="saint_domingue"]:not([data-off])')).toHaveText(/^Saint-Domingue/);
  await page.waitForTimeout(500);
  const own = await middle('.tbl-plate[data-id="saint_domingue"]'), next = await middle('.tbl-plate[data-id="santo_domingo"]');
  if (own < 0 || own > width) throw new Error(`the block stands outside the screen, at ${own}`);
  await expect(own).toBeLessThan(next);
});

test('with motion allowed, blocks and names come in within a second of the map', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    let since = 0;
    const seen = (part: string) => { const element = document.querySelector(`.tbl-${part}[data-id="jamaica"]:not([data-off])`); return !!element && Number(getComputedStyle(element).opacity) > 0.9; };
    const look = () => {
      if (!since && document.querySelector('.map-kit[data-state="ready"]')) since = performance.now();
      if (since && seen('plate') && seen('name')) document.documentElement.dataset.waited = String(performance.now() - since); else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto(home);
  await ready(page);
  await expect(page.locator('html[data-waited]')).toHaveCount(1);
  await expect(Number(await page.locator('html').getAttribute('data-waited'))).toBeLessThan(1000);
});

/** Blocks, names, signs and years on the map: all that a reader can read there. */
const READ = '.tbl-pin:not(.tbl-peg, .tbl-ring, .tbl-cross, .tbl-none)';

test('blocks and names stay where they stand while the year changes, and never lie in the corner', async ({ page }) => {
  await page.goto(home);
  await ready(page);
  await page.waitForTimeout(3000);
  // Looks at every picture that the browser draws: where is the middle of each block and name that can be seen?
  await page.evaluate((read) => {
    const seen: Record<string, [number, number]>[] = [];
    const look = () => {
      const now: Record<string, [number, number]> = {};
      for (const part of document.querySelectorAll<HTMLElement>(read)) {
        if (part.hasAttribute('data-off')) continue;
        const { left, top, width, height } = part.getBoundingClientRect();
        if (width) now[`${part.dataset.id} ${part.classList[0]}`] = [left + width / 2, top + height / 2];
      }
      seen.push(now);
      requestAnimationFrame(look);
    };
    Object.assign(window, { seen });
    look();
  }, READ);
  await page.locator('.tbl-years').focus();
  for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowRight']) { await page.keyboard.press(key); await page.waitForTimeout(2500); }
  await expect(page.locator('h1')).toHaveText('The Caribbean, 1787');
  const { followed, strayed } = await page.evaluate(() => {
    const all = (window as unknown as { seen: Record<string, [number, number]>[] }).seen, [first, last] = [all[0]!, all.at(-1)!];
    const far = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    // Whatever has the same place in the end as in the beginning had it in between, too.
    const same = Object.keys(first).filter((id) => last[id] && far(first[id]!, last[id]!) < 2);
    return { followed: same.length, strayed: same.filter((id) => all.some((now) => now[id] && far(now[id]!, first[id]!) > 12)) };
  });
  // Enough of the map must be followed for the look to mean anything. Three steps on, 56 of some 60 blocks and names keep their places, since a new
  // year starts from what stands there; before that it was 38, and the bar here was 35.
  if (followed < 50) throw new Error(`only ${followed} blocks and names to follow`);
  await expect(strayed).toEqual([]);
});

/** Waits until the map has flown where it is going, has looked for its spots, and nothing on it has moved for half a second. */
async function atRest(page: Page) {
  let was = '';
  await expect.poll(async () => {
    const now = await page.evaluate(() => (document.querySelector('.tbl-pins[data-seeking]') ? '' : [...document.querySelectorAll<HTMLElement>('.tbl-pins .tbl-pin')].map((pin) => `${pin.dataset.id} ${pin.hasAttribute('data-off')} ${pin.style.transform}`).join()));
    const same = now !== '' && now === was;
    was = now;
    return same;
  }, { intervals: [500], timeout: 20_000 }).toBe(true);
}

test('from page to page on a phone, the open place has its name, no sign lies on a name, and no block hides the line to its place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${home}#map-1788`);
  await ready(page);
  const wrong: string[] = [];
  for (const at of ['suriname-1775', 'tortola-1788', 'st_eustatius-1779', 'st_lucia-1777', 'tobago-1788', 'barbados-1788', 'saint_domingue-1789', 'guadeloupe-1801', 'martinique-1740', 'curacao-1789', 'st_vincent-1787', 'saint_domingue-1777', 'anguilla-1788']) {
    await page.evaluate((hash) => { location.hash = hash; }, `#${at}`);
    await expect(page.locator('h1')).toHaveText(`The Caribbean, ${at.slice(-4)}`);
    await atRest(page);
    wrong.push(...(await page.evaluate((open) => {
      const map = document.querySelector('.tbl-map')!.getBoundingClientRect(), found: string[] = [];
      const shown = (css: string) => [...document.querySelectorAll<HTMLElement>(css)].filter((part) => !part.hasAttribute('data-off')).map((part) => { const { left, top, right, bottom } = part.getBoundingClientRect(); return { id: part.dataset.id!, left: left - map.left, top: top - map.top, right: right - map.left, bottom: bottom - map.top }; });
      const names = shown('.tbl-pins .tbl-name'), blocks = shown('.tbl-pins .tbl-plate'), signs = shown('.tbl-pins :is(.tbl-peg, .tbl-ring, .tbl-cross, .tbl-none)');
      if (!names.some(({ id }) => id === open)) found.push(`${open} has no name`);
      for (const name of names) for (const sign of signs) if (sign.id !== name.id && Math.min(name.right, sign.right) - Math.max(name.left, sign.left) > 2 && Math.min(name.bottom, sign.bottom) - Math.max(name.top, sign.top) > 2) found.push(`the sign of ${sign.id} lies on the name of ${name.id}`);
      const inside = (x: number, y: number, box: (typeof names)[number], edge = 0) => x > box.left - edge && x < box.right + edge && y > box.top - edge && y < box.bottom + edge;
      for (const [, ...ends] of (document.querySelector('.tbl-tie')?.getAttribute('d') ?? '').matchAll(/M(\S+) (\S+)L(\S+) (\S+)/g)) {
        const [ax, ay, bx, by] = ends.map(Number) as [number, number, number, number], long = Math.hypot(bx - ax, by - ay), block = blocks.find((box) => inside(bx, by, box, 1.5));
        if (!block || long < 16) continue;
        const seen = Array.from({ length: 41 }, (_, i) => i / 40).filter((k) => ![...names, ...blocks].some((box) => inside(ax + (bx - ax) * k, ay + (by - ay) * k, box)));
        if (seen.length < 18) found.push(`only ${Math.round(seen.length / 0.41)} % of the line of ${block.id} can be seen`);
      }
      return found;
    }, at.split('-')[0]!)).map((fault) => `${at}: ${fault}`));
  }
  await expect(wrong).toEqual([]);
});

test('on the map a place has its short name, on a phone too', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('about:blank');
    await page.goto(`${home}#map-1788`);
    await ready(page);
    const names = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('.tbl-pins .tbl-name[data-id]')].map((name) => [name.dataset.id!, name.querySelector('b')!.textContent])));
    const short = Object.entries(SHORT).filter(([id]) => id in names);
    await expect(short.map(([id]) => id)).toContain('santo_domingo');
    await expect(short.map(([id]) => `${id}: ${names[id]}`)).toEqual(short.map(([id, name]) => `${id}: ${name}`));
  }
});

test('no name on the map says that a Native nation or a Maroon town was counted with an island', async ({ page }) => {
  await page.goto(`${home}#st_vincent-1788`);
  await ready(page);
  // From afar no name tells whom a place was counted with.
  for (let i = 0; i < 2; i += 1) { await page.locator('.tbl-zoom button').first().click(); await page.waitForTimeout(900); }
  for (const [at, whose, small] of [['st_vincent-1788', ['garifuna', 'kalinago'], 'Marie-Galante'], ['jamaica-1776', ['accompong', 'trelawny_town'], 'Tortuga']] as const) {
    await page.evaluate((hash) => { location.hash = hash; }, `#${at}`);
    await expect(page.locator('h1')).toHaveText(`The Caribbean, ${at.slice(-4)}`);
    await atRest(page);
    for (const id of whose) await expect(page.locator(`.tbl-pins .tbl-name[data-id="${id}"]:not([data-off])`)).toBeVisible();
    await expect(page.locator('.tbl-pins .tbl-name:not([data-own])', { hasText: `${small}counted with` })).toHaveCount(1);
    await expect(page.locator('.tbl-pins .tbl-name[data-own] .tbl-inside')).toHaveCount(0);
  }
});

test('when the Garifuna are taken to Roat\u00e1n their name goes with them, and no line crosses the sea', async ({ page }) => {
  await page.goto(`${home}#map-1796`);
  await ready(page);
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const worst = { long: 0 };
    Object.assign(window, { worst });
    const look = () => {
      for (const [, ...ends] of (document.querySelector('.tbl-tie')?.getAttribute('d') ?? '').matchAll(/M(\S+) (\S+)L(\S+) (\S+)/g)) { const [ax, ay, bx, by] = ends.map(Number) as [number, number, number, number]; worst.long = Math.max(worst.long, Math.hypot(bx - ax, by - ay)); }
      requestAnimationFrame(look);
    };
    look();
  });
  await page.locator('.tbl-years').focus();
  for (let year = 1797; year <= 1799; year += 1) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(1500); }
  await expect(page.locator('h1')).toHaveText('The Caribbean, 1799');
  const longest = await page.evaluate(() => (window as unknown as { worst: { long: number } }).worst.long);
  // A block may stand 172 pixels from its shore; its line, from the middle of a sign to the edge of a name, is a little longer at most.
  if (longest > 190) throw new Error(`a line of ${Math.round(longest)} pixels`);
  const [ring, name] = [await page.locator('.tbl-ring[data-id="garifuna"]').boundingBox(), await page.locator('.tbl-name[data-id="garifuna"]').boundingBox()];
  if (!ring || !name || Math.hypot(ring.x - name.x, ring.y - name.y) > 260) throw new Error('the name of the Garifuna does not stand beside their sign');
});

for (const flat of [false, true]) test(`year after year from 1801 to 1804 the ${flat ? 'flat' : 'raised'} phone map names Saint-Domingue, Cuba and Jamaica, with the land laid on`, async ({ page }) => {
  if (flat) await noWebGL(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${home}#map-1801`);
  await ready(page);
  await page.locator('.tbl-switch', { hasText: 'Land' }).click();
  await page.locator('.tbl-years').focus();
  for (let year = 1801; year <= 1804; year += 1) {
    if (year > 1801) await page.keyboard.press('ArrowRight');
    await expect(page.locator('h1')).toHaveText(`The Caribbean, ${year}`);
    await atRest(page);
    for (const id of ['saint_domingue', 'cuba', 'jamaica']) await expect(page.locator(`.tbl-name[data-id="${id}"]:not([data-off])`)).toBeVisible();
  }
});

test('on a phone the events of the chosen year bear their year, and Saint-Domingue, Cuba and Jamaica keep their names beside them', async ({ page }) => {
  await noWebGL(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${home}#map-1791`);
  await ready(page);
  await page.locator('.tbl-switch', { hasText: 'Events' }).click();
  await page.locator('.tbl-years').focus();
  let signs = 0;
  for (let year = 1791; year <= 1804; year += 1) {
    if (year > 1791) await page.keyboard.press('ArrowRight');
    await expect(page.locator('h1')).toHaveText(`The Caribbean, ${year}`);
    await atRest(page);
    for (const id of ['saint_domingue', 'cuba', 'jamaica']) await expect(page.locator(`.tbl-name[data-id="${id}"]:not([data-off])`)).toBeVisible();
    signs += await page.locator('.tbl-pins .tbl-event:not([data-off])', { hasText: String(year) }).count();
  }
  // Six of 34 had one while they found their room together with everything else.
  await expect(signs >= 17).toBe(true);
  await expect(page.locator('.tbl-pins .tbl-event[data-id="event-saint_domingue"]:not([data-off])')).toHaveText(/^1804/);
});

test('on a phone the key does not grow over the place that is open, and Saint-Domingue has its name even where its block finds no room', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(home);
  await ready(page);
  await page.locator('.tbl-switch', { hasText: 'Land' }).click();
  // The key of 1765 has a line more than that of 1740, and the Bahamas lie at the upper edge of the map.
  for (const [hash, ...names] of [['curacao-1740', 'curacao'], ['bahamas-1765', 'bahamas'], ['st_croix-1784', 'st_croix', 'saint_domingue']] as const) {
    await page.evaluate((to) => { location.hash = to; }, hash);
    await expect(page.locator('h1')).toHaveText(`The Caribbean, ${hash.slice(-4)}`);
    await atRest(page);
    for (const id of names) await expect(page.locator(`.tbl-name[data-id="${id}"]:not([data-off])`)).toBeVisible();
  }
});

test('with a page open, nothing that stands on the map lies under the search box', async ({ page }) => {
  await page.goto(home);
  await ready(page);
  for (const place of ['barbados', 'dominica']) {
    await page.locator(`.map-list button[data-id="${place}"]`).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.tbl-page').first()).toBeVisible();
    await page.waitForTimeout(6000);
    await expect(await page.evaluate((read) => {
      const box = document.querySelector('.tbl-search-field input')!.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>(`${read}:not([data-off])`)].filter((part) => {
        const { left, top, right, bottom } = part.getBoundingClientRect();
        return right > box.left && left < box.right && bottom > box.top && top < box.bottom;
      }).map((part) => `${part.dataset.id} ${part.classList[0]}`);
    }, READ)).toEqual([]);
  }
});

test('a page opened from the search closes with Escape, and a wide page leaves the years within reach', async ({ page }) => {
  await page.goto(home);
  await ready(page);
  await page.keyboard.press('/');
  await page.keyboard.type('jamaica');
  await page.keyboard.press('Enter');
  await expect(page.locator('.tbl-page h2').first()).toHaveText('Jamaica');
  await page.locator('.tbl-close', { hasText: 'Wider' }).click();
  const { x, y, width, height } = (await page.locator('.tbl-years').boundingBox())!;
  await page.mouse.click(x + 12, y + height / 2);
  await expect(page.locator('h1')).toHaveText('The Caribbean, 1492');
  await page.mouse.click(x + width - 12, y + height / 2);
  await expect(page.locator('h1')).toHaveText('The Caribbean, 1804');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.tbl-page')).toHaveCount(0);
});

test('Barbados opens from the keyboard, and Escape goes back to where the reader was', async ({ page }) => {
  await page.goto(home);
  await ready(page);
  const entry = page.locator('.map-list button[data-id="barbados"]');
  await page.locator('.tbl-skip').focus();
  for (let i = 0; i < 90 && await page.evaluate(() => (document.activeElement as HTMLElement).dataset.id) !== 'barbados'; i += 1) await page.keyboard.press('Tab');
  await expect(entry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.tbl-page h2').first()).toHaveText('Barbados');
  await expect(page.locator('.tbl-page h2').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.tbl-page')).toHaveCount(0);
  await expect(entry).toBeFocused();
});

test('an address opens its place, and an address of nowhere opens the map at 1788', async ({ page }) => {
  await page.goto(`${home}#barbados-1700`);
  await expect(page.locator('.tbl-page h2').first()).toHaveText('Barbados');
  await expect(page.locator('h1')).toHaveText('The Caribbean, 1700');
  await page.goto('about:blank');
  await page.goto(`${home}#nowhere-9999`);
  await ready(page);
  await expect(page.locator('h1')).toHaveText('The Caribbean, 1788');
  await expect(page.locator('.tbl-page')).toHaveCount(0);
});

test('without WebGL, and on a phone, the flat map has the same places, years and pages', async ({ page }) => {
  await page.goto(`${home}#map-1700`);
  await ready(page);
  await expect(page.locator('.tbl').first()).toBeVisible();
  const raised = await places(page);
  if (raised.length < 40) throw new Error(`only ${raised.length} places`);
  await page.goto('about:blank');
  await noWebGL(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${home}#map-1700`);
  await ready(page);
  await expect(page.locator('.tbl[data-flat="true"]')).toBeVisible();
  await expect.poll(() => places(page)).toEqual(raised);
  await page.locator('.tbl-years').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('h1')).toHaveText('The Caribbean, 1701');
  await page.locator('.map-list button[data-id="barbados"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.tbl-page h2').first()).toHaveText('Barbados');
});

test('when the browser takes the graphics context away, the flat map comes with every block and name on top of it', async ({ page }) => {
  await page.goto(home);
  await ready(page);
  await expect(page.locator('.tbl-plate[data-id="barbados"]:not([data-off])')).toBeVisible({ timeout: 20_000 });
  /** Which blocks are the topmost thing at their own middle? They take no clicks themselves, so for the look they are made to. */
  const onTop = (year: string) => page.evaluate((year) => {
    if (!document.querySelector('h1')!.textContent!.endsWith(year)) return -1;
    const layer = document.querySelector<HTMLElement>('.tbl-pins')!;
    layer.style.pointerEvents = 'auto';
    const blocks = [...layer.querySelectorAll('.tbl-plate:not([data-off])')].map((block) => { const { left, top, width, height } = block.getBoundingClientRect(); return { block, x: left + width / 2, y: top + height / 2 }; }).filter(({ x, y }) => x > 0 && y > 0 && x < innerWidth && y < innerHeight);
    const seen = blocks.filter(({ block, x, y }) => block.contains(document.elementFromPoint(x, y))).length;
    layer.style.pointerEvents = '';
    return blocks.length && seen === blocks.length ? seen : 0;
  }, year);
  await expect.poll(() => onTop('1788'), { timeout: 20_000 }).toBeGreaterThan(15);
  await page.evaluate(() => { for (const canvas of document.querySelectorAll('canvas')) (canvas.getContext('webgl2') as WebGL2RenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext(); });
  await expect(page.locator('.tbl[data-flat="true"]')).toHaveCount(1);
  await ready(page);
  await expect.poll(() => onTop('1788'), { timeout: 20_000 }).toBeGreaterThan(15);
  await page.locator('.tbl-years').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => onTop('1787'), { timeout: 20_000 }).toBeGreaterThan(15);
});

test('the line of counts ends before the buttons that move the years, at every width, with a page open and without', async ({ page }) => {
  await noWebGL(page);
  await page.goto(home);
  await ready(page);
  const over: string[] = [];
  for (const [place, year] of [[null, 1788], ['saint_domingue', 1788], ['barbados', 1680]] as const) {
    await page.evaluate((hash) => { location.hash = hash; }, `#${place ?? 'map'}-${year}`);
    await expect(page.locator('.tbl-page')).toHaveCount(place ? 1 : 0);
    for (let width = 360; width <= 1640; width += 20) {
      await page.setViewportSize({ width, height: 900 });
      const gap = await page.evaluate(() => {
        const text = document.createRange();
        const ends = [...document.querySelectorAll('.tbl-told, .tbl-tally')].flatMap((line) => [...line.querySelectorAll('strong, .tbl-full, .tbl-brief, .tbl-what')]).filter((part) => part.getBoundingClientRect().width > 2)
          .map((part) => { text.selectNodeContents(part); return text.getBoundingClientRect().right; });
        return document.querySelector('.tbl-jumps')!.getBoundingClientRect().left - Math.max(...ends);
      });
      if (gap < 4) over.push(`${place ?? 'no page'}, ${year}, ${width} wide: ${Math.round(gap)}`);
    }
  }
  await expect(over).toEqual([]);
});

test('a choice in the search takes the reader to the head of the page, and closing the page takes them back', async ({ page }) => {
  await noWebGL(page);
  for (const [width, back] of [[1440, '.tbl-search input'], [390, '.tbl-search-button']] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(home);
    await ready(page);
    // The second time the page of that place is open already.
    for (const name of ['jamaica', 'jamaica', 'barbados']) {
      await page.keyboard.press('/');
      await page.keyboard.type(name);
      await page.keyboard.press('Enter');
      await expect(page.locator('.tbl-page h2').first()).toHaveText(name[0]!.toUpperCase() + name.slice(1));
      await expect(page.locator('.tbl-page h2').first()).toBeFocused();
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('.tbl-page')).toHaveCount(0);
    await expect(page.locator(back)).toBeFocused();
  }
});

test('on the smallest phones nothing at the head of the screen lies over anything else or runs off it', async ({ page }) => {
  await noWebGL(page);
  await page.goto(home);
  await ready(page);
  const wrong: string[] = [];
  for (let width = 320; width <= 420; width += 10) for (const year of [1788, 1500]) {
    await page.setViewportSize({ width, height: 640 });
    await page.evaluate((hash) => { location.hash = hash; }, `#map-${year}`);
    await expect(page.locator('h1')).toHaveText(`The Caribbean, ${year}`);
    wrong.push(...(await page.evaluate(() => {
      const text = document.createRange();
      text.selectNodeContents(document.querySelector('h1')!);
      const boxes = [{ name: 'title', box: text.getBoundingClientRect() }, ...[...document.querySelectorAll('.tbl-search-button, .tbl-switch, .tbl-reveal')].map((part) => ({ name: part.textContent!, box: part.getBoundingClientRect() }))];
      return boxes.flatMap(({ name, box }, i) => [
        ...(box.left < 8 || box.right > innerWidth - 8 ? [`${name} ends at ${Math.round(box.right)}`] : []),
        ...boxes.slice(i + 1).filter((other) => box.left < other.box.right + 4 && other.box.left < box.right + 4 && box.top < other.box.bottom && other.box.top < box.bottom).map((other) => `${name} and ${other.name}`)]);
    })).map((what) => `${width} wide, ${year}: ${what}`));
  }
  await expect(wrong).toEqual([]);
});

test('the place that is open stays in view when its page is widened, and the map comes back with the narrow page', async ({ page }) => {
  await noWebGL(page);
  /** Whether the block of the open place is clear of the page and the edge of the map. */
  const stands = (id: string) => page.evaluate((id) => {
    const block = document.querySelector(`.tbl-plate[data-id="${id}"]:not([data-off])`)?.getBoundingClientRect(), beside = document.querySelector('.tbl-page')!.getBoundingClientRect();
    return block ? `${block.left > 0 && block.right < beside.left ? 'seen' : 'hidden'} ${Math.round(block.left)} ${Math.round(block.top)}` : 'none';
  }, id);
  /** Where the map itself lies: the Maroon towns and Native nations are marked by rings that never leave their ground. */
  const lies = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tbl-ring[data-id]:not([data-off])')].map((ring) => { const { left, top } = ring.getBoundingClientRect(); return `${ring.dataset.id} ${Math.round(left)} ${Math.round(top)}`; }).sort());
  const settled = async (id: string) => { let was = ''; await expect.poll(async () => { const now = await stands(id), same = now === was && await page.locator('[data-seeking]').count() === 0; was = now; return same; }, { timeout: 15_000 }).toBe(true); return was; };
  for (const [width, id] of [[1440, 'barbados'], [1440, 'saint_domingue'], [1200, 'cuba'], [1920, 'curacao']] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${home}#${id}-1788`);
    await ready(page);
    await expect(page.locator('.tbl-close', { hasText: 'Wider' })).toBeVisible({ timeout: 15_000 });
    await expect(await settled(id)).toContain('seen');
    const before = await lies();
    await expect(before.length).toBeGreaterThan(2);
    await page.locator('.tbl-close', { hasText: 'Wider' }).click();
    await expect(page.locator('.tbl-close', { hasText: 'Narrower' })).toBeVisible();
    await expect(await settled(id)).toContain('seen');
    await page.locator('.tbl-close', { hasText: 'Narrower' }).click();
    await expect(await settled(id)).toContain('seen');
    await expect(await lies()).toEqual(before);
  }
});

test('a page read in full on a phone leaves nothing behind it that the Tab key could reach', async ({ page }) => {
  await noWebGL(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${home}#barbados-1788`);
  await ready(page);
  const behind = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tbl-switch, .map-list button, .tbl-zoom button')].filter((part) => { part.focus(); return document.activeElement === part; }).length);
  await expect(await behind()).toBeGreaterThan(100);
  await page.locator('.tbl-close', { hasText: 'Read on' }).click();
  await expect(page.locator('.tbl-page[data-full="true"]')).toHaveCount(1);
  await expect(await behind()).toBe(0);
  await page.locator('.tbl-close', { hasText: 'Close' }).click();
  await expect(page.locator('.tbl-page')).toHaveCount(0);
  await expect(await behind()).toBeGreaterThan(100);
});

test('what counts closes with Escape, and only that', async ({ page }) => {
  await noWebGL(page);
  await page.goto(`${home}#barbados-1788`);
  await ready(page);
  await page.locator('.tbl-counts summary').click();
  await expect(page.locator('.tbl-counts[open]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.tbl-counts[open]')).toHaveCount(0);
  await expect(page.locator('.tbl-counts summary')).toBeFocused();
  await expect(page.locator('.tbl-page')).toHaveCount(1);
});

test('without the pictures of the ground the places come as a list that can be read, and the map can be asked for again', async ({ page }) => {
  await noWebGL(page);
  // A picture that never arrives, as on a line that breaks. The page is told so, and reports nothing as an error of its own.
  await page.addInitScript(() => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function (this: HTMLImageElement) { return (window as { mended?: boolean }).mended ? decode.call(this) : Promise.reject(new Error('no picture')); };
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(home);
    await page.evaluate(() => { (window as { mended?: boolean }).mended = false; });
    await page.evaluate(() => location.reload());
    await expect(page.locator('.tbl-failed')).toBeVisible({ timeout: 15_000 });
    const entry = page.locator('.map-list button[data-id="barbados"]');
    await entry.focus();
    const look = await page.evaluate(() => { const { color, backgroundColor } = getComputedStyle(document.activeElement!), wood = getComputedStyle(document.querySelector('.tbl')!).color; return [color === wood, backgroundColor]; });
    await expect(look).toEqual([true, 'rgba(0, 0, 0, 0)']);
    await entry.click();
    await expect(page.locator('.tbl-page h2').first()).toHaveText('Barbados');
    await page.keyboard.press('Escape');
    await expect(page.locator('.tbl-page')).toHaveCount(0);
    await page.evaluate(() => { (window as { mended?: boolean }).mended = true; });
    await page.locator('.tbl-failed button').click();
    await ready(page);
    await expect(page.locator('.tbl-failed')).toHaveCount(0);
    await expect(await places(page).then((names) => names.length)).toBeGreaterThan(40);
  }
});

test('the slider runs through every year with all layers on and nothing fails', async ({ page }) => {
  await noWebGL(page);
  await page.goto(home);
  await ready(page);
  for (const layer of ['Land', 'Events']) await page.locator('.tbl-switch', { hasText: layer }).click();
  await page.locator('.tbl-goods select').selectOption('');
  const { x, y, width, height } = (await page.locator('.tbl-years').boundingBox())!, middle = y + height / 2;
  await page.mouse.move(x + 11 + (width - 22) * ((1788 - 1492) / 312), middle);
  await page.mouse.down();
  await page.mouse.move(x + 2, middle, { steps: 160 });
  await expect(page.locator('h1')).toHaveText('The Caribbean, 1492');
  await page.mouse.move(x + width - 2, middle, { steps: 330 });
  await page.mouse.up();
  await expect(page.locator('h1')).toHaveText('The Caribbean, 1804');
  await expect(page).toHaveURL(/#map-1804$/);
});

test('the raised map takes a new year and a new layer without an error', async ({ page }) => {
  await page.goto(home);
  await ready(page);
  await page.locator('.tbl-switch', { hasText: 'Land' }).click();
  await page.locator('.tbl-years').focus();
  for (const key of ['Home', 'PageUp', 'PageUp', 'End', 'PageDown', 'ArrowLeft']) { await page.keyboard.press(key); await page.waitForTimeout(150); }
  await expect(page.locator('h1')).toHaveText('The Caribbean, 1793');
});

test('the sugar works on the page of Barbados opens, names what is chosen with its sources, and closes again', async ({ page }) => {
  await page.goto(`${home}#barbados-1680`);
  await expect(page.locator('.tbl-page h2').first()).toHaveText('Barbados');
  await page.locator('.scene-open').click();
  await expect(page.locator('.scene[data-at="open"] .scene-stage canvas')).toBeVisible({ timeout: 60_000 });
  await page.locator('.scene-steps button[aria-label="Next"]').click();
  await expect(page.locator('.scene-steps p')).toHaveText(/, 1 of \d+$/);
  await page.locator('.scene-card button').first().click();
  await expect(page.locator('dialog[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.locator('.scene-close').click();
  await expect(page.locator('.scene-open')).toBeVisible();
});
