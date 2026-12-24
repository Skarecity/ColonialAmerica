# How to sort a figure

Each observation and flow gets one entry in `curation/facts/<dossier>.json`; copy the shape of `barbados.json`. The closed lists are in `rules.json`. Check your file with `npx vitest run tests/data/facts.test.ts` in `atlas/`.

First read the item's note and evidence, the dossier's `disputes`, and the `trust` text for your batch in `research/reviews/_run_*.json`. The reviewers' safe, warning and "do not chart" lists are binding; `binding` in `rules.json` holds only those that name single items. There, `own_page` means sort the item `ok` or `warn`, never `never`: the atlas shows it on its place's page and keeps it off the map of flows (jamaica/flw/008).

**When in doubt, make the weaker claim:** `estimated`, not `counted`; `warn`, not `ok`; part of the place, not all of it; no weight; the same goods, not different goods. If nothing on a list fits, use the nearest weaker entry and report it. Never invent a name or a number, or change a dossier.

## Every item

**kind.** Ask how the number was first made, not who printed it.

- `counted`: a census, tax list, customs book or register, even a bad one (barbados/obs/017).
- `estimated`: anyone's judgement: round numbers, averages told second hand, a count with a guess added (barbados/obs/041). So is a table that names no census, list, return or register behind its numbers, however exact they look, unless another source that we have read names the count (saint_domingue/obs/008). A table that calls its numbers official (martinique_guadeloupe/obs/014), or notes for one year that no return survives (puerto_rico_trinidad/obs/058), was made from returns and is `counted`.
- `modelled`: worked out by a rule from other evidence. A fixed multiplier makes a model (jamaica/obs/022, servants times three). Name whoever did it, from `models`; our own sums are "This atlas" (barbados/obs/054). If the name is not listed, use `estimated` and `warn`, and say in the `why` who multiplied what. SlaveVoyages figures are always modelled, model "SlaveVoyages".
- A figure made from two kinds takes the weaker one. Adding up printed parts changes nothing.

**rule.**

- `ok`: read in the source, and no note, dispute or reviewer doubts it.
- `warn`: usable, but a reader could be misled: people left out, a disputed number, one writer's reckoning, an odd year, goods missing. Anything not `read_in_source` is `warn` at best. **An observation that is an average or total of several years is always `warn`, and the `why` gives the years** (barbados/obs/042). Often only the note says so (cuba/obs/030).
- `never`: kept out of the atlas. For a number the notes or reviewers reject (santo_domingo/obs/003), or one that `binding` drops for a better witness (cuba/flw/009). The same figure in two dossiers is no reason: sort both alike and give both one `overlap`.

**Who read it.** The item's `verification` decides what a reader may see, and `tests/data/verification.test.ts` holds us to it.

- `recalled`: from memory. **An item marked `recalled` never carries a figure to the reader**, neither as a number on the map, a chart or a card, nor inside a text. Open a source, read the number there and cite it; or sort the item `never`, take the number out of every text, and say in words that we have not opened a source for one. The same holds for the `recalled_part` of an item that was read: a number there says in the same sentence where we read it ("Jameson puts the garrison at fifty or sixty men"), or it goes. It holds for a dossier's `disputes` and `gaps` too.
- `search_snippet`: seen only in a search result, a summary or another writer's book. The number may be shown, but its `why` or its `text` says so in plain words, and so does every dispute or gap that repeats it. The compiler marks it `unread`, and the map draws it with a mark of its own.

**why.** One plain sentence for a reader who has not seen the source: what is wrong, and which way it pushes the number if known. "The governor who sent the list thought the true number was 68,000." No item ids, no "see disputes". Empty when the rule is `ok`. You may add `text`, up to 240 characters, where the note will not do for readers.

**unit.** Leave it out if the dossier's unit is in `units` or `aliases`. Otherwise give the normal name, or build on listed units: `thousand lb`, `reales per lb`, `people in the period` (a total of several years, for observations). Do not convert the number. The first measure in the dossier's wording decides: `chests of forty arrobas` are chests, so `chests of 40 Portuguese arrobas`, never `Portuguese arrobas`. Your unit may do two things only:

- *Say whose it is.* Bare `lb`, `cwt` and `tons of 2,240 lb` mean English weights, so they are allowed only where every source is English or American (`english` in `rules.json`). Elsewhere name the nation: dutch_antilles/flw/008 says `lb` but comes from Dutch lists, so `Dutch lb`. If you cannot tell, `lb, nation not stated`. The same goes for livres and pesos. Never turn colonial money into sterling.
- *Add a weight the source gives.* Never turn casks into tonnes, or one kind of measure into another.

## Observations

**place.** The smallest place in `places.json` that holds everything counted. leeward_islands/obs/048 is `nevis`; four islands together are `leeward_islands`.

**scope.** What part of that place and group was counted, without years: `whole`, or one of the two forms below. A careless `whole` draws a false line.

- `only …`: a part, in the same words each time: `only to Great Britain`, `only the port of London`.
- `with …`: more than the place: martinique_guadeloupe/obs/064 is `guadeloupe`, `with Marie-Galante, La Désirade, Les Saintes and part of St Martin`.

**basis.** `people` where the number stands for every person in the group, counted or estimated (barbados/obs/002). Men able to fight are `fighting_men`; tributaries, tithables and taxables are `tributaries`; vecinos, families and hearths are `households`. Never multiply them up. Goods, money, ships and shares of trade are `not_people`.

**series.** One name from `series`. For goods, join a product to an act: `sugar_exported`, `rice_price`, `silver_made`. Exports counted where they landed are still `exported` from the colony. `population` is people alive at one time: never births, burials or deaths, and never one trade or class (`servants`, `soldiers`, `landowners`).

**alone.** Write `"alone": true` where a reviewer or note says not to draw a line to or from the figure (barbados/obs/023; saint_domingue/obs/024).

**limit.** Write `"limit": "upper"` where the source gives the number as a limit: “did not exceed”, “fewer than”, “at most”, or a ceiling that somebody worked out (cuba/obs/011; santo_domingo/obs/061; taino_kalinago/obs/002). The atlas then says “at most” before it on the map, the card, the page and in the list of sources, and no line of a chart runs to or from it. A flow takes it too (cuba/flw/016). A count is never a limit. Leave it out where the limit is another writer's number, or only the top of a range (barbados/obs/004). Leave it out too where an old text says “up to” or “no more than” of a number that it gives as its own, as in “no more than 507” in a count and “hasta ciento y ochenta personas” (maroons/obs/002).

**overlap, draw.** Only for a count that is held twice, or that contains another. The name is `<series>-<place>-<year>`, and a word for the group or part where it needs one: `population-antigua-1774-european`. Every copy gets the same name, and one of them gets `"draw": true`, on the fuller item in the place's own dossier (maroons/obs/034 and suriname/obs/016). If the copy is in a dossier not sorted yet, mark `draw` on yours and list the copy in `overlaps.json`. Copies have the same `place`, `scope`, `basis` and `series`; if the number is the same too, also the same `kind`, `model` and `rule` (`alike` in `rules.json`). Two writers who disagree about one year are two witnesses, not copies: leave both without a name (ceded_islands/obs/034 and ceded_islands/obs/081).

**within.** The overlap name of a larger figure or flow that already counts some of these people or goods in some of the same years. A count may be one year off, and a count of people who lived in a place up to 24 years, because the map carries each of the two for up to twelve (see “The years in which a figure is drawn”). Where there are several, give a list, and **name each one yourself: a link never passes on to the next.** Use it for:

- a place inside a region that has its own figure, whatever scope the two share: Antigua's Europeans of 1774 are within `population-leeward_islands-1774-european`;
- a year or decade inside an average or total: jamaica/obs/065 is within `sugar_exported-jamaica-1772-average`;
- a figure that repeats a flow or part of one: jamaica/obs/045 is within `coffee-jamaica-england`;
- the same goods one step on: an export is within the crop it was made from, and within the import of the country that took it in;
- a part of a figure for the same place, where the scopes do not make that plain.

If two figures share only some of their goods or people, the one that covers more ground, or else more years, is the larger. **The exception: where neither holds the other and one is much the better witness, the better one is drawn and the other is named within it, even if it covers more ground.** Governor Hart's round average for Antigua (leeward_islands/obs/049) is within the customs officer's account (leeward_islands/obs/089), and Liverpool's 303,737 people landed across the West Indies are within better counts for single islands. A name without its year means every figure so named: flow_slave_trade/obs/040, a total for 1626 to 1800, is within `captives_shipped_on-west_indies`, one total for each 25 years.

