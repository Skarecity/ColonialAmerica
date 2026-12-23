/** A plain page that uses every part of the kit. Nothing here is a design, and its ribbons are test lines, not trade. */
import places from '../../../curation/places.json';
import areas from './areas-1788.geojson?raw';
import { type AreaData, type RibbonSpec, createMap } from './map.ts';

const HOLDERS: Record<string, string> = { spain: '#c9a227', britain: '#b5495b', france: '#3f6fb5', netherlands: '#d97b29', denmark: '#7a8f3c', sweden: '#6f6f9c' };
const options = new URLSearchParams(location.search);
const says = document.querySelector('#says')!;

const map = createMap(document.querySelector<HTMLElement>('#map')!, {
  label: 'The Caribbean in 1788',
  renderer: options.has('flat') ? 'flat' : 'auto',
  ground: options.has('mask') ? 'vec3 ground(Ground g) { return vec3(g.land); }' : /* glsl */ `
    uniform vec3 uSea, uLand;
    vec3 ground(Ground g) {
      vec3 sea = mix(uSea * 1.25, uSea * .75, smoothstep(0., 5000., g.depth));
      vec3 land = mix(uLand, g.held.paint.rgb, g.held.paint.a * .75);
      land = mix(land, g.claim.paint.rgb, g.claim.paint.a * (1. - g.held.paint.a) * hatch(g.at, .8, gapFor(9.), 1.5) * .6);
      land = mix(land, vec3(1.), g.held.lit * .35);
      vec3 color = mix(sea, land, g.land) * mix(1., g.shade, .8);
      return mix(color, vec3(.06, .1, .12), line(g.coast, 1.2) * .8);
    }`,
  flat: (g) => options.has('mask') ? [g.land * 255, g.land * 255, g.land * 255] : [0, 1, 2].map((i) => {
    const sea = [110, 150, 165][i]! * (1.2 - g.depth / 14000);
    const [held, claim, stripe] = [g.held.paint, g.claim.paint, Math.sin((g.at[0] - g.at[1]) * 40) > 0.6 ? 0.6 : 0];
    const bare = 225 + (held[i]! * 255 - 225) * held[3] * 0.75;
    const land = bare + (claim[i]! * 255 - bare) * claim[3] * (1 - held[3]) * stripe;
    return (sea + (land - sea) * g.land) * (0.2 + 0.8 * g.shade);
  }) as [number, number, number],
  uniforms: { uSea: '#6e96a5', uLand: '#e1e1dc' },
  onHover: (hit) => {
    const { held, claim } = hit ?? {};
    says.textContent = !hit ? 'Point at something, or press Tab.' : hit.type === 'undrawn' ? 'undrawn: who held this land is not on this map.'
      : `${hit.type}: ${hit.id}${held ? `, held by ${held.holder} (${held.level}). ${held.note}` : ''}${claim ? ` Claimed by ${claim.holder}. ${held ? '' : claim.note}` : ''}`;
  },
  onPick: (hit) => { map.select(hit?.id ?? null); if (hit?.type === 'place') void map.flyTo(hit.id); },
  onFallback: (reason) => console.info('flat map:', String(reason)),
});

map.setAreas(JSON.parse(areas) as AreaData, (area) => ({
  // No homeland gets a hard edge, and neither does the colony beside it, or its edge would draw one.
  color: HOLDERS[area.holder!] ?? '#2f7d6b', soft: area.level === 'inferred' ? 0.7 : area.holderKind === 'empire' ? 0.1 : 0.4, alpha: area.level === 'claimed' ? 0.8 : 1,
}));

const SHOWN = ['havana', 'le_cap', 'barbados', 'jamaica', 'kalinago', 'garifuna', 'cuba', 'santo_domingo', 'puerto_rico', 'martinique', 'guadeloupe', 'trinidad', 'caracas', 'cartagena', 'curacao',
  'st_kitts', 'antigua', 'grenada', 'tobago', 'st_eustatius', 'st_croix', 'st_lucia', 'dominica', 'accompong', 'moore_town', 'bahoruco', 'demerara', 'port_au_prince', 'kingston', 'nassau', 'miskito', 'wayuu', 'saramaka', 'ndyuka', 'merida', 'panama_city'];
SHOWN.forEach((id, i) => {
  const place = places.find((p) => p.id === id)!;
  map.setPlace({ id, name: place.name, lon: place.lon, lat: place.lat, label: place.name, priority: SHOWN.length - i, yields: i > 10, mark: Object.assign(document.createElement('div'), { className: 'dot' }) });
});
map.setPlace({ id: 'sea', name: 'Caribbean Sea', lon: -75.2, lat: 15, label: 'Caribbean Sea', caption: true });

const lines: RibbonSpec[] = [
  { id: 'a', name: 'Test line, solid', path: [[-72.2, 19.95], [-72.6, 21.5], [-70, 24.5], [-60, 29]], color: '#1d3f8f', width: 0.35, unit: 'map', cap: 'arrow' },
  { id: 'b', name: 'Test line, hatched', path: [[-76.8, 17.7], [-75, 17.2], [-74.2, 18.8], [-73.7, 21], [-68, 27]], color: '#8a1f38', width: 12, form: 'hatched', cap: 'arrow' },
  { id: 'c', name: 'Test line, dashed', path: [[-59.8, 13.3], [-61.8, 13.8], [-66, 15], [-72, 15.6], [-76.6, 17.6]], color: '#222222', width: 3, form: 'dashed', cap: 'arrow' },
  { id: 'd', name: 'Test line, moving', path: [[-82.3, 23.4], [-79.8, 25], [-79.6, 28.5], [-72, 33]], color: '#7a4a00', width: 5, drift: options.has('still') ? 0 : 24, cap: 'round' },
];
for (const line of lines) map.setRibbon(line);
// For check.mjs.
Object.assign(window, { map, createMap });
