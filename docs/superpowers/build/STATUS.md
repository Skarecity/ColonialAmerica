# Build status, 24 December 2026

The look is settled: **Table** (`atlas/style-frames/table`). Two other looks were tried and dropped.

## Milestones
Every script is in `jobs/`; `@WORK@` in them stands for a working folder outside the repository. `contract.md` says which file belongs to which job.
| Milestone | Job | State at 08:49 UTC, 24 December |
|---|---|---|
| M1 The real app in the Table look, 1788 | `a_map.js`, `k_mapreview.js`, `q_secondlook.js` | second look: 15 of 15 points closed or measured, its three last points mended |
| M2 Slider 1492 to 1804 and the layers | `b_layers.js`, `j_mend.js` | reviewed and mended |
| M3 Sugar and slave-trade routes over time | `c_trade.js`, `i_sugar.js` | reviewed; yearly British sugar 1699 to 1775 passed its second look |
| M4 Full pages: Barbados, Saint-Domingue, Kalinago | `d_page.js`, `f_stories.js` | reviewed; wars of 1799 to 1803 added to Saint-Domingue and passed |
| M5 The Barbados sugar works in 3D | `e_scene.js` | sheet, viewer and model passed their reviews; on the page of Barbados. The .blend file is not kept here: `blender/scenes/barbados_sugar_works.py` makes it again |
| Data: second reader, fact check | `g_data.js`, `m_facts.js`, `n_facts_mend.js` | 120 claims drawn by a fixed seed: 89 supported, 25 worded too strongly, 2 not supported, 4 not opened; all 31 mended and looked at twice |
| M6 Audit; then the owner decides about the rest of the hemisphere | `h_audit_facts.js`, `u_mend.js`, `s_years.js`, `v_chapter.js`, `h_audit_lists.js`, `x_mapsmall.js`, `h_audit_use.js`, `y_scans.js`, `z_eyes.js`, `aa_eyes_mend.js` | reading done: 2,224 statements held against their sources by eleven readers, 1,787 hold as they stand; 175 important and 176 minor points, most of them figures drawn over years they cannot speak for, and wordings stronger than the source. All mended and looked at twice: the words by dossier (`u_mend.js`), the years by rule (`s_years.js`, `curation/breaks.json`), what was left between them (`z_left.js`), the page so that the chapter of the chosen year comes first (`v_chapter.js`). After release 1.1: the lists of the place pages, 1,125 entries that nobody had read (`h_audit_lists.js`); the audit of use, 11 points, all mended (`h_audit_use.js`); what stands on the map stays where it is (`x_mapsmall.js`, point 0); 211 doubtful numbers held against pictures of their pages (`y_scans.js`). Left: the last pair of eyes on candidate 1.3 (`z_eyes.js`) |

A release is built from a commit, never from the working folder.

## Releases
| Release | Commit | State |
|---|---|---|
| 1 | ad85dc5 | 23 December |
| 1.1 | fd8b93a | on the owner's page since 23 December, 23:29 UTC |
| 1.2 | 6c9f74f | on the owner's page from 24 December, 02:22 to 08:51 UTC (version 1798078973-1b84) |
| 1.3, first candidate | 1acd0e5 | turned down on 24 December: on a phone the open place could lose its name, and the last reader found 6 important and 6 minor points (`z_eyes.js`) |
| 1.3, second candidate | 1aac108 | withdrawn within the hour: a table added in that commit hid the short names of places ("Santo Domingo (Hispaniola)" on the map); a test holds them now |
| 1.3, third candidate | 357fb05 | on the owner's page from 24 December, 08:51 to 11:16 UTC (version 1798102296-0cd5) |
| 1.4 | 85d780e | on the owner's page from 24 December, 11:16 to 13:35 UTC (version 1798110966-80ea) |
| 1.5 | 305c53f | on the owner's page from 24 December, 13:35 to 16:08 UTC |
| 1.6 | 66a2b9c | on the owner's page since 24 December, 16:08 UTC (version 1798128494-52b1) |

