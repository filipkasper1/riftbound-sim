"""Deck lists, legality checks and random legal deck building from any pool."""
from __future__ import annotations

import json
import random
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

from .cards import BATTLEFIELD, GEAR, LEGEND, RUNE, SPELL, UNIT, Card

MAIN_MIN = 40
RUNE_COUNT = 12
BATTLEFIELD_COUNT = 3
COPY_LIMIT = 3
SIGNATURE_LIMIT = 3


@dataclass
class Deck:
    name: str
    legend: Card
    champion: Card                      # chosen champion (starts in Champion Zone)
    main: list[Card]                    # other main-deck cards (champion NOT included)
    runes: list[Card]
    battlefields: list[Card]
    errors: list[str] = field(default_factory=list)

    @property
    def identity(self) -> set[str]:
        return set(self.legend.domains)


def rune_card(domain: str) -> Card:
    return Card(id=f"rune-{domain.lower()}", name=f"{domain} Rune", type=RUNE, domains=[domain])


def _lookup(pool: dict[str, Card], name: str) -> Card:
    if name in pool:
        return pool[name]
    low = {k.lower(): v for k, v in pool.items()}
    if name.lower() in low:
        return low[name.lower()]
    if name.lower().endswith(" rune"):
        return rune_card(name.split()[0].capitalize())
    raise KeyError(f"Card not found in pool: {name!r}")


def load_deck(path: str | Path, pool: dict[str, Card]) -> Deck:
    """Deck JSON: {"name", "legend", "champion", "main": {name: count},
    "runes": {name: count}, "battlefields": [names]}"""
    d = json.loads(Path(path).read_text(encoding="utf-8"))
    main = [_lookup(pool, n) for n, c in d["main"].items() for _ in range(c)]
    runes = [_lookup(pool, n) for n, c in d["runes"].items() for _ in range(c)]
    deck = Deck(d.get("name", Path(path).stem), _lookup(pool, d["legend"]),
                _lookup(pool, d["champion"]), main, runes,
                [_lookup(pool, n) for n in d["battlefields"]])
    deck.errors = validate(deck)
    return deck


def validate(deck: Deck) -> list[str]:
    e: list[str] = []
    ident = deck.identity
    tag = deck.legend.champion_tag
    if deck.legend.type != LEGEND:
        e.append(f"{deck.legend.name} is not a Legend")
    if not deck.champion.is_champion or deck.champion.champion_tag != tag:
        e.append(f"Chosen champion {deck.champion.name} must be a champion unit of {tag}")
    total = len(deck.main) + 1
    if total < MAIN_MIN:
        e.append(f"Main deck has {total} cards, needs at least {MAIN_MIN}")
    counts = Counter(c.base_name for c in deck.main) + Counter([deck.champion.base_name])
    for n, c in counts.items():
        if c > COPY_LIMIT:
            e.append(f"{c} copies of {n} (limit {COPY_LIMIT})")
    sigs = [c for c in deck.main if c.signature]
    if len(sigs) > SIGNATURE_LIMIT:
        e.append(f"{len(sigs)} signature cards (limit {SIGNATURE_LIMIT})")
    for c in sigs:
        if c.champion_tag != tag:
            e.append(f"Signature card {c.name} does not match legend {tag}")
    for c in deck.main + [deck.champion]:
        if c.type in (LEGEND, BATTLEFIELD, RUNE):
            e.append(f"{c.name} ({c.type}) cannot be in the main deck")
        if not set(c.domains) <= ident:
            e.append(f"{c.name} {c.domains} is outside domain identity {sorted(ident)}")
    if len(deck.runes) != RUNE_COUNT:
        e.append(f"Rune deck has {len(deck.runes)} runes, needs exactly {RUNE_COUNT}")
    for r in deck.runes:
        if not set(r.domains) <= ident:
            e.append(f"Rune {r.name} outside domain identity")
    if len(deck.battlefields) != BATTLEFIELD_COUNT:
        e.append(f"{len(deck.battlefields)} battlefields, needs {BATTLEFIELD_COUNT}")
    if len({b.base_name for b in deck.battlefields}) != len(deck.battlefields):
        e.append("Duplicate battlefields")
    return e


def random_deck(pool: dict[str, Card], rng: random.Random, legend: Card | None = None) -> Deck:
    """Build a random but legal deck from whatever cards are in the pool."""
    cards = list({id(c): c for c in pool.values()}.values())
    legends = [c for c in cards if c.type == LEGEND and any(
        x.is_champion and x.champion_tag == c.champion_tag and set(x.domains) <= set(c.domains)
        for x in cards)]
    if not legends:
        raise ValueError("Pool has no legend with a matching champion unit")
    legend = legend or rng.choice(legends)
    ident, tag = set(legend.domains), legend.champion_tag
    champs = [c for c in cards if c.is_champion and c.champion_tag == tag and set(c.domains) <= ident]
    champion = rng.choice(champs)
    playable = [c for c in cards if c.type in (UNIT, SPELL, GEAR) and set(c.domains) <= ident
                and (c.supertype or "").lower() != "token"
                and (not c.signature or c.champion_tag == tag)]
    rng.shuffle(playable)
    main: list[Card] = []
    counts = Counter({champion.base_name: 1})
    sig = 0
    # prefer cheaper cards slightly so the curve is sane
    playable.sort(key=lambda c: (c.energy + c.power) + rng.random() * 4)
    while len(main) < MAIN_MIN - 1:
        progress = False
        for c in playable:
            if len(main) >= MAIN_MIN - 1:
                break
            if counts[c.base_name] >= COPY_LIMIT or (c.signature and sig >= SIGNATURE_LIMIT):
                continue
            main.append(c)
            counts[c.base_name] += 1
            sig += c.signature
            progress = True
        if not progress:
            raise ValueError(f"Not enough legal cards in pool for a {tag} deck")
    doms = sorted(ident)
    runes = [rune_card(doms[i % len(doms)]) for i in range(RUNE_COUNT)]
    bfs = [c for c in cards if c.type == BATTLEFIELD]
    rng.shuffle(bfs)
    seen, chosen = set(), []
    for b in bfs:
        if b.base_name not in seen:
            seen.add(b.base_name)
            chosen.append(b)
        if len(chosen) == BATTLEFIELD_COUNT:
            break
    while len(chosen) < BATTLEFIELD_COUNT:   # pool without battlefields: use blank ones
        chosen.append(Card(id=f"bf-blank-{len(chosen)}", name=f"Blank Battlefield {len(chosen)+1}", type=BATTLEFIELD))
    deck = Deck(f"Random {legend.name}", legend, champion, main, runes, chosen)
    deck.errors = validate(deck)
    return deck
