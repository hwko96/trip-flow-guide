#!/usr/bin/env python3
"""tools/smoke-nearby.py — 주변 추천·알람 기능 빠른 점검 (개발 중 반복용)

    python3 tools/smoke-nearby.py

로컬 HTTP 서버를 띄워 live.html 의 이동 모드를 모바일 뷰포트로 열고,
GPS 대체·시간대 전환·일정 추가·알람 예약/울림을 확인합니다.
"""

from __future__ import annotations

import json
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = 8795
MOBILE = {"width": 390, "height": 844}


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

    httpd = serve()
    base = f"http://127.0.0.1:{PORT}"
    errors = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            ctx = browser.new_context(
                viewport=MOBILE, device_scale_factor=2, is_mobile=True, has_touch=True,
                permissions=["geolocation", "notifications"],
                geolocation={"latitude": 33.5142, "longitude": 126.8506},
                locale="ko-KR", timezone_id="Asia/Seoul",
            )
            page = ctx.new_page()
            page.on("console", lambda m: errors.append(("console", m.type, m.text)) if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(("pageerror", str(e))))
            page.goto(f"{base}/guides/jeju-east.html", wait_until="load")
            page.wait_for_timeout(3000)
            info = page.evaluate(
                "() => { const s = document.querySelector('[data-nearby]');"
                " return { section: !!s, where: (document.querySelector('[data-near-where]')||{}).textContent || '',"
                "  cards: document.querySelectorAll('.nearcard').length,"
                "  state: (document.querySelector('[data-near-state]')||{}).textContent || '',"
                "  pins: document.querySelectorAll('.rm-near').length,"
                "  slots: document.querySelectorAll('[data-near-slot]').length,"
                "  nearbyBtn: !!document.querySelector('[data-live-nearby]:not([hidden])'),"
                "  alarmBtn: !!document.querySelector('[data-live-alarm]:not([hidden])') }; }"
            )
            print("초기:", json.dumps(info, ensure_ascii=False))
            page.screenshot(path=str(Path("/workspace/downloads/tripflow-screens-v6") / "smoke-nearby.png"))
            page.click("[data-near-all]")
            page.wait_for_timeout(900)
            sheet = page.evaluate(
                "() => ({ open: !!document.querySelector('[data-sheet-layer=\"nearby\"][data-open=\"true\"]'),"
                "  rows: document.querySelectorAll('.nearrow').length,"
                "  filters: document.querySelectorAll('[data-near-filter]').length })"
            )
            print("시트:", json.dumps(sheet, ensure_ascii=False))
            page.screenshot(path=str(Path("/workspace/downloads/tripflow-screens-v6") / "smoke-nearby-sheet.png"))
            page.keyboard.press("Escape")
            page.wait_for_timeout(500)
            before = page.evaluate("() => document.querySelectorAll('.step[data-step-id]').length")
            page.click("[data-near-add]")
            page.wait_for_timeout(1200)
            after = page.evaluate("() => document.querySelectorAll('.step[data-step-id]').length")
            print("추가:", {"before": before, "after": after})
            page.click("[data-live-alarm]")
            page.wait_for_timeout(800)
            alarm = page.evaluate(
                "() => ({ open: !!document.querySelector('[data-sheet-layer=\"alarm\"][data-open=\"true\"]'),"
                "  steps: document.querySelectorAll('.alarmstep').length,"
                "  perm: (document.querySelector('[data-alarm-perm]')||{}).textContent || '' })"
            )
            print("알람 시트:", json.dumps(alarm, ensure_ascii=False))
            page.click(".alarmstep [data-alarm-lead=\"10\"]")
            page.wait_for_timeout(600)
            saved = page.evaluate("() => JSON.parse(localStorage.getItem('tripflow_alarms_v1') || '[]')")
            print("예약:", json.dumps(saved, ensure_ascii=False)[:300])
            page.screenshot(path=str(Path("/workspace/downloads/tripflow-screens-v6") / "smoke-alarm.png"))
            ctx.close()
            browser.close()
    finally:
        httpd.shutdown()
    print("오류:", errors[:10])
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