New in 1.3:
- What stands on the map stays where it is when the year changes. Moved over 16 steps of a year around 1784 (blocks, names), 1.2 and now: desk 76, 91 and 8, 27; phone 84, 95 and 33, 49 raised, 72, 92 and 38, 52 flat. In the first candidate less moved on the phone (27, 39 and 14, 29): the rule that the open place and the great colonies keep their names comes before standing still.
- When the browser takes the graphics card away, the flat map comes with all its blocks and names. When no map can be drawn at all, its places come as a list, with a button to try again.
- One sugar figure for several islands sets out from one place, with a thin line from each of them.
- The open place stays in view beside a widened page. A choice in the search leads the cursor to the page, and closing the page leads it back.
- The head fits on screens from 320 px, and the line of counts ends before the buttons that move the years.
- Eight numbers were wrong and are mended after a look at the printed page: Barbados and Tortola sugar of 1788, people landed in Jamaica 1702 to 1725 and 1726 to 1750 with the shares sent on, Suriname coffee of 1775. The typed pages are in `research/pages`.
- "Not in this atlas yet" in place of "Not built yet".

New since the first candidate, for the points of the last reader (`z_eyes.js`, mended with `aa_eyes_mend.js` and by hand, each looked at by someone who did not make it):
- On the map the open place always has its name, no sign lies on a name, and a block that hides its place has a line to it. Saint-Domingue, Cuba and Jamaica had their names at all but one of the stops of the last walk (below).
- The Bahamas are told by their parts: New Providence, Eleuthera and the rest, each with who held it.
- The browser's Back leads from page to page and to the map, also from the sheet about a line, an event or a piece of ground. Before, one step back left the atlas.
- The key says what is on the map in the chosen year, and folds out no further than the row of years.
- A movement of goods or people is on the pages of both its ends. No page says that no record was found where the data have one for that place and year; what is left of this stands below.
- The Garifuna, the Kalinago, the Taíno, the Lucayan people, the Maroon towns and San Juan have figures under the names of islands: their own marks and pages now tell them. A group of islands without a figure of its own leads to those that have one (840 years of eight groups denied it before; the message of 22ea70a says ten, which is wrong).
- On a phone the key names the colour of ground that others held, in the years that have such ground, and the map says "Haiti" in 1804.

Tests of 357fb05: 1,590 unit and data tests pass, 1 is a note for later. All 56 browser tests pass in one run alone on the machine (24 December, 08:08 to 08:18 UTC). The test for the short names fails on 1aac108. A walk by someone who did not make it, 248 stops in one tab on phone and desk, raised and flat, with all layers, 1794 to 1804 among them: the open place always had its name and its sign, no sign lay on a name, no name or block on another, and every block on a strange island had its line. 144 pages at each of the two widths: nothing beyond the edge and no error.

New in 1.4: no sentence denies a record that the atlas has.
- `atlas/tests/unit/denials.test.tsx` asks every place, group and mark, the list of goods, the slider and the panel of the crossings, each denial against the records. Over every year from 1492 to 1804 it found 4,409 sentences on 48 places in 357fb05: 563 beside a record of the place itself, 3,371 beside one of a place within it, 475 beside a figure for it and others together. It finds none now. By itself it takes every seventh year for the pages; `DENIAL_YEARS=1` asks every year, in about five minutes.
- A group leads to the pages of the places in it that have a record for the year: main goods, trade, people, landings, who held it, work, daily life, ties, events. A mark whose own page has a figure says that figure, and for which year itself none was found.
- The page of the Lucayan people names the two estimates of people taken away, more than 40,000 and up to 15,000, as rival figures for the same raids that are never added up.
- No figure, block or sum changed: 5,244 dated or measured items were compared with 357fb05, and the marks of all 313 years. One figure speaks for fewer years: the 500 people of New Providence, 1672, stood for 1660 to 1665 too, before the first settlers of about 1666 (`curation/breaks.json`). Two notes on what we do not know denied a number that we have and name it now: 134 Native people in slavery in Suriname, 1684, and about 800 salt rakers on the Turks Islands, 1776.

