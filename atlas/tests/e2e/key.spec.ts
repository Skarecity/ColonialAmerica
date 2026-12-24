// The key of the map and the row of years below it: what a reader sees of them on a phone, on a desk and with the keyboard.
import { type Page, expect, noWebGL, ready, serveAtlas, test } from './serve.ts';

let atlas: Awaited<ReturnType<typeof serveAtlas>>;
test.beforeAll(async () => { atlas = await serveAtlas(); });
test.afterAll(() => atlas.stop());
const visit = async (page: Page, [width, height]: readonly [number, number], hash: string) => {
  await noWebGL(page);
  await page.setViewportSize({ width, height });
  await page.goto(atlas.home + hash);
  await ready(page);
};
const layer = (page: Page, name: string) => page.locator('.tbl-switch', { hasText: name }).click();

test('on a phone the open key ends where the row of years begins, and all of it can be read', async ({ page }) => {
  const wrong: string[] = [];
  for (const size of [[390, 844], [360, 640], [320, 640], [844, 390]] as const) {
    await page.goto('about:blank');
    await visit(page, size, '#map-1788');
    for (const name of ['Land', 'Events']) await layer(page, name);
    await page.locator('.tbl-reveal').click();
    // The second time the row is higher than it is now: the key follows whatever is there.
    for (const higher of [false, true]) {
      if (higher) await page.evaluate(() => { document.querySelector<HTMLElement>('.tbl-rail')!.style.height = '130px'; });
      await page.waitForTimeout(200);
      wrong.push(...(await page.evaluate(() => {
        const key = document.querySelector<HTMLElement>('.tbl-key')!, years = document.querySelector('.tbl-rail')!.getBoundingClientRect(), gap = years.top - key.getBoundingClientRect().bottom;
        const covered = [...document.querySelectorAll('.tbl-told, .tbl-jumps button')].filter((part) => { const { left, top, height } = part.getBoundingClientRect(); return !part.contains(document.elementFromPoint(left + 4, top + height / 4)); });
        key.scrollTop = key.scrollHeight;
        const last = [...key.querySelectorAll('.tbl-shelf li')].at(-1)!.getBoundingClientRect();
        return [...(Math.abs(gap) > 1 ? [`the key ends ${Math.round(-gap)} pixels too low`] : []), ...covered.map((part) => `'${part.textContent}' is covered`),
          ...(last.bottom > years.top ? ['the end of the key cannot be reached'] : []), ...(key.scrollWidth > key.clientWidth ? [`the key runs ${key.scrollWidth - key.clientWidth} pixels off the side`] : [])];
      })).map((what) => `${size.join('x')}${higher ? ', a higher row' : ''}: ${what}`));
    }
  }
  await expect(wrong).toEqual([]);
});

test('the sample of an event in the short key bears the year of the board', async ({ page }) => {
  await visit(page, [390, 844], '#map-1668');
  await layer(page, 'Events');
  const sample = page.locator('.tbl-short .tbl-event');
  await expect(sample).toHaveText('1668');
  await page.locator('.tbl-years').focus();
  await page.keyboard.press('ArrowRight');
  await expect(sample).toHaveText('1669');
});

for (const width of [390, 360]) test(`on a phone ${width} wide the short key names the colour of ground that others held, in their years alone, and is no higher for it`, async ({ page }) => {
  await visit(page, [width, 844], '#map-1802');
  await layer(page, 'Land');
  const short = page.locator('.tbl-short'), others = page.locator('.tbl-short > span:not([hidden])', { hasText: 'others' });
  await expect(others).toHaveCount(0);
  const high = (await short.boundingBox())!.height;
  // Toussaint Louverture's government, the armies of the war of independence, and Haiti. France held Saint-Domingue in 1800 and 1802.
  for (const [year, names] of [[1800, 0], [1801, 1], [1802, 0], [1803, 1], [1804, 1]] as const) {
    await page.evaluate((hash) => { location.hash = hash; }, `#map-${year}`);
    await expect(page.locator('h1')).toHaveText(`The Caribbean, ${year}`);
    await expect(others).toHaveCount(names);
    if (names) await expect((await others.boundingBox())!.width).toBeGreaterThan(60);
    await expect((await short.boundingBox())!.height).toBeLessThan(high + 1);
  }
  // The last picture of the atlas says whose ground it is.
  await expect(page.locator('.tbl-pins .tbl-name[data-id="saint_domingue"]:not([data-off]):not([data-brief]) .tbl-holder')).toHaveText('Haiti');
});

