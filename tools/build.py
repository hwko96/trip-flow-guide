#!/usr/bin/env python3
"""
tools/build.py — 트립플로우 정적 사이트 생성기

표준 라이브러리만 사용합니다 (Python 3.8+).

    python3 tools/build.py
    SITE_URL=https://tripflow.example.com python3 tools/build.py

하는 일
  1. data/guides/*.json 을 읽어 가이드 HTML 페이지를 만든다 (guides/{slug}.html)
  2. 메인(index.html)과 가이드 목록(guides/index.html)의 카드 목록을 다시 그린다
  3. about / privacy / contact / 404 페이지를 templates/pages 에서 렌더링한다
  4. sitemap.xml · robots.txt 를 현재 가이드 목록으로 갱신한다

새 가이드를 추가하려면 data/guides/새-슬러그.json 을 만들고 이 스크립트를 한 번 실행하면 됩니다.
(스키마 설명은 README.md 참고)
"""

from __future__ import annotations

import json
import os
import re
import sys
from datetime import date
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent

# ---------------------------------------------------------------------------
# 사이트 설정 — 커스텀 도메인을 연결하면 SITE_URL 을 바꾸고 다시 빌드하세요.
# ---------------------------------------------------------------------------
SITE_URL = (os.environ.get("SITE_URL") or "https://hwko.kr").rstrip("/")
SITE_NAME = "트립플로우"
SITE_DESC = (
    "국내·해외 여행지의 일정과 이동 동선을 정리하고, 각 구간을 지도·대중교통 경로와 "
    "실시간 교통 정보로 연결하는 여행 가이드."
)
BUILD_DATE = date.today().isoformat()

# 모바일 앱 셸(<768px) 전환 스위치 — 첫 페인트 전에 켜서 기사 판면이 잠깐 비치지 않게 합니다.
# 주소에 ?view=web 이 있으면 앱 셸을 쓰지 않고 매거진 판면을 그대로 봅니다(모바일에서도).
APP_BOOT = (
    "<script>(function(){var m=window.matchMedia('(max-width:767px)');"
    "function s(){var on=m.matches&&!/[?&]view=web/.test(location.search);"
    "if(on){document.documentElement.setAttribute('data-app','on');}"
    "else{document.documentElement.removeAttribute('data-app');}}"
    "s();if(m.addEventListener){m.addEventListener('change',s);}"
    "else if(m.addListener){m.addListener(s);}})();</script>"
)

MODE_LABEL = {
    "bus": "버스", "subway": "지하철", "train": "철도", "ferry": "여객선",
    "flight": "항공", "walk": "도보", "car": "자동차", "tram": "열차", "bike": "자전거",
    "mixed": "환승",
}

# 이동 수단 아이콘 — 이모지 대신 1.5px 선 아이콘(에디토리얼 톤).
# js/ui.js · js/main.js 와 동일한 도형을 씁니다.
MODE_ICON = {
    "bus": '<rect x="4" y="3.5" width="16" height="13.5" rx="2.5"/><path d="M4 9.5h16"/>'
           '<path d="M7.5 17v2.5M16.5 17v2.5"/><path d="M7.8 13.2h.01M16.2 13.2h.01"/>',
    "subway": '<circle cx="12" cy="12" r="8.5"/><path d="M7.6 14.6V9.6l4.4 3.5 4.4-3.5v5"/>',
    "train": '<rect x="5.5" y="3" width="13" height="14" rx="3"/><path d="M5.5 10.5h13"/>'
             '<path d="M9 17l-2 4M15 17l2 4"/><path d="M9.4 13.9h.01M14.6 13.9h.01"/>',
    "ferry": '<path d="M3.5 14.5h17l-2.2 4.5H5.7L3.5 14.5Z"/><path d="M8 14.5V6.5h4.6l2.9 8"/>'
             '<path d="M12 6.5V3.5"/>',
    "walk": '<circle cx="13.2" cy="4.6" r="1.6"/><path d="M11.4 8.2 8.6 13l3.4 1.8 1.2 5.2"/>'
            '<path d="M11.4 8.2l4 2.1 1.2 3.4"/><path d="M10.5 20l-3 1"/>',
    "flight": '<path d="M10.4 3.6 12 9.4l8.4 3.1-1 1.7-7.2-1.6-2.5 5.6-1.6-1.1.9-5.6-4.6-2.1 1-1.7 5.2 1.1"/>',
    "car": '<path d="M4 16.5v-3l2-4.5h12l2 4.5v3"/><path d="M4 16.5h16"/>'
           '<circle cx="7.5" cy="17.8" r="1.5"/><circle cx="16.5" cy="17.8" r="1.5"/>',
    "bike": '<circle cx="6" cy="17" r="3.2"/><circle cx="18" cy="17" r="3.2"/><path d="M9 17l3-8h3M6 17l3-6h6l3 6"/>',
    "tram": '<rect x="5.5" y="5" width="13" height="11" rx="2.5"/><path d="M5.5 11h13"/>'
            '<path d="M12 5V2.5M9 16v3M15 16v3"/>',
    "mixed": '<path d="M4 8h13l-3.2-3.2M20 16H7l3.2 3.2"/>',
}

REQUIRED = [
    "slug", "title", "shortTitle", "region", "regionLabel", "area", "city",
    "themes", "duration", "budget", "summary", "cover", "days", "spots", "faq",
]


# ------------------------------ 유틸 ------------------------------
def esc(value) -> str:
    text = "" if value is None else str(value)
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
        .replace("'", "&#39;")
    )