Tests of 85d780e: 1,596 unit and data tests pass, 1 is a note for later. All 56 browser tests pass in one run (24 December, 10:44 to 10:55 UTC); it had the machine alone but for about a minute near its end, when a second program ran. On 86e4738, which differs from it only in the words of two parts of a page and in the semicolons of some lists, someone who did not make it pressed every link to a place within on 23 pages, 126 at 1440x900 and 126 at 390x844: each opened the page it names in the same year, and Back led back. They held 2,831 such leads against the page they lead to, every sixth year, and found the record there each time. No console error. On 85d780e they compared the words of all 144 pages, every sixth year, with 86e4738: 44 sentences on 6 places differ, and each is true. All 112 links of those six pages lead where they say, and Back leads back.
Left as it is: the page of Essequibo in 1762 says that the table has a record of only some of the people, where it could name the count itself (2,571).

New in 1.5: every figure of the place files stands on its page.
- 166 of 1,489 figures had no line with their number and source on any page in 1.4: prices of people, deaths at sea, sugar works, taxes, letters of freedom, houses, births and deaths. (The first count found 104: it looked for the number anywhere on the page.) Now it is none, and none is left out by name. They stand in short dated lists under People, Work, Trade and Rule from Europe, near the chosen year by the same rule as all others: the nearest within twelve years, never across a break, the rest under "At other times" with their own years.
- Deaths at sea open the page of the African homelands, and the lists of people landed from Africa lead there. Prices of people have their own heading, apart from goods. The DNA figure of Puerto Rico is told as a study of 2001.
- `atlas/tests/unit/every-figure.test.tsx` prints every page in the year of each of its figures and fails with the id of one that is missing. A figure left out on purpose would need its name and reason in `LEFT_OUT`; the list is empty.
- A card without a count of everyone names the count of some that it has: 800 salt rakers on the Turks Islands, 500 households in the city of Santo Domingo, the fighting men of the ceded islands.
- Four numbers that stood in our notes or in a book that we had read, while the page said that no record was found, are records now: Saint-Domingue 1802 (375,000) and 1803 (348,000), Santo Domingo 1802 (no more than 95,000), New Providence 1718 (200 inhabitants beside the pirates). So Saint-Domingue has a block on the map from 1802 to 1804, and Santo Domingo from 1801 to 1804; no other mark of the 313 years changed.
- No figure that was there changed. 14 records name the years that their own words give (cuba/obs/044, dutch_antilles/obs/019 to 025, flow_sugar/obs/061, 064 and 065, guianas/obs/033, jamaica/obs/055, suriname/obs/087); the message of da3d873 says eleven, which is wrong. Prices, works and taxes no longer speak across a break, and a figure for several years with a break among them is not carried back before its first year.

Tests of 305c53f: 1,600 unit and data tests pass, 1 is a note for later. All 56 browser tests pass in one run alone on the machine (24 December, 12:42 to 12:52 UTC). Someone who did not make it held all 170 labels of the lists and the four new records against their sources, and found on the two commits before it (da3d873, 95c79ca) two denied numbers and two chart lines that nobody recorded; all four are mended. On 305c53f they looked at all 144 pages at 1803 on phone and desk (nothing over the edge, no error), 37 links with Back and Forward, and the map of 1799 and 1801 to 1804. The lists were measured on 44 pages at 360, 390 and 1440 wide, on the working folder before da3d873.
Speed against 1.4, by script, style and layout time without a graphics card: one year on with a long page open shows no steady difference (129 to 221 ms then, 131 to 221 now; the African homelands on the phone 129 and 155, measured once). Opening a long page takes slightly longer, 2 to 9 ms more on the desk and 5 to 21 on the phone, for 130 to 240 more elements. Making the folded rows only when they are opened was tried and gained nothing clear.

New in 1.6:
- No line of a chart runs through a break. Eight did: Guadeloupe 1790 to 1802 and 1804 (three), Cayenne 1749 to 1765 and 1789 to 1817, Jamaica 1655 to 1658 and 1670 (three). The charts have 511 lines, where they had 521; none is new. The other two ran to an upper limit (Santo Domingo 1509 to 1518, Cuba 1763 to 1774).
- 20 records whose sources give a limit ("did not exceed", "fewer than") are marked with `limit` in `curation/facts` and told as "at most" on the map, the short card, the page, its chart and in the list of sources: Santo Domingo 1802, at most 95,000, and Cuba 1763, at most 32,000 enslaved people, were plain estimates on the map before. What is left when a limit is taken off a total is "at least". `curation/RULES.md` says what is a limit and what is not.
- Not in it: event years on the phone. Built in 02e6c2c, taken back in 66a2b9c; why stands under the known limits.

