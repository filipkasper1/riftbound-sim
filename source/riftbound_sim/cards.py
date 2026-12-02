"""Card model and loaders.

Supports two input formats:
  * Riftcodex API JSON (https://api.riftcodex.com/cards) - either the paginated
    wrapper {"items": [...]} or a plain list of card objects.
  * The simulator's own compact JSON (see data/sample_pool.json).
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path

DOMAINS = ("Fury", "Calm", "Mind", "Body", "Chaos", "Order")

UNIT, SPELL, GEAR, LEGEND, BATTLEFIELD, RUNE = (
    "Unit", "Spell", "Gear", "Legend", "Battlefield", "Rune")


@dataclass
class Card:
    id: str
    name: str
    type: str                      # Unit / Spell / Gear / Legend / Battlefield / Rune
    domains: list[str] = field(default_factory=list)
    energy: int = 0                # generic cost
    power: int = 0                 # number of domain-power symbols in cost
    might: int = 0
    supertype: str | None = None   # Champion / Token / Signature ...
    signature: bool = False
    tags: list[str] = field(default_factory=list)
    text: str = ""

    @property
    def is_champion(self) -> bool:
        return (self.supertype or "").lower() == "champion"

    @property
    def champion_tag(self) -> str:
        """'Jinx - Rebel' -> 'Jinx'. Used to match legend/champion/signatures."""
        return re.split(r"\s*[-,]\s*", self.name, maxsplit=1)[0].strip()

    @property
    def base_name(self) -> str:
        """Name without printing variants like '(Alternate Art)'."""
        return re.sub(r"\s*\((Alternate Art|Overnumbered|Signature|Showcase)\)\s*$", "",
                      self.name).strip()


def _from_riftcodex(d: dict) -> Card:
    attrs = d.get("attributes") or {}
    cls = d.get("classification") or {}
    text = d.get("text") or {}
    meta = d.get("metadata") or {}
    ctype = (cls.get("type") or "").strip()
    # normalise type strings such as "Champion Unit"
    for t in (UNIT, SPELL, GEAR, LEGEND, BATTLEFIELD, RUNE):
        if t.lower() in ctype.lower():
            ctype = t
            break
    sup = cls.get("supertype")
    return Card(
        id=d.get("riftbound_id") or d.get("id") or d["name"],
        name=d["name"],
        type=ctype,
        domains=[x for x in (cls.get("domain") or []) if x],
        energy=attrs.get("energy") or 0,
        power=attrs.get("power") or 0,
        might=attrs.get("might") or 0,
        supertype=sup,
        signature=bool(meta.get("signature")) or (sup or "").lower() == "signature",
        tags=list(d.get("tags") or []),
        text=text.get("plain") or re.sub(r"<[^>]+>", " ", text.get("rich") or ""),
    )


def _from_native(d: dict) -> Card:
    return Card(
        id=d.get("id", d["name"]), name=d["name"], type=d["type"],
        domains=list(d.get("domains", [])), energy=d.get("energy", 0),
        power=d.get("power", 0), might=d.get("might", 0),
        supertype=d.get("supertype"), signature=d.get("signature", False),
        tags=list(d.get("tags", [])), text=d.get("text", ""))


def load_pool(*paths: str | Path) -> dict[str, Card]:
    """Load one or more card files into a name -> Card dict (first printing wins)."""
    pool: dict[str, Card] = {}
    for p in paths:
        raw = json.loads(Path(p).read_text(encoding="utf-8"))
        items = raw["items"] if isinstance(raw, dict) and "items" in raw else raw
        if isinstance(raw, dict) and "cards" in raw:
            items = raw["cards"]
        for d in items:
            card = _from_riftcodex(d) if "classification" in d else _from_native(d)
            pool.setdefault(card.base_name, card)
            pool.setdefault(card.id, card)
    return pool
