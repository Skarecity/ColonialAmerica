# App contract (stage 1)

Types are the contract. If prose and types differ, the types win. Ask the orchestrator before changing a shared file.

## Shared files (orchestrator owns; read, do not edit)
| File | Holds |
|---|---|
| atlas/src/ui/state.ts | `useAtlas()` in React, `atlas.get/subscribe/setYear/open/close/toggle/setGood/start` elsewhere; hash `#map-1788`, `#barbados-1788`; layers people, trade, land, events |
| atlas/src/map/marks.ts | What each layer gives the map: `PeopleMark`, `LandMark`, `RouteMark`, `CrossingMark`, `EventMark`, `Scene` |
| atlas/src/pages/types.ts | `Line`, `Story`, `StoryFile`, `SectionProps` |
| atlas/src/pages/cite.tsx | `<Cited items about>` and `SourceContext`: the only way a page opens a source |
| atlas/src/model/data.ts, atlas/src/data/load.ts | Compiled data and its loader. **Another job is still finishing these and public/data: never edit them** |

## Data
All real: `atlas/public/data` is compiled. No stand-in data. The first load is `loadAtlas()`; a page is `loadPlace(id)`; stories are `public/data/story/<id>.json`.

## Layer views (pure, no DOM; `atlas/src/map/layers/`)
```ts
people.view(data: AtlasData, year: number): PeopleMark[]          // people.ts
land.view(data: AtlasData, year: number): LandMark[]              // land.ts
trade.view(data: AtlasData, year: number, good: string | null): RouteMark[]   // trade.ts
crossings.view(data: AtlasData, year: number): CrossingMark[]     // crossings.ts
events.view(data: AtlasData, year: number): EventMark[]           // events.ts
```
Each file exports a function `view`. Import as `import * as people from './layers/people.ts'`.
Use each row's `drawn` years and `rules.ts`; never work out again which of two records to show.

## Map
`atlas/src/map/TableMap.ts` keeps the kit and the Table's marks, as plain DOM, not React:
```ts
mountMap(host: HTMLElement, data: AtlasData, on: { open(id: string): void; }): {
  setScene(scene: Scene, layers: ReadonlySet<Layer>): void;
  select(id: string | null): void;  flyTo(id: string): void;  setPadding(p: Padding): void;
  readonly kind: '3d' | 'flat';  dispose(): void }
```
`atlas/src/map/lanes.ts`: `lane(from: string, to: string, places): LonLat[]`, a sea way between two places that crosses no land, in the order of travel. Same pair, same lane.

## React shell
`src/App.tsx` loads the data, calls `atlas.start`, builds the scene from the five views whenever year or good changes, and lays out: title, layer key, `<TimeSlider coverage={data.coverage} data={data} />`, `<Search places />`, map, and the panel: `<PlacePage id year />`. Table's class names and `table.css` stay.

## Place page
`src/pages/PlacePage.tsx` loads the file and story, provides `SourceContext`, and shows sections in this order: head and lede, People, Work (economy), Day, Relations, Trade, MotherCountry, Voices, Timeline, Unknown (gaps), Disputes, Sources. Every section is `(props: SectionProps) => JSX.Element | null` in `src/pages/sections/<Name>.tsx` with its own `<Name>.css`, and stands alone when `story` is null. `src/pages/SourceDrawer.tsx`: `({ items, file, story, onClose })`.
Each chart has a table twin with the same rows. Counted solid, estimated hatched, modelled dashed, naming the model.

## Who owns what
| Job | Files |
|---|---|
| A. map (M1) | src/App.tsx, src/main.tsx, index.html, src/map/** except layers/ and lanes.ts, src/ui/LayerKey.tsx, src/styles/**, tests/e2e/map.spec.ts, playwright.config.ts, the scripts in package.json |
| B. layers and slider | src/map/layers/{people,land,events}.ts, src/ui/{TimeSlider,Search}.tsx + css, tests/unit/{layers-people,layers-land,layers-events,slider,search}.test.* |
| C. trade | src/map/layers/{trade,crossings}.ts, src/map/lanes.ts, tests/unit/{layers-trade,lanes}.test.ts, tests/data/routes.test.ts |
| D. page parts | src/pages/** except types.ts and cite.tsx, tests/unit/page*.test.tsx |
| E. sugar works | curation/scenes/**, blender/scenes/**, public/scenes/**, src/pages/SceneView.tsx, src/pages/scene/**, tests/unit/scene.test.* |
| F. stories | curation/pages/**, pipeline/stories.ts, public/data/story/**, tests/data/pages.test.ts |

## Colour and type
`atlas/src/styles/tokens.css` (orchestrator) names every colour, as the Table frame does: `--wood --board --cut --lit --ink --soft --conch` (enslaved people) `--straw` (free people of colour) `--blue` (white people) `--sea` (Native people) `--bone` (not divided) `--own --face`. Use only these. Native people are diamonds, others squares, so colour is never the only sign. Text never under 13 px; contrast at least 4.5:1. Panels are flat boards with 1 px rules, no rounded cards, no shadows.

## Rulings
- The first map shows places that are `built` or `partial` and lie in the Caribbean and the Guianas. The rest are found in Search as "not built yet".
- `counted_with` on the map comes from `partOf`: a place with no figure of its own whose group has one that year.
- Land drawn on the mainland by hand (`style-frames/kit/areas-1788.geojson`) stays for 1776 to 1800 only; in other years the mainland is "not drawn on this map yet".
- `PeopleMark.parts` never holds the same people twice (this goes before what data.ts allows): where one record covers another's people, keep the one nearer the chosen year, and on a tie the divided groups. A record of only part of a place says so in `label` and is never `total`.
- The map draws `total` instead of the parts when the total is of the year itself and every part is from another year.
- Yearly British sugar 1699 to 1775 is compiled from the dossier's run and is the one British sugar line on the map in those years.
- Ruling: of two overlapping records of people the nearer stays, except where it holds only a few of the other's people; then the wider one stays (Barbados's 260 Jewish residents never replace about 20,000 Europeans).
- Ruling: deaths on the crossing are not given for a destination whose people came from one African region only in that period; the text says the table is too unsure there.
