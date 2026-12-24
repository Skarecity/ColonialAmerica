# Build status, 24 December 2026

The look is settled: **Table** (`atlas/style-frames/table`). Two other looks were tried and dropped.

## Milestones
Every script is in `jobs/`; `@WORK@` in them stands for a working folder outside the repository. `contract.md` says which file belongs to which job.
| Milestone | Job | State at 01:10 UTC, 24 December |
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
- Release 1.2 is 6c9f74f, built and waiting to be put on the owner's page; 1.1 (fd8b93a) has been there since 23 December, 23:29 UTC. 1,504 unit and data tests pass, and all 13 browser tests in one run alone on the machine (24 December, 01:02 to 01:06 UTC), the one among them that 1.1 failed: "blocks and names stay where they stand while the year changes". New since 1.1: the slider follows the hand; two counts of one place are never mixed in a block or a sentence, and a block shows everyone where everyone is known (Santo Domingo in 1788, Cuba in 1758); every number says whom it counts (the 1,300 of the Maroon towns of Jamaica); the lists of the Leeward, French, Kalinago and Spanish pages read against their sources, 524 entries, 35 points mended.
- The slider as measured (flat map, all four layers, 1440x900, no graphics card, no real phone): from a new year to the second picture 41 ms in the middle case and 64 at worst, before 357 and 925. At rest after 153 ms in the middle case, but 427 to 533 ms in 1740, 1750, 1755 and 1780. While Play runs, 26 blocks stand on the map at 1755, and 25 at rest.
- Known faults of release 1.2: (a) blocks and names still move more than they need: over 16 steps of a year around 1784, 100 of 350 blocks and 115 of 409 names on the desk, and on the phone 101 of 154 and 106 of 167, no fewer than in 1.1. Letting stand what stands is the next mend (`jobs/x_mapsmall.js`, point 0), and with it the guard in `tests/e2e/map.spec.ts`, now 35, goes up. (b) Some names placed during a run go again when the hand rests. (c) Where a trade line crosses a line of people, which one lies on top depends on the years passed on the way. (d) The map remembers 40 views and holds 27 MB for them, 16 before. (e) About thirty numbers rest on machine-read text in which a row and its printed total do not agree, and nobody has seen the page yet (`jobs/y_scans.js`).
- Release 1 is ad85dc5. All 13 browser tests passed there in one run alone on the machine, at the unchanged limit of 90 s (23 December, 18:48 to 18:53 UTC, 4.8 minutes); 1,389 unit and data tests; check.py on 94 of 94 dossiers.
- The sugar works: a small open box at the south-east corner of the boiling house wall, a front leg that comes through one skirt, and a blurred side of the ripe cane from near. For the next build of the model.
- Beside a widened page the strip of map can show another island than the page's.
- 18 of 954 figures and movements on the map, and 52 of 1,822 in all, were seen only in a search result (48 and 84 before). They carry a question mark and say so. Four of them rest on a wiki page and go when no better source opens: bermuda_bahamas/obs/019, flow_slave_trade/obs/079, taino_kalinago/obs/025, flow_sugar/obs/060.
- Size of `public/data`: the test guards what a reader waits for: 1.45 MB for the files loaded at the start (1.36 now), 330 KB for the page of any one place (Jamaica 312), 8 MB in all without stories (6.02). Before a job runs into one of them, `verification: read_in_source` can be left out of every record, since only the exceptions need saying.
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
