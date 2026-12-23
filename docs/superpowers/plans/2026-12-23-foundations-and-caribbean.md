# Foundations and the Caribbean: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the research corpus into checked, chartable data, and build one finished region of the atlas (the Caribbean, 1625–1804) for the user to judge.

**Architecture:** Research dossiers stay the source of truth. Judgements (what kind of number, may it be charted, who held an island) live beside them in `curation/` as small JSON files keyed by item id. A TypeScript pipeline validates both and compiles static JSON into the app. The app is a React shell over a Three.js relief map; all history rules are pure functions with tests.

**Tech Stack:** TypeScript, React, Vite, Vitest, Three.js, D3 modules, Playwright (preinstalled), Python 3.13 standard library for research tools, Blender through `bpy` for relief and scenes.

**Spec:** `docs/superpowers/specs/2026-12-22-colonial-atlas-design.md`. Stages 0 and 1 only. Stages 2–6 get their own plans after the user has used the Caribbean.

## Global Constraints

- No invented number. No estimate drawn as a count. A fact marked `never` cannot reach the app.
- Three kinds of number: `counted` solid, `estimated` hatched, `modelled` dashed and naming whose model.
- Nearest record within 12 years is shown faded with its own year; beyond that, "no record found".
- Two counts are joined by a line only if same place, group, basis and scope, at most 30 years apart. Never extend past the last record.
- Never convert fighting men, tributaries or households to people silently. Never put two currencies on one axis.
- Resale and onward legs are never added to first shipments. One overlap group is drawn once.
- Native homelands are `inferred`, soft-edged and labelled approximate unless a treaty or survey fixed a line. In-copyright maps are never traced.
- Readers see an item's `text`, never raw `evidence`, except inside the source drawer.
- Timeline 1492–1804. Map is flat, Equal Earth projection rotated to 60° W; 1 map unit = 100 km.
- First view within 5 s on ordinary broadband; every page also works by keyboard, with reduced motion, in colour-blind-safe colours, with a table behind each chart, and looks finished without a picture.
- No sepia, no parchment, no suffering as spectacle, no invented portraits.
- The app loads nothing from other hosts: fonts and libraries are bundled, `base: './'`. No WASM decoders.
- Total published size ≤ 60 MB; any single scene ≤ 8 MB and ≤ 250,000 triangles.
- Agents get a private `mktemp -d` folder, touch only the files their task names, and do not commit. The orchestrator checks and commits. Nobody reviews their own work.
- Never write a model name, the user's email or other personal details into the repository.

## Review Focus

1. **A year with no evidence** (Barbados, 1500): the page says "no record found"; no zero, no empty axis. → Task 1, Task 12
2. **A figure counted for a group of islands** (Nevis inside "Leeward Islands"): the island says "counted with the Leeward Islands", never blank or double. → Task 7
3. **No WebGL, or a phone:** the 2D map appears with the same places, year and pages. → Task 11
4. **Values that are only a range, or missing** (`value: null`, `low`/`high` set): drawn as a band, never `NaN` or 0. → Task 1, Task 12
5. **A scene or picture that fails to load:** the poster or plain header shows, and the page stays usable. → Task 15

## File Structure

```
curation/   places.json · facts/<dossier>.json · holdings/caribbean.json · areas/caribbean.geojson
            transfers.json · licences.json · pages/<place>.json · scenes/<scene>.json
atlas/      package.json · vite.config.ts · index.html
  src/model/    types.ts · rules.ts · flows.ts · projection.ts     pure logic, no DOM
  src/map/      Stage.ts · relief.ts · layers/{land,people,trade,events}.ts · FlatMap.tsx
  src/pages/    PlacePage.tsx · sections/*.tsx · Relations.tsx · SourceDrawer.tsx · SceneView.tsx
  src/ui/       TimeSlider.tsx · LayerBar.tsx · Search.tsx · state.ts
  src/styles/   tokens.css (from the chosen style frame) · base.css
  pipeline/     load.ts · validate.ts · compile.ts                 dossiers + curation -> public/data
  tests/        unit/ · data/ · e2e/
blender/    elevation.py · relief.py · scenes/barbados_sugar_works.py · checks.py
research/   existing corpus; items gain stable ids
```

---

## Part A. Trustworthy data

