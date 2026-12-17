#!/usr/bin/env python3
"""tools/shots.py — 화면 캡처 (디자인 확인·공유용)

    python3 tools/shots.py [출력폴더] [접미사]

모바일(390×844) 홈·일정 카드·완료·시트와 데스크톱 화면을 찍습니다.
"""
from __future__ import annotations

import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "/workspace/downloads/tripflow-screens-v10")
TAG = sys.argv[2] if len(sys.argv) > 2 else ""
PORT = 8793


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    handler = partial(Quiet, directory=str(ROOT))
    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{PORT}"

    def save(page, name):
        path = OUT / f"{TAG}{name}.png"
        page.screenshot(path=str(path))
        print("saved", path)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  is_mobile=True, has_touch=True,
                                  permissions=["geolocation"],
                                  geolocation={"latitude": 33.46, "longitude": 126.925})
        page = ctx.new_page()
        page.goto(f"{base}/index.html", wait_until="load")
        page.wait_for_timeout(2000)
        save(page, "01-mobile-home")

        page.goto(f"{base}/guides/jeju-east.html", wait_until="load")
        page.wait_for_timeout(2400)
        save(page, "02-mobile-itinerary")
        page.click("[data-app-next]")
        page.wait_for_timeout(700)
        save(page, "03-mobile-itinerary-swiped")
        page.click("[data-app-done]")
        page.wait_for_timeout(1100)
        page.click("[data-app-prev]")
        page.wait_for_timeout(900)
        page.evaluate("() => document.querySelectorAll('.livetoast').forEach(e => e.remove())")
        save(page, "04-mobile-itinerary-done")
        page.click("[data-app-map]")
        page.wait_for_timeout(2300)
        save(page, "05-mobile-map-sheet")
        page.keyboard.press("Escape")
        page.wait_for_timeout(500)
        page.click("[data-app-more]")
        page.wait_for_timeout(900)
        save(page, "06-mobile-tools-sheet")
        page.keyboard.press("Escape")
        page.wait_for_timeout(400)
        page.click("[data-app-info]")
        page.wait_for_timeout(800)
        save(page, "07-mobile-info-sheet")
        page.keyboard.press("Escape")
        page.wait_for_timeout(400)

        desk = browser.new_context(viewport={"width": 1280, "height": 800})
        dp = desk.new_page()
        dp.goto(f"{base}/index.html", wait_until="load")
        dp.wait_for_timeout(1400)
        save(dp, "08-desktop-home")
        dp.goto(f"{base}/guides/jeju-east.html", wait_until="load")
        dp.wait_for_timeout(1400)
        save(dp, "09-desktop-guide")

        small = browser.new_context(viewport={"width": 360, "height": 640}, device_scale_factor=2,
                                    is_mobile=True, has_touch=True)
        sp = small.new_page()
        sp.goto(f"{base}/guides/jeju-east.html", wait_until="load")
        sp.wait_for_timeout(2200)
        save(sp, "10-small-360-itinerary")
        browser.close()
    httpd.shutdown()


if __name__ == "__main__":
    main()
