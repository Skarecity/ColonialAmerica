#!/usr/bin/env python3
"""Draw who held what in the Caribbean in 1788, for the style frames.

    python atlas/style-frames/kit/make_areas.py --work DIR [--out FILE]      needs numpy and shapely; Natural Earth is kept in DIR

Most of it is the atlas's own record: the shapes in curation/areas/caribbean.geojson, joined to the rows of
curation/holdings/caribbean.json that cover 1788. That gives every island but Margarita, the Maroon country of Jamaica and the
Bahoruco, and the settled strips of the Guianas. What the record lacks is drawn here: the claims on the mainland, on modern borders
from Natural Earth 10m (public domain), and the homelands, by hand from the places the sources name. None was surveyed from a
period map. Where a homeland drawn here meets a colony, the homeland keeps the ground.
Each area says how it is known:
  documented  a treaty, or an island held whole
  inferred    held, but the limits are our reading: a soft edge
  claimed     claimed by a crown; not a sign that it held the ground
and who the holder was: an empire, a nation, or a maroon community. No homeland is ever drawn with a hard edge.
"""
import argparse, json, os, sys
import numpy as np
from shapely import make_valid
from shapely.geometry import LineString, Point, Polygon, box, shape as drawn
from shapely.ops import unary_union
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../blender"))
import elevation as el

CULTURAL = "https://naturalearth.s3.amazonaws.com/10m_cultural/{name}.zip"
FRAME = box(-93, -5, -49, 33)

# ---- The atlas's record ----
YEAR = 1788
EMPIRES = {"spain", "britain", "france", "netherlands", "denmark", "sweden"}
# Areas of the record that go under another id here, because they are no place in curation/places.json or because this map shows them
# as one with it. What follows a hyphen tells two areas of one place apart.
ID = {"new_providence": "bahamas", "eleuthera": "bahamas", "caicos": "turks_islands", "martinique_capesterre": "martinique",
      "st_martin_french": "st_martin-north", "st_martin_dutch": "st_martin-south", "st_vincent_windward": "garifuna"}
# Ground inside a colony that its crown claimed and others held.
INSIDE = {"garifuna": "st_vincent", "kalinago": "dominica", "bahoruco": "santo_domingo",
          "accompong": "jamaica", "trelawny_town": "jamaica", "charles_town_maroons": "jamaica", "moore_town": "jamaica"}
HOLDER = {"england": "britain", **{town: "maroons" for town in ("accompong", "trelawny_town", "charles_town_maroons", "moore_town", "bahoruco")}}
# The settled strips of the Guianas. The record is sure of the holder; the outline is drawn by hand, so the edge is soft.
BY_HAND = " Drawn by hand, not from a survey. Beyond the plantations the country stayed in Native hands."
STRIPS = {"essequibo": "Plantations on the coast and the river banks, from near the Pomeroon to the old fort of Kijkoveral." + BY_HAND,
          "demerara": "Plantations on the lower river and on the coast on both sides of its mouth." + BY_HAND,
          "berbice": "Plantations on the lower Berbice, as far up as Fort Nassau, the chief place until about 1790, and on the Canje." + BY_HAND,
          "suriname": "Plantations on the lower Suriname, the Commewijne and the Cottica, as far up as Jodensavanne. Drawn by hand, not from a survey. The Ndyuka and Saramaka Maroons held the forest farther south.",
          "cayenne": "Cayenne island and the coast beside it." + BY_HAND}
TREATY_1777 = "Divided by the treaty of 1777. Drawn close to its line, not from a survey."
ST_MARTIN = "Shared by France and the Dutch Republic. Drawn on today's line."
NOTES = {**STRIPS, "st_barthelemy": "Ceded by France to Sweden in 1784.", "st_lucia": "Returned to France in 1783.", "tobago": "Ceded to France in 1783.", "trinidad": "Spanish crown; from 1783 opened to foreign Catholic planters.",
         "dominica": "British crown, returned by France in 1783. Kalinago families held on along the east coast.",
         "st_vincent": "British crown south of the line of 1773. North of it the Garifuna held the land.",
         "garifuna": "North of the line agreed in the treaty of 1773, from the Byera river to the Analibou. The line is drawn by hand. Kalinago families lived on the island too; we found no record of where.",
         "saint_domingue": TREATY_1777, "santo_domingo": TREATY_1777, "st_martin-north": ST_MARTIN, "st_martin-south": ST_MARTIN,
         "cayman_islands": "Spain let England keep what it held in the Americas by the treaty of 1670. The treaty does not name the Caymans, but Long counted them in.",
         "turks_islands": "British again after the peace of 1783. No source used here gives the day.",
         "aruba": "Shared. The Caquetío stayed under the Dutch, with cattle of their own, and still numbered over 500 in the early 1800s."}

