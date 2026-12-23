// Checks who held each Caribbean island, and when (curation/holdings/caribbean.json), against the map areas
// it colours, the transfers behind it and the research dossiers.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { geoArea, geoContains } from 'd3-geo';
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { describe, expect, it } from 'vitest';

interface Place { id: string; name: string; also?: string[]; lon: number; lat: number }
interface Transfer {
  id: string; year: number; month_day: string | null; place: string; from: string; to: string; note: string; cites: string[]; sources: { citation: string; ref: string }[]; drawn: boolean;
}
interface Row {
  area: string; holder: string; from: number; to: number; level: 'documented' | 'inferred' | 'claimed';
  shared?: true; note: string; cites: string[];
}
interface AreaProperties { area: string; name: string; approximate?: true; note?: string }
type Shape = Feature<Polygon | MultiPolygon, AreaProperties>;

const root = join(import.meta.dirname, '../../..');
const read = <T>(path: string): T => JSON.parse(readFileSync(join(root, path), 'utf8')) as T;

const AREAS = 'curation/areas/caribbean.geojson';
const places = read<Place[]>('curation/places.json');
const placeIds = new Set(places.map((p) => p.id));
const transfers = read<Transfer[]>('curation/transfers.json');
const shapes = read<FeatureCollection<Polygon | MultiPolygon, AreaProperties>>(AREAS).features;
const rows = read<Row[]>('curation/holdings/caribbean.json');

const FIRST = 1492;
const LAST = 1804;
const YEARS = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i);
const KEY_YEARS = [1500, 1550, 1600, 1625, 1650, 1675, 1700, 1725, 1750, 1763, 1775, 1783, 1788, 1794, 1804];

/** A point inside each area that is not a place of its own in curation/places.json. */
const EXTRA_POINTS: Record<string, [lon: number, lat: number]> = {
  caicos: [-71.75, 21.82], // Middle Caicos
  cayman_islands: [-81.2, 19.33], // Grand Cayman
  martinique_capesterre: [-60.95, 14.72], // inland of La Trinité
  st_barthelemy: [-62.83, 17.9],
  st_martin_dutch: [-63.05, 18.04], // above Philipsburg
  st_martin_french: [-63.06, 18.08], // east of Marigot
  st_vincent_windward: [-61.13, 13.25], // near the river Byera
};

/** Every item id in the dossiers, however deep. */
function idsIn(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(idsIn);
  if (typeof node !== 'object' || node === null) return [];
  const own = 'id' in node && typeof node.id === 'string' && node.id.includes('/') ? [node.id] : [];
  return [...own, ...Object.values(node).flatMap(idsIn)];
}
const dossierFiles = readdirSync(join(root, 'research/dossiers')).filter((f) => f.endsWith('.json'));
const maroonCounts = new Map(
  read<{ observations: { id: string; scope: string }[] }>('research/dossiers/maroons.json').observations.map((o) => [o.id, o.scope]),
);
const citable = new Set([
  ...transfers.map((t) => `transfer/${t.id}`),
  ...dossierFiles.flatMap((f) => idsIn(read(`research/dossiers/${f}`))),
]);

const repeated = (values: string[]): string[] => values.filter((value, i) => values.indexOf(value) !== i);
const areas = [...new Set(rows.map((r) => r.area))];
const label = (r: Row): string => `${r.area}: ${r.holder} ${r.from}-${r.to}`;
const rowsWhere = (test: (r: Row) => boolean): string[] => rows.filter(test).map(label);
const shapesWhere = (test: (s: Shape) => boolean): string[] => shapes.filter(test).map((s) => s.properties.area);

const nobody = (r: Row): boolean => r.holder === 'none' || r.holder === 'unknown';
const solid = (r: Row): boolean => r.level !== 'claimed';
const inYear = (area: string, year: number): Row[] => rows.filter((r) => r.area === area && r.from <= year && year <= r.to);
const holders = (area: string, year: number): string[] => inYear(area, year).filter(solid).map((r) => r.holder).sort();
const claimants = (area: string, year: number): string[] => inYear(area, year).filter((r) => !solid(r)).map((r) => r.holder).sort();

