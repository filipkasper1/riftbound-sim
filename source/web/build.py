"""Builds riftbound.html (one self-contained page) from parts/, the engine and the real card pool."""
import json, pathlib
here = pathlib.Path(__file__).resolve().parent
root = here.parent
parts = here / "parts"
read = lambda n: (parts / n).read_text()
pool = json.loads((root / "data" / "real_pool.json").read_text())
fonts = ("https://fonts.googleapis.com/css2?family=Cinzel:wght@500;600;700;900&family=Cinzel+Decorative:wght@700;900"
         "&family=Alegreya+Sans:ital,wght@0,400;0,500;0,700;1,400&family=Alegreya+Sans+SC:wght@500;700&display=swap")
icons = json.loads((root / "data" / "rb_icons.json").read_text())  # official Riftbound icons (LoL wiki, Category:RB_icons)
icon_css = ".ri{display:inline-block;vertical-align:-.15em;background:center/contain no-repeat}" + "".join(
    f".ri-{k.replace('_rune', '')}{'.rr' if k.endswith('_rune') else ''}{{background-image:url({v})}}" if k.endswith('_rune') else f".ri-{k}{{background-image:url({v})}}"
    for k, v in icons.items())
head = f"""<title>Symulator Riftbound</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="{fonts}">
<style>
{read("base.css")}{read("game.css")}{read("ui.css")}{icon_css}</style>
"""
js = read("app.js") + read("game.js") + read("builder.js") + read("data.js")
js = js.replace("__POOL__", json.dumps(pool, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"))
html = head + read("body.html") + "\n<script>\n" + (here / "engine.js").read_text() + "\n</script>\n" + js
(here / "riftbound.html").write_text(html)
print("built", here / "riftbound.html", len(html.encode()), "bytes")
