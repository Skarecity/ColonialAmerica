#!/usr/bin/env python3
"""Check a dossier: structure, dangling sources, and that every quoted passage, in "evidence" or in a field of
further evidence, is really in the cited text."""
import collections, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import src
LEVELS = {"read_in_source", "search_snippet", "recalled"}
LISTS = ["observations", "economy", "life", "relations", "mother_country", "flows", "events", "primary_quotes", "sources", "disputes", "gaps"]

def toks(s):  # f->s absorbs the long s in early printed books
    return re.findall(r"[a-z0-9]+", s.lower().replace("ſ", "s").replace("f", "s"))

def grams_of(quote):
    q = toks(quote)
    k = 3 if len(q) >= 6 else min(2, len(q))
    return len(q), [tuple(q[i:i + k]) for i in range(len(q) - k + 1)] if q else []

def score(quote, index):
    n, grams = grams_of(quote)
    if not grams: return 0.0
    pos = sorted((p, g) for g in set(grams) for p in index.get(g, []))
    span, best, lo, seen = int(n * 1.6) + 8, 0, 0, collections.Counter()
    for hi in range(len(pos)):
        seen[pos[hi][1]] += 1
        while pos[hi][0] - pos[lo][0] > span:
            seen[pos[lo][1]] -= 1
            if not seen[pos[lo][1]]: del seen[pos[lo][1]]
            lo += 1
        best = max(best, len(seen))
    return best / len(set(grams))

EVIDENCE = re.compile(r"(more_|extra_)?evidence(_more|_\d+)?")  # every field that holds a quotation

def extra_passages(d):
    """Yield (where, source ids, passage) for each quotation from a read source beyond an item's own "evidence".

    They sit in "evidence_2" and so on (one passage), in "evidence_more" (a list), in "more_evidence" (a list that
    names a source for each) and in the tables beside the items. A passage that names no source is looked for in the
    sources of the item around it, and is tested if that item counts as read. A passage that names a source with a
    ref is tested whatever the item says, unless it has a "verification" of its own. An entry of such a list that has
    no "evidence" field comes back with None, which is always a fault."""
    refs = {s.get("id"): s.get("ref") for s in d.get("sources", [])}
    def walk(node, at, ids, level, own):
        if isinstance(node, list):
            for i, x in enumerate(node): yield from walk(x, f"{at}[{i}]", ids, level, own)
        elif isinstance(node, dict):
            named = node.get("source_id")
            ids = [named] if named else node.get("source_ids") or ids
            level = node.get("verification") or ("read_in_source" if refs.get(named) else level)
            for k, x in node.items():
                if not EVIDENCE.fullmatch(k): yield from walk(x, f"{at}.{k}", ids, level, False)
                elif own and k == "evidence": continue  # the item's main evidence has its own check
                else:
                    for i, q in enumerate(x if isinstance(x, list) else [x]):
                        spot = f"{at}.{k}[{i}]" if isinstance(x, list) else f"{at}.{k}"
                        if isinstance(q, dict):
                            if "evidence" not in q: yield spot, ids, None  # its passage has a wrong name, or none
                            yield from walk(q, spot, ids, level, False)
                        elif level == "read_in_source": yield spot, ids, q
    for k, x in d.items():
        if k in LISTS[:8]: yield from walk(x, k, [], None, True)
        elif k not in LISTS: yield from walk(x, k, [], "read_in_source", False)