**Awkward figures.** Prices, rates and shares are drawn as points. `law`, `daily_life` and `one_case` appear in words only and may keep the dossier's unit; use them when no listed unit fits.

- Price: `…_price`, `captive_price` or `servant_price`, in a unit such as `pounds sterling per person`.
- Rate or share: `rate_of_people`, `share_of_people`, `share_of_trade`, `money_per_head`. Say in the scope what it is a share of.
- Fines, lashes, ages, legal hours: `law`, what was ordered, not what was done (law_of_slavery_race/obs/008).
- Hours, rations, rooms, distances: `daily_life` (daily_life_compared/obs/001).
- One family, estate, raid, ransom or payment: `one_case`, never the whole colony (rebellions_wars/obs/046).
- A map, book or database: `about_a_source`, rule `never` (prior_art/obs/004).
- Labour drafts such as the mita: `draft_quota`, men owed, not men at work (andean_peoples/obs/020).
- Contracts to bring captives: `captives_promised`. Piezas are units of labour, not people (flow_slave_trade/obs/072).

## Flows

**good.** What moved, from `goods`. People sold are `captives` or `native_captives`; people moved by force but not sold are `deported`; everyone else is `migrants`. The rest is `other`.

**per.** `year` for a yearly amount, an average, or one whole year's trade. `period` for a total of several years. `once` for one voyage, raid or shipment.

**leg.** `first`: from where the goods were made, or from Africa. `resale`: goods sold on by whoever received them (flow_sugar/flw/007). `onward`: people sold on to another colony (flow_slave_trade/flw/003).

**legal.** `recorded`: in a customs book, tax list or eyewitness report, or a movement nobody forbade. `smuggled`: hidden trade alone (martinique_guadeloupe/flw/011). `mixed`: an estimate of everything; all SlaveVoyages flows are `mixed`.

**overlap.** `<good>-<from>-<to>`, with the dossier's place ids: `sugar-barbados-england` (`england` stands for Great Britain). The whole of a trade gets this plain name in every dossier, whatever the year, unit or source, and the atlas draws one. **A part of it takes a fourth word, and `within` names the whole if one covers those years.** A part is one company, port, ship, season, African coast or grade of sugar. For captives landed from Africa the plain name belongs to SlaveVoyages, so every other count there is a part. So cuba/flw/006 counts Havana alone: `captives-african_origins-cuba-havana`. The Havana Company's sales (cuba/flw/007) end in `-company`, and those under the British occupation (cuba/flw/013) in `-british`. All three are within `captives-african_origins-cuba`.

**within.** The overlap name of a larger flow or figure, in any dossier, that already counts these goods **in some of the same years**; or a list, as for observations. The atlas then hides the part where it draws the whole. Martinique's sugar of 1775 (martinique_guadeloupe/flw/022) is within `sugar-martinique_guadeloupe-france`, which has a figure for 1775. No larger flow covers Grenada's of 1770 (ceded_islands/flw/014), but two figures do: `sugar_exported-british_west_indies-1770`, which holds the flows of eight islands, and `sugar_imported-england-1770`.

**tonnes.** Low × the unit's lowest weight and high × its highest, in tonnes. Required where the unit has `kg` in `rules.json`, which names a source for each; forbidden elsewhere. No source, no conversion. A plain hogshead, barrel, chest or bag has no weight. Give it one in two cases only:

- `stated` units, such as `hogsheads of 13 cwt`: the item's own unit, note, text or evidence gives that weight, or a dispute that also gives the item's number (barbados/flw/009). "Twelve to sixteen hundredweight" is `hogsheads of 12 to 16 cwt`, never 16.
- `for` units, such as `rice barrels of 350 to 450 lb`: the weight is known for those goods, places and years, and no others.

## Double counts

Goods are made, sent out, brought in and sold on; people are put aboard, landed and sold on. Those are steps, and the same goods or people pass through all of them, so the atlas never adds one series to another.

The test also looks for two items that may count the same goods or people: the same good at the same step or the next, places that hold each other, years that meet. Link each pair it reports. If they are different goods or people after all, add the pair to `apart`, under `double_counts` in `rules.json`, and say why. When in doubt, link them. The test cannot judge parts of one place in one year, limited scopes in different words, counts a year apart, places outside the region that a figure is filed under (Brazil beside the totals under `west_indies`), or people landed beside people sold on: look for those yourself.

