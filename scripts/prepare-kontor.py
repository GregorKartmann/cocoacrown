"""Prepares the Hafen-Kontor pack (0.21.0) for the game.

Usage: python3 -I scripts/prepare-kontor.py <kontor-pack-dir> <project-dir>

The pack holds a kontor/ folder with 46 PNGs. Everything lands under
src/assets/art/kontor/ (same folder names) and is merged into manifest.json.
Machines, props, products, effects, standing figures, icons and building
parts are trimmed; backgrounds, the harbour backdrop, walk frames (equal
frames) and the shaft (tiles vertically) keep their canvas.
"""
import json, os, sys
from PIL import Image

src, proj = sys.argv[1], sys.argv[2]
base = os.path.join(src, 'kontor')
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

trimmed = {'maschinen': (420, 420), 'requisiten': (300, 300), 'produkte': (200, 200), 'effekte': (200, 200), 'oberflaeche': (200, 200)}
count = 0
for folder, (mw, mh) in trimmed.items():
    d = os.path.join(base, folder)
    for f in sorted(os.listdir(d)):
        if not f.endswith('.png'):
            continue
        img = Image.open(os.path.join(d, f))
        if f == 'eroeffnung.png':
            save(fit(img.convert('RGB'), 1440, 810), f'kontor/{folder}/{f[:-4]}', 80)
        else:
            save(fit(trim(img.convert('RGBA')), mw, mh), f'kontor/{folder}/{f[:-4]}')
        count += 1

# figures: standing ones and portraits trimmed, walk frames as they are
d = os.path.join(base, 'figuren')
for f in sorted(os.listdir(d)):
    if f.endswith('.png'):
        save(fit(trim(Image.open(os.path.join(d, f)).convert('RGBA')), 280, 440), 'kontor/figuren/' + f[:-4])
        count += 1
d = os.path.join(base, 'figuren', 'laufposen')
for f in sorted(os.listdir(d)):
    if f.endswith('.png'):
        save(Image.open(os.path.join(d, f)).convert('RGBA'), 'kontor/figuren/laufposen/' + f[:-4])
        count += 1

d = os.path.join(base, 'gebaeude')
for f in sorted(os.listdir(d)):
    if f.endswith('.png'):
        img = Image.open(os.path.join(d, f))
        if f == 'hafenkulisse.png':
            save(img.convert('RGB'), 'kontor/gebaeude/' + f[:-4], 80)
        elif f == 'windenerker.png':
            save(img.convert('RGBA'), 'kontor/gebaeude/' + f[:-4], 84)
        else:
            save(trim(img.convert('RGBA')), 'kontor/gebaeude/' + f[:-4], 84)
        count += 1

d = os.path.join(base, 'hintergruende')
for f in sorted(os.listdir(d)):
    if f.endswith('.png'):
        save(fit(Image.open(os.path.join(d, f)).convert('RGB'), 1440, 810), 'kontor/hintergruende/' + f[:-4], 78)
        count += 1

with open(manifest_path, 'w') as fh:
    json.dump(manifest, fh, indent=1, sort_keys=True)
print(count, 'Kontor-Bilder,', len(manifest), 'assets in manifest')
