# Build status, 23 December 2026

The look is settled: **Table** (`atlas/style-frames/table`). Two other looks were tried and dropped.

## Milestones
Every script is in `jobs/`; `@WORK@` in them stands for a working folder outside the repository. `contract.md` says which file belongs to which job.
| Milestone | Job | State |
|---|---|---|
| M1 The real app in the Table look, 1788 | `a_map.js` | being made |
| M2 Slider 1492 to 1804 and the layers | `b_layers.js` | being made |
| M3 Sugar and slave-trade routes over time | `c_trade.js` | being made |
| M4 Full pages: Barbados, Saint-Domingue, Kalinago | `d_page.js` (parts), `f_stories.js` (texts) | being made |
| M5 The Barbados sugar works in 3D | `e_scene.js` | being made |
| Data: second reader | `g_data.js` | being made |
| M6 Audit; then the owner decides about the rest of the hemisphere | to be written | waits for M1 to M5 |

## Open before the Caribbean data is called finished
- The compiled data (`atlas/public/data`, `npm run data`) passes its tests but has had no second reader.
- The last review of `curation/overlaps.json` left two important points: which Antigua figure to draw for 1724, and the wording of the "already in this total" reasons for people shipped on between ports. See `jobs/data_open_points.json`.
- The Table look has two important points open: missing island names close up, and a key that runs off the edge with Land or Events on. A fix was cut off part way. See `jobs/table_open_points.json`.
- `curation/facts-unjudged/`: California and New France, sorted but not yet read by a second judge. The other 68 mainland files are not started (`jobs/sort_hemisphere.js`). Not needed for milestones 1 to 6.

## Rulings so far
- Ruling: many agents run in parallel, against the skill's one-at-a-time rule — the user asked for this; each agent owns separate files and only the orchestrator commits — cost if wrong: a merge conflict to redo.
- Ruling: relief is baked as neutral light (shade.webp), colour comes from the theme — three style frames then share one render — cost: re-render if a style needs baked colour.
- Ruling: started building without a second approval of the build plan — user approved the design including "starting with the Caribbean", told nothing would be built until then — cost: rework.
- Ruling: hemisphere summits held to 30%, not 15% — averaging over 3 km pixels, sharpening would break the fade between sheets — cost: low peaks look a little lower far out.
- Ruling: coord_note is never shown, 'also' is search only — recorded in curation/README.md — cost: rewording if we later show them.
- Ruling: deaths at sea (embarked minus landed) only at period or whole-destination level, never per region-to-destination cell — source's own cells do not fit together — cost: less detail in the crossing panel.
- Ruling: events never hidden by a place's active span — plan Task 7/12 must follow.
- Ruling: style frames (Task 10 step 3) started before Tasks 6-7, on a checked extract atlas/style-frames/kit/data-1788.json — user's look decision comes sooner and only 1788 is needed — cost: figures may need refreshing after compile. Folder is atlas/style-frames/ not docs/style-frames/ because it needs the atlas packages.
- Ruling: new places west_indies (undivided), dutch_guianas, foreign_caribbean, black_minquas, and one for Britain's remaining mainland colonies after 1783 — sources do not divide them — cost: a few region marks.
- Ruling: kit size 1,900 lines accepted — features were asked for, it seeds Task 11 — cost: more to review.
