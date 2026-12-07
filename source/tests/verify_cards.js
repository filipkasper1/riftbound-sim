// Card-by-card check in game conditions: every unit / spell / gear is played (and each of its triggers is made to
// happen) in a prepared board state, and the change of the game state is compared with what its text says.
// Usage: node tests/verify_cards.js [name filter] [--all]   (prints FAIL lines; --all also prints passes)
const RB = require("../web/engine.js");
const pool = RB.loadPool(require("../data/real_pool.json"), {});
const legs = RB.legendsWithChampions(pool);
const seen = new Set(), cards = RB.uniqueCards(pool).filter((c) => ["Unit", "Spell", "Gear"].includes(c.type) && !seen.has(c.name) && seen.add(c.name));
const filt = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "";
const showAll = process.argv.includes("--all");
const plain = (c) => c.type === "Unit" && !RB.profile(c).effects.length && !RB.profile(c).abilities.length && !RB.profile(c).tank && !RB.profile(c).assault && !RB.profile(c).shield && !RB.profile(c).deflect && !RB.profile(c).backline && !(c.tags || []).length;
const van = (m) => cards.find((c) => plain(c) && c.might === m) || cards.find((c) => c.type === "Unit" && c.might === m && !RB.profile(c).effects.length);
const fillSpell = cards.find((c) => c.type === "Spell" && /^Draw 1\.?$/.test(c.text.trim())) || cards.find((c) => c.type === "Spell" && RB.profile(c).effects.length === 1 && RB.profile(c).effects[0].kind === "draw");
const BASE = -1;
const RUNES = RB.uniqueCards(pool).filter((c) => c.type === "Rune");

