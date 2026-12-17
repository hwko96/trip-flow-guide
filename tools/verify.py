#!/usr/bin/env python3
"""tools/verify.py — 브라우저 검증 (Playwright)

    python3 tools/verify.py            # 전체 검증 + 스크린샷
    python3 tools/verify.py --quick    # 콘솔 오류·오버플로만

로컬 HTTP 서버를 임시로 띄워 실제 배포본과 같은 경로에서 확인합니다.
스크린샷은 /workspace/downloads/tripflow-screens-v8/ 에 저장됩니다.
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
SHOTS = Path(os.environ.get("SHOT_DIR") or "/workspace/downloads/tripflow-screens-v9")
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
    ("community.html", "community"),
    ("trip.html?id=demo-jeju-east", "trip"),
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
    page.on("response", lambda resp: bucket["bad"].append((label, resp.status, resp.url))
            if resp.status >= 400 else None)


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
    bucket = {"console": [], "pageerror": [], "failed": [], "bad": []}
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
                if name in ("guide-jeju", "planner", "community", "trip"):
                    page.screenshot(path=str(SHOTS / f"{name}-desktop.png"), full_page=False)
                    report["shots"].append(str(SHOTS / f"{name}-desktop.png"))

            if not args.quick:
                # 데스크톱 회귀 — 날짜 띠는 오늘 날짜(빌드 날짜 고정 아님), 책장·앱 셸은 감춤
                from datetime import datetime as _dt, timezone as _tz, timedelta as _td
                kst = _dt.now(_tz(_td(hours=9)))
                week = ["월", "화", "수", "목", "금", "토", "일"][kst.weekday()]
                expect = f"{kst.year}년 {kst.month}월 {kst.day}일 {week}요일"
                page.goto(f"{base}/index.html", wait_until="load")
                page.wait_for_timeout(700)
                desk = page.evaluate(
                    "() => ({ dateline: (document.querySelector('[data-dateline]') || {}).textContent || '',"
                    "  shelf: document.querySelector('[data-shelf-shell]') ? getComputedStyle(document.querySelector('[data-shelf-shell]')).display : 'none',"
                    "  cards: document.querySelectorAll('.mag-grid > *').length })"
                )
                check("데스크톱 홈 — 매거진 유지 · 오늘 날짜 띠(동적)",
                      desk["dateline"].strip() == expect and desk["shelf"] == "none" and desk["cards"] >= 3,
                      {"dateline": desk["dateline"], "expect": expect, "cards": desk["cards"]})
                page.goto(f"{base}/guides/jeju-east.html", wait_until="load")
                page.wait_for_timeout(900)
                desk_guide = page.evaluate(
                    "() => ({ app: document.querySelector('[data-app-shell]') ? getComputedStyle(document.querySelector('[data-app-shell]')).display : 'none',"
                    "  article: getComputedStyle(document.querySelector('[data-article]')).display,"
                    "  steps: document.querySelectorAll('[data-article] .step').length })")
                check("데스크톱 가이드 — 기사 판면 그대로(행 슬라이드 숨김)",
                      desk_guide["app"] == "none" and desk_guide["article"] != "none" and desk_guide["steps"] >= 20,
                      desk_guide)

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
                desktop_near = page.evaluate(
                    "() => { const host = document.querySelector('[data-nearby-host]');"
                    "  return { host: !!host, display: host ? getComputedStyle(host).display : 'none',"
                    "   cards: document.querySelectorAll('.nearcard').length } }"
                )
                check("데스크톱에서는 주변 추천 숨김(매거진 판면 유지)",
                      desktop_near["host"] and desktop_near["display"] == "none", desktop_near)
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

                # ---------- 커뮤니티 피드 (데스크톱) ----------
                page.goto(f"{base}/community.html", wait_until="load")
                page.wait_for_timeout(1800)
                cards = page.evaluate("() => document.querySelectorAll('.cm-card').length")
                check("커뮤니티 샘플 피드", cards >= 3, cards)
                page.screenshot(path=str(SHOTS / "community-desktop.png"), full_page=False)
                report["shots"].append(str(SHOTS / "community-desktop.png"))

                page.click('[data-cm-region="overseas"]')
                page.wait_for_timeout(700)
                overseas = page.evaluate("() => Array.from(document.querySelectorAll('.cm-card')).map(c => c.getAttribute('data-cm-id'))")
                check("해외 필터", overseas == ["demo-tokyo"], overseas)

                page.click('[data-cm-region="all"]')
                page.wait_for_timeout(500)
                page.fill('[data-cm-search]', '부산')
                page.wait_for_timeout(900)
                searched = page.evaluate("() => Array.from(document.querySelectorAll('.cm-card')).map(c => c.getAttribute('data-cm-id'))")
                check("커뮤니티 검색", searched == ["demo-busan"], searched)
                page.fill('[data-cm-search]', '')
                page.wait_for_timeout(700)

                page.click('[data-cm-sort="popular"]')
                page.wait_for_timeout(700)
                first = page.evaluate("() => { const c = document.querySelector('.cm-card'); return c ? c.getAttribute('data-cm-id') : ''; }")
                check("인기순 정렬", first == "demo-jeju-east", first)

                # ---------- 여행기 뷰어 + 로그인 + 좋아요 ----------
                page.goto(f"{base}/trip.html?id=demo-jeju-east", wait_until="load")
                page.wait_for_timeout(2600)
                trip_info = page.evaluate(
                    "() => { const c = document.querySelector('[data-map-canvas]');"
                    " return { title: document.querySelector('[data-trip-title]').textContent,"
                    "  steps: document.querySelectorAll('.step[data-step-id]').length,"
                    "  pins: c.querySelectorAll('.rm-pin').length,"
                    "  lines: c.querySelectorAll('path.rm-line').length,"
                    "  days: document.querySelectorAll('[data-timeline] .day').length,"
                    "  adMid: !!document.querySelector('[data-timeline] .ad-slot[data-ad-slot=\"articleMid\"]'),"
                    "  livebar: !!document.querySelector('[data-livebar]') }; }"
                )
                check("여행기 렌더(지도·타임라인)",
                      "제주" in trip_info["title"] and trip_info["steps"] > 0 and trip_info["pins"] > 0
                      and trip_info["lines"] > 0 and trip_info["livebar"], trip_info)
                check("1·2일차 사이 광고 자리", trip_info["adMid"] and trip_info["days"] >= 2, trip_info)
                page.screenshot(path=str(SHOTS / "trip-desktop.png"), full_page=False)
                report["shots"].append(str(SHOTS / "trip-desktop.png"))

                page.click("[data-book-open]")
                page.wait_for_timeout(800)
                trip_book = page.evaluate(
                    "() => ({ open: !!document.querySelector('.bookview'),"
                    "  chapters: document.querySelectorAll('.bookchapter').length,"
                    "  title: (document.querySelector('.bookcover__title')||{}).textContent || '' })"
                )
                check("여행기 → 여행북 미리보기(챕터 3장)",
                      trip_book["open"] and trip_book["chapters"] >= 3 and "제주" in trip_book["title"], trip_book)
                page.screenshot(path=str(SHOTS / "book-preview-desktop.png"), full_page=False)
                report["shots"].append(str(SHOTS / "book-preview-desktop.png"))
                page.click("[data-book-close]")
                page.wait_for_timeout(400)

                likes_before = page.inner_text("[data-trip-likes]")
                page.click("[data-trip-like]")
                page.wait_for_timeout(500)
                auth_open = page.evaluate("() => !!document.querySelector('[data-cm-layer=\"auth\"]:not([hidden])')")
                check("비로그인 좋아요 → 로그인 모달", auth_open)
                page.fill('[data-cm-layer="auth"] [name="email"]', 'demo@tripflow.kr')
                page.fill('[data-cm-layer="auth"] [name="password"]', 'tripflow')
                page.click('[data-cm-submit]')
                page.wait_for_timeout(1400)
                likes_after = page.inner_text("[data-trip-likes]")
                liked = page.get_attribute("[data-trip-like]", "aria-pressed")
                demo_user = page.evaluate("() => !!localStorage.getItem('tripflow_demo_user')")
                check("로그인 후 좋아요 반영", likes_after != likes_before and liked == "true" and demo_user,
                      {"before": likes_before, "after": likes_after, "liked": liked})

                # ---------- 내 플랜으로 복사 → 플랜 스튜디오 ----------
                page.click("[data-trip-copy]")
                page.wait_for_timeout(2400)
                copied = page.evaluate("() => { const i = document.querySelector('[data-field=\"title\"]'); return i ? i.value : ''; }")
                check("내 플랜으로 복사", "제주" in copied and "#plan=" in page.url, {"title": copied, "url": page.url[-60:]})

                # ---------- 플랜 스튜디오 → 커뮤니티 게시 ----------
                page.click("[data-publishcommunity]")
                try:
                    page.wait_for_url("**/trip.html?id=local-*", timeout=6000)
                except Exception:
                    pass
                page.wait_for_timeout(2200)
                published = page.evaluate(
                    "() => ({ url: location.href, title: (document.querySelector('[data-trip-title]') || {}).textContent || '',"
                    "  steps: document.querySelectorAll('.step[data-step-id]').length,"
                    "  posts: JSON.parse(localStorage.getItem('tripflow_community_posts') || '{}') })"
                )
                post_count = len(published["posts"]) if isinstance(published["posts"], dict) else len(published["posts"])
                check("커뮤니티 게시 → 여행기 이동",
                      "trip.html?id=local-" in published["url"] and published["steps"] > 0 and post_count >= 1,
                      {"url": published["url"][-48:], "steps": published["steps"], "posts": post_count})
                page.screenshot(path=str(SHOTS / "trip-published-desktop.png"), full_page=False)
                report["shots"].append(str(SHOTS / "trip-published-desktop.png"))

                page.goto(f"{base}/index.html", wait_until="load")
                page.wait_for_timeout(1200)
                page.screenshot(path=str(SHOTS / "home-desktop.png"), full_page=False)
                report["shots"].append(str(SHOTS / "home-desktop.png"))

                # ---------- 모바일 · 여행북 앱 셸 (100dvh 한 장) ----------
                mctx = browser.new_context(viewport=MOBILE, device_scale_factor=2,
                                           is_mobile=True, has_touch=True,
                                           permissions=["geolocation", "notifications"],
                                           geolocation={"latitude": 33.4600, "longitude": 126.9250})
                mpage = mctx.new_page()
                collect(mpage, bucket, "mobile")

                # ---------- 모바일 홈 = 내 여행북 책장 ----------
                mpage.goto(f"{base}/index.html", wait_until="load")
                mpage.wait_for_timeout(1300)
                shelf0 = mpage.evaluate("""() => {
                  const sh = document.querySelector('[data-shelf-shell]');
                  const cards = Array.from(document.querySelectorAll('.trip'));
                  return { on: document.documentElement.getAttribute('data-app'),
                    shelf: sh ? getComputedStyle(sh).display : 'none',
                    h: sh ? Math.round(sh.getBoundingClientRect().height) : 0,
                    main: getComputedStyle(document.querySelector('main')).display,
                    books: cards.length, guides: document.querySelectorAll('[data-book-slug]').length,
                    progs: Array.from(document.querySelectorAll('.trip[data-book-slug] .trip__progtext')).map(e => e.textContent.trim()),
                    stops: Array.from(document.querySelectorAll('.trip[data-book-slug] .trip__stops')).map(e => e.textContent.trim()),
                    ctas: Array.from(document.querySelectorAll('.trip[data-book-slug] [data-book-cta]')).map(e => e.textContent.trim()),
                    railScroll: !!document.querySelector('.shelf__rail') && getComputedStyle(document.querySelector('.shelf__rail')).overflowX,
                    railY: !!document.querySelector('.shelf__rail') && getComputedStyle(document.querySelector('.shelf__rail')).overflowY,
                    bg: getComputedStyle(sh || document.body).backgroundColor,
                    docH: document.documentElement.scrollHeight, docW: document.documentElement.scrollWidth,
                    vh: window.innerHeight, winW: window.innerWidth }; }
                """)
                check("모바일 홈(index.html)이 '내 여행' 한 화면으로 열림 — 매거진 스크롤 아님",
                      shelf0["on"] == "on" and shelf0["shelf"] == "flex" and shelf0["main"] == "none"
                      and shelf0["h"] == shelf0["vh"],
                      {k: shelf0[k] for k in ("on", "shelf", "h", "main")})
                check("홈은 흰 바탕(#FFFFFF)", shelf0["bg"] == "rgb(255, 255, 255)", shelf0["bg"])
                check("여행 카드 3장 + 진행 수치(0 / 23 완료) + 일정 범위(1일차 ~ 3일차)",
                      shelf0["guides"] == 3
                      and len(shelf0["progs"]) == 3 and all("/" in p and "완료" in p for p in shelf0["progs"])
                      and any("3일차" in c and "스팟" in c for c in shelf0["stops"])
                      and all("시작하기" in c for c in shelf0["ctas"]),
                      {"cards": shelf0["books"], "progs": shelf0["progs"], "stops": shelf0["stops"], "ctas": shelf0["ctas"]})
                check("카드 가로 스와이프(스냅) · 세로 스크롤 없음",
                      shelf0["railScroll"] in ("auto", "scroll") and shelf0["railY"] in ("hidden", "clip")
                      and shelf0["docH"] <= shelf0["vh"] + 1 and shelf0["docW"] <= shelf0["winW"] + 1,
                      {"overflowX": shelf0["railScroll"], "docH": shelf0["docH"], "vh": shelf0["vh"]})
                mpage.screenshot(path=str(SHOTS / "home-bookshelf-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "home-bookshelf-mobile.png"))

                # 저장한 플랜을 책장에 꽂고 → 표지를 누르면 그 책이 펼쳐지는지
                demo_plan = {
                    "v": 1, "id": "my-jeju-loop", "title": "제주 서쪽 한 바퀴 1박 2일",
                    "shortTitle": "제주 서쪽 1박 2일", "region": "domestic", "regionLabel": "국내",
                    "area": "제주 서부", "city": "제주", "themes": ["자연"],
                    "days": [
                        {"id": "day1", "label": "1일차", "title": "공항 → 협재 → 한림", "steps": [
                            {"id": "day1-s1", "time": "10:00", "type": "출발", "title": "제주공항 → 협재해수욕장", "body": "급행 102번으로 서쪽 해안을 따라 이동합니다.", "meta": "약 50분", "tips": []},
                            {"id": "day1-s2", "time": "12:30", "type": "식사", "title": "협재 흑돼지 점심", "body": "바다가 보이는 식당에서 점심.", "meta": "1시간", "tips": []},
                        ]},
                        {"id": "day2", "label": "2일차", "title": "한림 → 애월 → 공항", "steps": [
                            {"id": "day2-s1", "time": "09:30", "type": "스팟", "title": "애월 카페거리", "body": "바다를 보며 아침 커피.", "meta": "1시간", "tips": []},
                        ]},
                    ],
                }
                mpage.evaluate("""(plan) => {
                  localStorage.setItem('tripflow_custom_plans', JSON.stringify({[plan.id]: {title: plan.title, updatedAt: new Date().toISOString(), plan: plan}}));
                  localStorage.setItem('tripflow_field_v1', JSON.stringify({[plan.id]: {entries: {'day1-s1': {checkedAt: new Date().toISOString()}}}}));
                }""", demo_plan)
                mpage.reload(wait_until="load")
                mpage.wait_for_timeout(1300)
                mine = mpage.evaluate("""() => ({ n: document.querySelectorAll('.trip--mine').length,
                  first: (document.querySelector('.trip .trip__title') || {}).textContent.trim() || '',
                  firstLabel: (document.querySelector('.trip .trip__area') || {}).textContent || '',
                  firstProg: (document.querySelector('.trip .trip__progtext') || {}).textContent.trim() || '',
                  firstW: Math.round((document.querySelector('.trip--mine') || {getBoundingClientRect: () => ({width: 0})}).getBoundingClientRect().width),
                  href: (document.querySelector('.trip--mine') || {}).getAttribute ? document.querySelector('.trip--mine').getAttribute('href') : '' })""")
                check("저장한 일정이 '내 일정'으로 맨 앞에(진행 1 / 3 완료)",
                      mine["n"] == 1 and "제주 서쪽" in mine["first"] and "1 / 3 완료" in mine["firstProg"]
                      and "plan=my-jeju-loop" in mine["href"], mine)
                mpage.click(".trip--mine")
                mpage.wait_for_timeout(2200)
                mine_open = mpage.evaluate("""() => ({ pages: document.querySelectorAll('.app__page').length,
                  title: (document.querySelector('[data-app-title]') || {}).textContent || '',
                  docH: document.documentElement.scrollHeight, vh: window.innerHeight })""")
                check("카드의 내 일정 → 이동 모드(live.html?plan=) 일정이 열림",
                      mine_open["pages"] == 3 and "제주 서쪽" in mine_open["title"]
                      and mine_open["docH"] <= mine_open["vh"] + 1,
                      {"pages": mine_open["pages"], "title": mine_open["title"], "url": mpage.url[-40:]})
                mpage.screenshot(path=str(SHOTS / "book-mine-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "book-mine-mobile.png"))

                # 책장의 가이드 표지 → 그 가이드의 여행북
                mpage.goto(f"{base}/index.html", wait_until="load")
                mpage.wait_for_timeout(1200)
                mpage.click('[data-book-slug="jeju-east"]')
                mpage.wait_for_timeout(2600)
                from_shelf = mpage.evaluate("""() => ({ pages: document.querySelectorAll('.app__page').length,
                  shown: document.querySelectorAll('.app__page.is-current').length,
                  title: (document.querySelector('[data-app-title]') || {}).textContent || '' })""")
                check("홈 카드를 누르면 그 가이드의 일정이 바로 열림",
                      from_shelf["pages"] >= 20 and from_shelf["shown"] == 1
                      and "제주" in from_shelf["title"], from_shelf)

                mpage.goto(f"{base}/guides/jeju-east.html", wait_until="load")
                mpage.wait_for_timeout(2600)

                def shell_state():
                    return mpage.evaluate("""() => {
                      const q = s => document.querySelector(s);
                      const box = s => { const e = q(s); return e ? e.getBoundingClientRect() : null; };
                      const disp = s => { const e = q(s); return e ? getComputedStyle(e).display : null; };
                      const pages = Array.from(document.querySelectorAll('.app__page'));
                      const pad = pages.filter(p => p.classList.contains('is-current'));
                      const cur = q('.app__page.is-current');
                      const px = s => { const e = q(s); return e ? parseFloat(getComputedStyle(e).fontSize) : 0; };
                      return {
                        on: document.documentElement.getAttribute('data-app'),
                        shell: disp('[data-app-shell]'),
                        shellH: Math.round((box('[data-app-shell]') || {height: 0}).height),
                        topbar: disp('.topbar'), head: disp('.article-head'), main: disp('main'),
                        tabbar: disp('.tabbar'), footer: disp('.site-footer'),
                        article: disp('.article-layout'),
                        pages: pages.length,
                        shown: pad.length,
                        steps: document.querySelectorAll('.step[data-step-id]').length,
                        title: (q('[data-app-title]') || {}).textContent || '',
                        chapter: (q('.app__page.is-current [data-app-chapter]') || {}).textContent || '',
                        count: (q('.app__page.is-current [data-app-count]') || {}).textContent || '',
                        back: (q('.app__back') || {getAttribute: () => ''}).getAttribute('href') || '',
                        dayTab: (q('.app__tab[aria-selected="true"]') || {}).textContent || '',
                        tabN: document.querySelectorAll('.app__tab').length,
                        tabRadius: (() => { const t = q('.app__tab[aria-selected="true"]');
                          return t ? parseFloat(getComputedStyle(t).borderRadius) : 0; })(),
                        badge: (() => { const b = q('.app__page.is-current .app__donebadge');
                          return b ? getComputedStyle(b).display : null; })(),
                        badgeText: (() => { const b = q('.app__page.is-current .app__donebadge');
                          return b ? b.textContent.trim() : ''; })(),
                        badgeBg: (() => { const b = q('.app__page.is-current .app__donebadge');
                          return b ? getComputedStyle(b).backgroundColor : ''; })(),
                        prog: (q('.app__donetext [data-live-progress]') || {}).textContent || '',
                        barW: (() => { const b = q('[data-app-progress]');
                          return b ? Math.round(b.getBoundingClientRect().width) : -1; })(),
                        stageBg: (() => { const s = q('.app__stage'); return s ? getComputedStyle(s).backgroundColor : ''; })(),
                        cardBg: cur ? getComputedStyle(cur).backgroundColor : '',
                        cardRadius: cur ? parseFloat(getComputedStyle(cur).borderRadius) : 0,
                        bleed: (() => { const vp = box('.app__viewport'); const pg = box('.app__page.is-current');
                          return vp && pg ? Math.round(vp.right - pg.right) : -1; })(),
                        idx: window.TripApp ? window.TripApp.index() : -1,
                        doneH: Math.round((box('[data-app-done]') || {height: 0}).height),
                        doneBg: (() => { const b = q('[data-app-done]'); return b ? getComputedStyle(b).backgroundColor : ''; })(),
                        turnH: Math.round((box('.app__turn') || {height: 0}).height),
                        dockH: Math.round((box('.app__dock') || {height: 0}).height),
                        dockMin: Math.min.apply(null, Array.from(document.querySelectorAll('.app__dockbtn'))
                          .map(b => Math.round(b.getBoundingClientRect().height))),
                        dockN: document.querySelectorAll('.app__dockbtn').length,
                        vh: window.innerHeight,
                        docH: document.documentElement.scrollHeight,
                        docW: document.documentElement.scrollWidth,
                        winW: window.innerWidth,
                        cardTitle: cur ? (cur.querySelector('.step__title') || {}).textContent || '' : '',
                        cardTime: cur ? (cur.querySelector('.step__time') || {}).textContent || '' : '',
                        titlePx: px('.app__page.is-current .step__title'),
                        bodyPx: px('.app__page.is-current .step__body'),
                        peek: !!(cur && cur.querySelector('[data-app-peek]')),
                        donelabel: (q('[data-app-donelabel]') || {}).textContent || '',
                        prog: (q('.app__donetext [data-live-progress]') || {}).textContent || ''
                      };
                    }""")

                shell = shell_state()
                check("모바일 앱 셸이 켜짐(html[data-app=on] · 100dvh)",
                      shell["on"] == "on" and shell["shell"] == "flex"
                      and shell["shellH"] == shell["vh"], {"shellH": shell["shellH"], "vh": shell["vh"]})
                check("기사 판면·상단바·탭바·푸터는 앱 셸에서 감춤",
                      shell["topbar"] == "none" and shell["main"] == "none"
                      and shell["tabbar"] == "none" and shell["footer"] == "none",
                      {k: shell[k] for k in ("topbar", "main", "tabbar", "footer")})
                check("세로 페이지 스크롤 없음 · 가로 오버플로 없음",
                      shell["docH"] <= shell["vh"] + 1 and shell["docW"] <= shell["winW"] + 1,
                      {"docH": shell["docH"], "vh": shell["vh"], "docW": shell["docW"]})
                check("한 장 = 한 정류장 (페이지 수 = 단계 수 · 동시에 한 장만)",
                      shell["pages"] == shell["steps"] and shell["steps"] >= 20 and shell["shown"] == 1,
                      {"pages": shell["pages"], "steps": shell["steps"], "shown": shell["shown"]})
                check("카드 머리(1일차 · p.01 / 23) + 일차 알약 탭 3장",
                      "제주" in shell["title"] and "1일차" in shell["chapter"]
                      and shell["count"].strip() == f"p.01 / {shell['pages']}"
                      and shell["tabN"] == 3 and "1일차" in shell["dayTab"]
                      and shell["tabRadius"] >= 100 and shell["bleed"] <= 1,
                      {"title": shell["title"], "chapter": shell["chapter"], "count": shell["count"],
                       "tabs": shell["tabN"], "tabRadius": shell["tabRadius"], "bleed": shell["bleed"]})
                check("흰 카드 덱 — 연한 회색 무대 위 흰 카드(20px 모서리)",
                      shell["stageBg"] == "rgb(247, 248, 250)" and shell["cardBg"] == "rgb(255, 255, 255)"
                      and shell["cardRadius"] >= 18,
                      {"stage": shell["stageBg"], "card": shell["cardBg"], "radius": shell["cardRadius"]})
                check("일정에서 홈으로 돌아가는 길(‹ 내 여행)", shell["back"] in ("../index.html", "index.html"), shell["back"])
                check("엄지 존 — 큰 완료 버튼(50px 이상) + 넘김 줄 + 독 4개(44px 이상)",
                      shell["doneH"] >= 50 and shell["dockN"] == 4 and shell["dockMin"] >= 44,
                      {"doneH": shell["doneH"], "dockN": shell["dockN"], "dockMin": shell["dockMin"]})
                check("완료 버튼은 상용 앱의 파란 기본 버튼(#2563EB)",
                      shell["doneBg"] == "rgb(37, 99, 235)", shell["doneBg"])
                check("하단 고정 영역은 화면의 20% 이내",
                      (shell["turnH"] + shell["dockH"]) / shell["vh"] <= 0.20,
                      {"turn": shell["turnH"], "dock": shell["dockH"], "vh": shell["vh"]})
                check("카드 가독성(제목 22px 이상 · 본문 15.5px 이상)",
                      shell["titlePx"] >= 22 and shell["bodyPx"] >= 15.5
                      and shell["cardTime"] and shell["peek"],
                      {"titlePx": shell["titlePx"], "bodyPx": shell["bodyPx"], "time": shell["cardTime"]})
                mpage.screenshot(path=str(SHOTS / "app-page-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-page-mobile.png"))
                mpage.screenshot(path=str(SHOTS / "book-spread-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "book-spread-mobile.png"))

                # ---------- 페이지 넘김: 버튼 · 스와이프 ----------
                first_title = shell["cardTitle"]
                mpage.click("[data-app-next]")
                mpage.wait_for_timeout(500)
                page2 = shell_state()
                check("다음 › → 2장으로 넘김",
                      page2["idx"] == 1 and page2["cardTitle"] != first_title
                      and page2["shown"] == 1 and "1일차" in page2["chapter"],
                      {"count": page2["count"], "title": page2["cardTitle"]})
                mpage.click("[data-app-prev]")
                mpage.wait_for_timeout(500)
                back = shell_state()
                check("‹ 이전 → 1장으로 되돌아감",
                      back["idx"] == 0 and back["cardTitle"] == first_title, back["count"])

                stage = mpage.locator(".app__stage").bounding_box()
                sx, sy = stage["x"] + stage["width"] * 0.78, stage["y"] + stage["height"] * 0.55
                mpage.mouse.move(sx, sy)
                mpage.mouse.down()
                for step in range(1, 9):
                    mpage.mouse.move(sx - step * 26, sy, steps=2)
                mpage.mouse.up()
                mpage.wait_for_timeout(600)
                swiped = shell_state()
                check("엄지 좌우 스와이프로 페이지 넘김",
                      swiped["idx"] == 1 and swiped["cardTitle"] != first_title,
                      {"count": swiped["count"], "title": swiped["cardTitle"]})
                mpage.screenshot(path=str(SHOTS / "app-page-swiped-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-page-swiped-mobile.png"))
                mpage.screenshot(path=str(SHOTS / "book-slide-mid-or-next-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "book-slide-mid-or-next-mobile.png"))
                mpage.click("[data-app-prev]")
                mpage.wait_for_timeout(450)

                # ---------- 도착·완료 → 다음 장 ----------
                mpage.click("[data-app-done]")
                mpage.wait_for_timeout(900)
                done1 = shell_state()
                check("✓ 도착·완료 → 완료 기록 + 다음 장으로",
                      done1["prog"].startswith("1/") and done1["idx"] == 1,
                      {"prog": done1["prog"], "count": done1["count"]})
                mpage.screenshot(path=str(SHOTS / "app-done-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-done-mobile.png"))
                mpage.click("[data-app-prev]")
                mpage.wait_for_timeout(450)
                undone = shell_state()
                check("완료한 장은 완료됨으로 표시", undone["donelabel"] == "완료됨", undone["donelabel"])
                mpage.click("[data-app-done]")
                mpage.wait_for_timeout(600)
                undone2 = shell_state()
                check("한 번 더 누르면 완료 취소", undone2["prog"].startswith("0/"), undone2["prog"])

                # ---------- 완료 배지 · 진행 막대 ----------
                mpage.click("[data-app-done]")
                mpage.wait_for_timeout(900)
                stamped = mpage.evaluate("""() => { const p = document.querySelector('.app__page[data-app-page="0"]');
                  const b = p.querySelector('.app__donebadge');
                  return { done: p.getAttribute('data-done'), display: getComputedStyle(b).display,
                    text: b.textContent.replace(/\\s+/g, ' ').trim(),
                    bg: getComputedStyle(b).backgroundColor,
                    bar: Math.round(document.querySelector('[data-app-progress]').getBoundingClientRect().width) }; }""")
                check("도착·완료 → 카드에 초록 '✓ 방문 완료' 배지 + 진행 막대 증가",
                      stamped["done"] == "true" and stamped["display"] in ("inline-flex", "flex")
                      and "방문 완료" in stamped["text"]
                      and stamped["bg"] == "rgb(236, 253, 245)" and stamped["bar"] > 0,
                      stamped)
                mpage.click("[data-app-prev]")
                mpage.wait_for_timeout(700)
                mpage.evaluate("() => document.querySelectorAll('.livetoast').forEach(e => e.remove())")
                mpage.screenshot(path=str(SHOTS / "app-card-done-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-card-done-mobile.png"))

                # ---------- 일차 색인 탭 → 챕터 넘김 ----------
                mpage.click('[data-app-day="2"]')
                mpage.wait_for_timeout(800)
                tab2 = shell_state()
                check("2일차 알약 탭 → 2일차 첫 카드로 넘김",
                      tab2["idx"] == 9 and "2일차" in tab2["chapter"]
                      and tab2["count"].strip().startswith("p.10") and "2일차" in tab2["dayTab"],
                      {"idx": tab2["idx"], "chapter": tab2["chapter"], "count": tab2["count"]})
                mpage.screenshot(path=str(SHOTS / "book-daytab-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "book-daytab-mobile.png"))
                mpage.click('[data-app-day="1"]')
                mpage.wait_for_timeout(700)

                # ---------- 지도 · 목록 시트 ----------
                mpage.click("[data-app-map]")
                mpage.wait_for_timeout(1800)
                mapm = mpage.evaluate("""() => { const c = document.querySelector('[data-app-mapbody] [data-map-canvas]');
                  return { open: !!document.querySelector('[data-sheet-layer="map"][data-open="true"]'),
                    leaflet: !!c && c.classList.contains('leaflet-container'),
                    h: c ? Math.round(c.getBoundingClientRect().height) : 0,
                    tiles: c ? c.querySelectorAll('.leaflet-tile').length : 0,
                    pins: c ? c.querySelectorAll('.rm-pin').length : 0,
                    lines: c ? c.querySelectorAll('path.rm-line').length : 0,
                    title: (document.querySelector('[data-app-map-title]') || {}).textContent || '' }; }""")
                check("지도 시트 — 지도가 화면 안에 렌더(높이 300 이상 · 타일 · 경로)",
                      mapm["open"] and mapm["leaflet"] and mapm["h"] >= 300
                      and mapm["tiles"] > 0 and mapm["pins"] > 0 and mapm["lines"] > 0, mapm)
                mpage.screenshot(path=str(SHOTS / "app-map-sheet-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-map-sheet-mobile.png"))

                mpage.click('[data-app-maptab="list"]')
                mpage.wait_for_timeout(500)
                listm = mpage.evaluate("""() => ({ rows: document.querySelectorAll('[data-app-jump]').length,
                  days: document.querySelectorAll('.app__stopday').length,
                  hidden: (document.querySelector('[data-app-mapbody]') || {}).hidden })""")
                check("목록 탭 — 일차별 정류장 목록", listm["rows"] == shell["pages"] and listm["days"] == 3 and listm["hidden"], listm)
                mpage.screenshot(path=str(SHOTS / "app-map-list-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-map-list-mobile.png"))
                mpage.click('[data-app-jump="6"]')
                mpage.wait_for_timeout(700)
                jumped = shell_state()
                check("목록에서 한 장 고르면 그 장으로 이동",
                      jumped["idx"] == 6
                      and not mpage.evaluate("() => !!document.querySelector('[data-sheet-layer=\\'map\\'][data-open=\\'true\\']')"),
                      jumped["count"])

                # ---------- 현장 기록 (지금 보고 있는 장) ----------
                mpage.evaluate("() => localStorage.removeItem('tripflow_field_v1')")
                mpage.reload(wait_until="load")
                mpage.wait_for_timeout(2600)
                mpage.evaluate("() => window.TripApp.go(1)")
                mpage.wait_for_timeout(500)
                mpage.click("[data-app-record]")
                mpage.wait_for_timeout(700)
                rec_open = mpage.evaluate("""() => ({ open: !!document.querySelector('[data-sheet-layer="record"][data-open="true"]'),
                  sub: (document.querySelector('[data-record-sub]') || {}).textContent || '',
                  media: !!document.querySelector('[data-field-media]') })""")
                check("기록 — 지금 장의 현장 기록 시트(사진·영상 포함)",
                      rec_open["open"] and "1일차" in rec_open["sub"] and rec_open["media"], rec_open)
                mpage.click("[data-field-done]")
                mpage.wait_for_timeout(400)
                mpage.click("[data-field-actual='20']")
                mpage.wait_for_timeout(400)
                mpage.fill("[data-field-memo]", "대기 10분, 바로 탑승")
                mpage.click("[data-field-memosave]")
                mpage.wait_for_timeout(500)
                mpage.set_input_files("[data-field-media]", str(ROOT / "assets" / "icon-192.png"))
                mpage.wait_for_timeout(1000)
                rec_done = mpage.evaluate("""() => { const cur = document.querySelector('.app__page.is-current');
                  return { stamp: (cur.querySelector('[data-field-stamp]') || {}).textContent || '',
                    note: (cur.querySelector('[data-field-noteview]') || {}).textContent || '',
                    media: cur.querySelectorAll('.stepmedia__tile').length,
                    prog: (document.querySelector('.app__donetext [data-live-progress]') || {}).textContent || '' }; }""")
                check("기록 — 체크인·실제 소요·메모·사진이 장에 남음",
                      "체크인" in rec_done["stamp"] and "실제 20분" in rec_done["stamp"]
                      and "대기 10분" in rec_done["note"] and rec_done["media"] >= 1, rec_done)
                mpage.screenshot(path=str(SHOTS / "app-record-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-record-mobile.png"))
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(400)

                # ---------- 이슈 대응 ----------
                mpage.click("[data-app-issue]")
                mpage.wait_for_timeout(700)
                issue = mpage.evaluate("""() => ({ open: !!document.querySelector('[data-sheet-layer="issue"][data-open="true"]'),
                  chips: document.querySelectorAll('[data-issue]').length })""")
                check("이슈 시트가 지금 장 기준으로 열림", issue["open"] and issue["chips"] >= 4, issue)
                mpage.click("[data-issue='rain']")
                mpage.wait_for_timeout(800)
                alts = mpage.evaluate("() => document.querySelectorAll('.altpick').length")
                check("우천 이슈 → 대안 후보", alts >= 3, alts)
                mpage.screenshot(path=str(SHOTS / "app-issue-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-issue-mobile.png"))
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(400)

                # ---------- 더보기(도구) 시트 ----------
                mpage.click("[data-app-more]")
                mpage.wait_for_timeout(700)
                tools = mpage.evaluate("""() => ({ open: !!document.querySelector('[data-sheet-layer="tools"][data-open="true"]'),
                  cards: document.querySelectorAll('.sheet--tools .toolcard').length,
                  minH: Math.min.apply(null, Array.from(document.querySelectorAll('.sheet--tools .toolcard'))
                    .map(c => Math.round(c.getBoundingClientRect().height))),
                  book: !!document.querySelector('[data-app-book]') })""")
                check("더보기 — 주변·알람·기록·이슈 큰 카드 4개 + 여행북",
                      tools["open"] and tools["cards"] == 4 and tools["minH"] >= 60 and tools["book"], tools)
                mpage.screenshot(path=str(SHOTS / "app-tools-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-tools-mobile.png"))

                # +30분 → 남은 시각 변경
                before_times = mpage.evaluate(
                    "() => Array.from(document.querySelectorAll('.step[data-step-id]')).map(e => e.getAttribute('data-step-time'))")
                mpage.click('[data-live-shift="30"]')
                mpage.wait_for_timeout(600)
                after_times = mpage.evaluate(
                    "() => Array.from(document.querySelectorAll('.step[data-step-id]')).map(e => e.getAttribute('data-step-time'))")
                changed = [(b, a) for b, a in zip(before_times, after_times) if a != b]
                delay = mpage.inner_text("[data-live-delay]") if mpage.query_selector("[data-live-delay]") else ""
                check("+30분 지연 → 남은 단계 시각 이동", len(changed) >= 5 and "+30" in delay,
                      {"changed": changed[:3], "delay": delay})
                mpage.click('[data-live-shift="0"]')
                mpage.wait_for_timeout(400)

                # 여행북 미리보기
                mpage.click("[data-app-book]")
                mpage.wait_for_timeout(900)
                book = mpage.evaluate("""() => ({ open: !!document.querySelector('.bookview'),
                  pages: document.querySelectorAll('.bookpage').length,
                  print: !!document.querySelector('[data-book-print]') })""")
                check("인쇄용 일정표 미리보기(표지·CHAPTER·인쇄)", book["open"] and book["pages"] >= 4 and book["print"], book)
                mpage.screenshot(path=str(SHOTS / "app-book-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-book-mobile.png"))
                mpage.click("[data-book-close]")
                mpage.wait_for_timeout(400)
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(300)

                # ---------- 주변 추천(GPS) · 일정 추가 → 페이지 증가 ----------
                mpage.click("[data-app-more]")
                mpage.wait_for_timeout(500)
                mpage.click("[data-live-nearby]")
                mpage.wait_for_timeout(1400)
                near = mpage.evaluate("""() => ({ open: !!document.querySelector('[data-sheet-layer="nearby"][data-open="true"]'),
                  rows: document.querySelectorAll('.nearrow').length,
                  filters: document.querySelectorAll('[data-near-filter]').length,
                  where: (document.querySelector('[data-near-where]') || {}).textContent || '',
                  state: (document.querySelector('[data-near-state]') || {}).textContent || '' })""")
                check("주변 추천 시트(GPS 기준 · 목록 · 필터)",
                      near["open"] and near["rows"] >= 10 and near["filters"] == 5 and "GPS" in near["state"], near)
                mpage.screenshot(path=str(SHOTS / "app-nearby-sheet-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-nearby-sheet-mobile.png"))
                before_pages = shell_state()["pages"]
                mpage.click(".sheet--nearby [data-near-add]")
                mpage.wait_for_timeout(1800)
                after_add = shell_state()
                check("추천 스팟을 일정에 추가 → 여행북 장이 늘어남",
                      after_add["pages"] == before_pages + 1 and after_add["steps"] == before_pages + 1,
                      {"before": before_pages, "after": after_add["pages"]})
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(400)

                # ---------- 일정 알람 ----------
                mpage.click("[data-app-more]")
                mpage.wait_for_timeout(500)
                mpage.click("[data-live-alarm]")
                mpage.wait_for_timeout(900)
                alarm = mpage.evaluate("""() => ({ open: !!document.querySelector('[data-sheet-layer="alarm"][data-open="true"]'),
                  steps: document.querySelectorAll('.alarmstep').length,
                  leads: document.querySelectorAll('.alarmstep [data-alarm-lead]').length,
                  quick: document.querySelectorAll('[data-alarm-in]').length })""")
                check("일정 알람 시트(다음 일정 · 10/15분 · 정시)",
                      alarm["open"] and alarm["steps"] >= 3 and alarm["leads"] >= 12 and alarm["quick"] == 4, alarm)
                mpage.click(".alarmstep [data-alarm-lead='10']")
                mpage.wait_for_timeout(600)
                saved = mpage.evaluate("() => JSON.parse(localStorage.getItem('tripflow_alarms_v1') || '[]')")
                check("출발 알람 예약(10분 전)", len(saved) == 1 and saved[0]["lead"] == 10,
                      {"saved": saved[0] if saved else None})
                mpage.screenshot(path=str(SHOTS / "app-alarm-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-alarm-mobile.png"))
                mpage.click(".alarmstep [data-alarm-lead='off']")
                mpage.wait_for_timeout(400)
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(400)

                # ---------- 플랜B ----------
                mpage.click("[data-app-more]")
                mpage.wait_for_timeout(500)
                mpage.click("[data-live-planb]")
                mpage.wait_for_timeout(800)
                planb = mpage.evaluate("() => document.querySelectorAll('[data-planb-item]').length")
                check("플랜B — 구간 대안 목록", planb > 0, planb)
                if planb:
                    mpage.click("[data-planb-apply]")
                    mpage.wait_for_timeout(900)
                    badge = mpage.evaluate("() => !!document.querySelector('.lbadge--alt')")
                    check("플랜B 적용 배지", badge)
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(400)

                # ---------- 여행 정보 시트 ----------
                mpage.click("[data-app-info]")
                mpage.wait_for_timeout(700)
                info = mpage.evaluate("""() => ({ open: !!document.querySelector('[data-sheet-layer="info"][data-open="true"]'),
                  spec: document.querySelectorAll('.appinfo__row').length,
                  web: !!document.querySelector('.appinfo__web') })""")
                check("정보 시트 — 여행 개요·예산·준비물 (기사 머리말 대체)",
                      info["open"] and info["spec"] >= 5 and info["web"], info)
                mpage.screenshot(path=str(SHOTS / "app-info-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-info-mobile.png"))
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(400)

                # ---------- 다른 가이드 · ?view=web ----------
                mpage.goto(f"{base}/guides/busan.html", wait_until="load")
                mpage.wait_for_timeout(2200)
                busan = shell_state()
                check("부산 가이드도 같은 앱 셸", busan["pages"] >= 10 and busan["shown"] == 1
                      and busan["docH"] <= busan["vh"] + 1, {"pages": busan["pages"], "docH": busan["docH"]})
                mpage.screenshot(path=str(SHOTS / "app-guide-busan-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-guide-busan-mobile.png"))

                mpage.goto(f"{base}/guides/jeju-east.html?view=web", wait_until="load")
                mpage.wait_for_timeout(1800)
                webview = mpage.evaluate("""() => ({ on: document.documentElement.getAttribute('data-app'),
                  shell: getComputedStyle(document.querySelector('[data-app-shell]')).display,
                  article: getComputedStyle(document.querySelector('[data-article]')).display,
                  steps: document.querySelectorAll('[data-article] .step').length })""")
                check("?view=web — 모바일에서도 기사 판면 그대로(비상용)",
                      webview["on"] is None and webview["shell"] == "none"
                      and webview["article"] != "none" and webview["steps"] >= 20, webview)

                # ---------- 이동 모드(live.html) 앱 셸 ----------
                share_hash = share.split("#")[-1] if "#" in share else ""
                mpage.goto(f"{base}/live.html#{share_hash}", wait_until="load")
                mpage.wait_for_timeout(2400)
                live = shell_state()
                check("공유 링크 → 이동 모드도 같은 앱 셸",
                      live["pages"] >= 10 and live["shown"] == 1 and "이동" not in live["title"]
                      and live["docH"] <= live["vh"] + 1,
                      {"pages": live["pages"], "title": live["title"]})
                mpage.screenshot(path=str(SHOTS / "app-live-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "app-live-mobile.png"))
                mpage.click("[data-app-done]")
                mpage.wait_for_timeout(900)
                live_done = shell_state()
                check("이동 모드에서도 도착·완료", live_done["prog"].startswith("1/"), live_done["prog"])

                mpage.goto(f"{base}/live.html", wait_until="load")
                mpage.wait_for_timeout(1800)
                live_empty = mpage.evaluate("""() => ({ kind: (document.querySelector('[data-app-loading]') || {}).getAttribute('data-kind'),
                  visible: !(document.querySelector('[data-app-loading]') || {}).hidden,
                  link: !!document.querySelector('[data-app-loading] a') })""")
                check("플랜 링크가 없을 때 앱 셸 안내", live_empty["kind"] == "empty"
                      and live_empty["visible"] and live_empty["link"], live_empty)

                # ---------- 모바일 커뮤니티 · 여행기 ----------
                mpage.goto(f"{base}/community.html", wait_until="load")
                mpage.wait_for_timeout(1800)
                m_cards = mpage.evaluate("() => document.querySelectorAll('.cm-card').length")
                m_tabs = mpage.evaluate("() => document.querySelectorAll('.tabbar a').length")
                check("모바일 커뮤니티 피드·탭바 5개", m_cards >= 3 and m_tabs == 5, {"cards": m_cards, "tabs": m_tabs})
                mpage.screenshot(path=str(SHOTS / "community-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "community-mobile.png"))

                mpage.goto(f"{base}/trip.html?id=demo-jeju-east", wait_until="load")
                mpage.wait_for_timeout(2400)
                m_trip = mpage.evaluate("""() => ({ steps: document.querySelectorAll('.step[data-step-id]').length,
                  pins: document.querySelectorAll('[data-map-canvas] .rm-pin').length,
                  h: Math.round((document.querySelector('[data-map-canvas]') || {getBoundingClientRect: () => ({height: 0})}).getBoundingClientRect().height) })""")
                check("모바일 여행기 지도·타임라인", m_trip["steps"] > 0 and m_trip["pins"] > 0 and 220 <= m_trip["h"] <= 260, m_trip)
                mpage.screenshot(path=str(SHOTS / "trip-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "trip-mobile.png"))

                # ---------- GPS 주변 추천 · 시간대별 필터 ----------
                mctx.set_geolocation({"latitude": 33.4600, "longitude": 126.9250})
                mpage.goto(f"{base}/guides/jeju-east.html", wait_until="load")
                mpage.wait_for_timeout(2800)
                near = mpage.evaluate(
                    "() => { const s = document.querySelector('[data-nearby]');"
                    "  return { section: !!s, where: (document.querySelector('[data-near-where]')||{}).textContent || '',"
                    "   state: (document.querySelector('[data-near-state]')||{}).textContent || '',"
                    "   cards: document.querySelectorAll('.nearcard').length,"
                    "   pins: document.querySelectorAll('.rm-near').length,"
                    "   slots: document.querySelectorAll('[data-near-slot]').length,"
                    "   first: (document.querySelector('.nearcard__name')||{}).textContent || '',"
                    "   dist: (document.querySelector('.nearcard__dist')||{}).textContent || '',"
                    "   btn: !!document.querySelector('[data-live-nearby]:not([hidden])'),"
                    "   alarmBtn: !!document.querySelector('[data-live-alarm]:not([hidden])') }; }"
                )
                check("GPS 주변 추천 섹션(GPS·카드·지도 핀)",
                      near["section"] and near["cards"] >= 4 and near["pins"] >= 4 and near["slots"] == 6
                      and "GPS" in near["state"] and "내 위치" in near["where"], near)
                check("거리·도보 시간 표시", "m" in near["dist"] and "도보" in near["dist"], near["dist"])
                check("라이브 바 주변·알람 버튼", near["btn"] and near["alarmBtn"])

                # 시간대 수동 전환 (앱 셸에서는 전체 시트 안에서)
                mpage.evaluate("() => { const s = document.querySelector(\"[data-near-slot='evening']\"); if (s) s.click(); }")
                mpage.wait_for_timeout(700)
                evening = mpage.evaluate(
                    "() => ({ pressed: document.querySelector('[data-near-slot=\"evening\"]').getAttribute('aria-pressed'),"
                    "  where: (document.querySelector('[data-near-where]')||{}).textContent || '',"
                    "  states: Array.from(document.querySelectorAll('.nearcard__state')).map(e => e.textContent),"
                    "  first: (document.querySelector('.nearcard__name')||{}).textContent || '' })"
                )
                check("시간대 전환(저녁) → 카드 갱신",
                      evening["pressed"] == "true" and "저녁" in evening["where"]
                      and all("저녁" in s for s in evening["states"]) and evening["first"] != near["first"],
                      {"where": evening["where"], "first": evening["first"]})
                mpage.screenshot(path=str(SHOTS / "nearby-evening-mobile.png"))
                report["shots"].append(str(SHOTS / "nearby-evening-mobile.png"))
                mpage.evaluate("() => { const s = document.querySelector(\"[data-near-slot='auto']\"); if (s) s.click(); }")
                mpage.wait_for_timeout(500)

                # 전체 시트 · 종류 필터
                mpage.click("[data-app-map]")
                mpage.wait_for_timeout(600)
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(300)
                mpage.click("[data-app-more]")
                mpage.wait_for_timeout(400)
                mpage.click("[data-live-nearby]")
                mpage.wait_for_timeout(1000)
                sheet = mpage.evaluate(
                    "() => ({ open: !!document.querySelector('[data-sheet-layer=\"nearby\"][data-open=\"true\"]'),"
                    "  rows: document.querySelectorAll('.nearrow').length,"
                    "  filters: document.querySelectorAll('[data-near-filter]').length })"
                )
                check("주변 추천 전체 시트", sheet["open"] and sheet["rows"] >= 10 and sheet["filters"] == 5, sheet)
                mpage.screenshot(path=str(SHOTS / "nearby-sheet-mobile.png"))
                report["shots"].append(str(SHOTS / "nearby-sheet-mobile.png"))
                mpage.click(".sheet--nearby [data-near-filter='맛집']")
                mpage.wait_for_timeout(600)
                food = mpage.evaluate("() => document.querySelectorAll('.nearrow').length")
                check("종류 필터(맛집)", 0 < food < sheet["rows"], {"before": sheet["rows"], "after": food})
                mpage.click(".sheet--nearby [data-near-filter='전체']")
                mpage.wait_for_timeout(400)
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(500)

                # 일정에 추가 → 타임라인·지도 경로 반영
                before_steps = mpage.evaluate("() => document.querySelectorAll('.step[data-step-id]').length")
                before_lines = mpage.evaluate("() => document.querySelectorAll('path.rm-line').length")
                mpage.evaluate("() => { const b = document.querySelector('.sheet--nearby [data-near-add]'); if (b) b.click(); }")
                mpage.wait_for_timeout(1600)
                added = mpage.evaluate(
                    "() => { const node = document.querySelector('.step[data-step-id^=\"nb-\"]');"
                    "  const rows = (window.TripApp && window.TripApp.isOn()) ? window.TripApp.rows() : null;"
                    "  const steps = rows ? rows.map(r => r.node)"
                    "    : Array.from(document.querySelectorAll('.day[data-day-index=\"1\"] .step'));"
                    "  const i = node ? steps.indexOf(node) : -1;"
                    "  return { exists: !!node, index: i,"
                    "   times: steps.map(s => s.getAttribute('data-step-time')),"
                    "   title: node ? node.querySelector('.step__title').textContent : '',"
                    "   leg: node ? !!node.querySelector('[data-leg-id]') : false,"
                    "   steps: document.querySelectorAll('.step[data-step-id]').length,"
                    "   lines: document.querySelectorAll('path.rm-line').length,"
                    "   current: (document.querySelector('[data-live-progress]')||{}).textContent || '' }; }"
                )
                ordered = False
                if 0 <= added["index"] < len(added["times"]):
                    prev_t = added["times"][added["index"] - 1] if added["index"] > 0 else "00:00"
                    next_t = added["times"][added["index"] + 1] if added["index"] + 1 < len(added["times"]) else "99:99"
                    me = added["times"][added["index"]]
                    ordered = prev_t <= me <= next_t
                check("추천 스팟 일정에 추가(시간표 순서 유지)",
                      added["exists"] and added["leg"] and added["steps"] == before_steps + 1 and ordered,
                      {"title": added["title"], "index": added["index"], "times": added["times"][:6]})
                check("일정 추가 시 지도 경로 갱신", added["lines"] > before_lines,
                      {"before": before_lines, "after": added["lines"]})
                mpage.evaluate("""() => {
                  const rows = window.TripApp ? window.TripApp.rows() : [];
                  for (let i = 0; i < rows.length; i++) {
                    if (rows[i].id && rows[i].id.indexOf('nb-') === 0) { window.TripApp.go(i, false); break; }
                  }
                }""")
                mpage.wait_for_timeout(600)
                mpage.screenshot(path=str(SHOTS / "nearby-added-mobile.png"))
                report["shots"].append(str(SHOTS / "nearby-added-mobile.png"))

                # ---------- 일정 알람 ----------
                mctx.grant_permissions(["notifications"], origin=base)
                mpage.click("[data-app-more]")
                mpage.wait_for_timeout(500)
                mpage.click("[data-live-alarm]")
                mpage.wait_for_timeout(800)
                alarm = mpage.evaluate(
                    "() => ({ open: !!document.querySelector('[data-sheet-layer=\"alarm\"][data-open=\"true\"]'),"
                    "  steps: document.querySelectorAll('.alarmstep').length,"
                    "  leads: document.querySelectorAll('.alarmstep [data-alarm-lead]').length,"
                    "  quick: document.querySelectorAll('[data-alarm-in]').length,"
                    "  perm: window.Notification ? Notification.permission : 'none' })"
                )
                check("알람 시트(다음 일정·10/15분·정시)",
                      alarm["open"] and alarm["steps"] >= 3 and alarm["leads"] >= 12 and alarm["quick"] == 4, alarm)
                mpage.screenshot(path=str(SHOTS / "alarm-sheet-mobile.png"))
                report["shots"].append(str(SHOTS / "alarm-sheet-mobile.png"))

                mpage.click(".alarmstep [data-alarm-lead='10']")
                mpage.wait_for_timeout(600)
                saved = mpage.evaluate("() => JSON.parse(localStorage.getItem('tripflow_alarms_v1') || '[]')")
                pressed = mpage.evaluate("() => document.querySelector('.alarmstep [data-alarm-lead=\"10\"]').getAttribute('aria-pressed')")
                check("출발 알람 예약(10분 전)", len(saved) == 1 and saved[0]["lead"] == 10 and pressed == "true",
                      {"saved": saved[0] if saved else None})
                mpage.screenshot(path=str(SHOTS / "alarm-set-mobile.png"))
                report["shots"].append(str(SHOTS / "alarm-set-mobile.png"))

                # 끄기 토글
                mpage.click(".alarmstep [data-alarm-lead='off']")
                mpage.wait_for_timeout(500)
                cleared = mpage.evaluate("() => JSON.parse(localStorage.getItem('tripflow_alarms_v1') || '[]').length")
                check("알람 끄기(끔)", cleared == 0, cleared)

                # 울림 — 예약 시각을 지나게 만들어 스케줄러가 배너·알림을 띄우는지
                mpage.click("[data-alarm-in='5']")
                mpage.wait_for_timeout(500)
                mpage.evaluate("() => { const a = window.TripAlarm.list().find(x => x.kind === 'timer');"
                              " if (a) { a.at = Date.now() - 1000; } window.TripAlarm._tick(); }")
                mpage.wait_for_timeout(900)
                fired = mpage.evaluate(
                    "() => ({ banner: !!document.querySelector('.alarmbanner:not([hidden])'),"
                    "  text: (document.querySelector('[data-alarm-banner-text]')||{}).textContent || '',"
                    "  fired: (window.TripAlarm.list().filter(a => a.fired) || []).length })"
                )
                check("알람 울림(배너 + 기록)", fired["banner"] and "5분" in fired["text"] and fired["fired"] >= 1, fired)
                mpage.screenshot(path=str(SHOTS / "alarm-fired-mobile.png"))
                report["shots"].append(str(SHOTS / "alarm-fired-mobile.png"))
                mpage.click("[data-alarm-banner-close]")
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(400)

                # ---------- 현장 기록 · 이슈 대응 ----------
                mpage.goto(f"{base}/guides/jeju-east.html", wait_until="load")
                mpage.wait_for_timeout(2800)
                mpage.evaluate("() => localStorage.removeItem('tripflow_field_v1')")
                mpage.reload(wait_until="load")
                mpage.wait_for_timeout(2600)
                rows = mpage.evaluate(
                    "() => ({ rows: document.querySelectorAll('[data-field-row]').length,"
                    "  steps: document.querySelectorAll('.step[data-step-id]').length,"
                    "  fieldBtn: !!document.querySelector('[data-live-field]:not([hidden])'),"
                    "  issueBtn: !!document.querySelector('[data-live-issue]:not([hidden])') })"
                )
                check("단계마다 현장 기록·이슈 버튼",
                      rows["rows"] == rows["steps"] and rows["fieldBtn"] and rows["issueBtn"], rows)

                # 체크인 + 실제 소요 + 메모
                mpage.evaluate("() => window.TripField.openRecord('day1-s2')")
                mpage.wait_for_timeout(600)
                mpage.click("[data-field-done]")
                mpage.wait_for_timeout(500)
                mpage.click("[data-field-actual='20']")
                mpage.wait_for_timeout(400)
                mpage.fill("[data-field-memo]", "버스가 일찍 와서 10분 단축")
                mpage.click("[data-field-memosave]")
                mpage.wait_for_timeout(500)
                saved = mpage.evaluate(
                    "() => ({ log: JSON.parse(localStorage.getItem('tripflow_field_v1') || '{}'),"
                    "  stamp: (document.querySelector('.step[data-step-id=\"day1-s2\"] .step__stamp')||{}).textContent || '',"
                    "  note: (document.querySelector('.step[data-step-id=\"day1-s2\"] .step__notelive')||{}).textContent || '',"
                    "  done: document.querySelector('.step[data-step-id=\"day1-s2\"]').classList.contains('is-done') })"
                )
                bucket_log = list(saved["log"].values())[0] if saved["log"] else {}
                entry = (bucket_log.get("entries") or {}).get("day1-s2", {})
                check("체크인·실제 소요·메모 기록",
                      bool(entry.get("checkedAt")) and entry.get("actualMin") == 20
                      and entry.get("note") == "버스가 일찍 와서 10분 단축"
                      and "체크인" in saved["stamp"] and "10분 단축" in saved["note"] and saved["done"],
                      {"entry": entry, "stamp": saved["stamp"]})
                mpage.screenshot(path=str(SHOTS / "field-record-mobile.png"))
                report["shots"].append(str(SHOTS / "field-record-mobile.png"))

                # 사진 · 영상 담기 (데모: 브라우저 저장 + 카드 미리보기)
                sample = Path("/workspace/.tmp") / "tripflow-sample.png"
                if not sample.exists():
                    from base64 import b64decode
                    sample.write_bytes(b64decode(
                        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
                mpage.set_input_files("[data-field-media]", str(sample))
                mpage.wait_for_timeout(1200)
                media = mpage.evaluate(
                    "() => ({ tiles: document.querySelectorAll('[data-media-grid] .mediaitem').length,"
                    "  thumb: !!document.querySelector('.step[data-step-id=\"day1-s2\"] .step__media img'),"
                    "  stored: (() => { const all = JSON.parse(localStorage.getItem('tripflow_field_v1') || '{}');"
                    "    const bucket = Object.values(all)[0] || {}; const e = (bucket.entries || {})['day1-s2'] || {};"
                    "    const m = (e.media || [])[0] || {}; return { n: (e.media || []).length, name: m.name || '', inline: !!(m.url || '').startsWith('data:image') }; })() })"
                )
                check("현장 기록 사진 담기(썸네일·카드 미리보기·저장)",
                      media["tiles"] == 1 and media["thumb"] and media["stored"]["n"] == 1
                      and media["stored"]["inline"], media)
                mpage.screenshot(path=str(SHOTS / "field-media-mobile.png"))
                report["shots"].append(str(SHOTS / "field-media-mobile.png"))

                # 내보내기(JSON)
                with mpage.expect_download() as dl_info:
                    mpage.click("[data-field-export]")
                download = dl_info.value
                export_path = Path("/workspace/.tmp") / download.suggested_filename
                export_path.parent.mkdir(parents=True, exist_ok=True)
                download.save_as(str(export_path))
                exported = json.loads(export_path.read_text(encoding="utf-8"))
                check("현장 기록 JSON 내보내기",
                      exported.get("kind") == "field-log" and exported["days"][0]["steps"][1]["actualMin"] == 20
                      and exported["days"][0]["steps"][1]["note"], {"file": export_path.name})
                # 여행북 미리보기 (표지 · 챕터 · 사진)
                mpage.click("[data-book-preview]")
                mpage.wait_for_timeout(900)
                bookview = mpage.evaluate(
                    "() => ({ open: !!document.querySelector('.bookview'),"
                    "  cover: (document.querySelector('.bookcover__title')||{}).textContent || '',"
                    "  chapters: document.querySelectorAll('.bookchapter').length,"
                    "  photos: document.querySelectorAll('.bookentry__media img').length,"
                    "  memos: document.querySelectorAll('.bookentry__memo').length,"
                    "  print: !!document.querySelector('[data-book-print]') })"
                )
                check("여행북 미리보기(표지·챕터·사진·기록)",
                      bookview["open"] and bookview["chapters"] == 3 and bookview["photos"] >= 1
                      and bookview["memos"] >= 1 and bookview["print"] and "제주" in bookview["cover"], bookview)
                mpage.screenshot(path=str(SHOTS / "book-preview-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "book-preview-mobile.png"))
                mpage.click("[data-book-close]")
                mpage.wait_for_timeout(600)
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(2200)

                # 이슈 → 우천 대안 → 교체
                mpage.evaluate("() => window.TripField.openIssue('day1-s3')")
                mpage.wait_for_timeout(600)
                issue_sheet = mpage.evaluate(
                    "() => ({ open: !!document.querySelector('[data-sheet-layer=\"issue\"][data-open=\"true\"]'),"
                    "  chips: Array.from(document.querySelectorAll('[data-issue]')).map(b => b.textContent) })"
                )
                check("이슈 시트 프리셋",
                      issue_sheet["open"] and len(issue_sheet["chips"]) == 4
                      and "날씨·우천" in issue_sheet["chips"] and "휴무·대기 김" in issue_sheet["chips"], issue_sheet)
                mpage.click("[data-issue='rain']")
                mpage.wait_for_timeout(700)
                alts = mpage.evaluate(
                    "() => Array.from(document.querySelectorAll('.altpick')).map(a => ({"
                    "  name: a.querySelector('.altpick__name').textContent,"
                    "  fit: a.querySelector('.altpick__fit').textContent,"
                    "  indoor: a.querySelector('.altpick__fit').textContent.indexOf('실내') >= 0 }))"
                )
                check("우천 이슈 → 실내 대안 추천", len(alts) >= 3 and alts[0]["indoor"], alts[:3])
                mpage.screenshot(path=str(SHOTS / "issue-alternatives-mobile.png"))
                report["shots"].append(str(SHOTS / "issue-alternatives-mobile.png"))

                before_swap = mpage.evaluate(
                    "() => { const c = window.TripLive.controller; const d = c.plan.days[0];"
                    "  return { title: d.steps[2].title, times: d.steps.map(s => s.time).slice(0, 5),"
                    "   lines: document.querySelectorAll('path.rm-line').length }; }"
                )
                mpage.click("[data-alt-swap]")
                mpage.wait_for_timeout(1400)
                after_swap = mpage.evaluate(
                    "() => { const c = window.TripLive.controller; const d = c.plan.days[0]; const s = d.steps[2];"
                    "  const node = document.querySelector('.step[data-step-id=\"day1-s3\"]');"
                    "  return { title: s.title, status: s.status, times: d.steps.map(x => x.time).slice(0, 5),"
                    "   chip: (node.querySelector('.fstatus:not([hidden])')||{}).textContent || '',"
                    "   legTo: node.querySelector('.leg__path b:last-child') ? node.querySelector('.leg__path b:last-child').textContent : '',"
                    "   lines: document.querySelectorAll('path.rm-line').length,"
                    "   changes: window.TripField.changes().length }; }"
                )
                check("대안으로 교체 → 상태·이후 시각 갱신",
                      after_swap["title"] != before_swap["title"] and after_swap["status"] == "replaced"
                      and after_swap["chip"] == "대체됨" and after_swap["legTo"] == after_swap["title"]
                      and after_swap["times"][3] != before_swap["times"][3] and after_swap["changes"] == 1,
                      {"before": before_swap["title"], "after": after_swap["title"],
                       "timesBefore": before_swap["times"], "timesAfter": after_swap["times"]})
                check("교체 후 지도 경로 갱신", after_swap["lines"] >= before_swap["lines"],
                      {"before": before_swap["lines"], "after": after_swap["lines"]})
                mpage.evaluate(
                    "() => { const s = document.querySelector('.step[data-step-id=\"day1-s3\"]');"
                    " if (s && window.TripApp) { const rows = window.TripApp.rows();"
                    "   for (let i = 0; i < rows.length; i++) { if (rows[i].node === s) { window.TripApp.go(i, false); break; } } } }"
                )
                mpage.wait_for_timeout(1900)
                mpage.screenshot(path=str(SHOTS / "issue-swapped-mobile.png"))
                report["shots"].append(str(SHOTS / "issue-swapped-mobile.png"))

                # 건너뛰기 → 이후 시각 당겨짐
                before_skip = mpage.evaluate(
                    "() => { const d = window.TripLive.controller.plan.days[0]; return d.steps.map(s => s.time).slice(0, 6); }"
                )
                mpage.evaluate("() => window.TripField.openIssue('day1-s4')")
                mpage.wait_for_timeout(600)
                mpage.click("[data-issue-skip]")
                mpage.wait_for_timeout(1200)
                after_skip = mpage.evaluate(
                    "() => { const c = window.TripLive.controller; const d = c.plan.days[0];"
                    "  return { status: d.steps[3].status, done: d.steps[3].done, times: d.steps.map(s => s.time).slice(0, 6),"
                    "   chip: (document.querySelector('.step[data-step-id=\"day1-s4\"] .fstatus:not([hidden])')||{}).textContent || '' }; }"
                )
                check("일정 건너뛰기 → 이후 시각 당김",
                      after_skip["status"] == "skipped" and after_skip["done"] and after_skip["chip"] == "건너뜀"
                      and after_skip["times"][4] != before_skip[4],
                      {"before": before_skip[:5], "after": after_skip["times"][:5]})

                # 변경 이력 · 되돌리기
                mpage.evaluate("() => window.TripField.openRecord('day1-s4')")
                mpage.wait_for_timeout(600)
                history = mpage.evaluate("() => document.querySelectorAll('.changeitem').length")
                check("변경 이력 표시", history >= 1, history)
                mpage.screenshot(path=str(SHOTS / "field-history-mobile.png"))
                report["shots"].append(str(SHOTS / "field-history-mobile.png"))
                mpage.click("[data-change-undo]")
                mpage.wait_for_timeout(900)
                undone = mpage.evaluate(
                    "() => { const d = window.TripLive.controller.plan.days[0];"
                    "  return { status: d.steps[3].status, done: d.steps[3].done, times: d.steps.map(s => s.time).slice(0, 6) }; }"
                )
                check("변경 되돌리기", undone["status"] != "skipped" and undone["times"][4] == before_skip[4],
                      {"status": undone["status"], "times": undone["times"][:5]})
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(400)

                # ---------- GPS 거부 → 기준점 대체 ----------
                fb_ctx = browser.new_context(viewport=MOBILE, device_scale_factor=2, is_mobile=True, has_touch=True)
                fb_page = fb_ctx.new_page()
                collect(fb_page, bucket, "gps-fallback")
                fb_page.goto(f"{base}/guides/busan.html", wait_until="load")
                fb_page.wait_for_timeout(3000)
                fallback = fb_page.evaluate(
                    "() => ({ cards: document.querySelectorAll('.nearcard').length,"
                    "  state: (document.querySelector('[data-near-state]')||{}).textContent || '',"
                    "  where: (document.querySelector('[data-near-where]')||{}).textContent || '',"
                    "  region: (document.querySelector('[data-near-region]')||{}).value || '' })"
                )
                check("GPS 거부 시 기준점 대체(부산 데이터)",
                      fallback["cards"] >= 4 and "기준" in fallback["state"] and fallback["region"] == "busan", fallback)
                fb_page.evaluate("() => { const b = document.querySelector(\"[data-near-basis]\"); if (b) b.click(); }")
                fb_page.wait_for_timeout(300)
                fb_page.evaluate("""() => {
                  const sel = document.querySelector('[data-near-region]');
                  if (sel && window.TripNearby) {
                    sel.value = 'tokyo';
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                  }
                }""")
                fb_page.wait_for_timeout(900)
                switched = fb_page.evaluate(
                    "() => ({ where: (document.querySelector('[data-near-where]')||{}).textContent || '',"
                    "  first: (document.querySelector('.nearcard__name')||{}).textContent || '' })"
                )
                check("기준 위치 전환(도쿄)", "도쿄" in switched["where"] and switched["first"] != "", switched)
                fb_page.screenshot(path=str(SHOTS / "nearby-fallback-mobile.png"))
                report["shots"].append(str(SHOTS / "nearby-fallback-mobile.png"))
                fb_ctx.close()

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

                # live.html(공유 이동 모드)에서도 주변 추천·일정 추가가 동작하는지
                live_near = mpage.evaluate(
                    "() => ({ section: !!document.querySelector('[data-nearby]'),"
                    "  cards: document.querySelectorAll('.nearcard').length,"
                    "  steps: document.querySelectorAll('.step[data-step-id]').length })"
                )
                check("이동 모드(live.html) 주변 추천 마운트", live_near["section"] and live_near["cards"] >= 4, live_near)
                mpage.click("[data-app-more]")
                mpage.wait_for_timeout(500)
                mpage.click("[data-live-nearby]")
                mpage.wait_for_timeout(1000)
                mpage.evaluate("() => { const b = document.querySelector('.sheet--nearby [data-near-add]'); if (b) b.click(); }")
                mpage.wait_for_timeout(1200)
                live_added = mpage.evaluate(
                    "() => ({ steps: document.querySelectorAll('.step[data-step-id]').length,"
                    "  added: !!document.querySelector('.step[data-step-id^=\"nb-\"]') })"
                )
                check("이동 모드에서 추천 스팟 일정 추가",
                      live_added["added"] and live_added["steps"] == live_near["steps"] + 1, live_added)

                # 모바일 커뮤니티 · 여행기
                mpage.goto(f"{base}/community.html", wait_until="load")
                mpage.wait_for_timeout(1800)
                m_cards = mpage.evaluate("() => document.querySelectorAll('.cm-card').length")
                m_tabs = mpage.evaluate("() => document.querySelectorAll('.tabbar a').length")
                check("모바일 커뮤니티 피드·탭바 5개", m_cards >= 3 and m_tabs == 5, {"cards": m_cards, "tabs": m_tabs})
                mpage.screenshot(path=str(SHOTS / "community-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "community-mobile.png"))

                mpage.goto(f"{base}/trip.html?id=demo-jeju-east", wait_until="load")
                mpage.wait_for_timeout(2600)
                m_trip = mpage.evaluate(
                    "() => ({ steps: document.querySelectorAll('.step[data-step-id]').length,"
                    "  pins: document.querySelectorAll('[data-map-canvas] .rm-pin').length,"
                    "  h: Math.round(document.querySelector('[data-map-canvas]').getBoundingClientRect().height) })"
                )
                check("모바일 여행기 지도·타임라인", m_trip["steps"] > 0 and m_trip["pins"] > 0 and 220 <= m_trip["h"] <= 260, m_trip)
                mpage.screenshot(path=str(SHOTS / "trip-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "trip-mobile.png"))

                m_before = mpage.evaluate("() => Array.from(document.querySelectorAll('.step[data-step-id]')).map(e => e.getAttribute('data-step-time'))")
                mpage.click(".livebar__tools")
                mpage.wait_for_timeout(500)
                mpage.click('[data-live-shift="30"]')
                mpage.wait_for_timeout(700)
                m_after = mpage.evaluate("() => Array.from(document.querySelectorAll('.step[data-step-id]')).map(e => e.getAttribute('data-step-time'))")
                m_delay = mpage.inner_text("[data-live-delay]") if mpage.query_selector("[data-live-delay]") else ""
                check("여행기 모바일 라이브 바(+30분)", m_before != m_after and "+30" in m_delay, {"delay": m_delay})
                mpage.keyboard.press("Escape")
                mpage.wait_for_timeout(400)
                mpage.click("[data-live-done]")
                mpage.wait_for_timeout(600)
                m_progress = mpage.inner_text("[data-live-progress]")
                check("여행기 모바일 완료 처리", m_progress.startswith("1/"), m_progress)

                # 모바일 홈 = 책장 (매거진 스크롤 아님) · ?view=web 은 기존 매거진
                mpage.goto(f"{base}/index.html", wait_until="load")
                mpage.wait_for_timeout(1200)
                home_m = mpage.evaluate(
                    """() => ({ shelf: getComputedStyle(document.querySelector('[data-shelf-shell]')).display,
                      main: getComputedStyle(document.querySelector('main')).display,
                      tabbar: getComputedStyle(document.querySelector('.tabbar')).display,
                      books: document.querySelectorAll('.trip').length,
                      app: document.documentElement.getAttribute('data-app') })"""
                )
                check("모바일 홈은 내 여행 한 화면(탭바·매거진 숨김)",
                      home_m["shelf"] == "flex" and home_m["main"] == "none"
                      and home_m["tabbar"] == "none" and home_m["books"] >= 3, home_m)
                mpage.screenshot(path=str(SHOTS / "home-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "home-mobile.png"))

                mpage.goto(f"{base}/index.html?view=web", wait_until="load")
                mpage.wait_for_timeout(1200)
                web_home = mpage.evaluate(
                    """() => ({ app: document.documentElement.getAttribute('data-app'),
                      shelf: getComputedStyle(document.querySelector('[data-shelf-shell]')).display,
                      main: getComputedStyle(document.querySelector('main')).display,
                      tabbar: getComputedStyle(document.querySelector('.tabbar')).display })"""
                )
                check("?view=web — 모바일에서도 기존 매거진 홈(비상용)",
                      web_home["app"] is None and web_home["shelf"] == "none"
                      and web_home["main"] != "none" and web_home["tabbar"] != "none", web_home)
                mpage.screenshot(path=str(SHOTS / "home-web-mobile.png"), full_page=False)
                report["shots"].append(str(SHOTS / "home-web-mobile.png"))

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
    for item in [b for b in bucket["bad"] if "tile.openstreetmap.org" not in b[2]][:8]:
        print("  HTTP", item[1], item[2])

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