### Task 1: Contracts and history rules

**Files:** Create `atlas/package.json`, `atlas/vite.config.ts`, `atlas/tsconfig.json`, `atlas/src/model/{types,rules,flows,projection}.ts`, `atlas/tests/unit/{rules,flows,projection}.test.ts`

**Interfaces — Produces:**

```ts
export type Kind = 'counted' | 'estimated' | 'modelled';
export type Basis = 'people' | 'fighting_men' | 'tributaries' | 'households' | 'not_people';
export interface Cite { item: string; dossier: string; text: string; evidence?: string; recalledPart?: string;
  note?: string; sourceIds: string[]; verification: 'read_in_source' | 'search_snippet' | 'recalled' }
export interface Fact { id: string; place: string; scope: string; group: string; basis: Basis; metric: string;
  year: number; value: number | null; low?: number; high?: number; unit: string; kind: Kind; model?: string;
  warn?: string; cite: Cite }
export interface Flow { id: string; good: string; from: string; to: string; yearFrom: number; yearTo: number;
  per: 'year' | 'period' | 'once'; value: number | null; low?: number; high?: number; unit: string;
  tonnes?: [number, number]; leg: 'first' | 'resale' | 'onward'; legal: 'recorded' | 'smuggled' | 'mixed';
  kind: Kind; model?: string; warn?: string; overlap: string; cite: Cite }
export interface Tie { id: string; a: string; b: string; nature: string; yearFrom: number; yearTo: number | null; cite: Cite }
export type Near<T> = { state: 'exact' | 'near'; item: T; gap: number } | { state: 'none' };

export function nearest<T extends { year: number }>(items: T[], year: number, maxGap?: number): Near<T>; // 12
export function range(f: { value: number | null; low?: number; high?: number }): [number, number] | null;
export function segments(facts: Fact[]): { from: Fact; to: Fact; style: 'solid' | 'dashed' }[];
export function perYear(f: Flow): [number, number] | null;            // 'period' totals ÷ years, inclusive
export function drawable(flows: Flow[], year: number): Flow[];        // one per overlap group, legs kept apart
export function project(lon: number, lat: number): [number, number];  // map units, x east, y north
```

- [ ] **Step 1: Write failing tests** asserting:

```ts
expect(nearest([{year:1773},{year:1786}],1788)).toMatchObject({state:'near',item:{year:1786},gap:2});
expect(nearest([{year:1627}],1500)).toEqual({state:'none'});
expect(nearest([{year:1780},{year:1790}],1785).item.year).toBe(1780);           // tie: earlier record
expect(range({value:null,low:8.4e6,high:112e6})).toEqual([8.4e6,112e6]);
expect(range({value:null})).toBeNull();
// counted + counted, same scope, 13 years apart -> solid; estimated on either side -> dashed;
// 31 years apart, different scope, different basis, or different group -> no segment
expect(perYear(flow({per:'period',yearFrom:1676,yearTo:1700,value:93074}))).toEqual([3722.96,3722.96]);
// drawable: two flows in one overlap group -> prefer counted, then narrower period, then lower id
// drawable: a 'first' and a 'resale' flow in different groups -> both, with leg unchanged
expect(project(-60,0)).toEqual([0,0]);
// project matches d3.geoEqualEarth().rotate([60,0]).scale(63.71) at 20 points to 1e-6;
// those 20 points are written to atlas/tests/fixtures/projection.json for the Blender side
```

- [ ] **Step 2:** `cd atlas && npx vitest run` → FAIL, modules missing
- [ ] **Step 3:** Implement the four modules
- [ ] **Step 4:** `npx vitest run && npx tsc --noEmit` → PASS

### Task 2: Stable item ids and one list of places

**Files:** Create `research/tools/stamp_ids.py`, `curation/places.json`, `atlas/tests/data/places.test.ts`. Modify every `research/dossiers/*.json` (adds `id` only), `research/units.json`.

**Interfaces — Produces:** item ids `<dossier>/<section>/<nnn>` with sections `obs eco life rel moc flw evt quo`, assigned once and never renumbered (new items take the next free number). `places.json` rows: `{ id, name, kind: 'colony'|'nation'|'partner'|'town', lon, lat, dossier, part_of?, page: 'full'|'card', active: [from,to], coord_note }`.

