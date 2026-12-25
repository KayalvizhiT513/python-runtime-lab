import tempfile
import unittest
from pathlib import Path
from python_engine.engine import kernel, run
from workload import generate, partitions, ROW

class KernelTests(unittest.TestCase):
    def test_known(self):
        rows=[(2,1,3,1000),(9,1,3,2000),(3,2,0,3000)]
        c,s=kernel(rows,0,3,5,1,"region",1)
        self.assertEqual((sum(c),s[11]),(1,33005))
        c,s=kernel(rows,0,3,5,1,"category",1)
        self.assertEqual((sum(c),s[25]),(1,33005))

    def test_partitions(self):
        self.assertEqual(partitions(7,3),[(0,2),(2,4),(4,7)])

    def test_modes(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/"data.bin"
            generate(path,1003)
            self.assertEqual(path.stat().st_size,1003*ROW.size)
            args=(365,-1,"category",3)
            base=run(path,"sequential",1,*args)
            for mode in ("threads","processes"):
                other=run(path,mode,3,*args)
                self.assertEqual((base["counts"],base["sums"]),(other["counts"],other["sums"]))
                self.assertLessEqual(sum(other["phases"].values()),other["total"])
