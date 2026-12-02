"""Builds riftbound.html (single self-contained page) from the template, the engine and the real card pool."""
import json, pathlib
here = pathlib.Path(__file__).resolve().parent
root = here.parent
pool = json.loads((root / "data" / "real_pool.json").read_text())
html = (here / "app.template.html").read_text()
html = html.replace("__ENGINE__", (here / "engine.js").read_text())
html = html.replace("__POOL__", json.dumps(pool, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"))
(here / "riftbound.html").write_text(html)
print("built", here / "riftbound.html", len(html.encode()), "bytes")