def json_attr(obj) -> str:
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return (raw.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;").replace("'", "&#39;"))


TOKEN_RE = re.compile(r"\{\{([A-Z0-9_]+)\}\}")


def render(template: str, tokens: dict) -> str:
    def repl(match: re.Match) -> str:
        key = match.group(1)
        if key not in tokens:
            raise KeyError(f"템플릿 토큰 {{{{{key}}}}} 에 대한 값이 없습니다.")
        return tokens[key]

    return TOKEN_RE.sub(repl, template)


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def first_sentence(text: str, limit: int = 110) -> str:
    flat = re.sub(r"\s+", " ", text or "").strip()
    if len(flat) <= limit:
        return flat
    cut = flat[:limit]
    dot = max(cut.rfind(". "), cut.rfind("다."), cut.rfind("요."))
    return cut[: dot + 1] if dot > limit * 0.45 else cut.strip() + "…"


def absolute(path: str) -> str:
    return f"{SITE_URL}/{path.lstrip('./')}"


# --------------------------- 아이콘 · 표식 ---------------------------
def mode_icon(mode: str, extra: str = "") -> str:
    paths = MODE_ICON.get(mode or "", MODE_ICON["mixed"])
    cls = f"mi {extra}".strip()
    return (
        f'<svg class="{cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
        'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        f"{paths}</svg>"
    )


def mode_tone(mode: str) -> str:
    if mode in ("train", "subway", "tram"):
        return "rail"
    if mode == "ferry":
        return "ferry"
    if mode in ("walk", "bike"):
        return "walk"
    if mode == "flight":
        return "air"
    return "bus"


LINE_RULES = [
    (r"스카이라이너", "스카이라이너"),
    (r"해변열차", "해변열차"),
    (r"스카이트리\s*라인", "스카이트리"),
    (r"야마노테", "야마노테"),
    (r"긴자선", "긴자"),
    (r"도항선", "도항선"),
    (r"공항철도", "공항철도"),
    (r"모노레일", "모노레일"),
    (r"케이블카", "케이블카"),
    (r"\bKTX\b", "KTX"),
]


def line_badges(leg: dict) -> list:
    """이동 구간에서 노선 표식(101, KTX, 스카이라이너 …)을 뽑는다.

    데이터에 leg.badges 또는 leg.line 을 직접 넣으면 그것을 우선합니다.
    """
    explicit = leg.get("badges") or ([leg["line"]] if leg.get("line") else [])
    if explicit:
        return [str(value) for value in explicit][:2]
    mode = leg.get("mode")
    if mode in ("walk", "bike", "flight", "car"):
        return []
    route = str(leg.get("route") or "")
    out: list = []

    def add(value: str) -> None:
        if value and value not in out:
            out.append(value)

    for pattern, label in LINE_RULES:
        if re.search(pattern, route):
            add(label)
    for match in re.finditer(r"(\d+)\s*호선", route):
        add(match.group(1))
    for match in re.finditer(r"(\d+(?:-\d+)?)\s*번(?!\s*(?:승차장|출구|정류장|홈))", route):
        add(match.group(1))
    for match in re.finditer(r"마을버스\s*([0-9]+-[0-9]+)", route):
        add(match.group(1))
    if not out and route:
        add(route.split()[0][:8])
    return out[:2]


def badges_html(leg: dict) -> str:
    mode = leg.get("mode")
    tone = mode_tone(mode)
    if mode == "mixed":
        route = str(leg.get("route") or "")
        tone = "rail" if re.search(r"호선|메트로|JR|전철|지하철", route) else "bus"
    return "".join(
        f'<span class="lbadge lbadge--{"bus" if "-" in badge else tone}">{esc(badge)}</span>'
        for badge in line_badges(leg)
    )


# --------------------------- 내비게이션 ---------------------------
WEEKDAYS = ("월", "화", "수", "목", "금", "토", "일")


TAB_ICON = {
    "home": '<path d="M4 10.5 12 4l8 6.5V20h-5v-5.5H9V20H4z"/>',
    "community": '<circle cx="9" cy="8.5" r="2.6"/><path d="M4 19c0-2.9 2.2-5 5-5s5 2.1 5 5"/><path d="M15.4 7.2a2.6 2.6 0 0 1 0 5M16.4 14.5c2 .5 3.6 2.3 3.6 4.5"/>',
    "transit": '<rect x="5" y="3.5" width="14" height="13" rx="3"/><path d="M5 10h14M9 16.5 7 20M15 16.5l2 3.5"/>',
    "quick": '<path d="M12 3.5 6 12h4.5L10 20.5 18 11h-4.5z"/>',
    "guides": '<path d="M4.5 5.5h6.5a2 2 0 0 1 2 2V20a2 2 0 0 0-2-2H4.5z"/><path d="M19.5 5.5H13a2 2 0 0 0-2 2V20a2 2 0 0 1 2-2h6.5z"/>',
    "plan": '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14.5 5.5 18.5 9.5"/>',
}


def tabbar(active: str, root: str) -> str:
    items = [
        ("home", "홈", "index.html#top"),
        ("community", "커뮤니티", "community.html"),
        ("transit", "실시간 교통", "index.html#transit"),
        ("quick", "코스 추천", "index.html#quick"),
        ("plan", "플랜 작성", "planner.html"),
    ]
    out = []
    for key, label, href in items:
        cur = ' aria-current="page"' if key == active else ""
        out.append(
            f'<a href="{root}{href}"{cur}>'
            f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" '
            f'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{TAB_ICON[key]}</svg>'
            f"<span>{label}</span></a>"
        )
    return "\n    ".join(out)


def dateline() -> str:
    return (
        f"{BUILD_DATE[:4]}년 {int(BUILD_DATE[5:7])}월 {int(BUILD_DATE[8:10])}일 "
        f"{WEEKDAYS[date.fromisoformat(BUILD_DATE).weekday()]}요일"
    )


# --------------------------- 지도 링크 ---------------------------
def map_links(leg: dict) -> dict:
    """js/transit-adapter.js 의 buildLinks 와 동일한 규칙."""
    src, dst = leg["from"], leg["to"]
    s_name, e_name = quote(src["name"]), quote(dst["name"])
    naver = (
        f"https://map.naver.com/p/directions/{src['lng']},{src['lat']},{s_name}"
        f"/-/{dst['lng']},{dst['lat']},{e_name}/-/transit"
    )
    kakao = (
        f"https://map.kakao.com/link/from/{s_name},{src['lat']},{src['lng']}"
        f"/to/{e_name},{dst['lat']},{dst['lng']}"
    )
    travelmode = "walking" if leg.get("mode") == "walk" else "transit"
    google = (
        "https://www.google.com/maps/dir/?api=1"
        f"&origin={src['lat']},{src['lng']}"
        f"&destination={dst['lat']},{dst['lng']}"
        f"&travelmode={travelmode}&hl=ko"
    )
    return {"naver": naver, "kakao": kakao, "google": google}


def spot_links(spot: dict) -> dict:
    name = quote(spot["name"])
    return {
        "naver": f"https://map.naver.com/p/search/{name}",
        "kakao": f"https://map.kakao.com/link/search/{name}",
        "google": f"https://www.google.com/maps/search/?api=1&query={spot['lat']},{spot['lng']}",
    }


# --------------------------- 검증 ---------------------------
def validate_guide(guide: dict, filename: str) -> None:
    missing = [k for k in REQUIRED if guide.get(k) in (None, "", [])]
    if missing:
        raise ValueError(f"{filename}: 필수 항목이 없습니다 → {', '.join(missing)}")
    for day in guide["days"]:
        if not day.get("id") or not day.get("steps"):
            raise ValueError(f"{filename}: {day.get('label', '?')} 에 id/steps 가 없습니다")
        for step in day["steps"]:
            time_value = str(step.get("time") or "")
            if not time_value or not step.get("title"):
                raise ValueError(f"{filename}: {day['id']} 단계에 time/title 이 없습니다")
            leg = step.get("leg")
            if leg:
                for key in ("from", "to"):
                    point = leg.get(key) or {}
                    if not point.get("name") or point.get("lat") is None or point.get("lng") is None:
                        raise ValueError(
                            f"{filename}: \"{step['title']}\" 구간의 {key} 좌표가 없습니다"
                        )


# --------------------------- 렌더 조각 ---------------------------
def nav(current: str, root: str) -> str:
    def item(key: str, href: str, label: str) -> str:
        cur = ' aria-current="page"' if key and key == current else ""
        return f'<a href="{root}{href}"{cur}>{label}</a>'

    return "\n      ".join([
        item("guides", "guides/index.html", "가이드"),
        item("community", "community.html", "커뮤니티"),
        item("planner", "planner.html", "플랜 작성"),
        item("", "index.html#transit", "실시간 교통"),
        item("", "index.html#quick", "코스 추천"),
        item("about", "about.html", "소개"),
        item("contact", "contact.html", "문의"),
    ])


def guide_card(guide: dict, prefix: str, in_guides_dir: bool = False,
               index: int = 0, lead: bool = False) -> str:
    themes = "|".join(guide["themes"])
    href = f"{guide['slug']}.html" if in_guides_dir else f"guides/{guide['slug']}.html"
    img_prefix = "../" if in_guides_dir else ""
    haystack = " ".join([
        guide["title"], guide["shortTitle"], guide["area"], guide["city"], guide["regionLabel"],
        " ".join(guide["themes"]), guide["summary"], guide.get("fit", ""),
    ]).lower()
    cls = "guide-card guide-card--lead" if lead else "guide-card"
    return f"""<a class="{cls}" href="{href}" data-guide-card
         data-region="{esc(guide['region'])}" data-themes="{esc(themes)}" data-search="{esc(haystack)}">
        <figure class="guide-card__media">
          <img src="{img_prefix}{guide['cover']}" alt="{esc(guide.get('coverAlt') or guide['title'])}" width="1200" height="675" loading="lazy" decoding="async">
        </figure>
        <div class="guide-card__body">
          <p class="guide-card__kicker"><span class="guide-card__num">{index:02d}</span>{esc(guide['regionLabel'])}<span class="sep">·</span>{esc(guide['area'])}</p>
          <h3 class="guide-card__title">{esc(guide['title'])}</h3>
          <p class="guide-card__sum">{esc(first_sentence(guide['summary'], 96))}</p>
          <p class="guide-card__meta"><span>{esc(guide['duration'])}</span><span>{esc(guide['budget'])}</span><span>{esc(' · '.join(guide['themes'][:2]))}</span></p>
        </div>
      </a>"""


def theme_chips(guides: list) -> str:
    counts: dict = {}
    for guide in guides:
        for theme in guide["themes"]:
            counts[theme] = counts.get(theme, 0) + 1
    ordered = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
    return "\n        ".join(
        f'<button class="chip-filter" type="button" data-theme-filter="{esc(theme)}" aria-pressed="false">{esc(theme)}</button>'
        for theme, _ in ordered
    )


def first_leg(guide: dict):
    """가이드의 첫 이동 구간 — 홈 모바일 캐러셀·티커의 실시간 상태 카드에 씁니다."""
    for day in guide["days"]:
        for step in day["steps"]:
            if step.get("leg"):
                return step["leg"], f"{day['label']} {step['time']}"
    return None, ""


def expected_label(leg: dict) -> str:
    if leg.get("expectedMin") is not None:
        return f"예상 {leg['expectedMin']}분"
    return "예상치 없음"


def now_rail(guides: list) -> str:
    """홈 모바일 — 옆으로 넘기는 가이드 카드 (다음 카드가 살짝 보입니다)."""
    cards = []
    for i, guide in enumerate(guides, start=1):
        leg, when = first_leg(guide)
        leg_html = ""
        if leg:
            leg_html = f"""<div class="rail-card__leg" data-leg="{json_attr(leg)}">
              <span class="rail-card__path">{esc(leg['from']['name'])} <span aria-hidden="true">→</span> {esc(leg['to']['name'])}</span>
              <span class="leg__status" data-leg-status data-state="estimated"><span class="dot" aria-hidden="true"></span><span data-leg-status-text>{esc(expected_label(leg))}</span></span>
            </div>"""
        cards.append(f"""<a class="rail-card" href="guides/{guide['slug']}.html" data-guide-slide>
          <figure class="rail-card__media">
            <img src="{esc(guide['cover'])}" alt="{esc(guide.get('coverAlt') or guide['title'])}" width="1200" height="675" loading="lazy" decoding="async">
          </figure>
          <div class="rail-card__body">
            <p class="rail-card__kicker"><span>{i:02d}</span>{esc(guide['regionLabel'])} · {esc(guide['area'])}</p>
            <h3 class="rail-card__title">{esc(guide['shortTitle'])}</h3>
            {leg_html}
          </div>
        </a>""")
    return "\n          ".join(cards)


def live_ticker(guides: list) -> str:
    """홈 모바일 — 구간 상태를 한 줄로 훑는 티커."""
    items = []
    for guide in guides:
        leg, when = first_leg(guide)
        if not leg:
            continue
        items.append(f"""<a class="ticker__item" href="guides/{guide['slug']}.html" data-leg="{json_attr(leg)}">
            <span class="ticker__label">{esc(guide['shortTitle'])}<b>{esc(leg['from']['name'])} → {esc(leg['to']['name'])}</b></span>
            <span class="leg__status" data-leg-status data-state="estimated"><span class="dot" aria-hidden="true"></span><span data-leg-status-text>{esc(expected_label(leg))}</span></span>
          </a>""")
    return "\n          ".join(items)


def day_tabs(guide: dict) -> str:
    """가이드 모바일 — 일차 세그먼트 버튼."""
    labels = [("all", "전체")] + [(str(i), f"{i}일차") for i in range(1, len(guide["days"]) + 1)]
    return "\n            ".join(
        f'<button class="seg__btn" type="button" data-day-tab="{key}" aria-pressed="{"true" if key == "all" else "false"}">{label}</button>'
        for key, label in labels
    )


def leg_block(leg: dict, leg_id: str, when: str = "", tip: str = "", time: str = "") -> str:
    links = map_links(leg)
    mode = leg.get("mode")
    detail_bits = []
    if leg.get("route"):
        detail_bits.append(esc(leg["route"]))
    if leg.get("fare"):
        detail_bits.append(esc(leg["fare"]))
    detail = " · ".join(detail_bits)
    live_link = ""
    if leg.get("liveUrl"):
        live_link = (
            f'<a class="maplink maplink--live" href="{esc(leg["liveUrl"])}" target="_blank" rel="noopener">'
            f'{esc(leg.get("liveLabel") or "실시간 정보")}</a>'
        )
    expected = f"예상 {leg['expectedMin']}분" if leg.get("expectedMin") is not None else "예상치 없음"
    detail_html = f'<p class="leg__detail">{detail}</p>' if detail else ""
    depart = f'<span class="leg__depart" data-leg-depart>출발 {esc(time)}</span>' if time else ""
    return f"""<div class="leg" id="{leg_id}" data-leg-id="{leg_id}" data-leg="{json_attr(leg)}" data-leg-when="{esc(when)}" data-leg-tip="{esc(tip)}">
              <div class="leg__top">
                <span class="leg__lines">{badges_html(leg)}<span class="leg__mode" data-leg-mode>{mode_icon(mode)}{esc(MODE_LABEL.get(mode, '이동'))}</span></span>
                {depart}
                <span class="leg__status" data-leg-status data-state="estimated"><span class="dot" aria-hidden="true"></span><span data-leg-status-text>{expected}</span></span>
              </div>
              <p class="leg__path"><b>{esc(leg['from']['name'])}</b><span class="arrow" aria-hidden="true">→</span><b>{esc(leg['to']['name'])}</b></p>
              {detail_html}
              <div class="leg__actions">
                <a class="maplink" href="{links['naver']}" target="_blank" rel="noopener">네이버</a>
                <a class="maplink" href="{links['kakao']}" target="_blank" rel="noopener">카카오</a>
                <a class="maplink" href="{links['google']}" target="_blank" rel="noopener">구글</a>
                {live_link}
                <button class="refresh" type="button" data-leg-refresh>새로고침</button>
              </div>
              <p class="leg__source" data-leg-source>출처: 정적 예상치 · {esc(MODE_LABEL.get(mode, '이동'))} 기준</p>
            </div>"""


def day_block(day: dict, counter: dict, index: int, total: int = 1) -> str:
    steps_html = []
    for step_index, step in enumerate(day["steps"], start=1):
        step_id = f"{day['id']}-s{step_index}"
        leg_id = ""
        if step.get("leg"):
            counter["n"] += 1
            leg_id = step_id
        tips = ""
        if step.get("tips"):
            items = "".join(f"<li>{esc(t)}</li>" for t in step["tips"])
            tips = f'<ul class="step__tips">{items}</ul>'
        meta = f'<span class="step__meta">{esc(step["meta"])}</span>' if step.get("meta") else ""
        leg_html = (
            leg_block(step["leg"], leg_id, when=f"{day['label']} {step['time']}",
                      tip=(step.get("tips") or [""])[0], time=step["time"])
            if step.get("leg") else ""
        )
        step_type = step.get("type") or "이동"
        steps_html.append(f"""<li class="step" data-type="{esc(step_type)}" data-step-id="{esc(step_id)}" data-step-time="{esc(step['time'])}" data-day-index="{index}">
            <div class="step__time" data-step-time-text>{esc(step['time'])}</div>
            <div class="step__main">
              <div class="step__top">
                <span class="step__type" data-type="{esc(step_type)}">{esc(step_type)}</span>
                {meta}
              </div>
              <h3 class="step__title">{esc(step['title'])}</h3>
              <p class="step__body">{esc(step['body'])}</p>
              {tips}
              {leg_html}
            </div>
          </li>""")

    summary = f'<p class="day__summary">{esc(day["summary"])}</p>' if day.get("summary") else ""
    prev_attr = ' disabled aria-disabled="true"' if index <= 1 else ""
    next_attr = ' disabled aria-disabled="true"' if index >= total else ""
    pager = f"""<nav class="daypager" aria-label="일차 페이지 넘기기">
          <button class="daypager__btn" type="button" data-day-pager="prev"{prev_attr}>이전 날</button>
          <span class="daypager__pos">{index:02d} / {total:02d}</span>
          <button class="daypager__btn" type="button" data-day-pager="next"{next_attr}>다음 날</button>
        </nav>"""
    return f"""<section class="day" id="{esc(day['id'])}" data-day-index="{index}" data-day-label="{esc(day['label'])}" aria-labelledby="{esc(day['id'])}-h">
        <header class="day__head">
          <p class="day__label">CHAPTER {index:02d}<span>{esc(day['label'])}</span><span class="day__page">p.{index:02d} / {total:02d}</span></p>
          <h2 id="{esc(day['id'])}-h">{esc(day['title'])}</h2>
          {summary}
        </header>
        <ol class="steps">
          {chr(10).join(steps_html)}
        </ol>
        {pager}
      </section>"""


def transit_list(guide: dict) -> str:
    rows = []
    for day in guide["days"]:
        for step_index, step in enumerate(day["steps"], start=1):
            leg = step.get("leg")
            if not leg:
                continue
            step_id = f"{day['id']}-s{step_index}"
            links = map_links(leg)
            mode = leg.get("mode")
            detail = esc(leg.get("route") or "")
            if leg.get("fare"):
                detail += f" · {esc(leg['fare'])}"
            expected = f"예상 {leg['expectedMin']}분" if leg.get("expectedMin") is not None else "—"
            rows.append(f"""<li class="tt" data-leg="{json_attr(leg)}" data-leg-id="{step_id}" data-leg-when="{esc(day['label']) + ' ' + esc(step['time'])}" data-leg-tip="{esc((step.get('tips') or [''])[0])}">
                <span class="tt__when">{esc(day['label'])}<b data-tt-time>{esc(step['time'])}</b></span>
                <span class="tt__badges">{badges_html(leg)}<span class="tt__mode">{esc(MODE_LABEL.get(mode, '이동'))}</span></span>
                <span class="tt__path"><b>{esc(leg['from']['name'])}</b><i aria-hidden="true">→</i><b>{esc(leg['to']['name'])}</b><small>{detail}</small></span>
                <span class="tt__eta"><span class="leg__status" data-leg-status data-state="estimated"><span class="dot" aria-hidden="true"></span><span data-leg-status-text>{expected}</span></span></span>
                <span class="tt__map">
                  <a href="{links['naver']}" target="_blank" rel="noopener">네이버</a>
                  <a href="{links['kakao']}" target="_blank" rel="noopener">카카오</a>
                  <a href="{links['google']}" target="_blank" rel="noopener">구글</a>
                </span>
              </li>""")
    return "\n              ".join(rows)


def spot_cards(guide: dict) -> str:
    cards = []
    for spot in guide["spots"]:
        links = spot_links(spot)
        meta_bits = [esc(spot.get("area", ""))]
        if spot.get("hours"):
            meta_bits.append(esc(spot["hours"]))
        if spot.get("cost"):
            meta_bits.append(esc(spot["cost"]))
        tip = (
            f'<p class="spot-card__tip"><span>TIP</span>{esc(spot["tip"])}</p>'
            if spot.get("tip") else ""
        )
        cards.append(f"""<article class="spot-card" data-spot
                 data-styles="{esc('|'.join(spot.get('styles', [])))}"
                 data-times="{esc('|'.join(spot.get('times', [])))}">
            <h3>{esc(spot['name'])}</h3>
            <p>{esc(spot['why'])}</p>
            <p class="spot-card__meta">{' <span aria-hidden="true">·</span> '.join(f'<span>{b}</span>' for b in meta_bits if b)}</p>
            {tip}
            <p class="spot-card__links">
              <a href="{links['naver']}" target="_blank" rel="noopener">네이버 지도</a>
              <a href="{links['google']}" target="_blank" rel="noopener">구글 지도</a>
            </p>
          </article>""")
    return "\n          ".join(cards)


def alt_cards(guide: dict) -> str:
    cards = []
    for alt in guide.get("alternatives", []):
        extra = alt.get("extraMin") or 0
        bits = []
        if extra:
            bits.append(f"소요 시간 {extra:+d}분")
        if alt.get("costNote"):
            bits.append(esc(alt["costNote"]))
        extra_text = " · ".join(bits)
        cards.append(f"""<article class="alt-card">
            <h3>{esc(alt['title'])}</h3>
            <p>{esc(alt['summary'])}</p>
            <p class="alt-card__diff">{esc(alt.get('detail', ''))}</p>
            <p class="alt-card__diff">{extra_text}</p>
          </article>""")
    return "\n          ".join(cards)


def faq_html(guide: dict) -> str:
    return "\n          ".join(
        f"""<details>
            <summary>{esc(item['q'])}</summary>
            <p>{esc(item['a'])}</p>
          </details>"""
        for item in guide["faq"]
    )


def related_cards(guide: dict, guides: list) -> str:
    slugs = guide.get("related") or [g["slug"] for g in guides if g["slug"] != guide["slug"]]
    by_slug = {g["slug"]: g for g in guides}
    out = []
    for slug in slugs:
        other = by_slug.get(slug)
        if not other:
            continue
        out.append(f"""<a href="{other['slug']}.html">
            <img src="../{other['cover']}" alt="" width="64" height="44" loading="lazy">
            <span><strong>{esc(other['shortTitle'])}</strong><span>{esc(other['area'])} · {esc(other['duration'])}</span></span>
          </a>""")
    return "\n          ".join(out)


def json_ld(guide: dict) -> str:
    url = f"{SITE_URL}/guides/{guide['slug']}.html"
    article = {
        "@context": "https://schema.org",
        "@type": "Article",
        "headline": guide["title"],
        "description": guide["summary"],
        "image": f"{SITE_URL}/{guide['cover']}",
        "datePublished": guide["updated"],
        "dateModified": guide["updated"],
        "inLanguage": "ko",
        "author": {"@type": "Organization", "name": f"{SITE_NAME} 편집팀"},
        "publisher": {"@type": "Organization", "name": SITE_NAME, "url": SITE_URL},
        "mainEntityOfPage": {"@type": "WebPage", "@id": url},
        "about": {"@type": "Place", "name": f"{guide['city']} {guide['area']}"},
        "keywords": ", ".join([guide["area"], guide["city"], guide["duration"], *guide["themes"]]),
    }
    breadcrumb = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "홈", "item": f"{SITE_URL}/index.html"},
            {"@type": "ListItem", "position": 2, "name": "여행 가이드", "item": f"{SITE_URL}/guides/index.html"},
            {"@type": "ListItem", "position": 3, "name": guide["shortTitle"], "item": url},
        ],
    }
    faq = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": item["q"],
                "acceptedAnswer": {"@type": "Answer", "text": item["a"]},
            }
            for item in guide["faq"]
        ],
    }
    return "\n".join(
        '<script type="application/ld+json">' + json.dumps(obj, ensure_ascii=False) + "</script>"
        for obj in (article, breadcrumb, faq)
    )



