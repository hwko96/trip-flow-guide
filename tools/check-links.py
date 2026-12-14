#!/usr/bin/env python3
"""tools/check-links.py — 빌드된 정적 사이트의 내부 링크·이미지·스크립트 검사

    python3 tools/check-links.py

- 각 HTML 의 href/src 가 실제 파일을 가리키는지 확인합니다.
- 같은 페이지 안의 #앵커가 존재하는지 확인합니다.
- sitemap.xml 의 URL 이 실제 파일과 맞는지 확인합니다.
문제가 있으면 목록을 출력하고 종료 코드 1을 돌려줍니다.
"""

from __future__ import annotations

import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
SKIP_PREFIX = ("http://", "https://", "mailto:", "tel:", "javascript:", "data:", "//")
ATTR_RE = re.compile(r'(?:href|src)="([^"]+)"')
ID_RE = re.compile(r'\bid="([^"]+)"')
NAME_RE = re.compile(r'\bname="([^"]+)"')


def main() -> int:
    problems: list[str] = []
    checked = 0
    pages = sorted(ROOT.rglob("*.html"))
    pages = [p for p in pages if "vendor" not in p.parts and "templates" not in p.parts]

    for page in pages:
        rel_page = page.relative_to(ROOT)
        text = page.read_text(encoding="utf-8")
        ids = set(ID_RE.findall(text)) | set(NAME_RE.findall(text))
        for raw in ATTR_RE.findall(text):
            if raw.startswith(SKIP_PREFIX):
                continue
            url = raw.strip()
            if not url:
                continue
            target, _, anchor = url.partition("#")
            target = unquote(target.split("?")[0])
            checked += 1
            if target:
                resolved = (page.parent / target).resolve()
                if not resolved.exists():
                    problems.append(f"{rel_page}: 없는 파일 → {raw}")
                    continue
                if anchor and resolved.suffix == ".html":
                    if anchor not in ID_RE.findall(resolved.read_text(encoding="utf-8")):
                        problems.append(f"{rel_page}: 없는 앵커 → {raw}")
            elif anchor and anchor not in ids:
                problems.append(f"{rel_page}: 없는 앵커 → {raw}")

    sitemap = ROOT / "sitemap.xml"
    if sitemap.exists():
        tree = ET.parse(sitemap)
        ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        for loc in tree.getroot().findall(".//s:loc", ns):
            path = urlparse(loc.text or "").path
            path = re.sub(r"^/trip-flow-guide", "", path).lstrip("/")
            if not path or path.endswith("/"):
                path += "index.html"
            checked += 1
            if not (ROOT / path).exists():
                problems.append(f"sitemap.xml: 없는 URL → {loc.text}")

    print(f"검사한 링크 {checked}개 · 페이지 {len(pages)}개")
    if problems:
        print(f"문제 {len(problems)}건")
        for item in problems:
            print("  ✗", item)
        return 1
    print("깨진 링크 없음 ✓")
    return 0


if __name__ == "__main__":
    sys.exit(main())
