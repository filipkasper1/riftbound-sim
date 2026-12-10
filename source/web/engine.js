// Riftbound duel simulator - browser port of riftbound_sim (Python v1).
// Rules follow the official Riftbound Core Rules; comments cite rule numbers. Simplifications are tagged SIMPLIFIED.
"use strict";

const RB = (() => {
  const VICTORY_SCORE = 8, STARTING_HAND = 4, MULLIGAN_MAX = 2, CHANNEL_PER_TURN = 2, MAX_TURNS = 80, BASE = -1;
  const MAIN_MIN = 40, RUNE_COUNT = 12, BF_COUNT = 3, COPY_LIMIT = 3, SIG_LIMIT = 3;
  const TYPES = ["Unit", "Spell", "Gear", "Legend", "Battlefield", "Rune"];

  // ---------------------------------------------------------------- rng
  function makeRng(seed) {
    let a = seed >>> 0;
    const next = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
      random: next,
      int: (n) => Math.floor(next() * n),
      choice: (arr) => arr[Math.floor(next() * arr.length)],
      shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; },
    };
  }

  // ---------------------------------------------------------------- cards
  // Official token art (front faces; ".2" = the back face of a double-sided token card), from the dotgg card database.
  // Printed text of token units that have abilities (official token cards). Shadow Clone's is scripted in scripts.js.
  const TOKEN_TEXT = { "Shadow Clone": "When I attack, you may banish a unit from your trash. If you do, give me [Assault 4] this turn." };
  const TOKEN_IMG = { Recruit: "OGN-271", Bird: "UNL-T02", Mech: "RAD-T06", Sprite: "OGN-274", "Sand Soldier": "SFD-T02", "Shadow Clone": "VEN-T05",
    Tentacle: "VEN-T05.2", Reflection: "UNL-T04.2", Gold: "SFD-T03", Bomb: "RAD-T02", Brush: "UNL-T03", "Baron Pit": "UNL-T01g" };
  function makeCard(o) {
    if (!o.img && TOKEN_IMG[o.name] && (o.supertype === "Token" || o.isToken)) o = { ...o, img: TOKEN_IMG[o.name] };
    const c = {
      id: o.id || o.name, name: o.name, type: o.type, domains: o.domains || [],
      energy: o.energy || 0, power: o.power || 0, might: o.might || 0,
      supertype: o.supertype || null, signature: !!o.signature, tags: o.tags || [], text: o.text || "", banned: !!o.banned, img: o.img || null,
    };
    c.isChampion = (c.supertype || "").toLowerCase() === "champion";
    c.isToken = (c.supertype || "").toLowerCase() === "token";
    c.champTag = c.name.split(/\s*[-,]\s*/)[0].trim();
    c.baseName = c.name.replace(/\s*\((Alternate Art|Overnumbered|Signature|Showcase)\)\s*$/, "").trim();
    return c;
  }

  function fromRiftcodex(d) {
    const a = d.attributes || {}, cl = d.classification || {}, t = d.text || {}, m = d.metadata || {};
    let type = (cl.type || "").trim();
    for (const ty of TYPES) if (type.toLowerCase().includes(ty.toLowerCase())) { type = ty; break; }
    return makeCard({
      id: d.riftbound_id || d.id || d.name, name: d.name, type,
      domains: (cl.domain || []).filter(Boolean), energy: a.energy || 0, power: a.power || 0, might: a.might || 0,
      supertype: cl.supertype, signature: !!m.signature || (cl.supertype || "").toLowerCase() === "signature",
      tags: d.tags || [], text: t.plain || (t.rich || "").replace(/<[^>]+>/g, " "),
    });
  }

  function loadPool(raw, into = {}) {
    const items = Array.isArray(raw) ? raw : (raw.items || raw.cards || []);
    for (const d of items) {
      const c = d.classification ? fromRiftcodex(d) : makeCard(d);
      if (!c.name || !c.type) continue;
      if (!(c.baseName in into)) into[c.baseName] = c;
      if (!(c.id in into)) into[c.id] = c;
    }
    RB_LEGENDS.list = [...new Set(Object.values(into))].filter((c) => c.type === "Legend" && !c.banned);
    return into;
  }

  const uniqueCards = (pool) => [...new Set(Object.values(pool))];

  // ---------------------------------------------------------------- effects
  const NUM = "(\\d+|a|an|one|two|three|four)";
  const WORDNUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };
  const n = (s, d = 1) => (!s ? d : /^\d+$/.test(s) ? +s : (WORDNUM[s] || d));
  const NUMW = "(a|an|one|two|three|four|five|\\d+)";
  // "give <who> [Assault 2] and +1 Might this turn": temporary keywords / Might until end of turn.
  function readGrant(mid) {
    const g = { might: 0, kws: {} };
    let x = mid.replace(/\+(\d+) might/, (_, v) => { g.might = +v; return " "; });
    x = x.replace(/#kw([a-z]+)(\d*)/g, (_, k, v) => { g.kws[k] = v ? +v : (["assault", "shield"].includes(k) ? 1 : true); return " "; });
    return x.replace(/\b(and|each)\b|,/g, " ").trim() ? null : g;
  }
  const GRANT_WHO = { me: "self", "a unit": "friendly", "a friendly unit": "friendly", "another friendly unit": "other", "target unit": "friendly",
    "your units": "all", "your other units": "allother", "friendly units": "all", "other friendly units": "allother",
    "two friendly units": "two", "up to two units": "two", "it": "friendly" };
  // "Counter a spell <limit>": what a counterspell may counter (rule 330s chain). null = a limit we can't read.
  function readCounter(x) {
    x = x.trim(); let m;
    if (!x) return {};
    if ((m = x.match(/^that costs no more than (\d+) energy(?: and no more than ((?:\{\w+\})+))?$/))) return { maxE: +m[1], ...(m[2] ? { maxP: m[2].match(/\{\w+\}/g).length } : {}) };
    if ((m = x.match(/^with power cost ((?:\{\w+\})+) or more$/))) return { minP: m[1].match(/\{\w+\}/g).length };
    if ((m = x.match(/^unless its controller pays (\d+) energy$/))) return { tax: +m[1] };
    if (/^that chooses a friendly unit(?: or gear)?$/.test(x)) return { chooseFriend: true };
    if (/^if an opponent has played another spell this turn$/.test(x)) return { oppSpells: true };
    return null;
  }
  // "[Show Off] a gear / a Mech / a card with [Hidden] / a card with Energy cost 7 or more" (rule 832).
  function readShow(x) {
    x = x.toLowerCase().replace(/[\[\]]/g, "").replace(/:rb_energy_(\d+):/g, "$1 energy").replace(/[.\s]+$/, "").trim(); let m;
    if (x === "a card") return {};
    if ((m = x.match(/^an? (unit|gear|spell)$/))) return { type: m[1][0].toUpperCase() + m[1].slice(1) };
    if (x === "a card with hidden") return { kw: "hidden" };
    if ((m = x.match(/^a card with energy cost (\d+) energy or more$/))) return { minE: +m[1] };
    if ((m = x.match(/^an? (\w+)$/))) return { tag: m[1] };
    return null;
  }
  const PATTERNS = [
    // [Add] (rule 160s): Energy / Power into your rune pool. {Rainbow} = Power of any domain.
    [/^add ((?:\d+ energy|\{\w+\}|\s)+)$/, (m) => ["add", costOf(m[1]).energy, { power: (m[1].match(/\{\w+\}/g) || []).map((x) => x === "{rainbow}" ? null : x[1].toUpperCase() + x.slice(2, -1)) }]],
    // [Burn N]: the top N cards of a Main Deck go to the trash (burning out if it runs empty, rule 431).
    [new RegExp(`^(?:give )?(?:a|an|target) (?:enemy )?unit(?: at a battlefield)? -(\\d+) might this turn, to a minimum of (\\d+) might$`), (m) => ["debuff", +m[1], { min: +m[2] }]],
    // Gold: a gear token "Kill this, {T}: [Reaction] — [Add] {Rainbow}".
    [new RegExp(`^(its controller plays|play) ${NUMW} (ready )?gold gear tokens?( exhausted)?$`), (m) => ["gold", n(m[2]), { ready: !m[4], who: m[1] === "play" ? "self" : "opp" }]],
    [new RegExp(`^ready (?:up to )?${NUMW} (?:friendly |of your )?runes$`), (m) => ["ready_runes", n(m[1])]],
    [new RegExp(`^its controller draws ${NUM}$`), (m) => ["opp_draw", n(m[1])]],
    [/^burn (\d+)$/, (m) => ["burn", +m[1], { who: "self" }]],
    [/^(an opponent|a player) burns (\d+)$/, (m) => ["burn", +m[2], { who: m[1] === "a player" ? "choose" : "opp" }]],
    [/^counter (?:a|an) (enemy )?spell( or ability)?(.*)$/, (m) => { const f = readCounter(m[3]); return f ? ["counter", 0, { ability: !!m[2], ...f }] : ["?", 0]; }],
    [/^return it to its owner's hand instead of putting it in their trash$/, () => ["counter_hand", 0]],
    [/^its controller can't play spells this turn$/, () => ["silence", 0]],
    [/^give (me|a unit|a friendly unit|another friendly unit|target unit|your units|your other units|friendly units|other friendly units|two friendly units|up to two units|it|your (\w+?)s) (?!-)(.+?)(?: this turn)?$/,
      (m) => { const gr = readGrant(m[3]); return gr ? ["grant", gr.might, { who: m[2] ? "tag" : GRANT_WHO[m[1]], tag: m[2] || null, kws: gr.kws }] : ["?", 0]; }],
    [new RegExp(`^play ${NUMW} (ready )?(\\d+) might ([a-z' ]*?)unit tokens?(?: with #kw([a-z]+)(\\d*))?(?: (?:in|to) your base| there)?$`),
      (m) => ["token", +m[3], { count: n(m[1]), ready: !!m[2], tname: m[4].trim(), tkw: m[5] || null, tkwn: m[6] ? +m[6] : 0, base: / (?:in|into|to|at) (?:your|their) base/.test(m[0]), there: / there$/.test(m[0]) }]],
    [/^(?:you )?score (?:1|a|one) point$/, () => ["point", 1]],
    [/^kill (?:a|an|target) (enemy )?gear$/, (m) => ["kill_gear", 0, { enemy: !!m[1] }]],
    [/^return (?:a|an) (unit|spell|gear|card) from your trash to your hand$/, (m) => ["recover", 0, { what: m[1] }]],
    [new RegExp(`^deal ${NUM} (?:damage )?to (?:each of )?up to (two|three|\\d+) (?:enemy )?units(?: at the same location)?$`), (m) => ["damage_multi", n(m[1]), { count: n(m[2]) }]],
    [/^ready me$/, () => ["ready_self", 0]],
    [/^ready it$/, () => ["ready_unit", 0]],
    // Move one of your units to a battlefield of your choice (by an effect, so it is not exhausted).
    [/^move (?:a|an|another) (?:friendly unit|unit you control)(?: to a battlefield)?$/, () => ["move_friend", 0]],
    [/^buff me$/, () => ["buff_self", 0]],
    [new RegExp(`deal ${NUM} (?:damage )?to all enemy units`), (m) => ["damage_all_enemy", n(m[1])]],
    [new RegExp(`deal ${NUM} (?:damage )?to all units`), (m) => ["damage_all", n(m[1])]],
    [/give (?:a|an|target) (?:enemy )?unit -(\d+) might this turn/, (m) => ["debuff", +m[1]]],
    [/give (?:friendly|your) units \+(\d+) might this turn/, (m) => ["pump_all", +m[1]]],
    [/^ready (?:a|an|another) (?:friendly )?unit$/, () => ["ready_unit", 0]],
    [new RegExp(`^discard ${NUM}$`), (m) => ["discard", n(m[1])]],
    [new RegExp(`deal ${NUM} (?:damage )?to (?:a|an|target) (?:enemy )?unit`), (m) => ["damage", n(m[1])]],
    [/kill (?:a|an|target) (?:enemy )?unit/, () => ["kill", 0]],
    [/^i enter ready$/, () => ["ready", 0]],
    [/stun (?:a|an|target) (?:enemy )?unit/, () => ["stun", 0]],
    [new RegExp(`draw ${NUM}`), (m) => ["draw", n(m[1])]],
    [/buff (?:a|an|target|me|another) ?(?:friendly )?(?:unit)?/, () => ["buff", 1]],
    [/give (?:a|an|target) (?:friendly )?unit \+(\d+) might this turn/, (m) => ["pump", +m[1]]],
    [new RegExp(`channel ${NUM} runes?( exhausted)?`), (m) => ["channel", n(m[1]), { exhausted: !!m[2] }]],  // rule 430.2.a: ready unless the text says exhausted
    [new RegExp(`play ${NUMW} (\\d+) might ([a-z' ]*?)unit tokens?`), (m) => ["token", +m[2], { count: n(m[1]), tname: m[3].trim(), base: / (?:in|into|to|at) (?:your|their) base/.test(m.input.slice(m.index).split(/[.\/]/)[0]) }]], // "... tokens from Bilgewater": the count still counts
    [/return (?:a|an|target|another) (?:enemy )?unit(?: at a battlefield)?(?: with \d+ might or less)? to (?:its owner's )?hand/, () => ["bounce", 0]],
    [/recall (?:a|an|target) (?:enemy )?unit/, () => ["recall", 0]],
    [/^move (?:a|an|target) (?:enemy )?unit(?: at a battlefield| from a battlefield)? to (?:its|their) base$/, () => ["recall", 0]],
    // "Move an enemy unit": the mover picks where it goes (its base or a battlefield).
    [/^move (?:a|an) enemy unit( from a battlefield)?$/, (m) => ["move_enemy", 0, { fromBf: !!m[1] }]], // without "from a battlefield" a unit in base can be moved too
    [/^move up to (two|three|\d+) friendly units to (?:its |their )?base$/, (m) => ["recall_friend", n(m[1])]],
    [/^predict ?(\d*)$/, (m) => ["predict", m[1] ? +m[1] : 1]],      // rule 436
    [/^gain (\d+) xp$/, (m) => ["xp", +m[1]]],                         // rule 728
  ];
  const NO_CHAIN_TRIG = new Set(["act", "_fx", "tax"]); // activated abilities have their own window; internal sub-effects
  const HARMFUL = ["damage", "kill", "stun", "bounce", "recall", "debuff", "damage_multi", "move_enemy"];
  // Triggered abilities: sentence opening -> event name. Fired by Game.fire / onMove / score / killDead / empower.
  const TRIGGERS = [["deathknell", /^deathknell/], ["conqhold", /^when i conquer or hold,?/], ["conquer", /^(?:when i conquer|when you conquer|the first time i conquer each turn),?/],
    ["hold", /^when (?:i|you) hold,?/], ["fight", /^when i attack or defend,?/], ["attack", /^when i attack,?/], ["defend", /^when i defend,?/],
    ["moveto", /^when i move to a battlefield,?/], ["firstmove", /^the first time i move each turn,?/], ["move", /^when i move(?: from a battlefield| from a location)?,?/],
    ["empowered", /^when i become empowered,?/], ["allydies", /^when (?:a|another) friendly unit dies,?/],
    ["cast_spell", /^when you play a spell,?/], ["cast_unit", /^when you play (?:a|another) unit,?/], ["cast_card", /^when you play (?:a|another) card,?/],
    ["cast_hidden", /^when you play a card from (?:face down|hidden),?/],
    ["beginning", /^at the start of your beginning phase,?/], ["endturn", /^at the end of your turn,?/],
    ["iwin", /^when i win a combat,?/], ["youwin", /^when you win a combat( here)?,?/]];
  // Status bonuses of a "[Empowered][>]" or "[Level N][>]" line: +N Might and keywords. Returns the text it could not read.
  function readBonus(x, into) {
    x = x.replace(/\([^)]*\)/g, " ").toLowerCase().replace(/[\[\]]/g, " ");
    let mm = x.match(/\+(\d+) might/); if (mm) { into.might = (into.might || 0) + +mm[1]; x = x.replace(mm[0], " "); }
    mm = x.match(/\bassault\s*(\d*)/); if (mm) { into.assault = mm[1] ? +mm[1] : 1; x = x.replace(mm[0], " "); }
    mm = x.match(/\bshield\s*(\d*)/); if (mm) { into.shield = mm[1] ? +mm[1] : 1; x = x.replace(mm[0], " "); }
    for (const k of ["tank", "ganking", "deflect", "backline"]) if (new RegExp(`\\b${k}\\b`).test(x)) { into[k] = true; x = x.replace(new RegExp(`\\b${k}\\b`), " "); }
    if (/\bi enter ready\b/.test(x)) { into.enterReady = true; x = x.replace(/\bi enter ready\b/, " "); }
    return x.replace(/\b(i have|and)\b|[.,]/g, " ").trim();
  }
  // Raw card text -> the lowercase form the patterns read.
  const normText = (x) => x.replace(/\[(Assault|Shield|Tank|Ganking|Deflect|Backline)(?: (\d+))?\]/gi, (_, k, v) => /\bgive\b/i.test(x) ? `#kw${k.toLowerCase()}${v || ""}` : `[${k}${v ? " " + v : ""}]`)
    .replace(/\([^)]*\)/g, " ").toLowerCase().replace(/[\[\]]/g, " ").replace(/:rb_energy_(\d+):/g, "$1 energy").replace(/\{t\}/g, "exhaust").replace(/ {2,}/g, " ").trim().replace(/[.\s]+$/, "");
  // A sentence of effects; compound ones ("discard 1, then draw 1") must be read in full. Returns null if any part is unknown.
  // "another" / "other" (e.g. "buff another friendly unit") never chooses the card the ability comes from.
  // "a unit" / "units" with no friendly/enemy/your/their: units of either player may be chosen ("Deal 3 to a unit").
  const anySide = (q) => /\b(?:a|an|target|another|up to \w+|any number of|\w+) units?\b/.test(q) && !/\ball\b/.test(q) && !/\b(?:friendly|enemy|enemies|your|you control|opponent|opponents|their|my|ally|allies|allied)\b/.test(q);
  // Where the chosen unit must be: "a unit at a battlefield" / "a unit in your base" (not "all units at ...").
  const whereT = (q) => /\ball\b|\beach\b/.test(q) ? {} : /\bat a battlefield i moved to or from\b/.test(q) ? { atBf: true, movedTF: true } : /\bunits? at its location\b/.test(q) ? { itLoc: true } : /\bunits? (?:\w+ )?(?:at a battlefield|at battlefields)\b/.test(q) ? { atBf: true } : /\bunits? (?:\w+ )?in (?:a|your|their|its owner's) base\b/.test(q) ? { inBase: true } : {};
  const notSelf = (q) => ({ ...whereT(q), ...(anySide(q) ? { side: "any" } : {}), ...(/\b(?:another|other)\b/.test(q) ? { notSelf: true } : {}), ...(/^(?:ready|give|buff|stun|kill|move|recall) it\b/.test(q) ? { it: true } : {}) }); // "it" = the unit the previous effect chose or made
  function readEffects(s, trigger, flags = {}) {
    const here = /\bhere\b/.test(s);
    if (here) s = s.replace(/\s*\bhere\b/, "").trim();
    const parts = s.split(/,? then |,? and (?=(?:draw|deal|give|buff|ready|stun|channel|play|predict|gain|discard|kill|score|move)\b)/).map((x) => x.trim()).filter(Boolean);
    const effs = [];
    for (const q of parts) {
      const hit = PATTERNS.find(([rx]) => rx.test(q));
      const r = hit && hit[1](q.match(hit[0]));
      if (!r || r[0] === "?") return null;
      effs.push({ kind: r[0], amount: r[1], trigger, ...r[2], ...(here ? { here: true } : {}), ...notSelf(q), ...flags });
    }
    return effs.length ? effs : null;
  }
  // Conditions ("if you control another Mech", "while I'm buffed", ...) -> a spec checked by Game.condOk.
  function readCond(x) {
    x = x.trim(); let m;
    if ((m = x.match(/^you control (a|an|another) (\w+?)s?$/)) && !["unit", "gear", "battlefield", "facedown"].includes(m[2])) return { k: "tag", tag: m[2], other: m[1] === "another" };
    if (/^you control no other units$/.test(x)) return { k: "nounits" };
    if (/^you have another unit$/.test(x)) return { k: "otherunit" };
    if ((m = x.match(/^you have (two|three|four|\d+) or more other units in your base$/))) return { k: "basecount", n: n(m[1]) };
    if ((m = x.match(/^you control (two|three|four|\d+) or more gear$/))) return { k: "gearcount", n: n(m[1]) };
    if ((m = x.match(/^you have (one|two|three|\d+) or fewer cards in your hand$/))) return { k: "handmax", n: n(m[1]) };
    if ((m = x.match(/^you (?:have|control) (\d+)\+? (?:or more )?runes$/))) return { k: "runes", n: +m[1] };
    if (/^(?:a|an) (?:friendly )?unit(?: or gear)? (?:has )?died this turn$/.test(x)) return { k: "died", side: /friendly/.test(x) ? "mine" : "any" };
    if (/^an enemy unit has died this turn$/.test(x)) return { k: "died", side: "enemy" };
    if (/^it's not your turn$/.test(x)) return { k: "notmyturn" };
    if (/^it's your turn$/.test(x)) return { k: "myturn" };
    if (/^i'm buffed$/.test(x)) return { k: "buffed" };
    if (/^i'm empowered$/.test(x)) return { k: "empowered" };
    if (/^you showed off(?: an? \w+)?$/.test(x)) return { k: "shown" };
    if (/^i'm at a battlefield$/.test(x)) return { k: "atbf" };
    if (/^there's a stunned enemy unit$/.test(x)) return { k: "stunnedenemy" };
    if (/^you control a facedown card$/.test(x)) return { k: "facedown" };
    if (/^an enemy unit is alone(?: here)?$/.test(x)) return { k: "enemyalone" };
    return null;
  }
  const costOf = (x) => ({ energy: [...x.matchAll(/(\d+) energy/g)].reduce((a, m) => a + +m[1], 0), power: (x.match(/\{\w+\}/g) || []).length,
    domains: [...new Set((x.match(/\{(fury|calm|mind|body|chaos|order)\}/g) || []).map((d) => d[1].toUpperCase() + d.slice(2, -1)))] });
  const readCost = (s) => ({ energy: [...s.matchAll(/:rb_energy_(\d+):/g)].reduce((a, x) => a + +x[1], 0),
    power: (s.match(/\{(Fury|Calm|Mind|Body|Chaos|Order|Rainbow)\}/gi) || []).length,
    domains: [...new Set((s.match(/\{(Fury|Calm|Mind|Body|Chaos|Order)\}/gi) || []).map((x) => x[1].toUpperCase() + x.slice(2, -1).toLowerCase()))] });
  // Card scripts (web/scripts.js): hand-written behaviour for card texts the parser can't read.
  // spec: { play, <trigger>: async (g, p, x) => ..., tgt: "enemy"|"friendly"|"any", val, abilities: [...], prof: {...}, full }
  const SCRIPTS = {};
  const script = (name, spec) => { (Array.isArray(name) ? name : [name]).forEach((n) => (SCRIPTS[n] = spec)); profObj = new WeakMap(); };
  // Equipment Might bonuses printed in the card's [+N] box (dotgg mightBonus), keyed by card name.
  const EQUIP_BONUS = {"B.F. Sword": 3, "Blade of the Exile": 3, "Blade of the Ruined King": 4, "Blighted Battleaxe": 4, "Boneshiver": 2, "Boots of Swiftness": 2, "Brutalizer": 1, "Cull": 1, "Doran's Blade": 2, "Doran's Ring": 1, "Doran's Shield": 1, "Edge of Night": 2, "Experimental Hexplate": 1, "Forgefire Cape": 3, "Guardian Angel": 1, "Hand Hammer": 1, "Hexdrinker": 1, "Hextech Gauntlets": 3, "Hunter's Machete": 2, "Jagged Cutlass": 2, "Last Rites": 2, "Long Sword": 2, "Pendulum Blade": 1, "Protector's Shield": 1, "Rabadon's Deathcrown": 3, "Sacred Shears": 1, "Shepherd's Heirloom": 2, "Shurelya's Requiem": 2, "Skyfall of Areion": 2, "Soul Sword": 1, "Spinning Axe": 3, "Sterak's Gage": 3, "The Zero Drive": 2, "Trinity Force": 2, "Warmog's Armor": 1, "World Atlas": 2, "Svellsongur": 0};
  const RB_LEGENDS = { list: [] }; // legend cards of the loaded pool (for Neeko when a deck names none)
  function applyScript(card, p) {
    const sc = SCRIPTS[card.baseName] || SCRIPTS[card.name];
    if (!sc) return;
    if (sc.full) { p.effects = []; p.abilities = []; p.modes = null; }
    p.unsupported = [];
    p.scripted = true;
    for (const [k, fn] of Object.entries(sc)) {
      if (typeof fn !== "function" || k === "cost" || k === "canPlay") continue;
      p.effects.push({ kind: "script", amount: 0, trigger: k, run: fn, tgt: k === "play" ? sc.tgt || null : null, val: sc.val });
    }
    for (const a of sc.abilities || []) p.abilities.push({ energy: 0, power: 0, domains: [], exhaust: false, sacrifice: false, xp: 0, timing: "normal",
      ...a, text: a.text || card.text, effects: [{ kind: "script", amount: 0, trigger: "act", run: a.run, tgt: a.tgt || null, val: a.val }] });
    if (sc.prof) Object.assign(p, sc.prof);
    if (sc.cost) p.costFn = sc.cost;
    if (sc.canPlay) p.canPlayFn = sc.canPlay;
  }
  const pr0 = (c) => profile(c);
  const KEYWORDS = ["accelerate", "tank", "ganking", "deflect", "hidden", "temporary", "action", "reaction"];
  const profCache = new Map();

  // Bonus memo for synchronous, read-only evaluation (move planner, damage order): nothing changes while it is set.
  let BMEMO = null;
  const withBMemo = (f) => { if (BMEMO) return f(); BMEMO = new Map(); try { return f(); } finally { BMEMO = null; } };
  let profObj = new WeakMap(); // card object -> { text, name, type, prof }: skips building the long string key (hot path)
  function profile(card) {
    const oc = profObj.get(card);
    if (oc && oc.t === card.text && oc.n === card.name && oc.y === card.type) return oc.p;
    const r = profile0(card); profObj.set(card, { t: card.text, n: card.name, y: card.type, p: r }); return r;
  }
  function profile0(card) {
    const key = card.type + "|" + card.text + (SCRIPTS[card.baseName] || SCRIPTS[card.name] || (card.type === "Gear" && (EQUIP_BONUS[card.baseName] ?? EQUIP_BONUS[card.name]) != null) ? "|" + card.name : "");
    if (profCache.has(key)) return profCache.get(key);
    const p = { accelerate: false, assault: 0, shield: 0, tank: false, ganking: false, deflect: false, hidden: false,
      temporary: false, timing: "normal", equip: null, effects: [], unsupported: [], empower: null, addCost: null,
      emp: { might: 0, assault: 0, shield: 0, tank: false, ganking: false, deflect: false },
      lvl: [], abilities: [], hunt: 0, disarm: 0, repeat: null, flow: null, backline: false, unique: false, vision: false,
      quickdraw: false, weaponmaster: false, ambush: false, deploy: false, auras: [], costLess: null, modes: null, condBonus: [], enterReadyIf: null };
    // Abilities with {T} in their cost, in printed order, to read their timing ([Action] / [Reaction]).
    const rawAbil = (card.text || "").split(/\s+\/\s+/).filter((x) => /\{T\}\s*:|,\s*\{T\}/.test(x));
    // Rule 827: "[Empower] cost" = "[cost]: Empower this. Play only if not Empowered."
    // Rule 828: "[Empowered][>] text" is only active while this has the Empowered status.
    if (card.type === "Gear" && !/\(equip\)$/.test(card.name)) for (const raw of (card.text || "").split(/\s+\/\s+/)) { const m = raw.match(/^[+-]?\d+ Might\s+(.+)$/i); if (m) { const f = profile(makeCard({ name: card.name + " (equip)", type: "Unit", might: 0, text: m[1], domains: card.domains || [] })); f._id = card.name; p.eqProf = f; const tg = m[1].match(/^I am an? ([A-Z][\w']*)\.?$/); if (tg) p.eqTags = [tg[1]]; } }
    const segs = [];
    for (let raw of (card.text || "").split(/\s+\/\s+/)) {
      if (/^\[Empower\]/i.test(raw)) {
        const c = raw.replace(/^\[Empower\]\s*[—-]?\s*/i, "");
        const head = c.split(".")[0], rest = head.replace(/:rb_energy_\d+:|\{\w+\}|[,\s—]/g, "");
        const pw = head.match(/\{(Fury|Calm|Mind|Body|Chaos|Order|Rainbow)\}/g) || [];
        if (rest) { p.unsupported.push("empower cost: " + head.toLowerCase()); continue; }
        p.empower = { energy: [...head.matchAll(/:rb_energy_(\d+):/g)].reduce((a, x) => a + +x[1], 0), power: pw.length,
          domains: pw.some((x) => x === "{Rainbow}") ? [] : [...new Set(pw.map((x) => x.slice(1, -1)))], exhaust: /\{T\}/.test(head) };
        if (c.includes(".") && c.split(".")[1].trim()) p.unsupported.push("empower cost change: " + c.split(".").slice(1).join(".").trim().toLowerCase());
        continue;
      }
      const em = raw.match(/^\[Empowered\]\[>\]\s*(.*)$/i);
      if (em) {
        const x = readBonus(em[1], p.emp);
        if (x) p.unsupported.push("empowered: " + x);
        continue;
      }
      // Rule 728: "[Level N][>] text" is active while its controller has N or more XP.
      const lv = raw.match(/^\[Level (\d+)\]\[>\]\s*(.*)$/i);
      if (lv) {
        const o = { n: +lv[1] }, x = readBonus(lv[2], o);
        if (x) p.unsupported.push(`level ${lv[1]}: ` + x); else p.lvl.push(o);
        continue;
      }
      // Standalone keywords (a keyword granted to others, like "Your Mechs have [Vision]", is not this card's own).
      const kw = raw.match(/^\[(Backline|Unique|Vision|Quick-Draw|Weaponmaster|Ambush|Deploy|Hunt|Disarm)(?: (\d+))?\]\.?$/i);
      if (kw) {
        const k = kw[1].toLowerCase().replace("-", "");
        if (k === "hunt") p.hunt = kw[2] ? +kw[2] : 1;                       // gain X XP when I conquer or hold
        else if (k === "disarm") p.disarm = kw[2] ? +kw[2] : 1;              // rule 831: when I attack, an enemy here gets -X Might
        else p[k] = true;
        continue;
      }
      // Rule 832: "[Show Off] <a card>": as you play this you may reveal such a card from your hand; "if you showed off" effects need it.
      const so = raw.match(/^\[Show Off\]\s*(.*)$/i);
      if (so) { const w = readShow(so[1]); if (w) { p.showOff = w; continue; } p.unsupported.push("show off: " + so[1].toLowerCase()); continue; }
      // Rule 820: "[Repeat] cost" is an optional additional cost; paid, the spell's instructions run a second time.
      const rp = raw.match(/^\[Repeat\]\s*[—-]?\s*((?::rb_energy_\d+:|\{\w+\})+)$/i);
      if (rp) { p.repeat = readCost(rp[1]); continue; }
      // Rule 829: "[Flow] cost": this may be played from your trash for that cost, then it is banished.
      const fl = raw.match(/^\[Flow\]\s*((?::rb_energy_\d+:|\{\w+\})+)$/i);
      if (fl) { p.flow = readCost(fl[1]); continue; }
      // Rule 813 (Legion): the text after "—" only applies if you've played another card this turn.
      const lg = raw.match(/^\[Legion\]\s*[—-]\s*(.*)$/i);
      if (lg && !/\{T\}/.test(raw)) { segs.push("@legion " + lg[1]); continue; }
      // Optional additional cost ("You may pay {Fury} as an additional cost to play me"); "if you paid ..." effects depend on it.
      const oc = raw.match(/^(?:As you play (?:me|this), )?You may pay ((?::rb_energy_\d+:|\{\w+\})+) as an additional cost(?: to play (?:me|this))?\.?(?:\s*If you do, (.*))?$/i);
      if (oc) { p.optCost = readCost(oc[1]); if (oc[2]) segs.push("@paid " + oc[2]); continue; }
      // Modal spells / units (rule 350s): "Choose one —A.B.C" is chosen as the card is played.
      const ch = raw.match(/^Choose one\s*—\s*(.*)$/i);
      if (ch) {
        const opts = ch[1].split(/\.(?=\S)|\.\s*$/).map((x) => x.trim()).filter(Boolean);
        const modes = [];
        for (const o of opts) { const e = readEffects(normText(o), "play"); if (e) modes.push({ label: o, effects: e }); else p.unsupported.push("mode: " + normText(o)); }
        if (modes.length >= 2 || (modes.length && !p.unsupported.some((x) => x.startsWith("mode: ")))) p.modes = modes;
        else p.unsupported.push("choose one");
        continue;
      }
      // Keywords given "this turn" are temporary grants, not this card's own keywords.
      if (/\bgive\b|\bunits (?:here )?have\b|\b\w+s have\b/i.test(raw)) raw = raw.replace(/\[(Assault|Shield|Tank|Ganking|Deflect|Backline)(?: (\d+))?\]/gi, (_, k, v) => `#kw${k.toLowerCase()}${v || ""}`);
      if (/unit tokens? with \[(\w+)\]/i.test(raw)) raw = raw.replace(/unit (tokens?) with \[(\w+)(?: (\d+))?\]/i, (_, t, k, v) => `unit ${t} with #kw${k.toLowerCase()}${v || ""}`);
      segs.push(raw);
    }
    let t = segs.join(" / ").replace(/\([^)]*\)/g, " ").toLowerCase().replace(/[\[\]]/g, " ")
      .replace(/choose (an opponent|a player)\.\s*they\s+burn (\d+)/g, "$1 burns $2");
    // Mandatory additional costs ("As an additional cost to play me, kill a friendly unit"). The card cannot be played
    // unless the cost can be paid (rule 357: costs are paid in full while playing). Optional ones ("you may") are skipped.
    t = t.replace(/ {2,}/g, " ");
    const ac = t.match(/as an additional cost to play (?:me|this),\s*(kill|return|exhaust) (?:a|an) (?:friendly )?(mighty )?(unit|gear)( to its owner's hand)?/)
      || t.match(/as an additional cost to play (?:me|this),\s*(kill) (?:a|an) ((?:bird|cat|dog|poro)(?:, (?:or )?(?:bird|cat|dog|poro))*) you control/);
    if (ac) {
      const tags = ac[3] === undefined && ac[2] ? ac[2].split(/,\s*(?:or )?/).map((x) => x.trim()) : null;
      p.addCost = tags ? { act: "kill", what: "unit", tags } : { act: ac[1], what: ac[3], mighty: !!ac[2] };
      t = t.replace(ac[0], " ");
    }
    for (const kw of KEYWORDS) {
      const rx = new RegExp(`\\b${kw}\\b`);
      if (rx.test(t)) { t = t.replace(rx, " "); if (kw !== "temporary" || /(^|\/)\s*\[Temporary\]\s*(\/|$)/i.test(card.text || "")) p[kw] = true; } // [Temporary] only as the card's own keyword, not "give me [Temporary]" / "units with [Temporary]"
    }
    let m = t.match(/\bassault\s*(\d*)/);
    if (m) { p.assault = m[1] ? +m[1] : 1; t = t.replace(m[0], " "); }
    m = t.match(/\bshield\s*(\d*)/);
    if (m) { p.shield = m[1] ? +m[1] : 1; t = t.replace(m[0], " "); }
    if (p.reaction) p.timing = "reaction"; else if (p.action) p.timing = "action";
    if (card.type === "Gear") {
      m = t.match(/\+(\d+) might/);
      const eb = EQUIP_BONUS[card.baseName] ?? EQUIP_BONUS[card.name]; // printed [+N] Might bonus (not in the rules text)
      if (eb != null && /\[Equip\]/i.test(card.text || "")) m = [null, String(eb)];
      if (m && t.includes("equip")) {
        // Rule 818: Equip [cost] is an activated ability; attaching costs this much on top of playing the gear.
        const eq = (card.text || "").match(/\[Equip\]\s*((?::rb_energy_\d+:|\{\w+\})*)/i);
        const c = eq ? eq[1] : "";
        p.equip = +m[1];
        p.equipCost = [[...c.matchAll(/:rb_energy_(\d+):/g)].reduce((a, x) => a + +x[1], 0), (c.match(/\{\w+\}/g) || []).length];
        applyScript(card, p);
        profCache.set(key, p); return p;
      }
    }
    t = t.replace(/:rb_energy_(\d+):/g, "$1 energy").replace(/\{t\}/g, "exhaust");
    let abIdx = 0, pend = null, lastAb = null;
    for (let s of t.split(/[.\n;\/]/)) {
      s = s.trim().replace(/^[ ,:\-—>]+|[ ,:\-—>]+$/g, "");
      if (!s) continue;
      // Activated abilities ("[cost], {T}: effect", rule 400s): cost of Energy, Power, {T}, "kill this", "spend N XP".
      const ab = s.replace(/^(?:(?:reaction|action)[\s>]*)+/, "").match(/^((?:\d+ energy|\{\w+\}|exhaust|kill this|spend \d+ xp|[ ,])+?)\s*:\s*(.+)$/);
      if (ab && /exhaust|kill this|spend \d+ xp/.test(ab[1])) {
        const head = ab[1], body = ab[2].replace(/^(?:reaction|action|legion|[ ,—\-])+/, "").trim();
        const raw = rawAbil[abIdx++] || "";
        const a = { energy: [...head.matchAll(/(\d+) energy/g)].reduce((x, m) => x + +m[1], 0),
          power: (head.match(/\{\w+\}/g) || []).length,
          domains: [...new Set((head.match(/\{(fury|calm|mind|body|chaos|order)\}/g) || []).map((x) => x[1].toUpperCase() + x.slice(2, -1)))],
          exhaust: /exhaust/.test(head), sacrifice: /kill this/.test(head), xp: +((head.match(/spend (\d+) xp/) || [])[1] || 0),
          timing: /\[Reaction\]/i.test(raw) ? "reaction" : /\[Action\]/i.test(raw) ? "action" : "normal",
          text: (raw || s).replace(/\s+/g, " "), effects: [] };
        let ok = true;
        a.legion = /\blegion\b/.test(ab[2]); // Legion: only if you've played another card this turn
        for (const part of body.split(/,? then |\band\b(?= (?:draw|deal|give|buff|ready|stun|channel|play|predict|gain))/)) {
          const q = part.trim().replace(/^you may /, "");
          const hit = PATTERNS.find(([rx]) => rx.test(q));
          if (!hit) { ok = false; break; }
          const [kind, amount, extra] = hit[1](q.match(hit[0]));
          if (kind === "?") { ok = false; break; }
          a.effects.push({ kind, amount, trigger: "act", ...extra, ...notSelf(q) });
        }
        if (ok && a.effects.length) { p.abilities.push(a); lastAb = a; } else p.unsupported.push(s);
        continue;
      }
      // "Spend this Energy only during showdowns" / "Use only to play spells": limits on what the added resources pay for.
      if (lastAb && /^use this ability only while /.test(s) && readCond(s.replace(/^use this ability only while /, ""))) { lastAb.cond = readCond(s.replace(/^use this ability only while /, "")); continue; }
      if (lastAb && /^(?:spend this (?:energy|power) only|use only) /.test(s) && lastAb.effects.some((e) => e.kind === "add")) {
        const only = [];
        if (/showdowns/.test(s)) only.push("showdown");
        if (/\bspells\b/.test(s)) only.push("spell");
        if (/play units/.test(s)) only.push("unit");
        if (/play (?:units or )?gear\b/.test(s)) only.push("gear");
        if (/gear abilities/.test(s)) only.push("gearab");
        if (/abilities of units/.test(s)) only.push("unitab");
        if (only.length) { lastAb.effects.forEach((e) => { if (e.kind === "add") e.only = only; }); continue; }
      }
      lastAb = null;
      if (s === "this can't be countered") { p.uncounterable = true; continue; }
      // "You may play me to an open battlefield" (nobody controls it) / "to an occupied enemy battlefield" (starts a combat).
      if (s === "you may play me to an open battlefield") { p.playOpen = true; continue; }
      if (s === "you may play me to an occupied enemy battlefield") { p.playEnemy = true; continue; }
      // "Use this ability only while I'm at a battlefield" / "Use my abilities only while ..."
      let um;
      if ((um = s.match(/^use (?:this ability|my abilities) only while (.+)$/)) && readCond(um[1]) && p.abilities.length) {
        const c = readCond(um[1]);
        if (/my abilities/.test(s)) p.abilities.forEach((a) => (a.cond = c)); else p.abilities[p.abilities.length - 1].cond = c;
        continue;
      }
      // "If <condition>, deal N (to it) instead": a bigger amount for the damage just before.
      if ((um = s.match(/^if (.+?), deal (\d+)(?: to it)? instead$/)) && readCond(um[1])) {
        const last = [...p.effects].reverse().find((e) => e.kind === "damage");
        if (last) { last.alt = { cond: readCond(um[1]), amount: +um[2] }; continue; }
      }
      if (s === "this enters exhausted") { p.entersExhausted = true; continue; }
      if (/\bexhaust\s*:/.test(s)) { p.unsupported.push(s); continue; }
      // "... you may pay X. If you do, Y": the second sentence belongs to the first one's trigger.
      if (pend && /^if you do,?\s*/.test(s)) {
        const effs = readEffects(s.replace(/^if you do,?\s*/, ""), pend.trigger);
        if (effs) p.effects.push({ kind: "maypay", amount: 0, trigger: pend.trigger, cost: pend.cost, effects: effs.map((e) => pend.here ? { ...e, here: true } : e) });
        else p.unsupported.push(s);
        pend = null; continue;
      }
      pend = null;
      // Static auras: "Other friendly units have +1 Might here", "Your Mechs have [Disarm]".
      const au = s.match(/^(other friendly units|friendly units|your other units|your units|your (\w+?)s)(?: here)? have (.+?)(?: here)?$/);
      if (au) {
        const gr = readGrant(au[3].replace(/\bdisarm\b/, "#kwdisarm").replace(/\bvision\b/, "#kwvision"));
        if (gr) { p.auras.push({ who: au[2] ? "tag" : /other/.test(au[1]) ? "allother" : "all", tag: au[2] || null, here: /\bhere\b/.test(s), might: gr.might, kws: gr.kws }); continue; }
      }
      // Conditional statics: "I enter ready if ...", "I have +N Might while ...", "This costs N less if ...".
      let cm;
      if ((cm = s.match(/^i enter ready if (.+)$/) || s.match(/^if (.+?), i enter ready$/)) && readCond(cm[1])) { p.enterReadyIf = readCond(cm[1]); continue; }
      if ((cm = s.match(/^i have \+(\d+) might while (.+)$/)) && readCond(cm[2])) { p.condBonus.push({ might: +cm[1], cond: readCond(cm[2]) }); continue; }
      if ((cm = s.match(/^while (.+?), i have (?:an additional )?\+(\d+) might$/)) && readCond(cm[1])) { p.condBonus.push({ might: +cm[2], cond: readCond(cm[1]) }); continue; }
      if ((cm = s.match(/^(?:this|i) costs? (\d+) energy less if (.+)$/)) && readCond(cm[2])) { p.costLess = { energy: +cm[1], cond: readCond(cm[2]) }; continue; }
      if ((cm = s.match(/^if (.+?), (?:this|i) costs? (\d+) energy less$/)) && readCond(cm[1])) { p.costLess = { energy: +cm[2], cond: readCond(cm[1]) }; continue; }
      // "I cost N less" (optionally only with Legion).
      const cl = s.match(/^(@legion )?i cost (\d+) energy less$/);
      if (cl) { p.costLess = { energy: +cl[2], legion: !!cl[1] }; continue; }
      let trigger = "play", may = false;
      // Legion: only if you've played another card this turn.
      const legion = s.startsWith("@legion");
      if (legion) s = s.slice(7).trim();
      if (/^you may (?!pay|spend|play|choose)/.test(s)) { may = true; s = s.replace(/^you may (?!pay|spend|play|choose)/, ""); } // "you may": optional; without it the text must be carried out
      // "When/If you play me to a battlefield": only when played to a battlefield (not the base).
      const bf = s.match(/^(?:when|if) you play me to a battlefield,?\s*/);
      if (bf) { trigger = "playbf"; s = s.slice(bf[0].length); }
      s = s.replace(/^when you play (?:me|this),?\s*/, "");
      // "... here": only units at the same location as this unit.
      const here = /\bhere\b/.test(s);
      if (here) s = s.replace(/\s*\bhere\b/, "").trim();
      for (const [tr, rx] of TRIGGERS) {
        const mm = s.match(rx);
        if (mm) { trigger = tr; s = s.slice(mm[0].length).replace(/^[ ,:\-—]+/, ""); break; }
      }
      // "If you paid the additional cost, ...": only when the optional cost was paid.
      const paid = /^(?:if you paid (?:the|this|its) additional cost,?\s*|@paid\s*)/.exec(s);
      if (paid) s = s.slice(paid[0].length);
      // "If <condition>, <effects>"
      let cond = null;
      const ci = s.match(/^if (.+?), (.+)$/);
      if (ci && readCond(ci[1])) { cond = readCond(ci[1]); s = ci[2]; }
      if (/^you may (?!pay|spend|play|choose)/.test(s)) { may = true; s = s.replace(/^you may (?!pay|spend|play|choose)/, ""); } // "you may": optional; without it the text must be carried out
      // "You may pay X to Y" / "You may pay X. If you do, Y": an optional payment while the ability resolves.
      const mp = s.match(/^you may pay ((?:\d+ energy|\{\w+\}|\s)+?)(?:\s+to\s+(.+))?$/);
      if (mp) {
        const cost = costOf(mp[1]);
        if (!mp[2]) { pend = { trigger, here, cost }; continue; }
        const effs = readEffects(mp[2], trigger);
        if (effs) { p.effects.push({ kind: "maypay", amount: 0, trigger, cost, effects: effs.map((e) => here ? { ...e, here: true } : e) }); continue; }
      }
      // Compound sentences ("discard 1, then draw 1", "ready me and give me +1 might this turn") must be read in full.
      const parts = s.split(/,? then |,? and (?=(?:draw|deal|give|buff|ready|stun|channel|play|predict|gain|discard|kill|score)\b)/).map((x) => x.trim()).filter(Boolean);
      const effs = [];
      for (const q of parts) {
        const hit = PATTERNS.find(([rx]) => rx.test(q));
        const r = hit && hit[1](q.match(hit[0]));
        if (!r || r[0] === "?") { effs.length = 0; break; }
        effs.push({ kind: r[0], amount: r[1], trigger, ...r[2], ...notSelf(q), ...(here ? { here: true } : {}), ...(legion ? { legion: true } : {}), ...(paid ? { paid: true } : {}), ...(cond ? { cond } : {}), ...(may ? { may: true } : {}) });
      }
      const found = effs.length > 0;
      if (found) p.effects.push(...effs);
      if (!found && s.length > 2 && !["me", "when you play me", "equip", "unit", "might"].includes(s)) p.unsupported.push(s);
      if (found && p.effects[p.effects.length - 1].kind === "ready") {
        const last = p.effects[p.effects.length - 1];
        if (last.trigger === "playbf") p.enterReadyBf = true; else if (last.legion) p.enterReadyLegion = true; else p.enterReady = true;
        p.effects.pop();
      }
    }
    if (p.vision) p.effects.push({ kind: "predict", amount: 1, trigger: "play" }); // Vision: predict when played
    applyScript(card, p);
    profCache.set(key, p);
    return p;
  }

  // ---------------------------------------------------------------- decks
  const sigFits = (c, tag) => c.champTag === tag || c.tags.includes(tag);
  const runeCard = (dom) => makeCard({ id: "rune-" + dom.toLowerCase(), name: dom + " Rune", type: "Rune", domains: [dom] });

  function lookup(pool, name) {
    if (pool[name]) return pool[name];
    const low = name.toLowerCase();
    for (const k in pool) if (k.toLowerCase() === low) return pool[k];
    if (low.endsWith(" rune")) { const d = name.split(" ")[0]; return runeCard(d[0].toUpperCase() + d.slice(1).toLowerCase()); }
    throw new Error(`Card not in pool: "${name}"`);
  }

  function deckFromJson(d, pool) {
    const expand = (obj) => Object.entries(obj).flatMap(([k, c]) => Array(c).fill(lookup(pool, k)));
    const deck = { name: d.name || "Deck", legend: lookup(pool, d.legend), champion: lookup(pool, d.champion),
      main: expand(d.main), runes: expand(d.runes), battlefields: d.battlefields.map((b) => lookup(pool, b)) };
    if (Array.isArray(d.neeko)) deck.neekoLegends = d.neeko.map((n) => lookup(pool, n)); // Neeko - Blending In: 3 more legends chosen at deck building
    deck.errors = validate(deck);
    return deck;
  }

  function deckToJson(deck) {
    const count = (arr) => arr.reduce((o, c) => ((o[c.name] = (o[c.name] || 0) + 1), o), {});
    return { name: deck.name, legend: deck.legend.name, champion: deck.champion.name, main: count(deck.main),
      runes: count(deck.runes), battlefields: deck.battlefields.map((b) => b.name), ...(deck.neekoLegends ? { neeko: deck.neekoLegends.map((c) => c.name) } : {}) };
  }

  function validate(deck) {
    const e = [], ident = new Set(deck.legend.domains), tag = deck.legend.champTag;
    const inId = (c) => c.domains.every((d) => ident.has(d));
    if (deck.legend.type !== "Legend") e.push(`${deck.legend.name} is not a legend`);
    if (deck.neekoLegends && deck.main.some((c) => c.name === "Neeko - Blending In")) { const ns = deck.neekoLegends.map((c) => c.name); if (new Set(ns).size !== 3 || ns.includes(deck.legend.name) || deck.neekoLegends.some((c) => c.type !== "Legend")) e.push("Neeko: pick 3 different legends (other than yours)"); }
    if (!deck.champion.isChampion || deck.champion.champTag !== tag) e.push(`Champion ${deck.champion.name} must be a champion unit of ${tag}`);
    const total = deck.main.length + 1;
    if (total < MAIN_MIN) e.push(`Main deck has ${total} cards, minimum is ${MAIN_MIN}`);
    const counts = {};
    for (const c of [...deck.main, deck.champion]) counts[c.baseName] = (counts[c.baseName] || 0) + 1;
    for (const [k, v] of Object.entries(counts)) if (v > COPY_LIMIT) e.push(`${v} copies of ${k} (limit ${COPY_LIMIT})`);
    for (const c of new Set([...deck.main, deck.champion])) if (profile(c).unique && counts[c.baseName] > 1) e.push(`${c.baseName} has [Unique]: limit 1 copy`);
    const sigs = deck.main.filter((c) => c.signature);
    if (sigs.length > SIG_LIMIT) e.push(`${sigs.length} signature cards (limit ${SIG_LIMIT})`);
    for (const c of sigs) if (!sigFits(c, tag)) e.push(`Signature card ${c.name} does not match legend ${tag}`);
    for (const c of [...deck.main, deck.champion]) {
      if (["Legend", "Battlefield", "Rune"].includes(c.type)) e.push(`${c.name} (${c.type}) cannot be in the main deck`);
      if (!inId(c)) e.push(`${c.name} is outside the legend's domains`);
      if (c.banned) e.push(`${c.name} is banned`);
    }
    if (deck.runes.length !== RUNE_COUNT) e.push(`Rune deck has ${deck.runes.length}, must have ${RUNE_COUNT}`);
    if (deck.runes.some((r) => !inId(r))) e.push("Rune outside the legend's domains");
    if (deck.battlefields.length !== BF_COUNT) e.push(`${deck.battlefields.length} battlefields, must be ${BF_COUNT}`);
    if (new Set(deck.battlefields.map((b) => b.baseName)).size !== deck.battlefields.length) e.push("Duplicate battlefield");
    return e;
  }

  function legendsWithChampions(pool) {
    const cards = uniqueCards(pool);
    return cards.filter((l) => l.type === "Legend" && cards.some((x) => x.isChampion && x.champTag === l.champTag
      && x.domains.every((d) => l.domains.includes(d)))).sort((a, b) => a.name.localeCompare(b.name));
  }

  function randomDeck(pool, rng, legend) {
    const cards = uniqueCards(pool);
    const legends = legendsWithChampions(pool);
    if (!legends.length) throw new Error("No legend with a matching champion in the pool");
    legend = legend || rng.choice(legends);
    const ident = new Set(legend.domains), tag = legend.champTag;
    const inId = (c) => c.domains.every((d) => ident.has(d));
    const champion = rng.choice(cards.filter((c) => c.isChampion && c.champTag === tag && inId(c) && !c.banned));
    const supported = (c) => !profile(c).unsupported.length;
    let playable = cards.filter((c) => ["Unit", "Spell", "Gear"].includes(c.type) && inId(c) && !c.isToken && !c.banned
      && (!c.signature || sigFits(c, tag)));
    // Rank: prefer cards whose text the engine understands, a sensible cost curve, plus noise.
    const rank = (c) => (supported(c) ? 0 : 3) + Math.abs(c.energy + c.power - 3.5) * 0.6 + rng.random() * 4;
    playable = playable.map((c) => [rank(c), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const main = [], counts = { [champion.baseName]: 1 };
    let sig = 0;
    const add = (pred, upto) => {
      for (let pass = 0; pass < COPY_LIMIT && main.length < upto; pass++)
        for (const c of playable) {
          if (main.length >= upto) break;
          if (!pred(c) || (counts[c.baseName] || 0) > pass || (c.signature && sig >= SIG_LIMIT)) continue;
          main.push(c); counts[c.baseName] = (counts[c.baseName] || 0) + 1; sig += c.signature ? 1 : 0;
        }
    };
    add((c) => c.type === "Unit", 24);
    add(() => true, MAIN_MIN - 1);
    if (main.length < MAIN_MIN - 1) throw new Error(`Not enough legal cards in the pool for a ${tag} deck`);
    const doms = [...ident].sort();
    const runes = Array.from({ length: RUNE_COUNT }, (_, i) => runeCard(doms[i % doms.length]));
    const bfs = rng.shuffle(cards.filter((c) => c.type === "Battlefield"));
    const chosen = [], seen = new Set();
    for (const b of bfs) { if (!seen.has(b.baseName)) { seen.add(b.baseName); chosen.push(b); } if (chosen.length === BF_COUNT) break; }
    while (chosen.length < BF_COUNT) chosen.push(makeCard({ name: `Empty battlefield ${chosen.length + 1}`, type: "Battlefield" }));
    const deck = { name: `${tag} (random)`, legend, champion, main, runes, battlefields: chosen };
    deck.errors = validate(deck);
    return deck;
  }

  function unsupportedText(decks) {
    const out = {};
    for (const d of decks) for (const c of [d.legend, d.champion, ...d.main, ...d.battlefields]) {
      const u = profile(c).unsupported;
      if (u.length) out[c.name] = u;
    }
    return out;
  }

  // ---------------------------------------------------------------- engine
  class GameOver extends Error {}
  const owner0 = (g, u) => g.players[u.owner];
  const uTags = (u) => [...(u.card.tags || []), ...(u.equipment || []).flatMap((c) => profile(c).eqTags || [])]; // Experimental Hexplate: "I am a Mech"

  function mkUnit(card, owner, loc, exhausted, uid, pl = null) {
    return { card, owner, loc, damage: 0, buffed: false, temp: 0, gear: 0, stunned: false, empowered: false, uid, pl, tk: {}, moves: 0,
      _ex: exhausted,
      get exhausted() { return this._ex; },
      set exhausted(v) {
        const g1 = this.pl && this.pl.game;
        if (this._ex && !v && g1 && (this.prof.noReady || (g1._resolving > 0 && g1.units.some((w) => w.owner !== this.owner && w.prof.warden && w.loc !== BASE)))) return; // "I can't be readied" / Mageseeker Warden
        if (!this._ex && v && g1 && g1.units.includes(this)) (g1._exhQ ||= []).push(this); // "When I / another friendly unit become(s) exhausted"
        if (this._ex && !v && this.pl && this.pl.game && (this.prof.onReady || this.pl.gear.some((c) => profile(c).onUnitReady))) { (this.pl.game._readyQ ||= []).push(this); this._awoke = !!this.pl.game._awaken; } this._ex = v; },
      // Equipment text after "+N Might" ("[Ganking]", "When I conquer, ...") belongs to the unit it is attached to.
      get prof() { const base = profile(this.card), eq = this.equipment; if (!eq || !eq.length) return base;
        const ex = eq.map((c) => profile(c).eqProf).filter(Boolean); if (!ex.length) return base;
        const key = ex.map((x) => x._id).join(","); if (this._mp && this._mpk === key && this._mpb === base) return this._mp;
        const m = { ...base, effects: [...base.effects, ...ex.flatMap((x) => x.effects)], lvl: [...base.lvl, ...ex.flatMap((x) => x.lvl)], auras: [...base.auras, ...ex.flatMap((x) => x.auras)], condBonus: [...base.condBonus, ...ex.flatMap((x) => x.condBonus)] };
        for (const x of ex) { m.assault += x.assault; m.shield += x.shield; m.hunt = (m.hunt || 0) + (x.hunt || 0); for (const k of ["tank", "ganking", "deflect", "backline"]) m[k] = m[k] || x[k];
          for (const [k, v] of Object.entries(x)) if (typeof v === "function" && m[k] == null) m[k] = v; }
        this._mp = m; this._mpk = key; this._mpb = base; return m; },
      get emp() { return this.empowered ? this.prof.emp : null; },
      // Active status bonuses: Empowered (rule 828) and every [Level N] line the owner has the XP for (rule 728).
      get bonuses() { if (BMEMO) { let b = BMEMO.get(this); if (!b) { b = this.bonusList(true); BMEMO.set(this, b); } return b; } return this.bonusList(true); }, // hot path: the modifiers only, no labels
      // Every static modifier on this unit with the card it comes from (used by the "What affects this card" view).
      bonusList(fast = false) {
        const out = [], P = fast ? (d) => { if (d) out.push(d); } : (d, card, why) => { if (d) out.push({ d, card: card || null, why }); };
        const pr = this.prof;
        for (const l of pr.lvl) if (this.pl && this.pl.xp >= l.n) P(l, this.card, fast ? "" : `Level ${l.n}`);
        if (this.emp) P(this.emp, this.card, "Empowered"); P(this.tk, null, "granted this turn"); if (this.tokenKw) P(this.tokenKw, this.card, "token keywords");
        const g0 = this.pl && this.pl.game;
        if (g0 && pr.dyn) P(pr.dyn(g0, this), this.card, "own ability"); // scripted "I have +N Might / [Assault] equal to ..."
        if (g0) { const ow = g0.players[this.owner]; if (ow.gear.length) for (const c of new Set(ow.gear)) { const f = profile(c).gearAura; if (f) P(f(g0, c, this, null), c, "gear"); }
          if (this.loc !== BASE) for (const dg of g0.battlefields[this.loc].gear) if (dg.owner === this.owner && profile(dg.card).gearAura) P(profile(dg.card).gearAura(g0, dg.card, this, this.loc), dg.card, "gear here"); }
        if (g0) for (const L of g0.legendsOf(g0.players[this.owner])) if (profile(L).legAura) P(profile(L).legAura(g0, L, this), L, "legend"); // legend static abilities
        if (g0 && this.loc !== BASE && profile(g0.battlefields[this.loc].card).bfAura) P(profile(g0.battlefields[this.loc].card).bfAura(g0, g0.battlefields[this.loc], this), g0.battlefields[this.loc].card, "battlefield");
        const sp = g0 ? g0.units.map((u) => u.prof) : []; // each unit's profile once (the getter merges equipment)
        if (g0) g0.units.forEach((src, i) => { if (src.owner !== this.owner && sp[i].foeAura) P(sp[i].foeAura(g0, src, this), src.card, "enemy unit"); }); // auras on enemy units
        if (g0) g0.units.forEach((src, i) => { if (src.owner === this.owner && sp[i].auraFn) P(sp[i].auraFn(g0, src, this), src.card, src === this ? "own ability" : "friendly unit"); }); // scripted auras
        const g = this.pl && this.pl.game;
        if (g) for (const cb of pr.condBonus) if (g.condOk(cb.cond, this.owner, this)) P({ might: cb.might }, this.card, "own condition");
        if (g && this.loc !== BASE) for (const dg of g.battlefields[this.loc].gear) if (dg.owner === this.owner) for (const a of profile(dg.card).auras) P({ might: a.might, ...a.kws }, dg.card, "gear here");
        if (g) for (let i = 0; i < g.units.length; i++) { const src = g.units[i]; if (src.owner === this.owner && sp[i].auras.length) for (const a of sp[i].auras) {
          if (a.who === "allother" && src === this) continue;
          if (a.here && src.loc !== this.loc) continue;
          if (a.who === "tag" && !uTags(this).some((x) => x.toLowerCase() === a.tag || x.toLowerCase() + "s" === a.tag)) continue;
          P({ might: a.might, ...a.kws }, src.card, src === this ? "own ability" : "friendly unit");
        } }
        return out;
      },
      bsum(k) { return this.bonuses.reduce((a, x) => a + (x[k] || 0), 0); },
      bany(k) { return !!this.prof[k] || this.bonuses.some((x) => x[k]); },
      get might() { return Math.max(0, this.card.might + (this.buffed ? 1 + (this.xbuff || 0) + (this.pl && this.pl.game && this.pl.buffBonus === this.pl.game.turn ? 1 : 0) : 0) + this.temp + this.gear + this.bsum("might") + this.cmbBonus); },
      // Assault / Shield are Might (rules 814/815): while this unit is attacking / defending, they count for the damage it deals AND survives.
      get inCombat() { const g0 = this.pl && this.pl.game; return !!g0 && g0.combatLoc != null && this.loc === g0.combatLoc && g0.attacker != null; },
      get cmbBonus() { if (!this.inCombat) return 0; return this.owner === this.pl.game.attacker ? this.prof.assault + this.bsum("assault") : this.prof.shield + this.bsum("shield"); },
      get tank() { return this.bany("tank"); },
      get ganking() { return this.bany("ganking"); },
      get deflect() { return this.bany("deflect"); },
      get backline() { return this.bany("backline"); },
      get untgt() { // can't be chosen by enemy spells and abilities
        const g0 = this.pl && this.pl.game, f = this.prof.untargetable;
        if (this.tk.untargetable || (typeof f === "function" ? (g0 && f(g0, this)) : f)) return true;
        return !!g0 && g0.units.some((s) => s.owner === this.owner && s.prof.shelter && s.prof.shelter(g0, s, this));
      },
      combat(att) { const nc = this.prof.noCombatDmg, g2 = this.pl && this.pl.game; return this.stunned || (typeof nc === "function" ? g2 && nc(g2, this) : nc) || (g2 && g2.units.some((v) => v.owner !== this.owner && v.loc === this.loc && v.prof.vilemaw && v.might > this.might)) ? 0 : this.might + (this.inCombat ? 0 : att ? this.prof.assault + this.bsum("assault") : this.prof.shield + this.bsum("shield")); },
      get lethal() { return Math.max(1, this.might - this.damage); },
      toString() { return `${this.card.name} (${this.might})`; } };
  }

  class Game {
    constructor(deckA, deckB, agentA, agentB, { seed = 1, first = null, log = false, names = null, bfs = null } = {}) {
      this.rng = makeRng(seed);
      this.players = [deckA, deckB].map((deck, idx) => ({ idx, deck, agent: [agentA, agentB][idx], library: [], runeDeck: [],
        runes: [], hand: [], trash: [], gear: [], championZone: null, points: 0, scored: new Set(), burnouts: 0,
        banished: [], played: 0, spells: 0, gearExh: new Map(), legendExh: false, pool: [], noSpells: -1 }));
      this.players.forEach((p) => Object.defineProperty(p, "game", { value: this, enumerable: false }));
      this.players.forEach((p) => { // Neeko - Blending In: 3 more legends; a deck without a choice gets 3 random ones
        if (!p.deck.main.some((c) => c.name === "Neeko - Blending In")) return;
        let L = (p.deck.neekoLegends || []).filter(Boolean);
        if (L.length < 3) { const all = (RB_LEGENDS.list || []).filter((c) => c.name !== p.deck.legend.name && !L.some((x) => x.name === c.name)); while (L.length < 3 && all.length) L.push(all.splice(this.rng.int(all.length), 1)[0]); }
        p.neekoPool = L;
      });
      this.players.forEach((p) => { let xp = 0; Object.defineProperty(p, "xp", { enumerable: true, get: () => xp, set: (v) => { if (v > xp) p.xpT = this.turn; xp = v; } }); }); // "If you've gained XP this turn"
      this.chain = []; // spells and abilities waiting to resolve (rule 330s)
      this.units = []; this.turn = 0; this.active = 0; this.uid = 0; this.attacker = null;
      this.first = first ?? this.rng.int(2);
      this.winner = null; this.endReason = ""; this.logOn = log; this.lines = [];
      this.names = names || null;
      this.stats = { combats: 0, conquers: [0, 0], holds: [0, 0], blocked: [0, 0] };
      // Rule 485.5 (Duel): each player's battlefield is picked at random from their three.
      this.battlefields = this.players.map((p, i) => ({ card: (bfs && bfs[i]) || this.rng.choice(p.deck.battlefields), idx: i, controller: null, gear: [] })); // Best of 3: chosen battlefields
    }
    log(msg, kind = "", extra = null) { if (this.logOn) this.lines.push({ turn: this.turn, p: this.active, msg, kind, ...extra }); }
    opp(i) { return 1 - i; }
    unitsOf(p, loc) { return this.units.filter((u) => u.owner === p && (loc === undefined || u.loc === loc)); }
    unitsAt(loc) { return this.units.filter((u) => u.loc === loc); }

    setupDraw() {
      for (const p of this.players) {
        p.library = this.rng.shuffle([...p.deck.main]);
        p.runeDeck = this.rng.shuffle([...p.deck.runes]);
        p.championZone = p.deck.champion;
        this.draw(p, STARTING_HAND);
      }
    }
    mulligan(p, back) {
      // Rule 117: set aside up to 2, draw that many, then recycle the set-aside cards (bottom of the deck).
      back = back.slice(0, MULLIGAN_MAX);
      for (const c of back) p.hand.splice(p.hand.indexOf(c), 1);
      this.draw(p, back.length);
      p.library.unshift(...back);
    }
    setup() {
      this.setupDraw();
      for (const p of this.players) this.mulligan(p, p.agent.mulligan(this, p));
    }
    draw(p, k = 1) {
      if (k > 0 && p.hand.length >= 9) for (const c of new Set(p.gear)) if (profile(c).onBigDraw) (this._bigDrawQ ||= []).push([p, c]);
      for (let i = 0; i < k; i++) {
        if (!p.library.length) { this.burnOut(p); if (!p.library.length) return; }
        p.hand.push(p.library.pop());
      }
    }
    burnOut(p) {
      // Rule 431: recycle the trash into the deck, the opponent gains 1 point, then finish the draw.
      // With an empty trash the player keeps burning out (431.3), so the opponent climbs to victory.
      p.burnouts++;
      const o = this.players[this.opp(p.idx)];
      o.points++;
      this.log(`${this.pname(p)} burns out (Burn Out), opponent +1 point`, "score");
      if (!p.trash.length) this.end(o.idx, "Burn Out");
      p.library = this.rng.shuffle(p.trash); p.trash = []; if (p._trashPush) p.trash.push = p._trashPush;
    }
    channel(p, k) { for (let i = 0; i < k; i++) if (p.runeDeck.length) p.runes.push({ card: p.runeDeck.shift(), exhausted: false }); if (k > 0 && this.units && this.unitsOf(p.idx).some((u) => u.prof.channelPlus) && p.runeDeck.length) p.runes.push({ card: p.runeDeck.shift(), exhausted: true }); }
    pname(p) { return this.names ? this.names[p.idx] : `G${p.idx + 1}`; }

    cost(card, accel, p = null) {
      const cl = card.type ? profile(card).costLess : null;
      const cf = card.type && p ? profile(card).costFn : null;
      if (this._costCut && this._costCut.card === card) return accel ? [Math.max(0, card.energy + 1 - this._costCut.energy), card.power + 1] : [Math.max(0, card.energy - this._costCut.energy), card.power];
      const cfv = cf ? cf(this, p, card) || 0 : 0, cfe = typeof cfv === "number" ? cfv : cfv.energy || 0, cfp = typeof cfv === "number" ? 0 : cfv.power || 0;
      const e = Math.max(0, card.energy - (cl && p && (!cl.legion || p.played > 0) && (!cl.cond || this.condOk(cl.cond, p.idx, null)) ? cl.energy : 0) - cfe);
      let e2 = e, pw2 = Math.max(0, card.power - cfp);
      if (p && card.type === "Spell" && this.combatLoc != null) for (const v of this.unitsAt(this.combatLoc).filter((x) => x.prof.vexC)) { // Vex - Cheerless
        if (v.owner === p.idx) { e2 = Math.max(Math.min(1, e2), e2 - 1); pw2 = Math.max(0, pw2 - 1); } else { e2 += 1; pw2 += 1; }
      }
      if (p && card.type === "Spell") for (const c of new Set(this.players[this.opp(p.idx)].gear)) { const f = profile(c).spellTax; if (f) { const t = f(this, c); e2 += t.energy || 0; pw2 += t.power || 0; } }
      if (p && card.type === "Spell" && p.nextSpellCutT === this.turn) e2 = Math.max(0, e2 - p.nextSpellCut); // Raging Firebrand
      // Rule 805: Accelerate is an additional cost [1][C]; cost reductions (Ekko, discounts, ...) apply to the total, additional costs included.
      if (accel) { e2 += 1; pw2 += 1; }
      const xc = card.type && p ? profile(card).xpCut : null; // "You may spend N XP as an additional cost. If you do, I cost ... less"
      if (xc && (this._xpCut && this._xpCut.card === card ? this._xpCut.use : p.xp >= xc.xp)) e2 = Math.max(0, e2 - (xc.energy || 0));
      const okl = card.type && p ? profile(card).optKill : null; // "you may kill friendly units as an additional cost ... less"
      if (okl) { const kn = this._killCut && this._killCut.card === card ? this._killCut.n : Math.min(okl.max || 99, okl.gear ? p.gear.length : this.unitsOf(p.idx).filter((u) => !okl.buff || u.buffed).length); e2 = Math.max(0, e2 - kn * (okl.energy || 0)); pw2 = Math.max(0, pw2 - kn * (okl.power || 0)); }
      if (p && card.type && this.legendsOf) for (const L of this.legendsOf(p)) if (profile(L).legDiscount) { const d = profile(L).legDiscount(this, p, card, L); if (d) { e2 = Math.max(d.minE ?? 0, e2 - (d.energy || 0)); pw2 = Math.max(0, pw2 - (d.power || 0)); } }
      if (p && card.type) for (const u of this.unitsOf(p.idx)) if (u.prof.discount) { const d = u.prof.discount(this, p, card, u); if (d) { e2 = Math.max(d.minE ?? 0, e2 - (d.energy || 0)); pw2 = Math.max(0, pw2 - (d.power || 0)); } }
      if (p && card.type) for (const [b, f] of this.bfHooks("bfCost")) { const d = f(this, b, p, card); if (d) { e2 = Math.max(0, e2 + (d.energy || 0)); pw2 = Math.max(0, pw2 + (d.power || 0)); } } // battlefield taxes / discounts
      return [e2, pw2];
    }
    domsFor(p, card) { return card.domains.length ? new Set(card.domains) : new Set(p.runes.map((r) => r.card.domains[0])); }
    // Rune pool: Energy and Power from [Add] are spent first. Free "{T}: [Add]" abilities (no other cost) are used
    // automatically when the runes alone are not enough. Rule 164.2: exhaust a rune for [1], recycle it for its Power.
    useOf(c) { return c.use || ({ Spell: "spell", Unit: "unit", Gear: "gear" })[c.type] || "other"; }
    tokOk(t, use) { return !t.only || t.only.some((k) => k === use || (k === "showdown" && (this.showdownLoc != null || this.chain.length > 0))); }
    addTokens(e) { return [...Array.from({ length: e.amount || 0 }, () => ({ e: true })), ...(e.power || []).map((d) => ({ dom: d }))].map((t) => (e.only ? { ...t, only: e.only } : t)); }
    autoSources(p) {
      const out = [];
      for (const a of this.abilitiesOf(p)) {
        const ab = a.ab;
        if (ab.autoAdd) { if (!ab.exhaust || (ab.canUse && !ab.canUse(this, p, a)) || ab.energy || ab.power || (a.kind === "legend" ? p.legendExh : a.kind === "xlegend" ? (p.xLegExh || new Set()).has(a.card) : true)) continue; out.push(a); continue; } // scripted [Add] with a non-resource cost (Mordekaiser)
        if (!ab.exhaust || (ab.sacrifice && !(a.kind === "gear" && a.card.isToken)) || ab.energy || ab.power || ab.xp || !ab.effects.length || !ab.effects.every((e) => e.kind === "add") || (ab.legion && !p.played)) continue;
        const n = a.kind === "unit" ? (a.unit.exhausted ? 0 : 1) : a.kind === "gear" ? this.readyGear(p, a.card) : p.legendExh ? 0 : 1;
        for (let i = 0; i < n; i++) out.push(a);
      }
      return out;
    }
    planPay(p, card, accel = false, auto = true) {
      const [e, pw] = this.cost(card, accel, p), doms = this.domsFor(p, card), use = this.useOf(card);
      const fits = (d) => d === null || doms.has(d);
      const ready = p.runes.filter((r) => !r.exhausted).length, matching = p.runes.filter((r) => doms.has(r.card.domains[0])).length;
      const tryIt = (toks) => {
        let ne = e, np = pw; const used = [];
        for (const t of toks) if (t.e && ne > 0) { ne--; used.push(t); }
        for (const t of toks) if (!t.e && np > 0 && fits(t.dom)) { np--; used.push(t); }
        return ready >= ne && matching >= np ? { ne, np, used, doms } : null;
      };
      let toks = p.pool.filter((t) => this.tokOk(t, use)), r = tryIt(toks);
      if (r || !auto) return r && { ...r, srcs: [] };
      const srcs = [];
      for (const a of this.autoSources(p)) {
        const add = (a.ab.autoAdd ? a.ab.autoAdd.map((t) => ({ ...t })) : a.ab.effects.flatMap((x) => this.addTokens(x))).filter((t) => this.tokOk(t, use) && (t.e || fits(t.dom)));
        if (!add.length) continue;
        srcs.push(a); toks = toks.concat(add);
        if ((r = tryIt(toks))) return { ...r, srcs };
      }
      return null;
    }
    canPay(p, card, accel = false) { return !!this.planPay(p, card, accel); }
    tapSource(p, a) {
      if (a.kind === "unit") a.unit.exhausted = true; else if (a.kind === "gear") p.gearExh.set(a.card, (p.gearExh.get(a.card) || 0) + 1); else if (a.kind === "xlegend") (p.xLegExh ||= new Set()).add(a.card); else p.legendExh = true;
      if (a.ab.autoAdd) { a.ab.autoPre(this, p); p.pool.push(...a.ab.autoAdd.map((t) => ({ ...t }))); } else
      for (const e of a.ab.effects) p.pool.push(...this.addTokens(e));
      if (a.card.name === "Gold" && this.legendsOf(p).some((L) => profile(L).goldBonus) && p.points >= VICTORY_SCORE - 3) p.pool.push({ e: true }); // Renata Glasc
      if (a.ab.sacrifice && a.kind === "gear") { const i = p.gear.indexOf(a.card); if (i >= 0) p.gear.splice(i, 1); p.gearExh.delete(a.card); }
      this.log(`${this.pname(p)} uses ${a.card.name}: ${a.ab.text.replace(/\s+/g, " ")}`, "play", { card: a.card, p: p.idx });
    }
    pay(p, card, accel = false) {
      let plan = this.planPay(p, card, accel);
      if (!plan) return false;
      if (plan.srcs.length) { plan.srcs.forEach((a) => this.tapSource(p, a)); plan = this.planPay(p, card, accel, false); }
      const pk = p._pwPick && p._pwPick.card === card ? p._pwPick.picks : null; p._pwPick = null;
      if (pk && this.payPicked(p, plan, pk, card)) return true;
      for (const t of plan.used) p.pool.splice(p.pool.indexOf(t), 1);
      { const pw = plan.np + plan.used.filter((t) => !t.e).length; if (pw) { if (p.powT !== this.turn) { p.powT = this.turn; p.powSpent = 0; } p.powSpent += pw; } }
      const doms = plan.doms;
      const ready = p.runes.filter((r) => !r.exhausted).sort((a, b) => doms.has(a.card.domains[0]) - doms.has(b.card.domains[0]));
      ready.slice(0, plan.ne).forEach((r) => (r.exhausted = true));
      const need = doms.size > 1 && !p.agent.human ? this.domNeed(p) : null; // bots recycle the colour their hand needs least
      const matching = p.runes.filter((r) => doms.has(r.card.domains[0])).sort((a, b) => b.exhausted - a.exhausted || (need ? need(a) - need(b) : 0));
      // Rule 164.2: a rune that is still ready is first exhausted for [1] (floating Energy in the pool until end of turn), then recycled for its Power.
      let fl = 0;
      for (const r of matching.slice(0, plan.np)) { if (!r.exhausted) { p.pool.push({ e: true }); fl++; } p.runes.splice(p.runes.indexOf(r), 1); p.runeDeck.push(r.card); p.runeRecT = this.turn; (this._runeRecQ ||= new Set()).add(p.idx); }
      if (fl) this.log(`${this.pname(p)} exhausts ${fl} rune${fl > 1 ? "s" : ""} before recycling: +${fl} floating Energy this turn`, "play", { p: p.idx });
      return true;
    }
    // How much a rune's colour is still wanted: Power pips of that domain in hand minus runes of it left (higher = keep).
    domNeed(p) {
      const want = {}, have = {};
      for (const c of p.hand) for (const d of c.domains) want[d] = (want[d] || 0) + (c.power || 0) / Math.max(1, c.domains.length);
      for (const r of p.runes) { const d = r.card.domains[0]; have[d] = (have[d] || 0) + 1; }
      return (r) => { const d = r.card.domains[0]; return (want[d] || 0) - (have[d] || 0) * 0.25; };
    }
    // The player's choice of where each Power comes from: "float" (Power in the pool) or a rune domain to recycle.
    payPicked(p, plan, picks, card0) {
      const pwTok = plan.used.filter((t) => !t.e), total = plan.np + pwTok.length;
      if (picks.length !== total) return false;
      const fl = picks.filter((x) => x === "float").length, use = this.useOf(card0), toks = p.pool.filter((t) => pwTok.includes(t) || (!t.e && !plan.used.includes(t) && (t.dom === null || plan.doms.has(t.dom)) && this.tokOk(t, use)));
      if (fl > toks.length) return false;
      const byD = {}; for (const d of picks) if (d !== "float") byD[d] = (byD[d] || 0) + 1;
      for (const d in byD) if (!plan.doms.has(d) || p.runes.filter((r) => r.card.domains[0] === d).length < byD[d]) return false;
      const ready = p.runes.filter((r) => !r.exhausted);
      if (ready.length < plan.ne) return false;
      for (const t of plan.used.filter((t) => t.e)) p.pool.splice(p.pool.indexOf(t), 1);
      for (const t of [...pwTok, ...toks.filter((t) => !pwTok.includes(t))].slice(0, fl)) p.pool.splice(p.pool.indexOf(t), 1);
      if (total) { if (p.powT !== this.turn) { p.powT = this.turn; p.powSpent = 0; } p.powSpent += total; }
      ready.sort((a, b) => (byD[a.card.domains[0]] ? 1 : 0) - (byD[b.card.domains[0]] ? 1 : 0)).slice(0, plan.ne).forEach((r) => (r.exhausted = true));
      let fe = 0;
      for (const d in byD) for (const r of p.runes.filter((x) => x.card.domains[0] === d).sort((a, b) => b.exhausted - a.exhausted).slice(0, byD[d])) {
        if (!r.exhausted) { p.pool.push({ e: true }); fe++; }
        p.runes.splice(p.runes.indexOf(r), 1); p.runeDeck.push(r.card); p.runeRecT = this.turn; (this._runeRecQ ||= new Set()).add(p.idx);
      }
      if (fe) this.log(`${this.pname(p)} exhausts ${fe} rune${fe > 1 ? "s" : ""} before recycling: +${fe} floating Energy this turn`, "play", { p: p.idx });
      return true;
    }
    // A card leaves the zone it is played from: champion zone, hand, or banished-but-playable (Runeblade Anvil, Akali).
    takePlayed(p, card) {
      if (card === p.championZone) { p.championZone = null; return; }
      const i = p.hand.indexOf(card); if (i >= 0) { p.hand.splice(i, 1); return; }
      const j = (p.banPlay || []).indexOf(card); if (j >= 0) { p.banPlay.splice(j, 1); const k = p.banished.indexOf(card); if (k >= 0) { p.banished.splice(k, 1); if (p._banN != null) p._banN--; } }
    }
    // "Banish ... You may play that card until ...": the card is banished (banish triggers see it), not in hand (discard can't take it).
    // keep(g) says whether it may still be played at an Ending Phase.
    banishPlayable(p, c, keep) {
      p.banished.push(c); (p.banPlay ||= []).push(c); c._temp = 1;
      (this.endFns ||= []).push((g2) => { const q = g2.players[p.idx]; if (!(q.banPlay || []).includes(c)) return false; if (keep(g2)) return true; delete c._temp; q.banPlay.splice(q.banPlay.indexOf(c), 1); return false; });
    }
    playable(p, timing = "main") {
      const c = [...p.hand];
      if (p.championZone) c.push(p.championZone);
      if (p.banPlay) c.push(...p.banPlay);
      return c.filter((card) => this.timingOk(p, card, timing) && this.canPay(p, card) && this.addCostOk(p, card));
    }
    // Outside your main phase (in a showdown) only Action/Reaction spells, Quick-Draw gear (rule 819) and Ambush units
    // played to the showdown's battlefield where you have units (rule 822) can be played.
    timingOk(p, card, timing) {
      const prof = profile(card);
      if (card.type === "Spell" && p.noSpells === this.turn) return false;
      if (p.noCards === this.turn) return false; // Brynhir Thundersong // "its controller can't play spells this turn"
      if (card.type === "Spell" && this.units.some((u) => u.owner !== p.idx && u.loc !== BASE && u.named === card.name)) return false; // Fallen Feline: a named spell is locked
      if (prof.canPlayFn && !prof.canPlayFn(this, p, card)) return false;
      const ce = prof.effects.find((e) => e.kind === "counter" && e.trigger === "play");
      if (ce && !this.counterTargets(p, ce).length) return false; // a counterspell needs a spell on the chain
      if (timing === "main") return true;
      if (card.type === "Spell" && this.showdownLoc != null && this.unitsOf(p.idx, this.showdownLoc).some((u) => u.prof.spellsReaction)) return true; // Kai'Sa - Rebel
      if (card.type === "Spell") return timing === "reaction" ? prof.timing === "reaction" : ["action", "reaction"].includes(prof.timing);
      if (card.type === "Gear") return this.hasQD(p, card) || (timing !== "reaction" && prof.deploy && this.unitsOf(p.idx).some((u) => u.prof.deployAction));
      if (card.type === "Unit" && prof.playAttack) return this.combatLoc != null && this.attacker === p.idx;
      if (card.type === "Unit") return prof.ambush && this.showdownLoc != null && this.unitsOf(p.idx, this.showdownLoc).length > 0;
      return false;
    }
    hasQD(p, card) { const pr = profile(card); return pr.quickdraw || (pr.equip != null && this.unitsOf(p.idx).some((u) => u.prof.qdAll)); }
    // Flow (rule 829): spells in your trash that may be played for their flow cost (then banished).
    flowCost(card) { const ow0 = this.players.find((q) => q.trash.includes(card)); const f = (this.extraFlow && this.extraFlow.get(card)) || profile(card).flow || (ow0 && ow0.gear.some((c) => profile(c).trashAll) ? { energy: card.energy, power: card.power, domains: card.domains, all: true } : null); const ow = f && card.type === "Spell" && this.players.find((q) => q.trash.includes(card)); const cut = ow && this.units.some((u) => u.owner === ow.idx && u.prof.flowCut) ? 2 : 0; return f && { name: card.name, energy: cut ? Math.max(Math.min(1, f.energy), f.energy - cut) : f.energy, power: f.power, domains: f.domains, use: card.type === "Spell" ? "spell" : card.type === "Unit" ? "unit" : "gear", all: !!f.all }; }
    flowPlayable(p, timing = "main") {
      return [...new Set(p.trash)].filter((c) => (c.type === "Spell" || (this.flowCost(c) || {}).all || (this.extraFlow && this.extraFlow.has(c))) && c.type !== "Rune" && c.type !== "Battlefield" && this.flowCost(c) && this.timingOk(p, c, timing) && this.canPay(p, this.flowCost(c)) && this.addCostOk(p, c));
    }
    optCut(p, c) { if (!c || !this.unitsOf(p.idx).some((u) => u.prof.optCut)) return c; return c.energy > 0 ? { ...c, energy: c.energy - 1 } : c.power > 0 ? { ...c, power: c.power - 1 } : c; }
    canOptCost(p, card) {
      const o = this.optCut(p, profile(card).optCost);
      return !!o && this.canPay(p, { type: card.type, energy: card.energy + o.energy, power: card.power + o.power, domains: [...new Set([...card.domains, ...o.domains])] });
    }
    // Repeat (rule 820): optional extra cost; can it be paid together with the card's own cost?
    repeatOf(p, card) { const r = this.repeatOf0(p, card); if (!r) return r; const cut = this.bfHooks("bfRepeatCut").reduce((a, [b, f]) => a + (f(this, b, p) || 0), 0); return cut ? { ...r, energy: Math.max(0, r.energy - cut) } : r; } // Marai Spire
    repeatOf0(p, card) { // Syndra - Transcendent: "While I'm in a showdown, your spells have [Repeat] 2{Chaos}"
      const r = profile(card).repeat; if (r || card.type !== "Spell") return r;
      if (p.nextRepeatT === this.turn) return { energy: card.energy, power: card.power, domains: card.domains };
      return this.showdownLoc != null && this.unitsOf(p.idx, this.showdownLoc).some((u) => u.prof.syndra) ? { energy: 2, power: 1, domains: ["Chaos"] } : null;
    }
    canRepeat(p, card, flow = false) {
      const r = this.repeatOf(p, card), base = flow ? this.flowCost(card) : card;
      return !!r && this.canPay(p, { type: card.type, energy: base.energy + r.energy, power: base.power + r.power, domains: [...new Set([...card.domains, ...r.domains])] });
    }
    // Activated abilities of your units, gear and legend (rules 400s). Gear exhaustion is counted per copy.
    abilitiesOf(p) {
      const out = [];
      for (const u of this.unitsOf(p.idx)) [...u.prof.abilities, ...(u.tkAbil || [])].forEach((ab, i) => out.push({ key: `u${u.uid}.${i}`, kind: "unit", unit: u, card: u.card, ab }));
      for (const c of new Set(p.gear)) profile(c).abilities.forEach((ab, i) => out.push({ key: `g${p.gear.indexOf(c)}.${i}`, kind: "gear", card: c, ab }));
      for (const b of this.battlefields) b.gear.forEach((d, j) => { if (d.owner === p.idx) profile(d.card).abilities.forEach((ab, i) => out.push({ key: `d${b.idx}_${j}.${i}`, kind: "gear", card: d.card, ab, loc: b.idx })); }); // Deploy gear
      const L = p.deck.legend;
      if (L) profile(L).abilities.forEach((ab, i) => out.push({ key: `l.${i}`, kind: "legend", card: L, ab }));
      if (L) this.unitsOf(p.idx).filter((u) => u.prof.legendAbil).forEach((u, j) => u.prof.legendAbil.forEach((ab, i) => out.push({ key: `L${j}.${i}`, kind: "legend", card: L, ab })));
      for (const X of this.unitsOf(p.idx).filter((u) => u.neekoLeg).map((u) => u.neekoLeg)) profile(X).abilities.forEach((ab, i) => out.push({ key: `x${X.name}.${i}`, kind: "xlegend", card: X, ab }));
      for (const [b, f] of this.bfHooks("bfAbilities")) f(this, b, p).forEach((x, i) => out.push({ key: `b${b.idx}.${i}`, loc: b.idx, ...x, card: x.card || b.card }));
      for (const h of this.unitsOf(p.idx).filter((u) => u.prof.copyTap)) // Heimerdinger: "I have all {T} abilities of friendly legends, units, and gear"
        out.filter((a) => a.ab.exhaust && a.unit !== h && a.kind !== "copy").forEach((a, i) => out.push({ key: `h${h.uid}.${i}`, kind: "unit", unit: h, card: h.card, ab: { ...a.ab, sacrifice: false } }));
      return out;
    }
    readyGear(p, c) { return p.gear.filter((x) => x === c).length + this.battlefields.reduce((a, b) => a + b.gear.filter((d) => d.card === c && d.owner === p.idx).length, 0) - (p.gearExh.get(c) || 0); }
    abilityCost(a) { const c = this.abilityCost0(a); if (a.kind === "gear") for (const [b, f] of this.bfHooks("bfGearAbCut")) { const d = f(this, b, a); if (d) c.energy = Math.max(0, (c.energy || 0) - d); } return c; }
    abilityCost0(a) { return { name: a.card.name, energy: a.ab.costFn ? a.ab.costFn(this, this.players.find((q) => this.abilitiesOf(q).some((x) => x.key === a.key)) || this.players[this.active], a) : a.ab.energy, power: a.ab.power, domains: a.ab.domains, use: a.kind + "ab" }; }
    canActivate(p, a, timing = "main") {
      const ab = a.ab;
      if (timing === "main" ? this.active !== p.idx : timing === "reaction" ? ab.timing !== "reaction" : ab.timing === "normal") return false;
      if (ab.legion && !p.played) return false;
      if (ab.cond && !this.condOk(ab.cond, p.idx, a.unit || null)) return false;
      if (ab.canUse && !ab.canUse(this, p, a)) return false;
      if (ab.exhaust && (a.kind === "unit" ? a.unit.exhausted : a.kind === "gear" ? this.readyGear(p, a.card) <= 0 : a.kind === "xlegend" ? (p.xLegExh || new Set()).has(a.card) : p.legendExh)) return false;
      if (ab.xp > p.xp || !this.canPay(p, this.abilityCost(a))) return false;
      // Rule 55: an ability does what it can. It is only pointless (blocked) when every part needs a target that isn't there.
      const noFoe = !this.unitsOf(this.opp(p.idx)).length, noTired = !this.unitsOf(p.idx).some((u) => u.exhausted && u !== a.unit);
      if (ab.effects.length && ab.effects.every((e) => (HARMFUL.includes(e.kind) && noFoe) || (e.kind === "ready_unit" && noTired))) return false;
      return true;
    }
    usableAbilities(p, timing = "main") { return this.abilitiesOf(p).filter((a) => this.canActivate(p, a, timing)); }
    async activate(p, key, target = null, timing = "main") {
      const a = this.abilitiesOf(p).find((x) => x.key === key);
      if (!a || !this.canActivate(p, a, timing)) return false;
      const ab = a.ab;
      this.pay(p, this.abilityCost(a)); if (a.kind === "gear") p.gearAbT = this.turn; // Piltovan Forge: "the first ... each turn"
      if (ab.exhaust) { if (a.kind === "unit") a.unit.exhausted = true; else if (a.kind === "gear") p.gearExh.set(a.card, (p.gearExh.get(a.card) || 0) + 1); else if (a.kind === "xlegend") (p.xLegExh ||= new Set()).add(a.card); else p.legendExh = true; }
      p.xp -= ab.xp;
      if (ab.sacrifice) {
        if (a.kind === "unit") a.unit.damage += 1e4;
        else if (a.kind === "gear") { this.removeGear(a.card); if (!a.card.isToken) p.trash.push(a.card); await this.gearLeft(p, a.card); p.gearExh.set(a.card, Math.min(p.gearExh.get(a.card) || 0, p.gear.filter((x) => x === a.card).length)); }
      }
      if (target && target.uid != null) await this.chosen(p, target);
      this.log(`${this.pname(p)} uses ability of ${a.card.name}: ${ab.text}${target ? " → " + target : ""}`, "play", { card: a.card, p: p.idx });
      this._deflected = new Set();
      if (!ab.effects.every((e) => e.kind === "add")) { // [Add] abilities resolve at once; others wait for responses
        if (!target) target = await this.probeTarget(p, async (g2, p2, map) => { const u2 = a.kind === "unit" ? map.get(a.unit) : null; g2._gearSrc = a.kind === "gear"; if (a.kind !== "unit") g2._card = a.card; await g2.resolve(p2, ab.effects, "act", null, u2 && g2.units.includes(u2) ? u2 : null); });
        const item = { kind: "ability", card: a.card, p: p.idx, target, uncounterable: this.unitsOf(p.idx).some((u) => u.empowered && u.prof.melUncounter) };
        await this.respondWindow(p, item);
        if (item.countered) { await this.cleanup(); return true; }
      }
      { const gs = this._gearSrc, sc = this._card; this._gearSrc = a.kind === "gear"; if (a.kind !== "unit") this._card = a.card; try { await this.resolve(p, ab.effects, "act", target, a.kind === "unit" && this.units.includes(a.unit) ? a.unit : null); } finally { this._gearSrc = gs; this._card = sc; } }
      if (a.kind === "gear") for (const u of this.unitsOf(p.idx)) if (u.prof.onGearAbility) await u.prof.onGearAbility(this, u);
      if ((this.abilityCost(a).energy || 0) >= 7) await this.fireLG(p, "bigability");
      await this.cleanup();
      return true;
    }
    canRespond(p, timing = "showdown") { return this.playable(p, timing).length || this.hiddenPlayable(p).length || this.usableAbilities(p, timing).filter((a) => !a.ab.effects.every((e) => e.kind === "add")).length || this.flowPlayable(p, timing).length; }
    // Chain items a counter effect may counter: the opponent's spells (and abilities, for "spell or ability").
    counterTargets(p, e) {
      return this.chain.filter((it) => !it.countered && !it.uncounterable && it.p !== p.idx && (it.kind === "spell" || e.ability)
        && (e.maxE == null || it.card.energy <= e.maxE) && (e.maxP == null || it.card.power <= e.maxP) && (e.minP == null || it.card.power >= e.minP)
        && (!e.chooseFriend || (it.target && it.target.owner === p.idx)) && (!e.oppSpells || this.players[it.p].spells >= 2));
    }
    // The chain (rules 330s): a spell or ability waits while the opponent may respond with Reactions. Each response
    // opens its own window, so the last one in resolves first. The window closes when the opponent passes.
    async respondWindow(p, item) {
      if (this._probe) return; // a probe copy only looks for the first choice
      this.chain.push(item);
      const save = [this._discard, this._legion, this._deflected, this._dest, this._paid, this._restrictLoc, this._shown];
      try {
        const q = this.players[this.opp(p.idx)];
        // The opponent always sees what is targeted before anything resolves, even with no Reaction to answer with.
        if (q.agent.human && q.agent.ui.announce && !this.canRespond(q, "reaction")) await q.agent.ui.announce(this, q, item);
        for (let i = 0; i < 20 && !item.countered; i++) {
          if (!this.canRespond(q, "reaction")) break;
          const ch = q.agent.human ? await q.agent.ui.respond(this, q, item) : q.agent.respond(this, q, item);
          if (!ch || !await this.doChoice(q, ch, "reaction")) break;
          await this.pause();
        }
      } finally {
        if (item.countered && this._lockT && this._lockT.u === item.target) this._lockT = null;
        this.chain.pop();
        [this._discard, this._legion, this._deflected, this._dest, this._paid, this._restrictLoc, this._shown] = save;
      }
    }
    // A showdown choice: [card, target, opts]; opts.ability = key of an activated ability.
    async doChoice(p, ch, timing = "showdown") {
      if (ch[2] && ch[2].ability) return await this.activate(p, ch[2].ability, ch[1], timing);
      return await this.playCard(p, ch[0], ch[1], false, BASE, ch[2] || {});
    }
    // Things that can pay a card's mandatory additional cost (units / gear of the player).
    addCostCands(p, card) {
      const ac = profile(card).addCost;
      if (!ac) return [];
      if (ac.what === "gear") return [...p.gear];
      return this.unitsOf(p.idx).filter((u) => (ac.act !== "exhaust" || !u.exhausted) && (!ac.mighty || u.might >= 5)
        && (!ac.tags || ac.tags.some((tg) => uTags(u).some((x) => x.toLowerCase() === tg))));
    }
    addCostOk(p, card) { return !profile(card).addCost || this.addCostCands(p, card).length > 0; }
    // Hidden (rules 421, 811): on your turn, pay [A] (1 Power of any domain) to hide the card facedown at a battlefield
    // you control with an empty facedown slot. From the next turn it has Reaction and can be played from there for [0];
    // its targets must be at that battlefield and a hidden unit/gear enters there.
    hideCost(p = null) {
      const c = { name: "Hide", energy: 0, power: p && p.freeHideTurn === this.turn ? 0 : 1, domains: [] };
      if (p && c.power && this.legendsOf(p).some((L) => profile(L).hideEnergy) && !this.canPay(p, c)) return { name: "Hide", energy: 1, power: 0, domains: [] }; // Teemo: pay 1 instead of {Rainbow}
      return c;
    }
    trapAt(b, pi) { return b.gear.some((d) => profile(d.card).extraHide) && b.controller === pi; } // Bushwhack Trap: one more hidden card here
    hideSpots(p) { return this.battlefields.filter((b) => b.controller === p.idx && (!b.hidden || ((this.trapAt(b, p.idx) || profile(b.card).bfHide2) && !b.hidden2))); }
    canHide(p, card) {
      return !!card && profile(card).hidden && this.active === p.idx && (p.hand.includes(card) || p.championZone === card)
        && this.hideSpots(p).length > 0 && this.canPay(p, this.hideCost(p));
    }
    hide(p, card, bfIdx = null) {
      if (!this.canHide(p, card)) return false;
      const spots = this.hideSpots(p), b = spots.find((x) => x.idx === bfIdx) || spots[0];
      this.pay(p, this.hideCost(p));
      this.takePlayed(p, card);
      if (b.hidden) b.hidden2 = { card, owner: p.idx, turn: this.turn }; else b.hidden = { card, owner: p.idx, turn: this.turn };
      this.log(`${this.pname(p)} hides a face-down card at ${b.card.name} (Hidden)`, "play", { p: p.idx, loc: b.idx });
      for (const u of this.unitsOf(p.idx)) if (u.prof.onHide) u.exhausted = false; // Katarina - Reckless: "When you hide a card, ready me"
      if (profile(b.card).bfOnHide) profile(b.card).bfOnHide(this, b, p);
      return true;
    }
    hiddenTargetsOk(p, b) {
      const card = b.hidden.card;
      if (card.type !== "Spell") return true;
      const effs = profile(card).effects.filter((e) => e.trigger === "play");
      const needEnemy = effs.some((e) => ["damage", "kill", "stun", "bounce", "recall", "debuff"].includes(e.kind));
      const needFriend = effs.some((e) => ["buff", "pump"].includes(e.kind));
      if (needEnemy && !this.unitsOf(this.opp(p.idx), b.idx).length) return false; // rule 811.1.d: no valid target there
      if (needFriend && !needEnemy && !this.unitsOf(p.idx, b.idx).length) return false;
      return true;
    }
    hiddenPlayable(p) {
      return this.battlefields.filter((b) => b.hidden && b.hidden.owner === p.idx && b.controller === p.idx && b.hidden.turn < this.turn
        && this.addCostOk(p, b.hidden.card) && this.hiddenTargetsOk(p, b) && !this.unitsAt(b.idx).some((u) => u.owner !== p.idx && u.prof.noReveal));
    }
    async playHidden(p, bfIdx, target = null, opts = {}) {
      const b = this.battlefields[bfIdx];
      if (!b || !this.hiddenPlayable(p).includes(b)) return false;
      return await this.playCard(p, b.hidden.card, target, false, bfIdx, { ...opts, fromHidden: bfIdx });
    }
    async payAddCost(p, card, choice) {
      const ac = profile(card).addCost, cands = this.addCostCands(p, card);
      const pick = cands.includes(choice) ? choice
        : ac.what === "gear" ? [...cands].sort((a, b) => (a.energy + a.power) - (b.energy + b.power))[0]
        : [...cands].sort((a, b) => (a.might + (a.card.energy || 0)) - (b.might + (b.card.energy || 0)))[0];
      const name = pick.card ? pick.card.name : pick.name;
      if (ac.what === "gear") { p.gear.splice(p.gear.indexOf(pick), 1); if (ac.act === "kill") p.trash.push(pick); else p.hand.push(pick); }
      else if (ac.act === "exhaust") pick.exhausted = true;
      else if (ac.act === "kill") pick.damage += 1e4;
      else { this.units.splice(this.units.indexOf(pick), 1); if (pick.equipment) p.gear.push(...pick.equipment); if (!pick.card.isToken) p.hand.push(pick.card); }
      this._addCostLoc = pick.loc != null ? pick.loc : null;
      const verb = { kill: "kills", return: "returns to hand", exhaust: "exhausts" }[ac.act];
      this.log(`${this.pname(p)} pays the additional cost of ${card.name}: ${verb} ${name}`, "play", { card, p: p.idx });
      if (ac.act === "kill") await this.killDead();
    }
    // Where a unit may be played: your base, or a battlefield you control.
    deployLocs(p, card = null) { const l = this.deployLocs0(p, card); return card && card.type === "Unit" ? l.filter((x) => x === BASE || !profile(this.battlefields[x].card).bfNoPlay) : l; }
    deployLocs0(p, card = null) {
      const pr = card && card.type === "Unit" ? profile(card) : {};
      if (pr.playAtCost) return [BASE, ...new Set([...this.addCostCands(p, card).map((u) => u.loc), ...(this._addCostLoc != null ? [this._addCostLoc] : []), ...this.battlefields.filter((b) => b.controller === p.idx).map((b) => b.idx)].filter((x) => x !== BASE))];
      if (pr.onlyConq) return this.battlefields.filter((b) => p.conqT === this.turn && (p.conqSet || new Set()).has(b.idx)).map((b) => b.idx); // Perched Grimwyrm
      if (pr.playAttack && this.combatLoc != null && this.attacker === p.idx) return [this.combatLoc]; // Rengar: "a battlefield you're attacking"
      if (p.anyBfTurn === this.turn && card && card.type === "Unit") return [BASE, ...this.battlefields.map((b) => b.idx)];
      const lone = card && card.type === "Unit" && (profile(card).playLone || this.unitsOf(p.idx).some((u) => u.prof.allyLone));
      if (lone) return [BASE, ...this.battlefields.filter((b) => b.controller === p.idx || this.unitsAt(b.idx).filter((u) => u.owner !== p.idx).length === 1 || (pr0(card).playOpen && b.controller === null && !this.unitsAt(b.idx).length)).map((b) => b.idx)];
      if (card && card.type === "Unit" && this.units.some((w) => w.owner !== p.idx && w.prof.warden && w.loc !== BASE)) return [BASE]; // Mageseeker Warden
      const openAll = card && card.type === "Unit" && this.unitsOf(p.idx).some((u) => u.prof.openAll);
      return [BASE, ...this.battlefields.filter((b) => b.controller === p.idx
        || ((pr.playOpen || openAll) && b.controller === null && !this.unitsAt(b.idx).length)
        || (pr.playEnemy && b.controller !== p.idx && this.unitsAt(b.idx).some((u) => u.owner !== p.idx))).map((b) => b.idx)];
    }
    async playCard(p, card, target = null, accel = false, loc = BASE, opts = {}) {
      if (!this.addCostOk(p, card)) return false; // an unpaid additional cost means the card cannot be played
      const hb = opts.fromHidden != null ? this.battlefields[opts.fromHidden] : null;
      if (hb && !(hb.hidden && hb.hidden.card === card)) return false;
      const flow = !!opts.flow && !hb;
      if (flow && !(p.trash.includes(card) && this.flowCost(card) && this.canPay(p, this.flowCost(card)))) return false;
      this._discard = opts.discard || null; // cards the player chose for "discard N" (rule: the player picks)
      this._legion = p.played > 0; p.played++;
      this._lastPlayed = card; const notHand = !p.hand.includes(card);
      if (profile(card).equip != null) p.eqPlayedT = this.turn;
      if (notHand) (this._notHandQ ||= []).push(p.idx); // Legion: you've played another card this turn
      this._deflected = new Set();
      this._addCostLoc = null;
      if (profile(card).addCost) await this.payAddCost(p, card, opts.addCost);
      this._fromHidden = !!hb;
      if (hb) { // played from Hidden for [0]
        hb.hidden = hb.hidden2 || null; hb.hidden2 = null; this._restrictLoc = hb.idx; accel = false;
        if (card.type === "Unit" && this.unitsOf(p.idx).some((u) => u.prof.accelAll)) { const ac = { energy: 1, power: 1, domains: card.domains, use: "other" }; if (this.canPay(p, ac) && (opts.accel || (!p.agent.human && false) || (p.agent.human && await this.yes(p, `${card.name}: pay Accelerate (Rek'Sai)?`, true)))) { this.pay(p, ac); accel = true; } }
        this.log(`${this.pname(p)} reveals ${card.name} at ${hb.card.name} (from Hidden, for 0)`, "play", { card, p: p.idx, loc: hb.idx });
      }
      else if (flow) {
        this.pay(p, this.flowCost(card)); p.trash.splice(p.trash.indexOf(card), 1); accel = false;
        this.log(`${this.pname(p)} plays ${card.name} from the trash (Flow)`, "play", { card, p: p.idx });
      }
      else {
        let killed = [];
        if (card.type === "Spell") { const ce = this.cost(card, accel, p)[0]; p.lastSpellE = ce; if (ce >= 4) p.bigSpellT = this.turn; } // "if you've spent 4 or more to play a spell this turn"
        this._xpUsed = false;
        const xc = profile(card).xpCut;
        if (xc && p.xp >= xc.xp) {
          this._xpCut = { card, use: false }; const need = !this.canPay(p, card, accel);
          const use = Array.isArray(opts.kill) ? false : opts.xp != null ? !!opts.xp : need || (p.agent.human ? await this.yes(p, `Spend ${xc.xp} XP as an additional cost of ${card.name}?`, true) : (xc.energy > 0 || !!xc.botUse));
          this._xpCut = { card, use }; if (use) { p.xp -= xc.xp; this._xpUsed = true; this.log(`${this.pname(p)} spends ${xc.xp} XP (additional cost of ${card.name})`, "play", { p: p.idx }); }
        }
        if (card.type === "Spell") { const SL = this.legendsOf(p).find((L) => profile(L).seraCut && profile(L).seraCut.avail(this, p, L)); this._seraCut = null; // Seraphine: optional additional cost
          if (SL) { this._seraCut = { card, use: false }; const need = !this.canPay(p, card, accel); this._seraCut = { card, use: true }; const can = this.canPay(p, card, accel);
            const use = opts.sera != null ? !!opts.sera && can : need ? can : p.agent.human ? await this.yes(p, `${SL.name}: exhaust the legend and 3 units so ${card.name} costs 2 less?`, false) : false;
            this._seraCut = { card, use }; if (use) await profile(SL).seraCut.pay(this, p, SL); } }
        if (profile(card).killOneCut) { // Atakhan: you may kill one friendly unit; it costs less by that unit's cost
          const cands = this.unitsOf(p.idx); this._akCut = { card, u: null }; const canNo = this.canPay(p, card, accel);
          const fits = cands.filter((v) => { this._akCut = { card, u: v }; return this.canPay(p, card, accel); });
          let u = null;
          if (opts.akill !== undefined) u = fits.includes(opts.akill) ? opts.akill : null;
          else if (p.agent.human) { if (fits.length) u = await this.choose(p, fits, { optional: canNo, label: `kill (additional cost of ${card.name})` }); }
          else if (!canNo) u = fits.reduce((b, v) => (!b || v.might < b.might ? v : b), null);
          this._akCut = { card, u };
          if (u) { this.killU(u); this.log(`${this.pname(p)} kills ${u.card.name} (additional cost of ${card.name})`, "death", { p: p.idx }); }
        }
        if (profile(card).optKill) { // pick friendly units to kill (as few as needed for the bot; the player chooses)
          const ok = profile(card).optKill, cands = ok.gear ? [...p.gear] : this.unitsOf(p.idx).filter((u) => !ok.buff || u.buffed), max = Math.min(ok.max || 99, cands.length);
          let need = 0; for (; need <= max; need++) { this._killCut = { card, n: need }; if (this.canPay(p, card, accel)) break; }
          const useful = Math.min(max, Math.ceil((ok.power ? card.power / ok.power : card.energy / ok.energy) || 0));
          if (Array.isArray(opts.kill)) killed = opts.kill.filter((u) => cands.includes(u)).slice(0, max);
          else if (ok.gear) killed = p.agent.human ? await this.pickCards(p, cands, { min: need, max, title: "Return gear to hand (additional cost)" }) : [...cands].sort((a, b) => a.energy - b.energy).slice(0, need);
          else if (p.agent.human) { const pool = [...cands]; while (killed.length < useful && pool.length) { const u = await this.choose(p, pool, { optional: killed.length >= need, label: `${ok.buff ? "spend buff" : "kill"} (additional cost, ${killed.length}/${useful})` }); if (!u) break; killed.push(u); pool.splice(pool.indexOf(u), 1); } }
          else killed = [...cands].sort((a, b) => (a.might * 10 + (a.card.energy || 0)) - (b.might * 10 + (b.card.energy || 0))).slice(0, need);
          if (killed.length < need) killed = [...cands].slice(0, need);
          this._killCut = { card, n: killed.length };
          for (const u of killed) { if (ok.gear) { p.gear.splice(p.gear.indexOf(u), 1); p.hand.push(u); this.log(`${this.pname(p)} returns ${u.name} to hand (additional cost)`, "play", { p: p.idx }); continue; } if (ok.buff) await this.spendBuff(u); else this.killU(u); this.log(`${this.pname(p)} ${ok.buff ? "spends the buff of" : "kills"} ${u.card.name} (additional cost of ${card.name})`, "play", { p: p.idx }); }
        }
        this._pendTgt = target || null; this._playLoc = loc; if (opts.pwPick) p._pwPick = { card, picks: opts.pwPick }; this.pay(p, card, accel); this._killCut = null; this._akCut = null; this._pendTgt = undefined; this._playLoc = undefined; this._xpCut = null;
        if (card.type === "Gear" && !card.isToken) p.gearPlayT = this.turn; if (loc !== BASE && (card.type === "Unit" || card.type === "Gear")) (p.playHereT ||= {})[loc] = this.turn; // Ornn's Forge / Hunters' Circle
        for (const u of this.unitsOf(p.idx)) if (u.prof.discountUsed && u.prof.discount(this, p, card, u)) u.prof.discountUsed(this, u); // once-per-turn discounts
        if (card.type === "Spell" && p.nextSpellCutT === this.turn) p.nextSpellCutT = null;
        if (killed.length && !profile(card).optKill.gear) await this.killDead();
        this.takePlayed(p, card);
      }
      if (target && target.uid != null) await this.chosen(p, target);
      if (card.type === "Spell") for (const [b, f] of this.bfHooks("bfOnSpell")) await f(this, b, p, card, target);
      const prof = profile(card);
      this._paid = !!this._xpUsed; this._xpUsed = false;
      this._card = card;
      this._shown = null;
      if (prof.showOff) { // rule 832: reveal a matching card from your hand (optional)
        const cs = this.showCands(p, card);
        const pick = opts.showOff === false ? null : cs.includes(opts.showOff) ? opts.showOff : p.agent.human ? null : cs[0] || null;
        if (pick) { this._shown = pick; this.log(`${this.pname(p)} shows ${pick.name} (Show Off)`, "play", { card: pick, p: p.idx }); }
      }
      if (opts.optCost && prof.optCost) { // optional additional cost ("you may pay ... as an additional cost")
        const oc = this.optCut(p, { type: card.type, energy: prof.optCost.energy, power: prof.optCost.power, domains: prof.optCost.domains.length ? prof.optCost.domains : card.domains });
        if (this.canPay(p, oc)) { this.pay(p, oc); this._paid = true; this.log(`${this.pname(p)} pays the additional cost of ${card.name}`, "play", { card, p: p.idx }); }
      }
      let roost = null; // Dragon Roost: "Any player may pay {Rainbow}{Rainbow} as an additional cost to play a Dragon. If they do, they play it to this battlefield."
      if (card.type === "Unit" && !hb && (card.tags || []).some((t) => t.toLowerCase() === "dragon")) { const R = this.battlefields.find((b) => profile(b.card).bfRoost), rc = { energy: 0, power: 2, domains: [], use: "other" };
        if (R && this.canPay(p, rc) && (opts.roost != null ? opts.roost : await this.yes(p, `Dragon Roost: pay 2 Power to play ${card.name} to ${R.card.name}?`, R.controller === p.idx || !this.unitsAt(R.idx).length))) { this.pay(p, rc); roost = R.idx; } }
      let reps = 1;
      const rep0 = this.repeatOf(p, card);
      const rc = rep0 && this.optCut(p, { type: card.type, energy: rep0.energy, power: rep0.power, domains: rep0.domains.length ? rep0.domains : card.domains });
      if (opts.repeat && rc && this.canPay(p, rc)) {
        this.pay(p, rc);
        reps = 2;
        this.log(`${this.pname(p)} pays Repeat for ${card.name}`, "play", { card, p: p.idx });
      }
      if (card.type === "Unit") {
        // Ambush (rule 822): in a showdown it goes to that battlefield, where you have units.
        const amb = prof.ambush && this.showdownLoc != null && this.unitsOf(p.idx, this.showdownLoc).length ? this.showdownLoc : null;
        const at = hb ? hb.idx : amb !== null ? amb : roost !== null ? roost : this.deployLocs(p, card).includes(loc) ? loc : BASE;
        const ready = accel || prof.enterReady || prof.lvl.some((l) => l.enterReady && p.xp >= l.n) || this.legendsOf(p).some((L) => profile(L).readyPlay && profile(L).readyPlay(this, p, at)) || (at !== BASE && prof.enterReadyBf) || (prof.enterReadyLegion && this._legion)
          || prof.lvl.some((l) => l.enterReady && p.xp >= l.n) || (prof.enterReadyIf && this.condOk(prof.enterReadyIf, p.idx, null));
        const u = this.spawn(p.idx, card, at, !ready);
        if (card.type === "Unit" && p.accelNextT === this.turn) p.accelNextT = null; // Firelights' Hideout: only the next unit
        this.log(`${this.pname(p)} plays ${card.name} (${u.might})${at !== BASE ? " to " + this.battlefields[at].card.name : ""}${accel ? ", accelerated" : ""}${amb !== null ? " (Ambush)" : ""}`, "play", { card, p: p.idx, loc: at });
        if (prof.weaponmaster) this.weaponmaster(p, u, opts.weapon);
        this._dest = opts.dest != null ? opts.dest : null;
        let ue = prof.effects;
        if (prof.modes) { const mi = opts.mode != null && prof.modes[opts.mode] ? opts.mode : await p.agent.pickMode(this, p, card); ue = [...ue, ...prof.modes[mi].effects]; }
        await this.resolve(p, ue, "play", target, u);
        this._dest = null;
        if (at !== BASE) await this.resolve(p, prof.effects, "playbf", null, u); // "when you play me to a battlefield"
        if (at !== BASE && profile(this.battlefields[at].card).bfOnPlay && this.units.includes(u)) await profile(this.battlefields[at].card).bfOnPlay(this, this.battlefields[at], p, card, u);
        // Played to an open or enemy battlefield: a showdown / combat follows, like a move there.
        if (at !== BASE && !hb && amb === null && this.battlefields[at].controller !== p.idx && this.units.includes(u)) await this.contest(p, at);
      } else if (card.type === "Gear") {
        // Rule 149: gear enters the base ready. Equipment is attached later with its Equip ability (rule 818).
        if (prof.deploy) { // rule 830: Deploy gear is played to a battlefield and stays there
          const b = this.battlefields[loc] || this.battlefields.find((x) => x.controller === p.idx) || this.battlefields[0];
          b.gear.push({ card, owner: p.idx, turn: this.turn });
          this._restrictLoc = b.idx;
          this.log(`${this.pname(p)} deploys ${card.name} to ${b.card.name} (Deploy)`, "play", { card, p: p.idx, loc: b.idx });
          await this.resolve(p, prof.effects, "play", target);
          this._restrictLoc = null;
          if (profile(b.card).bfOnPlay) await profile(b.card).bfOnPlay(this, b, p, card, null);
        } else {
        p.gear.push(card);
        if (prof.entersExhausted) p.gearExh.set(card, (p.gearExh.get(card) || 0) + 1);
        this.log(`${this.pname(p)} plays gear ${card.name}`, "play", { card, p: p.idx });
        if (this.hasQD(p, card) && prof.equip != null) { // rule 819: Quick-Draw attaches it to a unit you control as it is played
          const h = target && target.owner === p.idx && this.units.includes(target) ? target : maxBy(this.unitsOf(p.idx), (x) => x.might);
          if (h) this.attach(p, card, h, "Quick-Draw");
        }
        await this.resolve(p, prof.effects, "play", target);
        }
      } else {
        this.log(`${this.pname(p)} casts ${card.name}${target ? " on " + target : ""}`, "spell", { card, p: p.idx });
        p.spells++;
        let effs = prof.effects;
        if (prof.modes) { // modal: the chosen mode's effects (the bot picks the best one)
          const mi = opts.mode != null && prof.modes[opts.mode] ? opts.mode : await p.agent.pickMode(this, p, card);
          this.log(`${this.pname(p)} chooses: ${prof.modes[mi].label}`, "spell", { p: p.idx });
          effs = [...effs, ...prof.modes[mi].effects];
        }
        // The spell goes on the chain; the opponent may respond (and counter it) before it resolves.
        if (!target) target = await this.probeTarget(p, (g2, p2) => g2.resolve(p2, effs, "play", null)); // the bot names its target now, so the person sees it
        const item = { kind: "spell", card, p: p.idx, target, uncounterable: !!prof.uncounterable || this.unitsOf(p.idx).some((u) => u.empowered && u.prof.melUncounter) };
        await this.respondWindow(p, item);
        if (item.countered) {
          (item.toHand ? p.hand : flow ? p.banished : p.trash).push(card);
        } else {
          this._dest = opts.dest != null ? opts.dest : null;
          const ctrl = this.players[item.p]; // a spell whose control was taken resolves for the new controller, with new choices
          const sb = p.nextBonusT === this.turn ? 1 : 0; if (sb) p.nextBonusT = null; this._spellBonus = sb;
          const d0 = (this.deaths || []).length;
          this._holdC = (this._holdC || 0) + 1;
          try { for (let i = 0; i < reps; i++) await this.resolve(ctrl, effs, "play", ctrl === p ? target : null); } finally { this._spellBonus = 0; this._holdC--; }
          this._dest = null;
          if (flow && this.extraFlow) this.extraFlow.delete(card);
          if (flow || this._banishSelf) p.banished.push(card); else p.trash.push(card);
          this._banishSelf = false;
          await this.cleanup();
          if ((this.deaths || []).length > d0) await this.spellKilled(ctrl); // "When you kill a unit with a spell" (Immortal Phoenix)
          await this.flushContest();
        }
      }
      // "When you play a spell / unit / card": triggered abilities of your other cards.
      this._restrictLoc = null;
      const self = card.type === "Unit" ? this.units[this.units.length - 1] : null;
      for (const h of (this.playHooks || []).filter((h) => h.p === p.idx && h.turn === this.turn)) await h.fn(this, card, self);
      for (const c of p.trash) { const tp = profile(c).trashPlay; if (tp && tp.when(this, p, card) && !(this.extraFlow && this.extraFlow.has(c))) { (this.extraFlow ||= new Map()).set(c, tp.cost); (this.endFns ||= []).push((g) => { if (g.extraFlow) g.extraFlow.delete(c); }); } } // "you may play this from your trash"

      await this.fire(p, "cast_" + card.type.toLowerCase(), self);
      await this.fire(p, "cast_card", self);
      if ((this._notHandQ || []).includes(p.idx)) { this._notHandQ = this._notHandQ.filter((x) => x !== p.idx); await this.fireLG(p, "nothand", { card }); }
      if (p.typesT !== this.turn) { p.typesT = this.turn; p.types = new Set(); } if (!card.isToken) p.types.add(card.type);
      if (card.type === "Unit" && self) for (const u of this.unitsOf(this.opp(p.idx))) if (u.prof.onFoeUnit) await u.prof.onFoeUnit(this, u, self);
      if (card.type === "Gear") for (const u of this.unitsOf(this.opp(p.idx))) if (u.prof.onFoeGear) await u.prof.onFoeGear(this, u, card, p);
      if (hb) await this.fire(p, "cast_hidden");
      this._discard = null; this._paid = false; this._shown = null;
      await this.cleanup();
      return true;
    }
    // ---- helpers for card scripts
    foes(p, loc) { return this.unitsOf(this.opp(p.idx), loc); }
    mine(p, loc) { return this.unitsOf(p.idx, loc); }
    atBf(u) { return u.loc !== BASE; }
    // One parsed effect ("damage", "draw", "kill", ...) on a given target, as if printed on the card.
    async fx(p, kind, amount = 0, t = null, extra = {}, source = null) { await this.resolve(p, [{ kind, amount, trigger: "_fx", ...extra }], "_fx", t, source); }
    // A unit chosen by a script: the bot takes def (or the best by score), a person is asked.
    // The bot's first unit choice for a spell / ability / trigger, found by resolving it on a copy of the game. Used only when a
    // person plays against the bot: the choice is shown (aim panel and arrow) before they answer, and then it is the one used.
    async probeTarget(p, run) {
      if (this._probe || p.agent.human || !this.players[this.opp(p.idx)].agent.human) return null;
      let g2, map; try { [g2, map] = cloneGame(this, (this.turn * 7919 + (this.lines ? this.lines.length : 0)) >>> 0); } catch (e) { return null; }
      g2._probe = true;
      const mk = () => { const a = new GreedyAgent(); a.roll = true; return a; };
      const p2 = g2.players[p.idx]; p2.agent = mk(); g2.players[g2.opp(p.idx)].agent = mk();
      const STOP = {}; let got = null;
      const grab = (q, r) => { if (q === p2 && r && r.uid != null) { got = r; throw STOP; } return r; };
      const ch = g2.choose.bind(g2), pt = g2.pickTarget.bind(g2);
      g2.choose = async (q, c, o) => grab(q, await ch(q, c, o));
      g2.pickTarget = async (q, e, s, c, d) => grab(q, await pt(q, e, s, c, d));
      try { await run(g2, p2, map); } catch (e) { if (e !== STOP) { if (typeof process !== "undefined" && process.env.PROBEDBG) console.log("probe err", e && e.stack && e.stack.split("\n").slice(0, 3).join(" | ")); return null; } }
      if (!got) return null;
      for (const [k, v] of map) if (v === got) { if (!this.units.includes(k)) return null; this._lockT = { pi: p.idx, u: k }; return k; }
      return null;
    }
    async choose(p, cands, { def = undefined, score = null, optional = false, label = "choice", source = null } = {}) {
      cands = cands.filter(Boolean);
      if (!cands.length) return null;
      if (this._lockT && this._lockT.pi === p.idx && !p.agent.human && cands.includes(this._lockT.u)) { def = this._lockT.u; this._lockT = null; } // the target the bot named on the chain
      const r = p.agent.human ? (cands.length === 1 && !optional ? cands[0] : await p.agent.ui.pickUnit(this, p, cands, { kind: label }, source, optional))
        : def !== undefined ? def : score ? maxBy(cands, score) : cands[0];
      await this.chosen(p, r);
      return r;
    }
    async chosen(p, u) { // "if you've chosen an enemy unit this turn", "when you choose me"
      if (!u || !u.card || u.uid == null) return;
      if (u.owner !== p.idx) { if (p.choseEnemyT !== this.turn) p.choseEnemyN = 0; p.choseEnemyT = this.turn; p.choseEnemyN++; }
      else { if (u.prof.onChosen) await u.prof.onChosen(this, u); await this.fireLG(p, "choosefriend", { unit: u }); }
    }
    // Pick one of several labelled options (bot: def index).
    async option(p, title, labels, def = 0) { return p.agent.human ? await p.agent.ui.pickOpt(this, p, title, labels) : def; }
    // Pick cards (bot: def list). opts: {min, max, title}
    async pickCards(p, cards, { min = 0, max = 1, title = "Choose cards", def = null } = {}) {
      if (!cards.length) return [];
      if (p.agent.human) return await p.agent.ui.pickCards(this, p, cards, { min, max, title });
      return (def || [...cards].sort((a, b) => (b.energy + b.power + b.might) - (a.energy + a.power + a.might))).slice(0, max);
    }
    // A unit died to a spell p played: cards in p's trash that may then be played from there (Immortal Phoenix).
    async spellKilled(p) {
      for (const c of [...new Set(p.trash)]) {
        const sk = profile(c).spellKill; if (!sk || !p.trash.includes(c)) continue;
        if (!this.canPay(p, sk.cost)) { // it triggers, but there is nothing to pay with: say so instead of staying silent
          this.log(`${c.name} triggers in ${this.pname(p)}'s trash, but ${this.pname(p)} can't pay ${sk.label}`, "spell", { p: p.idx, card: c });
          if (p.agent.human && p.agent.ui.tell) await p.agent.ui.tell(this, p, `${c.name} triggers`, `A unit died to your spell, but you can't pay ${sk.label} now (ready runes for Energy, a Fury rune to recycle for Power), so it stays in your trash.`);
          continue;
        }
        if (!await this.yes(p, `${c.name}: pay ${sk.label} to play it from your trash?`, true)) continue;
        this.pay(p, sk.cost); p.trash.splice(p.trash.indexOf(c), 1);
        this.log(`${this.pname(p)} plays ${c.name} from the trash`, "play", { p: p.idx, card: c });
        await this.playFree(p, c, null);
      }
    }
    async yes(p, title, def = true) { return p.agent.human ? await p.agent.ui.yesNo(this, p, title) : def; }
    top(p, k) { const r = p.library.slice(Math.max(0, p.library.length - k)).reverse(); this.sawTop(p, r); return r; }
    sawTop(p, cards) { for (const c of cards) if (profile(c).seenPlay) (this._seenQ ||= []).push([p, c]); } // Nocturne - Horrifying  // [top, second, ...]
    takeFromDeck(p, c) { const i = p.library.lastIndexOf(c); if (i >= 0) p.library.splice(i, 1); return c; }
    recycleCards(p, cards) { for (const c of cards) { this.takeFromDeck(p, c); p.library.unshift(c); } }
    // All damage goes through here: prevention, doubling, "kill it when it takes damage" and per-turn hooks.
    dmg(u, k, combat = false) {
      if (!u || !this.units.includes(u) || k <= 0) return;
      if (!combat && this.noSpellDmg === this.turn) return; // Unyielding Spirit
      if (!combat && u.prof.noSpellDmg && u.prof.noSpellDmg(this, u)) return; // "can't be dealt damage unless I'm in combat"
      if (!combat && k > 0 && u.loc !== BASE && profile(this.battlefields[u.loc].card).bfBonusDmg) k += profile(this.battlefields[u.loc].card).bfBonusDmg;
      if (!combat && this._actor != null) for (const s of this.unitsOf(this._actor)) if (s.prof.bonusDmg) k += s.prof.bonusDmg(this, s) || 0; // "Your spells and abilities deal 1 Bonus Damage"
      if (u.prof.noDmg && u.prof.noDmg(this, u)) return; // "I don't take damage"
      if (!combat && this._spellBonus) k += this._spellBonus; // Ravenborn Tome
      if (u.dmgMul) k *= u.dmgMul;
      if (u.prevent) { u.prevent = false; return; }
      if (u.preventN) { const x = Math.min(u.preventN, k); u.preventN -= x; k -= x; }
      if (k <= 0) return;
      u.damage += k; u.hurtTurn = this.turn;
      if (this._actor != null && u.owner !== this._actor && this.unitsOf(this._actor).some((s) => s.prof.deathtouch)) u.damage += 1e4; // "Any amount of your damage is enough to kill enemy units"
      if (u.killOnDmg || this.deathOnDamage === this.turn) u.damage += 1e4;
    }
    async spendBuff(u) { // "When you spend a buff" hooks
      if (!u || !u.buffed) return false; if (u.xbuff) u.xbuff--; else u.buffed = false;
      for (const s of this.unitsOf(u.owner)) if (s.prof.onSpendBuff) await s.prof.onSpendBuff(this, s, u);
      return true;
    }
    killU(u) { if (u && this.units.includes(u)) u.damage += 1e4; }
    bounceU(u) { if (!u || !this.units.includes(u)) return; if (u.loc !== BASE && profile(this.battlefields[u.loc].card).bfBounce) (this._bounceQ ||= []).push([this.battlefields[u.loc], u.owner]); this.units.splice(this.units.indexOf(u), 1); const o = this.players[u.owner]; if (u.equipment) o.gear.push(...u.equipment); if (!u.card.isToken) o.hand.push(u.card); }
    banishU(u) { if (!u || !this.units.includes(u)) return; this.units.splice(this.units.indexOf(u), 1); const o = this.players[u.owner]; if (u.equipment) o.gear.push(...u.equipment); if (!u.card.isToken) o.banished.push(u.card._orig || u.card); }
    removeGear(c) { for (const q of this.players) { const i = q.gear.indexOf(c); if (i >= 0) { q.gear.splice(i, 1); return q; } } for (const u of this.units) if ((u.equipment || []).includes(c)) { u.equipment.splice(u.equipment.indexOf(c), 1); u.gear -= profile(c).equip || 0; if (u.card._orig && u.card._copyBy === c) u.card = u.card._orig; return this.players[u.owner]; } for (const b of this.battlefields) { const i = b.gear.findIndex((x) => x.card === c); if (i >= 0) { const q = this.players[b.gear[i].owner]; b.gear.splice(i, 1); return q; } } return null; }
    async killGear(c) {
      { const ow = this.gearOwner(c); if (ow != null && this._actor != null && this._actor !== ow && this.unitsOf(ow).some((u) => u.prof.gearDeflect)) { const k = { energy: 0, power: 1, domains: [], use: "other" }; const a = this.players[this._actor]; if (!this.canPay(a, k)) { this.log(`${c.name} has Deflect: the effect fails`, "play"); return; } this.pay(a, k); this.log(`${this.pname(a)} pays 1 Power for Deflect (${c.name})`, "play"); } }
      const b = this.battlefields.find((x) => x.gear.some((d) => d.card === c));
      const q = this.removeGear(c);
      if (!q) return;
      if (!c.isToken) q.trash.push(c);
      this.log(`${c.name} is destroyed`, "death", { p: q.idx });
      await this.gearLeft(q, c);
      if (b && !c.isToken) for (const u of this.unitsOf(q.idx)) if (u.prof.onGearDie) await u.prof.onGearDie(this, u, c);
      if (profile(c).effects.some((e) => e.trigger === "deathknell")) { const sv = this._restrictLoc, gs = this._gearSrc; this._restrictLoc = b ? b.idx : null; this._gearSrc = true; const sc = this._card; this._card = c; await this.resolve(q, profile(c).effects, "deathknell"); this._restrictLoc = sv; this._gearSrc = gs; this._card = sc; }
    }
    async enemyMoved(p, u) { for (const c of new Set(p.gear)) if (profile(c).onMoveEnemy) await profile(c).onMoveEnemy(this, p, c, u); } // "When you move an enemy unit"
    async gearLeft(q, c) { const f = profile(c).onLeave; if (f) await f(this, q, c); if (q.gearEmp) q.gearEmp.delete(c); } // "When this leaves the board"
    allGear(pi = null) { const out = []; for (const q of this.players) if (pi == null || q.idx === pi) { out.push(...q.gear); for (const u of this.unitsOf(q.idx)) out.push(...(u.equipment || [])); for (const b of this.battlefields) for (const dg of b.gear) if (dg.owner === q.idx) out.push(dg.card); } return out; }
    gearOwner(c) { for (const q of this.players) if (q.gear.includes(c)) return q.idx; for (const u of this.units) if ((u.equipment || []).includes(c)) return u.owner; for (const b of this.battlefields) { const d = b.gear.find((x) => x.card === c); if (d) return d.owner; } return null; }
    // Where a unit (or unit token) the text doesn't place is played: base or a battlefield you control (rule 185.2.a).
    async pickPlayLoc(p, card, extra = []) {
      const locs = [...new Set([...this.deployLocs(p, card), ...extra])];
      if (locs.length <= 1) return locs.length ? locs[0] : BASE;
      if (p.agent.human && p.agent.ui.pickLoc) { const l = await p.agent.ui.pickLoc(this, p, card, locs); return locs.includes(l) ? l : BASE; }
      const l = p.agent.playLoc ? p.agent.playLoc(this, p, card, locs) : BASE;
      return locs.includes(l) ? l : BASE;
    }
    tokLoc(p, might, name, count = 1) { return this.pickPlayLoc(p, makeCard({ name: name || "Token", type: "Unit", might, supertype: "Token", tags: name ? [name] : [], text: count > 1 ? `(${count} tokens)` : "" })); }
    token(p, might, name, loc = BASE, ready = false, kw = null) {
      const nm = name || "Token";
      const u = this.spawn(p.idx, makeCard({ name: nm, type: "Unit", might, supertype: "Token", tags: name ? [nm] : [], text: TOKEN_TEXT[nm] || "" }), loc, !(ready || this.unitsOf(p.idx).some((s) => s.prof.tokensReady)));
      if (kw) u.tokenKw = kw;
      for (const s of this.unitsOf(p.idx)) if (s.prof.onToken && s !== u) s.prof.onToken(this, s, u);
      (this._playedQ ||= []).push([p, u, this._inPlayedQ]); // rule 185.2.a: a token is played like a card (Vex - Apathetic, "when you play a unit")
      if (nm === "Sand Soldier" && this.legendsOf(p).some((L) => profile(L).sandWM)) this.weaponmaster(p, u); // Azir - Emperor of the Sands
      const z = !this._zil && this.unitsOf(p.idx).find((s) => s.prof.zilean && s.loc !== BASE && s._zT !== this.turn);
      if (z) { z._zT = this.turn; this._zil = true; try { const c2 = this.token(p, might, name, loc, ready, kw); c2.temporary = u.temporary; this.log(`Zilean: extra copy of ${nm}`, "play", { p: p.idx }); } finally { this._zil = false; } } // "When you play a token unit"
      return u;
    }
    // Play a card without paying its cost (units to loc, gear to base, spells resolve now).
    async playFree(p, card, loc = null, opts = {}) {
      const prof = profile(card);
      if (card.type === "Unit" && loc == null) loc = await this.pickPlayLoc(p, card, opts.extraLocs || []);
      if (loc == null) loc = BASE;
      if (card.type === "Unit") {
        let rdy = opts.ready || prof.enterReady;
        if (!rdy && this.unitsOf(p.idx).some((s) => s.prof.accelAll)) { const ac = { energy: 1, power: 1, domains: card.domains, use: "other" }; if (this.canPay(p, ac) && await this.yes(p, `${card.name}: pay Accelerate so it enters ready?`, true)) { this.pay(p, ac); rdy = true; } } // Rek'Sai - Breacher
        const u = this.spawn(p.idx, card, loc, !rdy);
        (this._playedQ ||= []).push([p, u, this._inPlayedQ]); // played for free is still played
        this.log(`${this.pname(p)} plays ${card.name} for free${loc !== BASE ? " to " + this.battlefields[loc].card.name : ""}`, "play", { card, p: p.idx, loc });
        const save = this._card; this._card = card;
        await this.resolve(p, prof.effects, "play", null, u);
        this._card = save;
        if (loc !== BASE && this.battlefields[loc].controller !== p.idx && this.units.includes(u)) await this.contest(p, loc);
        return u;
      }
      if (card.type === "Gear") { if (prof.deploy) this.battlefields[loc === BASE ? 0 : loc].gear.push({ card, owner: p.idx }); else p.gear.push(card); this.log(`${this.pname(p)} plays ${card.name} for free`, "play", { card, p: p.idx }); const save = this._card; this._card = card; await this.resolve(p, prof.effects, "play", null); this._card = save; return card; }
      if (card.type === "Spell") { this.log(`${this.pname(p)} casts ${card.name} for free`, "spell", { card, p: p.idx }); p.spells = (p.spells || 0) + 1; const save = this._card; this._card = card; let effs = prof.effects; if (prof.modes) { const mi = await p.agent.pickMode(this, p, card); effs = [...effs, ...prof.modes[mi].effects]; } const d0 = (this.deaths || []).length; await this.resolve(p, effs, "play", opts.target || null); this._card = save; if (!opts.noTrash) p.trash.push(card); await this.cleanup(); if ((this.deaths || []).length > d0) await this.spellKilled(p); return card; } // a spell played by another effect (Fizz) is still your spell
      return null;
    }
    takeControl(p, u, { exhaust = false, recall = false } = {}) { if (!u) return; u.owner = p.idx; u.pl = p; if (exhaust) u.exhausted = true; if (recall) u.loc = BASE; this.log(`${this.pname(p)} takes control of ${u.card.name}`, "play", { p: p.idx }); }
    // Two units deal damage equal to their Might to each other.
    duel(a, b) { if (!a || !b) return; const ma = a.might, mb = b.might; this.dmg(b, ma); this.dmg(a, mb); this.log(`${a.card.name} and ${b.card.name} deal damage to each other`, "combat"); }
    gainGold(p, ready) {
      const c = makeCard({ name: "Gold", type: "Gear", supertype: "Token", text: "Kill this, {T}: [Reaction] — [Add] {Rainbow}." });
      p.gear.push(c);
      if (!ready) p.gearExh.set(c, 1);
      this.log(`${this.pname(p)} gets a Gold token${ready ? "" : " (exhausted)"}`, "play", { p: p.idx });
    }
    showCands(p, card) {
      const w = profile(card).showOff;
      if (!w) return [];
      return [...p.hand, ...(p.championZone ? [p.championZone] : [])].filter((c) => c !== card && (!w.type || c.type === w.type)
        && (!w.kw || profile(c).hidden) && (w.minE == null || c.energy >= w.minE)
        && (!w.tag || (c.tags || []).some((t) => t.toLowerCase() === w.tag || t.toLowerCase() + "s" === w.tag) || c.name.toLowerCase().includes(w.tag)));
    }
    // Burn N: the top N cards of the Main Deck go to the trash; an empty deck burns out first (rule 431).
    burn(p, k) {
      let n = 0;
      for (let i = 0; i < k; i++) {
        if (!p.library.length) { this.burnOut(p); if (!p.library.length) break; }
        this._fromDeck = true; p.trash.push(p.library.pop()); this._fromDeck = false; n++;
      }
      this.log(`${this.pname(p)} burns ${n} ${n === 1 ? "card" : "cards"} from the deck (Burn)`, "play", { p: p.idx });
    }
    // Equip: pay the Equip cost and attach the gear to a unit you control (rule 818.1.c.2).
    canEquip(p, card) {
      const prof = profile(card);
      if (prof.equip == null || !p.gear.includes(card) || !this.unitsOf(p.idx).length) return false;
      if (prof.equipExtra && !prof.equipExtra.ok(this, p)) return false;
      const [e, pw] = prof.equipCost || [0, 0];
      return this.canPay(p, { ...card, energy: e, power: pw });
    }
    async equip(p, card, holder = null) {
      const prof = profile(card), [e, pw] = prof.equipCost || [0, 0];
      if (prof.equipExtra && !prof.equipExtra.ok(this, p)) return;
      holder = holder && holder.owner === p.idx && this.units.includes(holder) ? holder : this.unitsOf(p.idx).sort((a, b) => b.might - a.might)[0];
      if (!holder) return;
      this.pay(p, { ...card, energy: e, power: pw });
      if (prof.equipExtra) await prof.equipExtra.pay(this, p, holder);
      this.attach(p, card, holder, "Equip");
      await this.cleanup();
    }
    attach(p, card, holder, why) {
      p.gear.splice(p.gear.indexOf(card), 1);
      p.gearExh.set(card, Math.min(p.gearExh.get(card) || 0, p.gear.filter((x) => x === card).length));
      holder.gear += profile(card).equip; (holder.equipment ||= []).push(card); (holder.attT ||= new Map()).set(card, this.turn);
      if (holder.prof.onAttach || profile(card).onAttachSelf) (this._attachQ ||= []).push([holder, card]);
      this.log(`${this.pname(p)} attaches ${card.name} to ${holder.card.name} (${why})`, "play", { card, p: p.idx });
    }
    // Weaponmaster (rule 821): as it is played, you may attach an Equipment you control, paying its Equip cost minus [A].
    weaponCost(card) { const [e, pw] = profile(card).equipCost || [0, 0]; return { ...card, energy: e, power: Math.max(0, pw - 1) }; }
    weaponOptions(p) { return [...new Set(p.gear)].filter((c) => profile(c).equip != null && this.canPay(p, this.weaponCost(c))); }
    weaponmaster(p, u, choice) {
      if (choice === undefined && p.agent.human) { (this._wmQ ||= []).push([p, u]); return; } // a person picks the Equipment (or none) at the next cleanup
      const opts = this.weaponOptions(p);
      const c = choice === false ? null : choice !== undefined ? (opts.includes(choice) ? choice : null) : maxBy(opts, (x) => profile(x).equip);
      if (!c) return;
      this.pay(p, this.weaponCost(c));
      this.attach(p, c, u, "Weaponmaster");
    }
    // Empower (rules 441, 827): pay the cost, the unit gets the Empowered status (kept until it leaves the board).
    // SIMPLIFIED: used like Equip, in your own main phase; non-resource costs other than {T} are not modelled.
    empowerCost(u) { const c = this.empowerCost0(u); if (!c || u.loc === BASE) return c; const f = profile(this.battlefields[u.loc].card).bfEmpCut; return f ? f(this, this.battlefields[u.loc], u, c) : c; }
    empowerCost0(u) { const e = u.prof.empower, alt = u.prof.empowerAlt; if (e && alt && !this.canPay(this.players[u.owner], { name: u.card.name, energy: e.energy, power: e.power, domains: e.domains })) return { name: u.card.name, ...alt }; return e ? { name: u.card.name, energy: Math.max(0, e.energy - (u.prof.empowerCut ? u.prof.empowerCut(this, this.players[u.owner], u) : 0)), power: e.power, domains: e.domains } : null; }
    canEmpower(p, u) {
      const e = u && u.prof.empower;
      if (!e || (u.empowered && (u.empN || 1) >= (u.prof.empMax || 1)) || u.owner !== p.idx || !this.units.includes(u) || (e.exhaust && u.exhausted)) return false;
      if (e.killCost && !this.unitsOf(p.idx).some((x) => x !== u)) return false;
      if (e.discardSpell && !p.hand.some((c) => c.type === "Spell")) return false;
      if (e.discardAny && !p.hand.length) return false;
      return this.canPay(p, this.empowerCost(u));
    }
    async empower(p, u) {
      if (!this.canEmpower(p, u)) return false;
      this.pay(p, this.empowerCost(u));
      if (u.prof.empower.exhaust) u.exhausted = true;
      if (u.prof.empower.killCost) this.killU(await this.choose(p, this.unitsOf(p.idx).filter((x) => x !== u), { score: (x) => -(x.might * 10 + x.card.energy), label: "Empower: kill one of your units" }));
      if (u.prof.empower.discardSpell || u.prof.empower.discardAny) { const sp = p.hand.filter((c) => u.prof.empower.discardAny || c.type === "Spell"); const [c] = await this.pickCards(p, sp, { min: 1, max: 1, title: "Empower: discard a spell", def: [[...sp].sort((a, b) => a.energy - b.energy)[0]] }); if (c) { p.hand.splice(p.hand.indexOf(c), 1); p.trash.push(c); await this.discarded(p, c); await this.afterDiscard(p); } }
      u.empowered = true; u.empN = (u.empN || 0) + 1;
      this.log(`${this.pname(p)} empowers ${u.card.name} (Empower) → ${u.might}`, "play", { card: u.card, p: p.idx });
      await this.resolve(p, u.prof.effects, "empowered", null, u);
      await this.fireLG(p, "youempower", { unit: u });
      await this.cleanup();
      return true;
    }
    spawn(owner, card, loc, exhausted = true) { if (this.players[owner].readyTurn === this.turn || this.units.some((x) => x.prof.othersReady || (x.prof.othersReadyMine && x.owner === owner))) exhausted = false; const u = mkUnit(card, owner, loc, exhausted, ++this.uid, this.players[owner]); u.playedTurn = this.turn; this.units.push(u); return u; }
    async resolve(p, effects, trigger, target = null, source = null) {
      // Rule 383.3: a triggered ability goes on the chain, where both players may respond (Reactions) before it resolves.
      // Spells and activated abilities have their own window; [Add] abilities (Seals) never use the chain.
      if (!this._resolving && !["play", "playbf", "act"].includes(trigger)) this._deflected = new Set(); // a new triggered ability pays its own Deflect
      if (!this._resolving && !NO_CHAIN_TRIG.has(trigger) && (trigger !== "play" || (source && source.uid != null) || (this._card && this._card.type === "Gear"))) {
        const live = effects.filter((e) => e.trigger === trigger && e.kind !== "add" && (!e.cond || this.condOk(e.cond, p.idx, source)));
        if (live.length) {
          const card = (source && source.card) || this._card || null;
          if (!target && !p.agent.human) { // the bot names its target as the trigger goes on the chain, so the person sees it before answering
            const e0 = live.find((e) => HARMFUL.includes(e.kind) && !e.here && e.side !== "any" && !e.itLoc);
            if (e0 && this._restrictLoc == null) { const cs = this.unitsOf(this.opp(p.idx)).filter((u) => !u.untgt && locOkE(e0, u) && this.tgtOk(p, e0, u, source) && !((e0.kind === "recall" || (e0.kind === "move_enemy" && e0.fromBf)) && u.loc === BASE)); const d0 = p.agent.enemyTarget(this, p, e0); target = cs.includes(d0) ? d0 : maxBy(cs, (u) => u.might * 10 + u.card.energy); }
          }
          if (!target && card && !p.agent.human) target = await this.probeTarget(p, (g2, p2, map) => { const s2 = source ? map.get(source) : null; g2._card = map.get(card) || card; return g2.resolve(p2, effects, trigger, null, s2 && g2.units.includes(s2) ? s2 : null); });
          if (card) {
            const item = { kind: "trigger", card, p: p.idx, target, trig: trigger, effs: live };
            const sc = this._card; await this.respondWindow(p, item); this._card = sc;
            if (item.countered) { this.log(`${card.name}: the triggered ability is countered`, "play", { p: p.idx }); return; }
          }
        }
      }
      const actor0 = this._actor; this._actor = p.idx; this._resolving = (this._resolving || 0) + 1;
      try { await this.resolve0(p, effects, trigger, target, source);
        if (source && source.uid != null && !["play", "playbf", "act"].includes(trigger) && (source.equipment || []).some((c) => profile(c).copyText) && effects === source.prof.effects && effects.some((e) => e.trigger === trigger)) await this.resolve0(p, effects, trigger, target, source); // Svellsongur copies the text
      } finally { this._actor = actor0; this._resolving--; }
      if (!this._resolving && !this._holdC) await this.flushContest(); // an effect resolves fully (all its moves) before any combat / showdown starts
    }
    // Battlefields that became contested while an effect or a showdown was resolving.
    async flushContest() {
      while (this.pendingContest && this.pendingContest.length && this.showdownLoc == null && this.combatLoc == null && !this._resolving && !this._holdC) {
        const [pi, d] = this.pendingContest.shift();
        if (this.unitsAt(d).some((u) => u.owner === pi)) await this.contest(this.players[pi], d);
      }
    }
    async resolve0(p, effects, trigger, target = null, source = null) {
      const o = this.opp(p.idx);
      if ((this._resolving || 0) <= 1) this._itU = null;
      let dmgPicked = false; // "Deal 3 to a unit. / Deal 3 to a unit." (Falling Star): every hit chooses again, the same unit or another
      for (const e of effects) {
        if (e.trigger !== trigger) continue;
        if (e.legion && !this._legion) continue;
        if (e.paid && !this._paid) continue;
        if (e.cond && !this.condOk(e.cond, p.idx, source)) continue;
        const harmful = HARMFUL.includes(e.kind);
        const anyS = e.side === "any";
        let t = target && this.units.includes(target) && (anyS || (target.owner !== p.idx) === harmful) && !(e.notSelf && target === source) ? target : null;
        if (t && (!locOkE(e, t) || !this.tgtOk(p, e, t, source))) t = null; // "a unit at a battlefield" never takes a unit in base (and the reverse)
        if (e.kind === "damage" && dmgPicked) t = null;
        if (e.it && this._itU && this.units.includes(this._itU)) t = this._itU;
        if (e.kind === "damage") dmgPicked = true;
        if (e.kind === "script") { // the script chooses (and asks) for itself
          const tt = target && this.units.includes(target) ? target : null;
          await e.run(this, p, { t: tt, src: source && this.units.includes(source) ? source : source, card: this._card || (source && source.card) || null, trigger, paid: this._paid, shown: this._shown, legion: this._legion, item: this._item, hidden: this._fromHidden });
          continue;
        }
        const hereLoc = e.here && source ? source.loc : this._restrictLoc != null ? this._restrictLoc : null;
        const needsTgt = harmful || ["buff", "pump", "ready_unit", "move_friend"].includes(e.kind) || (e.kind === "grant" && ["friendly", "other"].includes(e.who)); // "me" / XP / draw choose nobody
        if (hereLoc !== null && needsTgt) {
          // Restricted to units at one location ("here", or the battlefield a hidden card was played from, rule 811.1.d.2).
          const near = (anyS ? this.unitsAt(hereLoc) : this.unitsOf(harmful ? o : p.idx, hereLoc)).filter((u) => !harmful || u !== source);
          if (!near.includes(t)) t = null;
          if (!t && near.length) {
            const k = e.kind === "damage" ? near.filter((u) => u.lethal <= e.amount) : [];
            t = await this.pickTarget(p, e, source, near, maxBy(k.length ? k : near, (u) => u.might * 10 + u.card.energy));
          }
          if (!t) continue;
        }
        if (harmful && !t) {
          const noDefl = !this.canPay(p, { energy: 0, power: 1, domains: [] });
          const cs = (anyS ? this.units : this.unitsOf(o)).filter((u) => !(u.owner !== p.idx && noDefl && u.deflect) && !(u.owner !== p.idx && u.untgt) && !((e.kind === "recall" || (e.kind === "move_enemy" && e.fromBf)) && u.loc === BASE) && !(["recall", "move_enemy"].includes(e.kind) && u.prof.noEnemyMove) && !(e.kind === "move_enemy" && u.noMove)); // "to its base": a unit at a battlefield
          const d0 = p.agent.enemyTarget(this, p, e), foes = cs.filter((u) => u.owner !== p.idx && this.tgtOk(p, e, u, source));
          t = await this.pickTarget(p, e, source, cs, foes.includes(d0) ? d0 : maxBy(foes, (u) => u.might * 10 + u.card.energy)); // a bot never aims harm at its own units by default
        }
        // Deflect (rule 812): an opponent's spell or ability that chooses this unit costs 1 more Power of any domain.
        if (t && harmful && t.owner !== p.idx && t.deflect && !(t.loc !== BASE && profile(this.battlefields[t.loc].card).bfNoDeflect) && !(this._deflected || new Set()).has(t)) { // any spell or ability, triggered ones included
          const extra = { name: "Deflect", energy: 0, power: 1, domains: [] };
          if (this.canPay(p, extra)) { this.pay(p, extra); (this._deflected ||= new Set()).add(t); this.log(`${this.pname(p)} pays 1 Power for Deflect (${t.card.name})`, "play", { p: p.idx }); }
          else {
            const alt = this.unitsOf(o, hereLoc !== null ? hereLoc : undefined).filter((u) => !u.deflect);
            t = alt.length ? maxBy(alt, (u) => u.might * 10 + u.card.energy) : null;
            if (!t) continue;
          }
        }
        if (e.kind === "move_friend" && !(t && t.owner === p.idx)) t = await this.pickTarget(p, e, source, this.unitsOf(p.idx), p.agent.moveUnit(this, p));
        if (e.kind === "ready_unit" && !t) { const c = (anyS ? this.units : this.unitsOf(p.idx)).filter((u) => u.exhausted && u !== source); t = await this.pickTarget(p, e, source, c, [...c].sort((a, b) => b.might - a.might)[0] || null); }
        if (["buff", "pump"].includes(e.kind) && !t) t = await this.pickTarget(p, e, source, anyS ? this.units : this.unitsOf(p.idx), source && e.kind === "buff" && !source.buffed ? source : p.agent.friendlyTarget(this, p, e));
        if (e.kind === "grant" && ["friendly", "other"].includes(e.who) && !(t && t.owner === p.idx)) t = await this.pickTarget(p, e, source, this.unitsOf(p.idx).filter((u) => e.who !== "other" || u !== source), p.agent.friendlyTarget(this, p, { kind: "pump" }));
        if (t && e.kind !== "token") this._itU = t;
        if (t && t.prof.harmSwap && t.prof.harmSwap(this, t) && ["stun", "debuff", "bounce"].includes(e.kind) && t.owner !== p.idx) { t.temp += 3; this.log(`${t.card.name} gets +3 Might instead of the effect`, "play"); continue; }
        switch (e.kind) {
          case "damage": if (t) this.dmg(t, e.alt && this.condOk(e.alt.cond, p.idx, source) ? e.alt.amount : e.amount); break;
          case "_unused_damage": if (t) t.damage += e.alt && this.condOk(e.alt.cond, p.idx, source) ? e.alt.amount : e.amount; break;
          case "damage_all_enemy": this.unitsOf(o).forEach((u) => (u.damage += e.amount)); break;
          case "kill": if (t) t.damage += 1e4; break;
          case "stun": if (t) t.stunned = true; break;
          case "debuff": if (t) await this.reduceMight(t, e.min != null ? Math.max(0, Math.min(e.amount, t.might - e.min)) : e.amount, p.idx); break; // rule 143.2.b: Might can drop to 0 (or below, treated as 0)
          case "damage_all": this.units.filter((u) => u.loc !== BASE).forEach((u) => (u.damage += e.amount)); break;
          case "pump_all": this.unitsOf(p.idx).forEach((u) => (u.temp += e.amount)); break;
          case "ready_unit": if (t) t.exhausted = false; break;
          case "discard": for (let i = 0; i < e.amount && p.hand.length; i++) {
            // The player chooses; a bot (or a choice that is no longer in hand) discards the cheapest card.
            const pick = (this._discard || []).find((x) => p.hand.includes(x));
            if (pick) this._discard.splice(this._discard.indexOf(pick), 1);
            const cheap = [...p.hand].sort((a, b) => (a.energy + a.power) - (b.energy + b.power))[0];
            // A triggered "discard N" (e.g. Traveling Merchant when it moves): the person picks the card.
            const c = pick || (p.agent.human && p.hand.length > 1 ? ((await this.pickCards(p, [...p.hand], { min: 1, max: 1, title: `${source ? source.card.name + ": d" : "D"}iscard a card`, def: [cheap] }))[0] || cheap) : cheap);
            p.hand.splice(p.hand.indexOf(c), 1); p.trash.push(c); this.log(`${this.pname(p)} discards ${c.name}${source ? " (" + source.card.name + ")" : ""}`, "play", { p: p.idx }); await this.discarded(p, c); } if (e.amount > 0) await this.afterDiscard(p); break;
          case "draw": this.draw(p, e.amount); if (e.trigger !== "play" && source) this.log(`${this.pname(p)} draws ${e.amount} (${source.card.name})`, "play", { p: p.idx }); break;
          case "buff": if (t) t.buffed = true; break;
          case "pump": if (t) t.temp += e.amount; break;
          case "channel": { const before = p.runes.length; this.channel(p, e.amount); if (e.exhausted) p.runes.slice(before).forEach((r) => (r.exhausted = true)); break; }
          case "token": {
            const nm = e.tname ? e.tname.replace(/\b\w/g, (x) => x.toUpperCase()) : "Token";
            // Rule 185.2.a: a token is played like a card, so unless the text names the place, its controller picks
            // their base or a battlefield they control.
            const at = e.here && source && this.units.includes(source) ? source.loc : e.there && source && source._from != null ? source._from : e.base ? BASE : await this.tokLoc(p, e.amount, nm, e.count || 1);
            for (let i = 0; i < (e.count || 1); i++) {
              const tu = this.spawn(p.idx, makeCard({ name: nm, type: "Unit", might: e.amount, supertype: "Token", tags: e.tname ? [nm] : [], text: e.tkw === "temporary" ? "[Temporary]" : TOKEN_TEXT[nm] || "" }), at, !e.ready);
              if (e.tkw && e.tkw !== "temporary") tu.tokenKw = { [e.tkw]: e.tkwn || (["assault", "shield"].includes(e.tkw) ? 1 : true) };
              this._itU = tu;
            }
            break;
          }
          case "grant": {
            let who = [];
            const mine = this.unitsOf(p.idx);
            if (e.who === "self") who = source && this.units.includes(source) ? [source] : [];
            else if (e.who === "all" || e.who === "allother") who = mine.filter((u) => (e.who === "all" || u !== source) && (hereLoc === null || u.loc === hereLoc));
            else if (e.who === "tag") who = mine.filter((u) => uTags(u).some((x) => x.toLowerCase() === e.tag || x.toLowerCase() + "s" === e.tag));
            else if (e.who === "two") { who = [...mine].sort((a, b) => b.might - a.might).slice(0, 2); if (p.agent.human && mine.length > 2) { who = []; let left = [...mine]; for (let i = 0; i < 2; i++) { const u = await this.choose(p, left, { label: "give " + (e.amount ? "+" + e.amount + " Might" : "this") }); if (!u) break; who.push(u); left = left.filter((x) => x !== u); } } }
            else { const c = t && t.owner === p.idx ? t : null; if (c && !(e.who === "other" && c === source)) who = [c]; }
            for (const u of who) { u.temp += e.amount; Object.assign(u.tk, e.kws); }
            break;
          }
          case "point": if (!this.canScore(p)) break; p.points++; this.log(`${this.pname(p)} gains 1 point from a card effect → ${p.points}`, "score", { p: p.idx }); this.checkWin(); break;
          case "kill_gear": {
            // "Kill a gear": any gear (yours too: base, attached Equipment, Deploy gear); "an enemy gear": the opponent's only.
            const cand = [...new Set(e.enemy ? this.allGear(o) : this.allGear())];
            if (!cand.length) break;
            const mineG = this.allGear(p.idx), foeG = cand.filter((c) => !mineG.includes(c));
            const def = maxBy(foeG.length ? foeG : cand, (c) => (mineG.includes(c) ? -100 : 0) + (c.isToken ? -5 : 0) + c.energy + c.power);
            const [g] = p.agent.human && cand.length > 1 ? await this.pickCards(p, cand, { min: 1, max: 1, title: e.enemy ? "Kill an enemy gear" : "Kill a gear (yours or an enemy's)" }) : [def];
            if (!g) break;
            const ow = this.gearOwner(g); this._itGearOwner = ow;
            await this.killGear(g);
            break;
          }
          case "recover": {
            const rc = p.trash.filter((x) => e.what === "card" || x.type.toLowerCase() === e.what), d0 = maxBy(rc, (x) => x.energy + x.power + x.might);
            const [c] = p.agent.human && new Set(rc).size > 1 ? await this.pickCards(p, [...new Set(rc)], { min: 1, max: 1, title: `Return a ${e.what === "card" ? "card" : e.what} from your trash to your hand` }) : [d0];
            if (c) { p.trash.splice(p.trash.lastIndexOf(c), 1); p.hand.push(c); this.log(`${this.pname(p)} recovers ${c.name} from the trash`, "play", { p: p.idx }); }
            break;
          }
          case "damage_multi": { // "up to N units": each one chosen in turn
            const pool = this.unitsOf(o, hereLoc !== null ? hereLoc : undefined).filter((u) => !u.deflect);
            const picks = t ? [t] : [];
            while (picks.length < e.count) {
              const rest = pool.filter((u) => !picks.includes(u));
              const def = [...rest].sort((a, b) => a.lethal - b.lethal)[0] || null;
              const u = p.agent.human ? (rest.length ? await p.agent.ui.pickUnit(this, p, rest, e, source, true) : null) : def;
              if (!u) break;
              picks.push(u);
            }
            picks.forEach((u) => (u.damage += e.amount));
            break;
          }
          case "move_enemy": { // "Move an enemy unit": to its base or to a battlefield (the mover chooses)
            if (!t) break;
            let dest = await p.agent.enemyDest(this, p, t);
            if ((dest == null || dest === t.loc) && !e.may) dest = this.forcedDest(t, p, true);
            if (dest != null && dest !== t.loc) { await this.moveBy(this.players[t.owner], t, dest); await this.enemyMoved(p, t); }
            break;
          }
          case "maypay": { // "you may pay X (to / if you do) Y": the player decides while it resolves
            const c = { name: "", energy: e.cost.energy, power: e.cost.power, domains: e.cost.domains };
            if (this.canPay(p, c) && await p.agent.mayPay(this, p, c, e.effects, trigger, source)) {
              this.pay(p, c);
              this.log(`${this.pname(p)} pays ${c.energy ? c.energy + " Energy" : ""}${c.energy && c.power ? " + " : ""}${c.power ? c.power + " Power" : ""}${source ? " (" + source.card.name + ")" : ""}`, "play", { p: p.idx });
              await this.resolve(p, e.effects, trigger, target, source);
            }
            break;
          }
          case "move_friend": {
            const u = t && t.owner === p.idx ? t : null;
            if (!u) break;
            let dest = this._dest != null && this._dest !== u.loc ? this._dest : await p.agent.moveDest(this, p, u);
            if ((dest == null || dest === u.loc) && !e.may) dest = this.forcedDest(u, p, false);
            if (dest != null && dest !== u.loc) await this.moveBy(p, u, dest);
            break;
          }
          case "recall_friend": {
            let ms = this.unitsOf(p.idx).filter((u) => u.loc !== BASE).sort((a, b) => (b.damage / b.might) - (a.damage / a.might)).slice(0, e.amount);
            if (p.agent.human) { ms = []; let left = this.unitsOf(p.idx).filter((u) => u.loc !== BASE); for (let i = 0; i < e.amount && left.length; i++) { const u = await this.choose(p, left, { optional: true, label: "recall to base" }); if (!u) break; ms.push(u); left = left.filter((x) => x !== u); } }
            ms.forEach((u) => (u.loc = BASE));
            break;
          }
          case "gold": { const q = e.who === "opp" ? this.players[o] : p; for (let i = 0; i < e.amount; i++) this.gainGold(q, e.ready); break; }
          case "ready_runes": p.runes.filter((r) => r.exhausted).slice(0, e.amount).forEach((r) => (r.exhausted = false)); break;
          case "opp_draw": { const prev = effects[effects.indexOf(e) - 1]; this.draw(prev && prev.kind === "kill_gear" && this._itGearOwner != null ? this.players[this._itGearOwner] : t ? this.players[t.owner] : this.players[o], e.amount); break; }
          case "add": p.pool.push(...this.addTokens(e)); this.log(`${this.pname(p)} adds to the pool: ${e.amount ? e.amount + " Energy" : ""}${e.amount && (e.power || []).length ? " + " : ""}${(e.power || []).length ? e.power.length + " Power" : ""}`, "play", { p: p.idx }); break;
          case "burn": {
            const who = e.who === "self" ? p : e.who === "opp" ? this.players[o] : this.players[(await p.agent.burnWho(this, p, e.amount)) ? o : p.idx];
            this.burn(who, e.amount);
            break;
          }
          case "counter": {
            const it = [...this.counterTargets(p, e)].pop();
            if (!it) break;
            const q = this.players[it.p];
            if (e.tax) { // "unless its controller pays N"
              const c = { name: "", energy: e.tax, power: 0, domains: [], use: "other" };
              if (this.canPay(q, c) && await q.agent.mayPay(this, q, c, [], "tax", null)) { this.pay(q, c); this.log(`${this.pname(q)} pays ${e.tax} Energy so ${it.card.name} is not countered`, "spell", { p: q.idx }); break; }
            }
            it.countered = true; this._lastCountered = it;
            this.log(`${this.pname(p)} counters ${it.card.name}`, "spell", { card: it.card, p: p.idx });
            break;
          }
          case "counter_hand": if (this._lastCountered) this._lastCountered.toHand = true; break;
          case "silence": if (this._lastCountered) this.players[this._lastCountered.p].noSpells = this.turn; break;
          case "ready_self": if (source && this.units.includes(source)) source.exhausted = false; break;
          case "buff_self": if (source && this.units.includes(source)) source.buffed = true; break;
          case "bounce": if (t) { this.units.splice(this.units.indexOf(t), 1); if (!t.card.isToken) this.players[t.owner].hand.push(t.card._orig || t.card); } break;
          case "recall": if (t) t.loc = BASE; break;
          case "xp": p.xp += e.amount; this.log(`${this.pname(p)} gains ${e.amount} XP (total ${p.xp})`, "play", { p: p.idx }); break;
          case "predict": { // rule 436: look at the top N, recycle any number of them (the player chooses).
            const k = Math.min(e.amount, p.library.length);
            if (!k) break;
            const top = p.library.slice(p.library.length - k).reverse(), pick = await p.agent.predict(this, p, top); this.sawTop(p, top);
            p.library.splice(p.library.length - k, k);
            const rec = top.filter((c, i) => pick.includes(i));
            p.library.unshift(...rec); p.library.push(...top.filter((c, i) => !pick.includes(i)).reverse());
            this.log(`${this.pname(p)} predicts (Predict ${k})${rec.length ? `, puts ${rec.length} on the bottom` : ""}`, "play", { p: p.idx });
            break;
          }
        }
      }
    }
    // Who an effect chooses when the play did not name a target: the bot's pick, or the person is asked.
    // Can this effect (controlled by p) choose unit u? Location words in the text, and Deflect (rule 809): an enemy unit with
    // Deflect can be chosen by your spells and abilities (triggered ones too) only if you can pay 1 more Power.
    tgtOk(p, e, u, source) {
      if (!u) return false;
      if (e && e.movedTF && !(source && u.loc !== BASE && (u.loc === source.loc || u.loc === source._from))) return false; // "at a battlefield I moved to or from"
      if (e && e.itLoc && !(this._itU && this.units.includes(this._itU) && u.loc === this._itU.loc)) return false; // "at its location"
      if (u.owner !== p.idx && u.deflect && !(this._deflected || new Set()).has(u) && !(u.loc !== BASE && profile(this.battlefields[u.loc].card).bfNoDeflect)
        && !this.canPay(p, { energy: 0, power: 1, domains: [] })) return false;
      return true;
    }
    // A mandatory move with no preferred destination: still goes somewhere legal (base first for an enemy at a battlefield).
    forcedDest(u, p, enemy) {
      const noBase = u.prof.noBase || this.units.some((m) => m.prof.noBaseAll) || (u.loc !== BASE && profile(this.battlefields[u.loc].card).bfNoBase);
      const bfs = this.battlefields.filter((b) => b.idx !== u.loc).sort((a, b) => (enemy ? this.unitsOf(p.idx, b.idx).length - this.unitsOf(p.idx, a.idx).length : this.unitsAt(a.idx).filter((x) => x.owner !== p.idx).length - this.unitsAt(b.idx).filter((x) => x.owner !== p.idx).length));
      if (u.loc !== BASE && !noBase && (enemy || !bfs.length)) return BASE;
      return bfs.length ? bfs[0].idx : u.loc !== BASE && !noBase ? BASE : null;
    }
    async pickTarget(p, e, source, cands, def) {
      if (e) { const n0 = cands.length; cands = cands.filter((u) => this.tgtOk(p, e, u, source)); if (cands.length !== n0 && def && !cands.includes(def)) def = cands.length ? maxBy(cands, (u) => u.might * 10 + u.card.energy) : null; }
      if (e && (e.atBf || e.inBase)) { cands = cands.filter((u) => locOkE(e, u)); if (def && !cands.includes(def)) def = cands.length ? maxBy(cands, (u) => u.might * 10 + u.card.energy) : null; }
      if (e && e.notSelf && source) { cands = cands.filter((u) => u !== source); if (def === source || (def && !cands.includes(def))) def = cands.length ? maxBy(cands, (u) => u.might * 10 + u.card.energy) : null; }
      if (!cands.length) return null;
      if (!p.agent.human) { // mandatory text (no "may") must choose a legal target when one exists
        if (this._lockT && this._lockT.pi === p.idx && cands.includes(this._lockT.u)) { const u = this._lockT.u; this._lockT = null; return u; }
        if (def || (e && e.may)) return def;
        const harm = e && HARMFUL.includes(e.kind), foes = cands.filter((u) => u.owner !== p.idx);
        return harm ? (foes.length ? maxBy(foes, (u) => u.might * 10 + u.card.energy) : maxBy(cands, (u) => -(u.might * 10 + u.card.energy))) : maxBy(cands, (u) => (u.owner === p.idx ? 100 : 0) + u.might);
      }
      const r = cands.length === 1 && !(e && e.may) ? cands[0] : await p.agent.ui.pickUnit(this, p, cands, e, source, !!(e && e.may));
      return r;
    }
    condOk(c, pi, u = null) {
      const p = this.players[pi], mine = this.unitsOf(pi).filter((x) => x !== u), en = this.unitsOf(this.opp(pi));
      const hasTag = (x, tg) => uTags(x).some((t) => t.toLowerCase() === tg || t.toLowerCase() + "s" === tg) || x.card.name.toLowerCase().includes(tg);
      switch (c.k) {
        case "tag": return mine.some((x) => hasTag(x, c.tag)) || (!c.other && p.gear.some((g) => (g.tags || []).some((t) => t.toLowerCase() === c.tag)));
        case "nounits": return !mine.length;
        case "otherunit": return mine.length > 0;
        case "basecount": return mine.filter((x) => x.loc === BASE).length >= c.n;
        case "gearcount": return p.gear.length >= c.n;
        case "handmax": return p.hand.length <= c.n;
        case "runes": return p.runes.length >= c.n;
        case "died": return (this.deaths || []).some((d) => c.side === "any" || (c.side === "mine") === (d === pi));
        case "notmyturn": return this.active !== pi;
        case "myturn": return this.active === pi;
        case "buffed": return !!(u && u.buffed);
        case "empowered": return !!(u && u.empowered);
        case "shown": return !!this._shown;
        case "atbf": return !!(u && u.loc !== BASE);
        case "script": return !!c.f(this, pi, u);
        case "stunnedenemy": return en.some((x) => x.stunned);
        case "facedown": return this.battlefields.some((b) => b.hidden && b.hidden.owner === pi);
        case "enemyalone": return u ? this.unitsAt(u.loc).filter((x) => x.owner !== pi).length === 1 : en.some((x) => this.unitsAt(x.loc).filter((y) => y.owner !== pi).length === 1);
      }
      return false;
    }
    // A move made by an effect: the unit is not exhausted. Entering an enemy-held battlefield starts a combat.
    async moveBy(p, u, dest) {
      u._from = u.loc; u.loc = dest;
      await this.onMove(p, [u], dest);
      if (dest === BASE) { this.log(`${u.card.name} returns to base`, "move"); return; }
      const bf = this.battlefields[dest];
      this.log(`${this.pname(p)} moves ${u} to ${bf.card.name}`, "move");
      await this.contest(p, dest); // combat (with its showdown) or control; during a showdown it waits until that ends
    }
    // Triggered abilities of a player's units and gear for an event ("cast_spell", "allydies", ...).
    legendsOf(p) { return [p.deck.legend, ...this.unitsOf(p.idx).filter((u) => u.neekoLeg).map((u) => u.neekoLeg)].filter(Boolean); }
    legReady(p, L) { return L === p.deck.legend ? !p.legendExh : !(p.xLegExh || new Set()).has(L); }
    legExhaust(p, L, v = true) { if (L === p.deck.legend) p.legendExh = v; else { p.xLegExh ||= new Set(); if (v) p.xLegExh.add(L); else p.xLegExh.delete(L); } }
    legEmp(p, L) { return !!(p.legEmpS && p.legEmpS.has(L)); }
    setLegEmp(p, L, v) { p.legEmpS ||= new Set(); if (v) p.legEmpS.add(L); else p.legEmpS.delete(L); this.log(`${L.name} ${v ? "is empowered" : "loses Empowered"}`, "play", { p: p.idx }); }
    // Legend (and base gear) triggers for events that fire() doesn't cover: conquer/hold, stun, choose, empower...
    async fireLG(p, trig, ev = {}) {
      const sv = this._ev; this._ev = ev;
      try {
        for (const L of this.legendsOf(p)) if (profile(L).effects.some((e) => e.trigger === trig)) { const sc = this._card; this._card = L; try { await this.resolve(p, profile(L).effects, trig); } finally { this._card = sc; } }
        for (const c of [...new Set(p.gear)]) if (profile(c).effects.some((e) => e.trigger === trig && e.kind === "script")) { const sc = this._card; this._card = c; try { await this.resolve(p, profile(c).effects.filter((e) => e.kind === "script"), trig); } finally { this._card = sc; } }
      } finally { this._ev = sv; }
    }
    async fire(p, trig, exclude = null) {
      for (const u of this.unitsOf(p.idx)) if (u !== exclude && u.prof.effects.some((e) => e.trigger === trig)) await this.resolve(p, u.prof.effects, trig, null, u);
      for (const c of [...new Set(p.gear)]) if (profile(c).effects.some((e) => e.trigger === trig)) { const sc = this._card; this._card = c; try { await this.resolve(p, profile(c).effects, trig); } finally { this._card = sc; } }
      for (const b of this.battlefields) for (const dg of [...b.gear]) if (dg.owner === p.idx && profile(dg.card).effects.some((e) => e.trigger === trig && e.kind === "script")) { const sc = this._card, sr = this._restrictLoc; this._card = dg.card; this._restrictLoc = b.idx; try { await this.resolve(p, profile(dg.card).effects, trig); } finally { this._card = sc; this._restrictLoc = sr; } }
      for (const L of this.legendsOf(p)) // the legend's own triggered abilities (+ Neeko's extra legend)
        if (profile(L).effects.some((e) => e.trigger === trig)) { const sc = this._card; this._card = L; try { await this.resolve(p, profile(L).effects, trig); } finally { this._card = sc; } }
      for (const b of this.battlefields) if (b.controller === p.idx && profile(b.card).effects.some((e) => e.trigger === trig)) { this._restrictLoc = b.idx; await this.resolve(p, profile(b.card).effects, trig); this._restrictLoc = null; }
    }
    // "When I move" / "When I move to a battlefield" / "The first time I move each turn".
    async onMove(p, units, dest) {
      for (const u of units) {
        u.moves++;
        const ev = ["move", ...(dest !== BASE ? ["moveto"] : []), ...(u.moves === 1 ? ["firstmove"] : []), ...(u.moves === 2 ? ["secondmove"] : []), ...(u.moves === 3 ? ["thirdmove"] : [])];
        for (const tr of ev) if (u.prof.effects.some((e) => e.trigger === tr)) await this.resolve(p, u.prof.effects, tr, null, u);
      }
    }
    async killDead(inCombat = false) {
      let any = false;
      for (const u of withBMemo(() => this.units.filter((x) => x.damage >= Math.max(1, x.might)))) {
        if (u.prof.wouldDie && await u.prof.wouldDie(this, u)) continue;
        { const ow = this.players[u.owner], z = ow.gear.find((c) => profile(c).zhonya); if (z && !u.card.isToken) { ow.gear.splice(ow.gear.indexOf(z), 1); ow.trash.push(z); u.damage = 0; u.exhausted = true; u.loc = BASE; this.log(`Zhonya's Hourglass dies instead of ${u.card.name}; it returns to base exhausted`, "death", { p: u.owner }); continue; } } // Zhonya's Hourglass
        { let saved = false; for (const L of this.legendsOf(owner0(this, u))) if (profile(L).legSave && await profile(L).legSave(this, owner0(this, u), L, u)) { saved = true; break; } if (saved) continue; } // Sett - The Boss
        if (u.wdHook && u.wdHook.turn === this.turn) { const h = u.wdHook; u.wdHook = null; if (await h.fn(this, u)) continue; } // Unlicensed Armory
        { const gd = this.unitsOf(u.owner, u.loc).find((s) => s !== u && s.prof.guardian && s.damage < Math.max(1, s.might) && u.might < s.might); if (gd) { u.damage = 0; u.exhausted = true; u.loc = BASE; this.log(`${gd.card.name} saves ${u.card.name}: it returns to base`, "move"); continue; } } // Soraka - Wanderer // "if I would die ... instead"
        if (inCombat && u.loc !== BASE && profile(this.battlefields[u.loc].card).bfSave && await profile(this.battlefields[u.loc].card).bfSave(this, this.battlefields[u.loc], u)) continue;
        if (u.saveOnce) { u.saveOnce = false; u.damage = 0; u.loc = BASE; u.exhausted = true; this.log(`${u.card.name} returns to base instead of dying`, "move"); continue; }
        this.units.splice(this.units.indexOf(u), 1);
        const owner = this.players[u.owner];
        if (u.loc !== BASE && profile(this.battlefields[u.loc].card).bfDeath) (this._bfDeathQ ||= []).push([this.battlefields[u.loc], u]);
        if (!u.card.isToken) (u.banishOnDie === this.turn ? owner.banished : owner.trash).push(u.card._orig || u.card);
        if (u.equipment) owner.gear.push(...u.equipment); // its equipment stays on the board, unattached, in the base
        this.log(`${u.card.name} dies${inCombat ? " in combat" : ""}`, "death", { p: u.owner });
        (this.deaths ||= []).push(u.owner);
        if (u.stunned) { // "When you kill a stunned enemy unit, you may exhaust this to draw 1." (Solari Shrine)
          const q = this.players[this.opp(u.owner)];
          for (const c of new Set(q.gear)) if (profile(c).killStun) {
            const used = q.gearExh.get(c) || 0, n = q.gear.filter((x) => x === c).length;
            if (used < n && await this.yes(q, `${c.name}: a stunned enemy unit died. Exhaust it to draw 1?`, true)) { q.gearExh.set(c, used + 1); this.log(`${this.pname(q)} exhausts ${c.name}: draws 1`, "play", { p: q.idx, card: c }); this.draw(q, 1); }
          }
        }
        if (this._beginPh === u.owner) { owner.diedBeginT = this.turn; for (const c of new Set(owner.gear)) if (profile(c).onBeginDeath) await profile(c).onBeginDeath(this, owner, c); }
        for (const s of this.unitsOf(this.opp(u.owner))) if (s.prof.onEnemyDies) await s.prof.onEnemyDies(this, s, u);
        await this.fireLG(this.players[this.opp(u.owner)], "enemydies", { unit: u });
        if (u.onDie) await u.onDie(this, u);
        if (u.prof.onDeath) await u.prof.onDeath(this, u, inCombat);
        for (let k = 0; k < (this.unitsOf(u.owner).some((s) => s.prof.dkTwice) || (u.loc !== BASE && this.battlefields[u.loc].gear.some((d) => d.owner === u.owner && profile(d.card).dkHere)) ? 2 : 1); k++) await this.resolve(owner, u.prof.effects, "deathknell", null, u);
        await this.fire(owner, "allydies");
        while ((this._bfDeathQ || []).length) { const [b, du] = this._bfDeathQ.shift(); await profile(b.card).bfDeath(this, b, du); }
        any = true;
      }
      return any;
    }
    // -Might from a player's spell / ability / Disarm: "When you reduce the Might of an enemy unit here" hooks.
    async reduceMight(u, k, by) {
      if (!u || k <= 0) return;
      if (by != null && u.owner !== by && this.unitsOf(by).some((s) => s.empowered && s.prof.melUncounter)) k += 1; // Mel - Newly Awakened
      u.temp -= k;
      for (const s of this.unitsOf(by)) if (s.prof.onReduce && u.owner !== by) await s.prof.onReduce(this, s, u, k);
    }
    async discarded(p, c) { p.discT = this.turn; const f = profile(c).onDiscard; if (f) await f(this, p, c); }
    async afterDiscard(p) { for (const u of this.unitsOf(p.idx)) if (u.prof.onAnyDiscard) await u.prof.onAnyDiscard(this, u); } // "When you discard one or more cards"
    async cleanup() {
      if (!this._resolving && !this.chain.length) this._lockT = null; // a named target only lasts for its own resolution
      // Units that entered without playCard (tokens, free plays): the same "a unit was played" triggers.
      if (!this._inPlayedQ) for (let n = 0; (this._playedQ || []).length && n < 50; n++) {
        const [q, u, nested] = this._playedQ.shift(); if (!this.units.includes(u)) continue;
        this._inPlayedQ = true;
        try {
          for (const v of this.unitsOf(this.opp(q.idx))) if (v.prof.onFoeUnit && this.units.includes(u)) await v.prof.onFoeUnit(this, v, u);
          if (!nested && this.units.includes(u)) await this.fire(q, "cast_unit", u);
          if (this.units.includes(u) && u.loc !== BASE && profile(this.battlefields[u.loc].card).bfOnPlay) await profile(this.battlefields[u.loc].card).bfOnPlay(this, this.battlefields[u.loc], q, u.card, u);
        } finally { this._inPlayedQ = false; }
      }
      for (const [q, u] of (this._wmQ || []).splice(0)) if (this.units.includes(u)) { const o = this.weaponOptions(q); if (!o.length) continue; // Weaponmaster on a person's Sand Soldier: they choose
        const [c] = await this.pickCards(q, o, { min: 0, max: 1, title: `Weaponmaster: attach an Equipment to ${u.card.name} (Equip cost 1 Power less)?`, def: [] }); this.weaponmaster(q, u, c || false); }
      for (const [q, c] of (this._seenQ || []).splice(0)) if (q.library.includes(c)) await profile(c).seenPlay(this, q, c);
      for (const u of [...this.units]) { const m = u.might >= 5; if (m && !u._mighty) { for (const s of this.unitsOf(u.owner)) if (s.prof.onMighty && this.units.includes(u)) await s.prof.onMighty(this, s, u); if (this.units.includes(u)) await this.fireLG(this.players[u.owner], "mighty", { unit: u }); } u._mighty = m; } // "becomes [Mighty]"
      for (const u of this.units) { if (u.stunned && !u._wasStun) { const by = this._actor != null ? this._actor : this.active; if (by !== u.owner) (this._stunBy ||= new Set()).add(by); } u._wasStun = u.stunned; } // "When you stun one or more enemy units"
      for (const pi of [...(this._stunBy || [])].splice(0)) { this._stunBy.delete(pi); await this.fireLG(this.players[pi], "stun"); }
      for (const q of this.players) { const n = q.banished.length; if (q._banN != null && n > q._banN) { q._banN = n; await this.fireLG(q, "banish"); } q._banN = q.banished.length; } // "When you banish a card you own"
      for (const pi of [...(this._runeRecQ || [])]) { this._runeRecQ.delete(pi); await this.fireLG(this.players[pi], "runerecycle"); }
      while ((this._bigDrawQ || []).length) { const [q, c] = this._bigDrawQ.shift(); if (q.gear.includes(c)) await profile(c).onBigDraw(this, q, c); }
      while ((this._exhQ || []).length) { const u = this._exhQ.shift(); if (!this.units.includes(u)) continue; if (u.prof.onExhaust) await u.prof.onExhaust(this, u); for (const s of this.unitsOf(u.owner)) if (s !== u && s.prof.onAllyExhaust) await s.prof.onAllyExhaust(this, s, u); }
      for (const u of this.units) if (u.prof.empAt && !u.empowered && u.might >= u.prof.empAt) { u.empowered = true; u.empN = 1; this.log(`${u.card.name} is buffed`, "play"); } // "When my Might becomes 10 or more, empower me"
      while ((this._readyQ || []).length) { const u = this._readyQ.shift(); if (!this.units.includes(u)) continue; if (u.prof.onReady) await u.prof.onReady(this, u); if (!u._awoke) for (const c of new Set(this.players[u.owner].gear)) if (profile(c).onUnitReady) await profile(c).onUnitReady(this, c, u); u._awoke = false; } // "When I become ready"
for (const [h, c] of (this._attachQ || []).splice(0)) if (this.units.includes(h)) { if (profile(c).onAttachSelf) await profile(c).onAttachSelf(this, h, c); if (h.prof.onAttach) await h.prof.onAttach(this, h, c); }
      while ((this._bounceQ || []).length) { const [b, pi] = this._bounceQ.shift(); await profile(b.card).bfBounce(this, b, this.players[pi]); }
      while (await this.killDead()) { /* repeat for deathknell chains */ }
      for (const bf of this.battlefields) if (bf.controller !== null && !this.unitsAt(bf.idx).length) bf.controller = null;
      for (const bf of this.battlefields) if (bf.hidden2 && (bf.controller !== bf.hidden2.owner || !this.trapAt(bf, bf.hidden2.owner))) { this.players[bf.hidden2.owner].trash.push(bf.hidden2.card); bf.hidden2 = null; }
      for (const bf of this.battlefields) if (bf.hidden && bf.controller !== bf.hidden.owner) { // rules 107.3.d, 466.5.c
        this.players[bf.hidden.owner].trash.push(bf.hidden.card);
        this.log(`Face-down card at ${bf.card.name} goes to the trash (${bf.hidden.card.name})`, "death", { p: bf.hidden.owner });
        bf.hidden = null;
      }
      this.checkWin();
    }
    checkWin() {
      const [a, b] = this.players;
      for (const [p, o] of [[a, b], [b, a]]) if (p.points >= this.winPts() && p.points > o.points) this.end(p.idx, "Victory points");
    }
    end(w, reason) { this.winner = w; this.endReason = reason; throw new GameOver(); }

    // ---- battlefield hooks (profile(bf.card).bf*: scripted in scripts.js "battlefields" section)
    bfHooks(name) { return this.battlefields.filter((b) => profile(b.card)[name]).map((b) => [b, profile(b.card)[name]]); }
    winPts() { return VICTORY_SCORE + this.bfHooks("bfWinPlus").reduce((a, [b, f]) => a + f, 0); } // Aspirant's Climb
    hasAccel(p, card) { return card.type === "Unit" && (profile(card).accelerate || (p && p.accelNextT === this.turn)); } // Firelights' Hideout
    canScore(p) { return !this.units.some((u) => u.owner !== p.idx && u.prof.noFoeScore && u.loc !== BASE); } // Tianna Crownguard
    async score(p, bf, how) {
      if (p.scored.has(bf.idx)) return;
      if (!this.canScore(p)) { p.scored.add(bf.idx); this.log(`${this.pname(p)} cannot score points (Tianna)`, "score"); if (how === "conquer") { p.conqTurn = (p.conqTurn || 0) + 1; } return; }
      if (profile(bf.card).bfNoScore && profile(bf.card).bfNoScore(this, bf, p)) { p.scored.add(bf.idx); this.log(`${this.pname(p)} can't score at ${bf.card.name} yet`, "score", { p: p.idx }); if (how === "conquer") p.conqTurn = (p.conqTurn || 0) + 1; return; }
      p.scored.add(bf.idx);
      const hunt = this.unitsOf(p.idx, bf.idx).reduce((a, u) => a + u.prof.hunt, 0); // Hunt X: gain X XP when I conquer or hold
      if (hunt) { p.xp += hunt; this.log(`${this.pname(p)} gains ${hunt} XP (Hunt, total ${p.xp})`, "score", { p: p.idx }); }
      let blocked = false; // rule 473.2.a: a blocked final point is still a Conquer (conquer abilities trigger)
      if (how === "conquer" && p.points + 1 >= this.winPts()) {
        const allOthers = this.battlefields.every((b) => b.idx === bf.idx || p.scored.has(b.idx));
        if (!allOthers) {
          this.stats.blocked[p.idx]++;
          this.log(`${this.pname(p)} conquers ${bf.card.name}, but the final point is blocked: draws a card`, "score");
          this.draw(p); blocked = true;
        }
      }
      if (!blocked) p.points++;
      if (how === "hold") p.holdPts = (p.holdPtsT === this.turn ? p.holdPts || 0 : 0) + 1, p.holdPtsT = this.turn;
      if (!blocked) this.stats[how === "conquer" ? "conquers" : "holds"][p.idx]++;
      if (how === "conquer") for (const c of [...p.trash]) { const f = profile(c).onConquerTrash; if (f) await f(this, p, c); }
      if (!blocked) this.log(`${this.pname(p)} ${how === "conquer" ? "conquers" : "holds"} ${bf.card.name} → ${p.points} pts`, "score", { p: p.idx, loc: bf.idx });
      if (how === "conquer") { p.conqTurn = (p.conqTurn || 0) + 1; if (p.conqT !== this.turn) { p.conqT = this.turn; p.conqSet = new Set(); } p.conqSet.add(bf.idx); }
      if (how === "hold" && p.returnOnHold && p.returnOnHold.length) for (const c of p.returnOnHold.splice(0)) { const i = p.banished.indexOf(c); if (i >= 0) { p.banished.splice(i, 1); p.hand.push(c); } }
      const reps = (how === "hold" && this.unitsOf(p.idx, bf.idx).some((u) => u.prof.doubleHold)) || (how === "conquer" && this.unitsOf(p.idx, bf.idx).some((u) => u.prof.doubleConquer)) ? 2 : 1; // "Your hold effects for holding here trigger an additional time"
      await this.fireLG(p, how, { loc: bf.idx });
      for (let r = 0; r < reps; r++) {
      { const sb = this._scoreBf, sr = this._restrictLoc; this._scoreBf = bf; this._restrictLoc = bf.idx; try { await this.resolve(p, profile(bf.card).effects, how); } finally { this._scoreBf = sb; this._restrictLoc = sr; } }
      for (const u of this.unitsOf(p.idx, bf.idx)) await this.resolve(p, u.prof.effects.map((e) => e.trigger === "conqhold" ? { ...e, trigger: how } : e), how, null, u);
      for (const u of this.unitsOf(p.idx, bf.idx)) if (u.tkHooks && u.tkHooks[how]) await u.tkHooks[how](this, u);
      }
      // Deploy gear here: your "when you conquer/hold here" effects; an opponent's gear dies when you hold (rule 830).
      for (const dg of [...bf.gear]) {
        if (dg.owner === p.idx) { const sc = this._card; this._restrictLoc = bf.idx; this._card = dg.card; await this.resolve(p, profile(dg.card).effects, how); this._restrictLoc = null; this._card = sc; }
        else if (how === "hold") { bf.gear.splice(bf.gear.indexOf(dg), 1); this.players[dg.owner].trash.push(dg.card); this.log(`${dg.card.name} at ${bf.card.name} is destroyed (Deploy, battlefield held by the opponent)`, "death", { p: dg.owner }); }
      }
    }
    async pause() {}
    async move(p, units, dest) {
      units = units.filter((u) => !u.noMove);
      if (!units.length) return;
      units = units.filter((u) => !(dest === BASE && (u.prof.noBase || this.units.some((m) => m.prof.noBaseAll)))); // "I can't move to base" / Minotaur Reckoner
      units = units.filter((u) => !(dest === BASE && u.loc !== BASE && profile(this.battlefields[u.loc].card).bfNoBase)); // Vilemaw's Lair
      const from = units.map((u) => u.loc);
      if (dest !== BASE && this.battlefields[dest].gear.some((d) => d.owner !== p.idx && profile(d.card).moveToll)) { // Gravity Field
        const k = { energy: 1, power: 1, domains: [], use: "other" }; if (!this.canPay(p, k)) return; this.pay(p, k); this.log(`${this.pname(p)} pays 1 + 1 Power to move to ${this.battlefields[dest].card.name} (Gravity Field)`, "move");
      }
      if (dest !== BASE && units.length > 1 && this.unitsOf(this.opp(p.idx), dest).some((m) => m.prof.moveTax)) { // Mageseeker Investigator
        let n = 1; while (n < units.length && this.canPay(p, { energy: 0, power: n, domains: [], use: "other" })) n++;
        if (n > 1) { this.pay(p, { energy: 0, power: n - 1, domains: [], use: "other" }); this.log(`${this.pname(p)} pays ${n - 1} Power to move several units`, "move"); }
        units = units.slice(0, n);
      }
      if (!units.length) return;
      units.forEach((u, i) => { u.exhausted = true; u._from = from[i] ?? u.loc; u.loc = dest; });
      for (const s of this.units.filter((w) => w.owner === units[0].owner && w.prof.pursue && !units.includes(w) && from.includes(w.loc) && w.loc !== dest && !w.noMove)) // Stealthy Pursuer
        if (await this.yes(this.players[s.owner], `${s.card.name}: move with it to ${dest === BASE ? "base" : this.battlefields[dest].card.name}?`, dest !== BASE || s.loc === BASE)) { from.push(s.loc); s._from = s.loc; s.loc = dest; units.push(s); this.log(`${s.card.name} follows (Stealthy Pursuer)`, "move", { p: s.owner }); }
      for (let i = 0; i < units.length; i++) if (from[i] !== BASE && from[i] !== dest && profile(this.battlefields[from[i]].card).bfMovedFrom) await profile(this.battlefields[from[i]].card).bfMovedFrom(this, this.battlefields[from[i]], units[i]);
      await this.onMove(p, units, dest);
      if (dest === BASE) { this.log(`${this.pname(p)} recalls ${units.join(", ")} to base`, "move"); await this.cleanup(); return; }
      const bf = this.battlefields[dest];
      this.log(`${this.pname(p)} sends ${units.join(", ")} to ${bf.card.name}`, "move");
      await this.contest(p, dest);
      await this.cleanup();
    }
    // Units of a player arrived at a battlefield: combat if the opponent has units there, otherwise a non-combat
    // showdown and control (rule 316.8). While a showdown is already open the combat waits until it ends.
    async contest(p, dest) {
      const bf = this.battlefields[dest];
      if (this.showdownLoc != null || this.combatLoc != null || this._resolving || this._holdC) { const q = (this.pendingContest ||= []); if (!q.some((x) => x[0] === p.idx && x[1] === dest)) q.push([p.idx, dest]); return; }
      if (this.unitsAt(dest).some((u) => u.owner !== p.idx)) await this.combat(p.idx, dest);
      else if (bf.controller !== p.idx) {
        this.attacker = p.idx;
        await this.showdown(p.idx, this.opp(p.idx), dest);
        if (this.unitsAt(dest).some((u) => u.owner === p.idx)) await this.claim(p, bf);
      }
      // Battlefields that became contested during that showdown.
      await this.flushContest();
    }
    async claim(p, bf) {
      if (bf.controller !== p.idx) { bf.controller = p.idx; await this.score(p, bf, "conquer"); }
    }
    async combatTriggers(att, loc) {
      for (const u of this.unitsAt(loc)) {
        const tr = u.owner === att ? "attack" : "defend";
        const p = this.players[u.owner];
        const foe = this.unitsAt(loc).filter((x) => x.owner !== u.owner).sort((a, b) => b.might - a.might)[0] || null; // "here" targets
        await this.resolve(p, u.prof.effects.filter((e) => e.trigger === tr || e.trigger === "fight").map((e) => ({ ...e, trigger: tr })), tr, foe, u);
        const dis = u.prof.disarm + u.bsum("disarm");
        if (tr === "attack" && dis && foe) { await this.reduceMight(foe, dis, u.owner); this.log(`${u.card.name} disarms ${foe.card.name}: -${dis} Might (Disarm)`, "combat", { p: u.owner }); }
      }
      await this.cleanup();
    }
    async combat(att, loc) {
      this.stats.combats++;
      const def = this.opp(att);
      this.attacker = att;
      this.showdownLoc = loc;
      this.combatLoc = loc;
      for (const u of this.unitsOf(def).filter((x) => x.prof.joinDefense && x.loc !== loc && !x.noMove)) if (await this.yes(this.players[def], `${u.card.name}: join the defense?`, true)) { u.loc = loc; this.log(`${u.card.name} joins the defense`, "move"); } // Loyal Pup
      if (this.battlefields[loc].controller === def) await this.fireLG(this.players[def], "foeattack", { loc });
      for (const q of this.players) for (const c of new Set(q.gear)) if (profile(c).onCombat) await profile(c).onCombat(this, q, c, loc, att);
      for (const d of [...this.battlefields[loc].gear]) if (profile(d.card).onCombat) await profile(d.card).onCombat(this, this.players[d.owner], d.card, loc, att);
      await this.combatTriggers(att, loc);
      { const f = profile(this.battlefields[loc].card).bfCombat; if (f) { await f(this, this.battlefields[loc], this.players[att], this.players[def]); await this.cleanup(); } }
      await this.pause();
      this.showdownLoc = null;
      await this.showdown(att, def, loc);
      const inC = this.unitsAt(loc);
      await this.fight(att, loc);
      this.combatLoc = null;
      for (const u of this.units) if (u.ctk) { for (const k of Object.keys(u.ctk)) delete u.tk[k]; u.ctk = null; } // "... this combat"
      for (const u of inC) if (u.prof.afterCombat && this.units.includes(u)) await u.prof.afterCombat(this, u); // "When a combat that I was in ends"
    }
    async dmgOrder(p, total, targets, noTank) {
      if (!p.agent.human || !p.agent.ui || !p.agent.ui.assignDamage || total <= 0 || targets.length < 2) return null;
      const tiers = new Map(); for (const u of targets) tiers.set(Game.dmgTier(u, noTank), (tiers.get(Game.dmgTier(u, noTank)) || 0) + 1);
      if ([...tiers.values()].every((n) => n === 1) || targets.reduce((s, u) => s + u.lethal, 0) <= total) return null; // order forced, or every unit dies anyway
      return await p.agent.ui.assignDamage(this, p, total, targets, noTank);
    }
    async fight(att, loc) {
      const def = this.opp(att), bf = this.battlefields[loc];
      let A = this.unitsAt(loc).filter((u) => u.owner === att), D = this.unitsAt(loc).filter((u) => u.owner === def);
      const ad = A.reduce((s, u) => s + u.combat(true), 0), dd = D.reduce((s, u) => s + u.combat(false), 0);
      this.lastExcess = { turn: this.turn, att, loc, n: Math.max(0, ad - D.reduce((s2, u) => s2 + u.lethal, 0)) };
      const a0 = this._actor;
      const nta = A.some((u) => u.prof.ignoreTank), ntd = D.some((u) => u.prof.ignoreTank);
      // Each player decides how their units' damage is split among the enemy units (asked before any damage is dealt).
      const oa = await this.dmgOrder(this.players[att], ad, D, nta), od = await this.dmgOrder(this.players[def], dd, A, ntd);
      this._actor = att; Game.assign(ad, D, this, nta, oa); this._actor = def; Game.assign(dd, A, this, ntd, od); this._actor = a0;
      this.log(`Combat at ${bf.card.name}: ${A.join(", ")} [${ad}] vs ${D.join(", ")} [${dd}]`, "combat", { loc, ad, dd, att });
      await this.killDead(true);
      A = this.unitsAt(loc).filter((u) => u.owner === att); D = this.unitsAt(loc).filter((u) => u.owner === def);
      this.units.forEach((u) => (u.damage = 0)); // rule 466.1.a.1: the combat cleanup heals all units
      this.prevCtl = { turn: this.turn, loc, ctl: bf.controller };
      const winner = A.length && !D.length ? att : D.length && !A.length ? def : null;
      if (winner !== null) await this.wonCombat(this.players[winner], loc);
      if (A.length && !D.length) { bf.controller = att; await this.score(this.players[att], bf, "conquer"); }
      else if (D.length && !A.length) { if (bf.controller !== def) { bf.controller = def; await this.score(this.players[def], bf, "conquer"); } }
      else if (A.length && D.length) { const all = this.players[att].gear.some((c) => profile(c).tieRecallAll); (all ? [...A, ...D] : A).forEach((u) => (u.loc = BASE)); if (all) { bf.controller = null; this.log("Tie: all units return to base (Symbol of the Solari)", "combat"); } } // rule 466.1.a.2: attackers are recalled if defenders survive
      else bf.controller = null;
    }
    // "When I win a combat" (units that fought there) and "When you win a combat (here)" (legend, gear, Deploy gear there).
    async wonCombat(p, loc) {
      for (const u of this.unitsOf(p.idx, loc)) if (u.tkHooks && u.tkHooks.win) await u.tkHooks.win(this, u);
      for (const u of this.unitsOf(p.idx, loc)) if (u.prof.effects.some((e) => e.trigger === "iwin")) await this.resolve(p, u.prof.effects, "iwin", null, u);
      await this.fire(p, "youwin");
      for (const dg of this.battlefields[loc].gear) if (dg.owner === p.idx && profile(dg.card).effects.some((e) => e.trigger === "youwin")) { this._restrictLoc = loc; await this.resolve(p, profile(dg.card).effects, "youwin"); this._restrictLoc = null; }
    }
    // Damage tiers: Tank units must be dealt lethal damage first (rule 815), Backline units last (rule 826).
    static dmgTier(u, noTank) { return (!noTank && u.tank ? 0 : 1) + (u.backline ? 1 : 0); }
    // Combat damage: lethal damage to one unit before the next (in the chosen order); what is left over goes to the last one.
    static assign(total, targets, g = null, noTank = false, chosen = null) {
      const order = chosen && chosen.length ? [...chosen, ...targets.filter((u) => !chosen.includes(u))]
        : withBMemo(() => [...targets].sort((a, b) => (Game.dmgTier(a, noTank) - Game.dmgTier(b, noTank)) || (a.lethal - b.lethal)));
      order.forEach((u, i) => {
        if (total <= 0) return;
        const amt = i === order.length - 1 ? total : Math.min(total, u.lethal);
        if (g) g.dmg(u, amt, true); else u.damage += amt; total -= amt;
      });
    }
    // Players alternate Action/Reaction plays, mover first, until both pass in a row (rules 313, 316.8.c).
    // A player with nothing playable passes without being asked.
    async showdown(att, def, loc) {
      let passes = 0, cur = att;
      this.showdownLoc = loc;
      for (const u of this.unitsAt(loc)) if (u.prof.effects.some((e) => e.trigger === "sdstart")) await this.resolve(this.players[u.owner], u.prof.effects, "sdstart", null, u); // "When a showdown begins here"
      while (passes < 2) {
        const p = this.players[cur];
        this.showdownTurn = cur;
        let ch = null;
        if (this.canRespond(p)) ch = p.agent.human ? await p.agent.ui.showdown(this, p, loc) : await p.agent.showdownPlay(this, p, loc);
        if (ch && await this.doChoice(p, ch)) { passes = 0; await this.pause(); } else passes++;
        cur = this.opp(cur);
      }
      this.showdownLoc = null; this.showdownTurn = null;
    }
    async run() {
      try {
        this.setup();
        this.active = this.first;
        for (;;) {
          this.turn++;
          if (this.turn > MAX_TURNS) this.end(null, "Turn limit");
          await this.takeTurn(this.players[this.active]);
          if (this.extraTurn === this.active) this.extraTurn = null; else this.active = this.opp(this.active); // Time Warp: take another turn
        }
      } catch (e) { if (!(e instanceof GameOver)) throw e; }
      return this;
    }
    async takeTurn(p) {
      await this.startTurn(p);
      await p.agent.mainPhase(this, p);
      await this.endTurn(p);
    }
    async endTurn(p) {
      { const keep = []; for (const f of (this.endFns || []).splice(0)) if (await f(this) === true) keep.push(f); (this.endFns ||= []).push(...keep); } // true = stay queued
      await this.fire(p, "endturn"); // "At the end of your turn"
      await this.cleanup();
      this.units.forEach((u) => { u.damage = 0; u.temp = 0; u.stunned = false; u.tk = {}; u.moves = 0; u.tkAbil = null; u.prevent = false; u.preventN = 0; u.dmgMul = 0; u.killOnDmg = false; u.tkHooks = null; u.saveOnce = false; u.noMove = false; });
      this.players.forEach((x) => (x.pool = [])); // unused Energy and Power in the rune pool are lost
      await this.cleanup();
    }
    async startTurn(p) {
      this.players.forEach((x) => { x.scored = new Set(); x.played = 0; x.spells = 0; x.conqTurn = 0; });
      this.deaths = []; // rule 470: each battlefield scores once per player per turn
      p.gearExh = new Map(); p.legendExh = false; p.xLegExh = new Set(); // ready step: gear and legend ready too
      this.log(`— Turn ${this.turn}: ${this.pname(p)} (${this.players[0].points}:${this.players[1].points}) —`, "turn");
      p.runes.forEach((r) => (r.exhausted = false));
      this._awaken = true; if (!this.units.some((u) => u.prof.noAwaken)) this.unitsOf(p.idx).forEach((u) => (u.exhausted = false)); this._awaken = false; // "Units don't ready during the Awaken Phase"
      this._beginPh = p.idx;
      this.unitsOf(p.idx).filter((u) => (u.prof.temporary || u.temporary) && !(u.loc !== BASE && this.unitsOf(p.idx, u.loc).some((s) => s.prof.noTemp))).forEach((u) => (u.damage = 1e4)); // LeBlanc: Temporary effects at her battlefield don't trigger
      p.turnsTaken = (p.turnsTaken || 0) + 1;
      { // [Temporary] gear (printed keyword): base gear, attached equipment and Deploy gear die at the start of the controller's Beginning Phase
        const tg = [...p.gear, ...this.unitsOf(p.idx).flatMap((u) => u.equipment || []), ...this.battlefields.flatMap((b) => b.gear.filter((d) => d.owner === p.idx).map((d) => d.card))].filter((c) => profile(c).temporary);
        for (const c of tg) await this.killGear(c);
      }
      for (const tg of (this.tempGear || []).filter((x) => x.owner === p.idx)) { await this.killGear(tg.card); this.tempGear.splice(this.tempGear.indexOf(tg), 1); }
      await this.cleanup();
      for (const [b, f] of this.bfHooks("bfBegin")) { await f(this, b, p); await this.cleanup(); } // "At the start of each player's Beginning Phase"
      await this.fire(p, "beginning"); // "At the start of your Beginning Phase"
      await this.cleanup();
      for (const bf of this.battlefields) if (bf.controller === p.idx) await this.score(p, bf, "hold");
      await this.cleanup();
      this._beginPh = null;
      this.channel(p, CHANNEL_PER_TURN + (p.idx !== this.first && p.turnsTaken === 1 ? 1 : 0)); // rule 487.7: the player going second channels 1 extra rune on their first turn
      if (!p.gear.some((c) => profile(c).skipDraw)) this.draw(p); // Endless Riches: "Skip your Draw Phase"
      this.players.forEach((x) => (x.pool = [])); // rule 316.3: rune pools empty as the Main Phase begins
      await this.fire(p, "mainstart"); await this.cleanup(); // "At the start of your Main Phase"
      if (p.pendingAdd && p.pendingAdd.length) p.pool.push(...p.pendingAdd.splice(0)); // "[Add] … at the start of your next Main Phase"
      for (const f of (this.mainFns || []).filter((x) => x.p === p.idx).splice(0)) { this.mainFns.splice(this.mainFns.indexOf(f), 1); await f.fn(this); }
      await this.cleanup();
    }
  }

  // ---------------------------------------------------------------- agents
  function simulate(A, D) {
    const saved = [...A, ...D].map((u) => u.damage);
    Game.assign(A.reduce((s, u) => s + u.combat(true), 0), D);
    Game.assign(D.reduce((s, u) => s + u.combat(false), 0), A);
    const a = A.filter((u) => u.damage < Math.max(1, u.might)).length, d = D.filter((u) => u.damage < Math.max(1, u.might)).length;
    [...A, ...D].forEach((u, i) => (u.damage = saved[i]));
    return [a, d];
  }
  const maxBy = (arr, f) => arr.reduce((best, x) => (best === null || f(x) > f(best) ? x : best), null);

  // Copy of a game for bot look-ahead. Callbacks that scripts store in game state (this-turn hooks, end-of-turn
  // callbacks, onDie) close over the real game's objects, so they are dropped; profiles (shared, read-only) are not copied. Hidden information is
  // re-dealt: the opponent's hand is drawn again from their unseen cards and both libraries are shuffled.
  function cloneGame(g, seed) {
    const memo = new Map(), G2 = Object.create(Game.prototype);
    memo.set(g, G2);
    const isProf = (v) => v && Array.isArray(v.effects) && Array.isArray(v.unsupported);
    const cl = (v) => {
      if (v === null || typeof v !== "object") return v;
      if (memo.has(v)) return memo.get(v);
      if (isProf(v) || v instanceof Agent) return v;
      if (v instanceof Map) { const m = new Map(); memo.set(v, m); for (const [k, x] of v) m.set(cl(k), cl(x)); return m; }
      if (v instanceof Set) { const m = new Set(); memo.set(v, m); for (const x of v) m.add(cl(x)); return m; }
      if (Array.isArray(v)) { const a = []; memo.set(v, a); for (const x of v) a.push(cl(x)); return a; }
      const o = Object.create(Object.getPrototypeOf(v)); memo.set(v, o);
      for (const k of Object.getOwnPropertyNames(v)) {
        if (k === "_mp" || k === "_mpb" || k === "_mpk" || k === "tkHooks" || k === "onDie") continue;
        const d = Object.getOwnPropertyDescriptor(v, k);
        if ("value" in d) d.value = cl(d.value);
        else if (v === g || g.players.includes(v)) continue; // closures over the real game (xp) are rebuilt below
        Object.defineProperty(o, k, d);
      }
      return o;
    };
    for (const k of Object.getOwnPropertyNames(g)) {
      if (["rng", "onUpdate", "endFns", "lines"].includes(k)) continue;
      const d = Object.getOwnPropertyDescriptor(g, k);
      if ("value" in d) { if (typeof d.value === "function") continue; d.value = cl(d.value); }
      Object.defineProperty(G2, k, d);
    }
    G2.rng = makeRng(seed); G2.endFns = []; G2.lines = []; G2.logOn = false; G2._resolving = 0; G2._holdC = 0; G2.pendingContest = []; G2._lockT = null; G2._probe = false; // the rollout starts outside any effect
    g.players.forEach((p, i) => { const p2 = G2.players[i]; let xp = p.xp;
      Object.defineProperty(p2, "xp", { enumerable: true, configurable: true, get: () => xp, set: (v) => { if (v > xp) p2.xpT = G2.turn; xp = v; } }); });
    const me = G2.players[g.active], op = G2.players[g.opp(g.active)];
    const unseen = G2.rng.shuffle([...op.hand, ...op.library]), n = op.hand.length;
    op.hand.splice(0, n, ...unseen.slice(0, n)); op.library.splice(0, op.library.length, ...unseen.slice(n));
    me.library = G2.rng.shuffle(me.library);
    return [G2, memo];
  }

  class Agent {
    // Where to play a unit an effect puts onto the board (choices: base / battlefields we control).
    playLoc(g, p, card, locs) { const l = this.deployAt ? this.deployAt(g, p, card) : BASE; return locs.includes(l) ? l : BASE; }
    mulligan() { return []; }
    // steps() is a generator: it acts (plays cards) and yields null after each action, or yields
    // [units, destination] to ask the game to move. Lets the same bot logic drive both sync and live games.
    async *steps() {}
    async mainPhase(g, p) { for await (const s of this.steps(g, p)) if (s) await g.move(p, s[0], s[1]); }
    showdownPlay() { return null; }
    pickMode(g, p, card) { return 0; }
    // Predict: indexes (0 = top) of the cards to recycle. Recycles cards it can't afford soon.
    predict(g, p, cards) { return cards.map((c, i) => (c.energy > p.runes.length + 1 ? i : -1)).filter((i) => i >= 0); }
    // "Move an enemy unit": a unit at a battlefield goes home; a unit in base goes where our units beat it.
    enemyDest(g, p, u) {
      if (u.loc !== BASE) return BASE;
      for (const b of g.battlefields) { const mine = g.unitsOf(p.idx, b.idx); if (mine.length && simulate([u], mine)[0] === 0) return b.idx; }
      return null;
    }
    mayPay(g, p, cost, effs, trigger) { return trigger === "tax"; }
    // "Choose a player. They burn N": true = the opponent.
    burnWho() { return true; }
    // A reaction to a spell or ability on the chain: [card, target, opts] or null.
    respond() { return null; }
    moveUnit(g, p) { return maxBy(g.unitsOf(p.idx), (u) => u.might); }
    moveDest(g, p, u) {
      // A battlefield we don't hold: empty, or one where this unit (with our units there) wins the fight.
      let best = null, bv = 0;
      for (const b of g.battlefields) {
        if (b.idx === u.loc || b.controller === p.idx) continue;
        const en = g.unitsAt(b.idx).filter((x) => x.owner !== p.idx), mine = [...g.unitsOf(p.idx, b.idx), u];
        let v = 0;
        if (!en.length) v = 3; else { const [a, d] = simulate(mine, en); if (a > 0 && d === 0) v = 4; }
        if (v > bv) { bv = v; best = b.idx; }
      }
      // "Move a friendly unit" can also send it home: pull a unit out of a fight it would lose.
      if (best == null && u.loc !== BASE && !u.prof.noBase) { const en = g.unitsAt(u.loc).filter((x) => x.owner !== p.idx); if (en.length && simulate(g.unitsOf(p.idx, u.loc), en)[0] === 0) return BASE; }
      return best;
    }
    enemyTarget(g, p, e) {
      const en = g.unitsOf(g.opp(p.idx));
      if (!en.length) return null;
      const live = en.filter((u) => u.damage < u.might), pool = live.length ? live : en; // a unit already dealt lethal damage is not worth another hit
      const sc = (u) => u.might * 10 + u.card.energy + (u.loc !== BASE && g.battlefields[u.loc].controller === u.owner ? 15 : 0);
      if (e.kind === "damage") { const k = pool.filter((u) => u.lethal <= e.amount); if (k.length) return maxBy(k, sc); }
      return maxBy(pool, sc);
    }
    friendlyTarget(g, p, e) {
      let mine = g.unitsOf(p.idx);
      if (e.kind === "buff") mine = mine.filter((u) => !u.buffed).length ? mine.filter((u) => !u.buffed) : mine;
      return maxBy(mine, (u) => u.might);
    }
  }

  class RandomAgent extends Agent {
    async *steps(g, p) {
      for (let i = 0; i < 20; i++) {
        const c = g.playable(p);
        if (!c.length || g.rng.random() < 0.15) break;
        await g.playCard(p, g.rng.choice(c)); yield null;
      }
      for (const u of g.unitsOf(p.idx, BASE).filter((u) => !u.exhausted))
        if (g.units.includes(u) && !u.exhausted && u.loc === BASE && g.rng.random() < 0.7) yield [[u], g.rng.int(g.battlefields.length)];
    }
  }

  class GreedyAgent extends Agent {
    get TT() { return this.T || GreedyAgent.T; } // per-agent tuning (benchmarks); defaults in GreedyAgent.T
    // Rune economy: Power is paid by recycling runes, and every rune recycled now is one less Energy on each of the
    // next turns. Early in the game (few runes, nobody close to winning) that is expensive; late it hardly matters.
    pwCost(g, p, n) {
      if (!n) return 0;
      const late = Math.max(...g.players.map((q) => q.points)) >= VICTORY_SCORE - 2 || !p.runeDeck.length;
      const per = late ? 0.3 : Math.max(0.5, 2.1 - 0.13 * p.runes.length);
      return n * per;
    }
    cardPw(g, p, c, accel = false) { const [, pw] = g.cost(c, accel, p); return pw; }
    // Energy kept ready for the best reaction still in hand (counters / protection), so main-phase plays don't spend it.
    reserve(g, p, except = null) {
      let r = 0;
      for (const c of p.hand) { if (c === except) continue; const pr = profile(c); if (pr.timing !== "reaction") continue;
        if (pr.effects.some((e) => ["counter", "counter_hand"].includes(e.kind)) || pr.effects.some((e) => e.kind === "script" && /counter|prevent|return a friendly/i.test(c.text || ""))) r = Math.max(r, c.energy); }
      return r;
    }
    // Accelerate only when the unit can use being ready this turn: a battlefield it can take right now.
    accelUseful(g, p, c) {
      const u = mkUnit(c, p.idx, BASE, false, -1, p), mine = g.unitsOf(p.idx).filter((x) => !x.exhausted && x.loc === BASE);
      return g.battlefields.some((b) => b.controller !== p.idx && !g.unitsOf(p.idx, b.idx).length && (() => { const en = g.unitsAt(b.idx).filter((x) => x.owner !== p.idx); if (!en.length) return true; const [a, d] = simulate([u, ...mine], en); return a > 0 && d === 0; })());
    }
    mulligan(g, p) {
      if (this.TT.mul) { // keep a curve: early units stay, expensive cards and situational reactions go
        const early = p.hand.filter((c) => c.type === "Unit" && c.energy <= 3).length;
        const bad = (c) => (c.energy + c.power >= 5 ? 3 : 0) + (c.energy >= 4 && !early ? 2 : 0) + (profile(c).timing === "reaction" ? 1 : 0) + (c.power >= 2 ? 1 : 0) - (c.type === "Unit" && c.energy <= 3 ? 3 : 0);
        return p.hand.filter((c) => bad(c) >= this.TT.mul).sort((a, b) => bad(b) - bad(a)).slice(0, 2);
      }
      return p.hand.filter((c) => c.energy + c.power >= 5).sort((a, b) => (b.energy + b.power) - (a.energy + a.power)).slice(0, 2); }
    value(g, p, c, effOverride = null) {
      const prof = effOverride ? { effects: effOverride.map((e) => ({ ...e, trigger: "play" })), timing: "normal" } : profile(c);
      const en = g.unitsOf(g.opp(p.idx)), mine = g.unitsOf(p.idx), cost = c.energy + c.power;
      if (c.type === "Unit") return [c.might + cost * 0.5 + (c.isChampion ? 3 : 0) + prof.effects.length, null];
      if (c.type === "Gear") return prof.equip != null ? [mine.length ? prof.equip + 0.5 : 0, null] : [prof.deploy ? 1 + prof.auras.length : 0.5, null];
      if (["action", "reaction"].includes(prof.timing) && prof.effects.some((e) => ["pump", "stun"].includes(e.kind))) return [0, null];
      // Main phase: an Action/Reaction card is worth more held for a showdown, and "this turn" combat tricks do nothing yet.
      const mainPh = !effOverride && g.showdownLoc == null && !(g.chain && g.chain.length) && g.active === p.idx;
      const trick = (e) => ["pump", "debuff", "counter"].includes(e.kind) || (e.kind === "grant" && !(e.kws && e.kws.ganking))
        || (e.kind === "script" && /this turn|counter/i.test(c.text || ""));
      if (mainPh && ["action", "reaction"].includes(prof.timing)) {
        const rest = prof.effects.filter((e) => !trick(e));
        if (!rest.length) return [0, null];
        const ready = p.runes.filter((r) => !r.exhausted).length, keep = this.reserve(g, p, c) || (prof.timing === "reaction" ? c.energy : 0);
        const [v, t] = this.value(g, p, { ...c, text: "" }, rest); return [v - (ready - c.energy >= keep ? 0.2 : 1.5), t];
      }
      let best = 0, target = null;
      if (!effOverride && prof.modes) { const mi = this.pickMode(g, p, c); return this.value(g, p, { ...c, text: "" }, [...prof.effects, ...prof.modes[mi].effects]); }
      for (const e of prof.effects) {
        if (e.kind === "damage" || e.kind === "kill") {
          const pool = e.kind === "damage" ? en.filter((u) => u.lethal <= e.amount) : en;
          const held = (u) => (u.loc !== BASE && g.battlefields[u.loc].controller === u.owner ? 2 : 0); // a unit holding a battlefield scores every turn
          let t, pv = null;
          if (this.TT.kp && mainPh && pool.length) { // removal that opens a battlefield for this turn's attack is worth more
            const s0 = this.planScore(g, p); pv = new Map(pool.map((u) => [u, (this.planScore(g, p, u) - s0) * this.TT.kp]));
            t = maxBy(pool, (u) => u.might + u.card.energy + held(u) + pv.get(u) * 2);
          } else t = maxBy(pool, (u) => u.might + u.card.energy + held(u));
          if (t) { const v = t.might + t.card.energy * 0.5 + held(t) * 0.5 + (pv ? pv.get(t) : 0); if (v > best) { best = v; target = t; } }
        } else if (e.kind === "damage_all_enemy") best += en.filter((u) => u.lethal <= e.amount).reduce((s, u) => s + u.might, 0);
        else if (e.kind === "draw") best += 1.5 * e.amount;
        else if (e.kind === "channel") best += e.amount;
        else if (e.kind === "token") best += e.amount;
        else if (e.kind === "buff" && mine.length) best += 1;
        else if (["bounce", "recall"].includes(e.kind) && en.length) best += 1;
        else if (e.kind === "xp") best += 0.5 * e.amount;
        else if (e.kind === "ready_unit" && mine.some((u) => u.exhausted && u.might >= 2)) best += 1;
        else if (e.kind === "predict") best += 0.3;
        else if (e.kind === "point") best += 4;
        else if (e.kind === "move_friend" && g.showdownLoc == null) { const u = this.moveUnit(g, p); if (u && this.moveDest(g, p, u) != null) { best += 2.5; target = target || u; } }
        else if (e.kind === "recover") best += 1;
        else if (e.kind === "kill_gear" && g.players[g.opp(p.idx)].gear.length) best += 1.5;
        else if (e.kind === "damage_multi") best += en.filter((u) => u.lethal <= e.amount).slice(0, e.count).reduce((s, u) => s + u.might, 0);
        else if (e.kind === "grant" && c.type !== "Unit" && ["all", "allother", "tag"].includes(e.who)) best += 0.5;
        else if (e.kind === "grant" && e.who === "friendly" && e.kws && (e.kws.ganking || e.kws.tank)) { if (e.kws.ganking && mine.some((u) => u.loc !== BASE && !u.exhausted) && g.battlefields.some((b) => b.controller !== p.idx)) best += 1; if (e.kws.tank && g.showdownLoc != null && mine.some((u) => u.loc === g.showdownLoc)) best += 0.8; } // Miss Fortune / Shen
        else if (e.kind === "script" && (e.trigger === "play" || e.trigger === "act")) {
          best += e.val != null ? (typeof e.val === "function" ? e.val(g, p, c) : e.val) : 1.5;
          if (e.tgt === "enemy" && !target) { if (!en.length) return [0, null]; target = this.enemyTarget(g, p, { kind: "kill" }); }
          if (e.tgt === "friendly" && !target) { if (!mine.length) return [0, null]; target = this.friendlyTarget(g, p, { kind: "pump" }); }
        }
      }
      return [best, target];
    }
    pickMode(g, p, card) {
      const ms = profile(card).modes;
      let bi = 0, bv = -1;
      ms.forEach((m, i) => { const v = this.value(g, p, { ...card, energy: 0, power: 0 }, m.effects)[0]; if (v > bv) { bv = v; bi = i; } });
      return bi;
    }
    mayPay(g, p, cost, effs, trigger) {
      if (trigger === "tax") return true;
      if (["attack", "defend", "fight"].includes(trigger) && effs.some((e) => ["grant", "pump", "buff_self"].includes(e.kind))) return true;
      return this.value(g, p, { name: "", type: "Spell", energy: 0, power: 0, domains: [], text: "" }, effs)[0] - this.pwCost(g, p, (cost && cost.power) || 0) >= 0.8;
    }
    // "Give a unit +2 Might / [Assault 2] this turn": only useful once a fight is on.
    combatOnly(a) { const t = String(a.ab.text || ""); return /this turn/i.test(t) && /Might|Assault|Shield|Tank|Stun|Backline/i.test(t) && !/Ganking|draw|channel|token/i.test(t); }
    abilityValue(g, p, a) {
      const v = this.value(g, p, { ...a.card, type: "Spell", energy: 0, power: 0, text: "" }, a.ab.effects)[0];
      return v - (a.ab.sacrifice ? (a.kind === "unit" ? a.unit.might + 1 : 1.5) : 0) - (g.abilityCost(a).energy || 0) * 0.3 - this.pwCost(g, p, a.ab.power || 0);
    }
    async *steps(g, p) {
      for (const b of g.hiddenPlayable(p)) {
        const c = b.hidden.card;
        if (c.type !== "Spell" || this.value(g, p, c)[0] > 0) { await g.playHidden(p, b.idx); yield null; }
      }
      for (let i = 0; i < 30; i++) {
        const nz = () => (this.nz ? (g.rng.random() - 0.5) * this.nz : 0); // rollout policy noise (T.rnz)
        const opts = g.playable(p).map((c) => { const [v, t] = this.value(g, p, c); return [v - this.pwCost(g, p, this.cardPw(g, p, c)) + nz(), t, c, {}]; })
          .concat(g.flowPlayable(p).map((c) => { const [v, t] = this.value(g, p, c); return [v - 0.5 - this.pwCost(g, p, (g.flowCost(c) || {}).power || 0), t, c, { flow: true }]; }))
          .concat(g.usableAbilities(p).filter((a) => a.ab.effects.some((e) => e.kind === "script") && !this.combatOnly(a)).map((a) => [this.abilityValue(g, p, a) - 0.4, null, a.card, { ability: a }])) // scripted abilities compete with cards
          .filter((o) => o[0] > 0);
        if (this.noPlay || !opts.length) break;
        let pick = this.TT.ks ? this.pickByBudget(g, p, opts) : maxBy(opts, (o) => o[0]);
        if ((this.look ?? this.TT.look) && !this.roll) { // think ahead: play out the rest of this turn and the opponent's next turn for the best few plays
          const r = await this.lookAhead(g, p, opts);
          if (r === "stop") break;
          if (r) pick = r;
        }
        if (!await this.doOpt(g, p, pick)) break;
        yield null;
      }
      for (const gc of [...p.gear]) if (g.canEquip(p, gc)) { // attaching costs Power (a rune) more often than not: only when it pays off
        const pr = profile(gc), [e, pw] = pr.equipCost || [0, 0], kw = pr.eqProf ? 1 : 0;
        const gain = (pr.equip || 0) + kw + (g.unitsOf(p.idx).some((u) => u.loc !== BASE || !u.exhausted) ? 0.5 : -1);
        if (gain - this.pwCost(g, p, pw) - e * 0.15 <= 0.3) continue;
        await g.equip(p, gc); yield null; }
      // Activated abilities worth using in the main phase (draw, tokens, removal, buffs...).
      for (let i = 0; i < 12; i++) {
        const a = maxBy(g.usableAbilities(p).filter((x) => !x.ab.effects.every((e) => ["pump", "stun"].includes(e.kind)) && !this.combatOnly(x)), (x) => this.abilityValue(g, p, x));
        if (!a || this.abilityValue(g, p, a) <= 0.4) break;
        if (!await g.activate(p, a.key)) break;
        yield null;
      }
      // Hide a leftover Hidden card (costs a rune of Power) when there are runes to spare.
      const hc = p.hand.filter((c) => profile(c).hidden).sort((a, b) => (b.energy + b.power) - (a.energy + a.power))[0];
      if (hc && p.runes.length >= 5 && this.pwCost(g, p, 1) < 1.3 && g.canHide(p, hc)) { g.hide(p, hc); yield null; }
      for (const u of g.unitsOf(p.idx).sort((a, b) => b.might - a.might)) {
        const e = u.prof.emp;
        if ((e.might || e.assault || e.shield || e.tank) && g.canEmpower(p, u)) { await g.empower(p, u); yield null; }
      }
      if ((this.look ?? this.TT.look) && !this.roll && this.TT.mv) yield* this.planMovesLook(g, p); else yield* this.planMoves(g, p);
    }
    async doOpt(g, p, [v, t, c, extra]) {
      extra = { ...extra }; const W0 = extra._where, A0 = extra._acc; delete extra._where; delete extra._acc;
      if (extra.ability) return !!await g.activate(p, extra.ability.key);
      if (c.type === "Spell" && v >= 1 && g.canRepeat(p, c, !!extra.flow)) extra.repeat = true;
      if (!extra.flow && g.canOptCost(p, c) && profile(c).effects.some((e) => e.paid)) extra.optCost = true;
      const where = W0 ?? (c.type === "Unit" ? this.deployAt(g, p, c) : profile(c).deploy ? this.gearSpot(g, p) : BASE);
      const acc = A0 ?? (g.hasAccel(p, c) && g.canPay(p, c, true) && this.accelUseful(g, p, c) && this.pwCost(g, p, 1) < 1.6);
      return !!await g.playCard(p, c, t, acc, where, extra);
    }
    // Rollouts: each of the best few plays (and "play nothing more") is tried on a copy of the game where hidden
    // information is re-dealt (the opponent's hand comes from their unseen cards, libraries are shuffled). Both sides
    // then play on with the plain greedy policy to the start of our next turn, and the resulting positions are compared.
    async lookAhead(g, p, opts) {
      const T = this.TT, K = T.rk || 4;
      const top = [...opts].sort((a, b) => b[0] - a[0]).slice(0, K);
      if (T.var) for (const o of top.slice(0, T.var)) { // variants of the best plays: other targets, other places, with / without Accelerate
        const [v, t, c, x] = o; if (x.ability || !c) continue;
        if (t && t.uid != null) { const side = g.units.filter((u) => u !== t && (u.owner === t.owner) && !(u.owner !== p.idx && u.untgt)).sort((a, b) => b.might - a.might).slice(0, 2);
          for (const u of side) top.push([v - 0.3, u, c, x]); }
        if (c.type === "Unit") { const ls = g.deployLocs(p, c).filter((l) => l === BASE || g.battlefields[l].controller === p.idx);
          const cur = this.deployAt(g, p, c); for (const l of ls) if (l !== cur) top.push([v - 0.3, t, c, { ...x, _where: l }]);
          if (g.hasAccel(p, c) && g.canPay(p, c, true)) { const a0 = this.accelUseful(g, p, c) && this.pwCost(g, p, 1) < 1.6; top.push([v - 0.3, t, c, { ...x, _acc: !a0 }]); } }
      }
      if (top.length === 1 && !T.rstop) return null;
      const cands = [...top, ...(T.rstop ? ["stop"] : [])];
      this._rs = (this._rs || 0) + 1;
      const seeds = Array.from({ length: T.rn || 1 }, (_, i) => (g.turn * 7919 + this._rs * 104729 + i * 15485863) >>> 0);
      // Rounds of one sample per candidate (same re-deal for all, so they are compared fairly) until the time budget is spent.
      const sum = cands.map(() => 0), sq = cands.map(() => 0), n = cands.map(() => 0), t0 = Date.now();
      for (let r = 0; r < seeds.length; r++) {
        if (r > 0 && Date.now() - t0 > (T.ms || 250)) break;
        for (let i = 0; i < cands.length; i++) { const v = await this.rollout(g, p, cands[i], seeds[r]); if (g instanceof LiveGame) await sleep(0); if (v == null) continue; sum[i] += v; sq[i] += v * v; n[i]++; } // let the page breathe between rollouts
      }
      let best = null, bv = -Infinity;
      cands.forEach((o, i) => { if (!n[i]) return; const m = sum[i] / n[i], sd = Math.sqrt(Math.max(0, sq[i] / n[i] - m * m)); const v = m - (T.rsd || 0) * sd + (o === "stop" ? 0 : o[0] * (T.rh ?? 0.05)); if (v > bv) { bv = v; best = o; } });
      return best;
    }
    async rollout(g, p, o, seed) {
      let g2, map;
      try { [g2, map] = cloneGame(g, seed); } catch (e) { return null; }
      const p2 = g2.players[p.idx], q2 = g2.players[g2.opp(p.idx)];
      const mk = () => { const a = new GreedyAgent(); a.roll = true; a.nz = this.TT.rnz || 0; return a; };
      p2.agent = mk(); q2.agent = mk();
      try {
        if (o === "stop") p2.agent.noPlay = true;
        else if (o.moves) { for (const [us, d] of [...p2.agent.movesInOrder(g2, p2, o.moves.map(([u, d]) => [map.get(u), d]).filter(([u]) => u))]) await g2.move(p2, us, d); }
        else { const [v, t, c, extra] = o, x = { ...extra }; if (x.ability) x.ability = { key: x.ability.key };
          if (!await p2.agent.doOpt(g2, p2, [v, t ? map.get(t) || null : null, map.get(c) || c, x])) return null; }
        if (!o.moves) for await (const s of p2.agent.steps(g2, p2)) if (s) await g2.move(p2, s[0], s[1]);
        p2.agent.noPlay = false;
        await g2.endTurn(p2);
        g2.active = q2.idx; g2.turn++; await g2.takeTurn(q2);
        g2.active = p2.idx; g2.turn++; await g2.startTurn(p2);
        for (let d = 0; d < (this.TT.depth || 0); d++) { // look further: our whole next turn and the opponent's reply
          await p2.agent.mainPhase(g2, p2); await g2.endTurn(p2);
          g2.active = q2.idx; g2.turn++; await g2.takeTurn(q2);
          g2.active = p2.idx; g2.turn++; await g2.startTurn(p2);
        }
      } catch (e) {
        if (!(e instanceof GameOver)) { if (GreedyAgent.debug) console.log("rollout error", e.stack.split("\n").slice(0, 3).join(" | ")); return null; }
      }
      return this.evalState(g2, p.idx);
    }
    evalState(g, me) {
      const op = g.opp(me), P = g.players[me], O = g.players[op];
      const WV = this.TT.wv || 1000; if (g.winner === me) return WV; if (g.winner === op) return -WV; if (g.winner === null && g.endReason) return 0;
      const W = this.TT;
      const mat = (i) => g.unitsOf(i).reduce((s, u) => s + Math.max(0, u.might) + u.card.energy * 0.35 + (u.card.isChampion ? 1 : 0), 0);
      const ctl = g.battlefields.reduce((s, b) => s + (b.controller === me ? 1 : b.controller === op ? -1 : 0), 0);
      const close = (x) => (x >= g.winPts() - 1 ? 1.5 : x >= g.winPts() - 2 ? 0.5 : 0) * W.cl; // a player one point from winning is a real threat
      let pot = 0; // the position's attacking potential: our best moves now and the opponent's reply (planner score)
      if (W.ep) { const a = new GreedyAgent(); a.roll = true; try { pot = a.planScore(g, P); } catch (e) { pot = 0; } }
      const par = (x) => (W.par && x < g.winPts() - 1 && x % 2 === 0 ? W.par : 0); // even totals: two conquers later land exactly on the win
      const behind = W.bh && P.points < O.points ? W.bh * (O.points - P.points) : 0; // behind: a step-change matters more (riskier lines)
      return pot * (W.ep || 0) + (P.points - O.points) * (1 + behind) + close(P.points) - close(O.points) + par(P.points) - par(O.points) + (mat(me) - mat(op)) * W.em + (P.hand.length - O.hand.length) * W.eh
        + (P.runes.length - O.runes.length) * W.er + ctl * W.ec;
    }
    // Board value after our best moves this turn and the opponent's reply (see bestPlan), optionally without unit `gone`.
    planScore(g, p, gone = null) { return withBMemo(() => this.planScore0(g, p, gone)); }
    planScore0(g, p, gone = null) {
      const i = gone ? g.units.indexOf(gone) : -1;
      if (i >= 0) g.units.splice(i, 1);
      try { this.bestPlan(g, p, true); return this._planScore || 0; } finally { if (i >= 0) g.units.splice(i, 0, gone); }
    }
    // Rune efficiency: pick the play that, together with the best set of other plays still affordable with the Energy
    // left, gives the most value this turn (a small knapsack), instead of the single biggest card.
    pickByBudget(g, p, opts) {
      const E = p.runes.filter((r) => !r.exhausted).length + (p.pool || []).filter((t) => t.e).length;
      const ec = (o) => { try { return o[3].ability ? (g.abilityCost(o[3].ability).energy || 0) : o[3].flow ? ((g.flowCost(o[2]) || {}).energy || 0) : g.cost(o[2], false, p)[0]; } catch (e) { return 0; } };
      const items = opts.map((o) => [o, Math.max(0, Math.min(E, ec(o)))]);
      const ks = (skip, cap) => { const dp = new Array(cap + 1).fill(0);
        for (const [o, w] of items) { if (o === skip || (skip && o[2] === skip[2] && !o[3].ability)) continue; for (let e = cap; e >= w; e--) dp[e] = Math.max(dp[e], dp[e - w] + o[0]); }
        return dp[cap]; };
      return maxBy(items, ([o, w]) => o[0] + ks(o, Math.max(0, E - w)) * this.TT.ks + (w === 0 ? 0.01 : 0))[0];
    }
    // Deploy gear: where we hold the field (most of our units), else the field we will attack.
    gearSpot(g, p) {
      const mine = g.battlefields.filter((b) => b.controller === p.idx);
      const pick = maxBy(mine.length ? mine : g.battlefields, (b) => g.unitsOf(p.idx, b.idx).length - (b.controller === g.opp(p.idx) ? 0.5 : 0));
      return pick ? pick.idx : 0;
    }
    // Guard a battlefield we hold but nobody defends; otherwise keep the unit in base to attack later.
    deployAt(g, p, c = null) {
      if (c) { // open battlefields score at once; an enemy one only when this unit wins the fight there
        const pr = profile(c);
        for (const l of g.deployLocs(p, c)) {
          if (l === BASE || g.battlefields[l].controller === p.idx) continue;
          const en = g.unitsAt(l).filter((x) => x.owner !== p.idx);
          if (!en.length && pr.playOpen) return l;
          if (en.length && pr.playEnemy) { const [a, d] = simulate([mkUnit(c, p.idx, l, false, -1, p)], en); if (a > 0 && d === 0) return l; }
        }
      }
      if (c && this.TT.dp) { // guard where the opponent's reply hurts most (a unit in base stays free to attack anywhere next turn)
        const locs = g.deployLocs(p, c).filter((l) => l === BASE || g.battlefields[l].controller === p.idx);
        if (locs.length > 1) {
          const sc = (l) => { const u = mkUnit(c, p.idx, l, true, -5, p); g.units.push(u); try { return this.planScore(g, p) - (l !== BASE && !u.ganking ? this.TT.dpf : 0); } finally { g.units.splice(g.units.indexOf(u), 1); } };
          return maxBy(locs, sc);
        }
      }
      const bare = g.deployLocs(p).filter((l) => l !== BASE && !g.unitsAt(l).some((u) => u.owner === p.idx));
      return bare.length ? bare[0] : BASE;
    }
    // ---- Move planner with a look at the opponent's reply (2-ply). Every ready unit gets a destination (stay or a
    // battlefield); each plan is scored by points this turn, the opponent's hold + counterattack on their turn, our
    // holds on the turn after, and units lost/killed on the way. Fights use fast snapshots of the units' numbers.
    snapU(u, next = false) {
      const tmp = next ? u.temp || 0 : 0, m = Math.max(0, u.might - tmp);
      const a = next ? m + u.prof.assault + u.bsum("assault") : u.combat(true), d = next ? m + u.prof.shield + u.bsum("shield") : u.combat(false);
      return { u, a, d, hp: next ? Math.max(1, m) : u.lethal, tier: Game.dmgTier(u, false), v: Math.max(0, m) + u.card.energy * 0.35 + (u.card.isChampion ? 1 : 0) + (u.card.token ? -0.5 : 0) };
    }
    // Who survives: A attack D (snapshots), bonus = extra damage a side may add with tricks.
    static fastFight(A, D, bonusA = 0, bonusD = 0) {
      const hit = (total, T) => { const dead = new Set(); const o = [...T].sort((x, y) => (x.tier - y.tier) || (x.hp - y.hp));
        o.forEach((t, i) => { if (total <= 0) return; const amt = i === o.length - 1 ? total : Math.min(total, t.hp); if (amt >= t.hp) dead.add(t); total -= amt; }); return dead; };
      const dD = hit(A.reduce((s, x) => s + x.a, 0) + (A.length ? bonusA : 0), D), dA = hit(D.reduce((s, x) => s + x.d, 0) + (D.length ? bonusD : 0), A);
      return [A.filter((x) => !dA.has(x)), D.filter((x) => !dD.has(x))];
    }
    // Smallest group (strongest first, then trimmed) of `force` that wins at a battlefield defended by `def`.
    static winGroup(force, def, bonusA, bonusD) {
      const f = [...force].sort((x, y) => y.a - x.a), grp = [];
      let ok = false;
      for (const x of f) { grp.push(x); const [a, d] = GreedyAgent.fastFight(grp, def, bonusA, bonusD); if (!def.length || (a.length && !d.length)) { ok = true; break; } }
      if (!ok) return null;
      for (const x of [...grp].sort((p, q) => p.a - q.a)) { const t = grp.filter((y) => y !== x); if (!t.length) continue; const [a, d] = GreedyAgent.fastFight(t, def, bonusA, bonusD); if (a.length && !d.length) grp.splice(grp.indexOf(x), 1); }
      return grp;
    }
    planEval(g, p, ctx, assign) {
      const me = p.idx, op = g.opp(me), win = ctx.win, W = ctx.W;
      let score = 0, mat = 0, pts = p.points, conq = 0;
      const ctrl = [], mine = [], theirs = [];
      const scored = new Set(p.scored);
      // Fights first in the order the bot executes them: open battlefields, then contested ones.
      const order = [...g.battlefields].sort((a, b) => (ctx.en[a.idx].length > 0) - (ctx.en[b.idx].length > 0));
      for (const bf of order) {
        const i = bf.idx, arr = ctx.R.filter((x, k) => assign[k] === i);
        let my = ctx.mine[i].filter((x) => !ctx.R.includes(x) || assign[ctx.R.indexOf(x)] === i).concat(arr.filter((x) => !ctx.mine[i].includes(x)));
        let en = ctx.en[i], c = bf.controller;
        if (arr.length && en.length) {
          const [a, d] = GreedyAgent.fastFight(my, en, ctx.myTrick, ctx.oppTrickNow);
          for (const x of my) if (!a.includes(x)) mat -= x.v; for (const x of en) if (!d.includes(x)) mat += x.v;
          if (a.length && !d.length) { my = a; en = []; } else if (d.length) { my = a.length ? [] : []; en = d; if (!a.length && c !== op) c = op; } else { my = []; en = []; c = null; }
          if (a.length && d.length) my = []; // attackers recalled (rule 466.1.a.2)
        }
        if (my.length && !en.length && c !== me) {
          c = me;
          if (!scored.has(i)) {
            if (pts + 1 >= win && !g.battlefields.every((b) => b.idx === i || scored.has(b.idx))) score += 0.3; // final point blocked: a card
            else { pts++; conq++; }
            scored.add(i);
          }
        }
        ctrl[i] = c; mine[i] = my; theirs[i] = en;
      }
      if (pts >= win) return 1000 + mat;
      score += (pts - p.points) * ctx.wMy;
      // Opponent's turn: holds, then their units (all ready, healed) attack where they win.
      const o = g.players[op]; let opts = o.points;
      for (const bf of g.battlefields) if (ctrl[bf.idx] === op) opts++;
      const force = ctx.oppForce.filter((x) => g.battlefields.every((b) => !theirs[b.idx].includes(x) || x.u.loc === BASE || x.u.ganking));
      let pool = force.filter((x) => x.u.loc === BASE || x.u.ganking);
      const targets = g.battlefields.filter((b) => ctrl[b.idx] !== op).map((b) => ({ b, def: mine[b.idx].map((x) => ctx.nextOf.get(x.u) || x) }))
        .sort((a, b) => (b.def.length === 0) - (a.def.length === 0) || (ctrl[b.b.idx] === me) - (ctrl[a.b.idx] === me));
      let lost = 0, oconq = 0;
      for (const t of targets) {
        const grp = GreedyAgent.winGroup(pool, t.def, ctx.oppTrickNext, 0);
        if (!grp) continue;
        const cost = GreedyAgent.fastFight(grp, t.def, ctx.oppTrickNext, 0)[0];
        const oLoss = grp.filter((x) => !cost.includes(x)).reduce((s, x) => s + x.v, 0), myLoss = t.def.reduce((s, x) => s + x.v, 0);
        if (oLoss > myLoss + this.TT.bad && opts + oconq + 1 < win) continue; // a bad trade for them
        pool = pool.filter((x) => !grp.includes(x)); oconq++; lost += myLoss; mat += oLoss * 0.7;
        ctrl[t.b.idx] = op;
      }
      if (opts + oconq >= win) return -500 + mat * W;
      let myHold = 0; for (const bf of g.battlefields) if (ctrl[bf.idx] === me) myHold++;
      score += myHold * ctx.wHold - (opts - o.points) * ctx.wOpp - oconq * ctx.wOpp;
      if (pts + myHold >= win) score += 30;
      return score + (mat - lost * 0.8) * W;
    }
    // Look-ahead version: the planner's best few move plans (and staying put) are each played out through the
    // opponent's next turn on a copy of the game; the best one is carried out.
    async *planMovesLook(g, p) {
      this._wantTop = true; let plans;
      try { this.bestPlan(g, p); plans = this._topPlans || []; } finally { this._wantTop = false; this._topPlans = null; }
      const T = this.TT, seen = new Set(), cands = [];
      for (const [v, mv] of plans) { const key = mv.map(([u, d]) => u.uid + ">" + d).sort().join(","); if (seen.has(key)) continue; seen.add(key); cands.push([v, mv]); if (cands.length >= (T.mk || 3)) break; }
      if (!seen.has("")) cands.push([plans.length ? Math.min(...plans.map((x) => x[0])) : 0, []]);
      if (cands.length < 2) { yield* this.planMoves(g, p); return; }
      this._rs = (this._rs || 0) + 1;
      const sum = cands.map(() => 0), sq = cands.map(() => 0), n = cands.map(() => 0), t0 = Date.now();
      for (let r = 0; r < (T.mn || 1); r++) {
        if (r > 0 && Date.now() - t0 > (T.ms || 250)) break;
        const seed = (g.turn * 7919 + this._rs * 104729 + r * 15485863) >>> 0;
        for (let i = 0; i < cands.length; i++) { const v = await this.rollout(g, p, { moves: cands[i][1] }, seed); if (g instanceof LiveGame) await sleep(0); if (v == null) continue; sum[i] += v; sq[i] += v * v; n[i]++; }
      }
      let best = null, bv = -Infinity;
      cands.forEach((c, i) => { if (!n[i]) return; const m = sum[i] / n[i], sd = Math.sqrt(Math.max(0, sq[i] / n[i] - m * m)); const v = m - (T.rsd || 0) * sd + c[0] * (T.mh ?? 0.05); if (v > bv) { bv = v; best = c; } });
      if (!best) { yield* this.planMoves(g, p); return; }
      yield* this.movesInOrder(g, p, best[1]);
    }
    *movesInOrder(g, p, plan) {
      const dests = [...new Set(plan.map((m) => m[1]))].sort((a, b) => g.unitsAt(a).some((u) => u.owner !== p.idx) - g.unitsAt(b).some((u) => u.owner !== p.idx));
      for (const d of dests) {
        const us = plan.filter((m) => m[1] === d).map((m) => m[0]).filter((u) => g.units.includes(u) && !u.exhausted && u.loc !== d && u.owner === p.idx);
        if (us.length) yield [us, d];
      }
    }
    *planMoves(g, p) {
      if (this.noMoves) return;
      for (let it = 0; it < 8; it++) {
        const plan = this.bestPlan(g, p);
        if (!plan) return;
        // Open battlefields first, then the fights.
        const dests = [...new Set(plan.map((m) => m[1]))].sort((a, b) => g.unitsAt(a).some((u) => u.owner !== p.idx) - g.unitsAt(b).some((u) => u.owner !== p.idx));
        const d = dests[0];
        const us = plan.filter((m) => m[1] === d).map((m) => m[0]).filter((u) => g.units.includes(u) && !u.exhausted && u.loc !== d);
        if (!us.length) return;
        yield [us, d];
      }
    }
    bestPlan(g, p, score = false) { return withBMemo(() => this.bestPlan0(g, p, score)); }
    bestPlan0(g, p, score = false) {
      const me = p.idx, op = g.opp(me), T = this.TT;
      const Ru = g.unitsOf(me).filter((u) => !u.exhausted && !u.noMove && (u.loc === BASE || u.ganking));
      this._planScore = null;
      if (!Ru.length && !score) return null;
      const snaps = new Map(); for (const u of g.units) snaps.set(u, this.snapU(u));
      const nextOf = new Map(); for (const u of g.units) nextOf.set(u, this.snapU(u, true));
      const R = Ru.sort((a, b) => b.combat(true) - a.combat(true)).slice(0, 7).map((u) => snaps.get(u));
      const o = g.players[op], oppReady = o.runes.filter((r) => !r.exhausted).length;
      const late = Math.max(p.points, o.points) >= VICTORY_SCORE - 3;
      const ctx = {
        R, win: g.winPts(), W: late ? T.Wl : T.W, wMy: 1, wHold: T.hold, wOpp: T.opp,
        mine: g.battlefields.map((b) => g.unitsAt(b.idx).filter((u) => u.owner === me).map((u) => snaps.get(u))),
        en: g.battlefields.map((b) => g.unitsAt(b.idx).filter((u) => u.owner === op).map((u) => snaps.get(u))),
        oppForce: g.unitsOf(op).map((u) => nextOf.get(u)), nextOf,
        myTrick: this.trickMight(g, p),
        oppTrickNow: o.hand.length && oppReady >= 2 ? T.trN : 0,
        oppTrickNext: o.hand.length ? T.trX : 0,
      };
      const nb = g.battlefields.length, n = R.length;
      const optsFor = R.map((x) => [x.u.loc, ...g.battlefields.map((b) => b.idx).filter((i) => i !== x.u.loc)]);
      const assign = R.map((x) => x.u.loc);
      const stay = this.planEval(g, p, ctx, assign);
      let best = stay, bestA = [...assign];
      const rec = (k) => {
        if (k === n) { const v = this.planEval(g, p, ctx, assign); if (v > best + 1e-9) { best = v; bestA = [...assign]; }
          if (top) { top.push([v, [...assign]]); if (top.length > 24) { top.sort((x, y) => y[0] - x[0]); top.length = 12; } } return; }
        for (const d of optsFor[k]) { assign[k] = d; rec(k + 1); }
        assign[k] = R[k].u.loc;
      };
      const top = this._wantTop ? [] : null;
      rec(0);
      if (top) this._topPlans = top.sort((x, y) => y[0] - x[0]).map(([v, A]) => [v, R.map((x, k) => [x.u, A[k]]).filter(([u, d]) => d !== u.loc)]);
      this._planScore = best;
      if (best <= stay + T.thr) return null;
      const moves = R.map((x, k) => [x.u, bestA[k]]).filter(([u, d]) => d !== u.loc);
      return moves.length ? moves : null;
    }
    *planMovesGreedy(g, p) {
      const me = p.idx, op = g.opp(me);
      // Ready units in base, plus Ganking units at a battlefield that someone else keeps guarding.
      const ready = () => g.unitsOf(me).filter((u) => !u.exhausted && (u.loc === BASE
        || (u.ganking && g.unitsAt(u.loc).filter((x) => x.owner === me).length > 1)));
      const bfs = [...g.battlefields].sort((a, b) => (a.controller !== op) - (b.controller !== op));
      for (const bf of bfs) {
        if (bf.controller === me) continue;
        const avail = ready().sort((a, b) => b.combat(true) - a.combat(true));
        if (!avail.length) return;
        const en = g.unitsAt(bf.idx).filter((u) => u.owner === op);
        if (!en.length) { yield [[avail.reduce((a, b) => (b.might < a.might ? b : a))], bf.idx]; continue; }
        let group = [], ok = false;
        const trick = this.trickMight(g, p);
        const sim = (grp) => { if (!trick || !grp.length) return simulate(grp, en); const top = maxBy(grp, (u) => u.might); top.temp += trick; const r = simulate(grp, en); top.temp -= trick; return r; };
        for (const u of avail) { group.push(u); const [a, d] = sim(group); if (a > 0 && d === 0) { ok = true; break; } }
        if (!ok && bf.controller === op) {
          // Can't take it, but a battlefield the enemy holds scores for them every turn: trading so nobody holds it is
          // worth it when what we lose is not much more than what they lose (or they are about to win).
          const lethalGroup = []; let traded = false;
          for (const u of avail) { lethalGroup.push(u); const [, d] = sim(lethalGroup); if (d === 0) { traded = true; break; } }
          const mine = lethalGroup.reduce((s, u) => s + u.might + u.card.energy * 0.3, 0), theirs = en.reduce((s, u) => s + u.might + u.card.energy * 0.3, 0);
          const urgent = g.players[op].points >= VICTORY_SCORE - 2;
          if (traded && mine <= theirs + (urgent ? 6 : 2)) yield [lethalGroup, bf.idx];
          continue;
        }
        if (!ok) continue;
        for (const u of [...group].sort((a, b) => a.combat(true) - b.combat(true))) {
          const trial = group.filter((x) => x !== u);
          if (trial.length) { const [a, d] = sim(trial); if (a > 0 && d === 0) group = trial; }
        }
        yield [group, bf.idx];
      }
      const threat = g.unitsOf(op, BASE).reduce((s, u) => s + u.might, 0);
      for (const bf of g.battlefields.filter((b) => b.controller === me)) {
        let guard = g.unitsAt(bf.idx).filter((u) => u.owner === me).reduce((s, u) => s + u.combat(false), 0);
        const send = [];
        for (const u of ready().sort((a, b) => b.might - a.might)) { if (guard >= threat) break; send.push(u); guard += u.combat(false); }
        if (send.length && guard >= threat) yield [send, bf.idx]; // guards that can't stop the attack would just die there
      }
    }
    // Biggest "+N Might this turn" we could still cast in the fight (pump spells / Quick-Draw gear we can pay for).
    trickMight(g, p) {
      let m = 0;
      for (const c of g.playable(p, "showdown")) { if (c.type === "Unit") continue; const pr = profile(c);
        for (const e of pr.effects) if ((e.kind === "pump" || (e.kind === "grant" && e.might)) && e.amount !== undefined) m = Math.max(m, e.amount || e.might || 0); }
      return m;
    }
    outcome(g, p, loc) {
      const here = g.unitsAt(loc), mine = here.filter((u) => u.owner === p.idx), theirs = here.filter((u) => u.owner !== p.idx);
      if (g.attacker === p.idx) { const [a, d] = simulate(mine, theirs); return (a > 0 && d === 0 ? 5 : 0) + a - d; }
      const [a, d] = simulate(theirs, mine); return (d > 0 && a === 0 ? 5 : 0) + d - a;
    }
    async showdownPlay(g, p, loc) {
      if (!(this.look ?? this.TT.look) || this.roll || !this.TT.sd) return this.showdownPick(g, p, loc);
      const rank = []; this._sdRank = rank;
      try { this.showdownPick(g, p, loc); } finally { this._sdRank = null; }
      if (!rank.length) return null;
      const seen = new Set(), cands = [];
      for (const [v, ch] of rank.sort((a, b) => b[0] - a[0])) { const k = (ch[0] ? ch[0].name : ch[2].ability) + "|" + (ch[1] ? ch[1].uid : ""); if (seen.has(k)) continue; seen.add(k); cands.push([v, ch]); if (cands.length >= (this.TT.sdk || 3)) break; }
      cands.push([0, null]);
      this._rs = (this._rs || 0) + 1;
      const seed = (g.turn * 7919 + this._rs * 104729) >>> 0;
      let best = cands[0][1], bv = -Infinity;
      for (const [v0, ch] of cands) { const r = await this.rolloutSd(g, p, loc, ch, seed); if (r == null) continue; const v = r + v0 * (this.TT.sdh ?? 0.05); if (v > bv) { bv = v; best = ch; } }
      return best;
    }
    // Play out the rest of a showdown (and its combat) on a copy of the game after choosing `ch` (null = pass), then the
    // rest of the turn, the next turn and the start of the one after; value of the position for p.
    async rolloutSd(g, p, loc, ch, seed) {
      let g2, map;
      try { [g2, map] = cloneGame(g, seed); } catch (e) { return null; }
      const mk = () => { const a = new GreedyAgent(); a.roll = true; return a; };
      g2.players.forEach((x) => (x.agent = mk()));
      const p2 = g2.players[p.idx], att = g.attacker, inCombat = g.combatLoc === loc;
      try {
        if (ch) { const x = { ...(ch[2] || {}) }; if (!await g2.doChoice(p2, [ch[0] ? map.get(ch[0]) || ch[0] : null, ch[1] ? map.get(ch[1]) || null : null, x])) return null; }
        await g2.showdown(g2.opp(p.idx), p.idx, loc);
        if (inCombat && att != null) { await g2.fight(att, loc); g2.combatLoc = null; }
        else if (att != null && g2.unitsAt(loc).some((u) => u.owner === att)) await g2.claim(g2.players[att], g2.battlefields[loc]);
        await g2.cleanup();
        const A = g2.players[g.active], B = g2.players[g2.opp(g.active)];
        for await (const s of A.agent.steps(g2, A)) if (s) await g2.move(A, s[0], s[1]);
        await g2.endTurn(A); g2.active = B.idx; g2.turn++; await g2.takeTurn(B);
        g2.active = A.idx; g2.turn++; await g2.startTurn(A);
      } catch (e) {
        if (!(e instanceof GameOver)) { if (GreedyAgent.debug) console.log("sd rollout error", e.stack.split("\n").slice(0, 3).join(" | ")); return null; }
      }
      return this.evalState(g2, p.idx);
    }
    showdownPick(g, p, loc) {
      // Candidates: [card, extra opts, effects]. Spells from hand / hidden / trash (Flow), Quick-Draw gear, abilities, Ambush units.
      const cands = [];
      for (const c of g.playable(p, "showdown")) {
        const prof = profile(c);
        if (c.type === "Unit") { cands.push([c, {}, null, true]); continue; }
        cands.push([c, {}, c.type === "Gear" ? [{ kind: "pump", amount: prof.equip || 0 }] : prof.effects]);
      }
      for (const b of g.hiddenPlayable(p)) if (b.idx === loc && b.hidden.card.type === "Spell") cands.push([b.hidden.card, { fromHidden: b.idx }, profile(b.hidden.card).effects]);
      for (const c of g.flowPlayable(p, "showdown")) cands.push([c, { flow: true }, profile(c).effects]);
      for (const a of g.usableAbilities(p, "showdown")) cands.push([null, { ability: a.key }, a.ab.effects, false, a]);
      if (!cands.length) return null;
      const base = this.outcome(g, p, loc), here = g.unitsAt(loc);
      let best = 0, choice = null;
      for (const [c, extra, effs, isAmbush, a] of cands) {
        if (isAmbush) { // try the unit at this battlefield
          const u = g.spawn(p.idx, c, loc, true), gain = this.outcome(g, p, loc) - base - 0.5;
          g.units.splice(g.units.indexOf(u), 1); g.uid--;
          if (gain > best) { best = gain; choice = [c, null, extra]; }
          if (this._sdRank && gain > 0) this._sdRank.push([gain, [c, null, extra]]);
          continue;
        }
        const pen = a && a.ab.sacrifice ? (a.kind === "unit" ? 2 : 1) : 0;
        const card = c || (a && a.card), txt = card ? String(card.text || "") : "";
        const est = effs.flatMap((e) => { // scripted tricks: read the printed "+N / -N Might", "Stun", "Assault N"
          if (e.kind !== "script") return [e];
          const out = [], pm = /give (?:a|an|another)? ?(?:friendly )?unit[^.]*?\+(\d+) Might/i.exec(txt), mm = /-(\d+) Might/i.exec(txt), as = /\[Assault (\d+)\]/i.exec(txt);
          if (pm) out.push({ kind: "pump", amount: +pm[1] }); if (as && !pm) out.push({ kind: "pump", amount: +as[1] }); if (mm) out.push({ kind: "debuff", amount: +mm[1] }); if (/\bstun\b/i.test(txt)) out.push({ kind: "stun" });
          return out; });
        const pw0 = c ? this.pwCost(g, p, this.cardPw(g, p, c)) * 0.5 : 0;
        for (const e of est) {
          if (!["damage", "kill", "stun", "pump", "buff", "recall", "bounce", "debuff"].includes(e.kind)) continue;
          const friendly = ["pump", "buff"].includes(e.kind);
          for (const t of here.filter((u) => (u.owner === p.idx) === friendly && !(a && a.kind === "unit" && a.ab.sacrifice && u === a.unit))) {
            const gain = this.tryEffect(g, p, loc, e, t) - base - pen - pw0;
            if (gain > best) { best = gain; choice = [c, t, extra]; }
            if (this._sdRank && gain > 0) this._sdRank.push([gain, [c, t, extra]]);
          }
        }
      }
      return choice;
    }
    // Counter an enemy spell that costs 3+ or hurts our units; the cheapest counter that can.
    respond(g, p, item) {
      if (item.p === p.idx) return null;
      const hasC = (c, mode) => (mode != null ? profile(c).modes[mode].effects : profile(c).effects).find((e) => e.kind === "counter");
      const opts = [];
      for (const c of g.playable(p, "reaction")) {
        const prof = profile(c);
        if (hasC(c)) opts.push([c, {}]);
        else if (prof.modes) prof.modes.forEach((m, i) => { const e = hasC(c, i); if (e && g.counterTargets(p, e).includes(item)) opts.push([c, { mode: i }]); });
      }
      for (const c of g.flowPlayable(p, "reaction")) if (hasC(c)) opts.push([c, { flow: true }]);
      for (const b of g.hiddenPlayable(p)) if (hasC(b.hidden.card)) opts.push([b.hidden.card, { fromHidden: b.idx }]);
      const ok = opts.filter(([c, x]) => { const e = hasC(c, x.mode); return e && g.counterTargets(p, e).includes(item); });
      if (!ok.length) return null;
      const ic = item.card, ip = item.kind === "spell" ? profile(ic) : { effects: [] };
      const effs = item.kind === "spell" ? ip.effects : item.kind === "trigger" ? item.effs || [] : (item.card && profile(item.card).abilities.flatMap((a) => a.effects)) || [];
      const hurts = (item.target && item.target.owner === p.idx) || effs.some((e) => ["damage_all", "damage_all_enemy", "point", "damage_multi"].includes(e.kind));
      if (!hurts && (ic.energy || 0) + (ic.power || 0) < 3) return null;
      const [c, x] = ok.sort((a, b) => (a[0].energy + a[0].power) - (b[0].energy + b[0].power))[0];
      return [c, null, x];
    }
    tryEffect(g, p, loc, e, t) {
      const s = [t.damage, t.stunned, t.temp, t.buffed, t.loc];
      if (e.kind === "damage") t.damage += e.amount; else if (e.kind === "kill") t.damage += 1e4;
      else if (e.kind === "stun") t.stunned = true; else if (e.kind === "pump") t.temp += e.amount; else if (e.kind === "debuff") t.temp -= e.amount;
      else if (e.kind === "buff") t.buffed = true; else t.loc = BASE;
      if (t.damage >= Math.max(1, t.might)) t.loc = BASE;
      const v = this.outcome(g, p, loc);
      [t.damage, t.stunned, t.temp, t.buffed, t.loc] = s;
      return v;
    }
  }


  // ---------------------------------------------------------------- live game (a person plays one side)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // HumanAgent hands decisions to the UI. ui = {mulligan(g,p) -> Promise<cards>, main(g,p) -> Promise (resolves on
  // end of turn), showdown(g,p,loc) -> Promise<[card,target]|null>}. Targets the person did not pick fall back to
  // the base Agent's automatic choice.
  class HumanAgent extends Agent {
    constructor(ui) { super(); this.ui = ui; this.human = true; }
    // Decisions while an effect resolves: the UI asks the person (each returns a promise).
    mayPay(g, p, cost, effs, trigger, source) { return this.ui.mayPay(g, p, cost, effs, source, trigger); }
    burnWho(g, p, k) { return this.ui.burnWho(g, p, k); }
    moveDest(g, p, u) { return this.ui.moveDest(g, p, u, false); }
    playLoc() { return BASE; } // only used if the UI has no picker
    enemyDest(g, p, u) { return this.ui.moveDest(g, p, u, true); }
    predict(g, p, cards) { return this.ui.predict(g, p, cards); }
    pickMode(g, p, card) { return this.ui.pickMode(g, p, card); }
  }

  class LiveGame extends Game {
    constructor(deckA, deckB, agentA, agentB, opts = {}) {
      super(deckA, deckB, agentA, agentB, { ...opts, log: true });
      this.onUpdate = opts.onUpdate || (() => {});
      this.delay = opts.delay ?? 650;
      this.phase = "setup"; this.busy = false;
    }
    async pause(ms = this.delay) { this.onUpdate(); if (ms) await sleep(ms); }
    async start() {
      try {
        this.setupDraw();
        this.phase = "mulligan";
        for (const p of this.players) this.mulligan(p, p.agent.human ? await p.agent.ui.mulligan(this, p) : p.agent.mulligan(this, p));
        this.active = this.first;
        for (;;) {
          this.turn++;
          if (this.turn > MAX_TURNS) this.end(null, "Turn limit");
          const p = this.players[this.active];
          this.phase = "start"; await this.startTurn(p);
          this.phase = "main"; await this.pause(p.agent.human ? 0 : this.delay);
          if (p.agent.human) await p.agent.ui.main(this, p);
          else for await (const st of p.agent.steps(this, p)) { if (st) await this.move(p, st[0], st[1]); await this.pause(); }
          this.phase = "end"; await this.endTurn(p);
          if (this.extraTurn === this.active) this.extraTurn = null; else this.active = this.opp(this.active); // Time Warp: take another turn
        }
      } catch (e) { if (!(e instanceof GameOver)) { this.error = e; this.endReason = "Error: " + e.message; } }
      this.phase = "over"; this.onUpdate();
      return this;
    }
    moveLive(p, units, dest) { return this.move(p, units, dest); }
    // Which units a person must pick for a card: "enemy", "friendly" or null.
    targetKind(card, mode = null) {
      const prof = profile(card);
      if (prof.modes && mode != null && prof.modes[mode]) return effectsTarget([...prof.effects.filter((e) => e.trigger === "play"), ...prof.modes[mode].effects], card.type === "Unit");
      if (card.type === "Gear") return prof.quickdraw && prof.equip != null ? "friendly" : null; // other gear goes to the base; Equip is separate (818)
      return effectsTarget(prof.effects.filter((e) => e.trigger === "play" && !(e.paid && !this._uiPaid)), card.type === "Unit");
    }
    // Location a card's (or ability's) chosen unit must be at: "bf", "base" or null.
    targetLoc(card, mode = null) {
      const prof = profile(card), l = effsLoc([...prof.effects.filter((e) => e.trigger === "play"), ...(prof.modes && mode != null && prof.modes[mode] ? prof.modes[mode].effects : [])]);
      if (l || !prof.scripted) return l;
      // Scripted cards: read it from the text, for the phrase that matches who may be chosen.
      const kind = this.targetKind(card, mode), t = normText(card.text || "");
      const m = t.match(/\b(friendly|enemy|a|an|another)\s(?:[\w-]+\s)?unit (at a battlefield|in your base)\b/);
      if (!m || (kind === "friendly" && !/friendly/.test(m[0])) || (kind === "enemy" && /friendly/.test(m[0]))) return null;
      return m[2] === "in your base" ? "base" : "bf";
    }
    abilityTargetLoc(key, p) { const a = this.abilitiesOf(p).find((x) => x.key === key); return a ? effsLoc(a.ab.effects) : null; }
    abilityTargetKind(key, p) {
      const a = this.abilitiesOf(p).find((x) => x.key === key);
      return a ? effectsTarget(a.ab.effects, false) : null;
    }
  }

  const locOkE = (e, u) => !(e && ((e.atBf && u.loc === BASE) || (e.inBase && u.loc !== BASE)));
  function effsLoc(effs) { const e = effs.find((x) => x.atBf || x.inBase); return e ? (e.atBf ? "bf" : "base") : null; }
  function effectsTarget(effs, isUnit) {
    const ks = effs.map((e) => e.kind);
    const sc = effs.find((e) => e.kind === "script" && e.tgt);
    if (sc) return sc.tgt;
    const harm = effs.filter((e) => ["damage", "kill", "stun", "bounce", "recall", "debuff", "damage_multi", "move_enemy"].includes(e.kind));
    if (harm.length) return harm[0].side === "any" ? "any" : "enemy";
    if (!isUnit && effs.some((e) => ["buff", "pump", "ready_unit"].includes(e.kind) && e.side === "any")) return "any";
    if (!isUnit && (ks.some((k) => ["buff", "pump", "ready_unit", "move_friend"].includes(k)) || effs.some((e) => e.kind === "grant" && ["friendly", "other"].includes(e.who)))) return "friendly";
    return null;
  }

  // Medium: the greedy bot with noise. It sometimes skips a good play, a move or a reaction.
  GreedyAgent.T = { W: 0.16, Wl: 0.1, hold: 0.9, opp: 1, trN: 1, trX: 1, bad: 3, thr: 0.05, ks: 0, kp: 1, dp: 0, dpf: 0.3, look: 1, ms: 250, mn: 3, var: 2, mul: 3, par: 0.6, bh: 0.1, sd: 1, sdk: 3, sdh: 0.05, mv: 1, mk: 5, mh: 0.05, depth: 0, rk: 6, rn: 5, rh: 0.05, rstop: 1, cl: 1, ep: 0.5, em: 0.15, eh: 0.3, er: 0.35, ec: 0.6 };
  class MediumAgent extends GreedyAgent {
    get look() { return false; }
    value(g, p, c, effOverride = null) {
      const [v, t] = super.value(g, p, c, effOverride);
      if (effOverride) return [v, t];
      if (g.rng.random() < 0.3) return [0, null];
      return [v * (0.6 + g.rng.random() * 0.8), t];
    }
    *planMoves(g, p) { for (const m of super.planMoves(g, p)) if (g.rng.random() > 0.25) yield m; }
    showdownPlay(g, p, loc) { return g.rng.random() < 0.4 ? null : super.showdownPlay(g, p, loc); }
    respond(g, p, item) { return g.rng.random() < 0.3 ? null : super.respond(g, p, item); }
  }

  const AGENTS = { greedy: GreedyAgent, random: RandomAgent, easy: RandomAgent, medium: MediumAgent, hard: GreedyAgent };

  return { script, SCRIPTS, makeCard, maxBy, simulate, HARMFUL, makeRng, loadPool, uniqueCards, profile, deckFromJson, deckToJson, validate, randomDeck, legendsWithChampions,
    unsupportedText, Game, LiveGame, HumanAgent, GameOver, AGENTS, VICTORY_SCORE, BASE, MULLIGAN_MAX };
})();

if (typeof module !== "undefined") { module.exports = RB; require("./scripts.js"); }
