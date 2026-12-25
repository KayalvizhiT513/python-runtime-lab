"""Static integrity checks for the standalone presentation route."""
import json
import re
import unittest
from html.parser import HTMLParser
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
class IDs(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids=[]
    def handle_starttag(self,tag,attrs):
        d=dict(attrs)
        if "id" in d:self.ids.append(d["id"])

class TheatreTests(unittest.TestCase):
    def test_markup_references(self):
        h=IDs()
        h.feed((ROOT/"dashboard/theatre.html").read_text())
        self.assertEqual(len(h.ids),len(set(h.ids)))
        js=(ROOT/"dashboard/theatre.js").read_text()
        refs=set(re.findall(r"\$\('([^']+)'\)",js))
        self.assertFalse(refs-set(h.ids)-{"embedded-sample"})
        self.assertIn("theatre.html",(ROOT/"dashboard/index.html").read_text())
    def test_replay_has_all_architectures(self):
        d=json.loads((ROOT/"dashboard/sample.json").read_text())
        expected={"py-seq","py-thread","py-process","ft-on","ft-off","rust-seq","rust-thread"}
        self.assertEqual({e["id"] for e in d["engines"]},expected)
        self.assertTrue(d["validated"])
        for e in d["engines"]:
            self.assertEqual(e["counts"],d["engines"][0]["counts"])
            self.assertEqual(e["sums"],d["engines"][0]["sums"])

if __name__=="__main__":unittest.main()