const pointOf = (area: string): [number, number] | undefined => {
  const place = places.find((p) => p.id === area);
  return place ? [place.lon, place.lat] : EXTRA_POINTS[area];
};
/** Square kilometres, from the unit-sphere area d3-geo gives. */
const km2 = (shape: Shape): number => geoArea(shape) * 6371 ** 2;
const sizeOf = (...ids: string[]): number => shapes.filter((s) => ids.includes(s.properties.area)).reduce((sum, s) => sum + km2(s), 0);

describe('transfers', () => {
  it('has one entry per id, in order of year and then id', () => {
    expect(repeated(transfers.map((t) => t.id))).toEqual([]);
    const key = (t: Transfer): string => `${t.year} ${t.id}`;
    expect(transfers.map(key)).toEqual(transfers.map(key).sort());
  });

  it('places every transfer that is drawn, and names a source for it', () => {
    expect(transfers.filter((t) => t.drawn && !placeIds.has(t.place) && !(t.place in EXTRA_POINTS)).map((t) => t.id)).toEqual([]);
    expect(transfers.filter((t) => t.drawn && !t.sources.some((s) => s.citation && s.ref)).map((t) => t.id)).toEqual([]);
  });

  /**
   * England used the old calendar until 1752 and Denmark until 1700; France, Spain and the Dutch used the new one. So that days can
   * be compared, month_day is always in the new calendar, and a note that gives an old day says so.
   */
  const old: Record<string, string> = {
    'san_juan-1598': '06-21', 'bermuda-1612': '07-11', 'st_kitts-1624': '01-28', 'st_kitts-1627': '05-03', 'tortuga-1631-b': '06-17',
    'jamaica-1655': '05-11', 'st_eustatius-1665': '07-23', 'st_kitts-1666': '04-11', 'st_thomas-1666': '03-30', 'antigua-1666': '10-31',
    'suriname-1667': '02-17', 'cayenne-1667': '09-15', 'suriname-1667-c': '10-07', 'st_vincent-1668': '03-23', 'jamaica-1670': '07-08',
    'bahamas-1670': '11-01', 'st_kitts-1671': '07-05', 'st_thomas-1672': '05-26', 'tobago-1672': '12-21', 'new_providence-1684': '01-19',
    'st_kitts-1689': '08-05', 'anguilla-1689': '09-30', 'st_barthelemy-1689': '12-20', 'st_kitts-1690': '07-14', 'st_kitts-1699': '01-13',
    'st_kitts-1702': '07-05', 'nevis-1706': '03-24', 'puerto_rico-1718': '02-10', 'new_providence-1718': '07-27',
    'trelawny_town-1739': '03-01', 'moore_town-1739': '06-23',
  };

  it('keeps every day in the new calendar, and says so where the source has the old one', () => {
    const newDay = (year: number, day: string): string => {
      const lag = year < 1700 || (year === 1700 && day < '02-29') ? 10 : 11;
      return new Date(Date.parse(`${year}-${day}T00:00:00Z`) + lag * 86_400_000).toISOString().slice(5, 10);
    };
    const byId = new Map(transfers.map((t) => [t.id, t]));
    const wrong = ([id, day]: [string, string]): boolean => {
      const t = byId.get(id);
      return !t || t.month_day !== newDay(t.year, day) || !t.note.includes('calendar');
    };
    expect(Object.entries(old).filter(wrong)).toEqual([]);
  });

  it('never gives an old day in a holdings note without saying which calendar it is in', () => {
    const inWords = (day: string): string => {
      const date = new Date(`2000-${day}T00:00:00Z`);
      return `${date.getUTCDate()} ${date.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })}`;
    };
    const bare = ([id, day]: [string, string]): string[] =>
      rows.filter((r) => r.cites.includes(`transfer/${id}`) && new RegExp(`\\b${inWords(day)}`).test(r.note) && !r.note.includes('calendar')).map((r) => r.note);
    expect(Object.entries(old).flatMap(bare)).toEqual([]);
  });

  it('names the calendar of every day the English had a part in, unless the day comes from a French or Dutch book or a treaty', () => {
    const alreadyNew = [
      // French accounts
      'st_croix-1650', 'st_lucia-1666', 'les_saintes-1666-b', 'marie_galante-1703',
      // A Dutch account
      'saba-1667',
      // The treaties of Breda, Madrid and Utrecht
      'antigua-1667', 'montserrat-1667-b', 'st_kitts-1667', 'cayman_islands-1670', 'st_kitts-1713',
    ];
    const caribbean = new Set([...rows.map((r) => r.area), 'san_juan', 'new_providence']);
    const english = (t: Transfer): boolean => [t.from, t.to].some((side) => /England|English|Britain|British/.test(side));
    const silent = transfers.filter(
      (t) => t.month_day && t.year > 1582 && t.year < 1752 && caribbean.has(t.place) && english(t) && !t.note.includes('calendar'),
    );
    expect(silent.map((t) => t.id).sort()).toEqual(alreadyNew.sort());
  });
});

