#!/usr/bin/env python3
"""Fetch and search public-domain sources, with a shared cache.

  src.py find "words in title/author" [n]   list Internet Archive items (id | year | title)
  src.py text ia:<identifier>               cache an Internet Archive full text, print its path
  src.py text gut:<number>                  cache a Project Gutenberg text, print its path
  src.py grep <ia:..|gut:..|local:..> "regex" [context_chars] [max_hits]
"""
import tempfile
import html, json, os, re, sys, urllib.parse, urllib.request
CACHE = os.environ.get("SRC_CACHE", os.path.join(tempfile.gettempdir(), "atlas-sources"))
# Printed pages and tables that were typed from a picture, because the machine-read text of the book has their numbers wrong.
PAGES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "pages")
UA = {"User-Agent": "research-text-reader/1.0"}

# Hosts that a request may be sent on to. Full texts come from archive.org itself; its numbered servers are closed to us
# unless SRC_SERVERS names them (commas between).
OPEN = {"archive.org", "www.gutenberg.org", *filter(None, os.environ.get("SRC_SERVERS", "").split(","))}

class KnownHosts(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        host = urllib.parse.urlsplit(newurl).hostname
        if host not in OPEN:
            raise SystemExit(f"{req.full_url}: sent on to {host}, which is not open to us. Not asked.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def get(url, timeout=40):
    with urllib.request.build_opener(KnownHosts).open(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read().decode("utf-8", "ignore")

def path_for(ref):
    kind, _, key = ref.partition(":")
    if kind not in ("ia", "gut", "local") or not re.fullmatch(r"[A-Za-z0-9._\-]+", key):
        sys.exit(f"bad source ref: {ref}")
    if kind == "local":
        here = os.path.join(CACHE, key + ".txt")
        return here if os.path.exists(here) else os.path.join(PAGES, key + ".txt")
    return os.path.join(CACHE, "cache", f"{kind}_{key}.txt")

def text(ref):
    p = path_for(ref)
    if os.path.exists(p) and os.path.getsize(p) > 500:
        return p
    kind, _, key = ref.partition(":")
    if kind == "local":
        raise SystemExit(f"no such local source: {ref}")
    if kind == "gut":
        body = get(f"https://www.gutenberg.org/cache/epub/{key}/pg{key}.txt")
    else:
        meta = json.loads(get(f"https://archive.org/metadata/{key}"))
        if (meta.get("metadata") or {}).get("access-restricted-item"):
            raise SystemExit(f"{ref}: lending-only, full text not readable. Find another copy.")
        names = [f["name"] for f in meta.get("files", []) if f.get("format") == "DjVuTXT"]
        if not names:
            raise SystemExit(f"{ref}: no full text on this item. Find another copy.")
        page = get(f"https://archive.org/stream/{key}/" + urllib.parse.quote(names[0]))
        m = re.search(r"<pre>(.*?)</pre>", page, re.S)
        body = html.unescape(m.group(1) if m else page)
    if len(body) < 500:
        raise SystemExit(f"{ref}: text came back empty")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = f"{p}.{os.getpid()}"
    with open(tmp, "w") as f:
        f.write(body)
    os.replace(tmp, p)
    return p

def main(a):
    if a[:1] == ["find"]:
        words = " AND ".join([w for w in re.findall(r"[\w']+", a[1]) if w.upper() not in ("AND", "OR", "NOT")])
        n = a[2] if len(a) > 2 else "15"
        q = f"(title:({words}) OR ({words})) AND mediatype:texts AND NOT access-restricted-item:true"
        u = "https://archive.org/advancedsearch.php?" + urllib.parse.urlencode(
            [("q", q), ("fl[]", "identifier"), ("fl[]", "title"), ("fl[]", "year"), ("rows", n), ("output", "json")])
        for d in json.loads(get(u)).get("response", {}).get("docs", []):
            print(f"ia:{d['identifier']} | {d.get('year','')} | {str(d.get('title'))[:110]}")
    elif a[:1] == ["text"]:
        p = text(a[1]); print(p, os.path.getsize(p), "bytes")
    elif a[:1] == ["grep"]:
        t = open(text(a[1])).read(); ctx = int(a[3]) if len(a) > 3 else 300; mx = int(a[4]) if len(a) > 4 else 6
        hits = list(re.finditer(a[2], t, re.I)); print(len(hits), "hits")
        for m in hits[:mx]:
            print(f"--- @{m.start()}\n" + t[max(0, m.start() - ctx): m.end() + ctx])
    else:
        print(__doc__)
if __name__ == "__main__":
    main(sys.argv[1:])
