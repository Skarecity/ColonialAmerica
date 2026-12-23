#!/usr/bin/env python3
"""Append new items to dossiers from an additions file: {"<dossier>": {"observations": [...], ..., "sources": [...]}}.

    merge_additions.py additions.json --out DIR   writes merged copies to DIR, to try them with check.py
    merge_additions.py additions.json             changes the dossiers themselves

It only appends. It stops, changing nothing, on an unknown dossier or section, an item that already carries an id,
or a source id that the dossier uses for something else. Run stamp_ids.py afterwards.
"""
import json, os, re, sys
DOSSIERS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "dossiers")
ITEMS = ["observations", "economy", "life", "relations", "mother_country", "flows", "events", "primary_quotes"]
LISTS = ITEMS + ["sources", "disputes", "gaps"]

def merged(name, add):
    if not re.fullmatch(r"[a-z0-9_]+", name): raise SystemExit(f"bad dossier name: {name!r}")
    path = os.path.join(DOSSIERS, name + ".json")
    if not os.path.exists(path): raise SystemExit(f"no such dossier: {name}")
    text = open(path, encoding="utf-8", newline="").read(); d = json.loads(text)
    have = {s["id"]: s for s in d["sources"]}
    for sec, rows in add.items():
        if sec not in LISTS or not isinstance(rows, list): raise SystemExit(f"{name}: unknown section {sec!r}")
        for r in rows:
            if sec == "sources":
                if r["id"] in have:
                    if have[r["id"]] != r: raise SystemExit(f"{name}: source id {r['id']!r} is already used for another source")
                    continue
                have[r["id"]] = r
            elif sec in ITEMS and "id" in r: raise SystemExit(f"{name}/{sec}: new items must not carry an id")
            if sec in ITEMS and r in [{k: v for k, v in x.items() if k != "id"} for x in d[sec]]:
                raise SystemExit(f"{name}/{sec}: item is already there: {str(r)[:120]}")
            d[sec].append(r)
    indent = re.match(r"\{\r?\n( +)", text)
    return json.dumps(d, ensure_ascii=False, indent=len(indent.group(1)) if indent else None) + ("\n" if text.endswith("\n") else "")

def main(argv):
    out = argv[argv.index("--out") + 1] if "--out" in argv else None
    adds = json.load(open(argv[0], encoding="utf-8"))
    ready = {name: merged(name, add) for name, add in adds.items()}   # all or nothing
    for name, text in ready.items():
        with open(os.path.join(out or DOSSIERS, name + ".json"), "w", encoding="utf-8", newline="") as f: f.write(text)
        print("merged", name)

if __name__ == "__main__":
    main(sys.argv[1:])