## overlaps.json

One row for each item that is drawn in place of others: `{"overlap", "draw", "others", "why"}`. **In any year that one map or chart shows `draw`, it leaves out `others`, and no total ever adds them.** In other years they may be drawn. Two kinds stand in `others`:

- a copy, with the same `overlap` name: another witness to the same count, never drawn beside it;
- a part, which has that name in `within`: still shown on its own place's page and in charts of that place alone. A map may show the parts instead, each island for itself, and then it leaves out `draw`.

Three kinds of row need more care:

- **`draw` is a figure and `others` holds flows.** A figure is no line on the map of flows. The map draws the flows, and gives the total only where it shows none of them. So for 1770 it draws the sugar of eight British islands, and never the total for all of them (flow_sugar/obs/071) beside it. A chart may show the total instead, without the parts.
- **`draw` is an average or a total of several years.** A chart shows it or the years inside it, never both, and no line joins them. Where those years were counted, show the years.
- **`draw` is a minimum and `others` holds larger numbers.** The totals `captives_shipped_on-west_indies-1601` to `-1776` hold known voyages only. The port totals from the same database are already in them. The customs lists and the historians' estimates count some of the same people and others besides, so they are linked, never added, and never said to be inside. Take the size of Jamaica's trade from its customs list, and the directions from the voyages.

The compiler finds two clashes by itself, and they need no row here. Everyone on an island, or everyone of African descent, is never drawn beside the enslaved or free people of the region it lies in, nor the other way round. Two exceptions: everyone in a town may stand beside the colony's enslaved, and a small island may stand beside Grenada, Guadeloupe or St Vincent where the larger record does not say that it took the small island in. And British North America and the United States are one coast, so the rum of one island is never drawn beside that of its whole region.

If `draw` is in a dossier that is not sorted yet, `others` stay on the map until it is. Between flows, `draw` must be the one `drawable()` picks in `atlas/src/model/flows.ts`: counted first, then the shorter period, then the lower id. The test checks this, that every copy and part has a row under the name of its whole, and that every part in a row has that name in `within`.

## The years in which a figure is drawn

The map shows a figure in its own year. Where a year has none, it carries the nearest one there, for up to twelve years to each side, fainter and with its own year beside it. One voyage, one year of a yearly table and a line marked `once` are never carried. The page of a place tells the nearest figure in the same way, and never across a break: the compiler writes the years for which a figure may speak beside it (`reach`). The compiler works all this out in `drawnYears()` in `atlas/pipeline/compile.ts`, for every place and every year alike. So nobody writes years of drawing beside a figure: if a figure stands in a wrong year, find out which of these five rules lacks a fact, and give it that fact in one of the files below.

