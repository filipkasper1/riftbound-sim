// ------------------------------------------------------------------ card art (procedural, no images)
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
const dcol = (d) => DOMCOL[d] || "#6b7280";
function artBg(c) {
  const h = hash(c.name), d0 = dcol(c.domains[0]), d1 = dcol(c.domains[1] || c.domains[0]);
  const x = 15 + (h % 70), y = 15 + ((h >>> 8) % 60), hue = (h >>> 16) % 360, ang = (h >>> 4) % 360;
  return `background:radial-gradient(circle at ${x}% ${y}%, rgba(255,255,255,.38), transparent 38%),` +
    `radial-gradient(circle at ${100 - x}% ${100 - y}%, hsl(${hue} 70% 45% / .55), transparent 55%),` +
    `radial-gradient(ellipse at 50% 120%, ${d1}, transparent 70%), linear-gradient(${ang}deg, ${d0}, #10121a 85%)`;
}
const frameBg = (c) => c.domains.length
  ? `linear-gradient(140deg, #f6e3a1, ${dcol(c.domains[0])} 28%, ${dcol(c.domains[1] || c.domains[0])} 72%, #7a5810)`
  : "linear-gradient(140deg, #f6e3a1, #8d8a80 40%, #4b4a45 75%, #7a5810)";
// Official card scans are hot-linked from the riftbound.gg CDN (not stored here). If the host page blocks
// outside images (as the Claude artifact viewer does), every image fails and the procedural art stays.
const IMG = { on: store.get("rb-img") !== "0", ok: 0, fail: 0 };
const imgUrl = (c) => (IMG.on && c.img && !(IMG.fail >= 3 && !IMG.ok) ? `https://static.dotgg.gg/riftbound/cards/${encodeURIComponent(c.img)}.webp` : null);
// The board is re-rendered on every tap, which recreates the <img> tags. Lazy/async images then show blank for a frame
// (flicker on phones). So once a scan has loaded, keep a decoded copy in memory and render it eagerly and synchronously.
const IMGC = new Map();
function imgDone(el) { IMG.ok++; const u = el.getAttribute("src"); if (!IMGC.has(u)) { const im = new Image(); im.referrerPolicy = "no-referrer"; im.src = u; if (im.decode) im.decode().catch(() => {}); IMGC.set(u, im); } }
function scan(c, cls) {
  const u = imgUrl(c);
  if (!u) return "";
  return IMGC.has(u) ? `<img class="${cls}" src="${u}" alt="" decoding="sync" referrerpolicy="no-referrer" onerror="imgFail(this)">`
    : `<img class="${cls}" src="${u}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onload="imgDone(this)" onerror="imgFail(this)">`;
}
function imgFail(el) {
  el.remove(); IMG.fail++;
  if (IMG.fail === 3 && !IMG.ok) { const n = $("imgNote"); if (n) n.hidden = false; }
}
const glyph = (c) => `<svg aria-hidden="true"><use href="#g-${c.type === "Battlefield" ? "Field" : c.domains[0] || "Field"}"/></svg>`;
function ini(c) {
  const base = c.name.split(/\s+-\s+/)[0].replace(/[^\p{L}\s']/gu, " ").trim().split(/\s+/);
  return (base.length > 1 ? base[0][0] + base[1][0] : base[0].slice(0, 2)).toUpperCase();
}

function richText(text) {
  return esc(text || "").replace(/:rb_energy_(\d+):/g, '<span class="ic" title="Energy">$1</span>')
    .replace(/\{T\}/g, '<span class="ic dk" title="Exhaust"><i class="ri ri-exhaust"></i></span>')
    .replace(/\{(Fury|Calm|Mind|Body|Chaos|Order)\}/g, (m, d) => `<i class="ri ri-${d.toLowerCase()} pi" title="Power: ${DOMPL[d]}"></i>`)
    .replace(/\{Rainbow\}/g, '<i class="ri ri-wild pi" title="Power of any domain"></i>')
    .replace(/:rb_might:/g, '<span class="ic dk" title="Might"><i class="ri ri-might"></i></span>').replace(/\[([A-Za-z ]+\d*)\](\[&gt;\])?/g, (m, k) => `<span class="kw k-${k.split(" ")[0].toLowerCase()}">${k}</span>`)
    .replace(/ \/ /g, "<br>");
}
// Ability text on buttons and menus: icons instead of :rb_energy_1: / {T}, never cut short.
const abHtml = (t) => richText(String(t || "Use ability").replace(/\[(Action|Reaction)\]\[>\]\s*/g, "$1 — "));
function prettyText(card) {
  return { html: richText(card.text), unsup: RB.profile(card).unsupported };
}
function costGems(c) {
  // Power pips use the official domain icons; a dual-domain card alternates its two domains.
  const ds = c.domains.length ? c.domains : ["Rune"];
  // Signature cards: each Power can be paid with either of the legend's colours, so every pip shows both halves.
  if (c.signature && ds.length > 1) return `<span class="e" title="Energy">${c.energy}</span>` + Array.from({ length: c.power }, () =>
    `<span class="pw dual" title="Power: ${ds.map((d) => DOMPL[d] || d).join(" or ")}">${ds.slice(0, 2).map((d) => `<i class="ri ri-${DOMCOL[d] ? d.toLowerCase() : "rune"}"></i>`).join("")}</span>`).join("");
  return `<span class="e" title="Energy">${c.energy}</span>` + Array.from({ length: c.power }, (_, i) => { const d = ds[i % ds.length];
    return `<span class="pw ri ri-${DOMCOL[d] ? d.toLowerCase() : "rune"}" title="Power: ${DOMPL[d] || d}"></span>`; }).join("");
}
const shortName = (c) => c.name.replace(/ - Starter$/, "");
function cardFrame(c, attrs = "", cls = "") {
  // Laid out like a printed Riftbound card: full-bleed art on top, cost circle, might tab, type tags, domain-coloured
  // name bar, light rules box. The official scan sits underneath as the art, aligned 1:1, and our larger type covers its text.
  const t = prettyText(c).html, full = /\bbig\b/.test(cls);
  const d0 = c.domains[0] || "None", d1 = c.domains[1] || d0;
  const tags = (c.tags || []).filter((x) => !/^(Signature|Champion)$/i.test(x)).slice(0, 2);
  const num = c.img ? c.img.replace(/-0*(\d+)/, (m, n) => " • " + n.padStart(3, "0")) : "";
  return `<button class="cf rb t-${(c.type || "").toLowerCase()} d0-${d0} d1-${d1} ${c.type === "Spell" ? "spell" : ""} ${cls}" ${attrs} aria-label="${esc(c.name)}">
    <span class="fr"><span class="inr">
      <span class="art" style="${artBg(c)}">${glyph(c)}<span class="ini">${ini(c)}</span>${full ? "" : scan(c, "crop")}</span>
      <span class="ty"><b>${TYPEPL[c.type] || c.type}</b>${c.signature ? "<i>Signature</i>" : ""}${tags.map((x) => `<i>${esc(x)}</i>`).join("")}</span>
      <span class="dico"><i class="ri ri-${DOMCOL[d0] ? d0.toLowerCase() : "rune"}"></i></span>
      <span class="nb">${esc(shortName(c))}</span>
      <span class="tx"><span class="clamp">${t || "&nbsp;"}</span></span>
      <span class="ft">${esc(num)}</span>
    </span></span>
    ${["Battlefield", "Legend"].includes(c.type) ? "" : `<span class="cost">${costGems(c)}</span>`}
    ${c.type === "Unit" ? `<span class="mt"><i class="ri ri-might"></i><span>${c.might}</span></span>` : ""}
    ${c.isChampion ? '<span class="champ">CHAMPION</span>' : ""}${full ? scan(c, "scan") : ""}</button>`;
}

// ------------------------------------------------------------------ play state
let ME = 0, BOTI = 1, FOE = "Bot", FOEL = "bot"; // online: ME is your seat, FOE the other person's name
const ui = { mode: "idle", sel: new Set(), pending: null, mullPick: new Set(), mullRes: null, turnRes: null, turnRej: null, sdRes: null, sdLoc: null, busy: false };
// Visual effects: what changed since the last render, with start times so re-renders keep animations continuous.
const fx = { prev: new Map(), enter: new Map(), moved: new Map(), hit: new Map(), float: new Map(), ghosts: [], clash: null, spot: null, banner: null,
  ptsPrev: [0, 0], ptsT: [0, 0], ptsFrom: [0, 0], lineIdx: 0, timer: null };
const now = () => performance.now();
const live = (t0, dur) => t0 != null && now() - t0 < dur;
const delay = (t0) => `animation-delay:-${Math.round(now() - t0)}ms`;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
// Tapping: exhausted cards turn 90 degrees. The turn animates only on the render where the state changed.
const exPrev = new Map(), tapT = new Map();
function tapCls(key, ex) { const pv = exPrev.get(key); exPrev.set(key, ex); if (pv !== undefined && pv !== ex) tapT.set(key, now()); const t = tapT.get(key);
  return !reduced && live(t, 420) ? { cls: ex ? " tapin" : " tapout", st: `--tapd:-${Math.round(now() - t)}ms;` } : { cls: "", st: "" }; }

function resetFx() {
  Object.assign(fx, { prev: new Map(), enter: new Map(), moved: new Map(), hit: new Map(), float: new Map(), ghosts: [], clash: null, spot: null, banner: null,
    ptsPrev: [0, 0], ptsT: [0, 0], ptsFrom: [0, 0], lineIdx: 0, zones: null, flights: [] });
}

function diffFx() {
  const t = now(), alive = new Set(), snd = [];
  for (const u of G.units) {
    alive.add(u.uid);
    const p = fx.prev.get(u.uid);
    if (!p) { fx.enter.set(u.uid, t); snd.push(u.owner === ME ? "card" : "botcard"); }
    else {
      if (u.damage > p.dmg) { fx.hit.set(u.uid, t); fx.float.set(u.uid, { txt: "−" + (u.damage - p.dmg), t0: t }); snd.push("hit"); }
      if (u.loc !== p.loc) { fx.moved.set(u.uid, t); snd.push("move"); }
      if ((u.buffed && !p.buffed) || (u.empowered && !p.emp)) snd.push("buff");
      if (u.stunned && !p.stun) snd.push("stun");
    }
  }
  for (const [uid, p] of fx.prev) if (!alive.has(uid)) { fx.ghosts.push({ ...p, uid, t0: t }); snd.push("death"); }
  fx.ghosts = fx.ghosts.filter((g) => live(g.t0, 800));
  fx.prev = new Map(G.units.map((u) => [u.uid, { dmg: u.damage, loc: u.loc, card: u.card, owner: u.owner, might: u.might, buffed: u.buffed, emp: u.empowered, stun: u.stunned }]));
  G.players.forEach((p, i) => { if (p.points > fx.ptsPrev[i]) { fx.ptsFrom[i] = fx.ptsPrev[i]; fx.ptsT[i] = t; snd.push(i === ME ? "score" : "scoreBot"); } fx.ptsPrev[i] = p.points; });
  { const me = G.players[ME], h = me.hand.length, r = me.runes.length; if (fx.sndHand != null && h > fx.sndHand) snd.push("draw"); if (fx.sndRunes != null && r > fx.sndRunes) snd.push("rune"); fx.sndHand = h; fx.sndRunes = r; }
  for (; fx.lineIdx < G.lines.length; fx.lineIdx++) {
    const l = G.lines[fx.lineIdx];
    if (l.kind === "combat") fx.clash = { loc: l.loc, txt: `${l.ad} : ${l.dd}`, t0: t };
    if ((l.kind === "play" || l.kind === "spell") && l.card && l.p === BOTI) fx.spot = { card: l.card, t0: t };
    if (l.kind === "turn") { fx.banner = { me: l.p === ME, t0: t }; snd.push(l.p === ME ? "turnMe" : "turnBot"); }
    if (l.kind === "combat") snd.push("clash");
    if (l.kind === "spell" || (l.kind === "play" && l.card && l.card.type === "Spell")) snd.push("spell");
    if (l.kind === "play" && l.card && l.card.type === "Gear") snd.push("gear");
  }
  // Cards moving between deck, hand and trash: queue flights, played after the render (flyFx).
  const zs = G.players.map((p) => ({ lib: new Set(p.library), hand: new Set(p.hand), trash: new Set(p.trash) }));
  if (fx.zones) {
    const dead = new Set(fx.ghosts.filter((gh) => now() - gh.t0 < 60).map((gh) => gh.card && (gh.card._orig || gh.card)));
    G.players.forEach((p, i) => {
      const pv = fx.zones[i];
      let k = 0;
      for (const c of p.hand) if (!pv.hand.has(c) && pv.lib.has(c)) fx.flights.push({ kind: "draw", p: i, card: c, idx: p.hand.indexOf(c), n: k++ });
      for (const c of p.trash) if (!pv.trash.has(c)) {
        if (pv.lib.has(c)) fx.flights.push({ kind: "mill", p: i, card: c, n: k++ });
        else if (!dead.has(c)) fx.flights.push({ kind: "trash", p: i, card: c, from: pv.hand.has(c) ? "hand" : "table", n: k++ });
      }
    });
  }
  fx.zones = zs;
  if (snd.length) SFX.burst(snd);
}
// Fly a card from one place to another over the table (Web Animations; skipped with reduced motion).
function flyFx() {
  const fl = fx.flights.splice(0);
  if (reduced || !fl.length || !$("board").offsetParent) return;
  const rect = (el) => el && el.getBoundingClientRect();
  const center = () => { const r = rect($("board")); return { left: r.left + r.width / 2 - 40, top: r.top + r.height / 2 - 56, width: 80, height: 112 }; };
  const handEl = (p, idx) => p === ME ? ($("board").querySelector(`.hand [data-hand="${idx}"]`) || $("board").querySelector(".hand")) : $("board").querySelector(".a-bothud .hud");
  fl.slice(0, 8).forEach((f) => {
    const deck = rect(document.getElementById("pile-deck-" + f.p)), trash = rect(document.getElementById("pile-trash-" + f.p));
    let from, to, face;
    if (f.kind === "draw") { from = deck; to = rect(handEl(f.p, f.idx)); face = false; }
    else if (f.kind === "mill") { from = deck; to = trash; face = true; }
    else { from = f.from === "hand" ? rect(handEl(f.p, 0)) || center() : center(); to = trash; face = true; }
    if (!from || !to) return;
    const el = document.createElement("div");
    el.className = "flycard" + (face ? "" : " back");
    el.innerHTML = face ? cardFrame(f.card, 'tabindex="-1"') : "";
    const w = 64, h = 90;
    Object.assign(el.style, { width: w + "px", height: h + "px", left: "0px", top: "0px" });
    document.body.appendChild(el);
    const at = (r, s = 1) => `translate(${r.left + r.width / 2 - w / 2}px, ${r.top + r.height / 2 - h / 2}px) scale(${s})`;
    const big = f.kind === "draw" && f.p === ME ? 1.35 : 1;
    const a = el.animate([{ transform: at(from) + " rotate(0deg)", opacity: 0.2 }, { transform: at(from) + " translateY(-18px) rotate(-6deg)", opacity: 1, offset: 0.2 },
      { transform: at(to, big) + (f.kind === "draw" ? " rotate(0deg)" : " rotate(8deg)"), opacity: f.kind === "draw" ? 0.9 : 1 }],
      { duration: f.kind === "draw" ? 520 : 600, delay: f.n * 140, easing: "cubic-bezier(.3,.7,.25,1)", fill: "backwards" });
    a.onfinish = a.oncancel = () => el.remove();
    setTimeout(() => el.remove(), 2000 + f.n * 140);
  });
}

function rerollPlay() {
  const r = RB.makeRng(Math.floor(Math.random() * 1e9));
  try { playDecks = [makeDeck($("myDeck").value, r), makeDeck($("botDeck").value, r)]; }
  catch (e) { playDecks = null; $("myInfo").innerHTML = `<div class="legal bad">${esc(e.message)}</div>`; $("startGame").disabled = true; return; }
  $("myInfo").innerHTML = deckInfoHtml(playDecks[0]);
  $("botInfo").innerHTML = deckInfoHtml(playDecks[1]);
  $("startGame").disabled = false;
}

const EFF_PL = { add: "add to pool", burn: "burn cards from the deck", counter: "counter", draw: "draw", grant: "Might bonus / keyword", pump: "+Might", xp: "XP", token: "token", ready_unit: "ready a unit", ready_self: "ready", damage: "damage", damage_multi: "damage", kill: "kill", stun: "stun", debuff: "-Might", bounce: "to hand", recall: "to base", move_friend: "move", move_enemy: "move an enemy", point: "1 point", buff: "buff", channel: "rune", kill_gear: "destroy gear" };
const humanUi = {
  mulligan() { ui.mode = "mulligan"; ui.mullPick = new Set(); render(); return new Promise((res) => (ui.mullRes = res)); },
  main() { ui.mode = "main"; ui.sel.clear(); render(); return new Promise((res, rej) => { ui.turnRes = res; ui.turnRej = rej; }); },
  // "You may pay X (to / if you do) Y" while an ability resolves. The engine needs the answer at once.
  mayPay(g, p, cost, effs, source, trigger) {
    if (trigger === "tax") return askYesNo("Counter", `The bot counters your spell unless you pay ${costTxt(cost)}. Pay?`, "Yes, pay", "No", true);
    const what = effs.map((e) => EFF_PL[e.kind] || e.kind).join(", ");
    return askYesNo(`${source ? esc(source.card.name) + ": a" : "A"}dditional payment`, `Pay ${costTxt(cost)}? Effect: ${esc(what)}.`, "Yes, pay", "No", true);
  },
  // Where a unit moved by an effect goes: its base or another battlefield (friendly and enemy alike).
  async moveDest(g, p, u, enemy) {
    // "Move a friendly unit" / "Move an enemy unit": its base or another battlefield (unless it can't go to base).
    const noBase = u.prof.noBase || g.units.some((m) => m.prof.noBaseAll) || (u.loc !== RB.BASE && RB.profile(g.battlefields[u.loc].card).bfNoBase);
    const opts = [...(u.loc !== RB.BASE && !noBase ? [RB.BASE] : []), ...g.battlefields.filter((b) => b.idx !== u.loc).map((b) => b.idx)];
    if (!opts.length) return null;
    const lab = (l) => l === RB.BASE ? "To base" : `${esc(g.battlefields[l].card.name)}${g.battlefields[l].controller === ME ? " (yours)" : g.battlefields[l].controller === BOTI ? ` (${FOEL}'s)` : ""}`;
    const i = await pickOption(`Where to move ${esc(u.card.name)}${enemy ? " (enemy)" : ""}?`, opts.map(lab), true);
    return i == null ? null : opts[i];
  },
  // Where a unit / unit token that an effect plays goes (rule 185.2.a): your base or a battlefield you control.
  async pickLoc(g, p, card, locs) {
    const lab = (l) => l === RB.BASE ? "Your base" : `${esc(g.battlefields[l].card.name)}${g.battlefields[l].controller === ME ? " (yours)" : ""}`;
    const many = /\((\d+) tokens\)/.exec(card.text || "");
    const i = await pickOption(`Where to play ${many ? many[1] + "× " : ""}${esc(card.name)}${card.isToken ? " (token)" : ""}?`, locs.map(lab), true);
    return i == null ? RB.BASE : locs[i];
  },
  // Predict (rule 436): choose which of the top cards go to the bottom.
  predict(g, p, cards) {
    return new Promise((res) => {
      const sel = new Set();
      const draw = () => {
        openSheet(`<h3>Predict ${cards.length}</h3><p class="note">Top of your deck (first = on top). Tap the cards you want to put on the bottom.</p><div class="mull">${cards.map((c, i) => `<div role="button" tabindex="0" class="mcard ${sel.has(i) ? "picked" : ""}" data-pr="${i}">${cardFrame(c, 'tabindex="-1"')}${sel.has(i) ? '<span class="tag">to bottom</span>' : ""}</div>`).join("")}</div><div class="btns"><button class="primary" id="prOk">Done</button></div>`, true);
        $("sheet").querySelectorAll("[data-pr]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const i = +b.dataset.pr; if (sel.has(i)) sel.delete(i); else sel.add(i); draw(); }));
        $("prOk").onclick = () => { closeSheet(); res([...sel]); };
      };
      draw();
    });
  },
  // Card scripts: an option, a yes/no, or cards picked from a list.
  async pickOpt(g, p, title, labels) { const i = await pickOption(esc(title), labels.map(esc), true); return i == null ? 0 : i; },
  tell(g, p, title, text) { return new Promise((res) => { openSheet(`<h3>${esc(title)}</h3><p class="note">${esc(text)}</p><div class="btns"><button class="primary" id="tellOk">OK</button></div>`, true); $("tellOk").onclick = () => { closeSheet(); res(); }; }); },
  yesNo(g, p, title) { return askYesNo(esc(title), "", "Yes", "No", true); },
  pickCards(g, p, cards, { min = 0, max = 1, title = "Choose cards" } = {}) {
    return new Promise((res) => {
      const sel = new Set();
      const draw = () => {
        openSheet(`<h3>${esc(title)}</h3><p class="note">${min === max ? `Choose ${max}.` : `Choose ${min} to ${max}.`}</p><div class="mull">${cards.map((c, i) => `<div role="button" tabindex="0" class="mcard ${sel.has(i) ? "picked" : ""}" data-pc="${i}">${cardFrame(c, 'tabindex="-1"')}${sel.has(i) ? '<span class="tag">picked</span>' : ""}</div>`).join("")}</div><div class="btns"><button class="primary" id="pcOk" ${sel.size < Math.min(min, cards.length) ? "disabled" : ""}>Done</button></div>`, true);
        $("sheet").querySelectorAll("[data-pc]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const i = +b.dataset.pc; if (sel.has(i)) sel.delete(i); else if (sel.size < max) sel.add(i); else if (max === 1) { sel.clear(); sel.add(i); } draw(); }));
        $("pcOk").onclick = () => { closeSheet(); res([...sel].map((i) => cards[i])); };
      };
      draw();
    });
  },
  async pickMode(g, p, card) {
    const i = await pickOption(`Choose a mode: ${esc(card.name)}`, RB.profile(card).modes.map((m) => esc(m.label)), true);
    return i == null ? 0 : i;
  },
  // A unit chosen by an effect that is resolving (a trigger, "here", "up to N").
  pickUnit(g, p, cands, e, source, optional) {
    return new Promise((res) => {
      openSheet(`<h3>${source ? esc(source.card.name) + ": c" : "C"}hoose a unit</h3><p class="note">Effect: ${esc(EFF_PL[e.kind] || e.kind)}${e.amount ? " " + e.amount : ""}.</p><div class="mull">${cands.map((u, i) => `<div role="button" tabindex="0" class="mcard" data-pu="${i}">${cardFrame(u.card, 'tabindex="-1"')}<span class="tag">${u.owner === ME ? "Yours" : "Bot's"} · ${esc(locName(u.loc))} · ${u.might}</span></div>`).join("")}</div><div class="btns">${optional ? '<button id="puNo">Done</button>' : ""}</div>`, true);
      $("sheet").querySelectorAll("[data-pu]").forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); closeSheet(); res(cands[+b.dataset.pu]); }));
      if (optional) $("puNo").onclick = () => { closeSheet(); res(null); };
    });
  },
  // Combat damage: tap enemy units in the order they take damage. Each gets lethal damage before the next;
  // Tank units must come first and Backline units last; leftover damage goes to the last unit.
  assignDamage(g, p, total, targets, noTank) {
    const tier = (u) => RB.Game.dmgTier(u, noTank);
    const def = [...targets].sort((a, b) => tier(a) - tier(b) || a.lethal - b.lethal);
    return new Promise((res) => {
      let order = [];
      const plan = () => { const m = new Map(); let left = total;
        order.forEach((u, i) => { const amt = i === targets.length - 1 ? left : Math.min(left, u.lethal); if (amt > 0) m.set(u, amt); left -= amt; }); return [m, left]; };
      const allowed = (u) => !order.includes(u) && plan()[1] > 0 && targets.filter((v) => !order.includes(v)).every((v) => tier(v) >= tier(u));
      const draw = () => {
        const [m, left] = plan();
        openSheet(`<h3>Assign ${total} combat damage</h3><p class="note">Tap enemy units in the order they take damage. Each one gets lethal damage before the next${targets.some((u) => !noTank && u.tank) ? "; Tank units first" : ""}${targets.some((u) => u.backline) ? "; Backline units last" : ""}.</p>
          <div class="mull">${targets.map((u, i) => { const n = m.get(u) || 0, k = order.indexOf(u); return `<div role="button" tabindex="0" class="mcard${k >= 0 ? " sel" : ""}" data-ad="${i}" ${allowed(u) ? "" : 'aria-disabled="true"'}>${cardFrame(u.card, 'tabindex="-1"')}<span class="tag">${k >= 0 ? "#" + (k + 1) + " · " : ""}${n} dmg${n >= u.lethal ? " ☠" : ""} · lethal ${u.lethal}${!noTank && u.tank ? " · Tank" : ""}${u.backline ? " · Backline" : ""}</span></div>`; }).join("")}</div>
          <p class="note">${left > 0 ? `${left} damage still to assign.` : "All damage assigned."}</p>
          <div class="btns"><button id="adReset">Reset</button><button id="adAuto">Suggested</button><button class="primary" id="adOk" ${left > 0 ? "disabled" : ""}>Confirm</button></div>`, true);
        $("sheet").querySelectorAll("[data-ad]").forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); const u = targets[+b.dataset.ad]; if (allowed(u)) { order.push(u); draw(); } }));
        $("adReset").onclick = () => { order = []; draw(); };
        $("adAuto").onclick = () => { order = [...def]; draw(); };
        $("adOk").onclick = () => { if (plan()[1] > 0) return; closeSheet(); res(order); };
      };
      draw();
    });
  },
  // The bot's spell / ability waits on the chain and you have no Reaction: show it and its target for a moment.
  announce(g, p, item) {
    if (!item.target && item.kind !== "spell") return Promise.resolve();
    ui.annItem = item; render();
    return new Promise((r) => setTimeout(r, Math.max(900, Math.min(2200, (g.delay || 0) * 2 + 900)))).then(() => { if (ui.annItem === item) { ui.annItem = null; render(); } });
  },
  // A spell or ability of the bot is on the chain: respond with a Reaction (e.g. counter it) or pass.
  respond(g, p, item) {
    const prev = ui.mode, pl = ui.sdLoc, pt = ui.sdTiming;
    ui.mode = "showdown"; ui.sdLoc = g.showdownLoc; ui.sdTiming = "reaction"; ui.sdItem = item; render();
    return new Promise((res) => (ui.sdRes = (v) => { ui.mode = prev; ui.sdLoc = pl; ui.sdTiming = pt; ui.sdItem = null; ui.sdRes = null; res(v); }));
  },
  async burnWho(g, p, k) {
    const i = await pickOption(`Burn ${k}: who burns cards from their deck?`, ["Bot", "You"], true);
    return i !== 1;
  },
  showdown(g, p, loc) {
    if (!g.canRespond(p)) return Promise.resolve(null); // nothing castable: pass automatically
    const prev = ui.mode, pt = ui.sdTiming; ui.mode = "showdown"; ui.sdLoc = loc; ui.sdTiming = "showdown"; ui.sdItem = null; render();
    return new Promise((res) => (ui.sdRes = (v) => { ui.mode = prev; ui.sdTiming = pt; ui.sdRes = null; res(v); }));
  },
};

