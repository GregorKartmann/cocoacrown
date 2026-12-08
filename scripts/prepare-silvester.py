"""Prepares the Silvester pack (Feuerwerk-Werkstatt, 0.20.0) for the game.

Usage: python3 -I scripts/prepare-silvester.py <silvester-pack-dir> <project-dir>

The pack holds a silvester/ folder with 37 PNGs. Everything lands under
src/assets/art/silvester/ and is merged into manifest.json; the placeholders
in src/render/placeholders.ts are then no longer used.
"""
import json, os, sys
from PIL import Image

src, proj = sys.argv[1], sys.argv[2]
base = os.path.join(src, 'silvester')
out = os.path.join(proj, 'src', 'assets', 'art')
manifest_path = os.path.join(out, 'manifest.json')
manifest = json.load(open(manifest_path))

def save(img, key, quality=82):
    path = os.path.join(out, key + '.webp')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, 'WEBP', quality=quality, method=6)
    manifest[key] = {'w': img.width, 'h': img.height}

def trim(img, pad=2):
    a = img.getchannel('A').point(lambda v: 255 if v > 10 else 0)
    box = a.getbbox()
    if not box:
        return img
    l, t, r, b = box
    return img.crop((max(0, l - pad), max(0, t - pad), min(img.width, r + pad), min(img.height, b + pad)))

def fit(img, mw, mh):
    s = min(1.0, mw / img.width, mh / img.height)
    if s < 1.0:
        img = img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)
    return img

budgets = {
    'maschinen': (420, 420), 'requisiten': (300, 300), 'produkte': (200, 200), 'figuren': (260, 420),
    'oberflaeche': (200, 200), 'effekte': (120, 120), 'gluecksbringer': (200, 200),
}
count = 0
for folder, (mw, mh) in budgets.items():
    d = os.path.join(base, folder)
    for f in sorted(os.listdir(d)):
        if f.endswith('.png'):
            save(fit(trim(Image.open(os.path.join(d, f)).convert('RGBA')), mw, mh), f'silvester/{folder}/{f[:-4]}')
            count += 1

# calendar tiles: same canvas for all four states, no trimming
for f in sorted(os.listdir(os.path.join(base, 'kalender'))):
    if f.endswith('.png'):
        save(Image.open(os.path.join(base, 'kalender', f)).convert('RGBA'), 'silvester/kalender/' + f[:-4], 86)
        count += 1

for f in sorted(os.listdir(os.path.join(base, 'hintergruende'))):
    if f.endswith('.png'):
        img = Image.open(os.path.join(base, 'hintergruende', f)).convert('RGB')
        save(fit(img, 1440, 810), 'silvester/hintergruende/' + f[:-4], 78)
        count += 1

with open(manifest_path, 'w') as fh:
    json.dump(manifest, fh, indent=1, sort_keys=True)
print(count, 'Silvester-Bilder,', len(manifest), 'assets in manifest')
