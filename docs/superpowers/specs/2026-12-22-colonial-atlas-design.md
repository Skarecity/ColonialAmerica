# The Colonial Americas, 1492–1804: an interactive atlas

**Status:** proposal, waiting for approval. Nothing has been built. An independent reviewer checked it against the
research files; its corrections are included.
Lines marked **(my call)** are choices made for you to correct.

## 1. What this is for

You are reading deeply in colonial American history and want to *see* it: every colony from Hudson Bay to Chile, how
people lived and worked, who they were, how Europeans, Africans and Native peoples dealt with one another, what moved
between colonies, and what tied each to its mother country, all changing over time. The result should be beautiful,
and accurate enough to trust beside the books.

It succeeds if you can pick any place and year and answer: who lived here, who really held the land, what was the work
and who was made to do it, where did the goods go, who profited, and how do we know?

### Goals
1. Every colony and every major Native nation is a place you can enter, with equal standing on the map.
2. Trade is visible as a system: colony to colony, Africa to the Americas, and out to Europe and Asia.
3. Every number and quotation opens to its source, and shows how sure we are.
4. It rewards both wandering and following a thread.

### Not included
Accounts, comments, a game, the period after 1804, and full texts of books. No commercial use (see section 8).

**Who it is for (my call):** you first. Each stage opens as a private page that only you can see. Putting it on the
public web later is a separate decision, with its own checks on licences and on images of Native nations.

### What would make it a failure, even if it works
- Native land drawn as empty, or as belonging to whoever claimed it.
- An invented number, or an estimate dressed as a count.
- Slavery as decoration, or as one more commodity beside sugar and cod.
- Sepia nostalgia.

## 2. What the research found

117 research agents produced 94 dossiers: 54 colonies, 12 Native and African peoples, 11 trade flows, 11 themes and
6 collections of first-person testimony. They hold 12,137 facts. 94.7% carry a passage a script found in one of 1,340
opened texts; the rest are labelled as search results or general knowledge. Independent fact-checkers logged 793
findings and corrected the dossiers.

Seven findings shape the design:

| Finding | What the atlas does |
|---|---|
| Claimed land was mostly not held land. The Mapuche, Comanche, Haudenosaunee and others set the terms well into the 1700s. | Land actually *held* and land only *claimed* are separate layers that look different |
| Colonies fed each other. Mexican silver paid for Havana; New England's worst cod fed enslaved people. | Colony-to-colony routes are as prominent as Atlantic ones |
| About 7.3 million enslaved Africans were landed by 1800, against 1.5–2.6 million Europeans who crossed. | Arrivals always share one scale |
| Arrivals hid death. Barbados: about 457,600 Africans landed by 1775; 68,548 enslaved people counted in 1773. Part of the gap is death and part is resale to other colonies. | Arrivals are always shown beside the people counted, with that caution |
| The 1492 population is unknown: 8.4 to 112 million. | A band with named authors, never one number |
| Many standard figures are formulas, not counts. | Counted, estimated and modelled look different everywhere |
| Smuggling ran through every empire and was rarely measured. | Drawn as unknown, never as zero |

The European figure rests on search results with different end dates, so it stays a range until the books are opened.

**How far the evidence reaches.** This is the plan's main constraint. Out of 54 colonies, with a figure within 12 years:

| | 1600 | 1650 | 1700 | 1750 | 1775 | 1788 | 1800 |
|---|---|---|---|---|---|---|---|
| Any population figure | 15 | 21 | 38 | 39 | 46 | 51 | 39 |
| A total | 6 | 13 | 24 | 24 | 36 | 44 | 32 |
| Native, European and African figures together | 1 | 1 | 2 | 3 | 9 | 12 | 10 |

Trade is similar: about four in five good-and-route pairs have a single date. No dossier gives one Caribbean island's
sugar shipments between 1730 and 1767, though the British islands' combined total is known for every year from 1699 to
1775. So the atlas must show gaps honestly, and the build includes more research to close the
ones that matter most.

## 3. Approaches

**A. A 3D atlas in the browser (recommended).** A sculpted relief map of the hemisphere made in Blender, with live
routes, charts and pages over it. Opens from a link on any computer. Blender gives it depth; the browser keeps text,
charts and sources sharp. *Cost:* less cinematic than a game, and scenes must stay light.

