"""Tests for src.py: a request is never sent on to a server that is not open. Run: python3 research/tools/test_src.py"""
import os, sys, unittest, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import src

class SentOn(unittest.TestCase):
    def follow(self, to):
        asked = urllib.request.Request("https://archive.org/stream/some-book")
        return src.KnownHosts().redirect_request(asked, None, 302, "Found", {}, to)

    def test_stays_with_the_open_hosts(self):
        self.assertEqual(self.follow("https://archive.org/stream/some-book/some-book_djvu.txt").host, "archive.org")

    def test_stops_before_a_numbered_server(self):
        with self.assertRaisesRegex(SystemExit, "ia000001.us.archive.org, which is not open"):
            self.follow("https://ia000001.us.archive.org/1/items/some-book/some-book_djvu.txt")

    def test_follows_to_a_server_that_was_opened(self):
        src.OPEN.add("ia000001.us.archive.org")
        self.addCleanup(src.OPEN.discard, "ia000001.us.archive.org")
        self.assertEqual(self.follow("https://ia000001.us.archive.org/1/items/some-book/x.txt").host, "ia000001.us.archive.org")

class TypedPages(unittest.TestCase):
    def test_a_page_typed_from_a_picture_is_found_in_the_repository(self):
        with open(src.text("local:report_1789_leaf813")) as page:
            self.assertIn("110,955", page.read())

if __name__ == "__main__":
    unittest.main()
