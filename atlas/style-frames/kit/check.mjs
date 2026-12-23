/** Checks the kit in a real browser. Builds the demo first, in a folder of its own.
 *
 *      node atlas/style-frames/kit/check.mjs [folder for screenshots]        ten to fifteen minutes
 *
 *  Needs Playwright with Chromium, installed beside Node. WebGL runs in software there. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { geoArea, geoContains } from 'd3-geo';
import { build } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
let bad = 0;
const check = (name, ok, more = '') => { if (!ok) bad += 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more === '' ? '' : `: ${more}`}`); };

// ---- The areas file ----
const areas = JSON.parse(readFileSync(new URL('./areas-1788.geojson', import.meta.url)));
const places = new Set(JSON.parse(readFileSync(new URL('../../../curation/places.json', import.meta.url))).map((p) => p.id));
const turned = areas.features.filter((f) => geoArea(f) > 0.1).map((f) => f.properties.id);
check('no area is inside out', turned.length === 0, turned.join(', '));
// St Barthélemy was Swedish in 1788, the Cayman Islands British, and neither has an entry of its own yet. Take them out of here once they do.
const strangers = [...new Set(areas.features.map((f) => f.properties.place).filter((id) => !places.has(id) && !['st_barthelemy', 'cayman_islands'].includes(id)))];
check('every area belongs to a place in curation/places.json, but for St Barthélemy and the Caymans', strangers.length === 0, strangers.join(', '));
// Ground held may be smaller than in the atlas's record, where a homeland drawn by hand takes some of it, but never larger. Maroon ground is all there.
const record = new Map(JSON.parse(readFileSync(new URL('../../../curation/areas/caribbean.geojson', import.meta.url))).features.map((f) => [f.properties.area, geoArea(f)]));
const share = (id) => geoArea(areas.features.find((f) => f.properties.id === id)) / record.get(id);
const grown = ['essequibo', 'demerara', 'berbice', 'suriname', 'cayenne'].filter((id) => !(share(id) < 1.001));
check('no settled strip of the Guianas is larger than in curation/areas', grown.length === 0, grown.join(', '));
const cut = ['accompong', 'trelawny_town', 'charles_town_maroons', 'moore_town', 'bahoruco'].filter((id) => !(Math.abs(share(id) - 1) < 0.001));
check('Maroon ground is as large as in curation/areas', cut.length === 0, cut.join(', '));

// No mark may stand on ground drawn as somebody else's, or as only claimed. The Kalinago of St Vincent have no area of their own, since
// nobody recorded where they lived, and Essequibo's Fort Island is too small for Natural Earth.
const data = JSON.parse(readFileSync(new URL('./data-1788.json', import.meta.url)));
const homes = areas.features.filter((f) => f.properties.level !== 'claimed');
const astray = data.places.filter(({ id, kind, lon, lat }) => {
  const own = homes.filter((f) => f.properties.place === id);
  const fit = own.length ? own : homes.filter((f) => f.properties.holderKind !== 'empire' && (kind === 'nation' || kind === 'maroon'));
  return id !== 'essequibo' && !fit.some((f) => geoContains(f, [lon, lat]));
}).map((p) => p.id);
check('every colony, nation and Maroon town stands on ground of its own', astray.length === 0, astray.join(', '));

// ---- The built page, under the same rules as the published one ----
process.env.FRAME = 'kit';
const dist = mkdtempSync(join(tmpdir(), 'map-kit-'));
await build({ configFile: join(root, 'vite.config.ts'), logLevel: 'error', build: { outDir: dist } });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp' };
const server = createServer(async (request, response) => {
  const file = join(dist, new URL(request.url, 'http://x').pathname);
  const body = await readFile(file).catch(() => null);
  response.writeHead(body ? 200 : 404, { 'content-type': types[extname(file)] ?? 'text/plain', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:" });
  response.end(body);
});
await new Promise((resolve) => server.listen(0, resolve));
const site = `http://localhost:${server.address().port}`;
const landFile = readdirSync(join(dist, 'assets')).find((name) => /^land-.*\.webp$/.test(name));
const { bounds } = JSON.parse(readFileSync(join(root, '../public/relief/caribbean/meta.json')));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function open(query, { size = [1440, 900], before, ...more } = {}) {
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, ...more });
  page.troubles = [];
  page.on('console', (m) => { if (/^(error|warning)$/.test(m.type()) && !/GPU stall due to ReadPixels/.test(m.text())) page.troubles.push(m.text()); });
  page.on('pageerror', (e) => page.troubles.push(e.message));
  page.on('request', (r) => { if (!r.url().startsWith(site) && !/^(data|blob):/.test(r.url())) page.troubles.push(`asked for ${r.url()}`); });
  if (before) await page.addInitScript(before);
  const began = Date.now();
  await page.goto(`${site}/kit/index.html?${query}`);
  await page.waitForFunction(() => window.map);
  await page.evaluate(() => window.map.ready);
  page.took = Date.now() - began;
  await page.evaluate(() => window.map.full);
  await rest(page);
  return page;
}
/** Wait until nothing more is drawn. */
const rest = (page) => page.evaluate(async () => {
  for (let before = -1; before !== window.map.frames;) { before = window.map.frames; await new Promise((done) => setTimeout(done, 700)); }
});
const shoot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };

/** Make the demo's map again with other options. */
const remake = (page, options) => page.evaluate(async (options) => { window.map.dispose(); window.map = window.createMap(document.querySelector('#map'), { label: 'test', ...options }); await window.map.full; }, options).then(() => rest(page));
const go = (page, lon, lat, width) => page.evaluate(([lon, lat, width]) => window.map.flyTo({ lon, lat }, { width, seconds: 0 }), [lon, lat, width]).then(() => rest(page));
/** The red, green and blue of a screenshot, as a function of x, y and channel. */
async function pixels(page) {
  const { w, h, text } = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight });
    const pen = canvas.getContext('2d');
    pen.drawImage(image, 0, 0);
    const { data } = pen.getImageData(0, 0, canvas.width, canvas.height);
    const parts = [];
    for (let i = 0; i < data.length; i += 30000) parts.push(String.fromCharCode(...data.subarray(i, i + 30000)));
    return { w: canvas.width, h: canvas.height, text: btoa(parts.join('')) };
  }, (await page.screenshot()).toString('base64'));
  const bytes = Buffer.from(text, 'base64');
  return { w, h, at: (x, y, channel) => bytes[(Math.round(y) * w + Math.round(x)) * 4 + channel] };
}
/** Which pixels something changes. */
async function changed(page, act) {
  const before = await pixels(page);
  await act();
  await rest(page);
  const after = await pixels(page);
  const at = (x, y) => x >= 0 && y >= 0 && x < after.w && y < after.h && [0, 1, 2].some((k) => Math.abs(before.at(x, y, k) - after.at(x, y, k)) > 24);
  const list = [];
  for (let y = 0; y < after.h; y += 1) for (let x = 0; x < after.w; x += 1) if (at(x, y)) list.push([x, y]);
  return { at, list };
}
const along = (page, points) => page.evaluate((points) => points.map(([lon, lat]) => { const { x, y, scale, inView } = window.map.screen(lon, lat); return { x, y, scale, inView }; }), points);
const paint = (page, ribbon) => page.evaluate((ribbon) => window.map.setRibbon({ id: 't', name: 't', color: '#c0002a', ...ribbon }), ribbon);
const wipe = (page) => page.evaluate(() => window.map.removeRibbon('t')).then(() => rest(page));

/** Compare the land on the screen with land.webp round a place, and find the shift, in pixels, at which the two agree best. */
async function lands(page, name, lon, lat) {
  await page.evaluate(([lon, lat]) => window.map.flyTo({ lon, lat }, { width: 2.4, seconds: 0 }), [lon, lat]);
  await rest(page);
  const picture = (await page.screenshot()).toString('base64');
  const found = await page.evaluate(async ({ lon, lat, picture, land, bounds: [x0, y0, x1, y1] }) => {
    const pixels = async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight });
      const pen = canvas.getContext('2d');
      pen.drawImage(image, 0, 0);
      const { data, width, height } = pen.getImageData(0, 0, canvas.width, canvas.height);
      return { width, height, at: (x, y) => data[(Math.floor(y) * width + Math.floor(x)) * 4] };
    };
    const [seen, mask] = [await pixels(`data:image/png;base64,${picture}`), await pixels(land)];
    const points = [];
    for (let i = -30; i <= 30; i += 1) for (let j = -30; j <= 30; j += 1) {
      const [a, b] = [lon + i * 0.012, lat + j * 0.009];
      const [x, y] = window.map.world(a, b);
      points.push({ ...window.map.screen(a, b), dry: mask.at((x - x0) / (x1 - x0) * mask.width, (y1 - y) / (y1 - y0) * mask.height) > 127 });
    }
    const agree = (dx, dy) => points.filter((p) => (seen.at(p.x + dx, p.y + dy) > 127) === p.dry).length / points.length;
    let best = { share: 0 };
    for (let dx = -12; dx <= 12; dx += 2) for (let dy = -12; dy <= 12; dy += 2) { const share = agree(dx, dy); if (share > best.share) best = { share, dx, dy }; }
    return { here: agree(0, 0), best, dry: points.filter((p) => p.dry).length / points.length };
  }, { lon, lat, picture, land: `/assets/${landFile}`, bounds });
  const off = Math.hypot(found.best.dx, found.best.dy);
  check(`${name} is where land.webp has it (${await page.evaluate(() => window.map.kind)})`, found.here > 0.97 && off <= 3 && found.dry > 0.05 && found.dry < 0.95, `${(found.here * 100).toFixed(1)}% of 3,721 points agree; best at a shift of ${off.toFixed(1)} px`);
}
const TOWNS = [['Barbados', -59.56, 13.18], ['Havana', -82.35, 23.14], ['Cap-Français', -72.2, 19.76]];

async function overlaps(page, name) {
  const { count, clashes } = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.map-label[data-shown="true"], .map-mark[data-shown="true"]')].map((e) => ({ id: e.dataset.id, label: e.classList.contains('map-label'), r: e.getBoundingClientRect() }));
    const clashes = [];
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
      if (a.id !== b.id && (a.label || b.label) && a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom) clashes.push(`${a.id} on ${b.id}`);
    }));
    return { count: boxes.filter((b) => b.label).length, clashes };
  });
  check(`labels are clear of each other, ${name}`, count > 8 && clashes.length === 0, `${count} shown ${clashes.join(', ')}`);
  check('and Barbados has its name', await page.isVisible('.map-label[data-id="barbados"]'));
}

