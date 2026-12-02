"""Run many automated games and summarise the results."""
from __future__ import annotations

import argparse
import json
import random
import statistics
import sys
from collections import Counter
from pathlib import Path

from .ai import AGENTS
from .cards import load_pool
from .deck import Deck, load_deck, random_deck
from .effects import profile
from .engine import Game


def unsupported_text(decks: list[Deck]) -> dict[str, list[str]]:
    out = {}
    for d in decks:
        for c in [d.legend, d.champion, *d.main, *d.battlefields]:
            u = profile(c).unsupported
            if u:
                out[c.name] = u
    return out


def run_match(deck_a: Deck, deck_b: Deck, agent_a: str = "greedy", agent_b: str = "greedy",
              games: int = 100, seed: int = 0, log_first: bool = False) -> dict:
    rng = random.Random(seed)
    wins = Counter()
    first_wins = 0
    reasons = Counter()
    turns, pts = [], [[], []]
    log = []
    for i in range(games):
        g = Game(deck_a, deck_b, AGENTS[agent_a](), AGENTS[agent_b](),
                 seed=rng.randrange(1 << 30), first=i % 2, log=log_first and i == 0).run()
        if i == 0:
            log = g.lines
        wins[g.winner] += 1
        if g.winner == g.first:
            first_wins += 1
        reasons[g.end_reason] += 1
        turns.append(g.turn)
        for p in g.players:
            pts[p.idx].append(p.points)
    decided = games - wins[None]
    return {
        "games": games,
        "decks": [deck_a.name, deck_b.name],
        "agents": [agent_a, agent_b],
        "wins": [wins[0], wins[1]],
        "draws": wins[None],
        "win_rate": [round(wins[0] / games, 3), round(wins[1] / games, 3)],
        "first_player_win_rate": round(first_wins / decided, 3) if decided else None,
        "avg_turns": round(statistics.mean(turns), 1),
        "avg_points": [round(statistics.mean(x), 2) for x in pts],
        "end_reasons": dict(reasons),
        "unsupported_card_text": unsupported_text([deck_a, deck_b]),
        "log_first_game": log,
    }


def print_summary(r: dict, out=sys.stdout):
    w = out.write
    w(f"\n=== {r['games']} games: {r['decks'][0]} [{r['agents'][0]}] vs "
      f"{r['decks'][1]} [{r['agents'][1]}] ===\n")
    for i in range(2):
        w(f"  {r['decks'][i]:<32} wins {r['wins'][i]:>5}  ({r['win_rate'][i]*100:5.1f}%)  "
          f"avg points {r['avg_points'][i]}\n")
    w(f"  draws (turn limit)               {r['draws']}\n")
    w(f"  first player win rate            {r['first_player_win_rate']}\n")
    w(f"  average game length (turns)      {r['avg_turns']}\n")
    w(f"  end reasons                      {r['end_reasons']}\n")
    if r["unsupported_card_text"]:
        w(f"  cards with text the engine ignores: {len(r['unsupported_card_text'])}\n")
        for name, parts in list(r["unsupported_card_text"].items())[:15]:
            w(f"    - {name}: {' | '.join(parts)[:100]}\n")


def main(argv=None):
    ap = argparse.ArgumentParser(description="Automated Riftbound duel simulator")
    ap.add_argument("--pool", action="append", required=True,
                    help="card JSON (Riftcodex API dump or native); repeatable")
    ap.add_argument("--deck", action="append", default=[], help="deck JSON (give two)")
    ap.add_argument("--random-decks", action="store_true",
                    help="build two random legal decks from the pool")
    ap.add_argument("--agents", nargs=2, default=["greedy", "greedy"], choices=list(AGENTS))
    ap.add_argument("--games", type=int, default=200)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--log", action="store_true", help="print a play-by-play of the first game")
    ap.add_argument("--json", help="also write the summary to this file")
    ap.add_argument("--allow-illegal", action="store_true", help="run even if a deck is illegal")
    a = ap.parse_args(argv)

    pool = load_pool(*a.pool)
    rng = random.Random(a.seed)
    if a.random_decks:
        decks = [random_deck(pool, rng), random_deck(pool, rng)]
    elif len(a.deck) == 2:
        decks = [load_deck(p, pool) for p in a.deck]
    else:
        ap.error("give two --deck files or --random-decks")
    for d in decks:
        if d.errors:
            print(f"Deck '{d.name}' is NOT legal:", *d.errors, sep="\n  - ")
            if not a.allow_illegal:
                return 2
    r = run_match(decks[0], decks[1], *a.agents, games=a.games, seed=a.seed, log_first=a.log)
    if a.log:
        print("\n".join(r["log_first_game"]))
    print_summary(r)
    if a.json:
        Path(a.json).write_text(json.dumps({k: v for k, v in r.items() if k != "log_first_game"},
                                           indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
