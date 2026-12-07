"""Convert data/tournament_decks.txt into data/tournament_decks.json (names matched to real_pool.json)."""
import json, re, os, unicodedata
D = os.path.dirname(os.path.abspath(__file__))
pool = json.load(open(os.path.join(D, "real_pool.json")))["cards"]
def norm(s):
    s = unicodedata.normalize("NFKD", s).replace("’", "'").lower()
    s = re.sub(r"\s*-\s*starter$", "", s.strip())
    return re.sub(r"\s+", " ", s.replace(", ", " - ").replace(" ,", ",")).strip()
idx = {}
for c in pool:
    idx.setdefault(norm(c["name"]), c["name"])
miss = set()
def look(n):
    k = norm(n)
    if k in idx: return idx[k]
    miss.add(n); return None
def counts(s):
    out = {}
    for part in filter(None, (p.strip() for p in s.split(";"))):
        m = re.match(r"(\d+)\s+(.+)", part)
        n = look(m.group(2).strip())
        if n: out[n] = out.get(n, 0) + int(m.group(1))
    return out
decks = []
cur = None
for line in open(os.path.join(D, "tournament_decks.txt"), encoding="utf-8"):
    line = line.rstrip("\n")
    if line.startswith("@ "):
        f = [x.strip() for x in line[2:].split("|")]
        cur = {"legendSrc": f[0], "event": f[1], "date": f[2], "players": int(f[3]), "place": f[4], "player": f[5], "url": f[6]}
        cur["legend"] = look(f[0]); decks.append(cur)
    elif cur and line[:2] in ("C:", "R:", "B:", "M:"):
        k, v = line[0], line[2:].strip()
        if k == "C": cur["champion"] = look(v)
        elif k == "R": cur["runes"] = counts(v)
        elif k == "B": cur["battlefields"] = [look(b.strip()) for b in v.split(";")]
        elif k == "M": cur["main"] = counts(v)
for d in decks:
    ch = d["champion"]
    tot = sum(d["main"].values())
    if ch in d["main"] and tot >= 40:  # champion copy listed in the main deck
        d["main"][ch] -= 1
        if not d["main"][ch]: del d["main"][ch]
    d["name"] = d["legendSrc"].split(",")[0] + " – " + d["event"] + " (" + d["place"] + ")"
out = [{k: d[k] for k in ("name", "legend", "champion", "main", "runes", "battlefields", "event", "date", "players", "place", "player", "url")} for d in decks]
json.dump(out, open(os.path.join(D, "tournament_decks.json"), "w"), ensure_ascii=False, indent=0)
print(len(out), "decks; missing names:", sorted(miss))
for d in out: print(d["legend"], sum(d["main"].values()) + 1)
