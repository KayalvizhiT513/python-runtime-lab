"""Real-browser presentation smoke check (optional locally; run in CI)."""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
import shutil
import json
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(root / "dashboard")))
Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        launch = {"headless": True, "args": ["--no-sandbox"]}
        chrome = shutil.which("google-chrome") or shutil.which("google-chrome-stable")
        if chrome:
            launch["executable_path"] = chrome
        browser = p.chromium.launch(**launch)
        page = browser.new_page(viewport={"width": 1440, "height": 900}, reduced_motion="no-preference")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        page.wait_for_url("**/theatre.html?v=6")
        page.wait_for_function("document.querySelector('#source-label').textContent.includes('Recorded')")
        page.wait_for_function("document.querySelector('#s0').classList.contains('active')")
        packet = page.locator("#s0 .packet.object").first
        assert packet.is_visible()
        assert packet.evaluate("el => getComputedStyle(el).animationName") == "packetTravel"
        left = packet.evaluate("el => el.getBoundingClientRect().left")
        page.wait_for_timeout(350)
        assert abs(packet.evaluate("el => el.getBoundingClientRect().left") - left) > 3
        page.locator("#race").click()
        page.wait_for_function("document.querySelector('#race-gap').textContent !== '…' && !document.querySelector('#race').disabled", timeout=10000)
        page.locator("#open-pipeline").click()
        assert page.locator("#pipeline").is_visible()
        page.wait_for_function("""() => {
          const c = document.querySelector('#pipeline');
          return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v!==0);
        }""")
        # Every Python variation has its own measured stage values.
        for mode in ("py-seq", "py-thread", "py-process", "ft-on", "ft-off"):
            page.locator(f'[data-split="{mode}"]').click()
            assert page.locator(f'[data-split="{mode}"]').get_attribute("aria-pressed") == "true"
            assert page.locator("#split-chart .phase-timeline").count() == 2
            assert page.locator("#split-chart .timeline-segment").count() > 0
            assert page.locator("#split-chart .timeline-total").first.text_content() != "—"
            assert page.locator("#s1 table").count() == 0
        page.locator('#split-chart [data-phase="convert"]').click()
        assert page.locator("#split-chart .zoom-heading strong").text_content() == "Decode"
        assert page.locator("#split-chart .zoom-value").count() == 2
        page.locator("#all-modes").click()
        assert page.locator("#mode-bars .mode-row").count() == 7
        page.locator("#mode-bars .mode-name").filter(has_text="Python · Processes").click()
        assert page.locator('[data-split="py-process"]').get_attribute("aria-pressed") == "true"
        page.wait_for_timeout(800)
        assert page.locator("#split-status").bounding_box()["y"] + page.locator("#split-status").bounding_box()["height"] <= page.locator("footer.foot").bounding_box()["y"] + 1
        page.locator("#phase-info").click()
        assert page.locator("#phase-guide-grid article").count() == 8
        page.locator("#close-phase").click()
        page.locator('[data-scene="2"]').click()
        assert page.locator("#architecture-canvas").is_visible()
        page.locator('[data-arch="ft-off"]').click()
        assert "Free-threaded Python" in page.locator("#arch-title").text_content()
        page.locator('[data-scene="3"]').click()
        assert page.locator("#final-title").is_visible()
        assert page.locator('#comparison-chart [data-mode="ft-off"] .timeline-total').text_content() != "—"
        assert page.locator("#comparison-chart .phase-timeline").count() == 3
        page.wait_for_timeout(800)
        assert page.locator("#s3 .final-note").bounding_box()["y"] + page.locator("#s3 .final-note").bounding_box()["height"] <= page.locator("footer.foot").bounding_box()["y"] + 1
        # Mock only the HTTP results here to verify the live UI's request wiring.
        sample = json.loads((root / "dashboard" / "sample.json").read_text())
        requested = []
        page.route("**/api/status", lambda route: route.fulfill(json={"available": True, "engines": {e["id"]: True for e in sample["engines"]}}))
        def respond_run(route):
            ids = route.request.post_data_json["engine_ids"]
            requested.append(ids)
            route.fulfill(json={**sample, "engines": [e for e in sample["engines"] if e["id"] in ids]})
        page.route("**/api/run", respond_run)
        page.reload()
        page.wait_for_function("document.querySelector('#source-label').textContent.includes('local runner ready')")
        page.locator("#setup").click()
        page.locator("#source-select").select_option("live")
        assert page.locator("#apply-setup").text_content() == "Run baseline now"
        page.locator("#apply-setup").click()
        page.wait_for_function("!document.querySelector('#race').disabled && document.querySelector('#py-num').textContent !== '—'", timeout=10000)
        assert requested[0] == ["py-seq", "rust-seq"]
        page.locator('[data-scene="1"]').click()
        page.locator('[data-split="py-process"]').click()
        page.wait_for_function("document.querySelector('#split-chart .timeline-total').textContent !== '—' && !document.querySelector('#run-split').disabled")
        assert requested[-1] == ["py-process", "rust-thread"]
        # Compare opens with missing local modes measured automatically.
        page.locator('[data-scene="3"]').click()
        page.wait_for_function("!document.querySelector('#run-comparison').disabled && document.querySelector('#comparison-chart [data-mode=ft-off] .timeline-total').textContent !== '—'")
        assert requested[-1] == ["ft-on", "ft-off"]
        assert page.locator("#comparison-chart .timeline-segment").count() > 0
        page.locator('[data-scene="1"]').click()
        page.locator("#all-modes").click()
        page.locator("#run-all").click()
        page.wait_for_function("document.querySelector('#modes-dialog').open && document.querySelector('#modes-status').textContent.includes('7 / 7')")
        assert len(requested[-1]) == 7
        page.locator("#close-modes").click()
        page.locator('[data-scene="3"]').click()
        page.locator("#run-comparison").click()
        page.wait_for_function("!document.querySelector('#run-comparison').disabled && document.querySelector('#comparison-chart [data-mode=ft-off] .timeline-total').textContent !== '—'")
        assert requested[-1] == ["ft-on", "ft-off", "rust-thread"]
        assert "All three modes measured" in page.locator("#comparison-status").text_content()
        assert not errors, errors
        browser.close()
finally:
    server.shutdown()
    server.server_close()
