import json, random, sys, tempfile, unittest, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from riftbound_sim.cards import load_pool, Card
from riftbound_sim.deck import random_deck, validate, load_deck
from riftbound_sim.engine import Game, VICTORY_SCORE
from riftbound_sim.ai import GreedyAgent, RandomAgent
from riftbound_sim.effects import profile

ROOT = pathlib.Path(__file__).resolve().parent.parent
POOL = load_pool(ROOT / "data" / "sample_pool.json")


def new_game(seed=1):
    rng = random.Random(seed)
    a, b = random_deck(POOL, rng), random_deck(POOL, rng)
    g = Game(a, b, GreedyAgent(), GreedyAgent(), seed=seed, first=0)
    g.setup()
    return g


class T(unittest.TestCase):
    def test_random_decks_are_legal(self):
        rng = random.Random(0)
        for _ in range(20):
            self.assertEqual(validate(random_deck(POOL, rng)), [])

    def test_illegal_deck_detected(self):
        d = random_deck(POOL, random.Random(1))
        d.main = d.main[:10] + [d.main[0]] * 4
        errs = validate(d)
        self.assertTrue(any("needs at least 40" in e for e in errs))
        self.assertTrue(any("copies" in e for e in errs))

    def test_setup(self):
        g = new_game()
        for p in g.players:
            self.assertEqual(len(p.hand), 4)
            self.assertEqual(len(p.library), 35)
        self.assertEqual(len(g.battlefields), 2)

    def test_tank_takes_damage_first(self):
        g = new_game()
        tank = g.spawn(1, POOL["Order Guardian"], 0)
        small = g.spawn(1, POOL["Order Recruit"], 0)
        Game.assign(3, [small, tank])
        self.assertEqual(tank.damage, 3)
        self.assertEqual(small.damage, 0)

    def test_final_point_restriction(self):
        g = new_game()
        p = g.players[0]
        p.points = VICTORY_SCORE - 1
        hand = len(p.hand)
        g.score(p, g.battlefields[0], "conquer")
        self.assertEqual(p.points, VICTORY_SCORE - 1)   # blocked
        self.assertEqual(len(p.hand), hand + 1)         # drew instead
        g.score(p, g.battlefields[1], "conquer")    # every battlefield now scored -> counts
        self.assertEqual(p.points, VICTORY_SCORE)

    def test_full_games_finish(self):
        for s in range(30):
            rng = random.Random(s)
            a, b = random_deck(POOL, rng), random_deck(POOL, rng)
            g = Game(a, b, GreedyAgent(), RandomAgent(), seed=s).run()
            self.assertIn(g.end_reason, ("victory points", "turn limit", "burn out (deck and trash empty)"))

    def test_keywords_parsed(self):
        self.assertTrue(profile(POOL["Fury Scout"]).accelerate)
        self.assertEqual(profile(POOL["Fury Raider"]).assault, 2)
        self.assertEqual(profile(POOL["Fury Bolt"]).timing, "action")
        self.assertEqual(profile(POOL["Fury Bolt"]).effects[0].kind, "damage")

    def test_riftcodex_format(self):
        card = {"id": "x", "name": "Jinx - Rebel", "riftbound_id": "ogn-202-298",
                "attributes": {"energy": 5, "might": 4, "power": 1},
                "classification": {"type": "Unit", "supertype": "Champion", "rarity": "Epic", "domain": ["Fury"]},
                "text": {"plain": "[Accelerate] When you play me, deal 2 to a unit.", "rich": ""},
                "tags": ["Jinx"], "metadata": {"signature": False}}
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump({"items": [card], "total": 1}, f)
        pool = load_pool(f.name)
        c = pool["Jinx - Rebel"]
        self.assertTrue(c.is_champion)
        self.assertEqual((c.energy, c.power, c.might, c.champion_tag), (5, 1, 4, "Jinx"))
        self.assertEqual(profile(c).effects[0].kind, "damage")


if __name__ == "__main__":
    unittest.main()
