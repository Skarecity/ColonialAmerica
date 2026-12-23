// The scenes: each sheet of curation/scenes against its sources, and each model of public/scenes against its sheet.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PlaceFile } from '../../src/model/data.ts';
import { BASIS, objectOf, type Sheet, sourcesOf } from '../../src/pages/scene/sheet.ts';
import { itemsOf } from '../../src/pages/SourceDrawer.tsx';
import type { StoryFile } from '../../src/pages/types.ts';

const root = join(import.meta.dirname, '../../..');
const [sheets, models, data] = [join(root, 'curation/scenes'), join(root, 'atlas/public/scenes'), join(root, 'atlas/public/data')];
const MOST_TRIANGLES = 250_000;
const MOST_BYTES = 8_000_000;

interface Gltf {
  nodes?: { name?: string; mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; extensions?: { EXT_mesh_gpu_instancing?: { attributes: Record<string, number> } } }[];
  meshes?: { name?: string; primitives: { mode?: number; indices?: number; attributes: Record<string, number> }[] }[];
  accessors?: { count: number; bufferView?: number; byteOffset?: number; componentType: number; min?: number[]; max?: number[] }[];
  bufferViews?: { byteOffset?: number; byteStride?: number }[];
  images?: { uri?: string }[];
  buffers?: { uri?: string }[];
  extensionsUsed?: string[];
}
/** The first part of a .glb is a text that describes the rest. */
function describeModel(bytes: Buffer): Gltf {
  expect(bytes.toString('latin1', 0, 4)).toBe('glTF');
  expect(bytes.toString('latin1', 16, 20)).toBe('JSON');
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as Gltf;
}
/** What the card has to draw: a form that many things share counts once for each of them. */
function triangles({ nodes = [], meshes = [], accessors = [] }: Gltf): number {
  const size = (primitive: { mode?: number; indices?: number; attributes: Record<string, number> }) => {
    const corners = accessors[primitive.indices ?? primitive.attributes.POSITION!]!.count;
    const { mode = 4 } = primitive;
    return mode === 4 ? corners / 3 : mode > 4 ? corners - 2 : 0;
  };
  return nodes.filter(({ mesh }) => mesh !== undefined).reduce((sum, { mesh, extensions }) => {
    const copies = Object.values(extensions?.EXT_mesh_gpu_instancing?.attributes ?? {})[0];
    return sum + meshes[mesh!]!.primitives.reduce((all, one) => all + size(one), 0) * (copies === undefined ? 1 : accessors[copies]!.count);
  }, 0);
}

/** How each kind of number is stored: its bytes, and how to read one. */
const STORED: Record<number, [number, (bytes: Buffer, at: number) => number]> = {
  5120: [1, (bytes, at) => bytes.readInt8(at)], 5121: [1, (bytes, at) => bytes.readUInt8(at)],
  5122: [2, (bytes, at) => bytes.readInt16LE(at)], 5123: [2, (bytes, at) => bytes.readUInt16LE(at)], 5126: [4, (bytes, at) => bytes.readFloatLE(at)],
};
/** The forms whose stated least and greatest places are not those of the numbers as they are stored. */
function misstated(bytes: Buffer): string[] {
  const { meshes = [], accessors = [], bufferViews = [] } = describeModel(bytes);
  const numbers = 28 + bytes.readUInt32LE(12);
  return meshes.filter(({ primitives }) => primitives.some(({ attributes }) => {
    const { count, bufferView, byteOffset = 0, componentType, min, max } = accessors[attributes.POSITION!]!;
    const { byteOffset: from = 0, byteStride } = bufferViews[bufferView!]!;
    const [size, read] = STORED[componentType]!;
    return [0, 1, 2].some((axis) => {
      const all = Array.from({ length: count }, (_, i) => read(bytes, numbers + from + byteOffset + i * (byteStride ?? size * 3) + axis * size));
      const [low, high] = [all.reduce((a, b) => Math.min(a, b)), all.reduce((a, b) => Math.max(a, b))];
      const near = (stated: number | undefined, is: number) => stated !== undefined && Math.abs(stated - is) <= Math.abs(is) * 1e-6;
      return !near(min?.[axis], low) || !near(max?.[axis], high);
    });
  })).map(({ name }) => name ?? 'without a name');
}