test('a reader who has turned the key to a later part keeps it when the key is laid out anew', async ({ page }) => {
  await visit(page, [1440, 900], '#map-1774');
  for (const name of ['Land', 'Events']) await layer(page, name);
  const parts = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tbl-marks')].filter((part) => part.offsetWidth).map((part) => part.getAttribute('aria-label')!.replace('Key to ', '')));
  const go = async (year: number) => { await page.evaluate((hash) => { location.hash = hash; }, `#map-${year}`); await expect(page.locator('h1')).toHaveText(`The Caribbean, ${year}`); };
  // From the start to the part that begins with the events. In the years in which the mainland is drawn there is room for them in an earlier one.
  await page.locator('.tbl-further', { hasText: 'Start' }).click();
  await expect(await parts()).toEqual(['People', 'Trade', 'Land']);
  await page.locator('.tbl-further', { hasText: 'Rest' }).click();
  await expect((await parts()).at(-1)).toBe('Events');
  await go(1784);
  await expect(await parts()).toEqual(['People', 'Trade', 'Land', 'Events']);
  await go(1774);
  await expect((await parts()).at(-1)).toBe('Events');
  // Who has not turned the key sees its start.
  await page.locator('.tbl-further', { hasText: 'Start' }).click();
  await go(1784);
  await go(1774);
  await expect(await parts()).toEqual(['People', 'Trade', 'Land']);
});

for (const forcedColors of ['none', 'active'] as const) test(`the frame round the slider can be seen on every side and crosses no words${forcedColors === 'active' ? ', also in the colours of the reader' : ''}`, async ({ page }) => {
  await page.emulateMedia({ forcedColors });
  const wrong: string[] = [];
  for (const size of [[1440, 900], [390, 844], [844, 390]] as const) {
    await page.goto('about:blank');
    await visit(page, size, '#map-1650');
    await page.locator('.tbl-years').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('h1')).toHaveText('The Caribbean, 1651');
    /** The words above and the numbers below, and a piece of the ground between them at each side. The slider reaches 11 pixels past the scale at both ends. */
    const { words, sides } = await page.evaluate(() => {
      const box = (css: string) => { const { left, top, width, height } = document.querySelector(css)!.getBoundingClientRect(); return { x: left, y: top, width, height }; };
      const scale = box('.tbl-scale'), told = box('.tbl-told'), tally = box('.tbl-tally'), numbers = document.querySelector<HTMLElement>('.tbl-ticks')!.offsetHeight > 0, foot = scale.y + scale.height;
      return {
        words: { above: { ...told, height: tally.y + tally.height - told.y }, ...(numbers ? { below: { x: scale.x, y: scale.y + 40, width: scale.width, height: 12 } } : {}) },
        sides: { left: { x: scale.x - 12, y: scale.y + 14, width: 6, height: 8 }, right: { x: scale.x + scale.width + 6, y: scale.y + 14, width: 6, height: 8 }, top: { x: scale.x + 60, y: scale.y, width: 40, height: 14 }, bottom: { x: scale.x + 60, y: foot - (numbers ? 24 : 12), width: 40, height: 12 } },
      };
    });
    const look = async (parts: Record<string, { x: number; y: number; width: number; height: number }>) => { const seen: Record<string, Buffer> = {}; for (const [name, clip] of Object.entries(parts)) seen[name] = await page.screenshot({ clip }); return seen; };
    const framed = { ...(await look(words)), ...(await look(sides)) };
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    const bare = { ...(await look(words)), ...(await look(sides)) };
    for (const name of Object.keys(words)) if (!framed[name]!.equals(bare[name]!)) wrong.push(`${size.join('x')}: the frame runs through the words ${name}`);
    for (const name of Object.keys(sides)) if (framed[name]!.equals(bare[name]!)) wrong.push(`${size.join('x')}: no frame to be seen, ${name}`);
  }
  await expect(wrong).toEqual([]);
});
