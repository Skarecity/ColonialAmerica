# Curation

Hand-checked tables the atlas is built from. Agents and people edit these; `atlas/pipeline/compile.ts` reads them.

- `places.json`: every place on the map. `name` is what readers see. `also` is for search only and may hold period terms used by outsiders, so never print it as a name. `coord_note` is a working note on how a point or date was chosen, so never show it. `active` is when the place's own marker is drawn; it never hides an event.
- `licences.json`: every picture, with its licence and the page where the licence was read.
- `licences.data.json`: every data source, with what may and may not be used.
