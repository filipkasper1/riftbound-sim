<script>
"use strict";
const DEFAULT_POOL = __POOL__;
const DOMCOL = { Fury: "var(--fury)", Calm: "var(--calm)", Mind: "var(--mind)", Body: "var(--body)", Chaos: "var(--chaos)", Order: "var(--order)" };
const DOMPL = { Fury: "Fury", Calm: "Calm", Mind: "Mind", Body: "Body", Chaos: "Chaos", Order: "Order" };
const TYPEPL = { Unit: "Unit", Spell: "Spell", Gear: "Gear", Legend: "Legend", Battlefield: "Battlefield", Rune: "Rune" };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const dc = (c) => DOMCOL[c.domains[0]] || "var(--muted)";
let G = null, playDecks = null, simDone = false;

// ------------------------------------------------------------------ screens
const TITLES = { setup: "New game", builder: "Deck builder", sim: "Bot vs bot", settings: "Settings", rules: "How to play", data: "Card data" };
const SET = {
  layout: "panorama",  // the only table layout (user decision 2026-12-06)
  diff: store.get("rb-diff") || "medium",
  drag: store.get("rb-drag") !== "0",
  fan: store.get("rb-fan") === "1",   // Hearthstone-style fanned hand + physical dragging (off = classic row)
};
let screen = "menu";
// ------------------------------------------------------------------ display: UI scale + full screen
// The table always spans the whole window; on big screens it is scaled up (CSS zoom) so the HUD, units and cards
// keep the proportions of a ~1280x975 layout (so the whole table fits on screen). "auto" picks the factor from the window; the user can fix it.
const DESIGN = { w: 1280, h: 975 }; // roughly the natural height of the table + action bar at scale 1
let uiz = 1;
const UIZ = () => (document.body.classList.contains("ingame") ? uiz : 1);
function applyUiScale() {
  const s = store.get("rb-uiscale") || "auto", w = innerWidth, h = innerHeight;
  let z = 1;
  if (s === "auto") { if (w >= 1100 && h >= 600) z = Math.max(1, Math.min(2.8, w / DESIGN.w, h / DESIGN.h)); }
  else z = +s || 1;
  uiz = Math.round(z * 100) / 100;
  document.documentElement.style.setProperty("--uiz", uiz);
  fitUi();
}
// "auto": shrink the zoom until the whole table plus the bottom bar fits in the window, so the bar never covers the
// hand or the HUD. Grows back only with a margin, so the table doesn't jump each time a card enters or leaves.
// A phone turned sideways: lay the page out at desktop width (the browser scales it down), then fitUi fits the height,
// so the whole table is on one screen with the desktop layout. Decided from the screen size so it doesn't loop on resize.
const phoneLand = () => Math.min(window.screen.width, window.screen.height) < 600 && matchMedia("(orientation: landscape)").matches;
function setViewport() {
  const m = document.querySelector('meta[name="viewport"]'); if (!m) return;
  const want = "width=device-width, initial-scale=1, viewport-fit=cover"; // phones in landscape get their own layout (body.land, phone.css)
  if (m.getAttribute("content") !== want) m.setAttribute("content", want);
}
setViewport(); addEventListener("orientationchange", () => setTimeout(() => { setViewport(); applyUiScale(); }, 150));
matchMedia("(orientation: landscape)").addEventListener?.("change", () => { setViewport(); setTimeout(applyUiScale, 150); });
// Phone landscape: the height the page really gets. A home-screen app (or Safari with its bars hidden) can report a
// shorter layout viewport than the screen after rotating, leaving an empty band at the bottom; use the larger value.
function landHeight() {
  const vv = window.visualViewport, st = navigator.standalone || matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || FS.is();
  const h = Math.round(Math.max(innerHeight, vv ? vv.height : 0, document.documentElement.clientHeight, st ? Math.min(window.screen.width, window.screen.height) : 0));
  const bar = $("actionbar"), b = document.body.style;
  b.setProperty("--apph", h + "px"); if (bar) b.setProperty("--abh", bar.offsetHeight + "px");
}
window.visualViewport?.addEventListener("resize", () => { if (document.body.classList.contains("land")) landHeight(); });
// iOS can report a stale height right after launch or a turn; check again a little later.
const reLand = () => [60, 400, 1200].forEach((t) => setTimeout(() => { applyUiScale(); if (typeof G !== "undefined" && G && screen === "game") render(); }, t));
addEventListener("load", reLand); addEventListener("pageshow", reLand); addEventListener("orientationchange", reLand);
function fitUi() {
  const land = phoneLand(); document.body.classList.toggle("land", land);
  if (land && uiz !== 1) { uiz = 1; document.documentElement.style.setProperty("--uiz", 1); }
  if ((store.get("rb-uiscale") || "auto") !== "auto" && !land || !document.body.classList.contains("ingame")) return;
  const w = innerWidth, h = innerHeight, wrap = document.querySelector(".wrap"), bar = $("actionbar");
  if (land) { landHeight(); return; } // phone landscape: own layout at real size, no zoom
  if (!wrap || !bar || w < 1100 || h < 600) return;
  const r = wrap.getBoundingClientRect(), natural = (r.height + Math.max(0, r.top + scrollY)) / uiz; // .wrap already reserves room for the bar (padding-bottom)
  if (!natural) return;
  const want = Math.max(0.7, Math.min(2.8, w / DESIGN.w, (h - 4) / natural));
  if (want < uiz - 0.005 || want > uiz + 0.06) { uiz = Math.floor(want * 100) / 100; document.documentElement.style.setProperty("--uiz", uiz); document.body.style.setProperty("--abh", bar.offsetHeight + "px"); }
}
const FS = {
  ok: () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled),
  is: () => !!(document.fullscreenElement || document.webkitFullscreenElement),
  toggle() {
    const d = document, el = d.documentElement;
    try {
      if (FS.is()) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      else { const r = (el.requestFullscreen || el.webkitRequestFullscreen).call(el, { navigationUI: "hide" }); const lock = () => { try { const o = window.screen.orientation; if (o && o.lock && matchMedia("(pointer: coarse)").matches) o.lock("landscape").catch(() => {}); } catch {} };
        if (r && r.then) r.then(lock, () => {}); else lock(); } // phones: turn to landscape once in full screen (Android)
    } catch {}
  },
};
function fsChanged() {
  const b = document.getElementById("fsToggle"); if (b) b.textContent = FS.is() ? "Exit full screen" : "Full screen";
  const fb = document.getElementById("fsBtn"); if (fb) { fb.hidden = !FS.ok(); fb.querySelector("span").textContent = FS.is() ? "Exit full screen" : "Full screen"; }
  document.body.classList.toggle("fullscreen", FS.is());
}
let resizeT = null;
addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(() => { applyUiScale(); if (G && screen === "game") render(); }, 80); });
document.addEventListener("fullscreenchange", fsChanged); document.addEventListener("webkitfullscreenchange", fsChanged);
addEventListener("keydown", (e) => {
  if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && FS.ok()) { e.preventDefault(); FS.toggle(); }
});
applyUiScale();