// ---- The relief, on a desk ----
let page = await open('still');
check('the first view comes within 5 s here', page.took < 5000, `${page.took} ms, with WebGL in software`);
await shoot(page, 'desk');
await overlaps(page, '1440 px');
let drawn = await page.evaluate(async () => { const before = window.map.frames; await new Promise((done) => setTimeout(done, 1200)); return window.map.frames - before; });
check('a map at rest draws nothing', drawn === 0, drawn);
const hits = {};
for (const [name, lon, lat] of [['hinche', -72.01, 19.15], ['mirebalais', -72.1, 18.835], ['garifuna', -61.17, 13.33], ['kingstown', -61.23, 13.17], ['sea', -68, 15.5], ['mosquito', -83.9, 14.2], ['cayman', -81.2, 19.32], ['vieques', -65.44, 18.12], ['llanos', -66.5, 8.5], ['bogota', -74, 4.8], ['cuba', -78.2, 21.6], ['virginia', -78, 37.5], ['saba', -63.235, 17.63], ['mustique', -61.187, 12.88]]) {
  hits[name] = await page.evaluate(async ([lon, lat]) => {
    await window.map.flyTo({ lon, lat }, { width: 1.2, seconds: 0 });
    const { x, y } = window.map.screen(lon, lat);
    return window.map.find(x, y);
  }, [lon, lat]);
}
await page.evaluate(() => window.map.home(0));
await rest(page);
check('Hinche was Spanish and Mirebalais French after 1777', hits.hinche?.held?.holder === 'spain' && hits.mirebalais?.held?.holder === 'france');
check('the north of St Vincent was held by the Garifuna and claimed by Britain, the south held by Britain', hits.garifuna?.held?.holder === 'garifuna' && hits.garifuna.claim?.holder === 'britain' && hits.kingstown?.held?.holder === 'britain');
check('the Mosquito Shore was held by the Miskito and claimed by Spain', hits.mosquito?.held?.holder === 'miskito' && hits.mosquito.claim?.holder === 'spain');
check('ground only claimed says who claimed it, and names no holder', [hits.llanos, hits.bogota].every((hit) => hit?.type === 'area' && hit.id && hit.held === undefined && hit.claim?.holder === 'spain'));
check('ground held outright has no claim', hits.cuba?.type === 'area' && hits.cuba.held?.holder === 'spain' && hits.cuba.claim === undefined);
check('sea is nothing, and land this map does not draw says so', hits.sea === null && hits.vieques?.type === 'undrawn' && hits.virginia?.type === 'undrawn', hits.vieques?.type);
check('the Cayman Islands were British', hits.cayman?.held?.holder === 'britain');

check('the pointer knows the smallest islands from the sea', hits.saba?.held?.holder === 'netherlands' && hits.mustique?.held?.holder === 'britain');

const on = (id) => page.evaluate((id) => { const [lon, lat] = id; return window.map.screen(lon, lat); }, id);
const said = () => page.textContent('#says');
await go(page, -58.5, 6, 7);
const ground = [];
for (const at of [[-58.6, 6.95], [-58.7, 5], [-58.6, 6.95]]) { const { x, y } = await on(at); await page.mouse.move(x, y); ground.push(await said()); }
check('moving from held to only claimed ground of one colony is noticed', /held by netherlands/.test(ground[0]) && /essequibo Claimed by netherlands/.test(ground[1]) && ground[2] === ground[0], ground[1].slice(0, 60));
await page.evaluate(() => window.map.home(0));
await rest(page);
let spot = await on([-66, 15]);
await page.mouse.move(spot.x, spot.y);
check('the pointer finds a route', /ribbon: c/.test(await said()), await said());
spot = await on([-59.56, 13.18]);
await page.mouse.move(spot.x, spot.y);
check('and a place', /place: barbados/.test(await said()), await said());
await page.mouse.move(700, 420);
const held = await page.evaluate(() => window.map.lonLat(700, 420));
await page.mouse.wheel(0, -600);
await rest(page);
const after = await page.evaluate(([lon, lat]) => ({ ...window.map.screen(lon, lat), width: window.map.view.width }), held);
check('the wheel zooms about the pointer', after.width < 25 && Math.hypot(after.x - 700, after.y - 420) < 4, `to ${after.width.toFixed(1)} units, ${Math.hypot(after.x - 700, after.y - 420).toFixed(1)} px off`);
await page.mouse.down();
await page.mouse.move(800, 480, { steps: 5 });
await page.waitForTimeout(200);
await page.mouse.up();
await rest(page);
const moved = await page.evaluate(([lon, lat]) => window.map.screen(lon, lat), held);
check('a drag carries the ground with it', Math.hypot(moved.x - 800, moved.y - 480) < 6, `${Math.hypot(moved.x - 800, moved.y - 480).toFixed(1)} px off`);
await page.evaluate(() => window.map.home(0));

