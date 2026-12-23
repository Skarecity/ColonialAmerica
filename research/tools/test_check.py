"""Tests for check.py: python3 research/tools/test_check.py. No network: the cited texts are written to a cache of our own."""
import copy, json, os, subprocess, sys, tempfile, unittest
TOOL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "check.py")
REAL = "the ship came in the month of June with three hundred casks of sugar for the merchants of Bristol"
MORE = "they sent back iron hoops, linen cloth and a great store of salted beef to the island"
FALSE = "no such words were ever printed anywhere in this small book about colonial shipping"
FILLER = "Nothing of note happened on that day, and the clerk wrote as much in his ledger. " * 12

ITEM = {"text": "t", "source_ids": ["book"], "verification": "read_in_source", "evidence": REAL}

def dossier(**kw):
    d = {"id": "x", "name": "X", "kind": "colony", "summary": "s"}
    for k in ("observations", "economy", "life", "relations", "mother_country", "flows", "events", "primary_quotes"): d[k] = []
    d.update(sources=[{"id": "book", "citation": "c", "ref": "local:book"}, {"id": "other", "citation": "c", "ref": "local:other"},
                      {"id": "unread", "citation": "c"}], disputes=[], gaps=[])
    d.update(kw)
    return d

class T(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        for name, words in (("book", REAL), ("other", MORE)):
            with open(os.path.join(self.dir, name + ".txt"), "w") as f: f.write(FILLER + words + ". " + FILLER)

    def check(self, d):
        p = os.path.join(self.dir, "x.json")
        with open(p, "w") as f: json.dump(d, f)
        r = subprocess.run([sys.executable, "-B", TOOL, p], capture_output=True, text=True, env={**os.environ, "SRC_CACHE": self.dir})
        self.assertEqual(r.returncode, 0 if "RESULT PASS" in r.stdout else 1, r.stdout + r.stderr)
        return r.stdout

    def passes(self, d, further):
        out = self.check(d)
        self.assertIn("RESULT PASS", out)
        self.assertIn(f"{further}/{further} further ones", out)

    def fails(self, d, where, why="evidence not found"):
        out = self.check(d)
        self.assertIn("RESULT FAIL", out)
        self.assertIn(f"ERROR {where}: {why}", out)

    def item(self, **kw): return dossier(life=[{**copy.deepcopy(ITEM), **kw}])

    def test_main_evidence(self):
        self.passes(self.item(), 0)
        self.fails(self.item(evidence=FALSE), "life[0]")

    def test_more_evidence_is_looked_for_in_the_source_it_names(self):
        self.passes(self.item(more_evidence=[{"source_id": "other", "evidence": MORE}]), 1)
        self.fails(self.item(more_evidence=[{"source_id": "other", "evidence": MORE}, {"source_id": "other", "evidence": FALSE}]),
                   "life[0].more_evidence[1].evidence")
        self.fails(self.item(more_evidence=[{"source_id": "book", "evidence": MORE}]), "life[0].more_evidence[0].evidence")

    def test_more_evidence_needs_a_known_source_that_can_be_read(self):
        self.fails(self.item(more_evidence=[{"source_id": "ghost", "evidence": MORE}]), "life[0].more_evidence[0].evidence", "unknown source ghost")
        self.fails(self.item(more_evidence=[{"source_id": "unread", "evidence": MORE}]), "life[0].more_evidence[0].evidence",
                   "read_in_source needs a source with a ref")

    def test_numbered_evidence_is_looked_for_in_the_sources_of_the_item(self):
        both = ["book", "other"]
        self.passes(self.item(source_ids=both, evidence_2=MORE, evidence_3=REAL), 2)
        for key in ("evidence_2", "evidence_3", "evidence_8"):
            self.fails(self.item(source_ids=both, **{key: FALSE}), f"life[0].{key}")
        self.fails(self.item(evidence_2=MORE), "life[0].evidence_2")

    def test_evidence_more_as_a_list_or_as_one_passage(self):
        self.passes(self.item(evidence_more=[REAL, REAL]), 2)
        self.passes(self.item(evidence_more=REAL), 1)
        self.fails(self.item(evidence_more=[REAL, FALSE]), "life[0].evidence_more[1]")
        self.fails(self.item(evidence_more=FALSE), "life[0].evidence_more")

    def test_evidence_deeper_in_an_item(self):
        hand = lambda words: [{"place": "p", "sources": [{"source_id": "other", "evidence": words}]}]
        self.passes(self.item(changed_hands=hand(MORE)), 1)
        self.fails(self.item(changed_hands=hand(FALSE)), "life[0].changed_hands[0].sources[0].evidence")

    def test_evidence_in_tables_beside_the_items(self):
        row = {"title": "t", "source_ids": ["other"], "verification": "read_in_source"}
        self.passes(dossier(tables={"a": {**row, "evidence": MORE}}), 1)
        self.fails(dossier(tables={"a": {**row, "evidence": FALSE}}), "tables.a.evidence")
        self.passes(dossier(series={"b": {**row, "evidence": [{"source_id": "book", "evidence": REAL}]}}), 1)
        self.fails(dossier(series={"b": {**row, "evidence": [{"source_id": "book", "evidence": FALSE}]}}), "series.b.evidence[0].evidence")
        self.passes(dossier(comparison={"extra_evidence": [{**row, "key": "k", "evidence": MORE}]}), 1)
        self.fails(dossier(comparison={"extra_evidence": [{**row, "key": "k", "evidence": FALSE}]}), "comparison.extra_evidence[0].evidence")

    def test_an_item_that_was_not_read(self):
        snippet = dict(verification="search_snippet", evidence=FALSE)
        self.passes(self.item(**snippet, evidence_2=FALSE), 0)
        self.passes(self.item(**snippet, more_evidence=[{"source_id": "unread", "evidence": FALSE}]), 0)
        self.passes(self.item(**snippet, more_evidence=[{"source_id": "other", "evidence": MORE}]), 1)
        self.fails(self.item(**snippet, more_evidence=[{"source_id": "other", "evidence": FALSE}]), "life[0].more_evidence[0].evidence")

    def test_an_empty_passage(self):
        for empty in ("", None, 5 * "."):
            self.fails(self.item(evidence_2=empty), "life[0].evidence_2", "needs a passage copied from the source")

    def test_an_entry_without_an_evidence_field(self):
        """A passage under a wrong name, such as "quote", must not slip through untested."""
        entry = {"source_id": "other", "quote": FALSE}
        why = "needs a passage copied from the source"
        self.fails(self.item(more_evidence=[{"source_id": "other", "evidence": MORE}, entry]), "life[0].more_evidence[1]", why)
        self.fails(self.item(more_evidence=entry), "life[0].more_evidence", why)
        self.fails(self.item(verification="recalled", more_evidence=[{"quote": FALSE}]), "life[0].more_evidence[0]", why)
        row = {"title": "t", "source_ids": ["other"], "verification": "read_in_source"}
        self.fails(dossier(series={"b": {**row, "evidence": [entry]}}), "series.b.evidence[0]", why)

    def test_words_that_only_look_like_evidence_fields(self):
        self.passes(self.item(date_in_evidence=False, evidence_note="ours", note="more evidence is wanted"), 0)

if __name__ == "__main__":
    unittest.main()
