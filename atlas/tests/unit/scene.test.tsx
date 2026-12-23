import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { canRetry, type Failure, failureOf, fetchModel, sayFailure, SceneError, share } from '../../src/pages/scene/fetch.ts';
import { Card, tally } from '../../src/pages/scene/Notes.tsx';
import { type Box, boundsOf, eyeOf, frame, homeFrom, keep, nearer, step, TILTS, type View } from '../../src/pages/scene/orbit.ts';
import { BASIS, groupsOf, objectOf, type Row, type Sheet, sourcesOf } from '../../src/pages/scene/sheet.ts';
import { SceneBoard, SceneView } from '../../src/pages/SceneView.tsx';

const row = (object: string, more: Partial<Row> = {}): Row => ({ object, label: `Label of ${object}`, seen_in: ['book'], basis: 'described', note: `Note on ${object}.`, ...more });
const sheet: Sheet = {
  id: 'trial', place: 'barbados', year: 1680, title: 'A trial works', scale_note: 'Not to scale.',
  lede: [{ text: 'It ran day and night.', cites: ['book'] }],
  rows: [row('mill'), row('mill_2', { basis: 'pictured' }), row('hut', { basis: 'guessed', seen_in: [] })],
  sources: [{ id: 'book', citation: 'A book, page 3.', url: 'https://example.org/book' }],
};

describe('the names of meshes', () => {
  const objects = new Set(['mill', 'mill_2', 'cane_cart']);
  it('finds the row of a thing and of its copies', () => {
    expect(objectOf('mill', objects)).toBe('mill');
    expect(objectOf('mill.001', objects)).toBe('mill');
    expect(objectOf('cane_cart_12', objects)).toBe('cane_cart');
    expect(objectOf('cane_cart_2.001', objects)).toBe('cane_cart');
  });
  it('takes a row whose own name ends in a number before it takes the number for a copy', () => {
    expect(objectOf('mill_2', objects)).toBe('mill_2');
    expect(objectOf('mill_2.003', objects)).toBe('mill_2');
  });
  it('finds nothing for a name without a row', () => {
    expect(objectOf('Cube.001', objects)).toBeNull();
    expect(objectOf('', objects)).toBeNull();
    expect(objectOf('cane', objects)).toBeNull();
  });
});

describe('a model whose file states its sizes wrongly', () => {
  // As one exporter wrote them: whole numbers for the places of the corners, but the least and the greatest already divided by 32767.
  const corners = new Int16Array([[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]].flatMap((at) => [...at.map((n) => n * 32767), 0]));
  const faces = new Uint16Array([0, 2, 1, 0, 3, 2]);
  const text = JSON.stringify({
    asset: { version: '2.0' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'],
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'mill_2', mesh: 0, scale: [5, 5, 5] }],
    meshes: [{ name: 'mill', primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [{ bufferView: 0, componentType: 5122, normalized: true, count: 4, type: 'VEC3', min: [-1, 0, -1], max: [1, 0, 1] }, { bufferView: 1, componentType: 5123, count: 6, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteLength: 32, byteStride: 8, target: 34962 }, { buffer: 0, byteOffset: 32, byteLength: 12, target: 34963 }], buffers: [{ byteLength: 44 }],
  });
  const head = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4));
  const words = (...all: number[]) => Buffer.from(new Uint32Array(all).buffer);
  const glb = Buffer.concat([words(0x46546c67, 2, 28 + head.length + 44, head.length, 0x4e4f534a), head, words(44, 0x004e4942), Buffer.from(corners.buffer), Buffer.from(faces.buffer)]);

  it('is measured again, so that pointing finds it', async () => {
    const { Box3, Raycaster, Vector3 } = await import('three');
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const { partsOf } = await import('../../src/pages/scene/stage.ts');
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(glb).buffer, '');
    scene.updateMatrixWorld(true);
    const ray = new Raycaster(new Vector3(3, 9, 3), new Vector3(0, -1, 0));
    expect(ray.intersectObjects([scene])).toHaveLength(0);
    const { meshes, rows } = partsOf(scene, new Set(['mill']));
    const [hit] = ray.intersectObjects(meshes, false);
    expect(rows.get(hit!.object)).toBe('mill');
    expect(new Box3().setFromObject(scene).max.x).toBeCloseTo(5);
  });
});