describe('Caribbean holdings', () => {
  it('has a complete row every time', () => {
    const year = (y: number): boolean => Number.isInteger(y) && y >= FIRST && y <= LAST;
    expect(rows.length).toBeGreaterThan(0);
    expect(rowsWhere((r) => !['documented', 'inferred', 'claimed'].includes(r.level))).toEqual([]);
    expect(rowsWhere((r) => !year(r.from) || !year(r.to) || r.from > r.to)).toEqual([]);
    expect(rowsWhere((r) => !r.note || ('shared' in r && r.shared !== true))).toEqual([]);
    expect(rowsWhere((r) => nobody(r) && r.level === 'claimed')).toEqual([]);
  });

  it('names every holder by its place id, or in plain words where there is no place', () => {
    const names = new Set(places.flatMap((p) => [p.name, ...(p.also ?? [])]));
    expect(rowsWhere((r) => !nobody(r) && !placeIds.has(r.holder) && !/^\p{Lu}/u.test(r.holder))).toEqual([]);
    expect(rowsWhere((r) => names.has(r.holder))).toEqual([]);
  });

  it('cites something that exists for every row', () => {
    expect(rowsWhere((r) => r.cites.length === 0)).toEqual([]);
    expect(rows.flatMap((r) => r.cites.filter((c) => !citable.has(c)).map((c) => `${label(r)} cites ${c}`))).toEqual([]);
  });

  it('cites each Maroon town’s own count, not its neighbour’s', () => {
    const towns: Record<string, string> = { accompong: 'Accompong', charles_town_maroons: 'Charles Town', moore_town: 'Moore Town' };
    const counts = (town: string): string[] =>
      inYear(town, 1749).filter((r) => r.holder === town).flatMap((r) => r.cites).filter((c) => maroonCounts.has(c));
    expect(Object.keys(towns).filter((town) => counts(town).length === 0)).toEqual([]);
    expect(Object.entries(towns).filter(([town, name]) => counts(town).some((c) => !maroonCounts.get(c)?.includes(name)))).toEqual([]);
  });

  it('gives every area a holder, or an honest unknown or none, at each key date', () => {
    expect(areas.flatMap((area) => KEY_YEARS.filter((y) => holders(area, y).length === 0).map((y) => `${area} ${y}`))).toEqual([]);
  });

  it('has no year without a holder, and no two holders in one year unless they shared the land', () => {
    expect(areas.flatMap((area) => YEARS.filter((y) => holders(area, y).length === 0).map((y) => `${area} ${y}`))).toEqual([]);
    const clash = (area: string, year: number): boolean => {
      const now = inYear(area, year).filter(solid);
      return now.length > 1 && (now.some((r) => !r.shared || nobody(r)) || repeated(now.map((r) => r.holder)).length > 0);
    };
    expect(areas.flatMap((area) => YEARS.filter((y) => clash(area, y)).map((y) => `${area} ${y}`))).toEqual([]);
  });

  it('says shared only of land that someone else held in the same years', () => {
    const alone = (r: Row): boolean => YEARS.some((y) => y >= r.from && y <= r.to && holders(r.area, y).length < 2);
    expect(rowsWhere((r) => r.shared === true && (!solid(r) || alone(r)))).toEqual([]);
  });

  it('never has a holder claiming land it already holds, or claiming it twice', () => {
    const wrong = (area: string, year: number): boolean =>
      claimants(area, year).some((c) => holders(area, year).includes(c)) || repeated(claimants(area, year)).length > 0;
    expect(areas.flatMap((area) => YEARS.filter((y) => wrong(area, y)).map((y) => `${area} ${y}`))).toEqual([]);
  });

  /**
   * The one rule for how long Spain’s paper claims are drawn. The claim of 1494 lasts until Spain itself, or England, France,
   * the Netherlands or Denmark, held or claimed the area. After that Spain is drawn as a claimant only where it had held that
   * land, or the island around it, and lost it: until the year before the peace that settled the matter.
   */
  it('ends Spain’s paper claims by one rule', () => {
    const settledBy: Record<number, string[]> = {
      1648: ['aruba', 'bonaire', 'curacao'], // Münster
      1670: ['jamaica', 'accompong', 'charles_town_maroons', 'moore_town', 'trelawny_town'], // Madrid
      1697: ['saint_domingue', 'tortuga'], // Ryswick
      1783: ['bahamas', 'eleuthera'], // Versailles, after the conquest of 1782
    };
    const lastYear = new Map(Object.entries(settledBy).flatMap(([year, ids]) => ids.map((id) => [id, Number(year) - 1] as const)));
    const claims = (area: string): Row[] => rows.filter((r) => r.area === area && r.holder === 'spain' && !solid(r));
    const crowns = ['england', 'france', 'netherlands', 'denmark'];
    const arrival = (area: string): number =>
      Math.min(...rows.filter((r) => r.area === area && (crowns.includes(r.holder) || (r.holder === 'spain' && solid(r)))).map((r) => r.from));
    const wrong = (area: string): boolean => {
      const after = Math.max(0, ...claims(area).map((r) => r.to));
      return after !== (lastYear.get(area) ?? (claims(area).length ? arrival(area) - 1 : 0));
    };
    expect(areas.filter((area) => !claims(area).some((r) => r.from === 1494)).sort()).toEqual(['santo_domingo']);
    expect(areas.filter(wrong)).toEqual([]);
  });

  it('is the Kalinago island of Dominica in 1700, only claimed by France and England', () => {
    expect(holders('dominica', 1700)).toEqual(['kalinago']);
    expect(claimants('dominica', 1700)).toEqual(['england', 'france']);
  });

  it('keeps Barbados English, then British, from 1627 without a break', () => {
    expect(YEARS.filter((y) => y >= 1627 && holders('barbados', y).join() !== 'england')).toEqual([]);
    expect(holders('barbados', 1626)).not.toContain('england');
  });

  it('keeps Native and Maroon land in its holders’ hands after Europeans landed or drew lines', () => {
    expect(holders('st_kitts', 1625)).toContain('kalinago');
    expect(holders('st_kitts', 1650)).toEqual(['england', 'france']);
    expect(holders('st_kitts', 1714)).toEqual(['england']);
    expect(holders('st_vincent_windward', 1700)).toEqual(['garifuna']);
    expect(holders('st_vincent_windward', 1788)).toEqual(['garifuna']);
    expect(holders('st_vincent', 1700)).toEqual(['kalinago']);
    expect(holders('st_vincent', 1763)).toEqual(['england', 'kalinago']);
    expect(holders('st_vincent', 1787)).toEqual(['england', 'kalinago']);
    expect(holders('trinidad', 1750)).toEqual(['Native nations of Trinidad', 'spain']);
    expect(holders('martinique_capesterre', 1650)).toEqual(['kalinago']);
    expect(holders('accompong', 1788)).toContain('accompong');
    expect(holders('moore_town', 1788)).toContain('moore_town');
    expect(holders('trelawny_town', 1804)).toEqual(['england']);
  });
});

