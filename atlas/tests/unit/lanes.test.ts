// Checks every way that the map can need: each pair of places in flows.json, there and back, and each crossing from Africa.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { describe, expect, test } from 'vitest';
import type { FlowsFile, PlaceRow } from '../../src/model/data.ts';
import { project } from '../../src/model/projection.ts';
import type { LonLat } from '../../src/map/kit/view.ts';
import { lay } from '../../src/map/kit/ribbon.ts';
import { lane } from '../../src/map/lanes.ts';
import { loadData, wholePath } from '../../style-frames/kit/data.ts';
import { linesOf } from '../../style-frames/table/lines.ts';

type Point = [x: number, y: number];
const folder = join(import.meta.dirname, '../../public/data');
const read = <T>(path: string): T => JSON.parse(readFileSync(join(folder, path), 'utf8')) as T;
const places = read<PlaceRow[]>('places.json');
const { flows, crossings } = read<FlowsFile>('flows.json');
const { features } = read<FeatureCollection<Polygon | MultiPolygon, { area: string }>>('areas/caribbean.geojson');

const unique = (pairs: [string, string][]) => [...new Map(pairs.map((pair) => [pair.join(' to '), pair])).values()];
const REGIONS = ['senegambia', 'sierra_leone', 'windward_coast', 'gold_coast', 'bight_of_benin', 'bight_of_biafra', 'west_central_africa', 'southeast_africa'];
/** Pairs that the map asks for under other names than flows.json has: it knows better where some records belong, and lets an island stand
 *  for a group that the source does not divide. */
const RENAMED: [string, string][] = [
  ['st_eustatius', 'st_kitts'], ['bahamas', 'santo_domingo'], ['bahamas', 'england'], ['england', 'bahamas'], ['england', 'antigua'], ['st_eustatius', 'antigua'], ['antigua', 'united_states'],
  ['antigua', 'british_north_america'], ['puerto_rico', 'spain'], ['puerto_rico', 'st_croix'], ['central_mexico', 'puerto_rico'], ['suriname', 'england'],
];
const goods = unique([...flows.map(({ from, to }): [string, string] => [from, to]), ...RENAMED]);
const destinations = [...new Set(crossings.periods.flatMap((period) => period.destinations.map(({ id }) => id)))];
const people = unique([
  ...crossings.periods.flatMap(({ routes }) => routes.map(({ from, to }): [string, string] => [from, to])),
  ...destinations.map((id): [string, string] => ['africa', id]),
  // The map may ask by the place as well as by the landing place that the table names.
  ...crossings.periods.flatMap((period) => period.destinations.filter((d) => d.places.length === 1).map((d): [string, string] => ['africa', d.places[0]!])),
]);
/** Over land, or landed again somewhere in Africa. */
const NOT_AT_SEA = new Set(['panama_cartagena to maroons', 'suriname to maroons', 'santo_domingo to saint_domingue', 'africa to africa', 'africa to african_origins']);
const atSea = goods.filter((pair) => !NOT_AT_SEA.has(pair.join(' to ')));

const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const point = ([lon, lat]: LonLat): Point => project(lon, lat);
/** The curve that the map draws through a way, in steps of 6 km or less, in map units of 100 km. */
const curves = new Map<string, Point[]>();
function curve(from: string, to: string): Point[] {
  const known = curves.get(`${from} ${to}`) ?? lay(lane(from, to, places)).points;
  curves.set(`${from} ${to}`, known);
  return known;
}

