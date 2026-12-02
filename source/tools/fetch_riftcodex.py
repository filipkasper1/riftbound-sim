"""Download the full Riftbound card list from the public Riftcodex API.

    python tools/fetch_riftcodex.py data/riftcodex_cards.json

Then:  python -m riftbound_sim --pool data/riftcodex_cards.json --random-decks
"""
import json, sys, time, urllib.request

BASE = "https://api.riftcodex.com/cards?size=100&sort=collector_number&page={}"
out = sys.argv[1] if len(sys.argv) > 1 else "data/riftcodex_cards.json"
items, page = [], 1
while True:
    req = urllib.request.Request(BASE.format(page), headers={"User-Agent": "riftbound-sim/0.1"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.load(r)
    items += data["items"]
    print(f"page {page}/{data.get('pages')}: {len(items)} cards")
    if page >= data.get("pages", page):
        break
    page += 1
    time.sleep(0.3)
json.dump({"items": items}, open(out, "w", encoding="utf-8"), ensure_ascii=False)
print("saved", out)