describe('a clear view', () => {
  it('turns until each person is seen past a post, and no further than it must', async () => {
    const { BoxGeometry, Mesh } = await import('three');
    const { clearest } = await import('../../src/pages/scene/stage.ts');
    const block = (w: number, h: number, d: number, at: [number, number, number]) => { const mesh = new Mesh(new BoxGeometry(w, h, d)); mesh.position.set(...at); mesh.updateMatrixWorld(true); return mesh; };
    const [one, two] = [block(0.5, 1.7, 0.5, [-2, 0.85, 0]), block(0.5, 1.7, 0.5, [2, 0.85, 0])];
    const post = block(0.6, 12, 0.6, [1.4, 6, 3]);
    const view: View = { yaw: 0, tilt: 0.5, far: 12, at: [0, 1, 0] };
    expect(clearest(view, [one, two], [], true)).toEqual(view);
    // Half of all is seen from the front: enough for things, not for people.
    expect(clearest(view, [one, two], [post], false)).toEqual(view);
    expect(Math.abs(clearest(view, [one, two], [post], true).yaw)).toBeCloseTo(Math.PI / 6);
  });
});

describe('people', () => {
  it('stand first and by themselves, never in a list or a count with goods', () => {
    const rows = [row('sugar_pots'), row('people_mill'), row('mill_cattle'), row('people_field')];
    const [people, place] = groupsOf(rows);
    expect(people!.rows.map(({ object }) => object)).toEqual(['people_mill', 'people_field']);
    expect(place!.rows.map(({ object }) => object)).toEqual(['sugar_pots', 'mill_cattle']);
    const html = renderToStaticMarkup(<SceneBoard sheet={{ ...sheet, rows }} start={{ at: 'failed', why: 'missing' }} />);
    const [first, second] = html.split('<ol>').slice(1);
    expect(first!.split('</ol>')[0]).toMatch(/people_mill.*people_field/);
    expect(second!.split('</ol>')[0]).not.toContain('people_');
    expect(html).toContain('<p class="scene-small">2 described</p>');
    expect(html).not.toMatch(/\bthings?\b/);
  });
  it('leaves out a group that has no rows', () => {
    expect(groupsOf(sheet.rows)).toHaveLength(1);
  });
});

describe('sources', () => {
  it('parts the records of the page from the works the scene shows itself, and owns up to what leads nowhere', () => {
    const { items, works, lost } = sourcesOf(['barbados/eco/001', 'book', 'ligon-1657-sugar-works-plan', 'nothing'], sheet);
    expect(items).toEqual(['barbados/eco/001']);
    expect(works.map(({ id }) => id)).toEqual(['book', 'ligon-1657-sugar-works-plan']);
    expect(works[1]!.picture).toMatch(/^\.\/images\/.+\.webp$/);
    expect(lost).toEqual(['nothing']);
  });
});