function go(to) {
  if (to === "continue") to = G && G.phase !== "over" ? "game" : "menu";
  screen = to;
  document.querySelectorAll("[data-screen]").forEach((el) => (el.hidden = el.dataset.screen !== to));
  $("topbar").hidden = to === "menu" || to === "game";
  $("screenTitle").textContent = TITLES[to] || "";
  $("actionbar").hidden = to !== "game" || !G;
  document.body.classList.toggle("ingame", to === "game"); setTimeout(rotHint, 0);
  if (to !== "game") { closeSheet(); $("fxlayer").innerHTML = ""; }
  if (to === "menu") renderMenu();
  if (to === "setup") rerollPlay();
  if (to === "sim" && !simDone) runSim();
  if (to === "builder") builderOpen();
  if (to === "settings") renderLayoutPick();
  if (to === "game") render();
  window.scrollTo(0, 0);
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); });

// ------------------------------------------------------------------ layouts (three table proposals)
const LAYOUTS = [
  { id: "panorama", name: "Panorama", desc: "Side panel with players, large runes and the log; table next to it. For tablet, desktop and landscape phone." },
];
function setLayout(id) {
  SET.layout = id; store.set("rb-layout", id);
  document.body.dataset.layout = id;
  renderLayoutPick();
  if (G && screen === "game") render();
}
// Tiny schematic of each layout, drawn with the same colours as the table.
function layoutThumb(id) {
  const r = (x, y, w, h, c, rx = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${c}"/>`;
  const P1 = "#4f8dff", P2 = "#ff6a55", BF = "#c99a2e", Z = "rgba(255,255,255,.14)", H = "rgba(255,255,255,.3)";
  let g = "";
  if (id === "classic") g = r(6, 4, 48, 8, P2) + r(6, 14, 48, 8, Z) + r(6, 24, 23, 22, BF) + r(31, 24, 23, 22, BF) + r(6, 48, 48, 8, Z) + r(6, 58, 48, 8, P1) + r(6, 68, 14, 18, H) + r(22, 68, 14, 18, H) + r(38, 68, 14, 18, H);
  if (id === "panorama") g = r(4, 4, 18, 26, P2) + r(4, 32, 18, 22, Z) + r(4, 56, 18, 30, P1) + r(25, 4, 31, 10, Z) + r(25, 16, 15, 26, BF) + r(41, 16, 15, 26, BF) + r(25, 44, 31, 10, Z) + r(25, 58, 9, 14, H) + r(36, 58, 9, 14, H) + r(47, 58, 9, 14, H);
  if (id === "compact") g = r(6, 4, 48, 5, P2) + r(6, 11, 48, 7, Z) + r(6, 20, 23, 26, BF) + r(31, 20, 23, 26, BF) + r(6, 48, 48, 7, Z) + r(6, 57, 48, 5, P1) + r(6, 64, 48, 5, "#8fd3ff") +
    `<g transform="rotate(-12 14 82)">${r(10, 72, 12, 16, H)}</g>${r(24, 71, 12, 16, H)}<g transform="rotate(12 46 82)">${r(38, 72, 12, 16, H)}</g>`;
  if (id === "mat") { const m = (y, f) => f ? r(4, y, 4, 40, "rgba(255,255,255,.2)") + r(10, y + 28, 7, 12, H) + r(18, y + 28, 24, 12, "#8fd3ff") + r(44, y + 28, 12, 12, H) + r(10, y + 14, 34, 12, Z) + r(46, y + 14, 10, 12, H) + r(10, y, 24, 12, BF) + r(36, y, 9, 12, P1) + r(47, y, 9, 12, P1)
      : r(52, y, 4, 40, "rgba(255,255,255,.2)") + r(43, y, 7, 12, H) + r(18, y, 24, 12, "#8fd3ff") + r(4, y, 12, 12, H) + r(16, y + 14, 34, 12, Z) + r(4, y + 14, 10, 12, H) + r(26, y + 28, 24, 12, BF) + r(15, y + 28, 9, 12, P2) + r(4, y + 28, 9, 12, P2);
    g = m(4, false) + m(46, true); }
  return `<svg viewBox="0 0 60 90" aria-hidden="true"><rect width="60" height="90" rx="6" fill="#14161f"/>${g}</svg>`;
}
function renderLayoutPick() {
  if (!$("layoutPick")) return;
  $("layoutPick").innerHTML = LAYOUTS.map((l) => `<button class="lay ${SET.layout === l.id ? "on" : ""}" role="radio" aria-checked="${SET.layout === l.id}" data-layout="${l.id}">
    ${layoutThumb(l.id)}<span><b>${l.name}</b><small>${l.desc}</small></span></button>`).join("");
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-layout]");
  if (!b) return;
  setLayout(b.dataset.layout);
  if (screen === "game") openGameMenu();
});

