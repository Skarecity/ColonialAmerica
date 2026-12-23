# Map kit

The machine for a tilted relief map of the Caribbean. It has no look of its own: colour, type, marks and panels are yours.

## A small example

Make `atlas/style-frames/<your-frame>/index.html`, which loads `main.ts`. Every folder with an `index.html` becomes a page.

```ts
import areas from '../kit/areas-1788.geojson?raw';
import { createMap } from '../kit/map.ts';

const map = createMap(document.querySelector<HTMLElement>('#map')!, { // give #map a height
  label: 'The Caribbean in 1788',
  uniforms: { uSea: '#7f9aa3' },
  ground: `uniform vec3 uSea;
    vec3 ground(Ground g) {
      vec3 land = mix(vec3(.86), g.held.paint.rgb, g.held.paint.a);
      return mix(uSea, land, g.land) * g.shade;
    }`,
  flat: ({ land, shade, held: { paint } }) => [127, 154, 163].map((sea, i) => { // the same sums in plain code, 0 to 255
    const ground = 219 + (paint[i]! * 255 - 219) * paint[3];
    return (sea + (ground - sea) * land) * shade;
  }) as [number, number, number],
  onPick: (hit) => { if (hit?.type === 'place') void map.flyTo(hit.id); },
});
map.setAreas(JSON.parse(areas), (area) => ({
  color: area.holderKind === 'empire' ? '#4a7ab5' : '#2f7d6b', alpha: area.level === 'claimed' ? 0 : 1,
  soft: area.level === 'inferred' ? 0.7 : area.holderKind === 'empire' ? 0.1 : 0.4, // see the rules below
}));
map.setPlace({ id: 'barbados', name: 'Barbados', lon: -59.55, lat: 13.17, label: 'Barbados', priority: 5 });
map.setRibbon({ id: 'r', name: 'Test line', path: [[-59.6, 13.1], [-50, 20], [-20, 40]], color: '#1d3f8f', width: 10, form: 'hatched', cap: 'arrow' });
```

`demo.ts` uses every part. One map unit is 100 km: x east, y north, z up. The kit takes colours as `#rrggbb`.

## Options of `createMap(container, options)`

| Option | What it does |
|---|---|
| `label` | What a screen reader calls the map. Required. |
| `ground`, `uniforms` | Your GLSL `vec3 ground(Ground g)` and the uniforms it declares: numbers, lists of 2 to 4 numbers, or colours. |
| `flat` | The same colours for the flat map, used where WebGL is missing or fails. **Write it too**, areas included, or readers without WebGL see land with no holders. It does not see uniforms, but `setUniforms` paints it again. |
| `ribbon` | Your GLSL `vec4 ribbon(vec4 color, Ribbon r)`, to paint ribbons another way. Write it so that the three forms still differ. |
| `ring` | Two colours, one light and one dark, as `[inner, outer]`: the lines drawn round a ribbon that is picked, pointed at or reached by keyboard. |
| `height` | Your own `(metres, coast) => map units`. The default is `standardHeight` in `relief.ts`. |
| `open`, `tilt`, `padding`, `limits` | Places the first view must hold, its tilt, the screen edges your panels cover, and how far the reader may go. |
| `onHover`, `onPick`, `onMove`, `onFallback` | A hit is `{ type, id, held, claim, x, y, by }`, or null over open sea. `type` is `place`, `ribbon`, `area` or `undrawn`. From the keyboard, `x` and `y` are where the thing will lie once the map has stopped moving. |

Zoom, pan, pinch, twist, arrow keys, `+`, `-` and `0` work already, and reduced motion is respected. When the keyboard reaches a place or a route in the list, the map moves only if it is out of sight; for a route it then slides just far enough to show the port, at the same scale.

## What the map can do

- `ready` resolves at the first view, `full` when all detail is in. `kind` is `'3d'` or `'flat'`. `view` is where it is looked at from.
- `setPlace` / `removePlace`: `mark` is your own element; `label` is text or an element. Higher `priority` gets its label first. `sides`, `gap`, `within` and `labelWithin` tune it; a place shows whatever its `within` while it is picked or pointed at. `caption: true` is for a sea's name: not listed, not picked. `yields: true` lets the label of a more important place hide this mark when there is no other room, as on a phone; without it a mark always shows.
- `setRibbon({ id, ... })` adds a route or changes part of one, such as `progress` (0 to 1, to draw it on), `drift` (pixels a second), `width` with `unit: 'pixel' | 'map'`, `form`, `cap`, `opacity`, `blend`. One that is picked or pointed at is drawn over the others. `removeRibbon(id)`.
- `setAreas(data, paint)`: `paint` gives `color`, `alpha`, `soft` (0 a hard edge, 1 fades to the middle; shores never fade, nor do the lines between colonies of one crown) and `kind`, any number your GLSL tells areas apart by.
- `flyTo(id | { lon, lat } | { hold: [[lon, lat], ...] }, { width, tilt, bearing, seconds })`, where a route's id means the middle of what shows of it, or else its port; `home()`, `select(id)`, `setUniforms`, `setPadding`.
- `world(lon, lat)`, `screen(lon, lat)` with `inView` and `scale`, `lonLat(x, y)`, `find(x, y)`, and `dispose()`.