- [ ] **Step 1:** Write `stamp_ids.py`; running it twice changes nothing the second time; `check.py` still passes on all 94
- [ ] **Step 2:** One agent per region writes places (about 70 colonial places, about 45 nations, all partners). Split dossiers become separate places: Antigua, St Kitts, Nevis, Montserrat; Dominica, St Vincent, Grenada, Tobago; Martinique, Guadeloupe; Curaçao, St Eustatius; St Thomas, St John, St Croix; Puerto Rico, Trinidad; Bermuda, Bahamas. Regional ids stay regional: `leeward_islands`, `chesapeake`, `carolina`, `new_england`, `british_west_indies`, `french_caribbean`, `united_states`.
- [ ] **Step 3: Test:** ids unique; every `from_place`/`to_place` in the corpus exists; every place falls inside −172…+25° lon, −58…+74° lat, except partners flagged `edge: true` (Manila, China, Russia); every `part_of` exists

### Task 3: Apply the reviewers' open corrections

**Files:** Modify only the dossiers each item names. Create `research/reviews/_corrections_applied.json`.

- [ ] **Step 1:** Extract every `UNRESOLVED` and "not edited" item from `research/reviews/_run_*.json` into one row each: `{ id, dossier, problem, status }`
- [ ] **Step 2:** One agent per dossier family reopens the cited source and sets `fixed`, `kept` (with reason) or `cannot_check`. An agent owns a dossier exclusively while editing it.
- [ ] **Step 3:** A different agent samples a third of the `fixed` rows against the source
- [ ] **Step 4: Verify:** no row lacks a status; `check.py` passes on all 94

### Task 4: Fill the Caribbean's gaps

**Files:** Modify the Caribbean dossiers. New items follow `research/BRIEF.md` and take new ids.

- [ ] **Step 1:** Six researchers, one deliverable each: (a) sugar shipped by each British island, 1700–1775; (b) sugar from the French, Danish, Dutch and Spanish islands, 1700–1775; (c) people on every island within 12 years of 1750; (d) relations 1625–1700, English and Dutch islands; (e) relations 1625–1700, French and Spanish islands; (f) Kalinago and Garifuna, 1625–1797, from every opened source
- [ ] **Step 2:** Two fact-checkers reopen every new figure
- [ ] **Step 3: Verify:** `check.py` passes; each researcher lists what they looked for and did not find in `gaps`

### Task 5: SlaveVoyages by region, destination and period

**Files:** Create `research/data/slavevoyages_region_to_dest_by_25yr.json`

- [ ] **Step 1:** Read the public estimates page once per 25-year period, 1501–1800, embarkation region by disembarkation place, through its normal interface. No use of keys found in the page's code.
- [ ] **Step 2: Test:** each table's column and row sums equal its printed totals, and summed over regions equal `slavevoyages_dest_by_25yr.json`
- [ ] **Step 3:** If the page cannot give this, write the reason in the file and set `available: false`; Task 13 then draws two halves

### Task 6: Sort every figure

**Files:** Create `curation/facts/<dossier>.json`, one per dossier; `atlas/pipeline/validate.ts`; `atlas/tests/data/facts.test.ts`

**Interfaces — Produces:**

```json
{ "dossier": "barbados",
  "facts": { "barbados/obs/012": { "kind": "counted", "model": null, "rule": "ok", "why": "",
      "place": "barbados", "scope": "whole", "basis": "people", "series": "population" } },
  "flows": { "barbados/flw/003": { "good": "sugar", "per": "year", "leg": "first", "legal": "recorded",
      "kind": "counted", "rule": "ok", "why": "", "overlap": "sugar-barbados-england", "tonnes": [8900, 9300] } } }
```

`rule` is `ok`, `warn` (needs `why`, shown to readers) or `never` (needs `why`). `good` is one of: captives, native_captives, migrants, silver, gold, sugar, molasses_rum, tobacco, furs, deerskins, fish, provisions, timber, livestock, rice, indigo, cochineal, cacao, coffee, cotton, hides, manufactures, mercury, royal_subsidy, other.

