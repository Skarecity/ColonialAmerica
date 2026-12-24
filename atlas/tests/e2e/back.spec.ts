// Back and Forward of the browser, for the atlas on a page of its own and as it is published: in a frame that has no origin of its own.
import { type Frame, type Page, expect, listen, noWebGL, ready, serveAtlas, test } from './serve.ts';

let atlas: Awaited<ReturnType<typeof listen>>, site: Awaited<ReturnType<typeof listen>>;
test.beforeAll(async () => {
  atlas = await serveAtlas();
  /** The site around the atlas, on another port: a page from which the reader comes, and one with the atlas in a frame. */
  site = await listen((request, response) => {
    const { pathname, search } = new URL(request.url ?? '/', 'http://localhost');
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(pathname === '/atlas' ? `<body style="margin:0"><iframe sandbox="allow-scripts" style="display:block;border:0;width:100vw;height:100vh" src="${atlas.home}${search.replace('?', '#')}"></iframe>` : '<h1>Where the reader came from</h1>');
  });
});
test.afterAll(() => { atlas.stop(); site.stop(); });

let faults: string[] = [];
test.beforeEach(async ({ page }) => { faults = []; page.on('pageerror', (error) => faults.push(error.message)); await noWebGL(page); });
test.afterEach(() => { if (faults.length) throw new Error(faults.join('\n')); });

