"""Generate QuickRing app icons (icon.png, icon.ico, tray.png).
Run: python tools/make-icons.py  (requires Pillow)."""
import math
import os
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'icons')


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw_icon(size):
    s = size * 4  # supersampling for smoothing
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    # Gradient disc
    grad = Image.new('RGBA', (s, s))
    gd = ImageDraw.Draw(grad)
    c1, c2 = (108, 92, 231), (0, 184, 217)
    for y in range(s):
        gd.line([(0, y), (s, y)], fill=lerp(c1, c2, y / s) + (255,))
    mask = Image.new('L', (s, s), 0)
    ImageDraw.Draw(mask).ellipse([s * 0.04, s * 0.04, s * 0.96, s * 0.96], fill=255)
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    # Ring of 8 dots and central hub
    cx = cy = s / 2
    r = s * 0.30
    dot = s * 0.075
    for i in range(8):
        a = -math.pi / 2 + i * math.pi / 4
        x, y = cx + math.cos(a) * r, cy + math.sin(a) * r
        d.ellipse([x - dot, y - dot, x + dot, y + dot], fill=(255, 255, 255, 235))
    hub = s * 0.13
    d.ellipse([cx - hub, cy - hub, cx + hub, cy + hub], fill=(255, 255, 255, 255))
    d.ellipse([cx - hub * 0.55, cy - hub * 0.55, cx + hub * 0.55, cy + hub * 0.55], fill=(108, 92, 231, 255))
    return img.resize((size, size), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    big = draw_icon(512)
    big.save(os.path.join(OUT, 'icon.png'))
    draw_icon(256).save(os.path.join(OUT, 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    draw_icon(32).save(os.path.join(OUT, 'tray.png'))
    draw_icon(64).save(os.path.join(OUT, 'tray@2x.png'))
    print('icons written to', os.path.abspath(OUT))


if __name__ == '__main__':
    main()