await page.focus('.map-list button[data-id="barbados"]');
const named = await page.waitForSelector('.map-label[data-id="barbados"][data-active="true"]', { timeout: 10_000 }).catch(() => null);
check('the list reaches a place by keyboard', named !== null && /place: barbados/.test(await said()));
await page.keyboard.press('Enter');
await page.evaluate(() => new Promise((done) => setTimeout(done, 2600)));
await rest(page);
check('Enter opens it, and the map flies there', await page.evaluate(() => window.map.view.width < 7 && window.map.screen(-59.56, 13.18).inView));
await shoot(page, 'barbados');
const [mid, taken] = await page.evaluate(async () => {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  await window.map.home(0);
  void window.map.flyTo('barbados', { seconds: 3 });
  await wait(1300);
  const mid = window.map.view;
  window.map.element.dispatchEvent(new WheelEvent('wheel', { deltaY: -60, clientX: 720, clientY: 450, cancelable: true }));
  await wait(1500);
  return [mid, window.map.view];
});
check('the wheel takes over a flight without a lurch', Math.hypot(taken.x - mid.x, taken.y - mid.y) < mid.width * 0.1 && taken.width < mid.width && taken.width > mid.width * 0.7, `from ${mid.width.toFixed(1)} units wide to ${taken.width.toFixed(1)}`);
await page.focus('.map-stage');
const start = await page.evaluate(() => window.map.view);
for (const key of ['ArrowLeft', '-', 'Shift+ArrowRight']) await page.keyboard.press(key);
await rest(page);
const end = await page.evaluate(() => window.map.view);
check('arrows pan, minus zooms out, Shift and arrows turn', end.x < start.x && end.width > start.width && end.bearing > start.bearing);
for (let i = 0; i < 25; i += 1) await page.keyboard.press(i < 14 ? '-' : 'ArrowRight');
await rest(page);
check('the edge of the relief stays off the screen', await page.evaluate(() => [[0, 0], [innerWidth, 0], [0, innerHeight], [innerWidth, innerHeight]].every(([x, y]) => window.map.lonLat(x, y))), JSON.stringify(await page.evaluate(() => window.map.view)));
await page.evaluate(async () => { await window.map.home(0); window.map.setRibbon({ id: 'a', progress: 0.5 }); });
await rest(page);
await shoot(page, 'half-drawn');
check('no trouble in the console', page.troubles.length === 0, page.troubles.join(' | ').slice(0, 600));

