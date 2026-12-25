"""Local-only dashboard server and benchmark endpoint."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse
import json
import threading
import sys
from benchmark import benchmark, ROOT

LOCK=threading.Lock()
SETTINGS={}

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(ROOT/"dashboard"),**kwargs)
    def do_GET(self):
        if self.path=="/api/status":
            self.send_json(200,{"available":True})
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
        # Local-only, reject cross-origin browser requests.
        origin=self.headers.get("Origin")
        if origin not in (None,f"http://{self.headers.get('Host')}"):
            self.send_json(403,{"error":"Origin rejected"});return
        if not LOCK.acquire(blocking=False):
            self.send_json(409,{"error":"Benchmark already running"});return
        try:
            size=int(self.headers.get("Content-Length","0"))
            if not 0<size<=4096: raise ValueError("Invalid request size")
            q=json.loads(self.rfile.read(size))
            if set(q)!={"rows","workers","days","region","grouping","rounds","repeats"}:
                raise ValueError("Invalid query fields")
            if not all(type(q[k]) is int for k in q if k!="grouping"):
                raise ValueError("Numeric query fields must be integers")
            if q["rows"]>2_000_000 or q["workers"]>12 or q["repeats"]>3 or q["rounds"]>32:
                raise ValueError("Live demo cap exceeded. Use the CLI for larger runs.")
            result=benchmark(**q,**SETTINGS,output=ROOT/"results/latest.json",build=False)
            self.send_json(200,result)
        except Exception as exc:
            self.send_json(400,{"error":str(exc)})
        finally:
            LOCK.release()
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--port",type=int,default=8000)
    p.add_argument("--python",default=sys.executable);p.add_argument("--free-python")
    a=p.parse_args();SETTINGS.update(python=a.python,free_python=a.free_python)
    print(f"Runtime Lab: http://127.0.0.1:{a.port}",flush=True)
    ThreadingHTTPServer(("127.0.0.1",a.port),Handler).serve_forever()
if __name__=="__main__":
    main()
