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
SITE_URL = (os.environ.get("SITE_URL") or "https://hwko96.github.io/trip-flow-guide").rstrip("/")
SITE_NAME = "트립플로우"
SITE_DESC = (
    "국내·해외 여행지의 일정과 이동 동선을 정리하고, 각 구간을 지도·대중교통 경로와 "
    "실시간 교통 정보로 연결하는 여행 가이드."
)
BUILD_DATE = date.today().isoformat()

MODE_GLYPH = {
    "bus": "🚌", "subway": "🚇", "train": "🚆", "ferry": "⛴", "flight": "✈",
    "walk": "🚶", "car": "🚗", "tram": "🚋", "bike": "🚲", "mixed": "🧭",
}
MODE_LABEL = {
    "bus": "버스", "subway": "지하철", "train": "철도", "ferry": "여객선",
    "flight": "항공", "walk": "도보", "car": "자동차", "tram": "열차", "bike": "자전거",
    "mixed": "대중교통(환승)",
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
        item("guides", "guides/index.html", "여행 가이드"),
        item("", "index.html#transit", "실시간 교통"),
        item("", "index.html#quick", "빠른 추천"),
        item("about", "about.html", "소개"),
        f'<a class="nav-cta" href="{root}index.html#guides">가이드 찾기</a>',
    ])


def guide_card(guide: dict, prefix: str, in_guides_dir: bool = False) -> str:
    themes = "|".join(guide["themes"])
    href = f"{guide['slug']}.html" if in_guides_dir else f"guides/{guide['slug']}.html"
    img_prefix = "../" if in_guides_dir else ""
    haystack = " ".join([
        guide["title"], guide["shortTitle"], guide["area"], guide["city"], guide["regionLabel"],
        " ".join(guide["themes"]), guide["summary"], guide.get("fit", ""),
    ]).lower()
    return f"""<a class="guide-card" href="{href}" data-guide-card
         data-region="{esc(guide['region'])}" data-themes="{esc(themes)}" data-search="{esc(haystack)}">
        <div class="guide-card__media">
          <img src="{img_prefix}{guide['cover']}" alt="{esc(guide.get('coverAlt') or guide['title'])}" width="1200" height="675" loading="lazy" decoding="async">
          <div class="guide-card__badges">
            <span class="chip">{esc(guide['regionLabel'])}</span>
            <span class="chip chip--sun">{esc(guide['duration'])}</span>
          </div>
        </div>
        <div class="guide-card__body">
          <h3 class="guide-card__title">{esc(guide['title'])}</h3>
          <p class="guide-card__sum">{esc(first_sentence(guide['summary'], 96))}</p>
          <div class="guide-card__foot">
            <span>{esc(' · '.join(guide['themes'][:2]))}</span>
            <span class="dot">{esc(guide['budget'])}</span>
            <span class="dot">업데이트 {esc(guide['updated'])}</span>
          </div>
        </div>
      </a>"""


def theme_chips(guides: list) -> str:
    counts: dict = {}
    for guide in guides:
        for theme in guide["themes"]:
            counts[theme] = counts.get(theme, 0) + 1
    ordered = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
    return "\n        ".join(
        f'<button type="button" data-theme-filter="{esc(theme)}" aria-pressed="false">{esc(theme)}</button>'
        for theme, _ in ordered
    )


def leg_block(leg: dict, leg_id: str) -> str:
    links = map_links(leg)
    fare = f" · {esc(leg['fare'])}" if leg.get("fare") else ""
    live_link = ""
    if leg.get("liveUrl"):
        live_link = (
            f'<a class="maplink" href="{esc(leg["liveUrl"])}" target="_blank" rel="noopener">'
            f'{esc(leg.get("liveLabel") or "실시간 정보")}</a>'
        )
    expected = f"예상 {leg['expectedMin']}분" if leg.get("expectedMin") is not None else "예상치 없음"
    glyph = MODE_GLYPH.get(leg.get("mode"), "•")
    return f"""<div class="leg" id="{leg_id}" data-leg="{json_attr(leg)}">
              <div class="leg__head">
                <span class="leg__mode" aria-hidden="true">{glyph}</span>
                <span class="leg__route">{esc(leg.get('route') or MODE_LABEL.get(leg.get('mode'), '이동'))}</span>
                <span class="leg__status" data-leg-status data-state="estimated"><span class="dot" aria-hidden="true"></span><span data-leg-status-text>{expected}</span></span>
              </div>
              <div class="leg__body">
                <p class="leg__path"><b>{esc(leg['from']['name'])}</b> → <b>{esc(leg['to']['name'])}</b>{fare}</p>
                <div class="leg__actions">
                  <a class="maplink maplink--naver" href="{links['naver']}" target="_blank" rel="noopener">네이버 지도</a>
                  <a class="maplink maplink--kakao" href="{links['kakao']}" target="_blank" rel="noopener">카카오맵</a>
                  <a class="maplink maplink--google" href="{links['google']}" target="_blank" rel="noopener">구글 지도</a>
                  {live_link}
                  <button class="refresh" type="button" data-leg-refresh>구간 새로고침</button>
                </div>
                <p class="leg__source" data-leg-source>출처: 정적 예상치 · {esc(MODE_LABEL.get(leg.get('mode'), '이동'))} 기준</p>
              </div>
            </div>"""


