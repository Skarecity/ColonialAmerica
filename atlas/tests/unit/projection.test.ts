import { geoEqualEarth } from 'd3-geo';
import { describe, expect, test } from 'vitest';
import { project, unproject } from '../../src/model/projection.ts';
import rows from '../fixtures/projection.json' with { type: 'json' };

const d3 = geoEqualEarth().rotate([60, 0]).scale(63.71).translate([0, 0]);

/** What D3 says, with north turned to up. */
function reference(lon: number, lat: number): [number, number] {
  const point = d3([lon, lat]);
  if (!point) throw new Error(`D3 has no point for ${lon}, ${lat}`);
  return [point[0], -point[1]];
}

/** Both coordinates agree to within `tolerance`. */
function expectClose(actual: [number, number] | null, wanted: [number, number], tolerance = 1e-6) {
  expect(actual).not.toBeNull();
  expect(Math.abs(actual![0] - wanted[0])).toBeLessThan(tolerance);
  expect(Math.abs(actual![1] - wanted[1])).toBeLessThan(tolerance);
}

describe('project: flat Equal Earth map centred on 60 degrees west', () => {
  test('60 W on the equator is the origin', () => {
    expect(project(-60, 0)).toEqual([0, 0]);
  });

  test('x grows eastward and y grows northward', () => {
    expect(project(-50, 0)[0]).toBeGreaterThan(0);
    expect(project(-60, 10)[1]).toBeGreaterThan(0);
  });

  test('the shared fixture has 20 different points across the atlas and the Caribbean', () => {
    expect(rows).toHaveLength(20);
    expect(new Set(rows.map((r) => `${r.lon},${r.lat}`)).size).toBe(20);
    const lons = rows.map((r) => r.lon);
    const lats = rows.map((r) => r.lat);
    expect([Math.min(...lons), Math.max(...lons)]).toEqual([-172, 25]);
    expect([Math.min(...lats), Math.max(...lats)]).toEqual([-58, 74]);
    const caribbean = rows.filter((r) => r.lon >= -86 && r.lon <= -59 && r.lat >= 9 && r.lat <= 28);
    expect(caribbean.length).toBeGreaterThanOrEqual(8);
  });

  test.each(rows)('$lon, $lat matches D3 and the fixture', ({ lon, lat, x, y }) => {
    expectClose([x, y], reference(lon, lat));
    expectClose(project(lon, lat), reference(lon, lat));
    expectClose(project(lon, lat), [x, y]);
  });

  test.each([[120.98, 14.6], [113.55, 22.2], [37.62, 55.75], [119.9, 0], [-179.9, 50], [0, 90], [0, -90]])(
    'places off the edge of the atlas also match D3: %d, %d',
    (lon, lat) => expectClose(project(lon, lat), reference(lon, lat)),
  );

  test('one square map unit is 100 km by 100 km everywhere, so no land is drawn too large', () => {
    const step = 0.01;
    const radians = Math.PI / 180;
    for (const lat of [-50, -20, 0, 13, 45, 70]) {
      for (const lon of [-165, -100, -60, 20]) {
        const [ax, ay] = project(lon - step, lat);
        const [bx, by] = project(lon + step, lat);
        const [cx, cy] = project(lon, lat - step);
        const [dx, dy] = project(lon, lat + step);
        const drawn = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
        const real = 63.71 ** 2 * (2 * step * radians) ** 2 * Math.cos(lat * radians);
        expect(Math.abs(drawn / real - 1)).toBeLessThan(1e-6);
      }
    }
  });
});

describe('unproject: from a point on the map back to the ground', () => {
  test.each(rows)('undoes project at $lon, $lat', ({ lon, lat }) => {
    expectClose(unproject(...project(lon, lat)), [lon, lat], 1e-9);
  });

  test('the origin is 60 W on the equator', () => {
    expect(unproject(0, 0)).toEqual([-60, 0]);
  });

  test('longitudes stay between 180 W and 180 E', () => {
    expectClose(unproject(...project(120.98, 14.6)), [120.98, 14.6], 1e-9);
    expectClose(unproject(...project(113.55, 22.2)), [113.55, 22.2], 1e-9);
  });

  test('the very edge of the map is still on the map', () => {
    for (let lat = -90; lat <= 90; lat += 0.5) {
      expectClose(unproject(...project(120, lat)), [120, lat], 1e-6);
    }
  });

  test('a point off the map is null, never a made-up place', () => {
    for (const [x, y] of [[0, 84], [0, -84], [173, 0], [-173, 0], [170, 60], [1e6, 1e6], [NaN, 0]] as const) {
      expect(unproject(x, y)).toBeNull();
    }
  });
});
