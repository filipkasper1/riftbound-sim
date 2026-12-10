// Triggered abilities go on the chain (rule 383.3): the opponent may respond with Reactions before they resolve.
// [Add] abilities (Seals) never use the chain (user rule 2026-12-09).
(async () => {
const RB = require('/mnt/project-files/riftbound-sim/web/engine.js');
const pool = RB.loadPool(require('/mnt/project-files/riftbound-sim/data/real_pool.json'), {});
const all = RB.uniqueCards(pool), legs = RB.legendsWithChampions(pool);
const C = (n) => all.find((x) => x.name === n); const BASE = RB.BASE;
let ok = 0, fails = 0; const T = (n, c, i = '') => { if (c) ok++; else { fails++; console.log('FAIL', n, JSON.stringify(i)); } };
let uid = 0; const U = (m, text = '', x = {}) => RB.makeCard({ name: `Trig Unit ${++uid}`, type: 'Unit', might: m, text, domains: ['Fury'], ...x });
const rune = (d) => ({ card: { name: d + ' Rune', type: 'Rune', domains: [d] }, exhausted: false });
const seen = []; let answer = null;
const ui = { pickLoc: async (g, p, c, l) => l[0], yesNo: async () => true, mayPay: async () => false, moveDest: async () => null, pickCards: async (g, p, c, o) => c.slice(0, o.min || 0), pickUnit: async (g, p, c) => c[0], pickOpt: async () => 0,
  showdown: async () => null, respond: async (g, p, item) => { seen.push(['respond', item.kind, item.card && item.card.name, item.target && item.target.card.name]); return answer ? answer(g, p, item) : null; }, announce: async (g, p, item) => { seen.push(['announce', item.kind, item.card && item.card.name]); }, assignDamage: async () => null, tell() {} };
const mk = (humanSide = 1) => { const rng = RB.makeRng(5); const d = [RB.randomDeck(pool, rng, legs[1]), RB.randomDeck(pool, rng, legs[2])];
  const ag = [new RB.AGENTS.greedy(), new RB.AGENTS.greedy()]; ag[humanSide] = new RB.HumanAgent(ui);
  const g = new RB.Game(d[0], d[1], ag[0], ag[1], { seed: 2, log: true, first: 0 }); g.setupDraw(); g.active = 0; g.turn = 3;
  for (const q of g.players) { q.hand = []; q.runes = []; } g.units.length = 0; g.battlefields.forEach((b) => (b.controller = null)); return g; };
// 1. Bot's "When you play me" trigger with a target: the person gets a window and sees the target
{ seen.length = 0; const g = mk(1), bot = g.players[0], me = g.players[1];
  const mine = g.spawn(1, U(3), 0, false); g.battlefields[0].controller = 1;
  me.hand = [C('Not So Fast')]; me.runes.push(...Array.from({ length: 4 }, () => rune('Calm')), ...Array.from({ length: 4 }, () => rune('Order')), ...Array.from({ length: 4 }, () => rune('Mind')));
  const c = U(2, 'When you play me, deal 2 to an enemy unit at a battlefield.', { energy: 1 }); bot.hand = [c]; bot.runes.push(rune('Fury'), rune('Fury'));
  await g.playCard(bot, c, null, false, BASE, {});
  const r = seen.find((x) => x[1] === 'trigger');
  T('bot trigger opens a respond window for the person', r, seen);
  T('the target is named before the person answers', r && r[3] === mine.card.name, r);
  T('trigger resolved after the window (2 damage)', mine.damage === 2 || !g.units.includes(mine), mine.damage); }
// 2. The person counters the bot's trigger with Not So Fast (counter an enemy spell or ability that chooses a friendly unit)
{ seen.length = 0; const g = mk(1), bot = g.players[0], me = g.players[1];
  const mine = g.spawn(1, U(3), 0, false); g.battlefields[0].controller = 1;
  const nsf = C('Not So Fast'); me.hand = [nsf]; me.runes.push(...Array.from({ length: 6 }, () => rune('Calm')), ...Array.from({ length: 6 }, () => rune('Order')), ...Array.from({ length: 6 }, () => rune('Mind')), ...Array.from({ length: 6 }, () => rune('Body')));
  answer = (gg, p, item) => (item.kind === 'trigger' && gg.playable(p, 'reaction').includes(nsf) ? [nsf, item, {}] : null);
  const c = U(2, 'When you play me, deal 2 to an enemy unit at a battlefield.', { energy: 1 }); bot.hand = [c]; bot.runes.push(rune('Fury'), rune('Fury'));
  await g.playCard(bot, c, null, false, BASE, {}); answer = null;
  T('a countered trigger does nothing', mine.damage === 0 && g.units.includes(mine), [mine.damage, g.lines.slice(-5).map((l) => l.msg)]); }
// 3. Deathknell of a bot unit killed by the person's spell: window for the person (announce or respond)
{ seen.length = 0; const g = mk(1), bot = g.players[0], me = g.players[1]; const mine = g.spawn(1, U(4), 0, false);
  const v = g.spawn(0, U(1, '[Deathknell] — Deal 1 to an enemy unit.'), 0, false); v.damage = 9; g.active = 1; await g.cleanup();
  T('deathknell is put on the chain (the person sees it)', seen.some((x) => x[1] === 'trigger'), seen); }
// 4. Seals ([Add]) never use the chain
{ seen.length = 0; const g = mk(1), bot = g.players[0], me = g.players[1]; const seal = C('Seal of Rage'); bot.gear.push(seal);
  me.hand = [C('Not So Fast')]; me.runes.push(...Array.from({ length: 6 }, () => rune('Calm')), ...Array.from({ length: 6 }, () => rune('Order')));
  const a = g.abilitiesOf(bot).find((x) => x.card === seal); await g.activate(bot, a.key, null, 'reaction');
  T('Seal of Rage: no window, no chain item', !seen.length && bot.pool.length >= 1, [seen, bot.pool]); }
// 5. The person's trigger: the bot gets the window (respondWindow asked with the bot as responder)
{ const g = mk(1), me = g.players[1]; g.active = 1; let asked = null; const o = g.respondWindow.bind(g); g.respondWindow = async (p, item) => { asked = [p.idx, item.kind]; return o(p, item); };
  const c = U(2, 'When you play me, draw 1.', { energy: 1 }); me.hand = [c]; me.runes.push(rune('Fury'), rune('Fury'));
  await g.playCard(me, c, null, false, BASE, {});
  T("the person's trigger goes on the chain too (the bot may answer)", asked && asked[0] === 1 && asked[1] === 'trigger', asked); }
// 6. Spells are not doubled: a spell's own effect opens exactly one window (kind spell)
{ const g = mk(1), bot = g.players[0]; const kinds = []; const o = g.respondWindow.bind(g); g.respondWindow = async (p, item) => { kinds.push(item.kind); return o(p, item); };
  const sp = RB.makeCard({ name: 'Trig Spell', type: 'Spell', text: 'Draw 1.', energy: 1, domains: ['Fury'] }); bot.hand = [sp]; bot.runes.push(rune('Fury'));
  await g.playCard(bot, sp, null, false, BASE, {});
  T('a spell opens one spell window, no extra trigger window', kinds.join() === 'spell', kinds); }
console.log('trigger_chain', ok, 'ok', fails, 'fail');
})();
