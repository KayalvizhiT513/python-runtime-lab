"""Run comparable engines, validate every group, and export measured JSON."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import platform
import shutil
import statistics
import subprocess
import sys
import tempfile
from workload import generate, MAX_ROWS

ENGINE_IDS = ("py-seq", "py-thread", "py-process", "ft-on", "ft-off", "rust-seq", "rust-thread")
ROOT = Path(__file__).resolve().parent
ENGINE = ROOT / "python_engine/engine.py"
RUST = ROOT / "rust/target/release" / ("runtime-lab.exe" if os.name == "nt" else "runtime-lab")

def probe(exe, flags=()):
    return json.loads(subprocess.check_output([exe,*flags,"-c",
        "import sys,json,sysconfig; print(json.dumps({'version':list(sys.version_info[:3]),'gil':getattr(sys,'_is_gil_enabled',lambda:True)(),'free_build':bool(sysconfig.get_config_var('Py_GIL_DISABLED'))}))"],text=True))

def find_free(explicit=None):
    for exe in [explicit] if explicit else ["python3.14t","python3.13t"]:
        if exe and (shutil.which(exe) or Path(exe).is_file()):
            return exe
    return None

def benchmark(rows=250000, workers=4, days=730, region=-1, grouping="region",
              rounds=8, repeats=3, python=sys.executable, free_python=None,
              output=None, build=True, allow_large=False, engine_ids=None, progress=None):
    if not 1<=rows<=MAX_ROWS or not 1<=workers<=32 or not 1<=repeats<=10:
        raise ValueError("Invalid rows, workers or repeats")
    if not 1<=days<=1095 or not -1<=region<=7 or grouping not in ("region","category") or not 1<=rounds<=100:
        raise ValueError("Invalid query")
    if rows>5_000_000 and not allow_large:
        raise ValueError("More than 5M rows requires --allow-large; Python tuples and process copies may exhaust RAM")
    if engine_ids is not None and (not engine_ids or len(set(engine_ids)) != len(engine_ids) or any(x not in ENGINE_IDS for x in engine_ids)):
        raise ValueError("Invalid engine selection")
    base=probe(python)
    if not base["gil"] or base["free_build"]:
        raise ValueError("--python must point to conventional GIL-enabled CPython")
    skipped={}
    specs=[("py-seq","Python / sequential",[python, str(ENGINE)],"sequential"),
           ("py-thread","Python / threads",[python,str(ENGINE)],"threads"),
           ("py-process","Python / processes",[python,str(ENGINE)],"processes")]
    free=find_free(free_python)
    if free:
        try:
            off=probe(free,("-X","gil=0")); on=probe(free,("-X","gil=1"))
            if off["gil"] or not on["gil"] or not off["free_build"]:
                raise ValueError("GIL toggle verification failed")
            specs.extend([("ft-on","Free-threaded build / GIL on",[free,"-X","gil=1",str(ENGINE)],"threads"),
                          ("ft-off","Free-threaded Python / GIL off",[free,"-X","gil=0",str(ENGINE)],"threads")])
        except (ValueError, OSError, subprocess.SubprocessError) as e:
            skipped["free-threaded"]=str(e)
    else:
        skipped["free-threaded"]="Install python3.14t (or pass --free-python)."
    cargo=shutil.which("cargo")
    if cargo and build:
        subprocess.run([cargo,"build","--release","--manifest-path",str(ROOT/"rust/Cargo.toml")],check=True,stdout=sys.stderr)
    if RUST.is_file():
        specs.extend([("rust-seq","Rust / sequential",[str(RUST)],"sequential"),
                      ("rust-thread","Rust / threads",[str(RUST)],"threads")])
    else:
        skipped["rust"]="Install Rust and run cargo build --release --manifest-path rust/Cargo.toml."
    if engine_ids is not None:
        specs=[spec for spec in specs if spec[0] in engine_ids]
        if not any(x.startswith("rust-") for x in engine_ids):
            skipped.pop("rust",None)
        if not any(x.startswith("ft-") for x in engine_ids):
            skipped.pop("free-threaded",None)
    if not specs:
        raise ValueError("No selected engine is available: " + str(skipped))
    def report(stage, **detail):
        if progress:
            progress(dict(stage=stage, **detail))
    raw={key:[] for key,_,_,_ in specs}
    completed=0
    total_runs=len(specs)*repeats
    reference=None
    with tempfile.TemporaryDirectory(prefix="runtime-lab-") as tmp:
        path=Path(tmp)/"rows.bin"
        report("dataset", completed=0, total=total_runs)
        generate(path,rows)
        # Warm filesystem cache independently of measured engines.
        with path.open("rb") as f:
            while f.read(1024*1024):
                pass
        for trial in range(repeats):
            # Rotate ordering to reduce systematic warmup/thermal effects.
            order=specs[trial%len(specs):]+specs[:trial%len(specs)]
            for key,label,prefix,mode in order:
                print(f"Trial {trial+1}/{repeats}: {label}",file=sys.stderr,flush=True)
                report("running", engine=key, label=label, trial=trial+1, repeats=repeats, completed=completed, total=total_runs)
                cmd=[*prefix,str(path),mode,str(workers),str(days),str(region),grouping,str(rounds)]
                result=json.loads(subprocess.check_output(cmd,text=True))
                if key=="ft-off" and result["gil_enabled"] is not False:
                    raise RuntimeError("GIL unexpectedly enabled")
                if key=="ft-on" and result["gil_enabled"] is not True:
                    raise RuntimeError("GIL unexpectedly disabled")
                actual=(result["counts"],result["sums"])
                if reference is None:
                    reference=actual
                if actual!=reference:
                    raise RuntimeError(f"INVALID: {label} returned different aggregates")
                raw[key].append(result)
                completed+=1
                report("validated", engine=key, label=label, trial=trial+1, repeats=repeats, completed=completed, total=total_runs)
    engines=[]
    for key,label,_,_ in specs:
        trials=raw[key]
        median=statistics.median(x["total"] for x in trials)
        # Select an actual run to preserve additive phase timings.
        chosen=min(trials,key=lambda x:abs(x["total"]-median))
        engines.append(dict(id=key,label=label,median_total=median,
                            min_total=min(x["total"] for x in trials),
                            max_total=max(x["total"] for x in trials),
                            trials=trials,**chosen))
    same_version=bool(free and "ft-off" in raw and base["version"]==off["version"])
    result={"schema_version":1,"kind":"measured","created_at":datetime.now(timezone.utc).isoformat(),
            "machine":{"os":platform.platform(),"architecture":platform.machine(),"logical_cpus":os.cpu_count(),
                       "python":base["version"],"matched_free_threaded_version":same_version},
            "query":{"rows":rows,"workers":workers,"days":days,"region":region,"grouping":grouping,"rounds":rounds,"repeats":repeats},
            "validated":True,"matched_records":sum(reference[0]),"total_sum":sum(reference[1]),
            "engines":engines,"skipped":skipped,"requested_engines":list(engine_ids) if engine_ids else list(ENGINE_IDS)}
    if output:
        path=Path(output);path.parent.mkdir(parents=True,exist_ok=True)
        temp=path.with_suffix(".tmp");temp.write_text(json.dumps(result,indent=2)+"\n");temp.replace(path)
    report("complete",completed=total_runs,total=total_runs)
    return result

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--rows",type=int,default=250000);p.add_argument("--workers",type=int,default=4)
    p.add_argument("--days",type=int,default=730);p.add_argument("--region",type=int,default=-1)
    p.add_argument("--grouping",choices=["region","category"],default="region")
    p.add_argument("--rounds",type=int,default=8);p.add_argument("--repeats",type=int,default=3)
    p.add_argument("--python",default=sys.executable);p.add_argument("--free-python")
    p.add_argument("--output",default=str(ROOT/"results/latest.json"))
    p.add_argument("--engines",nargs="+",choices=ENGINE_IDS)
    p.add_argument("--no-build",action="store_true");p.add_argument("--allow-large",action="store_true")
    a=p.parse_args();opts=vars(a);opts["build"]=not opts.pop("no_build");opts["engine_ids"]=opts.pop("engines")
    result=benchmark(**opts)
    for e in result["engines"]:
        print(f'{e["label"]:38s} {e["median_total"]*1000:9.1f} ms')
    print("Validated all group counts and sums. Missing engines:",result["skipped"])
if __name__=="__main__":
    main()