# --------------------------- 지도 · 라이브 컴패니언 ---------------------------
def route_map(guide: dict) -> str:
    """가이드 상단 경로 지도 — trip-map.js 가 Leaflet 으로 그립니다."""
    legs = sum(1 for day in guide["days"] for step in day["steps"] if step.get("leg"))
    steps = sum(len(day["steps"]) for day in guide["days"])
    return f"""<figure class="routemap" data-routemap>
        <div class="routemap__bar">
          <p class="routemap__kicker">ROUTE MAP<span data-map-day-label>{esc(guide['duration'])} · {steps}개 지점 · {legs}개 구간</span></p>
          <div class="routemap__tools">
            <span class="routemap__legend">
              <span><i></i>철도</span>
              <span><i class="is-bus"></i>버스</span>
              <span><i class="is-ferry"></i>여객선</span>
              <span><i class="is-walk"></i>도보</span>
            </span>
            <button class="routemap__btn" type="button" data-map-expand aria-expanded="false">지도 크게</button>
          </div>
        </div>
        <div class="routemap__canvas" data-map-canvas role="application" aria-label="{esc(guide['title'])} 경로 지도"></div>
        <p class="routemap__note" data-map-note hidden>지도 타일을 불러오지 못했습니다. 경로와 지점은 그대로 표시됩니다.</p>
        <figcaption><b>지도 안내</b> 일차를 고르면 그날 동선으로 확대되고, 구간을 누르면 지도가 그 구간으로 이동합니다. 선은 지점 좌표를 이은 개략 동선입니다.</figcaption>
      </figure>"""


