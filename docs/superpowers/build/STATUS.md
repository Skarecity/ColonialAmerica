# Build status, 23 December 2026

The look is settled: **Table** (`atlas/style-frames/table`). Two other looks were tried and dropped.

## Milestones
Every script is in `jobs/`; `@WORK@` in them stands for a working folder outside the repository. `contract.md` says which file belongs to which job.
| Milestone | Job | State at 16:20 UTC |
|---|---|---|
| M1 The real app in the Table look, 1788 | `a_map.js`, `k_mapreview.js` | made and committed; first review running |
| M2 Slider 1492 to 1804 and the layers | `b_layers.js`, `j_mend.js` | made; layers, search and slider reviewed and mended |
| M3 Sugar and slave-trade routes over time | `c_trade.js`, `i_sugar.js` | trade and crossings reviewed; sea lanes passed; yearly British sugar before 1776 being made |
| M4 Full pages: Barbados, Saint-Domingue, Kalinago | `d_page.js` (parts), `f_stories.js` (texts) | texts reviewed and copy-edited; page parts mended, second review running |
| M5 The Barbados sugar works in 3D | `e_scene.js` | fact sheet reviewed; viewer being mended after review; model being made |
| Data: second reader | `g_data.js` | passed at 720c672 |
| M6 Audit; then the owner decides about the rest of the hemisphere | `h_audit.js` | waits for M1 to M5 |

Release 1 is M1 and M2 with the place pages. It goes out when the map's review has passed and is built from a commit, never from the working folder.

## Open
- All six browser tests have passed at their limit of 90 seconds, but not in one run: five on a21cae5 with other work on the machine; the sixth, which drags the slider through every year on the flat map with all four layers, ran out of time there and passed alone on 63af73a in 51 seconds (load 3.3 on four cores, no other browser). A run of all six together on the release commit is still owed.
- Speed of the flat map (no WebGL) with all four layers: a year takes 44 ms (1700 to 1740) or 98 ms (1760 to 1800) in the middle case, but 3 and 6 of 40 steps took from 0.16 to 1.1 seconds. Cause not traced.
- 63af73a drops the block and name of Saint-Domingue from the opening view of 1788 (a21cae5 had them). First point for the map's mender.
- On the map: a widened page covers part of the slider; the plain mainland has no line in the key of Land; Dominica has no name in Land at 1700; the phone opens on more than half South America.
- Three small wordings in the data (`REWORDED` in `atlas/pipeline/compile.ts`), after the sugar job.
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