**B. A desktop app in a game engine (Unity or Unreal).** The most cinematic, with worlds you could walk through.
*Cost:* it is poor at what you asked for most: dense text, charts, sources and comparison. Every person must install it,
and far more effort goes into scenery than history.

**C. A flat, illustrated web atlas.** Fast, very readable and the quickest to finish.
*Cost:* it would inform you without the visual impact you asked for.

A borrows C's clarity for its pages and spends 3D only where it teaches something: the map and the scenes.

## 4. What you will see

### The map (home)
```
+--------------------------------------------------------------------------------+
|  1788        [Land] [People] [Trade] [Events]                  search   sources |
|                                                                                |
|      Cree · HBC posts                                              London  o    |
|         Haudenosaunee   ~~cod~~>                              Seville o         |
|   Comanche    Virginia - - tobacco - ->                                         |
|      Mexico City ~~silver~~> Havana ====>                                       |
|                  Saint-Domingue ====sugar====>            Ouidah o              |
|            Quito                     <==== captives ====        Luanda o        |
|              Lima  Potosi ~~silver~~>   Salvador                                |
|   to Manila <~~                                                                 |
|                 Mapuche | Chile      Buenos Aires                               |
|--------------------------------------------------------------------------------|
|  1492 ....:....|....:....|....:....|....:....|....:..[#].:.... 1804      play  |
|  evidence:  . . .  : : :  : : | | |  | | | # # #  # # # # # #                  |
+--------------------------------------------------------------------------------+
```
- A flat relief map, slightly tilted, not a globe **(my call)**: on a globe you can never see Potosí, Seville, Luanda
  and Manila at once. You zoom from hemisphere to region to place; the Caribbean gets its own enlarged view.
- The year slider moves everything. A strip beneath shows how much evidence exists for each period.
- **When a year has no record:** the nearest dated figure within 12 years appears faded, with its own year printed on it.
  Beyond that the space says "no record found". A route we know existed but cannot measure is a thin dashed line.
- **Land:** who held what, who claimed it, and named Native nations throughout, with towns and forts as points.
- **People:** dots for Native, African, European and mixed populations. Where the evidence is a range, the dots blur.
- **Trade:** one good at a time, or all together. Width is volume. Resold goods are a second leg, never added twice.
- **Events:** risings, wars, treaties, epidemics, and places changing hands.

### A colony
Clicking a colony opens its page over the map, tied to the same year:
```
+-- BARBADOS ------------------------------------------------ 1680 ---- compare --+
|  [ 3D scene: a sugar works, cane, windmill, boiling house, quarters ]           |
|  In 25 years sugar turned an island of small farms into one with an African...  |
|------------------------------------------------------------------------------- |
|  PEOPLE           WORK & CROPS        A DAY HERE         WHO HELD POWER         |
|  chart by group   sugar, rum, cotton  food, housing,     planters, assembly,    |
|  arrivals beside  who did the work    hours, worship     servants, the enslaved |
|  people counted   and on what terms                      (relations diagram)    |
|  TRADE IN & OUT   ENGLAND             VOICES             TIMELINE               |
|  ribbons: to and  rule, tax, trade    people who were    1627 ... 1661 slave    |
|  from each place  law, defence        there, with who    code ... 1807          |
|                                       wrote it down                             |
|------------------------------------------------------------------------------- |
|  What we don't know · Where historians disagree · Sources                       |
+--------------------------------------------------------------------------------+
```
The **relations diagram** answers your question about whites, Blacks and Natives directly. It names the actual parties
(Powhatan, Pamunkey, servants, enslaved Africans, planters, Crown), joins them with ties such as alliance, trade,
tribute, forced labour, enslavement, war, treaty, flight and land loss, and changes with the year. Each tie opens to its
evidence. Early years are thin (the middle colony has three active ties in 1750 and none in 1600), so this is a
priority for further research.

### A nation
Native nations get the same page design and depth of care: homeland, politics, economy, diplomacy, losses, movement and
survival to the present. Maroon societies and the African states captives came from get pages too. Smaller nations with
only a few records get a short card that says so, instead of a padded page.