1. **The nearer figure wins.** A figure is carried no further than halfway to the next one for the same people and place. That holds too when the next one stands inside a return for a wider group: the Leeward return of 1672 prints a number for Antigua, so Antigua's count of 1678 is carried back to 1676 and no further. The compiler finds such numbers in the item's own text, note or passage, where the name of the island stands beside its number: write them out. At the same distance a figure that somebody read in its source goes before one that nobody read. Where a figure for everyone stands and the groups of other years beside it come to less than a tenth of it, those groups are not carried there: a mark is drawn from its groups, and a few people would pass for all. Figures of different years must also agree at one place. A total goes with the count of the enslaved people in its own return or, where that return has none, with the one nearest to it in time. It never stands beside another that differs from that one by more than a tenth of the total: the 10,200 people of St Croix in 1755, 8,897 of them enslaved, beside the 2,878 enslaved people of 1745 would look like thousands of free people who were never there. Nor is a total carried to a year for which the white and the enslaved people were both counted nearer, nor a group to a year in which it would be more than everybody, or in which the groups of its return together would be a tenth more: the groups of one return come and go together, so that no place seems to have had no free people of colour. Where a figure for a wider place has one group of a return in it, and that place shows the others too, none of them is carried there: the 92 white people of Carriacou in 1750 stop with its 107 Black people, whom Grenada's number of 1763 counts too. A count of all the people and a count of some of them, such as the men able to fight, meet halfway too.
2. **No figure crosses a break.** `breaks.json` holds the years in which a place became another place: see below. Nor does a line of a chart run through one: the last figure before the break and the first after it stand apart.
3. **A figure always stands in its own year.** It gives that year up only to a record that counts the same people or goods: another witness to the same count or a larger figure that holds it (`overlap` and `within`), another record of that very year for the same question, or, for a count of one district, a figure for the whole colony that can be carried there: the South province must not pass for all of Saint-Domingue in one year out of many. Nor does a district stand beside a figure for the whole colony that counts another group: the white people of the South beside everyone enslaved in Saint-Domingue would give a false proportion. The district stays on the page of the place. A list of taxpayers may leave people out, but it is no district, and keeps its year. A figure that its own year does not show is not carried to other years either, unless the one in its place takes it in, or is one of the single years of which it is the average.
4. **Nobody is there twice.** Where a town, a band or a people has a mark of its own, and a figure for the colony or for several peoples counts them too, only one of the two is on the map in any year. The compiler knows places inside places. It does not know that all Jamaican Maroons take in Trelawny Town, or that the Ndyuka are among “the Ndyuka and Saramaka”: say it with `within`, and give the larger figure an `overlap` name and a row in `overlaps.json`. Two such counts may be up to 24 years apart. People with land of their own, such as the Maroons, the Garifuna and the Kalinago, are in no count of the colony, and stand beside it.
5. **The same holds for lines.** A line stops at a break of either of its places. A company, a treaty or a war that a line depends on is a break for that line alone, with `items`. The map draws goods as lines and does not show the figures for them (`not_people`), so a line never gives way to such a figure, with one exception: it is not carried to a year for which a nearer figure shows it to be more than twice what its island grew or sent out in all. Jamaica sent England 16,711,591 lb of coffee in 1802, but only 3,983,576 lb left the island in 1793, so the line of 1802 stops before that year. The cure is a line for 1793, not a longer line of 1802. The figures for goods are settled last: one keeps its own year beside a line that was only carried there, but gives way to a line of that very year.

Where these rules leave a year without a figure, the map says “no record found”. That is right. Never add a number to fill the gap.

**breaks.json.** One row for each break:

`{"places": ["guadeloupe"], "year": 1802, "what": "Slavery was restored on Guadeloupe by an order of 17 July 1802.", "source": "martinique_guadeloupe/evt/015"}`

- `places`: the ids of the places it touched. A row touches a figure or line filed under that very place, not under the region above it or a town inside it: name those too if they changed.
- `year`: the first year of the new state. Figures from before it stop the year before; figures from that year on are not carried back past it. Take the year of the event. Take the year after only where the old state filled most of that year, or where a figure of the old state is dated in it: Jamaica changed hands in 1655, but the count of 1655 is of the Spanish colony, so the break is 1656.
- `groups`: only where the break touched some groups and not others, such as `african_enslaved` and `african_free` at the end of slavery. Name also a group that would be left standing alone: 1,307 white people of 1789 must not pass for everyone in Cayenne after 1794. Such a row leaves lines and goods alone. Left out, it touches everybody, and goods and lines too.
- `items`: only where it touched single figures or lines, such as one Maroon town or the sugar of one company. Never with `groups`.
- `what`: what happened, in one plain sentence of at most 240 characters, that says no more than the source does.
- `source`: the id that says so. It is an event, relation, figure or line of a dossier (`cuba/evt/007`), a row of `transfers.json` (`transfer/berbice-1763`), a row of `holdings/caribbean.json` by its area and first year (`holding/tobago-1764`), or, where no item tells it, a source of a dossier that somebody read (`maroons/long2b`).

A break is a conquest with flight or expulsion, the end of slavery or its return, a colony or town founded, moved or destroyed, a rising begun or crushed, a people driven out or shipped away, settlers coming to an empty island, a trade opened or closed, a company or war that a trade depended on. **A change of flag alone is no break:** the people of Grenada stayed in 1763. It may still end a line, since the sugar then went to another country: name that line in `items`. If no dossier says what happened, there is no row.

To add one, write the row and run `npx vitest run tests/data/years.test.ts` in `atlas`. The test fails if the source does not exist, or if the row changes nothing because no figure was carried across that year. Then look at what the place shows on both sides of the year.