def live_bar() -> str:
    """모바일 엄지 독 — 큰 버튼 두 개(완료 · 도구). 나머지 도구는 시트 안으로."""
    return """<div class="livebar" data-livebar aria-label="실시간 이동 대응">
      <div class="livebar__dock">
        <button type="button" class="livebar__primary" data-live-done aria-label="현재 단계를 완료로 표시">
          <span class="livebar__check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5 9.5 17.5 19.5 6.5"/></svg></span>
          <span class="livebar__text">
            <b class="livebar__now" data-live-now>일정을 불러오는 중</b>
            <span class="livebar__meta"><span data-live-progress>0/0 완료</span><span class="livebar__delay" data-live-delay hidden>지연 +0분</span></span>
          </span>
        </button>
        <button type="button" class="livebar__tools" data-sheet-open="tools" aria-haspopup="dialog">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 12h4M12 12h8M4 17h10M18 17h2"/><circle cx="15" cy="7" r="1.9"/><circle cx="10" cy="12" r="1.9"/><circle cx="16" cy="17" r="1.9"/></svg>
          <span>도구</span>
        </button>
      </div>
    </div>"""


# --------------------------- 모바일 앱 셸 (100dvh 페이지 넘김) ---------------------------
#
# 가이드 상세·이동 모드(live.html)는 모바일에서 매거진 기사 대신
# ‘한 화면 = 한 장’ 여행북 앱 셸로 그립니다. 데스크톱(>=768px)은 기존 매거진 판면 그대로입니다.
#   · css/mobile-app.css — 앱 셸 전용 스타일 (웹 스타일과 섞이지 않게 따로 둡니다)
#   · js/mobile-app.js  — 기존 단계(.step) 카드를 한 장씩 페이지로 옮겨 붙이고 넘김·스와이프를 맡습니다
APP_ICON = {
    "map": '<path d="M9 4.6 3.8 6.9v12.5L9 17.1l6 2.3 5.2-2.3V4.6L15 6.9z"/><path d="M9 4.6v12.5M15 6.9v12.5"/>',
    "record": '<path d="M5 4.5h14v15H5z"/><path d="M8.5 9.5h7M8.5 13h7M8.5 16.5h4"/>',
    "issue": '<path d="M12 4.5 21 19H3z"/><path d="M12 10v4M12 16.6v.4"/>',
    "more": '<circle cx="6" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/>',
    "info": '<circle cx="12" cy="12" r="8.2"/><path d="M12 11.2v5.2M12 7.9v.4"/>',
    "prev": '<path d="M14.4 5.6 8 12l6.4 6.4"/>',
    "next": '<path d="M9.6 5.6 16 12l-6.4 6.4"/>',
    "book": '<path d="M4.5 5.5h6.5a2 2 0 0 1 2 2V20a2 2 0 0 0-2-2H4.5z"/><path d="M19.5 5.5H13a2 2 0 0 0-2 2V20a2 2 0 0 1 2-2h6.5z"/>',
    "near": '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/>',
    "alarm": '<circle cx="12" cy="12" r="7.4"/><path d="M12 8v4.3l3 1.8"/>',
    "pin": '<path d="M12 21s6.5-5.8 6.5-10.2A6.5 6.5 0 1 0 5.5 10.8C5.5 15.2 12 21 12 21z"/><circle cx="12" cy="10.4" r="2.2"/>',
}


def app_icon(name: str) -> str:
    return ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" '
            'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
            f'{APP_ICON[name]}</svg>')


def app_info_body(guide: dict) -> str:
    """앱 셸 ‘정보’ 시트 — 기사 머리말에서 걷어낸 여행 개요·준비물을 여기에 담습니다."""
    stats = {s["label"]: s["value"] for s in guide.get("stats", [])}
    rows = [
        ("기간", guide["duration"]),
        ("예산", guide["budget"]),
        ("최적 시즌", guide.get("season", "연중")),
        ("추천 대상", guide.get("fit", "—")),
        ("총 이동", stats.get("총 이동", "—")),
    ]
    spec = "".join(
        f'<div class="appinfo__row"><dt>{esc(k)}</dt><dd>{esc(v)}</dd></div>' for k, v in rows
    )
    highlights = "".join(f"<li>{esc(h)}</li>" for h in guide.get("highlights", []))
    checklist = "".join(f"<li>{esc(c)}</li>" for c in guide.get("checklist", []))
    return f"""<div class="appinfo">
        <p class="appinfo__kicker">TRIPFLOW GUIDE</p>
        <h3 class="appinfo__title">{esc(guide['title'])}</h3>
        <p class="appinfo__sub">{esc(guide.get('subtitle') or guide['summary'])}</p>
        <dl class="appinfo__spec">{spec}</dl>
        <p class="appinfo__lead">{esc(guide['summary'])}</p>
        <h4 class="appinfo__h">이 여행의 포인트</h4>
        <ul class="appinfo__list">{highlights}</ul>
        <h4 class="appinfo__h">출발 전 준비물</h4>
        <ul class="appinfo__list appinfo__list--check">{checklist}</ul>
        <p class="appinfo__note">이 가이드는 서비스 구조와 기능을 보여 주기 위한 샘플입니다. 실제 방문 전에는 운영사 공식 안내에서 운행 시각과 요금을 확인하세요.</p>
        <div class="appinfo__acts">
          <a class="appinfo__web" href="?view=web#overview">웹 판으로 전체 보기</a>
          <span class="appinfo__hint">추천 스팟·대안 코스·교통 시간표·FAQ 는 웹 판에 있습니다.</span>
        </div>
      </div>"""


