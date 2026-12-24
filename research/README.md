# Research corpus

94 dossiers on the colonial Americas, 1492–1804, with their fact-check reviews.

- `BRIEF.md`: the rules every researcher followed, and the dossier format
- `units.json`: the list of dossiers and shared place ids
- `dossiers/`: one JSON file per colony, people, trade flow or theme
- `reviews/`: what the independent fact-checkers found, changed and left open
- `data/`: reconciled tables
- `pages/`: printed pages and tables typed from a picture of the page, each with its address; `local:<name>` in a dossier names one
- `tools/`: `src.py` fetches and searches public texts; `check.py` confirms that quoted evidence is in the cited text
- `tools/stamp_ids.py` gives new items their ids
- `tools/merge_additions.py` appends new items from a file to the dossiers; run `stamp_ids.py` afterwards
- `tools/test_stamp_ids.py` holds the tests for `stamp_ids.py`

**Item ids.** Every item has a permanent id, such as `barbados/obs/014`, and other files point to it. Never change or reuse
one. Write new items without an `id`, then run `python3 research/tools/stamp_ids.py research/dossiers/<id>.json`. Never edit
`id_counter`, which keeps the number of a deleted item from being used again.

`verification` on each item means: `read_in_source` (passage found in an opened text), `search_snippet` (seen in a search
result or abstract) or `recalled` (general knowledge, unchecked). `evidence` is raw scan text; show readers `text`.

**Credits.** Slave trade estimates: SlaveVoyages, www.slavevoyages.org, read 22 December 2026, used under its
non-commercial Creative Commons terms (CC BY-NC 3.0 as reported on its site). Colonial statistics: U.S. Census Bureau,
*Historical Statistics of the United States, Colonial Times to 1970*, chapter Z. Each dossier lists its own sources. Some
short evidence passages come from modern editions; confirm terms before republishing them.

**Known correction.** The voices review says no field worker in the sugar colonies speaks in their own words. One document
does: the terms set in 1789 by the enslaved people of Engenho Santana, Bahia (`voices_black_french_iberian`).
