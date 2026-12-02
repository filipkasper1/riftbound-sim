"""Automated players."""
from __future__ import annotations

from typing import TYPE_CHECKING

from .cards import GEAR, SPELL, UNIT, Card
from .effects import Effect, profile

if TYPE_CHECKING:
    from .engine import Game, Player, Unit

BASE = -1
COMBAT_KINDS = {"damage", "kill", "stun", "pump", "buff", "recall", "bounce", "damage_all_enemy"}


def simulate(atk: list["Unit"], dfn: list["Unit"]) -> tuple[int, int]:
    """Predict survivors of a combat without mutating anything."""
    from .engine import Game
    state = {u.uid: u.damage for u in atk + dfn}
    try:
        Game.assign(sum(u.combat_might(True) for u in atk), dfn)
        Game.assign(sum(u.combat_might(False) for u in dfn), atk)
        a = sum(u.damage < max(1, u.might) for u in atk)
        d = sum(u.damage < max(1, u.might) for u in dfn)
    finally:
        for u in atk + dfn:
            u.damage = state[u.uid]
    return a, d


class Agent:
    name = "agent"

    def __init__(self, rng=None):
        self.rng = rng

    def mulligan(self, game: "Game", p: "Player") -> list[Card]:
        return []

    def main_phase(self, game: "Game", p: "Player"):
        pass

    def showdown_play(self, game: "Game", p: "Player", loc: int):
        return None

    def pick_enemy_target(self, game: "Game", p: "Player", e: Effect):
        enemies = game.units_of(game.opp(p.idx))
        if not enemies:
            return None
        if e.kind == "damage":
            killable = [u for u in enemies if u.lethal_needed <= e.amount]
            if killable:
                return max(killable, key=lambda u: (u.might, u.card.energy))
        return max(enemies, key=lambda u: (u.might, u.card.energy))

    def pick_friendly_target(self, game: "Game", p: "Player", e: Effect):
        mine = game.units_of(p.idx)
        if e.kind == "buff":
            mine = [u for u in mine if not u.buffed] or mine
        return max(mine, key=lambda u: u.might, default=None)


class RandomAgent(Agent):
    """Plays random affordable cards and makes random legal moves. Baseline."""
    name = "random"

    def main_phase(self, game, p):
        rng = game.rng
        for _ in range(20):
            cards = game.playable(p)
            if not cards or rng.random() < 0.15:
                break
            game.play_card(p, rng.choice(cards))
        ready = [u for u in game.units_of(p.idx, BASE) if not u.exhausted]
        for u in ready:
            if u in game.units and rng.random() < 0.7:
                game.move(p, [u], rng.randrange(len(game.battlefields)))