Style these: `.map-mark` and `.map-label` (with `data-active`, `data-side`), `.map-stage` for the focus ring, and `.map-list`, the buttons behind the map for keyboard and screen readers. Your rules win over the kit's. `--map-unit` on `.map-pins` is one map unit in pixels.

## What your GLSL is given

`glsl.ts` explains every field. `Ground`: `at`, `land`, `coast` (distance to the shore, true to the land's edge at any zoom), `elevation`, `depth`, `shade` (1 on the level), `slope`, `normal`, `pixel`, `screen`, and two areas, `held` and `claim`, each with `id`, `edge`, `kind`, `lit`, `paint`. Helpers: `line(d, pixels)` draws a line where `d` is 0, as in `line(g.coast, 1.5)`; `hatch(g.at, angle, gapFor(9.), pixels)`.

In a tilted view the land hides part of its own far shore, so an inked coast breaks up on north-facing shores: north Jamaica at 2 units wide, north-east Barbados at 50 degrees, faintly north Cuba in the opening view. If your style lives by its line, open at a lower `tilt` and lower `limits.tilt` too, or draw a wider line.

## Rules the kit cannot keep for you

- `solid` is counted, `hatched` is estimated (8 pixels wide or more, or it will not show), `dashed` is modelled. Name whose model it is.
- Hatched ribbons that lie on top of each other fill in and look solid. Many routes to Europe share a lane, so draw fewer, set their `path`s apart, or make them narrower there.
- `held` and `claim` are different things and must look different. Either can be missing from a hit. These have a `claim` and no `held`, **coasts and towns included**: all of Venezuela and New Granada but the Guajira and the Barima; Panama; Central America, Chiapas and Yucatán but the Mosquito Shore and the Belize district; Florida; and what lies between and behind the settled coasts and homelands of the Guianas. So Caracas, Cartagena, Panama City, Guatemala, Mérida and St Augustine stand on ground shown only as claimed. That is a gap in our drawing: Spain did hold those towns, but we have not drawn how far around them. Say which crown claimed the ground, and that this map does not show who held it.
- A hit of type `undrawn` is land this map has not drawn. Say "not drawn on this map yet". Keep "no record found" for a place somebody looked into without result, as `data-1788.json` marks them.
- No homeland has a hard edge. Give each a `soft` edge, and give the colonies a slight one too, or the colony's edge draws the homeland's.
- The kit rings a ribbon that has the focus, and outlines a mark. The list's own buttons are out of sight, so do not take these away without putting something as plain in their place.

## Who held what in 1788

`areas-1788.geojson` is made for the year 1788 by `make_areas.py`, from two files of the atlas's own record: the shapes in `curation/areas/caribbean.geojson`, joined to the rows of `curation/holdings/caribbean.json` that cover that year. They give every island but Margarita, the Maroon country of Jamaica and the Bahoruco, and the settled strips of the Guianas. The script draws what the record lacks: Margarita, the claims on the mainland, the Belize district, and the homelands of the Saramaka, Ndyuka, Wayuu, Kali'na, Lokono, Miskito and Kalinago. Shores are Natural Earth. No inner line is from a survey.

**Never pass `curation/areas/caribbean.geojson` itself to `setAreas`.** Its properties are `area`, `name`, `approximate` and `note`; it has no `place`, `holder`, `holderKind` or `level`, so every ground would be painted as held by nobody in particular, claims and homelands would be missing, and a hit would have no name. When the record changes, run `make_areas.py` again. It stops if a strip goes beyond the record or if two holders are drawn on the same ground.

Each area has `place` (an id in `curation/places.json`; St Barthélemy and the Cayman Islands have none there yet), `holder`, `level`, `note` and `holderKind` (`empire`, `nation` or `maroon`). Three things differ from the record:

- `level` here is about the outline. `documented` is a treaty line or an island held whole, `inferred` is ground held whose edge is our reading, and `claimed` is not a holding. So the Guiana strips and the Maroon country are `inferred`, though the record is sure who held them.
- Where a homeland drawn by hand meets a colony, the homeland keeps the ground: Essequibo and Berbice are smaller here than in the record.
- One spot can show one holder. Aruba was shared with the Caquetío, and only its `note` says so.

Not drawn, so `undrawn` in a hit: the United States and Louisiana, British North America and Saint-Pierre, New Spain north of Yucatán and Chiapas, Quito, Peru, Upper Peru and Brazil; and of the islands Vieques, Culebra, Mona, Navassa and small cays, among them many of Cuba's. A phone's opening view shows all of these but New Spain and most of Louisiana; a desk's shows only the islands, and in the flat map a corner of Tabasco. The Bay Islands and Providence Island have only Spain's claim.

## Running it

From `atlas/style-frames`, name your own frame: `FRAME=<your-frame> npx vite` to work, `FRAME=<your-frame> npx vite build` to fill `<your-frame>/dist/`. That way nobody wipes or breaks another's build; add `--outDir` for anywhere else. Without `FRAME`, every frame is built into `dist/`, which is emptied first. The demo takes `?flat`, `?mask` and `?still`.

`node kit/check.mjs [folder for screenshots]` tests the kit in Chromium in ten to fifteen minutes. It needs Playwright; if that is installed globally, set `NODE_PATH`. `make_relief.py` and `make_areas.py` remake the files; each says what it needs.
