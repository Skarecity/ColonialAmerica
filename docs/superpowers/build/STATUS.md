# Build status, 24 December 2026

The look is settled: **Table** (`atlas/style-frames/table`). Two other looks were tried and dropped.

## Milestones
Every script is in `jobs/`; `@WORK@` in them stands for a working folder outside the repository. `contract.md` says which file belongs to which job.
| Milestone | Job | State at 04:10 UTC, 24 December |
|---|---|---|
| M1 The real app in the Table look, 1788 | `a_map.js`, `k_mapreview.js`, `q_secondlook.js` | second look: 15 of 15 points closed or measured, its three last points mended |
| M2 Slider 1492 to 1804 and the layers | `b_layers.js`, `j_mend.js` | reviewed and mended |
| M3 Sugar and slave-trade routes over time | `c_trade.js`, `i_sugar.js` | reviewed; yearly British sugar 1699 to 1775 passed its second look |
| M4 Full pages: Barbados, Saint-Domingue, Kalinago | `d_page.js`, `f_stories.js` | reviewed; wars of 1799 to 1803 added to Saint-Domingue and passed |
| M5 The Barbados sugar works in 3D | `e_scene.js` | sheet, viewer and model passed their reviews; on the page of Barbados. The .blend file is not kept here: `blender/scenes/barbados_sugar_works.py` makes it again |
| Data: second reader, fact check | `g_data.js`, `m_facts.js`, `n_facts_mend.js` | 120 claims drawn by a fixed seed: 89 supported, 25 worded too strongly, 2 not supported, 4 not opened; all 31 mended and looked at twice |
| M6 Audit; then the owner decides about the rest of the hemisphere | `h_audit_facts.js`, `u_mend.js`, `s_years.js`, `v_chapter.js`, `h_audit_lists.js`, `x_mapsmall.js`, `h_audit_use.js`, `y_scans.js`, `z_eyes.js` | reading done: 2,224 statements held against their sources by eleven readers, 1,787 hold as they stand; 175 important and 176 minor points, most of them figures drawn over years they cannot speak for, and wordings stronger than the source. All mended and looked at twice: the words by dossier (`u_mend.js`), the years by rule (`s_years.js`, `curation/breaks.json`), what was left between them (`z_left.js`), the page so that the chapter of the chosen year comes first (`v_chapter.js`). After release 1.1: the lists of the place pages, 1,125 entries that nobody had read (`h_audit_lists.js`); the audit of use, 11 points, all mended (`h_audit_use.js`); what stands on the map stays where it is (`x_mapsmall.js`, point 0); 211 doubtful numbers held against pictures of their pages (`y_scans.js`). Left: the last pair of eyes on candidate 1.3 (`z_eyes.js`) |

A release is built from a commit, never from the working folder.

## Releases
| Release | Commit | State |
|---|---|---|
| 1 | ad85dc5 | 23 December |
| 1.1 | fd8b93a | on the owner's page since 23 December, 23:29 UTC |
| 1.2 | 6c9f74f | given to the main session on 24 December for the owner's page |
| 1.3, candidate | 1acd0e5 | tested as below; waits for the last pair of eyes |

New in 1.3:
- What stands on the map stays where it is when the year changes. Moved over 16 steps of a year around 1784 (blocks, names): desk 96, 114 before, now 7, 33; phone 83, 95 before, now 27, 39 raised and 14, 29 flat.
- When the browser takes the graphics card away, the flat map comes with all its blocks and names. When no map can be drawn at all, its places come as a list, with a button to try again.
- One sugar figure for several islands sets out from one place, with a thin line from each of them.
- The open place stays in view beside a widened page. A choice in the search leads the cursor to the page, and closing the page leads it back.
- The head fits on screens from 320 px, and the line of counts ends before the buttons that move the years.
- Eight numbers were wrong and are mended after a look at the printed page: Barbados and Tortola sugar of 1788, people landed in Jamaica 1702 to 1725 and 1726 to 1750 with the shares sent on, Suriname coffee of 1775. The typed pages are in `research/pages`.
- "Not in this atlas yet" in place of "Not built yet".

Tests of 1acd0e5: 1,512 unit and data tests pass, 1 is a note for later. All 21 browser tests pass in one run alone on the machine (24 December, 03:54 to 03:59 UTC); eight of them are new since 1.2, and each failed on the build before its mend.

## Known limits of 1.3
- Speed was measured without a graphics card and without a real phone, by a processor that draws everything. The flat map in the middle case takes 22 ms a frame while it is dragged and 20 while it is zoomed at 1440x900 (1.2: 21 and 19), and 17 and 17 at 390x844 (1.2: the same); the longest frames are 76 and 94 ms (1.2: 64 and 89).
- A map at rest after a new year, flat, all four layers, each year set from five years earlier, two runs: desk 481 and 485 ms in the middle case, 966 and 1,015 at worst (1750); 1.2 had 367 and 364, 764 and 818. Phone 317 and 397, 400 and 681 at worst; 1.2 had 265 and 281, 315 and 515. That is the price of letting stand what stands. While the slider moves, the map does not wait for it.
- The raised map with motion off, one year on: 2,841 ms to rest on the desk and 957 on the phone, against 2,453 and 796 in 1.2.
- Guadeloupe has no name on the flat phone map in 1801, and in 1740 when the atlas is opened in that year. Saint-Domingue and Guadeloupe have no block in 1801 on any map, and that is right: no count was found within reach.
- Where a trade line crosses a line of people, which one lies on top depends on the years passed on the way.
- The map remembers 40 views and holds about 5,000 page elements for them.
- 59 of 211 doubtful numbers could not be held against their page, since it lies on a server that is closed to us; five whole books among them. They keep their mark. France's sugar sent on in 1788 (133,039,000 pounds) rests on three machine-read copies that differ, and says so.
- 18 of 957 figures and movements on the map, and 51 of 1,798 in all, were seen only in a search result. They carry a question mark and say so. Four of them rest on a wiki page and go when no better source opens: bermuda_bahamas/obs/019, flow_slave_trade/obs/079, taino_kalinago/obs/025, flow_sugar/obs/060.
- jamaica/obs/018 (1730) shows 7,648 white people, the sum of the printed parts, though the printed total fits 7,658; its caution says so. martinique_guadeloupe/obs/025 (1710) stands for Guadeloupe, though the table takes in its small islands; its caution says so.
- Quotations on the mainland still carry marks of the scan at line breaks.
- The sugar works: a small open box at the south-east corner of the boiling house wall, a front leg that comes through one skirt, and a blurred side of the ripe cane from near. For the next build of the model.
- If the owner shares the atlas by a public link, the 3D model of the sugar works does not reach visitors: the host serves no .glb file there. To settle before such a link is made (`atlas/src/pages/SceneView.tsx`).

## Open
- Size of `public/data`: the test guards what a reader waits for: 1.45 MB for the files loaded at the start, 330 KB for the page of any one place (Jamaica has the largest), 8 MB in all without stories (6.04 now). Before a job runs into one of them, `verification: read_in_source` can be left out of every record, since only the exceptions need saying.
- `curation/facts-unjudged/`: California and New France, sorted but not yet read by a second judge. The other 68 mainland files are not started (`jobs/sort_hemisphere.js`). Not needed for milestones 1 to 6; the owner decides after M6.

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
