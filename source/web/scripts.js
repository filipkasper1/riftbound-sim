// Riftbound card scripts: hand-written behaviour for card texts the generic parser in engine.js can't read.
// Each entry: RB.script(name, { play / <trigger>: async (g, p, x) => ..., tgt, val, abilities, prof, cost, canPlay, full }).
// x = { t: chosen target unit, src: the unit with the ability, card, trigger, paid, shown, legion }.
// full: true drops whatever the parser read and the script does the whole text (keywords stay parsed).
"use strict";
(function (RB) {
  const S = RB.script, BASE = -1, maxBy = RB.maxBy;
  const atBf = (u) => u.loc !== BASE;
  const tag = (c, t) => (c.tags || []).some((x) => x.toLowerCase() === t.toLowerCase());
  const dom = (c, d) => (c.domains || []).includes(d);
  const val = (u) => u.might * 10 + (u.card.energy || 0);
  // The play's own target if it fits, otherwise a choice.
  const pick = async (g, p, x, cands, o = {}) => (x.t && cands.includes(x.t) ? x.t : await g.choose(p, cands, { source: x.src, ...o }));
  const enemyAt = (g, p, f = () => true) => g.foes(p).filter((u) => f(u) && !u.untgt);
  const anyAt = (g, p, f = () => true) => g.units.filter((u) => f(u) && (u.owner === p.idx || (!u.untgt)));
  const enemyFirst = (p, k) => (u) => (u.owner !== p.idx ? 1000 : 0) + bestKill(k)(u) / 100;
  const killable = (k) => (u) => u.lethal <= k;
  const bestKill = (k) => (u) => (u.lethal <= k ? 1000 : 0) + val(u);
  const hasEquip = (g, p) => g.allGear(p.idx).filter((c) => RB.profile(c).equip != null);
  const battlefieldOpt = async (g, p, title, list = g.battlefields, def = 0) => {
    if (!list.length) return null;
    const i = await g.option(p, title, list.map((b) => b.card.name), Math.min(def, list.length - 1));
    return list[i];
  };
  const opp = (g, p) => g.players[g.opp(p.idx)];
  const readyOf = async (g, p, k) => { // "ready up to N units, gear, and/or runes"
    const units = g.mine(p).filter((u) => u.exhausted).sort((a, b) => b.might - a.might);
    const first = await g.option(p, `Ready up to ${k}: what first?`, ["Units", "Runes"], units.length ? 0 : 1);
    let left = k;
    const doUnits = () => { for (const u of units) if (left > 0) { u.exhausted = false; left--; } };
    const doRunes = () => { for (const r of p.runes) if (left > 0 && r.exhausted) { r.exhausted = false; left--; } };
    if (first === 0) { doUnits(); doRunes(); } else { doRunes(); doUnits(); }
    for (const c of p.gearExh.keys()) while (left > 0 && (p.gearExh.get(c) || 0) > 0) { p.gearExh.set(c, p.gearExh.get(c) - 1); left--; }
  };
  const lookPick = async (g, p, k, test, title) => { // look at the top k, may reveal a matching card and draw it, recycle the rest
    const top = g.top(p, k), ok = top.filter(test);
    const [c] = ok.length ? await g.pickCards(p, ok, { min: 0, max: 1, title }) : [];
    if (c) { g.takeFromDeck(p, c); p.hand.push(c); g.log(`${g.pname(p)} takes ${c.name} from the deck`, "play", { p: p.idx }); }
    g.recycleCards(p, top.filter((x) => x !== c));
  };
  const splitDamage = async (g, p, total, cands, src) => { // damage split among units, one chosen at a time
    let left = total; const kills = [];
    while (left > 0) {
      const c = cands.filter((u) => g.units.includes(u) && u.damage < Math.max(1, u.might));
      if (!c.length) break;
      const u = await g.choose(p, c, { score: bestKill(left), optional: p.agent.human, label: `damage (${left} left)`, source: src });
      if (!u) break;
      const amt = Math.min(left, u.lethal); g.dmg(u, amt); left -= amt;
      if (u.damage >= Math.max(1, u.might)) kills.push(u);
    }
    return kills;
  };

  // ------------------------------------------------------------------ spells A–F
  S("Acceleration Gate", { full: true, val: 2, play: async (g, p) => readyOf(g, p, 4) });
  S("Acceptable Losses", { full: true, val: (g, p) => g.allGear(g.opp(p.idx)).length - g.allGear(p.idx).length + 0.5, play: async (g, p) => {
    for (const q of [p, opp(g, p)]) { const gs = g.allGear(q.idx); if (!gs.length) continue; const [c] = await g.pickCards(q, gs, { min: 1, max: 1, title: "Destroy one of your gear", def: [...gs].sort((a, b) => (a.energy + a.power) - (b.energy + b.power)) }); if (c) await g.killGear(c); }
  } });
  S("Against the Odds", { full: true, tgt: "friendly", val: 1, play: async (g, p, x) => {
    const u = await pick(g, p, x, g.mine(p).filter(atBf), { score: (u) => g.foes(p, u.loc).length });
    if (u) u.temp += 2 * g.foes(p, u.loc).length;
  } });
  S("Alpha Strike", { full: true, tgt: "friendly", val: 3, play: async (g, p, x) => {
    const u = await pick(g, p, x, g.mine(p), { score: (u) => u.might });
    if (!u) return;
    const kills = await splitDamage(g, p, u.might, enemyAt(g, p, atBf), u);
    await g.cleanup();
    if (kills.length) { p.xp += kills.length; g.log(`${g.pname(p)} gains ${kills.length} XP`, "play", { p: p.idx }); }
  } });
  S("Angle Shot", { full: true, val: 1, play: async (g, p) => {
    const eq = g.allGear().filter((c) => RB.profile(c).equip != null);
    if (eq.length) {
      const [c] = await g.pickCards(p, eq, { min: 0, max: 1, title: "Choose equipment to move or detach", def: [] });
      if (c) {
        const owner = g.gearOwner(c), holder = g.units.find((u) => (u.equipment || []).includes(c));
        const i = await g.option(p, `${c.name}: what to do?`, holder ? ["Detach", "Move to another unit"] : ["Attach to a unit"], 0);
        if (holder && i === 0) { g.removeGear(c); g.players[owner].gear.push(c); }
        else { const t = await g.choose(p, g.unitsOf(owner).filter((u) => u !== holder), { label: "holder" }); if (t) { g.removeGear(c); g.players[owner].gear.push(c); g.attach(g.players[owner], c, t, "Angle Shot"); } }
      }
    }
    g.draw(p, 1);
  } });
  S("Arcane Shift", { full: true, val: 3, play: async (g, p) => {
    const u = await g.choose(p, g.mine(p), { score: (u) => -u.might, label: "banish and play again" });
    if (u) { const loc = u.loc, c = u.card, o = g.players[u.owner]; g.banishU(u); if (!c.isToken) { o.banished.splice(o.banished.lastIndexOf(c), 1); await g.playFree(o, c, loc); } }
    const t = await g.choose(p, enemyAt(g, p, atBf), { score: bestKill(3), label: "damage 3" });
    if (t) g.dmg(t, 3);
    g._banishSelf = true;
  } });
  S("Arise!", { full: true, val: (g, p) => hasEquip(g, p).length * 2, play: async (g, p) => {
    const n0 = hasEquip(g, p).length, at = n0 ? await g.tokLoc(p, 2, "Sand Soldier", n0) : 0; const made = hasEquip(g, p).map(() => g.token(p, 2, "Sand Soldier", at));
    made.slice(0, 2).forEach((u) => (u.exhausted = false));
  } });
  S("Blind Fury", { full: true, val: 3, play: async (g, p) => {
    const o = opp(g, p), c = o.library[o.library.length - 1];
    if (!c) return;
    o.library.pop();
    g.log(`${g.pname(o)} reveals ${c.name}`, "play", { p: o.idx });
    await g.playFree(p, c, null, { noTrash: false });
  } });
  S("Blood Money", { full: true, tgt: "any", val: (g, p) => (g.units.some((u) => u.owner !== p.idx && u.loc !== BASE && u.might <= 2) ? 2 : 0), play: async (g, p, x) => {
    const u = await pick(g, p, x, g.units.filter((u) => atBf(u) && u.might <= 2 && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx ? 100 : 0) + u.might });
    if (!u) return;
    const enemy = u.owner !== p.idx; g.killU(u); await g.cleanup();
    for (let i = 0; i < (enemy ? 1 : 2); i++) g.gainGold(p, false);
  } });
  S("Bone Skewer", { full: true, val: 2, play: async (g, p) => {
    const bf = g._restrictLoc != null ? g.battlefields[g._restrictLoc] : await battlefieldOpt(g, p, "Choose a battlefield", g.battlefields, g.battlefields.findIndex((b) => b.controller === p.idx));
    const o = opp(g, p), us = o.hand.filter((c) => c.type === "Unit");
    g.log(`${g.pname(o)} reveals their hand: ${o.hand.map((c) => c.name).join(", ") || "empty"}`, "play", { p: o.idx });
    const [c] = us.length ? await g.pickCards(p, us, { min: 0, max: 1, title: "Choose an enemy unit", def: [...us].sort((a, b) => a.might - b.might) }) : [];
    if (!c || !bf) return;
    o.hand.splice(o.hand.indexOf(c), 1);
    const u = await g.playFree(o, c, bf.idx);
    if (u && g.units.includes(u)) u.stunned = true;
  } });
  S("Brawl", { full: true, tgt: "any", val: 1, play: async (g, p, x) => { const u = await pick(g, p, x, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }); if (u) u.tk.assault = (u.tk.assault || 0) + u.might; } });
  S("Bullet Time", { full: true, val: (g, p) => (g.foes(p).some(atBf) ? 2 : 0), play: async (g, p) => {
    const bfs = g.battlefields.filter((b) => g.foes(p, b.idx).length);
    const bf = await battlefieldOpt(g, p, "Battlefield", bfs, 0);
    if (!bf) return;
    let max = 0; while (g.canPay(p, { energy: 0, power: max + 1, domains: [], use: "spell" })) max++;
    const k = await g.option(p, "How much Power to pay?", Array.from({ length: max + 1 }, (_, i) => String(i)), Math.min(max, Math.max(...g.foes(p, bf.idx).map((u) => u.lethal))));
    if (!k) return;
    g.pay(p, { energy: 0, power: k, domains: [], use: "spell" });
    g.foes(p, bf.idx).forEach((u) => g.dmg(u, k));
  } });
  S("Burn Away", { full: true, val: 2, play: async (g, p) => {
    const us = anyAt(g, p, (u) => u.might <= 3), gs = g.allGear();
    const i = us.length && gs.length ? await g.option(p, "Banish:", ["A unit", "Gear"], us.some((u) => u.owner !== p.idx) || !gs.some((c) => g.gearOwner(c) !== p.idx) ? 0 : 1) : us.length ? 0 : 1;
    if (i === 0) { const u = await g.choose(p, us, { score: (u) => (u.owner !== p.idx ? 100 : 0) + val(u) }); g.banishU(u); }
    else if (gs.length) { const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Banish a gear (yours or an enemy's)", def: [...gs].sort((a, b) => (g.gearOwner(a) === p.idx) - (g.gearOwner(b) === p.idx)) }); if (c) { const q = g.removeGear(c); if (q) q.banished.push(c); } }
    g.burn(p, 2);
  } });
  S("Bushwhack", { full: true, val: 1.5, play: async (g, p) => { p.readyTurn = g.turn; g.gainGold(p, false); } });
  S("Call to Battle", { full: true, val: 1, play: async (g, p) => {
    const mineBf = g.battlefields.filter((b) => b.controller === p.idx);
    const u = await g.choose(p, g.mine(p), { score: (u) => u.might, label: "move" });
    const bf = await battlefieldOpt(g, p, "To which of your battlefields?", mineBf, 0);
    if (!u || !bf) return;
    await g.moveBy(p, u, bf.idx);
    const o = opp(g, p), v = await g.choose(o, g.mine(o).filter((x) => x.loc !== bf.idx), { score: (x) => -x.might, label: "move to this battlefield" });
    if (v) await g.moveBy(o, v, bf.idx);
  } });
  S("Call to Glory", { full: true, tgt: "any", val: 1, cost: (g, p, c) => (g.mine(p).some((u) => u.buffed) ? c.energy : 0), play: async (g, p, x) => {
    const b = g.mine(p).find((u) => u.buffed); if (b) await g.spendBuff(b); // the buff paid for it
    const u = await pick(g, p, x, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }); if (u) u.temp += 3;
  } });
  S("Cataclysm", { full: true, val: 2, play: async (g, p) => {
    opp(g, p).noSpells = g.turn;
    const dests = g.battlefields.filter((b) => g.foes(p, b.idx).length);
    const u = await g.choose(p, g.mine(p), { score: (u) => u.might, label: "move" });
    const bf = await battlefieldOpt(g, p, "To which enemy battlefield?", dests, 0);
    if (u && bf) await g.moveBy(p, u, bf.idx);
  } });
  S("Cataclysmic Duel", { full: true, val: (g, p) => g.foes(p).length - g.mine(p).length, play: async (g, p) => {
    const keep = [];
    for (const q of [p, opp(g, p)]) keep.push(await g.choose(q, g.mine(q), { score: val, label: "stays" }));
    for (const u of [...g.units]) if (!keep.includes(u)) g.killU(u);
  } });
  S("Challenge", { full: true, tgt: "friendly", val: 2, play: async (g, p, x) => {
    const a = await pick(g, p, x, g.mine(p), { score: (u) => u.might });
    const b = await g.choose(p, enemyAt(g, p), { score: (u) => (a && a.might >= u.lethal ? 1000 : 0) - u.might, label: "opponent" });
    g.duel(a, b);
  } });
  S("Chronobreak", { full: true, val: 0.5, play: async (g, p) => {
    let max = 0; while (max < g.mine(p).length && g.canPay(p, { energy: 0, power: max + 1, domains: [], use: "spell" })) max++;
    const k = await g.option(p, "How much Power to pay (that many units return)?", Array.from({ length: max + 1 }, (_, i) => String(i)), Math.min(max, g.mine(p).filter((u) => u.damage || u.exhausted).length));
    if (!k) return;
    g.pay(p, { energy: 0, power: k, domains: [], use: "spell" });
    for (let i = 0; i < k; i++) {
      const u = await g.choose(p, g.mine(p).filter((v) => !v._chrono), { score: (v) => v.damage + (v.exhausted ? 5 : 0), label: "banish and play again" });
      if (!u) break;
      const loc = u.loc, c = u.card, o = g.players[u.owner]; g.banishU(u);
      if (!c.isToken) { o.banished.splice(o.banished.lastIndexOf(c), 1); const nu = await g.playFree(o, c, loc); if (nu) nu._chrono = true; }
    }
  } });
  S("Clash of Giants", { full: true, val: 2, play: async (g, p) => {
    const a = await g.choose(p, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might, label: "first unit" });
    const b = await g.choose(p, g.units.filter((u) => u !== a && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx && a && a.might >= u.lethal ? 1000 : 0) + val(u), label: "second unit" });
    g.duel(a, b);
  } });
  S("Combat Experience", { full: true, tgt: "any", val: 1, play: async (g, p, x) => { const u = await pick(g, p, x, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }); if (u) u.temp += p.xp >= 6 ? 3 : 1; } });
  S("Command: Attack", { full: true, val: 2, play: async (g, p) => {
    const dg = []; for (const b of g.battlefields) for (const d of b.gear) if (d.owner === p.idx) dg.push([b, d]);
    const i = await g.option(p, "Choose a mode", ["Move your Deploy gear to a battlefield", "Look at 5 cards and take a gear"], dg.length ? 0 : 1);
    if (i === 0 && dg.length) {
      const [c] = await g.pickCards(p, dg.map((x) => x[1].card), { min: 1, max: 1, title: "Which gear?" });
      const from = dg.find((x) => x[1].card === c); const to = await battlefieldOpt(g, p, "Where to?", g.battlefields.filter((b) => b !== from[0]), 0);
      if (to) { from[0].gear.splice(from[0].gear.indexOf(from[1]), 1); to.gear.push(from[1]); }
    } else await lookPick(g, p, 5, (c) => c.type === "Gear", "Take a gear (optional)");
  } });
  S("Concentrate", { full: true, val: 3, cost: (g, p) => (p.xp >= 11 ? 4 : p.xp >= 6 ? 2 : 0), play: async (g, p) => g.draw(p, 2) });
  S("Confront", { full: true, val: 1.5, play: async (g, p) => { p.readyTurn = g.turn; g.draw(p, 1); } });
  S("Conscription", { full: true, val: 4, play: async (g, p) => {
    let any = false;
    if (p.xp >= 5 && await g.yes(p, "Spend 5 XP? Then you may take control of any enemy unit at a battlefield.", true)) { p.xp -= 5; any = true; }
    const u = await g.choose(p, enemyAt(g, p, (u) => atBf(u) && (any || u.might <= 3)), { score: val, label: "take control" });
    g.takeControl(p, u, { exhaust: true, recall: true });
  } });
  S("Consuming Curse", { full: true, tgt: "enemy", val: 2, play: async (g, p, x) => {
    const k = 2 + p.trash.filter((c) => c.baseName === "Consuming Curse").length;
    const u = await pick(g, p, x, g.units.filter((u) => atBf(u) && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx ? 100 : 0) + bestKill(k)(u) / 100 });
    g.dmg(u, k);
  } });
  S("Convergent Mutation", { full: true, tgt: "friendly", val: 1, play: async (g, p, x) => {
    const u = await pick(g, p, x, g.mine(p), { score: (u) => -u.might });
    const o = u && await g.choose(p, g.mine(p).filter((v) => v !== u), { score: (v) => v.might, label: "Might template" });
    if (u && o && o.might > u.might) u.temp += o.might - u.might;
  } });
  S("Counter Strike", { full: true, tgt: "any", val: 1, play: async (g, p, x) => { const u = await pick(g, p, x, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }); if (u) u.prevent = true; g.draw(p, 1); } });
  S("Crescent Strike", { full: true, val: 3, play: async (g, p) => {
    const t = await g.choose(p, enemyAt(g, p, atBf), { score: bestKill(4), label: "4 damage" });
    if (!t) return;
    g.dmg(t, 4); g.foes(p, t.loc).filter((u) => u !== t).forEach((u) => g.dmg(u, 1));
  } });
  S("Cull the Weak", { full: true, val: (g, p) => (g.foes(p).length ? 1 : 0) - (g.mine(p).length ? 0.5 : 0), play: async (g, p) => {
    for (const q of [p, opp(g, p)]) { const u = await g.choose(q, g.mine(q), { score: (u) => -val(u), label: "kill one of your units" }); g.killU(u); }
  } });
  const curtainModes = [
    ["Draw 1", async (g, p) => g.draw(p, 1)],
    ["2 damage to a unit at a battlefield", async (g, p) => g.dmg(await g.choose(p, g.units.filter((u) => atBf(u) && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx ? 100 : 0) + bestKill(2)(u) / 100, label: "2 damage" }), 2)],
    ["3 damage to a unit in a base", async (g, p) => g.dmg(await g.choose(p, g.units.filter((u) => !atBf(u) && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx ? 100 : 0) + bestKill(3)(u) / 100, label: "3 damage" }), 3)],
    ["-4 Might to a unit at a battlefield", async (g, p) => { const u = await g.choose(p, g.units.filter((u) => atBf(u) && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx ? 100 : 0) + u.might, label: "-4 Might" }); if (u) u.temp -= 4; }],
  ];
  S("Curtain Call", { full: true, val: 2.5, prof: { repeat: null }, play: async (g, p) => {
    const used = new Set();
    const one = async () => {
      const left = curtainModes.map((m, i) => i).filter((i) => !used.has(i));
      const best = left.find((i) => (i === 1 && g.foes(p).some(atBf)) || (i === 2 && g.foes(p).some((u) => !atBf(u))) || (i === 3 && g.foes(p).some(atBf))) ?? left[0];
      const k = await g.option(p, "Curtain Call: choose a mode", left.map((i) => curtainModes[i][0]), left.indexOf(best));
      used.add(left[k]); await curtainModes[left[k]][1](g, p);
    };
    await one();
    for (const c of [{ energy: 1, power: 0 }, { energy: 0, power: 1 }, { energy: 1, power: 1 }]) {
      const cost = { ...c, domains: [], use: "spell" };
      if (!g.canPay(p, cost) || !await g.yes(p, `Repeat for ${c.energy ? c.energy + " Energy" : ""}${c.energy && c.power ? " + " : ""}${c.power ? c.power + " Power" : ""}?`, true)) break;
      g.pay(p, cost); await one();
    }
  } });
  S("Dancing Grenade", { full: true, tgt: "any", val: 2, play: async (g, p, x) => {
    let caster = p, times = 0, first = true;
    for (let i = 0; i < 8; i++) {
      const u = first ? await pick(g, caster, x, g.units, { score: (u) => (u.owner !== caster.idx ? 100 : 0) + bestKill(2)(u) / 100 }) : await g.choose(caster, g.units, { score: (u) => (u.owner !== caster.idx ? 100 : 0) + bestKill(2 + times)(u) / 100, label: `damage ${2 + times}` });
      if (!u) break;
      g.dmg(u, 2 + times); times++; first = false;
      const q = g.players[u.owner]; await g.cleanup();
      const c = { energy: 0, power: 1, domains: [], use: "spell" };
      if (!g.canPay(q, c) || !await g.yes(q, `Dancing Grenade: pay 1 Power and throw it again (${2 + times} damage)?`, g.foes(q).length > 0)) break;
      g.pay(q, c); caster = q;
    }
  } });
  S("Deadly Flourish", { full: true, tgt: "enemy", val: 2.5, play: async (g, p, x) => {
    const u = await pick(g, p, x, enemyAt(g, p), { score: bestKill(3) });
    if (!u) return;
    const turn = g.turn; u.onDie = (gg) => { if (gg.turn === turn) gg.gainGold(p, false); };
    g.dmg(u, 3);
  } });
  S("Death from Below", { full: true, tgt: "any", val: 3, play: async (g, p, x) => {
    const u = await pick(g, p, x, g.units.filter((u) => atBf(u) && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx ? 100 : 0) + val(u) / 100 });
    if (!u) return;
    const small = u.might <= 3; g.killU(u);
    if (small && x.card) (g.extraFlow ||= new Map()).set(x.card, { energy: 0, power: 1, domains: [] });
  } });
  S("Deathgrip", { full: true, val: 1, canPlay: (g, p) => g.mine(p).length >= 2, play: async (g, p) => {
    const k = await g.choose(p, g.mine(p), { score: (u) => -val(u), label: "kill" });
    const o = k && await g.choose(p, g.mine(p).filter((u) => u !== k), { score: (u) => u.might, label: "+Might" });
    if (k && o) { o.temp += k.might; g.killU(k); }
    g.draw(p, 1);
  } });
  S("Decree of Discord", { full: true, val: (g, p) => (g.foes(p).some((u) => dom(u.card, "Order")) ? 2 : 0), play: async (g, p) => {
    let left = 5;
    for (;;) {
      const c = enemyAt(g, p, (u) => dom(u.card, "Order") && u.might <= left);
      const u = await g.choose(p, c, { score: val, optional: p.agent.human, label: `to hand (limit ${left})` });
      if (!u) break; left -= u.might; g.bounceU(u);
    }
  } });
  S("Decree of Focus", { full: true, val: 0, play: async (g, p) => {
    const c = g.mine(p).filter((u) => (g.showdownLoc === u.loc && g.foes(p, u.loc).some((e) => dom(e.card, "Fury"))) || g.chain.some((it) => it.p !== p.idx && dom(it.card, "Fury") && it.target === u));
    const u = await g.choose(p, c, { score: (u) => u.might }); if (u) u.temp += 4;
  } });
  S("Decree of Insight", { full: true, tgt: "enemy", val: 1.5, play: async (g, p, x) => { const u = await pick(g, p, x, g.foes(p).filter((u) => dom(u.card, "Body")), { score: val }); if (u) u.temp -= 5; } });
  S("Decree of Rage", { full: true, tgt: "enemy", val: 2, prof: { uncounterable: true }, play: async (g, p, x) => { const u = await pick(g, p, x, enemyAt(g, p, (u) => dom(u.card, "Calm")), { score: bestKill(4) }); g.dmg(u, 4); } });
  S("Decree of Strength", { full: true, val: 1, play: async (g, p) => {
    const o = opp(g, p), ms = o.hand.filter((c) => dom(c, "Mind"));
    g.log(`${g.pname(o)} reveals their hand: ${o.hand.map((c) => c.name).join(", ") || "empty"}`, "play", { p: o.idx });
    const [c] = ms.length ? await g.pickCards(p, ms, { min: 1, max: 1, title: "Mind card to put back" }) : [];
    if (c) { o.hand.splice(o.hand.indexOf(c), 1); o.library.unshift(c); }
  } });
  S("Decree of Unity", { full: true, val: 2, play: async (g, p) => {
    const us = enemyAt(g, p, (u) => dom(u.card, "Chaos")), gs = g.allGear(g.opp(p.idx)).filter((c) => dom(c, "Chaos"));
    const i = us.length && gs.length ? await g.option(p, "Kill:", ["A unit", "Gear"], 0) : us.length ? 0 : 1;
    if (i === 0) g.killU(await g.choose(p, us, { score: val })); else if (gs.length) { const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Destroy gear" }); if (c) await g.killGear(c); }
  } });
  S("Defiant Dance", { full: true, val: 1.5, play: async (g, p) => {
    const a = await g.choose(p, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might, label: "+2 Might" });
    const b = await g.choose(p, g.units.filter((u) => u !== a && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx ? 100 : 0) + u.might, label: "-2 Might" });
    if (a) a.temp += 2; if (b) b.temp -= 2;
  } });
  S("Demon Shade", { full: true, tgt: "friendly", val: 2, play: async (g, p, x) => {
    const u = await pick(g, p, x, g.mine(p), { score: (u) => u.might }); if (!u) return;
    const open = g.battlefields.filter((b) => b.controller === null && !g.unitsAt(b.idx).length);
    const i = await g.option(p, "Choose a mode", ["Move to an open battlefield", "Ganking this turn (when there are no open battlefields)"], open.length ? 0 : 1);
    if (i === 0) { const bf = await battlefieldOpt(g, p, "Which battlefield?", open); if (bf) await g.moveBy(p, u, bf.idx); }
    else if (!open.length) u.tk.ganking = true;
  } });
  S("Disposal Order", { full: true, val: 1.5, play: async (g, p) => {
    const o = opp(g, p);
    const i = await g.option(p, "Choose a mode", ["Put up to 3 cards from the opponent's trash into their deck", "Draw 1"], o.trash.some((c) => RB.profile(c).flow) ? 0 : 1);
    if (i === 0) { const cs = await g.pickCards(p, [...o.trash], { min: 0, max: 3, title: "Cards to put back" }); for (const c of cs) { o.trash.splice(o.trash.indexOf(c), 1); o.library.unshift(c); } }
    else g.draw(p, 1);
  } });
  S("Divine Judgment", { full: true, val: (g, p) => g.foes(p).length - g.mine(p).length, play: async (g, p) => {
    for (const q of [p, opp(g, p)]) {
      const keepU = []; for (let i = 0; i < 2; i++) { const u = await g.choose(q, g.mine(q).filter((v) => !keepU.includes(v)), { score: val, label: "keep" }); if (u) keepU.push(u); }
      for (const u of g.mine(q).filter((v) => !keepU.includes(v))) { g.units.splice(g.units.indexOf(u), 1); if (!u.card.isToken) q.library.unshift(u.card); if (u.equipment) q.gear.push(...u.equipment); }
      const keepG = await g.pickCards(q, [...q.gear], { min: Math.min(2, q.gear.length), max: 2, title: "Keep 2 gear" });
      for (const c of [...q.gear]) if (!keepG.includes(c)) { q.gear.splice(q.gear.indexOf(c), 1); if (!c.isToken) q.library.unshift(c); }
      const runes = q.runes.slice(2); q.runes = q.runes.slice(0, 2); for (const r of runes) q.runeDeck.push(r.card);
      const keepH = await g.pickCards(q, [...q.hand], { min: Math.min(2, q.hand.length), max: 2, title: "Keep 2 cards in hand" });
      for (const c of [...q.hand]) if (!keepH.includes(c)) { q.hand.splice(q.hand.indexOf(c), 1); q.library.unshift(c); }
    }
  } });
  S("Dominus", { full: true, tgt: "friendly", val: 2, play: async (g, p, x) => {
    const u = await pick(g, p, x, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might });
    if (!u) return;
    u.temp += u.might;
    (u.tkAbil ||= []).push({ energy: 0, power: 2, domains: [], exhaust: false, sacrifice: false, xp: 0, timing: "normal", text: "{Rainbow}{Rainbow}: Ready me.", effects: [{ kind: "ready_self", amount: 0, trigger: "act" }] });
  } });
  S("Double Trouble", { full: true, val: 1.5, play: async (g, p) => lookPick(g, p, 3, (c) => c.type === "Unit", "Take a unit (optional)") });
  S("Downwell", { full: true, val: (g, p) => g.foes(p).length - g.mine(p).length, play: async (g, p) => {
    for (const u of [...g.units]) g.bounceU(u);
    for (const q of g.players) { for (const c of [...q.gear]) if (!c.isToken) q.hand.push(c); q.gear = []; q.gearExh = new Map(); }
    for (const b of g.battlefields) { for (const d of b.gear) if (!d.card.isToken) g.players[d.owner].hand.push(d.card); b.gear = []; }
  } });
  S("Drag Under", { full: true, tgt: "any", val: 3, cost: (g, p, c) => (!p.hand.includes(c) && p.championZone !== c ? 2 : 0), play: async (g, p, x) => {
    g.killU(await pick(g, p, x, g.units.filter((u) => atBf(u) && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx ? 100 : 0) + val(u) / 100 }));
  } });
  S("Dragon Form", { full: true, tgt: "any", val: 1, play: async (g, p, x) => { const u = await pick(g, p, x, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) - u.card.might }); if (u) u.temp += 5 - u.card.might; } });
  S("Dragon's Rage", { full: true, tgt: "enemy", val: 2, play: async (g, p, x) => {
    const u = await pick(g, p, x, enemyAt(g, p), { score: val }); if (!u) return;
    const dest = await p.agent.enemyDest(g, p, u);
    if (dest != null && dest !== u.loc) await g.moveBy(g.players[u.owner], u, dest);
    const v = await g.choose(p, enemyAt(g, p, (e) => e !== u && e.loc === u.loc), { score: (e) => -e.might, label: "second unit" });
    g.duel(u, v);
  } });
  S("Emperor's Divide", { full: true, val: 0.5, play: async (g, p) => {
    const bf = await battlefieldOpt(g, p, "From which battlefield?", g.battlefields.filter((b) => g.mine(p, b.idx).length), 0); if (!bf) return;
    for (;;) { const u = await g.choose(p, g.mine(p, bf.idx), { optional: true, def: g.mine(p, bf.idx)[0] || null, label: "to base" }); if (!u) break; u.loc = BASE; }
  } });
  S("En Garde", { full: true, tgt: "friendly", val: 1, play: async (g, p, x) => { const u = await pick(g, p, x, g.mine(p), { score: (u) => u.might }); if (u) u.temp += 1 + (g.mine(p, u.loc).length === 1 ? 1 : 0); } });
  S("Existential Dread", { full: true, val: 1, play: async (g, p) => {
    const u = await g.choose(p, enemyAt(g, p, (u) => g.attacker !== p.idx && g.showdownLoc === u.loc), { score: val });
    if (!u) return; if (u.stunned) g.bounceU(u); else u.stunned = true;
  } });
  S("Facebreaker", { full: true, val: 1.5, play: async (g, p) => {
    const a = await g.choose(p, g.mine(p).filter((u) => atBf(u) && g.foes(p, u.loc).length), { score: (u) => -u.might, label: "stun your unit" });
    const b = a && await g.choose(p, enemyAt(g, p, (u) => u.loc === a.loc), { score: val, label: "stun an enemy" });
    if (a && b) { a.stunned = true; b.stunned = true; }
  } });
  S("Factory Recall", { full: true, val: (g, p) => (g.allGear(g.opp(p.idx)).length ? 1.5 : 0), play: async (g, p) => {
    const gs = g.allGear(); const [c] = gs.length ? await g.pickCards(p, gs, { min: 1, max: 1, title: "Gear to hand", def: g.allGear(g.opp(p.idx)) }) : [];
    if (c) { const q = g.removeGear(c); if (q && !c.isToken) q.hand.push(c); }
  } });
  S("Fading Memories", { full: true, val: 1.5, play: async (g, p) => {
    const us = anyAt(g, p, atBf), gs = g.allGear();
    const i = us.length && gs.length ? await g.option(p, "Temporary for:", ["A unit at a battlefield", "A gear"], us.some((u) => u.owner !== p.idx) || !gs.some((c) => g.gearOwner(c) !== p.idx) ? 0 : 1) : us.length ? 0 : 1;
    if (i === 0) { const u = await g.choose(p, us, { score: (u) => (u.owner !== p.idx ? 100 : 0) + val(u) }); if (u) u.temporary = true; }
    else if (gs.length) { const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "A gear gets Temporary (yours or an enemy's)", def: [...gs].sort((a, b) => (g.gearOwner(a) === p.idx) - (g.gearOwner(b) === p.idx)) }); if (c) (g.tempGear ||= []).push({ card: c, owner: g.gearOwner(c) }); }
  } });
  S("Find Your Center", { full: true, val: 2, cost: (g, p) => (g.players[g.opp(p.idx)].points >= 5 ? 2 : 0), play: async (g, p) => { g.draw(p, 1); await g.fx(p, "channel", 1, null, { exhausted: true }); } });
  S("Flurry of Feathers", { full: true, val: 3, play: async (g, p) => {
    const tg = g.counterTargets(p, {});
    const i = await g.option(p, "Choose a mode", ["Counter a spell", "Four Bird tokens with Deflect"], tg.length ? 0 : 1);
    if (i === 0 && tg.length) { const it = tg[tg.length - 1]; it.countered = true; g.log(`${g.pname(p)} counters ${it.card.name}`, "spell", { p: p.idx }); }
    else { const at = await g.tokLoc(p, 1, "Bird", 4); for (let k = 0; k < 4; k++) g.token(p, 1, "Bird", at, false, { deflect: true }); }
  } });

  // ------------------------------------------------------------------ shared: Bomb tokens, playing cards from elsewhere
  const BOMB_TEXT = "[Deploy] / [Deathknell][>] Deal 2 to an enemy unit here and kill all other Bombs you control here.";
  const bomb = (g, p, loc) => { const c = RB.makeCard({ name: "Bomb", type: "Gear", supertype: "Token", text: BOMB_TEXT }); g.battlefields[loc].gear.push({ card: c, owner: p.idx }); g.log(`${g.pname(p)} puts a Bomb at ${g.battlefields[loc].card.name}`, "play", { p: p.idx, loc }); return c; };
  const bombSpot = async (g, p) => (await battlefieldOpt(g, p, "Which battlefield for the Bomb?", g.battlefields, Math.max(0, g.battlefields.findIndex((b) => g.foes(p, b.idx).length)))).idx;
  S("Bomb", { full: true, deathknell: async (g, p) => {
    const loc = g._restrictLoc; if (loc == null) return;
    const u = await g.choose(p, g.foes(p, loc), { score: bestKill(2), label: "Bomb: 2 damage" }); g.dmg(u, 2);
    for (const d of [...g.battlefields[loc].gear]) if (d.owner === p.idx && d.card.name === "Bomb") { g.battlefields[loc].gear.splice(g.battlefields[loc].gear.indexOf(d), 1); }
  } });
  // Play a card from hand (or put in hand from elsewhere first) with its Energy cost reduced; returns true if played.
  const playCut = async (g, p, card, cut, loc = BASE) => {
    g._costCut = { card, energy: cut };
    try { if (!g.canPay(p, card)) return false; return await g.playCard(p, card, null, false, loc, {}); } finally { g._costCut = null; }
  };
  const unitScore = (c) => c.might + c.energy + c.power;

  // ------------------------------------------------------------------ spells F–R
  S("For Demacia!", { full: true, val: 1.5, play: async (g, p) => { const bf = await battlefieldOpt(g, p, "Which battlefield?", g.battlefields.filter((b) => g.mine(p, b.idx).length), 0); if (bf) g.mine(p, bf.idx).forEach((u) => (u.tk.shield = (u.tk.shield || 0) + 2)); } });
  S("Forbidden Technique", { full: true, tgt: "any", val: 1, prof: { trashPlay: { when: (g, p, c) => c.energy >= 7, cost: { energy: 1, power: 2, domains: ["Fury"] } } }, play: async (g, p, x) => { const u = await pick(g, p, x, g.units.filter((u) => u.exhausted), { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }); if (u) u.exhausted = false; } });
  S("Fox-Fire", { full: true, val: 2.5, play: async (g, p) => {
    const bf = g._restrictLoc != null ? g.battlefields[g._restrictLoc] : await battlefieldOpt(g, p, "Which battlefield?", g.battlefields.filter((b) => g.foes(p, b.idx).length), 0);
    if (!bf) return; let left = 4;
    for (;;) { const u = await g.choose(p, g.units.filter((u) => u.loc === bf.idx && u.might <= left && !u._ff && (u.owner === p.idx || !u.untgt)), { optional: true, def: maxBy(g.foes(p, bf.idx).filter((u) => u.might <= left && !u._ff), val), label: `kill (limit ${left})` }); if (!u) break; u._ff = true; left -= u.might; g.killU(u); }
  } });
  S("Friendship", { full: true, tgt: "any", val: 1, play: async (g, p, x) => { const k = ["Bird", "Cat", "Dog", "Poro"].filter((t) => g.mine(p).some((u) => tag(u.card, t))).length; const u = await pick(g, p, x, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }); if (u) u.temp += k; } });
  S("Gentlemen's Duel", { full: true, tgt: "friendly", val: 2.5, play: async (g, p, x) => { const a = await pick(g, p, x, g.mine(p), { score: (u) => u.might }); if (!a) return; a.temp += 3; const b = await g.choose(p, enemyAt(g, p), { score: (u) => (a.might >= u.lethal ? 1000 : 0) + val(u), label: "opponent" }); g.duel(a, b); } });
  S("Get Excited!", { full: true, val: (g, p) => (p.hand.length > 1 ? 2 : 0), play: async (g, p) => {
    if (!p.hand.length) return;
    const [c] = await g.pickCards(p, [...p.hand], { min: 1, max: 1, title: "Discard a card (its cost = damage)", def: [...p.hand].sort((a, b) => b.energy - a.energy) });
    p.hand.splice(p.hand.indexOf(c), 1); p.trash.push(c);
    const u = await g.choose(p, g.units.filter((u) => atBf(u) && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx ? 100 : 0) + bestKill(c.energy)(u) / 100, label: `${c.energy} damage` }); g.dmg(u, c.energy);
  } });
  S("Grim Resolve", { full: true, tgt: "friendly", val: 1.5, play: async (g, p, x) => { const u = await pick(g, p, x, g.mine(p), { score: (u) => u.might }); if (!u) return; u.temp += 3; (u.tkHooks ||= {}).win = (gg) => { p.xp += 2; gg.log(`${gg.pname(p)} gains 2 XP`, "play", { p: p.idx }); }; } });
  S("Guerilla Warfare", { full: true, val: 1.5, play: async (g, p) => { const hs = p.trash.filter((c) => RB.profile(c).hidden); const cs = await g.pickCards(p, hs, { min: 0, max: 2, title: "Up to 2 Hidden cards to hand" }); for (const c of cs) { p.trash.splice(p.trash.indexOf(c), 1); p.hand.push(c); } p.freeHideTurn = g.turn; } });
  S("Guttural Roar", { full: true, tgt: "any", val: 1, play: async (g, p, x) => { const u = await pick(g, p, x, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }); if (u) u.temp += u.empowered ? 4 : 2; } });
  S("Heedless Resurrection", { full: true, val: 1, canPlay: (g, p) => g.mine(p).length > 0, play: async (g, p) => {
    const k = await g.choose(p, g.mine(p), { score: (u) => -val(u), label: "kill (cost)" }); if (!k) return;
    const e = k.card.energy, pw = k.card.power; g.killU(k); await g.cleanup();
    const cs = p.trash.filter((c) => c.type === "Unit" && c.energy <= e && c.power <= pw && c !== k.card);
    const [c] = cs.length ? await g.pickCards(p, cs, { min: 1, max: 1, title: "Play a unit from your trash" }) : [];
    if (c) { p.trash.splice(p.trash.indexOf(c), 1); await g.playFree(p, c, null); }
  } });
  S("Here to Help", { full: true, val: 1.5, play: async (g, p) => {
    const locs = g.battlefields.filter((b) => b.controller === p.idx).map((b) => b.idx); if (!locs.length) return;
    const cs = p.hand.filter((c) => c.type === "Unit" && (g._costCut = { card: c, energy: 3 }, g.canPay(p, c))); g._costCut = null;
    const [c] = cs.length ? await g.pickCards(p, cs, { min: 0, max: 1, title: "Play a unit for 3 less to your battlefield", def: [...cs].sort((a, b) => unitScore(b) - unitScore(a)) }) : [];
    if (c) await playCut(g, p, c, 3, g._restrictLoc != null && locs.includes(g._restrictLoc) ? g._restrictLoc : locs[0]);
  } });
  S("Hexplosive Minefield", { full: true, val: 0.5, play: async (g, p) => {
    let k = 0; for (const b of g.battlefields) for (const d of [...b.gear]) if (d.owner === p.idx && d.card.name === "Bomb" && await g.yes(p, `Destroy the Bomb at ${b.card.name}?`, true)) { b.gear.splice(b.gear.indexOf(d), 1); const sv = g._restrictLoc; g._restrictLoc = b.idx; await g.resolve(p, RB.profile(d.card).effects, "deathknell"); g._restrictLoc = sv; k++; }
    if (k) (g.endFns ||= []).push(async (gg) => { const loc = await bombSpot(gg, p); for (let i = 0; i < k; i++) bomb(gg, p, loc); });
  } });
  S("High Note", { full: true, tgt: "enemy", val: (g, p) => (g.mine(p).some((u) => u.exhausted) ? 1.5 : 0), play: async (g, p, x) => { const u = await pick(g, p, x, enemyAt(g, p), { score: val }); if (u) u.temp -= g.mine(p).filter((v) => v.exhausted).length; } });
  S("Highlander", { full: true, tgt: "friendly", val: 0.5, play: async (g, p, x) => { const u = await pick(g, p, x, g.mine(p), { score: (u) => val(u) }); if (u) u.saveOnce = true; } });
  S("Hold 'Em", { full: true, tgt: "any", val: 1, cost: (g, p) => ((g.units.some((u) => u.owner === p.idx && atBf(u) && u.playedTurn === g.turn) || g.battlefields.some((b) => b.gear.some((d) => d.owner === p.idx && d.turn === g.turn))) ? 2 : 0), play: async (g, p, x) => { const u = await pick(g, p, x, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }); if (u) u.temp += 3; } });
  S("Hostile Takeover", { full: true, val: 3, play: async (g, p) => {
    const u = await g.choose(p, enemyAt(g, p, atBf), { score: val, label: "take control" }); if (!u) return;
    const was = u.owner; g.takeControl(p, u); u.exhausted = false;
    (g.endFns ||= []).push(async (gg) => { if (gg.units.includes(u)) { u.owner = was; u.pl = gg.players[was]; u.loc = BASE; } });
  } });
  S("Hunker Down", { full: true, tgt: "friendly", val: 1, play: async (g, p, x) => { const u = await pick(g, p, x, g.mine(p), { score: (u) => (u.exhausted ? 10 : 0) + u.might }); if (u) { u.exhausted = false; u.noMove = true; } g.draw(p, 1); } });
  S("Imperial Decree", { full: true, val: 1.5, play: async (g) => { g.deathOnDamage = g.turn; } });
  S("Improvised Projectile", { full: true, val: (g, p) => (p.gear.length ? 1.5 : 0), play: async (g, p) => {
    const gs = g.allGear(p.idx); const [c] = gs.length ? await g.pickCards(p, gs, { min: 1, max: 1, title: "Your gear", def: [...gs].sort((a, b) => b.energy - a.energy) }) : []; if (!c) return;
    const u = await g.choose(p, g.units.filter((u) => atBf(u) && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx ? 100 : 0) + bestKill(c.energy)(u) / 100, label: `${c.energy} damage` }); g.dmg(u, c.energy);
  } });
  S("Invert Timelines", { full: true, val: (g, p) => 4 - p.hand.length, play: async (g, p) => { for (const q of g.players) { q.trash.push(...q.hand); q.hand = []; g.draw(q, 4); } } });
  S("Keeper's Verdict", { full: true, tgt: "enemy", val: 3, play: async (g, p, x) => {
    const u = await pick(g, p, x, enemyAt(g, p, atBf), { score: val }); if (!u) return;
    const o = g.players[u.owner], c = u.card; g.units.splice(g.units.indexOf(u), 1); if (u.equipment) o.gear.push(...u.equipment);
    if (c.isToken) return;
    const i = await g.option(o, `${c.name}: top or bottom of the deck?`, ["On top", "On the bottom"], 0);
    if (i === 0) o.library.push(c); else o.library.unshift(c);
  } });
  S("Ki Barrier", { full: true, tgt: "any", val: 0.5, play: async (g, p, x) => { const u = await pick(g, p, x, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }); if (u) u.preventN = (u.preventN || 0) + 7; } });
  S("King's Edict", { full: true, val: 1.5, play: async (g, p) => { const o = opp(g, p); const u = await g.choose(o, g.units.filter((u) => u.owner !== p.idx), { score: (u) => -val(u), label: "kill (you choose a unit the opponent doesn't control)" }); g.killU(u); } });
  S("Lacerate", { full: true, tgt: "any", val: 2, play: async (g, p, x) => { const u = await pick(g, p, x, g.units.filter((u) => u.owner === p.idx || !u.untgt), { score: (u) => (u.owner !== p.idx ? 100 : 0) + (u.might - (u.empowered ? u.prof.emp.might || 0 : 0) <= 3 ? 50 : 0) }); if (!u) return; u.empowered = false; if (u.might <= 3) g.killU(u); } });
  S("Last Breath", { full: true, tgt: "friendly", val: 2.5, play: async (g, p, x) => { const a = await pick(g, p, x, g.mine(p), { score: (u) => u.might }); if (!a) return; a.exhausted = false; const b = await g.choose(p, enemyAt(g, p, atBf), { score: bestKill(a.might), label: `${a.might} damage` }); g.dmg(b, a.might); } });
  S("Last Caress", { full: true, val: 1, play: async (g, p) => {
    p.anyBfTurn = g.turn;
    const h = { p: p.idx, turn: g.turn, fn: async (gg, card, u) => { if (card.type === "Unit" && u) { u.buffed = true; p.anyBfTurn = -1; gg.playHooks.splice(gg.playHooks.indexOf(h), 1); } } };
    (g.playHooks ||= []).push(h);
  } });
  S("Last Stand", { full: true, tgt: "friendly", val: 1, play: async (g, p, x) => { const u = await pick(g, p, x, g.mine(p), { score: (u) => u.might }); if (u) { u.temp += u.might; u.temporary = true; } } });
  S("Lightning Rush", { full: true, val: 1.5, play: async (g, p) => { const top = g.top(p, 3); const [c] = await g.pickCards(p, top, { min: 0, max: 1, title: "Take a card (the rest go to the trash)" }); for (const k of top) { g.takeFromDeck(p, k); (k === c ? p.hand : p.trash).push(k); } } });
  S("Lotus Trap", { full: true, tgt: "enemy", val: 1, play: async (g, p, x) => { const u = await pick(g, p, x, g.units, { score: (u) => (u.owner !== p.idx ? 100 : 0) + u.might }); if (u) u.dmgMul = (u.dmgMul || 1) * 2; } });
  S("Marching Orders", { full: true, tgt: "friendly", val: 2.5, play: async (g, p, x) => { const a = await pick(g, p, x, g.mine(p), { score: (u) => u.might }); const b = a && await g.choose(p, enemyAt(g, p, atBf), { score: (u) => (a.might >= u.lethal ? 1000 : 0) - u.might, label: "opponent" }); g.duel(a, b); } });
  S("Meditation", { full: true, val: 2, play: async (g, p) => {
    const r = g.mine(p).filter((u) => !u.exhausted);
    const u = r.length && await g.yes(p, "Exhaust one of your units to draw 2 instead of 1?", true) ? await g.choose(p, r, { score: (u) => -u.might, label: "exhaust" }) : null;
    if (u) u.exhausted = true; g.draw(p, u ? 2 : 1);
  } });
  S("Mesmerize", { full: true, val: 1, play: async (g, p) => {
    const i = await g.option(p, "Choose a mode", ["Return your unit to hand", "Give an enemy unit -2 Might"], g.foes(p).length ? 1 : 0);
    if (i === 0) g.bounceU(await g.choose(p, g.mine(p), { score: (u) => u.damage })); else { const u = await g.choose(p, enemyAt(g, p), { score: val }); if (u) u.temp -= 2; }
  } });
  S("Mirror Image", { full: true, val: 2, play: async (g, p) => {
    const u = await g.choose(p, g.units, { score: val, label: "copy" }); if (!u) return;
    const c = { ...u.card, isToken: true, supertype: "Token", name: u.card.name }; const t = g.spawn(p.idx, c, BASE, false); t.temporary = true;
  } });
  S("Moonfall", { full: true, val: 2, play: async (g, p) => {
    const bf = await battlefieldOpt(g, p, "A battlefield where you have units", g.battlefields.filter((b) => g.mine(p, b.idx).length), 0); if (!bf) return;
    const e = await g.choose(p, enemyAt(g, p, (u) => u.loc !== bf.idx), { optional: true, def: null, label: "move an enemy to this battlefield" });
    if (e) { e.loc = bf.idx; }
    g.foes(p, bf.idx).forEach((u) => (u.temp -= 2));
  } });
  S("Mystic Reversal", { full: true, val: 0, canPlay: (g, p) => g.chain.some((it) => it.kind === "spell" && it.p !== p.idx && !it.countered), play: async (g, p) => {
    const it = [...g.chain].reverse().find((i) => i.kind === "spell" && i.p !== p.idx && !i.countered); if (!it) return;
    it.p = p.idx; it.target = null; g.log(`${g.pname(p)} takes control of spell ${it.card.name}`, "spell", { p: p.idx });
  } });
  S("Noxian Guillotine", { full: true, tgt: "any", val: 2.5, play: async (g, p, x) => { const u = await pick(g, p, x, anyAt(g, p), { score: (u) => (u.owner !== p.idx ? 100 : 0) + val(u) }); if (!u) return; if (x.legion) g.killU(u); else u.killOnDmg = true; } });
  S("Ntofo Strikes", { full: true, tgt: "friendly", val: 2, play: async (g, p, x) => { const a = await pick(g, p, x, g.mine(p), { score: (u) => u.prof.shield + u.bsum("shield") }); if (!a) return; a.tk.shield = (a.tk.shield || 0) + 2; const k = a.prof.shield + a.bsum("shield"); g.dmg(await g.choose(p, enemyAt(g, p), { score: bestKill(k), label: `${k} damage` }), k); } });
  S("On the Hunt", { full: true, val: (g, p) => g.mine(p).filter((u) => u.exhausted).length, play: async (g, p) => g.mine(p).forEach((u) => (u.exhausted = false)) });
  S("Overt Operation", { full: true, val: (g, p) => g.mine(p).length, play: async (g, p) => {
    for (const u of g.mine(p)) if (u.buffed && u.exhausted && await g.yes(p, `Spend the buff of ${u.card.name} to ready it?`, true)) { await g.spendBuff(u); u.exhausted = false; }
    g.mine(p).forEach((u) => (u.buffed = true));
  } });
  S("Party Favors", { full: true, val: 1, play: async (g, p) => { const o = opp(g, p); const i = await g.option(o, "Party Favors: what do you choose?", ["Cards", "Runes"], 0); for (const q of [p, o]) { if (i === 0) g.draw(q, 1); else await g.fx(q, "channel", 1, null, { exhausted: true }); } } });
  S("Piercing Light", { full: true, tgt: "any", val: 2, play: async (g, p, x) => { const a = await pick(g, p, x, g.units.filter((u) => atBf(u) && (u.owner === p.idx || !u.untgt)), { score: (u) => (u.owner !== p.idx ? 100 : 0) + bestKill(2)(u) / 100 }); g.dmg(a, 2); const b = await g.choose(p, g.units.filter((u) => u !== a && (u.owner === p.idx || !u.untgt)), { optional: true, def: maxBy(g.foes(p).filter((u) => u !== a), bestKill(2)), label: "2 damage (optional)" }); g.dmg(b, 2); } });
  S("Portal Rescue", { full: true, val: 0.5, play: async (g, p) => { const u = await g.choose(p, g.mine(p), { score: (u) => u.damage, label: "banish and play to base" }); if (!u) return; const c = u.card, o = g.players[u.owner]; g.banishU(u); if (!c.isToken) { o.banished.splice(o.banished.lastIndexOf(c), 1); await g.playFree(o, c, BASE); } } });
  S("Possession", { full: true, tgt: "enemy", val: 5, play: async (g, p, x) => g.takeControl(p, await pick(g, p, x, enemyAt(g, p, atBf), { score: val }), { recall: true }) });
  S("Primordial Roar", { full: true, val: 2, play: async (g, p, x) => { if (!x.shown || x.shown.type !== "Unit") return; const k = x.shown.might; g.dmg(await g.choose(p, g.units.filter((u) => u.owner === p.idx || !u.untgt), { score: (u) => (u.owner !== p.idx ? 100 : 0) + bestKill(k)(u) / 100, label: `${k} damage` }), k); } });
  S("Promising Future", { full: true, val: 2, play: async (g, p) => {
    const chosen = [];
    for (const q of [p, opp(g, p)]) { const top = g.top(q, 5); const [c] = await g.pickCards(q, top, { min: 1, max: 1, title: "Choose a card to play" }); g.recycleCards(q, top.filter((k) => k !== c)); if (c) { g.takeFromDeck(q, c); chosen.push([q, c]); } }
    for (const [q, c] of [...chosen].reverse()) { if (c.power && !g.canPay(q, { energy: 0, power: c.power, domains: c.domains })) { q.hand.push(c); continue; } if (c.power) g.pay(q, { energy: 0, power: c.power, domains: c.domains }); await g.playFree(q, c, null); }
  } });
  S("Public Execution", { full: true, tgt: "friendly", val: 2.5, play: async (g, p, x) => { const a = await pick(g, p, x, g.mine(p), { score: (u) => u.might }); if (a) g.killU(await g.choose(p, enemyAt(g, p, (u) => u.might < a.might), { score: val, label: "kill" })); } });
  S("Rally for War", { full: true, val: 3, canPlay: (g, p) => g.battlefields.some((b) => b.controller !== p.idx && g.foes(p, b.idx).length), play: async (g, p) => { const bf = await battlefieldOpt(g, p, "Enemy battlefield", g.battlefields.filter((b) => b.controller !== p.idx && g.foes(p, b.idx).length), 0); if (!bf) return; for (let i = 0; i < 3; i++) g.token(p, 1, "Recruit", bf.idx); await g.contest(p, bf.idx); } });
  S("Rally the Troops", { full: true, val: 1.5, play: async (g, p) => { (g.playHooks ||= []).push({ p: p.idx, turn: g.turn, fn: async (gg, card, u) => { if (u) u.buffed = true; } }); g.draw(p, 1); } });
  S("Rampage", { full: true, tgt: "friendly", val: 2.5, play: async (g, p, x) => { const a = await pick(g, p, x, g.mine(p), { score: (u) => u.might }); if (!a) return; if (x.paid) a.temp += 2; g.duel(a, await g.choose(p, enemyAt(g, p), { score: (u) => (a.might >= u.lethal ? 1000 : 0) - u.might, label: "opponent" })); } });
  S("Raucous Anthem", { full: true, val: (g, p) => g.mine(p).length * 2, play: async (g, p) => g.mine(p).forEach((u) => { u.exhausted = false; u.temp += 3; }) });
  S("Realm of Death", { full: true, val: 2.5, play: async (g, p) => { const e = await g.choose(p, enemyAt(g, p), { score: val, label: "-2 Might" }); const f = await g.choose(p, g.mine(p), { score: (u) => u.might, label: "+2 Might" }); if (e) e.temp -= 2; if (f) f.temp += 2; g.duel(f, e); } });
  S("Rebuttal", { full: true, val: 0, canPlay: (g, p) => g.chain.some((it) => it.kind === "spell" && it.p !== p.idx && !it.countered && it.card.energy <= 4), play: async (g, p) => {
    const it = [...g.chain].reverse().find((i) => i.kind === "spell" && i.p !== p.idx && !i.countered && i.card.energy <= 4); if (!it) return;
    const c = { energy: 0, power: 1, domains: [], use: "spell" };
    if (g.canPay(p, c) && await g.yes(p, `Pay 1 Power and take control of ${it.card.name}? (otherwise it is countered)`, true)) { g.pay(p, c); it.p = p.idx; it.target = null; g.log(`${g.pname(p)} takes control of spell ${it.card.name}`, "spell", { p: p.idx }); }
    else { it.countered = true; g.log(`${g.pname(p)} counters ${it.card.name}`, "spell", { p: p.idx }); }
  } });
  S("Reinforce", { full: true, val: 2, play: async (g, p) => {
    const top = g.top(p, 5), us = top.filter((c) => c.type === "Unit");
    const [c] = us.length ? await g.pickCards(p, us, { min: 0, max: 1, title: "Banish and play a unit for 5 less", def: [...us].sort((a, b) => unitScore(b) - unitScore(a)) }) : [];
    g.recycleCards(p, top.filter((k) => k !== c));
    if (c) { g.takeFromDeck(p, c); p.hand.push(c); if (!await playCut(g, p, c, 5)) { p.hand.splice(p.hand.indexOf(c), 1); p.banished.push(c); } }
  } });
  S("Relentless Pursuit", { full: true, tgt: "friendly", val: 2, play: async (g, p, x) => {
    const u = await pick(g, p, x, g.mine(p), { score: (u) => u.might }); if (!u) return;
    const eq = p.gear.filter((c) => RB.profile(c).equip != null);
    const [c] = eq.length ? await g.pickCards(p, eq, { min: 0, max: 1, title: "Attach equipment (optional)" }) : [];
    if (c) g.attach(p, c, u, "Relentless Pursuit");
    (u.tkHooks ||= {}).conquer = async (gg, v) => { if (await gg.yes(p, `Return ${v.card.name} to base?`, false)) v.loc = BASE; };
    const dest = await p.agent.moveDest(g, p, u); if (dest != null && dest !== u.loc) await g.moveBy(p, u, dest);
  } });
  S("Remember the Fallen", { full: true, val: (g, p) => p.trash.filter((c) => (c.type === "Unit" || c.type === "Gear") && c.energy <= 3 && c.power <= 1).length * 1.5, play: async (g, p) => {
    const cs = p.trash.filter((c) => (c.type === "Unit" || c.type === "Gear") && c.energy <= 3 && c.power <= 1);
    for (const c of await g.pickCards(p, cs, { min: 0, max: 3, title: "Play up to 3 units/gear from your trash" })) { p.trash.splice(p.trash.indexOf(c), 1); await g.playFree(p, c, null); }
  } });

  // ------------------------------------------------------------------ spells R–Z
  const counterIt = (g, p, it) => { it.countered = true; g.log(`${g.pname(p)} counters ${it.card.name}`, "spell", { p: p.idx }); };
  const moveEnemy = async (g, p, u, dests) => { // move an enemy unit to one of dests (locations)
    if (!u || !dests.length) return;
    const i = await g.option(p, `Where to move ${u.card.name}?`, dests.map((l) => (l === BASE ? "Base" : g.battlefields[l].card.name)), dests.indexOf(BASE) >= 0 ? dests.indexOf(BASE) : 0);
    const d = dests[i]; if (d !== u.loc) { await g.moveBy(g.players[u.owner], u, d); await g.enemyMoved(p, u); }
  };
  const replay = async (g, u, loc) => { const c = u.card, o = g.players[u.owner]; g.banishU(u); if (!c.isToken) { o.banished.splice(o.banished.lastIndexOf(c), 1); return await g.playFree(o, c, loc); } return null; };
  S("Repulse", { full: true, val: 0, canPlay: (g, p) => g.chain.some((it) => it.p !== p.idx && !it.countered && it.target && it.target.owner === p.idx && it.target.loc !== BASE), play: async (g, p) => {
    const it = [...g.chain].reverse().find((i) => i.p !== p.idx && !i.countered && i.target && i.target.owner === p.idx && i.target.loc !== BASE); if (it) counterIt(g, p, it);
  } });
  S("Resonating Strike", { full: true, val: 1.5, play: async (g, p) => {
    const bf = await battlefieldOpt(g, p, "Your battlefield", g.battlefields.filter((b) => b.controller === p.idx), 0); if (!bf) return;
    const u = await g.choose(p, g.mine(p).filter((u) => u.loc !== bf.idx), { score: (u) => u.might, label: "move and +2 Might" });
    if (u) { u.temp += 2; await g.moveBy(p, u, bf.idx); }
  } });
  S("Retreat", { full: true, tgt: "friendly", val: 0.5, play: async (g, p, x) => { const u = await pick(g, p, x, g.mine(p), { score: (u) => u.damage * 10 + u.card.energy }); if (!u) return; const o = g.players[u.owner]; g.bounceU(u); await g.fx(o, "channel", 1, null, { exhausted: true }); } });
  S("Riposte", { full: true, val: 0, canPlay: (g, p) => g.chain.some((it) => it.kind === "spell" && it.p !== p.idx && !it.countered && !it.uncounterable) && g.mine(p).length > 0, play: async (g, p) => {
    const it = [...g.chain].reverse().find((i) => i.kind === "spell" && i.p !== p.idx && !i.countered && !i.uncounterable); const u = await g.choose(p, g.mine(p), { score: (u) => u.might, label: "+Might" });
    if (it) { counterIt(g, p, it); if (u) u.temp += it.card.energy; }
  } });
  S("Rousing Display", { full: true, val: 2, play: async (g, p, x) => { for (let i = 0; i < (x.shown ? 4 : 2); i++) g.token(p, 1, "Recruit"); } });
  S("Ruthless Strike", { full: true, tgt: "any", val: 2.5, play: async (g, p, x) => {
    let paid = false;
    if (p.hand.length && await g.yes(p, "Discard 1 card to deal 5 instead of 3?", p.hand.length > 2)) { const [c] = await g.pickCards(p, [...p.hand], { min: 1, max: 1, title: "Discard a card", def: [...p.hand].sort((a, b) => (a.energy + a.power) - (b.energy + b.power)) }); p.hand.splice(p.hand.indexOf(c), 1); p.trash.push(c); paid = true; }
    const k = paid ? 5 : 3; g.dmg(await pick(g, p, x, anyAt(g, p, atBf), { score: enemyFirst(p, k) }), k);
  } });
  S("Sabotage", { full: true, val: 1, play: async (g, p) => { const o = opp(g, p), cs = o.hand.filter((c) => c.type !== "Unit"); g.log(`${g.pname(o)} reveals their hand: ${o.hand.map((c) => c.name).join(", ") || "empty"}`, "play", { p: o.idx }); const [c] = cs.length ? await g.pickCards(p, cs, { min: 1, max: 1, title: "Card to put back" }) : []; if (c) { o.hand.splice(o.hand.indexOf(c), 1); o.library.unshift(c); } } });
  S("Sanction", { full: true, val: 1, play: async (g, p) => {
    const emp = g.units.filter((u) => u.empowered), can = g.units.filter((u) => u.prof.empower && !u.empowered);
    const i = await g.option(p, "Choose a mode", ["Empower a unit (until end of turn)", "Weaken an empowered unit (until end of turn)"], can.some((u) => u.owner === p.idx) ? 0 : 1);
    if (i === 0) { const u = await g.choose(p, can, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }); if (u) { u.empowered = true; (g.endFns ||= []).push(async () => { u.empowered = false; }); } }
    else { const u = await g.choose(p, emp, { score: (u) => (u.owner !== p.idx ? 100 : 0) + u.might }); if (u) { u.empowered = false; (g.endFns ||= []).push(async () => { u.empowered = true; }); } }
  } });
  S("Satchel Charge", { full: true, val: 2, play: async (g, p) => {
    const u = await g.choose(p, g.mine(p), { score: (u) => u.might, label: "move" });
    if (u) { const d = await p.agent.moveDest(g, p, u); if (d != null && d !== u.loc) await g.moveBy(p, u, d); }
    bomb(g, p, await bombSpot(g, p));
  } });
  S("Scorched Earth", { full: true, val: 3, play: async (g, p) => { const bf = await battlefieldOpt(g, p, "Which battlefield?", g.battlefields.filter((b) => g.unitsAt(b.idx).length), 0); if (bf) await splitDamage(g, p, 5, anyAt(g, p, (u) => u.loc === bf.idx), null); } });
  S("Shadow Dash", { full: true, tgt: "enemy", val: 1.5, play: async (g, p, x) => {
    const u = await pick(g, p, x, enemyAt(g, p), { score: (u) => -u.might }); const dests = g.battlefields.filter((b) => g.mine(p, b.idx).length && b.idx !== (u && u.loc)).map((b) => b.idx);
    if (!u || !dests.length) return; await moveEnemy(g, p, u, dests);
    const mine = g.mine(p, u.loc); if (mine.length === 2) mine.forEach((m) => (m.temp += 1));
  } });
  S("Shadow's Call", { full: true, val: 2, play: async (g, p) => { const u = await g.choose(p, g.mine(p).filter((u) => !u.prof.temporary && !u.temporary), { score: (u) => -val(u), label: "Temporary" }); if (u) u.temporary = true; g.draw(p, 2); } });
  S("Shadows of the Past", { full: true, val: 1.5, play: async (g, p) => {
    const pool = []; for (const q of g.players) for (const c of q.trash) if (c.type === "Unit") pool.push([q, c]);
    const cs = await g.pickCards(p, pool.map((x) => x[1]), { min: 0, max: 2, title: "Up to 2 units from trashes to their owners' hands", def: pool.filter((x) => x[0] === p).map((x) => x[1]).sort((a, b) => unitScore(b) - unitScore(a)) });
    for (const c of cs) { const [q] = pool.find((x) => x[1] === c); q.trash.splice(q.trash.indexOf(c), 1); q.hand.push(c); }
  } });
  S("Shakedown", { full: true, tgt: "enemy", val: 2, play: async (g, p, x) => { const u = await pick(g, p, x, enemyAt(g, p), { score: val }); if (!u) return; const o = g.players[u.owner]; if (await g.yes(o, `Shakedown: let the opponent draw 2 so ${u.card.name} doesn't take 6 damage?`, u.lethal <= 6 && u.might >= 4)) g.draw(p, 2); else g.dmg(u, 6); } });
  S("Shock Blast", { full: true, tgt: "any", val: 2.5, cost: (g, p) => (g.mine(p).some((u) => u.empowered) ? 2 : 0), play: async (g, p, x) => g.dmg(await pick(g, p, x, anyAt(g, p, atBf), { score: enemyFirst(p, 4) }), 4) });
  S("Showstopper", { full: true, val: 2, play: async (g, p) => { const u = await g.choose(p, g.mine(p, BASE), { score: (u) => u.might, label: "buff and move" }); if (!u) return; u.buffed = true; const d = await p.agent.moveDest(g, p, u); const dd = d != null ? d : (await battlefieldOpt(g, p, "To which battlefield?")).idx; await g.moveBy(p, u, dd); } });
  S("Shuriken Flip", { full: true, val: 2, play: async (g, p) => { g.dmg(await g.choose(p, enemyAt(g, p, atBf), { optional: true, score: bestKill(2), label: "2 damage" }), 2); await g.cleanup(); const u = await g.choose(p, g.mine(p), { score: (u) => u.might, label: "move" }); if (u) { const d = await p.agent.moveDest(g, p, u); if (d != null && d !== u.loc) await g.moveBy(p, u, d); } } });
  S("Siphon Power", { full: true, val: 1.5, play: async (g, p) => { const bf = await battlefieldOpt(g, p, "Which battlefield?", g.battlefields.filter((b) => g.unitsAt(b.idx).length), 0); if (!bf) return; g.mine(p, bf.idx).forEach((u) => (u.temp += 1)); g.foes(p, bf.idx).forEach((u) => (u.temp -= Math.max(0, Math.min(1, u.might - 1)))); } });
  S("Siren's Song", { full: true, val: 0.5, play: async (g, p) => { const u = await g.choose(p, enemyAt(g, p, (u) => u.moves > 0), { score: val }); if (u) { const d = await p.agent.enemyDest(g, p, u); await moveEnemy(g, p, u, [BASE, ...g.battlefields.map((b) => b.idx)].filter((l) => l !== u.loc && (d == null || l === d || p.agent.human))); } } });
  S("Sky Splitter", { full: true, tgt: "any", val: 3, cost: (g, p) => Math.max(0, ...g.mine(p).map((u) => u.might)), play: async (g, p, x) => g.dmg(await pick(g, p, x, anyAt(g, p, atBf), { score: enemyFirst(p, 5) }), 5) });
  S("Skyward Strike", { full: true, tgt: "enemy", val: 1.5, play: async (g, p, x) => { const u = await pick(g, p, x, enemyAt(g, p), { score: val }); if (u) { const d = await p.agent.enemyDest(g, p, u); if (d != null && d !== u.loc) await g.moveBy(g.players[u.owner], u, d); } if (p.xp >= 6) { const s2 = await g.choose(p, enemyAt(g, p), { score: val, label: "stun" }); if (s2) s2.stunned = true; } } });
  S("Smite", { full: true, tgt: "any", val: 2, play: async (g, p, x) => { const u = await pick(g, p, x, anyAt(g, p, atBf), { score: enemyFirst(p, 3) }); if (u) { u.banishOnDie = g.turn; g.dmg(u, 3); } } });
  S("Smoke and Mirrors", { full: true, val: 1, play: async (g, p) => {
    const a = await g.choose(p, g.mine(p), { score: (u) => (u.prof.temporary || u.temporary ? 10 : 0), label: "first unit" });
    const b = a && await g.choose(p, g.mine(p).filter((u) => u.loc !== a.loc), { score: (u) => u.might, label: "second unit" });
    if (a && b && (a.prof.temporary || a.temporary || b.prof.temporary || b.temporary)) { const la = a.loc, lb = b.loc; a.loc = lb; b.loc = la; await g.onMove(p, [a], lb); await g.onMove(p, [b], la); }
    g.draw(p, 1);
  } });
  S("Square Up", { full: true, tgt: "any", val: 1.5, prof: { repeat: null }, play: async (g, p, x) => {
    const one = async (first) => { const u = first ? await pick(g, p, x, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }) : await g.choose(p, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might, label: "Assault 4" }); if (u) u.tk.assault = (u.tk.assault || 0) + 4; };
    await one(true);
    if (p.hand.length && await g.yes(p, "Repeat: discard 1 card to repeat?", false)) { const [c] = await g.pickCards(p, [...p.hand], { min: 1, max: 1, title: "Discard a card" }); p.hand.splice(p.hand.indexOf(c), 1); p.trash.push(c); await one(false); }
  } });
  S("Stand United", { full: true, tgt: "friendly", val: 1.5, play: async (g, p, x) => { const u = await pick(g, p, x, g.mine(p), { score: (u) => (u.buffed ? 0 : 10) + u.might }); if (u) u.buffed = true; p.buffBonus = g.turn; } });
  S("Star-Crossed", { full: true, val: 1.5, play: async (g, p) => { const a = await g.choose(p, g.mine(p), { score: (u) => u.damage * 10 - u.might, label: "yours to hand" }); const b = await g.choose(p, enemyAt(g, p), { score: val, label: "enemy to hand" }); if (a && b) { g.bounceU(a); g.bounceU(b); } } });
  S("Stare Down", { full: true, val: 1.5, play: async (g, p) => { const u = await g.choose(p, g.mine(p), { score: (u) => u.might, label: "compare Might" }); const bf = await battlefieldOpt(g, p, "Which battlefield?", g.battlefields, Math.max(0, g.battlefields.findIndex((b) => g.foes(p, b.idx).length))); if (u && bf) g.foes(p, bf.idx).filter((e) => e.might < u.might).forEach((e) => (e.loc = BASE)); p.xp += 1; } });
  S("Stormbringer", { full: true, val: 3, play: async (g, p) => { const u = await g.choose(p, g.mine(p, BASE), { score: (u) => u.might, label: "unit from base" }); if (!u) return; const bf = await battlefieldOpt(g, p, "Which battlefield?", g.battlefields, Math.max(0, g.battlefields.findIndex((b) => g.foes(p, b.idx).length))); if (!bf) return; g.foes(p, bf.idx).forEach((e) => g.dmg(e, u.might)); await g.cleanup(); await g.moveBy(p, u, bf.idx); } });
  S("Strike Down", { full: true, val: 2.5, play: async (g, p) => { const u = await g.choose(p, g.mine(p).filter((u) => (u.equipment || []).length), { score: (u) => u.might, label: "equipped unit" }); if (!u) return; g.dmg(await g.choose(p, enemyAt(g, p), { score: bestKill(u.might), label: `${u.might} damage` }), u.might); const [c] = await g.pickCards(p, u.equipment, { min: 1, max: 1, title: "Detach equipment" }); if (c) { g.removeGear(c); g.players[u.owner].gear.push(c); } } });
  S("Sudden Storm", { full: true, tgt: "any", val: 2, play: async (g, p, x) => { const u = await pick(g, p, x, anyAt(g, p, atBf), { score: enemyFirst(p, 2) }); if (u) g.dmg(u, g.showdownLoc === u.loc && g.attacker === u.owner ? 4 : 2); } });
  S("Super Mega Death Rocket!", { full: true, tgt: "enemy", val: 3, prof: { onConquerTrash: async (g, p, c) => { if (p.hand.length && await g.yes(p, `Discard 1 card to take ${c.name} from the trash to hand?`, p.hand.length >= 2)) { const [d] = await g.pickCards(p, [...p.hand], { min: 1, max: 1, title: "Discard a card", def: [...p.hand].sort((a, b) => (a.energy + a.power) - (b.energy + b.power)) }); p.hand.splice(p.hand.indexOf(d), 1); p.trash.push(d); p.trash.splice(p.trash.indexOf(c), 1); p.hand.push(c); } } },
    play: async (g, p, x) => g.dmg(await pick(g, p, x, anyAt(g, p), { score: enemyFirst(p, 5) }), 5) });
  S("Switcheroo", { full: true, val: 1, play: async (g, p) => { const a = await g.choose(p, anyAt(g, p, atBf), { score: (u) => (u.owner !== p.idx ? u.might : -u.might), label: "first" }); const b = a && await g.choose(p, anyAt(g, p, (u) => u !== a && u.loc === a.loc), { score: (u) => (u.owner === p.idx ? -u.might : u.might), label: "second" }); if (a && b) { const ma = a.might, mb = b.might; a.temp += mb - ma; b.temp += ma - mb; } } });
  S("Tactical Retreat", { full: true, tgt: "friendly", val: 0.5, play: async (g, p, x) => { const u = await pick(g, p, x, g.mine(p), { score: val }); if (u) u.saveOnce = true; } });
  S("Temporal Breach", { full: true, val: 0.5, play: async (g, p) => { const u = await g.choose(p, g.units, { score: (u) => (u.owner === p.idx ? u.damage * 10 : u.card.isToken ? 50 : 0), label: "banish and play again" }); if (u) await replay(g, u, u.loc); } });
  S("Temptation", { full: true, tgt: "enemy", val: 1.5, play: async (g, p, x) => { const u = await pick(g, p, x, enemyAt(g, p), { score: val }); if (!u) return; const ls = [...new Set(g.unitsOf(u.owner).filter((v) => v !== u).map((v) => v.loc))].filter((l) => l !== u.loc); await moveEnemy(g, p, u, ls); } });
  S("The Harrowing", { full: true, val: (g, p) => (p.trash.some((c) => c.type === "Unit") ? 3 : 0), play: async (g, p) => {
    const cs = p.trash.filter((c) => c.type === "Unit" && g.canPay(p, { energy: 0, power: c.power, domains: c.domains })); const [c] = cs.length ? await g.pickCards(p, cs, { min: 1, max: 1, title: "Play a unit from your trash (pay Power only)", def: [...cs].sort((a, b) => unitScore(b) - unitScore(a)) }) : [];
    if (c) { g.pay(p, { energy: 0, power: c.power, domains: c.domains }); p.trash.splice(p.trash.indexOf(c), 1); await g.playFree(p, c, null); }
  } });
  S("The Ruination", { full: true, val: (g, p) => (g.foes(p).length - g.mine(p).length) * 2, play: async (g) => g.units.forEach((u) => g.killU(u)) });
  S("The Waters' Wage", { full: true, val: 1.5, play: async (g, p) => { const big = g.active === p.idx && g._restrictLoc != null; for (let i = 0; i < (big ? 3 : 1); i++) g.gainGold(p, big); } });
  S("Thermo Beam", { full: true, val: (g, p) => g.allGear(g.opp(p.idx)).length - g.allGear(p.idx).length, play: async (g) => { for (const c of g.allGear()) await g.killGear(c); } });
  S("Thrill of the Hunt", { full: true, val: 1, play: async (g, p) => { const u = await g.choose(p, g.mine(p), { score: (u) => u.might, label: "banish and play to a battlefield" }); if (!u) return; const bf = await battlefieldOpt(g, p, "To which battlefield?", g.battlefields, Math.max(0, g.battlefields.findIndex((b) => b.controller !== p.idx))); await replay(g, u, bf ? bf.idx : BASE); } });
  S("Thwonk!", { full: true, val: 1, play: async (g, p) => { const u = await g.choose(p, anyAt(g, p, (u) => g.showdownLoc === u.loc && g.attacker === u.owner), { score: (u) => (u.owner !== p.idx ? 100 : 0) + u.might }); if (u) u.stunned = true; } });
  S("Time Warp", { full: true, val: 6, play: async (g, p) => { g.extraTurn = p.idx; g._banishSelf = true; g.log(`${g.pname(p)} will take an extra turn`, "play", { p: p.idx }); } });
  S("Tricksy Tentacles", { full: true, val: 2, play: async (g, p) => {
    const dest = await g.option(p, "Where to?", ["Base", ...g.battlefields.map((b) => b.card.name)], 0) - 1; let left = 8;
    for (;;) { const u = await g.choose(p, enemyAt(g, p, (u) => u.might <= left && u.loc !== dest), { optional: true, def: maxBy(enemyAt(g, p, (u) => u.might <= left && u.loc !== dest), val), label: `move (limit ${left})` }); if (!u) break; left -= u.might; await g.moveBy(g.players[u.owner], u, dest); }
  } });
  S("Turn to Dust", { full: true, val: (g, p) => (g.allGear(g.opp(p.idx)).length ? 1.5 : 0), play: async (g, p) => { const gs = g.allGear(); const [c] = gs.length ? await g.pickCards(p, gs, { min: 1, max: 1, title: "Gear with Temporary", def: g.allGear(g.opp(p.idx)) }) : []; if (c) (g.tempGear ||= []).push({ card: c, owner: g.gearOwner(c) }); } });
  S("Twilight Shroud", { full: true, tgt: "friendly", val: 1, play: async (g, p, x) => { const u = await pick(g, p, x, g.mine(p), { score: (u) => u.might }); if (u) { u.temp += 1; u.tk.untargetable = true; } } });
  S("Twilight Step", { full: true, val: 1, play: async (g, p) => { const u = await g.choose(p, anyAt(g, p, (u) => u.might <= 3), { score: (u) => (u.owner === p.idx ? 10 : 0) + u.might, label: "move" }); if (!u) return; if (u.owner === p.idx) { const d = await p.agent.moveDest(g, p, u); if (d != null && d !== u.loc) await g.moveBy(p, u, d); } else { const d = await p.agent.enemyDest(g, p, u); if (d != null && d !== u.loc) await g.moveBy(g.players[u.owner], u, d); } } });
  S("Unchecked Power", { full: true, val: (g, p) => (g.foes(p).filter(atBf).length - g.mine(p).filter(atBf).length) * 2, play: async (g, p) => { g.mine(p).forEach((u) => (u.exhausted = true)); g.units.filter(atBf).forEach((u) => g.dmg(u, 12)); } });
  S("Undying Loyalty", { full: true, val: 2, cost: (g, p) => (p.trash.some((c) => c.type === "Unit" && c.energy <= 2 && c.power <= 1 && ["Bird", "Cat", "Dog", "Poro"].some((t) => tag(c, t))) ? 2 : 0), play: async (g, p) => {
    const cs = p.trash.filter((c) => c.type === "Unit" && c.energy <= 2 && c.power <= 1); const [c] = cs.length ? await g.pickCards(p, cs, { min: 1, max: 1, title: "Play a unit from your trash" }) : [];
    if (c) { p.trash.splice(p.trash.indexOf(c), 1); await g.playFree(p, c, null); }
  } });
  S("Unyielding Spirit", { full: true, val: 0, play: async (g) => { g.noSpellDmg = g.turn; } });
  S("Void Rush", { full: true, val: 2, play: async (g, p) => {
    const top = g.top(p, 2); top.forEach((c) => g.takeFromDeck(p, c)); p.hand.push(...top);
    const ok = top.filter((c) => c.type !== "Spell" || c.type === "Spell"); const [c] = await g.pickCards(p, ok.filter((c) => (g._costCut = { card: c, energy: 2 }, g.canPay(p, c))), { min: 0, max: 1, title: "Play one for 2 less (draw the rest)" }); g._costCut = null;
    if (c) await playCut(g, p, c, 2);
  } });
  S("Wallop", { full: true, tgt: "any", val: 1, cost: (g, p, c) => (g.mine(p).some((u) => u.buffed) ? c.energy : 0), play: async (g, p, x) => { const b = g.mine(p).find((u) => u.buffed); if (b) await g.spendBuff(b); const u = await pick(g, p, x, g.units.filter((u) => u.exhausted), { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might }); if (u) u.exhausted = false; } });
  S("Wild Claw", { full: true, val: 2.5, play: async (g, p) => {
    const top = g.top(p, 5), ok = top.filter((c) => c.type === "Unit" || c.type === "Gear");
    const [c] = ok.length ? await g.pickCards(p, ok, { min: 0, max: 1, title: "Banish and play for 5 less", def: [...ok].sort((a, b) => unitScore(b) - unitScore(a)) }) : [];
    g.recycleCards(p, top.filter((k) => k !== c));
    if (!c) return;
    g.takeFromDeck(p, c); p.hand.push(c);
    if (await playCut(g, p, c, 5)) { const u = g.units.find((v) => v.card === c && v.owner === p.idx); if (u && u.prof.empower && g.canEmpower(p, u) && await g.yes(p, `Empower ${c.name} (Empower)?`, true)) await g.empower(p, u); }
    else { p.hand.splice(p.hand.indexOf(c), 1); p.banished.push(c); }
  } });
  S("Wind and Ghosts", { full: true, tgt: "any", val: 2, play: async (g, p, x) => { const u = await pick(g, p, x, anyAt(g, p, atBf), { score: (u) => (u.owner !== p.idx ? 100 : 0) + val(u) / 100 }); if (!u) return; if (u.might <= 3) g.banishU(u); else g.bounceU(u); } });
  S("Zenith Blade", { full: true, tgt: "enemy", val: 2, play: async (g, p, x) => { const u = await pick(g, p, x, enemyAt(g, p, atBf), { score: val }); if (!u) return; u.stunned = true; const m = await g.choose(p, g.mine(p).filter((v) => v.loc !== u.loc), { optional: true, def: null, label: "move (optional)" }); if (m) await g.moveBy(p, m, u.loc); } });

  // ------------------------------------------------------------------ units A–C
  const moveFriend = async (g, p, u) => { if (!u) return; const d = await p.agent.moveDest(g, p, u); if (d != null && d !== u.loc) await g.moveBy(p, u, d); };
  const discard = async (g, q, k = 1) => { for (let i = 0; i < k && q.hand.length; i++) { const [c] = await g.pickCards(q, [...q.hand], { min: 1, max: 1, title: "Discard a card", def: [...q.hand].sort((a, b) => (a.energy + a.power) - (b.energy + b.power)) }); q.hand.splice(q.hand.indexOf(c), 1); q.trash.push(c); await g.discarded(q, c); } if (k > 0) await g.afterDiscard(q); };
  const chooseOpenBf = (g) => g.battlefields.filter((b) => b.controller === null && !g.unitsAt(b.idx).length);
  S("Ahri - Confident", { prof: { onReduce: async (g, s, u) => { if (u.loc === s.loc) s.temp += 1; } } });
  S("Akali - Brash", { secondmove: async (g, p) => {
    const c = p.library.pop(); if (!c) return; p.hand.push(c); c._temp = 1; g.log(`${g.pname(p)} banished ${c.name} from the deck: may play it until the end of their turn`, "play", { p: p.idx });
    (g.endFns ||= []).push(async (gg) => { if (gg.active !== p.idx) return true; delete c._temp; const i = p.hand.indexOf(c); if (i >= 0) { p.hand.splice(i, 1); p.banished.push(c); } });
  } });
  S("Akali - Silent", { prof: { untargetable: (g, u) => g.combatLoc !== u.loc } });
  S("Akshan - Mischievous", { play: async (g, p, x) => {
    if (!x.paid || !x.src) return;
    const gs = g.allGear(g.opp(p.idx)); const [c] = gs.length ? await g.pickCards(p, gs, { min: 1, max: 1, title: "Take control of an opponent's gear", def: [...gs].sort((a, b) => (RB.profile(b).equip || 0) - (RB.profile(a).equip || 0)) }) : [];
    if (!c) return; const was = g.removeGear(c); const me = x.src;
    if (RB.profile(c).equip != null) { p.gear.push(c); g.attach(p, c, me, "Akshan"); } else p.gear.push(c);
    me.onDie = async (gg) => { const q = gg.removeGear(c); if (q && was) was.gear.push(c); };
  } });
  S("Albus Ferros", { full: true, play: async (g, p) => { let k = 0; for (const u of g.mine(p)) if (u.buffed && await g.yes(p, `Spend the buff of ${u.card.name} for a rune?`, true)) { await g.spendBuff(u); k++; } if (k) await g.fx(p, "channel", k, null, { exhausted: true }); } });
  S("Allay - Eager Admirer", { prof: { auraFn: (g, s, u) => (s.loc !== BASE && u !== s && u.loc === s.loc ? { deflect: true } : null) } });
  S("Alpha Wildclaw", { prof: { shelter: (g, s, u) => u !== s && u.loc === s.loc && u.might < s.might } });
  S("Amateur Demolitionist", { play: async (g, p) => bomb(g, p, await bombSpot(g, p)) });
  S("Ambessa - Respected and Feared", { attack: async (g, p, x) => { const me = x.src; if (!me || !me.empowered) return; g.killU(await g.choose(p, g.foes(p, me.loc).filter((u) => u.might < me.might), { score: val, label: "kill" })); } });
  S("Ambessa - The Wolf", { prof: { noSpellDmg: (g, u) => u.empowered && g.combatLoc !== u.loc } });
  S("Ancient Warmonger", { prof: { dyn: (g, u) => ({ assault: g.unitsAt(u.loc).filter((v) => v.owner !== u.owner).length }) } });
  S("Angler Beast", { play: async (g) => { for (const u of g.units.filter((u) => u.might <= 2)) g.bounceU(u); } });
  S("Angler Wyrm", { abilities: [{ exhaust: true, text: "{T}: Choose an opponent. They must move a unit they control to my battlefield.", val: 1, run: async (g, p, x) => {
    const me = x.src; if (!me || me.loc === BASE) return; const o = opp(g, p);
    const u = await g.choose(o, g.mine(o).filter((v) => v.loc !== me.loc), { score: (v) => -v.might, label: "you must move a unit here" }); if (u) await g.moveBy(o, u, me.loc);
  } }] });
  S("Annie - Fiery", { prof: { bonusDmg: () => 1 } });
  S("Aphelios - Exalted", { full: true, prof: { onAttach: async (g, me) => {
    const p = g.players[me.owner]; if (me._aphT !== g.turn) { me._aphT = g.turn; me._aph = new Set(); }
    const modes = [["Ready 2 runes", async () => p.runes.filter((r) => r.exhausted).slice(0, 2).forEach((r) => (r.exhausted = false))], ["Channel 1 rune (exhausted)", async () => g.fx(p, "channel", 1, null, { exhausted: true })], ["Buff a friendly unit", async () => { const u = await g.choose(p, g.mine(p).filter((v) => !v.buffed), { score: (v) => v.might }); if (u) u.buffed = true; }]];
    const left = modes.map((m, i) => i).filter((i) => !me._aph.has(i)); if (!left.length) return;
    const k = await g.option(p, "Aphelios: choose", left.map((i) => modes[i][0]), 0); me._aph.add(left[k]); await modes[left[k]][1]();
  } } });
  S("Applied Researchers", { prof: { discount: (g, p, c, u) => (u.empowered && c.type === "Spell" ? { energy: 1, power: 1, minE: Math.min(1, c.energy) } : null) } });
  S("Apprentice Smith", { full: true, move: async (g, p) => { const c = p.library[p.library.length - 1]; if (!c) return; g.log(`${g.pname(p)} reveals ${c.name}`, "play", { p: p.idx }); if (c.type === "Gear") { p.library.pop(); p.hand.push(c); } else { p.library.pop(); p.library.unshift(c); } } });
  S("Arachnoid Horror", { prof: { playLone: true, allyLone: true } });
  S("Armored Tusker", { full: true, move: async (g, p, x) => { const me = x.src; if (!me) return; const k = me.prof.shield + me.bsum("shield"); const u = await g.choose(p, g.units.filter((v) => atBf(v) && (v.owner === p.idx || !v.untgt)), { optional: true, def: maxBy(g.foes(p).filter(atBf), bestKill(k)), label: `${k} damage (optional)` }); g.dmg(u, k); } });
  S("Ashe - Focused", { play: async (g, p) => { const o = opp(g, p); g.log(`${g.pname(o)} reveals their hand: ${o.hand.map((c) => c.name).join(", ") || "empty"}`, "play", { p: o.idx }); const [c] = o.hand.length ? await g.pickCards(p, [...o.hand], { min: 1, max: 1, title: "Banish an opponent's card" }) : []; if (c) { o.hand.splice(o.hand.indexOf(c), 1); o.banished.push(c); (o.returnOnHold ||= []).push(c); } } });
  S("Astral Heron", { prof: { discount: (g, p, c, u) => (atBf(u) && p.played === 1 && g.active === p.idx ? { energy: 2, power: 2 } : null) } });
  // The player chooses whether to kill a friendly unit (and which) while playing Atakhan (engine: prof.killOneCut, g._akCut).
  S("Atakhan", { full: true, cost: (g, p, card) => { const m = g._akCut && g._akCut.card === card ? g._akCut.u : maxBy(g.mine(p), (u) => u.card.energy + u.card.power); return m ? { energy: m.card.energy, power: m.card.power } : 0; },
    prof: { killOneCut: true },
    attack: async (g, p, x) => { const me = x.src; if (!me) return; const o = opp(g, p); g.killU(await g.choose(o, g.mine(o, me.loc), { score: (u) => -val(u), label: "you must kill one of your units" })); } });
  S("Aurok General", { prof: { auraFn: (g, s, u) => (s.empowered && u.empowered ? { might: 2 } : null) } });
  S("Ava Achiever", { full: true, attack: async (g, p, x) => {
    const me = x.src, hs = p.hand.filter((c) => RB.profile(c).hidden), c0 = { energy: 0, power: 1, domains: ["Mind"], use: "other" };
    if (!me || !hs.length || !g.canPay(p, c0)) return;
    const [c] = await g.pickCards(p, hs, { min: 0, max: 1, title: "Pay Mind and play a Hidden card here for free" }); if (!c) return;
    g.pay(p, c0); p.hand.splice(p.hand.indexOf(c), 1); const sv = g._restrictLoc; g._restrictLoc = me.loc; await g.playFree(p, c, me.loc); g._restrictLoc = sv;
  } });
  S("Azir - Ascendant", { full: true, abilities: [{ power: 1, domains: ["Calm"], timing: "action", text: "{Calm}: [Action] — Swap places with a unit you control (once per turn).", val: 0.5, run: async (g, p, x) => {
    const me = x.src; if (!me || me._azT === g.turn) return; me._azT = g.turn;
    const u = await g.choose(p, g.mine(p).filter((v) => v !== me && v.loc !== me.loc), { score: (v) => (v.loc !== BASE ? 10 : 0) + v.might, label: "swap places" }); if (!u) return;
    const a = me.loc, b = u.loc; me.loc = b; u.loc = a;
    if ((u.equipment || []).length && await g.yes(p, "Move the equipment to Azir?", true)) { const [c] = await g.pickCards(p, u.equipment, { min: 1, max: 1, title: "Gear" }); if (c) { g.removeGear(c); p.gear.push(c); g.attach(p, c, me, "Azir"); } }
    if (b !== BASE && g.battlefields[b].controller !== p.idx) await g.contest(p, b);
  } }] });
  S("Azir - Sovereign", { full: true, attack: async (g, p, x) => { const me = x.src; if (!me) return; for (const u of g.mine(p).filter((v) => v.card.isToken && v.loc !== me.loc)) if (await g.yes(p, `Move ${u.card.name} to this battlefield?`, true)) u.loc = me.loc; } });
  S("Baccai Sandspinner", { prof: { empowerCut: (g, p) => (p.runes.length <= 4 ? 3 : 0) } });
  S("Baccai Witherclaw", { deathknell: async (g, p, x) => { if (x.src && x.src.empowered) await g.fx(p, "channel", 2, null, { exhausted: true }); } });
  S("Bard - Mercurial", { full: true, play: async (g, p) => {
    const L = p.deck.legend; if (!L || p.legendExh || !await g.yes(p, "Exhaust the legend (additional cost) to move units to an open battlefield?", chooseOpenBf(g).length > 0)) return;
    p.legendExh = true; const bf = await battlefieldOpt(g, p, "Which open battlefield?", chooseOpenBf(g)); if (!bf) return;
    for (const u of g.mine(p).filter((v) => v.loc !== bf.idx)) if (await g.yes(p, `Move ${u.card.name}?`, !u.exhausted || u.loc === BASE)) { u.loc = bf.idx; await g.onMove(p, [u], bf.idx); }
    await g.contest(p, bf.idx);
  } });
  S("Baron Nashor", { prof: { untargetable: true }, play: async (g, p, x) => {
    let b = g.battlefields.find((v) => v.card.name === "Baron Pit");
    if (!b) { b = { card: RB.makeCard({ name: "Baron Pit", type: "Battlefield", supertype: "Token" }), idx: g.battlefields.length, controller: null, gear: [] }; g.battlefields.push(b); g.log("The Baron Pit battlefield enters the table", "play"); if (x.src) { x.src.loc = b.idx; await g.contest(p, b.idx); } }
  } });
  S("Battering Ram", { full: true, cost: (g, p, c) => Math.min(p.played, c.energy - 1) });
  S("Battlefield Armorer", { full: true, prof: { onGearDie: async (g, me, c) => { const p = g.players[me.owner], k = { energy: 1, power: 0, domains: [], use: "other" }; if (g.canPay(p, k) && await g.yes(p, `Pay 1 so ${c.name} returns to hand?`, true)) { g.pay(p, k); p.trash.splice(p.trash.lastIndexOf(c), 1); p.hand.push(c); } } } });
  S("Beast Below", { full: true, play: async (g, p, x) => { const a = await g.choose(p, g.mine(p).filter((u) => u !== x.src), { score: (u) => u.damage * 10 - u.might, label: "yours to hand" }); const b = await g.choose(p, enemyAt(g, p), { score: val, label: "enemy to hand" }); g.bounceU(a); g.bounceU(b); } });
  S("Bedeviling Stranger", { full: true, play: async (g, p, x) => {
    const bf = x.src && x.src.loc !== BASE ? g.battlefields[x.src.loc] : await battlefieldOpt(g, p, "Choose a battlefield", g.battlefields, 0);
    if (bf && g.unitsAt(bf.idx).length >= 4) { const u = await g.choose(p, enemyAt(g, p, (v) => v.loc === bf.idx), { optional: true, def: maxBy(enemyAt(g, p, (v) => v.loc === bf.idx), val), label: "to hand" }); g.bounceU(u); }
  } });
  S("Bewitching Spirit", { full: true, play: async (g, p) => { const i = await g.option(p, "Who discards 1?", ["Opponent", "You"], 0); await discard(g, i === 0 ? opp(g, p) : p, 1); } });
  S("Bilgewater Bully", { full: true, prof: { dyn: (g, u) => (u.buffed ? { ganking: true } : null) } });
  S("Black Market Broker", { full: true, cast_hidden: async (g, p) => g.gainGold(p, false) });
  S("Blitzcrank - Impassive", { full: true, playbf: async (g, p, x) => { const me = x.src; if (!me) return; const u = await g.choose(p, enemyAt(g, p, (v) => v.loc !== me.loc), { optional: true, def: maxBy(enemyAt(g, p, (v) => v.loc !== me.loc), (v) => -v.might), label: "pull here" }); if (u) await g.moveBy(g.players[u.owner], u, me.loc); },
    hold: async (g, p, x) => g.bounceU(x.src) });
  S("Bloodscent Swarm", { full: true, cost: (g, p) => 2 * (p.conqTurn || 0) });
  S("Blue Sentinel", { full: true, prof: { doubleHold: true }, hold: async (g, p) => { (p.pendingAdd ||= []).push({ dom: null }); } });
  S("Brazen Buccaneer", { full: true, cost: (g, p, c) => (p.hand.filter((k) => k !== c).length ? 2 : 0), play: async (g, p) => discard(g, p, 1) });
  S("Bubble Bot", { full: true, play: async (g, p, x) => { const u = await g.choose(p, g.mine(p).filter((v) => v !== x.src && tag(v.card, "Mech") && v.exhausted), { score: (v) => v.might, label: "ready" }); if (u) u.exhausted = false; } });
  S("Caitlyn - Patrolling", { full: true, prof: { backline: true }, abilities: [{ exhaust: true, cond: { k: "atbf" }, text: "{T}: Deal damage equal to my Might to a unit at a battlefield (only while I'm at a battlefield).", tgt: "enemy", val: 2.5, run: async (g, p, x) => { const me = x.src; if (!me) return; g.dmg(await pick(g, p, x, anyAt(g, p, (u) => atBf(u) && u !== me), { score: enemyFirst(p, me.might) }), me.might); } }] });
  S("Card Sharp", { full: true, play: async (g, p) => { if (await g.yes(p, "Play a Gold token?", true)) g.gainGold(p, false); const o = opp(g, p); if (await g.yes(o, "Card Sharp: play a Gold token? (then the opponent gets another one)", false)) { g.gainGold(o, false); g.gainGold(p, false); } } });
  S("Carnivorous Snapvine", { full: true, play: async (g, p, x) => g.duel(x.src, await g.choose(p, enemyAt(g, p, atBf), { score: (u) => (x.src && x.src.might >= u.lethal ? 1000 : 0) + val(u), label: "fights me" })) });
  // ------------------------------------------------------------------ units C–F
  const tempM = (u, k) => { if (u) u.temp += k; };
  const payIf = async (g, p, cost, q, def = true) => { const c = { energy: 0, power: 0, domains: [], use: "other", ...cost }; if (!g.canPay(p, c) || !await g.yes(p, q, def)) return false; g.pay(p, c); return true; };
  const playIgnoringEnergy = async (g, p, c, loc = BASE) => { // pay only its Power, then play it
    const k = { energy: 0, power: c.power || 0, domains: c.domains || [], use: c.type === "Spell" ? "spell" : "other" };
    if (!g.canPay(p, k)) return false; g.pay(p, k); await g.playFree(p, c, loc); return true;
  };
  S("Clocktower Guardian", { full: true, play: async (g, p) => g.fx(p, "predict", 3), hold: async (g, p) => g.fx(p, "predict", 3), deathknell: async (g, p) => {
    const c = p.library.pop(); if (!c) return; p.banished.push(c); g.log(`${g.pname(p)} banished ${c.name} from the top of the deck`, "play", { p: p.idx });
    const k = { energy: 0, power: c.power || 0, domains: c.domains || [] };
    if (c.type !== "Rune" && g.canPay(p, k) && await g.yes(p, `Play ${c.name} (pay Power only)?`, true)) { p.banished.splice(p.banished.lastIndexOf(c), 1); await playIgnoringEnergy(g, p, c); }
  } });
  S("Coalesced Energy", { full: true, endturn: async (g, p) => { for (const r of p.runes.splice(0)) p.runeDeck.push(r.card); g.channel(p, 4); p.runes.slice(-4).forEach((r) => (r.exhausted = true)); g.log(`${g.pname(p)} renews runes (Coalesced Energy)`, "play", { p: p.idx }); } });
  S("Commander Ledros", { prof: { optKill: { power: 1, max: 4 } } });
  S("Corrupted Dragon", { full: true, prof: { enterReadyIf: { k: "script", f: (g, pi) => g.players[pi].points < RB.VICTORY_SCORE - 3 } }, attack: async (g, p, x) => {
    const me = x.src; if (!me) return;
    for (const u of enemyAt(g, p, (v) => v.loc === me.loc && v.might <= 5)) if (await g.yes(p, `Send ${u.card.name} to base?`, true)) { u.loc = BASE; g.log(`${u.card.name} returns to base`, "move"); }
  } });
  S("Covert Informant", { move: async (g, p, x) => { if (x.src && x.src.empowered) g.draw(p, 1); } });
  S("Crescent Guardian", { full: true, play: async (g, p, x) => { if (x.src && p.spells > 0 && await payIf(g, p, { power: 1, domains: ["Chaos"] }, "Pay {Chaos} to enter ready?")) x.src.exhausted = false; } });
  S("Crimson Pigeons", { full: true, prof: { dyn: (g, u) => (g.combatLoc === u.loc && g.attacker === u.owner && g.unitsOf(u.owner, u.loc).length > 1 ? { might: 2 } : null) } });
  const DAISY = ["Bird", "Cat", "Dog", "Poro"], daisyTags = (g, pi) => DAISY.filter((t) => g.unitsOf(pi).some((u) => tag(u.card, t) || u.xtag === t)).length;
  S("Daisy!", { full: true, prof: { enterReady: true }, cost: (g, p) => daisyTags(g, p.idx), attack: async (g, p, x) => {
    const me = x.src; if (!me || daisyTags(g, p.idx) < 4) return;
    const u = await g.choose(p, enemyAt(g, p, (v) => v.loc === me.loc), { score: val, label: "stun" }); if (u) u.stunned = true;
  } });
  const dame = async (g, p, x) => { const me = x.src; if (!me || !me.empowered) return; const u = await g.choose(p, g.unitsAt(me.loc).filter((v) => v !== me), { score: (v) => v.might, label: "match Might" }); if (u && u.might > me.might) me.temp += u.might - me.might; tempM(me, 1); };
  S("Dame the Despoiler", { attack: dame, defend: dame });
  S("Darius - Trifarian", { full: true, cast_card: async (g, p, x) => { if (p.played === 2 && x.src) { tempM(x.src, 2); x.src.exhausted = false; } } });
  S("Determined Sentry", { full: true, prof: { noBase: true } });
  S("Diana - Lunari", { full: true, sdstart: async (g, p) => {
    if (!await payIf(g, p, { energy: 1 }, "Diana: pay 1 to predict and reveal the top of the deck?")) return;
    await g.fx(p, "predict", 1); const c = p.library[p.library.length - 1]; if (!c) return;
    g.log(`${g.pname(p)} reveals ${c.name}`, "play", { p: p.idx }); if (c.type === "Spell") g.draw(p, 1);
  } });
  S("Disciple of Shen", { full: true, prof: { dyn: (g, u) => (u.loc !== BASE && g.unitsOf(u.owner, u.loc).length === 2 ? { shield: 3 } : null) } });
  S("Dr. Mundo - Expert", { full: true, prof: { dyn: (g, u) => ({ might: g.players[u.owner].trash.length }) }, beginning: async (g, p) => {
    const cs = await g.pickCards(p, [...p.trash], { min: Math.min(3, p.trash.length), max: Math.min(3, p.trash.length), title: "Shuffle 3 cards from your trash into your deck", def: p.trash.slice(0, 3) });
    for (const c of cs) p.trash.splice(p.trash.indexOf(c), 1); g.recycleCards(p, cs);
  } });
  S("Drakehound Packmaster", { full: true, play: async (g, p) => { const o = opp(g, p), c = o.library.pop(); if (!c) return; g.log(`${g.pname(o)} reveals ${c.name}`, "play", { p: o.idx }); o.banished.push(c); o.banished.pop(); await g.playFree(p, c, null); } });
  S("Dramatic Visionary", { full: true, deathknell: async (g, p) => g.fx(p, "predict", 2) });
  S("Draven - Audacious", { full: true, iwin: async (g, p, x) => { const me = x.src; if (!me || me._dvT === g.turn) return; me._dvT = g.turn; await g.fx(p, "point", 1); },
    prof: { onDeath: async (g, u, inCombat) => { if (inCombat) await g.fx(g.players[g.opp(u.owner)], "point", 1); } } });
  S("Draven - Showboat", { full: true, prof: { dyn: (g, u) => ({ might: g.players[u.owner].points }) } });
  S("Dune Devourer", { prof: { optKill: { energy: 2, max: 1 } } });
  S("Dune Drake", { full: true, attack: async (g, p, x) => { const me = x.src; if (me && g.foes(p, me.loc).some((u) => !u.exhausted)) tempM(me, 2); } });
  S("Dune Surfer", { full: true, prof: { ignoreTank: true } });
  S("Eager Apprentice", { full: true, prof: { discount: (g, p, c, u) => (c.type === "Spell" && u.loc !== BASE ? { energy: 1, minE: Math.min(1, c.energy) } : null) } });
  S("Ekko - Revolutionary", { abilities: [{ energy: 1, power: 1, domains: ["Fury"], timing: "action", canUse: (g, p) => p.hand.length > 0, text: "[Action] Discard 1, 1{Fury}: Banish me, then play me to your base, ignoring my cost.", val: 0.3,
    run: async (g, p, x) => { await discard(g, p, 1); if (x.src) await replay(g, x.src, BASE); } }] });
  S("Elder Dragon", { full: true, prof: { deathtouch: true }, play: async (g, p) => {
    const sv = g._actor; g._actor = p.idx;
    for (const loc of [BASE, ...g.battlefields.map((b) => b.idx)]) { const cs = enemyAt(g, p, (u) => u.loc === loc); if (!cs.length) continue; const u = await g.choose(p, cs, { optional: true, def: maxBy(cs, val), label: "1 damage" }); if (u) g.dmg(u, 1); }
    g._actor = sv;
  } });
  S("Elnuk Herd", { full: true, play: async (g, p, x) => { const u = await g.choose(p, g.mine(p).filter((v) => v !== x.src), { score: (v) => v.might + (atBf(v) ? 5 : 0), label: "+3 Might" }); tempM(u, 3); if (x.hidden && x.src && g.units.includes(x.src)) { g.units.splice(g.units.indexOf(x.src), 1); g.recycleCards(p, [x.src.card]); g.log(`${x.src.card.name} returns to the deck`, "play", { p: p.idx }); } } });
  S("Ember Monk", { full: true, cast_hidden: async (g, p) => { for (const u of g.mine(p).filter((v) => v.card.name === "Ember Monk")) tempM(u, 2); } });
  S("Evelynn - Consuming", { cast_hidden: async (g, p) => { for (const u of g.mine(p).filter((v) => v.card.name === "Evelynn - Consuming")) { u.exhausted = false; tempM(u, 1); } } });
  S("Evelynn - Entrancing", { play: async (g, p, x) => { const me = x.src; if (!me || !x.hidden || g.active !== p.idx || !atBf(me)) return; const cs = enemyAt(g, p, (u) => u.loc !== me.loc); const u = await g.choose(p, cs, { optional: true, def: maxBy(cs, (v) => -v.might), label: "pull here" }); if (u) { u.loc = me.loc; g.log(`${u.card.name} is pulled in`, "move"); } } });
  S("Entrenched Boar", { full: true, play: async (g, p, x) => { if (x.src && await g.yes(p, "Entrenched Boar: enter ready (it can't move this turn)?", false)) { x.src.exhausted = false; x.src.noMove = true; } } });
  S("Escaped Grayback", { prof: { empower: { energy: 0, power: 0, domains: [], exhaust: false, killCost: true }, emp: { might: 2, assault: 0, shield: 0, tank: false, ganking: false, deflect: false } } });
  S("Esteemed Hierophant", { full: true, prof: { noSpellDmg: (g, u) => g.players[u.owner].runes.length >= 7 && g._actor != null && g._actor !== u.owner } });
  S("Explosimian", { full: true, hold: async (g, p) => { const loc = await bombSpot(g, p); for (let i = 0; i < 3; i++) bomb(g, p, loc); } });
  const ezr = async (g, p, x) => { const me = x.src; if (!me) return; const u = await g.choose(p, enemyAt(g, p, (v) => v.loc === me.loc), { score: bestKill(me.might), label: "damage" }); const sv = g._actor; g._actor = p.idx; g.dmg(u, me.might); g._actor = sv; };
  S("Ezreal - Dashing", { full: true, prof: { noCombatDmg: true }, attack: ezr, defend: ezr, abilities: [{ power: 1, domains: ["Mind"], timing: "action", cond: { k: "atbf" }, text: "{Mind}: [Action] — Move me to your base.", val: 0.1, run: async (g, p, x) => { if (x.src) await g.moveBy(p, x.src, BASE); } }] });
  S("Ezreal - Prodigy", { prof: { optCut: true } });
  S("Fae Dragon", { full: true, play: async (g, p) => { const cs = g.mine(p).filter((u) => !u.buffed); for (const u of await g.pickCards(p, cs.map((u) => u.card), { min: 0, max: 4, title: "Buff up to 4 units", def: cs.slice(0, 4).map((u) => u.card) })) { const v = cs.find((w) => w.card === u && !w.buffed); if (v) v.buffed = true; } },
    prof: { onSpendBuff: async (g, me) => g.gainGold(g.players[me.owner], false) } });
  S("Fae Porter", { full: true, moveto: async (g, p, x) => { const me = x.src; if (!me) return; const cs = g.mine(p).filter((u) => u !== me && u.loc !== me.loc && !u.noMove); if (!cs.length || !await payIf(g, p, { power: 1, domains: ["Chaos"] }, "Fae Porter: pay {Chaos} to move a unit here?")) return; const u = await g.choose(p, cs, { score: (v) => v.might, label: "move here" }); if (u) await g.moveBy(p, u, me.loc); } });
  S("Fallen Feline", { full: true, play: async (g, p, x) => {
    const o = opp(g, p), names = [...new Set([...o.library, ...o.hand, ...o.trash, ...p.library, ...p.hand].filter((c) => c.type === "Spell").map((c) => c.name))].sort();
    if (!names.length || !x.src) return; const seen = o.hand.filter((c) => c.type === "Spell").map((c) => c.name);
    const i = await g.option(p, "Name a spell", names, Math.max(0, names.indexOf(seen[0]))); x.src.named = names[i]; g.log(`${g.pname(p)} names ${names[i]}`, "play", { p: p.idx });
  } });
  S("Fate Weaver", { full: true, play: async (g, p) => lookPick(g, p, 4, (c) => c.type === "Spell" && c.energy >= 4, "Take a spell (cost ≥4)") });
  const fioraP = async (g, p, x) => { const me = x.src; if (me && g.unitsOf(me.owner, me.loc).length === 1 && g.foes(p, me.loc).length === 1) tempM(me, me.might); };
  S("Fiora - Peerless", { full: true, attack: fioraP, defend: fioraP });
  S("Fiora - Victorious", { full: true, prof: { dyn: (g, u) => (u.card.might + (u.buffed ? 1 : 0) + u.temp + u.gear >= 5 ? { deflect: true, ganking: true, shield: 1 } : null) } });
  S("Fiora - Worthy", { full: true, prof: { onMighty: async (g, me, u) => { const p = g.players[me.owner]; if (u.exhausted && await payIf(g, p, { power: 1, domains: ["Order"] }, `Fiora: pay {Order} to ready ${u.card.name}?`)) u.exhausted = false; } } });
  S("Firebrand Raider", { full: true, prof: { enterReady: true, othersReady: true, noAwaken: true }, play: async (g, p) => { for (const u of g.foes(p)) u.exhausted = false; } });
  S("Fizz - Trickster", { full: true, play: async (g, p) => {
    const cs = p.trash.filter((c) => c.type === "Spell" && c.energy <= 3 && g.canPay(p, { energy: 0, power: c.power || 0, domains: c.domains }));
    const [c] = cs.length ? await g.pickCards(p, cs, { min: 0, max: 1, title: "Play a spell from your trash (pay Power only)", def: [maxBy(cs, (k) => k.energy)] }) : [];
    if (!c) return; p.trash.splice(p.trash.indexOf(c), 1); await playIgnoringEnergy(g, p, c); const i = p.trash.lastIndexOf(c); if (i >= 0) { p.trash.splice(i, 1); g.recycleCards(p, [c]); }
  } });
  S("Flame Chompers", { full: true, prof: { onDiscard: async (g, p, c) => { if (p.trash.includes(c) && await payIf(g, p, { power: 1, domains: ["Fury"] }, "Flame Chompers: pay {Fury} to play it?")) { p.trash.splice(p.trash.lastIndexOf(c), 1); await g.playFree(p, c, null); } } } });
  S("Forsaken Baccai", { full: true, beginning: async (g, p, x) => { if (x.src && p.runes.length < opp(g, p).runes.length) tempM(x.src, 1); } });
  // ------------------------------------------------------------------ units F–K
  const EMP0 = { might: 0, assault: 0, shield: 0, tank: false, ganking: false, deflect: false };
  const utag = (u, t) => tag(u.card, t) || u.xtag === t;
  const readyRunes = (p, k) => { for (const r of p.runes) if (k > 0 && r.exhausted) { r.exhausted = false; k--; } };
  const legAb = (text, run, o = {}) => ({ energy: 0, power: 0, domains: [], exhaust: true, sacrifice: false, xp: 0, timing: "normal", text, ...o, effects: [{ kind: "script", amount: 0, trigger: "act", run, tgt: null, val: 1 }] });
  const choosesFriend = (c) => RB.profile(c).effects.some((e) => ["buff", "pump", "grant", "ready_unit", "move_friend"].includes(e.kind) || (e.kind === "script" && e.trigger === "play" && ["friendly", "any"].includes(e.tgt)));
  const readySomething = async (g, p, not) => { // "ready something that's exhausted": a unit, a rune or a gear
    const us = g.mine(p).filter((u) => u.exhausted && u !== not), rs = p.runes.filter((r) => r.exhausted), gs = [...p.gearExh.keys()].filter((c) => p.gearExh.get(c) > 0);
    const opts = [...(us.length ? ["A unit"] : []), ...(rs.length ? ["A rune"] : []), ...(gs.length ? ["Gear"] : [])]; if (!opts.length) return;
    const k = opts[await g.option(p, "What to ready?", opts, 0)];
    if (k === "A unit") { const u = await g.choose(p, us, { score: (v) => v.might, label: "ready" }); if (u) u.exhausted = false; }
    else if (k === "A rune") rs[0].exhausted = false;
    else { const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Ready a gear" }); if (c) p.gearExh.set(c, p.gearExh.get(c) - 1); }
  };
  S("Fretful Feline", { full: true, prof: { onReady: async (g, u) => tempM(u, 2) } });
  S("Frostcoat Mother", { prof: { empower: { energy: 12, power: 0, domains: [], exhaust: false }, empowerCut: (g, p) => p.runes.length, emp: { ...EMP0, might: 3 } } });
  S("Grumpy Rockbear", { prof: { empower: { energy: 12, power: 0, domains: [], exhaust: false }, empowerCut: (g, p) => p.runes.length, emp: { ...EMP0, deflect: true, shield: 3 } } });
  S("Galio - Indefatigable", { prof: { noCombatDmg: true } });
  S("Gangplank - Naval", { prof: { harmSwap: (g, u) => u.empowered } });
  S("Gearhead", { prof: { dyn: (g, u) => ({ might: (u.equipment || []).reduce((a, c) => a + (RB.profile(c).equip || 0), 0) }) } });
  S("Gentle Gemdragon", { full: true, play: async (g, p) => readyRunes(p, 2), cast_unit: async (g, p, x) => { if (x.card && tag(x.card, "Dragon")) readyRunes(p, 2); } });
  S("Glasc Mixologist", { full: true, deathknell: async (g, p) => {
    const cs = p.trash.filter((c) => c.type === "Unit" && c.energy <= 3 && c.power <= 1 && c.name !== "Glasc Mixologist");
    const [c] = cs.length ? await g.pickCards(p, cs, { min: 0, max: 1, title: "Play a unit from your trash for free", def: [maxBy(cs, (k) => k.might)] }) : [];
    if (c) { p.trash.splice(p.trash.indexOf(c), 1); await g.playFree(p, c, null); }
  } });
  const graves = async (g, p, x) => { const me = x.src; if (!me) return; const sv = g._actor; g._actor = p.idx; for (const u of g.foes(p, me.loc)) g.dmg(u, me.might); g._actor = sv; };
  S("Graves - Blasting Through", { full: true, prof: { noCombatDmg: true }, attack: graves, defend: graves });
  S("Grim Apothecary", { full: true, play: async (g, p, x) => { const cs = g.mine(p).filter((u) => atBf(u) && u !== x.src); const u = await g.choose(p, cs, { optional: true, def: maxBy(cs.filter((v) => v.damage > 0), (v) => v.card.energy), label: "to hand" }); g.bounceU(u); } });
  S("Guardian of the Passage", { full: true, hold: async (g, p) => { const cs = p.trash.filter((c) => c.type === "Unit" || c.type === "Gear"); const [c] = cs.length ? await g.pickCards(p, cs, { min: 0, max: 1, title: "Take to hand from the trash", def: [maxBy(cs, (k) => k.energy)] }) : []; if (c) { p.trash.splice(p.trash.indexOf(c), 1); p.hand.push(c); } } });
  S("Gust Monk", { full: true, prof: { optCost: { energy: 1, power: 0, domains: [] } }, play: async (g, p, x) => {
    if (!x.paid) return; const o = opp(g, p), all = [...o.trash, ...p.trash]; if (!all.length) return;
    const [c] = await g.pickCards(p, all, { min: 1, max: 1, title: "Banish a card from the trash", def: [o.trash[0] || p.trash[0]] }); if (!c) return;
    const q = o.trash.includes(c) ? o : p; q.trash.splice(q.trash.indexOf(c), 1); q.banished.push(c);
    const u = await g.choose(p, g.units, { score: (v) => (v.owner === p.idx ? 100 : 0) + v.might + (atBf(v) ? 5 : 0), label: "Assault 2" }); if (u) u.tk.assault = (u.tk.assault || 0) + 2;
  } });
  S("Heartening Soul", { full: true, play: async (g, p) => { p.legendExh = false; },
    prof: { legendAbil: [legAb("{T}: Give a unit +3 Might this turn. (Heartening Soul)", async (g, p) => tempM(await g.choose(p, g.mine(p), { score: (u) => u.might + (atBf(u) ? 10 : 0), label: "+3 Might" }), 3))] } });
  S("Heimerdinger - Inventor", { full: true, prof: { copyTap: true } });
  S("Herald of Scales", { full: true, prof: { discount: (g, p, c) => (c.type === "Unit" && tag(c, "Dragon") ? { energy: 2, minE: Math.min(1, c.energy) } : null) } });
  S("Herald of the Emperor", { full: true, play: async (g, p, x) => { const u = await g.choose(p, g.mine(p), { score: (v) => 5 - v.card.might, label: "base Might = 5" }); if (u) u.temp += 5 - u.card.might; } });
  S("Hungry Wolf", { full: true, abilities: [{ power: 1, domains: ["Order"], canUse: (g, p, a) => p.choseEnemyT === g.turn && a.unit._hwT !== g.turn, text: "{Order}: Ready me and give me +1 Might this turn (once per turn, if you've chosen an enemy unit).", val: 0.5,
    run: async (g, p, x) => { if (!x.src) return; x.src._hwT = g.turn; x.src.exhausted = false; tempM(x.src, 1); } }] });
  S("Hwei - Brooding Painter", { full: true, move: async (g, p, x) => {
    g.draw(p, 1); if (!p.hand.length) return;
    const [c] = await g.pickCards(p, [...p.hand], { min: 1, max: 1, title: "Discard 1", def: [[...p.hand].sort((a, b) => (a.energy + a.power) - (b.energy + b.power))[0]] });
    p.hand.splice(p.hand.indexOf(c), 1); p.trash.push(c); await g.discarded(p, c); await g.afterDiscard(p);
    if (c.type === "Spell") g.draw(p, 1); else if (c.type === "Gear") readyRunes(p, 2); else if (c.type === "Unit") tempM(x.src, 3);
  } });
  S("Iascylla", { full: true, hold: async (g, p, x) => { const me = x.src; if (!me) return; const loc = me.loc; (g.mainFns ||= []).push({ p: p.idx, fn: async (g2) => { const cs = enemyAt(g2, p, (u) => u.loc !== loc); const u = await g2.choose(p, cs, { optional: true, def: maxBy(cs, (v) => -v.might), label: "move to this battlefield" }); if (u) { u.loc = loc; g2.log(`${u.card.name} is moved`, "move"); await g2.contest(p, loc); } } }); } });
  const tent = async (g, p) => g.token(p, 1, "Tentacle", await g.tokLoc(p, 1, "Tentacle"));
  S("Illaoi - Prophet of the Great Kraken", { full: true, play: tent, conquer: tent, hold: tent, prof: { dyn: (g, u) => ({ might: g.unitsOf(u.owner).filter((v) => v.card.isToken).length }) } });
  S("Imposing Challenger", { full: true, move: async (g, p, x) => { const me = x.src; if (!me || !atBf(me)) return; const cs = enemyAt(g, p, (u) => u.loc === me.loc && u.might < me.might); const u = await g.choose(p, cs, { optional: true, def: maxBy(cs, val), label: "move to another battlefield" }); if (u) await moveEnemy(g, p, u, g.battlefields.map((b) => b.idx).filter((i) => i !== me.loc)); } });
  S("Insightful Investigator", { full: true, play: async (g, p) => {
    const o = opp(g, p); g.log(`${g.pname(o)} reveals their hand: ${o.hand.map((c) => c.name).join(", ") || "empty"}`, "play", { p: o.idx });
    if (p.xp < 2 || !o.hand.length || !await g.yes(p, "Pay 2 XP and choose a card from the opponent's hand?", true)) return;
    const [c] = await g.pickCards(p, [...o.hand], { min: 1, max: 1, title: "The opponent discards this card", def: [maxBy(o.hand, (k) => k.energy + k.power)] }); if (!c) return;
    p.xp -= 2; o.hand.splice(o.hand.indexOf(c), 1); o.trash.push(c); await g.discarded(o, c); await g.afterDiscard(o); g.draw(o, 1);
  } });
  S("Irelia - Fervent", { prof: { onReady: async (g, u) => tempM(u, 1), onChosen: async (g, u) => tempM(u, 1) } });
  S("Irelia - Graceful", { full: true, prof: { discount: (g, p, c, u) => (c.type === "Spell" && (g._pendTgt === undefined ? choosesFriend(c) : g._pendTgt === u) ? (c.energy > 0 ? { energy: 1 } : { power: 1 }) : null) } });
  S("Iridescent Avian", { full: true, abilities: [{ exhaust: true, text: "{T}: [Buff] a unit. If it's already buffed, give it +2 Might this turn instead.", val: 1, run: async (g, p, x) => { const u = await g.choose(p, g.units, { score: (v) => (v.owner === p.idx ? 100 : 0) + (v.buffed ? 0 : 5) + v.might, label: "buff" }); if (!u) return; if (u.buffed) tempM(u, 2); else u.buffed = true; } }] });
  S("Irresistible Faefolk", { full: true, moveto: async (g, p, x) => { const me = x.src; if (!me) return; const cs = enemyAt(g, p, (u) => u.loc !== me.loc); const u = await g.choose(p, cs, { optional: true, def: maxBy(cs.filter((v) => v.might < me.might), val), label: "pull in" }); if (u) { u.loc = me.loc; g.log(`${u.card.name} is pulled to ${g.battlefields[me.loc].card.name}`, "move"); } } });
  const ivTags = ["Bird", "Cat", "Dog", "Poro"], ivAll = (g, pi) => ivTags.every((t) => g.unitsOf(pi).some((u) => utag(u, t)));
  const ivScore = async (g, p) => { if (ivAll(g, p.idx)) await g.fx(p, "point", 1); };
  S("Ivern - Friend to All", { full: true, play: async (g, p, x) => { if (!x.src) return; const miss = ivTags.findIndex((t) => !g.mine(p).some((u) => utag(u, t))); const i = await g.option(p, "Ivern gets a tag", ivTags, Math.max(0, miss)); x.src.xtag = ivTags[i]; }, conquer: ivScore, hold: ivScore });
  const ivNur = async (g, p) => {
    const top = g.top(p, 3), ok = top.filter((c) => c.type === "Unit"); const [c] = ok.length ? await g.pickCards(p, ok, { min: 0, max: 1, title: "Take a unit" }) : [];
    if (c) { g.takeFromDeck(p, c); p.hand.push(c); g.log(`${g.pname(p)} takes ${c.name} from the deck`, "play", { p: p.idx }); }
    g.recycleCards(p, top.filter((k) => k !== c));
    if (c && ivTags.some((t) => tag(c, t))) { const u = await g.choose(p, g.mine(p).filter((v) => !v.buffed), { score: (v) => v.might, label: "buff" }); if (u) u.buffed = true; }
  };
  S("Ivern - Nurturer", { full: true, play: ivNur, hold: ivNur });
  S("Janna - Savior", { full: true, play: async (g, p, x) => { const me = x.src; if (!me) return; for (const u of g.mine(p).filter((v) => v.loc === me.loc)) u.damage = 0; if (!atBf(me)) return; const cs = enemyAt(g, p, (u) => u.loc === me.loc); const u = await g.choose(p, cs, { score: val, label: "to base" }); if (u) { u.loc = BASE; g.log(`${u.card.name} returns to base`, "move"); } } });
  S("Jarvan IV - Martial Paragon", { full: true, prof: { deployAction: true }, conquer: async (g, p, x) => { const me = x.src; if (me && atBf(me) && g.battlefields[me.loc].gear.some((d) => d.owner === p.idx)) { g.channel(p, 1); const r = p.runes[p.runes.length - 1]; if (r) r.exhausted = true; } } });
  S("Jarvan IV - Royal Heir", { attack: async (g, p, x) => { const me = x.src; if (!me || !atBf(me)) return; const cs = g.mine(p).filter((u) => u.loc !== me.loc && !u.noMove); const u = await g.choose(p, cs, { optional: true, def: maxBy(cs.filter((v) => !v.exhausted), (v) => v.might), label: "join the attack" }); if (u) { u.loc = me.loc; g.log(`${u.card.name} joins at ${g.battlefields[me.loc].card.name}`, "move"); } } });
  S("Jaull-Fish", { cost: (g, p) => 2 * g.mine(p).filter((u) => u.might >= 5).length });
  S("Jax - Unmatched", { prof: { qdAll: true } });
  S("Jayce - Brilliant Inventor", { full: true, play: async (g, p, x) => readySomething(g, p, x.src), cast_gear: async (g, p, x) => { const me = x.src; if (!me || !x.card || x.card.isToken || me._jbT === g.turn) return; me._jbT = g.turn; await readySomething(g, p, me); } });
  S("Jayce - Hammer in Hand", { full: true, prof: { onReady: async (g, u) => { const p = g.players[u.owner]; const i = await g.option(p, "Jayce: choose for this turn", ["Assault 2", "Deflect 2", "Ganking"], 0); if (i === 0) u.tk.assault = (u.tk.assault || 0) + 2; else if (i === 1) u.tk.deflect = 2; else u.tk.ganking = true; } } });
  S("Jayce - Man of Progress", { full: true, prof: { discount: (g, p, c) => (p.jmpT === g.turn && c.type === "Gear" && c.energy <= 7 ? { energy: c.energy } : null) }, play: async (g, p) => {
    const gs = g.allGear(p.idx).filter((c) => !c.isToken || true); if (!gs.length) return;
    const [c] = await g.pickCards(p, gs, { min: 0, max: 1, title: "Destroy your gear (then you play a gear from hand without Energy)", def: p.hand.some((k) => k.type === "Gear" && k.energy >= 3) ? [[...gs].sort((a, b) => a.energy - b.energy)[0]] : [] });
    if (!c) return; await g.killGear(c); p.jmpT = g.turn;
    (g.playHooks ||= []).push({ p: p.idx, turn: g.turn, fn: async (g2, card) => { if (card.type === "Gear" && card.energy <= 7 && p.jmpT === g2.turn) p.jmpT = null; } });
  } });
  S("Jhin - Meticulous Killer", { cost: (g, p, c) => (p.bigSpellT === g.turn ? { energy: c.energy, power: -1 } : 0) });
  S("Jinx - Rebel", { full: true, prof: { onAnyDiscard: async (g, u) => { u.exhausted = false; tempM(u, 1); } } });
  S("K'Sante - Dauntless", (() => { const f = async (g, p, x) => { const me = x.src; if (!me) return; const u = await g.choose(p, g.mine(p).filter((v) => v.loc === me.loc), { score: (v) => v.prof.shield + v.bsum("shield"), label: "double Shield" }); if (u) u.tk.shield = (u.tk.shield || 0) + u.prof.shield + u.bsum("shield"); }; return { attack: f, defend: f }; })());
  S("Kai'Sa - Evolutionary", { conquer: async (g, p) => {
    const cs = p.trash.filter((c) => c.type === "Spell" && c.energy < p.points && g.canPay(p, { energy: 0, power: c.power || 0, domains: c.domains }));
    const [c] = cs.length ? await g.pickCards(p, cs, { min: 0, max: 1, title: "Play a spell from your trash without Energy", def: [maxBy(cs, (k) => k.energy)] }) : [];
    if (!c) return; p.trash.splice(p.trash.indexOf(c), 1); await playIgnoringEnergy(g, p, c); const i = p.trash.lastIndexOf(c); if (i >= 0) { p.trash.splice(i, 1); g.recycleCards(p, [c]); }
  } });
  S("Kai'Sa - Rebel", { prof: { spellsReaction: true } });
  S("Karthus - Eternal", { full: true, prof: { dkTwice: true } });
  S("Katarina - Reckless", { full: true, prof: { onHide: true }, cast_hidden: async (g, p) => { const u = await g.choose(p, enemyAt(g, p), { score: bestKill(2), label: "2 damage" }); const sv = g._actor; g._actor = p.idx; g.dmg(u, 2); g._actor = sv; } });
  S("Kato the Arm", { moveto: async (g, p, x) => { const me = x.src; if (!me) return; const u = await g.choose(p, g.mine(p).filter((v) => v !== me), { score: (v) => v.might + (atBf(v) ? 5 : 0), label: "pass keywords and Might" }); if (!u) return; tempM(u, me.might); for (const k of ["deflect", "ganking", "tank", "backline"]) if (me[k]) u.tk[k] = true; const a = me.prof.assault + me.bsum("assault"), s2 = me.prof.shield + me.bsum("shield"); if (a) u.tk.assault = (u.tk.assault || 0) + a; if (s2) u.tk.shield = (u.tk.shield || 0) + s2; } });
  S("Kayle - Justified", { full: true, prof: { empMax: 3, emp: { ...EMP0 }, dyn: (g, u) => ({ might: 2 * (u.empN || 0), ...((u.empN || 0) >= 3 ? { deflect: 3, ganking: true } : {}) }) } });
  // ------------------------------------------------------------------ units K–O
  const wardenBlocks = (g, pi) => g.units.some((w) => w.owner !== pi && w.prof.warden && atBf(w));
  const pay2stun = async (g, p) => { if (!await payIf(g, p, { energy: 2 }, "Kennen: pay 2 to stun a unit?", g.foes(p).some((u) => !u.stunned))) return; const u = await g.choose(p, anyAt(g, p), { score: (v) => (v.owner !== p.idx ? 100 : 0) + v.might, label: "stun" }); if (u) u.stunned = true; };
  S("Kayn - Unleashed", { prof: { noDmg: (g, u) => u.moves >= 2 } });
  S("Keeper of Law", { full: true, cost: (g, p) => (g.battlefields.some((b) => b.controller === p.idx && g.unitsAt(b.idx).length === 2) ? { energy: 2, power: 1 } : 0) });
  S("Keeper of Masks", { play: async (g, p, x) => { const me = x.src; if (!me) return; for (let i = 0; i < 2; i++) { const c = RB.makeCard({ name: me.card.name, type: "Unit", might: me.card.might, supertype: "Token", tags: me.card.tags, domains: me.card.domains, text: me.card.text }); g.spawn(p.idx, c, me.loc, true); } g.log(`${g.pname(p)} creates two reflections of ${me.card.name}`, "play", { p: p.idx }); } });
  S("Kennen - Keeper of Balance", { full: true, play: pay2stun, attack: pay2stun, prof: { dyn: (g, u) => (atBf(u) && g.unitsAt(u.loc).some((v) => v.owner !== u.owner && v.stunned) ? { might: 2 } : null) } });
  S("Kennen - Storm of Shuriken", { full: true, play: async (g, p) => { g.burn((await p.agent.burnWho(g, p, 2)) ? opp(g, p) : p, 2); }, conquer: async (g, p) => {
    const cs = p.trash.filter((c) => c.type === "Spell"); const [c] = cs.length ? await g.pickCards(p, cs, { min: 0, max: 1, title: "Give a spell Flow this turn", def: [maxBy(cs, (k) => k.energy)] }) : []; if (!c) return;
    (g.extraFlow ||= new Map()).set(c, { energy: c.energy, power: c.power, domains: c.domains }); (g.endFns ||= []).push((g2) => { if (g2.extraFlow) g2.extraFlow.delete(c); });
  } });
  S("Kha'Zix - Evolving Hunter", { attack: async (g, p, x) => { const me = x.src; if (!me || p.xp < 3) return; const cs = enemyAt(g, p, (u) => u.loc === me.loc); if (!cs.length || !await g.yes(p, "Kha'Zix: spend 3 XP for damage equal to Might?", true)) return; p.xp -= 3; const u = await g.choose(p, cs, { score: bestKill(me.might), label: "damage" }); const sv = g._actor; g._actor = p.idx; g.dmg(u, me.might); g._actor = sv; } });
  S("Kharox", { full: true, empowered: async (g, p) => {
    const o = opp(g, p); g.burn(o, 3); const us = o.trash.filter((c) => c.type === "Unit");
    const [c] = us.length ? await g.pickCards(p, us, { min: 0, max: 1, title: "Play a unit from the opponent's trash for free", def: [maxBy(us, (k) => k.might)] }) : [];
    if (c) { o.trash.splice(o.trash.indexOf(c), 1); await g.playFree(p, c, null); }
  } });
  S("Kinkou Monk", { full: true, play: async (g, p, x) => { const cs = g.mine(p).filter((u) => u !== x.src && !u.buffed); for (const c of await g.pickCards(p, cs.map((u) => u.card), { min: 0, max: 2, title: "Buff up to 2 units", def: cs.slice(0, 2).map((u) => u.card) })) { const v = cs.find((w) => w.card === c && !w.buffed); if (v) v.buffed = true; } } });
  S("Kraken Hunter", { prof: { optKill: { power: 1, max: 2, buff: true } } });
  S("LeBlanc - Everywhere at Once", { prof: { noTemp: true } });
  S("Lee Sin - Ascetic", { full: true, abilities: [{ exhaust: true, text: "{T}: Buff me (any number of buffs).", val: 1, run: async (g, p, x) => { const me = x.src; if (!me) return; if (me.buffed) me.xbuff = (me.xbuff || 0) + 1; else me.buffed = true; } }] });
  S("Lee Sin - Centered", { full: true, prof: { auraFn: (g, src, u) => (u !== src && u.buffed && u.loc === src.loc ? { might: 2 } : null) } });
  S("Legion Marauder", { prof: { empower: { energy: 1, power: 0, domains: [], exhaust: false }, empowerAlt: { energy: 0, power: 1, domains: ["Body"] }, emp: { ...EMP0, might: 1 } } });
  S("Leona - Zealot", { full: true, prof: { enterReadyIf: { k: "script", f: (g, pi) => g.players[g.opp(pi)].points >= RB.VICTORY_SCORE - 3 },
    foeAura: (g, src, u) => { if (!u.stunned || u.loc !== src.loc || !atBf(src)) return null; const raw = u.card.might + (u.buffed ? 1 : 0) + u.temp + u.gear; return { might: -Math.max(0, Math.min(8, raw - 1)) }; } } });
  S("Lillia - Protector of Dreams", { full: true, prof: { onToken: (g, me) => tempM(me, 1), auraFn: (g, src, u) => (u.card.isToken ? { tank: true } : null) } });
  S("Loyal Pup", { full: true, prof: { joinDefense: true } });
  S("Lucian - Gunslinger", { attack: async (g, p, x) => { const me = x.src; if (!me) return; const a = me.prof.assault + me.bsum("assault"); const u = await g.choose(p, enemyAt(g, p, (v) => v.loc === me.loc), { score: bestKill(a), label: "damage" }); const sv = g._actor; g._actor = p.idx; g.dmg(u, a); g._actor = sv; } });
  S("Lulu - Whimsical", { full: true, move: async (g, p, x) => { const cs = g.units.filter((u) => u !== x.src && (u.owner === p.idx || !u.untgt)); const u = await g.choose(p, cs, { optional: true, def: maxBy(cs, (v) => (v.owner === p.idx ? 4 - v.card.might : v.card.might - 4)), label: "base Might = 4" }); if (u) u.temp += 4 - u.card.might; } });
  S("Lux - Illuminated", { full: true, cast_spell: async (g, p, x) => { if (x.card && x.card.energy >= 5) for (const u of g.mine(p).filter((v) => v.card.name === "Lux - Illuminated")) tempM(u, 3); } });
  S("Maduli the Gatekeeper", { full: true, prof: { noReady: true }, abilities: [{ power: 1, domains: ["Chaos"], text: "{Chaos}: Move me to an occupied enemy battlefield if my Might is greater than the total Might of enemy units there.", val: 1,
    canUse: (g, p, a) => g.battlefields.some((b) => b.controller !== p.idx && g.foes(p, b.idx).length && a.unit.might > g.foes(p, b.idx).reduce((s, u) => s + u.might, 0)),
    run: async (g, p, x) => { const me = x.src; if (!me) return; const ok = g.battlefields.filter((b) => b.controller !== p.idx && g.foes(p, b.idx).length && me.might > g.foes(p, b.idx).reduce((s, u) => s + u.might, 0)); const b = await battlefieldOpt(g, p, "Where to?", ok); if (b) await g.moveBy(p, me, b.idx); } }] });
  S("Mageseeker Investigator", { full: true, prof: { moveTax: true } });
  S("Mageseeker Warden", { full: true, prof: { warden: true } });
  S("Magma Wurm", { full: true, prof: { othersReadyMine: true } });
  S("Malzahar - Fanatic", { full: true, abilities: [{ exhaust: true, timing: "action", text: "Kill a friendly unit or gear, {T}: [Action] — [Add] {Rainbow}{Rainbow}.", val: 0.2, canUse: (g, p, a) => g.mine(p).some((u) => u !== a.unit) || g.allGear(p.idx).length > 0,
    run: async (g, p, x) => { const us = g.mine(p).filter((u) => u !== x.src), gs = g.allGear(p.idx); const i = us.length && gs.length ? await g.option(p, "What to kill?", ["A unit", "Gear"], gs.some((c) => c.isToken) ? 1 : 0) : us.length ? 0 : 1;
      if (i === 0) g.killU(await g.choose(p, us, { score: (u) => -val(u), label: "kill" })); else { const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Destroy gear", def: [[...gs].sort((a, b) => a.energy - b.energy)[0]] }); if (c) await g.killGear(c); }
      await g.cleanup(); p.pool.push({ dom: null }, { dom: null }); g.log(`${g.pname(p)} adds 2 Power of any domain`, "play", { p: p.idx }); } }] });
  S("Master Yi - Unstoppable", { full: true, cost: (g, p) => (p.xp >= 11 ? { energy: 6, power: 3 } : p.xp >= 6 ? { energy: 4, power: 2 } : p.xp >= 3 ? { energy: 2, power: 1 } : 0), prof: { untargetable: (g, u) => g.players[u.owner].xp >= 16 } });
  S("Megatusk", { full: true, abilities: [{ xp: 3, text: "Spend 3 XP: Give your units here [Ganking] this turn.", val: 0.5, cond: { k: "atbf" }, run: async (g, p, x) => { if (x.src) for (const u of g.mine(p).filter((v) => v.loc === x.src.loc)) u.tk.ganking = true; } }] });
  S("Mel - Defiant Soul", { full: true, prof: { empower: { energy: 0, power: 0, domains: [], exhaust: false, discardSpell: true } }, empowered: async (g, p) => { const u = await g.choose(p, enemyAt(g, p, (v) => atBf(v) && v.might <= 3), { score: val, label: "banish" }); g.banishU(u); } });
  S("Mel - Newly Awakened", { prof: { melUncounter: true } });
  S("Meticulous Restorationist", { full: true, prof: { trashPlay: { when: (g, p, c) => c.energy >= 7, cost: { energy: 0, power: 1, domains: ["Order"] } } } });
  S("Minah Swiftfoot", { full: true, moveto: async (g, p) => { const i = await g.option(p, "Minah: choose", ["Each player discards 1", "Each player draws 1"], opp(g, p).hand.length > p.hand.length ? 0 : 1); for (const q of [p, opp(g, p)]) if (i === 0) await discard(g, q, 1); else g.draw(q, 1); } });
  S("Mindsplitter", { full: true, play: async (g, p) => { const o = opp(g, p); g.log(`${g.pname(o)} reveals their hand: ${o.hand.map((c) => c.name).join(", ") || "empty"}`, "play", { p: o.idx }); if (!o.hand.length) return; const [c] = await g.pickCards(p, [...o.hand], { min: 1, max: 1, title: "The opponent discards this card", def: [maxBy(o.hand, (k) => k.energy + k.power)] }); if (c) { o.hand.splice(o.hand.indexOf(c), 1); o.trash.push(c); await g.discarded(o, c); await g.afterDiscard(o); } } });
  S("Minotaur Reckoner", { full: true, prof: { noBaseAll: true } });
  S("Miss Fortune - Buccaneer", { full: true, prof: { playOpen: true, openAll: true } });
  S("Miss Fortune - Captain", { firstmove: async (g, p, x) => readySomething(g, p, x.src) });
  S("Momentary Companion", { full: true, play: async (g, p, x) => { if (x.src && g.active !== p.idx) x.src.temporary = true; } });
  S("Monch", { full: true, cost: (g, p) => (g.foes(p).some((u) => u.stunned) ? 2 : 0), prof: { enterReadyIf: { k: "script", f: (g, pi) => g.unitsOf(g.opp(pi)).some((u) => u.stunned) } } });
  S("Mordekaiser - Twice Slain", { full: true, prof: { wouldDie: async (g, u) => {
    const p = g.players[u.owner], cs = g.unitsOf(u.owner).filter((v) => v !== u && v.damage < Math.max(1, v.might));
    if (u._mkT === g.turn || !cs.length || !await g.yes(p, "Mordekaiser: kill one of your units to save him?", true)) return false;
    u._mkT = g.turn; g.killU(await g.choose(p, cs, { score: (v) => -val(v), label: "kill instead of Mordekaiser" })); u.damage = 0; u.exhausted = true; u.loc = BASE; g.log("Mordekaiser returns to base instead of dying", "move"); return true;
  } } });
  S("Morgana - Vindictive", { play: async (g, p) => { const cs = anyAt(g, p, (u) => u.damage > 0); const u = await g.choose(p, cs, { score: (v) => (v.owner !== p.idx ? 1000 : -1000) + (v.damage * 2 >= v.might ? 100 : 0) + val(v), label: "damage = marked" }); if (u) g.dmg(u, u.damage); } });
  S("Mournful Witness", { full: true, prof: { afterCombat: async (g, u) => { if (!u.empowered) { u.empowered = true; u.empN = 1; g.log(`${u.card.name} is empowered`, "play"); } }, emp: { ...EMP0, might: 2 } } });
  S("Nami - Headstrong", { full: true, prof: { optCost: { energy: 0, power: 1, domains: ["Calm"] } }, play: async (g, p, x) => { if (!x.paid) return; const u = await g.choose(p, enemyAt(g, p), { score: val, label: "stun" }); if (u) u.stunned = true; },
    hold: async (g, p) => { let done = false; (g.playHooks ||= []).push({ p: p.idx, turn: g.turn, fn: async (g2, c, self) => { if (done || c.type !== "Unit" || !self) return; done = true; self.exhausted = false; self.buffed = true; } }); } });
  S("Nasus - Ascended", { conquer: async (g, p, x) => { if (x.src && x.src.empowered) await g.fx(p, "point", 1); } });
  S("Needlessly Large Yordle", { cost: (g, p) => { const k = p.holdPtsT === g.turn ? p.holdPts || 0 : 0; return { energy: 2 * k, power: k }; } });
  S("Noxian Demolitionist", { full: true, conquer: async (g, p, x) => { const me = x.src; if (!me) return; const gs = g.allGear().filter((c) => c.energy <= me.might && (g.gearOwner(c) !== p.idx || c.isToken)); const [c] = gs.length ? await g.pickCards(p, gs, { min: 0, max: 1, title: "Destroy gear", def: gs.filter((c) => g.gearOwner(c) !== p.idx).slice(0, 1) }) : []; if (c) await g.killGear(c); } });
  S("Noxian Emissary", { deathknell: async (g, p, x) => { if (x.src && x.src.empowered) { g.token(p, 1, "Recruit"); g.token(p, 1, "Recruit"); } } });
  S("Noxus Saboteur", { full: true, prof: { noReveal: true } });
  S("Oasis Raider", { full: true, beginning: async (g, p, x) => { if (x.src && p.runes.length < opp(g, p).runes.length) { tempM(x.src, 2); x.src.tk.ganking = true; } } });
  S("Ocean Drake", { full: true, prof: { playOpen: true }, play: async (g, p, x) => { const cs = anyAt(g, p, (u) => !tag(u.card, "Dragon") && u !== x.src); const u = await g.choose(p, cs, { optional: true, def: maxBy(cs.filter((v) => v.owner !== p.idx), val), label: "to hand" }); g.bounceU(u); } });
  S("Ol' Poro", { full: true, canPlay: (g, p) => (p.turnsTaken || 0) > 3 });
  S("Orianna - Exquisite", { prof: { noCombatDmg: (g, u) => !(atBf(u) && (g.battlefields[u.loc].gear.some((d) => d.owner === u.owner) || g.unitsOf(u.owner, u.loc).some((v) => (v.equipment || []).length))) } });
  // ------------------------------------------------------------------ units O–S
  const revealTop = async (g, p) => { if (typeof preReveal === "function") await preReveal(g, p); const c = p.library[p.library.length - 1]; if (c) { g.log(`${g.pname(p)} reveals ${c.name}`, "play", { p: p.idx }); onRevealed(g, p, [c]); } return c; };
  const mightyCard = (c) => c.type === "Unit" && c.might >= 5;
  const xpOpt = (xp, energy = 0, botUse = true) => ({ xpCut: { xp, energy, botUse } });
  const killFriendlyAny = async (g, p, not) => { const us = g.mine(p).filter((u) => u !== not), gs = g.allGear(p.idx).filter((c) => c !== not); if (!us.length && !gs.length) return false;
    const i = us.length && gs.length ? await g.option(p, "What to kill?", ["A unit", "Gear"], gs.some((c) => c.isToken) ? 1 : 0) : us.length ? 0 : 1;
    if (i === 0) g.killU(await g.choose(p, us, { score: (u) => -val(u), label: "kill" })); else { const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Destroy gear", def: [[...gs].sort((a, b) => a.energy - b.energy)[0]] }); if (c) await g.killGear(c); }
    await g.cleanup(); return true; };
  S("Orianna - Mechanical Marvel", { full: true, prof: { discount: (g, p, c, u) => (c.type === "Gear" && atBf(u) && u._omT !== g.turn ? (c.energy > 0 ? { energy: 1 } : { power: 1 }) : null), discountUsed: (g, u) => { u._omT = g.turn; } } });
  const ornn = async (g, p) => lookPick(g, p, 4, (c) => c.type === "Gear", "Take a gear");
  S("Ornn - Blacksmith", { full: true, play: ornn, hold: ornn });
  S("Ornn - Forge God", { prof: { dyn: (g, u) => ({ might: g.allGear(u.owner).length }) } });
  S("Overloaded Traveler", { full: true, prof: { dyn: (g, u) => (atBf(u) && g.battlefields[u.loc].gear.some((d) => d.owner === u.owner) ? { might: 1 } : null) } });
  S("Overzealous Fan", { full: true, defend: async (g, p, x) => { const me = x.src; if (!me) return; const cs = g.foes(p, me.loc); if (!cs.length || !await g.yes(p, "Overzealous Fan: sacrifice itself to send the attacker to base?", cs.some((u) => u.might > me.might))) return; const u = await g.choose(p, cs, { score: val, label: "to base" }); g.killU(me); if (u) { u.loc = BASE; g.log(`${u.card.name} returns to base`, "move"); } await g.cleanup(); } });
  S("Pakaa Protector", { full: true, move: async (g, p, x) => { const c = await revealTop(g, p); if (!c) return; if (c.type === "Unit") g.draw(p, 1); else { p.library.pop(); p.trash.push(c); tempM(x.src, 2); } } });
  S("Party Crasher", { cost: (g, p) => g.mine(p).filter((u) => u.exhausted).length });
  S("Perched Grimwyrm", { full: true, prof: { onlyConq: true }, canPlay: (g, p) => p.conqT === g.turn && (p.conqSet || new Set()).size > 0 });
  S("Petal Pixie", { full: true, prof: { dyn: (g, u) => (atBf(u) ? { might: g.unitsOf(u.owner, u.loc).filter((v) => v.temporary || v.prof.temporary).length } : null) } });
  S("Pickpocket", { full: true, play: async (g, p) => { const gs = g.allGear().filter((c) => c.energy <= 1); const [c] = gs.length ? await g.pickCards(p, gs, { min: 0, max: 1, title: "Destroy gear (cost ≤1)", def: gs.filter((c) => g.gearOwner(c) !== p.idx).slice(0, 1) }) : []; if (c) { await g.killGear(c); g.gainGold(p, false); } } });
  S("Piltovan Guidebot", { full: true, cast_card: async (g, p, x) => { const me = x.src; if (!me || !x.card) return; const cur = me.card.might + (me._gbT === g.turn ? me._gbD : 0), nv = x.card.energy; if (nv === cur || !await g.yes(p, `Guidebot: base Might = ${nv}?`, nv > cur)) return; me.temp += nv - cur; me._gbD = nv - me.card.might; me._gbT = g.turn; } });
  S("Pit Crew", { full: true, cast_gear: async (g, p, x) => { if (x.src) x.src.exhausted = false; } });
  S("Plaza Guardian", { cost: (g, p) => g.allGear(p.idx).length });
  S("Poppy - Defender of the Meek", { prof: xpOpt(3, 3) });
  S("Poppy - Paragon", { play: async (g, p, x) => { if (opp(g, p).points >= RB.VICTORY_SCORE - 3) { if (x.src) x.src.exhausted = false; p.xp += 3; } } });
  S("Prepared Neophyte", { full: true, prof: { dyn: (g, u) => (g.players[u.owner].bigSpellT === g.turn ? { might: 4 } : null) } });
  S("Prize of Progress", { full: true, prof: { onGearAbility: async (g, u) => tempM(u, 1) } });
  S("Profiteer", { full: true, play: async (g, p, x) => {
    const has = g.mine(p).filter((u) => u.empowered), want = g.mine(p).filter((u) => u.prof.empower && !u.empowered);
    if (!has.length || !want.length) return;
    const a = await g.choose(p, has, { optional: true, def: maxBy(has, (u) => -u.might), label: "remove Empowered" }); if (!a) return;
    const b = await g.choose(p, want.filter((u) => u !== a), { score: (u) => u.might, label: "empower" }); if (!b) return;
    a.empowered = false; a.empN = 0; b.empowered = true; b.empN = 1; g.log(`${g.pname(p)} moves Empowered from ${a.card.name} to ${b.card.name}`, "play", { p: p.idx });
  } });
  S("Punching Poro", { prof: { empower: { energy: 0, power: 0, domains: [], exhaust: false, discardAny: true }, emp: { ...EMP0, might: 1 } } });
  S("Pyke - Returned", { full: true, prof: { onEnemyDies: async (g, me) => { if (atBf(me) && me._pkT !== g.turn) { me._pkT = g.turn; g.gainGold(g.players[me.owner], false); } } } });
  S("Raging Firebrand", { full: true, play: async (g, p) => { p.nextSpellCutT = g.turn; p.nextSpellCut = 5; } });
  S("Raging Soul", { full: true, prof: { dyn: (g, u) => (g.players[u.owner].discT === g.turn ? { assault: 1, ganking: true } : null) } });
  S("Ravenbloom Prefect", { full: true, prof: { onFoeGear: async (g, me, c, q) => { const p = g.players[me.owner]; if (!q.gear.includes(c) && !g.battlefields.some((b) => b.gear.some((d) => d.card === c))) return; if (!await g.yes(p, `Ravenbloom Prefect: banish itself to banish ${c.name}?`, c.energy >= 3)) return; g.banishU(me); g.removeGear(c); if (!c.isToken) q.banished.push(c); g.log(`${c.name} is banished`, "death"); } } });
  S("Raving Witness", { full: true, move: async (g, p) => { const c = await revealTop(g, p); if (!c) return; if (mightyCard(c)) g.draw(p, 1); else { p.library.pop(); g.recycleCards(p, [c]); } } });
  S("Reckless Innovator", { full: true, prof: { onExhaust: async (g, u) => { const p = g.players[u.owner]; const k = { energy: 0, power: 1, domains: ["Chaos"], use: "other" }; const i = await g.option(p, "Reckless Innovator: choose", ["Gold token (exhausted)", "Pay {Chaos}: draw 1"], 0); if (i === 1 && g.canPay(p, k)) { g.pay(p, k); g.draw(p, 1); } else g.gainGold(p, false); } } });
  S("Red Brambleback", { prof: { doubleConquer: true }, conquer: async (g, p) => { const u = await g.choose(p, g.mine(p).filter((v) => !v.buffed), { score: (v) => v.might, label: "buff" }); if (u) u.buffed = true; } });
  S("Rek'Sai - Breacher", { prof: { accelAll: true } });
  S("Rek'Sai - Swarm Queen", { full: true, attack: async (g, p, x) => {
    const me = x.src; if (!me || !await g.yes(p, "Rek'Sai: reveal the top 2 cards?", true)) return;
    const top = g.top(p, 2); g.log(`${g.pname(p)} reveals ${top.map((c) => c.name).join(", ")}`, "play", { p: p.idx });
    const ok = top.filter((c) => c.type !== "Rune" && g.canPay(p, c)); const [c] = ok.length ? await g.pickCards(p, ok, { min: 0, max: 1, title: "Play one (pay its cost)", def: [maxBy(ok, (k) => k.energy)] }) : [];
    if (c) { g.takeFromDeck(p, c); g.pay(p, c); const here = c.type === "Unit" && atBf(me) && await g.yes(p, `Play ${c.name} here?`, true); await g.playFree(p, c, here ? me.loc : null); }
    g.recycleCards(p, top.filter((k) => k !== c));
  } });
  S("Rell - Magnetic", { attack: async (g, p, x) => { const me = x.src; if (!me) return; const eq = p.hand.filter((c) => c.type === "Gear" && RB.profile(c).equip != null && c.energy <= 2); const [c] = eq.length ? await g.pickCards(p, eq, { min: 0, max: 1, title: "Play a gear for free and attach it to Rell", def: [maxBy(eq, (k) => RB.profile(k).equip)] }) : []; if (!c) return; p.hand.splice(p.hand.indexOf(c), 1); await g.playFree(p, c, null); if (p.gear.includes(c)) g.attach(p, c, me, "Rell"); } });
  S("Renata Glasc - Industrialist", { full: true, prof: { tokensReady: true } });
  S("Renekton - Brute", { prof: { empAt: 10, emp: { ...EMP0, deflect: true, ganking: true } } });
  S("Rengar - Pouncing", { prof: { playAttack: true } });
  S("Rengar - Trophy Hunter", { prof: { playEnemy: true } });
  S("Repair Specialist", { full: true, prof: { dyn: (g, u) => ({ assault: g.allGear(u.owner).length }) } });
  S("Revna the Lorekeeper", { full: true, cast_spell: async (g, p, x) => { if (x.src && (p.lastSpellE || 0) >= 4) x.src.exhausted = false; } });
  S("Rift Herald", { full: true, moveto: async (g, p) => lookPick(g, p, 3, (c) => c.type === "Unit", "Take a unit"), deathknell: async (g, p) => {
    const us = p.hand.filter((c) => c.type === "Unit" && g.canPay(p, { energy: 0, power: c.power, domains: c.domains })); const [c] = us.length ? await g.pickCards(p, us, { min: 1, max: 1, title: "Play a unit from hand (without Energy)", def: [maxBy(us, (k) => k.energy)] }) : [];
    if (c) { p.hand.splice(p.hand.indexOf(c), 1); await playIgnoringEnergy(g, p, c); }
  } });
  S("Riven - Deserter", { full: true, prof: { onAllyExhaust: async (g, me) => tempM(me, 1) }, abilities: [{ text: "Exhaust a friendly unit: Ready a unit (once per turn).", val: 0.3, canUse: (g, p, a) => a.unit._rvT !== g.turn && g.mine(p).some((u) => !u.exhausted) && g.mine(p).some((u) => u.exhausted),
    run: async (g, p, x) => { const me = x.src; if (!me) return; me._rvT = g.turn; const a = await g.choose(p, g.mine(p).filter((u) => !u.exhausted), { score: (u) => -u.might + (atBf(u) ? -5 : 0), label: "exhaust (cost)" }); if (!a) return; a.exhausted = true; const b = await g.choose(p, g.units.filter((u) => u.exhausted && u !== a), { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might, label: "ready" }); if (b) b.exhausted = false; } }] });
  S("Riven - Shattered", { attack: async (g, p, x) => { const me = x.src; if (!me) return; const n = 2 * (me.equipment || []).length; const u = await g.choose(p, enemyAt(g, p, (v) => v.loc === me.loc), { score: bestKill(n), label: "damage" }); if (u && n) { const sv = g._actor; g._actor = p.idx; g.dmg(u, n); g._actor = sv; } } });
  S("Royal Entourage", { full: true, play: async (g, p) => { const o = opp(g, p); const i = await g.option(p, "Royal Entourage", ["Ready your legend", "Exhaust the opponent's legend", "Exhaust your legend", "Ready the opponent's legend"], p.legendExh ? 0 : 1); if (i === 0) p.legendExh = false; else if (i === 1) o.legendExh = true; else if (i === 2) p.legendExh = true; else o.legendExh = false; } });
  S("Ruin Runner", { full: true, prof: { untargetable: true } });
  S("Rumble - Hotheaded", { full: true, prof: { auraFn: (g, src, u) => (tag(u.card, "Mech") ? { assault: 1 } : null) }, conquer: async (g, p, x) => {
    const me = x.src, us = g.mine(p).filter((u) => u !== me), ms = p.trash.filter((c) => c.type === "Unit" && tag(c, "Mech")); if (!us.length || !ms.length) return;
    const u = await g.choose(p, us, { optional: true, def: null, label: "shuffle into the deck (for the Mech)" }); if (!u) return;
    const cut = u.might; g.units.splice(g.units.indexOf(u), 1); if (!u.card.isToken) g.recycleCards(p, [u.card]); if (u.equipment) p.gear.push(...u.equipment);
    const ok = ms.filter((c) => g.canPay(p, { energy: Math.max(0, c.energy - cut), power: c.power, domains: c.domains })); const [c] = ok.length ? await g.pickCards(p, ok, { min: 1, max: 1, title: "Play a Mech from your trash", def: [maxBy(ok, (k) => k.might)] }) : [];
    if (c) { g.pay(p, { energy: Math.max(0, c.energy - cut), power: c.power, domains: c.domains }); p.trash.splice(p.trash.indexOf(c), 1); await g.playFree(p, c, null); }
  } });
  S("Sacred Protector", { full: true, prof: { noCombatDmg: (g, u) => !(atBf(u) && g.unitsOf(u.owner, u.loc).length === 2) } });
  S("Safety Inspector", { full: true, prof: xpOpt(3, 0, true), play: async (g, p, x) => { for (const q of [p, opp(g, p)]) { if (q === p && x.paid) continue; const cs = g.unitsOf(q.idx); if (!cs.length) continue; g.killU(await g.choose(q, cs, { score: (u) => -val(u), label: "you must kill one of your units" })); } await g.cleanup(); } });
  S("Sanctum Conservator", { full: true, cast_card: async (g, p, x) => { if (x.src && x.card && x.card.energy >= 7) x.src.exhausted = false; } });
  S("Scorchclaw", { prof: { lvl: [{ n: 3, might: 1, enterReady: true }] } });
  S("Scrutinizing Sergeant", { full: true, play: async (g, p) => { p.xp += g.mine(p).length; g.log(`${g.pname(p)} gains ${g.mine(p).length} XP`, "play", { p: p.idx }); } });
  S("Scuttle Crab", { full: true, play: async (g, p) => g.draw(p, 1), deathknell: async (g, p) => { const o = opp(g, p); g.log(`${g.pname(o)} reveals their hand: ${o.hand.map((c) => c.name).join(", ") || "empty"}; face-down: ${g.battlefields.filter((b) => b.hidden && b.hidden.owner === o.idx).map((b) => b.hidden.card.name).join(", ") || "none"}`, "play", { p: o.idx }); p.xp += 1; } });
  S("Seraphic Wyvern", { full: true, prof: { channelPlus: true } });
  const recruit = async (g, p) => g.token(p, 1, "Recruit");
  S("Seraphine - Not Alone", { full: true, play: recruit, prof: { onExhaust: async (g, u) => g.token(g.players[u.owner], 1, "Recruit"), dyn: (g, u) => ({ might: g.unitsOf(u.owner).filter((v) => v !== u && v.exhausted).length }) } });
  const settB = async (g, p, x) => { if (!x.src) return; if (x.src.buffed) return; x.src.buffed = true; };
  S("Sett - Brawler", { full: true, play: settB, conquer: settB, abilities: [{ text: "Spend my buff: Give me +4 Might this turn.", val: 0.5, timing: "action", canUse: (g, p, a) => a.unit.buffed, run: async (g, p, x) => { if (x.src && await g.spendBuff(x.src)) tempM(x.src, 4); } }] });
  S("Sett - Kingpin", { prof: { dyn: (g, u) => ({ might: g.unitsOf(u.owner, u.loc).filter((v) => v.buffed).length }) } });
  S("Shadow Assassin", { full: true, prof: { enterReadyIf: { k: "script", f: (g, pi) => g.players[pi].trash.some((c) => c.name === "Shadow Assassin") } } });
  S("Shadow Order Disciple", { full: true, move: async (g, p, x) => { if (x.src && p.library.length > 2 && await g.yes(p, "Shadow Order Disciple: Burn 1 (from your deck) to get +1 Might?", atBf(x.src))) { g.burn(p, 1); tempM(x.src, 1); } } });
  S("Shadow Watcher", { full: true, prof: { enterReadyIf: { k: "script", f: (g, pi) => g.players[pi].diedBeginT === g.turn && g.active === pi } } });
  S("Shadowblade Lurker", { full: true, cost: (g, p) => 2 * p.trash.filter((c) => c.name === "Shadowblade Lurker").length });
  S("Shen - Leader of the Kinkou Order", { hold: async (g, p, x) => { const me = x.src; if (me && atBf(me) && g.unitsOf(p.idx, me.loc).length === 2) await g.fx(p, "point", 1); } });
  S("Shimmering Swimmer", { full: true, play: async (g, p, x) => { if (!await g.yes(p, "Shimmering Swimmer: kill one of your units or gear (additional cost)?", g.allGear(p.idx).some((c) => c.isToken) && g.foes(p).some((u) => u.lethal <= 2))) return; if (!await killFriendlyAny(g, p, x.src)) return; const u = await g.choose(p, anyAt(g, p), { score: enemyFirst(p, 2), label: "2 damage" }); g.dmg(u, 2); } });
  S("Sivir - Ambitious", { conquer: async (g, p, x) => { const ex = g.lastExcess; if (!x.src || !ex || ex.turn !== g.turn || ex.att !== p.idx || ex.loc !== x.src.loc || ex.n < 5) return; const u = await g.choose(p, enemyAt(g, p), { optional: true, def: maxBy(enemyAt(g, p), val), label: `${ex.n} damage` }); if (u) { const sv = g._actor; g._actor = p.idx; g.dmg(u, ex.n); g._actor = sv; } } });
  S("Sivir - Mercenary", { prof: { dyn: (g, u) => { const p = g.players[u.owner]; return p.powT === g.turn && p.powSpent >= 2 ? { might: 2, ganking: true } : null; } } });
  // ------------------------------------------------------------------ units S–Z
  const preReveal = async (g, p) => { // Void Hatchling: look at the top card first, may recycle it
    if (!g.mine(p).some((u) => u.card.name === "Void Hatchling")) return; const c = p.library[p.library.length - 1]; if (!c) return;
    if (await g.yes(p, `Void Hatchling: the top of the deck is ${c.name}. Put it on the bottom?`, c.type === "Rune" || (c.energy > p.runes.length + 2))) { p.library.pop(); g.recycleCards(p, [c]); }
  };
  const onRevealed = (g, p, cards) => { for (const c of cards) if (c.name === "Undertitan") { p.pool.push({ e: true }, { e: true }); g.log(`${g.pname(p)} adds 2 Energy (Undertitan revealed)`, "play", { p: p.idx }); } };
  const revealN = async (g, p, k) => { await preReveal(g, p); const top = g.top(p, k); if (top.length) g.log(`${g.pname(p)} reveals ${top.map((c) => c.name).join(", ")}`, "play", { p: p.idx }); onRevealed(g, p, top); return top; };
  const freeFromTrash = async (g, p, test, title, loc = null) => { const cs = p.trash.filter((c) => c.type === "Unit" && test(c)); const [c] = cs.length ? await g.pickCards(p, cs, { min: 0, max: 1, title, def: [maxBy(cs, (k) => k.might)] }) : []; if (c) { p.trash.splice(p.trash.indexOf(c), 1); await g.playFree(p, c, loc); } return c; };
  const ally4 = ["bird", "cat", "dog", "poro"];
  const swapLoc = (a, b) => { const t = a.loc; a.loc = b.loc; b.loc = t; };
  S("Sky Cruiser", { full: true, abilities: [{ energy: 1, exhaust: true, text: "Discard a gear, 1, {T}: Deal 4 to a unit at a battlefield.", val: 2, canUse: (g, p) => p.hand.some((c) => c.type === "Gear"),
    run: async (g, p) => { const gs = p.hand.filter((c) => c.type === "Gear"); const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Discard gear", def: [[...gs].sort((a, b) => a.energy - b.energy)[0]] }); if (c) { p.hand.splice(p.hand.indexOf(c), 1); p.trash.push(c); await g.discarded(p, c); await g.afterDiscard(p); } g.dmg(await g.choose(p, anyAt(g, p, atBf), { score: enemyFirst(p, 4), label: "4 damage" }), 4); } }] });
  S("Skystrike Squadron", { prof: { optKill: { energy: 2, max: 1, gear: true } } });
  S("Solari Chief", { full: true, play: async (g, p) => { const u = await g.choose(p, enemyAt(g, p), { score: (v) => (v.stunned ? 1000 : 0) + val(v), label: "stun / kill a stunned unit" }); if (!u) return; if (u.stunned) g.killU(u); else u.stunned = true; } });
  S("Solari Sunhawk", { prof: { emp: { ...EMP0, might: 1, deflect: 2 } } });
  S("Soraka - Wanderer", { full: true, prof: { backline: true, guardian: true } });
  S("Soul Shepherd", { full: true, prof: { auraFn: (g, src, u) => (u.card.isToken ? { might: 1 } : null) } });
  S("Soulgorger", { full: true, play: async (g, p) => { const cs = p.trash.filter((c) => c.type === "Unit" && g.canPay(p, { energy: 0, power: c.power, domains: c.domains })); const [c] = cs.length ? await g.pickCards(p, cs, { min: 0, max: 1, title: "Play a unit from your trash (without Energy)", def: [maxBy(cs, (k) => k.might)] }) : []; if (c) { p.trash.splice(p.trash.indexOf(c), 1); await playIgnoringEnergy(g, p, c); } } });
  S("Spectral Matron", { full: true, play: async (g, p) => freeFromTrash(g, p, (c) => c.energy <= 3 && c.power <= 1, "Play a unit from your trash for free") });
  S("Spiderling", { full: true, prof: { dyn: (g, u) => ({ might: g.unitsOf(u.owner, u.loc).filter((v) => v !== u && v.card.name === "Spiderling").length }), anyCopies: true } });
  S("Spirit of the Forge", { full: true, play: async (g, p, x) => { const gs = [...p.gear]; if (!gs.length || !x.src || !await g.yes(p, "Spirit of the Forge: return your gear to hand (additional cost)?", gs.some((c) => c.energy >= 2))) return; const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Return gear", def: [maxBy(gs, (k) => k.energy)] }); if (!c) return; p.gear.splice(p.gear.indexOf(c), 1); p.hand.push(c); x.src.exhausted = false; tempM(x.src, c.energy); } });
  const sprite = async (g, p, loc = BASE) => { if (loc !== null && typeof loc === "object") loc = BASE; return sprite0(g, p, loc); }; const sprite0 = async (g, p, loc) => { const u = g.token(p, 3, "Sprite", loc == null ? await g.tokLoc(p, 3, "Sprite") : loc, true); u.temporary = true; };
  S("Sprite Queen", { full: true, play: sprite, beginning: sprite });
  S("Stalking Wolf", { prof: { addCost: { act: "kill", what: "unit", tags: ally4 }, playAtCost: true } });
  S("Stalwart Goatherd", { play: async (g, p) => { const gs = g.allGear().filter((c) => c.energy <= 4); const [c] = gs.length ? await g.pickCards(p, gs, { min: 0, max: 1, title: "Destroy gear (cost ≤4)", def: gs.filter((c) => g.gearOwner(c) !== p.idx).slice(0, 1) }) : []; if (c) await g.killGear(c); } });
  S("Stargazer", { full: true, prof: { flowCut: true } });
  S("Starhound", { full: true, play: async (g, p) => { const cs = p.trash.filter((c) => c.type === "Unit" && ally4.some((t) => tag(c, t))); const [c] = cs.length ? await g.pickCards(p, cs, { min: 1, max: 1, title: "Take to hand", def: [maxBy(cs, (k) => k.energy)] }) : []; if (c) { p.trash.splice(p.trash.indexOf(c), 1); p.hand.push(c); } } });
  S("Steadfast Outrider", { prof: { dyn: (g, u) => { if (!atBf(u)) return null; const n = g.unitsOf(u.owner, u.loc).filter((v) => v !== u).reduce((a, v) => a + 1 + (v.equipment || []).length, 0) + (u.equipment || []).length + g.battlefields[u.loc].gear.filter((d) => d.owner === u.owner).length; return n >= 2 ? { might: 2 } : null; } } });
  S("Stoic Ferryman", { playbf: async (g, p, x) => { const me = x.src; if (!me) return; const cs = g.mine(p).filter((u) => u !== me && u.loc === me.loc); const u = await g.choose(p, cs, { optional: true, def: maxBy(cs.filter((v) => v.damage > 0), val), label: "to base" }); if (u) { u.loc = BASE; g.log(`${u.card.name} returns to base`, "move"); } } });
  S("Strigian Oracle", { full: true, prof: { onExhaust: async (g, u) => g.fx(g.players[u.owner], "predict", 1) } });
  S("Suave Negotiator", { full: true, play: async (g, p) => { g.draw(p, 1); g.draw(opp(g, p), 1); } });
  S("Swain - Visionary", { conquer: async (g, p) => { if (p.typesT === g.turn && ["Unit", "Gear", "Spell"].every((t) => p.types.has(t))) await g.fx(p, "point", 1); } });
  S("Syndra - Transcendent", { full: true, prof: { syndra: true } });
  S("Tail-Cloaked Matriarch", { full: true, empowered: async (g, p) => freeFromTrash(g, p, (c) => c.energy <= 3 && c.power <= 1, "Play a unit from your trash to base for free", BASE) });
  const teemo = async (g, p, x) => { const me = x.src; if (!me) return; const top = await revealN(g, p, 5); const n = top.filter((c) => RB.profile(c).hidden).length; const sv = g._actor; g._actor = p.idx; for (let i = 0; i < n; i++) { const cs = enemyAt(g, p, (u) => u.loc === me.loc); if (!cs.length) break; g.dmg(await g.choose(p, cs, { score: bestKill(1), label: "1 damage" }), 1); } g._actor = sv; g.recycleCards(p, top); };
  S("Teemo - Strategist", { full: true, defend: teemo, play: async (g, p, x) => { if (x.hidden) await teemo(g, p, x); } });
  S("The Empyrean", { play: async (g, p, x) => { if (!x.shown) return; await g.fx(p, "predict", x.shown.power || 0); g.draw(p, 2); } });
  S("Thousand-Tailed Watcher", { full: true, play: async (g, p) => { for (const u of g.foes(p)) await g.reduceMight(u, Math.max(0, Math.min(3, u.might - 1)), p.idx); } });
  S("Tianna Crownguard", { full: true, prof: { noFoeScore: true } });
  S("Tideturner", { full: true, play: async (g, p, x) => { const me = x.src; if (!me) return; const cs = g.mine(p).filter((u) => u !== me && u.loc !== me.loc); const u = await g.choose(p, cs, { optional: true, def: null, label: "swap places" }); if (u) { swapLoc(me, u); g.log(`${me.card.name} and ${u.card.name} swap places`, "move"); } } });
  S("Tomb-Raider Barbara", { full: true, play: async (g, p) => { if (p.runes.length < 7) return; const gs = g.allGear(g.opp(p.idx)); const [c] = gs.length ? await g.pickCards(p, gs, { min: 1, max: 1, title: "Choose an opponent's gear", def: [maxBy(gs, (k) => k.energy)] }) : []; if (!c) return; if (c.empowered) c.empowered = false; else await g.killGear(c); } });
  S("Tornado Warrior", { full: true, play: async (g, p, x) => { const me = x.src; if (!me || !x.hidden) return; const cs = g.mine(p).filter((u) => u.loc === me.loc && !u.empowered); const u = await g.choose(p, cs, { optional: true, def: maxBy(cs.filter((v) => v.prof.emp && (v.prof.emp.might || v.prof.emp.deflect || v.prof.emp.ganking)), (v) => v.might), label: "empower until end of turn" }); if (!u) return; u.empowered = true; u.empN = (u.empN || 0) + 1; (g.endFns ||= []).push(() => { u.empowered = false; u.empN = 0; }); } });
  S("Transpositionist", { full: true, abilities: [{ power: 1, domains: ["Chaos"], exhaust: true, text: "{Chaos}, {T}: Return a friendly unit to hand. You may play a unit with less Might than it had, ignoring its cost.", val: 0.5,
    run: async (g, p, x) => { const u = await g.choose(p, g.mine(p), { score: (v) => (v.damage > 0 ? 10 : 0) + v.might - (v === x.src ? 20 : 0), label: "to hand" }); if (!u) return; const m = u.might; g.bounceU(u); const cs = p.hand.filter((c) => c.type === "Unit" && c.might < m); const [c] = cs.length ? await g.pickCards(p, cs, { min: 0, max: 1, title: "Play a unit for free", def: [maxBy(cs, (k) => k.might)] }) : []; if (c) { p.hand.splice(p.hand.indexOf(c), 1); await g.playFree(p, c, null); } } }] });
  S("Trifarian Captain", { full: true, play: async (g, p) => lookPick(g, p, 4, (c) => (c.type === "Unit" || c.type === "Gear") && c.energy <= 3 && c.power <= 1, "Take a unit or gear") });
  S("Trusty Ramhound", { full: true, prof: { dyn: (g, u) => (g.unitsOf(u.owner, u.loc).length > 1 ? { might: 1 } : null) } });
  S("Tryndamere - Barbarian", { full: true, conquer: async (g, p, x) => { const ex = g.lastExcess; if (x.src && ex && ex.turn === g.turn && ex.att === p.idx && ex.loc === x.src.loc && ex.n >= 5) await g.fx(p, "point", 1); } });
  S("Twisted Fate - Gambler", { full: true, attack: async (g, p, x) => {
    const me = x.src, r = p.runeDeck.shift(); if (!me || !r) return; p.runeDeck.push(r); const d = (r.domains || [])[0]; g.log(`${g.pname(p)} reveals rune ${r.name}`, "play", { p: p.idx });
    const sv = g._actor; g._actor = p.idx;
    if (d === "Fury") { const cs = g.foes(p, me.loc); const u = await g.choose(p, cs.filter((v) => !v.untgt), { score: bestKill(2), label: "2 damage" }); if (u) g.dmg(u, 2); for (const v of cs) if (v !== u) g.dmg(v, 1); }
    else if (d === "Mind") g.draw(p, 1);
    else if (d === "Order") { const u = await g.choose(p, enemyAt(g, p), { score: val, label: "stun" }); if (u) u.stunned = true; }
    g._actor = sv;
  } });
  S("Undertitan", { full: true, play: async (g, p, x) => { for (const u of g.mine(p).filter((v) => v !== x.src)) tempM(u, 2); } });
  S("Solari Shrine", { full: true, prof: { killStun: true } }); // was misread as "draw 1 on play"
  S("Immortal Phoenix", { full: true, prof: { spellKill: { cost: { energy: 1, power: 1, domains: ["Fury"] }, label: "1 + 1 Fury Power" } } }); // [Assault 2] stays from the parser
  S("Undying Legion", { full: true, prof: { trashPlay: { when: () => true, cost: { energy: 3, power: 1, domains: ["Fury"] } } } });
  S("Vayne - Hunter", { prof: { enterReadyIf: { k: "script", f: (g, pi) => g.battlefields.some((b) => b.controller === g.opp(pi)) } }, conquer: async (g, p, x) => { if (x.src && await payIf(g, p, { energy: 1 }, "Vayne: pay 1 so she returns to hand?", false)) g.bounceU(x.src); } });
  S("Vex - Apathetic", { prof: { onFoeUnit: async (g, me, u) => { if (atBf(me)) { u.stunned = true; u.noMove = true; g.log(`${u.card.name} is stunned (Vex)`, "play"); } } } });
  S("Vex - Cheerless", { full: true, prof: { vexC: true } });
  S("Vi - Destructive", { abilities: [{ text: "Recycle 1 from your trash: Give me +1 Might this turn.", val: 0.3, canUse: (g, p) => p.trash.length > 0, run: async (g, p, x) => { const [c] = await g.pickCards(p, [...p.trash], { min: 1, max: 1, title: "Shuffle a card from the trash", def: [p.trash[0]] }); if (!c) return; p.trash.splice(p.trash.indexOf(c), 1); g.recycleCards(p, [c]); tempM(x.src, 1); } }] });
  S("Vi - Hotheaded", { abilities: [{ energy: 2, power: 1, domains: ["Fury"], text: "2{Fury}: Double my Might this turn.", val: 1, run: async (g, p, x) => tempM(x.src, x.src ? x.src.might : 0) }] });
  S("Vilemaw", { full: true, prof: { vilemaw: true }, hold: async (g, p) => g.draw(p, 1) });
  S("Void Drone", { full: true, cost: (g, p, c) => (p.hand.includes(c) ? 0 : 2) });
  S("Void Hatchling", { full: true });
  S("Volibear - Furious", { attack: async (g, p, x) => { const me = x.src; if (!me) return; const sv = g._actor; g._actor = p.idx; await splitDamage(g, p, 5, g.foes(p, me.loc), me); g._actor = sv; } });
  S("Walking Roost", { play: async (g, p) => { const o = opp(g, p); g.token(o, 1, "Bird", await g.tokLoc(o, 1, "Bird"), false, { deflect: true }); } });
  S("Warwick - Hunter", { full: true, prof: { enterReady: true }, attack: async (g, p, x) => { const me = x.src; if (me) for (const u of g.foes(p, me.loc).filter((v) => v.damage > 0)) g.killU(u); } });
  S("Watchful Curator", { full: true, prof: { gearDeflect: true } });
  S("Wielder of Water", { full: true, prof: { dyn: (g, u) => (g.combatLoc === u.loc && g.unitsOf(u.owner, u.loc).length === 1 ? { might: 2 } : null) } });
  S("Wily Newtfish", { full: true, prof: { dyn: (g, u) => (g.players[u.owner].xpT === g.turn ? { might: 1, ganking: true } : null) } });
  S("Wuju Apprentice", { play: async (g, p) => { if (p.xp >= 6) g.draw(p, 1); } });
  S("Yasuo - Remorseful", { full: true, attack: async (g, p, x) => { const me = x.src; if (!me) return; const u = await g.choose(p, enemyAt(g, p, (v) => v.loc === me.loc), { score: bestKill(me.might), label: "damage" }); const sv = g._actor; g._actor = p.idx; g.dmg(u, me.might); g._actor = sv; } });
  S("Yasuo - Windrider", { thirdmove: async (g, p) => g.fx(p, "point", 1) });
  S("Yeti Brawler", { full: true, conquer: async (g, p, x) => { const ex = g.lastExcess; if (x.src && ex && ex.turn === g.turn && ex.att === p.idx && ex.loc === x.src.loc && ex.n >= 3) { g.gainGold(p, false); g.gainGold(p, false); } } });
  S("Yone - Blademaster", { conquer: async (g, p, x) => { const me = x.src, pc = g.prevCtl; if (!me || !pc || pc.turn !== g.turn || pc.loc !== me.loc || pc.ctl !== null) return; const u = await g.choose(p, enemyAt(g, p, (v) => v.loc === BASE), { score: bestKill(me.might), label: "damage" }); const sv = g._actor; g._actor = p.idx; g.dmg(u, me.might); g._actor = sv; } });
  const yuumi = async (g, p, x) => { const me = x.src; if (!me) return; const u = await g.choose(p, g.mine(p).filter((v) => v !== me && v.loc === me.loc), { score: (v) => v.might, label: "+3 Might and Tank" }); if (u) { tempM(u, 3); u.tk.tank = true; } };
  S("Yuumi - Magical Cat", { full: true, attack: yuumi, defend: yuumi });
  S("Zaun Punk", { full: true, play: async (g, p) => { const mine = g.allGear(p.idx); if (!mine.length || !await g.yes(p, "Zaun Punk: destroy your gear (additional cost) to destroy a gear?", g.allGear(g.opp(p.idx)).length > 0 && mine.some((c) => c.isToken))) return; const [a] = await g.pickCards(p, mine, { min: 1, max: 1, title: "Destroy your gear (cost)", def: [[...mine].sort((x, y) => x.energy - y.energy)[0]] }); if (!a) return; await g.killGear(a); const gs = g.allGear(); const [c] = gs.length ? await g.pickCards(p, gs, { min: 1, max: 1, title: "Destroy gear", def: [maxBy(gs, (k) => (g.gearOwner(k) !== p.idx ? 100 : 0) + k.energy)] }) : []; if (c) await g.killGear(c); } });
  S("Shadow Clone", { full: true, attack: async (g, p, x) => { const me = x.src; if (!me) return; const us = p.trash.filter((c) => c.type === "Unit"); if (!us.length) return;
      const [c] = await g.pickCards(p, us, { min: 0, max: 1, title: "Shadow Clone: banish a unit from your trash to give it [Assault 4] this turn?", def: [maxBy(us, (k) => -(k.energy + k.might))] }); if (!c) return;
      p.trash.splice(p.trash.indexOf(c), 1); p.banished.push(c); me._scT = g.turn; g.log(`${g.pname(p)} banishes ${c.name}: Shadow Clone gets Assault 4 this turn`, "play", { p: p.idx }); },
    prof: { dyn: (g, u) => (u._scT === g.turn ? { assault: 4 } : null) } });
  S("Zed - From the Shadows", { full: true, play: async (g, p, x) => { if (!p.hand.length || !await g.yes(p, "Zed: discard 1 (additional cost) to get a Shadow Clone?", p.hand.length > 2)) return; await discard(g, p, 1); g.token(p, 0, "Shadow Clone", await g.tokLoc(p, 0, "Shadow Clone")); } });
  S("Zed - Without a Sound", { full: true, conquer: async (g, p) => g.token(p, 0, "Shadow Clone"), abilities: [{ energy: 1, power: 1, domains: ["Chaos"], timing: "action", text: "[Action] 1{Chaos}: Move me and a Shadow Clone you control to each other's locations.", val: 0.3, canUse: (g, p, a) => g.mine(p).some((u) => u.card.name === "Shadow Clone" && u.loc !== a.unit.loc),
    run: async (g, p, x) => { const me = x.src; if (!me) return; const u = await g.choose(p, g.mine(p).filter((v) => v.card.name === "Shadow Clone" && v.loc !== me.loc), { score: (v) => (atBf(v) ? 10 : 0), label: "swap with the clone" }); if (!u) return; swapLoc(me, u); for (const v of [me, u]) await g.onMove(p, [v], v.loc); for (const v of [me, u]) if (atBf(v) && g.battlefields[v.loc].controller !== p.idx) await g.contest(p, v.loc); } }] });
  S("Ziggs - Explosive", { full: true, abilities: [{ energy: 1, exhaust: true, text: "1, {T}: Play a Bomb gear token to a battlefield.", val: 1, run: async (g, p) => { bomb(g, p, await bombSpot(g, p)); } }],
    defend: async (g, p, x) => { const gs = g.allGear(p.idx); if (!x.src || !gs.length || !await g.yes(p, "Ziggs: destroy your gear to get +2 Might?", gs.some((c) => c.isToken))) return; const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Destroy gear", def: [[...gs].sort((a, b) => a.energy - b.energy)[0]] }); if (c) { await g.killGear(c); tempM(x.src, 2); } } });
  S("Ziggs - Short-Fused", { full: true, play: async (g, p) => { bomb(g, p, await bombSpot(g, p)); }, prof: { bonusDmg: (g) => (g._gearSrc ? 1 : 0) } });
  S("Zilean - Time Mage", { full: true, prof: { zilean: true } });
  // ------------------------------------------------------------------ gear
  const gOwner = (g, c) => g.players[g.gearOwner(c)];
  const gEmp = (g, c) => { const q = gOwner(g, c); return !!(q && q.gearEmp && q.gearEmp.get(c)); };
  const setEmp = (g, c, v) => { const q = gOwner(g, c); if (!q) return; q.gearEmp ||= new Map(); if (v) q.gearEmp.set(c, 1); else q.gearEmp.delete(c); g.log(`${c.name} ${v ? "is empowered" : "loses Empowered"}`, "play", { p: q.idx }); };
  const empAb = (cost, text) => ({ ...cost, text: `[Empower] ${text}`, val: 0.6, canUse: (g, p, a) => !gEmp(g, a.card), run: async (g, p, x) => setEmp(g, x.card, true) });
  const disempAb = (cost, text, run, val = 1) => ({ ...cost, text, val, canUse: (g, p, a) => gEmp(g, a.card), run: async (g, p, x) => { setEmp(g, x.card, false); await run(g, p, x); } });
  const gReadyNow = (g, p, c) => g.readyGear(p, c) > 0;
  const gExhaust = (p, c) => p.gearExh.set(c, (p.gearExh.get(c) || 0) + 1);
  const mech3 = async (g, p, loc = BASE) => mech30(g, p, loc !== null && typeof loc === "object" ? BASE : loc); const mech30 = async (g, p, loc) => g.token(p, 3, "Mech", loc == null ? await g.tokLoc(p, 3, "Mech") : loc);
  const addRainbow = (g, p, n) => { for (let i = 0; i < n; i++) p.pool.push({ dom: null }); g.log(`${g.pname(p)} adds ${n} Power of any domain`, "play", { p: p.idx }); };
  const addEnergy = (g, p, n) => { for (let i = 0; i < n; i++) p.pool.push({ e: true }); g.log(`${g.pname(p)} adds ${n} Energy`, "play", { p: p.idx }); };
  const amountOpt = async (g, p, title, max) => { if (max <= 0) return 0; const labels = Array.from({ length: max }, (_, i) => String(i + 1)); return 1 + await g.option(p, title, labels, max - 1); };
  const gearToHand = async (g, c) => { const q = g.removeGear(c); if (!q) return; if (!c.isToken) q.hand.push(c); g.log(`${c.name} returns to hand`, "play", { p: q.idx }); await g.gearLeft(q, c); };
  const here = (g) => g._restrictLoc;
  S("Altar of Memories", { full: true, allydies: async (g, p, x) => {
    const c = x.card; if (!c || !gReadyNow(g, p, c) || !await g.yes(p, "Altar of Memories: exhaust to draw 1?", true)) return;
    gExhaust(p, c); g.draw(p, 1); if (!p.hand.length) return;
    const [k] = await g.pickCards(p, [...p.hand], { min: 1, max: 1, title: "Put a card from your hand on your deck", def: [[...p.hand].sort((a, b) => (a.energy + a.power) - (b.energy + b.power))[0]] });
    p.hand.splice(p.hand.indexOf(k), 1); if (await g.option(p, "Where?", ["On top of the deck", "On the bottom of the deck"], 1) === 0) p.library.push(k); else p.library.unshift(k);
  } });
  S("Ancient Henge", { full: true, abilities: [{ exhaust: true, timing: "reaction", text: "{T}: [Reaction] — Pay any amount of Energy to [Add] that much {Rainbow}.", val: 0.1, canUse: (g, p) => g.canPay(p, { energy: 1, power: 0, domains: [], use: "other" }),
    run: async (g, p) => { let max = 0; while (g.canPay(p, { energy: max + 1, power: 0, domains: [], use: "other" })) max++; const n = await amountOpt(g, p, "How much Energy to convert into Power?", max); if (!n) return; g.pay(p, { energy: n, power: 0, domains: [], use: "other" }); addRainbow(g, p, n); } }] });
  S("Hextech Anomaly", { full: true, abilities: [{ exhaust: true, timing: "reaction", text: "{T}: [Reaction] — Pay any amount of {Rainbow} to [Add] that much Energy.", val: 0.1, canUse: (g, p) => g.canPay(p, { energy: 0, power: 1, domains: [], use: "other" }),
    run: async (g, p) => { let max = 0; while (g.canPay(p, { energy: 0, power: max + 1, domains: [], use: "other" })) max++; const n = await amountOpt(g, p, "How much Power to convert into Energy?", max); if (!n) return; g.pay(p, { energy: 0, power: n, domains: [], use: "other" }); addEnergy(g, p, n); } }] });
  S("Assembly Rig", { full: true, abilities: [{ energy: 1, power: 1, domains: ["Fury"], exhaust: true, text: "1{Fury}, Recycle a unit from your trash, {T}: Play a 3 Might Mech unit token to your base.", val: 2, canUse: (g, p) => p.trash.some((c) => c.type === "Unit"),
    run: async (g, p) => { const us = p.trash.filter((c) => c.type === "Unit"); const [c] = await g.pickCards(p, us, { min: 1, max: 1, title: "Shuffle a unit from the trash", def: [us[0]] }); if (c) { p.trash.splice(p.trash.indexOf(c), 1); g.recycleCards(p, [c]); } await mech3(g, p); } }] });
  S("Blade of the Ruined King", { prof: { equipExtra: { ok: (g, p) => g.unitsOf(p.idx).length >= 2, pay: async (g, p, holder) => { g.killU(await g.choose(p, g.unitsOf(p.idx).filter((u) => u !== holder), { score: (u) => -val(u), label: "kill (Equip cost)" })); await g.cleanup(); } } } });
  S("Shepherd's Heirloom", { prof: { equipCost: [0, 0], equipExtra: { ok: (g, p) => p.xp >= 1, pay: async (g, p) => { p.xp -= 1; } } } });
  S("Blast Cone", { prof: { onMoveEnemy: async (g, p, c, u) => { if (!gReadyNow(g, p, c) || !g.units.includes(u) || !await g.yes(p, `Blast Cone: exhaust to stun ${u.card.name}?`, true)) return; gExhaust(p, c); u.stunned = true; } } });
  S("Bottled Constellation", { full: true, mainstart: async (g, p, x) => {
    const me = x.card, us = g.mine(p), gs = g.allGear(p.idx).filter((c) => c !== me); if (us.length + gs.length < 3 || !await g.yes(p, "Bottled Constellation: kill 3 of your units/gear to score a point?", p.points >= RB.VICTORY_SCORE - 2 || gs.filter((c) => c.isToken).length + us.filter((u) => u.card.isToken).length >= 3)) return;
    for (let i = 0; i < 3; i++) await killFriendlyAny(g, p, null);
    await g.fx(p, "point", 1);
  } });
  S("Bushwhack Trap", { prof: { extraHide: true } });
  S("Chemtech Cask", { full: true, cast_spell: async (g, p, x) => { const c = x.card && x.card.type === "Gear" ? x.card : p.gear.find((k) => k.name === "Chemtech Cask"); if (!c || g.active === p.idx || !gReadyNow(g, p, c) || !await g.yes(p, "Chemtech Cask: exhaust to get a Gold?", true)) return; gExhaust(p, c); g.gainGold(p, false); } });
  S("Cursed Sarcophagus", { full: true, play: async (g, p, x) => { const us = p.trash.filter((c) => c.type === "Unit"); for (const c of us) { p.trash.splice(p.trash.indexOf(c), 1); p.banished.push(c); } ((g.sarc ||= new Map()).get(x.card) || g.sarc.set(x.card, []).get(x.card)).push(...us); g.log(`${g.pname(p)} banished ${us.length} units from the trash`, "play", { p: p.idx }); },
    abilities: [{ exhaust: true, text: "{T}: Play a unit banished with this.", val: 1.5, canUse: (g, p, a) => ((g.sarc && g.sarc.get(a.card)) || []).some((c) => p.banished.includes(c) && g.canPay(p, c)),
      run: async (g, p, x) => { const L = ((g.sarc && g.sarc.get(x.card)) || []).filter((c) => p.banished.includes(c) && g.canPay(p, c)); const [c] = L.length ? await g.pickCards(p, L, { min: 1, max: 1, title: "Play a banished unit", def: [maxBy(L, (k) => k.might)] }) : []; if (!c) return; g.pay(p, c); p.banished.splice(p.banished.indexOf(c), 1); g.sarc.get(x.card).splice(g.sarc.get(x.card).indexOf(c), 1); await g.playFree(p, c, null); } }] });
  S("Demacian Standard", { full: true, prof: { onCombat: async (g, q, c, loc, att) => { const b = g.battlefields.find((bb) => bb.gear.some((d) => d.card === c)); if (!b || b.idx !== loc || att !== q.idx) return; const u = await g.choose(q, g.unitsOf(q.idx, loc), { score: (v) => v.might, label: "+2 Might" }); tempM(u, 2); } },
    hold: async (g, p, x) => { if (x.card && await g.yes(p, "Demacian Standard: return to hand?", false)) await gearToHand(g, x.card); } });
  S("Detonation Amplifier", { full: true, prof: { dkHere: true }, play: async (g, p, x) => { if (await g.yes(p, "Detonation Amplifier: kill one of your units or gear to draw 1?", g.allGear(p.idx).some((c) => c.isToken)) && await killFriendlyAny(g, p, x.card)) g.draw(p, 1); } });
  S("Dockside Lock-Up", { full: true, play: async (g, p, x) => { const loc = here(g); if (loc == null) return; const cs = g.unitsAt(loc); const u = await g.choose(p, cs.filter((v) => v.owner === p.idx || !v.untgt), { score: (v) => (v.owner !== p.idx ? 100 : 0) + val(v), label: "banish" }); if (!u) return; const c = u.card; g.banishU(u); (g.lockup ||= new Map()).set(x.card, { card: c, owner: u.owner }); },
    hold: async (g, p, x) => { const L = g.lockup && g.lockup.get(x.card); if (!L) return; await g.killGear(x.card); g.lockup.delete(x.card); const o = g.players[L.owner]; const i = o.banished.lastIndexOf(L.card); if (i < 0 || L.card.isToken) return; o.banished.splice(i, 1); await g.playFree(p, L.card, null); } });
  S("Edge of Night", { play: async (g, p, x) => { const loc = here(g); if (!x.hidden || loc == null || !p.gear.includes(x.card)) return; const u = await g.choose(p, g.unitsOf(p.idx, loc), { score: (v) => v.might, label: "attach Edge of Night" }); if (u) g.attach(p, x.card, u, "Hidden"); } });
  S("Endless Riches", { full: true, prof: { skipDraw: true, trashAll: true, onLeave: async (g, q) => { if (!q.gear.some((c) => c.name === "Endless Riches")) { delete q.trash.push; q._trashPush = null; } } }, play: async (g, p) => {
    p.banished.push(...p.hand.splice(0), ...p.trash.splice(0)); g.log(`${g.pname(p)} banished their hand and trash`, "play", { p: p.idx }); g.burn(p, 7);
    p._trashPush = function (...cs) { return g._fromDeck ? Array.prototype.push.apply(this, cs) : (g.log(`${cs.map((c) => c && c.name).join(", ")} are banished instead of going to the trash`, "play"), p.banished.push(...cs)); };
    p.trash.push = p._trashPush;
  } });
  S("Ephemeral Ward", { full: true, prof: { gearAura: () => ({ might: 2 }) }, cast_unit: async (g, p, x) => { const c = p.gear.find((k) => k.name === "Ephemeral Ward"); if (c) await g.killGear(c); } });
  S("Forge of the Future", { full: true, play: async (g, p) => g.token(p, 1, "Recruit"), abilities: [{ sacrifice: true, text: "Kill this: Recycle up to 4 cards from trashes.", val: 0.3, run: async (g, p) => {
    const o = opp(g, p), all = [...p.trash, ...o.trash]; const cs = all.length ? await g.pickCards(p, all, { min: 0, max: 4, title: "Shuffle up to 4 cards from trashes", def: o.trash.slice(0, 4) }) : [];
    for (const c of cs) { const q = p.trash.includes(c) ? p : o; q.trash.splice(q.trash.indexOf(c), 1); g.recycleCards(q, [c]); } } }] });
  const relic = async (g, p) => { const q = (await p.agent.burnWho(g, p, 1)) ? opp(g, p) : p; const c = q.library[q.library.length - 1]; g.burn(q, 1); if (c && c.type === "Unit") { const u = await g.choose(p, g.mine(p), { score: (v) => v.might + (atBf(v) ? 5 : 0), label: `+${c.might} Might` }); tempM(u, c.might); } };
  S("Forgotten Relic", { full: true, play: relic, beginning: relic });
  S("Forgotten Signpost", { full: true, abilities: [{ exhaust: true, timing: "action", text: "[Action] Exhaust a unit you control, {T}: Move a different unit you control to that unit's location.", val: 0.5, canUse: (g, p) => g.mine(p).some((u) => !u.exhausted) && g.mine(p).length >= 2,
    run: async (g, p) => { const a = await g.choose(p, g.mine(p).filter((u) => !u.exhausted), { score: (u) => (atBf(u) ? 10 : 0) - u.might, label: "exhaust (cost)" }); if (!a) return; a.exhausted = true; const b = await g.choose(p, g.mine(p).filter((u) => u !== a && u.loc !== a.loc && !u.noMove), { score: (u) => u.might, label: "move" }); if (b) await g.moveBy(p, b, a.loc); } }] });
  S("Garbage Grabber", { full: true, abilities: [{ energy: 1, exhaust: true, text: "Recycle 3 from your trash, 1, {T}: Draw 1.", val: 1, canUse: (g, p) => p.trash.length >= 3, run: async (g, p) => { const cs = await g.pickCards(p, [...p.trash], { min: 3, max: 3, title: "Shuffle 3 cards from your trash", def: p.trash.slice(0, 3) }); for (const c of cs) p.trash.splice(p.trash.indexOf(c), 1); g.recycleCards(p, cs); g.draw(p, 1); } }] });
  S("Glowstone", { full: true, abilities: [empAb({ power: 2, domains: [] }, "{Rainbow}{Rainbow}"), disempAb({ exhaust: true }, "Disempower this, {T}: Choose a player. They gain control of this and recall it.", async (g, p, x) => {
      const i = await g.option(p, "Who takes control of Glowstone?", ["Opponent", "You"], 0); const q = i === 0 ? opp(g, p) : p, c = x.card; const from = g.removeGear(c); if (!from) return; q.gear.push(c); g.log(`${g.pname(q)} takes control of ${c.name}`, "play", { p: q.idx }); }, 0.8)],
    endturn: async (g, p) => { const c = p.gear.find((k) => k.name === "Glowstone"); if (!c) return; await g.killGear(c); const sv = g._actor; g._actor = null; for (const u of g.mine(p)) g.dmg(u, 5); g._actor = sv; } });
  S("Gravity Field", { prof: { moveToll: true } });
  S("Gutter Palace", { full: true, beginning: async (g, p) => { if (p.hand.length === 4 && g.mine(p).filter(atBf).length === 4) { g.log(`${g.pname(p)} meets the Gutter Palace condition!`, "score", { p: p.idx }); g.end(p.idx, "Gutter Palace"); } },
    abilities: [{ exhaust: true, text: "Discard 1, {T}: Play a 1 Might Bird unit token with [Deflect].", val: 1, canUse: (g, p) => p.hand.length > 0, run: async (g, p) => { await discard(g, p, 1); g.token(p, 1, "Bird", await g.tokLoc(p, 1, "Bird"), false, { deflect: true }); } }] });
  S("Helm of Suppression", { full: true, prof: { spellTax: (g, c) => (gEmp(g, c) ? { energy: 1, power: 1 } : { energy: 1 }) }, abilities: [empAb({ energy: 4, power: 1, domains: ["Calm"] }, "4{Calm}")] });
  S("Hextech Disc", { full: true, abilities: [empAb({ exhaust: true }, "{T}"), disempAb({ energy: 1, exhaust: true }, "Disempower this, 1, {T}: Play a 3 Might Mech unit token to your base.", mech3, 2)] });
  S("Questionable Tome", { full: true, abilities: [empAb({ exhaust: true }, "{T}"), disempAb({ energy: 1, exhaust: true }, "Disempower this, 1, {T}: Draw 1.", async (g, p) => g.draw(p, 1), 1)] });
  S("Hextech Formula", { full: true, prof: { entersExhausted: true }, abilities: [{ exhaust: true, text: "{T}: Empower another gear.", val: 0.6, canUse: (g, p, a) => g.allGear(p.idx).some((c) => c !== a.card && !gEmp(g, c)),
    run: async (g, p, x) => { const gs = g.allGear(p.idx).filter((c) => c !== x.card && !gEmp(g, c)); const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Empower a gear", def: [gs.find((k) => RB.profile(k).abilities.some((ab) => /disempower/i.test(ab.text))) || gs[0]] }); if (c) setEmp(g, c, true); } }] });
  S("Honeyfruit", { full: true, prof: { entersExhausted: true }, abilities: [{ exhaust: true, timing: "reaction", text: "{T}: [Add] {Rainbow} (Level 6: also [Add] 1).", val: 0.1, run: async (g, p) => { addRainbow(g, p, 1); if (p.xp >= 6) addEnergy(g, p, 1); } }] });
  S("Hunting Blind", { full: true, prof: { gearAura: (g, c, u, loc) => (loc != null ? { shield: 2 } : null) }, play: async (g, p) => { const loc = here(g); if (loc == null) return; const cs = enemyAt(g, p, (u) => u.loc !== loc); const u = await g.choose(p, cs, { optional: true, def: maxBy(cs.filter((v) => v.might <= 3), val), label: "move to this battlefield" }); if (u) { await g.moveBy(g.players[u.owner], u, loc); await g.enemyMoved(p, u); } } });
  S("Invigorating Bloom", { full: true, play: async (g, p) => tempM(await g.choose(p, g.mine(p), { score: (u) => u.might + (atBf(u) ? 5 : 0), label: "+3 Might" }), 3),
    abilities: [{ exhaust: true, text: "Exhaust a friendly [Mighty] unit, {T}: Draw 1.", val: 1, canUse: (g, p) => g.mine(p).some((u) => !u.exhausted && u.might >= 5), run: async (g, p) => { const u = await g.choose(p, g.mine(p).filter((v) => !v.exhausted && v.might >= 5), { score: (v) => -v.might, label: "exhaust" }); if (!u) return; u.exhausted = true; g.draw(p, 1); } }] });
  S("Mask of Foresight", { full: true, prof: { onCombat: async (g, q, c, loc, att) => { const us = g.unitsOf(q.idx, loc); if (us.length === 1) tempM(us[0], 1); } } });
  S("Mechanical Bandit", { full: true, beginning: async (g, p) => {
    const tops = g.players.map((q) => [q, q.library[q.library.length - 1]]).filter(([, c]) => c); if (!tops.length) return;
    g.log(`Revealed: ${tops.map(([q, c]) => `${g.pname(q)}: ${c.name}`).join(", ")}`, "play");
    const low = Math.min(...tops.map(([, c]) => c.energy || 0)); for (const [q, c] of tops) { if (q === p && (c.energy || 0) === low) g.draw(p, 1); else { q.library.pop(); g.recycleCards(q, [c]); } }
  } });
  S("Pack of Wonders", { full: true, abilities: [{ exhaust: true, text: "{T}: Return another friendly gear, unit, or [Hidden] card to its owner's hand.", val: 0.3,
    run: async (g, p, x) => { const gs = g.allGear(p.idx).filter((c) => c !== x.card), us = g.mine(p), hs = g.battlefields.filter((b) => b.hidden && b.hidden.owner === p.idx);
      const opts = [...(us.length ? ["A unit"] : []), ...(gs.length ? ["Gear"] : []), ...(hs.length ? ["A face-down card"] : [])]; if (!opts.length) return; const k = opts[await g.option(p, "What to return to hand?", opts, 0)];
      if (k === "A unit") g.bounceU(await g.choose(p, us, { score: (u) => u.damage * 10 + (u.card.energy || 0), label: "to hand" }));
      else if (k === "Gear") { const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Return gear" }); if (c) await gearToHand(g, c); }
      else { const b = await battlefieldOpt(g, p, "Which battlefield?", hs); if (b) { p.hand.push(b.hidden.card); b.hidden = b.hidden2 || null; b.hidden2 = null; } } } }] });
  S("Pirate's Haven", { full: true, prof: { onUnitReady: async (g, c, u) => tempM(u, 1) } });
  S("Platewyrm Egg", { full: true, prof: { entersExhausted: true }, abilities: [empAb({ energy: 1, exhaust: true }, "1, {T}"), { exhaust: true, timing: "reaction", text: "[Reaction] {T}: [Add] 1 (2 if Empowered).", val: 0.1, run: async (g, p, x) => addEnergy(g, p, gEmp(g, x.card) ? 2 : 1) }] });
  S("Rage Amplifier", { full: true, prof: { gearAura: (g, c) => ({ might: gEmp(g, c) ? 2 : 1 }) }, abilities: [empAb({ energy: 6, power: 1, domains: ["Fury"] }, "6{Fury}")] });
  S("Ravenborn Tome", { full: true, abilities: [{ exhaust: true, text: "{T}: The next spell you play this turn deals 1 Bonus Damage.", val: 0.3, run: async (g, p) => { p.nextBonusT = g.turn; } }] });
  S("Resource Extractor", { full: true, endturn: async (g, p) => { const loc = here(g); if (loc != null && g.battlefields[loc].controller === p.idx) g.gainGold(p, false); } });
  const anvil = async (g, p) => { const c = p.library.pop(); if (!c) return; p.banished.push(c); g.log(`${g.pname(p)} banished ${c.name} (may play it until the end of their next turn)`, "play", { p: p.idx }); p.banished.splice(p.banished.lastIndexOf(c), 1); p.hand.push(c); c._temp = 1; const t0 = g.turn; // _temp: playable only for now (UI marks it orange)
    (g.endFns ||= []).push((g2) => { if (g2.active !== p.idx || g2.turn === t0 && g2.active !== p.idx) return true; delete c._temp; const i = p.hand.indexOf(c); if (i >= 0) { p.hand.splice(i, 1); p.banished.push(c); } return false; }); };
  S("Runeblade Anvil", { full: true, play: anvil, prof: { onLeave: async (g, q) => anvil(g, q) }, abilities: [{ energy: 2, power: 1, domains: ["Fury"], exhaust: true, text: "2{Fury}, {T}: Kill this.", val: 0.5, run: async (g, p, x) => g.killGear(x.card) }] });
  S("Scrutinizing Scope", { full: true, abilities: [{ energy: 1, exhaust: true, text: "1, {T}: An opponent guesses a card type. Reveal the top card: if it has that type, recycle it; otherwise draw it.", val: 0.8,
    run: async (g, p) => { const o = opp(g, p), types = ["Unit", "Spell", "Gear"]; const counts = types.map((t) => p.library.filter((c) => c.type === t).length); const gi = await g.option(o, "Guess the type of the opponent's top card", ["Unit", "Spell", "Gear"], counts.indexOf(Math.max(...counts)));
      const c = await revealTop(g, p); if (!c) return; if (c.type === types[gi]) { p.library.pop(); g.recycleCards(p, [c]); } else g.draw(p, 1); } }] });
  S("Shard of Undoing", { full: true, prof: { onBeginDeath: async (g, p, c) => { if (p._shardT === g.turn) return; p._shardT = g.turn; const o = opp(g, p), cs = g.unitsOf(o.idx); if (cs.length) { g.killU(await g.choose(o, cs, { score: (u) => -val(u), label: "you must kill one of your units" })); } } } });
  S("Spirit's Refuge", { prof: { gearAura: (g, c, u) => (u.buffed ? { deflect: true } : null) } });
  S("Sprite Fountain", { full: true, play: async (g, p) => sprite(g, p), deathknell: async (g, p) => sprite(g, p) });
  S("Sun Disc", { full: true, abilities: [{ exhaust: true, legion: true, text: "{T}: [Legion] — The next unit you play this turn enters ready.", val: 0.5, run: async (g, p) => { let done = false; (g.playHooks ||= []).push({ p: p.idx, turn: g.turn, fn: async (g2, c, self) => { if (done || c.type !== "Unit" || !self) return; done = true; self.exhausted = false; } }); } }] });
  S("Svellsongur", { prof: { copyText: true } });
  S("Symbol of the Solari", { full: true, prof: { tieRecallAll: true } });
  S("Temporal Portal", { full: true, abilities: [{ power: 1, domains: [], exhaust: true, text: "{Rainbow}, {T}: Give the next spell you play this turn [Repeat] equal to its cost.", val: 0.5, run: async (g, p) => { p.nextRepeatT = g.turn; (g.playHooks ||= []).push({ p: p.idx, turn: g.turn, fn: async (g2, c) => { if (c.type === "Spell") p.nextRepeatT = null; } }); } }] });
  S("The Ball", { full: true, play: async (g, p) => ballFx(g, p), abilities: [{ text: "[Ganking] Move this to another battlefield.", val: 0.4, canUse: (g, p, a) => a.loc != null && a.card._ballT !== g.turn, run: async (g, p, x) => {
    const c = x.card, from = g.battlefields.find((b) => b.gear.some((d) => d.card === c)); if (!from) return; c._ballT = g.turn; const to = await battlefieldOpt(g, p, "Move The Ball to", g.battlefields.filter((b) => b !== from), 0); if (!to) return;
    const d = from.gear.splice(from.gear.findIndex((k) => k.card === c), 1)[0]; to.gear.push(d); g.log(`The Ball moves to ${to.card.name}`, "move"); const sv = g._restrictLoc; g._restrictLoc = to.idx; await ballFx(g, p); g._restrictLoc = sv; } }] });
  const ballFx = async (g, p) => { const loc = here(g); const i = await g.option(p, "The Ball: choose", ["Draw 1", "2 damage to enemy units here"], loc != null && g.foes(p, loc).length ? 1 : 0); if (i === 0) g.draw(p, 1); else if (loc != null) { const sv = g._actor; g._actor = p.idx; for (const u of g.foes(p, loc)) g.dmg(u, 2); g._actor = sv; } };
  S("The Good Stuff", { full: true, play: async (g, p) => { await discard(g, p, 1); g.draw(p, 3); }, hold: async (g, p, x) => { if (x.card) await gearToHand(g, x.card); } });
  S("The List", { full: true, play: async (g, p, x) => { const tags = [...new Set(opp(g, p).library.concat(opp(g, p).hand).flatMap((c) => c.tags || []))].sort(); if (!tags.length) return; const cnt = (t) => g.foes(p).filter((u) => tag(u.card, t)).length; const i = await g.option(p, "Name a tag", tags, tags.indexOf(maxBy(tags, cnt))); (g.listTag ||= new Map()).set(x.card, tags[i]); g.log(`${g.pname(p)} names the tag ${tags[i]}`, "play", { p: p.idx }); },
    abilities: [{ exhaust: true, text: "{T}: Give a unit with the named tag -2 Might this turn.", val: 0.6, canUse: (g, p, a) => g.units.some((u) => g.listTag && tag(u.card, g.listTag.get(a.card) || "")), run: async (g, p, x) => { const t = g.listTag && g.listTag.get(x.card); const u = await g.choose(p, anyAt(g, p, (v) => tag(v.card, t || "")), { score: (v) => (v.owner !== p.idx ? 100 : 0) + v.might, label: "-2 Might" }); if (u) await g.reduceMight(u, 2, p.idx); } }] });
  S("The Syren", { full: true, abilities: [{ energy: 1, exhaust: true, text: "1, {T}: Move a friendly unit at a battlefield to your base.", val: 0.2, canUse: (g, p) => g.mine(p).some(atBf), run: async (g, p) => { const u = await g.choose(p, g.mine(p).filter(atBf), { score: (v) => v.damage * 10 - v.might, label: "to base" }); if (u) await g.moveBy(p, u, BASE); } }] });
  S("Tools of Empire", { full: true, abilities: [empAb({ energy: 2 }, "2"), { exhaust: true, text: "{T}: Give a unit +2 Might this turn (+4 if Empowered).", val: 1, run: async (g, p, x) => tempM(await g.choose(p, g.units, { score: (u) => (u.owner === p.idx ? 100 : 0) + u.might + (atBf(u) ? 5 : 0), label: "+Might" }), gEmp(g, x.card) ? 4 : 2) }] });
  S("Treasure Trove", { full: true, prof: { onLeave: async (g, q) => { g.draw(q, 1); g.channel(q, 1); const r = q.runes[q.runes.length - 1]; if (r) r.exhausted = true; } }, abilities: [{ power: 1, domains: ["Chaos"], exhaust: true, text: "{Chaos}, {T}: Kill this.", val: 1, run: async (g, p, x) => g.killGear(x.card) }] });
  S("Unlicensed Armory", { full: true, abilities: [{ exhaust: true, text: "Discard 1, {T}: Choose a friendly unit. The next time it dies this turn, you may pay {Fury} to recall it exhausted instead.", val: 0.2, canUse: (g, p) => p.hand.length > 0 && g.mine(p).length > 0,
    run: async (g, p) => { await discard(g, p, 1); const u = await g.choose(p, g.mine(p), { score: (v) => (atBf(v) ? 10 : 0) + v.might, label: "protection" }); if (u) u.wdHook = { turn: g.turn, fn: async (g2, v) => { const q = g2.players[v.owner]; if (!await payIf(g2, q, { power: 1, domains: ["Fury"] }, `Pay {Fury} so ${v.card.name} returns exhausted to base?`)) return false; v.damage = 0; v.exhausted = true; v.loc = BASE; g2.log(`${v.card.name} returns to base instead of dying`, "move"); return true; } }; } }] });
  S("Whirling Twirligig", { full: true, abilities: [
    { exhaust: true, text: "{T}: Play a Gold gear token exhausted.", val: 0.5, run: async (g, p) => g.gainGold(p, false) },
    { exhaust: true, text: "Kill a friendly gear, {T}: Play a 1 Might Recruit unit token.", val: 0.3, canUse: (g, p, a) => g.allGear(p.idx).some((c) => c !== a.card), run: async (g, p, x) => { const gs = g.allGear(p.idx).filter((c) => c !== x.card); const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Destroy gear (cost)", def: [gs.find((k) => k.isToken) || gs[0]] }); if (!c) return; await g.killGear(c); g.token(p, 1, "Recruit", await g.tokLoc(p, 1, "Recruit")); } },
    { exhaust: true, text: "Kill a friendly unit, {T}: Play a 3 Might Mech unit token.", val: 0.6, canUse: (g, p) => g.mine(p).length > 0, run: async (g, p) => { g.killU(await g.choose(p, g.mine(p), { score: (u) => -val(u), label: "kill (cost)" })); await g.cleanup(); await mech3(g, p, null); } }] });
  S("Zero Point Inflection", { prof: { onBigDraw: async (g, p, c) => { for (const k of p.hand.splice(0)) { p.trash.push(k); await g.discarded(p, k); } await g.afterDiscard(p); await g.killGear(c); await g.fx(opp(g, p), "point", 1); } } });
  S("Neeko - Blending In", { full: true, play: async (g, p, x) => {
    const L = p.neekoPool || []; if (!L.length || !x.src) return; // the legend stays in your Legend Zone while this Neeko is on the board
    const i = await g.option(p, "Neeko: add a legend to your legend zone", L.map((c) => c.name), 0); const leg = L[i];
    x.src.neekoLeg = leg; g.log(`${g.pname(p)} adds legend ${leg.name} (Neeko)`, "play", { p: p.idx });
  } });

  // ------------------------------------------------------------------ legends
  // Legend abilities: LG(x, p) is the legend (also Neeko's extra legend); g._ev carries the event ({ loc, unit, card }).
  const LG = (x, p) => (x.card && x.card.type === "Legend" ? x.card : p && p.deck.legend);
  const EV = (g) => g._ev || {};
  const LA = (text, run, o = {}) => ({ exhaust: true, text, run, val: 1, ...o });
  const mayEx = async (g, p, x, q, cost = null, def = true) => { // "you may exhaust me (and pay ...) to ..."
    const L = LG(x, p); if (!L || !g.legReady(p, L)) return false;
    const c = cost && { energy: 0, power: 0, domains: [], use: "other", ...cost };
    if (c && !g.canPay(p, c)) return false;
    if (!await g.yes(p, `${L.name}: ${q}`, def)) return false;
    g.legExhaust(p, L); if (c) g.pay(p, c);
    g.log(`${g.pname(p)} exhausts legend ${L.name}`, "play", { p: p.idx });
    return true;
  };
  const chanEx = (g, p, n) => { const k = p.runes.length; g.channel(p, n); p.runes.slice(k).forEach((r) => (r.exhausted = true)); };
  const legEmpAb = (cost, text) => LA(`[Empower] ${text}`, async (g, p, x) => g.setLegEmp(p, LG(x, p), true), { exhaust: false, val: 0.7 + 0.3 * ((cost.energy || 0) + (cost.power || 0)), ...cost, canUse: (g, p, a) => !g.legEmp(p, a.card) });
  const empOther = async (g, p, x) => { const L = LG(x, p); if (L && EV(g).unit && !g.legEmp(p, L)) g.setLegEmp(p, L, true); }; // "When you empower something else, empower me"
  const lastUnit = (g, p) => { const c = g._lastPlayed; return [...g.units].reverse().find((u) => u.owner === p.idx && (u.card === c || u.card.name === (c && c.name))); };
  const gearExhausted = (p) => [...p.gearExh.keys()].filter((c) => (p.gearExh.get(c) || 0) > 0);
  const readyGearN = async (g, p, n) => { for (let i = 0; i < n; i++) { const gs = gearExhausted(p); if (!gs.length) return; const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Ready a gear", def: [maxBy(gs, (c) => c.energy + c.power)] }); if (!c) return; p.gearExh.set(c, p.gearExh.get(c) - 1); g.log(`${g.pname(p)} readies ${c.name}`, "play", { p: p.idx }); } };
  const tokOrBf = (g, loc) => (loc == null ? null : g.battlefields[loc]);

  S("Ahri - Nine-Tailed Fox", { full: true, foeattack: async (g, p) => { const loc = EV(g).loc; if (loc == null) return; for (const u of g.unitsAt(loc).filter((v) => v.owner !== p.idx)) { const d = Math.min(1, u.might - 1); if (d > 0) { u.temp -= d; g.log(`Ahri: ${u.card.name} -1 Might`, "combat", { p: p.idx }); } } } });
  S("Akali - Rogue Assassin", { full: true, abilities: [
    legEmpAb({ energy: 3, power: 1 }, ":rb_energy_3:{Rainbow}"),
    LA("[Action] {T}: If it's your turn, move a friendly unit in a showdown to base and if I'm [Empowered], ready it.", async (g, p, x) => {
      const u = await g.choose(p, g.mine(p).filter((v) => v.loc === g.showdownLoc), { score: (v) => -v.might, label: "to base" }); if (!u) return;
      await g.moveBy(p, u, BASE); if (g.legEmp(p, LG(x, p))) u.exhausted = false;
    }, { timing: "action", val: (g, p) => { const l = g.showdownLoc; if (l == null) return 0; const m = g.mine(p).filter((v) => v.loc === l).reduce((a, v) => a + v.might, 0), e = g.foes(p, l).reduce((a, v) => a + v.might, 0); return m < e ? 1 : 0; }, canUse: (g, p) => g.active === p.idx && g.showdownLoc != null && g.mine(p).some((v) => v.loc === g.showdownLoc) }) ] });
  S("Ambessa - Matriarch of War", { full: true, youempower: empOther, abilities: [
    LA("Disempower me, {Rainbow}, {T}: Ready a unit.", async (g, p, x) => { g.setLegEmp(p, LG(x, p), false); const u = await g.choose(p, g.units.filter((v) => v.exhausted), { score: (v) => (v.owner === p.idx ? 100 : 0) + v.might, label: "ready" }); if (u) u.exhausted = false; },
      { power: 1, val: 0.8, canUse: (g, p, a) => g.legEmp(p, a.card) && g.mine(p).some((v) => v.exhausted) }) ] });
  S("Mel - Soul's Reflection", { full: true, youempower: empOther, abilities: [
    LA("Disempower me, {T}: Give a unit at a battlefield -2 Might this turn.", async (g, p, x) => { g.setLegEmp(p, LG(x, p), false); const u = await g.choose(p, anyAt(g, p, atBf), { score: (v) => (v.owner !== p.idx ? 100 : 0) + v.might, label: "-2 Might" }); if (!u) return; await g.chosen(p, u); if (u.owner !== p.idx) await g.reduceMight(u, 2, p.idx); else u.temp -= 2; },
      { val: 0.8, canUse: (g, p, a) => g.legEmp(p, a.card) && g.foes(p).some(atBf) }) ] });
  S("Azir - Emperor of the Sands", { full: true, prof: { sandWM: true }, abilities: [
    LA(":rb_energy_1:, {T}: Play a 2 Might Sand Soldier unit token to your base. Use only if you've played an Equipment this turn.", async (g, p) => { g.token(p, 2, "Sand Soldier"); }, { energy: 1, val: 1.5, canUse: (g, p) => p.eqPlayedT === g.turn }) ] });
  S("Ekko - Boy Who Shattered Time", { full: true, prof: { legDiscount: (g, p, card) => (card.type === "Unit" && p.ekkoT === g.turn ? { energy: 2, power: 1 } : null) },
    cast_unit: async (g, p) => { if (p.ekkoT !== g.turn) return; p.ekkoT = null; const u = lastUnit(g, p); if (!u) return; g.log(`${u.card.name}: dies at end of turn (Ekko)`, "play", { p: p.idx }); (g.endFns ||= []).push(async (gg) => { if (gg.units.includes(u)) { gg.killU(u); await gg.cleanup(); } }); },
    abilities: [legEmpAb({ energy: 1, exhaust: true }, ":rb_energy_1:, {T}"),
      LA("Disempower me, {T}: Reduce the cost of the next unit you play this turn by :rb_energy_2:{Rainbow} and give it \"Kill me at end of turn.\"", async (g, p, x) => { g.setLegEmp(p, LG(x, p), false); p.ekkoT = g.turn; }, { val: (g, p) => (p.hand.some((c) => c.type === "Unit" && RB.profile(c).effects.some((e) => ["play", "deathknell", "playbf"].includes(e.trigger)) && !g.canPay(p, c) && g.canPay(p, { ...c, energy: Math.max(0, c.energy - 2), power: Math.max(0, c.power - 1) })) ? 2 : 0), /* the unit dies at end of turn: only worth it for its play / Deathknell effect */ canUse: (g, p, a) => g.legEmp(p, a.card) && p.ekkoT !== g.turn && p.hand.some((c) => c.type === "Unit") }) ] });
  S("Evelynn - Agony's Embrace", { full: true, cast_hidden: async (g, p) => { if (p.evT === g.turn) return; p.evT = g.turn; g.draw(p, 1); if (g.active !== p.idx) await discard(g, p, 1); } });
  S("Ezreal - Prodigal Explorer", { full: true, abilities: [LA("{T}: [Reaction] — Draw 1. Use only if you've chosen enemy units and/or gear twice this turn with spells or unit abilities.", async (g, p) => g.draw(p, 1), { timing: "reaction", val: 1, canUse: (g, p) => p.choseEnemyT === g.turn && p.choseEnemyN >= 2 }) ] });
  S("Fiora - Grand Duelist", { full: true, mighty: async (g, p, x) => { if (await mayEx(g, p, x, "exhaust to channel 1 rune exhausted?")) chanEx(g, p, 1); } });
  S("Garen - Might of Demacia - Starter", { full: true, conquer: async (g, p) => { if (EV(g).loc != null && g.unitsOf(p.idx, EV(g).loc).length >= 4) { g.draw(p, 2); g.log(`Garen: ${g.pname(p)} draws 2`, "play", { p: p.idx }); } } });
  S("Irelia - Blade Dancer", { full: true,
    choosefriend: async (g, p, x) => { const u = EV(g).unit; if (!u || !u.exhausted || !g.units.includes(u)) return; if (await mayEx(g, p, x, `exhaust and pay {Rainbow} to ready ${u.card.name}?`, { power: 1 })) u.exhausted = false; },
    conquer: async (g, p, x) => { const L = LG(x, p); if (L && !g.legReady(p, L) && await payIf(g, p, { energy: 1 }, `${L.name}: pay 1 to ready her?`)) g.legExhaust(p, L, false); } });
  const brushOk = (u) => ["Bird", "Cat", "Dog", "Poro"].some((t) => utag(u, t)) || /^Ivern\b/.test(u.card.name);
  const ivern = async (g, p, x) => { const b = tokOrBf(g, EV(g).loc); if (!b || b.card.name === "Brush") return; if (!await mayEx(g, p, x, `exhaust to replace ${b.card.name} with a Brush battlefield?`, null, RB.profile(b.card).effects.length > 0 || g.mine(p).some(brushOk))) return;
    const c = RB.makeCard({ name: "Brush", type: "Battlefield", supertype: "Token", text: "Bird, Cat, Dog, Poro, and Ivern units here have +1 Might. When you score here, you may replace this with the battlefield it replaced." });
    b.prevCard = b.card; b.card = c; b._brushT = g.turn; g.log(`${b.prevCard.name} is replaced with a Brush battlefield (Ivern)`, "play", { p: p.idx, loc: b.idx }); };
  S("Ivern - Green Father", { full: true, conquer: ivern, hold: ivern });
  const brushBack = async (g, p) => { const b = g._scoreBf; if (!b || !b.prevCard || b._brushT === g.turn) return; if (await g.yes(p, `Brush: restore ${b.prevCard.name}?`, false)) { b.card = b.prevCard; b.prevCard = null; g.log(`Brush disappears, ${b.card.name} returns`, "play", { loc: b.idx }); } };
  S("Brush", { full: true, prof: { bfAura: (g, b, u) => (brushOk(u) ? { might: 1 } : null) }, conquer: brushBack, hold: brushBack });
  S("Jarvan IV - Exemplar of Demacia", { full: true, cast_gear: async (g, p, x) => { const c = g._lastPlayed, b = g.battlefields.find((bb) => bb.gear.some((d) => d.card === c)); if (!b) return;
    const cands = g.mine(p).filter((u) => u.loc !== b.idx && !u.noMove); if (!cands.length) return;
    if (!await mayEx(g, p, x, `exhaust and pay {Rainbow} to move a unit to ${b.card.name}?`, { power: 1 }, g.foes(p, b.idx).reduce((a, u) => a + u.might, 0) < maxBy(cands, (u) => u.might).might)) return;
    const u = await g.choose(p, cands, { score: (v) => v.might, label: `move to ${b.card.name}` }); if (u) await g.moveBy(p, u, b.idx); } });
  const detachedEq = (p) => [...new Set(p.gear)].filter((c) => RB.profile(c).equip != null);
  const attachedEq = (g, p) => g.mine(p).flatMap((u) => (u.equipment || []).map((c) => ({ c, u })));
  S("Jax - Grandmaster at Arms", { full: true, abilities: [
    LA(":rb_energy_1:, {T}: Attach a detached Equipment you control to a unit you control.", async (g, p) => { const eq = detachedEq(p); const [c] = await g.pickCards(p, eq, { min: 1, max: 1, title: "Equipment to attach", def: [maxBy(eq, (c) => RB.profile(c).equip != null)] }); if (!c) return; const u = await g.choose(p, g.mine(p), { score: (v) => v.might + (atBf(v) ? 3 : 0), label: `attach ${c.name}` }); if (u) g.attach(p, c, u, "Jax"); },
      { energy: 1, val: 1.5, canUse: (g, p) => detachedEq(p).length > 0 && g.mine(p).length > 0 }),
    LA("{T}: Attach an attached Equipment you control to a unit you control.", async (g, p) => { const at = attachedEq(g, p); const [c] = await g.pickCards(p, at.map((a) => a.c), { min: 1, max: 1, title: "Equipment to move" }); if (!c) return; const from = at.find((a) => a.c === c).u; const u = await g.choose(p, g.mine(p).filter((v) => v !== from), { score: (v) => v.might, label: `move ${c.name}` }); if (!u) return; g.removeGear(c); p.gear.push(c); g.attach(p, c, u, "Jax"); },
      { val: 0.1, canUse: (g, p) => attachedEq(g, p).length > 0 && g.mine(p).length > 1 }) ] });
  S("Jayce - Defender of Tomorrow", { full: true, abilities: [legEmpAb({ energy: 2, power: 2 }, ":rb_energy_2:{Rainbow}{Rainbow}"),
    LA(":rb_energy_1:, {T}: Ready a gear (2 if Empowered).", async (g, p, x) => readyGearN(g, p, g.legEmp(p, LG(x, p)) ? 2 : 1), { energy: 1, val: 0.5, canUse: (g, p) => gearExhausted(p).length > 0 }) ] });
  S("Jhin - Virtuoso", { full: true, cast_spell: async (g, p) => { const c = g._lastPlayed; if (!c || (p.lastSpellE || 0) < 4 || !p.trash.includes(c)) return;
    if (!await g.yes(p, `Jhin: banish ${c.name}?`, true)) return; p.trash.splice(p.trash.indexOf(c), 1); p.banished.push(c); (p.jhinB ||= []).push(c);
    g.log(`Jhin: ${c.name} banished (${p.jhinB.length}/4)`, "play", { p: p.idx });
    if (p.jhinB.length >= 4) { for (const k of p.jhinB.splice(0)) { const i = p.banished.indexOf(k); if (i >= 0) { p.banished.splice(i, 1); p.trash.push(k); } } g.channel(p, 4); g.draw(p, 1); g.log(`Jhin: 4 spells → channels 4 runes and draws 1`, "play", { p: p.idx }); } } });
  S("Jinx - Loose Cannon", { full: true, beginning: async (g, p) => { if (p.hand.length <= 1) g.draw(p, 1); } });
  S("K'Sante - Pride of Nazumah", { full: true, prof: { legAura: (g, L, u) => { if (u._ksT !== g.turn || u._ksG) return null; u._ksG = 1; try { const s2 = u.prof.shield + u.bsum("shield"); return s2 ? { assault: s2 } : null; } finally { u._ksG = 0; } } },
    abilities: [LA(":rb_energy_1:, {T}: Give a friendly unit \"I have [Assault] equal to my [Shield]\" this turn.", async (g, p) => { const u = await g.choose(p, g.mine(p), { score: (v) => v.prof.shield + v.bsum("shield"), label: "Assault = Shield" }); if (u) u._ksT = g.turn; },
      { energy: 1, val: (g, p) => (g.mine(p).some((v) => v.prof.shield + v.bsum("shield") > 0) ? 1 : 0), canUse: (g, p) => g.mine(p).length > 0 }) ] });
  S("Kennen - Heart of the Tempest", { full: true, nothand: async (g, p, x) => { if (!g.legEmp(p, LG(x, p))) g.setLegEmp(p, LG(x, p), true); }, abilities: [
    LA("[Action] Disempower me, {T}: Give a unit [Assault 2] this turn.", async (g, p, x) => { g.setLegEmp(p, LG(x, p), false); const u = await g.choose(p, g.units, { score: (v) => (v.owner === p.idx ? 100 : 0) + (atBf(v) ? 10 : 0) + v.might, label: "Assault 2" }); if (u) u.tk.assault = (u.tk.assault || 0) + 2; },
      { timing: "action", val: 0.7, canUse: (g, p, a) => g.legEmp(p, a.card) && g.mine(p).length > 0 }) ] });
  S("Kha'Zix - Voidreaver", { full: true, youwin: async (g, p) => { p.xp += 1; g.log(`${g.pname(p)} gains 1 XP (Kha'Zix)`, "play", { p: p.idx }); }, abilities: [
    LA("Spend 1 XP, {T}: [Buff] a unit.", async (g, p) => { const u = await g.choose(p, g.units.filter((v) => !v.buffed), { score: (v) => (v.owner === p.idx ? 100 : 0) + v.might, label: "buff" }); if (u) u.buffed = true; }, { xp: 1, val: 1, canUse: (g, p) => g.units.some((v) => !v.buffed) }),
    LA("Spend 2 XP, {T}: Move an exhausted friendly unit from a battlefield to its base.", async (g, p) => { const u = await g.choose(p, g.mine(p).filter((v) => v.exhausted && atBf(v)), { score: (v) => v.damage, label: "to base" }); if (u) await g.moveBy(p, u, BASE); }, { xp: 2, val: 0.1, canUse: (g, p) => g.mine(p).some((v) => v.exhausted && atBf(v)) }) ] });
  const leblanc = async (g, p, x) => { const loc = EV(g).loc; if (loc == null) return; const others = g.unitsAt(loc); if (!others.length || !p.hand.length) return;
    if (!await mayEx(g, p, x, "discard 1 and exhaust to play a Reflection (a copy of a unit here)?", null, p.hand.length > 2)) return;
    await discard(g, p, 1); const t = await g.choose(p, g.unitsAt(loc), { score: (v) => v.card.might + (v.card.energy || 0), label: "copy" }); if (!t) return;
    const u = g.token(p, 0, "Reflection", loc, true); u.card = { ...t.card, isToken: true }; u.temporary = true; g.log(`Reflection becomes a copy of ${t.card.name}`, "play", { p: p.idx, loc }); };
  S("LeBlanc - Deceiver", { full: true, conquer: leblanc, hold: leblanc });
  S("Leona - Radiant Dawn", { full: true, stun: async (g, p) => { const u = await g.choose(p, g.mine(p).filter((v) => !v.buffed), { score: (v) => v.might, label: "buff (Leona)" }); if (u) { u.buffed = true; g.log(`Leona: ${u.card.name} is buffed`, "play", { p: p.idx }); } } });
  S("Lillia - Bashful Bloom", { full: true, abilities: [LA(":rb_energy_4:, {T}: Play a ready 3 Might Sprite unit token with [Temporary]. This ability costs :rb_energy_1: less for each friendly unit with [Temporary].", async (g, p) => sprite(g, p, null),
    { energy: 4, val: 2, costFn: (g, p) => Math.max(0, 4 - g.unitsOf(p.idx).filter((u) => u.temporary).length) }) ] });
  S("Lucian - Purifier", { full: true, prof: { legAura: (g, L, u) => { const n = (u.equipment || []).length; return n ? { assault: n } : null; } } });
  S("Lux - Lady of Luminosity - Starter", { full: true, cast_spell: async (g, p) => { const c = g._lastPlayed; if (c && c.energy >= 5) g.draw(p, 1); } });
  S("Master Yi - Wuju Bladesman - Starter", { full: true, prof: { legAura: (g, L, u) => (g.combatLoc != null && u.loc === g.combatLoc && g.attacker != null && g.attacker !== u.owner && g.unitsAt(u.loc).filter((v) => v.owner === u.owner).length === 1 ? { might: 2 } : null) } });
  S("Master Yi - Wuju Master", { full: true, prof: { legAura: (g, L, u) => (g.players[u.owner].xp >= 6 ? { might: 1 } : null), readyPlay: (g, p) => p.xp >= 11 } });
  const mordeBanish = (g, p) => { const cs = p.trash.filter((c) => c.type === "Unit" || c.type === "Gear"); const c = cs.sort((a, b) => (a.energy + a.power) - (b.energy + b.power))[0]; if (!c) return null; p.trash.splice(p.trash.indexOf(c), 1); p.banished.push(c); g.log(`Mordekaiser: ${g.pname(p)} banishes ${c.name} from the trash`, "play", { p: p.idx }); return c; };
  S("Mordekaiser - Iron Revenant", { full: true, abilities: [LA("[Reaction] Banish a unit or gear from your trash, {T}: [Add] {Rainbow}. Spend this Power only to play units or gear.", async (g, p) => { if (mordeBanish(g, p)) p.pool.push({ dom: null, only: ["unit", "gear"] }); },
    { timing: "reaction", val: 0, canUse: (g, p) => p.trash.some((c) => c.type === "Unit" || c.type === "Gear"), autoAdd: [{ dom: null, only: ["unit", "gear"] }], autoPre: mordeBanish }) ] });
  const nasus = async (g, p, x) => { if (!p.runes.some((r) => r.exhausted)) return; if (await mayEx(g, p, x, "exhaust to ready up to 2 runes?")) readyRunes(p, 2); };
  S("Nasus - Curator of the Sands", { full: true, cast_unit: async (g, p, x) => { if ((g._lastPlayed || {}).energy >= 7) await nasus(g, p, x); }, cast_gear: async (g, p, x) => { if ((g._lastPlayed || {}).energy >= 7) await nasus(g, p, x); }, bigability: nasus });
  S("Orianna - Lady of Clockwork", { full: true, mainstart: async (g, p) => {
    const gs = [...new Set(p.gear)].filter((c) => !RB.profile(c).equip || true); if (!gs.length) return;
    const best = maxBy(gs, (c) => c.energy); if (!await payIf(g, p, { energy: 1 }, "Orianna: pay 1 to turn a gear into a unit?", p.agent.human || best.energy >= 2)) return;
    const [c] = await g.pickCards(p, gs, { min: 1, max: 1, title: "Orianna: choose a gear", def: [best] }); if (!c) return;
    const prev = p.oriU; if (prev && g.units.includes(prev)) { g.units.splice(g.units.indexOf(prev), 1); if (prev.equipment) p.gear.push(...prev.equipment); p.gear.push(prev.card._ori); g.log(`${prev.card.name} is only a gear again`, "play", { p: p.idx }); }
    const ex = (p.gearExh.get(c) || 0) > 0; g.removeGear(c); if (ex) p.gearExh.set(c, Math.min(p.gearExh.get(c) - 1, p.gear.filter((y) => y === c).length));
    const u = g.spawn(p.idx, { ...c, type: "Unit", might: c.energy, isToken: true, _ori: c }, BASE, ex); u.onDie = (gg) => { if (!c.isToken) p.trash.push(c); }; p.oriU = u;
    g.log(`Orianna: ${c.name} becomes a unit (${c.energy} Might)`, "play", { p: p.idx }); } });
  S("Pyke - Bloodharbor Ripper", { full: true, abilities: [LA(":rb_energy_1:, {T}: Return a friendly unit at a battlefield to its owner's hand. Play a Gold gear token exhausted.", async (g, p) => { const u = await g.choose(p, g.mine(p).filter(atBf), { score: (v) => v.damage * 10 - v.might + (v.card.isToken ? -100 : 0), label: "to hand" }); if (!u) return; g.bounceU(u); g.log(`${u.card.name} returns to hand (Pyke)`, "play", { p: p.idx }); g.gainGold(p, false); },
    { energy: 1, val: (g, p) => (g.mine(p).some((v) => atBf(v) && v.damage > 0 && !v.card.isToken) ? 1 : 0), canUse: (g, p) => g.mine(p).some(atBf) }) ] });
  S("Rek'Sai - Void Burrower", { full: true, conquer: async (g, p, x) => { if (!p.library.length || !await mayEx(g, p, x, "exhaust to reveal the top 2 cards?")) return;
    const top = g.top(p, 2); g.log(`${g.pname(p)} reveals ${top.map((c) => c.name).join(", ")}`, "play", { p: p.idx }); onRevealed(g, p, top);
    const ok = top.filter((c) => c.type !== "Rune" && g.canPay(p, c)); const [c] = ok.length ? await g.pickCards(p, ok, { min: 0, max: 1, title: "Play one (paying its cost)", def: [maxBy(ok, (k) => k.energy + k.power)] }) : [];
    if (c) { g.takeFromDeck(p, c); g.pay(p, c); await g.playFree(p, c, null); }
    g.recycleCards(p, top.filter((k) => k !== c && p.library.includes(k))); } });
  S("Renata Glasc - Chem-Baroness", { full: true, prof: { goldBonus: true }, hold: async (g, p, x) => { if (await mayEx(g, p, x, "exhaust to get an exhausted Gold?")) g.gainGold(p, false); } });
  S("Rengar - Pridestalker", { full: true, cast_unit: async (g, p) => { const u = await g.choose(p, g.units, { score: (v) => (v.owner === p.idx ? 100 : 0) + (atBf(v) ? 10 : 0) + v.might, label: "+1 Might" }); if (u) { u.temp += 1; g.log(`Rengar: ${u.card.name} +1 Might`, "play", { p: p.idx }); } } });
  S("Riven - The Exile", { full: true, prof: { readyPlay: (g, p, at) => at !== BASE && at != null && g.battlefields[at] && g.battlefields[at].controller === p.idx } });
  S("Rumble - Mechanized Menace", { full: true, prof: { legAura: (g, L, u) => (utag(u, "Mech") ? { shield: 1 } : null) } });
  S("Seraphine - Starry-Eyed Songstress", { full: true, prof: {
    seraCut: { avail: (g, p, L) => g.legReady(p, L) && g.mine(p).filter((u) => !u.exhausted).length >= 3,
      pay: async (g, p, L) => { g.legExhaust(p, L); for (let i = 0; i < 3; i++) { const u = await g.choose(p, g.mine(p).filter((v) => !v.exhausted), { score: (v) => -v.might, label: `exhaust (${i + 1}/3)` }); if (u) u.exhausted = true; } g.log(`Seraphine: the spell costs 2 less`, "play", { p: p.idx }); } },
    legDiscount: (g, p, card, L) => { if (card.type !== "Spell") return null; if (g._seraCut && g._seraCut.card === card) return g._seraCut.use ? { energy: 2 } : null; return RB.profile(L).seraCut.avail(g, p, L) ? { energy: 2 } : null; } } });
  S("Sett - The Boss", { full: true, conquer: async (g, p, x) => { if (LG(x, p) && !g.legReady(p, LG(x, p))) { g.legExhaust(p, LG(x, p), false); g.log(`${LG(x, p).name} is readied`, "play", { p: p.idx }); } },
    prof: { legSave: async (g, p, L, u) => { if (!u.buffed || !g.legReady(p, L)) return false; const c = { energy: 0, power: 1, domains: [], use: "other" }; if (!g.canPay(p, c) || !await g.yes(p, `${L.name}: pay {Rainbow} and exhaust so ${u.card.name} is recalled instead of dying?`, true)) return false;
      g.legExhaust(p, L); g.pay(p, c); await g.spendBuff(u); u.buffed = false; u.damage = 0; u.loc = BASE; u.exhausted = true; g.log(`Sett saves ${u.card.name}: it returns to base`, "move"); return true; } } });
  S("Sivir - Battle Mistress", { full: true, runerecycle: async (g, p, x) => { if (await mayEx(g, p, x, "exhaust to get an exhausted Gold?")) g.gainGold(p, false); },
    enemydies: async (g, p, x) => { if (LG(x, p) && !g.legReady(p, LG(x, p))) { g.legExhaust(p, LG(x, p), false); g.log(`${LG(x, p).name} is readied`, "play", { p: p.idx }); } } });
  const teemos = (g, p) => [...(p.championZone && /^Teemo\b/.test(p.championZone.name) ? [p.championZone] : []), ...g.mine(p).filter((u) => /^Teemo\b/.test(u.card.name) && !u.card.isToken)];
  S("Teemo - Swift Scout", { full: true, prof: { hideEnergy: true }, abilities: [LA(":rb_energy_1:, {T}: Put a Teemo unit you own into your hand from your Champion Zone or the board.", async (g, p) => {
    const t = teemos(g, p); const pickU = t.length > 1 ? await g.option(p, "Which Teemo?", t.map((k) => (k.card ? `${k.card.name} (board)` : `${k.name} (champion zone)`)), 0) : 0; const k = t[pickU]; if (!k) return;
    if (k.card) g.bounceU(k); else { p.hand.push(k); p.championZone = null; } g.log(`${g.pname(p)} puts Teemo into their hand`, "play", { p: p.idx }); },
    { energy: 1, val: (g, p) => (p.championZone && /^Teemo\b/.test(p.championZone.name) ? 1.2 : 0), canUse: (g, p) => teemos(g, p).length > 0 }) ] });
  S("Vex - Gloomist", { full: true, hold: async (g, p, x) => { if (await mayEx(g, p, x, "exhaust to draw 1?")) g.draw(p, 1); } });
  S("Vi - Piltover Enforcer", { full: true, conquer: async (g, p, x) => { const le = g.lastExcess; if (!le || le.turn !== g.turn || le.att !== p.idx || le.loc !== EV(g).loc || le.n < 3) return;
    if (!g.mine(p).some((u) => u.exhausted) || !await mayEx(g, p, x, "exhaust to ready a unit?")) return; const u = await g.choose(p, g.units.filter((v) => v.exhausted), { score: (v) => (v.owner === p.idx ? 100 : 0) + v.might, label: "ready" }); if (u) u.exhausted = false; } });
  S("Volibear - Relentless Storm", { full: true, cast_unit: async (g, p, x) => { const u = lastUnit(g, p); if (u && u.might >= 5 && await mayEx(g, p, x, "exhaust to channel 1 rune exhausted?")) chanEx(g, p, 1); } });
  S("Yasuo - Unforgiven", { full: true, abilities: [LA(":rb_energy_2:, {T}: Move a friendly unit to or from your base.", async (g, p) => {
    const u = await g.choose(p, g.mine(p).filter((v) => !v.noMove), { score: (v) => (atBf(v) ? v.damage * 5 : v.might + 3), label: "move" }); if (!u) return;
    if (atBf(u)) await g.moveBy(p, u, BASE); else { let d = await p.agent.moveDest(g, p, u); if (d == null || d === BASE) { const b = await battlefieldOpt(g, p, "To which battlefield?"); d = b && b.idx; } if (d != null) await g.moveBy(p, u, d); } },
    { energy: 2, val: (g, p) => (!p.agent.human && g.mine(p, BASE).some((u) => u.exhausted && u.might >= 2 && p.agent.moveDest(g, p, u) != null) ? 1.5 : g.mine(p).some((u) => atBf(u) && u.exhausted && u.damage > 0 && g.foes(p, u.loc).length) ? 0.8 : 0), canUse: (g, p) => g.mine(p).some((v) => !v.noMove) }) ] });
  S("Zed - Master of Shadows", { full: true, banish: async (g, p, x) => { if (!g.legEmp(p, LG(x, p))) g.setLegEmp(p, LG(x, p), true); }, abilities: [
    LA("[Action] Disempower me, {T}: Discard 1, then draw 1.", async (g, p, x) => { g.setLegEmp(p, LG(x, p), false); await discard(g, p, 1); g.draw(p, 1); }, { timing: "action", val: 0.5, canUse: (g, p, a) => g.legEmp(p, a.card) && p.hand.length > 0 }) ] });
  S("Ziggs - Hexplosives Expert", { full: true, abilities: [LA(":rb_energy_1:{Rainbow}, {T}: Play a Bomb gear token to a battlefield.", async (g, p) => { const b = await battlefieldOpt(g, p, "Bomb: which battlefield?", g.battlefields, g.battlefields.findIndex((bb) => g.foes(p, bb.idx).length > 0) >= 0 ? g.battlefields.findIndex((bb) => g.foes(p, bb.idx).length > 0) : 0); if (b) bomb(g, p, b.idx); },
    { energy: 1, power: 1, val: 1.5 }) ] });

  // ------------------------------------------------------------------ battlefields
  // Battlefield texts. conquer/hold/beginning keys run for the player who scores / controls it (engine: score, fire).
  // prof.bf* hooks are called by the engine for every battlefield in play (see Game.bfHooks).
  const BFX = (g, b) => g.unitsAt(b.idx);
  const myHere = (g, p, b) => g.unitsOf(p.idx, b.idx);
  const bfAb = (text, run, o = {}) => ({ energy: 0, power: 0, domains: [], exhaust: false, sacrifice: false, xp: 0, timing: "normal", text, val: 1, ...o,
    effects: [{ kind: "script", amount: 0, trigger: "act", run, tgt: o.tgt || null, val: o.val || 1 }] });
  const SB = (name, spec) => S(name, { full: true, ...spec });

  SB("Abandoned Hall", { prof: { bfOnSpell: async (g, b, p) => { const us = myHere(g, p, b); if (!us.length) return;
    const u = await g.choose(p, us, { optional: true, score: (u) => u.might, label: "Abandoned Hall: +1 Might this turn (optional)" }); if (u) { u.temp += 1; g.log(`${u.card.name} gets +1 Might (Abandoned Hall)`, "play", { p: p.idx }); } } } });
  SB("Altar of Blood", { prof: { bfSave: async (g, b, u) => { const q = g.players[u.owner], c = { energy: 0, power: 3, domains: [], use: "other" };
    if (!g.canPay(q, c) || !await g.yes(q, `Altar of Blood: pay 3 Power to save ${u.card.name}?`, u.might >= 4)) return false;
    g.pay(q, c); u.damage = 0; u.exhausted = true; u.loc = BASE; g.log(`${u.card.name} is healed and recalled instead of dying (Altar of Blood)`, "move", { p: q.idx }); return true; } } });
  SB("Altar to Unity", { hold: async (g, p) => { g.token(p, 1, "Recruit"); g.log(`${g.pname(p)} plays a 1 Might Recruit (Altar to Unity)`, "play", { p: p.idx }); } });
  SB("Amateur Recital", { hold: async (g, p) => { const cs = g.units.filter((u) => u.loc !== BASE && (u.owner === p.idx || !u.untgt)); if (!cs.length) return;
    const u = await g.choose(p, cs, { optional: true, score: (u) => (u.owner !== p.idx ? 100 + u.might : -1), label: "Amateur Recital: move a unit to its base (optional)" });
    if (u && (u.owner !== p.idx || p.agent.human)) { u.loc = BASE; g.log(`${u.card.name} moves to base (Amateur Recital)`, "move", { p: p.idx }); } } });
  SB("Aspirant's Climb", { prof: { bfWinPlus: 1 } });
  SB("Back-Alley Bar", { prof: { bfMovedFrom: async (g, b, u) => { u.temp += 1; g.log(`${u.card.name} gets +1 Might this turn (Back-Alley Bar)`, "move", { p: u.owner }); } } });
  SB("Bandle Scouts' Academy", { prof: { bfOnHide: (g, b, p) => { g.gainGold(p, false); g.log(`${g.pname(p)} plays a Gold token exhausted (Bandle Scouts' Academy)`, "play", { p: p.idx }); } } });
  SB("Bandle Tree", { prof: { bfHide2: true } });
  SB("Black Flame Altar", { prof: { bfAura: (g, b, u) => (u.prof.temporary || u.temporary ? { shield: 1 } : null) } });
  SB("Black Market", { prof: { bfAbilities: (g, b, p) => [{ kind: "bf", ab: bfAb("{Rainbow}{Rainbow}: Draw 1. Each player may use this ability once on their turn.",
    async (gg, pp) => { pp.bmT = gg.turn; gg.draw(pp, 1); }, { power: 2, val: 1.8, canUse: (gg, pp) => pp.bmT !== gg.turn && gg.active === pp.idx }) }] } });
  SB("Black Rose Sanctum", { prof: { bfDeath: async (g, b, u) => { const q = g.players[u.owner]; if (u.card.isToken || (q.brsT || {})[b.idx] === g.turn) return;
    (q.brsT ||= {})[b.idx] = g.turn; g.token(q, 1, "Recruit"); g.log(`${g.pname(q)} plays a 1 Might Recruit to base (Black Rose Sanctum)`, "play", { p: q.idx }); } } });
  SB("Cosmic Vista", { hold: async (g, p) => { if (p.runeDeck.length || !g.canScore(p)) return; p.points++; g.log(`${g.pname(p)} scores 1 point (Cosmic Vista, empty Rune Deck) → ${p.points}`, "score", { p: p.idx }); g.checkWin(); } });
  SB("Dragon Roost", { prof: { bfRoost: true } }); // the engine's play step asks Dragon units to pay 2 Power to be played here
  SB("Durand Memorial", { prof: { bfCombat: async (g, b, att, def) => { const us = myHere(g, def, b); if (!us.length) return;
    const u = await g.choose(def, us, { score: (u) => u.might + (u.tank ? -5 : 0), label: "Durand Memorial: give Tank this combat" }); if (!u) return;
    if (!u.tk.tank) { u.tk.tank = true; (u.ctk ||= {}).tank = true; } g.log(`${u.card.name} gets Tank this combat (Durand Memorial)`, "combat", { p: def.idx }); } } });
  SB("Dusk Rose Lab", { beginning: async (g, p) => { const b = g.battlefields.find((x) => x.card.name === "Dusk Rose Lab" && x.controller === p.idx); if (!b) return;
    const us = myHere(g, p, b); if (us.length < 2 && !p.agent.human) return;
    const u = await g.choose(p, us, { optional: true, score: (u) => -u.might, label: "Dusk Rose Lab: kill one of your units here to draw 1 (optional)" });
    if (u) { g.killU(u); await g.killDead(); g.draw(p, 1); g.log(`${g.pname(p)} kills ${u.card.name} and draws 1 (Dusk Rose Lab)`, "play", { p: p.idx }); } } });
  SB("Emperor's Dais", { conquer: async (g, p) => { const b = g._scoreBf; if (!b) return; const us = myHere(g, p, b); if (!us.length) return;
    if (!await payIf(g, p, { energy: 1 }, "Emperor's Dais: pay 1 and return a unit here to hand to play a 2 Might Sand Soldier here?", us.some((u) => u.might <= 2))) return;
    const u = await g.choose(p, us, { score: (u) => -u.might, label: "Return to hand (Emperor's Dais)" }); if (u) g.bounceU(u);
    g.token(p, 2, "Sand Soldier", b.idx); g.log(`${g.pname(p)} plays a 2 Might Sand Soldier at ${b.card.name} (Emperor's Dais)`, "play", { p: p.idx }); } });
  SB("Firelights' Hideout", { conquer: async (g, p) => { p.accelNextT = g.turn; g.log(`${g.pname(p)}'s next unit this turn has Accelerate (Firelights' Hideout)`, "play", { p: p.idx }); } });
  SB("Forbidding Waste", { prof: { bfAura: (g, b, u) => (g.combatLoc === b.idx && u.owner !== g.attacker && g.unitsOf(u.owner, b.idx).length === 1 ? { might: -2 } : null) } });
  SB("Forge of the Fluft", { prof: { bfAbilities: (g, b, p) => b.controller !== p.idx ? [] : [{ kind: "legend", card: p.deck.legend, ab: bfAb("{T}: Attach an Equipment you control to a unit you control. (Forge of the Fluft)",
    async (gg, pp) => { const eq = pp.gear.filter((c) => RB.profile(c).equip != null); const us = gg.mine(pp); if (!eq.length || !us.length) return;
      const [c] = await gg.pickCards(pp, eq, { min: 1, max: 1, title: "Equipment to attach" }); const u = await gg.choose(pp, us, { score: (u) => u.might, label: "Attach to" }); if (c && u) gg.attach(pp, c, u, "Forge of the Fluft"); },
    { exhaust: true, val: 1.2, canUse: (gg, pp) => pp.gear.some((c) => RB.profile(c).equip != null) && gg.mine(pp).length > 0 }) }] } });
  SB("Forgotten Library", { prof: { bfOnSpell: async (g, b, p, card) => { if (b.controller === p.idx && (p.lastSpellE || 0) >= 4) { g.log(`${g.pname(p)} predicts (Forgotten Library)`, "play", { p: p.idx }); await g.fx(p, "predict", 1); } } } });
  SB("Forgotten Monument", { prof: { bfNoScore: (g, b, p) => (p.turnsTaken || 0) < 3 } });
  SB("Fortified Position", { prof: { bfCombat: async (g, b, att, def) => { const us = myHere(g, def, b); if (!us.length) return;
    const u = await g.choose(def, us, { score: (u) => u.might, label: "Fortified Position: Shield 2 this combat" }); if (!u) return;
    u.tk.shield = (u.tk.shield || 0) + 2; (u.ctk ||= {}).shield = true; g.log(`${u.card.name} gains Shield 2 this combat (Fortified Position)`, "combat", { p: def.idx }); } } });
  SB("Frozen Fortress", { prof: { bfBegin: async (g, b) => { const us = BFX(g, b); if (!us.length) return; for (const u of us) g.dmg(u, 1); g.log(`Frozen Fortress deals 1 to each unit there`, "combat", { loc: b.idx }); await g.killDead(); } } });
  SB("Gardens of Becoming", { prof: { bfAbilities: (g, b, p) => myHere(g, p, b).map((u) => ({ kind: "unit", unit: u, card: u.card, ab: bfAb("{T}: Gain 1 XP. (Gardens of Becoming)",
    async (gg, pp) => { pp.xp += 1; gg.log(`${gg.pname(pp)} gains 1 XP (Gardens of Becoming, total ${pp.xp})`, "play", { p: pp.idx }); }, { exhaust: true, val: 0.7 }) })) } });
  SB("Grove of the God-Willow", { hold: async (g, p) => g.draw(p, 1) });
  SB("Hall of Legends", { conquer: async (g, p) => { if (!p.legendExh) return; if (await payIf(g, p, { energy: 1 }, "Hall of Legends: pay 1 to ready your legend?")) { p.legendExh = false; g.log(`${g.pname(p)} readies the legend (Hall of Legends)`, "play", { p: p.idx }); } } });
  SB("Hallowed Tomb", { hold: async (g, p) => { const ch = p.deck.champion; if (!ch || p.championZone || !p.trash.includes(ch)) return;
    if (!await g.yes(p, `Hallowed Tomb: return ${ch.name} to your Champion Zone?`, true)) return; p.trash.splice(p.trash.indexOf(ch), 1); p.championZone = ch; g.log(`${ch.name} returns to the Champion Zone (Hallowed Tomb)`, "play", { p: p.idx }); } });
  SB("Heisho - Shell of the World", { prof: { bfNoDeflect: true } });
  SB("Hunters' Circle", { prof: { bfCost: (g, b, p, card) => ((card.type === "Unit" || card.type === "Gear") && g._playLoc === b.idx && g.active === p.idx && (p.playHereT || {})[b.idx] !== g.turn ? { energy: -1 } : null) } });
  SB("Kinkou Temple", { prof: { bfAura: (g, b, u) => (u.prof.tank || u.tk.tank || (u.tokenKw && u.tokenKw.tank) || (u.emp && u.emp.tank) ? { might: 1 } : null) } });
  SB("Marai Spire", { prof: { bfRepeatCut: (g, b, p) => (b.controller === p.idx ? 1 : 0) } });
  SB("Minefield", { conquer: async (g, p) => { const top = g.top(p, 2); for (const c of top) { g.takeFromDeck(p, c); p.trash.push(c); } if (top.length) g.log(`${g.pname(p)} puts ${top.map((c) => c.name).join(", ")} into the trash (Minefield)`, "play", { p: p.idx }); } });
  SB("Monastery of Hirana", { conquer: async (g, p) => { const bs = g.mine(p).filter((u) => u.buffed); if (!bs.length) return;
    const u = await g.choose(p, bs, { optional: true, score: (u) => -u.might, label: "Monastery of Hirana: spend a buff to draw 1 (optional)" }); if (u && await g.spendBuff(u)) { g.draw(p, 1); g.log(`${g.pname(p)} spends a buff and draws 1 (Monastery of Hirana)`, "play", { p: p.idx }); } } });
  SB("Mystic Vortex", { prof: { bfCost: (g, b, p, card) => (g.showdownLoc === b.idx && RB.profile(card).timing === "reaction" ? { power: 1 } : null) } });
  SB("Navori Fighting Pit", { hold: async (g, p) => { const b = g._scoreBf; const us = b ? myHere(g, p, b).filter((u) => !u.buffed) : []; if (!us.length) return;
    const u = await g.choose(p, us, { score: (u) => u.might, label: "Navori Fighting Pit: buff a unit here" }); if (u) { u.buffed = true; g.log(`${u.card.name} is buffed (Navori Fighting Pit)`, "play", { p: p.idx }); } } });
  SB("Obelisk of Power", { prof: { bfBegin: async (g, b, p) => { if ((p.turnsTaken || 0) === 1) { g.channel(p, 1); g.log(`${g.pname(p)} channels 1 rune (Obelisk of Power)`, "play", { p: p.idx }); } } } });
  SB("Ornn's Forge", { prof: { bfCost: (g, b, p, card) => (card.type === "Gear" && !card.isToken && b.controller === p.idx && p.gearPlayT !== g.turn ? { energy: -1 } : null) } });
  SB("Packed Amphitheater", { prof: { bfAura: (g, b, u) => (u.card.isChampion || (u.card.supertype || "").toLowerCase().includes("champion") ? { might: 1 } : null) } });
  SB("Piltovan Forge", { prof: { bfGearAbCut: (g, b, a) => { const p = g.players[g.active]; return b.controller != null && g.players[b.controller].gear.concat(g.battlefields.flatMap((x) => x.gear.filter((d) => d.owner === b.controller).map((d) => d.card))).includes(a.card) && g.players[b.controller].gearAbT !== g.turn ? 1 : 0; } } });
  SB("Power Nexus", { hold: async (g, p) => { if (!g.canScore(p)) return; if (await payIf(g, p, { power: 4 }, "Power Nexus: pay 4 Power to score 1 point?")) { p.points++; g.log(`${g.pname(p)} scores 1 point (Power Nexus) → ${p.points}`, "score", { p: p.idx }); g.checkWin(); } } });
  SB("Protective Sands", { conquer: async (g, p) => { if (p.runes.length > 4) return; if (await payIf(g, p, { energy: 1 }, "Protective Sands: pay 1 to draw 1?")) g.draw(p, 1); } });
  SB("Rakelstake", { prof: { bfOnPlay: async (g, b, p) => { if ((p.rakeT || {})[b.idx] === g.turn) return; (p.rakeT ||= {})[b.idx] = g.turn; g.log(`${g.pname(p)} predicts (Rakelstake)`, "play", { p: p.idx }); await g.fx(p, "predict", 1); } } });
  SB("Ravenbloom Conservatory", { prof: { bfCombat: async (g, b, att, def) => { const [c] = g.top(def, 1); if (!c) return; g.takeFromDeck(def, c);
    if (c.type === "Spell") { def.hand.push(c); g.log(`${g.pname(def)} reveals ${c.name}: a spell, put into hand (Ravenbloom Conservatory)`, "play", { p: def.idx }); }
    else { g.recycleCards(def, [c]); g.log(`${g.pname(def)} reveals ${c.name} and recycles it (Ravenbloom Conservatory)`, "play", { p: def.idx }); } } } });
  SB("Reaver's Row", { prof: { bfCombat: async (g, b, att, def) => { const us = myHere(g, def, b); if (!us.length) return;
    const foe = g.unitsOf(att.idx, b.idx).reduce((a, u) => a + u.might, 0), mine = us.reduce((a, u) => a + u.might, 0);
    if (!def.agent.human && foe <= mine * 2) return;
    const u = await g.choose(def, us, { optional: true, score: (u) => u.might, label: "Reaver's Row: move a unit here to base (optional)" });
    if (u) { u.loc = BASE; g.log(`${u.card.name} retreats to base (Reaver's Row)`, "move", { p: def.idx }); } } } });
  SB("Reckoner's Arena", { hold: async (g, p) => { const b = g._scoreBf; if (!b) return; for (const u of myHere(g, p, b)) await g.resolve(p, u.prof.effects.map((e) => (e.trigger === "conqhold" ? { ...e, trigger: "conquer" } : e)), "conquer", null, u); } });
  SB("Ripper's Bay", { prof: { bfBounce: async (g, b, q) => { if (await payIf(g, q, { energy: 1 }, "Ripper's Bay: pay 1 to channel 1 rune exhausted?")) { chanEx(g, q, 1); g.log(`${g.pname(q)} channels 1 rune exhausted (Ripper's Bay)`, "play", { p: q.idx }); } } } });
  SB("Risen Altar", { prof: { bfEmpCut: (g, b, u, c) => (u.owner == null ? c : (c.energy || 0) > 0 ? { ...c, energy: c.energy - 1 } : (c.power || 0) > 0 ? { ...c, power: c.power - 1 } : c) } });
  SB("Rockfall Path", { prof: { bfNoPlay: true } });
  SB("Ruined Monastery", { conquer: async (g, p) => { if (!p.hand.length || !p.runeDeck.length) return; if (!await g.yes(p, "Ruined Monastery: discard 1 to channel 1 rune exhausted?", p.hand.length > 2)) return; await discard(g, p, 1); chanEx(g, p, 1); } });
  SB("Sandswept Tomb", { prof: { bfCost: (g, b, p, card) => (card.type === "Spell" && g._pendTgt && g._pendTgt.uid != null && g._pendTgt.owner === p.idx && g._pendTgt.loc === b.idx ? { power: -1 } : null) } });
  SB("Seat of Power", { conquer: async (g, p) => { const b = g._scoreBf; const n = g.battlefields.filter((x) => x !== b && x.controller === p.idx).length; if (n) { g.draw(p, n); g.log(`${g.pname(p)} draws ${n} (Seat of Power)`, "play", { p: p.idx }); } } });
  SB("Shadow Temple", { hold: async (g, p) => g.burn(p, 3) });
  SB("Sigil of the Storm", { conquer: async (g, p) => { if (!p.runes.length) return; const ex = p.runes.filter((r) => r.exhausted); const r = (ex.length ? ex : p.runes)[0];
    p.runes.splice(p.runes.indexOf(r), 1); p.runeDeck.push(r.card); g.log(`${g.pname(p)} recycles a rune (Sigil of the Storm)`, "play", { p: p.idx }); (g._runeRecQ ||= new Set()).add(p.idx); } });
  SB("Star Spring", { prof: { bfOnPlay: async (g, b, p, card, nu) => { if (!nu || card.isToken || (p.starT || {})[b.idx] === g.turn) return; (p.starT ||= {})[b.idx] = g.turn;
    const us = myHere(g, p, b).filter((u) => u !== nu); if (!us.length || !p.agent.human) return;
    const u = await g.choose(p, us, { optional: true, score: (u) => -u.might, label: "Star Spring: move another unit here to base (optional)" }); if (u) { u.loc = BASE; g.log(`${u.card.name} moves to base (Star Spring)`, "move", { p: p.idx }); } } } });
  SB("Startipped Peak", { hold: async (g, p) => { if (p.runeDeck.length && await g.yes(p, "Startipped Peak: channel 1 rune exhausted?", true)) chanEx(g, p, 1); } });
  SB("Sunken Temple", { conquer: async (g, p) => { const b = g._scoreBf; if (!b || !myHere(g, p, b).some((u) => u.might >= 5)) return; if (await payIf(g, p, { energy: 1 }, "Sunken Temple: pay 1 to draw 1?")) g.draw(p, 1); } });
  SB("Targon's Peak", { conquer: async (g, p) => { const t = g.turn; (g.endFns ||= []).push(async (gg) => { if (gg.turn !== t) return; let k = 2; for (const r of p.runes) if (k > 0 && r.exhausted) { r.exhausted = false; k--; } gg.log(`${gg.pname(p)} readies ${2 - k} runes (Targon's Peak)`, "play", { p: p.idx }); }); } });
  SB("The Academy", { hold: async (g, p) => { p.nextRepeatT = g.turn; g.log(`${g.pname(p)}'s next spell this turn has Repeat (The Academy)`, "play", { p: p.idx }); } });
  SB("The Arena's Greatest", { prof: { bfBegin: async (g, b, p) => { if ((p.turnsTaken || 0) === 1) { p.points++; g.log(`${g.pname(p)} gains 1 point (The Arena's Greatest) → ${p.points}`, "score", { p: p.idx }); g.checkWin(); } } } });
  SB("The Candlelit Sanctum", { conquer: async (g, p) => { const top = g.top(p, 2); if (!top.length) return;
    const rec = await g.pickCards(p, top, { min: 0, max: top.length, title: "The Candlelit Sanctum: recycle which cards? (the rest stay on top)", def: top.filter((c) => c.type !== "Unit" && c.energy >= 5) });
    for (const c of rec) g.takeFromDeck(p, c); if (rec.length) g.recycleCards(p, rec); g.log(`${g.pname(p)} looks at the top 2 and recycles ${rec.length} (The Candlelit Sanctum)`, "play", { p: p.idx }); } });
  SB("The Dreaming Tree", { prof: { bfOnSpell: async (g, b, p, card, t) => { if (!t || t.uid == null || t.owner !== p.idx || t.loc !== b.idx || (p.dreamT || {})[b.idx] === g.turn) return;
    (p.dreamT ||= {})[b.idx] = g.turn; g.draw(p, 1); g.log(`${g.pname(p)} draws 1 (The Dreaming Tree)`, "play", { p: p.idx }); } } });
  SB("The Grand Plaza", { hold: async (g, p) => { const b = g._scoreBf; if (b && myHere(g, p, b).length >= 7) { g.log(`${g.pname(p)} holds The Grand Plaza with 7+ units and wins!`, "score", { p: p.idx }); g.end(p.idx, "The Grand Plaza"); } } });
  SB("The Papertree", { hold: async (g, p) => { for (const q of g.players) chanEx(g, q, 1); g.log(`Each player channels 1 rune exhausted (The Papertree)`, "play", { p: p.idx }); } });
  SB("Threshold of the Gray", { prof: { bfCombat: async (g, b, att, def) => { for (const q of [att, def]) q.pool.push({ e: true }); g.log(`Attacker and defender each add 1 Energy (Threshold of the Gray)`, "combat", { loc: b.idx }); } } });
  SB("Trapping Grounds", { conquer: async (g, p) => { const le = g.lastExcess; if (le && le.turn === g.turn && le.att === p.idx && le.n >= 3) { g.token(p, 1, "Bird", await g.tokLoc(p, 1, "Bird"), false, { deflect: true }); g.log(`${g.pname(p)} plays a 1 Might Bird with Deflect (Trapping Grounds)`, "play", { p: p.idx }); } } });
  SB("Treasure Hoard", { conquer: async (g, p) => { if (await payIf(g, p, { energy: 1 }, "Treasure Hoard: pay 1 for a Gold token?")) g.gainGold(p, false); } });
  SB("Trifarian War Camp", { prof: { bfAura: () => ({ might: 1 }) } });
  SB("Valley of Idols", { prof: { bfOnPlay: async (g, b, p, card, u) => { if (!u || u.buffed) return;
    if (await payIf(g, p, { energy: 1 }, `Valley of Idols: pay 1 to buff ${u.card.name}?`)) { u.buffed = true; g.log(`${u.card.name} is buffed (Valley of Idols)`, "play", { p: p.idx }); } } } });
  SB("Vaults of Helia", { hold: async (g, p) => { p.heliaT = g.turn; g.log(`${g.pname(p)}'s non-token units cost 1 more this turn (Vaults of Helia)`, "play", { p: p.idx }); },
    prof: { bfCost: (g, b, p, card) => (card.type === "Unit" && !card.isToken && p.heliaT === g.turn && b.card.name === "Vaults of Helia" && g.battlefields.find((x) => x.card.name === "Vaults of Helia") === b ? { energy: 1 } : null) } });
  SB("Veiled Temple", { conquer: async (g, p) => { const ex = [...p.gearExh.keys()].filter((c) => (p.gearExh.get(c) || 0) > 0); const eq = g.mine(p).filter((u) => (u.equipment || []).length);
    if (ex.length) { const [c] = await g.pickCards(p, ex, { min: 0, max: 1, title: "Veiled Temple: ready a gear", def: [ex[0]] }); if (c) { p.gearExh.set(c, p.gearExh.get(c) - 1); g.log(`${c.name} is readied (Veiled Temple)`, "play", { p: p.idx }); } }
    else if (eq.length && p.agent.human) { const u = await g.choose(p, eq, { optional: true, label: "Veiled Temple: detach an Equipment (optional)" }); if (u) { const c = u.equipment[0]; g.removeGear(c); p.gear.push(c); g.log(`${c.name} is detached (Veiled Temple)`, "play", { p: p.idx }); } } } });
  SB("Vilemaw's Lair", { prof: { bfNoBase: true } });
  SB("Void Gate", { prof: { bfBonusDmg: 1 } });
  SB("Windswept Hillock", { prof: { bfAura: () => ({ ganking: true }) } });
  SB("Zaun Warrens", { conquer: async (g, p) => { await discard(g, p, 1); g.draw(p, 1); } });

  // ------------------------------------------------------------------ found by tests/verify_cards.js (2026-12-07): cards whose text did nothing
  // Equipment text after "+N Might" is read as the equipped unit's own text (profile(gear).eqProf); these parts need a script, keyed "<gear> (equip)".
  const holderOf = (g, c) => g.units.find((u) => (u.equipment || []).includes(c));
  const detach = (g, u, name) => { const i = (u.equipment || []).findIndex((c) => c.name === name); if (i < 0) return null; const c = u.equipment.splice(i, 1)[0]; u.gear -= RB.profile(c).equip; g.players[u.owner].gear.push(c); g.log(`${name} is unattached from ${u.card.name}`, "play", { p: u.owner }); return c; };
  S("Blighted Battleaxe (equip)", { full: true, conquer: async (g, p, x) => { if (x.src) x.src._baxT = g.turn; },
    endturn: async (g, p, x) => { const me = x.src; if (!me || me._baxT === g.turn) return; if (detach(g, me, "Blighted Battleaxe")) { g.dmg(me, 4); await g.cleanup(); } } });
  S("Brutalizer (equip)", { full: true, prof: { dyn: (g, u) => ((u.attT && [...u.attT].some(([c, t]) => c.name === "Brutalizer" && t === g.turn)) ? { might: 2 } : null) } });
  S("Guardian Angel (equip)", { full: true, prof: { wouldDie: async (g, u) => { const c = (u.equipment || []).find((k) => k.name === "Guardian Angel"); if (!c) return false;
    u.equipment.splice(u.equipment.indexOf(c), 1); u.gear -= RB.profile(c).equip; g.players[u.owner].trash.push(c); u.damage = 0; u.exhausted = true; u.loc = BASE; g.log(`Guardian Angel dies instead of ${u.card.name}; it returns to base`, "death", { p: u.owner }); return true; } } });
  S("Hand Hammer (equip)", { full: true, prof: { dyn: (g, u) => (u.loc !== BASE && g.unitsOf(u.owner, u.loc).length === 2 ? { might: 2 } : null) } });
  S("Soul Sword (equip)", { full: true, prof: { dyn: (g, u) => (g.players[u.owner].xp >= 3 ? { might: 1 } : null) } });
  S("Rabadon's Deathcrown (equip)", { full: true, prof: { bonusDmg: () => 3 } });
  const lastRites = async (g, p) => { const us = p.trash.filter((c) => c.type === "Unit" && g.canPay(p, c)); if (!us.length) return;
    const [c] = await g.pickCards(p, us, { min: 0, max: 1, title: "Last Rites: play a unit from your trash", def: [maxBy(us, (k) => k.might)] }); if (!c) return;
    g.pay(p, c); p.trash.splice(p.trash.indexOf(c), 1); await g.playFree(p, c, null); };
  S("Last Rites (equip)", { full: true, conquer: lastRites, hold: lastRites });
  const skyfall = (other) => async (g, p, x) => { const me = x.src; if (!me || me._skyf) return; const effs = me.prof.effects.filter((e) => e.trigger === other); if (!effs.length) return; me._skyf = true; try { await g.resolve(p, effs, other, null, me); } finally { me._skyf = false; } };
  S("Skyfall of Areion (equip)", { full: true, conquer: skyfall("hold"), hold: skyfall("conquer") });
  S("Shurelya's Requiem", { play: async (g, p) => { for (const u of g.mine(p)) u.exhausted = false; g.log(`${g.pname(p)} readies their units (Shurelya's Requiem)`, "play", { p: p.idx }); } });
  S("Ekko - Recurrent", { deathknell: async (g, p, x) => { const c = x.card || (x.src && x.src.card); const i = c ? p.trash.lastIndexOf(c) : -1; if (i >= 0) { p.trash.splice(i, 1); p.library.unshift(c); }
    p.runes.forEach((r) => (r.exhausted = false)); g.log(`${g.pname(p)} recycles Ekko and readies their runes`, "play", { p: p.idx }); } });
  S("Rhasa the Sunderer", { full: true, cost: (g, p) => p.trash.length });
  S("Brynhir Thundersong", { full: true, play: async (g, p) => { opp(g, p).noCards = g.turn; g.log(`${g.pname(opp(g, p))} can't play cards this turn (Brynhir Thundersong)`, "play", { p: p.idx }); } });
  S("Stacked Deck", { full: true, val: 1, play: async (g, p) => { const top = g.top(p, 3); if (!top.length) return;
    const [c] = await g.pickCards(p, top, { min: 1, max: 1, title: "Stacked Deck: put 1 into your hand", def: [maxBy(top, (k) => k.energy + k.power * 2)] });
    if (c) { g.takeFromDeck(p, c); p.hand.push(c); g.log(`${g.pname(p)} puts a card into their hand (Stacked Deck)`, "play", { p: p.idx }); } g.recycleCards(p, top.filter((k) => k !== c)); } });
  S("Dazzling Aurora", { full: true, endturn: async (g, p) => { const seen = []; let u = null;
    while (p.library.length) { const c = p.library.pop(); if (c.type === "Unit") { u = c; break; } seen.push(c); }
    g.log(`${g.pname(p)} reveals ${seen.length + (u ? 1 : 0)} card(s) (Dazzling Aurora)${u ? ": " + u.name : ""}`, "play", { p: p.idx });
    p.library.unshift(...seen); if (u) await g.playFree(p, u, null); } });
  S("Baited Hook", { full: true, abilities: [{ energy: 1, power: 1, domains: ["Order"], exhaust: true, text: ":rb_energy_1:{Order}, {T}: Kill a friendly unit. Look at the top 5, you may banish a unit with Might up to 1 more and play it free.", val: 0.3,
    canUse: (g, p) => g.mine(p).length > 0,
    run: async (g, p) => { const k = await g.choose(p, g.mine(p), { score: (u) => -val(u), label: "kill" }); if (!k) return; const m = k.might; g.killU(k); await g.cleanup();
      const top = g.top(p, 5), ok = top.filter((c) => c.type === "Unit" && (c.might || 0) <= m + 1);
      const [c] = ok.length ? await g.pickCards(p, ok, { min: 0, max: 1, title: "Baited Hook: play a unit", def: [maxBy(ok, (x) => x.might)] }) : [];
      if (c) { g.takeFromDeck(p, c); await g.playFree(p, c, null); } g.recycleCards(p, top.filter((x) => x !== c)); } }] });
  S("Zhonya's Hourglass", { prof: { zhonya: true } });
  S("Stealthy Pursuer", { full: true, prof: { pursue: true } });
  S("Jagged Cutlass (equip)", { full: true, prof: { noEnemyMove: () => true } });
  S("Experimental Hexplate (equip)", { full: true });
  S("Nocturne - Horrifying", { prof: { seenPlay: async (g, p, c) => { const k = { energy: 0, power: 1, domains: [], use: "other" };
    if (!g.canPay(p, k) || !await g.yes(p, "Nocturne - Horrifying is on top of your deck: play it for 1 Power?")) return;
    g.pay(p, k); g.takeFromDeck(p, c); g.log(`${g.pname(p)} plays Nocturne - Horrifying from the deck for 1 Power`, "play", { p: p.idx }); await g.playFree(p, c, null); } } });
  S("Shady Spectacles", { full: true, prof: { onAttachSelf: async (g, h, c) => { const p = g.players[h.owner], cands = g.mine(p).filter((u) => u !== h);
    const t = await g.choose(p, cands, { score: (u) => u.might * 10 + (u.card.energy || 0), label: "copy" }); if (!t) return;
    const orig = h.card._orig || h.card; h.card = { ...(t.card._orig || t.card), isToken: orig.isToken, _orig: orig, _copyBy: c };
    g.log(`${orig.name} becomes a copy of ${t.card.name} (Shady Spectacles)`, "play", { p: p.idx }); } } });
  const zd = new Map(); // The Zero Drive -> cards banished with it
  S("The Zero Drive (equip)", { full: true, deathknell: async (g, p, x) => { const u = x.src; if (!u || u.card.isToken) return; const c = u.card._orig || u.card, i = p.trash.lastIndexOf(c); if (i < 0) return;
    p.trash.splice(i, 1); p.banished.push(c); const d = (u.equipment || []).find((e) => e.name === "The Zero Drive") || p.gear.find((e) => e.name === "The Zero Drive"); if (d) { if (!zd.has(d)) zd.set(d, []); zd.get(d).push(c); }
    g.log(`${c.name} is banished with The Zero Drive`, "play", { p: p.idx }); } });
  S("The Zero Drive", { full: true, abilities: [{ energy: 3, power: 0, domains: ["Mind"], text: ":rb_energy_3:{Mind}, Banish this: Play all units banished with this, ignoring their costs.", val: 0.5,
    canUse: (g, p, a) => (zd.get(a.card) || []).some((x) => p.banished.includes(x)),
    run: async (g, p, x0) => { const c = x0.card; if (!c) return; const list = (zd.get(c) || []).filter((x) => p.banished.includes(x)); zd.delete(c); g.removeGear(c); p.banished.push(c); g.log(`${g.pname(p)} banishes The Zero Drive`, "play", { p: p.idx });
      for (const x of list) { p.banished.splice(p.banished.indexOf(x), 1); await g.playFree(p, x, null); } } }] });
})(typeof module !== "undefined" ? require("./engine.js") : RB);
