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
    def test_graphics_on_landing_screen(self):
        landing=(ROOT/"dashboard/index.html").read_text()
        self.assertIn('url=react/',landing)
        self.assertIn('theatre.html',landing)
        self.assertTrue((ROOT/'dashboard/react/index.html').exists())
        theatre=(ROOT/"dashboard/theatre.html").read_text()
        first=theatre.split('id="s0">',1)[1].split('</section>',1)[0]
        self.assertIn('class="journey"',first)
        self.assertEqual(first.count('class="packet object"'),5)
        self.assertEqual(first.count('class="packet typed"'),5)
        self.assertIn('id="open-pipeline"',first)
        self.assertIn('href="details.html"',theatre)
        css=(ROOT/"dashboard/theatre-motion.css").read_text()
        self.assertIn('@keyframes packetTravel',css)
        self.assertIn('animation:packetTravel',css)
        self.assertIn('react/',(ROOT/"dashboard/details.html").read_text())
    def test_split_variations_and_stage_coverage(self):
        theatre=(ROOT/"dashboard/theatre.html").read_text()
        screen=theatre.split('id="s1">',1)[1].split('</section>',1)[0]
        for name in ("py-seq","py-thread","py-process","ft-on","ft-off"):
            self.assertIn(f'data-split="{name}"',screen)
        self.assertIn('id="pipeline"',screen)
        self.assertNotIn('<table',screen)
        self.assertIn('id="comparison-pipeline"',theatre)
        self.assertIn('drawFlowRow',(ROOT/'dashboard/theatre.js').read_text())
        self.assertIn('flowGlyph',(ROOT/'dashboard/theatre.js').read_text())
        self.assertIn('id="modes-dialog"',theatre)
        js=(ROOT/"dashboard/theatre.js").read_text()
        for phase in ("read","convert","prepare","execute","shutdown","merge","cleanup","other"):
            self.assertIn(f"['{phase}',",js)
    def test_replay_has_all_architectures(self):
        d=json.loads((ROOT/"dashboard/sample.json").read_text())
        expected={"py-seq","py-thread","py-process","ft-on","ft-off","rust-seq","rust-thread"}
        self.assertEqual({e["id"] for e in d["engines"]},expected)
        self.assertTrue(d["validated"])
        for e in d["engines"]:
            self.assertEqual(e["counts"],d["engines"][0]["counts"])
            self.assertEqual(e["sums"],d["engines"][0]["sums"])

if __name__=="__main__":unittest.main()