// Best of 3 (rule: each game both players secretly pick one of their 3 battlefields, never one they used earlier in
// the match; the loser of the previous game chooses who goes first). MATCH = null for a single game.
let MATCH = null;
const matchOn = () => MATCH && !MATCH.done;
function startMatch() {
  if (!playDecks) return;
  MATCH = $("matchSel").value === "bo3" ? { wins: [0, 0], used: [[], []], game: 0, done: false, results: [] } : null;
  if (MATCH) nextMatchGame(); else startGame();
}
async function nextMatchGame() {
  const M = MATCH; M.game++;
  const avail = (i) => playDecks[i].battlefields.filter((b) => !M.used[i].includes(b.name));
  const mine = await pickMatchBf(avail(0));
  const bots = avail(1), bot = bots[Math.floor(Math.random() * bots.length)];
  M.used[0].push(mine.name); M.used[1].push(bot.name);
  let first;
  const last = M.results[M.results.length - 1];
  if (M.game === 1) { const f = $("firstSel").value; first = f === "r" ? null : +f; }
  else if (last === ME) first = BOTI; // the bot lost the last game: it chooses to go first
  else if (last === BOTI) first = await pickFirst(); // you lost: your choice
  else first = null;
  startGame({ bfs: [mine, bot], first });
}
function pickMatchBf(list) {
  const M = MATCH;
  return new Promise((res) => {
    ui.bfPickRes = (i) => { ui.bfPickRes = null; closeSheet(); res(list[i]); };
    const usedHtml = M.used[0].length ? `<p class="note">Already used: ${M.used[0].map(esc).join(", ")}</p>` : "";
    openSheet(`<h3>Game ${M.game} of best of 3 · You ${M.wins[0]} : ${M.wins[1]} Bot</h3><p class="note">Choose your battlefield for this game. A battlefield can be used only once per match.</p>${usedHtml}
      <div class="bfpick">${list.map((c, i) => `<button class="bfopt" data-bfpick="${i}">${bfCardHtml(c, 'tabindex="-1"')}<b>${esc(c.name)}</b><span class="bft">${prettyText(c).html}</span></button>`).join("")}</div>`, true);
  });
}
function pickFirst() {
  return new Promise((res) => {
    ui.firstRes = (v) => { ui.firstRes = null; closeSheet(); res(v); };
    openSheet(`<h3>You lost the last game</h3><p class="note">The loser of the previous game chooses who goes first.</p>
      <div class="btns"><button class="primary" data-firstpick="0">I go first</button><button data-firstpick="1">Bot goes first</button></div>`, true);
  });
}
function startGame(mo = {}) {
  if (!playDecks) return;
  netClose();
  closeSheet();
  const f = $("firstSel").value;
  const g = new RB.LiveGame(playDecks[0], playDecks[1], new RB.HumanAgent(humanUi), new RB.AGENTS[SET.diff](), {
    seed: Math.floor(Math.random() * 1e9), first: "first" in mo ? mo.first : f === "r" ? null : +f, bfs: mo.bfs || null, names: ["Player", "Bot"], delay: +$("pace").value, onUpdate: () => G === g && render() });
  G = g; resetFx();
  Object.assign(ui, { mode: "busy", sel: new Set(), pending: null, busy: false });
  go("game");
  g.start().then(() => { if (G === g) { ui.mode = "over"; render(); } });
  render();
}

// Run a person's action. A GameOver raised inside it rejects the turn promise so the game loop ends.
// A person's main-phase action, by name: online it is also sent to the other browser (before it runs, so card positions match).
function actN(m, a) { return act(() => { if (NETG) NETG.core.sendAct(m, a); return G[m](G.players[ME], ...a); }); }
async function act(fn) {
  if (ui.busy) return;
  ui.busy = true; render();
  try { await fn(); }
  catch (e) {
    if (e instanceof RB.GameOver) { if (ui.turnRej) ui.turnRej(e); }
    else { console.error(e); note("Error: " + e.message); }
  } finally { ui.busy = false; if (G && G.phase !== "over") render(); }
}

// Timing of the open window: a showdown (Action + Reaction) or a response to a spell on the chain (Reaction only).
const sdT = () => ui.sdTiming || "showdown";
const locName = (loc) => (loc === RB.BASE ? "base" : loc == null || !G.battlefields[loc] ? "a battlefield" : G.battlefields[loc].card.name);
const unitById = (uid) => G.units.find((u) => u.uid === +uid);