def app_shell(title: str, info_body: str = "", root: str = "") -> str:
    """모바일 전용 앱 셸 — 상단 상태 줄 / 한 장 페이지 / 엄지 존(넘김·독).

    페이지 내용은 js/mobile-app.js 가 기존 단계 카드를 옮겨 채웁니다.
    (같은 DOM 을 쓰므로 현장 기록·지도·알람 같은 기능이 그대로 살아 있습니다)
    """
    dock = "".join(
        f'<button class="app__dockbtn" type="button" data-app-{key} aria-label="{label}">'
        f'{app_icon(icon)}<span>{label}</span></button>'
        for key, icon, label in (
            ("map", "map", "지도"),
            ("record", "record", "기록"),
            ("issue", "issue", "이슈"),
            ("more", "more", "더보기"),
        )
    )
    info_layer = ""
    if info_body:
        info_layer = f"""
<div class="sheet-layer" data-sheet-layer="info">
  <div class="sheet-layer__scrim" data-sheet-close></div>
  <section class="sheet sheet--info" role="dialog" aria-modal="true" aria-labelledby="info-sheet-h" tabindex="-1">
    <div class="sheet__grab" data-sheet-grab aria-hidden="true"><span></span></div>
    <header class="sheet__head">
      <p class="sheet__kicker">OVERVIEW<span>여행 정보</span></p>
      <h2 id="info-sheet-h">이 여행에 대하여</h2>
      <button class="sheet__close" type="button" data-sheet-close>닫기</button>
    </header>
    <div class="sheet__body">{info_body}</div>
  </section>
</div>"""
    return f"""<div class="app" data-app-shell>
  <header class="app__top">
    <div class="app__topline">
      <a class="app__back" href="{root}index.html" aria-label="내 여행으로">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.4 5.6 8 12l6.4 6.4"/></svg>
      </a>
      <p class="app__trip" data-app-title>{esc(title)}</p>
      <button class="app__info" type="button" data-app-info aria-haspopup="dialog" aria-label="여행 정보 열기">{app_icon('info')}<span>정보</span></button>
    </div>
    <div class="app__chapters" data-app-chapters role="tablist" aria-label="일차 선택"></div>
    <div class="app__progress" aria-hidden="true"><i data-app-progress></i></div>
  </header>

  <div class="app__stage" data-app-stage>
    <div class="app__viewport">
      <div class="app__track" data-app-track></div>
    </div>
  </div>
  <p class="app__loading" data-app-loading>일정을 불러오는 중…</p>

  <div class="app__turn" role="group" aria-label="페이지 넘기기">
    <button class="app__turnbtn" type="button" data-app-prev disabled aria-label="이전 페이지">{app_icon('prev')}<span>이전</span></button>
    <button class="app__done" type="button" data-app-done aria-pressed="false">
      <span class="app__donecheck" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5 9.5 17.5 19.5 6.5"/></svg></span>
      <span class="app__donetext"><b data-app-donelabel>도착·완료</b><small data-live-progress>0/0 완료</small></span>
    </button>
    <button class="app__turnbtn" type="button" data-app-next aria-label="다음 페이지"><span>다음</span>{app_icon('next')}</button>
  </div>

  <nav class="app__dock" aria-label="현장 도구">{dock}</nav>
</div>

<div class="sheet-layer" data-sheet-layer="map">
  <div class="sheet-layer__scrim" data-sheet-close></div>
  <section class="sheet sheet--map" role="dialog" aria-modal="true" aria-labelledby="map-sheet-h" tabindex="-1">
    <div class="sheet__grab" data-sheet-grab aria-hidden="true"><span></span></div>
    <header class="sheet__head">
      <p class="sheet__kicker">ROUTE<span>오늘의 동선</span></p>
      <h2 id="map-sheet-h" data-app-map-title>경로 지도</h2>
      <button class="sheet__close" type="button" data-sheet-close>닫기</button>
    </header>
    <div class="app__maptabs" role="group" aria-label="지도 · 목록">
      <button class="app__maptab" type="button" data-app-maptab="map" aria-pressed="true">지도</button>
      <button class="app__maptab" type="button" data-app-maptab="list" aria-pressed="false">목록</button>
    </div>
    <div class="sheet__body app__mapbody" data-app-mapbody></div>
    <ul class="app__stoplist" data-app-stoplist hidden></ul>
  </section>
</div>
{info_layer}"""


SHELF_TONE = ("forest", "sea", "clay")


TRIP_COVER = (
    '<span class="trip__cover" aria-hidden="true">'
    '<svg viewBox="0 0 300 148" fill="none" aria-hidden="true" focusable="false">'
    '<path d="M16 112C56 112 60 44 104 44s44 66 88 66 46-58 88-58" stroke="#191F28" stroke-opacity=".16"'
    ' stroke-width="2" stroke-linecap="round"/>'
    '<circle cx="16" cy="112" r="11" fill="#fff" stroke="#191F28" stroke-opacity=".2"/>'
    '<circle cx="104" cy="44" r="11" fill="#fff" stroke="#191F28" stroke-opacity=".2"/>'
    '<circle cx="192" cy="110" r="11" fill="#fff" stroke="#191F28" stroke-opacity=".2"/>'
    '<circle cx="280" cy="52" r="11" fill="#fff" stroke="#191F28" stroke-opacity=".2"/>'
    '<g font-size="9.5" font-weight="700" fill="#191F28" fill-opacity=".55" text-anchor="middle" font-family="var(--sans)">'
    '<text x="16" y="115.4">1</text><text x="104" y="47.4">2</text>'
    '<text x="192" y="113.4">3</text><text x="280" y="55.4">4</text></g>'
    '</svg></span>'
)


def shelf_books(guides: list) -> str:
    """홈(<768px) ‘내 여행’ — 가로로 넘기는 여행 카드. 진행 수치는 js/shelf.js 가 채웁니다."""
    out = []
    for i, g in enumerate(guides):
        steps = sum(len(day.get("steps", [])) for day in g.get("days", []))
        days = len(g.get("days", []))
        tone = SHELF_TONE[i % len(SHELF_TONE)]
        label = g.get("shortTitle") or g["title"]
        area = " · ".join(x for x in (g.get("regionLabel", ""), g.get("area", "")) if x)
        out.append(f"""<a class="trip" href="guides/{esc(g['slug'])}.html" data-book-slug="{esc(g['slug'])}"
        data-book-steps="{steps}" data-book-days="{days}" data-book-tone="{tone}">
        {TRIP_COVER}
        <span class="trip__body">
          <span class="trip__area">{esc(area)}</span>
          <span class="trip__title">{esc(label)}</span>
          <span class="trip__stops">1일차 ~ {days}일차 · {steps}개 스팟</span>
          <span class="trip__prog"><i data-book-bar></i></span>
          <span class="trip__foot">
            <span class="trip__progtext"><b data-book-done>0</b> / {steps} 완료</span>
            <span class="trip__cta" data-book-cta>시작하기 →</span>
          </span>
        </span>
      </a>""")
    return "\n      ".join(out)


def shelf_data(guides: list) -> str:
    rows = []
    for g in guides:
        steps = sum(len(day.get("steps", [])) for day in g.get("days", []))
        rows.append({
            "slug": g["slug"],
            "title": g.get("shortTitle") or g["title"],
            "area": g.get("area", ""),
            "regionLabel": g.get("regionLabel", ""),
            "days": len(g.get("days", [])),
            "steps": steps,
        })
    raw = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    return f'<script id="shelf-data" type="application/json">{raw.replace("</", "<\\/")}</script>'


def shelf_shell(guides: list) -> str:
    """모바일(<768px) 홈 — 책장. js/shelf.js 가 저장한 플랜을 더하고 진행을 채웁니다."""
    return f"""<div class="shelf" data-shelf-shell>
  <header class="shelf__head">
    <div class="shelf__headline">
      <p class="shelf__kicker">TRIPFLOW</p>
      <a class="shelf__web" href="?view=web#top">웹 판으로 보기</a>
    </div>
    <h1 class="shelf__title">내 여행</h1>
    <p class="shelf__hint">가이드를 골라 일정을 펼쳐 보세요</p>
  </header>

  <div class="shelf__body">
    <div class="shelf__labelrow">
      <p class="shelf__label">내 일정 <span data-shelf-count>{len(guides)}개</span></p>
      <p class="shelf__label"><span>옆으로 넘겨 보세요</span></p>
    </div>
    <div class="shelf__rail" data-shelf-rail aria-label="내 여행 일정">
      {shelf_books(guides)}
    </div>
    <p class="shelf__tip"><b>여행 중</b> 일정을 열고 <b>✓ 도착·완료</b>로 한 곳씩 넘기면 진행이 이 기기에 남습니다.</p>
    <p class="shelf__empty" data-shelf-empty hidden></p>
  </div>

  <div class="shelf__foot">
    <a class="shelf__new" href="planner.html">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
      새 여행 일정 만들기
    </a>
    <p class="shelf__foot-hint">진행 상황은 이 기기에 저장됩니다</p>
  </div>
</div>
{shelf_data(guides)}"""


