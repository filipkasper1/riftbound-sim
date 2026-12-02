"""Riftbound 1v1 (Duel) game engine.

Rules are modelled after the public Core Rules summary.  Every place where the
simulator had to guess is tagged with `RULE GUESS` - grep for it.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from .cards import GEAR, SPELL, UNIT, Card
from .deck import Deck
from .effects import Effect, profile

if TYPE_CHECKING:
    from .ai import Agent

VICTORY_SCORE = 8
STARTING_HAND = 4
MULLIGAN_MAX = 2
CHANNEL_PER_TURN = 2
MAX_TURNS = 80            # safety stop; game is a draw after this
BASE = -1                 # location id of a player's base


@dataclass
class Unit:
    card: Card
    owner: int
    loc: int = BASE
    exhausted: bool = True
    damage: int = 0
    buffed: bool = False
    temp_might: int = 0
    gear_might: int = 0
    stunned: bool = False
    uid: int = 0

    @property
    def prof(self):
        return profile(self.card)

    @property
    def might(self) -> int:
        return max(0, self.card.might + self.buffed + self.temp_might + self.gear_might)

    def combat_might(self, attacking: bool) -> int:
        if self.stunned:
            return 0
        bonus = self.prof.assault if attacking else self.prof.shield
        return self.might + bonus

    @property
    def lethal_needed(self) -> int:
        return max(1, self.might - self.damage)

    def __repr__(self):
        return f"{self.card.name}({self.might}{'/d' + str(self.damage) if self.damage else ''})"


@dataclass
class Rune:
    card: Card
    exhausted: bool = False

    @property
    def domain(self) -> str:
        return self.card.domains[0] if self.card.domains else ""


@dataclass
class Battlefield:
    card: Card
    idx: int
    controller: int | None = None


@dataclass
class Player:
    idx: int
    deck: Deck
    agent: "Agent"
    library: list[Card] = field(default_factory=list)
    rune_deck: list[Card] = field(default_factory=list)
    runes: list[Rune] = field(default_factory=list)
    hand: list[Card] = field(default_factory=list)
    trash: list[Card] = field(default_factory=list)
    champion_zone: Card | None = None
    points: int = 0
    scored: set[int] = field(default_factory=set)   # battlefields scored this turn
    burnouts: int = 0
    cards_played: int = 0

    @property
    def name(self) -> str:
        return f"P{self.idx + 1} ({self.deck.legend.name})"


class GameOver(Exception):
    pass


class Game:
    def __init__(self, deck_a: Deck, deck_b: Deck, agent_a: "Agent", agent_b: "Agent",
                 seed: int | None = None, first: int | None = None, log: bool = False):
        self.rng = random.Random(seed)
        self.players = [Player(0, deck_a, agent_a), Player(1, deck_b, agent_b)]
        self.units: list[Unit] = []
        self.turn = 0
        self.active = 0
        self.first = first if first is not None else self.rng.randrange(2)
        self.winner: int | None = None
        self._attacker: int | None = None
        self.end_reason = ""
        self.log_enabled = log
        self.lines: list[str] = []
        self._uid = 0
        self.stats = {"combats": 0, "conquers": [0, 0], "holds": [0, 0], "final_point_blocked": [0, 0]}
        # RULE GUESS: Duel battlefield selection - each player contributes one of
        # their three battlefields chosen at random (sources conflict: random vs secret pick).
        self.battlefields = [Battlefield(self.rng.choice(p.deck.battlefields), i)
                             for i, p in enumerate(self.players)]

    # ---------------------------------------------------------------- utils
    def log(self, msg: str):
        if self.log_enabled:
            self.lines.append(f"[T{self.turn} {self.players[self.active].name}] {msg}")

    def opp(self, p: int) -> int:
        return 1 - p

    def units_of(self, p: int, loc: int | None = None) -> list[Unit]:
        return [u for u in self.units if u.owner == p and (loc is None or u.loc == loc)]

    def units_at(self, loc: int) -> list[Unit]:
        return [u for u in self.units if u.loc == loc]

    # ---------------------------------------------------------------- setup
    def setup(self):
        for p in self.players:
            p.library = list(p.deck.main)
            p.rune_deck = list(p.deck.runes)
            self.rng.shuffle(p.library)
            self.rng.shuffle(p.rune_deck)
            p.champion_zone = p.deck.champion
            for _ in range(STARTING_HAND):
                self.draw(p, during_setup=True)
        for p in self.players:
            # Mulligan: set aside up to 2 cards, draw replacements, put the set-aside
            # cards on the bottom. RULE GUESS on exact ordering (sources are vague).
            back = p.agent.mulligan(self, p)[:MULLIGAN_MAX]
            for c in back:
                p.hand.remove(c)
            for _ in back:
                self.draw(p, during_setup=True)
            p.library.extend(back)

    # ---------------------------------------------------------------- draws
    def draw(self, p: Player, n: int = 1, during_setup: bool = False):
        for _ in range(n):
            if not p.library:
                self.burn_out(p)
                if not p.library:
                    return
            p.hand.append(p.library.pop())

    def burn_out(self, p: Player):
        # RULE GUESS: Burn Out = shuffle your trash into your main deck and the
        # opponent gains 1 point. If both deck and trash are empty the opponent wins.
        p.burnouts += 1
        o = self.players[self.opp(p.idx)]
        self.log(f"{p.name} burns out")
        o.points += 1
        if not p.trash:
            self.end(o.idx, "burn out (deck and trash empty)")
        p.library = p.trash
        p.trash = []
        self.rng.shuffle(p.library)

    def channel(self, p: Player, n: int):
        for _ in range(n):
            if p.rune_deck:
                p.runes.append(Rune(p.rune_deck.pop(0)))

    # ---------------------------------------------------------------- costs
    def cost_of(self, card: Card, accelerate: bool = False) -> tuple[int, int]:
        e, pw = card.energy, card.power
        if accelerate:
            e, pw = e + 1, pw + 1  # RULE GUESS: Accelerate costs 1 energy + 1 matching power
        return e, pw

    def can_pay(self, p: Player, card: Card, accelerate: bool = False) -> bool:
        e, pw = self.cost_of(card, accelerate)
        ready = sum(not r.exhausted for r in p.runes)
        doms = set(card.domains) or {r.domain for r in p.runes}
        matching = sum(r.domain in doms for r in p.runes)
        # RULE GUESS: a rune may be exhausted for energy AND then recycled for power.
        return ready >= e and matching >= pw

    def pay(self, p: Player, card: Card, accelerate: bool = False):
        e, pw = self.cost_of(card, accelerate)
        doms = set(card.domains) or {r.domain for r in p.runes}
        # Exhaust for energy, preferring runes that will NOT be recycled.
        ready = [r for r in p.runes if not r.exhausted]
        ready.sort(key=lambda r: r.domain in doms)
        for r in ready[:e]:
            r.exhausted = True
        # Recycle for power, preferring already-exhausted matching runes.
        matching = [r for r in p.runes if r.domain in doms]
        matching.sort(key=lambda r: not r.exhausted)
        for r in matching[:pw]:
            p.runes.remove(r)
            p.rune_deck.append(r.card)   # recycled to the bottom of the rune deck

    # ---------------------------------------------------------------- playing cards
    def playable(self, p: Player, timing: str = "main") -> list[Card]:
        cands = list(p.hand)
        if p.champion_zone and timing == "main":
            cands.append(p.champion_zone)
        out = []
        for c in cands:
            if timing != "main":
                if c.type != SPELL or profile(c).timing not in ("action", "reaction"):
                    continue
            if self.can_pay(p, c):
                out.append(c)
        return out

    def play_card(self, p: Player, card: Card, target: Unit | None = None,
                  accelerate: bool = False, dest: int = BASE):
        self.pay(p, card, accelerate)
        if card is p.champion_zone:
            p.champion_zone = None
        else:
            p.hand.remove(card)
        p.cards_played += 1
        prof = profile(card)
        if card.type == UNIT:
            u = self.spawn(p.idx, card, dest, exhausted=not accelerate)
            self.log(f"plays {card.name} ({u.might} might){' accelerated' if accelerate else ''}"
                     f"{' at ' + self.battlefields[dest].card.name if dest != BASE else ''}")
            self.resolve(p, prof.effects, "play", target, source=u)
        elif card.type == GEAR:
            if prof.equip_bonus:
                # RULE GUESS: equipment attaches immediately and for free to a chosen unit.
                holder = target or max(self.units_of(p.idx), key=lambda u: u.might, default=None)
                if holder:
                    holder.gear_might += prof.equip_bonus
                    self.log(f"equips {card.name} to {holder.card.name}")
                else:
                    p.trash.append(card)
            else:
                self.log(f"plays gear {card.name}")
        else:
            self.log(f"casts {card.name}{' on ' + repr(target) if target else ''}")
            self.resolve(p, prof.effects, "play", target)
            p.trash.append(card)
        self.cleanup()

    def spawn(self, owner: int, card: Card, loc: int, exhausted: bool = True) -> Unit:
        self._uid += 1
        u = Unit(card, owner, loc, exhausted=exhausted, uid=self._uid)
        self.units.append(u)
        return u

    def resolve(self, p: Player, effects: list[Effect], trigger: str,
                target: Unit | None = None, source: Unit | None = None):
        o = self.opp(p.idx)
        for e in effects:
            if e.trigger != trigger:
                continue
            tgt = target if target in self.units else None
            if e.kind in ("damage", "kill", "stun", "bounce", "recall") and tgt is None:
                tgt = p.agent.pick_enemy_target(self, p, e)
            if e.kind in ("buff", "pump") and tgt is None:
                tgt = source if (source and e.kind == "buff" and not source.buffed) else \
                    p.agent.pick_friendly_target(self, p, e)
            if e.kind == "damage" and tgt:
                tgt.damage += e.amount
            elif e.kind == "damage_all_enemy":
                for u in self.units_of(o):
                    u.damage += e.amount
            elif e.kind == "kill" and tgt:
                tgt.damage += 10_000
            elif e.kind == "stun" and tgt:
                tgt.stunned = True
            elif e.kind == "draw":
                self.draw(p, e.amount)
            elif e.kind == "buff" and tgt:
                tgt.buffed = True
            elif e.kind == "pump" and tgt:
                tgt.temp_might += e.amount
            elif e.kind == "channel":
                self.channel(p, e.amount)
                for r in p.runes[-e.amount:]:
                    r.exhausted = True   # RULE GUESS: runes channelled by effects enter exhausted
            elif e.kind == "token":
                self.spawn(p.idx, Card(id="token", name="Token", type=UNIT, might=e.amount,
                                       supertype="Token"), BASE)
            elif e.kind == "bounce" and tgt:
                self.units.remove(tgt)
                if tgt.card.supertype != "Token":
                    self.players[tgt.owner].hand.append(tgt.card)
            elif e.kind == "recall" and tgt:
                tgt.loc = BASE

    # ---------------------------------------------------------------- cleanup / death
    def cleanup(self):
        changed = True
        while changed:
            changed = False
            dead = [u for u in self.units if u.damage >= max(1, u.might)]
            for u in dead:
                self.units.remove(u)
                owner = self.players[u.owner]
                if u.card.supertype != "Token":
                    owner.trash.append(u.card)
                self.log(f"{u.card.name} dies")
                self.resolve(owner, u.prof.effects, "deathknell")
                changed = True
        # Control is lost if the controller has no units there (and nobody else does).
        for bf in self.battlefields:
            here = {u.owner for u in self.units_at(bf.idx)}
            if bf.controller is not None and bf.controller not in here and not here:
                bf.controller = None
        self.check_win()

    def check_win(self):
        a, b = self.players
        for p, o in ((a, b), (b, a)):
            if p.points >= VICTORY_SCORE and p.points > o.points:
                self.end(p.idx, "victory points")

    def end(self, winner: int | None, reason: str):
        self.winner, self.end_reason = winner, reason
        raise GameOver

    # ---------------------------------------------------------------- scoring
    def score(self, p: Player, bf: Battlefield, how: str):
        if bf.idx in p.scored:
            return
        p.scored.add(bf.idx)
        if how == "conquer" and p.points + 1 >= VICTORY_SCORE:
            others = {b.idx for b in self.battlefields} - {bf.idx}
            if not others <= p.scored:
                # Final Point restriction: draw a card instead of the winning point.
                self.stats["final_point_blocked"][p.idx] += 1
                self.log(f"conquers {bf.card.name} but final point is blocked -> draws")
                self.draw(p)
                return
        p.points += 1
        self.stats["conquers" if how == "conquer" else "holds"][p.idx] += 1
        self.log(f"{how}s {bf.card.name} -> {p.points} pts")
        bf_prof = profile(bf.card)
        self.resolve(p, bf_prof.effects, how)

    # ---------------------------------------------------------------- movement & combat
    def move(self, p: Player, units: list[Unit], dest: int):
        if not units:
            return
        for u in units:
            u.exhausted = True
            u.loc = dest
        if dest == BASE:
            self.log(f"moves {units} to base")
            return
        bf = self.battlefields[dest]
        self.log(f"moves {units} to {bf.card.name}")
        enemies = [u for u in self.units_at(dest) if u.owner != p.idx]
        if enemies:
            self.combat(p.idx, dest)
        elif bf.controller != p.idx:
            # RULE GUESS: the showdown on an empty battlefield is skipped (no responses).
            bf.controller = p.idx
            self.score(p, bf, "conquer")
        self.cleanup()

    def combat(self, attacker: int, loc: int):
        self.stats["combats"] += 1
        defender = self.opp(attacker)
        bf = self.battlefields[loc]
        self._attacker = attacker
        self.showdown(attacker, defender, loc)
        atk = [u for u in self.units_at(loc) if u.owner == attacker]
        dfn = [u for u in self.units_at(loc) if u.owner == defender]
        a_dmg = sum(u.combat_might(True) for u in atk)
        d_dmg = sum(u.combat_might(False) for u in dfn)
        self.assign(a_dmg, dfn)
        self.assign(d_dmg, atk)
        self.log(f"combat at {bf.card.name}: {atk} ({a_dmg}) vs {dfn} ({d_dmg})")
        self.cleanup_units_only()
        atk = [u for u in self.units_at(loc) if u.owner == attacker]
        dfn = [u for u in self.units_at(loc) if u.owner == defender]
        for u in atk + dfn:
            u.damage = 0
        if atk and not dfn:
            bf.controller = attacker
            self.score(self.players[attacker], bf, "conquer")
        elif dfn and not atk:
            if bf.controller != defender:
                bf.controller = defender
                self.score(self.players[defender], bf, "conquer")
        elif atk and dfn:
            # RULE GUESS: if both sides survive, attackers are recalled to base.
            for u in atk:
                u.loc = BASE
        else:
            bf.controller = None

    def cleanup_units_only(self):
        for u in [u for u in self.units if u.damage >= max(1, u.might)]:
            self.units.remove(u)
            owner = self.players[u.owner]
            if u.card.supertype != "Token":
                owner.trash.append(u.card)
            self.log(f"{u.card.name} dies in combat")
            self.resolve(owner, u.prof.effects, "deathknell")

    @staticmethod
    def assign(total: int, targets: list[Unit]):
        """Assign lethal damage in order: Tanks first, then cheapest-to-kill."""
        order = sorted(targets, key=lambda u: (not u.prof.tank, u.lethal_needed))
        for i, u in enumerate(order):
            if total <= 0:
                break
            amt = total if i == len(order) - 1 else min(total, u.lethal_needed)
            u.damage += amt
            total -= amt

    def showdown(self, attacker: int, defender: int, loc: int):
        """Players alternate Action/Reaction spells, attacker first, until both pass."""
        passes, cur = 0, attacker
        while passes < 2:
            p = self.players[cur]
            choice = p.agent.showdown_play(self, p, loc)
            if choice:
                card, target = choice
                self.play_card(p, card, target)
                passes = 0
            else:
                passes += 1
            cur = self.opp(cur)

    # ---------------------------------------------------------------- turn structure
    def run(self) -> "Game":
        try:
            self.setup()
            self.active = self.first
            while True:
                self.turn += 1
                if self.turn > MAX_TURNS:
                    self.end(None, "turn limit")
                self.take_turn(self.players[self.active])
                self.active = self.opp(self.active)
        except GameOver:
            pass
        return self

    def take_turn(self, p: Player):
        p.scored = set()
        # Awaken
        for r in p.runes:
            r.exhausted = False
        for u in self.units_of(p.idx):
            u.exhausted = False
        for u in [u for u in self.units_of(p.idx) if u.prof.temporary and u.uid]:
            # Temporary units die at the start of their controller's turn.
            u.damage = 10_000
        self.cleanup()
        # Beginning: hold scoring
        for bf in self.battlefields:
            if bf.controller == p.idx:
                self.score(p, bf, "hold")
        self.cleanup()
        # Channel (second player gets +1 on their first turn)
        extra = 1 if (self.turn == 2) else 0
        self.channel(p, CHANNEL_PER_TURN + extra)
        # Draw
        self.draw(p)
        self.cleanup()
        # Main phase
        p.agent.main_phase(self, p)
        # Ending: clear damage, temporary effects, stuns
        for u in self.units:
            u.damage = 0
            u.temp_might = 0
            u.stunned = False
        self.cleanup()
