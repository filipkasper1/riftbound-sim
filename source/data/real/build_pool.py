"""Builds real_pool.json (native format) from the cards_*.txt dumps of riftbound.gg (api.dotgg.gg)."""
import json, pathlib, re
here = pathlib.Path(__file__).resolve().parent
cards, bad = [], []
for f in sorted(here.glob("cards_*.txt")):
    for ln in f.read_text().splitlines():
        if not ln.strip(): continue
        p = ln.split("~")
        if len(p) != 10: bad.append(ln[:80]); continue
        name, typ, doms, e, pw, m, sup, tags, text, banned = p
        typ = typ.split("/")[0]
        if not typ: continue
        c = dict(name=name, type=typ, domains=[d for d in doms.split("|") if d], energy=int(e), power=int(pw),
                 might=int(m), supertype=("Champion" if sup == "Champion" and typ == "Unit" else (sup or None)),
                 signature=sup == "Signature", tags=[t for t in tags.split("|") if t], text=text, banned=banned == "1")
        # Starter legends are tagged Champion in the source; they are legends
        if typ == "Legend": c["supertype"] = None
        cards.append(c)
out = here.parent / "real_pool.json"
out.write_text(json.dumps({"source": "riftbound.gg card database (api.dotgg.gg), fetched 2026-12-02", "cards": cards}, ensure_ascii=False, separators=(",", ":")))
from collections import Counter
print(len(cards), "cards", Counter(c["type"] for c in cards), "bad:", bad[:5], out.stat().st_size)