function renderMenu() {
  const live = G && G.phase !== "over";
  $("mContinue").hidden = !live;
  if (live) $("mContinueInfo").textContent = `Turn ${G.turn} · You ${G.players[0].points} : ${G.players[1].points} Bot`;
  // Fan of three legend cards behind the title.
  const legs = RB.legendsWithChampions(pool);
  if (legs.length && !$("heroArt").childElementCount) {
    const r = RB.makeRng(Date.now() % 1e6), pick = [r.choice(legs), r.choice(legs), r.choice(legs)];
    $("heroArt").innerHTML = pick.map((c, i) => `<div class="fan f${i}">${cardFrame(c, 'tabindex="-1"')}</div>`).join("");
  }
}

// ------------------------------------------------------------------ pool & decks
let pool = {}, decks = [];

function loadPoolFrom(raw, label) {
  pool = RB.loadPool(raw, {});
  const cards = RB.uniqueCards(pool);
  $("poolInfo").textContent = `Pool: ${label} · ${cards.length} cards · ${RB.legendsWithChampions(pool).length} legends with a champion. Banned cards are never put in random decks.`;
  buildDeckList();
}

// Tournament decklists (data/tournament_decks.txt): the base deck of each legend.
const TDECKS = __TDECKS__;
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const placePL = (p) => /^\d+/.test(p) ? ordinal(parseInt(p, 10)) + " place" : p;
const tdeckFor = (legendName) => TDECKS.find((t) => t.legend === legendName) || null;