# 현장 도구 시트 — 라이브 바 오른쪽 ‘도구’ 버튼으로 엽니다 (guide · live · trip · planner 공통)
TOOLS_SHEET = """
<div class="sheet-layer" data-sheet-layer="tools">
  <div class="sheet-layer__scrim" data-sheet-close></div>
  <section class="sheet sheet--tools" role="dialog" aria-modal="true" aria-labelledby="tools-sheet-h" tabindex="-1">
    <div class="sheet__grab" data-sheet-grab aria-hidden="true"><span></span></div>
    <header class="sheet__head">
      <p class="sheet__kicker">FIELD TOOLS<span>현장 도구</span></p>
      <h2 id="tools-sheet-h">지금 필요한 것</h2>
      <button class="sheet__close" type="button" data-sheet-close>닫기</button>
    </header>
    <div class="sheet__body">
      <div class="toolgrid">
        <button class="toolcard" type="button" data-live-nearby>
          <span class="toolcard__ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/></svg></span>
          <span class="toolcard__text"><b>주변 추천</b><small>지금 위치 기준 맛집·카페</small></span>
        </button>
        <button class="toolcard" type="button" data-live-alarm>
          <span class="toolcard__ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7.5"/><path d="M12 8v4.4l3 1.8"/></svg></span>
          <span class="toolcard__text"><b>일정 알람</b><small>출발 10·15분 전 알림</small></span>
        </button>
        <button class="toolcard" type="button" data-live-field>
          <span class="toolcard__ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4.5h14v15H5z"/><path d="M8.5 9.5h7M8.5 13h7M8.5 16.5h4"/></svg></span>
          <span class="toolcard__text"><b>현장 기록</b><small>체크인·실제 소요·메모</small></span>
        </button>
        <button class="toolcard" type="button" data-live-issue>
          <span class="toolcard__ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.5 21 19H3z"/><path d="M12 10v4M12 16.6v.4"/></svg></span>
          <span class="toolcard__text"><b>이슈 대응</b><small>우천·대기·휴무 → 대안</small></span>
        </button>
      </div>

      <p class="sheet__label">일정이 밀렸을 때</p>
      <div class="toolchips">
        <button class="toolchip" type="button" data-live-shift="15">+15분</button>
        <button class="toolchip" type="button" data-live-shift="30">+30분</button>
        <button class="toolchip" type="button" data-live-shift="60">+1시간</button>
        <button class="toolchip" type="button" data-live-shift="0">원래대로</button>
      </div>

      <p class="sheet__label">경로</p>
      <div class="toolrows">
        <button class="toolrow" type="button" data-live-planb>
          <span class="toolrow__text"><b>플랜B</b><small>지금 구간을 다른 경로로 바꾸기</small></span>
          <span class="toolrow__go" aria-hidden="true">›</span>
        </button>
        <button class="toolrow" type="button" data-live-locate>
          <span class="toolrow__text"><b>내 위치 표시</b><small>지도에 지금 자리를 찍고 가까운 지점 찾기</small></span>
          <span class="toolrow__go" aria-hidden="true">›</span>
        </button>
        <button class="toolrow" type="button" data-app-book>
          <span class="toolrow__text"><b>인쇄용 일정표</b><small>기록·사진을 한 장씩 엮어 인쇄·PDF로</small></span>
          <span class="toolrow__go" aria-hidden="true">›</span>
        </button>
      </div>
    </div>
    <div class="sheet__foot">
      <button class="btn btn--line" type="button" data-sheet-close>닫기</button>
    </div>
  </section>
</div>
"""


def guide_json(guide: dict) -> str:
    raw = json.dumps(guide, ensure_ascii=False, separators=(",", ":"))
    return f'<script id="guide-data" type="application/json">{raw.replace("</", "<\\/")}</script>'


def guides_json(guides: list) -> str:
    raw = json.dumps(guides, ensure_ascii=False, separators=(",", ":"))
    return raw.replace("</", "<\\/")


PLACES_DEFAULT = {
    "v": 1,
    "updated": "",
    "slots": [
        {"key": "morning", "label": "아침", "from": "06:00", "to": "11:00", "clock": "08:00"},
        {"key": "lunch", "label": "점심", "from": "11:00", "to": "14:00", "clock": "12:30"},
        {"key": "afternoon", "label": "오후", "from": "14:00", "to": "18:00", "clock": "16:00"},
        {"key": "evening", "label": "저녁", "from": "18:00", "to": "21:00", "clock": "19:30"},
        {"key": "night", "label": "야간", "from": "21:00", "to": "06:00", "clock": "22:30"},
    ],
    "regions": [],
}


def places_data() -> str:
    """data/places.json → js/places-data.js (fetch 없이 바로 쓰도록 스크립트로 내보냅니다)"""
    path = ROOT / "data" / "places.json"
    if not path.exists():
        payload = dict(PLACES_DEFAULT)
    else:
        payload = json.loads(read(path))
        if not payload.get("slots"):
            payload["slots"] = PLACES_DEFAULT["slots"]
        payload.setdefault("updated", BUILD_DATE)
        if not payload.get("regions"):
            print("  ! data/places.json 에 regions 가 없어 주변 추천이 비어 있습니다", file=sys.stderr)
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return (
        "/*! places-data.js — data/places.json 에서 tools/build.py 가 만든 파일입니다. 직접 고치지 마세요. */\n"
        "window.TRIPFLOW_PLACES = " + raw.replace("</", "<\\/") + ";\n"
    )


def ad_slot(name: str, modifier: str) -> str:
    """광고 자리 — adsense.js 가 설정에 따라 실제 광고로 채웁니다."""
    return (
        f'<div class="ad-slot ad-slot--{modifier}" data-ad-slot="{name}" '
        f'role="complementary" aria-label="광고">\n'
        f'      <p class="ad-slot__label">ADVERTISEMENT</p>\n'
        f'      <div class="ad-slot__inner"></div>\n'
        f'    </div>'
    )


# 커뮤니티 Local Demo Mode 샘플 — 가이드를 여행기처럼 보여 줍니다.
COMMUNITY_META = {
    "jeju-east": {
        "author": "제주바람",
        "author_id": "seed-jeju",
        "title": "렌터카 없이 제주 동부 사흘 — 함덕·우도·비자림",
        "summary": "101번과 711-1번 버스만으로 동부 해안을 이었습니다. 우도 배 시간과 비자림 버스가 하루의 축이라 그 두 개를 먼저 잡고 나머지를 끼워 넣었어요.",
        "likes": 38, "views": 512, "created": "2026-12-12T09:20:00+09:00",
    },
    "busan": {
        "author": "부산갈매기",
        "author_id": "seed-busan",
        "title": "부산 1박 2일, 동쪽 하루 서쪽 하루로 나눠 걷기",
        "summary": "첫날은 해운대·청사포·광안리, 둘째 날은 감천마을·자갈치·남포동. 부산역을 기준으로 한 방향으로만 흐르게 짜서 이동 시간을 줄였습니다.",
        "likes": 24, "views": 366, "created": "2026-12-11T18:05:00+09:00",
    },
    "tokyo": {
        "author": "도쿄골목",
        "author_id": "seed-tokyo",
        "title": "도쿄 3박 4일 공항철도·지하철 환승만으로",
        "summary": "스카이라이너로 우에노에 짐을 풀고, 야마노테선과 지하철만 썼습니다. 시부야·신주쿠는 둘째 날, 쓰키지·오다이바는 셋째 날로 묶었어요.",
        "likes": 31, "views": 447, "created": "2026-12-09T11:40:00+09:00",
    },
}


def plan_from_guide(guide: dict) -> dict:
    """가이드 JSON → 플랜 모델 (js/live.js 의 buildPlanFromGuide 와 같은 모양)."""
    days = []
    for di, day in enumerate(guide.get("days", []), start=1):
        day_id = day.get("id") or f"day{di}"
        steps = []
        for si, step in enumerate(day.get("steps", []), start=1):
            steps.append({
                "id": f"{day_id}-s{si}",
                "time": step.get("time"),
                "type": step.get("type") or "이동",
                "title": step.get("title"),
                "body": step.get("body") or "",
                "tips": step.get("tips") or [],
                "meta": step.get("meta") or "",
                "place": step.get("place"),
                "leg": step.get("leg"),
                "done": False,
                "altIndex": None,
            })
        days.append({
            "id": day_id,
            "label": day.get("label") or f"{di}일차",
            "title": day.get("title") or "",
            "steps": steps,
        })
    return {
        "v": 1,
        "id": guide["slug"],
        "title": guide["title"],
        "shortTitle": guide.get("shortTitle") or guide["title"],
        "region": guide["region"],
        "regionLabel": guide["regionLabel"],
        "area": guide.get("area"),
        "city": guide.get("city"),
        "themes": guide.get("themes") or [],
        "days": days,
    }


def community_demo(guides: list) -> list:
    """Local Demo Mode 가 읽는 샘플 여행기 (data/community-demo.json)."""
    order = ["jeju-east", "busan", "tokyo"]
    by_slug = {g["slug"]: g for g in guides}
    posts = []
    for slug in order:
        guide = by_slug.get(slug)
        meta = COMMUNITY_META.get(slug)
        if not guide or not meta:
            continue
        plan = plan_from_guide(guide)
        plan["title"] = meta["title"]
        plan["shortTitle"] = meta["title"].split(" — ")[0][:24]
        posts.append({
            "id": f"demo-{slug}",
            "author_id": meta["author_id"],
            "author_name": meta["author"],
            "title": meta["title"],
            "summary": meta["summary"],
            "region": guide["region"],
            "region_label": guide["regionLabel"],
            "tags": (guide.get("themes") or [])[:4],
            "days_count": len(plan["days"]),
            "plan_json": plan,
            "likes_count": meta["likes"],
            "views_count": meta["views"],
            "is_public": True,
            "created_at": meta["created"],
            "updated_at": meta["created"],
        })
    return posts


