// Beside the map, every source button of a line of goods or an event opens a file that holds its passage.
import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { AtlasData } from '../../src/data/load.ts';
import { fileOf } from '../../src/map/AboutPage.tsx';
import { itemsOf } from '../../src/pages/SourceDrawer.tsx';

const at = (file: string) => new URL(`../../public/data/${file}`, import.meta.url);
const json = (file: string) => JSON.parse(readFileSync(at(file), 'utf8'));
const data = { places: json('places.json'), flows: json('flows.json'), events: json('events.json') } as AtlasData;
const get = (address: string): Promise<Response> => {
  const file = at(address.replace(/^.*\/data\//, ''));
  return Promise.resolve(existsSync(file) ? new Response(readFileSync(file, 'utf8'), { headers: { 'content-type': 'application/json' } }) : new Response('', { status: 404 }));
};

it('finds the source of every line of goods, of every event, and of the people brought from Africa', async () => {
  const items = [...data.flows.flows, ...data.events].map(({ cite }) => cite.item).concat(data.flows.crossings.source.id);
  expect(items.length).toBeGreaterThan(300);
  const lost: string[] = [];
  for (const item of items) {
    const file = await fileOf(item, data, get).catch(() => null);
    if (!file || !itemsOf(file, null).has(item)) lost.push(item);
  }
  expect(lost).toEqual([]);
}, 60_000);
