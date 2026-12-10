"""Builds the GitHub Pages site (site/): a full HTML document around riftbound.html, PWA manifest and icons."""
import json, pathlib, subprocess, sys
here = pathlib.Path(__file__).resolve().parent
root = here.parent
site = root / "site"
site.mkdir(exist_ok=True)
subprocess.run([sys.executable, str(here / "build.py")], check=True)
page = (here / "riftbound.html").read_text()
title_end = page.index("</title>") + len("</title>")
head = page[:title_end].replace("<meta charset=\"utf-8\">\n", "")
rest = page[title_end:]
doc = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
{head}
<meta name="description" content="Fan-made Riftbound card game simulator: play real cards against a bot.">
<meta name="theme-color" content="#14161f">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Riftbound">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon-192.png">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="preconnect" href="https://static.dotgg.gg">
</head>
<body>
{rest}
</body>
</html>
"""
(site / "index.html").write_text(doc)
(site / ".nojekyll").write_text("")
import shutil
shutil.copy(root / "data" / "vendor" / "peerjs.min.js", site / "peerjs.min.js")  # online play (PeerJS 1.5.4, MIT); the page falls back to a CDN
(site / "manifest.webmanifest").write_text(json.dumps({
    "name": "Riftbound Simulator", "short_name": "Riftbound", "description": "Fan-made Riftbound card game simulator",
    "start_url": "./", "scope": "./", "display": "fullscreen", "orientation": "landscape",
    "background_color": "#14161f", "theme_color": "#14161f", "lang": "en",
    "icons": [{"src": "icon-192.png", "sizes": "192x192", "type": "image/png"},
              {"src": "icon-512.png", "sizes": "512x512", "type": "image/png"},
              {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]}, indent=2))
from PIL import Image, ImageDraw
def icon(n):
    s = 4 * n
    im = Image.new("RGB", (s, s), (20, 22, 31)); d = ImageDraw.Draw(im)
    for r in range(s // 2, 0, -4):  # soft rift glow
        c = int(40 * (1 - r / (s / 2)))
        d.ellipse([s/2 - r, s/2 - r, s/2 + r, s/2 + r], fill=(20 + c, 22 + c + c // 2, 31 + 2 * c))
    m = s * 0.2
    d.polygon([(s/2, m), (s - m, s/2), (s/2, s - m), (m, s/2)], fill=(201, 154, 46))
    m2 = s * 0.3
    d.polygon([(s/2, m2), (s - m2, s/2), (s/2, s - m2), (m2, s/2)], fill=(247, 224, 154))
    d.line([(s*0.18, s*0.62), (s*0.42, s*0.48), (s*0.58, s*0.54), (s*0.82, s*0.38)], fill=(143, 211, 255), width=int(s*0.035))
    return im.resize((n, n), Image.LANCZOS)
for n in (180, 192, 512):
    icon(n).save(site / f"icon-{n}.png")
print("site built:", sorted(p.name for p in site.iterdir()))