### Follow a good
Pick silver, sugar, tobacco, furs, cod, rice, indigo, cochineal, cacao, coffee, cotton, hides or manufactures. See where
it was made, by whom, where it went, who profited, and how the centre moved over three centuries. The slave trade has
its own view, about people: ocean crossings, deaths at sea, onward sale, and testimony. Crossings start from African
regions, as the records do, not from single ports. Linking each region to each colony by period needs a finer
SlaveVoyages query. If that fails, the crossing is drawn as two halves and says why.

### Compare
Two to four places side by side; eight working days; free people of colour as a share of everyone; and slave law, with
nine questions put to eight legal systems.

### Journeys
Eight guided threads of 8–12 stops **(my call on the list)**: Silver's road · Sugar and its dead · From an African town
to an American field · The Covenant Chain · The border Spain could not cross · Cod to cane · Who could become free? ·
Haiti.

### Evidence, everywhere
Any figure or quotation opens a drawer with the passage, the source, who recorded it, how sure we are, and any dispute.
Doubted speeches (Boukman, Logan, Powhatan to Smith) carry the doubt beside the words.

## 5. The model behind it

**Kinds of number.** *Counted* (a census, customs book or register): solid. *Estimated* (a contemporary or a historian):
hatched, with its range, or marked "no range given". *Modelled* (calculated from a rule, by us or by others, including
SlaveVoyages and the fixed percentages in early US figures): dashed, naming whose model it is. Most of the 5,295 figures
are not yet sorted this way, so that is a Stage 0 job.

**Assumptions.** You asked for assumptions built from primary sources. Each one gets a number, a plain statement, the
passage behind it and a test, in one public list. Rules:
- Join two counts only if they counted the same thing over the same area; otherwise show separate points.
- Fill a gap between comparable counts of up to 30 years with a dashed line. Never extend past the evidence.
- Never mix tributaries, households or fighting men with people. Convert only with a stated multiplier, as a range.
- Convert weights only where the source's unit is known. Never put different currencies on one axis.

**Trade.** Each flow records good, origin, destination, years, amount or range, original unit, legal or smuggled, who did
the work, first shipment or resale, and an *overlap group*, so the same silver, captives or tobacco is never added twice.
Amounts are drawn in 25-year steps, with yearly runs where they exist (British sugar 1699–1775, Carolina rice 1698–1774,
Oaxaca cochineal 1758–1819).

**Land.** No dataset covers the whole hemisphere and period. HGIS de las Indias is strong for Spanish America in
1701–1808 and will be used if its licence is confirmed. For the rest we build our own dated table of who held what.
- Three levels: *documented* (a town, fort, treaty or survey), *inferred* (soft-edged, labelled approximate, listing the
  evidence) and *claimed* (dashed). Native homelands will mostly be inferred. None is drawn with a hard edge.
- Modern scholarly maps are used to check ours, never traced.
- 95 of the 162 land transfers rest on general knowledge. None is drawn until it has a source. Key dates: 1492, 1550, 1600, 1650, 1700, 1713, 1750,
1763, 1783, 1804, plus individual changes of hands between them.

**Chart rules.** The fact-checkers listed what is safe to chart, safe with a warning, and not chartable. Those lists
become rules the build enforces: a banned series cannot be drawn.

**Places.** Dossiers that cover several places are split on the map (Puerto Rico and Trinidad, Curaçao and St Eustatius,
the Leewards, and others), giving about 70 colonial places and about 45 named nations on the map. Full pages: 54
colonies and 12 peoples. The rest get cards. Regional figures (Chesapeake,
Carolinas and Georgia, Dutch Guianas) stay regional.

## 6. Look and scenes

**Look.** Yours to decide, so the first thing built is three style frames of one view (the Caribbean in 1788, our best-documented moment) using
real data. My starting pick: a dark, sculpted relief table lit from one side, with trade as fine lines of light and clean
modern type. No parchment.