/** The harbour in places.json where a place's ways begin and end, where that is not close to the place's own mark. */
const HARBOUR: Record<string, string> = {
  bahamas: 'nassau', cuba: 'havana', saint_domingue: 'le_cap', santo_domingo: 'santo_domingo_city', puerto_rico_trinidad: 'san_juan', danish_west_indies: 'christiansted', dutch_antilles: 'curacao', dutch_caribbean: 'curacao',
  spanish_america: 'cartagena', other_spanish_americas: 'cartagena', spanish_circum_caribbean: 'cartagena', central_america: 'roatan', central_mexico: 'veracruz', guianas: 'demerara', dutch_guianas: 'paramaribo',
  british_guiana: 'demerara', french_guiana: 'cayenne', british_north_america: 'philadelphia', united_states: 'philadelphia', u_s_a_unspecified: 'philadelphia', northern_u_s: 'new_york_city', new_york: 'new_york_city',
  rhode_island: 'newport', acadia_nova_scotia: 'halifax', newfoundland: 'st_johns_newfoundland', carolinas_georgia: 'charles_town', gulf_states: 'new_orleans', louisiana_illinois: 'new_orleans', florida: 'pensacola', chesapeake: 'jamestown',
  brazil: 'salvador', brazil_unspecified: 'salvador', bahia: 'salvador', pernambuco: 'recife', south_east_brazil: 'rio_de_janeiro', rio_sao_paulo_south: 'rio_de_janeiro', amazonia: 'sao_luis', maranhao_para: 'sao_luis',
  rio_de_la_plata: 'buenos_aires', trinidad_tobago: 'tobago', montserrat_nevis: 'montserrat', other_british_caribbean: 'british_west_indies', french_caribbean_unspecified: 'french_caribbean',
};
/** Pairs whose records name other places. */
const NAMED: Record<string, [string, string]> = {
  'danish_west_indies to puerto_rico_trinidad': ['christiansted', 'puerto_rico'], 'puerto_rico_trinidad to st_croix': ['puerto_rico', 'christiansted'],
  'puerto_rico_trinidad to foreign_caribbean': ['puerto_rico', 'foreign_caribbean'], 'foreign_caribbean to puerto_rico_trinidad': ['foreign_caribbean', 'puerto_rico'],
  'dutch_antilles to leeward_islands': ['st_eustatius', 'st_kitts'], 'ceded_islands to central_america': ['baliceaux', 'roatan'],
  'bermuda_bahamas to santo_domingo': ['lucayan', 'taino'], 'bahamas to santo_domingo': ['lucayan', 'taino'],
  'leeward_islands to martinique_guadeloupe': ['st_kitts', 'martinique'], 'jamaica to saint_domingue': ['jamaica', 'port_au_prince'], 'new_york to bermuda_bahamas': ['new_york_city', 'abaco'],
};
/** Beyond the map, by the place in places.json where the ways point. */
const BEYOND: Record<string, string> = {
  england: 'england', france: 'france', spain: 'spain', portugal: 'portugal', netherlands: 'netherlands', amsterdam: 'amsterdam', denmark: 'denmark', northern_europe: 'northern_europe', europe: 'portugal',
  atlantic_islands: 'atlantic_islands', west_africa: 'sierra_leone', africa: 'sierra_leone', ...Object.fromEntries(REGIONS.map((id) => [id, id])),
};
/** Great Abaco is not in places.json. */
const ABACO = { lon: -77.1, lat: 26.4 };
const mark = (id: string): Point => { const at = id === 'abaco' ? ABACO : places.find((p) => p.id === id); if (!at) throw new Error(`no ${id} in places.json`); return project(at.lon, at.lat); };

/** What is wrong with one end of a way, or nothing. `next` is a point some way in from the end. */
function wrongEnd(id: string, other: string, end: Point, next: Point): string | null {
  const far = BEYOND[id];
  if (!far) {
    const away = apart(end, mark(HARBOUR[id] ?? id)) * 100;
    return away < 160 ? null : `${id}: ${Math.round(away)} km from its harbour`;
  }
  // Both beyond the map: the way lies there too, and ends at its own coast.
  if (BEYOND[other]) return apart(end, mark(far)) < 13 ? null : `${id}: ends nowhere near it`;
  if (end[0] < 31.4 || end[0] > 33.4) return `${id}: ends short of the map's edge, or beyond it`;
  const [here, there] = [Math.atan2(end[1] - next[1], end[0] - next[0]), Math.atan2(mark(far)[1] - end[1], mark(far)[0] - end[0])];
  const turn = Math.abs(((here - there) * 180 / Math.PI + 540) % 360 - 180);
  return turn < 50 ? null : `${id}: leaves the map ${Math.round(turn)} degrees off`;
}

