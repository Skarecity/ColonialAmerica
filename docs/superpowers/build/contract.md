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

## Release 1 (map, years, land, trade, pages together): must be right
For the reviewer and the mender of the map job. Seen in the running app at 503af6d; check each, and mend what still stands. The mender of the map may also change PlacePage.css and TimeSlider.css for points 3 and 6.
1. Settled: the flat map shows names, blocks and sugar. One question only, asked on a quiet machine: how long after the map appears do names and blocks appear? If over about a second, they come in with the map.
2. Land: ground with no holder drawn for the year (the mainland outside 1776 to 1800) needs a line in the key, such as "Plain: mainland, not drawn for this year". At 1700 Dominica's own name is missing: only "Kalinago" stands there. Where a nation holds an island, the island's name shows, with the nation as its holder.
3. A widened page covers half the year slider and cuts words in the bottom board. On wide screens the widened page ends above the board, and the board keeps its full width, so that the year can be changed with a wide page open.
4. With a page open at normal width, no word of the key and no part of the goods menu is cut by "Rest of the key".
5. The phone's opening view frames the islands from Cuba to Trinidad; South America fills no more than a strip.
6. On a phone the slider's sentence never runs under a button (seen at 1700).
7. people: draw every part whose basis is `people`, `other` and `african_all` included (the view has already removed overlaps); draw `total` when it is of the year itself and all parts are from other years. A total of part of a place is never called "Everyone", on the card's heading either (Dominica 1750: 3,032 are only French settlers and the people they enslaved).
8. Goods: the label from trade.ts already ends with the caution, so the page prints it once. The heading and the name in the list come from the label's own start, never from the group's name (Dominica's group without St Lucia).
9. A source button in the panel of people brought from Africa opens its source: 'slavevoyages/estimates' is flows.json `crossings.source`; a flow's own id is found in loadPlace(flow.from).
13. TableMap.ts, the name tags of land: Eleuthera, New Providence, the Caicos and Turks Islands after 1520 say "nobody lived here" and do not name the Lucayan people who were taken from there. Use the label of the land layer, which does.
14. `titleOf(mark)` in layers/trade.ts gives the heading of a goods line.
15. FIRST for the map's mender. At 63af73a the opening view of 1788 at 1440x900 shows no block and no name for Saint-Domingue, the largest slave colony of the Caribbean, only a cross. At a21cae5 it was there. The cause is the rule for `great` blocks in `src/map/table/pins.ts` (line 285, cost 700); the weaker trial (260 and 30) does not bring it back. Going back to the rule of a21cae5 is the plain mend. Whatever the rule, a great block is never left out of the opening view to keep it off a neighbour's shore: other names give way to it. Check by script which places with more than 50,000 people have no block in the opening view, every fifth year from 1700 to 1804, at both sizes, in 3D and flat.
Speed, measured at 63af73a: the test that drags the slider through every year on the flat map with all four layers passes in 51 of its 90 seconds when no other browser runs, and fails when others do. So run it with nothing beside it, and never raise the limit. Still open, minor: on the flat map with all four layers 6 of the 40 steps from 1760 to 1800 take 0.16 to 1.1 seconds (median 98 ms; from 1700 to 1740 3 of 40, median 44 ms). The map's mender traces what those steps do, and mends it if the cause is plain.
The map's reviewer and mender run their browser commands with ATLAS_MAP=1 before the slot script: one slot is kept for them. The review for release 1 is short: the points of this list, the numbers on the map against public/data, and the e2e tests. Everything else goes on a list for the last audit, marked minor.
Menders of page sections finish on unit tests and tsc; one picture run of the built app is taken for all of them together.
10. AboutPage fileOf(): for an item that is a captives or native_captives row of flows.json, load the place file of that row's own `from`, not the mark's: ceded_islands/flw/005 and taino_kalinago/flw/001 to 003 still open "we could not find the source".
11. A mark with who 'native_captives' is headed "Native people taken captive", never "People sold on": they were seized in their own islands (1495, 1511). The same in the list of lines.
12. The scene of the sugar works: at the opening distance the people read as people at work, and a first .glb is exported early so that the viewer is tested on the real model. SceneView stands at the head of the Barbados page.

### Ruling for the yearly sugar job, 16:17
The job may change the examples in `atlas/tests/unit/layers-trade.test.ts` and nothing else in it: same checks and same expected behaviour, on flows that are still drawn, or on a copy of the Barbados record written out in the test. No check is removed or loosened. A check that only made sense for a line no longer drawn becomes one that says so: the record stays in Barbados' place file and is absent from the map in those years. The report lists every example changed. It may then rebuild `atlas/public/data` (data, then stories). The three tests of `crossings.test.tsx` that fail while MENDED is empty must pass after that; if one does not, mend the record in `curation/facts`, not the test.
The same answer holds for two more files: `layers-people.test.ts` line 189 (Berbice 1762 now shows the count of its own year, the 244 Native people apart) and `page-people.test.tsx` line 101 (the joined lines of the Barbados page that join counts of people, counted from the file's own facts and not through `peopleOf`; add that every other joined line joins figures of goods). Only those expected values change.

### Rulings for the mender of the yearly sugar job, 16:42 (answers to your two questions: yes, and yes)
- YES: change words about captive people in `curation/facts/flow_slave_trade.json` and `santo_domingo.json` (`why`, `scope`, `text` only) as the reviewer writes, and wherever else your own search of `curation/facts` finds goods words about people. Quotations from a source stay as they are.
- YES: go over to the brief's narrower rule in `givesWay()`, so that the count of the whole British West Indies of 1787 is drawn in 1787.
- The line on the map is mended already, by the orchestrator, in `src/map/table/ways.ts`, `lines.ts`, `TableMap.ts` and `tests/unit/ways.test.ts`: do not touch these four. It sets out from the open sea, carries a sign, and a test lists every shipment that has no line.
- Point 10 of 'Release 1' (AboutPage and the file of a flow) stays with the map's mender.
### For the map's mender
- The four files above belong to you again from here on; keep the line, its sign and the test. Point 15 (Saint-Domingue at 1788) is still first.

### Third answer for the mender of the yearly sugar job, 16:51: YES
- You may change words about captive people, and the one overlap name of `flow_sugar/flw/017` (to `molasses_rum-british_west_indies-united_states-rum`), in `curation/facts/{flow_slave_trade,santo_domingo,flow_sugar,danish_west_indies}.json` and `curation/overlaps.json`. In `danish_west_indies/obs/048` too, for the price of people. Quotations stay as they are; no number, place or kind changes.
- With that, the brief's narrower rule for 1787 goes in.
- These are held for release 1, with the Scotland caution on the label (1699 to 1754: England alone, without Scotland; 1755 to 1775: Scotland counted too).

### For the map's mender, 16:58
- The lines of all the British and all the French islands carry their islands' name in the line itself (`tbl-lineyear`, `over` in `pins.ts`), at every size. Whatever you change in `pins.ts` or `TableMap.ts`: look at 1730 and 1770 at both sizes, and 'British West Indies' must stand on the broad line, with 'French Caribbean 1740' beside it in 1730 and never alone.

### For the map's mender: what is done since 63af73a, and rulings (17:02). This goes before the reviewer's list.
Done and committed; do not mend a second time, only keep:
- Source buttons (points 9 and 10): `fileOf()` in AboutPage.tsx, with `tests/unit/about-page.test.ts` over every line and event.
- Heading of a goods line in AboutPage.tsx (point 14) uses `titleOf(mark)`. Still yours: the name in `lines.ts`, and point 11 (Native captives).
- The British sugar line, its sign, and the islands' names written on such lines.
- The 404s for stories: PlacePage asks only for the three that are written.
- Point 15, the first half: the shore rule of a21cae5 is back in `pins.ts`, and Saint-Domingue has its block and name in every year on a desk screen, raised and flat.
Rulings:
- Point 15, the second half, is FIRST for you: at 1788 on a desk screen the block of Saint-Domingue now stands off the coast of Santo Domingo, east of it, and the name of Santo Domingo stands to the west. The two colonies read as if they had changed places. Saint-Domingue's block belongs beside or under its own part of the island (as at 1754, 1760 and 1770), never east of Santo Domingo's block. The free sea south of it is taken by the sign 'People brought from Africa': move the sign, not the block. Look at 1754, 1760, 1770, 1788 and 1800 at both sizes.
- Point 1: names and blocks come in with the map, within about one second, and at once with reduced motion. The camera and the lines may keep their staged opening; the person likes it.
- Point 7: where a total for the whole place stands for the SAME year as the parts drawn and is larger than their sum, the rest is drawn as 'Not divided', with the total's own range and kind (counted, estimated, worked out). Never fill up from the total of another year. The card and the words read aloud say the same.
- Crossings with no island (1650: 52,804 people landed on the Spanish mainland) get one true sentence in the panel 'People brought from Africa', with the number and the years. People must not vanish without a word.
- The goods menu that offers goods without a line waits until after release 1, unless it takes a few lines of code.
- Sign at 1788 'Sugar to England' while Land says Britain: use the name in the data's own row; change nothing if that is England (the customs of England counted England alone until 1754).

### For the data job 'gaps', 17:06
- Add to your list: `maroons/obs/026` (Jamaica's Maroons, counted 1749: 664) is missing from `facts-map.json`, so the map at 1750 draws about 940 (1739, estimated) while the card says 664. The map gets the nearer count, by the same rule as every other place.
- `public/data`: a reader waits for the files at the start (test: under 1.45 MB, 1.36 now) and for the page of one place (test: under 330 KB, Jamaica 312). The sum has a wide limit of 8 MB. This rule replaces the old limit of 6 MB for the sum. If your records do not fit, say so and name what could go; do not raise a limit.

### For the data job 'gaps', 17:16: also yours, before release 1 (from the second look at the sugar job)
- Goods words about captive people that still stand. Reword (REWORDED, or the file that words them): saint_domingue `summary` ('supplied food and captives on the side'), dutch_antilles/evt/004, flow_slave_trade/rel/001, rel/009 and moc/001, suriname/moc/004 ('slave-supply licence', 'supply captives', 'failed to deliver'), and the rows listed in `audit_later.md` in the scratch folder of this wave ('stand-in', 'quoted under', the bare 'Do not add'). Quotations stay as they are. Widen the passage test so that it finds 'supply', 'supplied', 'slave-supply' and 'deliver' near captives, slaves or enslaved people.
- ceded_islands/flw/013: its average for 1767 to 1773 is not drawn in other years; it stays on Dominica's page.
- santo_domingo/flw/002: add to its caution 'The judge names no island; that most came from the Bahamas is general knowledge.'
- Files you may change for this: curation/**, atlas/pipeline/compile.ts, atlas/tests/data/**, and public/data by npm run data and npm run stories only.
- Do this first, then your own list. Say when the first part is built and its tests pass: write one line in a file named READY in your scratch folder, and go on.

### The fact check, 17:12: who does what
- 120 claims were followed to their sources: 89 supported, 25 overstated, 2 not supported, 4 sources not opened. A job of its own ("facts") mends the texts, dates and cautions in curation/**, research/dossiers/** (words only), and rebuilds the data. The data job 'gaps' works in the same files: both change single passages by exact replacement and never write a whole file back from an old copy; whoever builds last builds everything.
- No item marked "recalled" may bring a figure to the reader. Items marked "search_snippet" get `unread: true` in the compiled data and a look of their own on the map: the orchestrator does that on the map, after the map's mender is through.
- 17:16, by the orchestrator: the records in `public/data` no longer carry the field `dossier` (nothing on screen read it, and the item's id says the same). That frees 150 KB under the 6 MB test. The limit stays.
