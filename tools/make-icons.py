#!/usr/bin/env python3
"""tools/make-icons.py — 홈 화면 아이콘(PNG) 생성

    python3 tools/make-icons.py

assets/favicon.svg 의 도형(먹색 바탕 + 선 + 초록 점)을 같은 비율로 그려
assets/icon-192.png · assets/icon-512.png 를 만듭니다 (Pillow 필요).
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets"
S = 32.0            # favicon viewBox
SS = 4              # 슈퍼샘플링 배수
INK = (18, 18, 18)
PAPER = (250, 250, 248)
ACCENT = (20, 83, 45)


def bezier(p0, p1, p2, p3, steps=48):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        x = u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0]
        y = u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1]
        pts.append((x, y))
    return pts


def draw(size: int) -> Image.Image:
    px = size * SS
    scale = px / S
    img = Image.new("RGBA", (px, px), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, px - 1, px - 1], radius=int(5 * scale), fill=INK)

    def p(pt):
        return (pt[0] * scale, pt[1] * scale)

    curve = bezier((6, 23), (10, 20.4), (11.2, 13.4), (16, 13.4))
    curve += bezier((16, 13.4), (20.8, 13.4), (19.8, 20.8), (26, 17.6))
    d.line([p(pt) for pt in curve], fill=PAPER, width=max(2, int(1.8 * scale)), joint="curve")

    r = 2.1 * scale
    cx, cy = p((6, 23))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=ACCENT, outline=PAPER, width=max(1, int(1 * scale)))

    r2 = 1.9 * scale
    cx2, cy2 = p((26, 17.6))
    d.ellipse([cx2 - r2, cy2 - r2, cx2 + r2, cy2 + r2], outline=PAPER, width=max(1, int(1.4 * scale)))

    return img.resize((size, size), Image.LANCZOS)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    written = []
    for size in (192, 512):
        path = OUT / f"icon-{size}.png"
        draw(size).save(path, "PNG")
        written.append(path.relative_to(ROOT))
    print("아이콘 생성:", ", ".join(str(p) for p in written))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
