"""Graphics for 0.11.0 (Filialen, Meisterrezepte, Meilenstein-Meldungen).

Usage: python3 -I scripts/prepare-011.py <Cocoa_Crown_0_11 folder> <project-dir>

Icons are trimmed and fitted, the big pictures scaled down; everything is
written as WebP under src/assets/art with its size in manifest.json.
"""
import json, os, sys
from PIL import Image

src, proj = sys.argv[1], sys.argv[2]
out = os.path.join(proj, 'src', 'assets', 'art')
manifest_path = os.path.join(out, 'manifest.json')
manifest = json.load(open(manifest_path))


def trim(img, pad=3):
    a = img.getchannel('A').point(lambda v: 255 if v > 8 else 0)
    box = a.getbbox()
    if not box:
        return img
    l, t, r, b = box
    return img.crop((max(0, l - pad), max(0, t - pad), min(img.width, r + pad), min(img.height, b + pad)))


def save(key, img, quality=86):
    dest = os.path.join(out, key + '.webp')
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    img.save(dest, 'WEBP', quality=quality, method=6)
    manifest[key] = {'w': img.width, 'h': img.height}
    print(key, img.size)


def icon(rel, key, box):
    img = trim(Image.open(os.path.join(src, rel)).convert('RGBA'))
    img.thumbnail((box, box), Image.LANCZOS)
    save(key, img)


def picture(rel, key, width, quality=82):
    img = Image.open(os.path.join(src, rel)).convert('RGB')
    h = round(img.height * width / img.width)
    save(key, img.resize((width, h), Image.LANCZOS), quality)


# Filialen
icon('filialen/stern.png', 'filialen/stern', 160)
icon('filialen/nadel.png', 'filialen/nadel', 150)
for city in ['stammhaus', 'bruessel', 'zuerich', 'wien']:
    icon(f'filialen/wappen/{city}.png', f'filialen/wappen/{city}', 200)
for b in ['kronenpraegung', 'gruenderkapital', 'belegschaft', 'lieferflotte', 'rezeptarchiv']:
    icon(f'filialen/boni/{b}.png', f'filialen/boni/{b}', 160)
picture('filialen/karte.png', 'filialen/karte', 810)
picture('filialen/eroeffnung.png', 'filialen/eroeffnung', 1080)
# skylines: keep the width ratio, drop the empty sky above the tallest tower
for city in ['bruessel', 'zuerich', 'wien']:
    img = Image.open(os.path.join(src, f'filialen/skyline/{city}.png')).convert('RGBA')
    top = img.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()[1]
    img = img.crop((0, max(0, top - 6), img.width, img.height))
    img = img.resize((1600, round(img.height * 1600 / img.width)), Image.LANCZOS)
    save(f'filialen/skyline/{city}', img, 84)

# Meisterrezepte
picture('meisterrezepte/meisterbuch.png', 'meisterrezepte/meisterbuch', 960)
for m in ['edelkakao', 'feinconche', 'doppelform', 'kuehlkette', 'meistersiegel']:
    icon(f'meisterrezepte/symbole/{m}.png', f'meisterrezepte/symbole/{m}', 160)

# Meilenstein-Meldungen
img = Image.open(os.path.join(src, 'meldungen/strahlenkranz.png')).convert('RGBA').resize((384, 384), Image.LANCZOS)
save('meldungen/strahlenkranz', img, 88)
icon('meldungen/banderole.png', 'meldungen/banderole', 600)

with open(manifest_path, 'w') as fh:
    json.dump(manifest, fh, indent=1, sort_keys=True)
print(len(manifest), 'assets in manifest')
