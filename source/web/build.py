"""Builds riftbound.html (one self-contained page) from parts/, the engine and the real card pool."""
import json, pathlib
here = pathlib.Path(__file__).resolve().parent
root = here.parent
parts = here / "parts"
read = lambda n: (parts / n).read_text()
pool = json.loads((root / "data" / "real_pool.json").read_text())
fonts = ("https://fonts.googleapis.com/css2?"
         "family=Roboto:ital,wght@0,400;0,500;0,700;0,900;1,700;1,900&family=Roboto+Condensed:ital,wght@0,400;0,700;1,400;1,700&display=swap")
icons = json.loads((root / "data" / "rb_icons.json").read_text())  # official Riftbound icons (LoL wiki, Category:RB_icons)
icon_css = ".ri{display:inline-block;vertical-align:-.15em;background:center/contain no-repeat}" + "".join(
    f".ri-{k.replace('_rune', '')}{'.rr' if k.endswith('_rune') else ''}{{background-image:url({v})}}" if k.endswith('_rune') else f".ri-{k}{{background-image:url({v})}}"
    for k, v in icons.items())
# generated artwork (design/prompty-chatgpt.md), embedded as CSS custom properties
import base64
art = root / "data" / "art"
art_css = ":root:not(#_){" + "".join(
    f"--img-{f.stem}:url(data:image/webp;base64,{base64.b64encode(f.read_bytes()).decode()});" for f in sorted(art.glob("*.webp"))) + "}"
head = f"""<meta charset="utf-8">
<title>Riftbound Simulator</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="{fonts}">
<style>
{read("base.css")}{read("game.css")}{read("ui.css")}{art_css}{read("theme.css")}{icon_css}{read("screens.css")}{read("phone.css")}</style>
"""
js = read("app.js") + read("sfx.js") + read("game.js") + read("netcore.js") + read("net.js") + read("builder.js") + read("data.js")
tdecks = json.loads((root / "data" / "tournament_decks.json").read_text())  # data/tournament_decks.txt -> convert_tournament.py
js = js.replace("__TDECKS__", json.dumps(tdecks, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"))
import base64
sfx_dir = root / "data" / "sfx"  # ElevenLabs sound effects (data/sfx_raw -> trimmed + peak-normalised mono MP3)
enc = lambda d: {p.stem: "data:audio/mpeg;base64," + base64.b64encode(p.read_bytes()).decode() for p in sorted(d.glob("*.mp3"))}
# packs: data/sfx/*.mp3 = "hextech"; each subfolder (epic, retro, ...) is another pack (data/gen_sfx_packs.py)
sfx = ({"hextech": enc(sfx_dir), **{d.name: enc(d) for d in sorted(sfx_dir.iterdir()) if d.is_dir()}}) if sfx_dir.exists() else {}
js = js.replace("__SFXDATA__", json.dumps(sfx, separators=(",", ":")))
js = js.replace("__POOL__", json.dumps(pool, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"))
import datetime
BUILD = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
html = head + read("body.html").replace("__BUILD__", BUILD) + "\n<script>\n" + (here / "engine.js").read_text() + "\n</script>\n<script>\n" + (here / "scripts.js").read_text() + "\n</script>\n" + js
(here / "riftbound.html").write_text(html)
print("built", here / "riftbound.html", len(html.encode()), "bytes")
