"""Real-browser presentation smoke check (optional locally; run in CI)."""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
import shutil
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
        page.wait_for_url("**/theatre.html?v=3")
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
        page.locator('[data-scene="2"]').click()
        assert page.locator("#architecture-canvas").is_visible()
        page.locator('[data-arch="ft-off"]').click()
        assert "Free-threaded Python" in page.locator("#arch-title").text_content()
        page.locator('[data-scene="3"]').click()
        assert page.locator("#final-title").is_visible()
        assert page.locator("#gil-off").text_content() != "—"
        assert not errors, errors
        browser.close()
finally:
    server.shutdown()
    server.server_close()
