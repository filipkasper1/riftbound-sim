"""Turns English card text into a small set of machine-usable effects.

The simulator does NOT understand arbitrary card text.  Anything it cannot
parse is recorded in `unsupported` so the run summary can list it.  Extend
PATTERNS to teach the engine new cards.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from functools import lru_cache

from .cards import Card


@dataclass(frozen=True)
class Effect:
    kind: str            # damage, damage_all_enemy, kill, stun, draw, buff, pump, channel, token, recall
    amount: int = 0
    trigger: str = "play"  # play (spell or "when you play me"), deathknell, conquer, hold


@dataclass
class Profile:
    accelerate: bool = False
    assault: int = 0
    shield: int = 0
    tank: bool = False
    ganking: bool = False
    deflect: bool = False
    hidden: bool = False
    temporary: bool = False
    timing: str = "normal"   # normal / action / reaction (spells)
    equip_bonus: int = 0     # gear that grants might when attached
    effects: list[Effect] = field(default_factory=list)
    unsupported: list[str] = field(default_factory=list)


NUM = r"(\d+|a|an|one|two|three|four)"
WORDNUM = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4}


def _n(s: str | None, default: int = 1) -> int:
    if not s:
        return default
    return int(s) if s.isdigit() else WORDNUM.get(s.lower(), default)


# (regex, builder) - applied to each sentence
PATTERNS: list[tuple[re.Pattern, callable]] = [
    (re.compile(rf"deal {NUM} (?:damage )?to all enemy units"), lambda m: Effect("damage_all_enemy", _n(m[1]))),
    (re.compile(rf"deal {NUM} (?:damage )?to (?:a|an|target) (?:enemy )?unit"), lambda m: Effect("damage", _n(m[1]))),
    (re.compile(r"kill (?:a|an|target) (?:enemy )?unit"), lambda m: Effect("kill")),
    (re.compile(r"stun (?:a|an|target) (?:enemy )?unit"), lambda m: Effect("stun")),
    (re.compile(rf"draw {NUM}"), lambda m: Effect("draw", _n(m[1]))),
    (re.compile(r"buff (?:a|an|target|me|another) ?(?:friendly )?(?:unit)?"), lambda m: Effect("buff", 1)),
    (re.compile(rf"give (?:a|an|target) (?:friendly )?unit \+(\d+) might this turn"), lambda m: Effect("pump", int(m[1]))),
    (re.compile(rf"channel {NUM} runes?"), lambda m: Effect("channel", _n(m[1]))),
    (re.compile(r"play (?:a|an|one|two|three|\d+) (\d+) might [\w ]*?unit tokens?"), lambda m: Effect("token", int(m[1]))),
    (re.compile(r"return (?:a|an|target) (?:enemy )?unit to (?:its owner's )?hand"), lambda m: Effect("bounce")),
    (re.compile(r"recall (?:a|an|target) (?:enemy )?unit"), lambda m: Effect("recall")),
]

KEYWORD_RES = {
    "accelerate": re.compile(r"\baccelerate\b"),
    "tank": re.compile(r"\btank\b"),
    "ganking": re.compile(r"\bganking\b"),
    "deflect": re.compile(r"\bdeflect\b"),
    "hidden": re.compile(r"\bhidden\b"),
    "temporary": re.compile(r"\btemporary\b"),
}
REMINDER = re.compile(r"\([^)]*\)")   # strip reminder text in parentheses


@lru_cache(maxsize=None)
def _profile_for(text: str, ctype: str) -> Profile:
    p = Profile()
    t = REMINDER.sub(" ", text or "").lower().replace("[", " ").replace("]", " ")
    for kw, rx in KEYWORD_RES.items():
        if rx.search(t):
            setattr(p, kw, True)
            t = rx.sub(" ", t, count=1)
    m = re.search(r"\bassault\s*(\d*)", t)
    if m:
        p.assault = int(m[1]) if m[1] else 1
        t = t.replace(m[0], " ", 1)
    m = re.search(r"\bshield\s*(\d*)", t)
    if m:
        p.shield = int(m[1]) if m[1] else 1
        t = t.replace(m[0], " ", 1)
    if re.search(r"\breaction\b", t):
        p.timing = "reaction"
        t = re.sub(r"\breaction\b", " ", t, count=1)
    elif re.search(r"\baction\b", t):
        p.timing = "action"
        t = re.sub(r"\baction\b", " ", t, count=1)
    if ctype == "Gear":
        m = re.search(r"\+(\d+) might", t)
        if m and "equip" in t:
            p.equip_bonus = int(m[1])
            return p
    for sentence in re.split(r"[.\n;]", t):
        s = sentence.strip(" ,:-—")
        if not s:
            continue
        trigger = "play"
        if s.startswith("deathknell"):
            trigger, s = "deathknell", s[len("deathknell"):].strip(" ,:-—")
        elif s.startswith("conquer"):
            trigger, s = "conquer", s[len("conquer"):].strip(" ,:-—")
        elif s.startswith("hold"):
            trigger, s = "hold", s[len("hold"):].strip(" ,:-—")
        found = False
        for rx, build in PATTERNS:
            m = rx.search(s)
            if m:
                e = build(m)
                p.effects.append(Effect(e.kind, e.amount, trigger))
                found = True
                break
        if not found and len(s) > 2 and s not in ("me", "when you play me", "equip", "unit", "might"):
            p.unsupported.append(s)
    return p


def profile(card: Card) -> Profile:
    return _profile_for(card.text, card.type)