/** Islands and coasts, as rings of map points with the box round each. */
const land = features.flatMap(({ properties, geometry }) => (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map((rings) => {
  const ring = rings[0]!.map(([lon, lat]) => project(lon!, lat!));
  const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)];
  return { area: properties.area, ring, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const };
}));
/** The same rings by the squares of 100 km that they touch, so that a point far out at sea costs nothing. */
const squares = new Map<string, typeof land>();
for (const piece of land) for (let i = Math.floor(piece.box[0]); i <= piece.box[2]; i += 1) for (let j = Math.floor(piece.box[1]); j <= piece.box[3]; j += 1) squares.set(`${i} ${j}`, [...(squares.get(`${i} ${j}`) ?? []), piece]);
function landAt([x, y]: Point): string | null {
  for (const { area, ring, box } of squares.get(`${Math.floor(x)} ${Math.floor(y)}`) ?? []) {
    if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
    let inside = false;
    ring.forEach(([ax, ay], i) => { const [bx, by] = ring.at(i - 1)!; if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside; });
    if (inside) return area;
  }
  return null;
}
/** Points along a curve at most 1 km from one to the next, so that no cay is stepped over. */
const fine = (line: Point[]) => line.slice(1).flatMap((b, i) => {
  const a = line[i]!;
  const parts = Math.max(1, Math.ceil(apart(a, b) / 0.01));
  return Array.from({ length: parts }, (_, k): Point => [a[0] + (b[0] - a[0]) * k / parts, a[1] + (b[1] - a[1]) * k / parts]);
});
/** The nearest stretch of a curve: how far off, on which side of it the point lies, left being more than 0, and which way it runs there. */
function beside(p: Point, line: Point[]): { far: number; side: number; way: Point } {
  let best = { far: Infinity, side: 0, way: [0, 0] as Point };
  for (let i = 1; i < line.length; i += 1) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const far = apart(p, [a[0] + dx * t, a[1] + dy * t]);
    const long = Math.hypot(dx, dy) || 1;
    if (far < best.far) best = { far, side: Math.sign(dx * (p[1] - a[1]) - dy * (p[0] - a[0])), way: [dx / long, dy / long] };
  }
  return best;
}

const all = [...goods, ...people];

