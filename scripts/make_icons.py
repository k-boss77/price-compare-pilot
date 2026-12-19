#!/usr/bin/env python3
"""소소햄 홈 화면 아이콘 세트 생성.

입력: 크림색 배경(#F7F1E5 계열)의 정사각 소소햄 캐릭터 이미지(1024x1024).
출력 (assets/):
  apple-touch-icon.png   180x180  iOS 홈 화면 (여백 살짝만 남긴 타이트 크롭, 불투명)
  icon-192.png           192x192  PWA any
  icon-512.png           512x512  PWA any
  icon-192-maskable.png  192x192  PWA maskable (안전 영역 80% 안에 실루엣 전체가 들어오게)
  icon-512-maskable.png  512x512  PWA maskable
  favicon-32.png          32x32   브라우저 탭
  favicon.ico            16/32/48 브라우저 탭 (구형)

사용:
  python3 scripts/make_icons.py <source.jpg> [out_dir=assets]
"""
import sys
from pathlib import Path
from PIL import Image

BG = (247, 241, 229)  # 원본 배경색 근사치 — 실루엣 검출용
# 원본(1024x1024)에서 캐릭터 실루엣: x 277..746, y 163..869 → 중심 (511.5, 516), 최대 반지름 ~390px
SIL = {"cx": 511.5, "cy": 516.0, "max_r": 390.0}
TIGHT_SIDE = 804  # 세로 여백 약 6%씩(상·하 49px) — 캐릭터가 아이콘 높이의 88% 차지
MASK_SIDE = 1024  # 실루엣 최대 반지름 390px < 0.4*1024=409.6px → maskable 안전 원 안에 들어옴


def crop_square(im: Image.Image, cx: float, cy: float, side: int) -> Image.Image:
    """(cx, cy) 중심의 정사각 크롭. 이미지 밖으로 나가면 배경색으로 채운다."""
    left = int(round(cx - side / 2))
    top = int(round(cy - side / 2))
    canvas = Image.new("RGB", (side, side), BG)
    src = im.crop((max(0, left), max(0, top), min(im.width, left + side), min(im.height, top + side)))
    canvas.paste(src, (max(0, -left), max(0, -top)))
    return canvas


def save_png(im: Image.Image, size: int, path: Path) -> None:
    out = im.resize((size, size), Image.LANCZOS).convert("RGB")  # 불투명 RGB (iOS 검은 배경 방지)
    out.save(path, "PNG", optimize=True)
    print(f"{path.name}: {out.size[0]}x{out.size[1]} {out.mode} {path.stat().st_size:,}B")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    src = Path(sys.argv[1])
    out_dir = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parent.parent / "assets"
    out_dir.mkdir(parents=True, exist_ok=True)
    im = Image.open(src).convert("RGB")
    if im.width != im.height:
        raise SystemExit(f"정사각 이미지가 아닙니다: {im.size}")
    # 좌표는 1024 기준 — 다른 크기면 비율 환산
    k = im.width / 1024.0
    cx, cy = SIL["cx"] * k, SIL["cy"] * k
    tight = crop_square(im, cx, cy, int(round(TIGHT_SIDE * k)))
    mask = crop_square(im, im.width / 2, im.height / 2, int(round(MASK_SIDE * k)))

    save_png(tight, 180, out_dir / "apple-touch-icon.png")
    save_png(tight, 192, out_dir / "icon-192.png")
    save_png(tight, 512, out_dir / "icon-512.png")
    save_png(mask, 192, out_dir / "icon-192-maskable.png")
    save_png(mask, 512, out_dir / "icon-512-maskable.png")
    save_png(tight, 32, out_dir / "favicon-32.png")

    ico_base = tight.resize((256, 256), Image.LANCZOS).convert("RGB")
    ico_base.save(out_dir / "favicon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
    print(f"favicon.ico: {(out_dir / 'favicon.ico').stat().st_size:,}B")


if __name__ == "__main__":
    main()
