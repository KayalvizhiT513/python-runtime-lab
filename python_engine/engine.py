"""Identical kernel for sequential, threaded and multiprocessing CPython."""
import argparse
import concurrent.futures as futures
import gc
import json
import multiprocessing as mp
import os
from pathlib import Path
import resource
import sys
from time import perf_counter, thread_time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from workload import ROW, partitions, GROUPS

def gil_enabled():
    return getattr(sys, "_is_gil_enabled", lambda: True)()

def kernel(rows, start, end, days, region, grouping, rounds):
    # Fixed cardinality, identical indexed accumulators in both languages.
    counts, sums = [0]*GROUPS, [0]*GROUPS
    for i in range(start, end):
        day, r, c, value = rows[i]
        if day >= days or (region != -1 and r != region):
            continue
        key = r*8+c if grouping == "region" else c*8+r
        x = value
        for _ in range(rounds):
            x = (x * 33 + day + c) & 0xFFFFFF
        counts[key] += 1
        sums[key] += x
    return counts, sums

def timed_kernel(rows, start, end, days, region, grouping, rounds):
    a, cpu = perf_counter(), thread_time()
    counts, sums = kernel(rows, start, end, days, region, grouping, rounds)
    return counts, sums, perf_counter()-a, thread_time()-cpu

def process_kernel(task):
    rows, args = task
    return timed_kernel(rows, 0, len(rows), *args)

def ready():
    return os.getpid()

def run(path, mode, workers, days, region, grouping, rounds):
    phases = {}
    gc_seconds, gc_events = 0.0, 0
    gc_start = None
    def on_gc(phase, info):
        nonlocal gc_seconds, gc_events, gc_start
        if phase == "start":
            gc_start = perf_counter()
        elif gc_start is not None:
            gc_seconds += perf_counter() - gc_start
            gc_events += 1
            gc_start = None
    gc.callbacks.append(on_gc)
    started = perf_counter()
    try:
        t = perf_counter()
        raw = Path(path).read_bytes()
        phases["read"] = perf_counter()-t
        if not raw or len(raw) % ROW.size:
            raise ValueError("invalid dataset")
        t = perf_counter()
        rows = list(ROW.iter_unpack(raw))
        phases["convert"] = perf_counter()-t
        n = len(rows)
        workers = 1 if mode == "sequential" else min(workers,n)
        bounds = partitions(n,workers)
        args = (days,region,grouping,rounds)
        t = perf_counter()
        pool = None
        if mode == "threads":
            pool = futures.ThreadPoolExecutor(max_workers=workers)
        elif mode == "processes":
            pool = futures.ProcessPoolExecutor(max_workers=workers, mp_context=mp.get_context("spawn"))
            # Slicing/pickling and worker startup are explicitly part of the measured experiment.
        phases["prepare"] = perf_counter()-t
        t = perf_counter()
        try:
            if mode == "sequential":
                partial = [timed_kernel(rows,0,n,*args)]
            elif mode == "threads":
                jobs = [pool.submit(timed_kernel,rows,a,b,*args) for a,b in bounds]
                partial = [j.result() for j in jobs]
            else:
                jobs = [pool.submit(process_kernel,(rows[a:b],args)) for a,b in bounds]
                partial = [j.result() for j in jobs]
            phases["execute"] = perf_counter()-t
        finally:
            t = perf_counter()
            if pool:
                pool.shutdown()
            phases["shutdown"] = perf_counter()-t
        t = perf_counter()
        counts = [sum(p[0][k] for p in partial) for k in range(GROUPS)]
        sums = [sum(p[1][k] for p in partial) for k in range(GROUPS)]
        phases["merge"] = perf_counter()-t
        t = perf_counter()
        del rows, raw
        phases["cleanup"] = perf_counter()-t
        total = perf_counter()-started
        rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        rss_bytes = rss if sys.platform == "darwin" else rss * 1024
        return dict(rows=n, workers=workers, runtime=sys.version.split()[0],
                    gil_enabled=gil_enabled(), phases=phases, total=total,
                    worker_wall=[p[2] for p in partial], worker_cpu=[p[3] for p in partial],
                    parent_gc_seconds=gc_seconds, parent_gc_events=gc_events,
                    parent_peak_rss_bytes=rss_bytes, counts=counts, sums=sums)
    finally:
        gc.callbacks.remove(on_gc)

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("path"); p.add_argument("mode", choices=["sequential","threads","processes"])
    p.add_argument("workers",type=int); p.add_argument("days",type=int)
    p.add_argument("region",type=int); p.add_argument("grouping",choices=["region","category"])
    p.add_argument("rounds",type=int)
    a=p.parse_args()
    print(json.dumps(run(a.path,a.mode,a.workers,a.days,a.region,a.grouping,a.rounds)))