// ---- Losing the graphics card, and giving memory back ----
await page.evaluate(() => document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
await page.waitForFunction(() => window.map.kind === 'flat', null, { timeout: 10_000 });
await page.evaluate(() => window.map.full);
await rest(page);
check('a lost graphics card leaves the flat map', await page.evaluate(() => window.map.kind === 'flat' && document.querySelector('#map').dataset.state === 'ready'));
await shoot(page, 'card-lost');
await page.close();

page = await open('still', { size: [700, 500] });
const memory = async () => {
  const session = await page.context().newCDPSession(page);
  await session.send('HeapProfiler.enable');
  await session.send('HeapProfiler.collectGarbage');
  await page.waitForTimeout(500);
  await session.send('HeapProfiler.collectGarbage');
  const { usedSize, backingStorageSize = 0 } = await session.send('Runtime.getHeapUsage');
  return (usedSize + backingStorageSize) / 1e6;
};
const cycle = () => page.evaluate(async () => {
  window.map?.dispose();
  window.map = undefined;
  const box = document.querySelector('#map');
  const map = window.createMap(box, { label: 'again' });
  map.setRibbon({ id: 'r', name: 'r', path: [[-70, 15], [-60, 20]], color: '#000000', width: 3 });
  await map.full;
  map.dispose();
  return box.children.length;
});
check('dispose leaves the container empty', await cycle() === 0);
const low = await memory();
for (let i = 0; i < 5; i += 1) await cycle();
const high = await memory();
check('memory comes back after dispose', high - low < 5, `${low.toFixed(1)} MB after one map, ${high.toFixed(1)} MB after six`);
check('no trouble in the console', page.troubles.length === 0, page.troubles.join(' | ').slice(0, 600));
await page.close();

// ---- Ribbons over hills and round bends, and the ring round the one that has the focus ----
for (const renderer of ['auto', 'flat']) {
  page = await open('still');
  await page.addStyleTag({ content: '.map-pins, #says { display: none }' });
  const kind = renderer === 'flat' ? 'flat' : '3d';
  await remake(page, { renderer, ground: 'vec3 ground(Ground g) { return vec3(.7) * mix(1., g.shade, .2); }' });
  for (const [view, ...centre] of [['the opening view'], ['8 units wide', -71.8, 18.8, 8]]) {
    if (centre.length) await go(page, ...centre);
    const faults = [];
    for (const lat of [18.35, 19]) for (const [form, unit, width] of [['solid', 'pixel', 12], ['solid', 'map', 0.12], ['hatched', 'pixel', 12], ['hatched', 'map', 0.2]]) {
      const way = Array.from({ length: 61 }, (_, i) => [-74.6 + i * 0.09, lat]);
      const spots = await along(page, way);
      const { at, list } = await changed(page, () => paint(page, { path: [way[0], way[30], way[60]], form, unit, width, cap: 'flat' }));
      const wide = unit === 'map' ? width * Math.max(...spots.map((s) => s.scale)) : width;
      const reach = wide / 2 + 9; // hills lift the line smoothly, so allow a little
      const off = (x, y) => Math.min(...spots.slice(1).map((b, i) => { const a = spots[i]; const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2))); return Math.hypot(x - a.x - t * (b.x - a.x), y - a.y - t * (b.y - a.y)); }));
      const stray = list.filter(([x, y]) => off(x, y) > reach).length;
      const x0 = Math.ceil(spots[0].x) + 6;
      const columns = Array.from({ length: Math.floor(spots.at(-1).x) - 6 - x0 }, (_, i) => list.filter(([x]) => x === x0 + i).length);
      const thin = Math.min(...columns);
      if (stray || thin < (form === 'solid' ? wide * 0.65 : 2)) // a width on the ground is foreshortened
        faults.push(`${form} ${width} ${unit} at ${lat}: ${stray} stray pixels, ${thin} at the thinnest`);
      if (at(0, 0)) faults.push('the ground changed');
      await wipe(page);
    }
    check(`ribbons stay whole over the hills of Hispaniola, ${view} (${kind})`, faults.length === 0, faults.join('; '));
  }
  const heads = [];
  await go(page, -61.5, 15.2, 11);
  for (const port of ['barbados', 'antigua', 'dominica', 'st_kitts', 'danish_west_indies', 'martinique', 'st_vincent', 'cuba', 'saint_domingue']) {
    const { path, open: far } = data.crossings.find((c) => c.id === `africa-${port}`);
    if (port === 'cuba') await go(page, -78, 21, 14);
    const { at } = await changed(page, () => paint(page, { path: [...far.slice(0, -1), ...path], width: 12, cap: 'arrow' }));
    const [tip] = await along(page, [path.at(-1)]);
    // Look for the direction in which the head opens evenly, as a triangle as wide as it is long must.
    let best = 99;
    for (let turn = 0; turn < 360; turn += 5) {
      const [c, s] = [Math.cos(turn * Math.PI / 180), Math.sin(turn * Math.PI / 180)];
      let worst = 0;
      for (let u = 4; u <= 23; u += 1) {
        let wide = 0;
        for (let v = -20; v <= 20; v += 0.5) if (at(tip.x + c * u - s * v, tip.y + s * u + c * v)) wide += 0.5;
        worst = Math.max(worst, Math.abs(wide - u));
      }
      best = Math.min(best, worst);
    }
    if (best > 4) heads.push(`${port} is ${best} px off`);
    await wipe(page);
  }
  check(`arrowheads are whole triangles on the real crossings (${kind})`, heads.length === 0, heads.join(', '));

  await page.evaluate(() => window.map.home(0));
  // At 45 degrees on the screen, where a pattern fixed to the screen would run along the ribbon instead of across it.
  const slant = await page.evaluate(() => Array.from({ length: 21 }, (_, i) => window.map.lonLat(560 + i * 12, 640 - i * 12)));
  const { at } = await changed(page, () => paint(page, { path: slant, form: 'hatched', width: 12, cap: 'flat' }));
  const spots = await along(page, slant);
  let [turns, long] = [0, 0];
  for (let i = 3; i < 17; i += 1) {
    const [a, b] = [spots[i], spots[i + 1]];
    const n = Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 2);
    long += n / 2;
    for (let k = 1; k <= n; k += 1) if (at(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n) !== at(a.x + (b.x - a.x) * (k - 1) / n, a.y + (b.y - a.y) * (k - 1) / n)) turns += 1;
  }
  check(`hatching shows on a route to the north-east (${kind})`, long / (turns / 2) > 4 && long / (turns / 2) < 10, `a stroke every ${(long / (turns / 2)).toFixed(1)} px`);

  // A straight lane across the screen, and in it a wider route added later, which must not cover the one that has the focus. The ring
  // is a light line close round the ribbon and a dark one outside it.
  await page.evaluate(() => window.map.home(0));
  const level = Math.round((await along(page, [[-69, 15]]))[0].y) + 0.5;
  const lane = await page.evaluate((y) => Array.from({ length: 9 }, (_, i) => window.map.lonLat(620 + i * 40, y)), level);
  for (const [form, width] of [['dashed', 3], ['hatched', 12], ['solid', 5]]) {
    await paint(page, { path: lane, form, width, cap: 'flat' });
    await page.evaluate((path) => window.map.setRibbon({ id: 'u', name: 'u', path, color: '#5a5a5a', width: 26, cap: 'flat' }), lane);
    const ringed = async () => {
      await rest(page);
      const { at } = await pixels(page);
      const sides = Array.from({ length: 30 }, (_, i) => [[640 + i * 9, 1], [640 + i * 9, -1]]).flat();
      const has = ([x, side], from, to, test) => { for (let d = width / 2 + from; d <= width / 2 + to; d += 0.5) if ([0, 1, 2].every((k) => test(at(x, Math.floor(level + side * d), k)))) return true; return false; };
      return sides.filter((spot) => has(spot, 0, 2.5, (v) => v > 200) && has(spot, 1.5, 4.5, (v) => v < 70)).length / sides.length;
    };
    const before = await ringed();
    await page.focus('.map-list button[data-id="t"]');
    const after = await ringed();
    check(`keyboard focus rings a ${form} ribbon, though a wider one lies over it (${kind})`, before === 0 && after > 0.95, `${(before * 100).toFixed(0)}% of its edge has both lines before, ${(after * 100).toFixed(0)}% after`);
    await page.focus('.map-stage');
    await page.evaluate(() => window.map.removeRibbon('u'));
    await wipe(page);
  }
  await page.close();
}