for (const framed of [false, true]) for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  /** Comes from another site to the atlas at this address. */
  const visit = async (page: Page, hash = '') => {
    await page.setViewportSize({ width, height });
    await page.goto(`${site.home}before`);
    await page.goto(framed ? `${site.home}atlas${hash.replace('#', '?')}` : atlas.home + hash);
    const here: Frame = framed ? page.frames()[1]! : page;
    await ready(here);
    /** What the reader sees and what the address says: `Barbados 1788 #barbados-1788`. */
    const at = () => here.evaluate(() => `${document.querySelector('.tbl-page h2')?.textContent ?? 'map'} ${document.querySelector('h1')!.textContent!.slice(-4)} ${location.hash}`);
    const sees = (what: string) => expect.poll(at, { timeout: 15_000 }).toBe(what);
    // The buttons of the browser. A step inside a frame is one of the whole page, too, but Playwright waits for ever for the page to tell of it.
    const go = (steps: number) => page.evaluate((by) => { setTimeout(() => history.go(by)); }, steps);
    const back = () => (framed ? go(-1) : page.goBack()), forward = () => (framed ? go(1) : page.goForward());
    const open = async (id: string) => { await here.locator(`.map-list button[data-id="${id}"]`).focus(); await page.keyboard.press('Enter'); };
    const step = async (key: string) => { await here.locator('.tbl-years').focus(); await page.keyboard.press(key); };
    const close = () => here.locator('.tbl-close', { hasText: 'Close' }).click();
    const leaves = async () => { await back(); await expect.poll(async () => page.url(), { timeout: 15_000 }).toBe(`${site.home}before`); };
    return { here, sees, go, back, forward, open, step, close, leaves };
  };
  const where = `${framed ? 'in a frame' : 'alone'}, ${width}x${height}`;

  test(`${where}: Back leads from place to place to the map, each at the year it had last, and Forward goes the other way`, async ({ page }) => {
    const { sees, go, back, forward, open, step, leaves } = await visit(page);
    await sees('map 1788 #map-1788');
    await step('ArrowRight');
    await open('barbados');
    await sees('Barbados 1789 #barbados-1789');
    for (const key of ['ArrowRight', 'ArrowRight', 'PageUp', 'ArrowLeft']) await step(key);
    await sees('Barbados 1800 #barbados-1800');
    await open('jamaica');
    await sees('Jamaica 1800 #jamaica-1800');
    await step('PageDown');
    await sees('Jamaica 1790 #jamaica-1790');
    await back();
    await sees('Barbados 1800 #barbados-1800');
    await back();
    await sees('map 1789 #map-1789');
    await forward();
    await sees('Barbados 1800 #barbados-1800');
    await forward();
    await sees('Jamaica 1790 #jamaica-1790');
    // Twice, without waiting for the first.
    await Promise.all([go(-1), go(-1)]);
    await sees('map 1789 #map-1789');
    await leaves();
  });

  test(`${where}: ten places are opened and closed, and one step back leaves the atlas`, async ({ page }) => {
    const { here, sees, open, close, step, leaves } = await visit(page);
    await sees('map 1788 #map-1788');
    const ids = ['barbados', 'jamaica', 'cuba', 'grenada', 'tobago', 'antigua', 'nevis', 'martinique', 'dominica', 'st_kitts'];
    for (const [i, id] of ids.entries()) {
      await open(id);
      await expect.poll(() => here.evaluate(() => location.hash)).toBe(`#${id}-${1788 + i}`);
      await step('ArrowRight');
      // By the button, by the key, and at once after a second place was opened from the first.
      if (i % 3 === 2) await open('barbados');
      if (i % 3) await page.keyboard.press('Escape'); else await close();
      await sees(`map ${1789 + i} #map-${1789 + i}`);
    }
    await leaves();
  });

  test(`${where}: a page that was reached by a link closes in its place, and what follows adds nothing`, async ({ page }) => {
    const { here, sees, open, close, back, leaves } = await visit(page, '#barbados-1700');
    await sees('Barbados 1700 #barbados-1700');
    const steps = await here.evaluate(() => history.length);
    await close();
    await sees('map 1700 #map-1700');
    await expect(await here.evaluate(() => history.length)).toBe(steps);
    await open('jamaica');
    await sees('Jamaica 1700 #jamaica-1700');
    await close();
    await sees('map 1700 #map-1700');
    // A link that is followed inside the atlas has no way back to the map of its own: Close must not leave.
    await here.evaluate(() => { location.hash = '#cuba-1750'; });
    await sees('Cuba 1750 #cuba-1750');
    await close();
    await sees('map 1750 #map-1750');
    await back();
    await sees('map 1700 #map-1700');
    await leaves();
  });

  test(`${where}: closing leads the cursor back, by the browser's Back too, and a place opened for a moment is no step back`, async ({ page }) => {
    const { here, sees, back, open, leaves } = await visit(page);
    await sees('map 1788 #map-1788');
    const steps = await here.evaluate(() => history.length), entry = here.locator('.map-list button[data-id="barbados"]');
    await open('barbados');
    await sees('Barbados 1788 #barbados-1788');
    await expect(here.locator('.tbl-page h2')).toBeFocused();
    await back();
    await sees('map 1788 #map-1788');
    await expect(entry).toBeFocused();
    await here.evaluate(() => { location.hash = '#map-1789'; });
    await sees('map 1789 #map-1789');
    await here.evaluate(() => {
      document.querySelector<HTMLElement>('.map-list button[data-id="jamaica"]')!.click();
      setTimeout(() => document.querySelector<HTMLElement>('.tbl-page .tbl-close:last-child')!.click(), 50);
    });
    await page.waitForTimeout(900);
    await sees('map 1789 #map-1789');
    // One step for the link and one forward, to the place that was open for a moment.
    await expect(await here.evaluate(() => history.length)).toBe(steps + 2);
    await back();
    await sees('map 1788 #map-1788');
    await leaves();
  });

  test(`${where}: Back closes the sheet about an event, and a place opened from it takes its step`, async ({ page }) => {
    const { here, sees, back, open, close, leaves } = await visit(page);
    await sees('map 1788 #map-1788');
    await here.locator('.tbl-switch', { hasText: 'Events' }).click();
    const event = here.locator('.map-list button[data-id^="event-"]').first(), sheet = here.locator('.tbl-about');
    const look = async () => { await event.focus(); await page.keyboard.press('Enter'); await expect(sheet).toHaveCount(1); };
    await look();
    await back();
    await expect(sheet).toHaveCount(0);
    await sees('map 1788 #map-1788');
    await look();
    await close();
    await expect(sheet).toHaveCount(0);
    await look();
    await open('barbados');
    await sees('Barbados 1788 #barbados-1788');
    await back();
    await sees('map 1788 #map-1788');
    await expect(sheet).toHaveCount(0);
    await leaves();
  });
}

test('after a reload the page still closes by going back', async ({ page }) => {
  await page.goto(`${site.home}before`);
  await page.goto(atlas.home);
  await ready(page);
  await page.locator('.map-list button[data-id="barbados"]').focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => page.url()).toBe(`${atlas.home}#barbados-1788`);
  await page.reload();
  await ready(page);
  await page.locator('.tbl-years').focus();
  await page.keyboard.press('ArrowRight');
  await page.locator('.tbl-close', { hasText: 'Close' }).click();
  await expect.poll(async () => page.url()).toBe(`${atlas.home}#map-1789`);
  await page.goBack();
  await expect(page.url()).toBe(`${site.home}before`);
});
