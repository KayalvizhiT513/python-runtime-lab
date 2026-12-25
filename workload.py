"""Canonical little-endian dataset and query contract, no third-party dependencies."""
import struct
from pathlib import Path

ROW = struct.Struct("<IIII")
MASK = (1 << 32) - 1
GROUPS = 64
MAX_ROWS = 175_200_000

def generate(path, rows):
    if not 1 <= rows <= MAX_ROWS:
        raise ValueError("rows out of range")
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    # Batch generation; deterministic across Python versions.
    with path.open("wb") as f:
        for start in range(0, rows, 65536):
            chunk = bytearray()
            for i in range(start, min(rows, start + 65536)):
                x = (i * 2654435761 + 1013904223) & MASK
                chunk += ROW.pack(x % 1095, (x >> 16) % 8,
                                  (x >> 24) % 8, 1000 + x % 100000)
            f.write(chunk)

def partitions(n, workers):
    workers = min(n, workers)
    return [(i*n//workers, (i+1)*n//workers) for i in range(workers)]