- [ ] **Step 1: Write the validator and its tests:** every observation and flow id is present exactly once; `warn` and `never` have a `why`; `modelled` names a `model`; SlaveVoyages figures are always `modelled`, model "SlaveVoyages"; `tonnes` only where the source unit has a stated conversion; fighting men, tributaries and households never have basis `people`
- [ ] **Step 2:** Caribbean dossiers first (13 colonies, `taino_kalinago`, `maroons`, `flow_sugar`, `flow_slave_trade`), one agent each, using the reviewers' "safe / warning / do not chart" lists as binding
- [ ] **Step 3:** One reviewer per four dossiers re-judges a random 20% without seeing the first answer; below 95% agreement the file goes back
- [ ] **Step 4:** Then the remaining 77 dossiers the same way, in the background
- [ ] **Step 5: Verify:** `npx vitest run tests/data/facts.test.ts` → PASS

### Task 7: Compile

**Files:** Create `atlas/pipeline/{load,compile}.ts`, `atlas/tests/data/compile.test.ts`

**Interfaces — Consumes:** Tasks 1, 2, 6, 8. **Produces:** `atlas/public/data/{places,facts-map,flows,holdings,events,coverage}.json` and `atlas/public/data/place/<id>.json` (`{ place, facts, flows, ties, life, economy, motherCountry, events, quotes, disputes, gaps, sources, countedWith? }`). Command: `npm run data`.

- [ ] **Step 1: Failing tests:** no `never` item appears in any output; every fact, flow and quote has a cite whose source ids resolve; quotations resting on `search_snippet` or `recalled` are excluded; Nevis has `countedWith: "leeward_islands"` for years where only the group figure exists, and no copied value; `coverage.json` for 1788 equals a direct count from the facts; SlaveVoyages landings for Barbados 1626–1775 sum to 457,612
- [ ] **Step 2:** Implement; `npm run data && npx vitest run tests/data` → PASS

### Task 8: Who held each island, and when

**Files:** Create `curation/holdings/caribbean.json`, `curation/areas/caribbean.geojson` (from Natural Earth; Hispaniola split on the 1777 treaty line), `curation/transfers.json`, `atlas/tests/data/holdings.test.ts`

**Interfaces — Produces:** rows `{ area, holder, from, to, level: 'documented'|'inferred'|'claimed', shared?: true, note, cites: string[] }`

- [ ] **Step 1:** One agent sources the Caribbean transfers now marked as general knowledge; one per remaining region does the rest in the background. No source, then `drawn: false`.
- [ ] **Step 2:** One agent builds the holdings table, including Kalinago Dominica and St Vincent, Maroon territory in Jamaica, and shared St Kitts to 1713
- [ ] **Step 3: Tests:** at each key date every area has a `documented` or `inferred` holder or an explicit `unknown`; two solid holders overlap only where `shared`; every row cites an item; Dominica in 1700 is held by the Kalinago and only claimed by France and Britain
- [ ] **Step 4:** A separate reviewer checks every row against its citation

### Task 9: Licences and pictures

**Files:** Create `curation/licences.json`, `atlas/public/images/*.webp`

**Interfaces — Produces:** `{ id, title, maker, year, maker_present: 'yes'|'no'|'unknown', holder, page_url, rights_line, checked_on, usable: boolean, credit, file?, sensitive?: true }`

- [ ] **Step 1:** Open the holder's own page or record for each candidate: Ligon 1657, Bellin 1764, Ponce 1791, Du Tertre 1667, Brunias at Yale, Library of Congress maps. Record the exact rights line. Also record terms for SlaveVoyages, Natural Earth, the elevation tiles and each font.
- [ ] **Step 2:** Download only `usable: true` pictures, at most 2,000 px wide; look at each one
- [ ] **Step 3: Test:** no image file without a usable licence row, and no row marked usable without a rights line and date

---

## Part B. The look

### Task 10: Sculpted relief, then three style frames

**Files:** Create `blender/{elevation,relief,checks}.py`, `atlas/public/relief/{hemisphere,caribbean}/{shade.webp,height.png,land.webp,meta.json}`, `docs/style-frames/{table,daylight,ocean}/index.html`

**Interfaces — Produces:** `meta.json`: `{ bounds: [x0,y0,x1,y1], width, height, maxElevation, exaggeration }` in map units; `height.png` packs elevation as `R*256+G`, metres above −11,000 (sea floor included). `shade.webp` is neutral light and shadow only; colour is added by the app's theme, so all three style frames share one render. `land.webp` is the land mask.

