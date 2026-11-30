"""Graphics for 0.15.0/0.16.0 (Holding): crest, menu icon, roles, categories, shares.

Usage: python3 -I scripts/prepare-016.py <Cocoa_Crown_Holding_0_16 folder> <project-dir>

Icons are trimmed and fitted; everything is written as WebP under
src/assets/art/holding with its size in manifest.json.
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


def icon(rel, key, box, quality=86):
    img = trim(Image.open(os.path.join(src, rel)).convert('RGBA'))
    img.thumbnail((box, box), Image.LANCZOS)
    dest = os.path.join(out, key + '.webp')
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    img.save(dest, 'WEBP', quality=quality, method=6)
    manifest[key] = {'w': img.width, 'h': img.height}
    print(key, img.size, os.path.getsize(dest))


icon('holding/wappen.png', 'holding/wappen', 320)
icon('holding/navigation.png', 'holding/navigation', 128)
icon('holding/anteile.png', 'holding/anteile', 160)
for r in ['gruender', 'vize', 'mitglied']:
    icon(f'holding/rollen/{r}.png', f'holding/rollen/{r}', 96)
for c in ['produktion', 'logistik', 'vertrieb', 'forschung']:
    icon(f'holding/kategorien/{c}.png', f'holding/kategorien/{c}', 160)

with open(manifest_path, 'w') as fh:
    json.dump(manifest, fh, indent=1, sort_keys=True)
print('manifest', len(manifest))