**Scenes.** Fourteen to start **(my call)**: Potosí · a Barbados sugar works · Le Cap, Saint-Domingue · Mexico City on
its lake · a Chesapeake tobacco quarter · a Haudenosaunee longhouse town · a Newfoundland fishing stage · Montreal at
the fur fair · New Amsterdam · a Carolina rice field · Salvador's harbour · Ouro Preto · a Guaraní mission · a Saramaka
village. Other places use period maps and pictures.
- Every scene starts from a sheet listing the evidence for each building, tool, crop and boat, and says what was guessed.
- Scenes show places and work, not suffering as spectacle. No invented portraits of real people.
- Blender runs in this workspace without your computer. The `.blend` files go in the repository, so you can open and
  change them in your own Blender.

**Period images** are used only once the holder's own page has been opened and allows it. An old picture is out of
copyright, but its scan may not be. Each shows maker, date, and whether the maker was ever there. Images of torture,
burial or sacred things sit behind a warning. Twelve places have no picture yet, so every page must also look finished
without one.

## 7. How it gets made

**Technology (my calls).** TypeScript, React and Vite; Three.js for the map and scenes; D3 for projection and charts.
Data is compiled from the dossiers into small files at build time, with no server. Relief comes from public elevation
tiles and Natural Earth; both downloaded successfully while planning. Historical water, such as Lake Texcoco, is added by hand.

**Quality bar.** First view within 5 seconds on ordinary broadband; smooth on a recent laptop; works on a tablet; a
simpler 2D map on phones. Keyboard use, reduced motion, colour-blind-safe colours, and a table behind every chart.

**Agents.** As you asked, an orchestrator hands out many small jobs. Each has one deliverable, one maker, automatic
checks, and a separate reviewer who did not make it. No agent marks its own work.

| Stage | Small jobs | Done when |
|---|---|---|
| 0. Foundations | Apply the open corrections in the reviews; sort every figure as counted, estimated or modelled; source the land transfers; confirm licences; compile data and chart rules | Every chartable value has a source and a kind; totals reconcile; no double counting |
| 1. One region, finished | Fill the Caribbean's gaps (sugar 1700–1770, people about 1750, early relations); three style frames; then the Caribbean 1625–1804: Barbados, Saint-Domingue and Kalinago pages, sugar and slave trade routes, one scene | **You use it and approve the look and feel** |
| 2. The hemisphere | One gap-filling agent per region; relief map, land, people, events and time slider everywhere | Every year shows what is documented, and says plainly what is not |
| 3. Every place | One agent per colony and nation page, one reviewer per region | All pages complete, with gaps stated |
| 4. The system | One agent per good; compare views; slave law; assumptions list | Flows reconcile with the source tables |
| 5. Scenes and journeys | One agent per scene and per journey | Each scene matches its evidence sheet |
| 6. Final audit | Fresh fact-checkers sample every section; accessibility; speed | No unsupported claim found in the sample |

Stage 1 is the gate: nothing scales up until you have used a finished piece and said yes.

**Scale.** The research took 117 agents and about 28 million tokens. The whole build is likely to need more than that.
Each stage ends with something usable, so you can stop, change direction or slow down after any of them.

## 8. Limits and risks

- **Missing voices.** We found no enslaved Native person speaking in their own words. From sugar and rice field workers
  there is almost nothing: the main exception is the terms set in 1789 by the enslaved people of Engenho Santana, a
  sugar estate in Bahia. The atlas says so where it matters.
- **Gaps may stay gaps.** More research will help, but some figures were never recorded or sit in archives we can't open.
- **Thin places.** Quito, Hudson's Bay, Delaware's Black population, Santo Domingo 1606–1718, Brazil by captaincy before
  1776, and Native populations nearly everywhere are ranges or gaps.
- **African arrivals in Spanish South America** are undercounted: most came through other ports.
- **Modern scholarship** was mostly read as abstracts and search results, because key books are not open. If you own
  any (Cook, Denevan, Schwartz, Eltis and Richardson, TePaske and Brown, Bakewell), figures from them would fill real gaps.
- **Licences.** SlaveVoyages is free for non-commercial use with credit, so this project is assumed to be non-commercial.
  Quotations from modern editions, and map data from others, need their terms confirmed before release.
- **Public repository.** Everything pushed is visible to anyone. Before any public release,
  the Native nations shown should be consulted. That is a step for people, not agents.

## 9. Left to the builder
File layout, component design, exact chart types, compression, animation timing, test structure, and the wording of
labels, within the rules above.