function canMoveTo(u, dest) {
  if (u.owner !== ME || u.exhausted || u.noMove || u.loc === dest) return false; // noMove: "can't move this turn" (Vex - Apathetic)
  if (u.loc === RB.BASE || dest === RB.BASE) return true;
  return u.ganking; // battlefield to battlefield needs Ganking (also from Empowered / Level)
}
// Where a card from hand can go: units to base or a battlefield you control; Deploy gear to any battlefield (rule 830).
function playLocs(card, sd) {
  if (card.type === "Gear" && RB.profile(card).deploy) return G.battlefields.map((b) => b.idx);
  return !sd && card.type === "Unit" ? G.deployLocs(G.players[ME], card) : [RB.BASE];
}
function targetCandidates(card, loc = null, kind = G.targetKind(card)) {
  if (!kind) return [];
  // Deflect (rule 812): an enemy unit with Deflect can be chosen only if you can also pay 1 more Power.
  const defl = G.canPay(G.players[ME], { energy: card.energy || 0, power: (card.power || 0) + 1, domains: card.domains || [] });
  const where = G.targetLoc(card); // "a unit at a battlefield" / "a unit in your base"
  return G.units.filter((u) => (kind === "any" ? u.owner === ME || ((defl || !u.deflect) && !u.untgt) : kind === "enemy" ? u.owner !== ME && (defl || !u.deflect) && !u.untgt : u.owner === ME) && (loc === null || u.loc === loc)
    && !(where === "bf" && u.loc === RB.BASE) && !(where === "base" && u.loc !== RB.BASE));
}
async function beginPlay(card, accel, loc = RB.BASE, extra = {}) {
  closeSheet();
  const inSd = ui.mode === "showdown";
  // "Choose one —": pick the mode first; the targets depend on it.
  const modes = RB.profile(card).modes;
  if (modes && extra.mode == null) {
    const i = await pickOption(`Choose a mode: ${esc(card.name)}`, modes.map((m) => esc(m.label)));
    if (i == null) { render(); return; }
    extra = { ...extra, mode: i };
  }
  const tloc = extra.fromHidden != null ? extra.fromHidden : inSd ? ui.sdLoc : null;
  const cands = targetCandidates(extra.flow ? { ...card, ...G.flowCost(card), domains: card.domains } : card, tloc, G.targetKind(card, extra.mode));
  if (cands.length) { ui.pending = { card, accel, cands, back: ui.mode, loc, extra }; ui.mode = "target"; render(); return; }
  finishPlay(card, null, accel, inSd, loc, extra);
}
// Pick one of several labelled options in a sheet. Resolves the index or null.
function pickOption(title, labels, lock = false) {
  return new Promise((res) => {
    openSheet(`<h3>${title}</h3><div class="btns" style="flex-direction:column;align-items:stretch">${labels.map((l, i) => `<button class="${i ? "" : "primary"}" data-opt="${i}">${l}</button>`).join("")}${lock ? "" : '<button id="optNo">Cancel</button>'}</div>`, lock);
    $("sheet").querySelectorAll("[data-opt]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); closeSheet(); res(+b.dataset.opt); }));
    if (!lock) $("optNo").onclick = () => { closeSheet(); res(null); };
  });
}
// Yes / no question in a sheet. Resolves true / false.
function askYesNo(title, text, yes = "Yes", no = "No", lock = false) {
  return new Promise((res) => {
    openSheet(`<h3>${title}</h3><p class="note">${text}</p><div class="btns"><button class="primary" id="ynYes">${yes}</button><button id="ynNo">${no}</button></div>`, lock);
    $("ynYes").onclick = () => { closeSheet(); res(true); };
    $("ynNo").onclick = () => { closeSheet(); res(false); };
  });
}
const costTxt = (c) => `${c.energy ? c.energy + " Energy" : ""}${c.energy && c.power ? " + " : ""}${c.power ? c.power + " Power" : ""}` || "0";
async function finishPlay(card, target, accel, inSd, loc = RB.BASE, extra = {}) {
  // "Discard N": you choose which cards from your hand go to the trash.
  const me = G.players[ME], prof = RB.profile(card);
  const n = prof.effects.filter((e) => e.trigger === "play" && e.kind === "discard").reduce((a, e) => a + e.amount, 0);
  const others = me.hand.filter((c) => c !== card);
  let opts = { ...extra };
  // Repeat (rule 820): an optional extra cost; paid, the spell's effect happens twice.
  if (prof.repeat && extra.fromHidden == null && G.canRepeat(me, card, !!extra.flow)) {
    opts.repeat = await askYesNo(`Repeat: ${esc(card.name)}`, `Pay an extra ${costTxt(prof.repeat)} to resolve the effect a second time?`, "Yes, repeat", "No");
  }
  // "Move a friendly unit": choose the battlefield it goes to.
  const pe = [...prof.effects, ...(prof.modes && extra.mode != null ? prof.modes[extra.mode].effects : [])];
  if (pe.some((e) => e.kind === "move_friend" && e.trigger === "play") && target && !inSd) {
    const noBase = target.prof.noBase || G.units.some((m) => m.prof.noBaseAll) || (target.loc !== RB.BASE && RB.profile(G.battlefields[target.loc].card).bfNoBase);
    const dests = [...(target.loc !== RB.BASE && !noBase ? [RB.BASE] : []), ...G.battlefields.filter((b) => b.idx !== target.loc).map((b) => b.idx)];
    const i = await pickOption(`Where to move ${esc(target.card.name)}?`, dests.map((d) => d === RB.BASE ? "To base" : `${esc(G.battlefields[d].card.name)}${G.battlefields[d].controller === ME ? " (yours)" : G.battlefields[d].controller === BOTI ? " (${FOEL}'s, combat)" : ""}`));
    if (i == null) { render(); return; }
    opts.dest = dests[i];
  }
  // Optional additional cost ("You may pay … as an additional cost"): the "if you paid" effects need it.
  if (prof.optCost && extra.fromHidden == null && !extra.flow && G.canOptCost(me, card)) {
    opts.optCost = await askYesNo(`Additional cost: ${esc(card.name)}`, `Pay an extra ${costTxt(prof.optCost)}? Then the “if you paid the additional cost” effects apply.`, "Yes, pay", "No");
  }
  // Weaponmaster (rule 821): asked by the engine after the unit is paid for, so only Equipment you can still afford is offered.
  if (n && others.length) {
    const picked = await pickDiscard(card, Math.min(n, others.length), others);
    if (!picked) { render(); return; }
    opts.discard = picked;
  }
  // Show Off (rule 832): you may reveal a matching card from your hand.
  if (prof.showOff) {
    const cs = G.showCands(me, card);
    if (cs.length) { const pick = await pickFrom(`Show Off: ${esc(card.name)}`, "You may show a card from your hand. Then the “if you showed off” effects apply.", cs); opts.showOff = pick || false; }
  }
  // Mandatory additional cost ("As an additional cost to play me, ..."): you pick what pays it.
  const ac = RB.profile(card).addCost;
  if (ac) {
    const cands = G.addCostCands(me, card);
    if (!cands.length) { render(); return; }
    const pick = cands.length === 1 ? cands[0] : await pickAddCost(card, ac, cands);
    if (!pick) { render(); return; }
    opts.addCost = pick;
  }
  // Power: when it can come from different rune colours (signature cards) or from Power already in the pool, you choose.
  if (opts.fromHidden == null && !extra.flow) {
    const pk = await pickPower(me, card, accel);
    if (pk === false) { render(); return; }
    if (pk) opts.pwPick = pk;
  }
  if (inSd) { ui.sdRes([card, target, opts]); render(); return; }
  if (opts.fromHidden != null) { actN("playHidden", [opts.fromHidden, target, opts]); return; }
  actN("playCard", [card, target, accel, loc, opts]);
}
// Where each Power comes from: "float" (Power in your pool) or the domain of a rune to recycle. null = nothing to choose, false = cancelled.
async function pickPower(me, card, accel) {
  const plan = G.planPay(me, card, accel);
  if (!plan || plan.srcs.length) return null;
  const total = plan.np + plan.used.filter((t) => !t.e).length;
  if (!total) return null;
  const use = G.useOf(card);
  let fl = me.pool.filter((t) => !t.e && (t.dom === null || plan.doms.has(t.dom)) && G.tokOk(t, use)).length;
  const cnt = {};
  for (const r of me.runes) { const d = r.card.domains[0]; if (plan.doms.has(d)) cnt[d] = (cnt[d] || 0) + 1; }
  const opts = () => [...(fl ? ["float"] : []), ...Object.keys(cnt).filter((d) => cnt[d] > 0)];
  if (opts().length < 2) return null;
  const picks = [];
  for (let i = 0; i < total; i++) {
    const o = opts();
    let k = 0;
    if (o.length > 1) {
      const lbl = o.map((x) => x === "float" ? `Floating Power <small>(${fl} in pool)</small>` : `<i class="ri ri-${x.toLowerCase()} pi"></i> Recycle a ${DOMPL[x] || x} rune <small>(${cnt[x]} left${me.runes.some((r) => r.card.domains[0] === x && !r.exhausted) ? ", ready ones give 1 floating Energy first" : ""})</small>`);
      k = await pickOption(`Pay Power${total > 1 ? ` ${i + 1} of ${total}` : ""}: ${esc(card.name)}`, lbl);
      if (k == null) return false;
    }
    const x = o[k]; picks.push(x);
    if (x === "float") fl--; else cnt[x]--;
  }
  return picks;
}
// Hand slots: your hand, then banished cards you may still play (Runeblade Anvil, Akali - Brash).
const handCard = (i) => { const me = G.players[ME]; i = +i; return i < me.hand.length ? me.hand[i] : (me.banPlay || [])[i - me.hand.length]; };
// Pick one card from a list (or skip). Resolves the card or null.
function pickFrom(title, text, cards) {
  return new Promise((res) => {
    openSheet(`<h3>${title}</h3><p class="note">${text}</p><div class="mull">${cards.map((c, i) => `<div role="button" tabindex="0" class="mcard" data-pf="${i}">${cardFrame(c, 'tabindex="-1"')}</div>`).join("")}</div><div class="btns"><button id="pfNo">Skip</button></div>`);
    $("sheet").querySelectorAll("[data-pf]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); closeSheet(); res(cards[+b.dataset.pf]); }));
    $("pfNo").onclick = () => { closeSheet(); res(null); };
  });
}
// ---- Activated abilities ({T}: ..., rules 400s) of your units, gear and legend.
function abilityOk(a) {
  const me = G.players[ME];
  if (ui.mode === "showdown") return G.canActivate(me, a, sdT());
  return ui.mode === "main" && G.active === ME && !ui.busy && G.canActivate(me, a, "main");
}
function abilityWhy(a) {
  const me = G.players[ME], ab = a.ab;
  if (!(ui.mode === "main" && G.active === ME) && ui.mode !== "showdown") return "not now";
  if (ui.mode === "showdown" && ab.timing === "normal") return "in a showdown only Action/Reaction abilities";
  if (ui.mode === "showdown" && sdT() === "reaction" && ab.timing !== "reaction") return "as a response only Reaction abilities";
  if (ab.exhaust && (a.kind === "unit" ? a.unit.exhausted : a.kind === "gear" ? G.readyGear(me, a.card) <= 0 : a.kind === "xlegend" ? (me.xLegExh || new Set()).has(a.card) : me.legendExh)) return "already exhausted";
  if (ab.xp > me.xp) return `needs ${ab.xp} XP`;
  if (!G.canPay(me, G.abilityCost(a))) return "not enough runes";
  if (ab.canUse && !ab.canUse(G, me, a)) return "the card's condition is not met";
  return "no target";
}
function abilityItems(filter) {
  const me = G.players[ME];
  return G.abilitiesOf(me).filter(filter).map((a) => {
    const ok = abilityOk(a);
    return { label: `Use: ${abHtml(a.ab.text)}`, disabled: !ok, sub: ok ? (a.ab.timing !== "normal" ? a.ab.timing : "") : abilityWhy(a), fn: () => useAbility(a.key) };
  });
}
function useAbility(key) {
  const me = G.players[ME], a = G.abilitiesOf(me).find((x) => x.key === key);
  if (!a || !abilityOk(a)) return;
  const kind = G.abilityTargetKind(key, me), inSd = ui.mode === "showdown";
  const where = G.abilityTargetLoc(key, me);
  const ac = G.abilityCost(a), defl = G.canPay(me, { ...ac, power: (ac.power || 0) + 1 }); // Deflect (rule 809): 1 more Power to choose it
  const cands = kind ? G.units.filter((u) => (kind === "enemy" ? u.owner !== ME && !u.untgt && (defl || !u.deflect) : u.owner === ME) && (!inSd || u.loc === ui.sdLoc || kind === "friendly") && !(a.ab.sacrifice && u === a.unit)
    && !(where === "bf" && u.loc === RB.BASE) && !(where === "base" && u.loc !== RB.BASE)) : [];
  if (cands.length) { ui.pending = { card: a.card, ability: key, cands, back: ui.mode }; ui.mode = "target"; render(); return; }
  doAbility(key, null, inSd);
}
function doAbility(key, target, inSd) {
  if (inSd && ui.sdRes) { ui.sdRes([null, target, { ability: key }]); render(); return; }
  actN("activate", [key, target]);
}
// Trash. Spells with Flow (rule 829) can be played from here for their flow cost, then they are banished.
function flowOk(c) {
  const me = G.players[ME];
  if (ui.mode === "showdown") return G.flowPlayable(me, sdT()).includes(c);
  return ui.mode === "main" && G.active === ME && !ui.busy && G.flowPlayable(me).includes(c);
}
function trashSheet(pi) {
  const t = G.players[pi].trash, mine = pi === ME;
  const items = t.map((c, i) => [c, i]).reverse().map(([c, i]) => {
    const f = mine ? G.flowCost(c) : null, ok = mine && f && flowOk(c); // Flow, Endless Riches, "you may play this from your trash"...
    return `<div class="trashit">${cardFrame(c, 'tabindex="-1"')}${f && mine ? `<button class="${ok ? "primary" : ""}" ${ok ? `data-flow="${i}"` : "disabled"}>${f.all ? "Play" : "Flow"} · ${costTxt(f)}</button>` : ""}</div>`;
  }).join("");
  openSheet(`<h3>Trash · ${t.length}</h3>${mine && t.some((c) => G.flowCost(c)) ? '<p class="note">Cards with a button can be played from your trash (Flow, Endless Riches and similar effects).</p>' : ""}<div class="mull">${items}</div><div class="btns"><button class="primary" data-act="close">Close</button></div>`);
}
// Banishment (rule 433): face-up cards out of the game.
function banishSheet(pi) {
  const b = G.players[pi].banished;
  openSheet(`<h3>${pi === ME ? "Your" : (FOE + "'s")} banished cards · ${b.length}</h3>${b.length ? `<div class="mull">${[...b].reverse().map((c) => `<div class="trashit">${cardFrame(c, 'tabindex="-1"')}</div>`).join("")}</div>` : '<p class="note">No banished cards.</p>'}<div class="btns"><button class="primary" data-act="close">Close</button></div>`);
}
// ---- Hidden (rules 421, 811)
function hiddenOk(b) {
  const me = G.players[ME], main = ui.mode === "main" && G.active === ME && !ui.busy;
  return (main || ui.mode === "showdown") && G.hiddenPlayable(me).includes(b);
}
function hiddenWhy(b) {
  if (b.hidden.turn >= G.turn) return "only from next turn";
  if (!(ui.mode === "main" && G.active === ME) && ui.mode !== "showdown") return "not now";
  return "no target at this battlefield, or the additional cost can't be paid";
}
function deployHtml(bf) {
  return (bf.gear || []).map((dg, i) => `<button class="dgear ${dg.owner === ME ? "mine" : ""}" data-dgear="${bf.idx}:${i}" title="${esc(dg.card.name)}">⚑ ${esc(shortName(dg.card))}</button>`).join("");
}
function hiddenHtml(bf) {
  if (!bf.hidden) return "";
  const mine = bf.hidden.owner === ME;
  return `<button class="hidcard ${mine && hiddenOk(bf) ? "ok" : ""}" data-hidden="${bf.idx}" title="${mine ? esc(bf.hidden.card.name) : FOE + "'s face-down card"}">🂠 ${mine ? esc(shortName(bf.hidden.card)) : "face-down"}</button>`;
}
function hiddenSheet(idx) {
  const b = G.battlefields[idx];
  if (!b || !b.hidden) return;
  if (b.hidden.owner !== ME) { openSheet(`<h3>Face-down card</h3><p class="note">${FOEL === 'bot' ? 'The bot' : FOE} hid a card here (Hidden). It can play it for 0 as a Reaction, targeting things at this battlefield. It is discarded if ${FOEL === 'bot' ? 'the bot' : FOE} loses control of ${esc(b.card.name)}.</p><div class="btns"><button class="primary" data-act="close">Close</button></div>`); return; }
  const ok = hiddenOk(b);
  openSheet(`<div class="bigcard">${cardFrame(b.hidden.card, 'tabindex="-1"', "big")}</div>
    <div class="note">Hidden at ${esc(b.card.name)}. Playing it from Hidden costs 0 and works like a Reaction; targets must be at this battlefield.${ok ? "" : " Now: " + hiddenWhy(b) + "."}</div>
    <div class="btns">${ok ? `<button class="primary" data-playhidden="${idx}">Play from Hidden (for 0)</button>` : ""}<button data-act="close">Close</button></div>`);
}
function playFromHidden(idx) {
  const b = G.battlefields[idx];
  if (!b || !hiddenOk(b)) return;
  beginPlay(b.hidden.card, false, RB.BASE, { fromHidden: idx }); // you pick targets at that battlefield (rule 811.1.d)
}
function addCostText(ac) {
  const what = ac.what === "gear" ? "a friendly gear" : ac.tags ? "your Bird, Cat, Dog or Poro" : ac.mighty ? "a friendly Mighty unit (5+ Might)" : "a friendly unit";
  return { kill: "kill ", return: "return to hand ", exhaust: "exhaust " }[ac.act] + what;
}
function pickAddCost(card, ac, cands) {
  return new Promise((res) => {
    let sel = -1;
    const cardOf = (x) => x.card || x;
    const draw = () => openSheet(`<h3>Additional cost</h3>
      <p class="note">To play ${esc(card.name)}, you must: ${esc(addCostText(ac))}. Choose.</p>
      <div class="mull">${cands.map((x, i) => cardFrame(cardOf(x), `data-ac="${i}"`, sel === i ? "picked" : "")).join("")}</div>
      <div class="btns"><button data-ac-cancel="1">Cancel</button><button class="primary" data-ac-ok="1" ${sel >= 0 ? "" : "disabled"}>Pay and play</button></div>`);
    const h = (e) => {
      const b = e.target.closest("[data-ac], [data-ac-ok], [data-ac-cancel]");
      if (!b) return;
      e.stopPropagation(); e.preventDefault();
      if (b.dataset.ac !== undefined) { sel = +b.dataset.ac; draw(); return; }
      document.removeEventListener("click", h, true); closeSheet();
      res(b.dataset.acOk ? cands[sel] : null);
    };
    document.addEventListener("click", h, true);
    draw();
  });
}
function pickDiscard(card, n, cards) {
  return new Promise((res) => {
    const sel = new Set();
    const draw = () => openSheet(`<h3>Discard ${n === 1 ? "a card" : n + " cards"}</h3>
      <p class="note">${esc(card.name)} makes you discard ${n} from your hand. Choose ${n === 1 ? "which one" : "which"}.</p>
      <div class="mull">${cards.map((c, i) => cardFrame(c, `data-disc="${i}"`, sel.has(i) ? "picked" : "")).join("")}</div>
      <div class="btns"><button data-disc-cancel="1">Cancel</button><button class="primary" data-disc-ok="1" ${sel.size === n ? "" : "disabled"}>Discard (${sel.size}/${n})</button></div>`);
    const h = (e) => {
      const b = e.target.closest("[data-disc], [data-disc-ok], [data-disc-cancel]");
      if (!b) return;
      e.stopPropagation(); e.preventDefault();
      if (b.dataset.disc !== undefined) { const i = +b.dataset.disc; if (sel.has(i)) sel.delete(i); else if (sel.size < n) sel.add(i); else if (n === 1) { sel.clear(); sel.add(i); } draw(); return; }
      document.removeEventListener("click", h, true); closeSheet();
      res(b.dataset.discOk ? [...sel].map((i) => cards[i]) : null);
    };
    document.addEventListener("click", h, true);
    draw();
  });
}

const ICON = {
  tank: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/></svg>',
};

function unitHtml(u, myMain, tgt) {
  const sel = ui.sel.has(u.uid), movable = myMain && u.owner === ME && !u.exhausted && !u.noMove;
  let anim = "", style = "";
  if (!reduced && live(fx.enter.get(u.uid), 550)) { anim = "enter"; style = delay(fx.enter.get(u.uid)); }
  else if (!reduced && live(fx.moved.get(u.uid), 500)) { anim = "moved"; style = delay(fx.moved.get(u.uid)); }
  const hit = !reduced && live(fx.hit.get(u.uid), 600) ? `<span class="hit" style="${delay(fx.hit.get(u.uid))}"></span>` : "";
  const fl = fx.float.get(u.uid);
  const float = fl && live(fl.t0, 1100) ? `<span class="float" style="${delay(fl.t0)}">${fl.txt}</span>` : "";
  const boosted = u.buffed || u.temp > 0 || u.gear > 0, tp = tapCls("u" + u.uid, u.exhausted);
  const canEmp = myMain && u.owner === ME && G.canEmpower(G.players[ME], u);
  const tags = [u.tank ? `<i title="Tank" style="color:#9ad3ff">${ICON.tank}</i>` : "",
    u.empowered ? '<i class="emp on" title="Empowered">⚡</i>' : canEmp ? '<i class="emp can" title="You can Empower: right-click or long-press">⚡</i>' : "", u.stunned ? '<i title="Stunned" style="color:#ffd257">✶</i>' : "",
    u.damage ? `<i title="Damage" style="background:#7a120a;color:#fff">−${u.damage}</i>` : ""].join("");
  return `<button class="unit o${u.owner} ${u.exhausted ? "ex" : ""} ${sel ? "sel" : movable ? "can" : ""} ${tgt.has(u) ? "tgt" : ""} ${isAimed(u) ? "aimed" : ""} ${anim}${tp.cls}" style="${style};${tp.st}" data-unit="${u.uid}"
    aria-label="${esc(u.card.name)}, Might ${u.might}${u.exhausted ? ", exhausted" : ""}">
    <span class="body mc">${miniCard(u.card, u.might, boosted ? "up" : u.might < (u.card.might || 0) ? "down" : "")}${hit}</span>
    <span class="tags">${tags}</span>${float}</button>`;
}
// A unit on the board: the printed card layout (art, cost, Might tab, name bar) cut off above the rules box.
function miniCard(c, might, cls = "") {
  const d0 = c.domains[0] || "None", d1 = c.domains[1] || d0;
  return `<span class="cf rb mini t-unit d0-${d0} d1-${d1}"><span class="fr"><span class="inr">
      <span class="art" style="${artBg(c)}">${glyph(c)}<span class="ini">${ini(c)}</span>${scan(c, "crop")}</span>
      <span class="nb">${esc(shortName(c))}</span></span></span>
    <span class="cost">${costGems(c)}</span><span class="mt ${cls}"><i class="ri ri-might"></i><span>${might}</span></span></span>`;
}
function ghostHtml(g) {
  return `<span class="unit o${g.owner} ghost" style="${delay(g.t0)}"><span class="body mc">${miniCard(g.card, g.might)}</span></span>`;
}

// Runes as small cards: tapped (rotated) when exhausted, like on a real table.
const runeImg = (dom) => { const c = pool[`${dom} Rune`]; return c && c.img ? c : null; };
let legSt = ""; function legTap(p) { const t = tapCls("L" + p.idx, !!p.legendExh); legSt = t.st; return t.cls; }
function runesHtml(p) {
  if (!p.runes.length) return '<span class="emptyz">no runes</span>';
  return p.runes.map((r, ri) => {
    const dom = r.card.domains[0], tp = tapCls(`r${p.idx}.${ri}`, r.exhausted);
    return `<span class="rc ${r.exhausted ? "ex" : ""}${tp.cls}" style="--g:${dcol(dom)};${tp.st}" title="${esc(DOMPL[dom] || dom)}${r.exhausted ? " (wyczerpana)" : " (gotowa)"}">
      <i class="ri ri-${String(dom).toLowerCase()} rr rimg"></i></span>`;
  }).join("");
}
// Battlefield cards are printed sideways: show them landscape, with the scan rotated 90 degrees.
function bfCardHtml(c, attrs = "", extra = "") {
  return `<div class="bfcard" style="${artBg(c)}" ${attrs} role="button" tabindex="0" aria-label="Battlefield ${esc(c.name)}">
    <span class="bft"><span class="bfn">${esc(c.name)}</span><span class="bftx">${prettyText(c).html}</span></span>${scan(c, "bfimg")}${extra}</div>`;
}
function hudHtml(p, isMe) {
  const ready = p.runes.filter((r) => !r.exhausted).length;
  const pi = p.idx, from = fx.ptsFrom[pi], fresh = live(fx.ptsT[pi], 900) && !reduced;
  const track = Array.from({ length: RB.VICTORY_SCORE }, (_, i) =>
    `<i class="${i < p.points ? "on" : ""} ${fresh && i >= from && i < p.points ? "new" : ""}" ${fresh && i >= from && i < p.points ? `style="${delay(fx.ptsT[pi])}"` : ""}></i>`).join("");
  const leg = p.deck.legend;
  const extra = isMe
    ? `<span>Hand <b>${p.hand.length}</b></span><span>Deck <b>${p.library.length}</b></span><button class="hudbtn${isMe && G.flowPlayable(p, ui.mode === "showdown" ? sdT() : "main").length && (ui.mode === "showdown" || (ui.mode === "main" && G.active === ME)) ? " ok" : ""}" data-trash="${p.idx}" title="Show trash">Trash <b>${p.trash.length}</b></button><button class="hudbtn" data-banish="${p.idx}" title="Show banished cards">Banished <b>${p.banished.length}</b></button>${p.xp ? `<span>XP <b>${p.xp}</b></span>` : ""}<span>Turn <b>${G.turn}</b></span>`
    : `<span class="cardback" title="Cards in ${FOEL === 'bot' ? 'the bot' : FOE}'s hand">${Array.from({ length: Math.min(p.hand.length, 10) }, () => "<i></i>").join("")}</span><b>${p.hand.length}</b>
       <span>Deck <b>${p.library.length}</b></span><button class="hudbtn" data-trash="${p.idx}" title="Show ${FOEL === 'bot' ? 'the bot' : FOE}'s trash">Trash <b>${p.trash.length}</b></button><button class="hudbtn" data-banish="${p.idx}" title="Show ${FOEL === 'bot' ? 'the bot' : FOE}'s banished cards">Banished <b>${p.banished.length}</b></button>${p.championZone ? `<button class="chip" data-champview="1">Champion: ${esc(shortName(p.championZone))}</button>` : ""}`;
  return `<div class="hud ${isMe ? "me" : "bot"} ${G.active === pi && G.phase !== "over" ? "active" : ""}">
    <span class="avwrap ${p.legendExh ? "lex" : ""}${legTap(p)} ${isMe && legAbOk(p) ? "lok" : ""}" style="${legSt}"><button class="avatar" style="${artBg(leg)}; border:none; padding:0" data-legend="${pi}" aria-label="Legend ${esc(leg.name)}${p.legendExh ? ", exhausted" : ""}${G.legEmp(p, leg) ? ", empowered" : ""}">${glyph(leg)}<span>${ini(leg)}</span>${scan(leg, "crop")}</button>${G.legEmp(p, leg) ? '<i class="lemp" title="Legend Empowered">⚡</i>' : ""}</span>
    <div style="min-width:0"><div class="nm">${isMe ? "You" : FOE}<small>${esc(shortName(leg))}</small></div><div class="track" aria-label="${p.points} of ${RB.VICTORY_SCORE} points">${track}</div></div>
    <div class="bigpts">${p.points}<small>/ ${RB.VICTORY_SCORE} PTS</small></div>
    <div class="hudrow">${extra}</div>
    <div class="runerow"><span class="energy" title="Ready runes"><b>${ready}</b>/${p.runes.length}<small>runes</small></span><span class="runes">${runesHtml(p)}</span>${p.pool.length ? `<span class="pool" title="Rune pool (Add): emptied at end of turn">+${p.pool.filter((t) => t.e).length}E ${p.pool.filter((t) => !t.e).length ? "+" + p.pool.filter((t) => !t.e).length + "M" : ""}</span>` : ""}</div></div>`;
}

const legAbOk = (p) => G.abilitiesOf(p).some((a) => a.kind === "legend" && abilityOk(a));
// Gear in the base, shown on the board as small cards next to the units. Unattached Equipment can be attached by paying its Equip cost (rule 818).
function gearTiles(p) {
  const isMe = p.idx === ME, seen = new Map();
  return p.gear.map((c, i) => {
    const k = seen.get(c) || 0; seen.set(c, k + 1);
    const ex = k < (p.gearExh.get(c) || 0), tp = tapCls(`g${p.idx}.${i}`, ex), prof = RB.profile(c), myMain = isMe && ui.mode === "main" && G.active === ME && !ui.busy;
    const can = myMain && G.canEquip(p, c), [e, pw] = prof.equipCost || [0, 0];
    const abl = isMe && G.abilitiesOf(p).some((a) => a.kind === "gear" && a.card === c && abilityOk(a));
    const badge = prof.equip != null ? (can ? `Equip ${e}${pw ? "+" + pw : ""}` : `+${prof.equip}`) : "⚙";
    return `<button class="unit gtile o${p.idx} ${ex ? "ex" : ""}${tp.cls} ${can || abl ? "gok" : ""} ${isAimed(c) ? "aimed" : ""}" style="${tp.st}" ${can ? `data-equip="${i}"` : `data-gearview="${p.idx}:${i}"`} title="${esc(c.name)}${can ? " · click to attach" : ""}" aria-label="Gear ${esc(c.name)}${ex ? ", exhausted" : ""}">
      <span class="body"><span class="art" style="${artBg(c)}">${glyph(c)}<span class="ini">${ini(c)}</span>${scan(c, "crop")}</span><span class="un">${esc(shortName(c))}</span></span>
      <span class="gk ${prof.equip != null ? "eq" : ""}">${badge}</span></button>`;
  }).join("");
}
function gearChips(p, isMe) {
  return p.gear.map((c, i) => {
    const prof = RB.profile(c), myMain = isMe && ui.mode === "main" && G.active === ME && !ui.busy;
    const can = myMain && G.canEquip(p, c), [e, pw] = prof.equipCost || [0, 0];
    const abl = isMe && G.abilitiesOf(p).some((a) => a.kind === "gear" && a.card === c && abilityOk(a));
    return `<button class="chip ${can || abl ? "ok" : ""}" ${can ? `data-equip="${i}"` : `data-gearview="${p.idx}:${i}"`} title="${esc(c.name)}">⚔ ${esc(shortName(c))}${prof.equip != null ? ` · ${can ? "Attach" : "Equip"} ${e}${pw ? "+" + pw + " power" : ""}` : ""}</button>`;
  }).join("");
}

function render() {
  if (!G || G.phase === "setup") return;
  diffFx();
  const me = G.players[ME], bot = G.players[BOTI];
  const myMain = G.active === ME && G.phase === "main" && ui.mode === "main" && !ui.busy;
  const tgt = ui.mode === "target" ? new Set(ui.pending.cands) : new Set();
  const U = (u) => unitHtml(u, myMain, tgt);
  const ghostsAt = (loc, owner) => fx.ghosts.filter((g) => g.loc === loc && g.owner === owner).map(ghostHtml).join("");
  const selUnits = [...ui.sel].map(unitById).filter(Boolean);
  // Units selected anywhere (base, or other battlefields with Ganking) move together in one move.
  const sendBtn = (dest, cls = "") => { const n = myMain ? selUnits.filter((u) => canMoveTo(u, dest)).length : 0;
    return n ? `<button class="send ${cls}" data-send="${dest}">${dest === RB.BASE ? "Back to base" : "Send here"} (${n})</button>` : ""; };
  const bfHtml = (bf) => {
    const here = G.unitsAt(bf.idx);
    const ctl = bf.controller === null ? "none" : bf.controller === ME ? "yours" : "bot";
    const clash = fx.clash && fx.clash.loc === bf.idx && live(fx.clash.t0, 1400) && !reduced ? `<div class="clash" style="${delay(fx.clash.t0)}"><b>⚔ ${fx.clash.txt}</b></div>` : "";
    return `<div class="bf ${bf.controller === null ? "" : "c" + bf.controller} ${G.showdownLoc === bf.idx ? "sd" : ""}">
      ${G.showdownLoc === bf.idx ? '<span class="sdtag">SHOWDOWN</span>' : ""}
      <div class="half top" data-drop="${bf.idx}">${here.filter((u) => u.owner === BOTI).map(U).join("")}${ghostsAt(bf.idx, BOTI)}</div>
      <div class="bfstrip" data-bfcard="${bf.idx}" role="button" tabindex="0" aria-label="Battlefield ${esc(bf.card.name)}">${bfCardHtml(bf.card, 'tabindex="-1"')}
        <span class="bfinfo"><b>${esc(bf.card.name)}</b><span class="ctl2 k-${ctl === "none" ? "niczyje" : ctl === "yours" ? "twoje" : "bota"}">${ctl === "none" ? "Uncontrolled" : ctl === "yours" ? "Yours" : (FOE + "'s")}</span><small>${prettyText(bf.card).html}</small></span></div>
      <div class="half" data-drop="${bf.idx}">${here.filter((u) => u.owner === ME).map(U).join("")}${ghostsAt(bf.idx, ME)}</div>
      ${hiddenHtml(bf)}${deployHtml(bf)}${sendBtn(bf.idx)}${clash}</div>`;
  };
  const okSet = new Set(myMain ? G.playable(me) : ui.mode === "showdown" ? G.playable(me, sdT()) : []);
  const champ = me.championZone ? cardFrame(me.championZone, 'data-champ="1"', okSet.has(me.championZone) ? "ok" : "") : "";
  // Cards you may play only until the end of the turn (Runeblade Anvil, Akali): orange with sparkles.
  const hand = [...me.hand, ...(me.banPlay || [])].map((c, i) => { const ban = i >= me.hand.length;
    return cardFrame(c, `data-hand="${i}"${ban ? ' title="Banished: you may play it until your next Ending Phase (not in your hand)"' : c._temp ? ' title="Playable only until the end of this turn"' : ""}`, (okSet.has(c) ? "ok" : "") + (c._temp || ban ? " temp" : "") + (ban ? " banp" : "")); }).join("");
  const empty = '<span class="emptyz">empty</span>';
  // Base: units in the middle, gear tucked to the right edge as a small overlapping stack.
  // Deck and trash as piles on the table (right edge of each base); cards fly from / to them (flyFx).
  const piles = (pl) => { const n = pl.library.length, t = pl.trash.length, top = pl.trash[t - 1], who = pl.idx === ME ? "Your" : (FOE + "'s");
    return `<div class="zp"><button class="tpile deck" id="pile-deck-${pl.idx}" title="${who} deck: ${n} cards" aria-label="${who} deck, ${n} cards">${n ? '<i></i>'.repeat(Math.min(4, Math.ceil(n / 10))) : ""}<b>${n}</b><small>Deck</small></button>
      <button class="tpile trash${t ? "" : " empty"}${pl.idx === ME && t && G.flowPlayable(pl, ui.mode === "showdown" ? sdT() : "main").length && (ui.mode === "showdown" || (ui.mode === "main" && G.active === ME)) ? " ok" : ""}" id="pile-trash-${pl.idx}" data-trash="${pl.idx}" title="${who} trash: ${t} cards" aria-label="${who} trash, ${t} cards">${top ? `<span class="tp-top" style="${artBg(top)}"><em>${esc(shortName(top))}</em></span>` : ""}<b>${t}</b><small>Trash</small></button></div>`; };
  const baseIn = (units, gear, pl) => `${units || gear ? `<div class="zu">${units}</div>${gear ? `<div class="zg">${gear}</div>` : ""}` : `<div class="zu">${empty}</div>`}${pl ? piles(pl) : ""}`;
  const board = $("board");
  const keep = { open: board.querySelector("details")?.open, scroll: board.querySelector(".hand")?.scrollLeft || 0 };

  board.className = "board L-" + SET.layout;
  if (SET.layout === "mat") {
    // Official playmat: score track, battlefield, legend, chosen champion / base, main deck / rune deck, runes, trash.
    const slot = (cls, label, inner, attrs = "") => `<div class="slot ${cls}" ${attrs}><span class="sl">${label}</span>${inner}</div>`;
    const back = (n, kind) => `<div class="pile ${kind}" aria-label="${n} cards">${n ? `<i></i><i></i><i></i>` : ""}<b>${n}</b></div>`;
    const matHtml = (p, mine) => {
      const pi = p.idx, bf = G.battlefields[pi], here = G.unitsAt(bf.idx);
      const ctl = bf.controller === null ? "" : bf.controller === ME ? "c0" : "c1";
      const clash = fx.clash && fx.clash.loc === bf.idx && live(fx.clash.t0, 1400) && !reduced ? `<div class="clash" style="${delay(fx.clash.t0)}"><b>⚔ ${fx.clash.txt}</b></div>` : "";
      const pts = Array.from({ length: RB.VICTORY_SCORE }, (_, i) => `<i class="${i < p.points ? "on" : ""} ${i + 1 === p.points ? "cur" : ""}">${i + 1}</i>`).join("");
      const top = p.trash[p.trash.length - 1];
      return `<div class="mat ${mine ? "me" : "bot"} ${G.active === pi && G.phase !== "over" ? "active" : ""}">
        <div class="m-score" aria-label="${p.points} of ${RB.VICTORY_SCORE} points">${pts}</div>
        <div class="slot m-bf bf ${ctl} ${G.showdownLoc === bf.idx ? "sd" : ""}">
          <span class="sl">Battlefield · ${mine ? "yours" : (FOEL + "'s")}</span>
          ${bfCardHtml(bf.card, `data-bfcard="${bf.idx}"`, `<span class="ctl">${bf.controller === null ? "Uncontrolled" : bf.controller === ME ? "Yours" : (FOE + "'s")}</span>`)}
          <div class="bfu"><div class="half top" data-drop="${bf.idx}">${here.filter((u) => u.owner === BOTI).map(U).join("")}${ghostsAt(bf.idx, BOTI)}</div>
            <div class="half" data-drop="${bf.idx}">${here.filter((u) => u.owner === ME).map(U).join("")}${ghostsAt(bf.idx, ME)}</div></div>
          ${sendBtn(bf.idx)}${G.showdownLoc === bf.idx ? '<span class="sdtag">SHOWDOWN</span>' : ""}${clash}</div>
        ${slot("m-leg", "Legend", `<div role="button" tabindex="0" class="mcard" data-legend="${pi}">${cardFrame(p.deck.legend, 'tabindex="-1"')}</div>`)}
        ${slot("m-champ", "Chosen champion", p.championZone ? (mine ? cardFrame(p.championZone, 'data-champ="1"', okSet.has(p.championZone) ? "ok" : "") : `<div role="button" tabindex="0" class="mcard" data-champview="1">${cardFrame(p.championZone, 'tabindex="-1"')}</div>`) : "")}
        ${slot("m-base zone", "Base", `${mine ? sendBtn(RB.BASE, "base") : ""}<div class="units">${G.unitsOf(pi, RB.BASE).map(U).join("") + ghostsAt(RB.BASE, pi)}</div>`, mine ? `data-drop="${RB.BASE}"` : "")}
        ${slot("m-deck", "Deck", back(p.library.length, "main"))}
        ${slot("m-rdeck", "Rune deck", back(p.runeDeck.length, "rune"))}
        ${slot("m-runes", `Runes · ready ${p.runes.filter((r) => !r.exhausted).length}/${p.runes.length}`, `<span class="runes">${runesHtml(p)}</span>`)}
        ${slot("m-trash", `Trash · ${p.trash.length}`, top ? `<div role="button" tabindex="0" class="mcard" data-trash="${pi}">${cardFrame(top, 'tabindex="-1"')}</div>` : "")}
        ${mine ? "" : `<div class="m-hand"><span class="cardback">${Array.from({ length: Math.min(p.hand.length, 10) }, () => "<i></i>").join("")}</span> ${p.hand.length} in hand</div>`}
      </div>`;
    };
    board.innerHTML = `<div class="arena mat-arena">${matHtml(bot, false)}${matHtml(me, true)}
      <div class="a-hand handwrap"><span class="handlbl">Your hand · ${me.hand.length}${SET.drag && myMain && okSet.size ? " · drag a card onto the mat" : ""}</span><div class="hand" aria-label="Your hand">${hand || '<span class="emptyz">Empty hand</span>'}</div></div>
      <details class="a-log" ${keep.open ? "open" : ""}><summary>Game log</summary><div class="logbox">${G.lines.map((l) => `<div class="${l.kind}">${richText(l.msg)}</div>`).join("")}</div></details></div>`;
    const h2 = board.querySelector(".hand"); if (h2) h2.scrollLeft = keep.scroll;
  } else
  {
  board.innerHTML = `<div class="arena">
    <div class="a-bothud">${hudHtml(bot, false)}</div>
    <div class="a-botbase zone"><span class="zl">${FOE}'s base</span>${baseIn(G.unitsOf(BOTI, RB.BASE).map(U).join("") + ghostsAt(RB.BASE, BOTI), gearTiles(bot), bot)}</div>
    <div class="a-bfs bfs">${G.battlefields.map(bfHtml).join("")}</div>
    <div class="a-mybase zone" data-drop="${RB.BASE}"><span class="zl">Your base</span>${sendBtn(RB.BASE, "base")}${baseIn(G.unitsOf(ME, RB.BASE).map(U).join("") + ghostsAt(RB.BASE, ME), gearTiles(me), me)}</div>
    <div class="a-myhud">${hudHtml(me, true)}</div>
    <div class="a-hand handwrap"><span class="handlbl">Your hand · ${me.hand.length}${SET.drag && myMain && okSet.size ? " · drag a card onto the table" : ""}</span><div class="hand" aria-label="Your hand" style="--n:${me.hand.length + (me.banPlay || []).length + (me.championZone ? 1 : 0)}">${champ}${hand || '<span class="emptyz">Empty hand</span>'}</div></div>
    <details class="a-log" ${keep.open || SET.layout === "panorama" ? "open" : ""}><summary>Game log</summary><div class="logbox">${G.lines.map((l) => `<div class="${l.kind}" style="${l.kind === "turn" || l.p < 0 ? "" : `border-left:3px solid var(--p${l.p + 1});padding-left:8px`}">${richText(l.msg)}</div>`).join("")}</div></details>
  </div>`;
  const h = board.querySelector(".hand"); if (h) h.scrollLeft = keep.scroll;
  }

  renderOverlays();
  renderBar(myMain, okSet);
  flyFx();
  // Compact layout: fan the hand like cards held in a hand.
  if (SET.layout === "compact") {
    const cs = [...board.querySelectorAll(".hand > .cf")], n = cs.length;
    cs.forEach((c, i) => { const k = n > 1 ? i / (n - 1) - 0.5 : 0; c.style.setProperty("--r", (k * Math.min(24, n * 4)) + "deg"); c.style.setProperty("--y", (Math.abs(k) * Math.min(18, n * 3)) + "px"); });
  }
  document.body.style.setProperty("--abh", $("actionbar").offsetHeight + "px");
  layoutHand();
  fitUi();
  layoutHand();
  if (ui.mode === "mulligan") openMulligan();
  if (G.phase === "over" && !$("sheetBg").dataset.viewing && !ui.bfPickRes && !ui.firstRes) openOver();

  // One follow-up render when the longest running effect ends, so ghosts and flashes clear.
  const ends = [...fx.ghosts.map((g) => g.t0 + 800), fx.clash ? fx.clash.t0 + 1400 : 0, fx.spot ? fx.spot.t0 + 1900 : 0, fx.banner ? fx.banner.t0 + 1500 : 0]
    .filter((t) => t > now());
  if (ends.length) { clearTimeout(fx.timer); fx.timer = setTimeout(fxRender, Math.max(...ends) - now() + 30); }
}

// A timed re-render must not replace the element under a finger mid-tap, or the tap is lost.
let pressing = false;
addEventListener("pointerdown", () => (pressing = true), true);
addEventListener("pointerup", () => setTimeout(() => (pressing = false), 80), true);
addEventListener("pointercancel", () => (pressing = false), true);
function fxRender() { if (!G) return; if (pressing) { fx.timer = setTimeout(fxRender, 120); return; } render(); }

// The bot's spell or ability currently waiting on the chain (you may respond, or it is announced): it and its target are marked.
function foeItem() {
  if (!G || !G.chain) return null;
  const it = [...G.chain].reverse().find((i) => i.p === BOTI && !i.countered);
  return it || (ui.annItem && !ui.annItem.countered ? ui.annItem : null);
}
const isAimed = (x) => { const it = foeItem(); return !!(it && x && it.target === x); };
const isChainIt = (t) => t && t.uid == null && t.card && t.p != null && (t.kind === "spell" || t.kind === "ability" || t.kind === "trigger");
const tgtName = (t) => !t ? "" : isChainIt(t) ? `${t.p === ME ? "your" : "its own"} ${t.kind} ${t.card.name}` : t.card ? `${t.owner === ME ? "your " : t.owner === BOTI ? "its " : ""}${t.card.name}` : t.name || "";
function aimHtml() {
  const it = foeItem(); if (!it) return "";
  const t = it.target, mine = t && (t.owner === ME || (isChainIt(t) && t.p === ME) || G.players[ME].gear.includes(t));
  return `<div class="aimpanel"><span class="who">${it.kind === "trigger" ? FOE + "'s trigger" : `${FOE} ${it.kind === "spell" ? "casts" : "uses"}`}</span>${cardFrame(it.card, 'tabindex="-1"')}
    ${t ? `<span class="aimto ${mine ? "mine" : ""}">🎯 ${esc(tgtName(t))}</span>` : ""}</div>`;
}
// Arrow from the shown card to its target on the table.
function drawAim() {
  const it = foeItem(), lay = $("fxlayer"), old = lay.querySelector(".aimsvg"); if (old) old.remove();
  if (!it || !it.target) return;
  const t = it.target, panel = lay.querySelector(".aimpanel .aimto") || lay.querySelector(".aimpanel .cf");
  let el = null;
  if (t.uid != null) el = document.querySelector(`.unit[data-unit="${t.uid}"]`);
  else if (isChainIt(t)) el = null;
  else { const pi = G.players.findIndex((pl) => pl.gear.includes(t)); if (pi >= 0) { const i = G.players[pi].gear.indexOf(t); el = document.querySelector(`[data-equip="${i}"], [data-gearview="${pi}:${i}"]`); } }
  if (!el || !panel) return;
  const a = panel.getBoundingClientRect(), b = el.getBoundingClientRect();
  if (!b.width) return;
  const x1 = a.left + a.width / 2, y1 = a.bottom + 2, x2 = b.left + b.width / 2, y2 = b.top + b.height / 2;
  const mx = (x1 + x2) / 2, my = Math.min(y1, y2) - 40;
  lay.insertAdjacentHTML("beforeend", `<svg class="aimsvg" width="${innerWidth}" height="${innerHeight}" viewBox="0 0 ${innerWidth} ${innerHeight}" aria-hidden="true">
    <defs><marker id="aimhead" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#ff5a48"/></marker></defs>
    <path d="M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}" fill="none" stroke="#ff5a48" stroke-width="4" stroke-linecap="round" stroke-dasharray="10 7" marker-end="url(#aimhead)"/></svg>`);
}
function renderOverlays() {
  let html = "";
  if (fx.banner && live(fx.banner.t0, 1500) && !reduced && G.phase !== "over")
    html += `<div class="banner ${fx.banner.me ? "" : "bot"}" style="${delay(fx.banner.t0)}"><div>${fx.banner.me ? "Your turn" : FOE + "'s turn"}</div></div>`;
  if (fx.spot && live(fx.spot.t0, 1900) && !foeItem())
    html += `<div class="spot" style="${reduced ? "" : delay(fx.spot.t0)}"><span class="who">${FOE} plays</span>${cardFrame(fx.spot.card, 'tabindex="-1"')}</div>`;
  html += aimHtml();
  $("fxlayer").innerHTML = html;
  drawAim();
}

function renderBar(myMain, okSet) {
  let prompt = "", btns = "";
  if (G.phase === "over") { prompt = "Game over."; btns = `<button data-act="newgame">Change decks</button><button class="endturn" data-act="rematch">Rematch</button>`; }
  else switch (ui.mode) {
    case "mulligan": prompt = "Choose up to 2 cards to replace."; break;
    case "main": {
      if (ui.busy) { prompt = "Resolving…"; break; }
      const moves = G.unitsOf(ME).some((u) => !u.exhausted);
      prompt = ui.sel.size ? `Selected: ${ui.sel.size}. Tap “Send here” at a battlefield.` : okSet.size || moves ? "Your turn: play a card (green frame) or send units." : "You have no moves left.";
      btns = (ui.sel.size ? `<button data-act="clearsel">Deselect</button>` : "") + `<button class="endturn ${okSet.size || moves ? "" : "done"}" data-act="endturn">End turn</button>`;
      break;
    }
    case "target":
      prompt = ui.pending.equip ? `Which unit gets ${ui.pending.card.name}?` : `Choose a target: ${ui.pending.card.name}`;
      btns = `<button data-act="notarget">Choose for me</button><button data-act="canceltarget">Cancel</button>`;
      break;
    case "showdown":
      prompt = ui.sdItem ? `${ui.sdItem.kind === "trigger" ? `${ui.sdItem.p === ME ? "Your" : (FOE + "'s")} ${ui.sdItem.card.name} triggers` : `${FOE} ${ui.sdItem.kind === "spell" ? "casts" : "uses"} ${ui.sdItem.card.name}`}${ui.sdItem.target ? " targeting " + tgtName(ui.sdItem.target) : ""}. Respond with a Reaction or pass.`
        : `Showdown at ${locName(ui.sdLoc)}! Play an Action or Reaction, or pass.`;
      btns = `<button class="pass" data-act="pass">Pass</button>`;
      break;
    default: prompt = ui.annItem ? `${ui.annItem.kind === "trigger" ? `${FOE}'s ${ui.annItem.card.name} triggers` : `${FOE} ${ui.annItem.kind === "spell" ? "casts" : "uses"} ${ui.annItem.card.name}`}${ui.annItem.target ? " targeting " + tgtName(ui.annItem.target) : ""}.` : G.active === BOTI ? (NETG ? FOE + " is playing…" : "Bot is thinking…") : "Resolving…";
  }
  $("prompt").textContent = prompt;
  $("btns").innerHTML = btns;
  $("recent").innerHTML = G.lines.slice(-2).map((l) => `<div style="color:${l.kind === "turn" ? "#f2cf74" : l.p === ME ? "var(--p1)" : l.p === BOTI ? "var(--p2)" : "inherit"}">${richText(l.msg)}</div>`).join("");
}

function note(t) { if (G) { G.lines.push({ turn: G.turn, p: -1, msg: t, kind: "" }); render(); } }

// ------------------------------------------------------------------ sheets
// lock: a question the game is waiting for; it can't be dismissed by tapping outside.
function openSheet(html, lock = false) { $("sheet").classList.remove("wide"); $("sheet").innerHTML = html; $("sheetBg").hidden = false; if (lock) $("sheetBg").dataset.lock = "1"; else delete $("sheetBg").dataset.lock; }
function closeSheet() { $("sheetBg").hidden = true; $("sheet")._card = null; delete $("sheetBg").dataset.viewing; delete $("sheetBg").dataset.lock; }
$("sheetBg").addEventListener("click", (e) => { if (e.target === $("sheetBg") && !$("sheetBg").dataset.lock && ui.mode !== "mulligan" && G?.phase !== "over") closeSheet(); });

// "What affects this card": every source changing a unit right now (buffs, equipment, auras, legend, battlefield, ...).
let affCards = [];
function bonusText(d) {
  const out = [];
  if (d.might) out.push(`${d.might > 0 ? "+" : ""}${d.might} Might`);
  for (const [k, nm] of [["assault", "Assault"], ["shield", "Shield"]]) if (d[k]) out.push(`${nm} ${d[k]}`);
  for (const [k, nm] of [["tank", "Tank"], ["ganking", "Ganking"], ["deflect", "Deflect"], ["backline", "Backline"], ["hidden", "Hidden"], ["accelerate", "Accelerate"]]) if (d[k]) out.push(nm);
  return out.join(", ");
}
function affectsHtml(u) {
  affCards = []; const rows = [];
  const row = (card, label, txt) => { let th = ""; if (card) { affCards.push(card); th = `<div role="button" tabindex="0" class="affth" data-affcard="${affCards.length - 1}" title="Show ${esc(card.name)}">${cardFrame(card, 'tabindex="-1"')}</div>`; }
    rows.push(`<div class="affrow">${th || '<div class="affth none">·</div>'}<div><b>${esc(card ? card.name : label)}</b>${card ? ` <small>${esc(label)}</small>` : ""}<div>${txt}</div></div></div>`); };
  const base = u.card.might || 0;
  rows.push(`<div class="affbase">Printed Might ${base} → now ${u.might}</div>`);
  if (u.buffed) row(null, "Buff", `+${1 + (u.xbuff || 0)} Might`);
  if (u.temp) row(null, "This turn", `${u.temp > 0 ? "+" : ""}${u.temp} Might until end of turn`);
  for (const c of u.equipment || []) { const pr = RB.profile(c), ex = pr.eqProf ? richText((c.text || "").split(/\s+\/\s+/).map((x) => x.match(/^[+-]?\d+ Might\s+(.+)$/i)).filter(Boolean).map((m) => m[1]).join(" ")) : "";
    row(c, "equipment", `${pr.equip ? `+${pr.equip} Might` : "+0 Might"}${ex ? ` · ${ex}` : ""}`); }
  for (const x of u.bonusList()) { const t = bonusText(x.d); if (!t) continue; if (x.card === u.card) row(null, x.why === "own ability" ? "Its own ability" : x.why[0].toUpperCase() + x.why.slice(1), t); else row(x.card, x.why, t); }
  if (u.cmbBonus) row(null, "Combat", `${u.cmbBonus > 0 ? "+" : ""}${u.cmbBonus} Might (Assault/Shield while ${u.owner === G.attacker ? "attacking" : "defending"})`);
  if (u.damage) row(null, "Damage", `${u.damage} damage marked`);
  if (u.stunned) row(null, "Stunned", "doesn't deal combat damage this turn");
  if (u.temporary) row(null, "Temporary", "dies at the start of its controller's turn");
  const n = rows.length - 1;
  return `<details class="affects" ${n ? "open" : ""}><summary>What affects this card${n ? ` (${n})` : ": nothing"}</summary>${rows.join("")}</details>`;
}
document.addEventListener("click", (e) => { const t = e.target.closest("[data-affcard]"); if (!t) return; const c = affCards[+t.dataset.affcard]; if (c) { e.stopPropagation(); cardSheet(c); } }, true);
function cardSheet(card, { fromHand = false, unit = null, mineKind = null } = {}) {
  const t = prettyText(card), prof = RB.profile(card);
  let actions = "", info = "";
  if (fromHand && G) {
    const me = G.players[ME], sd = ui.mode === "showdown";
    const myMain = ui.mode === "main" && G.active === ME && !ui.busy;
    const ok = sd ? G.playable(me, sdT()).includes(card) : myMain && G.playable(me).includes(card);
    if (ok) {
      // Units go to your base or to a battlefield you control.
      const locs = playLocs(card, sd);
      const where = (l) => locs.length < 2 && l === RB.BASE ? "" : l === RB.BASE ? " to base" : ` to ${esc(G.battlefields[l].card.name)}`;
      for (const l of locs) {
        actions += `<button class="${l === RB.BASE ? "primary" : ""}" data-play="0" data-loc="${l}">Play${where(l)}</button>`;
        if (!sd && G.hasAccel(me, card) && G.canPay(me, card, true)) actions += `<button data-play="1" data-loc="${l}">Play${where(l)} accelerated</button>`;
      }
    } else if (sd) info = "In a showdown you can only play Action or Reaction cards you have runes for.";
    else if (!myMain) info = "You play cards in your main phase.";
    else if (G.canPay(me, card) && !G.addCostOk(me, card)) info = `You can't pay the additional cost: ${esc(addCostText(prof.addCost))}.`;
    else info = `Not enough runes: needs ${card.energy} Energy${card.power ? ` and ${card.power} Power (${card.domains.map((d) => DOMPL[d]).join("/")})` : ""}.`;
  }
  if (fromHand && G && G.canHide(G.players[ME], card) && ui.mode === "main" && !ui.busy)
    for (const b of G.hideSpots(G.players[ME])) actions += `<button data-hide="${b.idx}">Hide at ${esc(b.card.name)} · 1 Power</button>`;
  if (unit) {
    info = `${unit.owner === ME ? "Your" : (FOE + "'s")} unit in: ${esc(locName(unit.loc))} · Might now ${unit.might}${unit.damage ? ` · damage ${unit.damage}` : ""}${unit.exhausted ? " · exhausted" : " · ready"}${unit.buffed ? " · buffed" : ""}${unit.empowered ? " · Empowered" : ""}${unit.stunned ? " · stunned" : ""}`;
    const st = empowerState(unit);
    if (st) actions += st.ok ? `<button class="primary" data-empower="${unit.uid}">Empower · ${empCostHtml(unit)}</button>` : "";
    if (unit.owner === ME) for (const a of G.abilitiesOf(G.players[ME]).filter((a) => a.unit === unit || (a.kind === "xlegend" && a.card === unit.neekoLeg))) if (abilityOk(a)) actions += `<button data-ability="${a.key}">${a.kind === "xlegend" ? "Ability: " + esc(a.card.name) : abHtml(a.ab.text)}</button>`;
    if (unit.neekoLeg) info += ` · Neeko legend: ${esc(unit.neekoLeg.name)}`;
    if (st && !st.ok && unit.owner === ME) info += ` · Empower: ${st.why}`;
  }
  if (card.type === "Legend" && G) { const q = G.players.find((x) => G.legendsOf(x).includes(card)); if (q) info += `${info ? " · " : ""}${q.idx === ME ? "Your" : (FOE + "'s")} legend: ${G.legReady(q, card) ? "ready" : "exhausted"}${G.legEmp(q, card) ? " · Empowered" : ""}`; }
  if (mineKind && G) for (const a of G.abilitiesOf(G.players[ME]).filter((a) => a.kind === mineKind && a.card === card)) {
    const ok = abilityOk(a);
    if (ok) actions += `<button class="primary" data-ability="${a.key}">${abHtml(a.ab.text)}</button>`;
    else info += `${info ? " · " : ""}Ability: ${abilityWhy(a)}`;
  }
  openSheet(`<div class="bigcard">${card.type === "Battlefield" ? `<div style="width:min(420px,92vw)">${bfCardHtml(card)}</div>` : cardFrame(card, 'tabindex="-1"', "big")}</div>
    <div class="note">${TYPEPL[card.type] || card.type}${card.isChampion ? " · champion" : ""}${card.signature ? " · signature" : ""}${card.domains.length ? " · " + card.domains.map((d) => DOMPL[d] || d).join(", ") : ""}${card.tags.length ? " · " + esc(card.tags.join(", ")) : ""}</div>
    ${t.unsup.length ? `<div class="warn">Engine skips: ${esc(t.unsup.join("; "))}</div>` : ""}
    ${info ? `<div class="note">${info}</div>` : ""}${unit ? affectsHtml(unit) : ""}
    <div class="btns">${actions}<button data-act="close">Close</button></div>`);
  $("sheet")._card = card;
}

function openMulligan() {
  const me = G.players[ME];
  const mt = matchOn() ? `<p class="note">Game ${MATCH.game} of best of 3 · You ${MATCH.wins[0]} : ${MATCH.wins[1]} ${FOE}</p>` : "";
  openSheet(`<h3>Starting hand</h3>${mt}<div class="firstbanner ${G.first === ME ? "me" : "bot"}">${G.first === ME ? "You go first" : FOE + " goes first · you go second"}</div><p class="note">Tap up to ${RB.MULLIGAN_MAX} cards you want to replace. They go to the bottom of your deck.</p>
    <div class="mull">${me.hand.map((c, i) => cardFrame(c, `data-mull="${i}"`, ui.mullPick.has(i) ? "picked" : "")).join("")}</div>
    <div class="btns"><button class="primary" data-act="mullok">${ui.mullPick.size ? `Replace ${ui.mullPick.size}` : "Keep hand"}</button></div>`);
}

function openGameMenu() {
  openSheet(`<h3>Game menu</h3>
    <div class="btns"><button class="primary" data-act="close">Back to the game</button></div>
    <div class="note">${matchOn() ? `Game ${MATCH.game} of best of 3 (match ${MATCH.wins[0]} : ${MATCH.wins[1]}) · ` : ""}Turn ${G.turn} · You ${G.players[ME].points} : ${G.players[BOTI].points} ${FOE} · bot: ${DIFFPL[G.players[BOTI].agent.constructor.name] || ""}</div>
    <div class="btns"><button data-act="showlog">Game log</button><button data-go="rules">How to play</button><button data-act="sfx">Sound: ${SFX.S.on ? "on" : "off"}</button>${FS.ok() ? `<button data-act="fs">${FS.is() ? "Exit full screen" : "Full screen"} (F)</button>` : ""}</div>
    <div class="btns"><button data-act="tomenu">Main menu</button>${G.phase !== "over" ? '<button data-act="concede" style="color:#ff9b8c">Concede</button>' : ""}</div>`);
}
const DIFFPL = { RandomAgent: "easy", MediumAgent: "medium", GreedyAgent: "hard" };
function openOver() {
  const w = G.winner;
  if (matchOn() && !G._matchCounted) { G._matchCounted = 1; MATCH.results.push(w); if (w === ME || w === BOTI) MATCH.wins[w]++; if (MATCH.wins[0] >= 2 || MATCH.wins[1] >= 2 || MATCH.game >= 5) MATCH.done = true; }
  if (MATCH && G._matchCounted) return openMatchOver(w);
  const title = G.error ? "Engine error" : w === null ? "Draw" : w === ME ? "Victory!" : "Defeat";
  if (!G._overSnd) { G._overSnd = 1; SFX.play(w === ME ? "win" : "lose"); }
  openSheet(`<div class="over ${w === ME ? "" : "lose"}"><h2>${title}</h2><p class="bigpts" style="font-size:1.4rem">You ${G.players[ME].points} : ${G.players[BOTI].points} ${FOE}</p>
    <p class="note">${G.turn} turns · ${esc(G.endReason)}</p>
    <div class="btns" style="width:100%"><button data-act="newgame">Change decks</button><button data-act="view">View table</button><button class="primary" data-act="rematch">Rematch</button></div></div>`);
}

function openMatchOver(w) {
  const M = MATCH, title = G.error ? "Engine error" : w === null ? "Draw" : w === ME ? "Victory!" : "Defeat";
  if (!G._overSnd) { G._overSnd = 1; SFX.play(w === ME ? "win" : "lose"); }
  const fin = M.done, mw = M.wins[0] > M.wins[1];
  const games = M.results.map((r, i) => `<li>Game ${i + 1}: ${esc(M.used[0][i] || "")} / ${esc(M.used[1][i] || "")} → ${r === ME ? "you won" : r === BOTI ? "bot won" : "draw"}</li>`).join("");
  openSheet(`<div class="over ${(fin ? mw : w === ME) ? "" : "lose"}"><h2>${fin ? (mw ? "Match won!" : "Match lost") : title}</h2>
    <p class="bigpts" style="font-size:1.4rem">Match: You ${M.wins[0]} : ${M.wins[1]} ${FOE}</p>
    <p class="note">This game: You ${G.players[ME].points} : ${G.players[BOTI].points} ${FOE} · ${G.turn} turns · ${esc(G.endReason)}</p><ul class="note matchlist">${games}</ul>
    <div class="btns" style="width:100%"><button data-act="newgame">Change decks</button><button data-act="view">View table</button>${fin ? '<button class="primary" data-act="newmatch">New match</button>' : '<button class="primary" data-act="nextgame">Next game</button>'}</div></div>`);
}

// ------------------------------------------------------------------ clicks
document.addEventListener("click", (e) => {
  const el = e.target.closest("button, [data-bfcard]");
  if (!el) return;
  const d = el.dataset;
  if (d.act) {
    switch (d.act) {
      case "close": closeSheet(); break;
      case "view": closeSheet(); $("sheetBg").dataset.viewing = "1"; break;
      case "showlog": openSheet(`<h3>Game log</h3><div class="logbox" style="max-height:60vh">${G.lines.map((l) => `<div class="${l.kind}">${richText(l.msg)}</div>`).join("")}</div><div class="btns"><button class="primary" data-act="close">Close</button></div>`); break;
      case "endturn": if (ui.mode === "main" && !ui.busy && ui.turnRes) { ui.mode = "busy"; ui.sel.clear(); const r = ui.turnRes; ui.turnRes = ui.turnRej = null; r(); render(); } break;
      case "clearsel": ui.sel.clear(); render(); break;
      case "pass": if (ui.sdRes) ui.sdRes(null); render(); break;
      case "canceltarget": ui.mode = ui.pending.back; ui.pending = null; render(); break;
      case "notarget": { const p = ui.pending; ui.mode = p.back; ui.pending = null; if (p.equip) { actN("equip", [p.card]); break; } if (p.ability) { doAbility(p.ability, null, p.back === "showdown"); break; } finishPlay(p.card, null, p.accel, p.back === "showdown", p.loc, p.extra); break; }
      case "mullok": { const me = G.players[ME]; const back = [...ui.mullPick].map((i) => me.hand[i]); closeSheet(); ui.mode = "busy"; const r = ui.mullRes; ui.mullRes = null; r(back); break; }
      case "newgame": closeSheet(); G = null; go("setup"); break;
      case "gamemenu": openGameMenu(); break;
      case "sfx": SFX.setOn(!SFX.S.on); openGameMenu(); break;
      case "fs": FS.toggle(); setTimeout(openGameMenu, 250); break;
      case "tomenu": closeSheet(); go("menu"); break;
      case "concede": if (G && G.phase !== "over") { if (NETG && NETG.conn) try { NETG.conn.send(JSON.stringify({ k: "concede" })); } catch (e) {} G.winner = BOTI; G.endReason = "Concession"; G.phase = "over"; G.lines.push({ turn: G.turn, p: ME, msg: "You concede the game", kind: "score" }); closeSheet(); render(); } break;
      case "rematch": startGame(); break;
      case "nextgame": closeSheet(); nextMatchGame(); break;
      case "newmatch": closeSheet(); startMatch(); break;
    }
    return;
  }
  if (d.bfpick !== undefined && ui.bfPickRes) { ui.bfPickRes(+d.bfpick); return; }
  if (d.firstpick !== undefined && ui.firstRes) { ui.firstRes(+d.firstpick); return; }
  if (!G) return;
  if (d.mull !== undefined) { const i = +d.mull; if (ui.mullPick.has(i)) ui.mullPick.delete(i); else if (ui.mullPick.size < RB.MULLIGAN_MAX) ui.mullPick.add(i); openMulligan(); return; }
  if (d.equip !== undefined) {
    const c = G.players[ME].gear[+d.equip];
    if (c) { ui.pending = { card: c, equip: true, cands: G.unitsOf(ME), back: ui.mode }; ui.mode = "target"; render(); }
    return;
  }
  if (d.hide !== undefined) { const c = $("sheet")._card; closeSheet(); if (c) actN("hide", [c, +d.hide]); return; }
  if (d.hidden !== undefined) { hiddenSheet(+d.hidden); return; }
  if (d.dgear !== undefined) { const [bi, i] = d.dgear.split(":").map(Number); const dg = G.battlefields[bi].gear[i]; if (dg) cardSheet(dg.card, { mineKind: dg.owner === ME ? "gear" : null }); return; }
  if (d.playhidden !== undefined) { closeSheet(); playFromHidden(+d.playhidden); return; }
  if (d.ability !== undefined) { closeSheet(); useAbility(d.ability); return; }
  if (d.empower !== undefined) { const u = unitById(d.empower); closeSheet(); if (u) actN("empower", [u]); return; }
  if (d.gearview !== undefined) { const [pi, i] = d.gearview.split(":").map(Number); const c = G.players[pi].gear[i]; if (c) cardSheet(c, { mineKind: pi === ME ? "gear" : null }); return; }
  if (d.play !== undefined) { const c = $("sheet")._card; if (c) beginPlay(c, d.play === "1", d.loc !== undefined ? +d.loc : RB.BASE); return; }
  if (ui.mode === "target" && !d.unit) return;
  if (d.hand !== undefined) { cardSheet(handCard(d.hand), { fromHand: true }); return; }
  if (d.champ) { cardSheet(G.players[ME].championZone, { fromHand: true }); return; }
  if (d.champview) { cardSheet(G.players[BOTI].championZone); return; }
  if (d.trash !== undefined) { trashSheet(+d.trash); return; }
  if (d.banish !== undefined) { banishSheet(+d.banish); return; }
  if (d.flow !== undefined) { const c = G.players[ME].trash[+d.flow]; if (!c) return; // a unit from the trash: base or a battlefield you control (player's choice)
    (async () => { let loc = RB.BASE; if (c.type === "Unit") { closeSheet(); const ls = G.deployLocs(G.players[ME], c); if (ls.length > 1) loc = await humanUi.pickLoc(G, G.players[ME], c, ls); } beginPlay(c, false, loc, { flow: true }); })(); return; }
  if (d.legend !== undefined) { cardSheet(G.players[+d.legend].deck.legend, { mineKind: +d.legend === ME ? "legend" : null }); return; }
  if (d.bfcard !== undefined) { cardSheet(G.battlefields[+d.bfcard].card, { mineKind: "bf" }); return; }
  if (d.send !== undefined) {
    const dest = +d.send, units = [...ui.sel].map(unitById).filter((u) => u && canMoveTo(u, dest));
    ui.sel.clear();
    actN("moveLive", [units, dest]);
    return;
  }
  if (d.unit) {
    const u = unitById(d.unit);
    if (!u) return;
    if (ui.mode === "target") {
      if (!ui.pending.cands.includes(u)) return;
      const p = ui.pending; ui.mode = p.back; ui.pending = null;
      if (p.equip) { actN("equip", [p.card, u]); return; }
      if (p.ability) { doAbility(p.ability, u, p.back === "showdown"); return; }
      finishPlay(p.card, u, p.accel, p.back === "showdown", p.loc, p.extra);
      return;
    }
    if (ui.mode === "main" && G.active === ME && !ui.busy && u.owner === ME && !u.exhausted && u.noMove && !ui.sel.has(u.uid)) { note(`${u.card.name} can't move this turn.`); return; }
    if (ui.mode === "main" && G.active === ME && !ui.busy && u.owner === ME && !u.exhausted) {
      if (ui.sel.has(u.uid)) ui.sel.delete(u.uid); else ui.sel.add(u.uid);
      render(); return;
    }
    cardSheet(u.card, { unit: u });
  }
});

// ------------------------------------------------------------------ drag to play cards and move units
// A card dragged from the hand onto the table is played; dropped on a highlighted unit it also picks that
// target. A ready unit dragged onto a battlefield or your base moves there (with the other selected units).
const drag = { el: null, card: null, unit: null, on: false, ghost: null, pid: null };
let suppressClick = false;
function dragEnd(how) {
  const g = drag.ghost, src = drag.el;
  if (g && drag.phys && !reduced && how) {
    // Physical drop: an invalid drop flies back to its place, a valid one sinks into the table.
    const z = UIZ(); g.style.transition = "transform .22s cubic-bezier(.3,.7,.3,1), opacity .22s";
    if (how === "back" && src && src.isConnected) {
      src.classList.remove("lifted"); layoutHand();
      const r = src.getBoundingClientRect(); src.classList.add("lifted");
      g.style.transform = `translate(${(r.left + r.width / 2 - drag.ox) / z}px, ${(r.top + r.height / 2 - drag.oy) / z}px) scale(1)`;
      setTimeout(() => { g.remove(); document.querySelectorAll(".lifted").forEach((x) => x.classList.remove("lifted")); }, 230);
    } else {
      g.style.transform = `translate(${drag.cx / z}px, ${drag.cy / z}px) scale(${drag.card ? 0.55 : 0.9})`; g.style.opacity = "0";
      setTimeout(() => g.remove(), 230);
      document.querySelectorAll(".lifted").forEach((x) => x.classList.remove("lifted"));
    }
  } else {
    if (g) g.remove();
    document.querySelectorAll(".lifted").forEach((x) => x.classList.remove("lifted"));
  }
  document.querySelectorAll(".dropon").forEach((x) => x.classList.remove("dropon"));
  document.body.classList.remove("isdragging");
  Object.assign(drag, { el: null, card: null, unit: null, on: false, ghost: null, pid: null, phys: false, browsed: false, browseOnly: false });
  if (fanOn()) layoutHand();
}
function dragTick() {
  if (!drag.on || !drag.ghost || !drag.phys) return;
  const z = UIZ(), cl = (v, m) => Math.max(-m, Math.min(m, v));
  const tx = drag.px - drag.ox, ty = drag.py - drag.oy;
  drag.cx += (tx - drag.cx) * 0.4; drag.cy += (ty - drag.cy) * 0.4;
  const vx = drag.cx - drag.lx, vy = drag.cy - drag.ly; drag.lx = drag.cx; drag.ly = drag.cy;
  drag.tz += (cl(vx * 0.8, 16) - drag.tz) * 0.22;
  drag.ry += (cl(vx * 1.1, 28) - drag.ry) * 0.22;
  drag.rx += (cl(-vy * 1.1, 28) - drag.rx) * 0.22;
  const hw = document.querySelector(".a-hand"), overHand = hw && drag.py > hw.getBoundingClientRect().top;
  const want = drag.card ? (overHand ? 1.12 : 0.86) : 1.06;
  drag.sc += (want - drag.sc) * 0.2;
  drag.ghost.style.transform = `translate(${drag.cx / z}px, ${drag.cy / z}px) perspective(800px) rotateX(${drag.rx.toFixed(2)}deg) rotateY(${drag.ry.toFixed(2)}deg) rotate(${drag.tz.toFixed(2)}deg) scale(${drag.sc.toFixed(3)})`;
  requestAnimationFrame(dragTick);
}

// ------------------------------------------------------------------ Hearthstone-style hand (Settings: "Fanned hand")
// The hand is an arc of overlapping cards. Hovering (mouse) or sliding a finger along it raises and enlarges one card
// and pushes its neighbours aside; the rest of the table is untouched.
const fanOn = () => !!SET.fan && !document.body.classList.contains("land"); // phone landscape uses the hand list (phone.css)
const hf = { key: null, big: false };
const handKey = (c) => (c.dataset.champ ? "c" : c.dataset.hand);
const handCards = () => [...document.querySelectorAll("#board .hand > .cf")];
const handEl = (k) => handCards().find((c) => handKey(c) === k);
function setHandFocus(k, big) { if (hf.key === k && hf.big === big) return; hf.key = k; hf.big = !!big; layoutHand(); }
function clearHandFocus() { if (hf.key == null) return; hf.key = null; layoutHand(); }
function handKeyAt(x) {
  const h = document.querySelector("#board .hand"); if (!h) return null;
  const lx = (x - h.getBoundingClientRect().left) / UIZ();
  let best = null, bd = 1e9;
  for (const c of handCards()) { if (c.classList.contains("lifted")) continue; const d = Math.abs(+c.dataset.cx - lx); if (d < bd) { bd = d; best = handKey(c); } }
  return best;
}
function layoutHand() {
  const h = document.querySelector("#board .hand"); if (!h) return;
  h.classList.toggle("fan", fanOn());
  if (!fanOn()) return;
  const cs = handCards().filter((c) => !c.classList.contains("lifted")), n = cs.length;
  if (!n) { h.style.height = ""; return; }
  const W = h.clientWidth, cw = cs[0].offsetWidth, ch = cs[0].offsetHeight;
  const step = n > 1 ? Math.min(cw * 0.86, (W - cw - 40) / (n - 1)) : 0;
  const x0 = (W - (step * (n - 1) + cw)) / 2, mid = (n - 1) / 2, R = Math.max(W * 1.5, 900);
  const fi = cs.findIndex((c) => handKey(c) === hf.key);
  const big = hf.big, lift = big ? ch * 0.62 : ch * 0.3, scl = big ? 1.55 : 1.22;
  const push = fi < 0 ? 0 : Math.max(0, cw * (big ? 1.05 : 0.8) - step);
  let maxY = 0;
  cs.forEach((c, i) => {
    const dx = (i - mid) * step, cx = x0 + i * step;
    let y = R - Math.sqrt(R * R - dx * dx), r = Math.asin(dx / R) * 180 / Math.PI, s = 1, x = cx, z = i + 1;
    maxY = Math.max(maxY, y);
    if (fi >= 0) {
      const d = i - fi;
      if (d === 0) { y = -lift; r = 0; s = scl; z = 100; }
      else if (Math.abs(d) <= 3) x += Math.sign(d) * push / Math.abs(d);
    }
    c.dataset.cx = cx + cw / 2;
    c.style.setProperty("--fx", x.toFixed(1) + "px"); c.style.setProperty("--fy", y.toFixed(1) + "px");
    c.style.setProperty("--fr", r.toFixed(2) + "deg"); c.style.setProperty("--fs", s); c.style.zIndex = z;
    c.classList.toggle("foc", i === fi);
  });
  h.style.height = Math.ceil(ch + maxY + 10) + "px"; h.style.setProperty("--fb", Math.ceil(maxY + 6) + "px");
}
addEventListener("resize", () => fanOn() && layoutHand());
// Mouse: hovering a card in the fanned hand raises it.
addEventListener("pointermove", (e) => {
  if (!fanOn() || e.pointerType !== "mouse" || drag.on || !G || screen !== "game") return;
  // Hit-test by the card's slot in the fan (not the raised card), so a raised card never slides out from under the pointer.
  const h = document.querySelector("#board .hand.fan"); if (!h) return;
  const r = h.getBoundingClientRect(), fe = hf.key != null && handEl(hf.key);
  const onFoc = fe && e.target.closest && e.target.closest("#board .hand > .cf") === fe;
  if (onFoc) return;
  if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) setHandFocus(handKeyAt(e.clientX), false);
  else clearHandFocus();
});
// A click on the fan's empty space (below a raised card) belongs to the raised card.
document.addEventListener("click", (e) => {
  if (!fanOn() || suppressClick || !e.target.classList || !e.target.classList.contains("fan")) return;
  const fe = hf.key != null && handEl(hf.key); if (fe) { e.stopPropagation(); fe.click(); }
}, true);
document.addEventListener("focusin", (e) => { if (!fanOn()) return; const c = e.target.closest && e.target.closest("#board .hand > .cf"); if (c) setHandFocus(handKey(c), false); });
function dragUnits() {
  const u = drag.unit;
  const sel = [...ui.sel].map(unitById).filter(Boolean);
  return ui.sel.has(u.uid) ? sel : [u];
}
function dropTarget(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  if (drag.card) {
    const kind = G.targetKind(drag.card), uEl = el.closest(".unit[data-unit]");
    if (kind && uEl) {
      const u = unitById(uEl.dataset.unit);
      if (u && targetCandidates(drag.card, ui.mode === "showdown" ? ui.sdLoc : null).includes(u)) return { kind: "target", unit: u, el: uEl };
    }
    // A unit dropped on a battlefield you control is played there.
    const sp = el.closest("[data-bfcard]");
    const z = drag.card.type === "Unit" && ui.mode !== "showdown" ? el.closest("[data-drop]") : null;
    if (sp && !z && drag.card.type === "Unit" && ui.mode !== "showdown" && G.deployLocs(G.players[ME], drag.card).includes(+sp.dataset.bfcard)) return { kind: "play", loc: +sp.dataset.bfcard, el: sp.closest(".bf") };
    if (z && +z.dataset.drop !== RB.BASE && G.deployLocs(G.players[ME], drag.card).includes(+z.dataset.drop)) return { kind: "play", loc: +z.dataset.drop, el: z.closest(".bf") || z };
    const ar = el.closest(".arena");
    if (ar && !el.closest(".a-hand")) return { kind: "play", el: ar };
    return null;
  }
  // The whole battlefield counts, including its name strip in the middle (Ganking moves aim there most often).
  const strip = el.closest("[data-bfcard]"), z = el.closest("[data-drop]") || (strip && strip.closest(".bf") ? strip.closest(".bf") : null);
  if (!z) return null;
  const dest = z.dataset.drop !== undefined ? +z.dataset.drop : +strip.dataset.bfcard, units = dragUnits();
  const ok = units.filter((u) => canMoveTo(u, dest)); // selected units that can't go there (already there, no Ganking) stay put
  if (!ok.length || !canMoveTo(drag.unit, dest)) return null;
  return { kind: "move", dest, units: ok, el: z.closest(".bf") || z };
}
document.addEventListener("pointerdown", (e) => {
  if (!G || screen !== "game" || !SET.drag || e.button > 0 || drag.el) return;
  let h = e.target.closest(".hand .cf, .unit.can, .unit.sel");
  if (!h && fanOn() && e.target.closest(".hand.fan")) h = handEl(hf.key != null ? hf.key : handKeyAt(e.clientX));
  if (!h) return;
  const myMain = ui.mode === "main" && G.active === ME && !ui.busy, sd = ui.mode === "showdown";
  if (h.classList.contains("cf")) {
    if (!(myMain || sd)) { if (fanOn() && e.pointerType !== "mouse") { Object.assign(drag, { el: h, card: null, unit: null, x0: e.clientX, y0: e.clientY, on: false, pid: e.pointerId, browsed: false, touch: true, browseOnly: true }); setHandFocus(handKey(h), true); } return; }
    const me = G.players[ME];
    Object.assign(drag, { card: h.dataset.champ ? me.championZone : handCard(h.dataset.hand), unit: null });
  } else {
    if (!myMain) return;
    Object.assign(drag, { card: null, unit: unitById(h.dataset.unit) });
  }
  Object.assign(drag, { el: h, x0: e.clientX, y0: e.clientY, on: false, pid: e.pointerId, browsed: false, touch: e.pointerType !== "mouse" });
  if (fanOn() && drag.card && drag.touch) setHandFocus(handKey(h), true);
});
addEventListener("pointermove", (e) => {
  if (!drag.el || e.pointerId !== drag.pid) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.on) {
    if (fanOn() && (drag.card || drag.browseOnly) && drag.touch) {
      // Fanned hand on a touch screen: slide along the hand to pop cards up, pull upwards to take the raised card out.
      if (drag.browseOnly || !(dy < -26 && Math.abs(dy) > Math.abs(dx) * 0.7)) {
        const k = handKeyAt(e.clientX); if (k != null && k !== hf.key) { setHandFocus(k, true); drag.browsed = true; }
        if (Math.abs(dx) > 10) drag.browsed = true;
        return;
      }
      const fe = handEl(hf.key); if (fe && fe !== drag.el) { const me = G.players[ME]; drag.el = fe; drag.card = fe.dataset.champ ? me.championZone : handCard(fe.dataset.hand); }
    } else {
      if (Math.hypot(dx, dy) < (fanOn() ? 6 : 12)) return;
      if (!fanOn() && drag.card && Math.abs(dx) > Math.abs(dy) * 1.3) { dragEnd(); return; } // sideways swipe = scroll the hand
    }
    if (drag.browseOnly) return;
    drag.on = true; pressing = true;
    const r = drag.el.getBoundingClientRect();
    drag.ox = drag.x0 - r.left; drag.oy = drag.y0 - r.top;
    const g = drag.el.cloneNode(true);
    g.classList.add("dragging"); g.classList.remove("lifted");
    const z = UIZ(); g.style.zoom = z; g.style.width = (fanOn() ? drag.el.offsetWidth : r.width / z) + "px"; g.style.height = (fanOn() ? drag.el.offsetHeight : r.height / z) + "px";
    $("draglayer").appendChild(g); drag.ghost = g;
    drag.el.classList.add("lifted");
    document.body.classList.add("isdragging");
    if (fanOn()) {
      // Physical card: the ghost springs after the pointer, leans into the movement and shrinks once it leaves the hand.
      g.classList.remove("foc"); g.style.transform = "none";
      const rr = g.getBoundingClientRect(); // unrotated size of the copy
      drag.ox = rr.width / 2; drag.oy = rr.height * 0.42;
      g.style.transformOrigin = `${drag.ox / z}px ${drag.oy / z}px`;
      Object.assign(drag, { cx: r.left + r.width / 2 - drag.ox, cy: r.top + r.height / 2 - drag.oy, lx: 0, ly: 0, tz: 0, rx: 0, ry: 0, sc: drag.card ? 1.12 : 1, px: e.clientX, py: e.clientY, phys: true });
      drag.lx = drag.cx; drag.ly = drag.cy; clearHandFocus(); layoutHand();
      requestAnimationFrame(dragTick);
    }
  }
  e.preventDefault();
  const gz = UIZ();
  if (drag.phys) { drag.px = e.clientX; drag.py = e.clientY; }
  else drag.ghost.style.transform = `translate(${(e.clientX - drag.ox) / gz}px, ${(e.clientY - drag.oy) / gz}px) rotate(${Math.max(-10, Math.min(10, dx / 25))}deg) scale(1.06)`;
  const t = dropTarget(e.clientX, e.clientY);
  document.querySelectorAll(".dropon").forEach((x) => x !== t?.el && x.classList.remove("dropon"));
  if (t) t.el.classList.add("dropon");
}, { passive: false });
addEventListener("pointerup", (e) => {
  if (!drag.el || e.pointerId !== drag.pid) return;
  if (!drag.on) {
    if (drag.browsed) { suppressClick = true; setTimeout(() => (suppressClick = false), 60); }
    if (fanOn() && drag.touch) { clearHandFocus(); layoutHand(); }
    Object.assign(drag, { el: null, browsed: false, browseOnly: false }); return;
  }
  const t = dropTarget(e.clientX, e.clientY), card = drag.card;
  dragEnd(t ? "drop" : "back");
  suppressClick = true; setTimeout(() => (suppressClick = false), 60);
  if (!t) return;
  const me = G.players[ME], sd = ui.mode === "showdown";
  if (card) {
    const ok = sd ? G.playable(me, sdT()).includes(card) : ui.mode === "main" && G.playable(me).includes(card);
    if (!ok) { note(sd ? `${card.name}: in a showdown only Action and Reaction cards you have runes for.` : `${card.name}: not enough runes.`); return; }
    if (t.kind === "target") finishPlay(card, t.unit, false, sd);
    else beginPlay(card, false, t.loc ?? RB.BASE);
    return;
  }
  ui.sel.clear();
  actN("moveLive", [t.units, t.dest]);
});
addEventListener("pointercancel", (e) => { if (drag.el && e.pointerId === drag.pid) dragEnd(); });
document.addEventListener("click", (e) => { if (suppressClick) { e.stopPropagation(); e.preventDefault(); } }, true);