- [ ] **Step 1:** `elevation.py --sheet caribbean|hemisphere` resamples public elevation tiles onto the map projection. Test: its `project()` matches `tests/fixtures/projection.json` to 1e-4; sampled peaks within 15% of known heights (Pico Duarte 3,098 m, Blue Mountain Peak 2,256 m) on the full-size Caribbean sheet; the hemisphere sheet averages about 3 km a pixel, so it is held to 30%
- [ ] **Step 2:** `relief.py` lights the terrain in Blender. Runs in the background. Check: no seams, coastlines line up with Natural Earth within 2 px, an agent looks at each render
- [ ] **Step 3:** Three designers, one direction each, same view and data (Caribbean 1788: enslaved and free population, sugar routes, captives landed, the slider, one open card for Saint-Domingue): **Table** (dark relief lit from one side, trade as fine light), **Daylight** (white relief, strong printed inks), **Ocean** (deep colour sea, natural land)
- [ ] **Step 4:** A design reviewer checks legibility, colour-blind safety and that every number matches compiled data
- [ ] **Step 5: CHECKPOINT.** Publish the three as one private page. The user picks or mixes. Tasks 11–15 may build structure meanwhile, using `tokens.css` variables only
- [ ] **Step 6:** Write the choice into `atlas/src/styles/tokens.css`

---

## Part C. The Caribbean, finished

### Task 11: Map, camera and flat fallback

**Files:** Create `atlas/src/map/{Stage,relief}.ts`, `atlas/src/map/FlatMap.tsx`, `atlas/src/ui/state.ts`, `atlas/tests/e2e/map.spec.ts`

**Interfaces — Produces:** `useAtlas()` store: `{ year, place: string|null, layers: Set<'land'|'people'|'trade'|'events'>, good: string|null, setYear, open, close, toggle, setGood }`. Address hash: `#map-1788`, `#barbados-1788`. `Stage.flyTo(placeId)`, `Stage.setYear(year)`.

- [ ] **Step 1: e2e tests:** the map draws and Barbados can be opened by click and by keyboard; `#barbados-1788` opens that page and year; `#nowhere-9999` opens the map at 1788 without an error; with WebGL disabled and at 390 px wide, the flat map shows the same places; dragging the slider across the whole range logs no error
- [ ] **Step 2:** Implement with labels as HTML over the canvas, two relief sheets with a cross-fade at the Caribbean, render only when something changes
- [ ] **Step 3:** `npx playwright test --trace off` → PASS

### Task 12: Time slider and the four layers

**Files:** Create `atlas/src/ui/{TimeSlider,LayerBar,Search}.tsx`, `atlas/src/map/layers/{land,people,trade,events}.ts`, `atlas/tests/unit/layers.test.ts`

**Interfaces — Consumes:** `nearest`, `range`, `drawable`, `perYear`. **Produces:** for each layer a pure `view(data, year)` returning drawable marks, tested without a canvas.

- [ ] **Step 1: Failing tests:** `people.view(facts, 1500)` for Barbados → `{ state: 'none', label: 'no record found' }`; a near record is `faded` and carries its own year; a range gives `blur > 0`; `land.view` gives `edge: 'soft'` for inferred and `'dashed'` for claimed; `trade.view` never returns two marks from one overlap group, and gives an unmeasured route `width: 'unknown'`; mapped width is proportional to tonnes within one good
- [ ] **Step 2:** Implement. The strip under the slider reads `coverage.json`. Play moves a year at a time and stops under reduced motion

### Task 13: Sugar and the slave trade

**Files:** Create `atlas/src/map/layers/crossings.ts`, `atlas/tests/data/routes.test.ts`

- [ ] **Step 1: Tests:** landings drawn for a period equal the SlaveVoyages table; people who died at sea equal embarked minus landed; onward shipments have their own style and are never in a landing total; the British islands' yearly sugar total 1699–1775 matches `flow_sugar`
- [ ] **Step 2:** Implement ocean crossings from African regions, onward sale, and sugar with its resale leg. If Task 5 found no table, draw two halves with the reason stated. People and goods never share a colour, a legend or a total

