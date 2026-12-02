"""Write random legal decks from a pool to deck JSON files (handy starting templates)."""
import json, random, sys, pathlib
from collections import Counter
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from riftbound_sim.cards import load_pool
from riftbound_sim.deck import random_deck

pool_path, out_dir, n = sys.argv[1], pathlib.Path(sys.argv[2]), int(sys.argv[3]) if len(sys.argv) > 3 else 2
pool, rng = load_pool(pool_path), random.Random(7)
legends = sorted({c.name: c for c in pool.values() if c.type == "Legend"}.values(), key=lambda c: c.name)
for leg in legends[:n]:
    d = random_deck(pool, rng, leg)
    js = {"name": f"{leg.champion_tag} sample", "legend": d.legend.name, "champion": d.champion.name,
          "main": dict(Counter(c.name for c in d.main)), "runes": dict(Counter(r.name for r in d.runes)),
          "battlefields": [b.name for b in d.battlefields]}
    p = out_dir / f"{leg.champion_tag.lower()}_sample.json"
    p.write_text(json.dumps(js, indent=2))
    print("wrote", p, "errors:", d.errors)
