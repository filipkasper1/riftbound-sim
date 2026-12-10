// Akali - Deadly Weapon: "deal 1 to a unit at a battlefield I moved to or from"; Deflect applies to abilities (triggered too).
(async () => {
const RB = require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool = RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'), {});
const all = RB.uniqueCards(pool), legs = RB.legendsWithChampions(pool); const C = (n) => all.find((x) => x.name === n); const BASE = RB.BASE;
let ok = 0, fails = 0; const T = (n, c, i = '') => { if (c) ok++; else { fails++; console.log('FAIL', n, JSON.stringify(i)); } };
let uid = 0; const U = (m, text = '') => RB.makeCard({ name: `AD Unit ${++uid}`, type: 'Unit', might: m, text, domains: ['Fury'] });
const rune = (d) => ({ card: { name: d + ' Rune', type: 'Rune', domains: [d] }, exhausted: false });
let lastCands = null;
const ui = { pickLoc: async (g, p, c, l) => l[0], yesNo: async () => true, mayPay: async () => false, moveDest: async () => null, pickCards: async (g, p, c, o) => c.slice(0, o.min || 0),
  pickUnit: async (g, p, c) => { lastCands = c; return c.find((u) => u.owner !== p.idx) || c[0]; }, pickOpt: async () => 0, showdown: async () => null, respond: async () => null, announce: async () => {}, assignDamage: async () => null, tell() {} };
const mk = (human) => { const rng = RB.makeRng(9); const d = [RB.randomDeck(pool, rng, legs[1]), RB.randomDeck(pool, rng, legs[2])];
  const g = new RB.Game(d[0], d[1], human ? new RB.HumanAgent(ui) : new RB.AGENTS.greedy(), new RB.AGENTS.greedy(), { seed: 4, log: true, first: 0 }); g.setupDraw(); g.active = 0; g.turn = 3;
  for (const q of g.players) { q.hand = []; q.runes = []; } g.units.length = 0; g.battlefields.forEach((b) => (b.controller = null)); return g; };
const ak = C('Akali - Deadly Weapon');
for (const human of [true, false]) {
  const tag = human ? 'human' : 'bot';
  // moved to bf1 (empty of allies): enemies at bf0 (big) and bf1 (small, would die) -> only bf1 is legal
  { const g = mk(human), p = g.players[0]; lastCands = null; const a = g.spawn(0, ak, BASE, false); const e0 = g.spawn(1, U(1), 0, false), e1 = g.spawn(1, U(5), 1, false); g.battlefields[0].controller = 1; g.battlefields[1].controller = 1;
    await g.moveBy(p, a, 1); // effect move: no combat interference before the trigger
    T(tag + ' Akali moving to bf1 hits only a unit at bf1', e0.damage === 0 && g.units.includes(e0), [e0.damage, e1.damage, g.lines.slice(-5).map((l) => l.msg)]);
    if (human) T('human is offered only units at bf1', lastCands && lastCands.every((u) => u.loc === 1), lastCands && lastCands.map((u) => u.loc)); }
  // moved from bf0 to base: only units at bf0 are legal
  { const g = mk(human), p = g.players[0]; const a = g.spawn(0, ak, 0, false); g.battlefields[0].controller = 0; const e1 = g.spawn(1, U(1), 1, false), e0 = g.spawn(1, U(3), 0, false); g.battlefields[1].controller = 1;
    // e0 at bf0 with Akali would fight; put Akali alone at 0 and the enemy there after the move
    e0.loc = 2 > g.battlefields.length ? 0 : 0;
    await g.moveBy(p, a, BASE);
    T(tag + ' Akali moving from bf0 to base hits only a unit at bf0', e1.damage === 0, [e0.damage, e1.damage]); }
  // Deflect on a triggered ability: no Power -> the Deflect unit can't be chosen
  { const g = mk(human), p = g.players[0]; const a = g.spawn(0, ak, BASE, false); const df = g.spawn(1, C('Pouty Poro'), 1, false); g.battlefields[1].controller = 1;
    let dmgAtFight = null; const of = g.fight.bind(g); g.fight = async (...x) => { dmgAtFight = df.damage; return of(...x); };
    await g.moveBy(p, a, 1);
    T(tag + ' Deflect: Akali trigger without Power cannot choose a Deflect unit', dmgAtFight === 0, [dmgAtFight, g.lines.slice(-4).map((l) => l.msg)]); }
  { const g = mk(human), p = g.players[0]; p.runes = [rune('Fury')]; const a = g.spawn(0, ak, BASE, false); const df = g.spawn(1, C('Pouty Poro'), 1, false); g.battlefields[1].controller = 1;
    let dmgAtFight = null; const of = g.fight.bind(g); g.fight = async (...x) => { dmgAtFight = df.damage; return of(...x); };
    await g.moveBy(p, a, 1);
    const paid = g.lines.some((l) => /Deflect/.test(l.msg));
    T(tag + ' Deflect: with Power the trigger pays 1 more to choose it', dmgAtFight >= 1 && paid, [dmgAtFight, paid, g.lines.slice(-4).map((l) => l.msg)]); }
}
// Heroic Charge: "Stun an enemy unit at its location" (the friendly unit's location)
{ const g = mk(false), p = g.players[0]; const f = g.spawn(0, U(2), 0, false); g.battlefields[0].controller = 0; const far = g.spawn(1, U(6), 1, false), near = g.spawn(1, U(1), 0, false);
  p.hand = [C('Heroic Charge')]; p.runes.push(...Array.from({ length: 6 }, () => rune('Order')), ...Array.from({ length: 6 }, () => rune('Body')), ...Array.from({ length: 6 }, () => rune('Fury')));
  p.agent.enemyTarget = () => far; await g.playCard(p, p.hand[0], f, false, BASE, {});
  T('Heroic Charge stuns only at the friendly unit\'s location', !far.stunned, [far.stunned, near.stunned]); }
console.log('akali_deflect', ok, 'ok', fails, 'fail');
})();