function setup(seed) {
  const rng = RB.makeRng(seed);
  const d = [RB.randomDeck(pool, rng, legs[seed % legs.length]), RB.randomDeck(pool, rng, legs[(seed + 5) % legs.length])];
  const g = new RB.Game(d[0], d[1], new RB.AGENTS.greedy(), new RB.AGENTS.greedy(), { seed, log: true });
  g.setupDraw(); g.active = 0; g.turn = 4;
  const [p, o] = g.players;
  for (const q of g.players) { for (let i = 0; i < 12; i++) q.runes.push({ card: RUNES[i % RUNES.length], exhausted: false }); q.xp = 6; } // two runes of every domain
  g.yes = async () => true; // "you may ..." : always say yes so the effect happens
  const S = { me: {}, en: {} };
  S.me.base = g.spawn(0, van(3), BASE, false); S.me.base2 = g.spawn(0, van(2), BASE, true);
  S.me.bf = g.spawn(0, van(2), 0, false);
  S.en.bf = g.spawn(1, van(3), 1, false); S.en.bf2 = g.spawn(1, van(2), 1, false); S.en.base = g.spawn(1, van(4), BASE, false);
  g.battlefields[0].controller = 0; g.battlefields[1].controller = 1;
  // gear on both sides, cards in both trashes, a card already played this turn (Legion)
  const gearF = cards.filter((c) => c.type === "Gear" && !RB.profile(c).equip && !RB.profile(c).effects.length && !RB.profile(c).abilities.length).slice(0, 2);
  p.gear.push(gearF[0], gearF[1]); o.gear.push(gearF[1]);
  for (const q of g.players) q.trash.push(van(2), van(3), fillSpell);
  p.played = 1;
  return { g, p, o, S };
}
function snap(g) {
  const [p, o] = g.players, U = (i) => g.unitsOf(i);
  const gearN = (q) => q.gear.length + g.unitsOf(q.idx).reduce((s, u) => s + (u.equipment || []).length, 0) + g.battlefields.reduce((s, b) => s + (b.gear || []).filter((x) => x.owner === q.idx).length, 0);
  return { lib: p.library.length, hand: p.hand.length, trash: p.trash.length, xp: p.xp, pts: p.points, runes: p.runes.length, rdyRunes: p.runes.filter((r) => !r.exhausted).length,
    pool: (p.pool || []).length, banished: (p.banished || []).length,
    my: U(0).map((u) => ({ uid: u.uid, m: u.might, b: !!u.buffed, x: !!u.exhausted, loc: u.loc, st: !!u.stunned, d: u.damage, tok: !!u.card.isToken, kw: JSON.stringify(u.tk || {}) })),
    en: U(1).map((u) => ({ uid: u.uid, m: u.might, b: !!u.buffed, x: !!u.exhausted, loc: u.loc, st: !!u.stunned, d: u.damage, tok: !!u.card.isToken })),
    gear: gearN(p), enGear: gearN(o), olib: o.library.length, ohand: o.hand.length, otrash: o.trash.length, opts: o.points, deaths: (g.lines || []).filter((l) => / dies/.test(l.msg)).length, gearKills: (g.lines || []).filter((l) => /destroys gear|gear .*destroyed|is destroyed/.test(l.msg)).length,
    log: g.lines.length };
}
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
const num = (s) => (/^\d+$/.test(s) ? +s : NUM[s] || 1);
// What a clause of card text should change, checked against two snapshots.
function checks(clause, inCombat = false) {
  const c = clause.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/\[|\]/g, " ");
  const out = [];
  if (/\b(if|while|unless|instead|for each|equal to|as long as|the next|next time|this turn, when|whenever|each time|at the end|until|can't|cannot|only|otherwise|choose one|or more|it costs|costs? \d|reduce|less|more)\b/.test(c)) return out;
  const own = !/\b(opponent|its controller|their controller|they|each player|enemy draws)\b/.test(c);
  let m;
  if (own && (m = c.match(/\bdraw (\d+|a|one|two|three)\b/))) { const k = num(m[1]); out.push(["draw " + k, (a, b) => a.lib - b.lib >= Math.min(k, a.lib) || b.hand > a.hand]); }
  if ((m = c.match(/\bdeal (\d+)/))) out.push(["deal " + m[1], (a, b) => b.deaths > a.deaths || b.en.some((u) => { const z = a.en.find((x) => x.uid === u.uid); return z && u.d > z.d; }) || b.my.some((u) => { const z = a.my.find((x) => x.uid === u.uid); return z && u.d > z.d; }) || b.en.length < a.en.length]);
  if (/\bkill (a|an|target|another|all|each|up to|any)\b/.test(c) && !/kill (me|this|it)\b/.test(c)) out.push(["kill", (a, b) => b.deaths > a.deaths || b.en.length + b.my.length < a.en.length + a.my.length || b.enGear < a.enGear || b.gear < a.gear || b.gearKills > a.gearKills]);
  if (own && (m = c.match(/\bplay (a|an|one|two|three|four|\d+) (?:ready )?(\d+) might/))) { const k = num(m[1]); out.push(["+" + k + " tokens", (a, b) => b.my.filter((u) => u.tok).length - a.my.filter((u) => u.tok).length >= k]); }
  if (own && /\bgold (gear )?token/.test(c) && /\bplay\b/.test(c)) out.push(["gold", (a, b) => b.gear > a.gear]);
  if (/\bbuff\b/.test(c) && !/\bbuffed\b/.test(c)) out.push(["buff", (a, b) => b.my.filter((u) => u.b).length > a.my.filter((u) => u.b).length || b.my.some((u) => { const z = a.my.find((x) => x.uid === u.uid); return z && u.m > z.m; })]);
  if ((m = c.match(/\bgive (?:me|it|a|an|target|another|your|friendly|other|each|all|up to)[^.]*?\+(\d+) might/)) && !/enemy/.test(c.slice(0, c.indexOf("+")))) out.push(["+" + m[1] + " Might", (a, b) => b.my.some((u) => { const z = a.my.find((x) => x.uid === u.uid); return z ? u.m > z.m : true; })]);
  if ((m = c.match(/\bgive [^.]*?-(\d+) might/))) out.push(["-" + m[1] + " Might", (a, b) => b.en.some((u) => { const z = a.en.find((x) => x.uid === u.uid); return z && u.m < z.m; }) || b.my.some((u) => { const z = a.my.find((x) => x.uid === u.uid); return z && u.m < z.m; }) || b.en.length < a.en.length]);
  if (/\bstun\b/.test(c) && !/stunned/.test(c) && !inCombat) out.push(["stun", (a, b) => b.en.filter((u) => u.st).length + b.my.filter((u) => u.st).length > a.en.filter((u) => u.st).length + a.my.filter((u) => u.st).length]);
  if ((m = c.match(/\bgain (\d+) xp/))) { const k = +m[1]; out.push(["xp +" + k, (a, b) => b.xp - a.xp >= k]); }
  if (own && /\bchannel (\d+|a|one|two)/.test(c)) out.push(["channel", (a, b) => b.runes > a.runes]);
  if (own && /\bready (me|it|a|an|another|up to|your|target|\d|two)\b/.test(c)) out.push(["ready", (a, b) => b.rdyRunes > a.rdyRunes || b.my.filter((u) => !u.x).length > a.my.filter((u) => !u.x).length]);
  if (/\breturn (a|an|another|target|up to|me|it|that|each|all)\b[^.]*\bto (its|their) owners?'? hands?/.test(c)) out.push(["to hand", (a, b) => b.en.length + b.my.length < a.en.length + a.my.length || b.ohand > a.ohand || b.hand > a.hand]);
  if (/\brecall\b/.test(c)) out.push(["recall", (a, b) => b.en.some((u) => { const z = a.en.find((x) => x.uid === u.uid); return z && z.loc !== BASE && u.loc === BASE; }) || b.my.some((u) => { const z = a.my.find((x) => x.uid === u.uid); return z && z.loc !== BASE && u.loc === BASE; })]);
  if (/\b(score|gain) (1|a|one) point\b/.test(c) && own) out.push(["point", (a, b) => b.pts > a.pts]);
  if (own && (m = c.match(/^discard (\d+|a|one|two)\b|, discard (\d+|a|one|two)\b|\bthen discard (\d+)/))) out.push(["discard", (a, b) => b.trash > a.trash]);
  return out;
}
// Trigger phrase at the start of a text segment -> how to make it happen.
const TRIG = [
  [/^(when you play me|as you play me|when i'm played)/, "play"], [/^deathknell/, "death"], [/^when i (die|am killed)/, "death"],
  [/^when i move to a battlefield/, "move"], [/^(when i move|the first time i move)/, "move"],
  [/^when i attack or defend/, "attack"], [/^when i attack/, "attack"], [/^when i defend/, "defend"],
  [/^when i conquer or hold/, "conquer"], [/^(when i conquer|the first time i conquer)/, "conquer"], [/^when i hold/, "hold"],
  [/^when you conquer/, "conquer"], [/^when you hold/, "hold"],
  [/^at the start of your beginning phase/, "beginning"], [/^at the end of your turn/, "endturn"],
  [/^when you play a spell/, "castspell"], [/^when you play (a|another) unit/, "castunit"],
];
const SEG = { cur: "" };
const NOEFF = process.argv.includes("--noeffect");
// Did anything change apart from the card itself being played (hand -1, runes spent, the unit / gear entering, the spell in the trash)?
function changed(a, b, card) {
  const strip = (x) => ({ ...x, hand: 0, rdyRunes: 0, pool: 0, log: 0, trash: card.type === "Spell" ? 0 : x.trash, gear: card.type === "Gear" ? 0 : x.gear,
    my: JSON.stringify(x.my.filter((u) => !(u.uid > 6 && !u.tok && b.my.find((v) => v.uid === u.uid) && !a.my.find((v) => v.uid === u.uid))).map((u) => ({ ...u })).filter((u) => !newUnit(a, u))) });
  const newUnit = (a0, u) => !a0.my.some((v) => v.uid === u.uid) && !u.tok;
  return JSON.stringify(strip(a)) !== JSON.stringify(strip(b));
}
async function phase(card, kind) {
  const { g, p, o, S } = setup(card.name.length * 7 + kind.length);
  const c = { ...card }; let unit = null;
  const enemyT = S.en.bf, friendT = /\bready\b/i.test(card.text) ? S.me.base2 : S.me.base;
  const harm = /\b(enemy|deal|kill|stun|-\d+ might|return|recall)\b/i.test(card.text) && !/friendly unit/i.test(card.text);
  const toBf = /play me to a battlefield|play me to an? |here\b/i.test(card.text) && card.type === "Unit";
  let a, b;
  try {
    if (kind === "play") {
      p.hand.push(c);
      a = snap(g); await g.playCard(p, c, card.type === "Unit" ? null : harm ? enemyT : friendT, false, toBf ? 0 : BASE); await g.cleanup(); b = snap(g);
      return [a, b, g];
    }
    if (card.type === "Unit") unit = g.spawn(0, c, ["attack", "conquer", "hold", "defend"].includes(kind) ? BASE : BASE, false);
    else if (card.type === "Gear") p.gear.push(c);
    if (kind === "move") { a = snap(g); await g.move(p, [unit], 0); await g.cleanup(); b = snap(g); }
    else if (kind === "attack") { unit.loc = 1; a = snap(g); await g.combat(0, 1); await g.cleanup(); b = snap(g); }
    else if (kind === "defend") { unit.loc = 0; a = snap(g); g.active = 1; await g.combat(1, 0); await g.cleanup(); b = snap(g); }
    else if (kind === "conquer") { if (unit) unit.loc = 2 < g.battlefields.length ? 2 : 0; const bi = unit ? unit.loc : 0; g.battlefields[bi].controller = null; for (const u of g.unitsAt(bi).filter((u) => u.owner === 1)) g.units.splice(g.units.indexOf(u), 1); a = snap(g); await g.claim(p, g.battlefields[bi]); await g.cleanup(); b = snap(g); }
    else if (kind === "hold") { if (unit) unit.loc = 0; a = snap(g); await g.score(p, g.battlefields[0], "hold"); await g.cleanup(); b = snap(g); }
    else if (kind === "death") { a = snap(g); g.killU(unit); await g.cleanup(); b = snap(g); }
    else if (kind === "beginning") { a = snap(g); await g.fire(p, "beginning"); await g.cleanup(); b = snap(g); }
    else if (kind === "endturn") { a = snap(g); await g.fire(p, "endturn"); await g.cleanup(); b = snap(g); }
    else if (kind === "castspell" || kind === "castunit") { const f = kind === "castspell" ? fillSpell : van(2); p.hand.push(f); a = snap(g); await g.playCard(p, f, null); await g.cleanup(); b = snap(g); }
    else if (kind.startsWith("ab")) { const i = +kind.slice(2); if (unit) unit.loc = 0; const key = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24);
      const ab = g.abilitiesOf(p).filter((x) => x.card === c || (unit && x.unit === unit)).find((x) => key(x.ab.text || "") === key(SEG.cur)) || null; if (!ab) return [null, null, g, "no ability"]; a = snap(g); await g.activate(p, ab.key, ab.ab.effects && ab.ab.effects.some((e) => RB.HARMFUL.includes(e.kind)) ? enemyT : null, "main"); await g.cleanup(); b = snap(g); }
    return [a, b, g];
  } catch (e) { if (e instanceof RB.GameOver) return [a, a, g, "gameover"]; return [a, b, g, "ERR " + e.message]; }
}
if (require.main !== module) module.exports = { setup, snap, phase, cards };
else (async () => {
  let nChk = 0, nFail = 0, nErr = 0, nCards = 0; const fails = [];
  for (const card of cards.filter((c) => c.name.includes(filt))) {
    nCards++;
    const segs = card.text.replace(/\[(Add|Hidden|Action|Reaction|Accelerate|Ambush|Tank|Ganking|Deflect|Backline|Temporary|Assault|Shield)[^\]]*\]/g, (x) => x).split(/\s*\/\s*|(?<=\.)\s+(?=[A-Z\[])/).map((s) => s.trim()).filter(Boolean);
    let abI = 0;
    for (const s0 of segs) {
      const s = s0.replace(/^\[[^\]]*\](?:\s*\d*)?\s*(—|-)?\s*/, (x) => (/deathknell/i.test(x) ? "Deathknell — " : "")).trim(); const low = s.toLowerCase();
      let kind = null, rest = low;
      if (/^(\{t\}|:rb_|exhaust me|kill this|spend|\[?\{t\}|[^:]{0,40}\{t\}[^:]{0,20}:)/i.test(s0) && /:/.test(s0)) { kind = "ab" + abI++; rest = low.slice(low.indexOf(":") + 1); }
      else for (const [rx, k] of TRIG) if (rx.test(low)) { kind = k; rest = low.replace(rx, "").replace(/^[^,]*?,\s*/, (x) => (/^(,| to a battlefield,| or hold,| each turn,)/.test(x) ? "" : x)); break; }
      if (!kind && card.type === "Spell") kind = "play";
      if (!kind) continue;
      if (/^(then|when they do|when it|as an additional cost|as you play|this turn, |when a friendly unit is played)/.test(low)) continue;
      const cks = checks(rest, ["attack", "defend"].includes(kind));
      if (NOEFF && kind !== "attack" && kind !== "defend") cks.push(["any effect", (a, b, g) => changed(a, b, card)]); if (!cks.length) continue;
      SEG.cur = s0; const [a, b, g, err] = await phase(card, kind);
      if (err && err.startsWith("ERR")) { nErr++; fails.push(`ERR  ${card.name} [${kind}] ${err}`); continue; }
      if (!a || !b) continue;
      for (const [name, fn] of cks) { nChk++; const ok = fn(a, b); if (!ok) { nFail++; fails.push(`FAIL ${card.name} [${kind}] expected ${name} | ${s0.slice(0, 110)} | log: ${g.lines.slice(a.log).map((l) => l.msg).slice(-4).join(" ; ").slice(0, 300)}`); } else if (showAll) console.log(`ok   ${card.name} [${kind}] ${name}`); }
    }
  }
  fails.forEach((f) => console.log(f));
  console.log(`cards ${nCards}, checks ${nChk}, failed ${nFail}, errors ${nErr}`);
})();