describe('when something fails', () => {
  const never = new AbortController().signal;
  const glb = new TextEncoder().encode('glTF and the rest');
  const answers = (body: BodyInit, status = 200) => async () => new Response(body, { status });
  const why = (get: () => Promise<Response>) => fetchModel('./scenes/trial.glb', never, () => {}, get).then(() => 'came' as const, failureOf);

  it('takes the model when it comes whole', async () => {
    const bytes = await fetchModel('./scenes/trial.glb', never, () => {}, answers(glb));
    expect(new Uint8Array(bytes)).toEqual(glb);
  });
  it('tells a missing file, also where the server answers with a page of its own', async () => {
    expect(await why(answers('no', 404))).toBe('missing');
    expect(await why(answers('<!doctype html><title>Atlas</title>'))).toBe('missing');
    expect(await why(answers(''))).toBe('missing');
  });
  it('tells a lost connection', async () => {
    expect(await why(async () => { throw new TypeError('Failed to fetch'); })).toBe('network');
  });
  it('calls every other error a model that cannot be opened', () => {
    expect(failureOf(new Error('anything'))).toBe('broken');
    expect(failureOf('anything')).toBe('broken');
    expect(failureOf(new SceneError('webgl'))).toBe('webgl');
  });
  it('gives no share of the file where it cannot be known', () => {
    expect(share(5, new Headers({ 'content-length': '10' }))).toBe(0.5);
    expect(share(5, new Headers())).toBeNull();
    expect(share(5, new Headers({ 'content-length': '10', 'content-encoding': 'gzip' }))).toBeNull();
    expect(share(11, new Headers({ 'content-length': '10' }))).toBeNull();
  });
  it('promises the picture only where the picture came, and a second try only where it can help', () => {
    for (const reason of ['webgl', 'missing', 'network', 'broken', 'lost'] as Failure[]) {
      expect(sayFailure(reason, true)).toMatch(/\. The picture stays, and the scene is described here in words\.$/);
      expect(sayFailure(reason, false)).toMatch(/\. The scene is described here in words\.$/);
      expect(canRetry(reason)).toBe(reason !== 'webgl');
    }
  });
});

describe('looking round', () => {
  const box: Box = { min: [-130, -9, -100], max: [130, 12, 100] };
  const [wide, high] = [0.44, 0.25];
  const bounds = boundsOf(box, wide, high);
  const { home } = bounds;

  it('sees every corner of the model at first, with equal room over and under it', () => {
    const view = frame(box, 0, home.tilt, wide, high);
    const eye = eyeOf(view);
    const heights: number[] = [];
    for (const x of [-130, 130]) for (const y of [-9, 12]) for (const z of [-100, 100]) {
      const [dx, dy, dz] = [x - eye[0], y - eye[1], z - eye[2]];
      const [sin, cos] = [Math.sin(view.tilt), Math.cos(view.tilt)];
      const depth = -dy * sin - dz * cos;
      expect(depth).toBeGreaterThan(0);
      expect(Math.abs(dx / depth)).toBeLessThanOrEqual(wide * 1.01);
      heights.push((dy * cos - dz * sin) / depth);
      expect(Math.abs(heights.at(-1)!)).toBeLessThanOrEqual(high * 1.01);
    }
    expect(Math.max(...heights) + Math.min(...heights)).toBeCloseTo(0, 2);
  });
  it('never goes under the ground, into the model or away from it', () => {
    const wild: View = { yaw: 40, tilt: -3, far: 1e6, at: [900, -900, 0] };
    const kept = keep(wild, bounds);
    expect(kept.tilt).toBe(TILTS[0]);
    expect(kept.far).toBe(bounds.far);
    expect(kept.at).toEqual([130, -9, 0]);
    expect(keep({ ...wild, tilt: 9, far: 0 }, bounds)).toMatchObject({ tilt: TILTS[1], far: bounds.near });
  });
  it('comes closer to the place pointed at, and leads back to the whole', () => {
    let view = home;
    for (let i = 0; i < 40; i += 1) view = nearer(view, 0.8, bounds, [100, 0, 60]);
    expect(view.far).toBeCloseTo(bounds.near);
    expect(Math.hypot(view.at[0] - 100, view.at[2] - 60)).toBeLessThan(10);
    for (let i = 0; i < 40; i += 1) view = nearer(view, 1.25, bounds);
    expect(view.far).toBeCloseTo(bounds.far);
    view.at.forEach((x, i) => expect(x).toBeCloseTo(home.at[i]!));
  });
  it('goes home the shorter way round', () => {
    const turns = 2 * Math.PI;
    expect(homeFrom({ ...home, yaw: home.yaw + turns * 3 + 0.2 }, bounds).yaw).toBeCloseTo(home.yaw + turns * 3);
    expect(homeFrom({ ...home, yaw: home.yaw - turns - 0.2 }, bounds).yaw).toBeCloseTo(home.yaw - turns);
  });
  it('begins where the camera of the picture stood: to the front and thirty degrees to the left', () => {
    const [x, , z] = eyeOf({ ...home, at: [0, 0, 0] });
    expect(x / z).toBeCloseTo(-Math.tan(Math.PI / 6));
    expect(z).toBeGreaterThan(0);
  });
  it('arrives, so that the drawing can stop', () => {
    const goal = { ...home, yaw: 1, far: bounds.near };
    let view = home;
    let steps = 0;
    while (view !== goal && steps < 1000) { view = step(view, goal, 0.16); steps += 1; }
    expect(view).toBe(goal);
    expect(steps).toBeLessThan(120);
    expect(step(home, goal, 1)).toBe(goal);
  });
});