const names = existsSync(sheets) ? readdirSync(sheets).filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -5)) : [];
describe.each(names)('the scene %s', (name) => {
  const sheet = JSON.parse(readFileSync(join(sheets, `${name}.json`), 'utf8')) as Sheet;
  const objects = new Set(sheet.rows.map(({ object }) => object));
  const file = join(models, `${name}.glb`);

  it('has a row for each thing, with words for the reader and an honest basis', () => {
    expect(sheet.id).toBe(name);
    expect(objects.size).toBe(sheet.rows.length);
    for (const { object, label, note, basis, seen_in } of sheet.rows) {
      expect(object).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(Object.keys(BASIS), object).toContain(basis);
      expect(label.trim().length * note.trim().length, object).toBeGreaterThan(0);
      // The page lists and counts people by themselves, and knows them by this name.
      if (/^(people|men|women|children)\b/i.test(label)) expect(object).toMatch(/^people_/);
      if (basis !== 'guessed') expect(seen_in.length, `${object} is ${basis}, by whom?`).toBeGreaterThan(0);
    }
  });

  it('names no source that the reader cannot open', () => {
    const place = JSON.parse(readFileSync(join(data, `place/${sheet.place}.json`), 'utf8')) as PlaceFile;
    const story = join(data, `story/${sheet.place}.json`);
    const known = itemsOf(place, existsSync(story) ? JSON.parse(readFileSync(story, 'utf8')) as StoryFile : null);
    for (const ids of [...sheet.lede.map(({ cites }) => cites), ...sheet.rows.map(({ seen_in }) => seen_in)]) {
      const { items, works, lost } = sourcesOf(ids, sheet);
      expect(lost).toEqual([]);
      expect(items.filter((item) => !known.has(item))).toEqual([]);
      for (const { picture } of works) if (picture) expect(existsSync(join(root, 'atlas/public', picture)), picture).toBe(true);
    }
  });

  it('has a model whose every mesh has a row', (context) => {
    if (!existsSync(file)) context.skip(`public/scenes/${name}.glb is not made yet`);
    const { nodes = [], meshes = [] } = describeModel(readFileSync(file));
    const drawn = nodes.filter(({ mesh }) => mesh !== undefined);
    expect(drawn.length).toBeGreaterThan(0);
    const strange = [...drawn.map((node) => node.name), ...meshes.map((mesh) => mesh.name)].filter((mesh) => !objectOf(mesh ?? '', objects));
    expect(strange).toEqual([]);
  });

  it('has a model whose things stand apart, each in its own place', (context) => {
    if (!existsSync(file)) context.skip(`public/scenes/${name}.glb is not made yet`);
    const { nodes = [] } = describeModel(readFileSync(file));
    const spots = nodes.filter(({ mesh }) => mesh !== undefined).map((node) => `mesh ${node.mesh} at ${(node.matrix?.slice(12, 15) ?? node.translation ?? [0, 0, 0]).map((v) => v.toFixed(2)).join(' ')}`);
    expect(spots.filter((spot, i) => spots.indexOf(spot) !== i)).toEqual([]);
  });

  it('has a model that states its sizes in the numbers as they are stored', (context) => {
    if (!existsSync(file)) context.skip(`public/scenes/${name}.glb is not made yet`);
    expect(misstated(readFileSync(file))).toEqual([]);
  });

  it('has a model light enough for a phone, which needs no decoder and no other file', (context) => {
    if (!existsSync(file)) context.skip(`public/scenes/${name}.glb is not made yet`);
    const bytes = readFileSync(file);
    const model = describeModel(bytes);
    expect(bytes.length).toBeLessThanOrEqual(MOST_BYTES);
    expect(triangles(model)).toBeLessThanOrEqual(MOST_TRIANGLES);
    expect((model.extensionsUsed ?? []).filter((used) => /draco|meshopt|basisu/i.test(used))).toEqual([]);
    expect([...(model.images ?? []), ...(model.buffers ?? [])].filter(({ uri }) => uri !== undefined && !uri.startsWith('data:'))).toEqual([]);
  });
});

it('has at least one sheet', (context) => {
  if (names.length === 0) context.skip('curation/scenes has no sheet yet');
  expect(names).toContain('barbados_sugar_works');
});
