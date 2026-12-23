# Build status, 23 December 2026

The look is settled: **Table** (`atlas/style-frames/table`). Two other looks were tried and dropped.

## Milestones
Every script is in `jobs/`; `@WORK@` in them stands for a working folder outside the repository. `contract.md` says which file belongs to which job.
| Milestone | Job | State at 19:35 UTC |
|---|---|---|
| M1 The real app in the Table look, 1788 | `a_map.js`, `k_mapreview.js`, `q_secondlook.js` | second look: 15 of 15 points closed or measured, its three last points mended |
| M2 Slider 1492 to 1804 and the layers | `b_layers.js`, `j_mend.js` | reviewed and mended |
| M3 Sugar and slave-trade routes over time | `c_trade.js`, `i_sugar.js` | reviewed; yearly British sugar 1699 to 1775 passed its second look |
| M4 Full pages: Barbados, Saint-Domingue, Kalinago | `d_page.js`, `f_stories.js` | reviewed; wars of 1799 to 1803 added to Saint-Domingue and passed |
| M5 The Barbados sugar works in 3D | `e_scene.js` | sheet, viewer and model passed their reviews; on the page of Barbados. The .blend file is not kept here: `blender/scenes/barbados_sugar_works.py` makes it again |
| Data: second reader, fact check | `g_data.js`, `m_facts.js`, `n_facts_mend.js` | 120 claims drawn by a fixed seed: 89 supported, 25 worded too strongly, 2 not supported, 4 not opened; all 31 mended and looked at twice |
| M6 Audit; then the owner decides about the rest of the hemisphere | `h_audit_facts.js`, `u_mend.js`, `s_years.js`, `v_chapter.js`, `x_mapsmall.js`, `h_audit_use.js` | reading done: 2,224 statements held against their sources by eleven readers, 1,787 hold as they stand; 175 important and 176 minor points, most of them figures drawn over years they cannot speak for, and wordings stronger than the source. Being mended: the words by dossier, the years by rule, the page so that the chapter of the chosen year comes first. After the slider: small mends of the map, then the audit of use |

Release 1 is M1 and M2 with the place pages and the sugar works. It is built from a commit, never from the working folder, after the map's second look and the fact check's second look.

## Open
- Release 1.1 follows when the years, the mended words and the new rows are in and checked, with the chapter first and the slider if they are ready.
- Release 1 is ad85dc5. All 13 browser tests passed there in one run alone on the machine, at the unchanged limit of 90 s (23 December, 18:48 to 18:53 UTC, 4.8 minutes); 1,389 unit and data tests; check.py on 94 of 94 dossiers.
- The sugar works: a small open box at the south-east corner of the boiling house wall, a front leg that comes through one skirt, and a blurred side of the ripe cane from near. For the next build of the model.
- Dragging through the years with all four layers on: the flat map keeps up (57 ms between two pictures in the middle case) but stops now and then: for up to 0.66 s in a pull by hand, and up to 1.06 s of script for one step of five years with the profiler on; the raised map lags behind the hand on a machine without a graphics card. A real card was not tested. First job after release 1 (`jobs/r_slider.js`).
- Beside a widened page the strip of map can show another island than the page's.
- 82 figures and 3 movements (1 of them on the map) were seen only in a search result. They carry a question mark and say so. The owner has opened fourteen sites for them; they are being read now (`jobs/p_read_unread.js`). Two sites were left out, and their figures stay marked.
- "Places have a record of how many people lived there" at 1492, where nobody counted: "an estimate or a count" (M6).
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