// ---- Harbours are shores, not borders ----
// Red is land, and green is how strongly the holder's colour lies on it, for areas drawn with the soft edge that the README advises.
const bays = [['Martinique', 'martinique', -61.02, 14.65, 1.2], ['Guadeloupe', 'guadeloupe', -61.4, 16.2, 1.5], ['Cuba', 'cuba', -79.6, 21.6, 13]];
const ports = [['Kingston', -76.8, 17.95], ['Le Cap', -72.2, 19.72], ['Port-au-Prince', -72.33, 18.6], ['Havana', -82.33, 23.12], ['Bahia Honda', -83.18, 22.93], ['Matanzas', -81.55, 23.05], ['Fort-de-France', -61.03, 14.58], ['Pointe-à-Pitre', -61.54, 16.25], ['St John’s', -61.84, 17.12], ['Basse-Terre', -61.72, 16.0]];
for (const renderer of ['auto', 'flat']) {
  page = await open('still', { size: [900, 700] });
  await page.addStyleTag({ content: '.map-pins, #says { display: none }' });
  const kind = renderer === 'flat' ? 'flat' : '3d';
  const draw = (features, soft) => page.evaluate(async ([renderer, features, soft]) => {
    window.map.dispose();
    const map = window.map = window.createMap(document.querySelector('#map'), { label: 'test', renderer, ground: 'vec3 ground(Ground g) { return vec3(g.land, g.held.paint.a, 0.); }', flat: (g) => [g.land * 255, g.held.paint[3] * 255, 0] });
    map.setAreas({ type: 'FeatureCollection', features }, (area) => ({ color: '#ffffff', alpha: area.level === 'claimed' ? 0 : 1, soft: soft ?? (area.level === 'inferred' ? 0.7 : area.holderKind === 'empire' ? 0.1 : 0.4) }));
    await map.full;
  }, [renderer, features, soft]);
  const see = async (lon, lat, width) => {
    await page.evaluate(([lon, lat, width]) => window.map.flyTo({ lon, lat }, { width, tilt: 0, seconds: 0 }), [lon, lat, width]);
    await rest(page);
    return pixels(page);
  };
  /** The share of the land within some pixels of the middle that a view shows bare or faded. `like` says which land to count. */
  const bare = ({ w, h, at }, like, reach = 1e4) => {
    let [land, faded] = [0, 0];
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (like(x, y) && Math.hypot(x - w / 2, y - h / 2) < reach) { land += 1; if (at(x, y, 1) < 250) faded += 1; }
    return land > 500 ? faded / land : NaN;
  };
  const list = (shares) => shares.filter(([, share]) => !(share < 0.0005)).map(([name, share]) => `${name} ${(share * 100).toFixed(1)}%`).join(', ');
  const alone = [];
  for (const [name, id, ...view] of bays) {
    const own = areas.features.filter((f) => f.properties.place === id);
    await draw(own, 0);
    const hard = await see(...view);
    await draw(own, 0.1);
    alone.push([name, bare(await see(...view), (x, y) => hard.at(x, y, 0) > 250 && hard.at(x, y, 1) > 250)]);
  }
  check(`a soft edge takes nothing from the bays of an island with one holder (${kind})`, list(alone) === '', list(alone));
  await draw(areas.features);
  const towns = [];
  for (const [name, ...at] of ports) { const view = await see(...at, 1.2); towns.push([name, bare(view, (x, y) => view.at(x, y, 0) > 250, 90)]); }
  check(`nor is any ground bare within 12 km of ten ports, among all the areas (${kind})`, list(towns) === '', list(towns));
  await draw(homes.filter((f) => ['essequibo', 'demerara', 'suriname'].includes(f.properties.place)), 0.1);
  const coast = [];
  for (const [name, ...at] of [['where Essequibo meets Demerara', -58.35, 6.65], ['the mouth of the Suriname', -55.1, 5.8]]) { const view = await see(...at, 1.2); coast.push([name, bare(view, (x, y) => view.at(x, y, 0) > 250, 75)]); }
  check(`nor the line between two colonies of one crown, nor a river mouth the relief does not know (${kind})`, list(coast) === '', list(coast));
  await page.close();
}