describe('Caribbean holdings where the sources are thin', () => {
  const levels = (area: string, year: number): string[] => inYear(area, year).filter(solid).map((r) => r.level);

  it('calls Kalinago land inferred for the years before the first source that shows them there', () => {
    const first: Record<string, number> = {
      dominica: 1534, grenada: 1650, marie_galante: 1648, martinique_capesterre: 1635, st_kitts: 1624, st_vincent: 1654, st_vincent_windward: 1654,
    };
    const wrong = ([area, year]: [string, number]): boolean => levels(area, year - 1).join() !== 'inferred' || !levels(area, year).includes('documented');
    expect(Object.entries(first).filter(wrong)).toEqual([]);
    expect(levels('martinique', 1634)).toEqual(['inferred']);
    expect(levels('bequia', 1676)).toEqual(['inferred']);
  });

  it('says unknown or none only where that is what the sources leave us with', () => {
    expect(holders('barbuda', 1650)).toEqual(['unknown']);
    // Someone was there in these years, and no source says who held the island: not empty, then, but unknown.
    expect(holders('tobago', 1680)).toEqual(['unknown']);
    expect(holders('st_thomas', 1670)).toEqual(['unknown']);
    expect(holders('bermuda', 1608)).toEqual(['none']);
    expect(holders('bermuda', 1610)).toEqual(['Castaways from the Sea Venture']);
  });

  it('dates the deaths at Leapers’ Hill, Grenada, as the dossier does', () => {
    const id = 'ceded_islands/evt/002';
    const { events } = read<{ events: { id: string; year: number }[] }>('research/dossiers/ceded_islands.json');
    const year = String(events.find((e) => e.id === id)?.year);
    const notes = [...transfers, ...rows].filter((x) => x.cites.includes(id)).map((x) => x.note);
    expect(notes.length).toBe(2);
    expect(notes.filter((note) => !note.includes(year))).toEqual([]);
  });

  it('points to the printed treaty of 1748, which names none of the “neutral” islands, wherever it calls them that', () => {
    const treaty = 'ceded_islands/rel/030';
    const neutral = transfers.filter((t) => t.year === 1748 && t.to === 'neutral');
    expect(neutral.map((t) => t.place).sort()).toEqual(['dominica', 'st_lucia', 'st_vincent', 'tobago']);
    expect(neutral.filter((t) => !t.cites.includes(treaty)).map((t) => t.id)).toEqual([]);
    // Only on St Lucia did anything change: France agreed to clear it. The rest is what later writers say, so it is not drawn.
    expect(neutral.filter((t) => t.drawn).map((t) => t.place)).toEqual(['st_lucia']);
    expect(rowsWhere((r) => /1748/.test(r.note) && /neutral/.test(r.note) && !r.cites.includes(treaty))).toEqual([]);
  });

  it('keeps the claims to those islands until a conquest or the peace of 1763 settled them', () => {
    for (const area of ['dominica', 'st_lucia', 'st_vincent', 'st_vincent_windward']) {
      expect([area, claimants(area, 1747).includes('england'), claimants(area, 1751)]).toEqual([area, true, ['england', 'france']]);
    }
    expect(claimants('st_vincent_windward', 1762)).toEqual(['england', 'france']);
    expect(claimants('tobago', 1751)).toEqual(['england', 'france']);
  });

  it('follows short holdings that are easy to lose', () => {
    expect(holders('anguilla', 1689)).toEqual(['none']); // taken, won back and emptied within weeks
    expect(holders('anguilla', 1697)).toEqual(['unknown']);
    expect(holders('anguilla', 1698)).toEqual(['england']);
    expect(holders('st_lucia', 1755)).toEqual(['French settlers', 'kalinago']);
    expect(holders('st_lucia', 1757)).toEqual(['france', 'kalinago']);
    expect(holders('cayenne', 1656)).toEqual(['kalina']);
    expect(holders('cayenne', 1657)).toEqual(['kalina', 'netherlands']);
    expect(holders('suriname', 1641)).toEqual(['Warao', 'france', 'kalina', 'lokono']);
    expect(holders('suriname', 1647)).toEqual(['Warao', 'kalina', 'lokono']);
  });

  it('shares Saint-Domingue between the French and those who fought them until the end of 1803', () => {
    const independence = 'Armies of the war of independence';
    expect(holders('saint_domingue', 1801)).toEqual(['Toussaint Louverture’s government']);
    expect(holders('saint_domingue', 1802)).toEqual([independence, 'Toussaint Louverture’s government', 'france']);
    expect(holders('saint_domingue', 1803)).toEqual([independence, 'france']);
    expect(holders('saint_domingue', 1804)).toEqual(['Dessalines’s government in Haiti']);
  });
});

