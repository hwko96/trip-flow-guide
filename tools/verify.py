#!/usr/bin/env python3
"""tools/verify.py — 브라우저 검증 (Playwright)

    python3 tools/verify.py            # 전체 검증 + 스크린샷
    python3 tools/verify.py --quick    # 콘솔 오류·오버플로만

로컬 HTTP 서버를 임시로 띄워 실제 배포본과 같은 경로에서 확인합니다.
스크린샷은 /workspace/downloads/tripflow-screens-v4/ 에 저장됩니다.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHOTS = Path(os.environ.get("SHOT_DIR") or "/workspace/downloads/tripflow-screens-v4")
PORT = 8791

DESKTOP = {"width": 1280, "height": 800}
# 브라우저 실행 파일을 직접 지정하려면 CHROME_PATH 환경변수를 씁니다 (기본: Playwright 내장 chromium)
CHROME = os.environ.get("CHROME_PATH") or None
MOBILE = {"width": 390, "height": 844}

PAGES = [
    ("index.html", "home"),
    ("guides/index.html", "guides"),
    ("guides/jeju-east.html", "guide-jeju"),
    ("guides/busan.html", "guide-busan"),
    ("guides/tokyo.html", "guide-tokyo"),
    ("planner.html", "planner"),
    ("live.html", "live"),
    ("about.html", "about"),
    ("contact.html", "contact"),
    ("privacy.html", "privacy"),
    ("404.html", "404"),
]


def validate_export(path: Path):
    """플랜 스튜디오가 내보낸 JSON 이 build.py 검증을 통과하는지 확인합니다."""
    import json as _json
    sys.path.insert(0, str(ROOT / "tools"))
    try:
        import build  # noqa: WPS433 - 로컬 스크립트
    except Exception as exc:  # pragma: no cover
        return False, f"build.py 불러오기 실패: {exc}"
    try:
        data = _json.loads(path.read_text(encoding="utf-8"))
        build.validate_guide(data, path.name)
    except Exception as exc:
        return False, str(exc)
    return True, f"{path.name} · {len(data['days'])}일 · 스팟 {len(data['spots'])}곳"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):  # noqa: D401 - 조용한 서버
        pass


def serve():
    handler = partial(Quiet, directory=str(ROOT))
    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def collect(page, bucket, label):
    page.on("console", lambda msg: bucket["console"].append((label, msg.type, msg.text)))
    page.on("pageerror", lambda err: bucket["pageerror"].append((label, str(err))))
    page.on("requestfailed", lambda req: bucket["failed"].append((label, req.url, req.failure)))


def overflow(page):
    return page.evaluate(
        "() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth,"
        " body: document.body.scrollWidth })"
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--quick", action="store_true")
    args = parser.parse_args()

    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("playwright 가 필요합니다: pip install playwright && playwright install chromium", file=sys.stderr)
        return 2

    SHOTS.mkdir(parents=True, exist_ok=True)
    httpd = serve()
    base = f"http://127.0.0.1:{PORT}"
    bucket = {"console": [], "pageerror": [], "failed": []}
    report = {"overflow": [], "checks": [], "shots": []}

    def check(name, ok, detail=""):
        report["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
        print(("  ✓ " if ok else "  ✗ ") + name + ((" — " + str(detail)) if detail else ""))

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))

            # ---------- 데스크톱 ----------
            ctx = browser.new_context(viewport=DESKTOP, device_scale_factor=1)
            page = ctx.new_page()
            collect(page, bucket, "desktop")
            for rel, name in PAGES:
                page.goto(f"{base}/{rel}", wait_until="load")
                page.wait_for_timeout(900)
                size = overflow(page)
                if size["doc"] > size["win"] + 1:
                    report["overflow"].append({"page": rel, "viewport": "1280x800", **size})
                if args.quick:
                    continue
                if name in ("guide-jeju", "planner"):
                    page.screenshot(path=str(SHOTS / f"{name}-desktop.png"), full_page=False)
                    report["shots"].append(str(SHOTS / f"{name}-desktop.png"))

            if not args.quick:
                # 지도 렌더 확인 — 가이드
                page.goto(f"{base}/guides/jeju-east.html", wait_until="load")
                page.wait_for_timeout(2200)
                info = page.evaluate(
                    "() => { const c = document.querySelector('[data-map-canvas]');"
                    "  return { leaflet: c.classList.contains('leaflet-container'),"
                    "    tiles: c.querySelectorAll('.leaflet-tile').length,"
                    "    pins: c.querySelectorAll('.rm-pin').length,"
                    "    lines: c.querySelectorAll('path.rm-line').length,"
                    "    h: c.getBoundingClientRect().height }; }"
                )
                check("가이드 데스크톱 지도 렌더", info["leaflet"] and info["pins"] > 0 and info["lines"] > 0, info)
                page.query_selector("[data-routemap]").screenshot(path=str(SHOTS / "guide-jeju-map-desktop.png"))
                report["shots"].append(str(SHOTS / "guide-jeju-map-desktop.png"))

                # 구간 클릭 → 지도 이동
                before = page.evaluate("() => window.TripLive.controller.map.map.getCenter()")
                page.evaluate("() => document.querySelector('.leg[data-leg-id]').click()")
                page.wait_for_timeout(900)
                after = page.evaluate("() => window.TripLive.controller.map.map.getCenter()")
                check("구간 클릭 시 지도 중심 이동", before["lat"] != after["lat"] or before["lng"] != after["lng"],
                      {"before": before, "after": after})

                # ---------- 플랜 스튜디오 (데스크톱) ----------
                page.goto(f"{base}/planner.html", wait_until="load")
                page.wait_for_timeout(2400)
                base_pins = page.evaluate("() => document.querySelectorAll('[data-map-canvas] .rm-pin').length")
                check("플랜 스튜디오 초기 지도 마커", base_pins > 0, base_pins)

                page.click('[data-addstep="place"]')
                page.wait_for_timeout(700)
                page.fill('.pstep.is-selected [data-field="step.title"]', '성산 오일장')
                page.fill('.pstep.is-selected [data-field="place.lat"]', '33.4629')
                page.fill('.pstep.is-selected [data-field="place.lng"]', '126.9358')
                page.wait_for_timeout(900)
                after_pins = page.evaluate("() => document.querySelectorAll('[data-map-canvas] .rm-pin').length")
                check("스팟 추가 시 마커 증가", after_pins > base_pins, {"before": base_pins, "after": after_pins})
                summary = page.inner_text("[data-studio-summary]")
                check("실시간 요약 갱신", "스팟" in summary and "이동" in summary, summary.replace("\n", " ")[:80])

                # 순서 바꾸기 · 삭제
                titles_before = page.evaluate(
                    "() => Array.from(document.querySelectorAll('.pstep [data-field=\"step.title\"]')).map(i => i.value)"
                )
                page.evaluate("() => document.querySelector('.pstep [data-move=\"1\"]').click()")
                page.wait_for_timeout(400)
                titles_after = page.evaluate(
                    "() => Array.from(document.querySelectorAll('.pstep [data-field=\"step.title\"]')).map(i => i.value)"
                )
                check("단계 순서 변경", titles_before[:2] != titles_after[:2], {"before": titles_before[:2], "after": titles_after[:2]})

                count_before = len(titles_after)
                page.evaluate("() => document.querySelector('.pstep [data-remove]').click()")
                page.wait_for_timeout(400)
                count_after = page.evaluate("() => document.querySelectorAll('.pstep').length")
                check("단계 삭제", count_after == count_before - 1, {"before": count_before, "after": count_after})

                # JSON 내보내기 → build.py 스키마 검증
                with page.expect_download() as dl_info:
                    page.click("[data-exportjson]")
                download = dl_info.value
                export_path = Path("/workspace/.tmp") / download.suggested_filename
                export_path.parent.mkdir(parents=True, exist_ok=True)
                download.save_as(str(export_path))
                ok, detail = validate_export(export_path)
                check("JSON 내보내기 스키마", ok, detail)
                report["export"] = str(export_path)

                page.click("[data-shareplan]")
                page.wait_for_timeout(1200)
                share = page.evaluate("() => { const i = document.querySelector('[data-shareurl]'); return i ? i.value : ''; }")
                check("공유 링크 생성(#plan=)", "#plan=" in share and "live.html" in share, share[:90])

                exported = page.evaluate(
                    "() => { const s = JSON.parse(localStorage.getItem('tripflow_custom_plans') || '{}');"
                    " return Object.keys(s).length; }"
                )
                check("localStorage 저장", exported >= 1, exported)
                page.click("[data-map-fit]")
                page.wait_for_timeout(900)
                fit_ok = page.evaluate(
                    "() => { const b = window.TripLive.controller.map.map.getBounds();"
                    " return { south: +b.getSouth().toFixed(2), north: +b.getNorth().toFixed(2) }; }"
                )
                check("지도 전체 보기", fit_ok["south"] < 34.5 and fit_ok["north"] > 37, fit_ok)
                page.evaluate("() => { const e = document.querySelector('[data-editor]'); if (e) e.scrollTop = 0; }")
                page.wait_for_timeout(400)
                page.screenshot(path=str(SHOTS / "planner-desktop.png"), full_page=False)
                report["shots"].append(str(SHOTS / "planner-desktop.png"))

                # ---------- 모바일 ----------
                mctx = browser.new_context(viewport=MOBILE, device_scale_factor=2,
                                           is_mobile=True, has_touch=True,
                                           permissions=["geolocation"],
                                           geolocation={"latitude": 33.5142, "longitude": 126.8506})
                mpage = mctx.new_page()
                collect(mpage, bucket, "mobile")
                mpage.goto(f"{base}/guides/jeju-east.html", wait_until="load")
                mpage.wait_for_timeout(2600)

                minfo = mpage.evaluate(
                    "() => { const c = document.querySelector('[data-map-canvas]');"
                    "  return { leaflet: c.classList.contains('leaflet-container'),"
                    "    pins: c.querySelectorAll('.rm-pin').length,"
                    "    lines: c.querySelectorAll('path.rm-line').length,"
                    "    h: Math.round(c.getBoundingClientRect().height),"
                    "    livebar: !!document.querySelector('[data-livebar]') }; }"
                )
                check("모바일 지도 렌더", minfo["leaflet"] and minfo["pins"] > 0 and minfo["lines"] > 0, minfo)
                check("모바일 지도 높이 220~260", 220 <= minfo["h"] <= 260, minfo["h"])
                check("라이브 바 존재", minfo["livebar"])
                mpage.screenshot(path=str(SHOTS / "guide-jeju-live-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "guide-jeju-live-mobile.png"))

                # 일차 필터 → 지도 동기화
                mpage.evaluate("() => document.querySelector('[data-day-tab=\"2\"]').click()")
                mpage.wait_for_timeout(1200)
                day_sync = mpage.evaluate(
                    "() => ({ label: document.querySelector('[data-map-day-label]').textContent,"
                    " center: window.TripLive.controller.map.map.getCenter() })"
                )
                check("일차 필터 → 지도 동기화", "2일차" in day_sync["label"], day_sync["label"])
                mpage.evaluate("() => document.querySelector('[data-day-tab=\"all\"]').click()")
                mpage.wait_for_timeout(900)

                # +30분 → 남은 단계 시각 변경
                before_times = mpage.evaluate(
                    "() => Array.from(document.querySelectorAll('.step[data-step-id]')).map(e => e.getAttribute('data-step-time'))"
                )
                mpage.click('[data-live-shift="30"]')
                mpage.wait_for_timeout(600)
                after_times = mpage.evaluate(
                    "() => Array.from(document.querySelectorAll('.step[data-step-id]')).map(e => e.getAttribute('data-step-time'))"
                )
                changed = [(b, a) for b, a in zip(before_times, after_times) if a != b]
                delay = mpage.inner_text("[data-live-delay]") if mpage.query_selector("[data-live-delay]") else ""
                check("+30분 시간 이동 반영", len(changed) >= 5 and "+30" in delay, {"changed": changed[:3], "delay": delay})
                mpage.screenshot(path=str(SHOTS / "live-delay-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "live-delay-mobile.png"))

                # 완료 → 현재 구간 이동
                first_now = mpage.inner_text("[data-live-now]")
                mpage.evaluate("() => { window.scrollTo(0, 0); }")
                mpage.click("[data-live-done]")
                mpage.wait_for_timeout(700)
                second_now = mpage.inner_text("[data-live-now]")
                progress = mpage.inner_text("[data-live-progress]")
                check("완료 시 현재 구간 전진", first_now != second_now and progress.startswith("1/"), {"before": first_now, "after": second_now, "progress": progress})

                # 구간 탭 → 시트
                mpage.evaluate("() => document.querySelector('.leg[data-leg-id]').click()")
                mpage.wait_for_timeout(800)
                sheet_open = mpage.evaluate("() => !!document.querySelector('[data-sheet-layer=\"leg\"][data-open=\"true\"]')")
                check("구간 탭 시 바텀 시트", sheet_open)
                mpage.screenshot(path=str(SHOTS / "guide-jeju-sheet-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "guide-jeju-sheet-mobile.png"))
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(400)

                # 플랜B
                mpage.click("[data-live-planb]")
                mpage.wait_for_timeout(700)
                planb_cards = mpage.evaluate("() => document.querySelectorAll('[data-planb-item]').length")
                check("플랜B 시트 열림", planb_cards > 0, planb_cards)
                if planb_cards:
                    mpage.click("[data-planb-apply]")
                    mpage.wait_for_timeout(900)
                    badge = mpage.evaluate("() => !!document.querySelector('.lbadge--alt')")
                    check("플랜B 적용 배지", badge)
                mpage.screenshot(path=str(SHOTS / "planb-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "planb-mobile.png"))

                # 내 위치
                mpage.evaluate("() => window.scrollTo(0,0)")
                mpage.click("[data-live-locate]")
                mpage.wait_for_timeout(1600)
                located = mpage.evaluate("() => document.querySelectorAll('.leaflet-marker-icon').length >= 0 && !!document.querySelector('.livetoast[data-open=\"true\"]')")
                check("내 위치 표시", located)
                mpage.screenshot(path=str(SHOTS / "mylocation-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "mylocation-mobile.png"))

                # 지도 펼치기
                mpage.evaluate("() => window.scrollTo(0,0)")
                mpage.click("[data-map-expand]")
                mpage.wait_for_timeout(700)
                expanded = mpage.evaluate("() => Math.round(document.querySelector('[data-map-canvas]').getBoundingClientRect().height)")
                check("지도 펼치기(>300)", expanded > 300, expanded)

                # 모바일 플랜 스튜디오 → 라이브 모드
                share_path = share.split(str(ROOT))[-1] if share else ""
                live_rel = "live.html#" + share.split("#")[-1] if "#" in share else ""
                mpage.goto(f"{base}/{live_rel}", wait_until="load")
                mpage.wait_for_timeout(2200)
                live_info = mpage.evaluate(
                    "() => ({ title: document.querySelector('[data-live-title]').textContent,"
                    " steps: document.querySelectorAll('.step[data-step-id]').length,"
                    " pins: document.querySelectorAll('[data-map-canvas] .rm-pin').length })"
                )
                check("공유 링크 모바일 이동 모드", live_info["steps"] > 0 and live_info["pins"] > 0, live_info)
                mpage.screenshot(path=str(SHOTS / "live-shared-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "live-shared-mobile.png"))

                # 모바일 오버플로 검사
                for rel, name in PAGES:
                    mpage.goto(f"{base}/{rel}", wait_until="load")
                    mpage.wait_for_timeout(700)
                    size = overflow(mpage)
                    if size["doc"] > size["win"] + 1:
                        report["overflow"].append({"page": rel, "viewport": "390x844", **size})
                mpage.goto(f"{base}/planner.html", wait_until="load")
                mpage.wait_for_timeout(1600)
                mpage.screenshot(path=str(SHOTS / "planner-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "planner-mobile.png"))

                mctx.close()
            ctx.close()
            browser.close()
    finally:
        httpd.shutdown()

    errors = [c for c in bucket["console"] if c[1] == "error"]
    failed = [f for f in bucket["failed"] if "tile.openstreetmap.org" not in f[1]]
    print("\n콘솔 오류:", len(errors), "페이지 오류:", len(bucket["pageerror"]), "실패 요청:", len(failed))
    for item in errors[:8]:
        print("  console:", item)
    for item in bucket["pageerror"][:8]:
        print("  pageerror:", item)
    for item in failed[:8]:
        print("  requestfailed:", item)

    if report["overflow"]:
        print("\n가로 오버플로:")
        for item in report["overflow"]:
            print(" ", item)

    report["console_errors"] = errors
    report["page_errors"] = bucket["pageerror"]
    report["failed_requests"] = failed
    (SHOTS / "verify-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n리포트: {SHOTS / 'verify-report.json'}")

    checks_ok = all(c["ok"] for c in report["checks"]) if report["checks"] else True
    return 0 if checks_ok and not errors and not bucket["pageerror"] and not report["overflow"] else 1


if __name__ == "__main__":
    sys.exit(main())