### Task 14: The place page

**Files:** Create `atlas/src/pages/**`, `atlas/tests/unit/page.test.tsx`, `atlas/tests/e2e/page.spec.ts`

**Interfaces — Consumes:** `place/<id>.json` and `curation/pages/<id>.json`:
`{ lede: Line[], periods: { from, to, title, lines: Line[] }[], actors: { id, label, side }[], ties: { item, a, b }[], day: { aspect, lines: Line[] }[], voices: { item, mediation }[], unknown: Line[] }` with `Line = { text: string; cites: string[] }`

- [ ] **Step 1: Tests:** sections appear in the spec's order (people, work and crops, a day here, who held power, trade, mother country, voices, timeline, what we don't know, disputes, sources); a population chart with ranges and gaps has no `NaN` and a table twin with the same rows; every figure and quotation opens the drawer with its passage, source, kind and who wrote it down; `<b>` inside source text shows as characters; the relations diagram at 1650 and 1788 shows only ties active then; Escape closes the drawer and focus returns
- [ ] **Step 2:** Implement, one agent each for: page shell, people chart, relations diagram, trade ribbons, voices and timeline, source drawer
- [ ] **Step 3:** Places without a finished page show a card: people, main goods, holder, and "full page to come"

### Task 15: The Barbados sugar works

**Files:** Create `curation/scenes/barbados_sugar_works.json`, `blender/scenes/barbados_sugar_works.py`, `atlas/public/scenes/barbados_sugar_works.{glb,webp}`, `atlas/src/pages/SceneView.tsx`

**Interfaces — Produces:** evidence rows `{ object, seen_in: string[], basis: 'described'|'pictured'|'typical'|'guessed', note }`; each mesh in the `.glb` is named for its `object`.

- [ ] **Step 1:** A researcher writes the evidence sheet from Ligon 1657 and other opened sources: windmill, boiling house, curing house, still house, cane pieces, cattle, quarters, about 1680
- [ ] **Step 2:** A modeller builds it; a second looks at eight camera angles against the sheet and sends back what is wrong
- [ ] **Step 3: Tests:** every mesh name has an evidence row; ≤ 250,000 triangles and ≤ 8 MB; if the `.glb` fails, the poster shows and the page works; guessed objects say so when selected
- [ ] **Step 4:** Commit the `.blend` file too, if under 50 MB

### Task 16: Barbados, Saint-Domingue and the Kalinago

**Files:** Create `curation/pages/{barbados,saint_domingue,kalinago}.json`, `atlas/tests/data/pages.test.ts`

- [ ] **Step 1: Tests:** every `Line` cites at least one existing item; every number in a line appears in a cited item; no line cites a `never` item for a figure; no doubted speech appears without its doubt
- [ ] **Step 2:** One writer per page, plain modern English, present tense only for what survives today. Name people and nations; "enslaved people", not "slaves", outside quotations
- [ ] **Step 3:** One historian-reviewer per page checks each line against its citation and looks for what the page leaves out; one copy editor reads all three together

### Task 17: Finish and hand over

- [ ] **Step 1:** Run in parallel: unit, data and e2e tests; `check.py` on all dossiers; an accessibility pass (keyboard, contrast, screen-reader names); a speed pass (first view, frame time while dragging, size)
- [ ] **Step 2:** Three fresh fact-checkers each follow 40 random on-screen claims back to the source passage. One unsupported claim sends that section back
- [ ] **Step 3:** A reviewer uses the atlas cold and answers the spec's question for Barbados 1680, Saint-Domingue 1788 and Dominica 1700: who lived here, who held the land, what was the work and who was made to do it, where did the goods go, who profited, how do we know?
- [ ] **Step 4: CHECKPOINT.** Publish as a private page and check it opens there. **The user uses it and decides.** Nothing scales up before that

## Order of work

| Wave | Runs together |
|---|---|
| 1 | Tasks 1, 2, 5, 9, and Task 10 steps 1–2 |
| 2 | Tasks 3, 4, 8 |
| 3 | Task 6 (Caribbean), then 7, then the three style frames → **user picks** |
| 4 | Tasks 11, 12, 13, 14, 15; Task 6 for the other 77 dossiers in the background |
| 5 | Task 16, then 17 → **user decides** |