describe('Caribbean areas', () => {
  it('has one shape for every area in the holdings, and holdings for every shape', () => {
    expect(repeated(shapes.map((s) => s.properties.area))).toEqual([]);
    expect(shapes.map((s) => s.properties.area).sort()).toEqual([...areas].sort());
    expect(shapesWhere((s) => !s.properties.name || !/^[a-z]+(_[a-z]+)*$/.test(s.properties.area))).toEqual([]);
    expect(shapesWhere((s) => s.properties.approximate === true && !s.properties.note)).toEqual([]);
  });

  it('covers the point of the place it is named for, and no point twice', () => {
    expect(areas.filter((area) => !pointOf(area))).toEqual([]);
    expect(Object.keys(EXTRA_POINTS).filter((id) => placeIds.has(id) || !areas.includes(id))).toEqual([]);
    expect(shapesWhere((s) => !geoContains(s, pointOf(s.properties.area) ?? [0, 0]))).toEqual([]);
    const points = [...places.map((p) => [p.lon, p.lat] as [number, number]), ...Object.values(EXTRA_POINTS)];
    expect(points.filter((point) => shapes.filter((s) => geoContains(s, point)).length > 1)).toEqual([]);
  });

  it('has land of a believable size, never the whole globe turned inside out', () => {
    expect(shapesWhere((s) => !(km2(s) > 5 && km2(s) < 115_000))).toEqual([]);
    const known: [km2: number, ...areas: string[]][] = [
      [430, 'barbados'], [750, 'dominica'], [109_900, 'cuba'], [9_100, 'puerto_rico'], [4_800, 'trinidad'], [53, 'bermuda'],
      [10_990, 'jamaica', 'trelawny_town', 'accompong', 'moore_town', 'charles_town_maroons'],
      [1_128, 'martinique', 'martinique_capesterre'],
      [76_400, 'saint_domingue', 'santo_domingo', 'bahoruco', 'tortuga'],
    ];
    // The 1:10m coastline smooths over the harbours of a very small island, so it may come out a little larger.
    const off = ([size, ...ids]: [number, ...string[]]): boolean => Math.abs(sizeOf(...ids) / size - 1) > (size < 100 ? 0.2 : 0.12);
    expect(known.filter(off).map(([size, ...ids]) => [size, sizeOf(...ids), ...ids])).toEqual([]);
  });

  it('is light enough to send to a browser', () => {
    expect(statSync(join(root, AREAS)).size).toBeLessThan(1_500_000);
    const finer = (n: number): boolean => Math.abs(n * 1e4 - Math.round(n * 1e4)) > 1e-6;
    expect(shapesWhere((s) => (s.geometry.coordinates.flat(4) as number[]).some(finer))).toEqual([]);
  });
});
