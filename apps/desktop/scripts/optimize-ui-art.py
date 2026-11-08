#!/usr/bin/env python3
"""Turns the delivered production art pack (24 full-size PNG files, ~38 MB) into the files the application ships (WebP, ~1 MB in total).

    python apps/desktop/scripts/optimize-ui-art.py <pack folder holding assets/branding and assets/ui> [--check]

What it does, per slot (docs: apps/desktop/assets/ui/ASSETS.md):
  * transparent art (sword, illustrations, tab icons, soul flowers): crops the empty margin (alpha > 16, a small padding is kept) so the object fills its box and CSS places it
    predictably, then downsizes to about twice the largest size the interface draws it at (sharp on high-DPI screens, no wasted pixels);
  * opaque backdrops: downsizes to about twice their drawn width;
  * writes lossy WebP (quality 86, alpha at 100) - no change of look, no re-painting, no filter other than the resampling (Lanczos).
The delivered originals are NOT stored in the repository (they stay with the owner); this script is how the shipped files were made from them.
Requires Pillow (`pip install pillow`) with WebP support. `--check` only prints what would be written.
"""
import os
import sys
from PIL import Image

# slot -> (kind, max width, max height): 'alpha' crops to content first, 'opaque' only resizes
SLOTS = {
    'branding/brand-bonfire-sword': ('alpha', 420, 640),
    'ui/decor/header-ruins-moon': ('opaque', 2000, 667),
    'ui/decor/summary-ruins': ('opaque', 1400, 490),
    'ui/decor/soul-flowers': ('alpha', 760, 380),
}
for cid in ('items', 'combat', 'transitions', 'world', 'keys', 'progress', 'extras'):
    SLOTS[f'ui/category-headers/{cid}-artwork'] = ('alpha', 640, 300)
    SLOTS[f'ui/category-headers/{cid}-backdrop'] = ('opaque', 1600, 533)
for tid in ('items', 'combat', 'transitions', 'world', 'keys', 'extras'):
    SLOTS[f'ui/tab-icons/{tid}'] = ('alpha', 256, 192)

PAD = 6  # pixels kept around cropped art (of the delivered size)


def process(src: str, kind: str, max_w: int, max_h: int) -> Image.Image:
    image = Image.open(src)
    if kind == 'alpha':
        image = image.convert('RGBA')
        box = image.getchannel('A').point(lambda value: 255 if value > 16 else 0).getbbox()
        if box:
            image = image.crop((max(0, box[0] - PAD), max(0, box[1] - PAD), min(image.width, box[2] + PAD), min(image.height, box[3] + PAD)))
    else:
        image = image.convert('RGB')
    scale = min(max_w / image.width, max_h / image.height, 1.0)
    if scale < 1.0:
        image = image.resize((round(image.width * scale), round(image.height * scale)), Image.LANCZOS)
    return image


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    pack = sys.argv[1]
    check = '--check' in sys.argv
    out_root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
    total = 0
    for slot, (kind, max_w, max_h) in SLOTS.items():
        src = os.path.join(pack, 'assets', *slot.split('/')) + '.png'
        if not os.path.exists(src):
            print(f'MISSING {slot}')
            return 1
        image = process(src, kind, max_w, max_h)
        dest = os.path.join(out_root, *slot.split('/')) + '.webp'
        if not check:
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            image.save(dest, 'WEBP', quality=86, alpha_quality=100, method=6)
        size = os.path.getsize(dest) if os.path.exists(dest) and not check else 0
        total += size
        print(f'{slot:48} {image.width:5} x {image.height:<5} {kind:6} {size / 1024:7.0f} KB')
    print(f'total {total / 1024 / 1024:.2f} MB, {len(SLOTS)} slots')
    return 0


if __name__ == '__main__':
    sys.exit(main())
