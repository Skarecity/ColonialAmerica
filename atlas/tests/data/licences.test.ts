// A picture may be published only if curation/licences.json says so: every image file needs a usable row,
// and no row may be marked usable without the holder's own rights line and the day it was read.
// Saying that a maker had, or had not, been to the place needs a source; without one the answer is "unknown".
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Row { id: string; rights_line?: string; checked_on?: string; usable?: boolean; file?: string }
interface Picture extends Row {
  title: string; maker: string; year: string; maker_present: 'yes' | 'no' | 'unknown'; maker_present_source?: string;
  holder: string; page_url: string; credit: string; note: string; sensitive?: true;
}

const root = join(import.meta.dirname, '../../..');
const publicDir = join(root, 'atlas/public');
const imagesDir = join(publicDir, 'images');

const rowsIn = (name: string): Row[] => {
  const path = join(root, 'curation', name);
  if (!existsSync(path)) return [];
  const lists = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  return Object.values(lists).filter(Array.isArray).flat() as Row[];
};

const { pictures } = JSON.parse(readFileSync(join(root, 'curation/licences.json'), 'utf8')) as { pictures: Picture[] };
const allRows = [...rowsIn('licences.json'), ...rowsIn('licences.data.json')];
const imageFiles = readdirSync(imagesDir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).slice(publicDir.length + 1));

const isDay = (text = ''): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toJSON()?.slice(0, 10) === text;

const usableWithoutRights = (rows: Row[]): string[] =>
  rows.filter((row) => row.usable === true && !(row.rights_line?.trim() && isDay(row.checked_on))).map((row) => row.id);

const filesWithoutUsableRow = (files: string[], rows: Row[]): string[] => {
  const allowed = new Set(rows.filter((row) => row.usable === true).map((row) => row.file));
  return files.filter((file) => !allowed.has(file));
};

const presenceWithoutSource = (rows: Pick<Picture, 'id' | 'maker_present' | 'maker_present_source'>[]): string[] =>
  rows.filter((row) => row.maker_present !== 'unknown' && !row.maker_present_source?.trim()).map((row) => row.id);

/** Width and height from the header of a WebP file (lossy, lossless or extended). */
function webpSize(path: string): [number, number] {
  const b = readFileSync(path);
  const kind = b.toString('latin1', 12, 16);
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') throw new Error(`${path} is not WebP`);
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') return [(b.readUInt32LE(21) & 0x3fff) + 1, ((b.readUInt32LE(21) >>> 14) & 0x3fff) + 1];
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  throw new Error(`${path} has an unknown WebP header`);
}

describe('the rules', () => {
  it('no image file is published without a usable licence row', () => {
    expect(imageFiles.length).toBeGreaterThan(0);
    expect(filesWithoutUsableRow(imageFiles, pictures)).toEqual([]);
  });

  it('no row is marked usable without a rights line and the date it was read', () => {
    expect(usableWithoutRights(allRows)).toEqual([]);
  });

  it('no row says a maker was there, or was not, without a source', () => {
    expect(presenceWithoutSource(pictures)).toEqual([]);
  });

  it('each rule catches a bad row', () => {
    const good: Row = { id: 'good', usable: true, rights_line: 'Public Domain', checked_on: '2026-12-23', file: 'images/a.webp' };
    const refused: Row = { ...good, id: 'refused', usable: false, file: 'images/b.webp' };
    expect(filesWithoutUsableRow(['images/a.webp', 'images/b.webp', 'images/c.webp'], [good, refused]))
      .toEqual(['images/b.webp', 'images/c.webp']);
    expect(usableWithoutRights([
      good,
      refused,
      { ...good, id: 'blank line', rights_line: ' ' },
      { ...good, id: 'no date', checked_on: undefined },
      { ...good, id: 'no such day', checked_on: '2026-02-30' },
    ])).toEqual(['blank line', 'no date', 'no such day']);
    expect(presenceWithoutSource([
      { id: 'sourced', maker_present: 'yes', maker_present_source: 'His own book, p. 1' },
      { id: 'not known', maker_present: 'unknown' },
      { id: 'yes, no source', maker_present: 'yes' },
      { id: 'no, blank source', maker_present: 'no', maker_present_source: ' ' },
    ])).toEqual(['yes, no source', 'no, blank source']);
  });
});

describe('every picture row', () => {
  it('has its own id', () => {
    expect(new Set(pictures.map((row) => row.id)).size).toBe(pictures.length);
  });

  it.each(pictures.map((row) => [row.id, row] as const))('%s says what it is, who made it and whose view it is', (_, row) => {
    for (const key of ['title', 'maker', 'year', 'holder', 'rights_line', 'credit', 'note'] as const) {
      expect(row[key]?.trim(), key).toBeTruthy();
    }
    expect(['yes', 'no', 'unknown']).toContain(row.maker_present);
    expect(row.page_url).toMatch(/^https:\/\//);
    expect(isDay(row.checked_on), 'checked_on').toBe(true);
    expect(typeof row.usable).toBe('boolean');
    if ('sensitive' in row) expect(row.sensitive).toBe(true);
  });
});

describe('every published picture', () => {
  it.each(pictures.flatMap((row) => (row.file ? [[row.file] as const] : [])))(
    '%s exists, is WebP, at most 2,000 px wide and about 500 KB',
    (file) => {
      expect(imageFiles).toContain(file);
      const path = join(publicDir, file);
      const [width, height] = webpSize(path);
      expect(width).toBeLessThanOrEqual(2000);
      expect(Math.min(width, height)).toBeGreaterThan(400);
      expect(readFileSync(path).length).toBeLessThanOrEqual(520_000);
    },
  );
});