def record():
    """Who held each area in YEAR: {id: (holder, shape, note, crown that only claimed it or None)}."""
    def read(path):
        with open(os.path.join(HERE, "../../../curation", path), encoding="utf-8") as f: return json.load(f)
    rows, found = [r for r in read("holdings/caribbean.json") if r["from"] <= YEAR <= r["to"]], {}
    for feature in read("areas/caribbean.geojson")["features"]:
        area = feature["properties"]["area"]
        held = [r for r in rows if r["area"] == area and r["level"] != "claimed"]
        claim = next((HOLDER.get(r["holder"], r["holder"]) for r in rows if r["area"] == area and r["level"] == "claimed"), None)
        assert len(held) == 1 or held and all(r.get("shared") for r in held), f"{area} has {len(held)} holders in {YEAR}"
        # The map can show one holder on a spot. Where two shared it, it shows the crown, and the note names the other.
        row = next((r for r in held if HOLDER.get(r["holder"], r["holder"]) in EMPIRES), held[0])
        place, holder, ground = ID.get(area, area), HOLDER.get(row["holder"], row["holder"]), make_valid(drawn(feature["geometry"]))
        if place in found:
            assert found[place][0] == holder, f"{area} and {place} had two holders"
            ground = unary_union([ground, found[place][1]])
        found[place] = (holder, ground, NOTES.get(place, "" if holder in EMPIRES else row["note"]), claim)
    return found

# ---- What the record lacks ----
# Ground held by nations and communities who answered to no colony, or had made it sign a peace. (holder, line or point, reach in
# map units, note). One map unit is 100 km.
HELD = {
    "kalinago": ("kalinago", [(-61.25, 15.545), (-61.245, 15.49), (-61.262, 15.44)], 0.035, "Dominica's east coast, where twenty or thirty families were left by 1791."),
    "saramaka": ("saramaka", [(-55.25, 4.75), (-55.47, 4.2), (-55.75, 3.6)], 0.28, "Villages on the upper Suriname river, free by the treaty of 1762."),
    "ndyuka": ("ndyuka", [(-54.45, 4.55), (-54.6, 4.15), (-55.1, 3.85)], 0.24, "Villages on the Tapanahony and upper Marowijne, free by the treaty of 1760."),
    "wayuu": ("wayuu", [(-72.75, 11.35), (-72.15, 11.75), (-71.55, 12.15)], 0.36, "The Guajira. The Wayuu were unconquered in 1789."),
    "kalina": ("kalina", [(-58.95, 7.6), (-58.97, 7.3), (-59.3, 7.2), (-59.75, 7.3), (-60.15, 7.5), (-60.25, 7.9), (-60.2, 8.35), (-59.9, 8.25), (-59.4, 7.98), (-58.95, 7.62)], 0.26,
               "Kali'na (Carib), Lokono and Warao villages on the rivers from the Barima to the Pomeroon, down to the sea. The Dutch kept a post, Maroco, among them. The limits are our reading."),
    "lokono": ("lokono", [(-57.32, 5.78), (-57.25, 5.4)], 0.2, "Both banks of the lower Corentyne, where they were recorded about 1700. Lokono people lived among the colonies all along this coast."),
    "miskito": ("miskito", [(-85.0, 15.75), (-83.6, 15.1), (-83.55, 13.4), (-83.65, 12.0)], 0.42,
                "The Mosquito Shore. The British left in 1787; the Miskito stayed and Spain never controlled them.")}