// ---- Reaching the real routes by keyboard ----
for (const [size, more] of [[[1440, 900], {}], [[390, 844], { deviceScaleFactor: 2 }]]) {
  page = await open('still', { size, reducedMotion: 'reduce', ...more });
  const reached = await page.evaluate(async (crossings) => {
    const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    window.map.dispose();
    const map = window.map = window.createMap(document.querySelector('#map'), { label: 'test', onHover: (hit) => { window.hit = hit; } });
    await map.full;
    const marks = [[-82.36, 23.14], [-72.2, 19.76], [-59.56, 13.18], [-52.33, 4.93]]; // Havana, Le Cap, Barbados, Cayenne
    const list = [];
    for (const { id, path, open, direction } of crossings) {
      const whole = !Array.isArray(open) || !open.length ? path : direction === 'out' ? [...path, ...open.slice(1)] : [...open.slice(0, -1), ...path];
      await map.home(0);
      map.setRibbon({ id, name: id, path: whole, color: '#c0002a', width: 4 });
      await frame();
      const before = map.view;
      document.querySelector(`.map-list button[data-id="${id}"]`).focus();
      const said = window.hit;
      await frame();
      const port = direction === 'out' ? path[0] : path.at(-1);
      list.push({ id, x: said.x, y: said.y, under: map.find(said.x, said.y)?.id, moved: Math.hypot(map.view.x - before.x, map.view.y - before.y) > 0.01, port: map.screen(...port).inView, near: marks.filter((at) => map.screen(...at).inView).length });
      document.activeElement.blur();
      map.removeRibbon(id);
    }
    return list;
  }, data.crossings);
  const name = `${size[0]} px`;
  const lost = reached.filter((r) => !r.port || !r.near);
  check(`the keyboard reaches all ${reached.length} real crossings with their port and the Caribbean in view, ${name}`, reached.length === data.crossings.length && lost.length === 0, `${reached.filter((r) => r.moved).length} moved the map ${lost.map((r) => r.id).join(', ')}`);
  const off = reached.filter((r) => r.x < 30 || r.y < 30 || r.x > size[0] - 30 || r.y > size[1] - 30 || r.under !== r.id);
  check(`and each says where on the screen it lies, ${name}`, off.length === 0, off.map((r) => `${r.id} at ${r.x.toFixed(0)}, ${r.y.toFixed(0)} on ${r.under}`).join('; '));
  if (size[0] === 390) { await page.close(); continue; }
  // A place that hides itself in a wide view, and a flight to a route.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => {
    window.map.setPlace({ id: 'bridgetown', name: 'Bridgetown', lon: -59.61, lat: 13.1, label: 'Bridgetown', mark: document.createElement('hr'), within: 3 });
    window.map.setRibbon({ id: 'far', name: 'far', path: [[-59.6, 13.1], [-57, 33]], color: '#c0002a', width: 4 });
  });
  await rest(page);
  await page.focus('.map-list button[data-id="bridgetown"]');
  await rest(page);
  const shown = () => page.evaluate(() => [...document.querySelectorAll('[data-id="bridgetown"][data-shown="true"]')].length);
  const [lit, unlit] = [await shown(), await page.evaluate(() => document.activeElement.blur()).then(() => rest(page)).then(shown)];
  check('a place kept for closer views shows while the keyboard is on it', lit === 2 && unlit === 0, `${lit} of its 2 parts, then ${unlit}`);
  await go(page, -82.3, 23.1, 3);
  await page.focus('.map-list button[data-id="far"]');
  const told = await page.evaluate(() => window.hit);
  await rest(page);
  const came = await page.evaluate(({ x, y }) => ({ port: window.map.screen(-59.6, 13.1).inView, under: window.map.find(x, y)?.id }), told);
  check('a route out of sight flies back by its port, and says at once where it will lie', came.port && came.under === 'far', `${told.x.toFixed(0)}, ${told.y.toFixed(0)} on ${came.under}`);
  await page.close();
}

// ---- The inked shore ----
/** Red is land and green is ink. Every bit of ink must lie on the shore, and every bit of shore must have its ink. Seen from straight
 *  above, since a hill can hide the shore behind it. */
async function inked(page, name, lon, lat, width, tilt = 0) {
  await page.evaluate(([lon, lat, width, tilt]) => window.map.flyTo({ lon, lat }, { width, tilt, seconds: 0 }), [lon, lat, width, tilt]);
  await rest(page);
  const { w, h, at } = await pixels(page);
  const [land, ink] = [(x, y) => at(x, y, 0) > 127, (x, y) => at(x, y, 1) > 50];
  const edge = (x, y) => land(x, y) !== land(x + 1, y) || land(x, y) !== land(x, y + 1);
  const near = (test, x, y, r) => { for (let j = -r; j <= r; j += 1) for (let i = -r; i <= r; i += 1) if (test(x + i, y + j)) return true; return false; };
  let [shore, bare, stray, seam] = [0, 0, 0, 0];
  const columns = new Map();
  for (let y = 12; y < h - 12; y += 1) for (let x = 12; x < w - 12; x += 1) {
    if (edge(x, y)) { shore += 1; if (!near(ink, x, y, 2)) bare += 1; }
    if (ink(x, y) && !near(edge, x, y, 3)) { stray += 1; columns.set(x, (columns.get(x) ?? 0) + 1); seam = Math.max(seam, columns.get(x)); }
  }
  // On a phone some islets are smaller than a pixel: their ink has no land beside it. A seam would show as a long stray line down the screen.
  if (tilt) check(`no line of ink runs down the seams between tiles, tilted by ${tilt} degrees on a phone`, shore > 100 && seam < 8, `${seam} stray pixels in one column at most`);
  else check(`the ink keeps to the shore, ${name}`, shore > 100 && bare < shore * 0.01 && stray === 0, `${shore} pixels of shore, ${bare} bare, ${stray} stray`);
  await shoot(page, `ink-${name.match(/\w+/)[0]}`);
}
const INK = { ground: 'vec3 ground(Ground g) { return vec3(g.land, line(g.coast, 1.5), 0.); }' };
page = await open('still');
await page.addStyleTag({ content: '.map-pins, #says { display: none }' });
await remake(page, INK);
await inked(page, 'Bequia', -61.24, 13.03, 1.2);
await inked(page, 'Saba and St Eustatius', -63.08, 17.55, 1.2);
await inked(page, 'Barbados', -59.55, 13.17, 1.2);
await inked(page, 'Virgin Islands', -64.7, 18.4, 1.2);
await inked(page, 'Hispaniola', -71.5, 19, 8);
await page.close();
page = await open('still', { size: [390, 844], deviceScaleFactor: 2 });
await page.addStyleTag({ content: '.map-pins, #says { display: none }' });
await remake(page, INK);
await inked(page, 'phone', -71.5, 19, 8, 38);
await inked(page, 'steep', -71.5, 19, 8, 52);
await page.close();

