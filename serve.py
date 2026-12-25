"""Local-only dashboard server and benchmark endpoint."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import argparse
import json
import threading
import sys
import shutil
import subprocess
from benchmark import benchmark, ROOT, RUST, find_free, probe, ENGINE_IDS

LOCK=threading.Lock()
PROGRESS_LOCK=threading.Lock()
PROGRESS={"stage":"idle","completed":0,"total":0}
SETTINGS={}
CAPABILITIES={}

def set_progress(data):
    with PROGRESS_LOCK:
        PROGRESS.clear()
        PROGRESS.update(data)

def capabilities(python, free_python):
    available={"py-seq":True,"py-thread":True,"py-process":True,
               "rust-seq":RUST.is_file(),"rust-thread":RUST.is_file(),
               "ft-on":False,"ft-off":False}
    free=find_free(free_python)
    if free:
        try:
            off=probe(free,("-X","gil=0")); on=probe(free,("-X","gil=1"))
            enabled=off["free_build"] and not off["gil"] and on["gil"]
            available.update({"ft-on":enabled,"ft-off":enabled})
        except (ValueError,OSError,subprocess.SubprocessError):
            pass
    return available

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(ROOT/"dashboard"),**kwargs)
    def do_GET(self):
        if self.path=="/api/status":
            self.send_json(200,{"available":True,"engines":CAPABILITIES})
        elif self.path=="/api/progress":
            with PROGRESS_LOCK:
                snapshot=dict(PROGRESS)
            self.send_json(200,snapshot)
        elif self.path=="/api/latest":
            path=ROOT/"results/latest.json"
            self.send_json(200,json.loads(path.read_text())) if path.exists() else self.send_json(404,{"error":"No local run yet"})
        else:
            super().do_GET()
    def send_json(self,status,data):
        b=json.dumps(data).encode()
        self.send_response(status);self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(b)));self.send_header("Cache-Control","no-store")
        self.end_headers();self.wfile.write(b)
    def do_POST(self):
        if self.path!="/api/run":
            self.send_json(404,{"error":"Not found"});return
        origin=self.headers.get("Origin")
        if origin not in (None,f"http://{self.headers.get('Host')}"):
            self.send_json(403,{"error":"Origin rejected"});return
        if not LOCK.acquire(blocking=False):
            self.send_json(409,{"error":"Benchmark already running"});return
        set_progress({"stage":"preparing","completed":0,"total":0})
        try:
            size=int(self.headers.get("Content-Length","0"))
            if not 0<size<=4096: raise ValueError("Invalid request size")
            q=json.loads(self.rfile.read(size))
            allowed={"rows","workers","days","region","grouping","rounds","repeats"}
            if not isinstance(q,dict) or set(q)-{"engine_ids"}!=allowed:
                raise ValueError("Invalid query fields")
            ids=q.get("engine_ids")
            if ids is not None and (not isinstance(ids,list) or not ids or any(type(x) is not str or x not in ENGINE_IDS for x in ids) or len(set(ids))!=len(ids)):
                raise ValueError("Invalid engine selection")
            if not all(type(q[k]) is int for k in allowed if k!="grouping"):
                raise ValueError("Numeric query fields must be integers")
            if q["rows"]>2_000_000 or q["workers"]>12 or q["repeats"]>3 or q["rounds"]>32:
                raise ValueError("Live demo cap exceeded. Use the CLI for larger runs.")
            result=benchmark(**q,**SETTINGS,output=ROOT/"results/latest.json",build=False,progress=set_progress)
            self.send_json(200,result)
        except Exception as exc:
            set_progress({"stage":"error","error":str(exc)})
            self.send_json(400,{"error":str(exc)})
        finally:
            LOCK.release()
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--port",type=int,default=8000)
    p.add_argument("--python",default=sys.executable);p.add_argument("--free-python")
    p.add_argument("--no-build",action="store_true",help="Do not build the Rust engine at startup")
    a=p.parse_args();SETTINGS.update(python=a.python,free_python=a.free_python)
    if not a.no_build and shutil.which("cargo"):
        try:
            subprocess.run(["cargo","build","--release","--manifest-path",str(ROOT/"rust/Cargo.toml")],check=True)
        except subprocess.CalledProcessError:
            print("Rust build failed; Rust runs may be unavailable.",file=sys.stderr)
    CAPABILITIES.update(capabilities(a.python,a.free_python))
    print(f"Runtime Lab: http://127.0.0.1:{a.port}",flush=True)
    ThreadingHTTPServer(("127.0.0.1",a.port),Handler).serve_forever()
if __name__=="__main__":
    main()
