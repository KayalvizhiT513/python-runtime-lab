"""Validate the React production bundle and simulated local API wiring."""
import json, os, shutil
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
sample=json.loads((ROOT/"dashboard/sample.json").read_text())
server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(ROOT/"dashboard")))
Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        chrome=os.environ.get("CHROME_BIN") or shutil.which("google-chrome") or shutil.which("google-chrome-stable")
        args={"headless":True,"args":["--no-sandbox","--disable-dev-shm-usage"]}
        if chrome: args["executable_path"]=chrome
        browser=p.chromium.launch(**args)
        page=browser.new_page(viewport={"width":1440,"height":900},reduced_motion="no-preference")
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        requested=[]
        page.route("**/api/status",lambda route:route.fulfill(json={"available":True,"engines":{e["id"]:True for e in sample["engines"]}}))
        def respond(route):
            ids=route.request.post_data_json["engine_ids"]
            requested.append(ids)
            route.fulfill(json={**sample,"query":{k:v for k,v in route.request.post_data_json.items() if k!="engine_ids"},"engines":[e for e in sample["engines"] if e["id"] in ids]})
        page.route("**/api/run",respond)
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        page.wait_for_url("**/react/")
        page.wait_for_function("document.querySelector('.race-summary strong').textContent !== '—'")
        page.get_by_role("button",name="02 Time split").click()
        page.locator(".flow-node").first.wait_for()
        assert page.locator(".flow-node").count()==14
        assert page.locator(".react-flow__edge").count()==12
        for mode in ("Sequential","GIL threads","Processes","FT · GIL on","FT · GIL off"):
            page.get_by_role("button",name=mode,exact=True).click()
            assert page.locator(".flow-node").count()==14
        page.locator(".flow-node").filter(has_text="Cleanup").first.click()
        assert "Cleanup" in page.locator(".inspector").inner_text()
        page.get_by_role("button",name="03 Architecture").click()
        page.locator(".architecture-diagram").wait_for()
        page.get_by_role("button",name="Processes",exact=True).click()
        assert "Independent interpreters" in page.locator(".worker-title").inner_text()
        page.get_by_role("button",name="04 Compare").click()
        page.locator(".final-summary").wait_for()
        assert page.locator(".flow-node").count()==21
        assert page.locator(".final-summary strong").first.inner_text()!="—"
        # All content must stay above the navigation on a projector.
        page.wait_for_timeout(400)
        assert page.locator(".final-summary").bounding_box()["y"]+page.locator(".final-summary").bounding_box()["height"] <= page.locator("footer").bounding_box()["y"]+1
        page.get_by_role("button",name="Setup").click()
        page.locator(".modal select").first.select_option("live")
        page.get_by_role("button",name="Run baseline now").click()
        page.wait_for_function("document.querySelector('.race-summary strong') && document.querySelector('.race-summary strong').textContent !== '—'")
        assert requested[0]==["py-seq","rust-seq"]
        page.get_by_role("button",name="02 Time split").click()
        page.get_by_role("button",name="Processes",exact=True).click()
        page.wait_for_function("document.querySelector('.runtime-node strong').textContent.includes('processes') && document.querySelector('.runtime-node b').textContent !== '—'")
        assert requested[-1]==["py-process","rust-thread"]
        page.get_by_role("button",name="04 Compare").click()
        page.wait_for_function("document.querySelector('.final-summary strong') && document.querySelector('.final-summary strong').textContent !== '—'")
        assert requested[-1]==["ft-on","ft-off"]
        assert not errors,errors
        if os.environ.get("REACT_SCREENSHOT"):
            page.wait_for_timeout(450)
            page.screenshot(path=os.environ["REACT_SCREENSHOT"])
        browser.close()
finally:
    server.shutdown()
    server.server_close()