function buildDeckList() {
  decks = [];
  JSON.parse(store.get("rb-decks") || "[]").forEach((d) => decks.push({ id: "u:" + d.name, label: d.name + " (yours)", json: d }));
  // Only legends with a Radiance tournament list are offered (user's choice, 2026-12-07);
  // a custom pool without any of them falls back to all legends.
  const allLegends = RB.legendsWithChampions(pool);
  const legends = allLegends.filter((l) => tdeckFor(l.name)).length ? allLegends.filter((l) => tdeckFor(l.name)) : allLegends;
  const short = (n) => n.replace(/ - Starter$/, " (starter)");
  decks.push({ id: "r:*", label: "Random tournament deck", legend: null, base: true });
  for (const l of legends) {
    const td = tdeckFor(l.name);
    decks.push({ id: "r:" + l.name, label: short(l.name) + (td ? ` · ${placePL(td.place)}, ${td.event}` : ""), legend: l, base: true, td });
  }
  const opt = (d) => `<option value="${esc(d.id)}">${esc(d.label)}</option>`;
  const uOpts = decks.filter((d) => d.json).map(opt).join("");
  const bOpts = decks.filter((d) => d.base).map(opt).join("");
  const grouped = (uOpts ? `<optgroup label="My decks">${uOpts}</optgroup>` : "")
    + `<optgroup label="Tournament decks (Radiance)">${bOpts}</optgroup>`;
  for (const sel of ["deckA", "deckB", "myDeck", "botDeck"]) {
    const el = $(sel), prev = el.value || store.get("rb-sel-" + sel);
    el.innerHTML = grouped;
    el.value = decks.some((d) => d.id === prev) ? prev : "r:*";
  }
  if (screen === "setup") rerollPlay();
  showInfo();
}

function tournamentDeck(td) {
  const deck = RB.deckFromJson(td, pool);
  deck.src = td;
  // Lists are kept exactly as played; cards banned after the event are reported, not removed.
  deck.bannedLater = [...new Set([deck.champion, ...deck.main].filter((c) => c.banned).map((c) => c.name))];
  deck.errors = deck.errors.filter((e) => !/is banned$/.test(e));
  return deck;
}

function makeDeck(id, rng) {
  const d = decks.find((x) => x.id === id) || decks.find((x) => x.id === "r:*");
  if (d.json) return RB.deckFromJson(d.json, pool);
  let legend = d.legend, td = d.td;
  if (d.id === "r:*") { legend = rng.choice(decks.filter((x) => x.base && x.legend).map((x) => x.legend)); td = tdeckFor(legend.name); }
  if (d.base && td) { try { return tournamentDeck(td); } catch (e) { /* card missing from a custom pool: fall back */ } }
  return RB.randomDeck(pool, rng, legend || undefined);
}

function deckInfoHtml(deck) {
  const doms = deck.legend.domains.map((d) => `<span class="dom" style="background:${DOMCOL[d] || "var(--muted)"}">${esc(DOMPL[d] || d)}</span>`).join("");
  const units = deck.main.filter((c) => c.type === "Unit").length;
  const s = deck.src;
  const src = s ? `<div class="tsrc">🏆 <b>${esc(placePL(s.place))}</b> · <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.event)}</a>${s.players ? ` (${s.players} players)` : ""} · player: ${esc(s.player)}</div>`
    : `<div class="tsrc muted">Random deck (cards picked automatically)</div>`;
  return `<div class="doms">${doms}</div>
    <div>Legend: <b>${esc(deck.legend.name)}</b></div>
    <div>Champion: <b>${esc(deck.champion.name)}</b></div>
    ${src}
    <div>${deck.main.length + 1} cards (${units + 1} units) · battlefields: ${deck.battlefields.map((b) => esc(b.name)).join(", ")}</div>
    ${deck.errors.length ? `<div class="legal bad">Illegal: ${esc(deck.errors[0])}</div>`
      : deck.bannedLater && deck.bannedLater.length ? `<div class="legal warn">Legal on the tournament day; banned later: ${esc(deck.bannedLater.join(", "))}</div>`
      : `<div class="legal ok">Deck is legal</div>`}`;
}

