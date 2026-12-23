// Checks curation/places.json, the atlas's one list of places, by itself and against every place id the
// research dossiers use.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Point { lon: number; lat: number }
interface Move extends Point { year: number; note: string }
interface Place extends Point {
  id: string; name: string; also?: string[]; kind: 'colony' | 'nation' | 'partner' | 'town';
  dossier: string | null; part_of?: string; page: 'full' | 'card'; active: [from: number, to: number];
  edge?: true; moves?: Move[]; coord_note: string;
}
interface Flow { id: string; from_place: string; to_place: string; from: number }
interface Use { item: string; field: string; id: unknown }

const root = join(import.meta.dirname, '../../..');
const read = <T>(path: string): T => JSON.parse(readFileSync(join(root, path), 'utf8')) as T;

const places = read<Place[]>('curation/places.json');
const byId = new Map(places.map((p) => [p.id, p]));
const { units, external_places: outside } =
  read<{ units: { id: string; kind: string }[]; external_places: string[] }>('research/units.json');
const dossiers = readdirSync(join(root, 'research/dossiers')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));

/** Every place id a dossier uses, however deep, with the nearest item id above it so a failure can be found. */
const ID_FIELDS = new Set(['from_place', 'to_place', 'place_id', 'place_ids']);
function usesIn(node: unknown, item: string): Use[] {
  if (Array.isArray(node)) return node.flatMap((child) => usesIn(child, item));
  if (typeof node !== 'object' || node === null) return [];
  const here = 'id' in node && typeof node.id === 'string' ? node.id : item;
  return Object.entries(node).flatMap(([field, value]) =>
    ID_FIELDS.has(field) ? [value].flat().map((id) => ({ item: here, field, id })) : usesIn(value, here));
}
const uses = dossiers.flatMap((id) => usesIn(read(`research/dossiers/${id}.json`), id));

const onMap = ({ lon, lat }: Point): boolean => lon >= -172 && lon <= 25 && lat >= -58 && lat <= 74;
const repeated = (values: string[]): string[] => values.filter((value, i) => values.indexOf(value) !== i);
const idsWhere = (test: (p: Place) => boolean): string[] => places.filter(test).map((p) => p.id);