Tests of 66a2b9c, whose code, data and tests are those of de52259: 1,603 unit and data tests pass, 1 is a note for later. All 56 browser tests pass in one run with no other browser or build beside it (24 December, 15:35 to 15:46 UTC). Someone who did not make it held the 19 limits of d451c27 against their evidence and looked through the texts of 1,520 records for others, which gave the 20th (santo_domingo/obs/052); saw 144 pages at three sizes; and saw the four mends of de52259 in the built pages. The map stands as in d451c27 in 25 views on the flat phone map and 8 on the raised desk map. The main session compared the data with 1.5 value by value: ten chart lines gone, none new, two texts changed, no number gone or changed.
Speed against 1.5, on the phone size with Events on, without a graphics card, on a quiet machine: from a new year to the resting map 199 to 207 ms in the middle then and 202 to 203 now on the flat map, 752 and 757 on the raised one. Not checked: a real phone, a machine with a graphics card.

## Known limits of 1.6
- After a link to another page, Back brings the right page and year but its top, not the line where the reader was. It was so in 1.4; the new link to the deaths at sea stands deep in long pages, so it will be felt more. On a phone that link arrives with the heading "Deaths at sea" just below the screen.
- 206 older figures, most of them Jamaica's yearly customs lists, stand in a table or a fold that opens with a press. They were there before.
- Speed was measured without a graphics card and without a real phone, by a processor that draws everything. The flat map in the middle case takes 19 to 21 ms a frame while it is dragged and 18 to 20 while it is zoomed at 1440x900 (1.2: 17, and 17 to 18), so dragging is 2 to 4 ms a frame slower; it takes 17 and 17 at 390x844, as in 1.2. The longest frames are 76 and 83 ms (1.2: 123 and 101).
- The flat map comes to rest after a new year, with all layers on, in 283 ms in the middle of 17 years at 1440x900 and 231 at 390x844; the longest took 481 and 364 (1.2: 354 and 265, the longest 651 and 332). On a phone the longest is 32 ms longer than in 1.2; the cause was not looked for.
- On a phone some blocks stand with their line but without a name, for example Santo Domingo and Puerto Rico in 1777; there are about as many as in 1.2. The years on trade lines stay all the same, since they say which year a line is from. At 360x640 the word "Haiti" may find no room beside the name of Saint-Domingue in 1804; the key names the colour. Where two lines of goods leave the French islands together, "French Caribbean" can stand on the map twice, one above the other (Saint-Domingue 1777).
- One stop breaks the rule for the great colonies: Trinidad 1779 on the phone, raised, with all four layers. The ground of Saint-Domingue lies at the left edge of the window; its block and line are there, its name is not. Demerara has no sign before 1745, when it was founded.
- The open place has its name about 0.8 seconds after its page opens, and 1.2 on a machine four times slower: the map flies there first.
- A sentence of a small place may stand beside a record of the wider place, in 17,932 cases, before and now: "no record found" for Nevis, where the Leeward Islands have one. That is right, since such a record is not of Nevis alone, and the head of the page leads there. St Martin has no such link: it was divided between two nations.
- A place that is closed at once leaves one step Forward. Going Forward to a sheet about a line, an event or a piece of ground shows the map, since the address does not say what the sheet was about. All tests ran in Chromium; Safari and Firefox are untested.
- On a low screen (844x390) with all four layers on, the key covers a part of the Search button.
- Six unit tests come near their limit of 5 seconds when other work loads the machine; alone they all pass.
- The raised map with motion off, one year on: 2,841 ms to rest on the desk and 957 on the phone, against 2,453 and 796 in 1.2. That was measured on the first candidate. On 357fb05 the raised map was not measured to the end: one round on the desk, all layers, had a longest rest of 3,039 ms (1.2: 2,868).
- Guadeloupe has no name on the flat phone map in 1740 when the atlas is opened in that year; after a walk through the years it has one. Saint-Domingue and Guadeloupe have no block in 1801 on any map, and that is right: their figures of 1802 come after a break (Leclerc's army; slavery restored), and those of 1789 and 1790 before one.
- With all layers on, the event sign of 1780, which belongs to Barbados, covers St Lucia and the end of its line in 1783 on the desk.
- On a phone with Events on, few events of the chosen year have a sign with their year; the others have a white square: 6 of 34 have it from 1791 to 1804 on the flat map, 5 on the raised one. The desk is right. Two ways were tried and taken back:
  - Room for them before the lesser islands: 21 of 34 flat and 24 raised, but Saint-Domingue lost its name at Grenada in 1795.
  - Room for them after everything else stands, up to 115 pixels from their place (02e6c2c): 20 of 34 flat and 19 raised, and no name lost, but many could be read as another island's event, such as Jamaica's of 1795 and 1796 on the north shore of Saint-Domingue. With a rule that no sign may stand nearer to another place's shore, mark or line than to its own, nor beside another place's name or block, 8 and 6 were left. So on a phone there is no room for signs at the whole view. A next try needs another form, for example a list of the year's events under the map.
- On a phone a press on such a square can open the place under it instead of the event, as in 1.5: 7 of 21 events pressed on the flat map, in seven years from 1763 to 1804, and 2 of 9 on the raised one, in three years, did not open, all of them squares. A sign with its year always told its event.
- Where a trade line crosses a line of people, which one lies on top depends on the years passed on the way.
- The map remembers 40 views and holds about 5,000 page elements for them.
- 59 of 211 doubtful numbers could not be held against their page, since it lies on a server that is closed to us; five whole books among them. They keep their mark. France's sugar sent on in 1788 (133,039,000 pounds) rests on three machine-read copies that differ, and says so.
- 18 of 957 figures and movements on the map, and 51 of 1,798 in all, were seen only in a search result. They carry a question mark and say so. Four of them rest on a wiki page and go when no better source opens: bermuda_bahamas/obs/019, flow_slave_trade/obs/079, taino_kalinago/obs/025, flow_sugar/obs/060.
- jamaica/obs/018 (1730) shows 7,648 white people, the sum of the printed parts, though the printed total fits 7,658; its caution says so. martinique_guadeloupe/obs/025 (1710) stands for Guadeloupe, though the table takes in its small islands; its caution says so.
- Quotations on the mainland still carry marks of the scan at line breaks.
- The sugar works: a small open box at the south-east corner of the boiling house wall, a front leg that comes through one skirt, and a blurred side of the ripe cane from near. For the next build of the model.
- If the owner shares the atlas by a public link, the 3D model of the sugar works does not reach visitors: the host serves no .glb file there. To settle before such a link is made (`atlas/src/pages/SceneView.tsx`).

## Next, in this order
Nothing starts before the owner has answered.
1. Back to the line where the reader was, not to the top of the page.
2. "Deaths at sea" in the first screen on a phone.
3. The events of the chosen year on a phone: a press on a white square opens the event, not the place under it, and a form that tells the year of each without a sign on the map (see the known limits).

## Open
- Size of `public/data`: the test guards what a reader waits for: 1.45 MB for the files loaded at the start, 330 KB for the page of any one place (Jamaica has the largest), 8 MB in all without stories (6.4 now). Before a job runs into one of them, `verification: read_in_source` can be left out of every record, since only the exceptions need saying.
- `curation/facts-unjudged/`: California and New France, sorted but not yet read by a second judge. The other 68 mainland files are not started (`jobs/sort_hemisphere.js`). Not needed for milestones 1 to 6; the owner decides after M6.
- The unit test "gives a new place its block on the way when a year comes every 167 ms" (`atlas/tests/unit/pins-years.test.ts`) takes 3.1 s alone and went over its limit of 5 s once, at 5.17 s, on a loaded machine. Whoever next works on that file gives that one test a longer limit of its own.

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