function showInfo() {
  const seed = +$("seed").value || 1;
  ["A", "B"].forEach((s, i) => {
    try { $("info" + s).innerHTML = deckInfoHtml(makeDeck($("deck" + s).value, RB.makeRng(seed * 7 + i))); }
    catch (e) { $("info" + s).innerHTML = `<div class="legal bad">${esc(e.message)}</div>`; }
  });
}

// ------------------------------------------------------------------ bot vs bot
function currentDecks() {
  const seed = +$("seed").value || 1;
  return [makeDeck($("deckA").value, RB.makeRng(seed * 7)), makeDeck($("deckB").value, RB.makeRng(seed * 7 + 1))];
}
function runSim() {
  let A, B;
  try { [A, B] = currentDecks(); } catch (e) { $("results").innerHTML = `<p class="legal bad">${esc(e.message)}</p>`; return; }
  simDone = true;
  const n = Math.max(1, Math.min(20000, +$("games").value || 1)), seed = +$("seed").value || 1;
  const botA = $("botA").value, botB = $("botB").value;
  const r = { n, wins: [0, 0], draws: 0, firstWins: 0, decided: 0, turns: [], pts: [0, 0], conq: [0, 0], hold: [0, 0], combats: 0, reasons: {} };
  $("run").disabled = true;
  let i = 0;
  const step = async () => {
    const end = Math.min(n, i + 25);
    for (; i < end; i++) {
      const g = new RB.Game(A, B, new RB.AGENTS[botA](), new RB.AGENTS[botB](), { seed: seed * 100003 + i, first: i % 2 }); await g.run();
      if (g.winner === null) r.draws++; else { r.wins[g.winner]++; r.decided++; if (g.winner === g.first) r.firstWins++; }
      r.turns.push(g.turn);
      g.players.forEach((p) => (r.pts[p.idx] += p.points));
      for (let k = 0; k < 2; k++) { r.conq[k] += g.stats.conquers[k]; r.hold[k] += g.stats.holds[k]; }
      r.combats += g.stats.combats;
      r.reasons[g.endReason] = (r.reasons[g.endReason] || 0) + 1;
    }
    $("prog").style.width = (100 * i / n) + "%";
    if (i < n) setTimeout(step, 0);
    else { $("run").disabled = false; renderResults(r, A, B, botA, botB); }
  };
  step();
}
const pct = (x) => (100 * x).toFixed(1) + "%";
const num = (x, d = 1) => x.toFixed(d);
const BOT = { greedy: "hard bot", random: "easy bot", hard: "hard bot", medium: "medium bot", easy: "easy bot" };
function renderResults(r, A, B, botA, botB) {
  const wa = r.wins[0] / r.n, wb = r.wins[1] / r.n, dr = r.draws / r.n;
  const avgT = r.turns.reduce((a, b) => a + b, 0) / r.n;
  const hist = {};
  r.turns.forEach((t) => (hist[t] = (hist[t] || 0) + 1));
  const keys = Object.keys(hist).map(Number), lo = Math.min(...keys), hi = Math.max(...keys), mx = Math.max(...Object.values(hist));
  const W = 600, H = 150, pad = 22, bw = (W - pad * 2) / (hi - lo + 1);
  let bars = "";
  for (let t = lo; t <= hi; t++) {
    const h = ((hist[t] || 0) / mx) * (H - 40);
    bars += `<rect x="${pad + (t - lo) * bw + 1}" y="${H - 20 - h}" width="${Math.max(1, bw - 2)}" height="${h}" rx="2" fill="var(--gold)"><title>${t} turns: ${hist[t] || 0} games</title></rect>`;
    if ((t - lo) % Math.max(1, Math.ceil((hi - lo + 1) / 12)) === 0) bars += `<text x="${pad + (t - lo) * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${t}</text>`;
  }
  const reasons = Object.entries(r.reasons).map(([k, v]) => `${esc(k)}: ${v}`).join(" · ");
  $("results").innerHTML = `
    <div class="vs">
      <div class="names"><span style="color:var(--p1)">${esc(A.name)} <small style="color:var(--muted);font-weight:400">(${BOT[botA]})</small></span><span style="color:var(--p2)">${esc(B.name)} <small style="color:var(--muted);font-weight:400">(${BOT[botB]})</small></span></div>
      <div class="bar" role="img" aria-label="Wins: player 1 ${pct(wa)}, player 2 ${pct(wb)}">
        <div class="a" style="flex-basis:${wa * 100}%">${wa > 0.12 ? pct(wa) : ""}</div>
        ${dr > 0 ? `<div class="d" style="flex-basis:${dr * 100}%">${dr > 0.1 ? pct(dr) : ""}</div>` : ""}
        <div class="b" style="flex-basis:${wb * 100}%">${wb > 0.12 ? pct(wb) : ""}</div>
      </div>
      <div class="note">${r.n} games · ${r.wins[0]} : ${r.wins[1]}${r.draws ? ` · draws ${r.draws}` : ""}</div>
    </div>
    <div class="stats">
      <div class="stat"><span class="k">First player win rate</span><span class="v">${r.decided ? pct(r.firstWins / r.decided) : "–"}</span></div>
      <div class="stat"><span class="k">Average game length</span><span class="v">${num(avgT)} <small>turns</small></span></div>
      <div class="stat"><span class="k">Average points P1 : P2</span><span class="v">${num(r.pts[0] / r.n)} : ${num(r.pts[1] / r.n)}</span></div>
      <div class="stat"><span class="k">Conquers per game P1 : P2</span><span class="v">${num(r.conq[0] / r.n)} : ${num(r.conq[1] / r.n)}</span></div>
      <div class="stat"><span class="k">Holds per game P1 : P2</span><span class="v">${num(r.hold[0] / r.n)} : ${num(r.hold[1] / r.n)}</span></div>
      <div class="stat"><span class="k">Combats per game</span><span class="v">${num(r.combats / r.n)}</span></div>
    </div>
    <div class="chart">
      <div class="note">Game length (turns)</div>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Game length histogram">${bars}<line x1="${pad}" x2="${W - pad}" y1="${H - 20}" y2="${H - 20}" stroke="var(--line)"/></svg>
    </div>
    <div class="note">Game end: ${reasons}</div>`;
}
async function replay() {
  let A, B;
  try { [A, B] = currentDecks(); } catch (e) { return; }
  const g = new RB.Game(A, B, new RB.AGENTS[$("botA").value](), new RB.AGENTS[$("botB").value](), { seed: Math.floor(Math.random() * 1e9), log: true }); await g.run();
  const who = g.winner === null ? "Draw" : `Player ${g.winner + 1} wins (${esc(g.players[g.winner].deck.name)})`;
  $("logSummary").innerHTML = `<b>${who}</b> · score ${g.players[0].points} : ${g.players[1].points} · ${g.turn} turns · player ${g.first + 1} went first · ${esc(g.endReason)}`;
  $("log").innerHTML = g.lines.map((l) => `<div class="${l.kind} ${l.kind === "turn" ? "" : "p" + l.p}">${esc(l.msg)}</div>`).join("");
  $("log").hidden = false;
}


