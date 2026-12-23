import json, os, subprocess, sys, tempfile, unittest
TOOL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "stamp_ids.py")
SECTIONS = {"observations": "obs", "economy": "eco", "life": "life", "relations": "rel",
            "mother_country": "moc", "flows": "flw", "events": "evt", "primary_quotes": "quo"}

def dossier(**kw):
    d = {"id": "x", "name": "Curaçao “x”", "kind": "colony", "summary": "s"}
    for s in SECTIONS: d[s] = []
    d.update(sources=[{"id": "s1", "citation": "c"}], disputes=[], gaps=[])
    d.update(kw)
    return d

def strip(d):
    d = json.loads(json.dumps(d)); d.pop("id_counter", None)
    for s in SECTIONS:
        for it in d.get(s, []): it.pop("id", None)
    return d

class T(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.p = os.path.join(self.dir, "x.json")
    def put(self, d, **k):
        self.raw(d if isinstance(d, str) else json.dumps(d, **(k or dict(indent=1, ensure_ascii=False))))
    def raw(self, t): open(self.p, "w", encoding="utf-8", newline="").write(t)
    def text(self): return open(self.p, encoding="utf-8", newline="").read()
    def load(self): return json.loads(self.text())
    def run_tool(self, rc=0):
        r = subprocess.run([sys.executable, "-B", TOOL, self.p], capture_output=True, text=True)
        self.assertEqual(r.returncode, rc, r.stdout + r.stderr); return r.stdout + r.stderr
    def ids(self, sec): return [it["id"] for it in self.load()[sec]]

    def test_every_section_gets_its_code(self):
        self.put(dossier(**{s: [{"t": 1}, {"t": 2}] for s in SECTIONS})); self.run_tool()
        for s, c in SECTIONS.items(): self.assertEqual(self.ids(s), [f"x/{c}/001", f"x/{c}/002"])
        self.assertEqual(self.load()["id_counter"], {c: 2 for c in SECTIONS.values()})
        self.assertEqual(self.load()["sources"], [{"id": "s1", "citation": "c"}])
    def test_second_run_is_byte_identical(self):
        self.put(dossier(life=[{"t": "é"}])); self.run_tool(); a = self.text(); m = os.stat(self.p).st_mtime_ns
        self.run_tool(); self.assertEqual(a, self.text()); self.assertEqual(m, os.stat(self.p).st_mtime_ns)
    def test_deleted_last_item_number_is_not_reused(self):
        self.put(dossier(events=[{"t": i} for i in range(3)])); self.run_tool()
        d = self.load(); d["events"].pop(); d["events"].insert(0, {"t": "new"}); self.put(d); self.run_tool()
        self.assertEqual(self.ids("events"), ["x/evt/004", "x/evt/001", "x/evt/002"])
        self.assertEqual(self.load()["id_counter"]["evt"], 4)
    def test_emptied_section_goes_on_from_counter(self):
        self.put(dossier(flows=[{"t": 1}, {"t": 2}])); self.run_tool()
        d = self.load(); d["flows"] = [{"t": 3}]; self.put(d); self.run_tool()
        self.assertEqual(self.ids("flows"), ["x/flw/003"])
    def test_reordering_keeps_ids(self):
        self.put(dossier(life=[{"t": 1}, {"t": 2}])); self.run_tool()
        d = self.load(); d["life"].reverse(); self.put(d); a = self.text(); self.run_tool(); self.assertEqual(a, self.text())
    def test_format_kept(self):
        for k in (dict(indent=1, ensure_ascii=False), dict(indent=2), dict(indent=4, ensure_ascii=False), dict(indent="\t"), dict(ensure_ascii=False), dict()):
            for end in ("", "\n"):
                d = dossier(life=[{"t": "ñ \"{[,\\", "n": [1, {"id": "nested"}]}, {"t": 2.50}], events=[{"e": 1}])
                self.raw(json.dumps(d, **k) + end); self.run_tool(); t = self.text()
                self.assertEqual(t, json.dumps(json.loads(t), **k) + end); self.assertEqual(strip(json.loads(t)), strip(d))
    def test_odd_hand_formatting_kept_byte_for_byte(self):
        self.raw('{\r\n  "id" : "x",\r\n  "life": [ {"t":1.50, "l": ["a","b"]},\r\n    { "t": 2 } ],\r\n  "events": []\r\n}\r\n')
        self.run_tool(); t = self.text()
        self.assertIn('{"id": "x/life/001", "t":1.50, "l": ["a","b"]}', t); self.assertIn('{ "id": "x/life/002", "t": 2 }', t)
        self.assertNotIn("\n", t.replace("\r\n", "")); a = t; self.run_tool(); self.assertEqual(a, self.text())
    def test_only_lines_added(self):
        d = dossier(life=[{"t": 1}, {"t": 2}]); self.put(d); old = self.text().split("\n"); self.run_tool()
        new = iter(self.text().split("\n")); self.assertTrue(all(l in new for l in old))
    def test_past_999(self):
        self.put(dossier(observations=[{"t": i} for i in range(1001)])); self.run_tool()
        self.assertEqual(self.ids("observations")[998:], ["x/obs/999", "x/obs/1000", "x/obs/1001"]); a = self.text()
        self.run_tool(); self.assertEqual(a, self.text())
    def refused(self, d, word):
        self.put(d); a = self.text(); self.assertIn(word, self.run_tool(rc=1)); self.assertEqual(a, self.text())
    def stamped(self):
        self.put(dossier(life=[{"t": 1}, {"t": 2}], events=[{"t": 1}])); self.run_tool(); return self.load()
    def test_refuses_copied_id(self):
        d = self.stamped(); d["life"].append(dict(d["life"][0])); self.refused(d, "used twice")
    def test_refuses_wrong_section_or_dossier_or_shape(self):
        for bad in ("x/evt/001", "y/life/003", "x/life/3", "x/life/000", "x/life/0003", None, 7, "", "x/life/003\n"):
            d = self.stamped(); d["life"].append({"id": bad}); self.refused(d, "life[2]")
    def test_refuses_lost_counter(self):
        d = self.stamped(); del d["id_counter"]; self.refused(d, "id_counter")
    def test_refuses_counter_below_ids_in_use(self):
        d = self.stamped(); d["id_counter"]["life"] = 1; self.refused(d, "id_counter")
    def test_refuses_bad_counter(self):
        for bad in ({"life": 2}, "x", dict.fromkeys(SECTIONS.values(), "2"), dict.fromkeys(SECTIONS.values(), True)):
            d = self.stamped(); d["id_counter"] = bad; self.refused(d, "id_counter")
    def test_refuses_wrong_file_name_and_non_objects(self):
        self.refused(dossier(id="other"), "file name"); self.refused(dossier(life=["text"]), "life[0]"); self.refused(dossier(life=[{}]), "life[0]")
        self.refused(dossier(life={"a": 1}), "life")
    def test_refuses_broken_or_repeated_json(self):
        self.refused('{"id": "x", "life": [', "x.json")
        self.refused('{"id": "x", "life": [{"t": 1}], "life": [{"t": 2}]}', "life")
    def test_one_bad_file_does_not_stop_the_rest(self):
        self.put(dossier(life=[{"t": 1}])); bad = os.path.join(self.dir, "bad.json"); open(bad, "w").write("{")
        r = subprocess.run([sys.executable, "-B", TOOL, bad, self.p], capture_output=True, text=True)
        self.assertEqual(r.returncode, 1); self.assertEqual(self.ids("life"), ["x/life/001"])
        self.assertEqual(sorted(os.listdir(self.dir)), ["bad.json", "x.json"])
unittest.main()
