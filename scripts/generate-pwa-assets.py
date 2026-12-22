"""
Generate crisp, supersampled PNG icons, multi-size favicon.ico, and iOS
launch/splash screens for Unified Control System.

Design: refined, minimal white house/room outline with a subtle laptop element
on a near-black (#08080a / #121216) rounded-square background. Zero text in icons.
"""

import math
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
ICONS_DIR = PUBLIC / "icons"
SPLASH_DIR = PUBLIC / "splash"

ICONS_DIR.mkdir(parents=True, exist_ok=True)
SPLASH_DIR.mkdir(parents=True, exist_ok=True)

BG_OUTER = (8, 8, 10, 255)       # #08080a — matches app canvas & splash
BG_TILE = (18, 18, 22, 255)      # #121216 — dark titanium icon surface
TILE_BORDER = (255, 255, 255, 22)
WHITE = (245, 245, 247, 255)     # #f5f5f7
WHITE_SOFT = (245, 245, 247, 228)
MUTED_TEXT = (235, 235, 245, 195)


def stroke_polyline(draw: ImageDraw.ImageDraw, pts, color, width: float):
    """Draw a smooth round-capped, round-joined polyline using lines + discs."""
    r = width / 2.0
    w_int = max(1, int(round(width)))
    for i in range(len(pts) - 1):
        x1, y1 = pts[i]
        x2, y2 = pts[i + 1]
        draw.line([(x1, y1), (x2, y2)], fill=color, width=w_int)
    for x, y in pts:
        draw.ellipse([x - r, y - r, x + r, y + r], fill=color)


def rounded_rect_points(left, top, right, bottom, radius, segments=12):
    """Sample a closed rounded rectangle outline cleanly (no PIL arc offset)."""
    pts = []
    corners = [
        (right - radius, top + radius, -90, 0),
        (right - radius, bottom - radius, 0, 90),
        (left + radius, bottom - radius, 90, 180),
        (left + radius, top + radius, 180, 270),
    ]
    for cx, cy, a0, a1 in corners:
        for i in range(segments + 1):
            ang = math.radians(a0 + (a1 - a0) * i / segments)
            pts.append((cx + radius * math.cos(ang), cy + radius * math.sin(ang)))
    pts.append(pts[0])
    return pts


def draw_symbol(draw: ImageDraw.ImageDraw, cx: float, cy: float, size: float, stroke: float):
    """
    Draw a minimal SF-Symbols-inspired white house/room outline containing
    a clean laptop silhouette inside.
    """
    s = size

    # 1. Roofline chevron (calm, open eaves)
    roof_pts = [
        (cx - 0.35 * s, cy - 0.05 * s),
        (cx, cy - 0.33 * s),
        (cx + 0.35 * s, cy - 0.05 * s),
    ]
    stroke_polyline(draw, roof_pts, WHITE, stroke)

    # 2. Room walls + rounded bottom corners (continuous smooth path)
    wl = cx - 0.275 * s
    wr = cx + 0.275 * s
    wt = cy - 0.08 * s
    wb = cy + 0.30 * s
    r = 0.072 * s
    segs = 14

    wall_pts = [(wl, wt)]
    # Bottom-left corner: 180 -> 90 deg
    for i in range(segs + 1):
        ang = math.radians(180 - 90 * i / segs)
        wall_pts.append((wl + r + r * math.cos(ang), wb - r + r * math.sin(ang)))
    # Bottom-right corner: 90 -> 0 deg
    for i in range(segs + 1):
        ang = math.radians(90 - 90 * i / segs)
        wall_pts.append((wr - r + r * math.cos(ang), wb - r + r * math.sin(ang)))
    wall_pts.append((wr, wt))
    stroke_polyline(draw, wall_pts, WHITE, stroke)

    # 3. Subtle laptop silhouette centered inside the room
    lap_stroke = max(1.5, stroke * 0.78)
    lap_w = 0.25 * s
    lap_h = 0.155 * s
    lap_top = cy + 0.015 * s
    lap_bot = lap_top + lap_h
    screen_pts = rounded_rect_points(
        cx - lap_w / 2,
        lap_top,
        cx + lap_w / 2,
        lap_bot,
        radius=0.028 * s,
        segments=8,
    )
    stroke_polyline(draw, screen_pts, WHITE_SOFT, lap_stroke)

    # Thin laptop base bar separated by clean gap
    base_y = lap_bot + 0.044 * s
    base_half = lap_w * 0.64
    stroke_polyline(draw, [(cx - base_half, base_y), (cx + base_half, base_y)], WHITE_SOFT, lap_stroke)