// Phone held upright during a game: suggest landscape + full screen (iPhone Safari has no page full screen: Add to Home Screen).
const IOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const STANDALONE = matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || navigator.standalone === true;
function rotHint() {
  const el = document.getElementById("rotHint"); if (!el) return;
  const show = document.body.classList.contains("ingame") && innerWidth < innerHeight && innerWidth < 600 && store.get("rb-rothint") !== "0";
  el.hidden = !show;
  const fs = document.getElementById("rotFs"); if (fs) fs.hidden = !FS.ok() || FS.is();
  const ios = document.getElementById("rotIos"); if (ios) ios.hidden = !(IOS && !STANDALONE);
}
addEventListener("resize", rotHint); addEventListener("orientationchange", () => setTimeout(rotHint, 200));
document.addEventListener("click", (e) => {
  if (e.target.closest("#rotFs")) FS.toggle();
  if (e.target.closest("#rotX")) { store.set("rb-rothint", "0"); rotHint(); }
});

// Home-screen app / long-open tab: check for a newer version on the site and offer a reload.
async function checkUpdate() {
  if (!/github\.io$/.test(location.hostname)) return;
  try {
    const t = await (await fetch(location.href.split("#")[0], { cache: "no-store" })).text();
    const m = t.match(/data-build="([^"]+)"/), cur = $("buildTag")?.dataset.build;
    if (m && cur && m[1] !== cur && !document.getElementById("updBar")) {
      document.body.insertAdjacentHTML("beforeend", `<button id="updBar" class="updbar" onclick="location.reload()">New version available · tap to reload</button>`);
    }
  } catch {}
}
addEventListener("load", () => setTimeout(checkUpdate, 2000));
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkUpdate(); });

document.getElementById("fsBtn")?.addEventListener("click", () => FS.toggle());
fsChanged();
