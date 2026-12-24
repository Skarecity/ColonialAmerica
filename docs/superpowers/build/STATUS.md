# Build status, 23 December 2026

The look is settled: **Table** (`atlas/style-frames/table`). Two other looks were tried and dropped.

## Milestones
Every script is in `jobs/`; `@WORK@` in them stands for a working folder outside the repository. `contract.md` says which file belongs to which job.
| Milestone | Job | State at 23:30 UTC |
|---|---|---|
| M1 The real app in the Table look, 1788 | `a_map.js`, `k_mapreview.js`, `q_secondlook.js` | second look: 15 of 15 points closed or measured, its three last points mended |
| M2 Slider 1492 to 1804 and the layers | `b_layers.js`, `j_mend.js` | reviewed and mended |
| M3 Sugar and slave-trade routes over time | `c_trade.js`, `i_sugar.js` | reviewed; yearly British sugar 1699 to 1775 passed its second look |
| M4 Full pages: Barbados, Saint-Domingue, Kalinago | `d_page.js`, `f_stories.js` | reviewed; wars of 1799 to 1803 added to Saint-Domingue and passed |
| M5 The Barbados sugar works in 3D | `e_scene.js` | sheet, viewer and model passed their reviews; on the page of Barbados. The .blend file is not kept here: `blender/scenes/barbados_sugar_works.py` makes it again |
| Data: second reader, fact check | `g_data.js`, `m_facts.js`, `n_facts_mend.js` | 120 claims drawn by a fixed seed: 89 supported, 25 worded too strongly, 2 not supported, 4 not opened; all 31 mended and looked at twice |
| M6 Audit; then the owner decides about the rest of the hemisphere | `h_audit_facts.js`, `u_mend.js`, `s_years.js`, `v_chapter.js`, `h_audit_lists.js`, `x_mapsmall.js`, `h_audit_use.js` | reading done: 2,224 statements held against their sources by eleven readers, 1,787 hold as they stand; 175 important and 176 minor points, most of them figures drawn over years they cannot speak for, and wordings stronger than the source. All mended and looked at twice: the words by dossier (`u_mend.js`), the years by rule (`s_years.js`, `curation/breaks.json`), what was left between them (`z_left.js`), the page so that the chapter of the chosen year comes first (`v_chapter.js`). After release 1.1: the lists of the place pages, 1,125 entries that nobody had read (`h_audit_lists.js`); small mends of the map; then the audit of use |

Release 1 is M1 and M2 with the place pages and the sugar works. It is built from a commit, never from the working folder, after the map's second look and the fact check's second look.

## Open
- Release 1.1 (fd8b93a) is on the owner's page since 23 December, 23:29 UTC, with one browser test failing, which the owner is told; 1.2 has to pass it. It followed release 1 (ad85dc5) with: the words and numbers mended after the audit, figures that are drawn only for the years they can speak for, no figure for people or goods told across a break (`curation/breaks.json`), twenty counts more, and the chapter of the chosen year first. 1,492 unit and data tests pass, and 12 of the 13 browser tests in one run alone on the machine (23 December, 23:02 to 23:06 UTC). The one that fails is "blocks and names stay where they stand while the year changes": Jamaica's block and name and Barbados's name leave their places and come back.
- Known faults of release 1.1: (a) the search for places on the map was always restless and has become more so with three Danish islands counted one by one. Over 16 steps of a year around 1784, 172 of 350 blocks shown move on the desk and 101 of 153 on the phone, against 136 of 314 and 66 of 139 in release 1. A stronger hold on the old places helped on the desk (121 of 342) and not on the phone (105 of 153), so it was not taken; the slider's job replaces this search. The guard in `tests/e2e/map.spec.ts`, now 35, goes up to 50 with it. (b) Where the groups and the total of a place are of different years, its block draws the groups alone: Santo Domingo in 1788 shows 14,000 enslaved people of the 60,962 counted (`jobs/x_mapsmall.js`). (c) About thirty numbers rest on machine-read text in which a row and its printed total do not agree, and nobody has seen the page yet (`jobs/y_scans.js`).
- Release 1.2 is the slider, with blocks and names that stand still. It was not in 1.1, because its reviewer found that the marks do not find their places while Play runs (`jobs/r_slider.js`, being mended).
- Release 1 is ad85dc5. All 13 browser tests passed there in one run alone on the machine, at the unchanged limit of 90 s (23 December, 18:48 to 18:53 UTC, 4.8 minutes); 1,389 unit and data tests; check.py on 94 of 94 dossiers.
- The sugar works: a small open box at the south-east corner of the boiling house wall, a front leg that comes through one skirt, and a blurred side of the ripe cane from near. For the next build of the model.
- Dragging through the years with all four layers on: the flat map keeps up (57 ms between two pictures in the middle case) but stops now and then: for up to 0.66 s in a pull by hand, and up to 1.06 s of script for one step of five years with the profiler on; the raised map lags behind the hand on a machine without a graphics card. A real card was not tested. First job after release 1 (`jobs/r_slider.js`).
- Beside a widened page the strip of map can show another island than the page's.
- 18 of 954 figures and movements on the map, and 52 of 1,822 in all, were seen only in a search result (48 and 84 before). They carry a question mark and say so. Four of them rest on a wiki page and go when no better source opens: bermuda_bahamas/obs/019, flow_slave_trade/obs/079, taino_kalinago/obs/025, flow_sugar/obs/060.
- Size of `public/data`: the test guards what a reader waits for: 1.45 MB for the files loaded at the start (1.36 now), 330 KB for the page of any one place (Jamaica 312), 8 MB in all without stories (6.02). Before a job runs into one of them, `verification: read_in_source` can be left out of every record, since only the exceptions need saying.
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