def main(path):
    d = json.load(open(path)); err, warn = [], []
    for k in ["id", "name", "kind", "summary"] + LISTS:
        if k not in d: err.append(f"missing field: {k}")
    srcs = {s.get("id"): s for s in d.get("sources", [])}
    cache, need = {}, collections.defaultdict(set)
    for sec in LISTS[:8]:  # collect only the phrases we must find in each source
        for it in d.get(sec, []):
            ev = it.get("evidence") or (it.get("text") if sec == "primary_quotes" else None)
            if it.get("verification") == "read_in_source" and ev:
                for s in it.get("source_ids") or []:
                    if s in srcs and srcs[s].get("ref"): need[srcs[s]["ref"]].update(grams_of(ev)[1])
    extra = list(extra_passages(d))
    for _, ids, ev in extra:
        for s in ids:
            if s in srcs and srcs[s].get("ref"): need[srcs[s]["ref"]].update(grams_of(str(ev or ""))[1])
    def index_for(ref):
        if ref not in cache:
            try:
                w = toks(open(src.text(ref)).read()); want = need[ref]
                first, ks, ix = {g[0] for g in want}, {len(g) for g in want}, collections.defaultdict(list)
                for i, x in enumerate(w):
                    if x in first:
                        for k in ks:
                            g = tuple(w[i:i + k])
                            if g in want: ix[g].append(i)
                cache[ref] = ix
            except (SystemExit, Exception) as e:
                cache[ref] = str(e)
        return cache[ref]
    def best_match(ev, refs, at):
        best = 0
        for r in refs:
            ix = index_for(r)
            if isinstance(ix, str): warn.append(f"{at}: {r}: {ix}")
            else: best = max(best, score(ev, ix))
        return best
    n = collections.Counter()
    for sec in LISTS[:8]:
        for i, it in enumerate(d.get(sec, [])):
            at = f"{sec}[{i}]"; v = it.get("verification"); n[v] += 1
            if v not in LEVELS: err.append(f"{at}: verification must be one of {sorted(LEVELS)}")
            ids = it.get("source_ids") or []
            if not ids and v != "recalled": err.append(f"{at}: no source_ids")
            for s in ids:
                if s not in srcs: err.append(f"{at}: unknown source {s}")
            if sec in ("observations", "flows") and not isinstance(it.get("value"), (int, float)) and not (it.get("low") is not None and it.get("high") is not None):
                err.append(f"{at}: needs numeric value, or low and high")
            ev = it.get("evidence") or (it.get("text") if sec == "primary_quotes" else None)
            if v == "read_in_source":
                if not ev: err.append(f"{at}: read_in_source needs 'evidence' copied from the source"); continue
                refs = [srcs[s].get("ref") for s in ids if s in srcs and srcs[s].get("ref")]
                if not refs: err.append(f"{at}: read_in_source needs a source with a ref (ia:/gut:/local:)"); continue
                if sec in ("observations", "flows") and not it.get("derived"):
                    digits = re.sub(r"\D", "", ev)
                    for key in ("value", "low", "high"):
                        x = it.get(key)
                        if isinstance(x, (int, float)):
                            stem = re.sub(r"\D", "", f"{x:.10g}" if isinstance(x, float) else str(x)).rstrip("0")
                            if len(stem) > 1 and stem not in digits: warn.append(f"{at}: {key} {x} not visible in evidence; fix it, or set derived + formula, or explain in note")
                best = best_match(ev, refs, at)
                it["_match"] = round(best, 2); n["checked"] += 1
                if best < 0.45: err.append(f"{at}: evidence not found in {refs} (match {best:.2f}): {ev[:90]!r}")
                else: n["confirmed"] += 1
    for at, ids, ev in extra:
        n["extra"] += 1
        for s in ids:
            if s not in srcs: err.append(f"{at}: unknown source {s}")
        refs = [srcs[s]["ref"] for s in ids if s in srcs and srcs[s].get("ref")]
        if not isinstance(ev, str) or not toks(ev): err.append(f"{at}: needs a passage copied from the source")
        elif not refs: err.append(f"{at}: read_in_source needs a source with a ref (ia:/gut:/local:)")
        elif (best := best_match(ev, refs, at)) < 0.45: err.append(f"{at}: evidence not found in {refs} (match {best:.2f}): {ev[:90]!r}")
        else: n["extra_confirmed"] += 1
    print(f"{d.get('id')}: {n['confirmed']}/{n['checked']} passages confirmed in source, {n['extra_confirmed']}/{n['extra']} further ones; "
          f"read={n['read_in_source']} snippet={n['search_snippet']} recalled={n['recalled']}; "
          + " ".join(f"{k}={len(d.get(k, []))}" for k in LISTS))
    for w in warn[:25]: print("WARN", w)
    for e in err[:40]: print("ERROR", e)
    print("RESULT", "FAIL" if err else "PASS"); return bool(err)
if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
