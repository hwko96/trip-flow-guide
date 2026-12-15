#!/usr/bin/env python3
"""tools/shots-nearby.py — 주변 추천·알람 화면 캡처 (디자인 확인용)

    python3 tools/shots-nearby.py

downloads/tripflow-screens-v6/ 에 모바일 화면을 저장합니다.
"""

from __future__ import annotations

import os
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHOTS = Path("/workspace/downloads/tripflow-screens-v6")
PORT = 8796
MOBILE = {"width": 390, "height": 844}
CHROME = os.environ.get("CHROME_PATH") or None


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = partial(Quiet, directory=str(ROOT))
    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def main() -> int:
    from playwright.sync_api import sync_playwright

    SHOTS.mkdir(parents=True, exist_ok=True)
    httpd = serve()
    base = f"http://127.0.0.1:{PORT}"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(**(dict(executable_path=CHROME) if CHROME else {}))
            ctx = browser.new_context(
                viewport=MOBILE, device_scale_factor=2, is_mobile=True, has_touch=True,
                locale="ko-KR", timezone_id="Asia/Seoul",
                geolocation={"latitude": 33.4600, "longitude": 126.9250},
                permissions=["geolocation"],
            )
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

            page.goto(f"{base}/guides/jeju-east.html", wait_until="load")
            page.wait_for_timeout(2600)

            # 1. 주변 추천 섹션 (지도 아래)
            page.evaluate("() => { const s = document.querySelector('[data-nearby]');"
                          " window.scrollTo(0, s.getBoundingClientRect().top + window.scrollY - 62); }")
            page.wait_for_timeout(700)
            page.screenshot(path=str(SHOTS / "nearby-section-mobile.png"))

            # 2. 시간대 전환 (저녁)
            page.click("[data-near-slot='evening']")
            page.wait_for_timeout(600)
            page.screenshot(path=str(SHOTS / "nearby-evening-mobile.png"))

            # 3. 주변 추천 전체 시트
            page.click("[data-near-all]")
            page.wait_for_timeout(800)
            page.screenshot(path=str(SHOTS / "nearby-sheet-mobile.png"))
            page.keyboard.press("Escape")
            page.wait_for_timeout(500)

            # 4. 일정 추가 후 타임라인
            page.click("[data-near-slot='auto']")
            page.wait_for_timeout(400)
            page.click("[data-near-add]")
            page.wait_for_timeout(1200)
            page.evaluate("() => { const s = document.querySelector('.step[data-step-id^=\"nb-\"]');"
                          " if (s) window.scrollTo(0, s.getBoundingClientRect().top + window.scrollY - 200); }")
            page.wait_for_timeout(600)
            page.screenshot(path=str(SHOTS / "nearby-added-mobile.png"))

            # 5. 알람 시트
            page.click("[data-live-alarm]")
            page.wait_for_timeout(800)
            page.screenshot(path=str(SHOTS / "alarm-sheet-mobile.png"))

            # 6. 알람 울림 배너
            page.click("[data-alarm-test]")
            page.wait_for_timeout(700)
            page.screenshot(path=str(SHOTS / "alarm-banner-mobile.png"))

            print("오류:", errors[:6])
            ctx.close()
            browser.close()
    finally:
        httpd.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