def render_icon(size: int, rounded: bool, maskable: bool) -> Image.Image:
    scale = 4
    hi = size * scale
    bg_color = BG_OUTER if (maskable or not rounded) else (0, 0, 0, 0)
    img = Image.new("RGBA", (hi, hi), bg_color)
    draw = ImageDraw.Draw(img)

    if maskable:
        draw.rectangle([0, 0, hi, hi], fill=BG_OUTER)
        pad = int(hi * 0.13)
        draw.rounded_rectangle(
            [pad, pad, hi - pad, hi - pad],
            radius=int(hi * 0.175),
            fill=BG_TILE,
            outline=TILE_BORDER,
            width=max(2, scale),
        )
        draw_symbol(draw, hi / 2, hi / 2, hi * 0.60, hi * 0.032)
    elif rounded:
        radius = int(hi * 0.225)
        draw.rounded_rectangle([0, 0, hi - 1, hi - 1], radius=radius, fill=BG_TILE)
        draw.rounded_rectangle(
            [scale, scale, hi - 1 - scale, hi - 1 - scale],
            radius=radius - scale,
            outline=TILE_BORDER,
            width=max(2, scale),
        )
        draw_symbol(draw, hi / 2, hi / 2, hi * 0.80, hi * 0.040)
    else:
        draw.rectangle([0, 0, hi, hi], fill=BG_TILE)
        draw_symbol(draw, hi / 2, hi / 2, hi * 0.78, hi * 0.038)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def find_system_font(px_size: int):
    for path in (
        r"C:\Windows\Fonts\seguisb.ttf",
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\arial.ttf",
    ):
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, px_size)
            except Exception:
                pass
    return None


def render_splash(width: int, height: int) -> Image.Image:
    img = Image.new("RGB", (width, height), BG_OUTER[:3])
    draw = ImageDraw.Draw(img, "RGBA")

    short_side = min(width, height)
    icon_size = int(round(short_side * 0.22))
    icon = render_icon(icon_size, rounded=True, maskable=False)

    icon_x = (width - icon_size) // 2
    icon_y = int(height * 0.44 - icon_size // 2)
    img.paste(icon, (icon_x, icon_y), icon)

    font_px = max(24, int(round(short_side * 0.044)))
    font = find_system_font(font_px)
    if font is not None:
        title = "Unified Control"
        bbox = draw.textbbox((0, 0), title, font=font)
        tw = bbox[2] - bbox[0]
        tx = (width - tw) / 2
        ty = icon_y + icon_size + int(round(short_side * 0.05))
        draw.text((tx, ty), title, font=font, fill=MUTED_TEXT)

    return img


def main():
    ico_48 = render_icon(48, rounded=True, maskable=False)
    ico_32 = render_icon(32, rounded=True, maskable=False)
    ico_16 = render_icon(16, rounded=True, maskable=False)
    ico_32.save(ICONS_DIR / "favicon-32x32.png", format="PNG", optimize=True)
    ico_16.save(ICONS_DIR / "favicon-16x16.png", format="PNG", optimize=True)
    ico_48.save(
        PUBLIC / "favicon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
    )

    render_icon(180, rounded=False, maskable=False).convert("RGB").save(
        ICONS_DIR / "apple-touch-icon.png", format="PNG", optimize=True
    )
    render_icon(192, rounded=True, maskable=False).save(
        ICONS_DIR / "icon-192x192.png", format="PNG", optimize=True
    )
    render_icon(512, rounded=True, maskable=False).save(
        ICONS_DIR / "icon-512x512.png", format="PNG", optimize=True
    )
    render_icon(512, rounded=False, maskable=True).convert("RGB").save(
        ICONS_DIR / "icon-maskable-512x512.png", format="PNG", optimize=True
    )

    splash_sizes = [
        (1290, 2796, "iphone-1290x2796.png"),  # 14/15/16 Pro Max, Plus
        (1206, 2622, "iphone-1206x2622.png"),  # 16 Pro
        (1179, 2556, "iphone-1179x2556.png"),  # 14 Pro, 15, 15 Pro, 16
        (1170, 2532, "iphone-1170x2532.png"),  # 12, 13, 14, 16e
        (1284, 2778, "iphone-1284x2778.png"),  # 12/13 Pro Max, 14 Plus
        (1125, 2436, "iphone-1125x2436.png"),  # X, XS, 11 Pro, 12/13 mini
        (828, 1792, "iphone-828x1792.png"),    # XR, 11
        (750, 1334, "iphone-750x1334.png"),    # SE 2/3, 8
    ]
    for w, h, name in splash_sizes:
        render_splash(w, h).save(SPLASH_DIR / name, format="PNG", optimize=True, compress_level=9)

    print("Regenerated icons & splash screens cleanly.")
    for folder in (ICONS_DIR, SPLASH_DIR):
        for p in sorted(folder.iterdir()):
            print(f"  {folder.name}/{p.name}: {p.stat().st_size} bytes")
    print(f"  favicon.ico: {(PUBLIC / 'favicon.ico').stat().st_size} bytes")


if __name__ == "__main__":
    main()