class GreedyAgent(Agent):
    """Heuristic player: develops the board, removes threats, attacks when it
    expects to win the combat, grabs empty battlefields and guards what it holds."""
    name = "greedy"

    # ---------------- mulligan
    def mulligan(self, game, p):
        expensive = sorted((c for c in p.hand if c.energy + c.power >= 5),
                           key=lambda c: -(c.energy + c.power))
        return expensive[:2]

    # ---------------- card evaluation
    def card_value(self, game, p, c: Card) -> tuple[float, "Unit | None"]:
        prof = profile(c)
        enemies = game.units_of(game.opp(p.idx))
        mine = game.units_of(p.idx)
        cost = c.energy + c.power
        if c.type == UNIT:
            return c.might + cost * 0.5 + (3 if c.is_champion else 0) + len(prof.effects), None
        if c.type == GEAR:
            if prof.equip_bonus:
                return (prof.equip_bonus + 0.5, None) if mine else (0, None)
            return 0.5, None
        # spells
        if prof.timing in ("action", "reaction") and any(
                e.kind in ("pump", "stun") for e in prof.effects):
            return 0, None   # keep combat tricks for showdowns
        best, target = 0.0, None
        for e in prof.effects:
            if e.kind == "damage":
                killable = [u for u in enemies if u.lethal_needed <= e.amount]
                if killable:
                    t = max(killable, key=lambda u: u.might + u.card.energy)
                    v = t.might + t.card.energy * 0.5
                    if v > best:
                        best, target = v, t
            elif e.kind == "kill" and enemies:
                t = max(enemies, key=lambda u: u.might + u.card.energy)
                v = t.might + t.card.energy * 0.5
                if v > best:
                    best, target = v, t
            elif e.kind == "damage_all_enemy":
                best += sum(u.might for u in enemies if u.lethal_needed <= e.amount)
            elif e.kind == "draw":
                best += 1.5 * e.amount
            elif e.kind == "channel":
                best += 1.0 * e.amount
            elif e.kind == "token":
                best += e.amount
            elif e.kind == "buff" and mine:
                best += 1
            elif e.kind in ("bounce", "recall") and enemies:
                best += 1
        return best, target

    # ---------------- main phase
    def main_phase(self, game, p):
        for _ in range(30):
            options = []
            for c in game.playable(p):
                v, t = self.card_value(game, p, c)
                if v > 0:
                    options.append((v, c, t))
            if not options:
                break
            v, c, t = max(options, key=lambda x: x[0])
            accel = c.type == UNIT and profile(c).accelerate and game.can_pay(p, c, True)
            game.play_card(p, c, t, accelerate=accel)
        self.plan_moves(game, p)

    def plan_moves(self, game, p):
        me, op = p.idx, game.opp(p.idx)
        bfs = sorted(game.battlefields, key=lambda b: (b.controller != op, b.controller == me))
        for bf in bfs:
            if bf.controller == me and not game.units_at(bf.idx):
                pass
            avail = sorted([u for u in game.units_of(me, BASE) if not u.exhausted],
                           key=lambda u: -u.combat_might(True))
            if not avail:
                return
            enemies = [u for u in game.units_at(bf.idx) if u.owner == op]
            if bf.controller == me:
                continue
            if not enemies:
                cheapest = min(avail, key=lambda u: u.might)
                game.move(p, [cheapest], bf.idx)
                continue
            group = []
            for u in avail:
                group.append(u)
                a, d = simulate(group, enemies)
                if a > 0 and d == 0:
                    break
            else:
                continue
            # trim: drop the weakest units that are not needed
            for u in sorted(group, key=lambda u: u.combat_might(True)):
                trial = [x for x in group if x is not u]
                if trial:
                    a, d = simulate(trial, enemies)
                    if a > 0 and d == 0:
                        group = trial
            game.move(p, group, bf.idx)
        # Guard: leftover ready units reinforce held battlefields facing the biggest threat.
        threat = sum(u.might for u in game.units_of(op, BASE))
        for bf in sorted(game.battlefields, key=lambda b: sum(
                u.might for u in game.units_at(b.idx) if u.owner == me)):
            if bf.controller != me:
                continue
            guard = sum(u.combat_might(False) for u in game.units_at(bf.idx) if u.owner == me)
            avail = sorted([u for u in game.units_of(me, BASE) if not u.exhausted],
                           key=lambda u: -u.might)
            send = []
            for u in avail:
                if guard >= threat:
                    break
                send.append(u)
                guard += u.combat_might(False)
            if send:
                game.move(p, send, bf.idx)

    # ---------------- showdown
    def outcome(self, game, p, loc) -> float:
        me = p.idx
        here = game.units_at(loc)
        mine = [u for u in here if u.owner == me]
        theirs = [u for u in here if u.owner != me]
        attacker_is_me = getattr(game, "_attacker", None) == me
        if attacker_is_me:
            a, d = simulate(mine, theirs)
            return (a > 0 and d == 0) * 5 + a - d
        a, d = simulate(theirs, mine)
        return (d > 0 and a == 0) * 5 + d - a

    def showdown_play(self, game, p, loc):
        cards = game.playable(p, "showdown")
        if not cards:
            return None
        base = self.outcome(game, p, loc)
        best, choice = 0.0, None
        here = game.units_at(loc)
        for c in cards:
            prof = profile(c)
            for e in prof.effects:
                if e.kind not in COMBAT_KINDS:
                    continue
                pool = [u for u in here if (u.owner == p.idx) == (e.kind in ("pump", "buff"))]
                for t in pool:
                    gain = self._try(game, p, loc, e, t) - base
                    if gain > best:
                        best, choice = gain, (c, t)
        return choice

    def _try(self, game, p, loc, e: Effect, t: "Unit") -> float:
        saved = (t.damage, t.stunned, t.temp_might, t.buffed, t.loc)
        if e.kind == "damage":
            t.damage += e.amount
        elif e.kind == "kill":
            t.damage += 10_000
        elif e.kind == "stun":
            t.stunned = True
        elif e.kind == "pump":
            t.temp_might += e.amount
        elif e.kind == "buff":
            t.buffed = True
        elif e.kind in ("recall", "bounce"):
            t.loc = BASE
        dead = t.damage >= max(1, t.might)
        if dead:
            t.loc = BASE
        v = self.outcome(game, p, loc)
        t.damage, t.stunned, t.temp_might, t.buffed, t.loc = saved
        return v


AGENTS = {"greedy": GreedyAgent, "random": RandomAgent}