describe('ways between places', () => {
  test('there is one for every pair in the data, of 2 to 59 points', () => {
    expect(goods.length).toBeGreaterThan(80);
    expect(people.length).toBeGreaterThan(250);
    const wrong = all.filter(([from, to]) => { const { length } = lane(from, to, places); return length < 2 || length > 59; });
    expect(wrong).toEqual([]);
  });

  test('each begins and ends at the right places, in the order of travel', () => {
    const wrong = [...atSea, ...people.filter((pair) => !NOT_AT_SEA.has(pair.join(' to ')))].flatMap(([from, to]) => {
      const line = curve(from, to);
      const [a, b] = NAMED[`${from} to ${to}`] ?? [from, to];
      const some = Math.min(line.length - 1, 30);
      return [wrongEnd(a, b, line[0]!, line[some]!), wrongEnd(b, a, line.at(-1)!, line.at(-1 - some)!)].filter(Boolean).map((why) => `${from} to ${to}: ${why}`);
    });
    expect(wrong).toEqual([]);
  });

  test('none crosses land, but within 40 km of its own ends', () => {
    const wrong = all.flatMap(([from, to]) => {
      const line = curve(from, to);
      const hit = fine(line).filter((p) => apart(p, line[0]!) > 0.4 && apart(p, line.at(-1)!) > 0.4).map(landAt).find(Boolean);
      return hit ? [`${from} to ${to}: ${hit}`] : [];
    });
    expect(wrong).toEqual([]);
  });

  test('near its own ends, too, a way goes round the land and never over a whole island', () => {
    const wrong = all.filter((pair) => !NOT_AT_SEA.has(pair.join(' to '))).flatMap(([from, to]) => {
      const line = curve(from, to);
      const [start, end] = [line[0]!, line.at(-1)!];
      let [dry, over, afloat] = [0, 0, false];
      const across: number[] = [];
      line.slice(1).forEach((b, i) => {
        if (Math.min(apart(b, start), apart(b, end)) > 0.5) { afloat = true; return; }
        const parts = fine([line[i]!, b]);
        for (const p of parts) {
          const step = apart(line[i]!, b) / parts.length * 100;
          if (landAt(p)) { dry += step; if (afloat) over += step; } else { if (over) across.push(over); over = 0; afloat = true; }
        }
      });
      // A harbour may lie a little inside the drawn coast. Land with water on both sides of it is an island crossed.
      return dry > 4 || across.some((km) => km > 1) ? [`${from} to ${to}: ${dry.toFixed(1)} km on land, ${across.map((km) => km.toFixed(1)).join(' and ') || 0} of it from water to water`] : [];
    });
    expect(wrong).toEqual([]);
  });

  test('captives are not drawn along the goods of the same waters', () => {
    // The strokes that stand for people reach about this far back from the end of their way, in km. Goods may cross them, and hide a stroke
    // or two. Goods that run along them, less than 15 km off, would hide them all: the shared water before a port is as much as may be.
    const goodsOfJamaica = goods.filter((pair) => pair.includes('jamaica') && !pair.includes('saint_domingue'));
    const STROKES: { people: [string, string]; back: number; most: number; goods: [string, string][] }[] = [
      { people: ['jamaica', 'saint_domingue'], back: 500, most: 120, goods: goodsOfJamaica },
      { people: ['africa', 'guadeloupe'], back: 150, most: 25, goods: [['guadeloupe', 'france'], ['guadeloupe', 'england']] },
      { people: ['africa', 'dominica'], back: 200, most: 25, goods: [['martinique', 'france'], ['guadeloupe', 'france']] },
    ];
    const wrong = STROKES.flatMap(({ people, back, most, goods }) => {
      const line = curve(...people);
      const end = line.at(-1)!;
      expect(goods.length).toBeGreaterThan(1);
      return goods.flatMap((pair) => {
        const other = curve(...pair);
        const along = line.slice(1).reduce((sum, b, i) => {
          const a = line[i]!;
          const { far, way } = beside(b, other);
          const step = apart(a, b);
          const turn = Math.abs((b[0] - a[0]) * way[1] - (b[1] - a[1]) * way[0]) / step;
          return apart(b, end) * 100 < back && far < 0.15 && turn < 0.5 ? sum + step * 100 : sum;
        }, 0);
        return along > most ? [`${people.join(' to ')}, ${Math.round(along)} km along ${pair.join(' to ')}`] : [];
      });
    });
    expect(wrong).toEqual([]);
  });

  test('the same pair always gives the same way, and nobody can spoil it for the next', () => {
    const copy = structuredClone(places);
    for (const [from, to] of [...atSea.slice(0, 20), ...people.slice(0, 20)]) {
      const first = lane(from, to, places);
      const wanted = structuredClone(first);
      first[0]![0] = 0;
      first.pop();
      expect(lane(from, to, places)).toEqual(wanted);
      expect(lane(from, to, copy)).toEqual(wanted);
    }
  });

  test('ways there and back keep each to its own side', () => {
    const wrong = atSea.flatMap(([from, to]) => {
      const [out, back] = [curve(from, to), curve(to, from)];
      const [start, end] = [out[0]!, out.at(-1)!];
      const open = back.filter((p, i) => i % 3 === 0 && apart(p, start) > 1 && apart(p, end) > 1).map((p) => beside(p, out));
      if (open.length < 10) return [];
      // Keeping right, the way back always lies to the left of the way out. In the narrowest passages they touch,
      // and may weave by less than 3 km.
      const crossed = open.filter(({ far, side }) => side < 0 && far > 0.03).length;
      const mean = open.reduce((sum, { far }) => sum + far, 0) / open.length * 100;
      return crossed || mean < (out.length > 250 && !(BEYOND[from] && BEYOND[to]) ? 6 : 1) ? [`${from} to ${to}: ${crossed} points over, ${mean.toFixed(1)} km apart`] : [];
    });
    expect(wrong).toEqual([]);
  });

  test('ways with a common end share a lane without lying on one another', () => {
    const byHand = new Set(['grenada', 'st_vincent', 'antigua', 'st_kitts', 'barbados', 'dominica', 'st_croix', 'danish_west_indies']);
    // One record under two names, of which the map draws one: these may lie on one another.
    const oneRecord = new Set(['central_mexico to puerto_rico_trinidad and central_mexico to puerto_rico', 'bermuda_bahamas to santo_domingo and bahamas to santo_domingo']);
    const wrong: string[] = [];
    atSea.forEach(([from, to], i) => atSea.slice(i + 1).forEach(([from2, to2]) => {
      if (from !== from2 && to !== to2) return;
      // The hand-made ways of 1788 join far out in the ocean, and stay as they are.
      if (byHand.has(from) && byHand.has(from2)) return;
      const [a, b] = [curve(from, to), curve(from2, to2)];
      const ends = [a[0]!, a.at(-1)!, b[0]!, b.at(-1)!];
      const open = a.filter((p, i) => i % 6 === 0 && ends.every((end) => apart(p, end) > 1.5));
      // A point outside the box round the other way does not lie on it, and need not be measured.
      const [xs, ys] = [b.map(([x]) => x), b.map(([, y]) => y)], [x0, x1, y0, y1] = [Math.min(...xs) - 0.03, Math.max(...xs) + 0.03, Math.min(...ys) - 0.03, Math.max(...ys) + 0.03];
      const same = open.filter((p) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && beside(p, b).far < 0.03).length;
      if (same > open.length / 2) wrong.push(`${from} to ${to} and ${from2} to ${to2}`);
    }));
    expect(wrong.filter((names) => !oneRecord.has(names))).toEqual([]);
  });

  test('ways from the parts of Africa lie in their order from north to south, and none crosses another', () => {
    for (const to of destinations.filter((id) => !BEYOND[id])) {
      const lines = REGIONS.map((from) => curve(from, to));
      for (const x of [31, 27, 23, 19]) {
        const heights = lines.map((line) => line.filter((p) => Math.abs(p[0] - x) < 0.5).map(([, y]) => y)).filter((ys) => ys.length).map((ys) => ys.reduce((a, b) => a + b) / ys.length);
        expect(heights, `${to} at ${x}`).toEqual(heights.toSorted((a, b) => b - a));
      }
    }
  });

  test('the ways drawn by hand for 1788 are as they were', () => {
    const SAME: Record<string, [string, string]> = {
      'saint_domingue-france': ['saint_domingue', 'france'], 'jamaica-britain-windward': ['jamaica', 'england'], 'grenada-britain': ['grenada', 'england'], 'barbados-britain': ['barbados', 'england'],
      'tortola-britain': ['tortola', 'england'], 'antigua-britain': ['antigua', 'england'], 'st_kitts-britain': ['st_kitts', 'england'], 'st_vincent-atlantic': ['st_vincent', 'england'],
      'dominica-atlantic': ['dominica', 'england'], 'tobago-atlantic': ['tobago', 'france'], 'cuba-spain': ['cuba', 'spain'], 'st_croix-denmark': ['st_croix', 'denmark'], 'suriname-netherlands': ['suriname', 'netherlands'],
      'essequibo_demerara-netherlands': ['demerara', 'netherlands'], 'montserrat_nevis-britain': ['montserrat_nevis', 'england'], 'africa-curacao': ['africa', 'dutch_antilles'],
    };
    // Two ways out of Jamaica were drawn. One pair has one way here: the one through the Windward Passage.
    const drawn = linesOf(loadData(), false, false).map(({ id, path }) => ({ id: id.replace(/^(sugar|people)-/, ''), path })).filter(({ id }) => id !== 'jamaica-britain-florida' && id !== 'cuba-spain');
    // The Table moved Cuba's way aside for the other way out of Jamaica, and so over Bimini. Here it stands where it was first drawn.
    drawn.push({ id: 'cuba-spain', path: wholePath(loadData().crossings.find(({ id }) => id === 'cuba-spain')!) });
    expect(drawn.length).toBeGreaterThan(30);
    for (const { id, path } of drawn) {
      const [from, to] = SAME[id] ?? id.split('-') as [string, string];
      const mine = curve(from, to);
      const worst = lay(path).points.reduce((most, p) => Math.max(most, beside(p, mine).far), 0) * 100;
      expect(worst, id).toBeLessThan(2);
    }
  });

  test('an offset moves a way to its right', () => {
    for (const [from, to] of [['barbados', 'england'], ['guadeloupe', 'france']] as const) {
      const moved = lay(lane(from, to, places, 30)).points;
      const middle = beside(moved[Math.floor(moved.length / 2)]!, curve(from, to));
      expect(middle.side).toBe(-1);
      expect(middle.far).toBeGreaterThan(0.2);
    }
  });

  test('a place without a port of its own uses the nearest, and an unknown one is refused', () => {
    expect(lane('bridgetown', 'liverpool', places)[0]).toEqual(lane('barbados', 'england', places)[0]);
    expect(() => lane('atlantis', 'england', places)).toThrow('no such place: atlantis');
  });
});
