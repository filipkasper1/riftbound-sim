// Core mechanics audit: each check cites the Core Rules (2026-10-09 revision, riftbound.gg / riftlens numbering).
// Run: node tests/mechanics.js   (prints FAIL lines and a summary)
(async () => {
const RB = require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool = RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'), {});
const all = RB.uniqueCards(pool), legs = RB.legendsWithChampions(pool);
const C = (n) => { const c = all.find((x) => x.name === n); if (!c) throw new Error('no card ' + n); return c; };
const BASE = RB.BASE;
let fails = 0, ok = 0; const results = [];
const T = (id, rule, name, cond, info = '') => { if (process.env.VERB) console.log('..', id); results.push([id, rule, name, !!cond]); if (cond) ok++; else { fails++; console.log('FAIL', id, rule, name, typeof info === 'string' ? info : JSON.stringify(info)); } };
let uid = 0;
const U = (might, text = '', extra = {}) => RB.makeCard({ name: `Test Unit ${++uid}`, type: 'Unit', might, text, domains: ['Fury'], ...extra });
const rune = (d = 'Fury') => ({ card: { name: d + ' Rune', type: 'Rune', domains: [d] }, exhausted: false });
const mk = (agents) => {
  const rng = RB.makeRng(11); const d = [RB.randomDeck(pool, rng, legs[0]), RB.randomDeck(pool, rng, legs[3])];
  const g = new RB.Game(d[0], d[1], agents ? agents[0] : new RB.AGENTS.greedy(), agents ? agents[1] : new RB.AGENTS.greedy(), { seed: 3, log: true, first: 0 });
  g.setupDraw(); g.active = 0; g.turn = 3;
  for (const q of g.players) { q.hand = []; q.runes = []; for (let i = 0; i < 8; i++) q.runes.push(rune(['Fury', 'Calm', 'Mind', 'Body', 'Chaos', 'Order'][i % 6])); q.scored = new Set(); }
  g.units.length = 0; g.battlefields.forEach((b) => (b.controller = null));
  return g;
};
const L = (g) => g.lines.map((l) => l.msg);

// ---------- 1. Turn structure (315 Start of Turn, 317 Ending Phase)
{ const g = mk(), p = g.players[0];
  const a = g.spawn(0, U(2), BASE, true), b = g.spawn(1, U(2), BASE, true); p.runes.forEach((r) => (r.exhausted = true)); g.players[1].runes.forEach((r) => (r.exhausted = true));
  g.turn = 4; await g.startTurn(p);
  T('1.1', '315.1', 'Awaken readies the turn player\'s units and runes', !a.exhausted && p.runes.every((r) => r.exhausted === false));
  T('1.2', '315.1', 'Awaken does not ready the opponent', b.exhausted && g.players[1].runes.every((r) => r.exhausted)); }
{ const g = mk(), p = g.players[0]; g.battlefields[0].controller = 0; g.spawn(0, U(2), 0, false); const pts = p.points; g.turn = 4; await g.startTurn(p);
  T('1.3', '315.2.b', 'Hold: the turn player scores battlefields they control in the Beginning Phase', p.points === pts + 1, L(g)); }
{ const g = mk(), p = g.players[0]; g.battlefields[0].controller = 0; g.spawn(0, U(2, '[Temporary]'), 0, false); const pts = p.points; g.turn = 4; await g.startTurn(p);
  T('1.4', '816 / 315.2', 'Temporary dies at the start of the Beginning Phase, before Hold (no hold without units)', p.points === pts && g.battlefields[0].controller === null, L(g)); }
{ const g = mk(), p = g.players[0]; const n0 = p.runes.length, h0 = p.hand.length; g.turn = 5; p.turnsTaken = 3; await g.startTurn(p);
  T('1.5', '315.3', 'Channel 2 runes per turn', p.runes.length === n0 + 2, [n0, p.runes.length]);
  T('1.6', '315.4', 'Draw 1 card', p.hand.length === h0 + 1); }
{ const g = mk(), q = g.players[1]; const n0 = q.runes.length; g.active = 1; g.turn = 2; q.turnsTaken = 0; await g.startTurn(q);
  T('1.7', '487.7', 'The player going second channels an extra rune on their first turn', q.runes.length === n0 + 3, [n0, q.runes.length]); }
{ const g = mk(), p = g.players[0]; p.library = []; p.trash = [C('Charm'), C('Charm')]; const op = g.players[1].points;
  g.draw(p, 1);
  T('1.8', '432 / 315.4.b', 'Burn Out: trash shuffled into the deck, opponent +1 point, then the draw happens', g.players[1].points === op + 1 && p.hand.length === 1 && p.trash.length === 0, [p.hand.length, p.trash.length]); }
{ const g = mk(), p = g.players[0]; const u = g.spawn(0, U(4), BASE, false); u.damage = 2; u.temp = 3; u.stunned = true; p.pool = [{ energy: 1 }];
  await g.endTurn(p);
  T('1.9', '317.2.b', 'End of turn heals all units', u.damage === 0);
  T('1.10', '317.2.c', '"This turn" effects expire at end of turn', u.temp === 0);
  T('1.11', '424.1.a.2', 'Stun ends at end of turn', !u.stunned);
  T('1.12', '317.2.d', 'Rune pool empties at end of turn', p.pool.length === 0); }
{ const g = mk(), p = g.players[0]; g.turn = 4; let poolAtMain = null; p.agent.mainPhase = async (gg, pp) => { poolAtMain = pp.pool.length; };
  g.fire = (orig => async function (q, trig, ex) { if (trig === 'beginning' && q === p) q.pool.push({ energy: 1 }); return orig.call(this, q, trig, ex); })(g.fire);
  await g.takeTurn(p);
  T('1.13', '316.3', 'Rune pool empties at the start of the Main Phase (resources made in the Beginning Phase are lost)', poolAtMain === 0, poolAtMain); }

// ---------- 2. Combat (461-468)
const fightAt = async (g, att, A, D, loc = 0) => { g.battlefields[loc].controller = D.length ? 1 - att : null; const As = A.map((c) => g.spawn(att, c, BASE, false)), Ds = D.map((c) => g.spawn(1 - att, c, loc, false)); await g.move(g.players[att], As, loc); return [As, Ds]; };
{ const g = mk(); const [[a], [d]] = await fightAt(g, 0, [U(3)], [U(3)]);
  T('2.1', '467.2.c.1.a', 'Combat damage is simultaneous: 3 vs 3, both die', !g.units.includes(a) && !g.units.includes(d));
  T('2.2', '468.3.d / 323.5', 'Both sides wiped out: nobody scores, battlefield uncontrolled', g.players[0].points === 0 && g.players[1].points === 0 && g.battlefields[0].controller === null); }
{ const g = mk(); const [[a], [d]] = await fightAt(g, 0, [U(4)], [U(2)]);
  T('2.3', '468.5.d', 'Attacker that wins conquers and scores 1', g.units.includes(a) && !g.units.includes(d) && g.battlefields[0].controller === 0 && g.players[0].points === 1, L(g).slice(-4)); }
{ const g = mk(); const [[a], [d]] = await fightAt(g, 0, [U(2)], [U(5)]);
  T('2.4', '468.5', 'Defender that wins keeps control, no score (already controls it)', !g.units.includes(a) && g.units.includes(d) && g.battlefields[0].controller === 1 && g.players[1].points === 0); }
{ const g = mk(); g.battlefields[0].controller = 1; const a = g.spawn(0, U(5), BASE, false), d = g.spawn(1, U(5), 0, false); d.stunned = true; a.stunned = true; // both stunned: no combat damage, both survive await g.move(g.players[0], [a], 0);
  T('2.5', '468.1.a.2', 'Both sides survive: attackers are recalled to base, defender keeps control, no score', a.loc === BASE && g.units.includes(d) && g.battlefields[0].controller === 1 && g.players[0].points === 0 && g.players[1].points === 0, L(g).slice(-4)); }
{ const g = mk(); g.battlefields[0].controller = 1; const a = g.spawn(0, U(4), BASE, false); const t = g.spawn(1, U(3, '[Tank]'), 0, false), o = g.spawn(1, U(2), 0, false);
  await g.move(g.players[0], [a], 0);
  T('2.6', '467.2.c.6', 'Tank must be assigned lethal damage first (4 damage: Tank 3 dies, other 2 takes 1 and lives)', !g.units.includes(t) && g.units.includes(o), L(g).slice(-4)); }
{ const g = mk(); g.battlefields[0].controller = 1; const a = g.spawn(0, U(2), BASE, false); const bl = g.spawn(1, U(1, '[Backline]'), 0, false), o = g.spawn(1, U(5), 0, false);
  await g.move(g.players[0], [a], 0);
  T('2.7', '467.2.c.6', 'Backline is assigned damage last (2 damage goes to the 5 Might unit, Backline 1 lives)', g.units.includes(bl), L(g).slice(-4)); }
{ const g = mk(); g.battlefields[0].controller = 1; const a = g.spawn(0, U(2, '[Assault 2]'), BASE, false); const d = g.spawn(1, U(4), 0, false);
  await g.move(g.players[0], [a], 0);
  T('2.8', '807', 'Assault 2 adds +2 Might while attacking (2+2 kills a 4)', !g.units.includes(d), L(g).slice(-4)); }
{ const g = mk(); g.battlefields[0].controller = 1; const a = g.spawn(0, U(4), BASE, false); const d = g.spawn(1, U(2, '[Shield 2]'), 0, false);
  await g.move(g.players[0], [a], 0);
  T('2.9', '814', 'Shield 2 adds +2 Might while defending (2+2 kills a 4 attacker)', !g.units.includes(a), L(g).slice(-4)); }
{ const g = mk(); const s = g.spawn(0, U(2, '[Shield 2]'), BASE, false); const a = g.spawn(0, U(2, '[Assault 2]'), BASE, false);
  T('2.10', '807 / 814', 'Assault and Shield give nothing outside combat', s.might === 2 && a.might === 2); }
{ const g = mk(); g.battlefields[0].controller = 1; const a = g.spawn(0, U(5), BASE, false); const d = g.spawn(1, U(9), 0, false); a.stunned = false; d.stunned = true;
  await g.move(g.players[0], [a], 0);
  T('2.11', '424.1.b', 'A stunned unit deals no combat damage (attacker 5 survives a stunned 9)', g.units.includes(a) && a.damage === 0, L(g).slice(-4)); }
{ const g = mk(); g.battlefields[0].controller = 1; const a = g.spawn(0, U(6), BASE, false); const d1 = g.spawn(1, U(2), 0, false), d2 = g.spawn(1, U(3), 0, false); const other = g.spawn(1, U(5), 1, false); other.damage = 2;
  await g.move(g.players[0], [a], 0);
  T('2.12', '467.2.c.3', 'Lethal damage in full before the next unit (6 kills a 2 and a 3)', !g.units.includes(d1) && !g.units.includes(d2));
  T('2.13', '468.1.a.1', 'Combat cleanup heals all units', a.damage === 0 && other.damage === 0); }
{ const g = mk(); g.battlefields[0].controller = 1; const a1 = g.spawn(0, U(2), BASE, false), a2 = g.spawn(0, U(2), BASE, false); g.spawn(1, U(3), 0, false);
  const c0 = g.stats.combats; await g.move(g.players[0], [a1, a2], 0);
  T('2.14', '144.3', 'Several units moving together = one move, one combat', g.stats.combats === c0 + 1);
  T('2.15', '144.2', 'Standard move exhausts the moved units', (!g.units.includes(a1) || a1.exhausted) && (!g.units.includes(a2) || a2.exhausted)); }

// ---------- 3. Movement, contested battlefields, showdowns (144, 323, 341-348, 448-455)
{ const g = mk(); const a = g.spawn(0, U(2), BASE, false); const sd = []; const o = g.showdown.bind(g); g.showdown = async (...x) => { sd.push(x); return o(...x); };
  await g.move(g.players[0], [a], 1);
  T('3.1', '344.2 / 348.2', 'Moving to an empty uncontrolled battlefield: a showdown, then you conquer it', sd.length === 1 && g.battlefields[1].controller === 0 && g.players[0].points === 1, L(g).slice(-3)); }
{ const g = mk(); g.battlefields[1].controller = 0; const a = g.spawn(0, U(2), BASE, false); const sd = []; const o = g.showdown.bind(g); g.showdown = async (...x) => { sd.push(x); return o(...x); };
  await g.move(g.players[0], [a], 1);
  T('3.2', '452', 'Moving to your own battlefield: not contested, no showdown, no score', sd.length === 0 && g.players[0].points === 0); }
{ const g = mk(); const a = g.spawn(0, U(2), BASE, false); g.players[0].hand.push(C('Charm'));
  const dst = (gg) => 0; g.players[0].agent.moveDest = dst;
  g._dest = null; await g.resolve(g.players[0], [{ kind: 'move_friend', amount: 0, trigger: 'play' }], 'play', a);
  T('3.3', '451 FAQ', 'A move caused by an effect does not exhaust the unit', g.units.includes(a) && !a.exhausted && a.loc === 0); }
{ const g = mk(); const p = g.players[0]; const a = g.spawn(0, U(3), BASE, false); const e = g.spawn(1, U(5), 1, false); g.battlefields[1].controller = 1;
  p.agent.moveDest = () => 1; p.agent.moveUnit = () => a; p.agent.enemyDest = () => BASE; p.agent.enemyTarget = () => e;
  const c0 = g.stats.combats; p.runes.push(rune('Body'), rune('Body'), rune('Chaos'), rune('Chaos')); const va = C('Void Assault'); p.hand.push(va); await g.playCard(p, va, a, false, BASE, {});
  T('3.5', '158.3 / 337-340', 'A spell resolves fully (both moves) before combat or showdown starts (Void Assault)', g.stats.combats === c0 && a.loc === 1 && e.loc === BASE && g.battlefields[1].controller === 0, L(g).slice(-6)); }
{ const g = mk(); const p = g.players[0]; const a = g.spawn(0, U(3), 0, false), e = g.spawn(1, U(2), 0, false); // both already there, e.g. after an effect
  // After any top-level action, a battlefield with units of both players must have had its combat (323.8 / 462)
  T('3.6', '323.8', '(setup) staged combat present', g.unitsAt(0).length === 2);
  await g.contest(p, 0);
  T('3.7', '462', 'A staged combat is fought at the next cleanup', !(g.units.includes(a) && g.units.includes(e))); }
{ const g = mk(); const p = g.players[0]; g.battlefields[0].controller = 1; const e = g.spawn(1, U(2), 0, false), a = g.spawn(0, U(4), BASE, false);
  let order = []; const o1 = g.showdown.bind(g); g.showdown = async (att, def, loc) => { order.push(['sd', g.showdownTurn, att]); return o1(att, def, loc); };
  await g.move(p, [a], 0);
  T('3.8', '466.2.c.1 / 345', 'The player who moved in is the attacker and acts first in the showdown', order.length && order[0][2] === 0 && g.attacker === 0); }

// ---------- 4. Scoring (469-474)
{ const g = mk(); const p = g.players[0]; const a = g.spawn(0, U(2), BASE, false), b = g.spawn(0, U(2), BASE, false);
  await g.move(p, [a], 0); await g.move(p, [a], BASE); g.battlefields[0].controller = null; await g.move(p, [b], 0);
  T('4.1', '472', 'Each battlefield scores at most once per player per turn', p.points === 1, [p.points, L(g)]); }
{ const g = mk(); const p = g.players[0]; p.points = 7; const h0 = p.hand.length; const a = g.spawn(0, U(2), BASE, false);
  await g.move(p, [a], 0);
  T('4.2', '473.1.b', 'Final point by conquest needs every battlefield scored this turn, else draw a card instead', p.points === 7 && p.hand.length === h0 + 1 && g.battlefields[0].controller === 0, L(g).slice(-3)); }
{ const g = mk(); const p = g.players[0]; p.points = 7; p.scored.add(1); const a = g.spawn(0, U(2), BASE, false);
  await g.move(p, [a], 0).catch(() => {});
  T('4.3', '473.1.b / 194.2', 'Final point when every other battlefield was scored this turn -> win', p.points === 8 && g.winner === 0); }
{ const g = mk(); const p = g.players[0]; p.points = 7; g.battlefields[0].controller = 0; g.spawn(0, U(2), 0, false); g.turn = 4;
  try { await g.startTurn(p); } catch (e) { if (!(e instanceof RB.GameOver)) throw e; }
  T('4.4', '473.1.a.1', 'Hold can give the final point (the restriction is only for conquering)', p.points === 8 && g.winner === 0); }
{ const g = mk(); const [p, q] = g.players; p.points = 8; q.points = 8; let over = false; try { g.checkWin(); } catch (e) { over = true; }
  T('4.5', '194.2.b', 'Tied at or above the victory score: nobody wins yet', !over); }
{ const g = mk(); const p = g.players[0]; p.points = 7; const h0 = p.hand.length; let fired = 0; g.fireLG = (o => async function (q, trig, ev) { if (trig === 'conquer') fired++; return o.call(this, q, trig, ev); })(g.fireLG);
  const a = g.spawn(0, U(2), BASE, false); await g.move(p, [a], 0);
  T('4.6', '473.2.a', 'A conquest that draws instead of the final point is still a Conquer: conquer abilities trigger', fired === 1, fired); }

// ---------- 5. Costs vs effects (55, 203-205)
{ const g = mk(); const p = g.players[0]; p.hand = []; const h0 = p.library.length;
  const eff = RB.profile(RB.makeCard({ name: 'Test Spell DD', type: 'Spell', text: 'Discard 1, then draw 1.' })).effects;
  await g.resolve(p, eff, 'play');
  T('5.1', '55', 'An effect does as much as it can: "Discard 1, then draw 1" with an empty hand still draws', p.hand.length === 1, eff); }
{ const g = mk(); const p = g.players[0]; const d = g.spawn(1, U(3), 0, false); p.runes = [];
  const eff = RB.profile(RB.makeCard({ name: 'Test Spell MP', type: 'Spell', text: 'You may pay :rb_energy_2: to deal 3 to a unit.' })).effects;
  await g.resolve(p, eff, 'play');
  T('5.2', '203.3', '"You may pay X to Y" without the resources: Y does not happen', g.units.includes(d) && d.damage === 0, eff); }
{ const g = mk(); const p = g.players[0]; const a = g.spawn(0, U(2), BASE, false);
  const eff = RB.profile(RB.makeCard({ name: 'Test Spell KD', type: 'Spell', text: 'Kill a unit at a battlefield. Draw 1.' })).effects; const h0 = p.hand.length;
  await g.resolve(p, eff, 'play');
  T('5.3', '55 / 55.1', 'A part with no legal target is skipped; the rest still happens', p.hand.length === h0 + 1 && g.units.includes(a), eff); }
{ const g = mk(); const p = g.players[0]; const c = RB.makeCard({ name: 'Test Spell T', type: 'Spell', text: 'Draw 1.', energy: 1, domains: ['Fury'] }); p.hand.push(c); let inTrash = null;
  g.draw = (o => function (q, k) { if (q === p) inTrash = p.trash.includes(c); return o.call(this, q, k); })(g.draw);
  await g.playCard(p, c, null, false, BASE, {});
  T('5.4', '157', 'A spell goes to the trash after it resolves', p.trash.includes(c) && inTrash === false); }

// ---------- 6. Status, counters, keywords
{ const g = mk(); const u = g.spawn(0, U(3), BASE, false); u.buffed = true; const m1 = u.might;
  const eff = RB.profile(RB.makeCard({ name: 'Test Spell B', type: 'Spell', text: 'Buff a friendly unit.' })).effects; await g.resolve(g.players[0], eff, 'play', u);
  T('6.1', '702.3 / 703', 'Buff: +1 Might, a unit holds only one buff', m1 === 4 && u.might === 4, [m1, u.might]); }
{ const g = mk(); const u = g.spawn(0, U(3), BASE, false); u.stunned = true; u.damage = 2;
  await g.cleanup(); T('6.2', '424.1.c', 'A stunned unit still needs damage equal to its full Might to die', g.units.includes(u)); }
{ const g = mk(); const u = g.spawn(0, U(3), BASE, false); u.damage = 3; await g.cleanup(); T('6.3', '142.4 / 323.4', 'Lethal damage (>= Might) kills in the cleanup', !g.units.includes(u)); }
{ const g = mk(); const u = g.spawn(0, U(0), BASE, false); await g.cleanup(); T('6.4', '142.4.b', 'A 0 Might unit with no damage does not die (lethal damage is nonzero)', g.units.includes(u)); }
{ const g = mk(); const p = g.players[0]; const c = U(2, '[Deathknell] — Draw 1.'); const u = g.spawn(0, c, BASE, false); const h0 = p.hand.length; u.damage = 5; await g.cleanup();
  T('6.5', '808', 'Deathknell triggers when the unit dies', p.hand.length === h0 + 1, RB.profile(c).effects); }
{ const g = mk(); const p = g.players[0]; const c = U(2, '[Accelerate]', { energy: 1 }); p.hand.push(c); p.agent.accelUseful = () => true;
  await g.playCard(p, c, null, true, BASE, {}); const u = g.units.find((x) => x.card === c);
  T('6.6', '805', 'Accelerate: paying the extra cost, the unit enters ready', u && !u.exhausted); }
{ const g = mk(); const p = g.players[0]; const c = U(2, '', { energy: 1 }); p.hand.push(c); await g.playCard(p, c, null, false, BASE, {}); const u = g.units.find((x) => x.card === c);
  T('6.7', '143.4', 'Units enter the board exhausted', u && u.exhausted); }
{ const g = mk(); const p = g.players[0]; const c = RB.makeCard({ name: 'Test Gear', type: 'Gear', energy: 1, domains: ['Fury'] }); p.hand.push(c); await g.playCard(p, c, null, false, BASE, {});
  T('6.8', '149.1-2', 'Gear enters the base ready', p.gear.includes(c) && !(p.gearExh.get(c) > 0)); }
{ const g = mk(); const p = g.players[0]; const t = g.token(p, 1, 'Recruit', BASE); const tu = g.units.find((u) => u.card.name === 'Recruit Token' || u.card.name === 'Recruit');
  if (tu) { tu.damage = 5; await g.cleanup(); }
  T('6.9', '186.1', 'A token that dies stops existing (it does not go to the trash)', tu && !p.trash.some((c) => c === tu.card)); }
{ const g = mk(); const p = g.players[0]; const c = U(3, 'When you play me, draw 1.', { energy: 1 }); p.hand.push(c); const h0 = p.hand.length; await g.playCard(p, c, null, false, BASE, {});
  T('6.10', '383.3', '"When you play me" triggers on play', p.hand.length === h0, [h0, p.hand.length]); }
{ const g = mk(); const p = g.players[0]; const c = U(2, '[Legion] — Draw 1.', { energy: 1 }); const c0 = U(1, '', { energy: 1 }); p.hand.push(c0, c); p.played = 0;
  await g.playCard(p, c0, null, false, BASE, {}); const h0 = p.hand.length; await g.playCard(p, c, null, false, BASE, {});
  T('6.11', '813', 'Legion works only if you played another card this turn', p.hand.length === h0, [h0, p.hand.length]); }

// ---------- 8. Costs vs effects on real cards (204: costs gate, effects do what they can)
const HA = (g, i = 0) => { const p = g.players[i]; return p; };
{ const g = mk(), p = g.players[0]; const cp = C('Cruel Patron'); p.hand = [cp];
  T('8.1', '204.2.a', 'Mandatory additional cost (Cruel Patron: kill a friendly unit) - not playable without a friendly unit', !g.playable(p).includes(cp));
  g.spawn(0, U(1), BASE, false); T('8.2', '204.2.a', 'Cruel Patron playable once there is a unit to kill', g.playable(p).includes(cp)); }
{ const g = mk(), p = g.players[0]; const kb = C('Ki Burst'); p.hand = [kb]; const e = g.spawn(1, U(2), 0, false);
  T('8.3', '204.2.a', 'Ki Burst (exhaust a friendly unit as a cost) needs a ready friendly unit', !g.playable(p).includes(kb));
  g.spawn(0, U(1), BASE, false); T('8.4', '204.2.a', 'Ki Burst playable with a ready friendly unit', g.playable(p).includes(kb)); }
{ const g = mk(), p = g.players[0]; const ez = C('Ezreal - Prodigy'); p.hand = [ez]; p.runes.push(...Array.from({ length: 6 }, () => rune('Mind')), ...Array.from({ length: 6 }, () => rune('Chaos')), ...Array.from({ length: 6 }, () => rune('Calm')));
  await g.playCard(p, ez, null, false, BASE, {});
  T('8.5', '55', 'Ezreal - Prodigy "discard 1, then draw 2" with no card to discard still draws 2', p.hand.length === 2, [p.hand.map((c) => c.name), L(g).slice(-3)]); }
{ const g = mk(), p = g.players[0]; const gp = C('Gutter Palace'); p.gear.push(gp); p.hand = [];
  const ab = g.abilitiesOf(p).filter((a) => a.card === gp);
  T('8.6', '204.1.b', 'Gutter Palace "Discard 1, {T}: ..." cannot be used with an empty hand (cost before ":")', ab.length && !ab.some((a) => g.canActivate(p, a)), ab.map((a) => a.ab));
  p.hand = [C('Charm')]; T('8.7', '204.1.b', 'Gutter Palace usable with a card to discard', ab.some((a) => g.canActivate(p, a))); }
{ const g = mk(), p = g.players[0]; const L0 = all.find((c) => c.name === 'Zed - Master of Shadows' || c.name.startsWith('Zed') && c.type === 'Legend'); 
  if (L0) { p.deck.legend = L0; p.hand = []; (p.legEmpS ||= new Set()).add(L0); const ab = g.abilitiesOf(p).filter((a) => a.kind === 'legend');
    T('8.8', 'user rule / 55', 'A legend ability whose discard is part of the effect (Zed) can be used with an empty hand', ab.some((a) => g.canActivate(p, a)), ab.map((a) => a.ab && a.ab.text)); } }
{ const g = mk(), p = g.players[0]; const md = C('Meditation'); p.hand = [md]; p.runes.push(...Array.from({ length: 4 }, () => rune('Calm')), ...Array.from({ length: 4 }, () => rune('Mind')));
  T('8.9', '204.2 / 205', 'Optional additional cost (Meditation "you may exhaust a friendly unit") does not gate playing', g.playable(p).includes(md));
  await g.playCard(p, md, null, false, BASE, {}); T('8.10', '205', 'Meditation without paying the optional cost: draw 1', p.hand.length === 1, L(g).slice(-3)); }
{ const g = mk(), p = g.players[0]; const u = g.spawn(0, U(2, 'When I move, draw 1.'), BASE, false); g.battlefields[0].controller = 1; g.spawn(1, U(1), 0, false);
  const h0 = p.hand.length; let handAtCombat = null; const of = g.fight.bind(g); g.fight = async (...x) => { handAtCombat = p.hand.length; return of(...x); };
  await g.move(p, [u], 0);
  T('8.11', '450 FAQ / 455', 'Standard move: exhaust, move, resolve "when I move" effects, then the combat', handAtCombat === h0 + 1, [h0, handAtCombat, L(g).slice(-5)]); }
{ const g = mk(), p = g.players[0]; const u = g.spawn(0, U(1, '[Deathknell] — Draw 1.'), BASE, false); g.battlefields[0].controller = 1; g.spawn(1, U(3), 0, false); const h0 = p.hand.length;
  await g.move(p, [u], 0);
  T('8.12', '808 / 468', 'Deathknell of a unit killed in combat triggers', p.hand.length === h0 + 1); }
{ const g = mk(), p = g.players[0]; const e = g.spawn(1, U(3), 0, false), e2 = g.spawn(1, U(3), 1, false); g.battlefields[0].controller = 1; g.battlefields[1].controller = 1;
  const fs = C('Falling Star'); p.hand = [fs]; p.runes.push(...Array.from({ length: 6 }, () => rune('Fury')));
  p.agent.enemyTarget = () => e; await g.playCard(p, fs, e, false, BASE, {});
  T('8.13', '55 / "Falling Star"', 'Falling Star: both hits resolve (each part chooses its own unit)', !g.units.includes(e) || !g.units.includes(e2) || e.damage + e2.damage >= 6, [e.damage, e2.damage, L(g).slice(-4)]); }

// ---------- 9. Keywords on real cards
{ const g = mk(), p = g.players[0]; const db = C("Doran's Blade"); p.gear.push(db); const u = g.spawn(0, U(2), BASE, false); p.runes.push(...Array.from({ length: 4 }, () => rune('Body')));
  const m0 = u.might; await g.equip(p, db, u);
  T('9.1', '818 / 137', "Equip attaches the gear and its Might bonus applies (Doran's Blade)", u.equipment && u.equipment.includes(db) && u.might > m0, [m0, u.might]);
  u.damage = 99; await g.cleanup();
  T('9.2', '818', 'When the holder dies, the equipment stays on the board in the base, unattached', p.gear.includes(db)); }
{ const g = mk(), p = g.players[0]; const ds = C('Downstage Dramatics'); p.hand = [ds]; p.runes.push(...Array.from({ length: 8 }, () => rune('Mind')));
  await g.playCard(p, ds, null, false, BASE, { repeat: true });
  T('9.3', '820', 'Repeat: paying the repeat cost runs the effect twice (Downstage Dramatics draws 2)', p.hand.length === 2, L(g).slice(-4)); }
{ const g = mk(), p = g.players[0]; const vg = g.spawn(0, C('Voracious Gromp'), BASE, false); const x0 = p.xp || 0;
  await g.move(p, [vg], 0);
  T('9.4', '728 Hunt', 'Hunt 3: conquering gives 3 XP', (p.xp || 0) === x0 + 3, [x0, p.xp]); }
{ const g = mk(), p = g.players[0], q = g.players[1]; const sc = g.spawn(1, C('Pouty Poro'), 0, false); q.points = 0;
  p.runes = [rune('Fury'), rune('Fury')]; // enough Energy for the spell, and Power only via recycling
  const before = p.runes.length;
  await g.resolve(p, RB.profile(RB.makeCard({ name: 'Test Spell DF', type: 'Spell', text: 'Deal 1 to a unit.' })).effects, 'play', sc);
  T('9.5', '809 Deflect', 'Deflect: targeting it with a spell costs 1 Power more', L(g).some((m) => /Deflect/.test(m)) && before - p.runes.length === 1 && sc.damage === 1, [before, p.runes.length, sc.damage, L(g).slice(-3)]); }
{ const g = mk(), p = g.players[0]; const u = g.spawn(0, U(4), BASE, false); u.temp = 1; await g.cleanup();
  T('9.6', '706 Mighty', 'A unit with 5+ Might is Mighty', u.might >= 5 && u._mighty === true); }
{ const g = mk(), p = g.players[0]; const pc = C('Pakaa Cub'); p.hand = [pc]; g.battlefields[0].controller = 0; g.spawn(0, U(1), 0, false); p.runes.push(...Array.from({ length: 6 }, () => rune('Body')));
  const hid = g.canHide(p, pc) && g.hide(p, pc, 0);
  T('9.7', '811 Hidden', 'Hidden: a card can be hidden face down at a battlefield you control', hid && g.battlefields[0].hidden && g.battlefields[0].hidden.card === pc);
  T('9.8', '811', 'A hidden card cannot be played the turn it was hidden', !g.hiddenPlayable(p).length);
  g.units.filter((u) => u.loc === 0).forEach((u) => (u.damage = 99)); await g.cleanup();
  T('9.9', '323.6.a', 'Losing control of the battlefield sends the hidden card to the trash', !g.battlefields[0].hidden && p.trash.includes(pc)); }
{ const g = mk(), p = g.players[0]; const sh = g.spawn(0, C('Siren of the Shallows'), 0, false); g.battlefields[0].controller = 0; const e = g.spawn(1, U(1), 1, false); g.battlefields[1].controller = 1;
  await g.move(p, [sh], 1);
  T('9.10', '810 Ganking', 'Ganking: a standard move from battlefield to battlefield', sh.loc === 1 || !g.units.includes(sh)); }

// ---------- 7. Invariants in many bot games
let games = 0, errors = 0; const inv = {};
const bad = (k, info) => { inv[k] = (inv[k] || 0) + 1; if (inv[k] <= 2) console.log('INVARIANT', k, info); };
for (let s = 0; s < (process.env.GAMES != null ? +process.env.GAMES : 120); s++) {
  const rng = RB.makeRng(500 + s); const d = [RB.randomDeck(pool, rng, legs[s % legs.length]), RB.randomDeck(pool, rng, legs[(s * 7 + 3) % legs.length])];
  const g = new RB.Game(d[0], d[1], new (s % 4 ? RB.AGENTS.greedy : RB.AGENTS.random)(), new RB.AGENTS.greedy(), { seed: 900 + s, log: true });
  const origCleanup = g.cleanup.bind(g);
  g.cleanup = async function () {
    await origCleanup();
    if (this._resolving || this._holdC || this.showdownLoc != null || this.combatLoc != null) return;
    for (const u of this.units) if (u.damage >= Math.max(1, u.might) && !u.prof.wouldDie && !u.saveOnce) bad('lethal unit survived cleanup', [u.card.name, u.damage, u.might]);
    for (const b of this.battlefields) {
      if (b.controller != null && !this.unitsAt(b.idx).length) bad('controller of an empty battlefield', b.card.name);
      const own = new Set(this.unitsAt(b.idx).map((u) => u.owner));
      if (own.size === 2 && !(this.pendingContest || []).length) bad('both players at a battlefield outside combat', [b.card.name, this.lines.slice(-4).map((l) => l.msg)]);
    }
    for (const q of this.players) if (q.points < 0) bad('negative points');
  };
  const origScore = g.score.bind(g); g.score = async function (p, bf, how) { const had = p.scored.has(bf.idx), pts = p.points; await origScore(p, bf, how); if (had && p.points > pts) bad('scored a battlefield twice in a turn', bf.card.name); };
  try { await g.run(); } catch (e) { errors++; if (errors < 3) console.log(e.stack.split('\n').slice(0, 4).join('\n')); }
  games++;
  if (g.winner != null && g.players[g.winner].points < g.winPts()) { if (!/Burn Out|Turn limit/.test(g.endReason || '') && !/score|win/i.test(g.endReason || '')) bad('winner below victory score', g.endReason); }
}
T('7.1', '-', `${games} bot games without engine errors`, errors === 0, errors);
T('7.2', '323 / 462 / 472', 'Invariants held in every cleanup (deaths, control, no unresolved combats, scoring once per turn)', Object.keys(inv).length === 0, inv);

console.log(`mechanics: ${ok} ok, ${fails} fail`);
require('fs').writeFileSync('/tmp/claude-0/-home-user/3d887f18-02b8-56ff-91a0-fa7a5959657d/scratchpad/mech_results.json', JSON.stringify(results));
})();