// ------------------------------------------------------------------ Empower + context menu (right click / long press)
// Empower [cost] (rules 441, 827): an activated ability of a unit on the board; used in your main phase, once until it leaves play.
function empCostHtml(u) {
  const e = u.prof.empower; if (!e) return "";
  const pw = Array.from({ length: e.power }, () => e.domains.length ? `<i class="ri ri-${e.domains[0].toLowerCase()} pi"></i>` : '<i class="ri ri-wild pi"></i>').join("");
  return `${e.energy ? `<span class="ic">${e.energy}</span>` : ""}${pw}${e.exhaust ? '<span class="ic dk"><i class="ri ri-exhaust"></i></span>' : ""}`;
}
function empowerState(u) {
  if (!G || !u.prof.empower) return null;
  if (u.owner !== ME) return { ok: false, why: `${FOEL}'s unit` };
  if (u.empowered) return { ok: false, why: "already Empowered" };
  if (!(ui.mode === "main" && G.active === ME && !ui.busy)) return { ok: false, why: "only in your main phase" };
  if (u.prof.empower.exhaust && u.exhausted) return { ok: false, why: "the unit must be ready" };
  if (!G.canEmpower(G.players[ME], u)) return { ok: false, why: "not enough runes" };
  return { ok: true };
}
const ctx = { el: null, items: [] };
function closeCtx() { if (ctx.el) ctx.el.remove(); ctx.el = null; ctx.items = []; }
function openCtx(x, y, title, items) {
  closeCtx();
  const el = document.createElement("div");
  el.className = "ctxmenu"; el.setAttribute("role", "menu");
  el.innerHTML = `<div class="ctxh">${title}</div>` + items.map((it, i) =>
    `<button role="menuitem" data-ctx="${i}" ${it.disabled ? "disabled" : ""}><span class="ctxl">${it.label}</span>${it.sub ? `<small>${it.sub}</small>` : ""}</button>`).join("");
  document.body.appendChild(el);
  const r = el.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
  el.style.left = Math.max(8, Math.min(x, vw - r.width - 8)) + "px";
  el.style.top = Math.max(8, Math.min(y, vh - r.height - 8)) + "px";
  ctx.el = el; ctx.items = items;
  el.querySelector("button:not([disabled])")?.focus({ preventScroll: true });
}
function ctxItemsFor(target) {
  const me = G.players[ME], myMain = ui.mode === "main" && G.active === ME && !ui.busy, sd = ui.mode === "showdown";
  const hand = target.closest(".hand .cf, [data-champ]"), un = target.closest(".unit[data-unit]"), gear = target.closest("[data-equip], [data-gearview]");
  const bf = target.closest("[data-bfcard]"), leg = target.closest("[data-legend]");
  if (hand) {
    const card = hand.dataset.champ ? me.championZone : handCard(hand.dataset.hand);
    if (!card) return null;
    const ok = sd ? G.playable(me, sdT()).includes(card) : myMain && G.playable(me).includes(card);
    const items = [];
    const locs = playLocs(card, sd);
    for (const l of locs) {
      const where = locs.length < 2 && l === RB.BASE ? "" : l === RB.BASE ? " to base" : ` to ${esc(G.battlefields[l].card.name)}`;
      items.push({ label: `Play${where}`, disabled: !ok, sub: ok ? "" : sd ? "in a showdown only Action/Reaction" : !myMain ? "not your phase" : "not enough runes", fn: () => beginPlay(card, false, l) });
      if (!sd && G.hasAccel(me, card) && ok && G.canPay(me, card, true)) items.push({ label: `Play${where} accelerated`, fn: () => beginPlay(card, true, l) });
    }
    if (RB.profile(card).hidden) {
      const can = myMain && G.canHide(me, card), spots = G.hideSpots(me);
      if (can) for (const b of spots) items.push({ label: `Hide at ${esc(b.card.name)}`, sub: "Hidden · 1 Power of any domain", fn: () => actN("hide", [card, b.idx]) });
      else items.push({ label: "Hide (Hidden)", disabled: true, sub: !myMain ? "only in your turn" : !spots.length ? "no battlefield of yours without a face-down card" : "needs 1 Power", fn: () => {} });
    }
    items.push({ label: "Show card", fn: () => cardSheet(card, { fromHand: true }) });
    return [esc(shortName(card)), items];
  }
  if (un) {
    const u = unitById(un.dataset.unit); if (!u) return null;
    const items = [];
    const st = empowerState(u);
    if (st && u.owner === ME) items.push({ label: `Empower · ${empCostHtml(u)}`, disabled: !st.ok, sub: st.ok ? empText(u) : st.why, fn: () => actN("empower", [u]) });
    if (u.owner === ME) items.push(...abilityItems((a) => a.unit === u));
    if (u.owner === ME && myMain && !u.exhausted && !u.noMove) items.push({ label: ui.sel.has(u.uid) ? "Deselect" : "Select to move", fn: () => { if (ui.sel.has(u.uid)) ui.sel.delete(u.uid); else ui.sel.add(u.uid); render(); } });
    if (u.owner === ME && myMain && !u.exhausted) {
      // Direct moves: base <-> battlefield, and battlefield -> battlefield with Ganking.
      const dests = [RB.BASE, ...G.battlefields.map((b) => b.idx)].filter((d) => canMoveTo(u, d));
      for (const d of dests) items.push({ label: d === RB.BASE ? "Move to base" : `Move to ${esc(G.battlefields[d].card.name)}${u.loc !== RB.BASE ? " (Ganking)" : ""}`, fn: () => { ui.sel.clear(); actN("moveLive", [[u], d]); } });
      if (u.loc !== RB.BASE && !u.ganking) items.push({ label: "Move to another battlefield", disabled: true, sub: "needs Ganking", fn: () => {} });
    }
    for (const gc of u.owner === ME ? me.gear : []) if (myMain && G.canEquip(me, gc)) items.push({ label: `Attach ${esc(gc.name)}`, fn: () => actN("equip", [gc, u]) });
    items.push({ label: "Show card", fn: () => cardSheet(u.card, { unit: u }) });
    return [esc(shortName(u.card)) + (u.empowered ? " ⚡" : ""), items];
  }
  if (gear) {
    const [pi, i] = gear.dataset.gearview ? gear.dataset.gearview.split(":").map(Number) : [ME, +gear.dataset.equip];
    const c = G.players[pi].gear[i]; if (!c) return null;
    const items = [];
    if (pi === ME && RB.profile(c).equip != null) items.push({ label: "Attach (Equip)", disabled: !(myMain && G.canEquip(me, c)), sub: myMain ? (G.canEquip(me, c) ? "" : "not enough runes or no units") : "not your phase",
      fn: () => { ui.pending = { card: c, equip: true, cands: G.unitsOf(ME), back: ui.mode }; ui.mode = "target"; render(); } });
    if (pi === ME) items.push(...abilityItems((a) => a.kind === "gear" && a.card === c));
    items.push({ label: "Show card", fn: () => cardSheet(c) });
    return [esc(c.name), items];
  }
  if (bf) {
    const b = G.battlefields[+bf.dataset.bfcard], items = [];
    if (b.hidden && b.hidden.owner === ME) {
      const ok = hiddenOk(b);
      items.push({ label: `Play from Hidden: ${esc(b.hidden.card.name)}`, disabled: !ok, sub: ok ? "for 0, targets only at this battlefield" : hiddenWhy(b), fn: () => playFromHidden(b.idx) });
    }
    items.push(...abilityItems((a) => a.kind === "bf" && a.loc === b.idx));
    items.push({ label: "Show battlefield", fn: () => cardSheet(b.card, { mineKind: "bf" }) });
    return [esc(b.card.name), items];
  }
  if (leg) {
    const c = G.players[+leg.dataset.legend].deck.legend;
    const items = +leg.dataset.legend === ME ? abilityItems((a) => a.kind === "legend") : [];
    return [esc(c.name), [...items, { label: "Show legend", fn: () => cardSheet(c) }]];
  }
  return null;
}
function empText(u) {
  const e = u.prof.emp, bits = [];
  if (e.might) bits.push(`+${e.might} Might`);
  if (e.assault) bits.push(`Assault ${e.assault}`);
  if (e.shield) bits.push(`Shield ${e.shield}`);
  for (const k of ["tank", "ganking", "deflect"]) if (e[k]) bits.push(k[0].toUpperCase() + k.slice(1));
  return bits.length ? "gives: " + bits.join(", ") : "";
}
function tryCtx(target, x, y) {
  if (!G || screen !== "game" || G.phase === "over") return false;
  const r = ctxItemsFor(target);
  if (!r) return false;
  openCtx(x, y, r[0], r[1]);
  return true;
}
document.addEventListener("contextmenu", (e) => {
  if (ctx.el && ctx.el.contains(e.target)) { e.preventDefault(); return; }
  if (Date.now() - (lp.fired || 0) < 800) { e.preventDefault(); return; }
  if (tryCtx(e.target, e.clientX, e.clientY)) e.preventDefault();
});
// Long press (touch): the same menu. Cancelled by moving the finger, so dragging still works.
const lp = { t: null, x: 0, y: 0, fired: 0 };
document.addEventListener("pointerdown", (e) => {
  if (ctx.el && !ctx.el.contains(e.target)) closeCtx();
  if (e.pointerType === "mouse" || !G || screen !== "game") return;
  const tgt = e.target.closest(".hand .cf, [data-champ], .unit[data-unit], [data-equip], [data-gearview], [data-bfcard], [data-legend]");
  if (!tgt) return;
  clearTimeout(lp.t); lp.x = e.clientX; lp.y = e.clientY;
  lp.t = setTimeout(() => {
    lp.t = null;
    if (drag.on) return;
    if (tryCtx(tgt, lp.x, lp.y)) { lp.fired = Date.now(); if (drag.el) dragEnd(); suppressClick = true; setTimeout(() => (suppressClick = false), 500); navigator.vibrate?.(15); }
  }, 480);
}, true);
addEventListener("pointermove", (e) => { if (lp.t && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) { clearTimeout(lp.t); lp.t = null; } }, true);
addEventListener("pointerup", () => { clearTimeout(lp.t); lp.t = null; }, true);
addEventListener("pointercancel", () => { clearTimeout(lp.t); lp.t = null; }, true);
document.addEventListener("click", (e) => {
  if (!ctx.el) return;
  const b = e.target.closest("[data-ctx]");
  if (b && ctx.el.contains(b)) { e.stopPropagation(); e.preventDefault(); const it = ctx.items[+b.dataset.ctx]; closeCtx(); if (it && !it.disabled) it.fn(); return; }
  if (!ctx.el.contains(e.target)) closeCtx();
}, true);
addEventListener("keydown", (e) => { if (e.key === "Escape" && ctx.el) closeCtx(); });
addEventListener("scroll", () => closeCtx(), { passive: true, capture: true });