def day_block(day: dict, counter: dict) -> str:
    steps_html = []
    for step in day["steps"]:
        leg_id = ""
        if step.get("leg"):
            counter["n"] += 1
            leg_id = f"leg-{counter['n']}"
        tips = ""
        if step.get("tips"):
            items = "".join(f"<li>{esc(t)}</li>" for t in step["tips"])
            tips = f'<ul class="step__tips">{items}</ul>'
        meta = f'<span class="step__meta">{esc(step["meta"])}</span>' if step.get("meta") else ""
        leg_html = leg_block(step["leg"], leg_id) if step.get("leg") else ""
        step_type = step.get("type") or "이동"
        steps_html.append(f"""<li class="step" data-type="{esc(step_type)}">
            <div class="step__card">
              <div class="step__top">
                <span class="step__time">{esc(step['time'])}</span>
                <span class="badge" data-type="{esc(step_type)}">{esc(step_type)}</span>
                {meta}
              </div>
              <h3 class="step__title">{esc(step['title'])}</h3>
              <p class="step__body">{esc(step['body'])}</p>
              {tips}
              {leg_html}
            </div>
          </li>""")

    summary = f'<p class="day__summary">{esc(day["summary"])}</p>' if day.get("summary") else ""
    return f"""<section class="day" id="{esc(day['id'])}" aria-labelledby="{esc(day['id'])}-h">
        <div class="day__head">
          <span class="day__label">{esc(day['label'])}</span>
          <h2 id="{esc(day['id'])}-h">{esc(day['title'])}</h2>
        </div>
        {summary}
        <ol class="timeline">
          {chr(10).join(steps_html)}
        </ol>
      </section>"""


def transit_rows(guide: dict, start: int) -> str:
    rows = []
    n = start
    for day in guide["days"]:
        for step in day["steps"]:
            leg = step.get("leg")
            if not leg:
                continue
            links = map_links(leg)
            n += 1
            glyph = MODE_GLYPH.get(leg.get("mode"), "•")
            mode_label = MODE_LABEL.get(leg.get("mode"), "")
            detail = esc(leg.get("route") or "")
            if leg.get("fare"):
                detail += f" · {esc(leg['fare'])}"
            expected = f"예상 {leg['expectedMin']}분" if leg.get("expectedMin") is not None else "—"
            rows.append(f"""<tr data-leg="{json_attr(leg)}">
                <td><b>{esc(leg['from']['name'])}</b><br><span class="muted">→ {esc(leg['to']['name'])}</span><br><small class="muted">{esc(day['label'])} · {esc(step['time'])}</small></td>
                <td>{glyph} {esc(mode_label)}<br><small class="muted">{detail}</small></td>
                <td class="num"><span class="leg__status" data-leg-status data-state="estimated"><span class="dot" aria-hidden="true"></span><span data-leg-status-text>{expected}</span></span></td>
                <td><a href="{links['naver']}" target="_blank" rel="noopener">네이버</a> ·
                    <a href="{links['kakao']}" target="_blank" rel="noopener">카카오</a> ·
                    <a href="{links['google']}" target="_blank" rel="noopener">구글</a></td>
              </tr>""")
    return "\n              ".join(rows)