describe('markup before the model', () => {
  const html = renderToStaticMarkup(<SceneBoard sheet={sheet} />);
  it('shows the picture, the words and the button, and nothing of the model', () => {
    expect(html).toContain('src="./scenes/trial.webp"');
    expect(html).toContain('Look round the sugar works');
    expect(html).toContain('It ran day and night.');
    expect(html).toContain('Not to scale.');
    expect(html).not.toMatch(/<canvas|scene-stage|\.glb/);
  });
  it('reaches three only through the file that loads on demand', () => {
    const folder = join(import.meta.dirname, '../../src/pages');
    const read = (file: string) => readFileSync(join(folder, file), 'utf8');
    for (const file of ['SceneView.tsx', 'scene/Notes.tsx', 'scene/sheet.ts', 'scene/fetch.ts', 'scene/orbit.ts', 'scene/hands.ts']) {
      const loaded = [...read(file).matchAll(/^import (?!type ).* from '(.+)';$/gm)].map(([, from]) => from!);
      expect(loaded.filter((from) => /^three|stage\.ts$/.test(from)), file).toEqual([]);
    }
    expect(read('SceneView.tsx')).toContain("import('./scene/stage.ts')");
  });
  it('is nothing at all for a scene without a sheet', () => {
    expect(renderToStaticMarkup(<SceneView scene="no_such_scene" />)).toBe('');
  });
});

describe('markup when the model fails', () => {
  it('lists every row with how we know it, open to read', () => {
    const html = renderToStaticMarkup(<SceneBoard sheet={sheet} start={{ at: 'failed', why: 'missing' }} />);
    expect(html).toContain('The model is not here at the moment.');
    expect(html).toContain('Try again');
    expect(html).toMatch(/<details[^>]* open/);
    for (const { label } of sheet.rows) expect(html).toContain(label);
    expect(html).toMatch(/aria-label="Previous".*aria-label="Next"/);
    expect(html).toContain('our guess');
    expect(html).toContain('It ran day and night.');
  });
  it('offers no second try to a browser that cannot draw it', () => {
    expect(renderToStaticMarkup(<SceneBoard sheet={sheet} start={{ at: 'failed', why: 'webgl' }} />)).not.toContain('Try again');
  });
});

describe('the card of a thing', () => {
  it('says that a guess is a guess, and names no source for it', () => {
    const html = renderToStaticMarkup(<Card row={sheet.rows[2]!} missing={false} />);
    expect(html).toContain('Our guess.');
    expect(html).not.toContain('class="cite"');
    expect(html).not.toContain('No source is recorded');
  });
  it('gives the label, the note, how we know, and the mark that opens the source', () => {
    const html = renderToStaticMarkup(<Card row={sheet.rows[0]!} missing />);
    expect(html).toContain('Label of mill');
    expect(html).toContain('Note on mill.');
    expect(html).toContain('Described.');
    expect(html).toContain('aria-label="Source: Label of mill"');
    expect(html).toContain('Not shown in the model.');
  });
  it('counts how the rows are known', () => {
    expect(tally(sheet.rows)).toBe('1 described, 1 pictured, 1 our guess');
    expect(Object.values(BASIS).map(({ word }) => word)).toEqual(['Described', 'Pictured', 'Typical of such works', 'Our guess']);
  });
});
