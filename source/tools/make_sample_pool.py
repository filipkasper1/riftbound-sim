"""Generates data/sample_pool.json: an INVENTED placeholder pool (not real cards)
used only to exercise the engine until the real card list is imported."""
import json, pathlib
D = ["Fury", "Calm", "Mind", "Body", "Chaos", "Order"]
cards = []
def add(name, type, dom, e=0, p=0, m=0, text="", sup=None, sig=False):
    cards.append(dict(name=name, type=type, domains=dom, energy=e, power=p, might=m,
                      text=text, supertype=sup, signature=sig))
for d in D:
    add(f"{d} Recruit", "Unit", [d], 1, 0, 1)
    add(f"{d} Scout", "Unit", [d], 2, 0, 2, "[Accelerate]")
    add(f"{d} Soldier", "Unit", [d], 2, 1, 3)
    add(f"{d} Guardian", "Unit", [d], 3, 0, 3, "[Tank] [Shield]")
    add(f"{d} Raider", "Unit", [d], 3, 1, 3, "[Assault 2]")
    add(f"{d} Veteran", "Unit", [d], 4, 1, 5)
    add(f"{d} Colossus", "Unit", [d], 6, 1, 7, "[Tank]")
    add(f"{d} Martyr", "Unit", [d], 2, 0, 2, "[Deathknell] — Draw 1.")
    add(f"{d} Bolt", "Spell", [d], 2, 0, 0, "[Action] Deal 3 to a unit.")
    add(f"{d} Surge", "Spell", [d], 1, 0, 0, "[Reaction] Give a unit +2 might this turn.")
    add(f"{d} Insight", "Spell", [d], 3, 0, 0, "Draw 2.")
    add(f"{d} Blade", "Gear", [d], 2, 0, 0, "Equip — +2 might.")
add("Ruin", "Spell", ["Chaos"], 4, 1, 0, "Kill a unit.")
add("Firestorm", "Spell", ["Fury"], 5, 1, 0, "Deal 2 to all enemy units.")
add("Daze", "Spell", ["Calm"], 1, 0, 0, "[Reaction] Stun a unit.")
add("Growth", "Spell", ["Body"], 2, 0, 0, "Channel 1 rune.")
legends = [("Ember", ["Fury", "Chaos"]), ("Warden", ["Body", "Order"]),
           ("Tide", ["Mind", "Calm"]), ("Gale", ["Chaos", "Mind"])]
for n, doms in legends:
    add(f"{n} - Legend", "Legend", doms)
    add(f"{n} - Champion", "Unit", [doms[0]], 4, 1, 5, "[Assault 1]", sup="Champion")
    add(f"{n} - Signature Trick", "Spell", [doms[1]], 2, 0, 0, "[Action] Deal 4 to a unit.", sig=True)
for b in ["Sunken Ruins", "Windy Pass", "Old Forge", "Glass Lake", "Ashen Field", "Quiet Grove"]:
    add(b, "Battlefield", [], text="")
add("Ashen Field", "Battlefield", [])
cards = [c for i, c in enumerate(cards) if c["name"] not in {x["name"] for x in cards[:i]}]
for c in cards:
    c["id"] = "sample-" + c["name"].lower().replace(" ", "-")
out = pathlib.Path(__file__).resolve().parent.parent / "data" / "sample_pool.json"
out.write_text(json.dumps({"note": "INVENTED placeholder cards, not real Riftbound cards", "cards": cards}, indent=1))
print(len(cards), "cards ->", out)