describe('places', () => {
  it('gives every place its own id and its own name', () => {
    expect(repeated(places.map((p) => p.id))).toEqual([]);
    expect(repeated(places.map((p) => p.name))).toEqual([]);
    expect(idsWhere((p) => !/^[a-z]+(_[a-z0-9]+)*$/.test(p.id))).toEqual([]);
  });

  it('is sorted by kind, then id', () => {
    const key = (p: Place): string => `${p.kind} ${p.id}`;
    expect(places.map(key)).toEqual(places.map(key).sort());
  });

  it('has a complete row for every place', () => {
    const year = (y: number): boolean => Number.isInteger(y) && y >= 1492 && y <= 1804;
    expect(idsWhere((p) => !['colony', 'nation', 'partner', 'town'].includes(p.kind))).toEqual([]);
    expect(idsWhere((p) => !['full', 'card'].includes(p.page))).toEqual([]);
    expect(idsWhere((p) => !p.name || !p.coord_note)).toEqual([]);
    expect(idsWhere((p) => p.active.length !== 2 || !p.active.every(year) || p.active[0] > p.active[1])).toEqual([]);
    expect(idsWhere((p) => p.dossier !== null && !dossiers.includes(p.dossier))).toEqual([]);
  });

  it('knows every place the corpus names by id', () => {
    expect(dossiers.length).toBeGreaterThanOrEqual(94);
    for (const field of ID_FIELDS) expect(uses.filter((u) => u.field === field), field).not.toEqual([]);
    expect(uses.filter((u) => typeof u.id !== 'string' || !byId.has(u.id))).toEqual([]);
  });

  it('puts every place on the map, except partners flagged as beyond its edge', () => {
    expect(idsWhere((p) => !Number.isFinite(p.lon) || !Number.isFinite(p.lat))).toEqual([]);
    expect(idsWhere((p) => !onMap(p) && !(p.kind === 'partner' && p.edge === true))).toEqual([]);
    expect(idsWhere((p) => 'edge' in p && onMap(p))).toEqual([]);
    expect(idsWhere((p) => p.edge === true)).toEqual(expect.arrayContaining(['manila', 'china', 'russia']));
  });

  it('keeps every move on the map, in order, and within the years the place is shown', () => {
    expect(idsWhere((p) => (p.moves ?? []).some((move, i, moves) =>
      !onMap(move) || !move.note || move.year <= (moves[i - 1]?.year ?? p.active[0]) || move.year > p.active[1],
    ))).toEqual([]);
  });

  it('gives every part_of a place that exists, never leading back to itself', () => {
    expect(idsWhere((p) => 'part_of' in p && !byId.has(p.part_of ?? ''))).toEqual([]);
    const circles = (p: Place): boolean => {
      const seen = new Set<string>();
      for (let at: Place | undefined = p; at; at = byId.get(at.part_of ?? '')) {
        if (seen.has(at.id)) return true;
        seen.add(at.id);
      }
      return false;
    };
    expect(idsWhere(circles)).toEqual([]);
  });

  it('splits the dossiers that cover several places, and keeps each part tied to the figures for the group', () => {
    const split = {
      leeward_islands: ['antigua', 'st_kitts', 'nevis', 'montserrat'],
      ceded_islands: ['dominica', 'st_vincent', 'grenada', 'tobago'],
      martinique_guadeloupe: ['martinique', 'guadeloupe'],
      dutch_antilles: ['curacao', 'st_eustatius'],
      danish_west_indies: ['st_thomas', 'st_john', 'st_croix'],
      puerto_rico_trinidad: ['puerto_rico', 'trinidad'],
      bermuda_bahamas: ['bermuda', 'bahamas'],
    };
    for (const [group, parts] of Object.entries(split)) {
      expect(byId.get(group), group).toMatchObject({ kind: 'colony', page: 'card' });
      for (const id of parts) {
        expect(byId.get(id), id).toMatchObject({ kind: 'colony', page: 'full', dossier: group, part_of: group });
      }
    }
  });

  it('keeps regional ids regional', () => {
    const regions = [
      'leeward_islands', 'chesapeake', 'carolina', 'carolinas_georgia', 'new_england', 'west_indies', 'british_west_indies',
      'french_caribbean', 'foreign_caribbean', 'dutch_guianas', 'united_states', 'british_north_america_after_1783',
    ];
    for (const id of regions) expect(byId.get(id), id).toMatchObject({ page: 'card' });
  });

  it('starts and ends no flow in the British colonies as a whole when it begins after they had parted', () => {
    const flows = dossiers.flatMap((id) => read<{ flows: Flow[] }>(`research/dossiers/${id}.json`).flows);
    const [last, first] = [byId.get('british_north_america')?.active[1], byId.get('british_north_america_after_1783')?.active[0]];
    const wrong = (region: string, test: (year: number) => boolean): string[] =>
      flows.filter((f) => [f.from_place, f.to_place].includes(region) && test(f.from)).map((f) => f.id);
    expect([last, first]).toEqual([1783, 1783]);
    expect(wrong('british_north_america', (year) => year > 1783)).toEqual([]);
    expect(wrong('british_north_america_after_1783', (year) => year < 1783)).toEqual([]);
  });

  it('is matched by the list of places without a dossier in research/units.json', () => {
    const own = new Set(units.map((u) => u.id));
    expect(outside).toEqual(places.map((p) => p.id).filter((id) => !own.has(id)));
  });

  it('gives every colony and nation dossier at least one full page', () => {
    const covered = new Set(places.filter((p) => p.page === 'full').map((p) => p.dossier));
    const needed = units.filter((u) => u.kind === 'colony' || u.kind === 'nation').map((u) => u.id);
    expect(needed.length).toBeGreaterThanOrEqual(66);
    expect(needed.filter((id) => !covered.has(id))).toEqual([]);
  });
});