def main():
    ask = argparse.ArgumentParser()
    ask.add_argument("--work", required=True)
    ask.add_argument("--out", default=os.path.join(HERE, "areas-1788.geojson"))
    work, path = (args := ask.parse_args()).work, args.out
    def polygons(name, keep=lambda row: True):
        el.fetch(CULTURAL.format(name=name), os.path.join(work, "naturalearth", f"{name}.zip")) if "admin" in name else None
        for row, rings in el.shapes(work, name):
            if not keep(row): continue
            shells = [Polygon(r) for r in rings if el.ring_area(r) < 0]
            holes = unary_union([Polygon(r) for r in rings if el.ring_area(r) >= 0])
            yield row, make_valid(unary_union(shells).difference(holes)).intersection(FRAME)
    land = unary_union([p for name in ("ne_10m_land", "ne_10m_minor_islands") for _, p in polygons(name)])
    parts = [p for p in land.geoms if p.area < 20]
    country = {row["ADM0_A3"]: p for row, p in polygons("ne_10m_admin_0_countries")}
    state = {(row["adm0_a3"], row["name"]): p for row, p in polygons("ne_10m_admin_1_states_provinces", lambda r: r["adm0_a3"] in ("BLZ", "MEX", "USA", "GUY"))}
    out = []
    def add(place, holder, level, shape, note="", part=""):
        polys = [p for p in getattr(shape, "geoms", [shape]) if p.geom_type == "Polygon" and p.area > 1e-6]
        assert polys, place
        # d3-geo takes the ground to the left of a clockwise ring as inside it, so outer rings run clockwise and holes the other way.
        rings = [[wind(p.exterior, True), *(wind(h, False) for h in p.interiors)] for p in polys]
        out.append({"type": "Feature", "properties": {"id": f"{place}{part}" + ("-claim" if level == "claimed" else ""), "place": place,
            "holder": holder, "holderKind": "empire" if holder in EMPIRES else "maroon" if holder in ("maroons", "saramaka", "ndyuka") else "nation", "level": level, "note": note}, "geometry": {"type": "MultiPolygon", "coordinates": rings}})
    def wind(ring, clockwise):
        at = np.round(np.asarray(ring.coords), 4)
        return (at if (el.ring_area(at) < 0) == clockwise else at[::-1]).tolist()
    def reach(points, units):
        """All within `units` of a line, or inside it if it comes round again, allowing for the map's own stretch."""
        across, up = el._across(points[0][1]), 1.28
        line = [(x * across, y * up) for x, y in points]
        shape = (LineString(line) if len(line) > 1 else Point(line[0])).buffer(units)
        return Polygon([(x / across, y / up) for x, y in shape.exterior.coords])
    thin = lambda shape: shape.simplify(0.0012, preserve_topology=True)     # not for the record's shapes, which fit each other exactly

    held = record()
    around = {place: reach(points, units) for place, (_, points, units, _) in HELD.items()}
    homes = {place: thin(area.intersection(land)) for place, area in around.items() if place != "kalinago"}
    homes["kalinago"] = around["kalinago"].intersection(held["dominica"][1])
    homes["saramaka"] = homes["saramaka"].difference(homes["ndyuka"])      # the two reaches cross by 67 sq km near the headwaters
    owned = unary_union([*around.values(), *homes.values()])
    for id, (holder, shape, note, _) in held.items():
        place, dash, part = id.partition("-")
        add(place, holder, "inferred" if id in STRIPS or holder == "maroons" else "documented", shape.difference(owned), note, dash + part)
    margarita = unary_union([p for p in parts if box(-64.45, 10.7, -63.75, 11.2).contains(p.representative_point())])
    add("margarita", "spain", "documented", thin(margarita))
    for colony in dict.fromkeys(INSIDE.values()):
        inside = [place for place, within in INSIDE.items() if within == colony]
        assert all(held[place][3] == held[colony][0] for place in inside if place in held), colony
        add(colony, held[colony][0], "claimed", unary_union([held[p][1] if p in held else homes[p] for p in inside]), "Claimed by the crown, held by the people who lived there.")
    for place, shape in homes.items(): add(place, HELD[place][0], "inferred", shape, HELD[place][3])
    today = "Claimed ground, on today's borders. The crown held only part of it."
    guyana = lambda west_of, east_of: country["GUY"].intersection(box(west_of, 0, east_of, 9))
    claims = {"venezuela": ("spain", country["VEN"].difference(margarita.buffer(0.02))), "new_granada": ("spain", country["COL"]),
              "panama_cartagena": ("spain", country["PAN"]), "florida": ("spain", state["USA", "Florida"]),
              "central_america": ("spain", unary_union([country[c] for c in ("GTM", "SLV", "HND", "NIC", "CRI")] + [state["MEX", "Chiapas"]])),
              "yucatan": ("spain", unary_union([state["MEX", "Yucatán"], state["MEX", "Campeche"], state["MEX", "Quintana Roo"], country["BLZ"]])),
              "essequibo": ("netherlands", guyana(-62, -58.35)), "demerara": ("netherlands", guyana(-58.35, -57.8)), "berbice": ("netherlands", guyana(-57.8, -56)),
              "suriname": ("netherlands", country["SUR"]), "cayenne": ("france", country["GUF"] if "GUF" in country else country["FRA"].intersection(box(-55, 2, -51, 6)))}
    for place, (holder, shape) in claims.items(): add(place, holder, "claimed", thin(shape), today)
    # The wood-cutters' district of 1786, from the Hondo to the Sibun.
    add("belize", "britain", "inferred", thin(unary_union([state["BLZ", n] for n in ("Corozal", "Orange Walk", "Belize")])),
        "Where British wood-cutters worked under the convention of 1786, from the Hondo to the Sibun. The land stayed Spanish by treaty.")

    solid = [(x["properties"]["id"], make_valid(drawn(x["geometry"]))) for x in out if x["properties"]["level"] != "claimed"]
    for k, (id, one) in enumerate(solid):
        assert id not in STRIPS or one.difference(held[id][1].buffer(2e-4)).is_empty, f"{id} goes beyond the record"
        for other, two in solid[:k]: assert one.intersection(two).area < 1e-5, f"{id} and {other} hold the same ground"
    with open(path + ".part", "w", encoding="utf-8") as f:
        f.write('{"type":"FeatureCollection","source":"Made by kit/make_areas.py for 1788 from curation/areas/caribbean.geojson, curation/holdings/caribbean.json and Natural Earth 10m (public domain)","features":[\n')
        f.write(",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in out) + "\n]}\n")
    os.replace(path + ".part", path)      # whole or not at all, for people have it open
    for x in out:
        size = sum(el.ring_area(np.column_stack(el.project(*np.array(r).T))) for p in x["geometry"]["coordinates"] for r in p) * -1e4
        print(f"{x['properties']['id']:26}{x['properties']['holder']:12}{size:10.0f} sq km {sum(len(r) for p in x['geometry']['coordinates'] for r in p):6} points")
    print(f"{os.path.getsize(path) / 1e3:.0f} kB")

if __name__ == "__main__": main()