// ---- A graphics driver that refuses the GLSL ----
page = await open('still');
page.troubles.length = 0;
const refused = await page.evaluate(async () => {
  window.map.dispose();
  let why = '';
  const map = window.map = window.createMap(document.querySelector('#map'), { label: 'x', ground: 'vec3 ground(Ground g) { return vec4(1.); }', onFallback: (reason) => { why += String(reason); } });
  await map.ready;
  return { why, kind: map.kind, state: document.querySelector('#map').dataset.state };
});
await rest(page);
check('GLSL that does not compile leaves the flat map, and says why once', refused.kind === 'flat' && refused.state === 'ready' && /ERROR/.test(refused.why) && page.troubles.length === 1, page.troubles.map((t) => t.slice(0, 160)).join(' | '));
await page.close();

// ---- The right pixels, both ways of drawing ----
for (const query of ['still&mask', 'still&mask&flat']) {
  page = await open(query);
  await page.addStyleTag({ content: '.map-pins, #says { display: none }' });
  await page.evaluate(() => 'abcd'.split('').forEach((id) => window.map.removeRibbon(id)));
  for (const town of TOWNS) await lands(page, ...town);
  await page.close();
}

// ---- A phone, less motion, and no WebGL at all ----
page = await open('still', { size: [390, 844], deviceScaleFactor: 2, hasTouch: true, isMobile: true });
await overlaps(page, '390 px');
await shoot(page, 'phone');
spot = await page.evaluate(() => window.map.screen(-82.35, 23.14));
await page.touchscreen.tap(spot.x, spot.y);
await page.waitForTimeout(300);
check('a tap picks a place', /place: havana/.test(await page.textContent('#says')), await page.textContent('#says'));
await rest(page); // the tap has sent the map to Havana
const fingers = await page.context().newCDPSession(page);
const touch = (type, apart) => fingers.send('Input.dispatchTouchEvent', { type, touchPoints: apart ? [{ x: 195 - apart, y: 400, id: 1 }, { x: 195 + apart, y: 400, id: 2 }] : [] });
const wide = await page.evaluate(() => window.map.view.width);
await touch('touchStart', 40);
for (const apart of [50, 60, 70, 80]) await touch('touchMove', apart);
await touch('touchEnd', 0);
await rest(page);
const pinched = await page.evaluate(() => window.map.view.width);
check('two fingers twice as far apart halve the view', Math.abs(pinched / wide - 0.5) < 0.06, (pinched / wide).toFixed(2));
check('no trouble in the console', page.troubles.length === 0, page.troubles.join(' | ').slice(0, 600));
await page.close();

for (const width of [360, 700]) {
  page = await open('still', { size: [width, 780] });
  await overlaps(page, `${width} px`);
  check(`nothing sticks out at ${width} px`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shoot(page, `wide-${width}`);
  await page.setViewportSize({ width: 1000, height: 600 });
  await rest(page);
  check('the map follows its container', await page.evaluate(() => document.querySelector('canvas').getBoundingClientRect().width === innerWidth && window.map.screen(-59.56, 13.18).inView && window.map.screen(-82.35, 23.14).inView));
  await page.close();
}

page = await open('', { size: [900, 600], reducedMotion: 'reduce' });
drawn = await page.evaluate(async () => { const before = window.map.frames; await new Promise((done) => setTimeout(done, 1000)); return window.map.frames - before; });
const quick = await page.evaluate(async () => { const began = performance.now(); await window.map.flyTo('barbados'); return performance.now() - began; });
check('with less motion, nothing drifts and the map jumps instead of flying', drawn === 0 && quick < 50, `${drawn} pictures, ${quick.toFixed(0)} ms`);
await page.emulateMedia({ reducedMotion: 'no-preference' });
check('and routes move again when the reader allows it', await page.evaluate(async () => { const before = window.map.frames; await new Promise((done) => setTimeout(done, 1500)); return window.map.frames - before; }) > 1);
await page.close();

page = await open('still', { before: () => {
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function get(kind, ...rest) { return /webgl/.test(kind) ? null : real.call(this, kind, ...rest); };
} });
check('without WebGL the flat map stands in', await page.evaluate(() => window.map.kind) === 'flat', `first seen after ${page.took} ms`);
await overlaps(page, 'flat map');
await shoot(page, 'flat');
spot = await page.evaluate(() => window.map.screen(-66, 15));
await page.mouse.move(spot.x, spot.y);
check('the flat map finds routes too', /ribbon: c/.test(await page.textContent('#says')));
check('and paints its detail while routes move', await page.evaluate(async () => {
  window.map.setRibbon({ id: 'd', drift: 24 });
  await window.map.flyTo('barbados', { width: 3, seconds: 0 });
  await new Promise((done) => setTimeout(done, 2500));
  const canvas = document.querySelector('canvas');
  const { data } = canvas.getContext('2d').getImageData(0, canvas.height / 2, canvas.width, 1);
  let most = 0;
  for (let i = 4; i < data.length; i += 4) most = Math.max(most, Math.abs(data[i] - data[i - 4]));
  return most;
}) > 40);
await shoot(page, 'flat-barbados');
check('no trouble in the console', page.troubles.length === 0, page.troubles.join(' | ').slice(0, 600));

await browser.close();
server.close();
console.log(bad ? `${bad} failed` : 'all well');
process.exit(bad ? 1 : 0);
