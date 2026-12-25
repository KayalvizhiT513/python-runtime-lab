"""Selected-mode runner regression tests (no Rust or free-threaded install required)."""
from pathlib import Path
import tempfile
import unittest
from benchmark import benchmark

class SelectedBenchmarkTests(unittest.TestCase):
    def test_selected_runs_and_progress(self):
        events=[]
        with tempfile.TemporaryDirectory() as tmp:
            d=benchmark(rows=1000,workers=2,days=365,region=1,grouping="category",
                        rounds=2,repeats=2,engine_ids=["py-seq","py-thread"],build=False,
                        output=Path(tmp)/"result.json",progress=events.append)
            self.assertEqual([e["id"] for e in d["engines"]],["py-seq","py-thread"])
            self.assertTrue(d["validated"])
            self.assertEqual(d["engines"][0]["counts"],d["engines"][1]["counts"])
            self.assertEqual(d["engines"][0]["sums"],d["engines"][1]["sums"])
            self.assertEqual(d["requested_engines"],["py-seq","py-thread"])
            self.assertEqual(events[-1],{"stage":"complete","completed":4,"total":4})
            self.assertEqual(sum(e["stage"]=="validated" for e in events),4)
            self.assertTrue((Path(tmp)/"result.json").is_file())

    def test_invalid_selection(self):
        with self.assertRaises(ValueError):
            benchmark(rows=1000,engine_ids=["invented"],build=False)
        with self.assertRaises(ValueError):
            benchmark(rows=1000,engine_ids=["py-seq","py-seq"],build=False)

if __name__=="__main__":
    unittest.main()
