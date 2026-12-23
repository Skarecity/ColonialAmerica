#!/usr/bin/env python3
"""Give every dossier item a permanent id: <dossier>/<section>/<nnn>, for example barbados/obs/014.

  stamp_ids.py                      stamp every file in research/dossiers
  stamp_ids.py path/to/x.json ...   stamp only these

An id is given once and never changed, even if items are reordered or deleted. To add an item, write it without an
"id" and run this. "id_counter" at the top of each dossier holds the highest number ever given in each section, so the
number of a deleted item is never used again: do not edit it or type ids by hand. Ids are inserted into the text as it
stands, so formatting is kept and a file with nothing to stamp is not written. A file with an id problem is reported
and left alone, and the exit code is 1.
"""
import glob, json, os, re, sys
SECTIONS = {"observations": "obs", "economy": "eco", "life": "life", "relations": "rel",
            "mother_country": "moc", "flows": "flw", "events": "evt", "primary_quotes": "quo"}
DECODER = json.JSONDecoder()

def skip(text, at):  # first position at or after `at` that is not JSON whitespace
    return re.compile(r"[ \t\r\n]*").match(text, at).end()

def members(text, at):
    """(key, start, end) of each value in the object or array that opens at `at`; key is None in an array."""
    in_object, at = text[at] == "{", skip(text, at + 1)
    while text[at] not in "]}":
        key = None
        if in_object:
            key, at = DECODER.raw_decode(text, at)
            at = skip(text, skip(text, at) + 1)  # past the colon
        end = DECODER.raw_decode(text, at)[1]
        yield key, at, end
        at = skip(text, end)
        if text[at] == ",": at = skip(text, at + 1)

def without_ids(d):
    return {k: [{a: b for a, b in it.items() if a != "id"} for it in v] if k in SECTIONS else v
            for k, v in d.items() if k != "id_counter"}

def read_counter(d):
    """The stored counter, checked against the ids in use; all zeros for a dossier never stamped."""
    name, used, seen = d["id"], dict.fromkeys(SECTIONS.values(), 0), set()
    for sec, code in SECTIONS.items():
        if not isinstance(d.get(sec, []), list): raise ValueError(f"{sec} is not a list")
        for i, it in enumerate(d.get(sec, [])):
            if not isinstance(it, dict) or not it: raise ValueError(f"{sec}[{i}] is not an object with content")
            if "id" not in it: continue
            m = re.fullmatch(re.escape(f"{name}/{code}/") + r"([0-9]{3,})", str(it["id"]))
            if not m or int(m[1]) == 0 or m[1] != f"{int(m[1]):03d}":
                raise ValueError(f"{sec}[{i}] has the bad id {it['id']!r}; remove it and a new one will be given")
            if it["id"] in seen: raise ValueError(f"{it['id']} is used twice; remove it from the newer item")
            seen.add(it["id"]); used[code] = max(used[code], int(m[1]))
    if "id_counter" not in d:
        if seen: raise ValueError("items have ids but id_counter is missing; restore it from the last commit")
        return used
    counter = d["id_counter"]
    if not isinstance(counter, dict) or set(counter) != set(used) or any(type(n) is not int or n < 0 for n in counter.values()):
        raise ValueError(f"id_counter must hold one whole number for each of {' '.join(used)}")
    for code, n in used.items():
        if n > counter[code]:
            raise ValueError(f"{name}/{code}/{n:03d} is above id_counter ({counter[code]}); ids are not typed by hand: "
                             "remove it and a new one will be given")
    return dict(counter)

def stamp(text, stem):
    """The text with ids added, and how many were added."""
    d = json.loads(text)
    if not isinstance(d, dict) or d.get("id") != stem: raise ValueError("the dossier's id must match its file name")
    top = list(members(text, skip(text, 0)))
    keys = [key for key, _, _ in top]
    if len(set(keys)) != len(keys): raise ValueError(f"a top-level field appears twice: {max(keys, key=keys.count)}")
    counter, edits, added = read_counter(d), [], 0  # edits: (start, end, replacement)
    for key, start, _ in top:
        if key not in SECTIONS: continue
        for (_, at, _), item in zip(members(text, start), d[key]):
            if "id" in item: continue
            counter[SECTIONS[key]] += 1; added += 1
            gap = text[at + 1:skip(text, at + 1)]  # the item's own line break and indent
            edits.append((at + 1, at + 1, f'{gap}"id": "{stem}/{SECTIONS[key]}/{counter[SECTIONS[key]]:03d}",' + ("" if gap else " ")))
    if counter != d.get("id_counter"):
        gap = text[skip(text, 0) + 1:skip(text, skip(text, 0) + 1)]
        unit = gap.rpartition("\n")[2] if "\n" in gap else ""
        block = json.dumps(counter) if not unit else (
            "{" + ",".join(f'{gap}{unit}"{code}": {n}' for code, n in counter.items()) + gap + "}")
        where = {key: (start, end) for key, start, end in top}
        if "id_counter" in where: edits.append((*where["id_counter"], block))
        else: edits.append((where["id"][1], where["id"][1], f',{gap or " "}"id_counter": {block}'))
    for start, end, new in sorted(edits, reverse=True):
        text = text[:start] + new + text[end:]
    after = json.loads(text)
    if without_ids(after) != without_ids(d) or read_counter(after) != counter:
        raise ValueError("stamping would have changed the content; nothing written")
    return text, added

def main(paths):
    failed = total = 0
    for path in paths or sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "dossiers", "*.json"))):
        try:
            with open(path, encoding="utf-8", newline="") as f: old = f.read()
            new, added = stamp(old, os.path.basename(path).removesuffix(".json"))
            if new != old:
                with open(f"{path}.{os.getpid()}", "w", encoding="utf-8", newline="") as f: f.write(new)
                os.replace(f.name, path)
        except (OSError, ValueError) as e:
            failed += 1; print(f"ERROR {os.path.basename(path)}: {e}")
            continue
        total += added
        if new != old: print(f"{os.path.basename(path)}: {added} new ids")
    print(f"{total} new ids; {failed} files left alone because of errors")
    return bool(failed)

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