# --------------------------- 메인 ---------------------------
def main() -> int:
    guide_dir = ROOT / "data" / "guides"
    files = sorted(guide_dir.glob("*.json"))
    if not files:
        raise SystemExit("data/guides/*.json 이 없습니다.")

    guides = []
    for file in files:
        try:
            data = json.loads(read(file))
        except json.JSONDecodeError as err:
            raise SystemExit(f"{file.name}: JSON 파싱 실패 → {err}") from err
        validate_guide(data, file.name)
        guides.append(data)

    guides.sort(key=lambda g: (-int((g.get("updated") or "0000-00-00").replace("-", "")), g["slug"]))

    page_tpl = read(ROOT / "templates" / "page.html")

    def page(name: str) -> str:
        return read(ROOT / "templates" / "pages" / f"{name}.html")

    # 라이브 바가 있는 페이지에는 현장 도구 시트(도구 버튼이 여는 시트)를 함께 넣습니다.
    TOOL_SHEET_PAGES = {"guide", "live", "trip", "planner"}

    def page_with_tools(name: str) -> str:
        body = page(name)
        if name in TOOL_SHEET_PAGES:
            body = body + TOOLS_SHEET
        return body

    written = []

    def write(rel: str, content: str) -> None:
        target = ROOT / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
        written.append(f"  ✓ {rel} ({(len(content.encode('utf-8')) / 1024):.1f}KB)")

    total = str(len(guides))
    chips = theme_chips(guides)
    today = dateline()

    # 1. 가이드 목록
    write("guides/index.html", render(page_tpl, {
        "ROOT": "../",
        "BODY_CLASS": "page-guides",
        "TITLE": f"여행 가이드 전체 목록 | {SITE_NAME}",
        "DESCRIPTION": f"국내·해외 여행 가이드 {total}편. 이동 동선과 대중교통 정보, 지도 경로를 한 번에 확인하세요.",
        "OG_TITLE": "여행 가이드 전체 목록",
        "OG_TYPE": "website",
        "CANONICAL": absolute("guides/"),
        "ROBOTS": "index,follow",
        "EXTRA_HEAD": "",
        "READING_BAR": "",
        "DATELINE": today,
        "TABBAR": tabbar("guides", "../"),
        "NAV": nav("guides", "../"),
        "APP_SHELL": "",
        "CONTENT": render(page("guides"), {
            "TOTAL_COUNT": total,
            "GUIDE_CARDS": "\n      ".join(
                guide_card(g, "", in_guides_dir=True, index=i)
                for i, g in enumerate(guides, start=1)
            ),
        }),
        "EXTRA_SCRIPTS": "",
    }))

    # 2. 메인
    website_ld = json.dumps({
        "@context": "https://schema.org",
        "@type": "WebSite",
        "name": SITE_NAME,
        "url": f"{SITE_URL}/",
        "description": SITE_DESC,
        "inLanguage": "ko",
    }, ensure_ascii=False)
    write("index.html", render(page_tpl, {
        "ROOT": "",
        "BODY_CLASS": "page-home",
        "TITLE": f"{SITE_NAME} — 여행 일정·실시간 교통 연동 가이드",
        "DESCRIPTION": SITE_DESC,
        "OG_TITLE": f"{SITE_NAME} — 여행 일정·실시간 교통 연동 가이드",
        "OG_TYPE": "website",
        "CANONICAL": f"{SITE_URL}/",
        "ROBOTS": "index,follow",
        "EXTRA_HEAD": f'<script type="application/ld+json">{website_ld}</script>' + APP_BOOT,
        "READING_BAR": "",
        "DATELINE": today,
        "TABBAR": tabbar("home", ""),
        "NAV": nav("index", ""),
        "APP_SHELL": shelf_shell(guides),
        "CONTENT": render(page("index"), {
            "TOTAL_COUNT": total,
            "THEME_CHIPS": chips,
            "LIVE_TICKER": live_ticker(guides),
            "NOW_RAIL": now_rail(guides),
            "GUIDE_CARDS": "\n        ".join(
                guide_card(g, "", index=i)
                for i, g in enumerate(guides, start=1)
            ),
        }),
        "EXTRA_SCRIPTS": (
            '<script src="js/transit-config.js" defer></script>\n'
            '<script src="js/transit-adapter.js" defer></script>\n'
            '<script src="js/main.js" defer></script>\n'
            '<script src="js/shelf.js" defer></script>'
        ),
    }))

    # 3. 가이드 상세
    for guide in guides:
        counter = {"n": 0}
        blocks = [day_block(day, counter, index=i, total=len(guide["days"])) for i, day in enumerate(guide["days"], start=1)]
        if len(blocks) > 1:
            blocks.insert(1, ad_slot("articleMid", "inarticle"))
        day_blocks = "\n      ".join(blocks)
        toc_days = "\n          ".join(
            f'<li><a href="#{esc(day["id"])}">{esc(day["label"])} · {esc(day["title"])}</a></li>'
            for day in guide["days"]
        )
        stats = {s["label"]: s["value"] for s in guide.get("stats", [])}
        facts = "".join(
            f'<div><dt>{esc(k)}</dt><dd>{esc(v)}</dd></div>'
            for k, v in [
                ("기간", guide["duration"]),
                ("예산", guide["budget"]),
                ("최적 시즌", guide.get("season", "연중")),
                ("추천 대상", guide.get("fit", "—")),
                ("총 이동", stats.get("총 이동", "—")),
                ("업데이트", guide["updated"]),
            ]
        )
        meta_chips = "\n      ".join([
            f'<span class="tag">{esc(guide["regionLabel"])} · {esc(guide["area"])}</span>',
            f'<span class="tag">{esc(guide["duration"])}</span>',
            *[f'<span class="tag">{esc(t)}</span>' for t in guide["themes"]],
            f'<span class="tag">{esc(guide["budget"])}</span>',
        ])

        content = render(page_with_tools("guide"), {
            "SHORT_TITLE": esc(guide["shortTitle"]),
            "TITLE": esc(guide["title"]),
            "SUBTITLE": esc(guide.get("subtitle") or guide["summary"]),
            "REGION_LABEL": esc(guide["regionLabel"]),
            "AREA": esc(guide["area"]),
            "COVER": esc(guide["cover"]),
            "COVER_ALT": esc(guide.get("coverAlt") or guide["title"]),
            "META_CHIPS": meta_chips,
            "FACTS": facts,
            "SUMMARY": esc(guide["summary"]),
            "INTRO": "\n        ".join(f"<p>{esc(p)}</p>" for p in guide.get("intro", [])),
            "HIGHLIGHTS": "\n          ".join(
                f'<li class="tag">{esc(h)}</li>' for h in guide.get("highlights", [])
            ),
            "DAY_BLOCKS": day_blocks,
            "AD_BOTTOM": ad_slot("articleBottom", "footer"),
            "TRANSIT_ROWS": transit_list(guide),
            "SPOT_COUNT": str(len(guide["spots"])),
            "SPOT_CARDS": spot_cards(guide),
            "ALT_CARDS": alt_cards(guide),
            "CHECKLIST": "\n          ".join(f"<li>{esc(c)}</li>" for c in guide.get("checklist", [])),
            "FAQ_HTML": faq_html(guide),
            "NOTES": "\n          ".join(f"<li>{esc(n)}</li>" for n in guide.get("notes", [])),
            "UPDATED": esc(guide["updated"]),
            "RELATED": related_cards(guide, guides),
            "TOC_DAYS": toc_days,
            "DAY_TABS": day_tabs(guide),
            "ROUTE_MAP": route_map(guide),
            "LIVE_BAR": live_bar() + "\n" + guide_json(guide),
        })

        write(f"guides/{guide['slug']}.html", render(page_tpl, {
            "ROOT": "../",
            "BODY_CLASS": "page-guide",
            "TITLE": f"{guide['title']} | {SITE_NAME}",
            "DESCRIPTION": first_sentence(guide.get("subtitle") or guide["summary"], 150),
            "OG_TITLE": guide["title"],
            "OG_TYPE": "article",
            "CANONICAL": absolute(f"guides/{guide['slug']}.html"),
            "ROBOTS": "index,follow",
            "EXTRA_HEAD": json_ld(guide) + APP_BOOT,
            "READING_BAR": '<div class="reading-bar" data-reading-bar aria-hidden="true"></div>',
            "DATELINE": today,
            "TABBAR": tabbar("guides", "../"),
            "NAV": nav("guides", "../"),
            "CONTENT": content,
            "APP_SHELL": app_shell(guide["shortTitle"], app_info_body(guide), "../"),
            "EXTRA_SCRIPTS": (
                '<script src="../vendor/leaflet/leaflet.js" defer></script>\n'
                '<script src="../js/trip-map.js" defer></script>\n'
                '<script src="../js/transit-config.js" defer></script>\n'
                '<script src="../js/transit-adapter.js" defer></script>\n'
                '<script src="../js/live.js" defer></script>\n'
                '<script src="../js/book.js" defer></script>\n'
                '<script src="../js/guide.js" defer></script>\n'
                '<script src="../js/places-data.js" defer></script>\n'
                '<script src="../js/nearby.js" defer></script>\n'
                '<script src="../js/alarms.js" defer></script>\n'
                '<script src="../js/field.js" defer></script>'
                '\n<script src="../js/mobile-app.js" defer></script>'
            ),
        }))

    # 3.5 플랜 스튜디오 · 공유 이동 모드
    write("js/places-data.js", places_data())
    write("planner.html", render(page_tpl, {
        "ROOT": "",
        "BODY_CLASS": "page-planner",
        "TITLE": f"플랜 작성 — 여행 일정 스튜디오 | {SITE_NAME}",
        "DESCRIPTION": (
            "지도에서 경로를 바로 확인하며 여행 일정을 만드는 플랜 스튜디오. "
            "단계와 이동 구간을 편집하고, 모바일 공유 링크나 가이드 JSON으로 내보냅니다."
        ),
        "OG_TITLE": "플랜 작성 — 여행 일정 스튜디오",
        "OG_TYPE": "website",
        "CANONICAL": absolute("planner.html"),
        "ROBOTS": "index,follow",
        "EXTRA_HEAD": "",
        "READING_BAR": "",
        "DATELINE": today,
        "TABBAR": tabbar("plan", ""),
        "NAV": nav("planner", ""),
        "APP_SHELL": "",
        "CONTENT": render(page_with_tools("planner"), {"GUIDES_JSON": guides_json(guides)}),
        "EXTRA_SCRIPTS": (
            '<script src="vendor/leaflet/leaflet.js" defer></script>\n'
            '<script src="js/trip-map.js" defer></script>\n'
            '<script src="js/live.js" defer></script>\n'
                '<script src="js/book.js" defer></script>\n'
            '<script src="js/community-db.js" defer></script>\n'
            '<script src="js/community-ui.js" defer></script>\n'
            '<script src="js/planner.js" defer></script>'
        ),
    }))

    write("live.html", render(page_tpl, {
        "ROOT": "",
        "BODY_CLASS": "page-live",
        "TITLE": f"이동 모드 — 공유된 플랜 | {SITE_NAME}",
        "DESCRIPTION": "플랜 스튜디오에서 만든 일정을 휴대폰에서 실시간으로 따라가는 이동 모드.",
        "OG_TITLE": "이동 모드 — 공유된 플랜",
        "OG_TYPE": "website",
        "CANONICAL": absolute("live.html"),
        "ROBOTS": "noindex,follow",
        "EXTRA_HEAD": APP_BOOT,
        "READING_BAR": "",
        "DATELINE": today,
        "TABBAR": tabbar("plan", ""),
        "NAV": nav("planner", ""),
        "CONTENT": render(page_with_tools("live"), {}),
        "APP_SHELL": app_shell("이동 모드"),
        "EXTRA_SCRIPTS": (
            '<script src="vendor/leaflet/leaflet.js" defer></script>\n'
            '<script src="js/trip-map.js" defer></script>\n'
            '<script src="js/live.js" defer></script>\n'
                '<script src="js/book.js" defer></script>\n'
            '<script src="js/live-page.js" defer></script>\n'
            '<script src="js/places-data.js" defer></script>\n'
            '<script src="js/nearby.js" defer></script>\n'
            '<script src="js/alarms.js" defer></script>\n'
            '<script src="js/field.js" defer></script>'
            '\n<script src="js/mobile-app.js" defer></script>'
        ),
    }))

    # 3.6 커뮤니티 피드 · 여행기 뷰어
    write("community.html", render(page_tpl, {
        "ROOT": "",
        "BODY_CLASS": "page-community",
        "TITLE": f"커뮤니티 여행기 | {SITE_NAME}",
        "DESCRIPTION": (
            "여행자들이 직접 만든 일정과 이동 동선을 나누는 커뮤니티. "
            "국내·해외 여행기를 지도와 타임라인으로 보고, 내 플랜으로 복사해 수정하세요."
        ),
        "OG_TITLE": "커뮤니티 여행기",
        "OG_TYPE": "website",
        "CANONICAL": absolute("community.html"),
        "ROBOTS": "index,follow",
        "EXTRA_HEAD": "",
        "READING_BAR": "",
        "DATELINE": today,
        "TABBAR": tabbar("community", ""),
        "NAV": nav("community", ""),
        "APP_SHELL": "",
        "CONTENT": render(page("community"), {}),
        "EXTRA_SCRIPTS": (
            '<script src="js/community-db.js" defer></script>\n'
            '<script src="js/community-ui.js" defer></script>\n'
            '<script src="js/community-page.js" defer></script>'
        ),
    }))

    write("trip.html", render(page_tpl, {
        "ROOT": "",
        "BODY_CLASS": "page-trip",
        "TITLE": f"커뮤니티 여행기 | {SITE_NAME}",
        "DESCRIPTION": "커뮤니티 여행기의 일정과 경로 지도, 일차별 타임라인을 확인하고 내 플랜으로 복사하세요.",
        "OG_TITLE": "커뮤니티 여행기",
        "OG_TYPE": "article",
        "CANONICAL": absolute("trip.html"),
        "ROBOTS": "noindex,follow",
        "EXTRA_HEAD": "",
        "READING_BAR": "",
        "DATELINE": today,
        "TABBAR": tabbar("community", ""),
        "NAV": nav("community", ""),
        "APP_SHELL": "",
        "CONTENT": render(page_with_tools("trip"), {}),
        "EXTRA_SCRIPTS": (
            '<script src="vendor/leaflet/leaflet.js" defer></script>\n'
            '<script src="js/trip-map.js" defer></script>\n'
            '<script src="js/live.js" defer></script>\n'
                '<script src="js/book.js" defer></script>\n'
            '<script src="js/community-db.js" defer></script>\n'
            '<script src="js/community-ui.js" defer></script>\n'
            '<script src="js/trip-page.js" defer></script>'
        ),
    }))

    # 3.7 커뮤니티 샘플 (Local Demo Mode)
    demo_posts = community_demo(guides)
    write("data/community-demo.json", json.dumps({
        "generated": BUILD_DATE,
        "travelogues": demo_posts,
    }, ensure_ascii=False, indent=2))

    # 4. 정적 페이지
    static_pages = [
        ("about.html", "about", f"서비스 소개 | {SITE_NAME}",
         f"{SITE_NAME}가 무엇을 하고, 여행 정보를 어떻게 만들고 관리하는지 소개합니다.", "index,follow", "about"),
        ("privacy.html", "privacy", f"개인정보처리방침 | {SITE_NAME}",
         f"{SITE_NAME}의 개인정보처리방침. 쿠키, Google AdSense 광고, 제3자 서비스 이용에 관한 안내.", "index,follow", ""),
        ("contact.html", "contact", f"문의하기 | {SITE_NAME}",
         f"{SITE_NAME} 운영자에게 정보 정정, 오류 제보, 제휴 문의를 보내는 방법.", "index,follow", ""),
        ("404.html", "404", f"페이지를 찾을 수 없습니다 | {SITE_NAME}",
         "요청한 페이지를 찾을 수 없습니다.", "noindex,follow", ""),
    ]
    for filename, tpl, title, desc, robots, nav_key in static_pages:
        write(filename, render(page_tpl, {
            "ROOT": "",
            "BODY_CLASS": "page-static",
            "TITLE": title,
            "DESCRIPTION": desc,
            "OG_TITLE": title,
            "OG_TYPE": "website",
            "CANONICAL": absolute(filename),
            "ROBOTS": robots,
            "EXTRA_HEAD": "",
            "READING_BAR": "",
            "DATELINE": today,
            "TABBAR": tabbar("", ""),
            "NAV": nav(nav_key, ""),
            "APP_SHELL": "",
            "CONTENT": render(page(tpl), {"SITE_BASE": SITE_URL}),
            "EXTRA_SCRIPTS": "",
        }))

    # 5. sitemap.xml
    urls = [
        (f"{SITE_URL}/", BUILD_DATE, "1.0", "weekly"),
        (f"{SITE_URL}/guides/", BUILD_DATE, "0.9", "weekly"),
        *[(f"{SITE_URL}/guides/{g['slug']}.html", g["updated"], "0.8", "monthly") for g in guides],
        (f"{SITE_URL}/planner.html", BUILD_DATE, "0.7", "monthly"),
        (f"{SITE_URL}/community.html", BUILD_DATE, "0.8", "daily"),
        (f"{SITE_URL}/about.html", "2026-12-14", "0.4", "yearly"),
        (f"{SITE_URL}/contact.html", "2026-12-14", "0.4", "yearly"),
        (f"{SITE_URL}/privacy.html", "2026-12-14", "0.3", "yearly"),
    ]
    sitemap = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(
            f"  <url>\n    <loc>{loc}</loc>\n    <lastmod>{lastmod}</lastmod>\n"
            f"    <changefreq>{freq}</changefreq>\n    <priority>{prio}</priority>\n  </url>"
            for loc, lastmod, prio, freq in urls
        )
        + "\n</urlset>\n"
    )
    write("sitemap.xml", sitemap)

    # 6. robots.txt
    write("robots.txt", f"User-agent: *\nAllow: /\n\nSitemap: {SITE_URL}/sitemap.xml\n")

    print(f"\n{SITE_NAME} 빌드 완료 — 가이드 {len(guides)}편\n")
    print("\n".join(written))
    print(f"\n기준 URL: {SITE_URL}")
    print("(커스텀 도메인을 연결했다면 SITE_URL=https://도메인 python3 tools/build.py 로 다시 빌드하세요)\n")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, KeyError) as err:
        print(f"\n빌드 실패: {err}", file=sys.stderr)
        sys.exit(1)
