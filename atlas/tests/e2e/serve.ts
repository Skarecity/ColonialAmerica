// The built atlas on an address of its own, and a site around it, for the tests of the address bar and of the key.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { type RequestListener, createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';

// Playwright is installed beside the project, not in it, so only what is used here is described.
export interface Locator { boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>; first(): Locator; click(): Promise<void>; focus(): Promise<void>; count(): Promise<number>; textContent(): Promise<string | null> }
/** The atlas, on a page of its own or in a frame. */
export interface Frame {
  locator(css: string, how?: { hasText?: string | RegExp }): Locator; url(): string;
  evaluate<T>(run: () => T): Promise<T>; evaluate<T, G>(run: (given: G) => T, given: G): Promise<T>;
}
export interface Page extends Frame {
  goto(url: string): Promise<unknown>; goBack(): Promise<unknown>; goForward(): Promise<unknown>; reload(): Promise<unknown>; frames(): Frame[]; waitForTimeout(ms: number): Promise<void>;
  setViewportSize(size: { width: number; height: number }): Promise<void>; addInitScript(run: () => void): Promise<void>; emulateMedia(media: { forcedColors: 'active' | 'none' }): Promise<void>;
  screenshot(how: { clip: { x: number; y: number; width: number; height: number } }): Promise<Buffer>;
  on(event: 'pageerror', listen: (error: Error) => void): void; keyboard: { press(key: string): Promise<void> };
}
interface Expect { toBe(value: unknown): Promise<void>; toEqual(value: unknown): Promise<void>; toHaveText(value: string | RegExp): Promise<void>; toHaveCount(n: number): Promise<void>; toBeVisible(how?: { timeout: number }): Promise<void>; toBeFocused(): Promise<void>; toBeGreaterThan(n: number): Promise<void>; toBeLessThan(n: number): Promise<void> }
interface Test {
  (name: string, run: (given: { page: Page }) => Promise<void>): void;
  beforeAll(run: () => Promise<void>): void; afterAll(run: () => void): void; beforeEach(run: (given: { page: Page }) => Promise<void>): void; afterEach(run: () => void): void;
}
export const { test, expect } = createRequire(import.meta.url)('playwright/test') as { test: Test; expect: ((value: unknown) => Expect) & { poll(read: () => Promise<unknown>, how?: { timeout: number }): Expect } };

const DIST = join(import.meta.dirname, '../../dist');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary' };

/** Starts a server on a free port. */
export async function listen(answer: RequestListener) {
  const server = createServer(answer);
  await new Promise<void>((done) => server.listen(0, done));
  return { home: `http://localhost:${(server.address() as AddressInfo).port}/`, stop() { server.closeAllConnections(); server.close(); } };
}

/** A frame without an origin of its own is a stranger to its own files, so they are open to all. */
export function serveAtlas() {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('Build the atlas first: npm run build');
  return listen((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost'), file = join(DIST, pathname === '/' ? 'index.html' : decodeURIComponent(pathname));
    if (!file.startsWith(join(DIST, '/')) || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'access-control-allow-origin': '*' });
    createReadStream(file).pipe(response);
  });
}

/** The flat map is enough here, and far quicker to draw without a graphics card. */
export const noWebGL = (page: Page) => page.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) { return kind.startsWith('webgl') ? null : (get as (...all: unknown[]) => unknown).call(this, kind, ...rest); } as typeof get; });
export const ready = (atlas: Frame) => expect(atlas.locator('.map-kit[data-state="ready"]')).toBeVisible({ timeout: 60_000 });