def spot_cards(guide: dict) -> str:
    cards = []
    for spot in guide["spots"]:
        links = spot_links(spot)
        meta_bits = [esc(spot.get("area", ""))]
        if spot.get("hours"):
            meta_bits.append(f"· {esc(spot['hours'])}")
        if spot.get("cost"):
            meta_bits.append(f"· {esc(spot['cost'])}")
        tip = (
            f'<p class="text-small muted" style="margin:0">💡 {esc(spot["tip"])}</p>'
            if spot.get("tip") else ""
        )
        cards.append(f"""<article class="spot-card" data-spot
                 data-styles="{esc('|'.join(spot.get('styles', [])))}"
                 data-times="{esc('|'.join(spot.get('times', [])))}">
            <h3>{esc(spot['name'])}</h3>
            <p>{esc(spot['why'])}</p>
            <div class="spot-card__meta">{' '.join(f'<span>{b}</span>' for b in meta_bits)}</div>
            {tip}
            <div class="spot-card__links">
              <a href="{links['naver']}" target="_blank" rel="noopener">네이버 지도</a>
              <a href="{links['google']}" target="_blank" rel="noopener">구글 지도</a>
            </div>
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

    written = []

    def write(rel: str, content: str) -> None:
        target = ROOT / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
        written.append(f"  ✓ {rel} ({(len(content.encode('utf-8')) / 1024):.1f}KB)")

    total = str(len(guides))
    chips = theme_chips(guides)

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
        "NAV": nav("guides", "../"),
        "CONTENT": render(page("guides"), {
            "TOTAL_COUNT": total,
            "GUIDE_CARDS": "\n      ".join(guide_card(g, "", in_guides_dir=True) for g in guides),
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
        "EXTRA_HEAD": f'<script type="application/ld+json">{website_ld}</script>',
        "READING_BAR": "",
        "NAV": nav("index", ""),
        "CONTENT": render(page("index"), {
            "TOTAL_COUNT": total,
            "THEME_CHIPS": chips,
            "GUIDE_CARDS": "\n        ".join(guide_card(g, "") for g in guides),
        }),
        "EXTRA_SCRIPTS": (
            '<script src="js/transit-config.js" defer></script>\n'
            '<script src="js/transit-adapter.js" defer></script>\n'
            '<script src="js/main.js" defer></script>'
        ),
    }))

    # 3. 가이드 상세
    for guide in guides:
        counter = {"n": 0}
        day_blocks = "\n      ".join(day_block(day, counter) for day in guide["days"])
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
            f'<span class="chip">{esc(guide["regionLabel"])} · {esc(guide["area"])}</span>',
            f'<span class="chip chip--line">{esc(guide["duration"])}</span>',
            *[f'<span class="chip chip--line">{esc(t)}</span>' for t in guide["themes"]],
            f'<span class="chip chip--sun">{esc(guide["budget"])}</span>',
            f'<span class="chip chip--line">업데이트 {esc(guide["updated"])}</span>',
        ])

        content = render(page("guide"), {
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
                f'<li class="chip chip--line">{esc(h)}</li>' for h in guide.get("highlights", [])
            ),
            "DAY_BLOCKS": day_blocks,
            "TRANSIT_ROWS": transit_rows(guide, counter["n"]),
            "SPOT_COUNT": str(len(guide["spots"])),
            "SPOT_CARDS": spot_cards(guide),
            "ALT_CARDS": alt_cards(guide),
            "CHECKLIST": "\n          ".join(f"<li>{esc(c)}</li>" for c in guide.get("checklist", [])),
            "FAQ_HTML": faq_html(guide),
            "NOTES": "\n          ".join(f"<li>{esc(n)}</li>" for n in guide.get("notes", [])),
            "UPDATED": esc(guide["updated"]),
            "RELATED": related_cards(guide, guides),
            "TOC_DAYS": toc_days,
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
            "EXTRA_HEAD": json_ld(guide),
            "READING_BAR": '<div class="reading-bar" data-reading-bar aria-hidden="true"></div>',
            "NAV": nav("guides", "../"),
            "CONTENT": content,
            "EXTRA_SCRIPTS": (
                '<script src="../js/transit-config.js" defer></script>\n'
                '<script src="../js/transit-adapter.js" defer></script>\n'
                '<script src="../js/guide.js" defer></script>'
            ),
        }))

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
            "NAV": nav(nav_key, ""),
            "CONTENT": render(page(tpl), {"SITE_BASE": SITE_URL}),
            "EXTRA_SCRIPTS": "",
        }))

    # 5. sitemap.xml
    urls = [
        (f"{SITE_URL}/", BUILD_DATE, "1.0", "weekly"),
        (f"{SITE_URL}/guides/", BUILD_DATE, "0.9", "weekly"),
        *[(f"{SITE_URL}/guides/{g['slug']}.html", g["updated"], "0.8", "monthly") for g in guides],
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
