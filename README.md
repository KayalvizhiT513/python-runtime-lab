# Runtime Lab — How Far Can We Push Python?

An open, reproducible demonstration of one CPU-bound analytical query across conventional CPython, multiprocessing, free-threaded CPython and Rust. Built for a ChennaiPy talk. All records and calculations are synthetic.

## Run on macOS / Linux

Install stable Rust with rustup, conventional CPython 3.14 and its optional free-threaded build (e.g. the python.org macOS installer offers a free-threaded option). No Python packages or Rust crates are required.

```sh
git clone https://github.com/KayalvizhiT513/python-runtime-lab.git
cd python-runtime-lab
cargo build --release --manifest-path rust/Cargo.toml
python3.14 benchmark.py --rows 1000000 --workers 4 --free-python python3.14t
python3.14 serve.py --free-python python3.14t
```

Open **http://127.0.0.1:8000** for the React / TypeScript fullscreen presentation (the default landing screen). The production bundle is committed, so running the lab needs no Node installation or network access. The original dependency-free presentation is available at **http://127.0.0.1:8000/theatre.html** as a fallback. Choose Setup → Run on this machine → Run baseline now to start actual Python and Rust benchmarks. In Compare, use Run comparison to measure free-threaded Python with GIL on/off and threaded Rust directly. Recorded replay is the default. The animated data packets and GIL gate are conceptual, not measured scheduling traces. In Time split, switch among all five Python variants; each pairs with Rust at the same worker count. Selecting an unmeasured variation runs its available modes locally, and Run pair repeats the measurement. The animated XYFlow pipelines with Motion components show the measured wall time directly on the read, decode, prepare, execute, shutdown, merge and cleanup nodes; residual time is labelled separately. Each runtime uses a different conceptual worker glyph (single worker, GIL-gated threads, independent processes or parallel threads). Compare automatically measures missing local modes. All modes shows compact stage-by-stage flow comparisons and can run all seven engines; the measurement guide explains all eight additive wall-clock phases and the separate GC and worker-CPU diagnostics. The detailed dashboard remains available at **http://127.0.0.1:8000/details.html**, or use Details in the presentation header. The dashboard runs the two selected architectures one after the other, displays comparable time splits, and retains the first run as a baseline. After the first run, change Python or Rust architecture (or worker count) and rerun the same locked workload; the screen shows stage-level improvements and the remaining gap. Free-threaded selection also runs its GIL-on control. It can import/export measured JSON; architecture diagrams are explicitly conceptual. For static replay, serve dashboard/ with `python3 -m http.server 8000 --directory dashboard` and import a result JSON. Live execution is unavailable in static mode.

If Rust or free-threaded CPython is missing, the runner reports it and executes the available engines; the dashboard never invents missing numbers. The included replay sample comes from the successful [GitHub Actions benchmark](https://github.com/KayalvizhiT513/python-runtime-lab/actions/runs/51826288080) on a four-core Linux CI runner, with all seven engines validated. It is **not a hardware claim about your Mac**. Load it using Replay sample; selecting other recorded architectures replays the original measurements rather than starting new computations. Generate a full local result before presenting.

## Experiment sequence

- CPython sequential — baseline.
- CPython threads — same kernel, contiguous partitions.
- CPython processes — spawn workers, materialise and transfer partitions, merge results.
- Free-threaded CPython, GIL on vs off — same binary and kernel. Verify GIL state at runtime.
- Rust sequential and threaded — same fixed-width input, query and partitions, compiled in release mode.

Use matching Python patch versions where possible; the report records whether versions match. A direct GIL-enabled vs disabled comparison within the free-threaded build is the more controlled comparison, not a pure measure of time waiting on the GIL.

## Workload / measurement

Each binary record has four little-endian u32 fields (day, region, category, value). A deterministic input file is generated once, outside timing. Each engine reads the same file. Filter by day and region, group into 64 groups in user-selected dimension order, apply a bounded integer recurrence, and aggregate exact counts and sums. Every group in every trial must match. No floating point rounding or algorithm substitution.

Reported wall-clock phases: read, decode/materialise, prepare, dispatch-to-results (execute), shutdown, merge, cleanup, and residual overhead. The Python and Rust paths consciously represent the same logical row differently (Python tuples/ints vs Rust inline u32s). All decode timing includes actual format decoding, not just object conversion. No timestamp calls inside the hot loop.

**Interpretation:** execute includes worker lifecycle/dispatch, computation and any result transfer. Multiprocessing includes spawning, slice construction and pickle/IPC; these are not independently instrumented in this version. Thread time is separately recorded for Python workers and can be divided by execution wall time to estimate concurrent CPU use during the kernel. Rust worker CPU time and peak RSS are not measured in this version. Python RSS and cyclic GC measurements cover the parent only, not the complete process tree. GC time overlaps wall-clock phases, and reference counting is not directly timed. Never label the Python/Rust difference as pure interpreter overhead or GC overhead.

The benchmark rotates trial order and warms the file cache before measuring. Every engine runs in a new process each trial; interpreter startup and compilation are excluded, while internal worker startup is included. A real trial nearest the median is used for the additive chart; median/min/max and every raw trial are exported.

## CLI

```sh
python3.14 benchmark.py --rows 1000000 --workers 4 --days 730 --region -1 --grouping region --rounds 8 --repeats 3 --free-python python3.14t --output results/latest.json
```

Use `--engines py-seq rust-seq` to limit the CLI to selected modes; the default remains the full suite. Use `--python` to specify conventional CPython and `--free-python` to specify its free-threaded counterpart. The live UI caps runs at two million rows; CLI runs above five million require `--allow-large`. The generator allows 175.2M records, but that is not a recommended in-memory Python workload on a 24GB machine. Tuple materialisation and process copies can exhaust memory. Start at 100K–1M, then scale selectively.

## Tests

```sh
python3 -m unittest discover -s tests -v
cargo test --manifest-path rust/Cargo.toml
```

The GitHub workflow (if available) builds Rust, installs both CPython variants, checks the full cross-engine equivalence and uploads a measured JSON report for offline replay. Hosted CI timings are environment-specific, not a replacement for a same-machine laptop run.

## Talk flow

1. Identical analytical workload and output.
2. GIL-constrained CPU-bound threads, then separate processes.
3. Decode/object representation, cyclic GC, and interpreter work.
4. Parallelism with the GIL disabled.
5. Remaining gap (if measured) against native Rust — no conclusion is hardcoded.

The goal is to distinguish parallelism from the cost of each operation, not to claim that Rust always beats Python.

## Frontend development

React + TypeScript, Vite, Motion and XYFlow. The Python benchmark API is unchanged. With the Python server running, use `cd frontend && npm ci && npm run dev` to develop (Vite proxies the local benchmark API). Build with `npm run build`; it writes the self-contained static bundle to `dashboard/react/`. Commit that bundle with the source and lockfile so presentations work offline.
